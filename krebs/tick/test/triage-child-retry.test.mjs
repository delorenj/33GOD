import { test } from "node:test";
import assert from "node:assert/strict";
import { applyProposal, validateProposal } from "../triage-runner.mjs";

const policy = { sizes: { L: { ac: [1, 10] } }, children: { L: { state: "todo", min: 2, max: 6, max_size: "M", blocks_parent: true } } };
const ticket = () => ({ id: "parent", ref: "T-1", description_text: "x".repeat(300), label_names: [], priority: "low", comments: [], sub_issues: [] });
const raw = { verdict: "triaged", acceptance_criteria: ["a"], subtasks: [{ title: "API" }, { title: "UI" }] };

function world() {
  const parent = ticket();
  const byKey = new Map();
  const relations = new Set(["T-90>T-91"]);
  const calls = [];
  let fail = "T-3";
  let unconfirmed = false;
  const pxImpl = (args) => {
    calls.push(args);
    if (args[1] === "create") {
      const key = args[args.indexOf("--idempotency-key") + 1];
      if (!byKey.has(key)) {
        const child = { ref: `T-${byKey.size + 2}`, name: args[2] };
        byKey.set(key, child);
        parent.sub_issues.push(child);
      }
      return { ok: true, ref: byKey.get(key).ref, adopted: true };
    }
    if (args[0] === "link") {
      const [from, to] = args.slice(2, 4);
      if (from === fail) return { ok: false, error: "provider failed" };
      const key = `${from}>${to}`;
      const already = relations.has(key);
      relations.add(key); // Plane may commit before its response/readback is confirmed.
      return { ok: true, link: { from: { ref: from }, to: { ref: to }, type: "blocks", verified: !unconfirmed, already, created: !already && !unconfirmed, dry_run: false } };
    }
    if (args[0] === "comment") parent.comments.push({ text: args[3] });
    if (args[0] === "label") parent.label_names.push(args[3]);
    return { ok: true };
  };
  const run = () => {
    const checked = validateProposal(raw, "L", policy, [], { existingChildren: parent.sub_issues.map((c) => c.name) });
    assert.equal(checked.ok, true);
    return applyProposal(structuredClone(parent), checked.proposal, "L", { policy, pxImpl, projectPath: "/fake" });
  };
  return { parent, byKey, relations, calls, run, setFail: (v) => { fail = v; }, setUnconfirmed: (v) => { unconfirmed = v; } };
}

test("partial relationship failure retries existing children, then repeated apply converges", () => {
  const w = world();
  assert.equal(w.run().outcome, "failed");
  assert.equal(w.byKey.size, 2);
  assert.deepEqual([...w.relations].sort(), ["T-2>T-1", "T-90>T-91"]);
  assert.ok(!w.parent.label_names.includes("lifecycle:triaged"));
  w.setFail(null);
  assert.equal(w.run().outcome, "triaged");
  assert.equal(w.byKey.size, 2);
  assert.deepEqual([...w.relations].sort(), ["T-2>T-1", "T-3>T-1", "T-90>T-91"]);
  assert.equal(w.run().outcome, "triaged");
  assert.equal(w.byKey.size, 2);
  assert.equal(w.relations.size, 3);
});

test("an ok but unverified relation cannot stamp even after an earlier comment", () => {
  const w = world();
  w.setFail(null);
  w.setUnconfirmed(true);
  w.parent.comments.push({ text: "[triage:v1 T-1 L earlier] prior write-up" });
  const result = w.run();
  assert.equal(result.outcome, "failed");
  assert.ok(!w.parent.label_names.includes("lifecycle:triaged"));
  w.setUnconfirmed(false);
  assert.equal(w.run().outcome, "triaged");
  assert.equal(w.byKey.size, 2);
  assert.deepEqual([...w.relations].sort(), ["T-2>T-1", "T-3>T-1", "T-90>T-91"]);
});

test("existing omitted children are reconciled without altering cross-child blockers", () => {
  const w = world();
  w.setFail(null);
  w.parent.sub_issues.push({ ref: "T-6", name: "Previously filed" });
  w.relations.add("T-6>T-2");
  assert.equal(w.run().outcome, "triaged");
  assert.ok(w.relations.has("T-6>T-1"));
  assert.ok(w.relations.has("T-6>T-2"));
  assert.equal(w.byKey.size, 2);
});

test("wrong-direction, missing or cross-child confirmations cannot complete", () => {
  for (const link of [
    undefined,
    { from: { ref: "T-1" }, to: { ref: "T-2" }, type: "blocks", verified: true, dry_run: false },
    { from: { ref: "T-2" }, to: { ref: "T-3" }, type: "blocks", verified: true, dry_run: false },
    { from: { ref: "T-2" }, to: { ref: "T-1" }, type: "blocks", verified: true, dry_run: true },
  ]) {
    const p = validateProposal(raw, "L", policy).proposal;
    const calls = [];
    const result = applyProposal(ticket(), p, "L", { policy, pxImpl: (args) => {
      calls.push(args);
      if (args[1] === "create") return { ok: true, ref: args[2] === "API" ? "T-2" : "T-3" };
      if (args[0] === "link") return { ok: true, link };
      return { ok: true };
    } });
    assert.equal(result.outcome, "failed");
    assert.ok(!calls.some((a) => a.includes("lifecycle:triaged")));
  }
});

test("distinct proposed titles cannot share one child identity", () => {
  const p = validateProposal(raw, "L", policy).proposal;
  const result = applyProposal(ticket(), p, "L", { policy, pxImpl: (a) => {
    if (a[1] === "create") return { ok: true, ref: "T-2" };
    if (a[0] === "link") return { ok: true, link: { from: { ref: a[2] }, to: { ref: a[3] }, type: "blocks", verified: true, dry_run: false } };
    return { ok: true };
  } });
  assert.equal(result.outcome, "failed");
  assert.match(result.error, /duplicate child ref/);
});
