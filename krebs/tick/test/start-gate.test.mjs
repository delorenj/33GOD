// The start gate inside the tick (33GOD-208): a dispatch is decided, registered,
// written, proven from Plane's activity and only then sent. Throwaway authority
// stores and an in-memory Plane that logs activity the way Plane does.

import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";

import { loadBloodbank } from "../deps.mjs";
import { scopesFromRegistry } from "../registry.mjs";
import { runTick } from "../run.mjs";
import { Journal, pendingPublishes } from "../journal.mjs";
import * as A from "../../lineage/index.mjs";
import { createStartGate } from "../../start/gate.mjs";
import { startStatus } from "../../start/index.mjs";
import { startBegin, startSettle } from "../../start/external.mjs";
import { withDb } from "../../test/authority/helpers.mjs";
import { FakePlane, NOW, SOLO, fakePublisher, issue, labelId, registryFixture, tempDir } from "./helpers.mjs";

const bb = loadBloodbank();
const WORKSPACE = "ws-33god";
const TICK = "member-tick"; // the member the tick writes to Plane with
const OPERATOR = "member-operator";
const RELAY = "member-relay";
const CUTOVER = { version: 2, cutover: "2026-11-01T00:00:00Z" };
const key = (seq) => `plane:${WORKSPACE}:i-${seq}`;

/** FakePlane with what the gate reads: a member, parents, estimates, and an activity row per changed field. */
class LoggingPlane extends FakePlane {
  constructor(tickets, now) {
    super({ [SOLO]: { issues: tickets } });
    this.now = now;
    this.rows = 0;
    this.during = null; // (id) => void, runs just before a PATCH applies: another writer
    this.silent = false; // Plane's activity worker is down
    for (const t of this.board(SOLO).issues.values()) this.log(t.id, { verb: "created", field: null }, t.created_at, t.creator ?? "member-solo");
  }

  log(id, row, at = this.now().toISOString(), actor = TICK) {
    if (this.silent) return;
    (this.activity[id] ??= []).push({ id: `act-${++this.rows}`, verb: "updated", old_value: null, new_value: null, old_identifier: null, new_identifier: null, created_at: at, epoch: Math.floor(Date.parse(at) / 1000), actor, ...row });
  }

  move(id, state, actor, at = this.now().toISOString()) {
    const row = this.board(SOLO).issues.get(id);
    this.log(id, { field: "state", old_identifier: row.state, new_identifier: state }, at, actor);
    Object.assign(row, { state, updated_at: at });
  }

  async me() {
    return { id: TICK };
  }

  async editIssue(id, edit = {}, ws, board) {
    this.during?.(id);
    const before = structuredClone(this.board(board).issues.get(id));
    const after = await super.editIssue(id, edit, ws, board);
    this.board(board).issues.get(id).updated_at = this.now().toISOString();
    if (edit.fields?.state && edit.fields.state !== before.state) this.log(id, { field: "state", old_identifier: before.state, new_identifier: after.state });
    for (const l of after.labels.filter((x) => !before.labels.includes(x))) this.log(id, { field: "labels", new_value: l.slice(2), new_identifier: l });
    return after;
  }
}

function ticket(seq, { labels = ["lifecycle:triaged"], parent = null, estimate = 3, created = "2026-11-10T09:00:00Z", assignees = [], ...rest } = {}) {
  return { ...issue({ seq, labels, ...rest }), workspace: WORKSPACE, parent: parent ? `i-${parent}` : null, estimate_point: estimate, created_at: created, assignees };
}

