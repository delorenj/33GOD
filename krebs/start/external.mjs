// The start decision for a writer outside the tick: `krebs authority start-begin`
// before its PATCH and `start-settle` after it (33GOD-208's gate; PX-58 is Pilot's
// half). Krebs reads Plane itself, so a caller says only which ticket, which lane
// and which Plane member its key belongs to, never what it found.
//
// The actor is who the authority certified that member to be. A caller cannot name
// one: a session that writes with the operator's key, or with a shared agent key,
// has no registered agent, and there is no decision to take for it.

import { NS_KREBS, isUuid, uuid5 } from "../lineage/canonical.mjs";
import * as A from "../lineage/index.mjs";
import { createStartGate } from "./gate.mjs";
import { RELAY_AGENT, coveredByCutover, isOpenStart, startPolicy } from "./index.mjs";

export const BEGIN = "krebs.start-begin/1";
export const SETTLE = "krebs.start-settle/1";

const TEXT = {
  held: "the ticket or one of its parents is held: lifecycle:human, needs-input or blocked, or assigned to the operator",
  start_in_flight: "an earlier start of this ticket is not settled yet; it clears by itself within 15 minutes",
  children_mismatch: "the ticket's children changed while the start was being decided; try again",
  estimate_missing: "the ticket has no effort estimate; set one with `px estimate` first",
  request_finished: "what became of this request's start is already recorded; ask again with a new request_id",
  actor_unknown: "this agent is not in the agents registry",
  no_registered_agent: "this session writes to Plane without an identity of its own, so there is no registered agent to decide for",
};

const word = (v) => typeof v === "string" && v.trim() !== "";
const words = (v) => Array.isArray(v) && v.every(word);
const bad = (schema, reason) => ({ outcome: "bad_request", schema, reason });
const message = (err) => (err instanceof Error ? err.message : String(err)).split("\n")[0].slice(0, 300);

function beginProblem(r) {
  if (r?.schema !== BEGIN) return `schema must be ${BEGIN}`;
  for (const k of ["workspace_slug", "board_uuid", "issue_uuid", "to_state_uuid", "writer_member_uuid", "writer"]) if (!word(r[k])) return `${k} is required`;
  if (!isUuid(r.request_id)) return "request_id must be a UUID";
  if (r.identifier != null && !word(r.identifier)) return "identifier must be a string or null";
  if (r.client != null && !word(r.client)) return "client must be a string or null";
  if (r.base != null && !word(r.base)) return "base must be a string or null";
  const also = r.also_writes ?? {};
  if (typeof also !== "object" || !words(also.labels ?? []) || !words(also.assignees ?? [])) return "also_writes must be {labels: [], assignees: []}";
  return null;
}

/** Under `node --test` the live store and the live Plane are nobody's: a test names its own. */
function assertNotATest(opts) {
  const env = opts.env ?? process.env;
  if (env.NODE_TEST_CONTEXT && !opts.dbPath && !env.KREBS_STATE_DIR) throw new Error("a test run has no lineage authority");
}

/** Plane and a gate over it, for one call. `connect` answers {plane, base}. */
async function open(opts, connect) {
  const { plane, base } = await connect();
  // The caller publishes the outbox, once, after it has answered.
  return { plane, base, gate: createStartGate({ plane, opts, publish: async () => null, ...(opts.pause ? { pause: opts.pause } : {}) }) };
}

const trimmed = (url) => String(url ?? "").replace(/\/+$/, "");

/**
 * May this writer move this ticket to a started lane? Never throws for a reason of Krebs's own: what it cannot
 * decide is `undecided`, which proceeds before the cutover and holds after it, as in the tick.
 */
