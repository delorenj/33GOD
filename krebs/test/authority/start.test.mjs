// Start decisions (krebs-i19-authority/3, section 6; vectors V19 to V21, V31 to V33, V35).

import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { A, AGENT, OPERATOR_MEMBER, OTHER_AGENT, RELAY, T, countRows, makeAuthority, withDb } from "./helpers.mjs";
import { holdDone, holdsDue, judgeReceipt, lineageView, openStarts, pointsOf, recordNativeStarts, start, startDetailed, startPolicy, startReceipt, startReconcile, startStatus, startsSince, unwatched } from "../../start/index.mjs";

const CREATED = "2027-01-02T09:00:00Z";
const UPDATED = "2027-01-02T10:00:00.400000Z";
const READ_AT = "2027-01-02T10:05:00.000Z";
const CUTOVER = { version: 2, cutover: "2027-01-01T00:00:00Z" };
const WRITER = "member-writer";
const IP = "s-ip";

function authority({ policy = { version: 1, cutover: null }, at = READ_AT } = {}) {
  const auth = makeAuthority();
  let clock = at;
  const opts = { ...auth.opts, policy, now: () => new Date(clock) };
  const api = {
    auth, opts,
    setNow: (iso) => (clock = iso),
    read(name, { issue = {}, children = [], ancestors = [], ...extra } = {}) {
      const facts = (n, more = {}) => ({ ticket_key: T(n), updated_at: UPDATED, labels: [], assignees: [], ...more });
      return { lineage_revision: auth.rev, issue: facts(name, { created_at: CREATED, state: "Todo", estimate_point: 3, ...issue }), children: children.map((c) => ({ ticket_key: T(c) })), ancestors: ancestors.map((a) => (typeof a === "string" ? facts(a) : facts(a.name, a))), read_at: READ_AT, ...extra };
    },
    req: (name, read, extra = {}) => ({ principal: RELAY, operation_id: randomUUID(), ticket_key: T(name), actor: "grolf", to_state: "In Progress", provider_read: read, ...extra }),
    ask: (name, read = {}, extra = {}) => start(api.req(name, api.read(name, read), extra), opts),
    row: (id) => withDb(auth.dbPath, (db) => db.prepare("SELECT * FROM start_decision WHERE operation_id = ?").get(id)),
  };
  return api;
}

let seq = 0;
const act = (field, created_at, extra = {}) => ({ id: `act-${++seq}`, verb: "updated", field, created_at, epoch: Math.floor(Date.parse(created_at) / 1000), actor: WRITER, old_identifier: null, new_identifier: null, ...extra });
const moved = (created_at, extra = {}) => act("state", created_at, { old_value: "Todo", new_value: "In Progress", old_identifier: "s-todo", new_identifier: IP, ...extra });
const receipt = (activities, extra = {}) => ({ writer_member_uuid: WRITER, patch: "applied", to_state_id: IP, issue: { state: IP }, activities, ...extra });

test("a permitted start is stored once, replays, and puts one event in the outbox", () => {
  const a = authority();
  a.auth.create("t", null, { ticket: { aliases: ["GROL-9"] } });
  const req = a.req("t", a.read("t"), { causation_id: randomUUID() });
  const first = startDetailed(req, a.opts);
  assert.equal(first.committed, true);
  assert.equal(first.response.decision, "permitted");
  assert.deepEqual(first.response.advisories, []);
  assert.equal(a.row(req.operation_id).provider_outcome, "in_flight");
  assert.equal(a.row(req.operation_id).actor, "grolf");

  const again = startDetailed(req, a.opts);
  assert.equal(again.replay, true);
  assert.deepEqual(again.response, first.response);
  const other = start({ ...req, actor: "pilot-pm" }, a.opts);
  assert.equal(other.outcome, "conflict");

  const payloads = withDb(a.auth.dbPath, (db) => db.prepare("SELECT payload FROM outbox WHERE type = 'bloodbank.ticket.start_decision.recorded'").all()).map((r) => JSON.parse(r.payload));
  assert.equal(payloads.length, 1);
  const [p] = payloads;
  assert.equal(p.causationid, req.causation_id);
  assert.equal(p.data.revision, a.auth.rev);
  assert.deepEqual(p.data.ticket, { ticket_key: T("t"), aliases: ["GROL-9"], origin: "agent", human_root: false });
  assert.equal(p.data.decision.decision, "permitted");
  assert.equal(p.data.decision.actor, "grolf");
  assert.deepEqual(p.data.decision.provider_transition, { from_state: "Todo", to_state: "In Progress", updated_at: UPDATED });
});

