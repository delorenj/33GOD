// krebs/start: the one agent-start decision (contract krebs-i19-authority/3,
// section 6; plan: _bmad-output/planning-artifacts/i19-lineage-binding/start-decisions-plan.md).
//
// start() decides inside one BEGIN IMMEDIATE and stores and publishes what it
// decided. startReceipt() and startReconcile() say what Plane then did with a
// permitted start, from Plane's own activity list. `unknown` is never stored as
// a decision: the operation id stays free and the caller re-reads and asks again.
//
// This is read-decide-write-verify, not a fence: Plane has no conditional write.

import { readFileSync } from "node:fs";
import { CONTRACT, TICKET_KEY_RE, eventId, isUuid, payloadSha256, workspaceOfTicket } from "../lineage/canonical.mjs";
import { resolve, withStore } from "../lineage/index.mjs";
import { replayExisting } from "../lineage/mutate.mjs";
import { principalRefusal, principalString, validPrincipalShape } from "../lineage/principal.mjs";
import { AuthorityUnavailable } from "../lineage/store.mjs";
import { validEvidence } from "../lineage/evidence.mjs";

export const START_TYPE = "bloodbank.ticket.start_decision.recorded";
export const POINTS = Object.freeze([1, 2, 3, 5, 8, 13, 21]);
/** A hold a person or a blocker put there. `agent:failed` is the tick's own guard, not this one. */
export const HOLDS = Object.freeze(["lifecycle:human", "lifecycle:needs-input", "lifecycle:blocked"]);
/** The label a start adds in the same PATCH as the state, so its activity row is the start's own. */
const WORKING = "agent:working";
/** Agents that may ask for another agent's start: the same relay lineage/reconcile.mjs uses. */
export const RELAY_AGENT = "33god-pm";
/** Plane answers a PATCH in well under a second; after this an edit that left no trace did not happen. */
export const SETTLE_MS = 15 * 60_000;

const DDL = `
CREATE INDEX IF NOT EXISTS start_decision_open ON start_decision (ticket_key) WHERE provider_outcome IN ('in_flight','unknown');
CREATE TABLE IF NOT EXISTS native_start (
  activity_id TEXT PRIMARY KEY,
  ticket_key TEXT NOT NULL,
  actor_member_uuid TEXT NOT NULL,
  from_state TEXT, to_state TEXT NOT NULL,
  started_at TEXT NOT NULL,
  disposition TEXT NOT NULL CHECK (disposition IN ('operator','recorded','parked')),
  recorded_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS start_watch (ticket_key TEXT PRIMARY KEY, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS start_hold_due (ticket_key TEXT PRIMARY KEY, activity_id TEXT NOT NULL);
`;

const bad = (reason) => ({ outcome: "bad_request", reason });
const unknown = (reason, extra = {}) => ({ outcome: "unknown", decision: "unknown", reason, reasons: [reason], ...extra });
const ms = (v) => (typeof v === "string" ? Date.parse(v) : Number.NaN);
const strings = (v) => Array.isArray(v) && v.every((x) => typeof x === "string");

/** start/policy.json, or opts.policy. An unreadable file throws: a policy nobody can read is not "no policy". */
export function startPolicy(opts = {}) {
  const raw = opts.policy ?? JSON.parse(readFileSync(new URL("./policy.json", import.meta.url), "utf8"));
  const cutover = raw.cutover ?? null;
  if (!Number.isInteger(raw.version) || (cutover !== null && !Number.isFinite(ms(cutover)))) throw new Error("start policy needs an integer version and a cutover that is an ISO time or null");
  return { version: raw.version, cutover, policy_rev: `krebs-start/${raw.version};cutover=${cutover ?? "none"}` };
}

/** Is the cutover in force at this moment? */
export const cutoverInForce = (policy, nowMs) => policy.cutover !== null && nowMs >= ms(policy.cutover);
/** Does the cutover cover a ticket created then? One whose creation time is missing is covered. */
export const coveredByCutover = (policy, createdAt) => policy.cutover !== null && !(ms(createdAt) < ms(policy.cutover));

