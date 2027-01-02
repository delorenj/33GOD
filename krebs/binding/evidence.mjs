// What a session's ticket can be read from, outside the authority: the refs in a prompt, Plane, Krebs's own journal
// of what it sent out, and Jev. Nothing here writes.

import { closeSync, fstatSync, openSync, readSync } from "node:fs";
import { askJev, choiceOf } from "../tick/jev.mjs";
import { defaultJournalPath, promptSha } from "../tick/journal.mjs";

// --- the prompt ------------------------------------------------------------------

/** Text that came into a prompt from somewhere else. What it names, the person did not. */
const QUOTED = /<(pasted_content|system-reminder|task-notification)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
const REF = /(?<![\w-])([A-Za-z0-9]{1,12})-(\d{1,6})(?!\w|-\w|\.[a-z0-9_])/g;
/** Plane's own address of a ticket, which people paste to name it. */
const TICKET_URL = /https?:\/\/plane\.[^\s/]+\/[^\s]*?\/browse\/([a-z0-9]{1,12}-\d{1,6})(?!\w|-\w)\S*/gi;
/** BB-103/BB-104 and BB-103/104: several tickets, not a path. */
const SEVERAL = /(?<!\S)["'(]*([a-z0-9]{1,12})-\d{1,6}(?:\/(?:[a-z0-9]{1,12}-)?\d{1,6})+["').,;:!?]*(?!\S)/gi;
const MAX_REFS = 8;

export const ownWords = (prompt) => String(prompt ?? "").replace(QUOTED, " ");

/** Everything in the text that names something the way a ticket is named, upper case, each once. */
export function refsIn(text) {
  const plain = String(text)
    .replace(TICKET_URL, " $1 ")
    .replace(SEVERAL, (all, board) => ` ${all.split("/").map((part) => (part.includes("-") ? part : `${board}-${part}`)).join(" ")} `)
    // Every other word with a slash in it is an address, a file or a branch. What it is called says nothing about the work.
    .replace(/\S+/g, (word) => (/[\\/]/.test(word) ? " " : word));
  return [...new Set([...plain.matchAll(REF)].filter((m) => /[a-z]/i.test(m[1])).map((m) => `${m[1].toUpperCase()}-${Number(m[2])}`))];
}

const NO_TICKET = /\b(?:no|not|never|without|skip|don['\u2019]?t)\b[^,;.?!\n]{0,40}\b(?:ticket|issue)s?\b/i;
/** An order, at the start of a clause, to make one thing that does not exist yet. Talk about tickets is not one. */
const WANTS_TICKET = new RegExp([
  String.raw`(?:^|[.,;:!?\n]\s*|\b(?:and|then|also|please|just|now|so|but|ok|okay|yes|yeah|first|go ahead and|let['\u2019]?s|(?:can|could|would|will|should) you|you (?:can|may|should)|(?:want|need|like) you to)\s+)`,
  String.raw`(?:(?:open|create|file|make|add|raise|log|write)\s+(?:(?:up|me|us)\s+)?(?:an?|one|another)\s+(?:new\s+|separate\s+|small\s+|plane\s+|backlog\s+|bug\s+|follow-?up\s+){0,3}(?:ticket|issue)|(?:track|file|log)\s+(?:this|that|it)\s+as\s+an?\s+(?:new\s+)?(?:ticket|issue))`,
  String.raw`(?=\s*(?:$|[.,;:!?)\n])|\s+(?:for|about|to|on|under|in|and|that|which|so|with|then|please|first|now|called|named|titled|if|or|but|before)\b)`,
].join(""), "i");
const YES = /^\W*(?:yes|yep|yeah|yup|ya|sure|ok|okay|please do|do it|do that|go ahead|go for it|sounds good|open (?:it|one)|create (?:it|one))\b/i;

/** Do these words of a person ask for a new ticket? They say so, or they say yes to the question the session was given. */
export function asksForTicket(prompt, wasAsked) {
  const own = ownWords(prompt);
  return !NO_TICKET.test(own) && (WANTS_TICKET.test(own) || (wasAsked && YES.test(own)));
}

// --- Plane -----------------------------------------------------------------------

const absent = (err) => err?.status === 404 || err?.status === 403; // Plane answers 403 for an identifier it does not have

/** Fresh ticket reads. Test planes without the HTTP layer answer by the same names. */
export function ticketReads(plane) {
  if (typeof plane.request !== "function" || typeof plane.workspaceUrl !== "function") return plane;
  const get = (url) => plane.request("GET", url);
  const orNull = async (p) => {
    try {
      return await p;
    } catch (err) {
      if (absent(err)) return null;
      throw err;
    }
  };
  return {
    byRef: (ref, ws) => orNull(get(`${plane.workspaceUrl(ws)}/work-items/${ref}/?expand=state`)),
    byId: (id, ws, board) => orNull(get(`${plane.boardUrl(ws, board)}/issues/${id}/?expand=state`)),
    identifiers: async (ws) => (await plane.projects(ws)).map((p) => p.identifier),
    recent: async (ws, board) => (await get(`${plane.boardUrl(ws, board)}/issues/?fields=id,name,sequence_id,state,updated_at&expand=state&order_by=-updated_at&per_page=100`)).results,
    search: async (ws, text) => (await get(`${plane.workspaceUrl(ws)}/work-items/search/?search=${encodeURIComponent(text)}&limit=8&workspace_search=true`)).issues ?? [],
  };
}

export const isOpen = (raw) => !["completed", "cancelled"].includes(raw.state?.group);

/** The tickets a person's words name: [{ref, ws, raw}]. Refs no board has are not tickets. */
export async function namedTickets(read, prompt, workspaces) {
  const refs = refsIn(ownWords(prompt));
  const out = [];
  for (const ws of refs.length ? workspaces : []) {
    const known = new Set((await read.identifiers(ws)).map((i) => String(i).toUpperCase()));
    for (const ref of refs.filter((r) => known.has(r.slice(0, r.lastIndexOf("-"))) && !out.some((t) => t.ref === r)).slice(0, MAX_REFS)) {
      const raw = await read.byRef(ref, ws);
      if (raw) out.push({ ref, ws, raw });
    }
  }
  return out;
}

// --- Krebs's journal ---------------------------------------------------------------

/** A turn starts within minutes of its dispatch; a launch keeps its command id in its environment. */
const TAIL_BYTES = 8 * 1024 * 1024;
const SENT = new Set(["dispatch.intent", "review.publish", "triage.publish"]);
/** After one of these the ticket is no longer out on the earlier dispatch. */
const OVER = new Set(["orphan.release", "orphan.fail", "dispatch.dropped", "dispatch.intent"]);

function tail(path) {
  let fd;
  try {
    fd = openSync(path, "r");
  } catch {
    return [];
  }
  try {
    const { size } = fstatSync(fd);
    const buf = Buffer.alloc(Math.min(size, TAIL_BYTES));
    readSync(fd, buf, 0, buf.length, size - buf.length);
    return buf.toString("utf8").split("\n").flatMap((line) => {
      try {
        return [JSON.parse(line)];
      } catch {
        return []; // the first line is cut, and the last may be half written
      }
    });
  } finally {
    closeSync(fd);
  }
}

/**
 * The ticket Krebs sent this turn out for, from its own journal: {command_id, ticket_id, board_id, workspace, key,
 * agent_id, held}, or null. A launched process says its command id. A dispatched turn is proved by its words:
 * Krebs sent exactly this prompt to exactly this agent.
 */
export function dispatchOf({ command_id, dispatch, prompt }, { env = process.env, journalPath = defaultJournalPath(env) } = {}) {
  const fromTick = dispatch?.platform === "bloodbank" && dispatch.sender_id === "krebs.tick" && typeof prompt === "string" && prompt.trim() !== "";
  if (!command_id && !fromTick) return null;
  const entries = tail(journalPath);
  const sha = fromTick ? promptSha(prompt) : null;
  const promptOf = (e) => e.prompt_sha256 ?? (e.command?.data?.prompt ? promptSha(e.command.data.prompt) : null);
  const at = entries.findLastIndex((e) => SENT.has(e.action) && e.ticket_id && (command_id ? e.command_id === command_id : e.agent_id === dispatch.profile && promptOf(e) === sha));
  if (at < 0) return null;
  const { command_id: id, ticket_id, board_id, workspace, key, agent_id } = entries[at];
  const held = !entries.slice(at + 1).some((e) => OVER.has(e.action) && e.ticket_id === ticket_id && e.command_id !== id);
  return { command_id: id, ticket_id, board_id, workspace, key, agent_id, held };
}

// --- Jev -------------------------------------------------------------------------

const COMMON = new Set("about after again agent also another because before being between branch check code could does done every file finish from have into just like make need please project should some that their them then there these they this ticket tickets want what when where which will with work would your".split(" "));
const words = (text) => new Set((String(text).toLowerCase().match(/[a-z][a-z0-9]{3,}/g) ?? []).filter((w) => !COMMON.has(w)));
const BOARD_LIST = 12;
const WORKSPACE_LIST = 6;

/** A question worth asking has something to go on. */
export const saysEnough = (prompt) => (ownWords(prompt).match(/\S+/g) ?? []).length >= 4;

/** At most 18 open tickets that could be meant: the board's own first, then the workspace's by the rarest words. */
async function shortlist(read, { prompt, ws, board }) {
  const said = words(ownWords(prompt));
  const out = [];
  if (board) {
    const score = (r) => [...words(r.name)].filter((w) => said.has(w)).length + (r.state?.group === "started" ? 0.5 : 0);
    const open = (await read.recent(ws, board.board_uuid)).filter(isOpen).map((r) => ({ ref: `${board.identifier}-${r.sequence_id}`, title: r.name, score: score(r) }));
    out.push(...open.sort((a, b) => b.score - a.score).slice(0, BOARD_LIST)); // a stable sort: ties stay newest first
  }
  const more = [];
  for (const word of [...said].sort((a, b) => b.length - a.length).slice(0, 2)) {
    for (const r of await read.search(ws, word)) {
      const ref = `${r.project__identifier}-${r.sequence_id}`;
      if (![...out, ...more].some((t) => t.ref === ref)) more.push({ ref, title: r.name });
    }
  }
  return [...out, ...more.slice(0, WORKSPACE_LIST)];
}

/**
 * Which open ticket these words are about, as Jev sees it: {ref, title, confidence, relation: same|child, raw} or
 * null, with why. `ask` is askJev. Nothing thrown here stops anybody: without an answer the session is asked.
 */
export async function suggestTicket(read, { prompt, ws, board }, ask = askJev) {
  const list = await shortlist(read, { prompt, ws, board });
  if (!list.length) return { suggestion: null, why: "no_open_tickets" };
  const res = await ask({
    consumer: "krebs-session-match",
    primary: "ticket",
    state: { request: ownWords(prompt).trim().slice(0, 2000), project: board?.identifier ?? null },
    questions: {
      ticket: {
        type: "choice",
        instructions: "An engineer starts an agent session with this request. Which open ticket is the work it asks for? Choose `none` unless a ticket clearly describes that work.",
        criteria: { ...Object.fromEntries(list.map((t) => [t.ref, t.title])), none: "none of these tickets describes the requested work" },
      },
      relation: {
        type: "choice",
        instructions: "How does the request relate to the ticket that fits best?",
        criteria: { same: "the request is that ticket's own work", child: "the request is a separate piece of work that belongs under that ticket" },
      },
    },
  });
  if (res.error) return { suggestion: null, why: `jev_${res.error}` };
  const { choice, confidence } = choiceOf(res.answers.ticket);
  const hit = list.find((t) => t.ref === choice);
  const raw = hit ? await read.byRef(hit.ref, ws) : null;
  if (!raw || !isOpen(raw)) return { suggestion: null, why: hit ? "suggested_ticket_closed" : "none_of_these" };
  return { suggestion: { ref: hit.ref, title: raw.name, confidence, relation: choiceOf(res.answers.relation).choice === "child" ? "child" : "same" }, raw, why: "suggested" };
}