test("V19: from the cutover a leaf without an estimate is refused; before it the gap is an advisory", () => {
  for (const estimate_point of [undefined, null, 0, 4, "", "4", { value: "" }]) {
    const a = authority({ policy: CUTOVER });
    a.auth.create("t");
    const r = a.ask("t", { issue: { estimate_point } });
    assert.equal(r.decision, "refused", JSON.stringify(estimate_point));
    assert.deepEqual(r.reasons, ["estimate_missing"]);
  }
  const before = authority({ policy: CUTOVER });
  before.auth.create("old");
  const old = before.ask("old", { issue: { estimate_point: null, created_at: "2026-12-31T23:59:59Z" } });
  assert.equal(old.decision, "permitted", "nothing is retroactive");
  assert.deepEqual(old.advisories, ["estimate_missing"]);
  assert.match(old.policy_rev, /^krebs-start\/2;cutover=2027-01-01/);
  assert.equal(startStatus({}, before.opts).without_estimate, 1);

  const none = authority();
  none.auth.create("t");
  assert.equal(none.ask("t", { issue: { estimate_point: null } }).decision, "permitted");
  const parent = authority({ policy: CUTOVER });
  parent.auth.create("p");
  parent.auth.create("c", "p");
  assert.equal(parent.ask("p", { issue: { estimate_point: null }, children: ["c"] }).decision, "permitted", "only a leaf needs its own estimate");
  assert.equal(pointsOf({ id: "x", value: "13" }), 13);
});

test("V20: a child set that differs is refused, either way round", () => {
  const a = authority();
  a.auth.create("p");
  a.auth.create("c", "p");
  assert.deepEqual(a.ask("p", { children: [] }).reasons, ["children_mismatch"]);
  assert.deepEqual(a.ask("p", { children: ["c", "extra"] }).reasons, ["children_mismatch"]);
  assert.equal(a.ask("p", { children: ["c"] }).decision, "permitted");
});

test("V31: a hold or the operator's name on the ticket or any ancestor refuses the start", () => {
  const a = authority();
  a.auth.create("g");
  a.auth.create("p", "g");
  a.auth.create("t", "p");
  for (const label of ["lifecycle:human", "lifecycle:needs-input", "lifecycle:blocked"]) {
    assert.deepEqual(a.ask("t", { issue: { labels: [label] }, ancestors: ["p", "g"] }).reasons, ["held"]);
    assert.deepEqual(a.ask("t", { ancestors: ["p", { name: "g", labels: [label] }] }).reasons, ["held"]);
  }
  assert.deepEqual(a.ask("t", { ancestors: [{ name: "p", assignees: [OPERATOR_MEMBER] }, "g"] }).reasons, ["held"]);
  assert.equal(a.ask("t", { issue: { labels: ["lifecycle:triaged"] }, ancestors: ["p", "g"] }).decision, "permitted");
});

test("V32: a wrong revision, a missing ancestor or an unregistered ticket is unknown and stores nothing", () => {
  const a = authority();
  a.auth.create("p");
  a.auth.create("t", "p");
  const asks = [a.ask("t", { ancestors: [] }), a.ask("t", { ancestors: ["p"], lineage_revision: a.auth.rev - 1 }), a.ask("nobody")];
  for (const r of asks) assert.deepEqual([r.outcome, r.decision, r.reason], ["unknown", "unknown", "stale_lineage"]);
  const req = a.req("t", a.read("t", { ancestors: ["p"] }));
  assert.equal(start({ ...req, incarnation: randomUUID() }, a.opts).reason, "wrong_incarnation");
  assert.equal(countRows(a.auth.dbPath, "start_decision"), 0);
  assert.equal(start(req, a.opts).decision, "permitted", "the operation id was still free");
});

