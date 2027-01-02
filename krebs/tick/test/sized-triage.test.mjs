import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { EventEmitter } from "node:events";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";
import { join } from "node:path";

import { loadBloodbank } from "../deps.mjs";
import { scopesFromRegistry } from "../registry.mjs";
import { runTick } from "../run.mjs";
import { MemoryJournal, endedTriageIds, failedTriageEnds, sentBoardTurnsByAgent, sentCommands, triageOutageIds } from "../journal.mjs";
import { FakePlane, NOW, SOLO, fakePublisher, issue, registryFixture } from "./helpers.mjs";
import { admission, buildPrompt, hermesArgv, loadPolicy, sizeUp, validatePolicy } from "../triage-policy.mjs";
import { DatabaseSync } from "node:sqlite";
import { OUTAGE, OUTAGE_GRACE, packComments, routeHonoured, routeServable, sessionTokens, scopeRepo, applyProposal, decideEscalation, epicHandle, escalationsUsed, extractJson, fileChildren, recentOutages, runHermes, triageBlock, validateProposal, writeUp, buildPack, writeSize } from "../triage-runner.mjs";
import { triageGuard } from "../select.mjs";
import { launchArgv, unitName, triageExecutor } from "../triage-launch.mjs";
import { MAX_OPEN_TRIAGE_MS } from "../liveness.mjs";
import { acceptanceCount, briefFromTicket, jevClassify, sizeTicket } from "../triage-size.mjs";

const { fleet, nats, registry: bbRegistry } = loadBloodbank();
const OLD = "2026-11-14T14:00:00Z";
const HUB = [process.env.TRIAGE_HUB_DIR, join(homedir(), "code/skillex/all-skills/triage")].find((d) => d && existsSync(join(d, "policy.json")));

function setup({ launches, journal = new MemoryJournal(), publish = fakePublisher() }) {
  const boards = { [SOLO]: { issues: [issue({ seq: 1, updated: OLD, name: "do the thing" })] } };
  const plane = new FakePlane(boards);
  const registry = registryFixture();
  const { scopes, skipped } = scopesFromRegistry(registry, { activation: bbRegistry.bloodbankActivation, executionMode: () => "legacy", board: "SOLO" });
  const launchTriage = async (spec) => {
    launches.push(spec);
    return { unit: unitName(spec.key, spec.commandId) };
  };
  return { journal, publish, plane, run: (over = {}) => runTick({ registry, scopes, skipped, plane, fleet, nats, publish, journal, now: () => NOW, timeZone: "America/New_York", launchTriage, ...over }) };
}

test("sized triage: krebs launches the runner instead of publishing a gateway turn, and journals it", async () => {
  const launches = [];
  const { journal, publish, run } = setup({ launches });
  const report = await run();
  assert.equal(report.ok, true);
  assert.equal(publish.sent.length, 0, "no Bloodbank triage command");
  assert.equal(launches.length, 1);
  assert.equal(launches[0].key, "SOLO-1");
  assert.equal(launches[0].agentId, "solo-pm");
  assert.ok(launches[0].projectPath, "the scope's repo checkout");
  const sent = journal.read().filter((e) => e.action === "triage.publish");
  assert.equal(sent.length, 1);
  assert.equal(sent[0].executor, "sized-cli");
  assert.equal(sent[0].command_id, launches[0].commandId);
  // A second tick while the run is going: the scope is busy (the send has no end on record).
  await run();
  assert.equal(launches.length, 1, "same command id is never launched twice");
});

const DAY = 24 * 60 * 60000;
// A failed sized run writes nothing, so the ticket's updated_at (its version) never moves on its own.
const endOf = (spec, minute, over = {}) => ({ ts: new Date(NOW.getTime() + minute * 60000).toISOString(), action: "triage.end", ok: true, command_id: spec.commandId, agent_id: spec.agentId, board_id: SOLO, ticket_id: "i-1", key: "SOLO-1", outcome: "failed", error_code: "model_failed", error: "no JSON <b>", retryable: true, ...over });
async function failing(over, { ticks = 20 } = {}) {
  const launches = [];
  const env = setup({ launches });
  for (let m = 0; m < ticks * 10; m += 10) {
    const before = launches.length;
    const report = await env.run({ now: () => new Date(NOW.getTime() + m * 60000) });
    assert.equal(report.ok, true, JSON.stringify(report.scopes.map((s) => s.errors)));
    if (launches.length > before) env.journal.append(endOf(launches.at(-1), m, over));
  }
  return { ...env, launches, comments: env.plane.calls.filter((c) => c.method === "comment"), parks: env.journal.read().filter((e) => e.action === "loop.park") };
}

test("33GOD-223: a failed run is retried on the unchanged ticket, under its own ids, then parked at the cap", async () => {
  const { launches, comments, parks } = await failing({});
  assert.equal(launches.length, 3);
  assert.equal(new Set(launches.map((l) => l.commandId)).size, 3, "systemd refuses a reused unit name");
  assert.deepEqual(parks.map((p) => [p.stage, p.attempts, p.ok]), [["triage", 3, true]]);
  assert.match(comments[0].html, /3 times/);
});

test("33GOD-223: a failure no retry can fix is parked after one run, with its reason", async () => {
  const { launches, comments, parks } = await failing({ retryable: false, error_code: "estimate_refused", error: "Pilot refused <managed> & stopped" });
  assert.equal(launches.length, 1);
  assert.deepEqual(parks.map((p) => [p.attempts, p.error_code]), [[1, "estimate_refused"]]);
  assert.equal(comments.length, 1);
  assert.match(comments[0].html, /Pilot refused &lt;managed&gt; &amp; stopped/);
  assert.match(comments[0].html, /agent:failed/);
});

test("33GOD-223: journal lines from before `retryable` stay ordinary attempts, and a later success clears the failure", async () => {
  const { launches } = await failing({ retryable: undefined, error: undefined, error_code: "estimate_refused" }, { ticks: 5 });
  assert.equal(launches.length, 2, "tried again after the 30 minute gap, not parked");
  const spec = { commandId: "c", agentId: "solo-pm" };
  assert.equal(failedTriageEnds([endOf(spec, 0)]).get("i-1").retryable, true);
  assert.equal(failedTriageEnds([endOf(spec, 0), endOf(spec, 1, { outcome: "triaged" })]).size, 0);
});

test("33GOD-223: a sent version with no failure on record is still sent only once", async () => {
  const launches = [];
  const { journal, run } = setup({ launches });
  await run();
  journal.append(endOf(launches[0], 0, { outcome: "needs_input", error_code: null }));
  await run({ now: () => new Date(NOW.getTime() + 60 * 60000) });
  assert.equal(launches.length, 1);
});

test("33GOD-223: a ticket edited after a failure no retry can fix gets a run, not the old failure's park", async () => {
  const launches = [];
  const { journal, plane, run } = setup({ launches });
  await run();
  journal.append(endOf(launches[0], 1, { retryable: false, error_code: "estimate_pending_reconciliation" }));
  plane.board(SOLO).issues.get("i-1").updated_at = new Date(NOW.getTime() + 2 * 60000).toISOString();
  await run({ now: () => new Date(NOW.getTime() + 10 * 60000) });
  assert.deepEqual([launches.length, journal.read().filter((e) => e.action === "loop.park").length], [1, 0], "inside the retry gap: waits, never parked");
  await run({ now: () => new Date(NOW.getTime() + 40 * 60000) });
  assert.equal(launches.length, 2);
  journal.append(endOf(launches[1], 41, { retryable: false, error_code: "estimate_pending_reconciliation" }));
  await run({ now: () => new Date(NOW.getTime() + 50 * 60000) });
  assert.deepEqual([launches.length, journal.read().filter((e) => e.action === "loop.park").length], [2, 1], "that version failed too: now it is parked");
});

