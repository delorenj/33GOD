// BB-54: every tick and every decision in the tick journal becomes one event, once.

import { test } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { loadBloodbank } from "../deps.mjs";
import { DECISION_TYPE, JournalEvents, TICK_TYPE, eventForLine } from "../events.mjs";
import { Journal } from "../journal.mjs";
import { scopesFromRegistry } from "../registry.mjs";
import { runTick } from "../run.mjs";
import { FakePlane, NOW, OTHER, fakePublisher, issue, registryFixture, tempDir } from "./helpers.mjs";

const { fleet, nats, registry: bbRegistry } = loadBloodbank();
const TICK = "tick:2026-11-14T15:00:00.000Z";
const TICKET = "6f6a1c52-8a53-4a38-9f5b-0c3f6f0f0a11";
const BOARD = "0711da94-284a-4db1-86e8-d7ca37c26d45";
const base = { ts: "2026-11-14T15:00:01.000Z", tick: TICK, agent_id: "other-pm", board_id: BOARD, key: "OTH-7", ticket_id: TICKET, ok: true };
const of = (entry) => eventForLine({ fleet, nats }, JSON.stringify(entry));

test("each journaled decision is one event that says what, to which ticket and why", () => {
  const cases = [
    [{ action: "dispatch.publish", command_id: "c-1" }, { decision: "dispatch", ok: true, command_id: "c-1" }],
    [{ action: "dispatch.publish", republish: true }, { decision: "dispatch", republished: true }],
    [{ action: "dispatch.publish", ok: false, error: "nats: connection refused" }, { decision: "dispatch", ok: false, error: "nats: connection refused" }],
    [{ action: "dispatch.write", ok: false, error: "HTTP 400" }, { decision: "dispatch", ok: false, error: "HTTP 400" }],
    [{ action: "dispatch.dropped", why: "moved to Done" }, { decision: "drop", cause: "moved to Done" }],
    [{ action: "repair", why: "Done carries agent:working", removed: ["agent:working"] }, { decision: "repair", labels_removed: ["agent:working"] }],
    [{ action: "orphan.release", why: "last turn completed 2 h ago", to: "Todo", cause: "provider_unavailable" }, { decision: "release", moved_to: "Todo", cause_code: "provider_unavailable", cause: "last turn completed 2 h ago" }],
    [{ action: "orphan.unstick", why: "no agent turn" }, { decision: "unstick" }],
    [{ action: "orphan.fail", why: "last turn failed", releases: 2 }, { decision: "hold", cause_code: "turns_without_handback" }],
    [{ action: "orphan.park", why: "last turn failed", stopped_by: "candystore-pm", to: "Todo" }, { decision: "pause", cause: "candystore-pm stopped its last turn", cause_code: "cancelled_by_operator" }],
    [{ action: "loop.park", stage: "triage", attempts: 3 }, { decision: "hold", cause_code: "triage_turns_used_up", attempt: 3, cause: "asked for triage 3 times and got no outcome" }],
    [{ action: "hold.wake", blockers: ["PX-3 Done"] }, { decision: "wake", cause: "everything it waited on is finished: PX-3 Done" }],
    [{ action: "hold.wake", blockers: [], reason: "unnamed" }, { decision: "wake", cause_code: "unnamed_blocker" }],
    [{ action: "triage.publish", command_id: "c-2" }, { decision: "triage", command_id: "c-2" }],
    [{ action: "review.publish", command_id: "c-3", attempt: 2 }, { decision: "review", attempt: 2 }],
  ];
  for (const [entry, want] of cases) {
    const event = of({ ...base, ...entry });
    assert.equal(event.type, DECISION_TYPE, entry.action);
    for (const [k, v] of Object.entries({ tick_id: TICK, ticket_ref: "OTH-7", board: "OTH", ticket_id: TICKET, agent_id: "other-pm", ...want })) {
      assert.deepEqual(event.data[k], v, `${entry.action} ${k}`);
    }
    assert.ok(event.data.cause, `${entry.action} says why`);
    assert.equal(event.orderingKey, "krebs:OTH-7");
    assert.equal(event.correlationId, fleet.ticketCorrelationId(BOARD, TICKET), "on the ticket's own thread");
    assert.equal(event.observedAt, base.ts);
  }
});

test("steps, other facts and torn lines are not decisions", () => {
  for (const entry of [{ action: "dispatch.intent" }, { action: "dispatch.write" }, { action: "triage.end" }, { action: "attention.publish" }, { action: "tick.scope_error", key: undefined }]) {
    assert.equal(of({ ...base, ...entry }), null, entry.action);
  }
  assert.equal(eventForLine({ fleet, nats }, '{"ts":"2026'), null);
});

