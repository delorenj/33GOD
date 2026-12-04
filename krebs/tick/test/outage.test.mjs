// A model-provider outage is infrastructure, not an agent failure (2026-12-03/04: the gateway's auto pool ran dry
// and Krebs labelled four tickets agent:failed for turns nobody could have finished). The gateway marks such a
// turn bloodbank.agent.invocation.failed error_code=provider_unavailable; Krebs releases the orphan as usual but
// never counts that turn or that release toward a strike.

import { test } from "node:test";
import assert from "node:assert/strict";

import { loadBloodbank } from "../deps.mjs";
import { scopesFromRegistry } from "../registry.mjs";
import { ORPHAN_RELEASE_LIMIT, TRIAGE_MAX_ATTEMPTS, runTick } from "../run.mjs";
import { MemoryJournal, releaseCounts } from "../journal.mjs";
import { PROVIDER_UNAVAILABLE, turnState } from "../liveness.mjs";
import { judgeBoardTurn } from "../turns.mjs";
import { OUTAGE_WHY, invocationsOf, lastEndWasOutage } from "../status.mjs";
import { FakePlane, NOW, fakePublisher, issue, labelId, registryFixture } from "./helpers.mjs";

const { fleet, nats, registry: bbRegistry } = loadBloodbank();
const NOW_MS = NOW.getTime();
const MIN = 60000;
const minsAgo = (m) => new Date(NOW_MS - m * MIN).toISOString();
const OLD = minsAgo(120);
const OTHER = "b-other";

const ev = (type, minutes, { id = "inv-1", data = {} } = {}) => ({ type, time: minsAgo(minutes), domain: type.split(".")[1], data: { invocation_id: id, ...data } });
const failedOutage = (minutes, id = "inv-1") =>
  ev("bloodbank.agent.invocation.failed", minutes, { id, data: { error_code: PROVIDER_UNAVAILABLE, failure_data: { failure_reason: "billing", refusal: "native.terminal_missing" } } });

function setup({ issues, liveness, journal = new MemoryJournal() }) {
  const plane = new FakePlane({ [OTHER]: { issues } });
  const registry = registryFixture();
  const { scopes, skipped } = scopesFromRegistry(registry, { activation: bbRegistry.bloodbankActivation, executionMode: () => "legacy", board: "OTH" });
  const publish = fakePublisher();
  const run = (over = {}) =>
    runTick({ registry, scopes, skipped, plane, fleet, nats, publish, journal, now: () => NOW, timeZone: "America/New_York", liveness, ...over });
  return { plane, publish, journal, run };
}

const outageVerdict = { live: false, why: "the model provider was unavailable for the last turn (2.0 h ago); nothing since", lastEnd: { type: "failed", at: OLD, code: PROVIDER_UNAVAILABLE }, providerUnavailable: true, outageIds: [] };
const plainVerdict = { live: false, why: "last turn failed 2.0 h ago; nothing since", lastEnd: { type: "failed", at: OLD, code: "hermes_turn_error" }, providerUnavailable: false, outageIds: [] };

test("turnState: a turn that failed with provider_unavailable is flagged, with its code and its id", () => {
  const v = turnState({ key: "X-1", nowMs: NOW_MS, correlated: [ev("bloodbank.agent.invocation.started", 300), failedOutage(200)] });
  assert.equal(v.live, false);
  assert.equal(v.providerUnavailable, true);
  assert.equal(v.lastEnd.code, PROVIDER_UNAVAILABLE);
  assert.deepEqual(v.outageIds, ["inv-1"]);
  assert.match(v.why, /model provider was unavailable/);
});