test("33GOD-223: a run that dies without recording an end is tried again once presumed dead, then parked", async () => {
  for (const firstFails of [true, false]) {
    const launches = [];
    const { journal, run } = setup({ launches });
    const parks = () => journal.read().filter((e) => e.action === "loop.park");
    const at = async (minute) => { const r = await run({ now: () => new Date(NOW.getTime() + minute * 60000) }); assert.equal(r.ok, true); };
    await at(0);
    if (firstFails) { journal.append(endOf(launches[0], 1)); await at(40); }
    const sent = launches.length, t0 = firstFails ? 40 : 0;
    assert.equal(sent, firstFails ? 2 : 1);
    await at(t0 + 170);
    assert.deepEqual([launches.length, parks().length], [sent, 0], "it may still be running");
    for (let m = t0 + 190; launches.length < 3 && m < 1000; m += 190) await at(m);
    assert.equal(launches.length, 3, "a run that never ended is tried again");
    const lastAt = Date.parse(journal.read().filter((e) => e.action === "triage.publish").at(-1).ts);
    const minutes = (lastAt - NOW.getTime()) / 60000;
    await at(minutes + 170);
    assert.equal(parks().length, 0, "the last attempt is not parked while it may still be running");
    await at(minutes + 190);
    assert.deepEqual([launches.length, parks().length], [3, 1]);
    assert.equal(new Set(launches.map((l) => l.commandId)).size, 3);
  }
});

test("33GOD-223: an old sized failure never makes krebs repeat a gateway triage", async () => {
  const launches = [];
  const { journal, plane, publish, run } = setup({ launches });
  await run();
  journal.append(endOf(launches[0], 1));
  plane.board(SOLO).issues.get("i-1").updated_at = new Date(NOW.getTime() + 2 * 60000).toISOString();
  for (let m = 60; m <= 24 * 60; m += 60) await run({ launchTriage: null, now: () => new Date(NOW.getTime() + m * 60000) });
  assert.equal(launches.length, 1);
  assert.equal(publish.sent.length, 1, "the edited version is sent once through the gateway");
  assert.equal(journal.read().filter((e) => e.action === "loop.park").length, 0);
});

test("33GOD-223: failures days apart still use up one episode's 3 attempts: retried, never skipped forever or endless", async () => {
  for (const end of [{}, null]) {
    const launches = [];
    const { journal, run } = setup({ launches });
    const parks = () => journal.read().filter((e) => e.action === "loop.park").map((p) => p.attempts);
    for (let day = 0; day <= 48; day += 8) {
      const before = launches.length;
      const r = await run({ now: () => new Date(NOW.getTime() + day * DAY) });
      assert.equal(r.ok, true);
      if (end && launches.length > before) journal.append(endOf(launches.at(-1), day * 24 * 60 + 1, end));
    }
    assert.equal(launches.length, 3, JSON.stringify(end));
    assert.deepEqual(parks(), [3]);
    assert.equal(new Set(launches.map((l) => l.commandId)).size, 3, "no command id is used twice");
  }
});

test("33GOD-223: gateway turns too old to be known as provider outages never count toward a sized run's 3 attempts", async () => {
  const launches = [];
  const { journal, run } = setup({ launches });
  const parks = () => journal.read().filter((e) => e.action === "loop.park").length;
  for (const day of [10, 9]) journal.append({ ts: new Date(NOW.getTime() - day * DAY).toISOString(), action: "triage.publish", ok: true, command_id: `gateway-${day}`, agent_id: "solo-pm", board_id: SOLO, ticket_id: "i-1", key: "SOLO-1" });
  for (let m = 0; m <= 180; m += 10) {
    const before = launches.length;
    await run({ now: () => new Date(NOW.getTime() + m * 60000) });
    if (launches.length > before) journal.append(endOf(launches.at(-1), m + 1));
    if (m === 10) assert.deepEqual([launches.length, parks()], [1, 0], "one real attempt does not park it");
  }
  assert.deepEqual([launches.length, parks()], [3, 1]);
});

test("33GOD-223: a failure no retry can fix is parked however old it is, and removing agent:failed starts one new run", async () => {
  const launches = [];
  const { journal, plane, run } = setup({ launches });
  const parks = () => journal.read().filter((e) => e.action === "loop.park").length;
  const at = (ms) => run({ now: () => new Date(NOW.getTime() + ms) });
  const stop = { retryable: false, error_code: "estimate_pending_reconciliation" };
  await at(0);
  journal.append(endOf(launches[0], 1, stop));
  await at(8 * DAY);
  assert.deepEqual([launches.length, parks()], [1, 1], "parked, not repeated");
  // A person clears the park 9 days later without changing anything else: the version is the one already sent.
  const ticket = plane.board(SOLO).issues.get("i-1");
  ticket.labels = [];
  ticket.updated_at = OLD;
  const cleared = new Date(NOW.getTime() + 17 * DAY).toISOString();
  plane.activity["i-1"] = [{ created_at: cleared, verb: "updated", field: "labels", old_value: "agent:failed", new_value: "" }];
  await at(17 * DAY + 60 * 60000);
  assert.deepEqual([launches.length, parks()], [2, 1], "one new run");
  journal.append(endOf(launches[1], (17 * DAY) / 60000 + 61, stop));
  await at(18 * DAY);
  assert.deepEqual([launches.length, parks()], [2, 2], "the same failure parks it again");
  assert.notEqual(launches[0].commandId, launches[1].commandId);
});

test("sized triage: without a launcher the gateway publish is unchanged", async () => {
  const launches = [];
  const { publish, run } = setup({ launches });
  await run({ launchTriage: null });
  assert.equal(launches.length, 0);
  assert.equal(publish.sent.length, 1);
});

test("journal: a triage.end ends the send for the scope-busy guard and the per-ticket probe; outages are not attempts", () => {
  const entries = [
    { ts: "2026-11-14T14:00:00Z", action: "triage.publish", ok: true, command_id: "c1", agent_id: "solo-pm", ticket_id: "t1", key: "SOLO-1" },
    { ts: "2026-11-14T14:01:00Z", action: "triage.publish", ok: true, command_id: "c2", agent_id: "solo-pm", ticket_id: "t2", key: "SOLO-2" },
    { ts: "2026-11-14T14:05:00Z", action: "triage.end", ok: true, command_id: "c1", outcome: "triaged" },
    { ts: "2026-11-14T14:06:00Z", action: "triage.end", ok: true, command_id: "c2", outcome: "failed", error_code: "provider_unavailable" },
  ];
  assert.deepEqual([...endedTriageIds(entries)].sort(), ["c1", "c2"]);
  assert.equal(sentBoardTurnsByAgent(entries).get("solo-pm"), undefined);
  assert.equal(sentCommands(entries).get("t1"), undefined);
  assert.deepEqual([...triageOutageIds(entries)], ["c2"]);
});

