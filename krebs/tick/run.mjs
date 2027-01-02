// One Krebs tick: for every scope, republish owed dispatches, repair the two
// invariants, release orphans, do the slot math and dispatch into free slots;
// then publish the board turns: catch-up triages (spec catch_up.triage) for
// Todo tickets the n8n triage lane never got to, and review turns (spec
// catch_up.review) that ask the scope's PM for a verdict on a ticket handed
// back with lifecycle:review. One board turn per scope per tick, oldest first.
//
// Everything with a side effect is injected (plane, publish, journal, now), so
// the tests drive it with fakes and --dry-run drives it with no writer at all.

import { LABEL, SPEC_VERSION, heldBy, laneModel } from "./lifecycle.mjs";
import {
  REVIEW_MIN_AGE_MS,
  TRIAGE_MIN_AGE_MS,
  TRIAGE_SCOPE_CAP,
  TRIAGE_TICK_CAP,
  blockedHoldsOf,
  candidatesOf,
  compareAge,
  compareTriage,
  dispatchGuard,
  holdWindow,
  normalizeTicket,
  orphanKind,
  pickDispatches,
  repairsFor,
  reviewCandidatesOf,
  reviewGuard,
  slotsOf,
  triageCandidatesOf,
  triageGuard,
} from "./select.mjs";
import { PENDING_MAX_AGE_MS, PROVIDER_UNAVAILABLE_CAUSE, TURN_WINDOW_MS, boardTurnSends, endedTriageIds, failedTriageEnds, lastBoardTurns, lastWakes, pendingPublishes, promptSha, releaseCounts, sentBoardTurnsByAgent, sentCommands, triageOutageIds, triagedCommandIds } from "./journal.mjs";
import { MAX_OPEN_TRIAGE_MS, QUIET_MS, mapLimit } from "./liveness.mjs";
import { judgeBoardTurn, parkComment } from "./turns.mjs";
import { dispatchPrompt, reviewPrompt } from "./prompt.mjs";
import { triageExecutor } from "./triage-launch.mjs";
import { failureDiagnostic, observeFailureActor } from "./diagnostics.mjs";

/** spec orphans: caps on what one tick does, so a backlog of orphans drains over a few ticks. */
export const ORPHAN_RELEASE_SCOPE_CAP = 2;
export const ORPHAN_RELEASE_TICK_CAP = 12;
export const ORPHAN_UNSTICK_TICK_CAP = 30;
/** A ticket released this many times in ORPHAN_LOOP_WINDOW_MS is held with agent:failed instead. */
export const ORPHAN_RELEASE_LIMIT = 2;
export const ORPHAN_LOOP_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const LIVENESS_CONCURRENCY = 8;

/**
 * spec holds.wake: lifecycle:blocked tickets whose relations are read per scope per tick (a Plane call each,
 * plus one per cross-board blocker), and wakes written per tick.
 */
export const HOLD_CHECK_SCOPE_CAP = 6;
export const HOLD_WAKE_TICK_CAP = 12;
/** Additional ranking reads per run; dispatch and hold checks retain their own budgets. */
export const TRIAGE_RELATION_READ_CAP = 100;
export const TRIAGE_BLOCKER_ISSUE_READ_CAP = 100;
/** A ticket Krebs woke is not woken again inside this window: re-blocked on finished blockers, it is reported instead. */
export const HOLD_WAKE_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
/** A lifecycle:blocked ticket with no blocked_by relation, unchanged this long, has its hold lifted (spec holds.wake.unnamed). */
export const HOLD_UNNAMED_EXPIRE_MS = 3 * 24 * 60 * 60 * 1000;

function wakeComment(finished) {
  const list = finished.map((b) => `${b.ref} (${b.state ?? b.group})`).join(", ");
  return (
    `<p>Krebs removed <code>lifecycle:blocked</code>. Every ticket this was waiting on is finished: ${list}. ` +
    `It is back in the flow: In Progress goes to Todo once nobody is on it, and Todo is dispatched in order. ` +
    `If it still waits on something, record that ticket as a <code>blocked_by</code> relation, or ask the ` +
    `question with <code>lifecycle:needs-input</code>.</p>`
  );
}

function expireComment(quietMs) {
  const days = Math.floor(quietMs / 86400000);
  return (
    `<p>Krebs removed <code>lifecycle:blocked</code>. It named no blocker (no <code>blocked_by</code> relation) ` +
    `and nothing changed on the ticket for ${days} days, so nothing could ever lift it. It is back in the flow ` +
    `for a turn. If it really waits on another ticket, record that ticket as a <code>blocked_by</code> relation ` +
    `and Krebs wakes it when that closes; if it waits on a person, ask the exact question with ` +
    `<code>lifecycle:needs-input</code>; if it waits on something outside Plane (an inbox, a review queue), ` +
    `give it a Candybar that removes the hold when the answer arrives.</p>`
  );
}

function releaseComment(why) {
  return (
    `<p>Krebs moved this back to Todo. Nobody was working on it: ${why}, and the turn left no handback ` +
    `(no <code>lifecycle:review</code>, no hold label, not closed). It was holding one of the project's work ` +
    `slots. Its other labels stay as they were, and it gets the next free slot in Todo order.</p>`
  );
}

function outageReleaseComment() {
  return (
    `<p>Krebs moved this back to Todo. The model provider was unavailable, so the agent turn on it could not run ` +
    `and nobody could have finished it. That is an outage, not a failure of the ticket: this release does not count ` +
    `toward the weekly limit and the ticket is not held. Its other labels stay as they were, and it is back in line ` +
    `for the next free slot in Todo order.</p>`
  );
}

function failComment(why, count) {
  return (
    `<p>Krebs has already moved this back to Todo ${count} times this week, and each time the agent turn ended ` +
    `without a handback (latest: ${why}). It now carries <code>agent:failed</code> so it stops looping. ` +
    `Look at the last turn, fix what stops it, then remove <code>agent:failed</code>.</p>`
  );
}

/** Starts with "Jarad:" so the PM's launch pass leaves the hold for the owner. */
function stopComment({ by, at }) {
  const who = String(by || "an operator").replace(/[<>&]/g, "");
  return (
    `<p>Jarad: ${who} stopped the agent turn on this ticket at ${new Date(at).toISOString().slice(0, 16).replace("T", " ")} UTC. ` +
    `Krebs put it in Todo with <code>lifecycle:needs-input</code>, so the same work is not sent again. ` +
    `Remove <code>lifecycle:needs-input</code> to resume.</p>`
  );
}

/** Why Krebs held a ticket over its start, by reason and by whether its work order went out. */
const START_PARK = {
  start_unproven: {
    withheld: "Someone else may have edited this ticket while Krebs was starting it, so Krebs did not send the work order.",
    sent: "Krebs started this ticket, but Plane's activity does not show that start on its own, so it may have been edited at the same moment.",
  },
  native_start: { sent: "This ticket was moved to In Progress without asking Krebs for a start decision, which every ticket created since the cutover needs." },
};

/** Did the ticket's last dispatch never send its work order? */
function neverSent(entries, ticketId) {
  const last = entries.findLast((e) => e.ticket_id === ticketId && (e.action === "dispatch.intent" || (e.action === "dispatch.publish" && e.ok)));
  return last?.action === "dispatch.intent";
}

/** Why a start parked the ticket, in one paragraph for a person. */
function startParkText(reason, withheld) {
  return `${START_PARK[reason][withheld ? "withheld" : "sent"]} Nothing was changed back. Look at the ticket, then remove ${LABEL.needsInput} to let it go on.`;
}

/** The event ntfy-router pushes to the operator's phone, unthrottled (also sent by `px attention`). */
export const ATTENTION_TYPE = "bloodbank.lifecycle.attention.requested";
const PLANE_WEB = "https://plane.delo.sh";

/**
 * Krebs put `agent:failed` on a ticket, so automation has stopped working it: one event that says
 * which ticket, where in the flow, why, what was already tried and where the evidence is. The id is
 * stable per ticket version, so the same hold is never announced twice.
 */
export function parkAlert({ fleet, nats }, { scope, ticket, reason, phase, attempted, text, evidence, observedAt }) {
  const id = nats.deterministicUuid(`krebs:attention:${scope.boardId}:${ticket.id}:${ticket.updatedAt ?? ""}:${reason}`);
  return {
    type: ATTENTION_TYPE,
    kind: "event",
    data: {
      ticket_ref: ticket.key,
      board: ticket.key.replace(/-\d+$/u, ""),
      question: text.slice(0, 1000),
      asked_of: "operator",
      asked_by: "krebs",
      urgency: "normal", // tell, do not summon: nothing waits for an answer
      url: `${PLANE_WEB}/${scope.workspace}/browse/${ticket.key}/`,
      repo: scope.repo ?? null,
      phase,
      reason,
      attempted,
      evidence,
    },
    eventId: id,
    correlationId: fleet.ticketCorrelationId(scope.boardId, ticket.id),
    causationId: null,
    observedAt,
    source: KREBS_SOURCE,
    producer: "krebs",
    service: "krebs-tick",
    actor: { ...KREBS_ACTOR },
  };
}

export const COMMAND_TYPE = "bloodbank.agent.invocation.start";
export const INVOCATION_REASON = "ticket-delegation";
/** The operation fleetCommandId hashes in; the n8n Fleet node's delegation operation. */
export const DISPATCH_OPERATION = "delegateTicket";
export const KREBS_SOURCE = "urn:33god:service:krebs-tick";
export const KREBS_ACTOR = Object.freeze({ type: "service", agent_id: "krebs.tick" });
export const PROVIDER_EVENT_TYPE = "krebs.dispatch";
/** The n8n Fleet node's groomTicket operation (reason ticket-grooming), which the "Ticket Triage" lane sends. */
export const TRIAGE_OPERATION = "groomTicket";
export const TRIAGE_REASON = "ticket-grooming";
export const TRIAGE_PROVIDER_EVENT_TYPE = "krebs.catch_up.triage";
/** The completion marker the triage prompt asks for; the Fleet node's GROOMED_LABEL. */
export const TRIAGED_LABEL = LABEL.triaged;
/** Review turns (spec catch_up.review): the PM's verdict on a lifecycle:review ticket. */
export const REVIEW_OPERATION = "reviewTicket";
export const REVIEW_REASON = "ticket-review";
export const REVIEW_PROVIDER_EVENT_TYPE = "krebs.catch_up.review";
/** Attempt caps per episode (tick/turns.mjs): a review or triage turn with no outcome is asked again, then the ticket is parked. */
export { REVIEW_MAX_ATTEMPTS, REVIEW_RETRY_MS, TRIAGE_MAX_ATTEMPTS, TRIAGE_RETRY_MS } from "./turns.mjs";
/** A tick parks at most this many looping tickets (a Plane write each); the rest wait for the next tick. */
export const LOOP_PARK_TICK_CAP = 12;
/** Liveness checks per scope per tick when picking its board turn (triage or review). */
export const BOARD_TURN_PROBES = 3;

/** YYYY-MM-DD in `timeZone` (default: the host's zone): Plane's start_date. */
export function localDate(date, timeZone) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: timeZone || undefined,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

