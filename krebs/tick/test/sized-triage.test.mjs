import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

import { loadBloodbank } from "../deps.mjs";
import { scopesFromRegistry } from "../registry.mjs";
import { runTick } from "../run.mjs";
import { MemoryJournal, endedTriageIds, sentBoardTurnsByAgent, sentCommands, triageOutageIds } from "../journal.mjs";
import { FakePlane, NOW, SOLO, fakePublisher, issue, registryFixture } from "./helpers.mjs";
import { buildPrompt, hermesArgv, loadPolicy, sizeUp, validatePolicy } from "../triage-policy.mjs";
import { applyProposal, extractJson, triageBlock, validateProposal, writeUp, buildPack, writeSize } from "../triage-runner.mjs";
import { launchArgv, unitName, triageExecutor } from "../triage-launch.mjs";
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
  return { journal, publish, run: (over = {}) => runTick({ registry, scopes, skipped, plane, fleet, nats, publish, journal, now: () => NOW, timeZone: "America/New_York", launchTriage, ...over }) };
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

test("sizer write: a board with no t-shirt scheme yet is provisioned once and the write retried", () => {
  const calls = [];
  let provisioned = false;
  const pxImpl = (args) => {
    calls.push(args.join(" "));
    if (args[0] === "estimate" && args[1] === "setup") return (provisioned = true), { ok: true, setup: { boards: [{ status: "ok", action: "created" }] } };
    return provisioned ? { ok: true, estimate: { changed: true, size: "S" } } : { ok: false, code: "no_scheme", error: "NEW has no t-shirt estimate scheme" };
  };
  const r = writeSize("NEW-1", "S", "[triage-size:v1 x] S: basis", { projectPath: "/repo", pxImpl });
  assert.equal(r.provisioned, "created");
  assert.equal(r.wrote.ok, true);
  assert.deepEqual(calls, ["estimate NEW-1 S --if-unset -m [triage-size:v1 x] S: basis", "estimate setup --apply", "estimate NEW-1 S --if-unset -m [triage-size:v1 x] S: basis"]);
  // Any other refusal is not retried, and a board that has a scheme is never set up again.
  const other = [];
  const r2 = writeSize("T-1", "S", "m", { pxImpl: (a) => (other.push(a.join(" ")), { ok: false, code: "cross_scope_write", error: "no" }) });
  assert.equal(r2.provisioned, null);
  assert.equal(other.length, 1);
});

test("launcher: a transient user unit named for the ticket and command, running the runner", () => {
  const { unit, argv } = launchArgv({ key: "POOL-12", commandId: "0f3a9c21-aaaa", triageId: "t", agentId: "pool-pm", boardId: "b", ticketId: "i", projectPath: "/repo" }, { env: { PATH: "/bin", HOME: "/home/x" } });
  assert.equal(unit, "krebs-triage-pool-12-0f3a9c21");
  assert.ok(argv.includes("--user") && argv.includes("--collect"));
  assert.ok(argv.some((a) => a.endsWith("triage-runner.mjs")));
  assert.equal(argv[argv.indexOf("--profile") + 1], "pool-pm");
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
