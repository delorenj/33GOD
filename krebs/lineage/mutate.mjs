// mutate: one lineage change, one cut (contract krebs-i19-authority/3,
// sections 2.1-2.3 and 3). Everything happens inside one BEGIN IMMEDIATE:
// replay lookup, validation, the cut, history, the operation row and the
// outbox rows commit together or not at all. A refusal is stored too, so its
// replay returns the same refusal. `conflict` is never stored.

import { CONTRACT, TICKET_KEY_RE, WORKSPACE_KEY_RE, eventId, isUuid, payloadSha256, workspaceOfTicket } from "./canonical.mjs";
import { operatorEvidence, principalRefusal, principalString, validPrincipalShape } from "./principal.mjs";
import { validEvidence, validOriginEvidence } from "./evidence.mjs";

export const KINDS = new Set(["create", "reparent", "root_claim", "root_release", "tombstone", "alias"]);
export const ORIGINS = new Set(["human", "agent", "crank", "unknown"]);

export const LINEAGE_TYPE = "bloodbank.ticket.lineage.updated";
export const PROVENANCE_TYPE = "bloodbank.ticket.provenance.recorded";
const subjectOf = (type) => type.replace(/^bloodbank\./, "bloodbank.evt.");

class Refusal extends Error {
  constructor(reason) {
    super(reason);
    this.reason = reason;
  }
}
const refuse = (reason) => {
  throw new Refusal(reason);
};

export class BadRequest extends Error {
  constructor(reason) {
    super(reason);
    this.reason = reason;
  }
}

/** Shape checks that never touch the store: a failure is exit 2 and writes nothing. */
export function validateMutateRequest(req) {
  if (!req || typeof req !== "object") throw new BadRequest("request must be a JSON object");
  if (!validPrincipalShape(req.principal)) throw new BadRequest("principal {agent_id, plane_member_uuid} is required");
  if (!isUuid(req.operation_id)) throw new BadRequest("operation_id must be a UUID");
  if (typeof req.workspace_key !== "string" || !WORKSPACE_KEY_RE.test(req.workspace_key)) throw new BadRequest("workspace_key must be plane:<workspace_uuid>");
  if (typeof req.incarnation !== "string" || !req.incarnation) throw new BadRequest("incarnation is required");
  if (!Number.isInteger(req.expected_revision) || req.expected_revision < 0) throw new BadRequest("expected_revision must be a non-negative integer");
  if (!KINDS.has(req.kind)) throw new BadRequest(`kind must be one of ${[...KINDS].join(", ")}`);
  if (!Array.isArray(req.targets) || req.targets.length !== 1 || !TICKET_KEY_RE.test(String(req.targets[0]))) throw new BadRequest("targets must hold exactly one ticket key plane:<workspace_uuid>:<issue_uuid>");
  if (workspaceOfTicket(req.targets[0]) !== req.workspace_key) throw new BadRequest("target ticket is not in workspace_key");
  if (req.parent_key != null && (typeof req.parent_key !== "string" || !TICKET_KEY_RE.test(req.parent_key))) throw new BadRequest("parent_key must be a ticket key or null");
  if (req.parent !== undefined) {
    const p = req.parent;
    if (!p || typeof p !== "object" || typeof p.present !== "boolean") throw new BadRequest("parent must be {present, value}");
    if (p.present && p.value !== null && (typeof p.value !== "string" || !TICKET_KEY_RE.test(p.value))) throw new BadRequest("parent.value must be a ticket key or null");
    if (req.parent_key !== undefined) throw new BadRequest("pass parent or parent_key, not both");
    if (req.kind !== "reparent") throw new BadRequest("parent is only valid for kind reparent");
  }
  if (req.kind === "create") {
    const t = req.ticket;
    if (!t || typeof t !== "object") throw new BadRequest("create needs ticket {project_uuid, origin}");
    if (typeof t.project_uuid !== "string" || !t.project_uuid) throw new BadRequest("ticket.project_uuid is required");
    if (!ORIGINS.has(t.origin)) throw new BadRequest(`ticket.origin must be one of ${[...ORIGINS].join(", ")}`);
    if (t.aliases !== undefined && (!Array.isArray(t.aliases) || t.aliases.some((a) => typeof a !== "string" || !a))) throw new BadRequest("ticket.aliases must be strings");
  }
  if (req.kind === "alias" && (typeof req.alias !== "string" || !req.alias)) throw new BadRequest("alias kind needs alias");
  if (req.evidence !== undefined && (req.evidence === null || typeof req.evidence !== "object" || Array.isArray(req.evidence))) throw new BadRequest("evidence must be an object");
  if (req.kind === "create" && req.ticket?.origin_evidence !== undefined && !validOriginEvidence(req.ticket.origin, req.ticket.origin_evidence)) throw new BadRequest("ticket.origin_evidence must contain source, ref, observed_at and actor_member_uuid, or be null for unknown origin");
  const hash = payloadSha256(req);
  if (req.payload_sha256 !== undefined && req.payload_sha256 !== hash) throw new BadRequest("payload_sha256 does not match the request");
  return hash;
}