test("every event fits its schema", (t) => {
  const check = (event) => nats.validateEnvelope(event.type, nats.buildEnvelope(event).envelope);
  try {
    check(of({ ...base, action: "repair", why: "x" }));
  } catch (err) {
    if (/no generated canonical schema/.test(err.message)) return t.skip("this bloodbank build predates the krebs schemas");
    throw err;
  }
  for (const entry of [
    { action: "tick", ok: true, trigger: "schedule", scopes: 21, dispatched: 1 },
    { action: "tick", ok: false, trigger: "plane-edit", trigger_detail: "x".repeat(900), board: BOARD, scopes: 1, errors: 1 },
    { action: "repair", why: "y".repeat(900), removed: ["agent:working"] },
    { action: "orphan.release", why: "z", to: "Todo", cause: "provider_unavailable" },
    { action: "loop.park", stage: "review", attempts: 3, error_code: "size_not_allowed" },
    { action: "dispatch.publish", ok: false, error: "nats: connection refused", republish: true, command_id: "2773708b-0e69-5e5b-837d-13fecc58ead4" },
  ]) {
    assert.doesNotThrow(() => check(of({ ...base, ...entry })), entry.action);
  }
});

function outbox(over = {}) {
  const dir = tempDir();
  const journalPath = join(dir, "tick-journal.jsonl");
  const publish = over.publish ?? fakePublisher();
  const events = new JournalEvents({ journalPath, fleet, nats, publish });
  return { journalPath, journal: new Journal(journalPath), publish, events };
}

test("history is never announced; each later line is sent once, in order", async () => {
  const { journal, publish, events } = outbox();
  journal.append({ ...base, action: "repair", why: "old" });
  events.begin();
  assert.deepEqual(await events.flush(), { sent: 0, waiting: 0 });
  journal.append({ ...base, action: "dispatch.intent" });
  journal.append({ ...base, action: "dispatch.publish" });
  journal.append({ ts: base.ts, tick: TICK, action: "tick", ok: true, trigger: "schedule" });
  assert.deepEqual(await events.flush(), { sent: 2, waiting: 0 });
  assert.deepEqual(publish.sent.map((e) => e.type), [DECISION_TYPE, TICK_TYPE]);
  events.begin();
  assert.deepEqual(await events.flush(), { sent: 0, waiting: 0 });
});

test("an unreachable bus delays events and loses none; the resend is the same event", async () => {
  let down = true;
  const publish = fakePublisher({ fail: () => down });
  const { journal, events } = outbox({ publish });
  events.begin();
  journal.append({ ...base, action: "triage.publish" });
  journal.append({ ts: base.ts, tick: TICK, action: "tick", ok: true, trigger: "schedule" });
  const first = await events.flush();
  assert.deepEqual([first.sent, first.waiting, first.error], [0, 2, "nats: connection refused"]);
  down = false;
  assert.deepEqual(await events.flush(), { sent: 2, waiting: 0 });
  assert.equal(publish.sent[0].eventId, publish.sent[1].eventId);
  assert.equal(publish.sent[1].msgId, publish.sent[1].eventId, "the bus drops a repeat");
  assert.notEqual(publish.sent[1].eventId, publish.sent[2].eventId);
});

test("a half-written line waits, a replaced journal is read from its start, and the cap is not a loss", async () => {
  const { journalPath, journal, publish, events } = outbox();
  events.begin();
  const line = JSON.stringify({ ...base, action: "repair", why: "café" });
  appendFileSync(journalPath, line.slice(0, 40));
  assert.deepEqual(await events.flush(), { sent: 0, waiting: 0 });
  appendFileSync(journalPath, `${line.slice(40)}\n`);
  for (const key of ["OTH-8", "OTH-9"]) journal.append({ ...base, key, action: "repair", why: "r" });
  assert.deepEqual(await events.flush({ limit: 2 }), { sent: 2, waiting: 1 });
  assert.deepEqual(await events.flush(), { sent: 1, waiting: 0 });
  assert.deepEqual(publish.sent.map((e) => e.data.ticket_ref), ["OTH-7", "OTH-8", "OTH-9"]);
  writeFileSync(journalPath, `${JSON.stringify({ ...base, key: "OTH-1", action: "repair", why: "r" })}\n`);
  assert.deepEqual(await events.flush(), { sent: 1, waiting: 0 });
});

test("a real run: its decisions and its summary agree with the events, and a quiet run sends one", async () => {
  const { journal, publish: sink, events } = outbox();
  const plane = new FakePlane({ [OTHER]: { issues: [issue({ seq: 1, labels: ["lifecycle:triaged"] }), issue({ seq: 2, state: "done", labels: ["agent:working"] })] } });
  const registry = registryFixture();
  const { scopes, skipped } = scopesFromRegistry(registry, { activation: bbRegistry.bloodbankActivation, executionMode: () => "legacy", board: "OTH" });
  const run = () => runTick({ registry, scopes, skipped, plane, fleet, nats, publish: fakePublisher(), journal, now: () => NOW, timeZone: "America/New_York" });
  events.begin();
  await run();
  await events.flush();
  const sent = sink.sent.splice(0);
  assert.deepEqual(sent.map((e) => e.data.decision ?? "tick"), ["repair", "dispatch", "tick"]);
  const tick = sent.at(-1).data;
  assert.deepEqual([tick.repaired, tick.dispatched, tick.released, tick.errors], [1, 1, 0, 0]);
  assert.ok(sent.slice(0, 2).every((e) => e.data.tick_id === tick.tick_id && e.data.ticket_id));
  await run();
  await events.flush();
  assert.deepEqual(sink.sent.map((e) => e.type), [TICK_TYPE], "a run that changed nothing is only its summary");
});
