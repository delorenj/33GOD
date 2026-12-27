// How many board turns (triage, review) one ticket gets per stretch in a stage, and what
// happens at the cap. Pure policy plus one activity-log read; run.mjs does the writes.
//
// The rule (spec catch_up.review / catch_up.triage, "attempts"): Krebs sends a ticket at
// most MAX board turns of a kind per EPISODE (tick/episode.mjs: since the handback, or
// since the ticket entered Todo, or since a person last cleared a hold), at least RETRY
// apart. A ticket whose episode has used them all is parked: agent:failed plus one
// comment, and no further turn until a person removes the label (which starts a new
// episode). Before 2026-11-20 the count was keyed on the ticket version, which the
// turn's own pickup chip rewrites, so the cap could never trip.

import { readEpisode } from "./episode.mjs";

/** A review turn that ended without a verdict is asked again after this long, up to this many times per episode. */
export const REVIEW_RETRY_MS = 3 * 60 * 60 * 1000;
export const REVIEW_MAX_ATTEMPTS = 3;
/** A triage turn that ended without lifecycle:triaged or a hold label: shorter gap (it gates dispatch), same cap. */
export const TRIAGE_RETRY_MS = 30 * 60 * 1000;
export const TRIAGE_MAX_ATTEMPTS = 3;

export const STAGES = Object.freeze({
  review: { max: REVIEW_MAX_ATTEMPTS, retryMs: REVIEW_RETRY_MS, noun: "review turn", ends: "a verdict (close, release or attention)" },
  triage: { max: TRIAGE_MAX_ATTEMPTS, retryMs: TRIAGE_RETRY_MS, noun: "triage turn", ends: "lifecycle:triaged or a hold label" },
});

/**
 * What to do with one board-turn candidate.
 *   sends   this ticket's published turns of the kind, oldest first ([{at}]): those in the look-back window, and
 *           the sized triages of any age when the version was already sent, so a slow retry still meets the cap.
 * Returns one of
 *   {action: "send", attempt, outages?} the next command ordinal in the episode (outages: turns not counted)
 *   {action: "wait", why, sent}                inside the retry gap
 *   {action: "park", attempts, lastAt, stop?}  the episode has used every attempt, or (stop) its last
 *                                              turn failed in a way another turn would only repeat
 *   {action: "unreadable", why}                the activity log could not be read: do nothing
 * A ticket with no prior send never reads the log (the first turn of a healthy ticket costs nothing extra).
 *
 * `outageIds` are command ids whose turn ended with error_code provider_unavailable (the model provider
 * could not serve it: an infrastructure outage, 2026-12-03/04). Such a turn is no attempt: it never counts
 * toward the cap, so an outage cannot park a ticket with agent:failed. It still spaces the retry (the
 * gap runs from the latest send of any outcome), so a long outage is not hammered every tick.
 *
 * `failure` is the ticket's latest sized triage failure (journal.failedTriageEnds). One marked not
 * retryable parks the ticket at once, but only when it ended this episode's latest send: after a
 * person clears agent:failed, a new episode starts and the ticket is tried again. The caller passes
 * it only for the ticket version that failed: one edited since may have been fixed, and gets its turn.
 */
export async function judgeBoardTurn({ plane, ws, board, ticket, stage, sends, nowMs, outageIds = new Set(), failure = null }) {
  const rule = STAGES[stage];
  let sent = sends;
  if (sends.length) {
    const ep = await readEpisode(plane, { ticket, stage, ws, board });
    if (!ep.ok) return { action: "unreadable", why: ep.why };
    sent = sends.filter((s) => Date.parse(s.at) >= ep.startMs);
  }
  const counted = sent.filter((s) => !outageIds.has(s.commandId));
  const outages = sent.length - counted.length;
  const last = counted[counted.length - 1];
  const lastAny = sent[sent.length - 1];
  const lastMs = lastAny ? Date.parse(lastAny.at ?? "") : NaN;
  if (failure?.retryable === false && lastAny && lastAny.commandId === failure.commandId) {
    return { action: "park", attempts: counted.length, lastAt: lastAny.at ?? null, stop: { code: failure.code, error: failure.error } };
  }
  if (counted.length >= rule.max) return { action: "park", attempts: counted.length, lastAt: last?.at ?? null };
  if (Number.isFinite(lastMs) && nowMs - lastMs < rule.retryMs) {
    return { action: "wait", why: `${rule.noun} sent ${Math.round((nowMs - lastMs) / 60000)} min ago${outages ? " (the model provider was unavailable)" : ""}`, sent: counted.length, ...(outages ? { outages } : {}) };
  }
  // `attempt` numbers the command (ids must stay unique, an outage turn included); the cap sees only the counted sends.
  return { action: "send", attempt: sent.length + 1, ...(outages ? { outages } : {}) };
}

const escapeHtml = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** The one comment a parked ticket gets (plain words: the reader is Jarad, not the PM). */
export function parkComment(stage, attempts, lastAtIso, stop = null) {
  const rule = STAGES[stage];
  if (stop) {
    return (
      `<p>Krebs could not triage this ticket${lastAtIso ? ` (${lastAtIso.slice(0, 16).replace("T", " ")}Z)` : ""}: ${escapeHtml(stop.error || "no detail recorded")} ` +
      `(<code>${escapeHtml(stop.code)}</code>). Trying again would fail the same way, so it stopped after this attempt and added <code>agent:failed</code>. ` +
      `Fix that cause, then remove <code>agent:failed</code>: Krebs triages the ticket again when you do.</p>`
    );
  }
  const what =
    stage === "review"
      ? "asked the project manager to review this handed-back ticket"
      : "asked the project manager to triage this ticket";
  const when = lastAtIso ? ` (the last one at ${lastAtIso.slice(0, 16).replace("T", " ")}Z)` : "";
  return (
    `<p>Krebs ${what} ${attempts} times${when}, and none of those turns ended with ${rule.ends}. ` +
    `It has stopped asking and added <code>agent:failed</code> so this does not repeat. ` +
    `Look at the project manager's last turn on this ticket, fix what stops it, then remove <code>agent:failed</code>: ` +
    `Krebs starts a fresh count of ${rule.max} when you do.</p>`
  );
}