function rig(tickets, { policy = { version: 1, cutover: null }, registered = true, publisher, flushMs } = {}) {
  const dir = tempDir();
  let clock = NOW.getTime();
  const now = () => new Date((clock += 1000)); // every reading is a second later: one edit, one epoch
  const registry = registryFixture();
  const opts = { dbPath: join(dir, "authority.sqlite3"), hostId: "host-1", registry: ["solo-pm", "33god-pm"], operators: [OPERATOR], policy, now, env: {} };
  if (registered) A.init({ workspace_key: `plane:${WORKSPACE}`, operator_member_uuids: [OPERATOR], agent_identities: { "33god-pm": RELAY, "someone-pm": "member-solo" } }, opts);
  const plane = new LoggingPlane(tickets, now);
  const journal = new Journal(join(dir, "journal.jsonl"));
  const order = [];
  const publish = publisher ?? fakePublisher();
  const send = async (c) => {
    order.push(c.type.split(".").slice(1).join("."));
    return publish(c);
  };
  const emit = async (row) => (order.push(row.type.split(".").slice(1).join(".")), { ok: true });
  const startGate = createStartGate({ plane, opts, publish: () => A.publish({}, { ...opts, emit }), pause: async () => {}, ...(flushMs ? { flushMs } : {}) });
  return {
    plane, journal, opts, order, publish, startGate,
    later: (ms) => (clock += ms),
    lines: (action) => journal.read().filter((e) => e.action === action),
    starts: () => withDb(opts.dbPath, (db) => db.prepare("SELECT * FROM start_decision ORDER BY rowid").all()),
    labels: (seq) => plane.board(SOLO).issues.get(`i-${seq}`).labels.map((l) => l.slice(2)).sort(),
    state: (seq) => plane.board(SOLO).issues.get(`i-${seq}`).state,
    comments: () => plane.calls.filter((c) => c.method === "comment"),
    async tick(extra = {}) {
      const { scopes, skipped } = scopesFromRegistry(registry, { activation: bb.registry.bloodbankActivation, board: "SOLO", defaultWorkspace: "33god" });
      const report = await runTick({ registry, scopes, skipped, plane, fleet: bb.fleet, nats: bb.nats, publish: send, journal, now, timeZone: "America/New_York", startGate, ...extra });
      return report.scopes[0];
    },
  };
}

test("a dispatch is decided, registered and proven, and the decision reaches the bus before the work order", async () => {
  const r = rig([ticket(1, { state: "backlog", labels: [] }), ticket(2, { parent: 1 }), ticket(3, { parent: 2, state: "backlog", labels: [] })]);
  const out = await r.tick();
  assert.deepEqual(out.errors, []);
  assert.equal(out.dispatches[0].result, "dispatched", JSON.stringify(out.dispatches));
  const [s] = r.starts();
  assert.deepEqual([s.ticket_key, s.actor, s.decision, s.provider_outcome, s.writer], [key(2), "solo-pm", "permitted", "confirmed", "krebs-tick"]);
  const snap = A.snapshot({ workspace_key: `plane:${WORKSPACE}`, at: "latest" }, r.opts);
  assert.deepEqual(snap.roots.flatMap((x) => x.members.map((m) => [m.ticket_key, m.parent_key])).sort(), [[key(1), null], [key(2), key(1)], [key(3), key(2)]]);
  assert.ok(r.order.indexOf("ticket.start_decision.recorded") >= 0 && r.order.indexOf("ticket.start_decision.recorded") < r.order.indexOf("agent.invocation.start"), r.order.join(" "));
  const [d] = r.lines("start.decision");
  assert.deepEqual([d.decision, d.proceed, d.operation_id, d.key], ["permitted", true, s.operation_id, "SOLO-2"]);
  assert.equal(r.lines("start.receipt")[0].provider_outcome, "confirmed");
  assert.equal(withDb(r.opts.dbPath, (db) => db.prepare("SELECT origin FROM ticket WHERE ticket_key = ?").get(key(2)).origin), "agent", "an enrolled agent member created it");
});

test("a ticket the operator's member created is registered as unknown, never human", async () => {
  const r = rig([{ ...ticket(1), creator: OPERATOR }]);
  assert.equal((await r.tick()).dispatches[0].result, "dispatched");
  const row = withDb(r.opts.dbPath, (db) => db.prepare("SELECT origin, human_root FROM ticket").get());
  assert.deepEqual([row.origin, row.human_root], ["unknown", 0]);
});