test("who may ask: a registered agent for itself, the relay for any registered agent", () => {
  const a = authority();
  a.auth.create("t");
  assert.deepEqual(a.ask("t", {}, { actor: "nobody" }).reasons, ["actor_unknown"]);
  const forOther = a.ask("t", {}, { principal: OTHER_AGENT });
  assert.deepEqual([forOther.decision, forOther.reason], ["unknown", "uncertified_actor"]);
  assert.equal(a.ask("t", {}, { principal: { ...AGENT, plane_member_uuid: "member-someone" } }).reason, "uncertified_actor");
  assert.equal(a.ask("t", {}, { principal: { ...RELAY, plane_member_uuid: OPERATOR_MEMBER } }).reason, "uncertified_actor");
  assert.equal(a.ask("t", {}, { principal: AGENT }).decision, "permitted");
});

test("an unreachable store and a malformed request never look like a decision", () => {
  const a = authority();
  a.auth.create("t");
  const r = start(a.req("t", a.read("t")), { ...a.opts, dbPath: "/nonexistent/authority.sqlite3" });
  assert.deepEqual([r.outcome, r.decision], ["unknown", "unknown"]);
  const good = a.req("t", a.read("t"));
  for (const broken of [null, { ...good, actor: "" }, { ...good, provider_read: null }, { ...good, operation_id: "x" }, { ...good, provider_read: { ...good.provider_read, ancestors: undefined } }, { ...good, provider_read: { ...good.provider_read, issue: { ...good.provider_read.issue, labels: undefined } } }]) {
    assert.equal(start(broken, a.opts).outcome, "bad_request");
  }
  assert.throws(() => startPolicy({ policy: { version: 1, cutover: "soon" } }));
  assert.equal(startPolicy().policy_rev.startsWith("krebs-start/"), true);
});

test("a crash before the commit leaves no decision and no event", () => {
  const a = authority();
  a.auth.create("t");
  const req = a.req("t", a.read("t"));
  assert.throws(() => start(req, { ...a.opts, hooks: { beforeCommit: () => { throw new Error("crash"); } } }), /crash/);
  assert.equal(countRows(a.auth.dbPath, "operation", "kind = 'start'"), 0);
  assert.equal(countRows(a.auth.dbPath, "outbox", "type = 'bloodbank.ticket.start_decision.recorded'"), 0);
});

test("the receipt: our row alone confirms, a refused PATCH is not applied, and both end the guard", () => {
  const a = authority();
  a.auth.create("t");
  const one = a.ask("t");
  assert.deepEqual(a.ask("t").reasons, ["start_in_flight"]);
  const ok = startReceipt({ operation_id: one.operation_id, provider_receipt: receipt([act("labels", "2027-01-02T10:00:00.450000Z"), moved("2027-01-02T10:05:01.000Z"), act("labels", "2027-01-02T10:05:01.010Z")]) }, a.opts);
  assert.deepEqual([ok.outcome, ok.provider_outcome, ok.why], ["ok", "confirmed", "activity_shows_this_start"]);
  assert.equal(startReceipt({ operation_id: one.operation_id, provider_receipt: receipt(null, { patch: "unknown" }) }, a.opts).provider_outcome, "confirmed", "a settled start stays settled");

  const two = a.ask("t");
  assert.equal(two.decision, "permitted");
  assert.equal(startReceipt({ operation_id: two.operation_id, provider_receipt: receipt(null, { patch: "refused" }) }, a.opts).provider_outcome, "not_applied");
  assert.equal(a.ask("t").decision, "permitted");
  assert.equal(startReceipt({ operation_id: randomUUID(), provider_receipt: receipt([]) }, a.opts).reason, "no_operation_row");
});

test("V21: another writer between the read and the PATCH makes the receipt unknown", () => {
  const edits = [
    act("labels", "2027-01-02T10:04:00Z", { actor: "member-other", new_value: "lifecycle:blocked" }),
    act("estimate_point", "2027-01-02T10:04:00Z"),
    act("parent", "2027-01-02T10:04:00Z"),
    moved("2027-01-02T10:04:00Z", { actor: "member-other" }),
  ];
  for (const edit of edits) {
    const a = authority();
    a.auth.create("t");
    const s = a.ask("t");
    const both = receipt([edit, moved("2027-01-02T10:05:01Z")]);
    const look = startReconcile({ operation_id: s.operation_id, provider_receipt: both }, a.opts);
    assert.deepEqual([look.provider_outcome, look.why, look.proven], ["in_flight", "another_writer", false], edit.field);
    const r = startReceipt({ operation_id: s.operation_id, provider_receipt: both }, a.opts);
    assert.deepEqual([r.outcome, r.provider_outcome], ["unknown", "unknown"]);
    assert.deepEqual(a.ask("t").reasons, ["start_in_flight"]);
    // The ticket has since left In Progress: that start is over, and the guard with it.
    const back = act("state", "2027-01-02T11:00:00Z", { old_identifier: IP, new_identifier: "s-todo", new_value: "Todo" });
    assert.equal(startReconcile({ operation_id: s.operation_id, provider_receipt: { ...both, issue: { state: "s-todo" }, activities: [...both.activities, back] } }, a.opts).provider_outcome, "confirmed");
  }
  const a = authority();
  a.auth.create("t");
  const s = a.ask("t");
  assert.equal(startReceipt({ operation_id: s.operation_id, provider_receipt: receipt([act("description", "2027-01-02T10:04:00Z", { actor: "member-other" }), act("sort_order", "2027-01-02T10:04:00Z"), moved("2027-01-02T10:05:01Z")]) }, a.opts).provider_outcome, "confirmed", "an edit the decision did not rest on does not matter");
});

