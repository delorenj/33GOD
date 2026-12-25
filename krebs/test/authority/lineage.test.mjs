// Lineage semantics vectors: V01, V02, V03, V07, V08, V11, V13, V26 and the
// section 2.1 rules (origin, human roots, operator-only root changes,
// tombstones, aliases). krebs-i19-authority/3.

import { test } from "node:test";
import assert from "node:assert/strict";
import { A, AGENT, OTHER_AGENT, OPERATOR_MEMBER, T, WS, agentEvidence, bumpRoot, countRows, makeAuthority, members, operatorEvidence } from "./helpers.mjs";

test("V01 same-root reparent: one cut, root +1, workspace +1, one history row", () => {
  const a = makeAuthority();
  a.create("R");
  a.create("A", "R");
  a.create("B", "R");
  bumpRoot(a, "R", 3);
  const before = a.snap();
  assert.equal(before.roots.find((r) => r.root_key === T("R")).root_rev, 3);
  const head = a.rev;
  const r = a.m("reparent", T("B"), { parent_key: T("A") });
  assert.equal(r.outcome, "committed");
  assert.equal(r.revision, head + 1);
  assert.deepEqual(r.root_vector, [{ root_key: T("R"), before_rev: 3, after_rev: 4 }]);
  assert.equal(r.history.length, 1);
  assert.equal(r.history[0].change, "reparent");
  assert.equal(countRows(a.dbPath, "cut", "revision = ?", [r.revision]), 1);
  assert.equal(members(a.snap())[T("B")].parent, T("A"));
});

test("V02 cross-root move: both roots advance in one cut; snapshot at it shows C under R2", () => {
  const a = makeAuthority();
  a.create("R1");
  a.create("R2");
  a.create("C", "R1");
  bumpRoot(a, "R1", 2);
  bumpRoot(a, "R2", 5);
  const r = a.m("reparent", T("C"), { parent_key: T("R2") });
  assert.equal(r.outcome, "committed");
  assert.deepEqual(r.root_vector, [
    { root_key: T("R1"), before_rev: 2, after_rev: 3 },
    { root_key: T("R2"), before_rev: 5, after_rev: 6 },
  ]);
  const s = a.snap(r.revision);
  assert.equal(s.status, "complete");
  assert.equal(s.revision, r.revision);
  assert.deepEqual(members(s)[T("C")], { parent: T("R2"), root: T("R2") });
  const revs = Object.fromEntries(s.roots.map((x) => [x.root_key, x.root_rev]));
  assert.equal(revs[T("R1")], 3);
  assert.equal(revs[T("R2")], 6);
});

test("V03 cycle is refused, stored, and replays the same refusal", () => {
  const a = makeAuthority();
  a.create("B");
  a.create("A", "B");
  const req = a.request("reparent", T("B"), { parent_key: T("A") });
  const r1 = a.send(req);
  assert.deepEqual(r1, { outcome: "refused", reason: "cycle", operation_id: req.operation_id });
  assert.equal(countRows(a.dbPath, "operation", "operation_id = ? AND outcome = 'refused'", [req.operation_id]), 1);
  assert.deepEqual(a.send(req), r1);
  const looked = A.operation({ principal: AGENT, operation_id: req.operation_id, payload_sha256: A.payloadSha256(req) }, a.opts);
  assert.deepEqual(looked, r1);
  assert.equal(a.rev, 2, "a refusal never advances the revision");
});

test("V07 same operation_id with a different payload is a conflict, never stored", () => {
  const a = makeAuthority();
  a.create("R");
  a.create("A", "R");
  a.create("B", "R");
  const req = a.request("reparent", T("B"), { parent_key: T("A") });
  const first = a.send(req);
  assert.equal(first.outcome, "committed");
  const changed = { ...req, parent_key: T("R") };
  assert.equal(A.mutate(changed, a.opts).outcome, "conflict");
  const otherPrincipal = { ...req, principal: OTHER_AGENT };
  assert.equal(A.mutate(otherPrincipal, a.opts).outcome, "conflict");
  assert.deepEqual(A.operation({ principal: AGENT, operation_id: req.operation_id, payload_sha256: A.payloadSha256(req) }, a.opts), first);
  assert.equal(countRows(a.dbPath, "operation", "operation_id = ?", [req.operation_id]), 1);
});