test("V19: from the cutover a new leaf without an estimate stays in Todo and the next ticket takes the slot", async () => {
  const late = { policy: CUTOVER };
  const r = rig([ticket(1, { estimate: null, sort: 1 }), ticket(2, { sort: 2 })], late);
  // Registered when they were created, as the cutover needs.
  for (const seq of [1, 2]) {
    const head = A.storeInfo(r.opts);
    A.mutate({ principal: { agent_id: "33god-pm", plane_member_uuid: RELAY }, operation_id: `00000000-0000-4000-8000-00000000000${seq}`, workspace_key: `plane:${WORKSPACE}`, incarnation: head.incarnation, expected_revision: head.heads[`plane:${WORKSPACE}`], kind: "create", targets: [key(seq)], parent_key: null, ticket: { project_uuid: SOLO, origin: "unknown" }, evidence: { source: "plane_activity", ref: "a", observed_at: NOW.toISOString(), actor_member_uuid: RELAY } }, r.opts);
  }
  const out = await r.tick();
  assert.deepEqual(out.dispatches.map((d) => [d.key, d.result]), [["SOLO-1", "skipped"], ["SOLO-2", "dispatched"]]);
  assert.match(out.dispatches[0].why, /estimate_missing/);
  assert.equal(r.state(1), "s-todo");
  const before = r.starts().length;
  await r.tick();
  assert.equal(r.starts().length, before, "the same refusal is stored once");
});

test("before the cutover a missing estimate is noted and the ticket still starts", async () => {
  const r = rig([ticket(1, { estimate: null })]);
  assert.equal((await r.tick()).dispatches[0].result, "dispatched");
  assert.deepEqual(r.lines("start.decision")[0].advisories, ["estimate_missing"]);
  assert.equal(startStatus({}, r.opts).without_estimate, 1);
});

test("a ticket created after the cutover that nobody registered is not started", async () => {
  const r = rig([ticket(1)], { policy: CUTOVER });
  const [d] = (await r.tick()).dispatches;
  assert.deepEqual([d.result, d.why], ["skipped", "no start decision: ticket_not_registered"]);
  assert.equal(r.publish.sent.length, 0);
});

test("V31: a hold or the operator's name on an ancestor keeps the ticket in Todo", async () => {
  for (const parent of [{ labels: ["lifecycle:needs-input"] }, { labels: [], assignees: [OPERATOR] }]) {
    const r = rig([ticket(1, { state: "backlog", ...parent }), ticket(2, { parent: 1 })]);
    const [d] = (await r.tick()).dispatches;
    assert.deepEqual([d.result, d.why], ["skipped", "start refused: held"]);
    assert.equal(r.state(2), "s-todo");
  }
});

test("the lineage follows Plane: a moved ticket, a new child, a deleted child", async () => {
  const r = rig([ticket(1, { state: "backlog", labels: [] }), ticket(4, { state: "backlog", labels: [] }), ticket(2, { parent: 1 }), ticket(3, { parent: 2, state: "backlog", labels: [] })]);
  await r.tick();
  const issues = r.plane.board(SOLO).issues;
  issues.delete("i-3");
  issues.set("i-5", ticket(5, { parent: 2, state: "backlog", labels: [] }));
  issues.get("i-2").parent = "i-4";
  r.plane.move("i-2", "s-todo", TICK);
  issues.get("i-2").labels = [labelId("lifecycle:triaged")];
  const out = await r.tick();
  assert.equal(out.dispatches[0].result, "dispatched", JSON.stringify(out.dispatches));
  const snap = A.snapshot({ workspace_key: `plane:${WORKSPACE}`, at: "latest" }, r.opts);
  const parents = Object.fromEntries(snap.roots.flatMap((x) => x.members.filter((m) => m.tombstoned_rev === null).map((m) => [m.ticket_key, m.parent_key])));
  assert.equal(parents[key(2)], key(4));
  assert.equal(parents[key(5)], key(2));
  assert.equal(key(3) in parents, false);
  assert.deepEqual(r.starts().map((s) => s.provider_outcome), ["confirmed", "confirmed"]);
});