test("the last edit we read does not count as another writer, though Plane logs it after updated_at", () => {
  const late = act("labels", "2027-01-02T10:00:00.460000Z");
  const transition = { from_state: "Todo", to_state: "In Progress", updated_at: UPDATED };
  const judge = (lastActivityAt, rows) => judgeReceipt({ transition, decidedAt: READ_AT, lastActivityAt }, receipt(rows), { operators: new Set(), nowMs: Date.parse(READ_AT) });
  assert.equal(judge(late.created_at, [late, moved("2027-01-02T10:05:01Z")]).provider_outcome, "confirmed");
  assert.equal(judge(null, [late, moved("2027-01-02T10:05:01Z")]).provider_outcome, "confirmed");
  const after = act("labels", "2027-01-02T10:00:00.900000Z");
  assert.equal(judge(late.created_at, [late, after, moved("2027-01-02T10:05:01Z")]).provider_outcome, "unknown");
});

test("only the start's own label row belongs to the start, and a row logged late still counts", () => {
  const transition = { from_state: "Todo", to_state: "In Progress", updated_at: UPDATED };
  const judge = (rows, lastActivityAt = UPDATED) => judgeReceipt({ transition, decidedAt: READ_AT, lastActivityAt }, receipt(rows), { operators: new Set(), nowMs: Date.parse(READ_AT) }).provider_outcome;
  const ours = moved("2027-01-02T10:05:01.500Z");
  assert.equal(judge([act("labels", "2027-01-02T10:05:01.490Z", { new_value: "agent:working" }), ours]), "confirmed");
  assert.equal(judge([act("labels", "2027-01-02T10:05:01.100Z", { new_value: "lifecycle:blocked" }), ours]), "unknown", "the same member, the same second");
  assert.equal(judge([ours, act("labels", "2027-01-02T10:05:03Z", { epoch: ours.epoch - 1 })]), "unknown", "made before ours, logged after it");
  assert.equal(judge([ours, act("labels", "2027-01-02T10:05:03Z")]), "confirmed", "made after ours");
  assert.equal(judge([moved("2027-01-02T10:00:00.700000Z")], null), "confirmed", "a start in the second of the last edit is not that edit");
});

test("V33: a PATCH that timed out stays open, blocks a second start, and is settled by the activity", () => {
  const a = authority();
  a.auth.create("t");
  const s = a.ask("t");
  const r = startReceipt({ operation_id: s.operation_id, provider_receipt: receipt([], { patch: "unknown", issue: null }) }, a.opts);
  assert.deepEqual([r.outcome, r.provider_outcome], ["unknown", "unknown"]);
  assert.deepEqual(a.ask("t").reasons, ["start_in_flight"]);
  assert.deepEqual(openStarts({ project_uuid: "proj-1" }, a.opts).map((x) => [x.operation_id, x.provider_outcome]), [[s.operation_id, "unknown"]]);
  assert.equal(startReconcile({ operation_id: s.operation_id, provider_receipt: receipt([moved("2027-01-02T10:05:30Z")]) }, a.opts).provider_outcome, "confirmed");
  assert.deepEqual(openStarts({ project_uuid: "proj-1" }, a.opts), []);
  assert.equal(a.ask("t").decision, "permitted");
});

