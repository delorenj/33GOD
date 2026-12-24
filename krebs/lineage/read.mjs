// operation, close and snapshot (contract krebs-i19-authority/3, section 3).

import { WORKSPACE_KEY_RE, TICKET_KEY_RE, isUuid } from "./canonical.mjs";
import { principalRefusal, principalString, validPrincipalShape } from "./principal.mjs";
import { BadRequest, replayExisting } from "./mutate.mjs";
import { incarnations } from "./store.mjs";
import { validateCuts } from "./projection.mjs";

function validateLookup(req) {
  if (!req || typeof req !== "object") throw new BadRequest("request must be a JSON object");
  if (!validPrincipalShape(req.principal)) throw new BadRequest("principal {agent_id, plane_member_uuid} is required");
  if (!isUuid(req.operation_id)) throw new BadRequest("operation_id must be a UUID");
  if (typeof req.payload_sha256 !== "string" || !/^[0-9a-f]{64}$/.test(req.payload_sha256)) throw new BadRequest("payload_sha256 must be 64 hex characters");
}

/** operation: the exact first response, `conflict`, or `unknown` (missing never means "did not happen"). */
export function operationInDb(db, req, { incarnation }) {
  validateLookup(req);
  if (req.incarnation !== undefined && req.incarnation !== incarnation) return { outcome: "unknown", reason: "wrong_incarnation", operation_id: req.operation_id };
  const row = db.prepare("SELECT * FROM operation WHERE operation_id = ?").get(req.operation_id);
  if (!row) return { outcome: "unknown", reason: "no_operation_row", operation_id: req.operation_id };
  const principal = principalString(req.principal);
  if (row.principal !== principal || row.payload_sha256 !== req.payload_sha256) return { outcome: "conflict", reason: "operation_id_reused", operation_id: req.operation_id };
  return JSON.parse(row.result);
}

/**
 * The stored first response for an id held by this principal, whatever payload
 * it was sent with. Only for a caller that derives its own ids (the reconciler):
 * a stored stale_revision refusal for its attempt n is safe to move past, and a
 * stored commit for the same fact is that fact already applied.
 */
export function storedResultInDb(db, { operation_id, principal }) {
  const row = db.prepare("SELECT principal, result FROM operation WHERE operation_id = ?").get(operation_id);
  if (!row) return null;
  if (row.principal !== principalString(principal)) return { outcome: "conflict", reason: "operation_id_reused", operation_id };
  return JSON.parse(row.result);
}

/** close: turn "maybe" into a durable "no" for an id, or return what already happened. */
export function closeInDb(db, req, { incarnation, nowIso, hooks, registry, identities, operators }) {
  validateLookup(req);
  if (req.incarnation !== undefined && req.incarnation !== incarnation) return { outcome: "unknown", reason: "wrong_incarnation", operation_id: req.operation_id };
  const principal = principalString(req.principal);
  db.exec("BEGIN IMMEDIATE");
  let done = false;
  try {
    const row = db.prepare("SELECT * FROM operation WHERE operation_id = ?").get(req.operation_id);
    let response;
    if (row) {
      response = row.principal === principal && row.payload_sha256 === req.payload_sha256 ? JSON.parse(row.result) : replayExisting(row, principal, req.payload_sha256);
    } else if ((response = principalRefusal(req.principal, req.evidence ?? null, { registry, identities, operators }))) {
      // only a verified principal may occupy an unused id; nothing is stored
      response = { outcome: "refused", reason: response, operation_id: req.operation_id };
    } else {
      response = { outcome: "closed", operation_id: req.operation_id };
      db.prepare("INSERT INTO operation (operation_id, principal, kind, payload_sha256, target_keys, incarnation, outcome, revision, result, recorded_at) VALUES (?, ?, ?, ?, '[]', ?, 'closed', NULL, ?, ?)").run(req.operation_id, principal, typeof req.kind === "string" ? req.kind : "close", req.payload_sha256, incarnation, JSON.stringify(response), nowIso);
      hooks?.beforeCommit?.();
    }
    db.exec("COMMIT");
    done = true;
    return response;
  } finally {
    if (!done) {
      try {
        db.exec("ROLLBACK");
      } catch {
        // already rolled back
      }
    }
  }
}

const unknown = (reason, extra = {}) => ({ status: "unknown", reason, ...extra });

