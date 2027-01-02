// Krebs says what it did (BB-54): one krebs.tick.completed per run and one
// krebs.decision.recorded per thing it did, or tried to do, to a ticket.
//
// The tick journal is the outbox. After a run (still under tick.lock) every
// journal line past the cursor is turned into at most one event and sent in
// order; the cursor (tick-events.json beside the journal) then moves past it.
// A failed send stops there and the next run carries on, so an unreachable bus
// delays events and never loses one. An event's id is made from its journal
// line, so a resend is the same event. Publishing never changes the run's
// outcome.

import { closeSync, existsSync, fstatSync, openSync, readFileSync, readSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { LABEL } from "./lifecycle.mjs";

export const TICK_TYPE = "bloodbank.krebs.tick.completed";
export const DECISION_TYPE = "bloodbank.krebs.decision.recorded";
/** Events sent per run at most; the rest wait for the next one. */
export const EVENTS_PER_RUN = 1000;

const TICK_COUNTS = ["scopes", "dispatched", "republished", "repaired", "released", "held", "paused", "woken", "triaged", "reviews", "busy", "errors"];
const TEXT_MAX = 500;

const clip = (value) => String(value).slice(0, TEXT_MAX);

/** [decision, cause, cause_code?] of one journal line, or null when the line is not a decision. */
function decisionOf(e) {
  switch (e.action) {
    // One dispatch is journaled in steps. The send is the decision; a refused Plane write ends it earlier.
    case "dispatch.publish":
      return ["dispatch", e.republish ? "its work order was still owed from an earlier run" : "next in Todo order and a slot was free"];
    case "dispatch.write":
      return e.ok ? null : ["dispatch", "next in Todo order and a slot was free"];
    case "dispatch.dropped":
      return ["drop", e.why];
    case "repair":
      return ["repair", e.why];
    case "orphan.release":
      return ["release", e.why, e.cause];
    case "orphan.unstick":
      return ["unstick", e.why];
    case "orphan.fail":
      return ["hold", e.why, "turns_without_handback"];
    case "orphan.park":
      return ["pause", `${e.stopped_by ?? "an operator"} stopped its last turn`, "cancelled_by_operator"];
    case "loop.park":
      return ["hold", `asked for ${e.stage === "review" ? "a review" : "triage"} ${e.attempts ?? "too many"} times and got no outcome`, e.error_code ?? `${e.stage}_turns_used_up`];
    case "start.park":
      return ["hold", e.reason === "native_start" ? "moved to In Progress without a start decision" : `its start could not be proven: ${e.why}`, e.reason];
    case "hold.wake":
      return e.reason === "unnamed"
        ? ["wake", `${LABEL.blocked} named no blocker and nothing changed for days`, "unnamed_blocker"]
        : ["wake", `everything it waited on is finished: ${(e.blockers ?? []).join(", ")}`, "blockers_finished"];
    case "triage.publish":
      return ["triage", "in Todo with no finished triage"];
    case "review.publish":
      return ["review", `handed back with ${LABEL.review} and no verdict yet`];
    default:
      return null;
  }
}

function tickData(e) {
  return {
    schema_version: 1,
    tick_id: e.tick,
    ok: e.ok === true,
    trigger: e.trigger ?? "schedule",
    ...(e.trigger_detail ? { trigger_detail: clip(e.trigger_detail) } : {}),
    ...(e.board ? { board_id: e.board } : {}),
    ...Object.fromEntries(TICK_COUNTS.map((k) => [k, Number(e[k]) || 0])),
  };
}

function decisionData(e, [decision, cause, causeCode]) {
  return {
    schema_version: 1,
    tick_id: e.tick,
    decision,
    ok: e.ok !== false,
    ticket_ref: e.key,
    board: e.key.replace(/-\d+$/u, ""),
    ...(e.ticket_id ? { ticket_id: e.ticket_id } : {}),
    ...(e.board_id ? { board_id: e.board_id } : {}),
    ...(e.agent_id ? { agent_id: e.agent_id } : {}),
    cause: clip(cause || "not recorded"),
    ...(causeCode ? { cause_code: causeCode } : {}),
    ...(e.command_id ? { command_id: e.command_id } : {}),
    ...(e.republish ? { republished: true } : {}),
    ...(Number(e.attempt ?? e.attempts) >= 1 ? { attempt: Number(e.attempt ?? e.attempts) } : {}),
    ...(e.removed?.length ? { labels_removed: e.removed } : {}),
    ...(e.to ? { moved_to: e.to } : {}),
    ...(e.error ? { error: clip(e.error) } : {}),
  };
}

/** The publish options of the event one journal line stands for, or null. `line` is the line exactly as written. */
export function eventForLine({ fleet, nats }, line) {
  let e;
  try {
    e = JSON.parse(line);
  } catch {
    return null; // a torn line from a crash
  }
  if (!e || typeof e !== "object" || !e.tick || !e.ts) return null;
  const common = {
    kind: "event",
    eventId: nats.deterministicUuid(`krebs:journal:${line}`),
    causationId: null,
    observedAt: e.ts,
    source: "urn:33god:service:krebs-tick",
    producer: "krebs",
    service: "krebs-tick",
    actor: { type: "service", agent_id: "krebs.tick" },
  };
  common.msgId = common.eventId;
  if (e.action === "tick") {
    return { ...common, type: TICK_TYPE, data: tickData(e), orderingKey: "krebs:tick", correlationId: nats.deterministicUuid(`krebs:${e.tick}`) };
  }
  const decision = decisionOf(e);
  if (!decision || !e.key) return null;
  return {
    ...common,
    type: DECISION_TYPE,
    data: decisionData(e, decision),
    orderingKey: `krebs:${e.key}`,
    // The ticket's own thread, shared with its turns; a line with no ids falls back to the ticket's name.
    correlationId: e.board_id && e.ticket_id ? fleet.ticketCorrelationId(e.board_id, e.ticket_id) : nats.deterministicUuid(`krebs:ticket:${e.key}`),
  };
}

export class JournalEvents {
  constructor({ journalPath, cursorPath = join(dirname(journalPath), "tick-events.json"), fleet, nats, publish }) {
    Object.assign(this, { journalPath, cursorPath, fleet, nats, publish });
  }

  cursor() {
    try {
      const c = JSON.parse(readFileSync(this.cursorPath, "utf8"));
      if (c.journal === this.journalPath && Number.isSafeInteger(c.offset) && c.offset >= 0) return c.offset;
    } catch {
      // none yet, or unreadable
    }
    return null;
  }

  save(offset) {
    const tmp = `${this.cursorPath}.${process.pid}.tmp`;
    writeFileSync(tmp, `${JSON.stringify({ journal: this.journalPath, offset })}\n`, "utf8");
    renameSync(tmp, this.cursorPath);
  }

  /** Before a run: with no cursor yet, start here. History is never announced. */
  begin() {
    if (this.cursor() === null) this.save(existsSync(this.journalPath) ? statSync(this.journalPath).size : 0);
  }

  /** After a run: send what the journal gained. Returns {sent, waiting, error?}; never throws. */
  async flush({ limit = EVENTS_PER_RUN } = {}) {
    let sent = 0;
    try {
      const { text, offset: start } = this.unsent();
      let offset = start;
      // Only whole lines: the sized triage runner appends to the same file while this reads it.
      const lines = text.toString("utf8").split("\n").slice(0, -1);
      for (const [i, line] of lines.entries()) {
        const event = eventForLine(this, line);
        if (event) {
          const waiting = lines.length - i;
          if (sent >= limit) return { sent, waiting };
          try {
            await this.publish(event);
          } catch (err) {
            return { sent, waiting, error: String(err?.message ?? err).split("\n")[0] };
          }
          sent++;
        }
        offset += Buffer.byteLength(line, "utf8") + 1;
        // After every send: a run killed here repeats at most one event, under the same id.
        if (event) this.save(offset);
      }
      if (offset !== start) this.save(offset);
      return { sent, waiting: 0 };
    } catch (err) {
      return { sent, waiting: null, error: String(err?.message ?? err).split("\n")[0] };
    }
  }

  /** The journal from the cursor on. A journal shorter than the cursor was replaced: read it from its start. */
  unsent() {
    if (!existsSync(this.journalPath)) return { text: Buffer.alloc(0), offset: 0 };
    const fd = openSync(this.journalPath, "r");
    try {
      const { size } = fstatSync(fd);
      const at = this.cursor() ?? size;
      const offset = at > size ? 0 : at;
      const text = Buffer.alloc(size - offset);
      let read = 0;
      while (read < text.length) {
        const n = readSync(fd, text, read, text.length - read, offset + read);
        if (n === 0) break;
        read += n;
      }
      return { text: text.subarray(0, read), offset };
    } finally {
      closeSync(fd);
    }
  }
}