test("turnState: an ordinary failure, or a later completed turn, is not an outage; the code is still reported", () => {
  const plain = turnState({ key: "X-1", nowMs: NOW_MS, correlated: [ev("bloodbank.agent.invocation.started", 300), ev("bloodbank.agent.invocation.failed", 200, { data: { error_code: "hermes_turn_error" } })] });
  assert.equal(plain.providerUnavailable, false);
  assert.equal(plain.lastEnd.code, "hermes_turn_error");
  assert.match(plain.why, /last turn failed/);
  const recovered = turnState({
    key: "X-1",
    nowMs: NOW_MS,
    correlated: [failedOutage(300, "inv-1"), ev("bloodbank.agent.invocation.started", 200, { id: "inv-2" }), ev("bloodbank.agent.invocation.completed", 100, { id: "inv-2" })],
  });
  assert.equal(recovered.providerUnavailable, false, "the most recent ended turn decides");
  assert.deepEqual(recovered.outageIds, ["inv-1"], "but the earlier outage is still on record for the attempt caps");
});

test("orphan sweep: an outage release is not held with agent:failed, even past ORPHAN_RELEASE_LIMIT, and says so", async () => {
  const prior = Array.from({ length: ORPHAN_RELEASE_LIMIT }, (_, i) => ({ ts: minsAgo(600 + i * 60), action: "orphan.release", ok: true, ticket_id: "i-7", key: "OTH-7" }));
  const journal = new MemoryJournal(prior);
  const { plane, run } = setup({ journal, liveness: async () => outageVerdict, issues: [issue({ seq: 7, state: "ip", labels: ["agent:working", "lifecycle:triaged"], updated: OLD })] });
  const report = await run();
  const s = report.scopes[0];
  assert.equal(s.orphans[0].result, "released");
  assert.equal(s.orphans[0].outage, true);
  const release = plane.writes().find((w) => w.id === "i-7" && w.fields.state);
  assert.deepEqual([release.fields, release.addLabels, release.removeLabels], [{ state: "s-todo" }, [], [labelId("agent:working")]]);
  assert.ok(!plane.boards[OTHER].issues.get("i-7").labels.includes(labelId("agent:failed")));
  assert.match(plane.calls.find((c) => c.method === "comment").html, /model provider was unavailable/);
  const rel = journal.read().filter((e) => e.action === "orphan.release").pop();
  assert.equal(rel.cause, "provider_unavailable");
  assert.equal(journal.read().filter((e) => e.action === "orphan.fail").length, 0);
});

test("orphan sweep: outage releases never accumulate toward the limit; a later real orphan is released, not held", async () => {
  const outages = Array.from({ length: 6 }, (_, i) => ({ ts: minsAgo(600 + i * 60), action: "orphan.release", ok: true, cause: "provider_unavailable", ticket_id: "i-7" }));
  assert.equal(releaseCounts(outages, NOW_MS - 7 * 86400000).get("i-7"), undefined);
  const { plane, run } = setup({ journal: new MemoryJournal(outages), liveness: async () => plainVerdict, issues: [issue({ seq: 7, state: "ip", labels: ["lifecycle:triaged"], updated: OLD })] });
  const report = await run();
  assert.equal(report.scopes[0].orphans[0].result, "released");
  assert.ok(!plane.boards[OTHER].issues.get("i-7").labels.includes(labelId("agent:failed")));
  assert.doesNotMatch(plane.calls.find((c) => c.method === "comment").html, /model provider was unavailable/, "an ordinary release keeps the ordinary comment");
});

test("orphan sweep: real releases still count and an ordinary failure is still held (the guard is untouched)", async () => {
  const prior = Array.from({ length: ORPHAN_RELEASE_LIMIT }, (_, i) => ({ ts: minsAgo(600 + i * 60), action: "orphan.release", ok: true, ticket_id: "i-7" }));
  const { plane, run } = setup({ journal: new MemoryJournal(prior), liveness: async () => plainVerdict, issues: [issue({ seq: 7, state: "ip", labels: ["lifecycle:triaged"], updated: OLD })] });
  const report = await run();
  assert.equal(report.scopes[0].orphans[0].result, "held");
  assert.ok(plane.boards[OTHER].issues.get("i-7").labels.includes(labelId("agent:failed")));
});

test("orphan sweep: an outage release still respects the per-scope release cap", async () => {
  const issues = [1, 2, 3].map((n) => issue({ seq: n, state: "ip", labels: ["lifecycle:triaged"], updated: OLD }));
  const { run } = setup({ liveness: async () => outageVerdict, issues });
  const report = await run();
  assert.deepEqual(report.scopes[0].orphans.map((o) => o.result).sort(), ["capped", "released", "released"]);
});