/**
 * snapshot: the lineage at one workspace revision, read in one transaction so
 * the answer is one cut. A number is never replaced by head; `latest` is head
 * and sets head_revision. A revision from a superseded incarnation is served
 * as history (`historical: true`, no head).
 */
export function snapshotInDb(db, req, { incarnation: current }) {
  if (!req || typeof req !== "object") throw new BadRequest("request must be a JSON object");
  if (typeof req.workspace_key !== "string" || !WORKSPACE_KEY_RE.test(req.workspace_key)) throw new BadRequest("workspace_key must be plane:<workspace_uuid>");
  const at = req.at ?? "latest";
  if (at !== "latest" && (!Number.isInteger(at) || at < 0)) throw new BadRequest('at must be a revision number or "latest"');
  if (req.roots !== undefined && (!Array.isArray(req.roots) || req.roots.some((r) => typeof r !== "string" || !TICKET_KEY_RE.test(r)))) throw new BadRequest("roots must be ticket keys");
  if (req.ticket_key !== undefined && (typeof req.ticket_key !== "string" || !TICKET_KEY_RE.test(req.ticket_key))) throw new BadRequest("ticket_key must be a ticket key");
  const incarnation = req.incarnation ?? current;
  const ws = req.workspace_key;

  db.exec("BEGIN");
  try {
    const headRow = db.prepare("SELECT revision FROM workspace_head WHERE workspace_key = ?").get(ws);
    if (!headRow) return unknown("unknown_workspace", { incarnation: current, workspace_key: ws });
    const head = headRow.revision;
    const entry = incarnations(db).find((e) => e.incarnation === incarnation);
    if (!entry) return unknown("unknown_incarnation", { incarnation: current, workspace_key: ws });
    const base = entry.base?.[ws] ?? 0;
    const historical = incarnation !== current;
    let revision;
    if (historical) {
      if (at === "latest") return unknown("incarnation_superseded", { incarnation: current, requested_incarnation: incarnation, workspace_key: ws, head_revision: head });
      const end = entry.end?.[ws] ?? base;
      if (at < base || at > end) return unknown("revision_not_in_incarnation", { incarnation, workspace_key: ws });
      revision = at;
    } else {
      revision = at === "latest" ? head : at;
      if (revision > head) return { status: "pending", reason: "revision_not_committed", incarnation, revision, head_revision: head, workspace_key: ws, roots: [], history: [] };
      if (revision < base) return unknown("revision_not_in_incarnation", { incarnation, workspace_key: ws });
    }
    if (revision > 0 && revision > base) {
      const cut = db.prepare("SELECT incarnation FROM cut WHERE workspace_key = ? AND revision = ?").get(ws, revision);
      if (!cut || cut.incarnation !== incarnation) return unknown("revision_not_in_incarnation", { incarnation, workspace_key: ws });
    }
    let body;
    try {
      body = readCut(db, ws, revision, req);
      validateCuts(db, ws, revision);
    } catch (err) {
      if (err instanceof InvalidCut || err instanceof SyntaxError || err?.projectionIntegrity) {
        return unknown(err instanceof InvalidCut ? err.reason : err?.projectionIntegrity ? err.message : "malformed_evidence", { incarnation, revision, workspace_key: ws });
      }
      throw err;
    }
    const out = { status: "complete", incarnation, revision, head_revision: at === "latest" && !historical ? head : null, workspace_key: ws, ...body };
    if (historical) out.historical = true;
    return out;
  } finally {
    db.exec("COMMIT");
  }
}

class InvalidCut extends Error {
  constructor(reason) { super(reason); this.reason = reason; }
}

export const validEvidence = value => value !== null && typeof value === "object" && !Array.isArray(value) && ["source", "ref", "observed_at", "actor_member_uuid"].every(key => typeof value[key] === "string" && value[key].length > 0);

function evidence(raw) {
  const value = JSON.parse(raw);
  if (!validEvidence(value)) throw new InvalidCut("malformed_evidence");
  return value;
}

