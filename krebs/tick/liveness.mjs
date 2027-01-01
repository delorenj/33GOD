// Turn liveness: is an agent turn running on this ticket right now?
//
// Candystore archives every Bloodbank event. Each agent turn on a ticket emits
// bloodbank.agent.invocation.queued when the gateway durably accepts the
// command (ADR 0001; before it waits for a slot), .started once it has a slot,
// and then .completed / .failed (or .detached when the turn hands its work to
// a background worker), all stamped
// with the ticket's correlation id: fleet.ticketCorrelationId(board, ticket),
// the same id krebs puts on a dispatch. Measured 2026-11-18: all 632 ticket
// turns of the previous 14 days have both ends on record (the longest
// delegation ran 4.6 h). Detached coding workers (codex, claude, opencode in a
// `.worktrees/<ticket-key>-*` checkout) do not carry that id; they are
// recognised by recent agent-CLI activity whose working directory names the
// ticket key.
//
// A ticket's turn is LIVE when any of these hold, else it is IDLE:
//   0. krebs itself sent a dispatch (triage, review) command for it less than
//      MAX_OPEN_TURN (MAX_OPEN_TRIAGE) ago and no end for that command is on
//      record: this bridges the gap between krebs' publish and the gateway's
//      claim (seconds, or minutes while a lane is paused), and covers gateways
//      that predate the queued event;
//   1. an invocation queued or started, whoever sent it, with no end on record,
//      less than MAX_OPEN_TURN ago (MAX_OPEN_TRIAGE for a triage or review
//      command that never started);
//   2. an invocation detached less than MAX_DETACHED ago;
//   3. any agent or conversation event on the ticket's correlation id in the
//      last QUIET window (30 min);
//   4. any agent-CLI event in the last QUIET window whose working directory
//      names the ticket key (a worker in its worktree).
// Candystore unreachable or erroring means UNKNOWN, and krebs touches nothing.

export const QUIET_MS = 30 * 60 * 1000;
/** An invocation with a start and no end older than this is presumed dead (gateway crash). */
export const MAX_OPEN_TURN_MS = 8 * 60 * 60 * 1000;
/** The same cap for a triage or review command krebs sent (grooming turns ran at most 86 min, queueing included). */
export const MAX_OPEN_TRIAGE_MS = 3 * 60 * 60 * 1000;
/** A detached turn's worker may outlive the turn; give it this long. */
export const MAX_DETACHED_MS = 24 * 60 * 60 * 1000;
/** How far back a ticket's turn history is read (for the open-turn rules and the "why"). */
export const HISTORY_MS = 7 * 24 * 60 * 60 * 1000;

const QUEUED = "bloodbank.agent.invocation.queued";
const STARTED = "bloodbank.agent.invocation.started";
/** Board-turn reasons: a queued one that never started is presumed dead after MAX_OPEN_TRIAGE. */
const SHORT_REASONS = new Set(["ticket-grooming", "ticket-review"]);
const ENDED = new Set(["bloodbank.agent.invocation.completed", "bloodbank.agent.invocation.failed"]);
const DETACHED = "bloodbank.agent.invocation.detached";
const ACTIVITY_DOMAINS = new Set(["agent", "conversation"]);
/** The producer of the invocation lifecycle facts that name a command (hook-hub and claude-code events do not). */
export const GATEWAY_SERVICE = "bloodbank-hermes-gateway";
/** The board turns krebs sends (spec catch_up): a scope has at most one of them queued or running. */
export const BOARD_TURN_REASONS = new Set(["ticket-grooming", "ticket-review"]);
/** How many lifecycle events one scope-busy question reads; reaching it means the answer may be cut short. */
export const BOARD_TURN_EVENT_LIMIT = 1000;