/**
 * The deterministic ids of one dispatch. A dispatch is a ticket at one version
 * (its updated_at just before the write), so a retry of the same dispatch gets
 * the same ids and a later re-dispatch of the same ticket (SENT BACK, then a
 * slot again) gets new ones.
 */
export function dispatchIds({ fleet, nats }, { boardId, ticketId, updatedAt, agentId }) {
  const dispatchId = nats.deterministicUuid(`krebs:dispatch:${boardId}:${ticketId}:${updatedAt ?? ""}`);
  const commandId = fleet.fleetCommandId(dispatchId, DISPATCH_OPERATION, agentId);
  return { dispatchId, commandId };
}

/** The publish options of a dispatch command, minus the NATS host. Same shape as the n8n Fleet node's. */
export function dispatchCommand({ fleet }, { scope, ticket, route, inProgressName, dispatchId, commandId, observedAt }) {
  const facts = fleet.ticketFactsFromEnvelope({
    data: {
      repo: scope.repo ?? "",
      board_id: scope.boardId,
      ticket_key: ticket.key,
      ticket_id: ticket.id,
      title: ticket.title,
      workspace: scope.workspace,
      phase: inProgressName,
      previous_phase: ticket.stateName ?? "Todo",
      provider_event_type: PROVIDER_EVENT_TYPE,
      labels: ticket.labels,
    },
  });
  return {
    type: COMMAND_TYPE,
    kind: "command",
    data: {
      target_agent_id: route.agentId,
      prompt: dispatchPrompt(fleet, facts, route.projectPath, scope.review, { agentId: route.agentId, role: scope.role }),
      context: {
        reason: INVOCATION_REASON,
        repo: facts.repo,
        ticket_key: facts.ticketKey,
        ticket_id: facts.ticketId,
        board_id: facts.boardId,
        workspace: facts.workspace,
        title: facts.title,
        phase: facts.phase,
        previous_phase: facts.previousPhase,
        provider_event_type: facts.providerEventType,
        dispatcher: "krebs-tick",
        dispatch_id: dispatchId,
        review_required: scope.review,
        lifecycle_spec: SPEC_VERSION,
      },
    },
    commandId,
    eventId: commandId,
    correlationId: fleet.ticketCorrelationId(scope.boardId, ticket.id),
    causationId: null,
    observedAt,
    source: KREBS_SOURCE,
    producer: "krebs",
    service: "krebs-tick",
    actor: { ...KREBS_ACTOR },
  };
}

/**
 * The deterministic ids of one catch-up triage: board + ticket id + updated_at +
 * "triage". One id is one ticket version, so a version is triaged once, unless its
 * sized run ended in failure: a failed run writes nothing, so the version never moves
 * on its own, and `retry` (the episode's attempt number) gives the next try its own id.
 */
export function triageIds({ fleet, nats }, { boardId, ticketId, updatedAt, agentId, retry = null }) {
  const triageId = nats.deterministicUuid(`krebs:triage:${boardId}:${ticketId}:${updatedAt ?? ""}:triage${retry ? `:${retry}` : ""}`);
  const commandId = fleet.fleetCommandId(triageId, TRIAGE_OPERATION, agentId);
  return { triageId, commandId };
}

/**
 * The publish options of a catch-up triage: the command the n8n "Ticket Triage"
 * lane (Fleet node, groomTicket) sends for a ticket that just entered Todo.
 * Same keys, same prompt (groomingPrompt), reason ticket-grooming. observedAt is
 * the ticket's updated_at, so a retry rebuilds a byte-identical command.
 */
export function triageCommand({ fleet }, { scope, ticket, route, todoName, commandId, observedAt }) {
  const facts = fleet.ticketFactsFromEnvelope({
    data: {
      repo: scope.repo ?? "",
      board_id: scope.boardId,
      ticket_key: ticket.key,
      ticket_id: ticket.id,
      title: ticket.title,
      workspace: scope.workspace,
      phase: todoName,
      provider_event_type: TRIAGE_PROVIDER_EVENT_TYPE,
      labels: ticket.labels,
    },
  });
  return {
    type: COMMAND_TYPE,
    kind: "command",
    data: {
      target_agent_id: route.agentId,
      prompt: fleet.groomingPrompt(facts, route.projectPath, TRIAGED_LABEL),
      context: {
        reason: TRIAGE_REASON,
        repo: facts.repo,
        ticket_key: facts.ticketKey,
        ticket_id: facts.ticketId,
        board_id: facts.boardId,
        workspace: facts.workspace,
        title: facts.title,
        phase: facts.phase,
        previous_phase: facts.previousPhase,
        provider_event_type: facts.providerEventType,
      },
    },
    commandId,
    eventId: commandId,
    correlationId: fleet.ticketCorrelationId(scope.boardId, ticket.id),
    causationId: null,
    observedAt,
    source: KREBS_SOURCE,
    producer: "krebs",
    service: "krebs-tick",
    actor: { ...KREBS_ACTOR },
  };
}

/**
 * The deterministic ids of one review turn: board + ticket + updated_at +
 * attempt. A verdict changes the ticket, so a new version is a new review; an
 * attempt that ended without one is retried under the next attempt number.
 */
export function reviewIds({ fleet, nats }, { boardId, ticketId, updatedAt, agentId, attempt = 1 }) {
  const reviewId = nats.deterministicUuid(`krebs:review:${boardId}:${ticketId}:${updatedAt ?? ""}:${attempt}`);
  const commandId = fleet.fleetCommandId(reviewId, REVIEW_OPERATION, agentId);
  return { reviewId, commandId };
}

/** The publish options of a review turn (reason ticket-review, krebs's reviewPrompt). */
export function reviewCommand({ fleet }, { scope, ticket, route, commandId, observedAt, attempt = 1 }) {
  const facts = fleet.ticketFactsFromEnvelope({
    data: {
      repo: scope.repo ?? "",
      board_id: scope.boardId,
      ticket_key: ticket.key,
      ticket_id: ticket.id,
      title: ticket.title,
      workspace: scope.workspace,
      phase: ticket.stateName ?? "In Progress",
      provider_event_type: REVIEW_PROVIDER_EVENT_TYPE,
      labels: ticket.labels,
    },
  });
  return {
    type: COMMAND_TYPE,
    kind: "command",
    data: {
      target_agent_id: route.agentId,
      prompt: reviewPrompt(facts, route.projectPath),
      context: {
        reason: REVIEW_REASON,
        repo: facts.repo,
        ticket_key: facts.ticketKey,
        ticket_id: facts.ticketId,
        board_id: facts.boardId,
        workspace: facts.workspace,
        title: facts.title,
        phase: facts.phase,
        provider_event_type: facts.providerEventType,
        dispatcher: "krebs-tick",
        review_attempt: attempt,
        lifecycle_spec: SPEC_VERSION,
      },
    },
    commandId,
    eventId: commandId,
    correlationId: fleet.ticketCorrelationId(scope.boardId, ticket.id),
    causationId: null,
    observedAt,
    source: KREBS_SOURCE,
    producer: "krebs",
    service: "krebs-tick",
    actor: { ...KREBS_ACTOR },
  };
}

function message(err) {
  return String(err?.message ?? err).split("\n")[0];
}

/** Tickets tried in place of ones whose start was refused, per scope per tick: each costs a few Plane reads. */
export const START_REFILL_CAP = 5;

/** A Plane write error whose outcome is known: the server refused it (4xx other than 429). */
function definitiveFailure(err) {
  return Number.isInteger(err?.status) && err.status >= 400 && err.status < 500 && err.status !== 429;
}

function ticketRef(t) {
  return { key: t.key, ticketId: t.id, title: t.title };
}

