// Which ticket a session works on, from what the hook hub and `px bind` saw (contract krebs-i19-authority/3,
// section 5.5). The caller states facts about one turn; Krebs reads the rest itself and decides.
//
// A decision is one function over one transaction (decideTurn). When it needs something from outside, it says what,
// the transaction ends, the thing is read, and it runs again from the start. So nothing slow is ever held, a crash
// loses nothing, and the same request asked twice gives the first answer.

import { readFileSync } from "node:fs";
import { NS_KREBS, isUuid, uuid5, workspaceOfTicket } from "../lineage/canonical.mjs";
import * as A from "../lineage/index.mjs";
import { RELAY_AGENT, coveredByCutover, lineageView, startPolicy } from "../start/index.mjs";
import { createRegistrar, idOf, message, reader, undecided } from "../start/register.mjs";
import { asksForTicket, dispatchOf, isOpen, namedTickets, saysEnough, suggestTicket, ticketReads } from "./evidence.mjs";
import { TIER1, bindIn, latestTurn, rowsOf, sessionOf, transact, turnOf } from "./index.mjs";
import { parseBindingKey, resolveBinding } from "./resolve.mjs";

export const INTAKE = "krebs.session-intake/1";
export const EDGE = "krebs.session-edge/1";
export const BIND = "krebs.session-bind/1";
export const DIRECTIVE = "krebs.session-directive/1";
export const SHOW = "krebs.session-show/1";

const DDL = `
CREATE TABLE IF NOT EXISTS session_edge (
  child TEXT PRIMARY KEY, parent TEXT NOT NULL,
  source TEXT NOT NULL, ref TEXT NOT NULL, observed_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS session_edge_parent ON session_edge (parent);
CREATE TABLE IF NOT EXISTS session_answer (
  request_id TEXT PRIMARY KEY,
  session TEXT NOT NULL, verb TEXT NOT NULL, asked TEXT NOT NULL,
  answer TEXT NOT NULL, recorded_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS session_answer_session ON session_answer (session, recorded_at);
CREATE TABLE IF NOT EXISTS session_said (session TEXT NOT NULL, what TEXT NOT NULL, PRIMARY KEY (session, what));
CREATE TABLE IF NOT EXISTS binding_ticket (ticket_key TEXT PRIMARY KEY, ref TEXT NOT NULL, title TEXT NOT NULL);
`;