test("judgeBoardTurn: provider_unavailable turns are no attempt; the retry gap still spaces them", async () => {
  const plane = new FakePlane({ [OTHER]: { issues: [] } });
  const ticket = { id: "i-4", stateName: "Todo" };
  const sends = (...mins) => mins.map((m, i) => ({ at: minsAgo(m), commandId: `c${i}` }));
  const j = (s, outageIds) => judgeBoardTurn({ plane, ws: "33god", board: OTHER, ticket, stage: "triage", sends: s, nowMs: NOW_MS, outageIds: new Set(outageIds) });
  plane.activity["i-4"] = [];
  assert.equal((await j(sends(500, 400, 300), [])).action, "park", "three real turns park it");
  const allOutage = await j(sends(500, 400, 300), ["c0", "c1", "c2"]);
  assert.equal(allOutage.action, "send", "three outage turns do not");
  assert.equal(allOutage.attempt, 4, "the command ordinal stays unique (ids must not repeat)");
  assert.equal(allOutage.outages, 3);
  assert.equal((await j(sends(500, 400, 300), ["c0", "c2"])).action, "send", "one real turn counts one attempt");
  const recent = await j(sends(10), ["c0"]);
  assert.equal(recent.action, "wait");
  assert.match(recent.why, /model provider was unavailable/);
  assert.equal(recent.sent, 0);
});

test("runTick: three triage turns that died on a provider outage do not park the ticket with agent:failed", async () => {
  const entered = NOW_MS - 700 * MIN;
  const sentAt = [600, 500, 400];
  const journal = new MemoryJournal(sentAt.map((m, i) => ({ ts: minsAgo(m), action: "triage.publish", ok: true, ticket_id: "i-39", agent_id: "other-pm", board_id: OTHER, key: "OTH-39", command_id: `cmd-${i}`, ticket_updated_at: minsAgo(m) })));
  const liveness = async () => ({ ...outageVerdict, outageIds: ["cmd-0", "cmd-1", "cmd-2"] });
  const env = setup({ journal, liveness, issues: [issue({ seq: 39, state: "todo", labels: [], updated: minsAgo(60) })] });
  env.plane.activity["i-39"] = [{ created_at: new Date(entered).toISOString(), verb: "created", field: null, old_value: null, new_value: null }];
  const priorEntries = journal.read();
  const report = await env.run();
  const s = report.scopes[0];
  assert.deepEqual(s.parks, [], "no park");
  assert.ok(!env.plane.boards[OTHER].issues.get("i-39").labels.includes(labelId("agent:failed")));
  assert.equal(s.triage.length > 0 || env.publish.sent.length > 0, true, "it is asked again");
  assert.equal(TRIAGE_MAX_ATTEMPTS, 3);
  // control: the same journal with ordinary failures parks it
  const control = setup({ journal: new MemoryJournal(priorEntries), liveness: async () => plainVerdict, issues: [issue({ seq: 39, state: "todo", labels: [], updated: minsAgo(60) })] });
  control.plane.activity["i-39"] = env.plane.activity["i-39"];
  const cr = await control.run();
  assert.equal(cr.scopes[0].parks.length, 1);
});

test("status: a ticket whose last turn died on an outage is explained as one", () => {
  const events = [
    ev("bloodbank.agent.invocation.started", 300),
    ev("bloodbank.agent.invocation.failed", 200, { data: { error_code: PROVIDER_UNAVAILABLE } }),
  ].map((e) => ({ ...e, time: e.time }));
  assert.equal(lastEndWasOutage(invocationsOf(events)), true);
  assert.equal(lastEndWasOutage(invocationsOf([ev("bloodbank.agent.invocation.failed", 200, { data: { error_code: "hermes_turn_error" } })])), false);
  assert.match(OUTAGE_WHY, /model provider was unavailable/);
  assert.match(OUTAGE_WHY, /counts toward no limit/);
});
