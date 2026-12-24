// Krebs side of r3 §2.3 and §4: the intent journal and its recovery, the
// parent.observed reconciler (V13 through the fact path) and origin from Plane's
// activity record (§2.1). Throwaway stores only.

import { test } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync } from "node:fs";
import { join } from "node:path";
import { A, AGENT, OPERATOR_MEMBER, T, WS, countRows, makeAuthority, members } from "./helpers.mjs";
import { journaledMutate, openIntents, originFromActivity, parentObservedRequest, reconcileParentObserved, recoverIntents } from "../../lineage/reconcile.mjs";

const fact = (id, ticket, parent, actor = AGENT.plane_member_uuid) => ({
  id,
  type: "bloodbank.ticket.parent.observed",
  data: { ticket_key: T(ticket), parent, actor_member_uuid: actor, activity_id: `act-${id}`, provider_updated_at: "2026-12-23T12:00:00Z" },
});

test("V13 through the fact path: absent is no change, null removes, a value sets; redelivery replays", () => {
  const a = makeAuthority();
  a.create("R");
  a.create("C", "R");
  a.create("P");
  const journal = join(a.dir, "intents.jsonl");
  const o = { ...a.opts, journal };
  const absent = reconcileParentObserved(fact("f1", "C", { present: false }), o);
  assert.deepEqual([absent.outcome, absent.reason], ["refused", "no_assertion"]);
  const removed = reconcileParentObserved(fact("f2", "C", { present: true, value: null }), o);
  assert.equal(removed.outcome, "committed");
  const set = reconcileParentObserved(fact("f3", "C", { present: true, value: T("P") }), o);
  assert.equal(set.outcome, "committed");
  assert.deepEqual(Object.keys(members(A.snapshot({ workspace_key: WS, incarnation: a.incarnation, at: "latest", roots: [T("P")] }, a.opts))).sort(), [T("C"), T("P")]);
  const head = set.revision;
  const again = reconcileParentObserved(fact("f3", "C", { present: true, value: T("P") }), o);
  assert.deepEqual(again, set, "the same fact id is the same operation: stored result, no new cut");
  assert.equal(countRows(a.dbPath, "history", `revision > ${head}`), 0);
  assert.equal(openIntents(journal).length, 0);
});

test("parent.observed without an actor is refused before anything is stored", () => {
  const a = makeAuthority();
  a.create("R");
  a.create("C", "R");
  const res = reconcileParentObserved(fact("f9", "C", { present: true, value: null }, null), { ...a.opts, journal: join(a.dir, "j.jsonl") });
  assert.ok(["bad_request", "refused"].includes(res.outcome), JSON.stringify(res));
  assert.equal(members(a.snap())[T("C")].parent, T("R"));
});

test("an operator's observed edit is submitted as the operator, with operator evidence", () => {
  const a = makeAuthority();
  a.create("R");
  a.create("C", "R");
  const res = reconcileParentObserved(fact("op1", "C", { present: true, value: null }, OPERATOR_MEMBER), { ...a.opts, journal: join(a.dir, "j.jsonl") });
  assert.equal(res.outcome, "committed");
  assert.equal(res.history[0].actor, "operator");
});

test("a head that moves under the reconciler is a new attempt under a derived id, not a blind retry", () => {
  const a = makeAuthority();
  a.create("R");
  a.create("C", "R");
  const f = fact("race", "C", { present: true, value: null });
  // pre-store the attempt-0 operation as refused stale_revision by sending it at an old head
  const stale = parentObservedRequest(f, { incarnation: a.incarnation, expectedRevision: 0, principal: AGENT });
  assert.equal(A.mutate(stale, a.opts).reason, "stale_revision");
  const res = reconcileParentObserved(f, { ...a.opts, identities: { grolf: AGENT.plane_member_uuid }, journal: join(a.dir, "j.jsonl") });
  assert.equal(res.outcome, "committed");
  assert.notEqual(res.operation_id, stale.operation_id);
});

test("recoverIntents: a committed intent whose result line was lost reads back; an intent that never reached the store is resent with the same id", () => {
  const a = makeAuthority();
  a.create("R");
  const journal = join(a.dir, "intents.jsonl");
  const o = { ...a.opts, journal };
  // 1. committed, crash before the result line
  const req1 = a.request("create", T("A"), { parent_key: T("R"), ticket: { project_uuid: "p", origin: "agent" } });
  assert.equal(a.send(req1).outcome, "committed");
  appendFileSync(journal, `${JSON.stringify({ kind: "intent", operation_id: req1.operation_id, payload_sha256: A.payloadSha256(req1), request: req1 })}\n`);
  // 2. intent persisted, crash before the send
  const req2 = a.request("create", T("B"), { parent_key: T("R"), ticket: { project_uuid: "p", origin: "agent" } });
  appendFileSync(journal, `${JSON.stringify({ kind: "intent", operation_id: req2.operation_id, payload_sha256: A.payloadSha256(req2), request: req2 })}\n{"kind":"intent","operat`);
  // 3. a settled one
  journaledMutate(a.request("create", T("Z"), { parent_key: null, ticket: { project_uuid: "p", origin: "agent" } }), o);
  assert.equal(openIntents(journal).length, 2);
  const report = recoverIntents(o);
  assert.deepEqual(report.map((r) => [r.operation_id, r.action, r.outcome]), [
    [req1.operation_id, "read", "committed"],
    [req2.operation_id, "resent", "refused"],
  ]);
  assert.equal(report[1].reason, "stale_revision", "resent at its original expected_revision; the refusal is now stored, never re-minted");
  assert.equal(openIntents(journal).length, 0);
  assert.deepEqual(recoverIntents(o), []);
});

test("recoverIntents leaves an intent open while the store is unreachable", () => {
  const a = makeAuthority();
  const journal = join(a.dir, "intents.jsonl");
  const req = a.request("create", T("A"), { parent_key: null, ticket: { project_uuid: "p", origin: "agent" } });
  appendFileSync(journal, `${JSON.stringify({ kind: "intent", operation_id: req.operation_id, payload_sha256: A.payloadSha256(req), request: req })}\n`);
  const report = recoverIntents({ ...a.opts, hostId: "another-host", journal });
  assert.equal(report[0].outcome, "unknown");
  assert.equal(openIntents(journal).length, 1);
});

test("origin from Plane's activity record: operator is human, agent keys are agent, a crank tag is crank, anything else unknown", () => {
  const acts = (actor) => [
    { id: "a2", verb: "updated", field: "state", actor: "x", created_at: "2026-12-23T12:01:00Z" },
    { id: "a1", verb: "created", field: null, actor, created_at: "2026-12-23T12:00:00Z" },
  ];
  const o = { operators: [OPERATOR_MEMBER], agentMembers: [AGENT.plane_member_uuid] };
  assert.equal(originFromActivity(acts(OPERATOR_MEMBER), o).origin, "human");
  assert.deepEqual(originFromActivity(acts(OPERATOR_MEMBER), o).origin_evidence, { source: "plane_activity", ref: "a1", observed_at: "2026-12-23T12:00:00Z", actor_member_uuid: OPERATOR_MEMBER });
  assert.equal(originFromActivity(acts(AGENT.plane_member_uuid), o).origin, "agent");
  assert.equal(originFromActivity(acts(OPERATOR_MEMBER), { ...o, crank: true }).origin, "crank", "a crank-typed directive is never human even on the operator's key");
  assert.equal(originFromActivity(acts("stranger"), o).origin, "unknown");
  assert.equal(originFromActivity([], o).origin, "unknown");
});