test("an authority that cannot answer stops a dispatch only from the cutover", async () => {
  const before = rig([ticket(1)], { registered: false });
  const out = await before.tick();
  assert.equal(out.dispatches[0].result, "dispatched");
  assert.match(out.warnings.join(), /started without a start decision: store_missing/);
  const after = rig([ticket(1)], { registered: false, policy: CUTOVER });
  assert.equal((await after.tick()).dispatches[0].result, "skipped");
  assert.equal(after.state(1), "s-todo");
});

test("V21: another writer during the start: the ticket is held, nothing is reversed, no work order goes out", async () => {
  const r = rig([ticket(1)]);
  r.plane.during = (id) => {
    r.plane.during = null;
    r.plane.log(id, { field: "labels", new_value: "feature" }, undefined, "member-other");
  };
  const out = await r.tick();
  assert.equal(out.dispatches[0].result, "withheld");
  assert.equal(r.state(1), "s-ip");
  assert.deepEqual(r.labels(1), ["lifecycle:needs-input", "lifecycle:triaged"]);
  assert.equal(r.starts()[0].provider_outcome, "unknown");
  assert.match(r.comments()[0].html, /did not send the work order/);
  assert.equal(r.publish.sent.filter((c) => c.kind === "command").length, 0);
  assert.deepEqual(pendingPublishes(r.journal.read()), [], "and no later tick sends it");
  await r.tick();
  assert.equal(r.publish.sent.filter((c) => c.kind === "command").length, 0);
});

test("V21: a person's own hold is respected: no label, no comment, no work order", async () => {
  const r = rig([ticket(1)]);
  r.plane.during = (id) => {
    r.plane.during = null;
    r.plane.board(SOLO).issues.get(id).labels.push(labelId("lifecycle:human"));
    r.plane.log(id, { field: "labels", new_value: "lifecycle:human" }, undefined, OPERATOR);
  };
  const out = await r.tick();
  assert.equal(out.dispatches[0].result, "withheld");
  assert.equal(r.plane.writes().length, 1);
  assert.deepEqual(r.comments(), []);
});

test("Plane refuses the write: the start is not applied and the next version may start", async () => {
  const r = rig([ticket(1)]);
  r.plane.failWrite = () => Object.assign(new Error("PATCH -> HTTP 400"), { status: 400 });
  assert.equal((await r.tick()).dispatches[0].result, "write failed");
  assert.equal(r.starts()[0].provider_outcome, "not_applied");
  r.plane.failWrite = null;
  assert.equal((await r.tick()).dispatches[0].result, "dispatched");
});

test("V33: a write that timed out but applied is confirmed, and its work order goes out on the next tick", async () => {
  const r = rig([ticket(1)]);
  const edit = r.plane.editIssue.bind(r.plane);
  r.plane.editIssue = async (...args) => {
    await edit(...args);
    r.plane.editIssue = edit;
    throw new Error("timeout");
  };
  assert.equal((await r.tick()).dispatches[0].result, "write failed");
  assert.equal(r.starts()[0].provider_outcome, "confirmed");
  assert.equal((await r.tick()).republishes[0].result, "republished");
});

test("no activity yet: the work order goes out, and a later tick settles the start", async () => {
  const r = rig([ticket(1)]);
  r.plane.silent = true;
  assert.equal((await r.tick()).dispatches[0].result, "dispatched");
  assert.equal(r.starts()[0].provider_outcome, "in_flight");
  await r.tick();
  assert.equal(r.starts()[0].provider_outcome, "in_flight");
  r.plane.silent = false;
  r.plane.log("i-1", { field: "state", old_identifier: "s-todo", new_identifier: "s-ip" });
  await r.tick();
  assert.equal(r.starts()[0].provider_outcome, "confirmed");
});

