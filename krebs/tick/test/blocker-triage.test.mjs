import { test } from "node:test";
import assert from "node:assert/strict";
import { loadBloodbank } from "../deps.mjs";
import { scopesFromRegistry } from "../registry.mjs";
import { runTick } from "../run.mjs";
import { buildStatus, classifyScope, collectBusy, ticketsInPool } from "../status.mjs";
import { MemoryJournal } from "../journal.mjs";
import { FakePlane, SOLO, TOLT, OTHER, NOW, issue, registryFixture, fakePublisher } from "./helpers.mjs";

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

const status = (p, busyByScope = new Map(), lastBoardTurn = new Map()) => buildStatus({ inspected: p.inspected, journalEntries: [], nowMs: NOW.getTime(), turnsByScope: new Map(), candystore: { ok: true }, lastBoardTurn, reviewsSent: new Map(), busyByScope });

test("dispatch re-reads relations after a wake write introduces an open blocker", async () => {
  const issues = [issue({ seq: 1, labels: ["lifecycle:blocked", "lifecycle:triaged"] }), issue({ seq: 90, state: "done" }), issue({ seq: 91, state: "ip", labels: ["lifecycle:human"] })];
  const p = await plan({ [SOLO]: { issues, relations: { "i-1": { blocked_by: ["i-90"] } } } }, "SOLO", (plane) => {
    const edit = plane.editIssue.bind(plane);
    plane.editIssue = async (id, body, ...args) => {
      const result = await edit(id, body, ...args);
      if (id === "i-1" && body.removeLabels?.includes("l-lifecycle:blocked")) plane.boards[SOLO].relations[id] = { blocked_by: ["i-91"] };
      return result;
    };
  }, { dryRun: false });
  assert.equal(p.report.scopes[0].dispatches.length, 0);
  assert.match(p.report.scopes[0].blocked[0].why, /SOLO-91/);
  assert.equal(p.plane.calls.filter((c) => c.method === "relations" && c.id === "i-1").length, 2);
});

test("status uses tick liveness for a newer high-ranked candidate", async () => {
  const issues = Array.from({ length: 12 }, (_, i) => issue({ seq: i + 1, sort: 100 + i, updated: old }));
  issues.push(issue({ seq: 13, sort: 0, updated: newer }));
  const liveness = async ({ ticketId }) => ticketId === "i-13" ? { live: true, unknown: false, busyUntil: NOW.getTime() + 1800000, why: "active" } : { live: false, unknown: false };
  const p = await plan({ [SOLO]: { issues } }, "SOLO", () => {}, { liveness });
  const item = p.inspected[0];
  const pool = ticketsInPool(item.tickets, item.out, new Map(), NOW.getTime());
  const busy = await collectBusy({ liveness, boardId: SOLO, tickets: pool, sentByTicket: new Map(), nowMs: NOW.getTime() });
  assert.ok(busy.has("SOLO-13"));
  const rows = status(p, new Map([[`${SOLO}|${item.scope.agentId}`, busy]])).scopes[0].tickets;
  assert.equal(p.report.scopes[0].triage.find((x) => x.result === "planned").key, "SOLO-1");
  assert.equal(rows.find((r) => r.key === "SOLO-1").stage, "triage-next");
  assert.equal(rows.find((r) => r.key === "SOLO-13").stage, "quiet-window");
});

test("status reports tick-wide cap and sized epic planning consistently", async () => {
  const p = await plan({ [SOLO]: { issues: [issue({ seq: 1, sort: 2 })] }, [OTHER]: { issues: [issue({ seq: 2, sort: 1 })] }, [TOLT]: { issues: [] } }, null, () => {}, { triageTickCap: 1 });
  const scopes = status(p).scopes;
  assert.equal(scopes.find((s) => s.board === "SOLO").tickets[0].stageLabel, "triage capped this run");
  assert.equal(scopes.find((s) => s.board === "OTH").tickets[0].stage, "triage-next");
  const epic = await plan({ [SOLO]: { issues: [issue({ seq: 1, labels: ["epic"], sort: 1 }), issue({ seq: 2, sort: 2 })] } }, "SOLO", () => {}, { triageEpics: true });
  const rows = status(epic).scopes[0].tickets;
  assert.equal(epic.report.scopes[0].triage[0].key, "SOLO-1");
  assert.equal(rows.find((r) => r.key === "SOLO-1").stage, "triage-next");
  assert.equal(rows.find((r) => r.key === "SOLO-2").queuePosition, 2);
});