/** The replay table for an existing operation row (section 3). */
export function replayExisting(row, principal, hash) {
  if (row.principal !== principal || row.payload_sha256 !== hash) return { outcome: "conflict", reason: "operation_id_reused", operation_id: row.operation_id };
  if (row.outcome === "closed") return { outcome: "refused", reason: "closed_operation", operation_id: row.operation_id };
  return JSON.parse(row.result);
}

function currentEdge(db, ticketKey) {
  return db.prepare("SELECT ticket_key, parent_key, root_key, valid_from_rev FROM edge WHERE ticket_key = ? AND valid_to_rev IS NULL").get(ticketKey);
}

function descendants(db, ticketKey) {
  const out = [];
  const children = db.prepare("SELECT ticket_key FROM edge WHERE parent_key = ? AND valid_to_rev IS NULL ORDER BY ticket_key");
  const queue = [ticketKey];
  while (queue.length) {
    const next = queue.shift();
    for (const r of children.all(next)) {
      out.push(r.ticket_key);
      queue.push(r.ticket_key);
    }
  }
  return out;
}

function rootRev(db, rootKey) {
  return db.prepare("SELECT MAX(root_rev) AS r FROM root_version WHERE root_key = ?").get(rootKey)?.r ?? null;
}

function liveTicket(db, ticketKey, workspaceKey) {
  const t = db.prepare("SELECT * FROM ticket WHERE ticket_key = ?").get(ticketKey);
  if (!t || t.workspace_key !== workspaceKey) refuse("unknown_ticket");
  if (t.tombstoned_rev != null) refuse("tombstoned");
  return t;
}

/**
 * Root bookkeeping for one cut. touch(root) advances an existing root once;
 * open(root) starts a root that did not exist; retire(root) ends one.
 */
class RootTouches {
  constructor(db) {
    this.db = db;
    this.map = new Map();
  }
  touch(root) {
    if (this.map.has(root)) return;
    const before = rootRev(this.db, root);
    this.map.set(root, { root_key: root, before_rev: before, after_rev: (before ?? 0) + 1 });
  }
  open(root) {
    const max = rootRev(this.db, root);
    this.map.set(root, { root_key: root, before_rev: null, after_rev: (max ?? 0) + 1 });
  }
  retire(root) {
    this.map.set(root, { root_key: root, before_rev: rootRev(this.db, root), after_rev: null });
  }
  vector() {
    return [...this.map.values()].sort((a, b) => (a.root_key < b.root_key ? -1 : a.root_key > b.root_key ? 1 : 0));
  }
}