test("policy: the hub's policy loads, every size is capped, and only write-free toolsets pass", { skip: HUB ? false : "triage hub not checked out" }, () => {
  const policy = loadPolicy(HUB);
  assert.match(policy.digest, /^[0-9a-f]{12}$/);
  for (const size of ["XS", "S", "M", "L", "XL"]) {
    const argv = hermesArgv(policy, size, { profile: "solo-pm", queryFile: "/tmp/q" });
    assert.deepEqual(argv.slice(argv.indexOf("-t"), argv.indexOf("-t") + 2), ["-t", "todo"]);
    assert.ok(argv.includes("--ignore-rules"));
    assert.equal(argv[argv.indexOf("--max-turns") + 1], String(policy.sizes[size].max_turns));
    assert.equal(argv[argv.indexOf("-m") + 1], policy.sizes[size].route);
    assert.ok(policy.sizes[size].token_budget < 1_000_000, `${size} budget is under the 1M target`);
  }
  assert.ok(policy.sizes.XS.token_budget < policy.sizes.M.token_budget && policy.sizes.M.token_budget < policy.sizes.XL.token_budget);
  const prompt = buildPrompt(policy, "S", { key: "SOLO-1", pack: { ticket: { key: "SOLO-1" } } });
  assert.match(prompt, /^Triage the ticket SOLO-1 at size S/, "the fleet's triage signature stays first");
  assert.match(prompt, /S triage: a small, well-understood change/);
  const bad = JSON.parse(JSON.stringify({ toolsets: "terminal", sizes: policy.sizes }));
  assert.throws(() => validatePolicy(bad), /toolsets/);
  const huge = JSON.parse(JSON.stringify({ toolsets: "todo", sizes: policy.sizes }));
  huge.sizes.M.max_turns = 200;
  assert.throws(() => validatePolicy(huge), /max_turns/);
  assert.equal(sizeUp("S"), "M");
  assert.equal(sizeUp("XL"), null);
});

test("packs: XS sees the ticket only; M adds neighbours and the README", { skip: HUB ? false : "triage hub not checked out" }, () => {
  const policy = loadPolicy(HUB);
  const ticket = { ref: "SOLO-1", name: "x", description_text: "a".repeat(9000), label_names: [], sub_issues: [{ ref: "SOLO-2", name: "c" }] };
  const xs = buildPack(ticket, "XS", policy, { projectPath: "/nonexistent", neighbours: ["SOLO-3 n"] });
  assert.equal(xs.neighbours, undefined);
  assert.equal(xs.ticket.sub_issues, undefined);
  assert.ok(xs.ticket.description.length < 3100);
  const m = buildPack(ticket, "M", policy, { projectPath: "/nonexistent", neighbours: ["SOLO-3 n"] });
  assert.deepEqual(m.neighbours, ["SOLO-3 n"]);
});

test("runner: guards, JSON extraction and size-shaped validation", () => {
  assert.match(triageBlock({ label_names: ["lifecycle:human"], state_group: "unstarted" }), /owner/);
  assert.match(triageBlock({ label_names: ["lifecycle:triaged"], state_group: "unstarted" }), /already/);
  assert.match(triageBlock({ label_names: [], state_group: "started", state_name: "In Progress" }), /not in Todo/);
  assert.equal(triageBlock({ label_names: ["feature"], state_group: "unstarted" }), null);
  assert.deepEqual(extractJson('sure!\n```json\n{"verdict": "triaged", "a": "}"}\n```'), { verdict: "triaged", a: "}" });
  assert.equal(extractJson("no json here"), null);
  const policy = { sizes: { XS: { ac: [2, 4] }, S: { ac: [3, 5] }, M: { ac: [4, 8] }, L: { ac: [5, 10] }, XL: { ac: [5, 12] } } };
  const v = validateProposal({ verdict: "triaged", acceptance_criteria: ["a", "b", "c", "d", "e", "f"], labels_add: ["Bug", "lifecycle:triaged", "nope"], risks: ["r"], priority: "HIGH" }, "XS", policy, ["bug", "feature"]);
  assert.equal(v.ok, true);
  assert.equal(v.proposal.acceptance_criteria.length, 4, "XS keeps at most 4");
  assert.deepEqual(v.proposal.labels_add, ["bug"], "only existing board labels, never lifecycle ones");
  const epicLabels = validateProposal({ verdict: "triaged", acceptance_criteria: ["a", "b", "c", "d"], labels_add: ["epic:n1-core", "Epic", "bug"] }, "M", policy, ["bug", "epic", "epic:n1-core"]);
  assert.deepEqual(epicLabels.proposal.labels_add, ["bug"], "never an epic label: it would make a story an undispatchable container (EARS-142/143)");
  assert.deepEqual(v.proposal.risks, [], "XS carries no risks");
  assert.equal(v.proposal.priority, "high");
  assert.equal(validateProposal({ verdict: "triaged", acceptance_criteria: [] }, "S", policy).ok, false);
  assert.equal(validateProposal({ verdict: "escalate", escalate_to: "XS" }, "S", policy).ok, false, "never down");
  assert.equal(validateProposal({ verdict: "escalate", escalate_to: "M", escalate_reason: "big" }, "S", policy).proposal.escalate_to, "M");
  assert.equal(validateProposal({ verdict: "needs_input" }, "S", policy).ok, false);
  assert.equal(validateProposal({ verdict: "triaged", acceptance_criteria: ["a"] }, "XL", policy).ok, false, "XL needs a plan");
  assert.match(writeUp({ summary: "s", acceptance_criteria: ["one", "two"], scope_out: ["x"], subtasks: [], plan_outline: [] }, "S", "[triage:v1 T-1 S]"), /^\[triage:v1 T-1 S\][\s\S]*1\. one\n2\. two[\s\S]*Out of scope:\n- x/);
});

test("applier: lifecycle:triaged is the last write, and never after a failed write-up", () => {
  const ticket = { ref: "T-1", id: "i1", description_text: "x".repeat(400), label_names: [], priority: "none", comments: [] };
  const proposal = { verdict: "triaged", summary: "s", acceptance_criteria: ["a"], scope_in: [], scope_out: [], test_notes: [], risks: [], labels_add: ["bug"], priority: "low", subtasks: [], plan_outline: [] };
  const calls = [];
  const ok = (args) => (calls.push(args.join(" ")), { ok: true });
  const r = applyProposal(ticket, proposal, "S", { projectPath: "/x", pxImpl: ok });
  assert.equal(r.outcome, "triaged");
  assert.match(calls[0], /^comment T-1 -m \[triage:v1 T-1 S\]/);
  assert.equal(calls.at(-1), "label add T-1 lifecycle:triaged");
  assert.ok(calls.includes("label add T-1 bug") && calls.includes("task update T-1 --priority low"));
  const failed = [];
  const r2 = applyProposal(ticket, proposal, "S", { projectPath: "/x", pxImpl: (args) => (failed.push(args.join(" ")), args[0] === "comment" ? { ok: false, error: "boom" } : { ok: true }) });
  assert.equal(r2.outcome, "failed");
  assert.ok(!failed.includes("label add T-1 lifecycle:triaged"));
  // A rerun after a crash: the marker is already on the ticket, so no second comment.
  const again = [];
  applyProposal({ ...ticket, comments: [{ text: "[triage:v1 T-1 S abc] ..." }] }, proposal, "S", { projectPath: "/x", pxImpl: (a) => (again.push(a.join(" ")), { ok: true }) });
  assert.ok(!again.some((c) => c.startsWith("comment")));
  assert.equal(again.at(-1), "label add T-1 lifecycle:triaged");
});