test("V08 close an id with no row, then mutate it: closed, then refused closed_operation", () => {
  const a = makeAuthority();
  a.create("R");
  const req = a.request("create", T("X"), { parent_key: T("R"), ticket: { project_uuid: "p", origin: "agent" } });
  const hash = A.payloadSha256(req);
  const closed = A.close({ principal: AGENT, operation_id: req.operation_id, payload_sha256: hash }, a.opts);
  assert.deepEqual(closed, { outcome: "closed", operation_id: req.operation_id });
  const m = A.mutate(req, a.opts);
  assert.deepEqual(m, { outcome: "refused", reason: "closed_operation", operation_id: req.operation_id });
  assert.equal(a.snap().revision, 1, "nothing committed");
  assert.deepEqual(A.close({ principal: AGENT, operation_id: req.operation_id, payload_sha256: hash }, a.opts), closed, "close is idempotent");
});

test("V11 a snapshot pinned at rev 12 is unchanged by a reparent at rev 13", () => {
  const a = makeAuthority();
  a.create("R");
  a.create("A", "R");
  a.create("B", "R");
  while (a.rev < 12) a.create(`pad${a.rev}`, "A");
  const pinned = a.snap(12);
  assert.equal(pinned.revision, 12);
  assert.equal(pinned.head_revision, null, "a pinned read never claims head");
  const r = a.m("reparent", T("B"), { parent_key: T("A") });
  assert.equal(r.revision, 13);
  assert.deepEqual(a.snap(12), pinned);
  assert.equal(members(a.snap(13))[T("B")].parent, T("A"));
  assert.equal(a.snap().head_revision, 13);
});

test("V13 parent observations: absent is no change, null removes the parent, a value sets it; each needs actor_member_uuid", () => {
  const a = makeAuthority();
  a.create("R");
  a.create("P2");
  a.create("C", "R");
  const head = a.rev;
  const absent = a.m("reparent", T("C"), { parent: { present: false } });
  assert.equal(absent.outcome, "refused");
  assert.equal(absent.reason, "no_assertion");
  assert.equal(a.rev, head);
  assert.equal(members(a.snap())[T("C")].parent, T("R"));

  const removed = a.m("reparent", T("C"), { parent: { present: true, value: null } });
  assert.equal(removed.outcome, "committed");
  assert.deepEqual(members(a.snap())[T("C")], { parent: null, root: T("C") });
  assert.deepEqual(removed.root_vector.find((x) => x.root_key === T("C")), { root_key: T("C"), before_rev: null, after_rev: 1 });

  const set = a.m("reparent", T("C"), { parent: { present: true, value: T("P2") } });
  assert.equal(set.outcome, "committed");
  assert.deepEqual(members(a.snap())[T("C")], { parent: T("P2"), root: T("P2") });
  assert.deepEqual(set.root_vector.find((x) => x.root_key === T("C")), { root_key: T("C"), before_rev: 1, after_rev: null }, "C is retired as a root");

  for (const evidence of [{ source: "plane_activity", ref: "x" }, undefined]) {
    const r = a.m("reparent", T("C"), { parent: { present: true, value: T("R") }, evidence });
    assert.deepEqual([r.outcome, r.reason], ["refused", "evidence_missing_actor"]);
  }
  const partial = a.m("reparent", T("C"), { parent: { present: true, value: T("R") }, evidence: { source: "plane_activity", actor_member_uuid: "member-grolf" } });
  assert.deepEqual([partial.outcome, partial.reason], ["refused", "evidence_incomplete"], "section 4 evidence carries ref and observed_at");
});

test("V26 subtree move: C, D and E close and reopen under R2 at one revision; the previous cut still shows D, E under R1", () => {
  const a = makeAuthority();
  a.create("R1");
  a.create("R2");
  a.create("C", "R1");
  a.create("D", "C");
  a.create("E", "C");
  const prev = a.rev;
  const r = a.m("reparent", T("C"), { parent_key: T("R2") });
  assert.equal(r.outcome, "committed");
  assert.deepEqual(r.history.map((h) => [h.ticket_key, h.change, h.old_root, h.new_root]), [
    [T("C"), "reparent", T("R1"), T("R2")],
    [T("D"), "root_move", T("R1"), T("R2")],
    [T("E"), "root_move", T("R1"), T("R2")],
  ]);
  for (const k of ["C", "D", "E"]) {
    assert.equal(countRows(a.dbPath, "edge", "ticket_key = ? AND valid_to_rev = ?", [T(k), r.revision]), 1, `${k} old interval closed at ${r.revision}`);
    assert.equal(countRows(a.dbPath, "edge", "ticket_key = ? AND valid_from_rev = ? AND valid_to_rev IS NULL AND root_key = ?", [T(k), r.revision, T("R2")]), 1, `${k} reopened under R2`);
  }
  const now = members(a.snap());
  assert.deepEqual([now[T("D")], now[T("E")]], [{ parent: T("C"), root: T("R2") }, { parent: T("C"), root: T("R2") }]);
  const old = members(a.snap(prev));
  assert.deepEqual([old[T("C")].root, old[T("D")].root, old[T("E")].root], [T("R1"), T("R1"), T("R1")]);
});

