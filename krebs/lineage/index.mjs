// krebs/lineage: the lineage authority library (contract krebs-i19-authority/3).
//
// Every verb takes the same request object the CLI reads on stdin and returns
// the same response object the CLI prints. Options (all optional):
//   dbPath      authority store (default ${KREBS_STATE_DIR:-~/.local/state/krebs}/authority.sqlite3)
//   env         environment (default process.env)
//   hostId      this host's id (default /etc/machine-id)
//   registry    Set of agent ids (default: keys under `agents:` in ~/.hermes/agents-registry.yaml)
//   identities  {agent_id: plane_member_uuid} enrolled members (default authority-identities.json beside the store)
//   operators   operator Plane member UUIDs (default authority_meta, then KREBS_OPERATOR_MEMBER_UUIDS)
//   now         () => Date
//   hooks       {beforeCommit, afterCommit} test seams for crash vectors
//
// Unknown is never "did not happen": an unreachable store, another host, a
// restored copy waiting for init and a missing operation row all answer unknown.

import { existsSync, readdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { BadRequest, mutateInDb, validateMutateRequest } from "./mutate.mjs";
import { closeInDb, operationInDb, snapshotInDb, storedResultInDb } from "./read.mjs";
import { AuthorityUnavailable, backupStore, checkStore, defaultDbPath, getMeta, headsMap, initStore, openDb, readHostId, restoreStore } from "./store.mjs";
import { bbEmitter, publishOutbox } from "./publish.mjs";
import { defaultRegistryPath, loadIdentities, loadRegistryIds } from "./principal.mjs";
import { WORKSPACE_KEY_RE, TICKET_KEY_RE, payloadSha256 } from "./canonical.mjs";
import { invalidateProjection, projectWorkspace, readProjection, redisConfig } from "./projection.mjs";

export { CONTRACT, NS_KREBS, canonicalJson, eventId, payloadSha256, uuid5 } from "./canonical.mjs";
export { LINEAGE_TYPE, PROVENANCE_TYPE } from "./mutate.mjs";
export { bbEmitter } from "./publish.mjs";

export function resolve(opts = {}) {
  const env = opts.env ?? process.env;
  const dbPath = opts.dbPath ?? defaultDbPath(env);
  return {
    env,
    dbPath,
    nowIso: () => (opts.now ? opts.now() : new Date()).toISOString(),
    hostId: () => opts.hostId ?? readHostId(env),
    registry: () => (opts.registry ? new Set(opts.registry) : loadRegistryIds(defaultRegistryPath(env))),
    // Enrolled Plane identities: init's agent_identities (authority_meta), then
    // authority-identities.json beside the store, then opts.identities. Later wins per agent.
    identities: (db) => {
      let stored = {};
      try {
        stored = JSON.parse(getMeta(db, "agent_identities") ?? "{}") ?? {};
      } catch {
        stored = {};
      }
      return { ...stored, ...loadIdentities(join(dirname(dbPath), "authority-identities.json")), ...(opts.identities ?? {}) };
    },
    operators: (db) => {
      if (opts.operators) return new Set(opts.operators);
      const stored = getMeta(db, "operator_member_uuids");
      if (stored) {
        try {
          return new Set(JSON.parse(stored));
        } catch {
          // fall through
        }
      }
      return new Set(String(env.KREBS_OPERATOR_MEMBER_UUIDS ?? "").split(",").map((s) => s.trim()).filter(Boolean));
    },
    hooks: opts.hooks,
  };
}

function unavailable(err, extra = {}) {
  if (err instanceof AuthorityUnavailable) return { outcome: "unknown", reason: err.reason, ...extra };
  throw err;
}

function badRequest(err) {
  if (err instanceof BadRequest) return { outcome: "bad_request", reason: err.reason };
  throw err;
}

/** Open the store, run the host/incarnation guard, call fn(db, incarnation), close. */
export function withStore(r, fn) {
  let db;
  try {
    db = openDb(r.dbPath);
    const incarnation = checkStore(db, r.hostId());
    return fn(db, incarnation);
  } finally {
    try {
      db?.close();
    } catch {
      // closing
    }
  }
}

export function init(req = {}, opts = {}) {
  const r = resolve(opts);
  if (req.workspace_key !== undefined && (typeof req.workspace_key !== "string" || !WORKSPACE_KEY_RE.test(req.workspace_key))) return { outcome: "bad_request", reason: "workspace_key must be plane:<workspace_uuid>" };
  if (req.operator_member_uuids !== undefined && (!Array.isArray(req.operator_member_uuids) || req.operator_member_uuids.some((u) => typeof u !== "string" || !u))) return { outcome: "bad_request", reason: "operator_member_uuids must be strings" };
  const ids = req.agent_identities;
  if (ids !== undefined && (!ids || typeof ids !== "object" || Array.isArray(ids) || Object.values(ids).some((u) => typeof u !== "string" || !u))) return { outcome: "bad_request", reason: "agent_identities must map agent_id to a Plane member UUID" };
  try {
    return initStore(r.dbPath, { hostId: r.hostId(), workspaceKey: req.workspace_key, operatorMemberUuids: req.operator_member_uuids, agentIdentities: ids, nowIso: r.nowIso() });
  } catch (err) {
    return unavailable(err);
  }
}

/** The live store's incarnation, workspace heads and operator set (for callers building requests). */
export function storeInfo(opts = {}) {
  const r = resolve(opts);
  try {
    return withStore(r, (db, incarnation) => ({ outcome: "ok", incarnation, heads: headsMap(db), operators: [...r.operators(db)], identities: r.identities(db) }));
  } catch (err) {
    return unavailable(err);
  }
}

export function mutate(req, opts = {}) {
  return mutateDetailed(req, opts).response;
}

/** mutate, also saying whether this call committed a new cut (the CLI publishes after one). */
export function mutateDetailed(req, opts = {}) {
  const r = resolve(opts);
  let hash;
  try {
    hash = validateMutateRequest(req);
  } catch (err) {
    return { response: badRequest(err) };
  }
  try {
    const result = withStore(r, (db, incarnation) => mutateInDb(db, req, hash, { incarnation, registry: r.registry(), identities: r.identities(db), operators: r.operators(db), nowIso: r.nowIso(), hooks: r.hooks }));
    if (result.committed) {
      // Projection is downstream of the committed authority operation; a cache
      // configuration failure must not turn a committed mutation into an error.
      try {
        const cfg = redisConfig(opts);
        if (cfg) withStore(r, (db, incarnation) => projectWorkspace(db, incarnation, req.workspace_key, cfg, {}, result.response));
      } catch { /* cold reads fall back to SQLite */ }
    }
    return result;
  } catch (err) {
    return { response: unavailable(err, { operation_id: req.operation_id }) };
  }
}

export function operation(req, opts = {}) {
  const r = resolve(opts);
  try {
    return withStore(r, (db, incarnation) => operationInDb(db, req, { incarnation }));
  } catch (err) {
    if (err instanceof BadRequest) return badRequest(err);
    return unavailable(err, { operation_id: req?.operation_id });
  }
}

/** See storedResultInDb. Null when no row; an unavailable store answers unknown. */
export function storedResult(operation_id, principal, opts = {}) {
  const r = resolve(opts);
  try {
    return withStore(r, (db) => storedResultInDb(db, { operation_id, principal }));
  } catch (err) {
    return unavailable(err, { operation_id });
  }
}

export function close(req, opts = {}) {
  const r = resolve(opts);
  try {
    return withStore(r, (db, incarnation) => closeInDb(db, req, { incarnation, nowIso: r.nowIso(), hooks: r.hooks, registry: r.registry(), identities: r.identities(db), operators: r.operators(db) }));
  } catch (err) {
    if (err instanceof BadRequest) return badRequest(err);
    return unavailable(err, { operation_id: req?.operation_id });
  }
}

export function snapshot(req, opts = {}) {
  const r = resolve(opts);
  try {
    return withStore(r, (db, incarnation) => {
      let cfg;
      try { cfg = redisConfig(opts); } catch { cfg = null; }
      const cacheable = cfg && req && typeof req === "object" && WORKSPACE_KEY_RE.test(req.workspace_key ?? "") && (req.at === undefined || req.at === "latest") && (req.incarnation === undefined || req.incarnation === incarnation) && (req.roots === undefined || Array.isArray(req.roots) && req.roots.every(x => typeof x === "string" && TICKET_KEY_RE.test(x))) && (req.ticket_key === undefined || typeof req.ticket_key === "string" && TICKET_KEY_RE.test(req.ticket_key));
      if (cacheable) {
        const head = db.prepare("SELECT revision FROM workspace_head WHERE workspace_key = ?").get(req.workspace_key)?.revision;
        if (head !== undefined) {
          const cached = readProjection(cfg, incarnation, req.workspace_key, head);
          if (cached) {
            const target = req.ticket_key && cached.roots.find(root => root.members.some(m => m.ticket_key === req.ticket_key));
            if ((!req.ticket_key || target) && (!req.roots || req.roots.every(key => cached.roots.some(root => root.root_key === key)))) {
              const selected = target ? [target] : req.roots ? cached.roots.filter(root => req.roots.includes(root.root_key)) : cached.roots;
              const members = new Set(selected.flatMap(root => root.members.map(m => m.ticket_key)));
              return { ...cached, roots: selected, history: cached.history.filter(h => members.has(h.ticket_key)) };
            }
          }
        }
      }
      const result = snapshotInDb(db, req, { incarnation });
      if (cfg && result.status === "unknown" && ["malformed_evidence", "missing_cut", "malformed_root_vector", "ambiguous_edge", "incomplete_root_vector", "invalid_root_vector_versions", "invalid_edge_history", "missing_or_ambiguous_edge", "invalid_root", "cycle", "orphan_or_malformed_edge", "missing_root_version", "invalid_human_root"].includes(result.reason)) invalidateProjection(cfg, incarnation, req.workspace_key);
      if (cacheable && result.status === "complete") projectWorkspace(db, incarnation, req.workspace_key, cfg);
      return result;
    });
  } catch (err) {
    if (err instanceof BadRequest) return badRequest(err);
    if (err instanceof AuthorityUnavailable) return { status: "unknown", reason: err.reason };
    throw err;
  }
}

/** Rebuild the current incarnation from authority. Redis is never authoritative. */
export function project(req = {}, opts = {}) {
  const r = resolve(opts);
  try {
    const cfg = redisConfig(opts);
    if (!cfg) return { outcome: "unknown", reason: "redis_not_configured" };
    return withStore(r, (db, incarnation) => {
      const results = Object.keys(headsMap(db)).sort().map(ws => projectWorkspace(db, incarnation, ws, cfg));
      return { outcome: results.every(x => x.status === "ok") ? "ok" : "unknown", incarnation, workspaces: results };
    });
  } catch (err) {
    if (err instanceof AuthorityUnavailable) return unavailable(err);
    return { outcome: "unknown", reason: String(err?.message ?? err) };
  }
}

/** publish: send unpublished outbox rows (opts.emit, default bb-emit --strict --ack). */
export async function publish(_req = {}, opts = {}) {
  const r = resolve(opts);
  let db;
  try {
    db = openDb(r.dbPath);
    checkStore(db, r.hostId());
    const out = await publishOutbox(db, { emit: opts.emit ?? bbEmitter(), holder: opts.holder, now: opts.nowMs, leaseMs: opts.leaseMs });
    return { outcome: "ok", ...out };
  } catch (err) {
    return unavailable(err);
  } finally {
    try {
      db?.close();
    } catch {
      // closing
    }
  }
}

/**
 * backup {dest} writes one copy. backup {dir, keep?} is the scheduled form: it
 * writes dir/authority-<UTC stamp>.sqlite3, keeps the newest `keep` (default 14)
 * and, when no store exists yet, answers ok/skipped so the clock stays green
 * until the first `init`.
 */
export async function backup(req = {}, opts = {}) {
  const r = resolve(opts);
  const rotating = typeof req.dir === "string" && req.dir !== "";
  if (!rotating && (typeof req.dest !== "string" || !req.dest)) return { outcome: "bad_request", reason: "dest or dir is required" };
  const keep = req.keep === undefined ? 14 : req.keep;
  if (rotating && (!Number.isInteger(keep) || keep < 1)) return { outcome: "bad_request", reason: "keep must be a positive integer" };
  if (rotating && !existsSync(r.dbPath)) return { outcome: "ok", skipped: "store_missing", db: r.dbPath };
  const dest = rotating ? join(req.dir, `authority-${r.nowIso().replace(/[-:]/g, "").replace(/\.\d+/, "")}.sqlite3`) : req.dest;
  try {
    const out = await backupStore(r.dbPath, dest, { hostId: r.hostId() });
    if (!rotating) return out;
    const copies = readdirSync(req.dir).filter((f) => /^authority-\d{8}T\d{6}Z\.sqlite3$/.test(f)).sort();
    const pruned = copies.slice(0, Math.max(0, copies.length - keep));
    for (const f of pruned) rmSync(join(req.dir, f), { force: true });
    return { ...out, kept: copies.length - pruned.length, pruned };
  } catch (err) {
    return unavailable(err);
  }
}

export async function restore(req = {}, opts = {}) {
  const r = resolve(opts);
  if (typeof req.from !== "string" || !req.from) return { outcome: "bad_request", reason: "from is required" };
  try {
    return await restoreStore(r.dbPath, req.from, { hostId: r.hostId(), nowIso: r.nowIso() });
  } catch (err) {
    return unavailable(err);
  }
}

export function payloadHash(req) {
  return { payload_sha256: payloadSha256(req) };
}

/** CLI exit code for a response: 0 ok, 3 refused or conflict, 4 unknown, 2 bad request. */
export function exitCodeFor(response) {
  if (!response || typeof response !== "object") return 1;
  if (response.outcome === "bad_request") return 2;
  if (response.outcome === "refused" || response.outcome === "conflict") return 3;
  if (response.outcome === "unknown" || response.status === "unknown") return 4;
  return 0;
}

export const VERBS = { init, mutate, operation, close, snapshot, project, publish, backup, restore, "payload-hash": payloadHash };