test("sizer write: no_scheme is not retried or provisioned by the runner", () => {
  const calls = [];
  const r = writeSize("NEW-1", "S", "basis", { pxImpl: (a) => (calls.push(a), { document: { ok: false, code: "no_scheme" }, status: 1 }) });
  assert.equal(r.document.code, "no_scheme");
  assert.deepEqual(calls, [["estimate", "NEW-1", "S", "--if-unset", "-m", "basis"]]);
});

test("launcher: a transient user unit named for the ticket and command, running the runner", () => {
  const { unit, argv } = launchArgv({ key: "POOL-12", commandId: "0f3a9c21-aaaa", triageId: "t", agentId: "pool-pm", boardId: "b", ticketId: "i", projectPath: "/repo" }, { env: { PATH: "/bin", HOME: "/home/x" } });
  assert.equal(unit, "krebs-triage-pool-12-0f3a9c21");
  assert.ok(argv.includes("--user") && argv.includes("--collect"));
  const limit = Number(argv.find((a) => a.startsWith("--property=RuntimeMaxSec="))?.split("=")[2]);
  assert.ok((limit + 30) * 1000 < MAX_OPEN_TRIAGE_MS, "a hung run is stopped before krebs presumes it dead and sends another");
  assert.ok(limit > 2 * Math.max(...Object.values(loadPolicy(HUB).sizes).map((s) => s.wall_seconds)), "a real run, escalated once, fits");
  assert.ok(argv.some((a) => a.endsWith("triage-runner.mjs")));
  assert.equal(argv[argv.indexOf("--profile") + 1], "pool-pm");
  assert.ok(argv.includes("--setenv=KREBS_COMMAND_ID=0f3a9c21-aaaa"), "the run's session can prove which ticket it is for");
  assert.equal(triageExecutor({}), "sized-cli");
  assert.equal(triageExecutor({ KREBS_TRIAGE_EXECUTOR: "bloodbank" }), "bloodbank");
});

test("sizer: brief from a px show ticket; Jev timeout or garbage falls back to the heuristic, never XL", async () => {
  assert.equal(acceptanceCount("- [ ] a\n- b\n1. c\nplain"), 3);
  const t = { name: "Add a back button", description_text: "On the settings page.\n- [ ] it goes back", label_names: ["ui", "repo:x"], sub_issues: [] };
  const brief = briefFromTicket(t);
  assert.deepEqual(brief.labels, ["ui"]);
  assert.equal(brief.type, "ticket");
  assert.equal(briefFromTicket({ name: "Epic: payments", description_text: "" }).type, "epic");
  const slow = () => new Promise((_, reject) => setTimeout(() => reject(Object.assign(new Error("aborted"), { name: "AbortError" })), 5));
  const timedOut = await jevClassify(brief, { fetchImpl: slow, key: "k", timeoutMs: 1, log: () => {} });
  assert.equal(timedOut.error, "timeout");
  const garbage = async () => ({ ok: true, json: async () => ({ answers: { size: { choice: "HUGE" } } }) });
  assert.equal((await jevClassify(brief, { fetchImpl: garbage, key: "k", log: () => {} })).error, "malformed");
  const down = await sizeTicket(t, { fetchImpl: slow, key: "k", timeoutMs: 1, log: () => {} });
  assert.equal(down.size, "S");
  assert.equal(down.source, "heuristic");
  assert.match(down.basis, /^S: heuristic \(Jev timeout\)/);
  const xs = await sizeTicket(t, { key: "k", log: () => {}, fetchImpl: async () => ({ ok: true, json: async () => ({ model: "jev-1.14.0", answers: { size: { choice: "XS", confidence: 0.8 }, difficulty: { score: 0.2 } } }) }) });
  assert.equal(xs.size, "XS");
  assert.equal(xs.jev.model, "jev-1.14.0");
});

// ---- round 2: children, epic planning, persistent escalation, the budget gate, outages ----------

const POLICY_SHAPE = {
  sizes: { XS: { ac: [2, 4] }, S: { ac: [3, 5] }, M: { ac: [4, 8] }, L: { ac: [5, 10] }, XL: { ac: [5, 12] } },
  children: { L: { state: "todo", min: 2, max: 6, max_size: "M", blocks_parent: true }, XL: { state: "backlog", min: 2, max: 12, max_size: "L", blocks_parent: true } },
  epic_containers: { workflow: "XL", stories_state: "backlog", min: 2, max: 12, max_size: "L" },
};

test("validation: L splits into 2..6 subtasks or none; XL needs a planning page and a story breakdown", () => {
  const ac = ["a", "b", "c", "d", "e"];
  const one = validateProposal({ verdict: "triaged", acceptance_criteria: ac, subtasks: [{ title: "only one" }] }, "L", POLICY_SHAPE);
  assert.equal(one.ok, false, "a single subtask is not a split");
  const none = validateProposal({ verdict: "triaged", acceptance_criteria: ac }, "L", POLICY_SHAPE);
  assert.equal(none.ok, true, "an L may stay whole");
  const split = validateProposal({ verdict: "triaged", acceptance_criteria: ac, subtasks: [{ title: "api", why: "w", size: "XL" }, { title: "ui", size: "S" }, { title: "API" }] }, "L", POLICY_SHAPE);
  assert.equal(split.ok, true);
  assert.deepEqual(split.proposal.subtasks.map((t) => [t.title, t.size]), [["api", "M"], ["ui", "S"]], "deduped, and no child is larger than max_size");
  assert.equal(validateProposal({ verdict: "triaged", acceptance_criteria: ac, planning_doc: "# plan" }, "XL", POLICY_SHAPE).ok, false, "XL without stories");
  assert.equal(validateProposal({ verdict: "triaged", acceptance_criteria: ac, subtasks: ["s1", "s2"] }, "XL", POLICY_SHAPE).ok, false, "XL without a planning page");
  const xl = validateProposal({ verdict: "triaged", acceptance_criteria: ac, planning_doc: "# plan", subtasks: ["s1", "s2", "s3"] }, "XL", POLICY_SHAPE);
  assert.equal(xl.ok, true);
  assert.equal(xl.proposal.planning_doc, "# plan");
  // Already split (a re-triage): existing sub-issues are not filed again, and no new split is required.
  const re = validateProposal({ verdict: "triaged", acceptance_criteria: ac, planning_doc: "p", subtasks: ["s1"] }, "XL", POLICY_SHAPE, [], { existingChildren: ["s1", "s2"] });
  assert.equal(re.ok, true);
  assert.deepEqual(re.proposal.subtasks.map((t) => t.title), ["s1"], "existing children remain available for reconciliation");
});

const confirmedLink = (a) => ({ ok: true, link: { from: { ref: a[2] }, to: { ref: a[3] }, type: "blocks", verified: true, dry_run: false } });
const confirmedCreate = (a, ref, adopted = false) => ({ ok: true, id: ref, ref, created: { id: ref, ref, created: !adopted, adopted }, was_created: !adopted, adopted, idempotencyKey: a[a.indexOf("--idempotency-key") + 1], idempotency: { fingerprint_verified: true, outcome: adopted ? "adopted" : "created", reconcile: { confirmed: true, winner: { id: ref, ref } } } });