const asObject = (v) => {
  if (v && typeof v === "object") return v;
  if (typeof v === "string") {
    try {
      const parsed = JSON.parse(v);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  }
  return {};
};

/** The gateway's error_code for a turn the model provider could not serve (outage, not an agent failure). */
export const PROVIDER_UNAVAILABLE = "provider_unavailable";

const ms = (iso) => {
  const n = Date.parse(iso ?? "");
  return Number.isFinite(n) ? n : null;
};

const ago = (nowMs, t) => {
  const m = Math.round((nowMs - t) / 60000);
  return m < 120 ? `${m} min ago` : `${(m / 60).toFixed(1)} h ago`;
};

/** A matcher for the ticket key inside a path: "GRUV-21" must not match "gruv-219". */
export function keyPattern(key) {
  const escaped = String(key).toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^a-z0-9])${escaped}([^0-9]|$)`);
}

function workdirOf(event) {
  const data = asObject(event.data);
  return String(data.working_directory || asObject(data.payload).cwd || "").toLowerCase();
}

function cliOf(event) {
  return asObject(event.actor).cli || event.cli || null;
}

/**
 * Who is holding the ticket, for the "why": the agent session id and zellij pane, when the
 * event carries them. A supervising session parked in a ticket's worktree (a parent reading
 * evidence, a reviewer) looks exactly like a worker to rule 4; naming the session and pane lets
 * whoever reads `krebs status` see that it is them (EARS-59, 2026-11-26: a crank-nudged parent
 * session kept its own ticket "live" for hours).
 */
function holderOf(event) {
  const data = asObject(event.data);
  const session = data.invocation_id || data.session_id || asObject(data.payload).session_id || event.correlationid || null;
  const pane = data.zellij_pane_id ?? null;
  const parts = [];
  if (session) parts.push(`session ${String(session).slice(0, 8)}`);
  if (pane !== null && pane !== undefined && pane !== "") parts.push(`pane ${pane}`);
  return parts.length ? ` (${parts.join(", ")})` : "";
}

/**
 * The verdict for one ticket, from its correlation-id events and the recent
 * events that mention its key. Pure: no I/O.
 * Returns {live: boolean, why: string, lastEnd: {type, at, code} | null, providerUnavailable: boolean,
 * outageIds: [string]}; `code` is the error_code of the most recent ended invocation (failed turns only),
 * `providerUnavailable` is true when that code is provider_unavailable (the model provider could not serve
 * the turn: an outage, never an agent failure), and `outageIds` lists every invocation/command id on record
 * that ended that way (the attempt caps do not count them). A verdict that is live only because of
 * recent activity (rules 3 and 4) also carries busyUntil (ms): when that quiet window ends (for `krebs status`).
 * An idle verdict whose newest turn an operator stopped carries cancelled {invocationId, at (ms), by}.
 */
export function turnState({ correlated = [], mentions = [], sent = [], key, nowMs }) {
  const invocations = new Map(); // invocation id -> {queued, started, ended, detached, reason, sender}
  let lastActivity = null;
  let lastEnd = null;
  const outageIds = new Set();
  // A turn the gateway refused before handing it to an agent (error_code
  // *_before_dispatch) did no work: its started/failed/turn events are
  // bookkeeping, not activity, so they must not hold the ticket for the quiet
  // window (BB-43: 23 refused commands kept their tickets idle 30 more minutes).
  const refused = new Set();
  for (const e of correlated) {
    const data = asObject(e.data);
    if (e.type === "bloodbank.agent.invocation.failed" && /_before_dispatch$/.test(String(data.error_code ?? ""))) {
      for (const id of [data.invocation_id, data.command_id, data.turn_id]) if (id) refused.add(id);
    }
  }
  const refusedEvent = (data) =>
    refused.size > 0 && [data.invocation_id, data.command_id, data.turn_id].some((id) => id && refused.has(id));
  const cancelledOperatorEvent = (data) => String(data.error_code ?? "") === "cancelled_by_operator";
  for (const e of correlated) {
    const t = ms(e.time);
    if (t === null) continue;
    const data = asObject(e.data);
    const id = data.invocation_id || data.command_id || e.id;
    if (e.type === QUEUED || e.type === STARTED || ENDED.has(e.type) || e.type === DETACHED) {
      const inv = invocations.get(id) ?? { queued: null, started: null, ended: null, detached: null, reason: null, sender: null, cancelled: null };
      inv.reason ??= asObject(data.context).reason ?? null;
      inv.sender ??= data.command_service ?? asObject(data.context).dispatcher ?? null;
      if (e.type === QUEUED) inv.queued = Math.max(inv.queued ?? 0, t);
      else if (e.type === STARTED) inv.started = Math.max(inv.started ?? 0, t);
      else if (e.type === DETACHED) inv.detached = Math.max(inv.detached ?? 0, t);
      else {
        inv.ended = Math.max(inv.ended ?? 0, t);
        if (!lastEnd || t > lastEnd.at) {
          lastEnd = { type: e.type.split(".").pop(), at: t, code: e.type === "bloodbank.agent.invocation.failed" ? String(data.error_code ?? "") || null : null };
        }
        if (e.type === "bloodbank.agent.invocation.failed" && String(data.error_code ?? "") === PROVIDER_UNAVAILABLE) {
          for (const x of [data.invocation_id, data.command_id, id]) if (x) outageIds.add(x);
        }
      }
      // Record the cancelled_by operator when we see a failed turn with error_code=cancelled_by_operator
      if (e.type === "bloodbank.agent.invocation.failed" && cancelledOperatorEvent(data)) {
        const by = data.cancelled_by; // the cancel command's actor: {type, agent_id, ...} or null
        inv.cancelled = { invocationId: id, at: t, by: (typeof by === "string" ? by : asObject(by).agent_id) || null };
      }
      invocations.set(id, inv);
    }
    // queued is a claim, not activity: rule 1 judges it with its own cap.
    if (ACTIVITY_DOMAINS.has(e.domain ?? String(e.type).split(".")[1]) && e.type !== "bloodbank.agent.invocation.skipped" && e.type !== QUEUED && !refusedEvent(data)) {
      if (lastActivity === null || t > lastActivity) lastActivity = t;
    }
  }
  const end = lastEnd ? { type: lastEnd.type, at: new Date(lastEnd.at).toISOString(), code: lastEnd.code } : null;
  const providerUnavailable = end?.code === PROVIDER_UNAVAILABLE;
  const outage = { providerUnavailable, outageIds: [...outageIds] };

  for (const cmd of sent) {
    const at = ms(cmd.at);
    if (at === null) continue;
    const cap = cmd.kind === "dispatch" ? MAX_OPEN_TURN_MS : MAX_OPEN_TRIAGE_MS;
    if (nowMs - at >= cap) continue;
    const inv = invocations.get(cmd.commandId);
    if (!inv || inv.ended === null) {
      const state = inv?.started != null ? "running" : inv?.queued != null ? "queued" : "queued or running";
      return { live: true, why: `krebs sent its ${cmd.kind} command ${ago(nowMs, at)}, no end on record yet (${state})`, lastEnd: end, ...outage };
    }
  }

  for (const [id, inv] of invocations) {
    if (inv.started !== null && inv.ended === null && inv.detached === null && nowMs - inv.started < MAX_OPEN_TURN_MS) {
      return { live: true, why: `turn ${id} started ${ago(nowMs, inv.started)} and has not ended`, lastEnd: end, ...outage };
    }
    if (inv.queued !== null && inv.started === null && inv.ended === null && inv.detached === null) {
      const cap = SHORT_REASONS.has(inv.reason) ? MAX_OPEN_TRIAGE_MS : MAX_OPEN_TURN_MS;
      if (nowMs - inv.queued < cap) {
        const who = inv.sender ? ` by ${inv.sender}` : "";
        return { live: true, why: `turn ${id} queued${who} ${ago(nowMs, inv.queued)}, waiting for a gateway slot`, lastEnd: end, ...outage };
      }
    }
    if (inv.detached !== null && inv.ended === null && nowMs - inv.detached < MAX_DETACHED_MS) {
      return { live: true, why: `turn ${id} detached to a worker ${ago(nowMs, inv.detached)}`, lastEnd: end, ...outage };
    }
  }
  if (lastActivity !== null && nowMs - lastActivity < QUIET_MS) {
    return { live: true, why: `agent activity on the ticket ${ago(nowMs, lastActivity)}`, lastEnd: end, ...outage, busyUntil: lastActivity + QUIET_MS };
  }
  const pattern = keyPattern(key);
  for (const e of mentions) {
    const t = ms(e.time);
    if (t === null || nowMs - t >= QUIET_MS) continue;
    if (!cliOf(e)) continue;
    if (pattern.test(workdirOf(e))) {
      return { live: true, why: `a ${cliOf(e)} worker${holderOf(e)} in ${workdirOf(e)} was active ${ago(nowMs, t)}`, lastEnd: end, ...outage, busyUntil: t + QUIET_MS };
    }
  }
  const why = providerUnavailable
    ? `the model provider was unavailable for the last turn (${ago(nowMs, Date.parse(end.at))}); nothing since`
    : end
    ? `last turn ${end.type} ${ago(nowMs, Date.parse(end.at))}; nothing since`
    : invocations.size
      ? "its only turn on record never ended and is past the open-turn limit"
      : "no agent turn on it in the last 7 days";
  // An operator's stop counts only while it is the newest turn on the ticket: a later turn supersedes it.
  const begun = (inv) => inv.started ?? inv.queued ?? inv.ended ?? 0;
  const newest = [...invocations.values()].reduce((a, b) => (a && begun(a) >= begun(b) ? a : b), null);
  return { live: false, why, lastEnd: end, ...outage, ...(newest?.cancelled ? { cancelled: newest.cancelled } : {}) };
}

/** Candystore's read API (GET /events), with a per-request timeout. */
export function candystoreClient({ base, fetchImpl = globalThis.fetch, timeoutMs = 8000 } = {}) {
  const root = String(base).replace(/\/+$/, "");
  const get = async (params) => {
    const url = `${root}/events?${new URLSearchParams(params)}`;
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) throw new Error(`candystore ${res.status} for ${url}`);
    const body = await res.json();
    if (!Array.isArray(body?.events)) throw new Error(`candystore answered ${url} without an events list`);
    return body.events;
  };
  return {
    /** Every event on one correlation id since `fromIso`, newest first. */
    correlated: (correlationId, fromIso) => get({ correlationid: correlationId, from: fromIso, limit: "1000", tools: "1" }),
    /** One ticket's invocation lifecycle events (queued/started/ended/detached) since `fromIso`, newest first. For `krebs status`. */
    invocations: (correlationId, fromIso) =>
      get({
        correlationid: correlationId,
        from: fromIso,
        type: "bloodbank.agent.invocation.queued,bloodbank.agent.invocation.started,bloodbank.agent.invocation.completed,bloodbank.agent.invocation.failed,bloodbank.agent.invocation.detached",
        limit: "300",
      }),
    /**
     * Every gateway invocation lifecycle event (queued, started, ended, detached) since `fromIso`, any agent,
     * newest first: the raw material of the scope-busy guard (ADR 0002). One question covers every scope.
     */
    boardTurns: (fromIso) =>
      get({
        service: GATEWAY_SERVICE,
        type: "bloodbank.agent.invocation.queued,bloodbank.agent.invocation.started,bloodbank.agent.invocation.completed,bloodbank.agent.invocation.failed,bloodbank.agent.invocation.detached",
        from: fromIso,
        limit: String(BOARD_TURN_EVENT_LIMIT),
        total: "0",
      }),
    /** Recent events whose text mentions `key` (worker activity is filtered by the caller). */
    mentions: (key, fromIso) => get({ q: String(key).toLowerCase(), from: fromIso, limit: "200", tools: "1" }),
  };
}

/**
 * A liveness probe for runTick: probe({boardId, ticketId, key}) resolves to
 * {live, why, lastEnd} or {unknown: true, why} when Candystore cannot answer.
 */
export function candystoreLiveness({ client, fleet, now = () => new Date() }) {
  return async ({ boardId, ticketId, key, sent = [] }) => {
    const nowMs = now().getTime();
    try {
      const correlationId = fleet.ticketCorrelationId(boardId, ticketId);
      const since = new Date(nowMs - HISTORY_MS).toISOString();
      const recent = new Date(nowMs - QUIET_MS).toISOString();
      const [correlated, mentions] = await Promise.all([client.correlated(correlationId, since), client.mentions(key, recent)]);
      return turnState({ correlated, mentions, sent, key, nowMs });
    } catch (err) {
      return { unknown: true, why: `liveness unknown (${String(err?.message ?? err).split("\n")[0]})` };
    }
  };
}

/** Run `fn` over `items` with at most `limit` in flight; results keep input order. */
export async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return out;
}

/**
 * The board turns (triage, review: any ticket) queued or running for one agent's desk. Pure.
 *
 * `events` are gateway invocation lifecycle events, any agent, any order (Candystore, newest first).
 * `sent` are the board-turn commands krebs itself published for this agent, [{commandId, at, kind, key}]
 * (the journal): they bridge the gap between krebs' publish and the gateway's queued event, and a send whose
 * events Candystore has not ingested yet. A turn counts while it has no end on record and is younger than
 * MAX_OPEN_TRIAGE (a queued turn the gateway never started is presumed dead after that, like rule 1 above).
 * Returns {busy, turns: [{id, reason, key, state, since}], why}.
 */
export function boardTurnsInFlight({ events = [], sent = [], agentId, nowMs }) {
  const byId = new Map(); // invocation id -> {id, reason, agent, key, queued, started, ended, detached}
  for (const e of events) {
    const type = e?.type;
    if (type !== QUEUED && type !== STARTED && type !== DETACHED && !ENDED.has(type)) continue;
    const t = ms(e.time);
    if (t === null) continue;
    const data = asObject(e.data);
    const id = data.invocation_id || data.command_id;
    if (!id) continue;
    const context = asObject(data.context);
    const inv = byId.get(id) ?? { id, reason: null, agent: null, key: null, queued: null, started: null, ended: null, detached: null };
    inv.reason ??= context.reason ?? null;
    inv.agent ??= data.target_agent_id ?? asObject(e.actor).agent_id ?? null;
    inv.key ??= context.ticket_key ?? null;
    if (type === QUEUED) inv.queued = Math.max(inv.queued ?? 0, t);
    else if (type === STARTED) inv.started = Math.max(inv.started ?? 0, t);
    else if (type === DETACHED) inv.detached = Math.max(inv.detached ?? 0, t);
    else inv.ended = Math.max(inv.ended ?? 0, t);
    byId.set(id, inv);
  }
  const turns = [];
  for (const inv of byId.values()) {
    if (inv.agent !== agentId || !BOARD_TURN_REASONS.has(inv.reason) || inv.ended !== null) continue;
    const since = Math.min(...[inv.queued, inv.started].filter((x) => x !== null));
    if (!Number.isFinite(since) || nowMs - since >= MAX_OPEN_TRIAGE_MS) continue;
    turns.push({ id: inv.id, reason: inv.reason, key: inv.key, state: inv.started !== null ? "running" : "queued", since });
  }
  for (const cmd of sent) {
    const at = ms(cmd.at);
    if (at === null || nowMs - at >= MAX_OPEN_TRIAGE_MS) continue;
    if (byId.get(cmd.commandId)?.ended != null) continue;
    if (turns.some((x) => x.id === cmd.commandId)) continue;
    turns.push({ id: cmd.commandId, reason: cmd.kind === "review" ? "ticket-review" : "ticket-grooming", key: cmd.key ?? null, state: byId.get(cmd.commandId) ? "queued" : "sent", since: at });
  }
  turns.sort((a, b) => a.since - b.since);
  if (!turns.length) return { busy: false, turns, why: "no board turn queued or running" };
  const first = turns[0];
  return {
    busy: true,
    turns,
    why: `a ${first.reason === "ticket-review" ? "review" : "triage"} turn${first.key ? ` on ${first.key}` : ""} is ${first.state} (since ${ago(nowMs, first.since)})${turns.length > 1 ? `, and ${turns.length - 1} more` : ""}`,
  };
}

/**
 * The scope-busy probe for runTick (ADR 0002): probe({scope, sent}) resolves to {busy, turns, why}, or
 * {unknown: true, why} when Candystore cannot answer (the tick then sends no board turn). One Candystore
 * question per probe instance, shared by every scope of the tick.
 */
export function candystoreScopeBusy({ client, now = () => new Date() }) {
  let cached = null;
  const load = () => {
    if (!cached) {
      const nowMs = now().getTime();
      cached = client.boardTurns(new Date(nowMs - MAX_OPEN_TRIAGE_MS - 5 * 60 * 1000).toISOString()).then(
        (events) => (events.length >= BOARD_TURN_EVENT_LIMIT ? { error: `lifecycle events hit the ${BOARD_TURN_EVENT_LIMIT}-row read limit` } : { events }),
        (err) => ({ error: String(err?.message ?? err).split("\n")[0] }),
      );
    }
    return cached;
  };
  return async ({ scope, sent = [] }) => {
    const got = await load();
    if (got.error) return { unknown: true, why: `board-turn state unknown (${got.error})` };
    return boardTurnsInFlight({ events: got.events, sent, agentId: scope.agentId, nowMs: now().getTime() });
  };
}