test("numeric ranking relation and external blocker budgets limit actual calls", async () => {
  const issues = Array.from({ length: 120 }, (_, i) => issue({ seq: i + 1, sort: i + 1 }));
  const p = await plan({ [SOLO]: { issues } });
  assert.equal(p.plane.calls.filter((c) => c.method === "relations").length, 100);
  assert.equal(p.report.scopes[0].warnings.filter((w) => /budget exhausted/.test(w)).length, 20);
  assert.equal(p.report.scopes[0].triageCapped.length + p.report.scopes[0].triage.length, 120);
  const refs = Array.from({ length: 120 }, (_, i) => ({ issue_id: `ext-${i}`, project_id: "external" }));
  const q = await plan({ [SOLO]: { issues: [issue({ seq: 1 })], relations: { "i-1": { blocked_by: refs } } }, external: { issues: [] } });
  assert.equal(q.plane.calls.filter((c) => c.method === "issue" && c.board === "external").length, 100);
  assert.match(q.report.scopes[0].warnings.join(" "), /budget exhausted/);
  assert.equal(q.report.scopes[0].triage[0].key, "SOLO-1");
});

test("quiet candidates do not consume ranking budget ahead of eligible work", async () => {
  const quiet = Array.from({ length: 100 }, (_, i) => issue({ seq: i + 1, sort: i, updated: "2026-11-14T14:59:30Z" }));
  const ready = [issue({ seq: 101, sort: 101 }), issue({ seq: 102, sort: 102 }), issue({ seq: 900, state: "ip", labels: ["lifecycle:human"] })];
  const p = await plan({ [SOLO]: { issues: [...quiet, ...ready], relations: { "i-101": { blocked_by: ["i-900"] } } } });
  assert.equal(p.report.scopes[0].triage[0].key, "SOLO-102");
  assert.deepEqual(p.plane.calls.filter((c) => c.method === "relations").map((c) => c.id).sort(), ["i-101", "i-102"]);
});

test("ranking windows rotate deterministically across scopes and successive ticks", async () => {
  const issues = [
    ...Array.from({ length: 110 }, (_, i) => issue({ seq: i + 1, labels: ["repo:forge"] })),
    ...Array.from({ length: 10 }, (_, i) => issue({ seq: i + 201, labels: ["repo:game"] })),
  ];
  const board = { [TOLT]: { issues } };
  const first = await plan(board, "TOLT");
  const second = await plan(board, "TOLT", () => {}, { now: () => new Date(NOW.getTime() + 600000) });
  const read = (p) => new Set(p.plane.calls.filter((c) => c.method === "relations").map((c) => c.id));
  const a = read(first), b = read(second);
  assert.equal(a.size, 100);
  assert.equal(b.size, 100);
  assert.ok([...a].some((id) => Number(id.slice(2)) >= 201));
  assert.ok([...b].some((id) => !a.has(id)), "the next epoch covers previously unknown tickets");
});

test("a live skip without deadline does not occupy a projected queue place", async () => {
  const liveness = async ({ ticketId }) => ticketId === "i-1" ? { live: true, unknown: false, why: "detached" } : { live: false, unknown: false };
  const p = await plan({ [SOLO]: { issues: [issue({ seq: 1, sort: 1 }), issue({ seq: 2, sort: 2 })] } }, "SOLO", () => {}, { liveness });
  const rows = status(p).scopes[0].tickets;
  assert.equal(p.report.scopes[0].triage.find((x) => x.result === "planned").key, "SOLO-2");
  assert.equal(rows.find((r) => r.key === "SOLO-2").queuePosition, 1);
  assert.equal(rows.find((r) => r.key === "SOLO-1").queuePosition, null);
});