export async function runTick({
  registry,
  scopes,
  skipped = [],
  plane,
  fleet,
  nats,
  publish,
  journal,
  dryRun = false,
  now = () => new Date(),
  timeZone,
  pendingMaxAgeMs = PENDING_MAX_AGE_MS,
  triageMinAgeMs = TRIAGE_MIN_AGE_MS,
  triageScopeCap = TRIAGE_SCOPE_CAP,
  triageTickCap = TRIAGE_TICK_CAP,
  reviewMinAgeMs = REVIEW_MIN_AGE_MS,
  liveness: probeLiveness = null,
  orphanQuietMs = QUIET_MS,
  orphanReleaseScopeCap = ORPHAN_RELEASE_SCOPE_CAP,
  orphanReleaseTickCap = ORPHAN_RELEASE_TICK_CAP,
  orphanUnstickTickCap = ORPHAN_UNSTICK_TICK_CAP,
  inspect = null,
  // ADR 0002: probe({scope, sent}) -> {busy, turns, why} | {unknown, why}. A scope with a board turn queued or
  // running (triage or review, any ticket) is sent no new one. Null = no guard (tests, no Candystore).
  scopeBusy = null,
  // What started this run, for the journal's tick line: "schedule" (Candybar), "plane-edit", "turn-ended", ...
  trigger = "schedule",
  triggerDetail = null,
  boardFilter = null,
  // The sized triage launcher (triage-launch.mjs): launchTriage(spec) -> {unit}. When set, a catch-up
  // triage runs as a capped, sized one-shot (triage-runner.mjs) instead of a gateway turn. Null = the
  // Bloodbank publish, as before (tests, KREBS_TRIAGE_EXECUTOR=bloodbank).
  launchTriage = null,
  // Epic containers are triage candidates (their planning pass) when the sized executor runs them.
  // When unspecified, match the configured executor in dry-run/status; live ticks require a launcher.
  triageEpics = null,
  // The start decision (start/gate.mjs): asked before a dispatch is written, told what Plane did after. Null =
  // dispatch without one (tests, dry runs, KREBS_START_GATE=0, no authority store).
  startGate = null,
}) {
  const epics = triageEpics ?? (Boolean(launchTriage) || (dryRun && triageExecutor() === "sized-cli"));
  const started = now();
  const tickId = `tick:${started.toISOString()}`;
  const ts = () => now().toISOString();
  const record = (entry) => {
    if (!dryRun) journal.append({ ts: ts(), tick: tickId, ...entry });
  };
  /**
   * Tell the operator about a ticket Krebs just held. The label and the comment are the record; this is
   * the push. A failed publish is journaled and warned as failed, and never stops the tick.
   */
  const announcePark = async ({ scope, out, ticket, ...alert }) => {
    const base = { action: "attention.publish", agent_id: scope.agentId, board_id: scope.boardId, workspace: scope.workspace, key: ticket.key, ticket_id: ticket.id, reason: alert.reason };
    let eventId = null;
    try {
      const event = parkAlert({ fleet, nats }, { scope, ticket, ...alert, evidence: `krebs tick journal, ${tickId}`, observedAt: ts() });
      eventId = event.eventId;
      const res = await publish(event);
      record({ ...base, event_id: eventId, ok: true, subject: res?.subject ?? null });
    } catch (err) {
      out.warnings.push(`${ticket.key}: held, but the operator alert was not delivered: ${message(err)}`);
      record({ ...base, event_id: eventId, ok: false, error: message(err) });
    }
  };
  /**
   * Hold a ticket over its start: lifecycle:needs-input and a comment. Nothing is moved back. A ticket under
   * lifecycle:human, or already held, is left alone. `withheld`: no work order went out, so agent:working is
   * ours to take off. Returns whether the ticket is held now.
   */
  const parkStart = async ({ scope, out, snap, ticket, reason, why, operationId = null, withheld = false }) => {
    const entry = { ...ticketRef(ticket), kind: "start", reason, why };
    out.parks.push(entry);
    const [needsInputId, workingId] = [LABEL.needsInput, LABEL.working].map((name) => snap.labelIdOf.get(name));
    const base = { action: "start.park", agent_id: scope.agentId, board_id: scope.boardId, workspace: scope.workspace, key: ticket.key, ticket_id: ticket.id, reason, why, operation_id: operationId };
    let live;
    try {
      live = normalizeTicket(await plane.issue(ticket.id, scope.workspace, scope.boardId), snap.ctx);
      if (live.archived || !["todo", "started"].includes(live.lane) || heldBy(live.labels).length) {
        entry.result = "skipped";
        entry.why = `${why}; ${heldBy(live.labels).length ? "already held" : "no longer open"}`;
        return heldBy(live.labels).length > 0;
      }
      if (!needsInputId) throw new Error(`the board has no ${LABEL.needsInput} label`);
      await plane.editIssue(ticket.id, { addLabels: [needsInputId], removeLabels: withheld && workingId ? [workingId] : [] }, scope.workspace, scope.boardId);
      entry.result = "parked";
      record({ ...base, ok: true });
    } catch (err) {
      entry.result = "failed";
      entry.error = message(err);
      out.errors.push(`${ticket.key}: holding it over its start failed: ${entry.error}`);
      record({ ...base, ok: false, error: entry.error });
      return false;
    }
    const text = startParkText(reason, withheld);
    try {
      await plane.comment(ticket.id, `<p>${text}</p>`, scope.workspace, scope.boardId);
    } catch (err) {
      out.warnings.push(`${ticket.key}: held, but the comment failed: ${message(err)}`);
    }
    await announcePark({ scope, out, ticket: live, reason, phase: "start", attempted: withheld ? "start written, work order not sent" : "nothing", text });
    return true;
  };
  /** parkStart, then what the authority keeps about it. A hold that failed stays due there and is tried next tick. */
  const holdStart = async ({ park, ...args }) => {
    const ok = await parkStart({ ...args, reason: park.reason, why: park.why, operationId: park.operationId ?? null });
    const r = ok ? startGate.held(park) : null;
    if (r) record({ action: "start.receipt", agent_id: args.scope.agentId, board_id: args.scope.boardId, ticket_id: args.ticket.id, key: args.ticket.key, operation_id: park.operationId, provider_outcome: r.provider_outcome ?? "in_flight", why: park.why });
    return ok;
  };
  const swept = new Map(); // board -> what startGate.sweep found there, once per tick
  const journalEntries = journal.read();
  const pending = pendingPublishes(journalEntries);
  const triaged = triagedCommandIds(journalEntries);
  const sentByTicket = sentCommands(journalEntries);
  const refusedAt = new Map(journalEntries.filter((x) => x.action === "start.decision" && x.proceed === false).map((x) => [x.ticket_id, Date.parse(x.ts)]));
  const sizedOutages = triageOutageIds(journalEntries);
  const triageFailures = failedTriageEnds(journalEntries);
  const sizedEnds = endedTriageIds(journalEntries);
  // One Candystore verdict per ticket per tick: the orphan sweep and the board-turn pick may
  // both ask about the same ticket (a ticket released this tick becomes a triage candidate).
  const livenessSeen = new Map();
  const liveness = probeLiveness
    ? (req) => {
        if (!livenessSeen.has(req.ticketId)) livenessSeen.set(req.ticketId, probeLiveness(req));
        return livenessSeen.get(req.ticketId);
      }
    : null;
  /** Turns an operator stopped whose ticket was already held for it; the label coming off means "go on". */
  const parkedStops = new Set(journalEntries.filter((e) => e.action === "orphan.park" && e.ok && e.invocation_id).map((e) => e.invocation_id));
  const releasedBefore = releaseCounts(journalEntries, started.getTime() - ORPHAN_LOOP_WINDOW_MS);
  // Board turns Krebs sent per TICKET in the look-back window (not per version: the pickup chip rewrites the version every turn).
  const turnSends = boardTurnSends(journalEntries, started.getTime() - TURN_WINDOW_MS);
  // Triage sends of any age: a version already sent is judged by every sized run of its episode, however old.
  const allTriageSends = boardTurnSends(journalEntries).triage;
  // The kind of the last board turn each scope was sent: when a scope has both kinds waiting,
  // it alternates, so a review backlog never starves triage (the flow's gate) and a triage
  // stream never starves reviews.
  const lastBoardTurn = lastBoardTurns(journalEntries);
  const boardTurnsSent = sentBoardTurnsByAgent(journalEntries);
  let releasesThisTick = 0;
  let unsticksThisTick = 0;
  let wakesThisTick = 0;
  const wokenBefore = lastWakes(journalEntries, started.getTime() - HOLD_WAKE_WINDOW_MS);
  let parksThisTick = 0;
  const triagePlans = []; // board turns {kind, scope, snap, out, entry, ticket}: picked per scope, capped tick-wide after the loop
  const inspected = []; // per scope {scope, out, snap, tickets()}, handed to `inspect` (krebs status) when the plan is complete
  const failedSnapshots = new Map(); // keyed by report scope; no raw provider data is journaled
  const boards = new Map(); // snapshots for hold/dispatch, loaded in scope order
  const statesCache = new Map();
  const rankingBoards = new Map(); // prepass snapshots never feed hold/dispatch guards
  const rankingStatesCache = new Map();
  const relationCache = new Map();
  let rankingRelationReads = 0;
  let rankingIssueReads = 0;
  const rankingIssues = new Map();
  const relationsOf = (ws, board, id) => {
    const key = JSON.stringify([ws, board, id]);
    if (!relationCache.has(key)) {
      if (rankingRelationReads >= TRIAGE_RELATION_READ_CAP) throw new Error("triage relation read budget exhausted");
      rankingRelationReads++;
      relationCache.set(key, Promise.resolve().then(() => plane.relations(id, ws, board)));
    }
    return relationCache.get(key);
  };

  const statesFrom = async (cache, ws, board, collection = null) => {
    const key = `${ws}:${board}`;
    if (!cache.has(key)) cache.set(key, collection ? collection("states", ws, board) : plane.states(ws, board));
    return cache.get(key);
  };
  const statesOf = (ws, board) => statesFrom(statesCache, ws, board);
  // Pilot's collection methods populate a cross-process metadata cache. Keep
  // prepass metadata out of it as well as out of the tick's guard caches.
  const rankingCollection = (kind, ws, board) =>
    typeof plane.pages === "function" && typeof plane.boardUrl === "function" && typeof plane.request === "function"
      ? plane.pages(`${plane.boardUrl(ws, board)}/${kind}/`, (url) => plane.request("GET", url))
      : kind === "states" ? plane.states(ws, board) : plane.collection(kind, ws, board);
  const rankingStatesOf = (ws, board) => statesFrom(rankingStatesCache, ws, board, rankingCollection);

  const loadBoard = async (ws, board, identifier, snapshots = boards, stateReader = statesOf, summary = true, collection = (kind, ws, board) => plane.collection(kind, ws, board)) => {
    const key = `${ws}:${board}`;
    if (snapshots.has(key)) return snapshots.get(key);
    let snapshot;
    let firstFailure;
    const read = (operation, invoke) => Promise.resolve().then(invoke).catch(async (err) => {
      if (!firstFailure) {
        firstFailure = (async () => {
          const identity = summary && !dryRun ? await observeFailureActor(plane, err) : null;
          return { original: err, diagnostic: failureDiagnostic(operation, err), identity };
        })();
      }
      throw await firstFailure;
    });
    try {
      const [states, labels, issues] = await Promise.all([
        read("states", () => stateReader(ws, board)),
        read("labels", () => collection("labels", ws, board)),
        read("issues", () => plane.issues({ ws, board, summary })),
      ]);
      const lanes = laneModel(states);
      const labelNameOf = new Map();
      const labelIdOf = new Map();
      for (const l of labels ?? []) {
        const name = String(l.name ?? "").trim().toLowerCase();
        if (!name) continue;
        labelNameOf.set(l.id, name);
        if (!labelIdOf.has(name)) labelIdOf.set(name, l.id);
      }
      const ctx = { lanes, labelNameOf, identifier };
      const tickets = (issues ?? []).map((i) => normalizeTicket(i, ctx));
      snapshot = { ws, board, identifier, lanes, labelNameOf, labelIdOf, ctx, tickets, byId: new Map(tickets.map((t) => [t.id, t])) };
    } catch (err) {
      const wrapped = err && Object.hasOwn(err, "original") && Object.hasOwn(err, "diagnostic");
      snapshot = {
        error: `cannot read board ${identifier ?? board}: ${message(wrapped ? err.original : err)}`,
        diagnostic: wrapped ? err.diagnostic : failureDiagnostic("snapshot", err),
        identity: wrapped && err.identity ? err.identity : { status: "UNKNOWN", actor: null, failedRequestActor: "UNKNOWN" },
      };
    }
    snapshots.set(key, snapshot);
    return snapshot;
  };

  /** The state group of any issue, on this board or another; null when unreadable. */
  const groupOfIssue = async (ws, homeBoard, issueId, projectId, snapshots = boards, stateReader = statesOf, recent = true) => {
    const board = projectId || homeBoard;
    const cached = snapshots.get(`${ws}:${board}`);
    const known = cached?.byId?.get(issueId);
    if (known) return { group: cached.lanes.groupOf.get(known.stateId) ?? null, ref: known.key, state: known.stateName };
    try {
      // Guards preserve the pre-existing provider lookup; ranking bypasses its recent cache.
      const issue = await (recent ? (plane.issueRecent ?? plane.issue) : plane.issue).call(plane, issueId, ws, board);
      const stateId = typeof issue?.state === "object" && issue.state !== null ? issue.state.id : issue?.state;
      const states = await stateReader(ws, board);
      const state = (states ?? []).find((s) => s.id === stateId);
      return { group: state?.group ?? null, ref: issue?.sequence_id !== undefined ? `#${issue.sequence_id}` : issueId, state: state?.name ?? null };
    } catch {
      return { group: null, ref: issueId, state: null };
    }
  };

  const rankingGroupOfIssue = async (ws, homeBoard, issueId, projectId) => {
    const board = projectId || homeBoard;
    if (rankingBoards.get(`${ws}:${board}`)?.byId?.has(issueId)) return groupOfIssue(ws, homeBoard, issueId, projectId, rankingBoards, rankingStatesOf);
    const key = JSON.stringify([ws, board, issueId]);
    if (!rankingIssues.has(key)) {
      if (rankingIssueReads >= TRIAGE_BLOCKER_ISSUE_READ_CAP) throw new Error("triage blocker issue read budget exhausted");
      rankingIssueReads++;
      rankingIssues.set(key, groupOfIssue(ws, homeBoard, issueId, projectId, rankingBoards, rankingStatesOf, false));
    }
    return rankingIssues.get(key);
  };

  const report = {
    ok: true,
    dryRun,
    tickId,
    at: started.toISOString(),
    spec: SPEC_VERSION,
    trigger,
    scopes: [],
    skipped,
    errors: [],
  };

  // Allocate ranking slots to currently eligible candidates only. Round-robin the
  // scopes and rotate each stable queue every ten-minute epoch so an oversized
  // queue does not permanently monopolize the bounded classification window.
  const rankingQueues = [];
  for (const scope of scopes) {
    // Pilot caches summary listings globally; an uncached prepass must not prime
    // the guard's later summary read with an earlier board state.
    const snap = await loadBoard(scope.workspace, scope.boardId, scope.identifier, rankingBoards, rankingStatesOf, false, rankingCollection);
    if (snap.error) continue;
    const mine = snap.tickets.filter((t) => {
      const route = fleet.resolveFleetAgentForBoard(registry, scope.boardId, "", t.labels);
      return !t.archived && route.matchedBy === "board" && route.agentId === scope.agentId;
    });
    const candidates = triageCandidatesOf(mine, started.getTime(), triageMinAgeMs, { epics });
    if (candidates.length) rankingQueues.push(candidates.map((t) => JSON.stringify([scope.workspace, scope.boardId, t.id])));
  }
  const epoch = Math.floor(started.getTime() / 600000);
  const rankingOrder = [];
  if (rankingQueues.length) {
    const startScope = epoch % rankingQueues.length;
    const maxLength = Math.max(...rankingQueues.map((q) => q.length));
    for (let i = 0; i < maxLength; i++) {
      for (let j = 0; j < rankingQueues.length; j++) {
        const q = rankingQueues[(startScope + j) % rankingQueues.length];
        if (i < q.length) rankingOrder.push(q[(i + epoch) % q.length]);
      }
    }
  }
  const rankingAllowed = new Set(rankingOrder.slice(0, TRIAGE_RELATION_READ_CAP));

  for (const scope of scopes) {
    const out = {
      agentId: scope.agentId,
      identifier: scope.identifier,
      boardId: scope.boardId,
      workspace: scope.workspace,
      scopeLabels: scope.scopeLabels,
      scopeDefault: scope.scopeDefault,
      wip: scope.wip,
      mode: scope.mode ?? "develop",
      review: scope.review,
      tickets: 0,
      occupied: [],
      free: 0,
      overLimit: 0,
      republishes: [],
      repairs: [],
      orphans: [],
      wakes: [],
      holdsUnnamed: [],
      dispatches: [],
      blocked: [],
      triage: [],
      triageEpics: epics,
      triageCapped: [],
      triageSeen: [],
      triageHeld: [],
      parks: [],
      boardTurnBusy: null,
      reviews: [],
      reviewsCapped: [],
      reviewsSeen: [],
      waiting: [],
      excluded: [],
      warnings: [...(scope.warnings ?? [])],
      errors: [],
    };
    report.scopes.push(out);
    const ws = scope.workspace;
    const board = scope.boardId;

    const snap = await loadBoard(ws, board, scope.identifier);
    if (snap.error) {
      out.errors.push(snap.error);
      failedSnapshots.set(out, { failure: snap.diagnostic, identity: snap.identity });
      continue;
    }
    const ownerOf = (t) => {
      const route = fleet.resolveFleetAgentForBoard(registry, board, "", t.labels);
      return route.matchedBy === "board" ? route.agentId : null;
    };
    let mine = snap.tickets.filter((t) => !t.archived && ownerOf(t) === scope.agentId);
    out.tickets = mine.length;
    inspected.push({ scope, out, snap, tickets: () => mine });

    const parkedNow = new Map(); // ticket id -> is it held? The snapshot above is older than these holds.
    // 0. Starts an earlier tick could not settle, and starts nobody asked about (start/gate.mjs).
    if (startGate) {
      const first = !swept.has(`${ws}:${board}`);
      if (first) swept.set(`${ws}:${board}`, await startGate.sweep({ ws, board, lanes: snap.lanes, tickets: snap.tickets }));
      const found = swept.get(`${ws}:${board}`);
      if (first) out.warnings.push(...found.warnings);
      const own = (list) => list.map((x) => ({ x, ticket: mine.find((t) => t.id === x.ticketId) })).filter((y) => y.ticket);
      const at = (ticket) => ({ agent_id: scope.agentId, board_id: board, key: ticket.key, ticket_id: ticket.id });
      for (const { x, ticket } of own(found.settled)) record({ action: "start.receipt", ...at(ticket), operation_id: x.operationId, provider_outcome: x.provider_outcome, why: x.why });
      for (const { x, ticket } of own(found.native)) record({ action: "start.native", ...at(ticket), activity_id: x.activity_id, disposition: x.disposition });
      for (const { x, ticket } of own(found.parks)) {
        const held = await holdStart({ park: x, scope, out, snap, ticket, withheld: x.reason === "start_unproven" && neverSent(journalEntries, ticket.id) });
        parkedNow.set(ticket.id, held);
        if (held) mine = mine.map((t) => (t.id === ticket.id ? { ...t, labels: [...new Set([...t.labels, LABEL.needsInput])].sort() } : t));
      }
    }

    // 1. Owed publishes from earlier ticks (same command id, byte-identical command).
    for (const p of pending.filter((x) => x.agentId === scope.agentId && x.boardId === board)) {
      const entry = { key: p.key, ticketId: p.ticketId, dispatchId: p.dispatchId, commandId: p.commandId, since: p.since, attempts: p.attempts };
      const drop = (why) => {
        entry.result = dryRun ? "would drop" : "dropped";
        entry.why = why;
        record({ action: "dispatch.dropped", dispatch_id: p.dispatchId, command_id: p.commandId, agent_id: scope.agentId, board_id: board, ticket_id: p.ticketId, key: p.key, why });
      };
      const ticket = snap.byId.get(p.ticketId);
      const age = started.getTime() - Date.parse(p.since);
      if (Number.isFinite(age) && age > pendingMaxAgeMs) drop(`publish still owed after ${Math.round(age / 3600000)}h; giving up (ticket stays In Progress: look at it)`);
      else if (!ticket) drop("ticket is no longer on the board");
      else if (ticket.lane !== "started") drop(`ticket left In Progress (${ticket.stateName ?? ticket.lane})`);
      else if (ticket.labels.includes(LABEL.review)) drop("ticket already handed back (lifecycle:review)");
      else if (parkedNow.get(p.ticketId)) drop("ticket is held over its start");
      else if (parkedNow.has(p.ticketId)) entry.result = "waiting"; // it should be held, and holding it failed
      else if (heldBy(ticket.labels).length) drop(`ticket is held (${heldBy(ticket.labels).join(", ")}): a turn already ran on it`);
      else if (!p.writeKnown && !ticket.labels.includes(LABEL.working)) drop("the dispatch write is not on the ticket (no agent:working)");
      else if (!p.command) drop("journal intent carries no command");
      else if (dryRun) entry.result = "would republish";
      else {
        try {
          const res = await publish(p.command);
          entry.result = "republished";
          entry.subject = res?.subject ?? null;
          record({ action: "dispatch.publish", dispatch_id: p.dispatchId, command_id: p.commandId, agent_id: scope.agentId, board_id: board, ticket_id: p.ticketId, key: p.key, ok: true, republish: true, subject: res?.subject ?? null });
        } catch (err) {
          entry.result = "republish failed";
          entry.error = message(err);
          out.errors.push(`${p.key}: republish failed: ${entry.error}`);
          record({ action: "dispatch.publish", dispatch_id: p.dispatchId, command_id: p.commandId, agent_id: scope.agentId, board_id: board, ticket_id: p.ticketId, key: p.key, ok: false, republish: true, error: entry.error });
        }
      }
      out.republishes.push(entry);
    }

    // 2. Invariant repairs.
    for (let r of repairsFor(mine)) {
      const entry = { ...ticketRef(r.ticket), remove: r.remove, why: r.why };
      // A finished-hold removal is re-read live first (spec invariants 2.9.0): a ticket reopened,
      // or taken by the owner, since the snapshot keeps lifecycle:blocked / needs-input.
      if (r.holds.length && !dryRun) {
        try {
          const live = repairsFor([normalizeTicket(await plane.issue(r.ticket.id, ws, board), snap.ctx)])[0];
          if (!live) {
            entry.result = "skipped";
            entry.why = `${r.why}; live re-read: nothing to repair now`;
            out.repairs.push(entry);
            continue;
          }
          r = live;
          Object.assign(entry, { remove: r.remove, why: r.why });
        } catch (err) {
          entry.result = "skipped";
          entry.why = `${r.why}; live re-read failed: ${message(err)}`;
          out.repairs.push(entry);
          continue;
        }
      }
      const ids = r.remove.map((name) => snap.labelIdOf.get(name)).filter(Boolean);
      if (dryRun) entry.result = "planned";
      else {
        try {
          await plane.editIssue(r.ticket.id, { removeLabels: ids }, ws, board);
          entry.result = "repaired";
          record({ action: "repair", agent_id: scope.agentId, board_id: board, key: r.ticket.key, ticket_id: r.ticket.id, removed: r.remove, why: r.why, ok: true });
        } catch (err) {
          entry.result = "failed";
          entry.error = message(err);
          out.errors.push(`${r.ticket.key}: repair failed: ${entry.error}`);
          record({ action: "repair", agent_id: scope.agentId, board_id: board, key: r.ticket.key, ticket_id: r.ticket.id, removed: r.remove, why: r.why, ok: false, error: entry.error });
        }
      }
      out.repairs.push(entry);
    }

    // 2b. Orphans (spec orphans): a ticket whose agent turn is over but still
    // looks worked on. Candystore says whether a turn is live; unknown means
    // hands off. Released tickets go back to Todo, which frees their slot below.
    {
      const nowMs = started.getTime();
      const found = mine.map((t) => ({ t, kind: orphanKind(t, nowMs, orphanQuietMs) })).filter((x) => x.kind);
      if (found.length && !liveness) {
        out.warnings.push(`${found.length} possible orphan(s) not checked: no liveness probe (Candystore) configured`);
      } else if (found.length) {
        const todoId = snap.lanes.todoStateIds[0] ?? null;
        const todoName = todoId ? snap.lanes.nameOf.get(todoId) : null;
        const workingId = snap.labelIdOf.get(LABEL.working);
        const failedId = snap.labelIdOf.get(LABEL.failed);
        const verdicts = await mapLimit(found, LIVENESS_CONCURRENCY, ({ t }) =>
          liveness({ boardId: board, ticketId: t.id, key: t.key, sent: sentByTicket.get(t.id) ?? [] }),
        );
        let releasedInScope = 0;
        const replace = (ticket, patch) => {
          const next = { ...ticket, ...patch };
          mine = mine.map((x) => (x.id === ticket.id ? next : x));
          return next;
        };
        for (const [i, { t, kind }] of found.entries()) {
          const v = verdicts[i];
          const entry = { ...ticketRef(t), kind, why: v.why };
          out.orphans.push(entry);
          if (v.unknown) {
            entry.result = "unknown";
            out.warnings.push(`${t.key}: ${v.why}; left alone`);
            continue;
          }
          if (v.live) {
            entry.result = "live";
            continue;
          }
          const hasWorking = t.labels.includes(LABEL.working);
          const record2 = (action, ok, extra = {}) =>
            record({ action, agent_id: scope.agentId, board_id: board, key: t.key, ticket_id: t.id, why: v.why, ok, ...extra });

          if (kind === "stale-working") {
            if (unsticksThisTick >= orphanUnstickTickCap) {
              entry.result = "capped";
              continue;
            }
            unsticksThisTick++;
            entry.action = `-${LABEL.working}`;
            if (dryRun) entry.result = "planned";
            else {
              try {
                await plane.editIssue(t.id, { removeLabels: [workingId].filter(Boolean) }, ws, board);
                entry.result = "unstuck";
                record2("orphan.unstick", true);
              } catch (err) {
                entry.result = "failed";
                entry.error = message(err);
                out.errors.push(`${t.key}: removing stale ${LABEL.working} failed: ${entry.error}`);
                record2("orphan.unstick", false, { error: entry.error });
                continue;
              }
            }
            replace(t, { labels: t.labels.filter((l) => l !== LABEL.working) });
            continue;
          }

          // kind === "release"
          // An operator stopped its newest turn: hold it in Todo for their answer, once per stopped turn.
          // Releasing it would send the same work again and undo the stop.
          if (v.cancelled && !parkedStops.has(v.cancelled.invocationId)) {
            const needsInputId = snap.labelIdOf.get(LABEL.needsInput);
            entry.action = `${todoId ? `-> ${todoName} ` : ""}+${LABEL.needsInput}${hasWorking ? ` -${LABEL.working}` : ""}`;
            if (!needsInputId) {
              entry.result = "skipped";
              out.warnings.push(`${t.key}: an operator stopped its turn, but the board has no ${LABEL.needsInput} label to hold it with`);
              continue;
            }
            if (dryRun) entry.result = "planned";
            else {
              const stop = { invocation_id: v.cancelled.invocationId, ...(v.cancelled.by ? { stopped_by: v.cancelled.by } : {}) };
              try {
                await plane.editIssue(t.id, { addLabels: [needsInputId], removeLabels: hasWorking && workingId ? [workingId] : [], ...(todoId ? { fields: { state: todoId } } : {}) }, ws, board);
                entry.result = "parked";
                record2("orphan.park", true, { ...stop, ...(todoId ? { to: todoName } : {}) });
              } catch (err) {
                entry.result = "failed";
                entry.error = message(err);
                out.errors.push(`${t.key}: holding an operator-stopped ticket failed: ${entry.error}`);
                record2("orphan.park", false, { ...stop, error: entry.error });
                continue;
              }
              try {
                await plane.comment(t.id, stopComment(v.cancelled), ws, board);
              } catch (err) {
                out.warnings.push(`${t.key}: held, but the comment failed: ${message(err)}`);
              }
            }
            replace(t, { ...(todoId ? { lane: "todo", stateId: todoId, stateName: todoName } : {}), labels: [...t.labels.filter((l) => l !== LABEL.working), LABEL.needsInput].sort() });
            continue;
          }
          // The latest ended turn failed because the model provider could not serve it: an outage, not an
          // agent failure. Release as usual (caps apply) but never count it, and never hold with agent:failed.
          const outage = v.providerUnavailable === true;
          entry.outage = outage || undefined;
          const priorReleases = outage ? 0 : (releasedBefore.get(t.id) ?? 0);
          if (priorReleases >= ORPHAN_RELEASE_LIMIT) {
            entry.action = `+${LABEL.failed}${hasWorking ? ` -${LABEL.working}` : ""}`;
            if (!failedId) {
              entry.result = "skipped";
              out.warnings.push(`${t.key}: would hold with ${LABEL.failed} but the board has no such label`);
              continue;
            }
            if (dryRun) entry.result = "planned";
            else {
              try {
                await plane.editIssue(t.id, { addLabels: [failedId], removeLabels: hasWorking && workingId ? [workingId] : [] }, ws, board);
                record2("orphan.fail", true, { releases: priorReleases });
                entry.result = "held";
              } catch (err) {
                entry.result = "failed";
                entry.error = message(err);
                out.errors.push(`${t.key}: holding a looping orphan failed: ${entry.error}`);
                record2("orphan.fail", false, { error: entry.error });
                continue;
              }
              try {
                await plane.comment(t.id, failComment(v.why, priorReleases), ws, board);
              } catch (err) {
                out.warnings.push(`${t.key}: held, but the comment failed: ${message(err)}`);
              }
              await announcePark({
                scope,
                out,
                ticket: t,
                reason: "turns_without_handback",
                phase: t.stateName ?? "In Progress",
                attempted: `released to Todo ${priorReleases} times in 7 days`,
                text:
                  `Agent turns keep ending on this ticket without a handback (latest: ${v.why}). Krebs put it back in line ` +
                  `${priorReleases} times and has now stopped. The rest of the board keeps moving. Look at the last turn, ` +
                  `fix what stops it, then remove agent:failed.`,
              });
            }
            replace(t, { labels: [...t.labels.filter((l) => l !== LABEL.working), LABEL.failed].sort() });
            continue;
          }
          if (!todoId) {
            entry.result = "skipped";
            out.warnings.push(`${t.key}: cannot release, the board has no Todo lane`);
            continue;
          }
          if (releasedInScope >= orphanReleaseScopeCap || releasesThisTick >= orphanReleaseTickCap) {
            entry.result = "capped";
            continue;
          }
          releasedInScope++;
          releasesThisTick++;
          entry.action = `-> ${todoName}${hasWorking ? ` -${LABEL.working}` : ""}`;
          if (dryRun) entry.result = "planned";
          else {
            // Re-read live: a turn may have handed back or held it since the listing.
            let fresh;
            try {
              fresh = normalizeTicket(await plane.issue(t.id, ws, board), snap.ctx);
            } catch (err) {
              entry.result = "skipped";
              entry.why = `live re-read failed: ${message(err)}`;
              out.errors.push(`${t.key}: orphan ${entry.why}`);
              continue;
            }
            if (orphanKind(fresh, nowMs, orphanQuietMs) !== "release") {
              entry.result = "skipped";
              entry.why = "changed since the listing";
              continue;
            }
            try {
              await plane.editIssue(t.id, { removeLabels: hasWorking && workingId ? [workingId] : [], fields: { state: todoId } }, ws, board);
              entry.result = "released";
              record2("orphan.release", true, { to: todoName, ...(outage ? { cause: PROVIDER_UNAVAILABLE_CAUSE } : {}) });
            } catch (err) {
              entry.result = "failed";
              entry.error = message(err);
              out.errors.push(`${t.key}: releasing an orphan failed: ${entry.error}`);
              record2("orphan.release", false, { error: entry.error });
              continue;
            }
            try {
              await plane.comment(t.id, outage ? outageReleaseComment() : releaseComment(v.why), ws, board);
            } catch (err) {
              out.warnings.push(`${t.key}: released, but the comment failed: ${message(err)}`);
            }
          }
          replace(t, { lane: "todo", stateId: todoId, stateName: todoName, labels: t.labels.filter((l) => l !== LABEL.working) });
        }
      }
    }

    // 2c. Stale holds (spec holds.wake). lifecycle:blocked is cleared "by whoever clears the blocker", but
    // the agent that closes a blocker never sees who it blocked, so nobody did: on 2026-11-29, 17 open tickets
    // on 9 boards were still held after every blocked_by ticket was Done (POOL-65 for 12 days). A ticket whose
    // only hold is lifecycle:blocked and whose blockers are all finished gets the label removed, once, with a
    // comment, and re-enters the flow. A hold that names no blocker is reported, and after 3 quiet days lapses the
    // same way (43 such holds on 2026-11-29: nothing could ever lift them).
    {
      const nowMs = started.getTime();
      const blockedId = snap.labelIdOf.get(LABEL.blocked);
      const held = blockedHoldsOf(mine, nowMs, orphanQuietMs);
      for (const t of holdWindow(held, nowMs, HOLD_CHECK_SCOPE_CAP)) {
        let rel;
        try {
          rel = await plane.relations(t.id, ws, board);
        } catch (err) {
          out.warnings.push(`${t.key}: blocked, relations unreadable (${message(err)}); left alone`);
          continue;
        }
        const refs = (rel?.blocked_by ?? [])
          .map((raw) => ({ issueId: typeof raw === "string" ? raw : raw?.issue_id ?? raw?.id, projectId: typeof raw === "string" ? null : raw?.project_id ?? null }))
          .filter((r) => r.issueId);
        let entry, comment;
        if (!refs.length) {
          // Nothing named to check. Quiet past the expiry, the hold lapses: a turn reads it again, and either
          // names the blocker, asks with needs-input, or carries on.
          const quietFor = nowMs - Date.parse(t.updatedAt ?? "");
          out.holdsUnnamed.push({ ...ticketRef(t) });
          if (!(quietFor > HOLD_UNNAMED_EXPIRE_MS)) continue;
          entry = { ...ticketRef(t), blockers: [], unnamed: true };
          comment = expireComment(quietFor);
        } else {
          const states = [];
          for (const r of refs) states.push(await groupOfIssue(ws, board, r.issueId, r.projectId));
          if (!states.every((b) => b.group === "completed" || b.group === "cancelled")) continue;
          entry = { ...ticketRef(t), blockers: states.map((b) => `${b.ref} ${b.state ?? b.group}`) };
          comment = wakeComment(states);
        }
        out.wakes.push(entry);
        // A repeat is a hold Krebs already lifted coming back with nothing new: unnamed again, or the same finished
        // blockers again. A lapse answered with a relation, or a new blocker that has since closed, is woken.
        const prior = wokenBefore.get(t.id);
        const woke = prior && (entry.unnamed || (!prior.unnamed && entry.blockers.every((b) => prior.blockers.includes(b)))) ? prior.ts : null;
        if (woke) {
          entry.result = "re-blocked";
          out.warnings.push(
            entry.unnamed
              ? `${t.key}: blocked again on nothing named after Krebs lifted the hold ${woke.slice(0, 10)}; name what it waits on`
              : `${t.key}: blocked again on finished blockers (${entry.blockers.join(", ")}) after Krebs woke it ${woke.slice(0, 10)}; name what it waits on`,
          );
          continue;
        }
        if (!blockedId) {
          entry.result = "skipped";
          out.warnings.push(`${t.key}: would wake, but the board has no ${LABEL.blocked} label`);
          continue;
        }
        if (wakesThisTick >= HOLD_WAKE_TICK_CAP) {
          entry.result = "capped";
          continue;
        }
        wakesThisTick++;
        if (dryRun) {
          entry.result = "planned";
          continue;
        }
        const record2 = (ok, extra = {}) =>
          record({ action: "hold.wake", agent_id: scope.agentId, board_id: board, key: t.key, ticket_id: t.id, blockers: entry.blockers, ...(entry.unnamed ? { reason: "unnamed" } : {}), ok, ...extra });
        try {
          await plane.editIssue(t.id, { removeLabels: [blockedId] }, ws, board);
          entry.result = "woken";
          record2(true);
        } catch (err) {
          entry.result = "failed";
          entry.error = message(err);
          out.errors.push(`${t.key}: waking a ${entry.unnamed ? "lapsed" : "finished"} hold failed: ${entry.error}`);
          record2(false, { error: entry.error });
          continue;
        }
        try {
          await plane.comment(t.id, comment, ws, board);
        } catch (err) {
          out.warnings.push(`${t.key}: woken, but the comment failed: ${message(err)}`);
        }
        // Its updated_at is now, so this tick neither releases nor dispatches it; the next one does.
        mine = mine.map((x) => (x.id === t.id ? { ...x, labels: x.labels.filter((l) => l !== LABEL.blocked), updatedAt: started.toISOString() } : x));
      }
    }

    // 3. Slots.
    const slots = slotsOf(scope.wip, mine);
    out.occupied = slots.occupied.map((t) => t.key);
    out.free = slots.free;
    out.overLimit = slots.overLimit;

    // 3b. Catch-up triage candidates (published after every scope has ticked).
    {
      const nowMs = started.getTime();
      const candidates = triageCandidatesOf(mine, nowMs, triageMinAgeMs, { epics });
      for (const t of candidates) {
        try {
          if (!rankingAllowed.has(JSON.stringify([ws, board, t.id]))) throw new Error("triage relation read budget exhausted");
          const rel = await relationsOf(ws, board, t.id);
          if (!Array.isArray(rel?.blocked_by)) throw new Error("missing blocked_by");
          let uncertain = false;
          let open = false;
          for (const raw of rel.blocked_by) {
            const id = typeof raw === "string" ? raw : raw?.issue_id ?? raw?.id;
            const project = typeof raw === "string" ? null : raw?.project_id ?? null;
            if (!id) { uncertain = true; continue; }
            const b = await rankingGroupOfIssue(ws, board, id, project);
            if (b.group === null) uncertain = true;
            else if (b.group !== "completed" && b.group !== "cancelled") open = true;
          }
          t.triageBlocker = open ? true : uncertain ? null : false;
          if (uncertain) out.warnings.push(`${t.key}: blocker state unreadable; triage order uncertain`);
        } catch (err) {
          t.triageBlocker = null;
          out.warnings.push(`${t.key}: relations unreadable (${message(err)}); triage order uncertain`);
        }
      }
      candidates.sort(compareTriage);
      const fresh = [];
      const toPark = []; // {kind, t, attempts, lastAt, stop?}: the episode has used every attempt, or its last failure would only repeat
      for (const t of candidates) {
        const version = { boardId: board, ticketId: t.id, updatedAt: t.updatedAt, agentId: scope.agentId };
        const ids = triageIds({ fleet, nats }, version);
        // A version already sent is done with, unless its latest send was a sized run that failed, or that died
        // without ever recording an end: then the episode rules below decide (wait, try again, or park where a
        // person sees it). A failure an earlier send left behind says nothing about the latest one.
        const seen = triaged.has(ids.commandId);
        const everySend = allTriageSends.get(t.id) ?? [];
        const last = everySend.at(-1) ?? null;
        const lastFailure = triageFailures.get(t.id) ?? null;
        const failure = last && lastFailure?.commandId === last.commandId ? lastFailure : null;
        const open = last?.sized === true && !sizedEnds.has(last.commandId);
        const running = open && nowMs - Date.parse(last.at) < MAX_OPEN_TRIAGE_MS;
        if (seen && (running || !(failure || open))) {
          out.triageSeen.push(t.key);
          continue;
        }
        // A gateway turn counts only inside the look-back window: past it, Candystore no longer says whether it
        // was a provider outage, which is no attempt. A sized run's outage stays in the journal.
        const recent = turnSends.triage.get(t.id) ?? [];
        const sends = seen ? everySend.filter((s) => s.sized || recent.some((r) => r.commandId === s.commandId)) : recent;
        const v = await judgeBoardTurn({ plane, ws, board, ticket: t, stage: "triage", sends, nowMs, outageIds: await outageIdsOf(t, board, sends), failure: seen ? failure : null });
        if (v.action === "send") {
          // A retry's ids must be new: the attempt count restarts with each episode, the ids do not.
          let retry = seen ? Math.max(2, v.attempt) : null;
          while (retry && triaged.has(triageIds({ fleet, nats }, { ...version, retry }).commandId)) retry += 1;
          fresh.push({ t, ...(retry ? { ...triageIds({ fleet, nats }, { ...version, retry }), retry } : ids) });
        } else if (v.action === "park") {
          toPark.push({ kind: "triage", t, attempts: v.attempts, lastAt: v.lastAt, stop: v.stop });
          out.triageSeen.push(t.key);
          out.triageHeld.push({ key: t.key, why: v.stop ? `triage failed and a retry cannot fix it: ${v.stop.error ?? v.stop.code} (${v.stop.code})` : `${v.attempts} triage turns ended without lifecycle:triaged` });
        } else {
          out.triageSeen.push(t.key);
          out.triageHeld.push({ key: t.key, why: v.why });
          if (v.action === "unreadable") out.warnings.push(`${t.key}: triage not sent, ${v.why}; left alone`);
        }
      }
      // Review turns: an episode (since the handback) gets REVIEW_MAX_ATTEMPTS sends, REVIEW_RETRY_MS apart, then it is parked.
      for (const t of reviewCandidatesOf(mine, nowMs, reviewMinAgeMs)) {
        const sends = turnSends.review.get(t.id) ?? [];
        const v = await judgeBoardTurn({ plane, ws, board, ticket: t, stage: "review", sends, nowMs, outageIds: await outageIdsOf(t, board, sends) });
        if (v.action === "send") {
          fresh.push({ t, kind: "review", attempt: v.attempt, ...reviewIds({ fleet, nats }, { boardId: board, ticketId: t.id, updatedAt: t.updatedAt, agentId: scope.agentId, attempt: v.attempt }) });
        } else if (v.action === "park") {
          toPark.push({ kind: "review", t, attempts: v.attempts, lastAt: v.lastAt });
          out.reviewsSeen.push({ key: t.key, why: `${v.attempts} review turns ended without a verdict` });
        } else if (v.action === "wait") {
          out.reviewsSeen.push({ key: t.key, why: v.why });
        } else {
          out.reviewsSeen.push({ key: t.key, why: v.why });
          out.warnings.push(`${t.key}: review not sent, ${v.why}; left alone`);
        }
      }
      for (const p of toPark) await parkLoop({ scope, snap, out, ...p });
      // One board turn per scope per tick (a desk serializes its board turns), oldest ticket first.
      // Liveness is asked HERE, before a candidate takes the scope's turn (ADR 0001): a ticket
      // with a turn already queued or running (an n8n triage, the implementer still at it) is
      // skipped and the next oldest gets the turn. At most BOARD_TURN_PROBES probes per scope;
      // Candystore unknown stops the scope's board turns for this tick.
      const prefer = lastBoardTurn.get(`${scope.agentId}|${board}`) === "triage" ? "review" : "triage";
      const rank = (x) => ((x.kind ?? "triage") === prefer ? 0 : 1);
      fresh.sort((a, b) => rank(a) - rank(b) || ((a.kind ?? "triage") === "review" ? compareAge(a.t, b.t) : compareTriage(a.t, b.t)));
      let chosen = 0;
      let probes = 0;
      let blind = null;
      // Scope-busy guard (ADR 0002): the desk serializes board turns on its lease, so while ANY board
      // turn (any ticket) is queued or running for this scope, none is sent. Asked only when there is a
      // candidate. Candystore unknown stops the scope's board turns, like the per-ticket probe below.
      let busyWhy = null;
      if (scopeBusy && fresh.length) {
        const v = await scopeBusy({ scope, sent: boardTurnsSent.get(scope.agentId) ?? [] });
        if (v.unknown) {
          blind = v.why;
          out.warnings.push(`board turns not sent: ${v.why}`);
        } else if (v.busy) {
          busyWhy = `scope busy: ${v.why}`;
          out.boardTurnBusy = { why: v.why, turns: v.turns.map((x) => ({ invocationId: x.id, reason: x.reason, key: x.key, state: x.state, since: new Date(x.since).toISOString() })) };
        }
      }
      for (const { t, commandId, kind = "triage", attempt, retry = null } of fresh) {
        const entry = { ...ticketRef(t), updatedAt: t.updatedAt, agentId: scope.agentId, commandId, ...(kind === "review" ? { attempt } : {}) };
        const list = kind === "review" ? out.reviews : out.triage;
        const capped = kind === "review" ? out.reviewsCapped : out.triageCapped;
        if (busyWhy) {
          list.push({ ...entry, result: "skipped", why: busyWhy });
          continue;
        }
        if (chosen >= triageScopeCap) {
          capped.push({ ...ticketRef(t), updatedAt: t.updatedAt, why: `scope cap (${triageScopeCap} board turn per scope per tick)` });
          continue;
        }
        if (!liveness && blind) {
          list.push({ ...entry, result: "skipped", why: blind });
          continue;
        }
        if (liveness) {
          if (blind) {
            list.push({ ...entry, result: "skipped", why: blind });
            continue;
          }
          if (probes >= BOARD_TURN_PROBES) {
            capped.push({ ...ticketRef(t), updatedAt: t.updatedAt, why: `probe cap (${BOARD_TURN_PROBES} liveness checks per scope per tick)` });
            continue;
          }
          probes++;
          const v = await liveness({ boardId: board, ticketId: t.id, key: t.key, sent: sentByTicket.get(t.id) ?? [] });
          if (v.unknown) {
            blind = v.why;
            out.warnings.push(`${t.key}: ${kind} not sent, ${v.why}`);
            list.push({ ...entry, result: "skipped", why: v.why });
            continue;
          }
          if (v.live) {
            // busyUntil: the ticket's 30-minute agent-activity window ends then (rules 3, 4); `krebs watch`
            // re-arms the board for it, since no event marks that moment.
            list.push({ ...entry, result: "skipped", why: `turn live: ${v.why}`, ...(Number.isFinite(v.busyUntil) ? { busyUntil: new Date(v.busyUntil).toISOString() } : {}) });
            continue;
          }
        }
        chosen++;
        list.push(entry);
        triagePlans.push({ kind, attempt, retry, scope, snap, out, entry, ticket: t });
      }
    }

    // 4. Candidates.
    const { candidates, excluded } = candidatesOf(mine);
    out.excluded = excluded.map((e) => ({ key: e.ticket.key, why: e.why }));
    const workingId = snap.labelIdOf.get(LABEL.working);
    const blockers = [
      ...snap.lanes.problems,
      ...(workingId ? [] : [`board has no ${LABEL.working} label`]),
    ];
    if (blockers.length && slots.free > 0 && candidates.length) {
      out.errors.push(`cannot dispatch on ${scope.identifier ?? board}: ${blockers.join("; ")}`);
      out.waiting = candidates.map((t) => t.key);
      continue;
    }
    if (blockers.length) out.warnings.push(...blockers);

    const blockerOf = async (t) => {
      let rel;
      try {
        rel = await plane.relations(t.id, ws, board);
      } catch (err) {
        return `relations unreadable (${message(err)}); not dispatching blind`;
      }
      for (const raw of rel?.blocked_by ?? []) {
        const issueId = typeof raw === "string" ? raw : raw?.issue_id ?? raw?.id;
        const projectId = typeof raw === "string" ? null : raw?.project_id ?? null;
        if (!issueId) continue;
        const b = await groupOfIssue(ws, board, issueId, projectId);
        if (b.group === null) return `blocked by ${b.ref} (its state is unreadable)`;
        if (b.group !== "completed" && b.group !== "cancelled") return `blocked by ${b.ref} (${b.state ?? b.group})`;
      }
      return null;
    };
    let { picked, blocked, waiting } = await pickDispatches(candidates, slots.free, blockerOf);
    out.blocked = blocked.map((b) => ({ key: b.ticket.key, why: b.why }));
    out.waiting = waiting.map((t) => t.key);
    // A ticket whose start is refused gives its slot to the next one waiting, so it cannot hold the queue up.
    let refills = startGate ? START_REFILL_CAP : 0;
    // The ones refused longest ago, or never, go first: the same few refusals cannot use up every tick's tries.
    const refill = async () => {
      if (refills-- <= 0) return;
      const next = await pickDispatches([...waiting].sort((a, b) => (refusedAt.get(a.id) ?? 0) - (refusedAt.get(b.id) ?? 0)), 1, blockerOf);
      picked.push(...next.picked);
      const taken = new Set([...next.picked, ...next.blocked.map((b) => b.ticket)].map((t) => t.id));
      waiting = waiting.filter((t) => !taken.has(t.id));
      out.blocked.push(...next.blocked.map((b) => ({ key: b.ticket.key, why: b.why })));
      out.waiting = waiting.map((t) => t.key);
    };

    // 5. Dispatch.
    for (const candidate of picked) {
      const entry = { ...ticketRef(candidate) };
      out.dispatches.push(entry);
      let ticket = candidate;
      if (!dryRun) {
        try {
          ticket = normalizeTicket(await plane.issue(candidate.id, ws, board), snap.ctx);
        } catch (err) {
          entry.result = "skipped";
          entry.why = `live re-read failed: ${message(err)}`;
          out.errors.push(`${candidate.key}: ${entry.why}`);
          continue;
        }
        const why = dispatchGuard(ticket) ?? (ownerOf(ticket) === scope.agentId ? null : "moved to another scope");
        if (why) {
          entry.result = "skipped";
          entry.why = `changed since the listing: ${why}`;
          continue;
        }
      }
      const route = fleet.resolveFleetAgentForBoard(registry, board, scope.repo ?? "", ticket.labels);
      if (!route.eligible || route.agentId !== scope.agentId) {
        entry.result = "skipped";
        entry.why = `route refused: ${route.agentId || "(none)"} ${route.why}`;
        out.errors.push(`${ticket.key}: ${entry.why}`);
        continue;
      }
      const { dispatchId, commandId } = dispatchIds({ fleet, nats }, { boardId: board, ticketId: ticket.id, updatedAt: ticket.updatedAt, agentId: route.agentId });
      const observedAt = ts();
      const command = dispatchCommand({ fleet }, { scope, ticket, route, inProgressName: snap.lanes.inProgress.name, dispatchId, commandId, observedAt });
      const fields = { state: snap.lanes.inProgress.id };
      if (!ticket.startDate) fields.start_date = localDate(now(), timeZone);
      Object.assign(entry, { dispatchId, commandId, agentId: route.agentId, write: { state: snap.lanes.inProgress.name, addLabels: [LABEL.working], ...(fields.start_date ? { start_date: fields.start_date } : {}) } });
      if (dryRun) {
        entry.result = "planned";
        continue;
      }

      const ids = { agent_id: route.agentId, board_id: board, ticket_id: ticket.id, key: ticket.key };
      let started = null;
      if (startGate) {
        const d = await startGate.decide({
          ws, board, identifier: scope.identifier, ticket, agentId: route.agentId, dispatchId, commandId,
          toState: snap.lanes.inProgress,
          labelName: (id) => snap.labelNameOf.get(id) ?? id,
          stateName: (id) => snap.lanes.nameOf.get(id) ?? String(id),
        });
        record({ action: "start.decision", dispatch_id: dispatchId, ...ids, decision: d.decision ?? "none", proceed: d.proceed, ...(d.operationId ? { operation_id: d.operationId, policy_rev: d.policyRev } : {}), ...(d.reasons ? { reasons: d.reasons } : {}), ...(d.advisories?.length ? { advisories: d.advisories } : {}), ...(d.undecided ?? d.why ? { why: d.undecided ?? d.why } : {}) });
        entry.start = d.decision ?? "none";
        if (d.undecided) out.warnings.push(`${ticket.key}: started without a start decision: ${d.undecided}`);
        if (!d.proceed) {
          entry.result = "skipped";
          entry.why = d.why;
          await refill();
          continue;
        }
        started = d.started ?? null;
      }
      /** What Plane did with the write, for the start's receipt. */
      const settleStart = async (patch) => {
        if (!started) return null;
        const r = await startGate.settle(started, patch);
        record({ action: "start.receipt", ...ids, operation_id: started.operationId, provider_outcome: r.provider_outcome ?? "in_flight", why: r.why ?? r.reason ?? null, ...(r.interleaved ? { other_fields: r.interleaved } : {}) });
        return r;
      };

      record({ action: "dispatch.intent", dispatch_id: dispatchId, command_id: commandId, agent_id: route.agentId, board_id: board, workspace: ws, ticket_id: ticket.id, key: ticket.key, command });
      try {
        await plane.editIssue(ticket.id, { addLabels: [workingId], fields }, ws, board);
        record({ action: "dispatch.write", dispatch_id: dispatchId, command_id: commandId, agent_id: route.agentId, board_id: board, ticket_id: ticket.id, key: ticket.key, ok: true });
      } catch (err) {
        entry.result = "write failed";
        entry.error = message(err);
        out.errors.push(`${ticket.key}: dispatch write failed: ${entry.error}`);
        // A refusal is final; any other failure may have applied, so the next
        // tick checks the ticket live and publishes if the write is there.
        record({ action: "dispatch.write", dispatch_id: dispatchId, command_id: commandId, agent_id: route.agentId, board_id: board, ticket_id: ticket.id, key: ticket.key, ok: false, definitive: definitiveFailure(err), error: entry.error });
        await settleStart(definitiveFailure(err) ? "refused" : "unknown");
        continue;
      }
      const receipt = await settleStart("applied");
      if (receipt?.interleaved) {
        // Never sent, even when holding the ticket fails: the next tick holds it then.
        entry.result = "withheld";
        entry.why = "someone else edited the ticket during its start";
        record({ action: "dispatch.dropped", dispatch_id: dispatchId, command_id: commandId, ...ids, why: entry.why });
        await holdStart({ park: { reason: "start_unproven", why: `also edited: ${receipt.interleaved.join(", ")}`, operationId: started.operationId, receipt: receipt.receipt }, scope, out, snap, ticket, withheld: true });
        continue;
      }
      // The decision reaches the bus before the work order does: a turn is only billed to a start already on record.
      if (started) await startGate.flushed();
      try {
        const res = await publish(command);
        entry.result = "dispatched";
        entry.subject = res?.subject ?? null;
        record({ action: "dispatch.publish", dispatch_id: dispatchId, command_id: commandId, agent_id: route.agentId, board_id: board, ticket_id: ticket.id, key: ticket.key, ok: true, subject: res?.subject ?? null });
      } catch (err) {
        entry.result = "publish failed";
        entry.error = message(err);
        out.errors.push(`${ticket.key}: written but publish failed (republished next tick): ${entry.error}`);
        record({ action: "dispatch.publish", dispatch_id: dispatchId, command_id: commandId, agent_id: route.agentId, board_id: board, ticket_id: ticket.id, key: ticket.key, ok: false, error: entry.error });
      }
    }
  }

  /**
   * Command ids of this ticket's board turns that ended with error_code provider_unavailable (a model-provider
   * outage): they are no attempt toward the cap. Read only for a ticket that has prior sends, through the same
   * cached liveness probe; an unknown probe counts every send, as before.
   */
  async function outageIdsOf(t, board, sends) {
    if (!sends.length) return new Set();
    // A sized triage that ended on a provider outage says so in the journal (it has no gateway end event).
    const fromJournal = [...sizedOutages].filter((id) => sends.some((s) => s.commandId === id));
    if (!liveness) return new Set(fromJournal);
    const v = await liveness({ boardId: board, ticketId: t.id, key: t.key, sent: sentByTicket.get(t.id) ?? [] });
    return new Set([...(v?.outageIds ?? []), ...fromJournal]);
  }

  /**
   * A ticket whose episode has used every board-turn attempt: agent:failed plus one comment, so the
   * loop stops and a person can see why. Re-reads the ticket live and applies the same guard the send
   * would, and asks Candystore that no turn is live; anything uncertain leaves the ticket for the next tick.
   */
  async function parkLoop({ scope, snap, out, kind, t, attempts, lastAt, stop = null }) {
    const ws = scope.workspace;
    const board = scope.boardId;
    const entry = { ...ticketRef(t), kind, attempts };
    out.parks.push(entry);
    const failedId = snap.labelIdOf.get(LABEL.failed);
    if (!failedId) {
      entry.result = "skipped";
      out.warnings.push(`${t.key}: would park with ${LABEL.failed} but the board has no such label`);
      return;
    }
    if (parksThisTick >= LOOP_PARK_TICK_CAP) {
      entry.result = "capped";
      return;
    }
    const record2 = (ok, extra = {}) =>
      record({ action: "loop.park", stage: kind, agent_id: scope.agentId, board_id: board, workspace: ws, key: t.key, ticket_id: t.id, attempts, ok, ...(stop ? { error_code: stop.code } : {}), ...extra });
    if (dryRun) {
      entry.action = `+${LABEL.failed}`;
      entry.result = "planned";
      return;
    }
    let live;
    try {
      live = normalizeTicket(await plane.issue(t.id, ws, board), snap.ctx);
    } catch (err) {
      entry.result = "skipped";
      entry.why = `live re-read failed: ${message(err)}`;
      out.errors.push(`${t.key}: parking ${entry.why}`);
      return;
    }
    const nowMs = started.getTime();
    const why = (kind === "review" ? reviewGuard(live, nowMs, reviewMinAgeMs) : triageGuard(live, nowMs, triageMinAgeMs, { epics })) ?? (live.updatedAt !== t.updatedAt ? "changed since the listing (new version; next tick)" : null);
    if (why) {
      entry.result = "skipped";
      entry.why = `changed since the listing: ${why}`;
      return;
    }
    if (liveness) {
      const v = await liveness({ boardId: board, ticketId: t.id, key: t.key, sent: sentByTicket.get(t.id) ?? [] });
      if (v.unknown || v.live) {
        entry.result = "skipped";
        entry.why = v.unknown ? v.why : `turn live: ${v.why}`;
        return;
      }
    }
    parksThisTick++;
    entry.action = `+${LABEL.failed}`;
    try {
      await plane.editIssue(t.id, { addLabels: [failedId] }, ws, board);
      record2(true);
      entry.result = "parked";
    } catch (err) {
      entry.result = "failed";
      entry.error = message(err);
      out.errors.push(`${t.key}: parking a looping ${kind} failed: ${entry.error}`);
      record2(false, { error: entry.error });
      return;
    }
    try {
      await plane.comment(t.id, parkComment(kind, attempts, lastAt, stop), ws, board);
    } catch (err) {
      out.warnings.push(`${t.key}: parked, but the comment failed: ${message(err)}`);
    }
    await announcePark({
      scope,
      out,
      ticket: t,
      reason: `${kind}_turns_used_up`,
      phase: kind,
      attempted: `${attempts} ${kind} turns sent`,
      text:
        `${attempts} ${kind} turns were sent for this ticket and none finished it${stop ? ` (${stop.code})` : ""}. Krebs has ` +
        `stopped asking. The rest of the board keeps moving. Look at the last turn, then remove agent:failed for a fresh start.`,
    });
  }

  /** One review turn: live re-read, guard, liveness, then the publish. */
  async function publishReview({ scope, snap, out, entry, ticket: listed, attempt }) {
    const ws = scope.workspace;
    const board = scope.boardId;
    let ticket = listed;
    if (!dryRun) {
      try {
        ticket = normalizeTicket(await plane.issue(listed.id, ws, board), snap.ctx);
      } catch (err) {
        entry.result = "skipped";
        entry.why = `live re-read failed: ${message(err)}`;
        out.errors.push(`${entry.key}: review ${entry.why}`);
        return;
      }
      const owner = fleet.resolveFleetAgentForBoard(registry, board, "", ticket.labels);
      const why = reviewGuard(ticket, started.getTime(), reviewMinAgeMs) ?? (owner.matchedBy === "board" && owner.agentId === scope.agentId ? null : "moved to another scope");
      if (why) {
        entry.result = "skipped";
        entry.why = `changed since the listing: ${why}`;
        return;
      }
      if (ticket.updatedAt !== listed.updatedAt) {
        entry.result = "skipped";
        entry.why = "changed since the listing (new version; next tick)";
        return;
      }
    }
    // Liveness was asked when the scope picked this ticket for its board turn (step 3b).
    const route = fleet.resolveFleetAgentForBoard(registry, board, scope.repo ?? "", ticket.labels);
    if (!route.eligible || route.agentId !== scope.agentId) {
      entry.result = "skipped";
      entry.why = `route refused: ${route.agentId || "(none)"} ${route.why}`;
      out.errors.push(`${ticket.key}: review ${entry.why}`);
      return;
    }
    if (dryRun) {
      entry.result = "planned";
      return;
    }
    const { reviewId, commandId } = reviewIds({ fleet, nats }, { boardId: board, ticketId: ticket.id, updatedAt: ticket.updatedAt, agentId: route.agentId, attempt });
    Object.assign(entry, { reviewId, commandId });
    const command = reviewCommand({ fleet }, { scope, ticket, route, commandId, attempt, observedAt: new Date(ticket.updatedAt).toISOString() });
    const base = { command_id: commandId, review_id: reviewId, agent_id: route.agentId, board_id: board, workspace: ws, ticket_id: ticket.id, key: ticket.key, ticket_updated_at: ticket.updatedAt, attempt, prompt_sha256: promptSha(command.data.prompt) };
    try {
      const res = await publish(command);
      entry.result = "published";
      entry.subject = res?.subject ?? null;
      record({ action: "review.publish", ...base, ok: true, subject: res?.subject ?? null });
    } catch (err) {
      entry.result = "publish failed";
      entry.error = message(err);
      out.errors.push(`${ticket.key}: review publish failed (retried next tick, same command id): ${entry.error}`);
      record({ action: "review.publish", ...base, ok: false, error: entry.error });
    }
  }

  // Board turns (catch-up triage, review): tick-wide cap (oldest first across scopes), then one publish each.
  // Triage first (it gates dispatch; a review backlog from the 11-14 migration is weeks old and
  // would otherwise win every oldest-first sort), then reviews; oldest first within each.
  const kindRank = (plan) => (plan.kind === "review" ? 1 : 0);
  triagePlans.sort((a, b) => kindRank(a) - kindRank(b) || (a.kind === "review" ? compareAge(a.ticket, b.ticket) : compareTriage(a.ticket, b.ticket)) || (a.scope.agentId < b.scope.agentId ? -1 : 1));
  for (const [i, plan] of triagePlans.entries()) {
    const { scope, snap, out, entry } = plan;
    if (plan.kind === "review") {
      if (i >= triageTickCap) {
        out.reviews.splice(out.reviews.indexOf(entry), 1);
        out.reviewsCapped.push({ key: entry.key, ticketId: entry.ticketId, title: entry.title, updatedAt: entry.updatedAt, why: `tick cap (${triageTickCap} per tick)` });
        continue;
      }
      await publishReview(plan);
      continue;
    }
    if (i >= triageTickCap) {
      out.triage.splice(out.triage.indexOf(entry), 1);
      out.triageCapped.push({ key: entry.key, ticketId: entry.ticketId, title: entry.title, updatedAt: entry.updatedAt, why: `tick cap (${triageTickCap} per tick)` });
      continue;
    }
    const ws = scope.workspace;
    const board = scope.boardId;
    let ticket = plan.ticket;
    if (!dryRun) {
      try {
        ticket = normalizeTicket(await plane.issue(ticket.id, ws, board), snap.ctx);
      } catch (err) {
        entry.result = "skipped";
        entry.why = `live re-read failed: ${message(err)}`;
        out.errors.push(`${entry.key}: triage ${entry.why}`);
        continue;
      }
      const owner = fleet.resolveFleetAgentForBoard(registry, board, "", ticket.labels);
      const why = triageGuard(ticket, started.getTime(), triageMinAgeMs, { epics }) ?? (owner.matchedBy === "board" && owner.agentId === scope.agentId ? null : "moved to another scope");
      if (why) {
        entry.result = "skipped";
        entry.why = `changed since the listing: ${why}`;
        continue;
      }
    }
    const route = fleet.resolveFleetAgentForBoard(registry, board, scope.repo ?? "", ticket.labels);
    if (!route.eligible || route.agentId !== scope.agentId) {
      entry.result = "skipped";
      entry.why = `route refused: ${route.agentId || "(none)"} ${route.why}`;
      out.errors.push(`${ticket.key}: triage ${entry.why}`);
      continue;
    }
    // Only the version whose run failed is retried under its own id; one edited since is simply new.
    const retry = ticket.updatedAt === plan.ticket.updatedAt ? plan.retry : null;
    const { triageId, commandId } = triageIds({ fleet, nats }, { boardId: board, ticketId: ticket.id, updatedAt: ticket.updatedAt, agentId: route.agentId, retry });
    Object.assign(entry, { updatedAt: ticket.updatedAt, triageId, commandId });
    if (triaged.has(commandId)) {
      entry.result = "skipped";
      entry.why = "this ticket version was already triaged";
      continue;
    }
    if (dryRun) {
      entry.result = "planned";
      continue;
    }
    if (launchTriage && route.projectPath) {
      // Sized triage (the triage skill hub): the runner sizes the ticket, runs its size's capped one-shot and
      // applies the proposal; it journals triage.end with the same command id when it finishes.
      try {
        const res = await launchTriage({ commandId, triageId, agentId: route.agentId, profile: route.profileName || route.agentId, boardId: board, workspace: ws, ticketId: ticket.id, key: ticket.key, projectPath: route.projectPath, journalPath: journal.path ?? null });
        entry.result = "published";
        entry.executor = "sized-cli";
        entry.unit = res?.unit ?? null;
        triaged.add(commandId);
        record({ action: "triage.publish", executor: "sized-cli", command_id: commandId, triage_id: triageId, agent_id: route.agentId, board_id: board, workspace: ws, ticket_id: ticket.id, key: ticket.key, ticket_updated_at: ticket.updatedAt, ok: true, unit: res?.unit ?? null });
      } catch (err) {
        entry.result = "publish failed";
        entry.error = message(err);
        out.errors.push(`${ticket.key}: sized triage launch failed (retried next tick, same command id): ${entry.error}`);
        record({ action: "triage.publish", executor: "sized-cli", command_id: commandId, triage_id: triageId, agent_id: route.agentId, board_id: board, workspace: ws, ticket_id: ticket.id, key: ticket.key, ticket_updated_at: ticket.updatedAt, ok: false, error: entry.error });
      }
      continue;
    }
    const command = triageCommand({ fleet }, { scope, ticket, route, todoName: ticket.stateName ?? "Todo", commandId, observedAt: new Date(ticket.updatedAt).toISOString() });
    try {
      const res = await publish(command);
      entry.result = "published";
      entry.subject = res?.subject ?? null;
      triaged.add(commandId);
      record({ action: "triage.publish", command_id: commandId, triage_id: triageId, agent_id: route.agentId, board_id: board, workspace: ws, ticket_id: ticket.id, key: ticket.key, ticket_updated_at: ticket.updatedAt, ok: true, subject: res?.subject ?? null });
    } catch (err) {
      entry.result = "publish failed";
      entry.error = message(err);
      out.errors.push(`${ticket.key}: triage publish failed (retried next tick, same command id): ${entry.error}`);
      record({ action: "triage.publish", command_id: commandId, triage_id: triageId, agent_id: route.agentId, board_id: board, workspace: ws, ticket_id: ticket.id, key: ticket.key, ticket_updated_at: ticket.updatedAt, ok: false, error: entry.error });
    }
  }

  if (startGate) await startGate.flushed();
  report.ok = report.errors.length === 0 && report.scopes.every((s) => s.errors.length === 0);
  // The finished plan, for read-only callers (`krebs status`). It changes nothing in the report.
  if (inspect) inspect(inspected.map((i) => ({ scope: i.scope, out: i.out, snap: i.snap, tickets: i.tickets(), triageEpics: epics })));
  const count = (pick, ...results) => report.scopes.reduce((n, s) => n + pick(s).filter((x) => results.includes(x.result)).length, 0);
  record({
    action: "tick",
    ok: report.ok,
    trigger,
    ...(triggerDetail ? { trigger_detail: triggerDetail } : {}),
    ...(boardFilter ? { board: boardFilter } : {}),
    scopes: report.scopes.length,
    dispatched: count((s) => s.dispatches, "dispatched"),
    repaired: count((s) => s.repairs, "repaired"),
    republished: count((s) => s.republishes, "republished"),
    released: count((s) => s.orphans, "released"),
    held: count((s) => s.orphans, "held") + count((s) => s.parks, "parked"),
    paused: count((s) => s.orphans, "parked"),
    woken: count((s) => s.wakes, "woken"),
    triaged: count((s) => s.triage, "published"),
    reviews: count((s) => s.reviews, "published"),
    busy: report.scopes.filter((s) => s.boardTurnBusy).length,
    errors: report.scopes.reduce((n, s) => n + s.errors.length, 0),
  });
  // Receipt retention cannot change lifecycle outcomes.
  if (!dryRun && !report.ok) {
    try {
      for (const out of report.scopes) {
        if (!out.errors.length) continue;
        record({
          action: "tick.scope_error", trigger,
          board_id: out.boardId, board: out.identifier, agent_id: out.agentId,
          error_count: out.errors.length,
          failure: failedSnapshots.get(out)?.failure ?? { operation: "scope", status: null, code: null, error: "unknown_error" },
          identity: failedSnapshots.get(out)?.identity ?? { status: "UNKNOWN", actor: null, failedRequestActor: "UNKNOWN" },
        });
      }
    } catch {
      // Observation and retention are not permission gates.
    }
  }
  return report;
}
