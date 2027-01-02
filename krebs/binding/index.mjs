// Which ticket a native session's turns belong to: append-only rows over turn intervals (contract
// krebs-i19-authority/3, section 5). bindIn() is the one writer. `krebs authority bind` calls it with a complete
// assertion; binding/session.mjs calls it with what the hook hub saw.

import { CONTRACT, TICKET_KEY_RE, WORKSPACE_KEY_RE, eventId, isUuid, payloadSha256, workspaceOfTicket } from "../lineage/canonical.mjs";
import { validEvidence } from "../lineage/evidence.mjs";
import { resolve, withStore } from "../lineage/index.mjs";
import { replayExisting } from "../lineage/mutate.mjs";
import { principalRefusal, principalString, validPrincipalShape } from "../lineage/principal.mjs";
import { AuthorityUnavailable } from "../lineage/store.mjs";
import { parseBindingKey, resolveBinding } from "./resolve.mjs";

const TYPE = "bloodbank.ticket.binding.recorded";
const SOURCES = new Set(["explicit", "dispatch", "claim", "match", "correction", "inherited", "late_repair"]);
/** A person, or an agent acting on one, said which ticket it is. Nothing but a correction moves it. */
export const TIER1 = new Set(["explicit", "correction", "late_repair"]);

/** `session` is `<harness>:<native_session_id>`: one session, in however many processes it ran. */
const DDL = `
CREATE TABLE IF NOT EXISTS binding_turn_fact (
  binding_key TEXT NOT NULL, turn_seq INTEGER NOT NULL,
  session TEXT NOT NULL,
  submitted_at TEXT NOT NULL,
  event_id TEXT NOT NULL,
  origin TEXT NOT NULL,
  incarnation TEXT NOT NULL,
  PRIMARY KEY (binding_key, turn_seq)
);
CREATE INDEX IF NOT EXISTS binding_turn_session ON binding_turn_fact (session, submitted_at);
`;

const positive = (n) => Number.isSafeInteger(n) && n > 0;
const unknown = (reason) => ({ outcome: "unknown", reason });
export const sessionOf = (id) => `${id.harness}:${id.native_session_id}`;

/** Run fn inside one write transaction on the live store. An unreachable store answers unknown. */
export function transact(opts, fn) {
  const r = resolve(opts);
  try {
    return withStore(r, (db, incarnation) => {
      db.exec("BEGIN IMMEDIATE");
      let done = false;
      try {
        db.exec(DDL);
        const out = fn(db, { incarnation, registry: r.registry(), identities: r.identities(db), operators: r.operators(db), nowIso: r.nowIso() });
        opts.hooks?.beforeCommit?.();
        db.exec("COMMIT");
        done = true;
        return out;
      } finally {
        if (!done) db.exec("ROLLBACK");
      }
    });
  } catch (err) {
    if (err instanceof AuthorityUnavailable) return unknown(err.reason);
    throw err;
  }
}

export const rowsOf = (db, key) => db.prepare("SELECT * FROM binding WHERE binding_key = ? ORDER BY binding_rev").all(key).map((r) => ({ ...r, evidence: JSON.parse(r.evidence) }));
export const turnOf = (db, key, turn) => db.prepare("SELECT * FROM binding_turn_fact WHERE binding_key = ? AND turn_seq = ?").get(key, turn) ?? null;
export const latestTurn = (db, key) => db.prepare("SELECT MAX(turn_seq) AS n FROM binding_turn_fact WHERE binding_key = ?").get(key).n ?? 0;

// --- writing -------------------------------------------------------------------

function problemOf(req) {
  if (!req || !validPrincipalShape(req.principal)) return "principal required";
  if (!isUuid(req.operation_id)) return "operation_id must be UUID";
  if (!WORKSPACE_KEY_RE.test(req.workspace_key ?? "")) return "workspace_key invalid";
  if (!req.incarnation || typeof req.incarnation !== "string") return "incarnation required";
  if (!parseBindingKey(req.binding_key)) return "binding_key invalid";
  if (!validEvidence(req.evidence)) return "evidence incomplete";
  if (req.payload_sha256 !== undefined && req.payload_sha256 !== payloadSha256(req)) return "payload_sha256 mismatch";
  if (!SOURCES.has(req.source)) return "invalid source";
  if (req.ticket_key !== null && (!TICKET_KEY_RE.test(req.ticket_key ?? "") || workspaceOfTicket(req.ticket_key) !== req.workspace_key)) return "ticket_key invalid";
  if (req.predecessor_rev !== null && !positive(req.predecessor_rev)) return "predecessor_rev invalid";
  if (!positive(req.from_turn) || (req.to_turn !== null && (!positive(req.to_turn) || req.to_turn <= req.from_turn))) return "turn interval invalid";
  return null;
}