test("unknown liveness skips do not remain in status projection", async () => {
  const liveness = async () => ({ live: false, unknown: true, why: "unavailable" });
  const p = await plan({ [SOLO]: { issues: [issue({ seq: 1, sort: 1 }), issue({ seq: 2, sort: 2 })] } }, "SOLO", () => {}, { liveness });
  const rows = status(p).scopes[0].tickets;
  assert.equal(p.report.scopes[0].triage.filter((x) => x.result === "skipped").length, 2);
  assert.ok(rows.every((r) => r.queuePosition === null));
});

test("preferred review consumes the tick's live skip even when status probes only triage", async () => {
  const issues = Array.from({ length: 12 }, (_, i) => issue({ seq: i + 1, sort: i }));
  issues.push(issue({ seq: 90, state: "ip", labels: ["lifecycle:review"], updated: "2026-11-14T09:00:00Z" }), issue({ seq: 91, state: "ip", labels: ["lifecycle:review"], updated: old }));
  const liveness = async ({ ticketId }) => ticketId === "i-90" ? { live: true, unknown: false, busyUntil: NOW.getTime() + 1800000, why: "reviewer active" } : { live: false, unknown: false };
  const prior = { action: "triage.publish", ok: true, agent_id: "solo-pm", board_id: SOLO, ts: "2026-11-01T10:00:00Z" };
  const p = await plan({ [SOLO]: { issues } }, "SOLO", () => {}, { liveness, journal: new MemoryJournal([prior]) });
  const item = p.inspected[0];
  const busy = await collectBusy({ liveness, boardId: SOLO, tickets: ticketsInPool(item.tickets, item.out, new Map(), NOW.getTime()), sentByTicket: new Map(), nowMs: NOW.getTime() });
  const rows = status(p, new Map([[`${SOLO}|solo-pm`, busy]]), new Map([[`solo-pm|${SOLO}`, "triage"]])).scopes[0].tickets;
  assert.equal(item.out.reviews.find((r) => r.result === "planned").key, "SOLO-91");
  assert.equal(rows.find((r) => r.key === "SOLO-91").queuePosition, 1);
  assert.ok(rows.find((r) => r.key === "SOLO-90").queuePosition > 1);
});

test("exhausted ranking budget does not suppress the live dispatch guard", async () => {
  const issues = Array.from({ length: 105 }, (_, i) => issue({ seq: i + 1 }));
  issues.push(issue({ seq: 500, labels: ["lifecycle:triaged"] }));
  const p = await plan({ [SOLO]: { issues } });
  assert.equal(p.plane.calls.filter((c) => c.method === "relations").length, 101);
  assert.equal(p.report.scopes[0].dispatches[0].key, "SOLO-500");
  assert.equal(p.report.scopes[0].dispatches[0].result, "planned");
});

test("review ordering remains oldest first despite Todo rank", async () => {
  const issues = [issue({ seq: 1, state: "ip", labels: ["lifecycle:review"], sort: 100, updated: old }), issue({ seq: 2, state: "ip", labels: ["lifecycle:review"], sort: 1, updated: newer })];
  const p = await plan({ [SOLO]: { issues } });
  assert.equal(p.report.scopes[0].reviews[0].key, "SOLO-1");
  const rows = status(p).scopes[0].tickets;
  assert.ok(rows.find((r) => r.key === "SOLO-1").queuePosition < rows.find((r) => r.key === "SOLO-2").queuePosition);
});

test("ranking shares a failed external blocker lookup across candidates", async () => {
  const relations = Object.fromEntries([1, 2].map((i) => [`i-${i}`, { blocked_by: [{ issue_id: "missing", project_id: "external" }] }]));
  const p = await plan({ [SOLO]: { issues: [issue({ seq: 1 }), issue({ seq: 2 })], relations }, external: { issues: [] } });
  assert.equal(p.plane.calls.filter((c) => c.method === "issue" && c.id === "missing").length, 1);
  assert.equal(p.report.scopes[0].warnings.filter((w) => /blocker state unreadable/.test(w)).length, 2);
});