/** Run one mutate inside an open DatabaseSync. ctx: {incarnation, registry, identities, operators, nowIso, hooks}. */
export function mutateInDb(db, req, hash, ctx) {
  const principal = principalString(req.principal);
  db.exec("BEGIN IMMEDIATE");
  let committed = false;
  try {
    const existing = db.prepare("SELECT * FROM operation WHERE operation_id = ?").get(req.operation_id);
    if (existing) {
      db.exec("COMMIT");
      committed = true;
      return { response: replayExisting(existing, principal, hash), replay: true };
    }
    const recordOperation = (outcome, revision, result) =>
      db
        .prepare("INSERT INTO operation (operation_id, principal, kind, payload_sha256, target_keys, incarnation, outcome, revision, result, recorded_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .run(req.operation_id, principal, req.kind, hash, JSON.stringify(req.targets), ctx.incarnation, outcome, revision, JSON.stringify(result), ctx.nowIso);

    if (req.incarnation !== ctx.incarnation) {
      // Section 3: wrong incarnation is unknown. Nothing is stored, so the id stays free
      // for the caller to ask again (or close) once it has read the new incarnation.
      db.exec("COMMIT");
      committed = true;
      return { response: { outcome: "unknown", reason: "wrong_incarnation", operation_id: req.operation_id, incarnation: ctx.incarnation }, replay: false };
    }
    let plan;
    try {
      plan = planCut(db, req, ctx);
    } catch (err) {
      if (!(err instanceof Refusal)) throw err;
      const result = { outcome: "refused", reason: err.reason, operation_id: req.operation_id };
      recordOperation("refused", null, result);
      ctx.hooks?.beforeCommit?.();
      db.exec("COMMIT");
      committed = true;
      ctx.hooks?.afterCommit?.();
      return { response: result, replay: false };
    }
    const result = applyCut(db, req, plan, ctx);
    recordOperation("committed", result.revision, result);
    writeOutbox(db, req, plan, result, ctx);
    ctx.hooks?.beforeCommit?.();
    db.exec("COMMIT");
    committed = true;
    ctx.hooks?.afterCommit?.();
    return { response: result, replay: false, committed: true };
  } finally {
    if (!committed) {
      try {
        db.exec("ROLLBACK");
      } catch {
        // already rolled back
      }
    }
  }
}

/** Validate against the store and work out every row the cut writes. Throws Refusal. */
function planCut(db, req, ctx) {
  const evidence = req.evidence ?? null;
  const principalWhy = principalRefusal(req.principal, evidence, ctx);
  if (principalWhy) refuse(principalWhy);
  if (!evidence || !evidence.actor_member_uuid || !evidence.source) refuse("evidence_missing_actor");
  if (!validEvidence(evidence)) refuse("evidence_incomplete"); // section 4: {source, ref, observed_at, actor_member_uuid}
  const head = db.prepare("SELECT revision FROM workspace_head WHERE workspace_key = ?").get(req.workspace_key);
  if (!head) refuse("unknown_workspace");
  if (head.revision !== req.expected_revision) refuse("stale_revision");
  const revision = head.revision + 1;
  const target = req.targets[0];
  const isOperator = operatorEvidence(evidence, ctx.operators);
  const roots = new RootTouches(db);
  const plan = { revision, roots, edges: [], history: [], ticketUpdates: [], newTicket: null, aliases: [], provenance: null };
  const hist = (row) => plan.history.push({ ticket_key: row.ticket_key, change: row.change, old_parent: row.old_parent ?? null, new_parent: row.new_parent ?? null, old_root: row.old_root ?? null, new_root: row.new_root ?? null, human_root_after: row.human_root_after ?? null, alias: row.alias });

  switch (req.kind) {
    case "create": {
      if (db.prepare("SELECT 1 FROM ticket WHERE ticket_key = ?").get(target)) refuse("duplicate_ticket");
      const parentKey = req.parent_key ?? null;
      let root = target;
      if (parentKey) {
        liveTicket(db, parentKey, req.workspace_key);
        root = currentEdge(db, parentKey).root_key;
        roots.touch(root);
      } else {
        roots.open(target);
      }
      const origin = req.ticket.origin;
      const originEvidence = req.ticket.origin_evidence === undefined ? evidence : req.ticket.origin_evidence;
      // A human origin needs operator evidence on the mutation AND on the creation record it cites, for the same member.
      if (origin === "human" && (!isOperator || !operatorEvidence(originEvidence, ctx.operators) || originEvidence.actor_member_uuid !== evidence.actor_member_uuid)) refuse("origin_unverified");
      const humanRoot = origin === "human" && !parentKey ? 1 : 0;
      plan.newTicket = { ticket_key: target, project_uuid: req.ticket.project_uuid, origin, origin_evidence: originEvidence, human_root: humanRoot };
      plan.edges.push({ ticket_key: target, parent_key: parentKey, root_key: root, close: false });
      for (const alias of [...new Set(req.ticket.aliases ?? [])]) {
        const current = db.prepare("SELECT ticket_key FROM ticket_alias WHERE workspace_key = ? AND alias = ? AND valid_to_rev IS NULL").get(req.workspace_key, alias);
        if (current) roots.touch(currentEdge(db, current.ticket_key).root_key);
        plan.aliases.push({ alias, ticket_key: target });
      }
      hist({ ticket_key: target, change: "create", new_parent: parentKey, new_root: root, human_root_after: humanRoot });
      plan.provenance = target;
      break;
    }
    case "reparent": {
      const t = liveTicket(db, target, req.workspace_key);
      let newParent;
      if (req.parent !== undefined) {
        if (!req.parent.present) refuse("no_assertion");
        newParent = req.parent.value;
      } else {
        if (req.parent_key === undefined) refuse("no_assertion");
        newParent = req.parent_key;
      }
      const cur = currentEdge(db, target);
      if ((cur.parent_key ?? null) === (newParent ?? null)) refuse("no_change");
      if (newParent) {
        liveTicket(db, newParent, req.workspace_key);
        if (newParent === target || descendants(db, target).includes(newParent)) refuse("cycle");
      }
      let humanRootAfter = null;
      if (t.human_root && newParent) {
        if (!isOperator) refuse("unauthorised_root_change");
        humanRootAfter = 0;
        plan.ticketUpdates.push({ ticket_key: target, human_root: 0 });
      }
      plan.provenance = target; // every committed parent assertion is a provenance fact (section 4)
      const oldRoot = cur.root_key;
      const newRoot = newParent ? currentEdge(db, newParent).root_key : target;
      plan.edges.push({ ticket_key: target, parent_key: newParent ?? null, root_key: newRoot, close: true });
      hist({ ticket_key: target, change: "reparent", old_parent: cur.parent_key, new_parent: newParent ?? null, old_root: oldRoot, new_root: newRoot, human_root_after: humanRootAfter });
      if (oldRoot === newRoot) {
        roots.touch(oldRoot);
      } else {
        if (oldRoot === target) roots.retire(oldRoot);
        else roots.touch(oldRoot);
        if (newRoot === target) roots.open(newRoot);
        else roots.touch(newRoot);
        for (const d of descendants(db, target)) {
          const e = currentEdge(db, d);
          plan.edges.push({ ticket_key: d, parent_key: e.parent_key, root_key: newRoot, close: true });
          hist({ ticket_key: d, change: "root_move", old_parent: e.parent_key, new_parent: e.parent_key, old_root: e.root_key, new_root: newRoot });
        }
      }
      break;
    }
    case "root_claim":
    case "root_release": {
      const t = liveTicket(db, target, req.workspace_key);
      if (!isOperator) refuse("unauthorised_root_change");
      const cur = currentEdge(db, target);
      if (cur.parent_key) refuse("not_root");
      const claim = req.kind === "root_claim";
      if (claim && t.origin !== "human") refuse("origin_not_human");
      if (Boolean(t.human_root) === claim) refuse("no_change");
      plan.ticketUpdates.push({ ticket_key: target, human_root: claim ? 1 : 0 });
      roots.touch(target);
      hist({ ticket_key: target, change: req.kind, old_parent: null, new_parent: null, old_root: target, new_root: target, human_root_after: claim ? 1 : 0 });
      plan.provenance = target;
      break;
    }
    case "tombstone": {
      liveTicket(db, target, req.workspace_key);
      const cur = currentEdge(db, target);
      plan.ticketUpdates.push({ ticket_key: target, tombstoned_rev: revision });
      roots.touch(cur.root_key);
      hist({ ticket_key: target, change: "tombstone", old_parent: cur.parent_key, new_parent: cur.parent_key, old_root: cur.root_key, new_root: cur.root_key });
      break;
    }
    case "alias": {
      liveTicket(db, target, req.workspace_key);
      const current = db.prepare("SELECT ticket_key FROM ticket_alias WHERE workspace_key = ? AND alias = ? AND valid_to_rev IS NULL").get(req.workspace_key, req.alias);
      if (current?.ticket_key === target) refuse("no_change");
      plan.aliases.push({ alias: req.alias, ticket_key: target, closeExisting: Boolean(current) });
      const cur = currentEdge(db, target);
      roots.touch(cur.root_key); // the root's member identity changed
      if (current) roots.touch(currentEdge(db, current.ticket_key).root_key);
      hist({ ticket_key: target, change: "alias", old_parent: cur.parent_key, new_parent: cur.parent_key, old_root: cur.root_key, new_root: cur.root_key, alias: req.alias });
      break;
    }
    default:
      refuse("unknown_kind");
  }
  return plan;
}

function applyCut(db, req, plan, ctx) {
  const { revision } = plan;
  const actor = req.principal.agent_id;
  const evidence = req.evidence;
  if (plan.newTicket) {
    const t = plan.newTicket;
    db.prepare("INSERT INTO ticket (ticket_key, workspace_key, project_uuid, origin, origin_evidence, human_root, created_rev) VALUES (?, ?, ?, ?, ?, ?, ?)").run(t.ticket_key, req.workspace_key, t.project_uuid, t.origin, JSON.stringify(t.origin_evidence), t.human_root, revision);
  }
  for (const u of plan.ticketUpdates) {
    if (u.human_root !== undefined) db.prepare("UPDATE ticket SET human_root = ? WHERE ticket_key = ?").run(u.human_root, u.ticket_key);
    if (u.tombstoned_rev !== undefined) db.prepare("UPDATE ticket SET tombstoned_rev = ? WHERE ticket_key = ?").run(u.tombstoned_rev, u.ticket_key);
  }
  for (const e of plan.edges) {
    if (e.close) db.prepare("UPDATE edge SET valid_to_rev = ? WHERE ticket_key = ? AND valid_to_rev IS NULL").run(revision, e.ticket_key);
    db.prepare("INSERT INTO edge (ticket_key, parent_key, root_key, valid_from_rev) VALUES (?, ?, ?, ?)").run(e.ticket_key, e.parent_key, e.root_key, revision);
  }
  for (const a of plan.aliases) {
    db.prepare("UPDATE ticket_alias SET valid_to_rev = ? WHERE workspace_key = ? AND alias = ? AND valid_to_rev IS NULL").run(revision, req.workspace_key, a.alias);
    db.prepare("INSERT INTO ticket_alias (workspace_key, alias, ticket_key, valid_from_rev) VALUES (?, ?, ?, ?)").run(req.workspace_key, a.alias, a.ticket_key, revision);
  }
  const rootVector = plan.roots.vector();
  for (const r of rootVector) {
    if (r.after_rev != null) db.prepare("INSERT INTO root_version (root_key, root_rev, workspace_rev) VALUES (?, ?, ?)").run(r.root_key, r.after_rev, revision);
  }
  db.prepare("UPDATE workspace_head SET revision = ? WHERE workspace_key = ?").run(revision, req.workspace_key);
  db.prepare("INSERT INTO cut (workspace_key, revision, incarnation, operation_id, committed_at, root_vector) VALUES (?, ?, ?, ?, ?, ?)").run(req.workspace_key, revision, ctx.incarnation, req.operation_id, ctx.nowIso, JSON.stringify(rootVector));
  const history = plan.history.map((h, seq) => {
    const rowEvidence = h.alias ? { ...evidence, alias: h.alias } : evidence;
    db.prepare("INSERT INTO history (workspace_key, revision, seq, ticket_key, change, old_parent, new_parent, old_root, new_root, actor, evidence, human_root_after) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").run(req.workspace_key, revision, seq, h.ticket_key, h.change, h.old_parent, h.new_parent, h.old_root, h.new_root, actor, JSON.stringify(rowEvidence), h.human_root_after);
    return { revision, seq, ticket_key: h.ticket_key, change: h.change, old_parent: h.old_parent, new_parent: h.new_parent, old_root: h.old_root, new_root: h.new_root, actor, evidence: rowEvidence };
  });
  return { outcome: "committed", operation_id: req.operation_id, workspace_key: req.workspace_key, incarnation: ctx.incarnation, revision, root_vector: rootVector, history };
}

function writeOutbox(db, req, plan, result, ctx) {
  const base = {
    contract: CONTRACT,
    operation_id: req.operation_id,
    workspace_key: req.workspace_key,
    incarnation: ctx.incarnation,
    revision: result.revision,
    evidence: req.evidence,
  };
  const rows = [{ type: LINEAGE_TYPE, ordering_key: `workspace:${req.workspace_key}`, data: { ...base, root_vector: result.root_vector, history: result.history } }];
  if (plan.provenance) {
    const t = db.prepare("SELECT ticket_key, origin, human_root FROM ticket WHERE ticket_key = ?").get(plan.provenance);
    const aliases = db.prepare("SELECT alias FROM ticket_alias WHERE ticket_key = ? AND valid_to_rev IS NULL ORDER BY alias").all(plan.provenance).map((r) => r.alias);
    rows.push({ type: PROVENANCE_TYPE, ordering_key: `ticket:${plan.provenance}`, data: { ...base, root_vector: result.root_vector, ticket: { ticket_key: t.ticket_key, aliases, origin: t.origin, human_root: Boolean(t.human_root) } } });
  }
  const insert = db.prepare("INSERT INTO outbox (event_id, type, subject, ordering_key, payload, workspace_key, revision) VALUES (?, ?, ?, ?, ?, ?, ?)");
  for (const r of rows) {
    const id = eventId(req.operation_id, r.type);
    const payload = { id, type: r.type, subject: subjectOf(r.type), ordering_key: r.ordering_key, correlationid: req.operation_id, causationid: req.causation_id ?? null, actor: { type: "agent", id: req.principal.agent_id }, data: r.data };
    insert.run(id, r.type, payload.subject, r.ordering_key, JSON.stringify(payload), req.workspace_key, result.revision);
  }
}