test("a start never proven in 15 minutes is held once", async () => {
  const r = rig([ticket(1)]);
  r.plane.silent = true;
  await r.tick();
  r.later(16 * 60_000);
  const out = await r.tick();
  assert.equal(out.parks[0].result, "parked");
  assert.deepEqual(r.labels(1), ["agent:working", "lifecycle:needs-input", "lifecycle:triaged"], "its turn may be running");
  assert.equal(r.starts()[0].provider_outcome, "unknown");
  assert.equal((await r.tick()).parks.length, 0);
});

test("V22, V35: a move nobody asked for is parked from the cutover, the operator's never, and nothing is moved back", async () => {
  const run = async (actor, policy) => {
    const r = rig([ticket(1, { labels: [] })], { policy });
    await r.tick();
    r.plane.move("i-1", "s-ip", actor);
    r.later(2 * 60_000);
    const out = await r.tick();
    assert.equal(r.state(1), "s-ip");
    return [r.lines("start.native").map((e) => e.disposition), out.parks.map((p) => p.result), r.labels(1)];
  };
  assert.deepEqual(await run("member-automation", CUTOVER), [["parked"], ["parked"], ["lifecycle:needs-input"]]);
  assert.deepEqual(await run(OPERATOR, CUTOVER), [["operator"], [], []]);
  assert.deepEqual(await run("member-automation", undefined), [["recorded"], [], []]);
});

test("a slow bus delays the work order by the limit at most", async () => {
  const r = rig([ticket(1)], { flushMs: 20 });
  const stuck = createStartGate({ plane: r.plane, opts: r.opts, publish: () => new Promise((done) => setTimeout(done, 500).unref()), pause: async () => {}, flushMs: 20 });
  const began = Date.now();
  assert.equal((await r.tick({ startGate: stuck })).dispatches[0].result, "dispatched");
  assert.ok(Date.now() - began < 450, `${Date.now() - began} ms`);
});

const interleave = (r) => {
  r.plane.during = (id) => {
    r.plane.during = null;
    r.plane.log(id, { field: "labels", new_value: "feature" }, undefined, "member-other");
  };
};
const commands = (r) => r.publish.sent.filter((c) => c.kind === "command").length;

test("an edit during the start withholds the work order even when holding the ticket fails; the next tick holds it", async () => {
  const r = rig([ticket(1)]);
  interleave(r);
  let writes = 0;
  r.plane.failWrite = () => (++writes === 2 ? new Error("PATCH -> HTTP 500") : null);
  const out = await r.tick();
  assert.equal(out.dispatches[0].result, "withheld");
  assert.equal(out.parks[0].result, "failed");
  assert.equal(r.starts()[0].provider_outcome, "in_flight");
  assert.equal(commands(r), 0);
  assert.equal((await r.tick()).parks[0].result, "parked");
  assert.deepEqual(r.labels(1), ["lifecycle:needs-input", "lifecycle:triaged"]);
  assert.equal(r.starts()[0].provider_outcome, "unknown");
  assert.match(r.comments()[0].html, /did not send the work order/);
  assert.equal((await r.tick()).parks.length, 0);
  assert.equal(commands(r), 0);
});

test("a crash right after the receipt of an interleaved start: the next tick holds the ticket and sends nothing", async () => {
  const r = rig([ticket(1)]);
  interleave(r);
  const record = r.journal.append.bind(r.journal);
  r.journal.append = (e) => {
    record(e);
    if (e.action === "start.receipt") throw new Error("crash");
  };
  await r.tick().catch(() => null);
  r.journal.append = record;
  assert.equal(pendingPublishes(r.journal.read()).length, 1);
  const out = await r.tick();
  assert.equal(out.parks[0].result, "parked");
  assert.equal(out.republishes[0].result, "dropped");
  assert.equal(commands(r), 0);
});