/** Why this row may not stand where it says, or null. `rows` is the key's history. */
function intervalRefusal(db, req, rows) {
  const e = req.evidence;
  const latest = latestTurn(db, req.binding_key);
  if (req.source === "inherited") {
    if (!parseBindingKey(req.parent_binding_key) || req.parent_binding_key === req.binding_key || e.verified_parent_edge !== true || !positive(e.parent_turn) || !positive(e.parent_binding_rev) || e.child_from_turn !== req.from_turn || e.child_to_turn !== req.to_turn) return "parent_edge_unverified";
    const parentRows = rowsOf(db, req.parent_binding_key);
    if (!parentRows.length || parentRows.some((r) => r.workspace_key !== req.workspace_key)) return "parent_binding_unavailable";
    const parent = resolveBinding({ binding_key: req.parent_binding_key, turn: e.parent_turn, as_of_binding_rev: e.parent_binding_rev }, parentRows);
    if (!turnOf(db, req.parent_binding_key, e.parent_turn) || !["bound", "unbound"].includes(parent.status) || parent.ticket_key !== req.ticket_key) return "parent_binding_mismatch";
    return null;
  }
  if (req.parent_binding_key != null) return "unexpected_parent";
  if (req.source === "late_repair") return req.from_turn === 1 && req.to_turn === 2 && e.first_turn === true ? null : "invalid_late_repair";
  if (req.source === "correction") return null;
  if (["dispatch", "claim"].includes(req.source) && (e.verified !== true || e.held !== true)) return "dispatch_or_claim_unverified";
  // A first binding starts at the newest turn, or at the turn whose own prompt it answers (5.5 rule 2).
  const answers = e.turn_event_id !== undefined && turnOf(db, req.binding_key, req.from_turn)?.event_id === e.turn_event_id;
  const independent = req.source === "explicit" && e.independent_child === true && req.from_turn > latest;
  if (req.to_turn !== null || !(answers || independent || req.from_turn === Math.max(1, latest))) return "invalid_initial_interval";
  const own = rows.filter((r) => r.source !== "inherited");
  if (own.some((r) => r.from_turn > req.from_turn)) return "later_binding_exists";
  // Somebody's word already covers the turn: changing it is a correction, from the next one on.
  if (req.source === "explicit" && req.from_turn > 1 && !independent && own.some((r) => TIER1.has(r.source)) && resolveBinding({ binding_key: req.binding_key, turn: req.from_turn }, rows).status !== "unbound") return "invalid_initial_interval";
  return null;
}