/** Effort points of a provider `estimate_point`: a number, "3", or Plane's expanded {value}. Anything else is null. */
export function pointsOf(raw) {
  const value = raw && typeof raw === "object" ? raw.value : raw;
  const n = typeof value === "string" && /^\d+$/.test(value.trim()) ? Number(value) : value;
  return POINTS.includes(n) ? n : null;
}

/** Run fn inside one write transaction on the live store. An unreachable store answers unknown. */
function transact(opts, fn) {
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

// --- reading the lineage -------------------------------------------------------

const edgeOf = (db, key) => db.prepare("SELECT e.parent_key, t.tombstoned_rev FROM edge e JOIN ticket t USING (ticket_key) WHERE e.ticket_key = ? AND e.valid_to_rev IS NULL").get(key);

function ancestorsOf(db, key) {
  const out = [];
  for (let at = edgeOf(db, key)?.parent_key; at; at = edgeOf(db, at)?.parent_key) out.push(at);
  return out;
}

const childrenOf = (db, key) =>
  db.prepare("SELECT e.ticket_key FROM edge e JOIN ticket t USING (ticket_key) WHERE e.parent_key = ? AND e.valid_to_rev IS NULL AND t.tombstoned_rev IS NULL ORDER BY e.ticket_key").all(key).map((r) => r.ticket_key);

/**
 * What a caller needs to build a start request: the head, the ticket's family
 * there, the parent of each key in `keys` (absent = not registered), how many
 * permitted starts of this ticket are already settled, and `people`: who the
 * authority knows as `actor` and as operators. A refusal rests on those too.
 */
export function lineageView({ workspace_key, ticket_key, keys = [], actor = null }, opts = {}) {
  return transact(opts, (db, ctx) => {
    const head = db.prepare("SELECT revision FROM workspace_head WHERE workspace_key = ?").get(workspace_key);
    if (!head) return unknown("unknown_workspace");
    const parents = {};
    for (const key of new Set([ticket_key, ...keys])) {
      const edge = edgeOf(db, key);
      if (edge) parents[key] = edge.parent_key ?? null;
    }
    const settled = db.prepare("SELECT COUNT(*) AS n FROM start_decision WHERE ticket_key = ? AND provider_outcome IN ('confirmed','not_applied')").get(ticket_key).n;
    return { outcome: "ok", incarnation: ctx.incarnation, revision: head.revision, parents, ancestors: ancestorsOf(db, ticket_key), children: childrenOf(db, ticket_key), settled, people: { actor_known: Boolean(ctx.registry?.has(actor)), operators: [...ctx.operators].sort() } };
  });
}

// --- deciding ------------------------------------------------------------------

function startProblem(req) {
  if (!req || typeof req !== "object") return "request must be a JSON object";
  if (!validPrincipalShape(req.principal)) return "principal {agent_id, plane_member_uuid} is required";
  if (!isUuid(req.operation_id)) return "operation_id must be a UUID";
  if (typeof req.ticket_key !== "string" || !TICKET_KEY_RE.test(req.ticket_key)) return "ticket_key must be plane:<workspace_uuid>:<issue_uuid>";
  if (typeof req.actor !== "string" || !req.actor) return "actor is required";
  if (typeof req.to_state !== "string" || !req.to_state.trim()) return "to_state is required";
  if (req.evidence !== undefined && !validEvidence(req.evidence)) return "evidence must be {source, ref, observed_at, actor_member_uuid}";
  const p = req.provider_read;
  if (!p || typeof p !== "object") return "provider_read is required";
  if (!Number.isInteger(p.lineage_revision) || p.lineage_revision < 0) return "provider_read.lineage_revision must be a non-negative integer";
  if (!Number.isFinite(ms(p.read_at))) return "provider_read.read_at must be a time";
  const i = p.issue;
  if (!i || i.ticket_key !== req.ticket_key) return "provider_read.issue must be the ticket";
  if (!Number.isFinite(ms(i.updated_at)) || typeof i.state !== "string" || !i.state.trim()) return "provider_read.issue needs updated_at and state";
  if (!Array.isArray(p.children) || p.children.some((c) => typeof c?.ticket_key !== "string")) return "provider_read.children must be a list of tickets";
  if (!Array.isArray(p.ancestors) || p.ancestors.some((a) => typeof a?.ticket_key !== "string")) return "provider_read.ancestors must be a list of tickets";
  if ([i, ...p.ancestors].some((t) => !strings(t.labels) || !strings(t.assignees))) return "labels and assignees must be lists of strings on the issue and every ancestor";
  const e = req.expected;
  if (e !== undefined && (!e || typeof e !== "object" || typeof e.to_state_id !== "string" || !e.to_state_id || typeof e.writer_member_uuid !== "string" || !e.writer_member_uuid || !strings(e.labels) || !strings(e.assignees))) return "expected must be {to_state_id, writer_member_uuid, labels[], assignees[]}";
  if (req.payload_sha256 !== undefined && req.payload_sha256 !== payloadSha256(req)) return "payload_sha256 does not match the request";
  return null;
}

const sameSet = (a, b) => a.length === b.length && new Set([...a, ...b]).size === a.length;

/** start, also saying whether this call stored a new decision (the CLI publishes after one). */
export function startDetailed(req, opts = {}) {
  const problem = startProblem(req);
  if (problem) return { response: bad(problem) };
  const policy = startPolicy(opts);
  const hash = payloadSha256(req);
  const workspace = workspaceOfTicket(req.ticket_key);
  const read = req.provider_read;
  const say = (reason, detail) => ({ response: unknown(reason, { operation_id: req.operation_id, policy_rev: policy.policy_rev, ...(detail ? { detail } : {}) }) });
  const out = transact(opts, (db, ctx) => {
    const existing = db.prepare("SELECT * FROM operation WHERE operation_id = ?").get(req.operation_id);
    if (existing) return { response: replayExisting(existing, principalString(req.principal), hash), replay: true };
    if (req.incarnation !== undefined && req.incarnation !== ctx.incarnation) return say("wrong_incarnation");
    const evidence = req.evidence ?? { source: "plane_read", ref: `${req.ticket_key}@${read.issue.updated_at}`, observed_at: read.read_at, actor_member_uuid: req.principal.plane_member_uuid };
    const why = principalRefusal(req.principal, evidence, ctx);
    if (why) return say("uncertified_actor", why);
    if (req.principal.agent_id !== req.actor && req.principal.agent_id !== RELAY_AGENT) return say("uncertified_actor", "only the relay agent asks for another agent's start");

    const head = db.prepare("SELECT revision FROM workspace_head WHERE workspace_key = ?").get(workspace);
    const ticket = db.prepare("SELECT * FROM ticket WHERE ticket_key = ? AND tombstoned_rev IS NULL").get(req.ticket_key);
    if (!head || !ticket) return say("stale_lineage", "the ticket is not registered");
    if (read.lineage_revision !== head.revision) return say("stale_lineage", `head is ${head.revision}`);
    if (!sameSet(read.ancestors.map((a) => a.ticket_key), ancestorsOf(db, req.ticket_key))) return say("stale_lineage", "ancestors differ");

    const reasons = [];
    const advisories = [];
    const children = childrenOf(db, req.ticket_key);
    if (!ctx.registry?.has(req.actor)) reasons.push("actor_unknown");
    if (!sameSet(read.children.map((c) => c.ticket_key), children)) reasons.push("children_mismatch");
    if ([read.issue, ...read.ancestors].some((t) => t.labels.some((l) => HOLDS.includes(l)) || t.assignees.some((a) => ctx.operators.has(a)))) reasons.push("held");
    if (!children.length && !read.children.length && pointsOf(read.issue.estimate_point) === null) {
      (coveredByCutover(policy, read.issue.created_at) ? reasons : advisories).push("estimate_missing");
    }
    if (db.prepare("SELECT 1 FROM start_decision WHERE ticket_key = ? AND provider_outcome IN ('in_flight','unknown')").get(req.ticket_key)) reasons.push("start_in_flight");

    const decision = reasons.length ? "refused" : "permitted";
    const writer = req.writer ?? req.principal.agent_id;
    const transition = { from_state: read.issue.state, to_state: req.to_state, updated_at: read.issue.updated_at };
    const response = {
      outcome: reasons.length ? "refused" : "committed",
      operation_id: req.operation_id,
      decision,
      reasons,
      ...(reasons.length ? { reason: reasons[0] } : {}),
      advisories,
      policy_rev: policy.policy_rev,
      ticket_key: req.ticket_key,
      incarnation: ctx.incarnation,
      revision: head.revision,
    };
    db.prepare("INSERT INTO operation (operation_id, principal, kind, payload_sha256, target_keys, incarnation, outcome, revision, result, recorded_at) VALUES (?, ?, 'start', ?, ?, ?, ?, ?, ?, ?)")
      .run(req.operation_id, principalString(req.principal), hash, JSON.stringify([req.ticket_key]), ctx.incarnation, response.outcome, head.revision, JSON.stringify(response), ctx.nowIso);
    db.prepare("INSERT INTO start_decision (operation_id, ticket_key, actor, decision, reasons, inputs, policy_rev, writer, provider_transition, provider_outcome) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(req.operation_id, req.ticket_key, req.actor, decision, JSON.stringify(reasons), JSON.stringify({ provider_read: read, advisories, evidence, ...(req.expected ? { expected: req.expected } : {}) }), policy.policy_rev, writer, JSON.stringify(transition), decision === "permitted" ? "in_flight" : "none");

    const id = eventId(req.operation_id, START_TYPE);
    const subject = START_TYPE.replace(/^bloodbank\./, "bloodbank.evt.");
    const aliases = db.prepare("SELECT alias FROM ticket_alias WHERE ticket_key = ? AND valid_to_rev IS NULL ORDER BY alias").all(req.ticket_key).map((r) => r.alias);
    const data = {
      contract: CONTRACT, operation_id: req.operation_id, workspace_key: workspace, incarnation: ctx.incarnation, revision: head.revision, evidence,
      ticket: { ticket_key: req.ticket_key, aliases, origin: ticket.origin, human_root: Boolean(ticket.human_root) },
      decision: { decision, reasons, policy_rev: policy.policy_rev, writer, provider_transition: transition, actor: req.actor, ...(advisories.length ? { advisories } : {}) },
    };
    const payload = { id, type: START_TYPE, subject, ordering_key: `ticket:${req.ticket_key}`, correlationid: req.operation_id, causationid: req.causation_id ?? null, actor: { type: "agent", id: req.principal.agent_id }, data };
    db.prepare("INSERT INTO outbox (event_id, type, subject, ordering_key, payload, workspace_key, revision) VALUES (?, ?, ?, ?, ?, ?, ?)").run(id, START_TYPE, subject, payload.ordering_key, JSON.stringify(payload), workspace, head.revision);
    return { response, committed: true };
  });
  return out.response ? out : { response: { ...out, operation_id: req.operation_id, policy_rev: policy.policy_rev } };
}

export const start = (req, opts = {}) => startDetailed(req, opts).response;

// --- what Plane did with it ------------------------------------------------------

/** An edit that would have changed the decision. Plane names the estimate field differently by version. */
const material = (row) => ["state", "labels", "assignees", "parent"].includes(row.field) || String(row.field ?? "").startsWith("estimate");
const idOf = (v) => (v && typeof v === "object" ? v.id : v) ?? null;

/**
 * Read a provider receipt against one permitted decision. Pure.
 *
 * receipt: {writer_member_uuid, patch: "applied"|"refused"|"unknown", to_state_id?,
 *   issue: {state} | null, issue_missing?, activities: [Plane rows] | null}
 * lastActivityAt: the newest activity row the caller had read before it asked
 * (provider_read.last_activity_at), when it read them.
 * expected: what the caller said its PATCH writes beside the state (see `start`).
 * Returns {provider_outcome, why, activity_id?, ended_by?}. `in_flight` means the
 * activity does not prove anything yet; `unknown` means it proves another writer
 * edited the ticket between the read and the PATCH.
 */
export function judgeReceipt({ transition, decidedAt, lastActivityAt = null, expected = null }, receipt, { operators, nowMs }) {
  if (receipt.patch === "refused") return { provider_outcome: "not_applied", why: "plane_refused" };
  if (receipt.issue_missing === true) return { provider_outcome: "not_applied", why: "ticket_gone" };
  if (!Array.isArray(receipt.activities)) return { provider_outcome: "in_flight", why: "activity_unreadable" };
  const readMs = ms(transition.updated_at);
  // Plane writes an edit's rows a moment after the edit sets updated_at, so the rows of the last edit we
  // read look newer than the read. The newest row read before the decision settles it; without one, the epoch does.
  const lastMs = ms(lastActivityAt);
  const toTarget = (r) => r.field === "state" && (receipt.to_state_id ? r.new_identifier === receipt.to_state_id : r.new_value === transition.to_state);
  const before = (r) => {
    const at = ms(r.created_at);
    if (!(at > readMs)) return true;
    // The ticket was not in the target state when it was read, so a move there is never the edit we read.
    return Number.isFinite(lastMs) ? at <= lastMs : !toTarget(r) && Number(r.epoch) * 1000 <= readMs && at < readMs + 5000;
  };
  const rows = receipt.activities.filter((r) => r && !before(r)).map((r) => ({ ...r, member: idOf(r.actor), at: ms(r.created_at) })).sort((a, b) => a.at - b.at);
  const own = rows.find((r) => toTarget(r) && r.member === receipt.writer_member_uuid);
  if (own) {
    // Same member and same second is not enough: the operator's own edits carry the tick's member. `epoch` is when
    // the edit was made, so an earlier edit still counts when Plane logs it after ours.
    const named = (r, list) => [r.new_identifier, r.old_identifier, r.new_value, r.old_value].some((v) => v && list.includes(v));
    const inPatch = (r) => (r.field === "labels" ? (expected ? named(r, expected.labels) : r.new_value === WORKING) : r.field === "assignees" && named(r, expected?.assignees ?? []));
    const ofThisPatch = (r) => r === own || (r.member === own.member && r.epoch === own.epoch && inPatch(r));
    const others = rows.filter((r) => material(r) && !ofThisPatch(r) && (r.at <= own.at || Number(r.epoch) < Number(own.epoch)));
    const moved = rows.find((r) => r.field === "state" && r.at > own.at);
    if (!others.length) return { provider_outcome: "confirmed", why: "activity_shows_this_start", activity_id: own.id };
    if (moved) return { provider_outcome: "confirmed", why: "moved_on_since", activity_id: own.id, ended_by: moved.member };
    return { provider_outcome: "unknown", why: "another_writer", activity_id: own.id, other_fields: [...new Set(others.map((r) => r.field))] };
  }
  const operatorMove = rows.find((r) => r.field === "state" && operators.has(r.member));
  if (operatorMove) return { provider_outcome: "not_applied", why: "operator_moved_it", activity_id: operatorMove.id, ended_by: operatorMove.member };
  const elsewhere = receipt.issue && (receipt.to_state_id ? idOf(receipt.issue.state) !== receipt.to_state_id : receipt.issue.state !== transition.to_state);
  if (elsewhere && nowMs - ms(decidedAt) >= SETTLE_MS) return { provider_outcome: "not_applied", why: "no_trace_of_this_start" };
  return { provider_outcome: "in_flight", why: "no_activity_yet" };
}

function settle(req, opts, { final }) {
  if (!isUuid(req?.operation_id)) return bad("operation_id must be a UUID");
  const receipt = req.provider_receipt;
  if (!receipt || typeof receipt !== "object" || typeof receipt.writer_member_uuid !== "string" || !receipt.writer_member_uuid) return bad("provider_receipt needs writer_member_uuid");
  if (!["applied", "refused", "unknown"].includes(receipt.patch)) return bad("provider_receipt.patch must be applied, refused or unknown");
  return transact(opts, (db, ctx) => {
    const row = db.prepare("SELECT s.*, o.recorded_at FROM start_decision s JOIN operation o USING (operation_id) WHERE s.operation_id = ?").get(req.operation_id);
    const answer = (provider_outcome, extra = {}) => ({ outcome: provider_outcome === "unknown" ? "unknown" : "ok", operation_id: req.operation_id, provider_outcome, ...extra });
    if (!row) return unknown("no_operation_row", { operation_id: req.operation_id });
    if (row.decision !== "permitted") return { outcome: "refused", reason: "not_permitted", operation_id: req.operation_id };
    if (["confirmed", "not_applied"].includes(row.provider_outcome)) return answer(row.provider_outcome, { why: JSON.parse(row.provider_receipt).why, replay: true });
    const inputs = JSON.parse(row.inputs);
    const verdict = judgeReceipt({ transition: JSON.parse(row.provider_transition), decidedAt: row.recorded_at, lastActivityAt: inputs.provider_read.last_activity_at, expected: inputs.expected }, receipt, { operators: ctx.operators, nowMs: ms(ctx.nowIso) });
    let next = verdict.provider_outcome;
    if (next === "in_flight" && (final || row.provider_outcome === "unknown")) next = "unknown";
    // A reconcile only ever moves a start to a settled outcome. Saying "unknown" is the receipt's job.
    if (!final && next === "unknown") return answer(row.provider_outcome, { why: verdict.why, proven: false, ...(verdict.other_fields ? { other_fields: verdict.other_fields } : {}) });
    const { activities, ...rest } = receipt;
    db.prepare("UPDATE start_decision SET provider_outcome = ?, provider_receipt = ? WHERE operation_id = ?").run(next, JSON.stringify({ ...rest, ...verdict, provider_outcome: next, activity_rows: activities?.length ?? null, recorded_at: ctx.nowIso }), req.operation_id);
    return answer(next, { why: verdict.why, ...(verdict.ended_by ? { ended_by: verdict.ended_by } : {}) });
  });
}

/** The writer's receipt for its own PATCH. What the activity does not prove is `unknown`, and keeps the guard. */
export const startReceipt = (req, opts = {}) => settle(req, opts, { final: true });
/** A later look at the same start. Moves `in_flight` or `unknown` to a settled outcome, or changes nothing. */
export const startReconcile = (req, opts = {}) => settle(req, opts, { final: false });

/**
 * Permitted starts not settled yet on one board, oldest first. `expected` is what the start's own PATCH writes,
 * and by whom: the last receipt's writer when there is one (a PATCH can fall back to another key).
 */
export function openStarts({ project_uuid }, opts = {}) {
  const out = transact(opts, (db) => ({
    starts: db.prepare("SELECT s.operation_id, s.ticket_key, s.provider_outcome, s.provider_transition, s.provider_receipt, s.inputs, s.actor, o.recorded_at FROM start_decision s JOIN operation o USING (operation_id) JOIN ticket t USING (ticket_key) WHERE s.provider_outcome IN ('in_flight','unknown') AND t.project_uuid = ? ORDER BY o.recorded_at").all(project_uuid)
      .map(({ inputs, provider_receipt, ...r }) => {
        const expected = JSON.parse(inputs).expected ?? null;
        const writer = provider_receipt ? JSON.parse(provider_receipt).writer_member_uuid : null;
        return { ...r, provider_transition: JSON.parse(r.provider_transition), expected: expected && writer ? { ...expected, writer_member_uuid: writer } : expected };
      }),
  }));
  return out.starts ?? [];
}

/** Is this permitted start still waiting for what became of it? An authority that cannot say throws. */
export function isOpenStart(operation_id, opts = {}) {
  const out = transact(opts, (db) => ({ row: db.prepare("SELECT provider_outcome FROM start_decision WHERE operation_id = ?").get(operation_id) ?? null }));
  if (!("row" in out)) throw new Error(out.reason ?? "the lineage authority did not answer");
  return ["in_flight", "unknown"].includes(out.row?.provider_outcome);
}

// --- starts nobody asked about -----------------------------------------------------

/** The tickets among {ticket_key, updated_at} whose activity has not been read at this version. */
export function unwatched(tickets, opts = {}) {
  const out = transact(opts, (db) => {
    const seen = db.prepare("SELECT updated_at FROM start_watch WHERE ticket_key = ?");
    return { rows: tickets.filter((t) => seen.get(t.ticket_key)?.updated_at !== t.updated_at) };
  });
  return out.rows ?? [];
}

/**
 * Record every move of one ticket into a started state that has no decision of
 * ours behind it. The operator's are exempt. Only tickets the cutover covers are
 * `parked`: they stay in holdsDue() until the caller says holdDone(). The rest
 * are `recorded`. Nothing is reversed.
 */
export function recordNativeStarts({ ticket_key, updated_at, created_at, activities, started_state_ids, since }, opts = {}) {
  const policy = startPolicy(opts);
  const out = transact(opts, (db, ctx) => {
    const decisions = db.prepare("SELECT provider_outcome, provider_receipt FROM start_decision WHERE ticket_key = ? AND decision = 'permitted'").all(ticket_key);
    if (decisions.some((d) => d.provider_outcome === "in_flight")) return { native: [] }; // may be that one: look again once it is settled
    const ours = new Set(decisions.map((d) => d.provider_receipt && JSON.parse(d.provider_receipt).activity_id).filter(Boolean));
    const native = [];
    for (const r of activities) {
      if (r.field !== "state" || !started_state_ids.includes(r.new_identifier) || started_state_ids.includes(r.old_identifier) || ours.has(r.id) || ms(r.created_at) < ms(since)) continue;
      const member = idOf(r.actor);
      const disposition = ctx.operators.has(member) ? "operator" : coveredByCutover(policy, created_at) ? "parked" : "recorded";
      const added = db.prepare("INSERT INTO native_start (activity_id, ticket_key, actor_member_uuid, from_state, to_state, started_at, disposition, recorded_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(activity_id) DO NOTHING")
        .run(r.id, ticket_key, member ?? "unknown", r.old_value ?? null, r.new_value ?? r.new_identifier, r.created_at, disposition, ctx.nowIso);
      if (!added.changes) continue;
      native.push({ activity_id: r.id, actor_member_uuid: member, disposition });
      if (disposition === "parked") db.prepare("INSERT INTO start_hold_due (ticket_key, activity_id) VALUES (?, ?) ON CONFLICT(ticket_key) DO NOTHING").run(ticket_key, r.id);
    }
    db.prepare("INSERT INTO start_watch (ticket_key, updated_at) VALUES (?, ?) ON CONFLICT(ticket_key) DO UPDATE SET updated_at = excluded.updated_at").run(ticket_key, updated_at);
    return { native };
  });
  return out.native ?? [];
}

/** Native starts whose ticket is still to be held: [{ticket_key, activity_id}]. */
export function holdsDue(opts = {}) {
  return transact(opts, (db) => ({ due: db.prepare("SELECT ticket_key, activity_id FROM start_hold_due ORDER BY ticket_key").all() })).due ?? [];
}
/** The ticket is held, or has left In Progress by itself. */
export const holdDone = (ticket_key, opts = {}) => void transact(opts, (db) => ({ done: db.prepare("DELETE FROM start_hold_due WHERE ticket_key = ?").run(ticket_key).changes }));

/** When start decisions began in this store: an earlier move to In Progress is history, not a native start. */
export function startsSince(opts = {}) {
  const out = transact(opts, (db, ctx) => {
    db.prepare("INSERT INTO authority_meta (key, value) VALUES ('starts_since', ?) ON CONFLICT(key) DO NOTHING").run(ctx.nowIso);
    return { since: db.prepare("SELECT value FROM authority_meta WHERE key = 'starts_since'").get().value };
  });
  return out.since ?? null;
}

/** The policy in force and what has been decided so far. */
export function startStatus(_req = {}, opts = {}) {
  const policy = startPolicy(opts);
  const tally = (rows) => Object.fromEntries(rows.map((r) => [r.k, r.n]));
  return transact(opts, (db) => ({
    outcome: "ok",
    ...policy,
    decisions: tally(db.prepare("SELECT decision AS k, COUNT(*) AS n FROM start_decision GROUP BY 1").all()),
    provider_outcomes: tally(db.prepare("SELECT provider_outcome AS k, COUNT(*) AS n FROM start_decision WHERE decision = 'permitted' GROUP BY 1").all()),
    without_estimate: db.prepare("SELECT COUNT(*) AS n FROM start_decision WHERE inputs LIKE '%\"advisories\":[\"estimate_missing\"]%'").get().n,
    native_starts: tally(db.prepare("SELECT disposition AS k, COUNT(*) AS n FROM native_start GROUP BY 1").all()),
  }));
}
