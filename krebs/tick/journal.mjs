// The tick journal: one JSON line per action, append-only.
//
// Default path: $XDG_STATE_HOME/krebs/tick-journal.jsonl (~/.local/state/...),
// KREBS_STATE_DIR relocates the directory, --journal names the file.
//
// A dispatch is journaled in up to three lines sharing one dispatch_id:
//   dispatch.intent   before the Plane write; carries the full command (the
//                     publish options minus the NATS host), so a republish is
//                     byte-identical (the gateway journals command_id plus a
//                     digest of the whole envelope and rejects a same-id
//                     command whose digest differs);
//   dispatch.write    the one Plane write: ok true/false;
//   dispatch.publish  the bus publish: ok true/false. Repeated on republish.
// and closed early by dispatch.dropped when a pending publish is abandoned.
//
// A dispatch is pending (republished on the next tick, same command id) when
// its write succeeded and no publish has, or when only its intent is on record
// (the process died between the write and journaling it); the tick then checks
// the ticket live before republishing.

import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export const PENDING_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export function stateDir(env = process.env) {
  if (env.KREBS_STATE_DIR) return env.KREBS_STATE_DIR;
  return join(env.XDG_STATE_HOME || join(homedir(), ".local", "state"), "krebs");
}

export function defaultJournalPath(env = process.env) {
  return join(stateDir(env), "tick-journal.jsonl");
}

/** What a command's prompt is known by where the journal does not keep its words. */
export const promptSha = (text) => createHash("sha256").update(String(text).trim()).digest("hex");

export class Journal {
  constructor(path) {
    this.path = path;
  }

  /** Every parseable line; a torn or foreign line is skipped, never fatal. */
  read() {
    if (!existsSync(this.path)) return [];
    const out = [];
    for (const line of readFileSync(this.path, "utf8").split("\n")) {
      if (!line.trim()) continue;
      try {
        const entry = JSON.parse(line);
        if (entry && typeof entry === "object") out.push(entry);
      } catch {
        // a torn last line from a crash: ignore
      }
    }
    return out;
  }

  append(entry) {
    mkdirSync(dirname(this.path), { recursive: true });
    appendFileSync(this.path, `${JSON.stringify(entry)}\n`, "utf8");
  }
}

/** A journal that records in memory only (dry runs never touch the file). */
export class MemoryJournal {
  constructor(entries = []) {
    this.entries = [...entries];
  }

  read() {
    return [...this.entries];
  }

  append(entry) {
    this.entries.push(entry);
  }
}

/**
 * Dispatches whose publish is still owed, oldest first.
 * Each: {dispatchId, commandId, agentId, boardId, workspace, ticketId, key,
 *        command, since, writeKnown, attempts}
 */
export function pendingPublishes(entries) {
  const byId = new Map();
  for (const e of entries) {
    if (!e?.dispatch_id || typeof e.action !== "string" || !e.action.startsWith("dispatch.")) continue;
    let d = byId.get(e.dispatch_id);
    if (!d) {
      d = { dispatchId: e.dispatch_id, intent: null, write: null, published: false, dropped: false, attempts: 0 };
      byId.set(e.dispatch_id, d);
    }
    // A new intent under the same dispatch id (the ticket is dispatched again at
    // the same version, e.g. after its owed publish was dropped) starts over.
    if (e.action === "dispatch.intent") Object.assign(d, { intent: e, write: null, published: false, dropped: false, attempts: 0 });
    else if (e.action === "dispatch.write") d.write = e;
    else if (e.action === "dispatch.publish") {
      d.attempts++;
      if (e.ok) d.published = true;
    } else if (e.action === "dispatch.dropped") d.dropped = true;
  }
  const out = [];
  for (const d of byId.values()) {
    if (!d.intent || d.published || d.dropped) continue;
    // A refused write dispatched nothing. A write that failed without a verdict
    // (timeout, 5xx, a delta Plane did not echo) may have applied: keep it
    // pending, unverified, so the next tick checks the ticket live.
    if (d.write && !d.write.ok && d.write.definitive !== false) continue;
    out.push({
      dispatchId: d.dispatchId,
      commandId: d.intent.command_id,
      agentId: d.intent.agent_id,
      boardId: d.intent.board_id,
      workspace: d.intent.workspace,
      ticketId: d.intent.ticket_id,
      key: d.intent.key,
      command: d.intent.command,
      since: d.intent.ts,
      writeKnown: Boolean(d.write?.ok),
      attempts: d.attempts,
    });
  }
  out.sort((a, b) => String(a.since).localeCompare(String(b.since)));
  return out;
}

/**
 * The start commands krebs itself sent, per ticket id: [{commandId, at, kind}],
 * kind "dispatch", "triage" or "review". The gateway publishes invocation.started only
 * when a turn gets a slot (measured waits up to 55 min), so a command krebs
 * sent with no end on record yet is queued or running: liveness counts it.
 */