test("children: idempotent per parent and index, each blocks the parent; epic stories join the epic instead", () => {
  const calls = [];
  let n = 10;
  const pxImpl = (args) => {
    calls.push(args.join(" "));
    if (args[1] === "create") return confirmedCreate(args, `T-${++n}`);
    return args[0] === "link" ? confirmedLink(args) : { ok: true };
  };
  const ticket = { ref: "T-1", id: "parent-uuid", label_names: [] };
  const proposal = { subtasks: [{ title: "api", why: "the endpoint", size: "M" }, { title: "ui", why: "", size: null }] };
  const { children, errors } = fileChildren(ticket, proposal, "L", { policy: POLICY_SHAPE, pxImpl });
  assert.deepEqual(errors, []);
  assert.deepEqual(children.map((c) => c.ref), ["T-11", "T-12"]);
  assert.match(calls[0], /^todo create api --idempotency-key krebs-triage:parent-uuid:[0-9a-f]{12} --idempotency-source krebs-triage -d the endpoint[\s\S]* --parent T-1$/);
  assert.equal(calls[1], "link add T-11 T-1 --blocks");
  assert.match(calls[2], /^todo create ui --idempotency-key krebs-triage:parent-uuid:[0-9a-f]{12} /);
  // The key follows the title, not the position: a retry that reorders its children adopts them.
  const key = (c) => c.match(/--idempotency-key (\S+)/)[1];
  const again = [];
  fileChildren(ticket, { subtasks: [proposal.subtasks[1], proposal.subtasks[0]] }, "L", { policy: POLICY_SHAPE, pxImpl: (a) => (again.push(a.join(" ")), a[1] === "create" ? confirmedCreate(a, "T-99", true) : { ok: true }) });
  assert.equal(key(again[0]), key(calls[2]));
  assert.ok(!calls.some((c) => c.includes("--size") || c.startsWith("estimate ")));
  // XL stories land in Backlog.
  calls.length = 0;
  fileChildren(ticket, proposal, "XL", { policy: POLICY_SHAPE, pxImpl });
  assert.match(calls[0], /^backlog create api /);
  // An epic container: stories join the epic (px epic add), no parent link and no blocking relation.
  calls.length = 0;
  const epic = { ref: "T-2", id: "epic-uuid", label_names: ["epic:checkout"] };
  const ep = fileChildren(epic, proposal, "XL", { policy: POLICY_SHAPE, mode: "epic", pxImpl });
  assert.equal(epicHandle(epic.label_names), "epic:checkout");
  assert.ok(!calls.some((c) => c.includes("--parent") || c.startsWith("link")));
  assert.equal(calls.at(-1), `epic add T-2 ${ep.children.map((c) => c.ref).join(" ")}`);
});

test("applier: an L files its children before the write-up and the stamp; a failed child is apply_failed with no stamp", () => {
  const ticket = { ref: "T-1", id: "p", description_text: "x".repeat(400), label_names: [], priority: "low", comments: [] };
  const proposal = { verdict: "triaged", summary: "s", acceptance_criteria: ["a"], scope_in: [], scope_out: [], test_notes: [], risks: [], labels_add: [], priority: null, subtasks: [{ title: "a" }, { title: "b" }], plan_outline: [], planning_doc: "" };
  const calls = [];
  let n = 0;
  const pxImpl = (args) => (calls.push(args.join(" ")), args[1] === "create" ? confirmedCreate(args, `T-${++n + 1}`) : args[0] === "link" ? confirmedLink(args) : { ok: true });
  const r = applyProposal(ticket, proposal, "L", { projectPath: "/x", pxImpl, policy: POLICY_SHAPE });
  assert.equal(r.outcome, "triaged");
  assert.deepEqual(r.children.map((c) => c.ref), ["T-2", "T-3"]);
  const commentAt = calls.findIndex((c) => c.startsWith("comment T-1"));
  assert.ok(calls.findIndex((c) => c.startsWith("todo create")) < commentAt, "children first");
  assert.match(calls[commentAt], /T-2 a[\s\S]*T-3 b/, "the write-up names the filed children");
  assert.equal(calls.at(-1), "label add T-1 lifecycle:triaged");
  const failing = [];
  const r2 = applyProposal(ticket, proposal, "L", { projectPath: "/x", policy: POLICY_SHAPE, pxImpl: (args) => (failing.push(args.join(" ")), args[1] === "create" ? { ok: false, error: "plane 500" } : { ok: true }) });
  assert.equal(r2.outcome, "failed");
  assert.equal(r2.error_code, "apply_failed");
  assert.ok(!failing.some((c) => c.includes("lifecycle:triaged")), "no stamp: the next tick retries and the keys adopt what landed");
  // An XL with a full description: the planning page is its own marked comment.
  const xlCalls = [];
  const xl = applyProposal(ticket, { ...proposal, planning_doc: "# Plan\nphases" }, "XL", { projectPath: "/x", policy: POLICY_SHAPE, pxImpl: (a) => (xlCalls.push(a.join(" ")), a[1] === "create" ? confirmedCreate(a, `T-${xlCalls.filter((c) => c.startsWith("backlog create")).length + 1}`) : a[0] === "link" ? confirmedLink(a) : { ok: true }) });
  assert.equal(xl.outcome, "triaged");
  assert.ok(xlCalls.some((c) => c.startsWith("comment T-1 -m [triage:v1 T-1 XL plan]")));
  // A retry after a partial apply (the triage comment landed, a label did not): no second set of children.
  const retry = [];
  const r3 = applyProposal({ ...ticket, sub_issues: [{ ref: "T-2", name: "a" }, { ref: "T-3", name: "b" }], comments: [{ text: "[triage:v1 T-1 L abcd1234] earlier" }] }, proposal, "L", { projectPath: "/x", policy: POLICY_SHAPE, pxImpl: (a) => (retry.push(a.join(" ")), a[1] === "create" ? confirmedCreate(a, a[2] === "a" ? "T-2" : "T-3", true) : a[0] === "link" ? confirmedLink(a) : { ok: true }) });
  assert.equal(r3.outcome, "triaged");
  assert.equal(retry.filter((c) => c.includes(" create ")).length, 2, "keyed create revalidates ownership");
  assert.equal(retry.at(-1), "label add T-1 lifecycle:triaged");
});

test("escalation: one size up once per episode, counted from the ticket's own comments; a second request parks", () => {
  assert.equal(decideEscalation({ size: "S", escalations: 0, allowed: 1, to: "M" }), "M");
  assert.equal(decideEscalation({ size: "S", escalations: 0, allowed: 1, to: "XL" }), "M", "never a jump");
  assert.equal(decideEscalation({ size: "S", escalations: 1, allowed: 1, to: "M" }), null, "a second request parks");
  assert.equal(decideEscalation({ size: "XL", escalations: 0, allowed: 1, to: "XL" }), null);
  assert.equal(decideEscalation({ size: "XL", escalations: 0, allowed: 1, mode: "epic", to: "XL" }), null);
  assert.equal(escalationsUsed({ ref: "T-1", comments: [{ text: "[triage:v1 T-1 escalate] S -> M: more" }, { text: "[triage:v1 T-1 M abc] done" }] }), 1);
  assert.equal(escalationsUsed({ ref: "T-1", comments: [{ text: "[triage:v1 T-10 escalate] S -> M" }] }), 0);
});