test("no trace: a start is given up only after the ticket was elsewhere for 15 minutes", () => {
  const a = authority();
  a.auth.create("t");
  const s = a.ask("t");
  const look = () => startReconcile({ operation_id: s.operation_id, provider_receipt: receipt([], { patch: "unknown", issue: { state: "s-todo" } }) }, a.opts);
  assert.equal(look().provider_outcome, "in_flight");
  a.setNow("2027-01-02T10:20:00Z");
  assert.deepEqual([look().provider_outcome, a.row(s.operation_id).provider_outcome], ["not_applied", "not_applied"]);

  const gone = authority();
  gone.auth.create("t");
  const g = gone.ask("t");
  assert.equal(startReconcile({ operation_id: g.operation_id, provider_receipt: receipt(null, { patch: "unknown", issue: null, issue_missing: true }) }, gone.opts).why, "ticket_gone");
});

test("an operator move ends the guard", () => {
  const a = authority();
  a.auth.create("t");
  const s = a.ask("t");
  const r = startReconcile({ operation_id: s.operation_id, provider_receipt: receipt([moved("2027-01-02T10:04:00Z", { actor: OPERATOR_MEMBER })], { patch: "unknown" }) }, a.opts);
  assert.deepEqual([r.provider_outcome, r.why, r.ended_by], ["not_applied", "operator_moved_it", OPERATOR_MEMBER]);
  assert.equal(a.ask("t").decision, "permitted");
});

test("V22, V35: a start nobody asked about is recorded once; only a covered ticket is parked, never the operator's move", () => {
  const since = "2027-01-02T08:00:00Z";
  const native = (a, name, activities, created_at = CREATED) => recordNativeStarts({ ticket_key: T(name), updated_at: UPDATED, created_at, activities, started_state_ids: [IP], since }, a.opts).map((n) => n.disposition);
  const a = authority({ policy: CUTOVER });
  a.auth.create("t");
  const automation = moved("2027-01-02T10:04:00Z", { actor: "member-automation" });
  assert.deepEqual(unwatched([{ ticket_key: T("t"), updated_at: UPDATED }], a.opts).length, 1);
  assert.deepEqual(native(a, "t", [automation]), ["parked"]);
  assert.deepEqual(native(a, "t", [automation]), [], "once");
  assert.deepEqual(holdsDue(a.opts).map((d) => d.ticket_key), [T("t")]);
  holdDone(T("t"), a.opts);
  assert.deepEqual(holdsDue(a.opts), []);
  assert.deepEqual(unwatched([{ ticket_key: T("t"), updated_at: UPDATED }], a.opts), []);
  assert.deepEqual(native(a, "o", [moved("2027-01-02T10:04:00Z", { actor: OPERATOR_MEMBER })]), ["operator"]);
  assert.deepEqual(native(a, "old", [moved("2027-01-02T10:04:00Z")], "2026-12-01T00:00:00Z"), ["recorded"]);
  assert.deepEqual(native(a, "history", [moved("2027-01-02T07:00:00Z")]), []);

  // Our own start is not a native one; while it is open the ticket waits for the next look.
  const ours = moved("2027-01-02T10:05:01Z");
  a.auth.create("mine");
  const s = a.ask("mine");
  assert.deepEqual(native(a, "mine", [ours]), []);
  assert.equal(unwatched([{ ticket_key: T("mine"), updated_at: UPDATED }], a.opts).length, 1);
  startReceipt({ operation_id: s.operation_id, provider_receipt: receipt([ours]) }, a.opts);
  assert.deepEqual(native(a, "mine", [ours]), []);
  assert.equal(unwatched([{ ticket_key: T("mine"), updated_at: UPDATED }], a.opts).length, 0);
  assert.equal(startsSince(a.opts), startsSince(a.opts));
});

test("lineageView: the family at the head, and which keys are registered", () => {
  const a = authority();
  a.auth.create("p");
  a.auth.create("t", "p");
  a.auth.create("c", "t");
  const v = lineageView({ workspace_key: "plane:ws-33god", ticket_key: T("t"), keys: [T("p"), T("x")] }, a.opts);
  assert.deepEqual(v, { outcome: "ok", incarnation: a.auth.incarnation, revision: 3, parents: { [T("t")]: T("p"), [T("p")]: null }, ancestors: [T("p")], children: [T("c")], settled: 0, people: { actor_known: false, operators: [OPERATOR_MEMBER] } });
  assert.equal(A.storeInfo(a.opts).outcome, "ok");
});
