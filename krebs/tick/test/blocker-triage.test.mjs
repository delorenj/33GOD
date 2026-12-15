import { test } from "node:test";
import assert from "node:assert/strict";
import { loadBloodbank } from "../deps.mjs";
import { scopesFromRegistry } from "../registry.mjs";
import { runTick } from "../run.mjs";
import { classifyScope } from "../status.mjs";
import { MemoryJournal } from "../journal.mjs";
import { FakePlane, SOLO, TOLT, NOW, issue, registryFixture, fakePublisher } from "./helpers.mjs";

const { fleet, nats, registry: bbRegistry } = loadBloodbank();
const old = "2026-11-14T10:00:00Z";
const newer = "2026-11-14T12:00:00Z";

async function plan(boards, board = "SOLO", modify = () => {}, options = {}) {
  const registry = registryFixture();
  const plane = new FakePlane(boards);
  modify(plane);
  const { scopes, skipped } = scopesFromRegistry(registry, { activation: bbRegistry.bloodbankActivation, executionMode: () => "legacy", board });
  let inspected;
  const report = await runTick({ registry, scopes, skipped, plane, fleet, nats, publish: fakePublisher(), journal: new MemoryJournal(), dryRun: true, now: () => NOW, inspect: (x) => { inspected = x; }, ...options });
  return { report, inspected, plane };
}

test("unblocked and resolved precede open blockers, then rank priority and age; status uses same queue", async () => {
  const issues = [
    issue({ seq: 1, sort: 0, updated: old }),
    issue({ seq: 2, sort: 4, updated: newer }),
    issue({ seq: 3, sort: 2, priority: "low", updated: newer }),
    issue({ seq: 4, sort: 2, priority: "high", updated: newer }),
    issue({ seq: 5, sort: 2, priority: "high", updated: old }),
    issue({ seq: 90, state: "done" }), issue({ seq: 91, state: "cancel" }), issue({ seq: 92, state: "ip", labels: ["lifecycle:human"] }),
  ];
  const relations = { "i-1": { blocked_by: ["i-92"] }, "i-3": { blocked_by: ["i-90", "i-91"] } };
  const p = await plan({ [SOLO]: { issues, relations } });
  const { scope, out, tickets } = p.inspected[0];
  const expected = ["SOLO-5", "SOLO-4", "SOLO-3", "SOLO-2", "SOLO-1"];
  assert.deepEqual([...out.triage, ...out.triageCapped].map((x) => x.key), expected);
  const rows = classifyScope({ scope, out, tickets, nowMs: NOW.getTime(), turns: new Map() }).rows;
  assert.deepEqual(rows.filter((r) => r.queuePosition).sort((a, b) => a.queuePosition - b.queuePosition).map((r) => r.key), expected);
  const reads = p.plane.calls.filter((c) => c.method === "relations");
  assert.equal(reads.length, 5);
  assert.equal(new Set(reads.map((c) => `${c.board}:${c.id}`)).size, 5);
});

test("unavailable or malformed relations and unknown states are not treated as clear but remain triage eligible", async () => {
  const issues = [1, 2, 3, 4].map((seq) => issue({ seq, sort: seq, updated: old }));
  const relations = { "i-2": {}, "i-3": { blocked_by: ["absent"] } };
  const p = await plan({ [SOLO]: { issues, relations } }, "SOLO", (plane) => {
    const read = plane.relations.bind(plane);
    plane.relations = async (id, ...args) => { if (id === "i-1") { plane.calls.push({ method: "relations", id, board: SOLO }); throw new Error("offline"); } return read(id, ...args); };
  });
  const out = p.inspected[0].out;
  assert.deepEqual([...out.triage, ...out.triageCapped].map((t) => t.key), ["SOLO-4", "SOLO-1", "SOLO-2", "SOLO-3"]);
  assert.equal(out.warnings.filter((w) => /triage order uncertain/.test(w)).length, 3);
  assert.equal(p.plane.calls.filter((c) => c.method === "relations").length, 4);
});

test("tick-wide cap chooses clear work across scopes; shared board read budget is per unique candidate", async () => {
  const issues = [issue({ seq: 1, labels: ["repo:forge"], sort: 1, updated: old }), issue({ seq: 2, labels: ["repo:game"], sort: 9, updated: newer }), issue({ seq: 90, state: "ip", labels: ["lifecycle:human"] })];
  const p = await plan({ [TOLT]: { issues, relations: { "i-1": { blocked_by: ["i-90"] } } } }, "TOLT", () => {}, { triageTickCap: 1 });
  const all = p.report.scopes.flatMap((s) => s.triage);
  assert.deepEqual(all.filter((x) => x.result === "planned").map((x) => x.key), ["TOLT-2"]);
  assert.deepEqual(p.report.scopes.flatMap((s) => s.triageCapped).map((x) => x.key), ["TOLT-1"]);
  assert.equal(p.plane.calls.filter((c) => c.method === "relations").length, 2);
});