test("select: an epic container is a triage candidate only for the sized executor, and never for dispatch", () => {
  const t = { lane: "todo", labels: ["epic:checkout"], updatedAt: OLD };
  const now = Date.parse(OLD) + 3_600_000;
  assert.equal(triageGuard(t, now), "epic container");
  assert.equal(triageGuard(t, now, undefined, { epics: true }), null);
  assert.equal(triageGuard({ ...t, labels: ["epic:checkout", "lifecycle:triaged"] }, now, undefined, { epics: true }), "already triaged (lifecycle:triaged)");
});

test("budget gate: admission derives the turns the budget affords; the gate interrupts the gateway session at the budget", async () => {
  const policy = { budget: { preamble_tokens: 2000, chars_per_token: 3 }, sizes: { XS: { max_turns: 3, token_budget: 60_000, output_reserve: 3000 } } };
  const a = admission(policy, "XS", 30_000);
  assert.equal(a.per_call, 2000 + 10_000 + 3000);
  assert.equal(a.turns, 3);
  assert.equal(admission(policy, "XS", 150_000).turns, 1);
  assert.equal(admission(policy, "XS", 600_000).ok, false, "a prompt no call can afford is refused before any spend");
  const child = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.pid = 999_999_999;
  let tokens = 10_000;
  const interrupts = [];
  const res = runHermes(["x"], {
    wallSeconds: 60, budget: 50_000, pollMs: 5, profile: "p", nonce: "n",
    spawnImpl: () => child,
    findImpl: () => "sess-1",
    tokensImpl: () => ({ total: (tokens += 20_000) }),
    interruptImpl: (profile, session) => {
      interrupts.push([profile, session]);
      setImmediate(() => child.emit("close", 130));
      return { ok: true };
    },
  });
  const r = await res;
  assert.equal(r.stop_reason, "token_budget");
  assert.deepEqual(interrupts, [["p", "sess-1"]], "the gateway session is interrupted once, not just the client killed");
  assert.equal(r.session, "sess-1");
  assert.ok(r.peak_tokens >= 50_000 && r.peak_tokens < 50_000 + 20_000, "the overshoot is at most one poll's worth");
});

test("outages: only real provider failures match, and past OUTAGE_GRACE a day they count as attempts", () => {
  for (const s of ["HTTP 429 Too Many Requests", "status: 503", "rate limited by upstream", "the model is overloaded", "ECONNREFUSED 127.0.0.1:8642", "502 Bad Gateway"]) assert.match(s, OUTAGE, s);
  for (const s of ["provider: openai", "unavailable tool: terminal", "line 429 of file", "invalid JSON"]) assert.doesNotMatch(s, OUTAGE, s);
  const dir = mkdtempSync(join(tmpdir(), "triage-outage-"));
  const now = Date.parse("2026-12-09T15:00:00Z");
  const line = (ts) => JSON.stringify({ ts, ticket_id: "t1", error_code: "provider_unavailable" });
  writeFileSync(join(dir, "receipts.jsonl"), [line("2026-12-09T14:00:00Z"), line("2026-12-09T13:00:00Z"), line("2026-12-07T13:00:00Z"), JSON.stringify({ ts: "2026-12-09T14:00:00Z", ticket_id: "t2", error_code: "provider_unavailable" })].join("\n"));
  assert.equal(recentOutages("t1", { dir, nowMs: now }), 2);
  assert.ok(OUTAGE_GRACE >= 1 && OUTAGE_GRACE <= 5);
});

// The runner end to end, as krebs launches it, with px and hermes faked by two scripts.
function fakeWorld(ticket, answers) {
  const dir = mkdtempSync(join(tmpdir(), "triage-e2e-"));
  const state = join(dir, "state.json");
  writeFileSync(state, JSON.stringify({ ticket: { own_work: { status: "set", points: 2, point: "p" }, ...ticket }, calls: [], next: 100 }));
  writeFileSync(join(dir, "answers.json"), JSON.stringify(answers));
  const fakePx = join(dir, "px");
  writeFileSync(fakePx, `#!/usr/bin/env node
const fs = require("fs");
const S = ${JSON.stringify(state)};
const st = JSON.parse(fs.readFileSync(S, "utf8"));
const a = process.argv.slice(2).filter((x) => x !== "--json");
st.calls.push(a.join(" "));
const t = st.ticket;
const flag = (f) => (a.indexOf(f) >= 0 ? a[a.indexOf(f) + 1] : null);
let out = { ok: true };
if (a[0] === "show") out = { ok: true, ticket: t };
else if (a[0] === "schema") out = { ok: true, labels: [] };
else if (a[0] === "task" && a[1] === "list") out = { ok: true, issues: [] };
else if (a[0] === "comment") t.comments.push({ text: flag("-m") });
else if (a[0] === "estimate") { t.size = a[2]; out = { ok: true, estimate: { changed: true, size: a[2] } }; }
else if (a[0] === "attention") { t.label_names.push("lifecycle:needs-input"); t.comments.push({ text: flag("-m") }); }
else if (a[0] === "label" && a[1] === "add") t.label_names.push(a[3]);
else if (a[1] === "create") { const ref = "T-" + st.next++; out = { ok:true, id:ref, ref, created:{id:ref,ref,created:true,adopted:false}, was_created:true, adopted:false, idempotencyKey:flag('--idempotency-key'), idempotency:{fingerprint_verified:true,outcome:'created',reconcile:{confirmed:true,winner:{id:ref,ref}}} }; }
else if (a[0] === "link") out = { ok: true, link: { from: { ref: a[2] }, to: { ref: a[3] }, type: "blocks", verified: true, dry_run: false } };
fs.writeFileSync(S, JSON.stringify(st));
process.stdout.write(JSON.stringify(out));
`);
  const fakeHermes = join(dir, "hermes");
  writeFileSync(fakeHermes, `#!/usr/bin/env node
const fs = require("fs");
const F = ${JSON.stringify(join(dir, "answers.json"))};
const q = JSON.parse(fs.readFileSync(F, "utf8"));
const next = q.shift();
fs.writeFileSync(F, JSON.stringify(q));
fs.appendFileSync(${JSON.stringify(join(dir, "argv.log"))}, process.argv.slice(2).join(" ") + "\\n");
const qf = process.argv[process.argv.indexOf("--query-file") + 1];
fs.appendFileSync(${JSON.stringify(join(dir, "prompts.log"))}, fs.readFileSync(qf, "utf8") + "\\n<<<END>>>\\n");
process.stdout.write(JSON.stringify(next) + "\\n");
process.stderr.write("session_id: fake-" + q.length + "\\n");
`);
  chmodSync(fakePx, 0o755);
  chmodSync(fakeHermes, 0o755);
  const pilot = join(dir, "pilot", "src");
  mkdirSync(pilot, { recursive: true });
  writeFileSync(join(dir, "pilot", "package.json"), JSON.stringify({ type: "module" }));
  writeFileSync(join(pilot, "plane.js"), "export class Plane { async activities() { return [{verb:'created',created_at:'2020-01-01T00:00:00Z'}] } }\n");
  writeFileSync(join(pilot, "config.js"), "export function loadConfig() { return {provider:'plane', workspace:'fake', board:'fake-board'} }\n");
  const run = () => {
    const r = spawnSync(process.execPath, ["--no-warnings", fileURLToPath(new URL("../triage-runner.mjs", import.meta.url)), "--project-path", dir, "--ref", ticket.ref, "--profile", "fake-pm", "--no-jev", ...(ticket.size ? ["--size", ticket.size] : [])], {
      encoding: "utf8",
      env: { ...process.env, KREBS_PILOT_DIR: join(dir, "pilot"), TRIAGE_PX_BIN: fakePx, TRIAGE_HERMES_BIN: fakeHermes, TRIAGE_STATE_DIR: join(dir, "state"), TRIAGE_HUB_DIR: HUB },
    });
    return { result: JSON.parse(r.stdout.trim().split("\n").pop()), state: JSON.parse(readFileSync(state, "utf8")), argv: readFileSync(join(dir, "argv.log"), "utf8").trim().split("\n"), prompts: readFileSync(join(dir, "prompts.log"), "utf8").split("\n<<<END>>>\n").filter(Boolean) };
  };
  return { run };
}

