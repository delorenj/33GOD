// krebs/lineage/reconcile: the Krebs side of contract r3 §2.3 and §4.
//
// - intents: a caller persists {operation_id, request} before it sends anything,
//   then the result. recoverIntents() resolves every open intent by asking
//   `operation`, and resends the identical request (same id, same hash) only when
//   the authority has no row for it. It never mints a new id for the same attempt.
// - parent.observed: Pilot/Bloodbank's native parent fact becomes one `reparent`
//   mutation with a deterministic operation id, so redelivery replays instead of
//   writing twice. Presence stays explicit (V13). Krebs writes nothing to Plane.
// - origin: Plane's first `created` activity decides a new ticket's origin (§2.1).

import { appendFileSync, closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { NS_KREBS, TICKET_KEY_RE, payloadSha256, uuid5, workspaceOfTicket } from "./canonical.mjs";
import { OPERATOR_AGENT_ID } from "./principal.mjs";
import { stateDir } from "./store.mjs";
import * as A from "./index.mjs";

export const defaultIntentJournal = (env = process.env) => join(stateDir(env), "authority-intents.jsonl");

function appendDurable(path, record) {
  mkdirSync(dirname(path), { recursive: true });
  const fd = openSync(path, "a");
  try {
    appendFileSync(fd, `${JSON.stringify(record)}\n`);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

function readJournal(path) {
  if (!existsSync(path)) return [];
  const out = [];
  for (const line of readFileSync(path, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try {
      out.push(JSON.parse(line));
    } catch {
      // a torn last line from a crash mid-append: the intent before it is still there
    }
  }
  return out;
}

const settled = (res) => res && res.outcome !== "unknown" && res.status !== "unknown" && res.outcome !== "bad_request";

/** mutate with the intent persisted first (fsync) and the result recorded after. */
export function journaledMutate(req, opts = {}) {
  const journal = opts.journal ?? defaultIntentJournal(opts.env);
  appendDurable(journal, { kind: "intent", operation_id: req.operation_id, payload_sha256: payloadSha256(req), request: req, at: new Date().toISOString() });
  const res = A.mutate(req, opts);
  if (settled(res)) appendDurable(journal, { kind: "result", operation_id: req.operation_id, outcome: res.outcome, reason: res.reason ?? null, revision: res.revision ?? null });
  return res;
}

/** Open intents: an intent line with no result line for its operation id. */
export function openIntents(journal) {
  const intents = new Map();
  for (const rec of readJournal(journal)) {
    if (rec.kind === "intent") intents.set(rec.operation_id, rec);
    else if (rec.kind === "result") intents.delete(rec.operation_id);
  }
  return [...intents.values()];
}

/**
 * Resolve every open intent. A stored row (committed, refused, closed) is the
 * answer. No row means the first send never committed: resend the identical
 * request, which commits now or is refused and stored. An unreachable store
 * leaves the intent open for the next pass.
 */
export function recoverIntents(opts = {}) {
  const journal = opts.journal ?? defaultIntentJournal(opts.env);
  const report = [];
  for (const intent of openIntents(journal)) {
    const principal = intent.request.principal;
    let res = A.operation({ principal, operation_id: intent.operation_id, payload_sha256: intent.payload_sha256 }, opts);
    let action = "read";
    if (res.outcome === "unknown" && res.reason === "no_operation_row") {
      res = A.mutate(intent.request, opts);
      action = "resent";
    }
    if (settled(res)) appendDurable(journal, { kind: "result", operation_id: intent.operation_id, outcome: res.outcome, reason: res.reason ?? null, revision: res.revision ?? null, recovered: action });
    report.push({ operation_id: intent.operation_id, action, outcome: res.outcome ?? res.status, reason: res.reason ?? null });
  }
  return report;
}

/**
 * Map Plane's activity list for one issue to {origin, origin_evidence} (§2.1).
 * operators: operator member UUIDs; agentMembers: member UUIDs of agent keys;
 * crank: true when the description carries a Crank tag or a crank principal made it.
 */
export function originFromActivity(activities, { operators = [], agentMembers = [], crank = false, ref = null } = {}) {
  const created = (activities ?? []).filter((a) => a && a.verb === "created" && !a.field && a.actor).sort((x, y) => String(x.created_at).localeCompare(String(y.created_at)))[0];
  if (!created) return { origin: "unknown", origin_evidence: null };
  const member = typeof created.actor === "object" ? created.actor.id : created.actor;
  const evidence = { source: "plane_activity", ref: created.id ?? ref, observed_at: created.created_at ?? null, actor_member_uuid: member };
  if (crank) return { origin: "crank", origin_evidence: evidence };
  if (new Set(operators).has(member)) return { origin: "human", origin_evidence: evidence };
  if (new Set(agentMembers).has(member)) return { origin: "agent", origin_evidence: evidence };
  return { origin: "unknown", origin_evidence: evidence };
}

/** Who submits an observed edit: the operator (with operator evidence), the enrolled agent, or the relay agent. */
export function principalForActor(actor, { operators = [], identities = {}, relayAgent = "33god-pm" } = {}) {
  if (new Set(operators).has(actor)) return { agent_id: OPERATOR_AGENT_ID, plane_member_uuid: actor };
  const enrolled = Object.entries(identities).find(([, member]) => member === actor);
  return { agent_id: enrolled ? enrolled[0] : relayAgent, plane_member_uuid: actor };
}

/** The reparent request for one parent.observed fact at one attempt (attempt 0 = the fact's own id). */
export function parentObservedRequest(fact, { incarnation, expectedRevision, principal, attempt = 0 }) {
  const d = fact.data ?? {};
  const seed = `parent.observed:${fact.id ?? d.activity_id}`;
  return {
    principal,
    operation_id: uuid5(NS_KREBS, attempt ? `${seed}:attempt:${attempt}` : seed),
    workspace_key: workspaceOfTicket(d.ticket_key),
    incarnation,
    expected_revision: expectedRevision,
    kind: "reparent",
    targets: [d.ticket_key],
    parent: d.parent,
    evidence: { source: "plane_activity", ref: d.activity_id ?? null, observed_at: d.provider_updated_at ?? null, actor_member_uuid: d.actor_member_uuid },
  };
}

/**
 * Reconcile one bloodbank.ticket.parent.observed fact. A stale_revision refusal
 * (another cut landed between the head read and the write) is a new logical
 * attempt at the new head, under a new derived id; everything else is final.
 * Redelivery resends the journaled request for each attempt id, byte for byte,
 * so it replays the stored result instead of writing again. With the journal
 * lost, an attempt id the authority already holds (same principal, another
 * payload) answers with its stored result: a stored commit is the fact already
 * applied and is never re-applied (that could revert a later edit); a stored
 * stale_revision moves on to the next attempt.
 */
export function reconcileParentObserved(fact, opts = {}) {
  const d = fact?.data ?? {};
  if (typeof d.ticket_key !== "string" || !TICKET_KEY_RE.test(d.ticket_key)) return { outcome: "bad_request", reason: "data.ticket_key must be plane:<workspace>:<issue>" };
  if (!d.parent || typeof d.parent.present !== "boolean") return { outcome: "bad_request", reason: "data.parent must carry explicit presence" };
  const journal = opts.journal ?? defaultIntentJournal(opts.env);
  const sent = new Map(readJournal(journal).filter((r) => r.kind === "intent").map((r) => [r.operation_id, r.request]));
  const ws = workspaceOfTicket(d.ticket_key);
  let res;
  for (let attempt = 0; attempt < (opts.maxAttempts ?? 3); attempt++) {
    const info = A.storeInfo(opts);
    if (info.outcome !== "ok") return info;
    if (!(ws in info.heads)) return { outcome: "refused", reason: "unknown_workspace", workspace_key: ws };
    const principal = principalForActor(d.actor_member_uuid, { operators: info.operators, identities: info.identities ?? {}, relayAgent: opts.relayAgent });
    const fresh = parentObservedRequest(fact, { incarnation: info.incarnation, expectedRevision: info.heads[ws], principal, attempt });
    const previous = sent.get(fresh.operation_id);
    res = previous ? A.mutate(previous, opts) : journaledMutate(fresh, { ...opts, journal });
    if (res.outcome === "conflict" && res.reason === "operation_id_reused") {
      // journal lost: the authority holds this attempt under another payload
      const stored = A.storedResult(fresh.operation_id, principal, opts);
      if (stored) res = stored;
    }
    if (!(res.outcome === "refused" && res.reason === "stale_revision")) return res;
  }
  return res;
}