/** Append one row in the caller's transaction: {response, committed}. */
export function bindIn(db, ctx, req) {
  const problem = problemOf(req);
  if (problem) return { response: { outcome: "bad_request", reason: problem } };
  if (req.incarnation !== ctx.incarnation) return { response: unknown("wrong_incarnation") };
  const why = principalRefusal(req.principal, req.evidence, ctx) ?? (req.evidence.actor_member_uuid !== req.principal.plane_member_uuid ? "evidence_actor_mismatch" : null);
  if (why) return { response: { outcome: "refused", reason: why } };
  const hash = payloadSha256(req);
  const principal = principalString(req.principal);
  const prior = db.prepare("SELECT * FROM operation WHERE operation_id = ?").get(req.operation_id);
  if (prior) return { response: replayExisting(prior, principal, hash) };
  const store = (outcome, response, revision = null) => db.prepare("INSERT INTO operation (operation_id, principal, kind, payload_sha256, target_keys, incarnation, outcome, revision, result, recorded_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").run(req.operation_id, principal, "bind", hash, JSON.stringify([req.binding_key]), ctx.incarnation, outcome, revision, JSON.stringify(response), ctx.nowIso);
  const refuse = (reason) => {
    const response = { outcome: "refused", reason, operation_id: req.operation_id };
    store("refused", response);
    return { response };
  };
  const head = db.prepare("SELECT revision FROM workspace_head WHERE workspace_key = ?").get(req.workspace_key);
  if (!head) return { response: unknown("unknown_workspace") };
  const rows = rowsOf(db, req.binding_key);
  if (rows.some((r) => r.workspace_key !== req.workspace_key)) return { response: { outcome: "conflict", reason: "workspace_mismatch" } };
  const max = rows.at(-1)?.binding_rev ?? null;
  if (req.predecessor_rev !== max) return { response: { outcome: "conflict", reason: "stale_predecessor" } };
  if (req.ticket_key !== null && !db.prepare("SELECT 1 FROM ticket WHERE ticket_key = ? AND workspace_key = ? AND tombstoned_rev IS NULL").get(req.ticket_key, req.workspace_key)) return refuse("unknown_ticket");
  const refusal = intervalRefusal(db, req, rows);
  if (refusal) return refuse(refusal);
  const id = parseBindingKey(req.binding_key);
  const certified = req.evidence.certified === true;
  if (req.source === "correction") {
    const latest = latestTurn(db, req.binding_key);
    if (!latest || !certified || req.from_turn !== latest + 1 || req.to_turn !== null) return { response: unknown("uncertified_turn") };
  } else if (id.session_incarnation !== "uncertified" && !certified) return { response: unknown("uncertified_identity_or_order") };
  // Two people's words about the same first turn, in no known order, are a conflict, not a choice.
  const contested = req.source === "explicit" && req.from_turn === 1 && req.evidence.ordered !== true && rows.some((r) => r.source === "explicit" && r.from_turn === 1 && r.ticket_key !== null && r.ticket_key !== req.ticket_key);
  const ticket = contested ? null : req.ticket_key;
  const rev = (max ?? 0) + 1;
  const parent = req.parent_binding_key ?? null;
  db.prepare("INSERT INTO binding VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").run(req.binding_key, rev, req.workspace_key, ticket, req.source, max, req.from_turn, req.to_turn, parent, JSON.stringify(req.evidence), req.operation_id);
  const response = { outcome: "committed", operation_id: req.operation_id, binding_rev: rev, from_turn: req.from_turn, to_turn: req.to_turn };
  store("committed", response, head.revision);
  const payload = {
    id: eventId(req.operation_id, TYPE), type: TYPE, subject: "bloodbank.evt.ticket.binding.recorded", ordering_key: `binding:${req.binding_key}`,
    correlationid: req.operation_id, causationid: req.causation_id ?? null, actor: { type: "agent", id: req.principal.agent_id },
    data: {
      contract: CONTRACT, operation_id: req.operation_id, workspace_key: req.workspace_key, incarnation: ctx.incarnation, revision: head.revision, evidence: req.evidence,
      binding: { binding_key: req.binding_key, ...id, binding_rev: rev, predecessor_rev: max, ticket_key: ticket, source: req.source, from_turn: req.from_turn, to_turn: req.to_turn, parent_binding_key: parent },
    },
  };
  db.prepare("INSERT INTO outbox (event_id, type, subject, ordering_key, payload, workspace_key, revision) VALUES (?, ?, ?, ?, ?, ?, ?)").run(payload.id, TYPE, payload.subject, payload.ordering_key, JSON.stringify(payload), req.workspace_key, head.revision);
  return { response, committed: true };
}

export function bindDetailed(req, opts = {}) {
  const problem = problemOf(req);
  if (problem) return { response: { outcome: "bad_request", reason: problem } };
  const d = transact(opts, (db, ctx) => bindIn(db, ctx, req));
  return d.response ? d : { response: d };
}
export const bind = (req, opts = {}) => bindDetailed(req, opts).response;

// --- reading -------------------------------------------------------------------

/** What one turn resolves to. `turn` may be "current", the last observed one. */
export function binding(req, opts = {}) {
  const id = req ? parseBindingKey(req.binding_key) : null;
  if (!id) return { status: "unknown", reason: "unsupported_identity" };
  if (id.session_incarnation === "uncertified") return { status: "unknown", reason: "uncertified_identity" };
  const out = transact(opts, (db, ctx) => {
    if (req.incarnation !== undefined && req.incarnation !== ctx.incarnation) return { status: "unknown", reason: "wrong_incarnation" };
    const latest = latestTurn(db, req.binding_key);
    const turn = req.turn === "current" ? latest : req.turn;
    if (positive(turn) && turn > latest) return { status: "pending", reason: "turn_not_observed" };
    return resolveBinding({ ...req, turn }, rowsOf(db, req.binding_key));
  });
  return out.outcome === "unknown" ? { status: "unknown", reason: out.reason } : out;
}