const TEXT = {
  session_unknown: "Krebs has not seen a prompt of this session yet; it can take a few seconds after the first one",
  ticket_unknown: "no board has that ticket",
  crank_prompt: "the last prompt carries a Crank tag, and Crank cannot ask for a new ticket; the operator has to",
  not_operator: "the last prompt was not typed by the operator, so nobody has asked for a new ticket",
  not_asked_for: "the operator's last prompt neither asks for a ticket nor says yes to one; ask, and run this again after the answer",
  parent_not_eligible: "a ticket under that parent is only for parents the start cutover covers; bind to the parent itself, or make a ticket of its own",
  directive_unknown: "directive_event_id is not a prompt of this session in which the operator asked for a ticket",
  event_id_reused: "this id already answered another request",
  turn_conflict: "another prompt is already on record as this turn",
};
/** Why there is no default board, in the words the agent passes on. */
const BOARD = {
  no_project: "this folder belongs to no registered project",
  no_board: "this project has no ticket board",
  trello: "this project's board is on Trello, which Krebs cannot read",
  other_workspace: "this project's board is in a workspace Krebs does not keep",
  stale: "the project record for this folder is out of date",
  conflict: "the project records for this folder contradict each other",
  unavailable: "the project of this folder could not be looked up",
};
const PERSON = new Set(["operator", "wingman"]);
const CRANK = /\[crank/i;

const word = (v) => typeof v === "string" && v.trim() !== "";
const isTime = (v) => word(v) && Number.isFinite(Date.parse(v));
const bad = (schema, reason) => ({ outcome: "bad_request", schema, reason });
const because = (outcome, schema, code, text) => ({ outcome, schema, reasons: [{ code, text: text ?? TEXT[code] ?? code }] });
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** binding/policy.json, or opts.bindingPolicy. Null: no confidence is enough for Jev's answer to bind by itself. */
export function bindingPolicy(opts = {}) {
  const p = opts.bindingPolicy ?? JSON.parse(readFileSync(new URL("./policy.json", import.meta.url), "utf8"));
  const t = p.match_threshold ?? null;
  if (!Number.isInteger(p.version) || (t !== null && !(typeof t === "number" && t > 0 && t <= 1))) throw new Error("binding policy needs an integer version and a match_threshold that is null or in (0, 1]");
  return { version: p.version, match_threshold: t };
}

/** Under `node --test` the live store, Plane, Jev and journal are nobody's: a test names its own. */
function assertNotATest(opts) {
  const env = opts.env ?? process.env;
  if (env.NODE_TEST_CONTEXT && !opts.dbPath && !env.KREBS_STATE_DIR) throw new Error("a test run has no lineage authority");
}

const run = (opts, fn) => transact(opts, (db, ctx) => {
  db.exec(DDL);
  return fn(db, ctx);
});

function sessionProblem(s, name = "session") {
  if (!s || typeof s !== "object" || !word(s.harness) || !word(s.native_session_id)) return `${name} must be {harness, native_session_id}`;
  return parseBindingKey(`${sessionOf(s)}:1:1`) ? null : `${name}.harness is not one Krebs knows`;
}

// --- what is on record -----------------------------------------------------------

const answerAt = (db, key, turn) => resolveBinding({ binding_key: key, turn }, rowsOf(db, key));
/** A session's newest turn: of the process that was prompted last, the highest turn. The counter is the order, not the clock. */
const lastTurnOf = (db, session, { before = null, notKey = "" } = {}) => db.prepare(`
  WITH seen AS (SELECT * FROM binding_turn_fact WHERE session = ? AND binding_key <> ? AND (? IS NULL OR submitted_at <= ?))
  SELECT * FROM seen WHERE binding_key = (SELECT binding_key FROM seen ORDER BY submitted_at DESC, turn_seq DESC LIMIT 1)
  ORDER BY turn_seq DESC LIMIT 1`).get(session, notKey, before, before) ?? null;
const said = (db, session, what) => Boolean(db.prepare("SELECT 1 FROM session_said WHERE session = ? AND what = ?").get(session, what));
/** True the first time. */
const sayOnce = (db, session, what) => db.prepare("INSERT OR IGNORE INTO session_said VALUES (?, ?)").run(session, what).changes === 1;
/** Was the agent told to ask for a new ticket just before this turn? The line can reach it a prompt late, and it may ask a prompt later. */
const askedBefore = (db, session, key, turn) => db.prepare("SELECT event_id FROM binding_turn_fact WHERE binding_key = ? AND turn_seq BETWEEN ? AND ?").all(key, turn - 3, turn - 1).some((t) => said(db, session, `question:${t.event_id}`));

function ticketOf(db, ticketKey) {
  if (!ticketKey) return null;
  const t = db.prepare("SELECT ref, title FROM binding_ticket WHERE ticket_key = ?").get(ticketKey);
  const alias = t ? null : db.prepare("SELECT alias FROM ticket_alias WHERE ticket_key = ? AND valid_to_rev IS NULL").get(ticketKey);
  return { ref: t?.ref ?? alias?.alias ?? null, title: t?.title ?? null, ticket_key: ticketKey };
}

/** The first answer to a request, or null. Another request under the same id is refused. */
function recall(db, schema, id, asked) {
  const row = db.prepare("SELECT * FROM session_answer WHERE request_id = ?").get(id);
  if (!row) return null;
  if (row.verb !== schema || row.asked !== JSON.stringify(asked)) return because("refused", schema, "event_id_reused");
  return { ...JSON.parse(row.answer), replayed: true };
}

function keep(db, ctx, { id, session, schema, asked }, answer) {
  db.prepare("INSERT INTO session_answer VALUES (?, ?, ?, ?, ?, ?)").run(id, session, schema, JSON.stringify(asked), JSON.stringify(answer), ctx.nowIso);
  return answer;
}

// --- writing rows ----------------------------------------------------------------

/** Append one row about `key`. The id comes from the request and the place in the history, so a retry is the same row. */
function append(db, ctx, { cause, key, workspace, ticket, source, from, parent = null, evidence }) {
  const member = ctx.identities[RELAY_AGENT] ?? undecided(`${RELAY_AGENT} has no enrolled member`);
  const predecessor = rowsOf(db, key).at(-1)?.binding_rev ?? null;
  const d = bindIn(db, ctx, {
    principal: { agent_id: RELAY_AGENT, plane_member_uuid: member },
    operation_id: uuid5(NS_KREBS, `session:${cause}:${key}:${predecessor ?? 0}:${source}:${from}:${ticket}`),
    workspace_key: workspace, incarnation: ctx.incarnation, binding_key: key, ticket_key: ticket, source,
    predecessor_rev: predecessor, from_turn: from, to_turn: null, parent_binding_key: parent,
    evidence: { ...evidence, actor_member_uuid: member, certified: true },
  });
  if (d.committed) ctx.wrote = true;
  return d.response;
}

/**
 * Give a session's turns the ticket their parent had when they were submitted, then its own children theirs.
 * Rows are only appended, each from the first turn whose answer differs from what is on record. Turns submitted
 * before `since` are left out: what happened at a time cannot change an earlier turn.
 */
function followParent(db, ctx, session, cause, since = "", seen = new Set()) {
  if (seen.has(session)) return;
  seen.add(session);
  const edge = db.prepare("SELECT * FROM session_edge WHERE child = ?").get(session);
  const turns = edge ? db.prepare("SELECT * FROM binding_turn_fact WHERE session = ? AND submitted_at >= ? ORDER BY MIN(submitted_at) OVER (PARTITION BY binding_key), binding_key, turn_seq").all(session, since) : [];
  for (const t of turns) {
    const at = lastTurnOf(db, edge.parent, { before: t.submitted_at });
    const parent = at ? answerAt(db, at.binding_key, at.turn_seq) : null;
    if (!parent?.binding_rev || !["bound", "unbound"].includes(parent.status)) continue;
    const rows = rowsOf(db, t.binding_key);
    const have = resolveBinding({ binding_key: t.binding_key, turn: t.turn_seq }, rows.filter((r) => r.source === "inherited"));
    if ((have.ticket_key ?? null) === parent.ticket_key) continue;
    append(db, ctx, {
      cause, key: t.binding_key, workspace: rowsOf(db, at.binding_key)[0].workspace_key, ticket: parent.ticket_key, source: "inherited", from: t.turn_seq, parent: at.binding_key,
      evidence: { source: edge.source, ref: edge.ref, observed_at: edge.observed_at, verified_parent_edge: true, parent_turn: at.turn_seq, parent_binding_rev: parent.binding_rev, child_from_turn: t.turn_seq, child_to_turn: null },
    });
  }
  for (const { child } of db.prepare("SELECT child FROM session_edge WHERE parent = ? ORDER BY child").all(session)) followParent(db, ctx, child, cause, since, seen);
}

/** Who started whom. A session has one parent, the first one seen, and nobody is their own ancestor. */
function recordEdge(db, child, parent, { source, ref, observed_at }) {
  const known = db.prepare("SELECT parent FROM session_edge WHERE child = ?").get(child);
  if (known) return known.parent === parent ? "known" : "conflict";
  for (let at = parent; at; at = db.prepare("SELECT parent FROM session_edge WHERE child = ?").get(at)?.parent) if (at === child) return "conflict";
  db.prepare("INSERT INTO session_edge VALUES (?, ?, ?, ?, ?)").run(child, parent, source, ref, observed_at);
  return "recorded";
}

// --- reading Plane ---------------------------------------------------------------

/** Plane, for one call. `connect` answers {plane, defaultWorkspace}. */
function provider(opts, connect) {
  let open;
  return () => (open ??= Promise.resolve(connect()).then(({ plane, defaultWorkspace = "33god" }) => ({ plane, read: opts.reads ?? ticketReads(plane), home: defaultWorkspace })));
}

/** A ticket Plane has, registered with its ancestors: {ticket_key, workspace, ref, title}, or null for a workspace nobody keeps. */
async function register({ plane }, { ref, ws, raw }, evidence, opts) {
  const info = A.storeInfo(opts);
  if (info.outcome !== "ok") undecided(info.reason);
  const workspace = `plane:${idOf(raw.workspace)}`;
  if (!Object.hasOwn(info.heads, workspace)) return null;
  const member = info.identities[RELAY_AGENT] ?? undecided(`${RELAY_AGENT} has no enrolled member`);
  const key = `${workspace}:${raw.id}`;
  const view = (keys) => {
    const v = lineageView({ workspace_key: workspace, ticket_key: key, keys }, opts);
    return v.outcome === "ok" ? v : undecided(v.reason);
  };
  await createRegistrar({ read: reader(plane), policy: startPolicy(opts), opts }).ensureFamily(raw, {
    ws, board: idOf(raw.project), identifier: ref.slice(0, ref.lastIndexOf("-")), info, workspace, view,
    principal: { agent_id: RELAY_AGENT, plane_member_uuid: member }, evidence: { ...evidence, actor_member_uuid: member }, keyOf: (id) => `${workspace}:${id}`,
  });
  return { ticket_key: key, workspace, ref, title: String(raw.name ?? "") };
}

function label(db, t) {
  db.prepare("INSERT INTO binding_ticket VALUES (?, ?, ?) ON CONFLICT (ticket_key) DO UPDATE SET ref = excluded.ref, title = excluded.title").run(t.ticket_key, t.ref, t.title);
}

// --- one turn --------------------------------------------------------------------

function intakeProblem(r) {
  if (r?.schema !== INTAKE) return `schema must be ${INTAKE}`;
  if (!word(r.event_id)) return "event_id is required";
  const who = sessionProblem(r);
  if (who) return who;
  if (r.lookup === true) return null;
  const id = parseBindingKey(`${sessionOf(r)}:${r.session_incarnation}`);
  if (!id || id.session_incarnation !== r.session_incarnation || id.native_session_id !== r.native_session_id) return "session_incarnation must be <pid>:<start time>";
  if (!Number.isSafeInteger(r.turn_seq) || r.turn_seq < 1) return "turn_seq must be a positive integer";
  if (!isTime(r.submitted_at)) return "submitted_at must be a time";
  if (r.prompt != null && typeof r.prompt !== "string") return "prompt must be a string or null";
  if (r.board != null && !(r.board.state === "ok" ? word(r.board.board_uuid) && word(r.board.workspace_slug) && word(r.board.identifier) : Object.hasOwn(BOARD, r.board.state))) return "board must be the project owner's answer, or null";
  if (r.parent != null) {
    const p = sessionProblem(r.parent, "parent");
    if (p) return p;
    if (sessionOf(r.parent) === sessionOf(r)) return "a session is not its own parent";
    if (!word(r.parent.source)) return "parent.source is required";
  }
  return null;
}

const DONE = { named_in_prompt: "named in the prompt", dispatch: "Krebs sent this turn out for it", resumed: "carried over from before the restart", parent: "the ticket of the session that started this one", match: "matched by Jev" };
const clip = (title) => String(title ?? "").replace(/[\x00-\x1f\x7f<>"`]+/g, " ").trim().slice(0, 90);
const boundLine = (t, why) => `[ticket] This session's cost goes to ${t.ref} "${clip(t.title)}" (${DONE[why]}). If the work is another ticket's, run: px bind REF`;

/** The question, put once per session. Work never waits for it. */
function askLine({ named, suggestion, board }) {
  const on = "Carry on with the work either way.";
  if (named?.length > 1) return `[ticket] The prompt names ${named.map((t) => t.ref).join(", ")}. Run px bind REF for the one you work on now, and again when you move to the next, so the cost lands on the right ticket.`;
  const none = `[ticket] This session's cost goes to no ticket yet.${named?.length === 1 ? ` ${named[0].ref} is closed.` : ""}`;
  const where = board && board.state !== "ok" ? ` There is no default board: ${BOARD[board.state]}.` : "";
  const fit = suggestion ? ` Closest open ticket: ${suggestion.ref} "${clip(suggestion.title)}"${suggestion.relation === "child" ? ", as a part of it" : ""} (Jev ${suggestion.confidence === null ? "without a confidence" : suggestion.confidence.toFixed(2)}, not calibrated); if that is it, run px bind ${suggestion.ref}.` : "";
  const ask = board?.state === "ok" ? ` ${fit ? "Otherwise" : "If you know the ticket, run px bind REF. If not,"} ask the operator once whether to open one: yes: px bind --new "TITLE", no: px bind --skip.` : " If you know the ticket, run px bind REF; if there is none, px bind --skip.";
  return `${none}${where}${fit}${ask} ${on}`;
}

/** {answer, line?} when this turn is settled, or {need} when something has to be read first. */
function decideTurn(db, ctx, r, found, policy) {
  const session = sessionOf(r);
  const key = `${session}:${r.session_incarnation}`;
  const turn = r.turn_seq;
  const asked = [session, r.session_incarnation, turn];
  const first = recall(db, INTAKE, r.event_id, asked);
  if (first) return { answer: first };

  const submitted = new Date(r.submitted_at).toISOString();
  const fact = turnOf(db, key, turn);
  if (fact && fact.event_id !== r.event_id) return { answer: because("refused", INTAKE, "turn_conflict") };
  const origin = CRANK.test(r.prompt ?? "") ? "crank" : (r.origin_kind ?? "unknown");
  if (!fact) {
    db.prepare("INSERT INTO binding_turn_fact VALUES (?, ?, ?, ?, ?, ?, ?)").run(key, turn, session, submitted, r.event_id, origin, ctx.incarnation);
    // The words are not kept, so what px bind --new may need from them is settled here.
    if (PERSON.has(origin) && asksForTicket(r.prompt, askedBefore(db, session, key, turn))) sayOnce(db, session, `yes:${r.event_id}`);
  }
  const evidence = { source: "hook_hub", ref: r.event_id, observed_at: submitted, turn_event_id: r.event_id };
  const newParent = r.parent && recordEdge(db, session, sessionOf(r.parent), { source: r.parent.source, ref: r.event_id, observed_at: submitted }) === "recorded";
  const inherit = () => followParent(db, ctx, session, r.event_id, newParent ? "" : submitted);

  const write = (t, source, extra) => append(db, ctx, { cause: r.event_id, key, workspace: workspaceOfTicket(t.ticket_key), ticket: t.ticket_key, source, from: turn, evidence: { ...evidence, ...extra } });
  const finish = (action, why, { suggestion = null, line = null } = {}) => {
    // Whatever changed here, or a parent turn that is new, can change what this session and its children inherit.
    inherit();
    const at = answerAt(db, key, turn);
    const ticket = at.status === "bound" ? ticketOf(db, at.ticket_key) : null;
    const answer = {
      outcome: "ok", schema: INTAKE, action, ticket, source: ticket ? at.source : null, binding_rev: at.binding_rev ?? null, from_turn: ticket ? at.from_turn : null,
      why, suggestion, line: person && line ? line : null, replayed: false,
    };
    return { answer: keep(db, ctx, { id: r.event_id, session, schema: INTAKE, asked }, answer) };
  };
  const bound = (action, why) => finish(action, why, { line: boundLine(ticketOf(db, answerAt(db, key, turn).ticket_key), why) });
  const person = PERSON.has(origin);

  // The same session in a new process goes on with what the last one would have had next.
  if (!rowsOf(db, key).some((x) => x.source !== "inherited")) {
    const last = lastTurnOf(db, session, { before: submitted, notKey: key });
    const was = last ? answerAt(db, last.binding_key, latestTurn(db, last.binding_key) + 1) : null;
    if (was?.status === "bound" && was.source !== "inherited") {
      write({ ticket_key: was.ticket_key }, TIER1.has(was.source) ? "explicit" : was.source, { ...(was.evidence.verified ? { verified: true, held: true } : {}), carried_from: { binding_key: last.binding_key, turn: last.turn_seq, binding_rev: was.binding_rev } });
    }
  }

  const sentOut = Boolean(r.command_id || r.dispatch);
  let at = answerAt(db, key, turn);
  const settled = () => (at.from_turn === turn && at.evidence.carried_from ? bound("carried", "resumed") : finish("unchanged", "already_bound"));
  if (at.status === "bound" && (TIER1.has(at.source) || !sentOut)) return settled();

  const named = person && word(r.prompt) && at.status !== "bound";
  if (found.sources === undefined && (named || sentOut)) return { need: { sources: { named, sentOut } } };
  const { tickets = [], dispatch = null } = found.sources ?? {};
  const open = tickets.filter((t) => t.open);
  if (at.status !== "bound" && open.length === 1 && open[0].ticket_key) {
    label(db, open[0]);
    if (write(open[0], "explicit", { named: open[0].ref }).outcome === "committed") return bound("bound", "named_in_prompt");
  }
  if (dispatch?.ticket_key && dispatch.held && dispatch.ticket_key !== at.ticket_key) {
    label(db, dispatch);
    if (write(dispatch, "dispatch", { verified: true, held: true, command_id: dispatch.command_id }).outcome === "committed") return bound("bound", "dispatch");
  }
  if (at.status === "bound") return settled();

  inherit();
  at = answerAt(db, key, turn);
  if (at.status === "bound") return at.source === "inherited" && at.from_turn === turn ? bound("inherited", "parent") : finish("unchanged", "already_bound");

  if (open.length > 1) return finish("ask", "several_tickets_named", { line: sayOnce(db, session, "several") ? askLine({ named: open }) : null });
  if (open.length === 1) return finish("none", open[0].ticket_key ? "binding_refused" : "workspace_not_registered");
  if (!person) return finish("none", origin === "crank" ? "crank_prompt" : "no_evidence");
  if (!word(r.prompt)) return finish("none", "prompt_withheld");
  for (const what of ["skipped", "question"]) if (said(db, session, what)) return finish("none", what === "skipped" ? "skipped" : "already_asked");
  const closed = tickets.slice(0, 1);
  if (!closed.length && !saysEnough(r.prompt)) return finish("none", "nothing_to_match");
  if (found.match === undefined) return { need: { match: true } };

  const { suggestion, ticket, why } = found.match;
  if (ticket && policy.match_threshold !== null && suggestion.relation === "same" && suggestion.confidence >= policy.match_threshold) {
    label(db, ticket);
    if (write(ticket, "match", { confidence: suggestion.confidence, threshold: policy.match_threshold, policy_version: policy.version }).outcome === "committed") return bound("bound", "match");
  }
  sayOnce(db, session, "question");
  sayOnce(db, session, `question:${r.event_id}`);
  return finish("ask", closed.length ? "named_ticket_closed" : why, { suggestion, line: askLine({ named: closed, suggestion, board: r.board }) });
}

/** What decideTurn asked for. Throws when a source that decides cannot be read; a missing suggestion never throws. */
async function gather(need, r, opts, open) {
  const evidence = { source: "hook_hub", ref: r.event_id, observed_at: new Date(r.submitted_at).toISOString() };
  const spaces = (home) => [...new Set([r.board?.workspace_slug, home].filter(word))];
  if (need.sources) {
    const out = { tickets: [], dispatch: null };
    if (need.sources.sentOut) {
      const sent = dispatchOf(r, opts) ?? (await new Promise((res) => setTimeout(res, opts.journalWaitMs ?? 500)), dispatchOf(r, opts)); // the tick writes the line right after it sends
      if (sent) {
        const p = await open();
        const raw = await p.read.byId(sent.ticket_id, sent.workspace, sent.board_id);
        const t = raw && sent.held ? await register(p, { ref: sent.key, ws: sent.workspace, raw }, evidence, opts) : null;
        out.dispatch = t && { ...t, held: true, command_id: sent.command_id };
      }
    }
    if (need.sources.named) {
      const p = await open();
      const hits = await namedTickets(p.read, r.prompt, spaces(p.home));
      const live = hits.filter((t) => isOpen(t.raw));
      for (const t of hits) out.tickets.push({ ref: t.ref, title: t.raw.name, open: isOpen(t.raw), ...(live.length === 1 && live[0] === t ? await register(p, t, evidence, opts) : {}) });
    }
    return { sources: out };
  }
  try {
    const p = await open();
    const board = r.board?.state === "ok" ? r.board : null;
    const ws = board?.workspace_slug ?? p.home;
    const { suggestion, raw, why } = await suggestTicket(p.read, { prompt: r.prompt, ws, board }, opts.askJev);
    const binds = suggestion && bindingPolicy(opts).match_threshold !== null;
    return { match: { suggestion, why, ticket: binds ? await register(p, { ref: suggestion.ref, ws, raw }, evidence, opts) : null } };
  } catch (err) {
    return { match: { suggestion: null, ticket: null, why: `no_suggestion: ${message(err)}` } };
  }
}

/** One prompt of one session: note the turn, and say which ticket it belongs to. */
export async function sessionIntake(r, opts = {}, connect) {
  const problem = intakeProblem(r);
  if (problem) return { response: bad(INTAKE, problem) };
  let wrote = false;
  try {
    assertNotATest(opts);
    if (r.lookup === true) {
      const row = run(opts, (db) => ({ row: db.prepare("SELECT answer FROM session_answer WHERE request_id = ? AND session = ?").get(r.event_id, sessionOf(r)) ?? null }));
      if (row.outcome === "unknown") undecided(row.reason);
      return { response: row.row ? { ...JSON.parse(row.row.answer), found: true, replayed: true } : { outcome: "ok", schema: INTAKE, found: false } };
    }
    const policy = bindingPolicy(opts);
    const open = provider(opts, connect);
    const found = {};
    for (let round = 0; round < 4; round++) {
      const step = run(opts, (db, ctx) => {
        const out = decideTurn(db, ctx, r, found, policy);
        return { ...out, wrote: ctx.wrote === true };
      });
      if (step.outcome === "unknown") undecided(step.reason);
      wrote ||= step.wrote;
      if (step.answer) return { response: step.answer, committed: wrote };
      Object.assign(found, await gather(step.need, r, opts, open));
    }
    throw new Error("the decision did not settle");
  } catch (err) {
    return { response: because("unknown", INTAKE, "undecided", message(err)), committed: wrote };
  }
}

// --- the other verbs ---------------------------------------------------------------

/** Who started a session, when it is known apart from its prompts. */
export function sessionEdge(r, opts = {}) {
  const problem = r?.schema !== EDGE ? `schema must be ${EDGE}` : sessionProblem(r.child, "child") ?? sessionProblem(r.parent, "parent")
    ?? (sessionOf(r.child) === sessionOf(r.parent) ? "a session is not its own parent" : ["source", "ref"].some((k) => !word(r[k])) || !isTime(r.observed_at) ? "source, ref and observed_at are required" : null);
  if (problem) return { response: bad(EDGE, problem) };
  try {
    assertNotATest(opts);
    const out = run(opts, (db, ctx) => {
      const action = recordEdge(db, sessionOf(r.child), sessionOf(r.parent), r);
      if (action === "recorded") followParent(db, ctx, sessionOf(r.child), r.ref);
      return { action, wrote: ctx.wrote === true };
    });
    if (out.outcome === "unknown") undecided(out.reason);
    return { response: { outcome: "ok", schema: EDGE, action: out.action }, committed: out.wrote };
  } catch (err) {
    return { response: because("unknown", EDGE, "undecided", message(err)) };
  }
}

/** `px bind REF` and `px bind --skip`: the session's own word about its ticket. */
export async function sessionBind(r, opts = {}, connect) {
  const problem = r?.schema !== BIND ? `schema must be ${BIND}` : sessionProblem(r)
    ?? (!isUuid(r.request_id) ? "request_id must be a UUID" : r.skip === true ? (r.ref != null ? "skip takes no ref" : null) : !word(r.ref) || !/^[A-Za-z0-9]{1,12}-\d{1,6}$/.test(r.ref) ? "ref must be like BB-104" : !word(r.workspace_slug) ? "workspace_slug is required" : null);
  if (problem) return { response: bad(BIND, problem) };
  const session = sessionOf(r);
  const skip = r.skip === true;
  const ref = skip ? null : r.ref.toUpperCase();
  const asked = [session, ref, r.workspace_slug ?? null, r.directive_event_id ?? null];
  const check = (db) => {
    const first = recall(db, BIND, r.request_id, asked);
    if (first) return { answer: first };
    const last = lastTurnOf(db, session);
    if (!last) return { answer: because("refused", BIND, "session_unknown") };
    if (r.directive_event_id != null) {
      if (!said(db, session, `yes:${r.directive_event_id}`)) return { answer: because("refused", BIND, "directive_unknown") };
    }
    return { last };
  };
  try {
    assertNotATest(opts);
    const before = run(opts, check);
    if (before.outcome === "unknown") undecided(before.reason);
    if (before.answer) return { response: before.answer };
    const evidence = { source: "px_bind", ref: r.request_id, observed_at: (opts.now ? opts.now() : new Date()).toISOString(), ...(r.directive_event_id ? { directive_event_id: r.directive_event_id } : {}) };
    let ticket = null;
    if (!skip) {
      const p = await provider(opts, connect)();
      const raw = await p.read.byRef(ref, r.workspace_slug);
      ticket = raw && await register(p, { ref, ws: r.workspace_slug, raw }, evidence, opts);
      if (!ticket) return { response: because("refused", BIND, "ticket_unknown", raw ? `${ref} is in a workspace Krebs does not keep` : undefined) };
    }
    const out = run(opts, (db, ctx) => {
      const { answer, last } = check(db);
      if (answer) return { answer };
      const key = last.binding_key;
      const turn = last.turn_seq;
      const next = answerAt(db, key, turn + 1);
      const done = (action, fields = {}) => ({ answer: keep(db, ctx, { id: r.request_id, session, schema: BIND, asked }, { outcome: "ok", schema: BIND, action, ticket: null, from_turn: null, binding_rev: null, line: null, ...fields, replayed: false }), wrote: ctx.wrote === true });
      if (skip) sayOnce(db, session, "skipped");
      if (skip && next.status !== "bound") return done("skipped", { line: "No ticket for this session; nobody will be asked again. A ticket named later still counts." });
      if (ticket) label(db, ticket);
      const has = ticketOf(db, ticket?.ticket_key);
      if (ticket && next.status === "bound" && next.ticket_key === ticket.ticket_key) return done("unchanged", { ticket: has, from_turn: next.from_turn, binding_rev: next.binding_rev, line: `This session's cost already goes to ${ref}.` });
      // A turn that has no ticket gets its first one; one that has keeps it, and the change starts after it.
      const initial = ticket && answerAt(db, key, turn).status === "unbound" && !rowsOf(db, key).some((x) => x.source !== "inherited");
      const from = initial ? turn : turn + 1;
      const res = append(db, ctx, { cause: r.request_id, key, workspace: ticket?.workspace ?? rowsOf(db, key)[0].workspace_key, ticket: ticket?.ticket_key ?? null, source: initial ? "explicit" : "correction", from, evidence });
      if (res.outcome !== "committed") return { answer: because(res.outcome === "refused" ? "refused" : "unknown", BIND, res.reason), wrote: false };
      followParent(db, ctx, session, r.request_id, last.submitted_at);
      const line = skip ? "From the next prompt on, this session's cost goes to no ticket." : `This session's cost goes to ${ref} "${clip(ticket.title)}"${initial ? "" : " from the next prompt on; earlier turns keep theirs"}.`;
      return done(skip ? "skipped" : initial ? "bound" : "corrected", { ticket: has, from_turn: from, binding_rev: res.binding_rev, line });
    });
    if (out.outcome === "unknown") undecided(out.reason);
    return { response: out.answer, committed: out.wrote === true };
  } catch (err) {
    return { response: because("unknown", BIND, "undecided", message(err)) };
  }
}

/** May this session open a new ticket? Only on the operator's own word, which is the prompt it answers now. */
export async function sessionDirective(r, opts = {}, connect) {
  const problem = r?.schema !== DIRECTIVE ? `schema must be ${DIRECTIVE}` : sessionProblem(r) ?? (r.parent_ref != null && !(word(r.parent_ref) && word(r.workspace_slug)) ? "parent_ref needs a ref and workspace_slug" : null);
  if (problem) return { response: bad(DIRECTIVE, problem) };
  try {
    assertNotATest(opts);
    const { last, yes, ...off } = run(opts, (db) => {
      const at = lastTurnOf(db, sessionOf(r));
      const agreed = at !== null && said(db, sessionOf(r), `yes:${at.event_id}`);
      // The refusal below tells the agent to ask, so a yes to the next prompts counts.
      if (at && !agreed) sayOnce(db, sessionOf(r), `question:${at.event_id}`);
      return { last: at, yes: agreed };
    });
    if (off.outcome === "unknown") undecided(off.reason);
    const no = (code) => ({ response: because("refused", DIRECTIVE, code) });
    if (!last) return no("session_unknown");
    if (last.origin.startsWith("crank")) return no("crank_prompt");
    if (!PERSON.has(last.origin)) return no("not_operator");
    if (!yes) return no("not_asked_for");
    if (r.parent_ref != null) {
      const policy = startPolicy(opts);
      if (policy.cutover === null) return no("parent_not_eligible");
      const raw = await (await provider(opts, connect)()).read.byRef(r.parent_ref.toUpperCase(), r.workspace_slug);
      if (!raw) return no("ticket_unknown");
      if (!coveredByCutover(policy, raw.created_at)) return no("parent_not_eligible");
    }
    return { response: { outcome: "ok", schema: DIRECTIVE, event_id: last.event_id, turn_seq: last.turn_seq, submitted_at: last.submitted_at } };
  } catch (err) {
    return { response: because("unknown", DIRECTIVE, "undecided", message(err)) };
  }
}

/** What is on record about a session's newest turn. */
export function sessionShow(r, opts = {}) {
  const problem = r?.schema !== SHOW ? `schema must be ${SHOW}` : sessionProblem(r);
  if (problem) return { response: bad(SHOW, problem) };
  try {
    assertNotATest(opts);
    const out = run(opts, (db) => {
      const last = lastTurnOf(db, sessionOf(r));
      if (!last) return { known: false, binding_key: null, turn_seq: null, status: "unknown", ticket: null, source: null, from_turn: null, last: null };
      const at = answerAt(db, last.binding_key, last.turn_seq);
      const row = db.prepare("SELECT answer FROM session_answer WHERE session = ? AND verb = ? ORDER BY recorded_at DESC, rowid DESC LIMIT 1").get(sessionOf(r), INTAKE);
      const { action, why, suggestion } = row ? JSON.parse(row.answer) : {};
      const ticket = at.status === "bound" ? ticketOf(db, at.ticket_key) : null;
      const next = answerAt(db, last.binding_key, last.turn_seq + 1);
      return {
        known: true, binding_key: last.binding_key, turn_seq: last.turn_seq, status: at.status, ticket, source: ticket ? at.source : null, from_turn: ticket ? at.from_turn : null,
        next: (next.ticket_key ?? null) === (at.ticket_key ?? null) ? null : { from_turn: last.turn_seq + 1, ticket: ticketOf(db, next.ticket_key) },
        last: row ? { action, why, suggestion } : null,
      };
    });
    if (out.outcome === "unknown") undecided(out.reason);
    return { response: { outcome: "ok", schema: SHOW, ...out } };
  } catch (err) {
    return { response: because("unknown", SHOW, "undecided", message(err)) };
  }
}