test("a ticket held over its start does not get its owed work order in the same tick, held or not", async () => {
  for (const [failHold, result] of [[false, "dropped"], [true, "waiting"]]) {
    const publish = fakePublisher();
    let down = true;
    const r = rig([ticket(1)], { publisher: async (c) => { if (down && c.kind === "command") throw new Error("bus down"); return publish(c); } });
    r.plane.silent = true;
    assert.equal((await r.tick()).dispatches[0].result, "publish failed");
    down = false;
    r.later(16 * 60_000);
    if (failHold) r.plane.failWrite = () => new Error("PATCH -> HTTP 500");
    const out = await r.tick();
    assert.equal(out.republishes[0].result, result);
    assert.equal(publish.sent.filter((c) => c.kind === "command").length, 0);
  }
});

test("a native start whose hold failed is held by the next tick, and one that left In Progress is forgotten", async () => {
  const r = rig([ticket(1, { labels: [] }), ticket(2, { labels: [] })], { policy: CUTOVER });
  await r.tick();
  for (const id of ["i-1", "i-2"]) r.plane.move(id, "s-ip", "member-automation");
  r.later(2 * 60_000);
  r.plane.failWrite = () => new Error("PATCH -> HTTP 500");
  assert.deepEqual((await r.tick()).parks.map((p) => p.result), ["failed", "failed"]);
  r.plane.failWrite = null;
  r.plane.move("i-2", "s-todo", OPERATOR);
  assert.deepEqual((await r.tick()).parks.map((p) => [p.key, p.result]), [["SOLO-1", "parked"]]);
  assert.equal((await r.tick()).parks.length, 0);
  assert.deepEqual([r.labels(1), r.labels(2)], [["lifecycle:needs-input"], []]);
});

test("a move Plane has not logged yet is still found", async () => {
  const r = rig([ticket(1, { labels: [] })]);
  await r.tick();
  r.plane.silent = true;
  r.plane.move("i-1", "s-ip", "member-automation");
  await r.tick();
  r.plane.silent = false;
  r.plane.log("i-1", { field: "state", old_identifier: "s-todo", new_identifier: "s-ip" }, undefined, "member-automation");
  r.later(2 * 60_000);
  await r.tick();
  assert.deepEqual(r.lines("start.native").map((e) => e.disposition), ["recorded"]);
});

test("a refusal is asked again once the agent is registered", async () => {
  const r = rig([ticket(1)]);
  const known = r.opts.registry;
  r.opts.registry = ["33god-pm"];
  const gate = createStartGate({ plane: r.plane, opts: r.opts, publish: async () => {}, pause: async () => {} });
  assert.match((await r.tick({ startGate: gate })).dispatches[0].why, /actor_unknown/);
  r.opts.registry = known;
  assert.equal((await r.tick({ startGate: gate })).dispatches[0].result, "dispatched");
});

test("more refused tickets than one tick tries do not keep the ones behind them waiting for good", async () => {
  const held = ticket(1, { state: "backlog", labels: ["lifecycle:needs-input"] });
  const r = rig([held, ...[2, 3, 4, 5, 6, 7, 8, 9].map((n) => ticket(n, { parent: 1, sort: n })), ticket(10, { sort: 10 })]);
  assert.equal((await r.tick()).dispatches.some((d) => d.result === "dispatched"), false);
  assert.deepEqual((await r.tick()).dispatches.filter((d) => d.result === "dispatched").map((d) => d.key), ["SOLO-10"]);
});

// --- a writer outside the tick: krebs authority start-begin / start-settle (PX-58) ---

const PM = "member-pm";