const fakeTicket = (over = {}) => ({ id: "11111111-2222-3333-4444-555555555555", project: "fake-board", ref: "T-1", name: "Rework the checkout flow", description_text: "x".repeat(400), state_group: "unstarted", state_name: "Todo", label_names: [], comments: [], sub_issues: [], priority: "medium", ...over });
const AC = ["a", "b", "c", "d", "e"];

test("runner e2e: an escalation goes one size up once; a second request parks with lifecycle:needs-input", { skip: HUB ? false : "triage hub not checked out" }, () => {
  const w = fakeWorld(fakeTicket({ size: "S" }), [
    { verdict: "escalate", escalate_to: "M", escalate_reason: "three services" },
    { verdict: "escalate", escalate_to: "L", escalate_reason: "even bigger" },
  ]);
  const { result, state, argv } = w.run();
  assert.equal(result.outcome, "parked");
  assert.equal(result.escalated_from, "S");
  assert.equal(argv.length, 2, "two model calls, never a third");
  assert.equal(state.ticket.comments.filter((c) => c.text.includes("[triage:v1 T-1 escalate]")).length, 1);
  assert.ok(state.ticket.label_names.includes("lifecycle:needs-input"));
  assert.ok(!state.ticket.label_names.includes("lifecycle:triaged"));
  assert.equal(state.ticket.size, "S", "an existing size is a person's or agent's: the escalation leaves it");
  assert.match(argv[0], /--source oneshot/);
});

test("runner e2e: a retry after an escalation cannot escalate again (the episode's count is on the ticket)", { skip: HUB ? false : "triage hub not checked out" }, () => {
  const w = fakeWorld(fakeTicket({ size: "M", comments: [{ text: "[triage:v1 T-1 escalate] S -> M: earlier run" }] }), [{ verdict: "escalate", escalate_to: "L" }]);
  const { result, argv } = w.run();
  assert.equal(result.outcome, "parked");
  assert.equal(argv.length, 1);
});

test("runner e2e: an L files its children (Todo, each blocking the parent) and stamps lifecycle:triaged last", { skip: HUB ? false : "triage hub not checked out" }, () => {
  const w = fakeWorld(fakeTicket({ size: "L" }), [{ verdict: "triaged", summary: "s", acceptance_criteria: AC, subtasks: [{ title: "api", why: "w", size: "M" }, { title: "ui", size: "S" }, { title: "migration", size: "S" }] }]);
  const { result, state, argv } = w.run();
  assert.equal(result.outcome, "triaged", JSON.stringify(result));
  assert.deepEqual(result.children.map((c) => c.ref), ["T-100", "T-101", "T-102"]);
  assert.equal(state.calls.filter((c) => /^todo create [\s\S]* --parent T-1/.test(c)).length, 3);
  assert.deepEqual(state.calls.filter((c) => c.startsWith("link add")), ["link add T-100 T-1 --blocks", "link add T-101 T-1 --blocks", "link add T-102 T-1 --blocks"]);
  assert.equal(state.calls.at(-1), "label add T-1 lifecycle:triaged");
  const turns = Number(argv[0].match(/--max-turns (\d+)/)[1]);
  assert.ok(turns >= 1 && turns <= 8);
});

test("runner e2e: an epic container gets the XL planning pass: a planning page, stories that join the epic, no size write", { skip: HUB ? false : "triage hub not checked out" }, () => {
  const w = fakeWorld(fakeTicket({ label_names: ["epic:checkout"], name: "Checkout v2" }), [{ verdict: "triaged", summary: "s", acceptance_criteria: AC, planning_doc: "# Checkout v2\n## Phases\n1. carts", subtasks: ["cart service", "payment step", "receipt email"] }]);
  const { result, state, argv } = w.run();
  assert.equal(result.outcome, "triaged", JSON.stringify(result));
  assert.equal(result.mode, "epic");
  assert.equal(result.size, "XL");
  assert.ok(!state.calls.some((c) => c.startsWith("estimate")), "an epic is not sized for dispatch");
  assert.equal(state.calls.filter((c) => c.startsWith("backlog create") && !c.includes("--parent")).length, 3);
  assert.ok(state.calls.includes("epic add T-1 T-100 T-101 T-102"));
  assert.ok(state.calls.some((c) => c.startsWith("comment T-1 -m [triage:v1 T-1 XL plan]")));
  assert.equal(state.calls.at(-1), "label add T-1 lifecycle:triaged");
  assert.match(argv[0], /-m \S+/);
});

test("shared boards: the runner writes through the checkout whose scope_label owns the ticket (TOLT root/game/forge)", () => {
  const root = mkdtempSync(join(tmpdir(), "triage-scope-"));
  const bind = (dir, scope, extra = {}) => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, ".project.json"), JSON.stringify({ ticket_provider: { type: "plane", board_id: "B", scope_label: scope, ...extra } }));
  };
  bind(root, "repo:tolt");
  bind(join(root, "game"), "repo:game", { scope_default: true });
  bind(join(root, "forge"), "repo:forge");
  mkdirSync(join(root, "docs"));
  assert.equal(scopeRepo(root, ["epic", "repo:game"]), join(root, "game"), "a repo:game epic on the root PM's board is written from the game checkout");
  assert.equal(scopeRepo(root, ["repo:forge"]), join(root, "forge"));
  assert.equal(scopeRepo(root, ["repo:tolt"]), root);
  assert.equal(scopeRepo(root, []), join(root, "game"), "no repo: label: the board's scope_default binding");
  assert.equal(scopeRepo(join(root, "forge"), ["repo:game"]), join(root, "game"), "a sibling binding");
  assert.equal(scopeRepo(join(root, "docs"), ["repo:game"]), join(root, "docs"), "an unscoped binding is used as it is");
  assert.equal(scopeRepo(root, ["repo:nowhere"]), root, "no binding found: px gives the refusal");
});

