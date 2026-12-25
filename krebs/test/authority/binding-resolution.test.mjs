import test from "node:test";
import assert from "node:assert/strict";
import { parseBindingKey, resolveBinding } from "../../binding/resolve.mjs";

const key = "hermes:native-1:123:456";
const assertion = (binding_rev, source, ticket_key, from_turn = 1, to_turn = null) => ({ binding_key: key, binding_rev, source, ticket_key, from_turn, to_turn, evidence: { ref: `e${binding_rev}` } });
const at = (rows, turn, as_of_binding_rev) => resolveBinding({ binding_key: key, turn, as_of_binding_rev }, rows);

test("identity is harness/native/process incarnation, never cwd", () => {
  assert.deepEqual(parseBindingKey("codex:thread:with:colon:12:34"), { harness: "codex", native_session_id: "thread:with:colon", session_incarnation: "12:34" });
  assert.equal(parseBindingKey("unknown:id:1:2"), null);
  assert.equal(resolveBinding({ binding_key: "claude:id:uncertified", turn: 1 }, []).status, "unknown");
  assert.equal(at([], "current").reason, "uncertified_turn");
});

test("V14 explicit wins over matching; ranked before revision", () => {
  const rows = [assertion(1, "match", "T1"), assertion(2, "explicit", "T2"), assertion(3, "dispatch", "T3")];
  assert.equal(at(rows, 1).ticket_key, "T2");
  assert.equal(at(rows, 1, 1).ticket_key, "T1");
});

test("V15 V34 next-turn correction and pinned knowledge", () => {
  const rows = [assertion(1, "explicit", "T1"), assertion(2, "correction", "T2", 5)];
  assert.equal(at(rows, 4).ticket_key, "T1");
  assert.equal(at(rows, 5).ticket_key, "T2");
  assert.equal(at(rows, 6, 1).ticket_key, "T1");
  assert.equal(at(rows, 6).ticket_key, "T2");
  assert.equal(at(rows, 6, 3).status, "pending");
});

test("V17 late repair affects only first turn", () => {
  const rows = [assertion(1, "match", "T1"), assertion(2, "late_repair", "T2", 1, 2)];
  assert.equal(at(rows, 1).ticket_key, "T2");
  assert.equal(at(rows, 1, 1).ticket_key, "T1");
  assert.equal(at(rows, 2).ticket_key, "T1");
  assert.equal(at(rows, 6).ticket_key, "T1");
});

test("V18 explicit child outranks later inheritance", () => {
  const rows = [assertion(1, "explicit", "child", 3), assertion(2, "inherited", "parent", 1)];
  assert.equal(at(rows, 1).ticket_key, "parent");
  assert.equal(at(rows, 2).ticket_key, "parent");
  assert.equal(at(rows, 3).ticket_key, "child");
});

test("conflicting explicit unknown and invalid history never silently chosen", () => {
  const rows = [assertion(1, "explicit", "T1"), assertion(2, "explicit", null)];
  assert.equal(at(rows, 1).reason, "conflicting_explicit_intent");
  assert.equal(at([...rows, assertion(2, "explicit", "T3")], 1).reason, "invalid_history");
  assert.equal(at([], 1).status, "unbound");
});