function readCut(db, ws, n, req) {
  const tickets = db.prepare("SELECT * FROM ticket WHERE workspace_key = ? AND created_rev <= ? ORDER BY ticket_key").all(ws, n);
  const edgeAt = db.prepare("SELECT parent_key, root_key FROM edge WHERE ticket_key = ? AND valid_from_rev <= ? AND (valid_to_rev IS NULL OR valid_to_rev > ?)");
  const aliasesAt = db.prepare("SELECT alias FROM ticket_alias WHERE ticket_key = ? AND valid_from_rev <= ? AND (valid_to_rev IS NULL OR valid_to_rev > ?) ORDER BY alias");
  const humanAt = db.prepare("SELECT human_root_after FROM history WHERE ticket_key = ? AND revision <= ? AND human_root_after IS NOT NULL ORDER BY revision DESC, seq DESC LIMIT 1");
  const rootRevAt = db.prepare("SELECT MAX(root_rev) AS r FROM root_version WHERE root_key = ? AND workspace_rev <= ?");

  const nodes = new Map();
  for (const t of tickets) {
    const edges = edgeAt.all(t.ticket_key, n, n);
    if (edges.length !== 1) throw new InvalidCut("missing_or_ambiguous_edge");
    const e = edges[0];
    nodes.set(t.ticket_key, {
      ticket: t,
      member: {
        ticket_key: t.ticket_key,
        project_uuid: t.project_uuid,
        parent_key: e.parent_key ?? null,
        origin: t.origin,
        origin_evidence: evidence(t.origin_evidence),
        aliases: aliasesAt.all(t.ticket_key, n, n).map((r) => r.alias),
        tombstoned_rev: t.tombstoned_rev != null && t.tombstoned_rev <= n ? t.tombstoned_rev : null,
      },
      root: e.root_key,
    });
  }
  // Validate the entire cut before selecting a branch: skipping an orphan or a
  // broken sibling would otherwise turn an incomplete tree into "complete".
  for (const [key, node] of nodes) {
    const root = nodes.get(node.root);
    if (!root || root.root !== node.root || root.member.parent_key !== null) throw new InvalidCut("invalid_root");
    const seen = new Set();
    let current = key;
    while (current !== node.root) {
      if (seen.has(current)) throw new InvalidCut("cycle");
      seen.add(current);
      const entry = nodes.get(current);
      if (!entry || entry.root !== node.root || !entry.member.parent_key) throw new InvalidCut("orphan_or_malformed_edge");
      current = entry.member.parent_key;
    }
    if (rootRevAt.get(node.root, n)?.r == null) throw new InvalidCut("missing_root_version");
  }
  if (req.ticket_key && !nodes.has(req.ticket_key)) throw new InvalidCut("unknown_ticket");
  if (req.roots && req.roots.some((key) => !nodes.has(key) || nodes.get(key).root !== key)) throw new InvalidCut("unknown_root");
  let wanted = null;
  if (req.roots) wanted = new Set(req.roots);
  if (req.ticket_key) {
    const node = nodes.get(req.ticket_key);
    wanted = new Set(node ? [node.root] : []);
  }
  const byRoot = new Map();
  for (const [key, node] of nodes) {
    if (wanted && !wanted.has(node.root)) continue;
    if (!byRoot.has(node.root)) byRoot.set(node.root, []);
    byRoot.get(node.root).push(node.member);
    void key;
  }
  const roots = [...byRoot.keys()].sort().map((rootKey) => {
    const rootNode = nodes.get(rootKey);
    return {
      root_key: rootKey,
      root_rev: rootRevAt.get(rootKey, n)?.r ?? null,
      human_root: Boolean(humanAt.get(rootKey, n)?.human_root_after ?? 0),
      origin: rootNode?.ticket.origin ?? null,
      origin_evidence: rootNode.member.origin_evidence,
      members: byRoot.get(rootKey),
    };
  });
  for (const root of roots) if (root.human_root && (root.origin !== "human" || !root.members.some(m => m.ticket_key === root.root_key && m.parent_key === null))) throw new InvalidCut("invalid_human_root");
  const memberKeys = new Set(roots.flatMap((r) => r.members.map((m) => m.ticket_key)));
  const history = db
    .prepare("SELECT revision, seq, ticket_key, change, old_parent, new_parent, old_root, new_root, actor, evidence FROM history WHERE workspace_key = ? AND revision <= ? ORDER BY revision, seq")
    .all(ws, n)
    .filter((h) => memberKeys.has(h.ticket_key))
    .map((h) => ({ ...h, evidence: evidence(h.evidence) }));
  return { roots, history };
}