export async function startBegin(r, opts = {}, connect) {
  const problem = beginProblem(r);
  if (problem) return bad(BEGIN, problem);
  const policy = startPolicy(opts);
  const inForce = policy.cutover !== null && (opts.now ? opts.now() : new Date()).getTime() >= Date.parse(policy.cutover);
  const answer = (proceed, decision, codes = [], more = {}) => ({
    outcome: "ok", schema: BEGIN, proceed, decision, reasons: codes.map((code) => ({ code, text: TEXT[code] ?? code })),
    undecided: null, cutover_in_force: inForce, updated_at: null, started: null, ...more,
  });
  const undecided = (why) => answer(!inForce, "undecided", [], { undecided: why });
  try {
    assertNotATest(opts);
    const info = A.storeInfo(opts);
    if (info.outcome !== "ok") return undecided(info.reason);
    const agentId = Object.keys(info.identities).sort().find((id) => info.identities[id] === r.writer_member_uuid) ?? null;
    if (!agentId && !r.client && info.operators.includes(r.writer_member_uuid)) return answer(true, "not_asked");
    if (!agentId && !inForce) return answer(true, "not_asked", ["no_registered_agent"]);
    const { plane, base, gate } = await open(opts, connect);
    if (r.base && base && trimmed(r.base) !== trimmed(base)) return undecided("another Plane server");
    const [ws, board] = [r.workspace_slug, r.board_uuid];
    if (!agentId) {
      const issue = await plane.issue(r.issue_uuid, ws, board);
      return answer(!coveredByCutover(policy, issue.created_at), "not_asked", ["no_registered_agent"]);
    }
    // The same request asks once: a caller that lost the answer gets the same one. Anything else
    // asked under its id is another request.
    const asked = JSON.stringify([r.request_id, ws, board, r.issue_uuid, r.to_state_uuid, r.writer_member_uuid, r.also_writes?.labels ?? [], r.also_writes?.assignees ?? []]);
    const idOf = (attempt) => uuid5(NS_KREBS, `start.begin:${asked}:${attempt}`);
    const principal = { agent_id: RELAY_AGENT, plane_member_uuid: info.identities[RELAY_AGENT] };
    const started = (operation_id) => ({ operation_id, workspace_slug: ws, board_uuid: board, issue_uuid: r.issue_uuid, to_state_uuid: r.to_state_uuid, writer_member_uuid: r.writer_member_uuid });
    for (const attempt of principal.plane_member_uuid ? [1, 0] : []) {
      const was = A.storedResult(idOf(attempt), principal, opts);
      if (!was || was.outcome === "unknown") continue;
      if (was.decision === "permitted" && !isOpenStart(was.operation_id, opts)) return answer(false, "refused", ["request_finished"], { policy_rev: was.policy_rev });
      if (was.decision === "permitted") return answer(true, "permitted", was.advisories, { started: started(was.operation_id), policy_rev: was.policy_rev });
      if (attempt === 1 || !was.reasons.includes("children_mismatch")) return answer(false, "refused", was.reasons, { policy_rev: was.policy_rev });
    }
    const states = new Map((await plane.states(ws, board)).map((s) => [s.id, s.name]));
    const labels = new Map((await plane.collection("labels", ws, board, { live: true })).map((l) => [l.id, l.name]));
    if (!states.has(r.to_state_uuid)) return bad(BEGIN, "to_state_uuid is not a state of this board");
    // A hold whose label id is not in the list would pass for no hold.
    const unnamed = (id) => {
      if (labels.has(id)) return labels.get(id);
      throw new Error(`label ${id} has no name in the board's list`);
    };
    await gate.settleOpen({ ws, board, ticketId: r.issue_uuid });
    const d = await gate.decide({
      ws, board, identifier: r.identifier ?? null, ticket: { id: r.issue_uuid }, agentId, dispatchId: `${r.writer}:${r.request_id}`,
      toState: { id: r.to_state_uuid, name: states.get(r.to_state_uuid) }, labelName: unnamed, stateName: (id) => states.get(id) ?? String(id),
      writer: r.writer, source: r.writer, writerMember: r.writer_member_uuid,
      alsoWrites: { labels: r.also_writes?.labels ?? [], assignees: r.also_writes?.assignees ?? [] }, operationIdOf: idOf,
    });
    const more = { updated_at: d.updatedAt ?? null, ...(d.policyRev ? { policy_rev: d.policyRev } : {}) };
    if (d.decision === "permitted") return answer(true, "permitted", d.advisories, { ...more, started: started(d.operationId) });
    if (d.decision === "refused") return answer(false, "refused", d.reasons, more);
    return undecided(d.undecided ?? d.why);
  } catch (err) {
    return undecided(message(err));
  }
}

/** What Plane did with the PATCH of a permitted start. One not proven yet stays open for the sweep, or the next begin. */
export async function startSettle(r, opts = {}, connect) {
  const s = r?.started;
  if (r?.schema !== SETTLE) return bad(SETTLE, `schema must be ${SETTLE}`);
  if (!s || typeof s !== "object" || !isUuid(s.operation_id) || !["workspace_slug", "board_uuid", "issue_uuid", "to_state_uuid", "writer_member_uuid"].every((k) => word(s[k]))) return bad(SETTLE, "started must be the object start-begin answered");
  if (!["applied", "refused", "unknown"].includes(r.patch)) return bad(SETTLE, "patch must be applied, refused or unknown");
  if (r.writer_member_uuid != null && !word(r.writer_member_uuid)) return bad(SETTLE, "writer_member_uuid must be a string");
  const answer = (provider_outcome, why) => ({ outcome: "ok", schema: SETTLE, provider_outcome, why: why ?? null });
  try {
    assertNotATest(opts);
    const { gate } = await open(opts, connect);
    const res = await gate.settle({ operationId: s.operation_id, ws: s.workspace_slug, board: s.board_uuid, ticketId: s.issue_uuid, toStateId: s.to_state_uuid, writerMember: r.writer_member_uuid ?? s.writer_member_uuid }, r.patch);
    if (res.outcome === "bad_request") return bad(SETTLE, res.reason);
    return answer(res.provider_outcome ?? "in_flight", res.why ?? res.reason);
  } catch (err) {
    return answer("in_flight", message(err));
  }
}