/** Pilot's side over the same rig: ask, write with the PM's key the way `px claim` does, say what happened. */
function pilot(r, { member = PM, client = "hermes" } = {}) {
  const opts = { ...r.opts, identities: { "solo-pm": PM }, pause: async () => {} };
  const connect = async () => ({ plane: r.plane, base: "https://plane.example" });
  let n = 0;
  return {
    begin: (id = "i-1", extra = {}) => startBegin({ schema: "krebs.start-begin/1", workspace_slug: "33god", board_uuid: SOLO, issue_uuid: id, identifier: "SOLO", to_state_uuid: "s-ip", writer_member_uuid: member, client, writer: "pilot", request_id: `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`, also_writes: { labels: [labelId("agent:working")], assignees: [PM] }, ...extra }, opts, connect),
    write(id = "i-1", actor = member) {
      const at = r.opts.now().toISOString();
      r.plane.log(id, { field: "assignees", new_value: "pm", new_identifier: PM }, at, actor);
      r.plane.log(id, { field: "labels", new_value: "agent:working", new_identifier: labelId("agent:working") }, at, actor);
      r.plane.move(id, "s-ip", actor, at);
    },
    settle: (started, patch = "applied", extra = {}) => startSettle({ schema: "krebs.start-settle/1", started, patch, ...extra }, opts, connect),
  };
}

test("PX-58: a registered agent's start is decided under its own name, and its claim is proven whole", async () => {
  const r = rig([ticket(1)]);
  const px = pilot(r);
  const d = await px.begin();
  assert.deepEqual([d.proceed, d.decision, d.undecided], [true, "permitted", null], JSON.stringify(d));
  assert.equal(d.updated_at, r.plane.board(SOLO).issues.get("i-1").updated_at);
  const [s] = r.starts();
  assert.deepEqual([s.actor, s.writer, JSON.parse(s.inputs).expected.writer_member_uuid], ["solo-pm", "pilot", PM]);
  px.write();
  assert.deepEqual(await px.settle(d.started), { outcome: "ok", schema: "krebs.start-settle/1", provider_outcome: "confirmed", why: "activity_shows_this_start" });
});

test("PX-58: the same request gets the same answer, and its id serves nothing else", async () => {
  const r = rig([ticket(1), ticket(2), ticket(3, { labels: ["lifecycle:blocked"] })]);
  const px = pilot(r);
  const again = { request_id: "00000000-0000-4000-8000-0000000000aa" };
  const first = await px.begin("i-1", again);
  assert.deepEqual((await px.begin("i-1", again)).started, first.started);
  // Another lane, another writer's writes or another ticket is another request, decided on its own.
  for (const other of [{ also_writes: { labels: [], assignees: [] } }, { writer_member_uuid: "member-solo" }]) assert.notEqual((await px.begin("i-1", { ...again, ...other })).started?.operation_id, first.started.operation_id);
  assert.notEqual((await px.begin("i-2", again)).started.operation_id, first.started.operation_id);
  // What became of it is recorded: asking again is not a second permission.
  await px.settle(first.started, "refused");
  const late = await px.begin("i-1", again);
  assert.deepEqual([late.proceed, late.started, late.reasons[0].code], [false, null, "request_finished"]);
  const no = { request_id: "00000000-0000-4000-8000-0000000000ab" };
  for (let i = 0; i < 2; i++) assert.deepEqual((({ proceed, decision, reasons }) => [proceed, decision, reasons.map((x) => x.code)])(await px.begin("i-3", no)), [false, "refused", ["held"]]);
  assert.equal(r.starts().length, 5);
});

test("PX-58: two writers ask for one ticket: one may go, the other is told to wait", async () => {
  const r = rig([ticket(1)]);
  const px = pilot(r);
  const [a, b] = [await px.begin(), await px.begin()];
  assert.deepEqual([a.proceed, b.proceed, b.reasons[0].code], [true, false, "start_in_flight"]);
  // The first one's PATCH is refused by Plane: the ticket is free again.
  assert.equal((await px.settle(a.started, "refused")).provider_outcome, "not_applied");
  assert.equal((await px.begin()).proceed, true);
});

test("PX-58: a start whose answer was lost is settled by the next one that asks, without a sweep", async () => {
  const r = rig([ticket(1)]);
  const px = pilot(r);
  await px.begin();
  px.write();
  r.plane.move("i-1", "s-todo", PM);
  const d = await px.begin();
  assert.equal(d.decision, "permitted", JSON.stringify(d));
  assert.deepEqual(r.starts().map((s) => s.provider_outcome), ["confirmed", "in_flight"]);
});