export function sentCommands(entries) {
  const ended = endedTriageIds(entries);
  const intents = new Map(); // dispatch_id -> intent
  const out = new Map();
  const add = (ticketId, cmd) => {
    if (!ticketId || !cmd.commandId) return;
    const list = out.get(ticketId) ?? [];
    list.push(cmd);
    out.set(ticketId, list);
  };
  for (const e of entries) {
    if (e?.action === "dispatch.intent" && e.dispatch_id) intents.set(e.dispatch_id, e);
    else if (e?.action === "dispatch.publish" && e.ok === true) {
      const intent = intents.get(e.dispatch_id);
      add(intent?.ticket_id, { commandId: e.command_id, at: e.ts, kind: "dispatch" });
    } else if (e?.action === "triage.publish" && e.ok === true) {
      if (ended.has(e.command_id)) continue;
      add(e.ticket_id, { commandId: e.command_id, at: e.ts, kind: "triage" });
    } else if (e?.action === "review.publish" && e.ok === true) {
      add(e.ticket_id, { commandId: e.command_id, at: e.ts, kind: "review" });
    }
  }
  return out;
}

/**
 * ticket id -> the latest successful hold.wake at or after sinceMs: {ts, unnamed, blockers}. The wake loop guard
 * reads it: a lapse (reason unnamed) followed by a newly named blocker is not a repeat.
 */
export function lastWakes(entries, sinceMs) {
  const out = new Map();
  for (const e of entries) {
    if (e?.action !== "hold.wake" || e.ok !== true || !e.ticket_id) continue;
    const t = Date.parse(e.ts ?? "");
    if (!Number.isFinite(t) || t < sinceMs) continue;
    out.set(e.ticket_id, { ts: e.ts, unnamed: e.reason === "unnamed", blockers: Array.isArray(e.blockers) ? e.blockers : [] });
  }
  return out;
}

/** The journal `cause` of an orphan release that followed a model-provider outage (never counted toward the loop guard). */
export const PROVIDER_UNAVAILABLE_CAUSE = "provider_unavailable";

/** A cleared orphan hold restarts the loop count at most this many times per window; past it the old releases count again. */
export const ORPHAN_RESET_LIMIT = 1;

/**
 * Successful orphan releases per ticket id since `sinceMs` (the loop guard's count). A release whose
 * journal entry carries cause "provider_unavailable" is not counted. After an
 * `orphan.fail` hold is cleared (by anyone: PMs and agents clear it as often as people do), the
 * releases before that hold stop counting, so the ticket gets a fresh episode instead of being
 * re-held on the next tick (MOBI-54, 2026-12-04: cleared at 18:29 after a diagnosis, re-held at
 * 19:00 on releases from days before). Only ORPHAN_RESET_LIMIT holds per window reset the count;
 * a ticket that loops again after that keeps every release, so a hold cleared over and over
 * without a fix stays bounded. A hold with no release since the last reset (the old re-hold on
 * stale releases) neither resets nor uses up a reset.
 */
export function releaseCounts(entries, sinceMs) {
  const events = new Map(); // ticket -> [{t, fail}] inside the window
  for (const e of entries) {
    const fail = e?.action === "orphan.fail";
    if ((!fail && e?.action !== "orphan.release") || e.ok !== true || !e.ticket_id) continue;
    // A release caused by a model-provider outage is infrastructure, not an agent failure: never a strike.
    if (!fail && e.cause === PROVIDER_UNAVAILABLE_CAUSE) continue;
    const t = Date.parse(e.ts ?? "");
    if (!Number.isFinite(t) || t < sinceMs) continue;
    if (!events.has(e.ticket_id)) events.set(e.ticket_id, []);
    events.get(e.ticket_id).push({ t, fail });
  }
  const counts = new Map();
  for (const [id, list] of events) {
    list.sort((a, b) => a.t - b.t || Number(a.fail) - Number(b.fail)); // a release at the same ms as a hold came first
    let released = 0, resets = 0;
    for (const ev of list) {
      if (!ev.fail) released++;
      else if (released > 0 && resets < ORPHAN_RESET_LIMIT) { released = 0; resets++; }
    }
    if (released > 0) counts.set(id, released);
  }
  return counts;
}

/**
 * Command ids of catch-up triages already published (action triage.publish,
 * ok true). A triage command id is derived from board + ticket + updated_at, so
 * one id is one ticket version: a version in this set is not triaged again, unless its
 * sized run failed (failedTriageEnds): that retry gets an id of its own (run.mjs triageIds).
 */
export function triagedCommandIds(entries) {
  const ids = new Set();
  for (const e of entries) {
    if (e?.action === "triage.publish" && e.ok === true && e.command_id) ids.add(e.command_id);
  }
  return ids;
}

/**
 * Review turns already published per ticket version ("<ticket id>|<updated_at>"):
 * [{attempt, at, commandId}], oldest first. Kept for the command-id bookkeeping and
 * old callers; it is NOT the attempt counter: the pickup chip rewrites updated_at on
 * every turn, so a version never lives long enough to be counted (33GOD-33, 2026-11-18
 * to 11-20: 50 review turns, every one "attempt 1"). See boardTurnSends.
 */