test("packs: every size sees the ticket's newest comments (oldest first), never the sizer's basis or escalation markers", { skip: HUB ? false : "triage hub not checked out" }, () => {
  const policy = loadPolicy(HUB);
  const comments = [
    { created_at: "2026-12-09T15:01:45Z", actor_name: "agent (claude-code)", text: "[px-agent:claude-code:1464321e] Code landed, live switch NOT flipped." },
    { created_at: "2026-12-09T15:39:16Z", actor_name: "agent (claude-code)", text: "[px-agent:claude-code:1464321e] Cutover design: the window starts at 06:00 local, not midnight." },
    { created_at: "2026-12-09T15:50:16Z", actor_name: "agent (krebs-triage)", text: "[triage-size:v1 4cc35aeb] [px-agent:krebs-triage:4cc35aeb] M: Jev M 0.64" },
    { created_at: "2026-12-09T15:51:00Z", actor_name: "agent (krebs-triage)", text: "[triage:v1 T-1 escalate] S -> M: more scope" },
  ];
  for (const size of ["XS", "S", "M", "L", "XL"]) {
    assert.ok(policy.sizes[size].pack.comments > 0 && policy.sizes[size].pack.comments_chars > 0, `${size} packs comments`);
    const pack = buildPack({ ref: "T-1", name: "x", description_text: "Collect from local midnight.", label_names: [], comments }, size, policy, { projectPath: "/nonexistent", trim: 3 });
    assert.deepEqual(pack.ticket.comments.map((c) => c.text), ["Code landed, live switch NOT flipped.", "Cutover design: the window starts at 06:00 local, not midnight."], `${size}: oldest first, machinery left out, px tags stripped, kept at the deepest trim`);
    assert.equal(pack.ticket.comments[1].at, "2026-12-09 15:39Z");
  }
  const many = Array.from({ length: 30 }, (_, i) => ({ created_at: `2026-12-09T10:${String(i).padStart(2, "0")}:00Z`, actor_name: "p", text: `c${i} ${"y".repeat(900)}` }));
  const { comments: kept, omitted } = packComments(many, 6, 3000);
  assert.ok(kept.length <= 6 && kept.reduce((n, c) => n + c.text.length, 0) < 3000 + 6 * 40, "within the count and the char cap");
  assert.match(kept.at(-1).text, /^c29 /, "the newest is always kept");
  assert.equal(omitted, 30 - kept.length);
  assert.deepEqual(packComments(many, 0, 0), { comments: [], omitted: 0 });
  const prompt = buildPrompt(policy, "M", { key: "T-1", pack: { ticket: { key: "T-1", comments: kept } } });
  assert.match(prompt, /pack\.ticket\.comments \(oldest first\) are newer than the description/);
});

test("runner e2e: the model is shown the comments that refined the scope", { skip: HUB ? false : "triage hub not checked out" }, () => {
  const w = fakeWorld(fakeTicket({ size: "M", comments: [{ created_at: "2026-12-09T15:39:16Z", actor_name: "Jarad", text: "Design changed: 06:00 cutover, not midnight." }] }), [{ verdict: "triaged", summary: "s", acceptance_criteria: AC, scope_in: ["x"], scope_out: ["y"], test_notes: ["t"], risks: ["r"] }]);
  const { result, prompts } = w.run();
  assert.equal(result.outcome, "triaged", JSON.stringify(result));
  assert.equal(result.runs[0].comments_in_pack, 1);
  assert.match(prompts[0], /Design changed: 06:00 cutover, not midnight\./);
});

test("routes: XL plans on auto/orchestrator; a route the profile cannot call is refused before spend; a fallback is recorded", { skip: HUB ? false : "triage hub not checked out" }, () => {
  const policy = loadPolicy(HUB);
  assert.equal(policy.sizes.XL.route, "automaticai/auto/orchestrator", "PM keys 403 on auto/strong; the fallback chain served every XL run on auto/subagent");
  const home = mkdtempSync(join(tmpdir(), "triage-home-"));
  mkdirSync(join(home, ".hermes", "profiles", "pm"), { recursive: true });
  writeFileSync(join(home, ".hermes", "profiles", "pm", "config.yaml"), "providers:\n  automaticai:\n    models:\n    - automaticai/personal/sol\n    - automaticai/auto\n    - automaticai/auto/orchestrator\n    - automaticai/auto/subagent\n    - automaticai/auto/fast\n");
  for (const size of ["XS", "S", "M", "L", "XL"]) assert.equal(routeServable("pm", policy.sizes[size].route, home).ok, true, `${size} route is callable by a templated PM`);
  const no = routeServable("pm", "automaticai/auto/strong", home);
  assert.equal(no.ok, false);
  assert.match(no.why, /not among the 5 AutomaticAI models profile pm lists/);
  assert.equal(routeServable("nobody", "automaticai/auto/strong", home).ok, true, "no config: not second-guessed");
  assert.equal(routeHonoured("automaticai/auto/orchestrator", { served_models: ["automaticai/auto/orchestrator"], fallback_active: false }), true);
  assert.equal(routeHonoured("automaticai/auto/strong", { served_models: ["automaticai/auto/subagent"], fallback_active: true }), false);
  assert.equal(routeHonoured("automaticai/auto/fast", null), null);
  // sessionTokens reads the served model per call and the gateway runtime's fallback flag.
  const db = new DatabaseSync(join(home, ".hermes", "profiles", "pm", "state.db"));
  db.exec(`create table sessions (id text, parent_session_id text, model text, model_config text, input_tokens int, cache_read_tokens int, cache_write_tokens int, output_tokens int, api_call_count int, tool_call_count int);
           create table session_model_usage (session_id text, model text, task text, input_tokens int, cache_read_tokens int, cache_write_tokens int, output_tokens int, api_call_count int);`);
  db.prepare("insert into sessions values (?,?,?,?,?,?,?,?,?,?)").run("s1", null, "automaticai/auto/subagent", JSON.stringify({ gateway_runtime: { model: "automaticai/auto/subagent", fallback_active: true } }), 5758, 0, 0, 2929, 1, 0);
  db.prepare("insert into session_model_usage values (?,?,?,?,?,?,?,?)").run("s1", "automaticai/auto/subagent", null, 5758, 0, 0, 2929, 1);
  db.close();
  const t = sessionTokens("pm", "s1", home);
  assert.equal(t.total, 8687);
  assert.deepEqual(t.served_models, ["automaticai/auto/subagent"]);
  assert.equal(t.fallback_active, true);
  assert.equal(routeHonoured("automaticai/auto/strong", t), false, "EARS-47's XL run, as recorded on 2026-12-09");
});

test("wall clock: a stop before the session is on disk keeps trying the gateway interrupt until it lands", async () => {
  const child = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.pid = 999_999_998;
  let finds = 0;
  const interrupts = [];
  const r = await runHermes(["x"], {
    wallSeconds: 0.02, pollMs: 250, profile: "p", nonce: "n",
    spawnImpl: () => child,
    findImpl: () => (++finds >= 3 ? "sess-late" : null),
    tokensImpl: () => null,
    interruptImpl: (profile, session) => {
      interrupts.push(session);
      setImmediate(() => child.emit("close", 130));
      return { ok: true };
    },
  });
  assert.equal(r.stop_reason, "wall_clock");
  assert.deepEqual(interrupts, ["sess-late"], "interrupted once, as soon as the session appeared");
  assert.equal(r.interrupted.ok, true);
  assert.equal(r.session, "sess-late");
});