test("2.1 origin: a human origin needs operator activity evidence; human_root needs human origin and no parent", () => {
  const a = makeAuthority();
  const forged = a.m("create", T("H"), { parent_key: null, ticket: { project_uuid: "p", origin: "human" } });
  assert.deepEqual([forged.outcome, forged.reason], ["refused", "origin_unverified"]);
  const real = a.m("create", T("H"), { parent_key: null, ticket: { project_uuid: "p", origin: "human" }, evidence: operatorEvidence() });
  assert.equal(real.outcome, "committed");
  const root = a.snap().roots.find((r) => r.root_key === T("H"));
  assert.equal(root.human_root, true);
  assert.equal(root.origin, "human");
  a.create("Crank", null, { ticket: { origin: "crank" } });
  assert.equal(a.snap().roots.find((r) => r.root_key === T("Crank")).human_root, false, "crank origin is never a human root");
  const claim = a.m("root_claim", T("Crank"), { evidence: operatorEvidence() });
  assert.deepEqual([claim.outcome, claim.reason], ["refused", "origin_not_human"]);
});

test("2.1 root_claim and root_release are operator-only and pinned snapshots keep the old flag", () => {
  const a = makeAuthority();
  a.m("create", T("H"), { ticket: { project_uuid: "p", origin: "human" }, evidence: operatorEvidence() });
  const release = a.m("root_release", T("H"));
  assert.deepEqual([release.outcome, release.reason], ["refused", "unauthorised_root_change"]);
  const ok = a.m("root_release", T("H"), { evidence: operatorEvidence() });
  assert.equal(ok.outcome, "committed");
  assert.equal(ok.history[0].change, "root_release");
  assert.equal(a.snap(1).roots[0].human_root, true);
  assert.equal(a.snap().roots[0].human_root, false);
  const claim = a.m("root_claim", T("H"), { principal: { agent_id: "operator", plane_member_uuid: OPERATOR_MEMBER }, evidence: operatorEvidence() });
  assert.equal(claim.outcome, "committed", "an operator principal backed by activity evidence");
  const selfDeclared = a.m("root_release", T("H"), { principal: { agent_id: "operator", plane_member_uuid: OPERATOR_MEMBER }, evidence: agentEvidence() });
  assert.deepEqual([selfDeclared.outcome, selfDeclared.reason], ["refused", "principal_unverified"]);
});

test("2.1 a human root never gets a parent without operator evidence", () => {
  const a = makeAuthority();
  a.m("create", T("H"), { ticket: { project_uuid: "p", origin: "human" }, evidence: operatorEvidence() });
  a.create("R");
  const r = a.m("reparent", T("H"), { parent_key: T("R") });
  assert.deepEqual([r.outcome, r.reason], ["refused", "unauthorised_root_change"]);
  const ok = a.m("reparent", T("H"), { parent_key: T("R"), evidence: operatorEvidence() });
  assert.equal(ok.outcome, "committed");
  assert.equal(members(a.snap())[T("H")].root, T("R"));
});

test("principals: unknown agents and agents claiming the operator's member are refused", () => {
  const a = makeAuthority();
  const stranger = a.m("create", T("X"), { principal: { agent_id: "nobody", plane_member_uuid: "m" }, ticket: { project_uuid: "p", origin: "agent" } });
  assert.deepEqual([stranger.outcome, stranger.reason], ["refused", "principal_unknown"]);
  const borrowed = a.m("create", T("X"), { principal: { agent_id: "grolf", plane_member_uuid: OPERATOR_MEMBER }, ticket: { project_uuid: "p", origin: "agent" } });
  assert.deepEqual([borrowed.outcome, borrowed.reason], ["refused", "principal_mismatch"]);
  const enrolled = A.mutate(a.request("create", T("X"), { ticket: { project_uuid: "p", origin: "agent" } }), { ...a.opts, identities: { grolf: "member-someone-else" } });
  assert.deepEqual([enrolled.outcome, enrolled.reason], ["refused", "principal_mismatch"]);
});