test("PX-58: the tick's sweep settles another writer's start by that writer's member and lane", async () => {
  const r = rig([ticket(1)]);
  const px = pilot(r);
  const d = await px.begin();
  r.plane.silent = true;
  px.write();
  assert.equal((await px.settle(d.started)).provider_outcome, "in_flight");
  r.plane.silent = false;
  px.write();
  await r.tick();
  assert.equal(r.starts()[0].provider_outcome, "confirmed");
});

test("PX-58: a PATCH that fell back to another key is proven by that key's member, also in a later sweep", async () => {
  const r = rig([ticket(1)]);
  const px = pilot(r);
  const d = await px.begin();
  assert.equal((await px.settle(d.started, "applied", { writer_member_uuid: OPERATOR })).provider_outcome, "in_flight");
  px.write("i-1", OPERATOR);
  await r.tick();
  assert.equal(r.starts()[0].provider_outcome, "confirmed");
});

test("PX-58: a hold put on between the decision and the write is not called part of the start", async () => {
  const r = rig([ticket(1)]);
  const px = pilot(r);
  const d = await px.begin();
  r.plane.log("i-1", { field: "labels", new_value: "lifecycle:human", new_identifier: labelId("lifecycle:human") }, undefined, OPERATOR);
  px.write();
  const s = await px.settle(d.started);
  assert.deepEqual([s.provider_outcome, s.why], ["in_flight", "another_writer"]);
});

test("PX-58: the operator is not asked; a session without an identity goes through until the cutover covers the ticket", async () => {
  const ask = async (who, policy, created) => {
    const r = rig([ticket(1, { created })], { policy });
    const d = await pilot(r, who).begin();
    assert.equal(r.starts().length, 0);
    return [d.proceed, d.decision, d.reasons.map((x) => x.code)];
  };
  const person = { member: OPERATOR, client: null };
  const session = { member: OPERATOR, client: "claude-code" };
  assert.deepEqual(await ask(person, CUTOVER), [true, "not_asked", []]);
  assert.deepEqual(await ask(session, undefined), [true, "not_asked", ["no_registered_agent"]]);
  assert.deepEqual(await ask(session, CUTOVER), [false, "not_asked", ["no_registered_agent"]]);
  assert.deepEqual(await ask(session, CUTOVER, "2026-10-01T00:00:00Z"), [true, "not_asked", ["no_registered_agent"]]);
});

test("PX-58: what Krebs cannot decide goes through before the cutover and is held after it", async () => {
  for (const [policy, proceed] of [[undefined, true], [CUTOVER, false]]) {
    const missing = await pilot(rig([ticket(1)], { registered: false, policy })).begin();
    assert.deepEqual([missing.proceed, missing.decision, missing.undecided], [proceed, "undecided", "store_missing"]);
    const r = rig([ticket(1)], { policy });
    r.plane.failActivities = () => new Error("HTTP 502");
    assert.deepEqual((({ proceed: p, decision }) => [p, decision])(await pilot(r).begin()), [proceed, "undecided"]);
  }
});

test("PX-58: a malformed request is refused, and a test run never reaches the live store", async () => {
  const px = pilot(rig([ticket(1)]));
  for (const extra of [{ schema: "x" }, { request_id: "1" }, { also_writes: { labels: [1] } }, { to_state_uuid: "" }]) assert.equal((await px.begin("i-1", extra)).outcome, "bad_request", JSON.stringify(extra));
  const d = await startBegin({ schema: "krebs.start-begin/1", workspace_slug: "33god", board_uuid: SOLO, issue_uuid: "i-1", to_state_uuid: "s-ip", writer_member_uuid: PM, writer: "pilot", request_id: "00000000-0000-4000-8000-0000000000ac" }, { env: { NODE_TEST_CONTEXT: "1", HOME: tempDir() } }, () => assert.fail("reached Plane"));
  assert.equal(d.undecided, "a test run has no lineage authority");
});