export function reviewAttempts(entries) {
  const out = new Map();
  for (const e of entries) {
    if (e?.action !== "review.publish" || e.ok !== true || !e.ticket_id) continue;
    const key = `${e.ticket_id}|${e.ticket_updated_at ?? ""}`;
    const list = out.get(key) ?? [];
    list.push({ attempt: Number(e.attempt) || 1, at: e.ts, commandId: e.command_id });
    out.set(key, list);
  }
  for (const list of out.values()) list.sort((a, b) => a.attempt - b.attempt);
  return out;
}

/** The look-back of the per-ticket turn count; a send older than this is never counted. */
export const TURN_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Board turns (triage, review) published per TICKET since `sinceMs`, whatever version
 * the ticket was at: Map(ticket id -> [{at, commandId, updatedAt}]) oldest first, one
 * map per kind. This is what the attempt caps count. A ticket version is the wrong
 * key: any write to the ticket, the turn's own pickup chip included, makes a new one.
 */
export function boardTurnSends(entries, sinceMs = Number.NEGATIVE_INFINITY) {
  const review = new Map();
  const triage = new Map();
  for (const e of entries) {
    if (e?.ok !== true || !e.ticket_id) continue;
    const into = e.action === "review.publish" ? review : e.action === "triage.publish" ? triage : null;
    if (!into) continue;
    const at = Date.parse(e.ts ?? "");
    if (!Number.isFinite(at) || at < sinceMs) continue;
    const list = into.get(e.ticket_id) ?? [];
    list.push({ at: e.ts, commandId: e.command_id, updatedAt: e.ticket_updated_at ?? null, ...(e.executor === "sized-cli" ? { sized: true } : {}) });
    into.set(e.ticket_id, list);
  }
  for (const map of [review, triage]) for (const list of map.values()) list.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  return { review, triage };
}

/**
 * The kind of the last board turn each scope was sent ("<agent>|<board>" -> "triage" | "review"):
 * when a scope has both kinds waiting, the tick alternates, so a review backlog never starves
 * triage and a triage stream never starves reviews.
 */
export function lastBoardTurns(entries) {
  const out = new Map();
  for (const e of entries) {
    if (e?.ok !== true || (e.action !== "triage.publish" && e.action !== "review.publish")) continue;
    out.set(`${e.agent_id}|${e.board_id}`, e.action === "review.publish" ? "review" : "triage");
  }
  return out;
}

/**
 * The board turns (triage, review) krebs published, per agent id: [{commandId, at, kind, key}], oldest first.
 * The scope-busy guard (ADR 0002) counts one with no end on record as queued or running, which covers the
 * seconds between krebs' publish and the gateway's queued event reaching Candystore.
 */
export function sentBoardTurnsByAgent(entries) {
  const out = new Map();
  const ended = endedTriageIds(entries);
  for (const e of entries) {
    if (e?.ok !== true || !e.agent_id || !e.command_id) continue;
    if (ended.has(e.command_id)) continue;
    if (e.action !== "triage.publish" && e.action !== "review.publish") continue;
    const list = out.get(e.agent_id) ?? [];
    list.push({ commandId: e.command_id, at: e.ts, kind: e.action === "review.publish" ? "review" : "triage", key: e.key ?? null });
    out.set(e.agent_id, list);
  }
  return out;
}

/**
 * Triage turns the sized runner (triage-runner.mjs) finished: the command ids of its
 * `triage.end` lines. A sized triage runs outside the gateway, so Candystore has no
 * invocation end for it; this is its end on record, and the scope-busy guard and the
 * per-ticket liveness probe stop counting it as queued or running.
 */
export function endedTriageIds(entries) {
  const ids = new Set();
  for (const e of entries) if (e?.action === "triage.end" && e.command_id) ids.add(e.command_id);
  return ids;
}

/** Each ticket's latest sized triage run, when it failed: Map(ticket_id -> {commandId, at, code, error, retryable}). */
export function failedTriageEnds(entries) {
  const out = new Map();
  for (const e of entries) {
    if (e?.action !== "triage.end" || !e.ticket_id) continue;
    if (e.outcome !== "failed") out.delete(e.ticket_id);
    // Lines before 33GOD-223 carry no `retryable`: they stay ordinary attempts.
    else out.set(e.ticket_id, { commandId: e.command_id ?? null, at: e.ts, code: e.error_code ?? "unknown", error: e.error || null, retryable: e.retryable !== false });
  }
  return out;
}

/** Sized triage runs that ended on a model-provider outage: no attempt toward the cap. */
export function triageOutageIds(entries) {
  const ids = new Set();
  for (const e of entries) if (e?.action === "triage.end" && e.command_id && e.error_code === PROVIDER_UNAVAILABLE_CAUSE) ids.add(e.command_id);
  return ids;
}