test("tombstone and alias: rows stay forever, aliases are intervals, snapshots pin both", () => {
  const a = makeAuthority();
  a.create("R", null, { ticket: { aliases: ["33GOD-1"] } });
  a.create("A", "R");
  const aliased = a.m("alias", T("A"), { alias: "33GOD-2" });
  assert.equal(aliased.outcome, "committed");
  assert.deepEqual(aliased.root_vector, [{ root_key: T("R"), before_rev: 2, after_rev: 3 }], "an alias changes a member's identity, so its root advances");
  const moved = a.m("alias", T("R"), { alias: "33GOD-2" });
  assert.equal(moved.outcome, "committed");
  const s = a.snap();
  const byKey = Object.fromEntries(s.roots[0].members.map((m) => [m.ticket_key, m]));
  assert.deepEqual(byKey[T("R")].aliases, ["33GOD-1", "33GOD-2"]);
  assert.deepEqual(byKey[T("A")].aliases, []);
  assert.deepEqual(Object.fromEntries(a.snap(aliased.revision).roots[0].members.map((m) => [m.ticket_key, m.aliases]))[T("A")], ["33GOD-2"]);
  const t = a.m("tombstone", T("A"));
  assert.equal(t.outcome, "committed");
  assert.equal(Object.fromEntries(a.snap().roots[0].members.map((m) => [m.ticket_key, m]))[T("A")].tombstoned_rev, t.revision);
  assert.equal(Object.fromEntries(a.snap(t.revision - 1).roots[0].members.map((m) => [m.ticket_key, m]))[T("A")].tombstoned_rev, null);
  const again = a.m("reparent", T("A"), { parent_key: null });
  assert.deepEqual([again.outcome, again.reason], ["refused", "tombstoned"]);
  assert.equal(countRows(a.dbPath, "ticket", "ticket_key = ?", [T("A")]), 1);
});

test("stale revision, wrong incarnation, unknown workspace and bad requests", () => {
  const a = makeAuthority();
  a.create("R");
  const stale = A.mutate({ ...a.request("create", T("X"), { ticket: { project_uuid: "p", origin: "agent" } }), expected_revision: 0 }, a.opts);
  assert.deepEqual([stale.outcome, stale.reason], ["refused", "stale_revision"]);
  const wrong = A.mutate({ ...a.request("create", T("X"), { ticket: { project_uuid: "p", origin: "agent" } }), incarnation: "not-this-one" }, a.opts);
  assert.deepEqual([wrong.outcome, wrong.reason], ["unknown", "wrong_incarnation"], "section 3: wrong incarnation is unknown");
  assert.equal(A.operation({ principal: AGENT, operation_id: wrong.operation_id, payload_sha256: A.payloadSha256({ ...a.request("create", T("X")) }) }, a.opts).reason, "no_operation_row", "nothing stored: the id stays free");
  const ws = A.mutate({ ...a.request("create", "plane:other:X", { ticket: { project_uuid: "p", origin: "agent" } }), workspace_key: "plane:other" }, a.opts);
  assert.deepEqual([ws.outcome, ws.reason], ["refused", "unknown_workspace"]);
  assert.equal(A.mutate({ ...a.request("create", T("X")), operation_id: "nope" }, a.opts).outcome, "bad_request");
  assert.equal(A.mutate({ ...a.request("create", "plane:elsewhere:X", { ticket: { project_uuid: "p", origin: "agent" } }) }, a.opts).outcome, "bad_request");
  assert.equal(A.mutate({ ...a.request("create", T("X"), { ticket: { project_uuid: "p", origin: "agent" } }), payload_sha256: "0".repeat(64) }, a.opts).outcome, "bad_request");
  assert.equal(A.exitCodeFor(stale), 3);
  assert.equal(A.exitCodeFor({ outcome: "unknown" }), 4);
  assert.equal(A.exitCodeFor({ outcome: "bad_request" }), 2);
  assert.equal(WS, "plane:ws-33god");
});

test("event ids are uuid5(NS_KREBS, operation_id:type) and payload_sha256 ignores principal and key order", () => {
  assert.equal(A.eventId("0193f000-0000-7000-8000-000000000001", A.LINEAGE_TYPE), A.uuid5(A.NS_KREBS, `0193f000-0000-7000-8000-000000000001:${A.LINEAGE_TYPE}`));
  assert.match(A.NS_KREBS, /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(A.payloadSha256({ b: 1, a: { d: 2, c: 3 }, principal: AGENT }), A.payloadSha256({ a: { c: 3, d: 2 }, b: 1 }));
  assert.equal(A.canonicalJson({ b: [2, { z: 1, y: 0 }], a: null }), '{"a":null,"b":[2,{"y":0,"z":1}]}');
});
