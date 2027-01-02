// Which ticket a session works on (contract section 5.5): what the hook hub and `px bind` send, against a
// throwaway store, an in-memory Plane, a journal file of its own and a scripted Jev.

import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { binding } from "../../binding/index.mjs";
import { BIND, DIRECTIVE, EDGE, INTAKE, SHOW, sessionBind, sessionDirective, sessionEdge, sessionIntake, sessionShow } from "../../binding/session.mjs";
import { asksForTicket, refsIn } from "../../binding/evidence.mjs";
import { pilotDir } from "../../tick/deps.mjs";
import { promptSha } from "../../tick/journal.mjs";
import { WS, makeAuthority, withDb } from "./helpers.mjs";

const SLUG = "33god";
const BOARD = { state: "ok", project_id: "bloodbank", board_uuid: "board-bb", workspace_slug: SLUG, identifier: "BB" };
const STATE = { open: { id: "s1", name: "Todo", group: "unstarted" }, started: { id: "s2", name: "In Progress", group: "started" }, done: { id: "s3", name: "Done", group: "completed" } };

/** Plane with the boards BB and MIDI, and one ticket in a workspace the authority does not keep. */
class Plane {
  constructor() {
    this.down = false;
    this.reads = 0;
    const t = (ref, name, state = "open", extra = {}) => ({ id: `id-${ref}`, name, sequence_id: Number(ref.split("-")[1]), project: ref.startsWith("BB") ? "board-bb" : "board-midi", project__identifier: ref.split("-")[0], workspace: "ws-33god", parent: null, state: STATE[state], created_at: "2026-12-20T09:00:00Z", ...extra });
    this.tickets = [
      t("BB-96", "Session epic"), t("BB-103", "Consume project context", "started", { parent: "id-BB-96" }), t("BB-104", "Link a session to its ticket", "started", { parent: "id-BB-96" }),
      t("BB-105", "Keep the binding"), t("BB-7", "An old chore", "done"), t("MIDI-3", "Arpeggiator holds notes"), t("BB-900", "Another place", "open", { workspace: "ws-elsewhere" }),
    ];
  }
  #read(out) {
    this.reads++;
    if (this.down) throw new Error("fetch failed");
    return structuredClone(out) ?? null;
  }
  async identifiers() { return this.#read(["BB", "MIDI"]); }
  async byRef(ref) { return this.#read(this.tickets.find((t) => t.id === `id-${ref}`)); }
  async byId(id) { return this.#read(this.tickets.find((t) => t.id === id)); }
  async issue(id) { return this.byId(id); }
  async activities(id) { return this.#read([{ id: `act-${id}`, verb: "created", field: null, actor: "member-pilot", created_at: "2026-12-20T09:00:00Z" }]); }
  async recent(ws, board) { return this.#read(this.tickets.filter((t) => t.project === board)); }
  async search(ws, text) { return this.#read(this.tickets.filter((t) => t.name.toLowerCase().includes(text))); }
  close(ref) { this.tickets.find((t) => t.id === `id-${ref}`).state = STATE.done; }
}

function rig({ jev = { choice: "none" }, policy, startPolicy = { version: 1, cutover: null } } = {}) {
  const a = makeAuthority();
  const plane = new Plane();
  const journalPath = join(a.dir, "journal.jsonl");
  const asked = [];
  let clock = Date.parse("2027-01-02T12:00:00Z");
  const opts = {
    ...a.opts, policy: startPolicy, bindingPolicy: policy ?? { version: 1, match_threshold: null }, journalPath, journalWaitMs: 0, env: {},
    askJev: async (q) => (asked.push(q), jev.error ? jev : { answers: { ticket: { choice: jev.choice, confidence: jev.confidence ?? 0.9 }, relation: { choice: jev.relation ?? "same" } } }),
  };
  const connect = () => ({ plane, defaultWorkspace: SLUG });
  const turns = new Map();
  const at = () => new Date((clock += 1000)).toISOString();
  /** The next prompt of a session, as the hub sends it. `session` is "harness/id[/process]". */
  const request = (session, prompt, extra = {}) => {
    const [harness, native_session_id, pid = "100"] = session.split("/");
    const turn_seq = extra.turn_seq ?? (turns.get(session) ?? 0) + 1;
    turns.set(session, Math.max(turn_seq, turns.get(session) ?? 0));
    return { schema: INTAKE, harness, native_session_id, session_incarnation: `${pid}:777`, turn_seq, submitted_at: at(), event_id: randomUUID(), origin_kind: "operator", prompt, board: BOARD, parent: null, dispatch: null, command_id: null, ...extra };
  };
  const send = async (r) => (await sessionIntake(r, opts, connect)).response;
  const who = (session) => ({ harness: session.split("/")[0], native_session_id: session.split("/")[1] });
  return {
    a, plane, opts, connect, asked, request, send, at,
    say: (session, prompt, extra) => send(request(session, prompt, extra)),
    bind: async (session, fields) => (await sessionBind({ schema: BIND, ...who(session), request_id: randomUUID(), ...(fields.ref ? { workspace_slug: SLUG } : {}), ...fields }, opts, connect)).response,
    directive: async (session, fields = {}) => (await sessionDirective({ schema: DIRECTIVE, ...who(session), ...fields }, opts, connect)).response,
    show: (session) => sessionShow({ schema: SHOW, ...who(session) }, opts).response,
    edge: (child, parent, fields = {}) => sessionEdge({ schema: EDGE, child: who(child), parent: who(parent), observed_at: at(), source: "subagent_start", ref: randomUUID(), ...fields }, opts).response,
    /** The ref one turn resolves to, or the status when it has none. */
    ticket(session, turn) {
      const [harness, id, pid = "100"] = session.split("/");
      const b = binding({ binding_key: `${harness}:${id}:${pid}:777`, turn }, opts);
      return b.status === "bound" ? b.ticket_key.replace(`${WS}:id-`, "") : b.status;
    },
    journal: (e) => appendFileSync(journalPath, JSON.stringify({ ts: "2027-01-02T12:00:00Z", ...e }) + "\n"),
    rows: () => withDb(a.dbPath, (db) => db.prepare("SELECT * FROM binding ORDER BY rowid").all().map((r) => ({ ...r, evidence: JSON.parse(r.evidence) }))),
    facts: () => withDb(a.dbPath, (db) => db.prepare("SELECT data FROM (SELECT json_extract(payload, '$.data.binding') AS data FROM outbox WHERE type = 'bloodbank.ticket.binding.recorded')").all().map((r) => JSON.parse(r.data))),
    members: () => withDb(a.dbPath, (db) => db.prepare("SELECT ticket_key FROM ticket ORDER BY ticket_key").all().map((r) => r.ticket_key.replace(`${WS}:id-`, ""))),
  };
}

const dispatchTo = (r, { ref, prompt, agent = "bloodbank-pm", command_id = randomUUID(), action = "dispatch.intent" }) => {
  r.journal({ action, command_id, ticket_id: `id-${ref}`, board_id: "board-bb", workspace: SLUG, key: ref, agent_id: agent, command: { data: { prompt } } });
  return command_id;
};
const FROM_TICK = { platform: "bloodbank", sender_id: "krebs.tick", profile: "bloodbank-pm" };

// --- evidence --------------------------------------------------------------------

test("a ticket the operator names gets the session, with its ancestors in the lineage and one plain line", async () => {
  const r = rig();
  const res = await r.say("claude/s1", "finish BB-104, and keep utf-8 and sha-256 out of it");
  assert.equal(res.action, "bound");
  assert.equal(res.why, "named_in_prompt");
  assert.deepEqual(res.ticket, { ref: "BB-104", title: "Link a session to its ticket", ticket_key: `${WS}:id-BB-104` });
  assert.equal(res.source, "explicit");
  assert.equal(res.line, `[ticket] This session's cost goes to BB-104 "Link a session to its ticket" (named in the prompt). If the work is another ticket's, run: px bind REF`);
  assert.deepEqual(r.members(), ["BB-104", "BB-96"]);
  assert.equal(r.asked.length, 0, "Jev is not asked when a ticket is named");
  const [fact] = r.facts();
  assert.deepEqual([fact.native_session_id, fact.from_turn, fact.to_turn, fact.source], ["s1", 1, null, "explicit"]);
});

test("only what the person typed names a ticket: pasted text, agents and a Crank tag do not", async () => {
  const r = rig();
  assert.equal((await r.say("claude/paste", "what does this mean? <pasted_content id=\"1\">BB-104 failed</pasted_content>")).why, "none_of_these");
  assert.equal((await r.say("claude/auto", "work on BB-104", { origin_kind: "automated" })).why, "no_evidence");
  const crank = await r.say("claude/crank", "work on BB-104 please [crank] continue");
  assert.equal(crank.why, "crank_prompt");
  assert.equal(crank.line, null);
  assert.deepEqual(r.rows(), []);
  assert.equal((await r.say("claude/crank", "work on BB-104 please")).action, "bound", "the operator's own next prompt counts");
  assert.equal(r.ticket("claude/crank", 1), "unbound");
});

test("several open tickets are the agent's to choose between, said once; one open among closed ones is a choice", async () => {
  const r = rig();
  const both = await r.say("claude/s1", "finish BB-103 and BB-104");
  assert.equal(both.action, "ask");
  assert.match(both.line, /BB-103, BB-104.*px bind REF/);
  assert.equal((await r.say("claude/s1", "BB-103 first, then BB-104")).line, null);
  assert.equal((await r.bind("claude/s1", { ref: "BB-103" })).action, "bound");
  assert.equal(r.ticket("claude/s1", 2), "BB-103");
  assert.equal((await r.say("claude/s2", "BB-7 is done, now BB-105")).ticket.ref, "BB-105");
});

test("a closed ticket, an unknown one and one in a workspace nobody keeps never bind", async () => {
  const r = rig();
  const closed = await r.say("claude/closed", "reopen the work of BB-7");
  assert.equal(closed.why, "named_ticket_closed");
  assert.match(closed.line, /BB-7 is closed/);
  assert.equal((await r.say("claude/unknown", "look at BB-9999 and XYZ-1 for me")).why, "none_of_these");
  assert.equal((await r.say("claude/foreign", "look at BB-900 for me")).why, "workspace_not_registered");
  assert.deepEqual(r.rows(), []);
});

test("a Krebs dispatch is proved by its words to that agent, and by nothing less", async () => {
  const r = rig();
  const prompt = "BB-104 is yours.\nDo the work.";
  const command_id = dispatchTo(r, { ref: "BB-104", prompt });
  const sent = (extra) => ({ origin_kind: "automated", dispatch: FROM_TICK, ...extra });
  const res = await r.say("hermes/h1", `${prompt}\n`, sent());
  assert.deepEqual([res.action, res.source, res.ticket.ref, res.line], ["bound", "dispatch", "BB-104", null]);
  assert.equal(r.rows()[0].evidence.command_id, command_id);
  for (const [name, text, extra] of [["other-words", "BB-104 is mine.", sent()], ["other-agent", prompt, sent({ dispatch: { ...FROM_TICK, profile: "midi-pm" } })], ["other-sender", prompt, sent({ dispatch: { ...FROM_TICK, sender_id: "someone" } })]]) assert.equal((await r.say(`hermes/${name}`, text, extra)).why, "no_evidence", name);
  r.journal({ action: "orphan.release", ticket_id: "id-BB-104" });
  assert.equal((await r.say("hermes/late", prompt, sent())).why, "no_evidence", "the ticket went back to Todo");
});

test("a launched run is proved by the command id in its environment", async () => {
  const r = rig();
  const command_id = randomUUID();
  r.journal({ action: "triage.publish", command_id, ticket_id: "id-BB-105", board_id: "board-bb", workspace: SLUG, key: "BB-105", agent_id: "bloodbank-pm" });
  assert.equal((await r.say("hermes/t1", null, { origin_kind: "automated", command_id })).ticket.ref, "BB-105");
  assert.equal((await r.say("hermes/t2", null, { origin_kind: "automated", command_id: randomUUID() })).action, "none");
});

test("a review turn is proved by the sha the journal keeps of it", async () => {
  const r = rig();
  r.journal({ action: "review.publish", command_id: randomUUID(), ticket_id: "id-BB-104", board_id: "board-bb", workspace: SLUG, key: "BB-104", agent_id: "bloodbank-pm", prompt_sha256: promptSha("Judge BB-104.") });
  assert.equal((await r.say("hermes/v1", "Judge BB-104.", { origin_kind: "automated", dispatch: FROM_TICK })).ticket.ref, "BB-104");
});

test("without a threshold Jev only suggests, and the question is put once", async () => {
  const r = rig({ jev: { choice: "BB-105", confidence: 0.97, relation: "child" } });
  const res = await r.say("claude/s1", "make the binding survive a restart of the session");
  assert.equal(res.action, "ask");
  assert.deepEqual(res.suggestion, { ref: "BB-105", title: "Keep the binding", confidence: 0.97, relation: "child" });
  assert.match(res.line, /Closest open ticket: BB-105 "Keep the binding", as a part of it \(Jev 0\.97, not calibrated\).*px bind BB-105.*px bind --new "TITLE", no: px bind --skip/);
  assert.deepEqual(r.rows(), []);
  const { ticket } = r.asked[0].questions;
  assert.ok(ticket.criteria.none && ticket.criteria["BB-103"] && !ticket.criteria["BB-7"], "open tickets and none of these");
  assert.equal((await r.say("claude/s1", "and now make it survive a compaction too")).why, "already_asked");
  assert.equal(r.asked.length, 1);
});

test("a threshold lets Jev bind the same work, never a part of it or a weaker match", async () => {
  const policy = { version: 2, match_threshold: 0.9 };
  const ask = "make the binding survive a restart of the session";
  const yes = await rig({ policy, jev: { choice: "BB-105", confidence: 0.95 } }).say("claude/s", ask);
  assert.deepEqual([yes.action, yes.source, yes.ticket.ref], ["bound", "match", "BB-105"]);
  assert.match(yes.line, /matched by Jev/);
  for (const jev of [{ choice: "BB-105", confidence: 0.89 }, { choice: "BB-105", confidence: 0.95, relation: "child" }, { choice: "none", confidence: 1 }, { error: "timeout" }]) {
    const r = rig({ policy, jev });
    assert.equal((await r.say("claude/s", ask)).action, "ask", JSON.stringify(jev));
    assert.deepEqual(r.rows(), []);
  }
});

test("small talk asks nobody and spends nothing", async () => {
  const r = rig();
  assert.equal((await r.say("claude/s1", "hello there")).why, "nothing_to_match");
  assert.equal(r.asked.length, 0);
  assert.equal((await r.say("claude/s1", "now rework the arpeggiator so it holds notes")).action, "ask");
});

test("each way of having no board is said as it is, and a named ticket needs none", async () => {
  const says = { no_project: /belongs to no registered project/, no_board: /has no ticket board/, trello: /on Trello/, other_workspace: /workspace Krebs does not keep/, stale: /out of date/, conflict: /contradict/, unavailable: /could not be looked up/ };
  for (const [state, text] of Object.entries(says)) {
    const r = rig();
    const res = await r.say("claude/s1", "rework the arpeggiator so it holds notes", { board: { state } });
    assert.match(res.line, text, state);
    assert.doesNotMatch(res.line, /px bind --new/, "a new ticket needs a board");
    assert.equal((await r.say("claude/s1", "this is MIDI-3", { board: { state } })).ticket.ref, "MIDI-3");
  }
});

// --- order, replay, outages ----------------------------------------------------------

test("the same turn asked twice has one effect and one answer; a lookup never acts", async () => {
  const r = rig();
  const req = r.request("claude/s1", "finish BB-104");
  const look = { schema: INTAKE, harness: "claude", native_session_id: "s1", event_id: req.event_id, lookup: true };
  assert.deepEqual(await r.send(look), { outcome: "ok", schema: INTAKE, found: false });
  const [one, two] = await Promise.all([r.send(req), r.send(req)]);
  assert.equal([one, two].filter((x) => x.replayed).length, 1);
  assert.deepEqual({ ...one, replayed: 0 }, { ...two, replayed: 0 });
  assert.equal(r.rows().length, 1);
  assert.equal((await r.send(look)).ticket.ref, "BB-104");
  assert.equal((await r.send({ ...req, turn_seq: 2 })).reasons[0].code, "event_id_reused");
  assert.equal((await r.send({ ...req, event_id: randomUUID() })).reasons[0].code, "turn_conflict");
});

test("Plane down: nothing is decided, and the same request later decides it, later turns included", async () => {
  const r = rig();
  const first = r.request("claude/s1", "finish BB-104");
  r.plane.down = true;
  assert.equal((await r.send(first)).outcome, "unknown");
  assert.deepEqual(r.rows(), []);
  r.plane.down = false;
  assert.equal((await r.say("claude/s1", "go on with that please now")).action, "ask");
  const late = await r.send(first);
  assert.deepEqual([late.action, late.ticket.ref, late.from_turn], ["bound", "BB-104", 1]);
  assert.deepEqual([1, 2].map((n) => r.ticket("claude/s1", n)), ["BB-104", "BB-104"]);
});

test("a slow answer for an early turn never moves what a later turn settled", async () => {
  const r = rig();
  const first = r.request("claude/s1", "finish BB-103");
  assert.equal((await r.say("claude/s1", "no, BB-104")).ticket.ref, "BB-104");
  const slow = await r.send(first);
  assert.deepEqual([slow.action, slow.why], ["none", "binding_refused"]);
  assert.deepEqual([1, 2].map((n) => r.ticket("claude/s1", n)), ["unbound", "BB-104"]);
});

test("a turn nobody saw is a gap, not a stop", async () => {
  const r = rig();
  await r.say("claude/s1", "hello there");
  assert.equal((await r.say("claude/s1", "work on BB-104", { turn_seq: 5 })).from_turn, 5);
  assert.deepEqual([1, 5, 6].map((n) => r.ticket("claude/s1", n)), ["unbound", "BB-104", "pending"]);
});

test("a store that is not there, and a request that makes no sense, say so", async () => {
  const r = rig();
  const gone = await sessionIntake(r.request("claude/s1", "BB-104"), { ...r.opts, dbPath: join(r.a.dir, "none.sqlite3") }, r.connect);
  assert.equal(gone.response.outcome, "unknown");
  for (const wrong of [{ harness: "netscape" }, { turn_seq: 0 }, { session_incarnation: "x" }, { board: { state: "fine" } }, { parent: { harness: "claude", native_session_id: "s1", source: "x" } }]) assert.equal((await r.say("claude/s1", "BB-104", wrong)).outcome, "bad_request", JSON.stringify(wrong));
});

// --- staying with it -----------------------------------------------------------------

test("a later mention, a closed ticket and a stale launch never move a binding; a new dispatch moves only an agent's", async () => {
  const r = rig();
  await r.say("claude/s1", "finish BB-104");
  const reads = r.plane.reads;
  r.plane.close("BB-104");
  const res = await r.say("claude/s1", "what about BB-103?");
  assert.deepEqual([res.action, res.ticket.ref, res.line], ["unchanged", "BB-104", null]);
  assert.equal(r.plane.reads, reads, "a bound session costs no read");
  const command_id = dispatchTo(r, { ref: "BB-103", prompt: "x" });
  assert.equal((await r.say("claude/s1", "go on", { command_id })).ticket.ref, "BB-104", "the operator's word stands");

  dispatchTo(r, { ref: "BB-103", prompt: "first job" });
  dispatchTo(r, { ref: "BB-105", prompt: "second job" });
  const sent = { origin_kind: "automated", dispatch: FROM_TICK };
  await r.say("hermes/h1", "first job", sent);
  await r.say("hermes/h1", "second job", sent);
  assert.deepEqual([1, 2].map((n) => r.ticket("hermes/h1", n)), ["BB-103", "BB-105"]);
});

test("a resumed session goes on where it was, without Jev and without a read", async () => {
  const r = rig();
  await r.say("claude/s1", "finish BB-104");
  await r.bind("claude/s1", { ref: "BB-105" });
  const reads = r.plane.reads;
  const res = await r.say("claude/s1/200", "carry on with this work now");
  assert.deepEqual([res.action, res.source, res.ticket.ref, res.from_turn], ["carried", "explicit", "BB-105", 1]);
  assert.match(res.line, /carried over from before the restart/);
  assert.deepEqual([r.plane.reads, r.asked.length], [reads, 0]);
  assert.equal(r.ticket("claude/s1", 1), "BB-104");
  assert.equal((await r.say("claude/s1/200", "and go on")).action, "unchanged");
  assert.equal((await r.say("claude/s1/300", null, { origin_kind: "automated", command_id: randomUUID() })).ticket.ref, "BB-105", "an unknown command id changes nothing");
});

test("a resumed dispatch is carried even when the launch header has to be looked up first", async () => {
  const r = rig();
  const command_id = dispatchTo(r, { ref: "BB-104", prompt: "job" });
  await r.say("hermes/h1", "job", { origin_kind: "automated", dispatch: FROM_TICK });
  const res = await r.say("hermes/h1/200", null, { origin_kind: "automated", command_id });
  assert.deepEqual([res.action, res.source, res.ticket.ref], ["carried", "dispatch", "BB-104"]);
  assert.equal(r.rows().length, 2);
});

test("two sessions in one folder never share a ticket", async () => {
  const r = rig();
  await r.say("claude/one", "finish BB-104");
  assert.equal((await r.say("claude/two", "rework the arpeggiator so it holds notes")).action, "ask");
  await r.say("codex/one", "finish BB-103");
  assert.deepEqual(["claude/one", "claude/two", "codex/one"].map((s) => r.ticket(s, 1)), ["BB-104", "unbound", "BB-103"]);
});

// --- px bind ---------------------------------------------------------------------------

test("px bind: the first one counts from this turn, a change from the next, and the same again is nothing", async () => {
  const r = rig();
  await r.say("claude/s1", "rework the arpeggiator so it holds notes");
  const first = await r.bind("claude/s1", { ref: "midi-3" });
  assert.deepEqual([first.action, first.from_turn, first.ticket.ref], ["bound", 1, "MIDI-3"]);
  assert.equal(first.line, `This session's cost goes to MIDI-3 "Arpeggiator holds notes".`);
  const change = await r.bind("claude/s1", { ref: "BB-104" });
  assert.deepEqual([change.action, change.from_turn], ["corrected", 2]);
  assert.match(change.line, /from the next prompt on; earlier turns keep theirs/);
  assert.deepEqual(r.show("claude/s1").next, { from_turn: 2, ticket: change.ticket });
  assert.equal((await r.bind("claude/s1", { ref: "BB-104" })).action, "unchanged");
  await r.say("claude/s1", "go on then");
  assert.deepEqual([1, 2].map((n) => r.ticket("claude/s1", n)), ["MIDI-3", "BB-104"]);
  assert.deepEqual(r.facts().map((f) => [f.source, f.from_turn, f.predecessor_rev]), [["explicit", 1, null], ["correction", 2, 1]]);
  const show = r.show("claude/s1");
  assert.deepEqual([show.status, show.ticket.ref, show.source, show.next, show.last.action], ["bound", "BB-104", "correction", null, "unchanged"]);
});

test("px bind twice before the next prompt: the last one counts", async () => {
  const r = rig();
  await r.say("claude/s1", "finish BB-104");
  await r.bind("claude/s1", { ref: "BB-103" });
  await r.bind("claude/s1", { ref: "BB-105" });
  await r.say("claude/s1", "go on then");
  assert.deepEqual([1, 2].map((n) => r.ticket("claude/s1", n)), ["BB-104", "BB-105"]);
});

test("px bind --skip ends the question, and the ticket from the next prompt on; a ticket named later still counts", async () => {
  const r = rig();
  await r.say("claude/s1", "hello there");
  assert.equal((await r.bind("claude/s1", { skip: true })).action, "skipped");
  assert.equal((await r.say("claude/s1", "rework the arpeggiator so it holds notes")).why, "skipped");
  assert.equal((await r.say("claude/s1", "this became BB-104")).action, "bound");
  const off = await r.bind("claude/s1", { skip: true });
  assert.deepEqual([off.action, off.from_turn], ["skipped", 4]);
  await r.say("claude/s1", "something else entirely now please");
  assert.deepEqual([1, 2, 3, 4].map((n) => r.ticket("claude/s1", n)), ["unbound", "unbound", "BB-104", "unbound"]);
});

test("px bind is one effect per request, and refuses what it cannot know", async () => {
  const r = rig();
  assert.equal((await r.bind("claude/s1", { ref: "BB-104" })).reasons[0].code, "session_unknown");
  await r.say("claude/s1", "hello there");
  const request_id = randomUUID();
  const one = await r.bind("claude/s1", { ref: "BB-104", request_id });
  assert.deepEqual(await r.bind("claude/s1", { ref: "BB-104", request_id }), { ...one, replayed: true });
  assert.equal((await r.bind("claude/s1", { ref: "BB-105", request_id })).reasons[0].code, "event_id_reused");
  assert.equal((await r.bind("claude/s1", { ref: "BB-9999" })).reasons[0].code, "ticket_unknown");
  assert.equal((await r.bind("claude/s1", { ref: "BB-900" })).reasons[0].code, "ticket_unknown");
  assert.equal(r.rows().length, 1);
  for (const fields of [{}, { ref: "what" }, { ref: "BB-1", skip: true }, { ref: "BB-1", request_id: "x" }]) assert.equal((await r.bind("claude/s1", fields)).outcome, "bad_request");
  r.plane.down = true;
  assert.equal((await r.bind("claude/s1", { ref: "BB-105" })).outcome, "unknown");
});

test("only the operator's own untagged prompt asks for a new ticket", async () => {
  const r = rig();
  assert.equal((await r.directive("claude/s1")).reasons[0].code, "session_unknown");
  const code = async (prompt, extra) => (await r.say("claude/s1", prompt, extra), (await r.directive("claude/s1")).reasons?.[0].code ?? "ok");
  assert.equal(await code("yes, go on"), "not_asked_for", "a yes to something else");
  assert.equal(await code("please tidy up the old chart helpers"), "not_asked_for", "the session gets the question here");
  const other = (await r.show("claude/s1")).turn_seq;
  assert.equal(await code("yes, open one"), "ok");
  assert.equal(await code("yes, but without a ticket"), "not_asked_for");
  assert.equal(await code("yes, open one [crank relay] continue"), "crank_prompt");
  assert.equal(await code("yes", { origin_kind: "crank" }), "crank_prompt");
  assert.equal(await code("yes", { origin_kind: "automated" }), "not_operator");
  assert.equal(await code("yes", { origin_kind: "unknown" }), "not_operator");
  assert.equal(await code("yes, open one", { origin_kind: "wingman" }), "ok");
  const ok = await r.directive("claude/s1");
  assert.equal(ok.turn_seq, 9);
  const made = await r.bind("claude/s1", { ref: "BB-105", directive_event_id: ok.event_id });
  assert.equal(made.action, "bound");
  assert.equal(r.rows()[0].evidence.directive_event_id, ok.event_id);
  const ordinary = withDb(r.a.dbPath, (db) => db.prepare("SELECT event_id FROM binding_turn_fact WHERE turn_seq = ?").get(other).event_id);
  for (const id of [randomUUID(), ordinary]) assert.equal((await r.bind("claude/s1", { ref: "BB-104", directive_event_id: id })).reasons[0].code, "directive_unknown");
});

test("what counts as asking for a ticket", () => {
  for (const p of ["create a ticket for this and do it", "file a new ticket for the flaky chart", "No, open a new ticket", "don't wait, open a ticket", "can you make a follow-up ticket?", "Could you track this as an issue?", "ok go ahead and open one ticket under BB-96"]) assert.equal(asksForTicket(p, false), true, p);
  for (const p of ["yes", "ok do it", "Sure, call it Tidy up"]) assert.deepEqual([asksForTicket(p, false), asksForTicket(p, true)], [false, true], p);
  for (const p of ["no", "no new ticket please", "carry on without a ticket", "don't open a ticket", "Do not create an issue", "yes, but do not file an issue", "<pasted_content>open a ticket</pasted_content> what is this", null]) assert.equal(asksForTicket(p, true), false, p);
  for (const p of ["Create a fix for the existing ticket BB-123", "open the ticket and read it", "why did you open a ticket for this?", "add a ticket column to the table", "the button that should create a ticket is broken", "create tickets from recordings faster", "Do not open a new story", "write a story about it"]) assert.equal(asksForTicket(p, false), false, p);
});

test("a yes counts just after the agent was told to ask, and px bind --new without one tells it to", async () => {
  const r = rig();
  await r.say("claude/s1", "please tidy up the old chart helpers");
  for (let n = 0; n < 4; n += 1) await r.say("claude/s1", "ok, go on with the next helper");
  assert.equal((await r.directive("claude/s1")).reasons[0].code, "not_asked_for", "the question was put too long ago");
  await r.say("claude/s1", "yes");
  assert.equal((await r.directive("claude/s1")).outcome, "ok");
});

test("an address, a file or a branch does not name a ticket; Plane's own address and a list do", () => {
  for (const p of ["inspect https://example.com/BB-104 for me", "look at /tmp/BB-104.log", "tail BB-104.log", "merge feat/BB-104-binding", "what is BB-104-binding", "in docs\\BB-104"]) assert.deepEqual(refsIn(p), [], p);
  assert.deepEqual(refsIn("do https://plane.delo.sh/33god/browse/BB-104/ now"), ["BB-104"]);
  assert.deepEqual(refsIn("finish BB-103/104/105, then (px-7/MIDI-3)."), ["BB-103", "BB-104", "BB-105", "PX-7", "MIDI-3"]);
  assert.deepEqual(refsIn("Fix BB-123.Thanks"), ["BB-123"]);
  assert.deepEqual(refsIn("finish BB-104. And BB-105's rest, and/or nothing"), ["BB-104", "BB-105"]);
});

test("a prompt of one endless word is read in no time", () => {
  const began = performance.now();
  for (const word of ["a", "BB-1/", "https://plane.a", "("]) refsIn(word.repeat(Math.ceil(65_536 / word.length)));
  asksForTicket("please ".repeat(9_000), true);
  assert.ok(performance.now() - began < 500, `${performance.now() - began} ms`);
});

test("the counter orders a session's turns, not the clock", async () => {
  const r = rig();
  await r.say("claude/s1", "finish BB-104", { submitted_at: "2027-01-02T12:00:02Z" });
  await r.say("claude/s1", "go on", { submitted_at: "2027-01-02T12:00:01Z" });
  assert.equal(r.show("claude/s1").turn_seq, 2);
  const fixed = await r.bind("claude/s1", { ref: "BB-105" });
  assert.deepEqual([fixed.action, fixed.from_turn], ["corrected", 3]);
});

test("a new ticket goes under a parent only when the start cutover covers the parent", async () => {
  const before = rig();
  await before.say("claude/s1", "open a ticket under BB-96 and BB-105");
  assert.equal((await before.directive("claude/s1", { parent_ref: "BB-96", workspace_slug: SLUG })).reasons[0].code, "parent_not_eligible");
  const r = rig({ startPolicy: { version: 2, cutover: "2026-12-25T00:00:00Z" } });
  await r.say("claude/s1", "open a ticket");
  assert.equal((await r.directive("claude/s1", { parent_ref: "BB-96", workspace_slug: SLUG })).reasons[0].code, "parent_not_eligible");
  r.plane.tickets.find((t) => t.id === "id-BB-96").created_at = "2026-12-26T00:00:00Z";
  assert.equal((await r.directive("claude/s1", { parent_ref: "BB-96", workspace_slug: SLUG })).outcome, "ok");
  assert.equal((await r.directive("claude/s1", { parent_ref: "BB-9999", workspace_slug: SLUG })).reasons[0].code, "ticket_unknown");
});

// --- children --------------------------------------------------------------------------

const child = (parent) => ({ origin_kind: "automated", parent: { harness: parent.split("/")[0], native_session_id: parent.split("/")[1], source: "subagent_start" } });

test("a child takes its parent's ticket, turn by turn", async () => {
  const r = rig();
  await r.say("hermes/p", "finish BB-104");
  const first = await r.say("hermes/c", "do a part of it", child("hermes/p"));
  assert.deepEqual([first.action, first.source, first.ticket.ref], ["inherited", "inherited", "BB-104"]);
  await r.bind("hermes/p", { ref: "BB-105" });
  await r.say("hermes/c", "still turn one of the parent");
  await r.say("hermes/p", "now the next one");
  await r.say("hermes/c", "after the parent moved");
  assert.deepEqual([1, 2, 3].map((n) => r.ticket("hermes/c", n)), ["BB-104", "BB-104", "BB-105"]);
  assert.deepEqual(r.rows().filter((x) => x.source === "inherited").map((x) => [x.from_turn, x.to_turn, x.parent_binding_key]), [[1, null, "hermes:p:100:777"], [3, null, "hermes:p:100:777"]]);
});

test("a parent bound late reaches the children and grandchildren that already ran", async () => {
  const r = rig();
  await r.say("hermes/p", "do something for me please");
  await r.say("hermes/c", "part", child("hermes/p"));
  await r.say("hermes/g", "part of a part", child("hermes/c"));
  assert.deepEqual(r.rows(), []);
  await r.bind("hermes/p", { ref: "BB-104" });
  assert.deepEqual(["hermes/p", "hermes/c", "hermes/g"].map((s) => r.ticket(s, 1)), ["BB-104", "BB-104", "BB-104"]);
  assert.equal(r.facts().length, 3, "each of them is published once");
  assert.equal((await r.say("hermes/p", "go on with it now")).action, "unchanged");
  assert.equal(r.facts().length, 3);
});

test("an edge that arrives after the child's turns counts; a second parent and a circle do not", async () => {
  const r = rig();
  await r.say("claude/p", "finish BB-104");
  await r.say("claude/c", "part of it", { origin_kind: "automated" });
  assert.equal(r.edge("claude/c", "claude/p").action, "recorded");
  assert.equal(r.ticket("claude/c", 1), "BB-104");
  assert.equal(r.edge("claude/c", "claude/p").action, "known");
  assert.equal(r.edge("claude/c", "claude/other").action, "conflict");
  assert.equal(r.edge("claude/p", "claude/c").action, "conflict");
  assert.equal(r.edge("claude/c", "claude/c").outcome, "bad_request");
});

test("a child that ran before its parent's first ticket, and one with its own, keep what they have", async () => {
  const r = rig();
  await r.say("hermes/p", "do something for me please");
  await r.say("hermes/early", "part", child("hermes/p"));
  await r.say("hermes/own", "this part is BB-103", { ...child("hermes/p"), origin_kind: "operator" });
  await r.say("hermes/p", "all of this is BB-104");
  await r.say("hermes/own", "go on");
  await r.say("hermes/early", "go on");
  assert.deepEqual([1, 2].map((n) => r.ticket("hermes/early", n)), ["unbound", "BB-104"], "the parent had no ticket when turn 1 ran");
  assert.deepEqual([1, 2].map((n) => r.ticket("hermes/own", n)), ["BB-103", "BB-103"]);
});

test("a parent that drops its ticket takes it from later child turns only", async () => {
  const r = rig();
  await r.say("hermes/p", "finish BB-104");
  await r.say("hermes/c", "part", child("hermes/p"));
  await r.bind("hermes/p", { skip: true });
  await r.say("hermes/p", "now something without a ticket");
  await r.say("hermes/c", "go on");
  assert.deepEqual([1, 2].map((n) => r.ticket("hermes/c", n)), ["BB-104", "unbound"]);
});

// --- the store's own limits ------------------------------------------------------------

test("a ticket the cutover covers has to be registered first", async () => {
  const r = rig({ startPolicy: { version: 2, cutover: "2026-12-01T00:00:00Z" } });
  const res = await r.say("claude/s1", "finish BB-104");
  assert.equal(res.outcome, "unknown");
  assert.match(res.reasons[0].text, /ticket_not_registered/);
  assert.deepEqual(r.members(), []);
});

test("the shipped policy has no threshold, and no test reaches the live authority", async () => {
  const { bindingPolicy } = await import("../../binding/session.mjs");
  assert.equal(bindingPolicy().match_threshold, null);
  assert.throws(() => bindingPolicy({ bindingPolicy: { version: 1, match_threshold: 2 } }));
  const r = rig();
  const { response } = await sessionIntake(r.request("claude/s1", "BB-104"), { env: { NODE_TEST_CONTEXT: "child" } }, r.connect);
  assert.match(response.reasons[0].text, /no lineage authority/);
});

// --- px bind ---------------------------------------------------------------------

const PX_BIND = join(pilotDir(), "src/commands/bind.js");

test("px bind asks in the words Krebs understands", { skip: !existsSync(PX_BIND) && "this Pilot has no px bind" }, async () => {
  const { bind } = await import(pathToFileURL(PX_BIND).href);
  const r = rig();
  const verbs = { "session-bind": (q) => sessionBind(q, r.opts, r.connect), "session-directive": (q) => sessionDirective(q, r.opts, r.connect), "session-show": (q) => sessionShow(q, r.opts) };
  const made = [];
  const px = async (rest, flags = {}) => {
    let answer;
    const write = process.stdout.write;
    process.stdout.write = () => true;
    try {
      await bind({ identifier: "BB", workspace: SLUG }, rest, flags, {
        session: () => ({ harness: "claude", native_session_id: "s1" }), wait: async () => {},
        run: async ([, verb], { input }) => ({ stdout: JSON.stringify((answer = (await verbs[verb](JSON.parse(input))).response)) }),
        create: async (cfg, t) => (made.push(t), { ref: "BB-103" }),
      });
    } finally {
      process.stdout.write = write;
      process.exitCode = 0;
    }
    return answer;
  };
  assert.equal((await px([])).known, false);
  await r.say("claude/s1", "please tidy up the old chart helpers");
  assert.equal((await px([], { new: "Tidy up" })).reasons[0].code, "not_asked_for");
  assert.equal(made.length, 0);
  await r.say("claude/s1", "yes, open one");
  const asked = (await r.directive("claude/s1")).event_id;
  const born = await px([], { new: "Tidy up" });
  assert.deepEqual([born.action, born.ticket.ref, made[0].idempotencyKey], ["bound", "BB-103", asked]);
  assert.equal((await px(["105"])).action, "corrected");
  assert.equal((await px([])).next.ticket.ref, "BB-105");
  assert.equal((await px([], { skip: true })).action, "skipped");
});
