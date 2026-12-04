---
review: adversarial
spine: ARCHITECTURE-SPINE.md (status final, updated 2026-12-04)
reviewer: independent adversarial (read-only), 2026-12-04
lens: two units one level down that obey every AD to the letter and still build incompatibly
units: Holocene, hermes-gateway, Krebs (lifecycle.v2.yaml 2.7.0), n8n Ticket Pickup Chip, PM agents (sentinel + launch-pass via px), future voice/Telegram surfaces
---

# Adversarial review: Operator control of agent work

**Verdict:** The paradigm is sound. AD-1, AD-3, AD-6 and AD-9 hold against the shipped code. But AD-7 can be undone by units that obey it to the letter:

- the fleet's own PM pass lifts the park on schedule, with no race involved;
- AD-4's "target id" admits ids that silently swallow later commands.

Neither needs a new component. Six AD tightenings close every critical and high hole.

Overlap with `review-rubric.md` is noted per item. Where this review finds the same hole, it adds the concrete collision and code evidence, and in one case it raises the severity (C1 vs rubric M1).

## Critical

### C1. A PM launch pass lifts the Stop park on schedule (Krebs AD-7 × PM `unhold`)

- **Unit A, Krebs (33GOD-157):** It obeys AD-7. On a `cancelled_by_operator` end it adds `lifecycle:needs-input` with one comment: "who stopped it, when, remove the label to resume".
- **Unit B, PM launch pass:** It obeys `lifecycle.v2.yaml:57-60` (`needs-input` cleared_by "the PM relaying the answer") and its own rules. `launch-pass.prompt.md:54` tells the PM to use `unhold` "for every hold that is not a real login, money or taste ask". The `unhold` op (`launch-pass.py:1290-1310`) removes `lifecycle:needs-input` unless there is a live owner ask. An owner ask is a comment matching `OWNER_ASK = ^(\[..\]\s*)?jarad:` (`launch-pass.py:150`). The AD-7 comment as specified does not start with `Jarad:`, so `unhold` treats it as a plain question the PM may answer.
- **Collision:** The next launch pass runs (polish cadence `*/15`). It removes the hold with a "Decided:" comment. Removing the hold starts a new episode, so triage and review are re-sent, and an In Progress ticket goes back into the orphan release. The Stop is undone, deterministically, by a unit doing exactly its job. This is the failure AD-7 exists to prevent, and no race is needed.
  - Live today on `tolt` (its deployed `launch-pass.py` has `unhold`).
  - Every PM gets it on the next fleet sync from `flume/templates/hermes-agent`.
  - Sentinel PMs (rule 7, "answer in one comment") can do the same by prose.
- **Tightening (AD-7 plus a one-line spec amendment):**
  - The Stop park's comment is an owner ask. It starts `Jarad:`, which is the fleet's existing convention that `unhold` and the owner desk already honour.
  - Amend `lifecycle:needs-input.cleared_by` in `lifecycle.v2.yaml` to read: "a live `Jarad:` ask is cleared only by the owner, or by a comment carrying his answer".
  - No new label and no new code path in the PM.
  - The rubric's M1 raises the same risk at medium. The code makes it certain, so it is critical here.

## High

### H1. AD-4's "target id" lets a later command be swallowed (voice/Telegram × gateway)

- **Unit A, a future voice or Telegram surface:** It obeys AD-1, AD-2 and AD-4.
  - Case (a) is a judgement message, "tell infra-pm to re-rank X". It sends `agent.invocation.start` with `command_id = uuid5("<target_agent_id>:start")`, because the target is the agent.
  - Case (b) is "stop the work on TOLT-224". It sends a cancel by `target_correlationid`, which the schema allows (`invocation.cancel.json`, anyOf). It sets `command_id = uuid5("<ticket correlation>:cancel")`.
- **Unit B, hermes-gateway:** It obeys AD-4 ("dedupes on command_id").
  - (a) The start lane dedupes on command_id plus a digest of the whole envelope, which includes `id` and `time` (`execution_state.py:26`, `adapter.py:1276`). A second message to the same agent therefore raises `CommandInvalid("command_id collides ...")` and is `term()`ed with only a log line. The same happens to a bb-emit retry that re-mints the envelope.
  - (b) The cancel lane journals the first outcome under that command_id. `cancel_target_key` is the same for every later Stop on the ticket (`contract.py:127-145`). After a resume, the next Stop on the same ticket is "deduplicated", nothing is published, and the turn keeps running (`adapter.py:2563-2581`).
- **Collision:** Both units are literal readings of AD-4. The second message, or the second Stop, gets no answer. That breaks AD-4's own "never silently dropped" and the spirit of AD-6. Holocene is safe only because it happens to use `invocation_id` (`invocation-control.ts:76`).
- **Tightening (AD-4):**
  - The target id is the id of the instance acted on: `invocation_id` for cancel, the revision for review feedback. It is never a long-lived entity such as an agent or a ticket correlation.
  - For an AD-2 message the id is per utterance or click, a fresh uuid frozen with its envelope.
  - A retry re-publishes the frozen envelope (the HOLOC-70 technique), never a re-minted one.
  - Operator surfaces address a cancel by `invocation_id`. `target_correlationid` is not an operator path.
  - This overlaps the rubric's M2, but case (a) on the start lane is new.

### H2. The chip's read-modify-write can erase the park, and "once" stops it coming back (Krebs AD-7 × Pickup Chip)

- **Unit A, n8n Ticket Pickup Chip:** It obeys the spec (`agent:working` cleared_by "pickup-chip at turn end"). On every `invocation.failed` it runs Read Issue, Read Activity, Plan Write, then PATCHes the full `labels` list. It does a "Read-modify-write of the ticket's label set" across 3 or more HTTP calls with a 300 ms batch interval (`ticket-pickup-chip--wWXgCZiiIBWaRRzE.json`, Plan Write). Its durable consumer processes events one at a time in stream order, so under a burst or after an n8n outage it lags.
- **Unit B, Krebs:** It obeys AD-7 with an eager park on the `turn-ended` watch run, which settles in 8 s. 33GOD-157 item 1, "removes agent:working if present", invites that reading. The write goes through Pilot `editIssue`, which takes a fresh read and narrows the race to a one-round-trip window (`pilot/src/plane.js:486-525`).
- **Collision:** The order is: the chip reads the labels, Krebs writes `+needs-input -agent:working`, then the chip writes its stale set minus `agent:working`. The park is gone. Krebs journaled "one park per cancelled invocation" (33GOD-157 item 3), so it never re-parks. Thirty minutes later the orphan sweep releases the ticket and it is re-dispatched, and the Stop is silently undone. Pilot's own docstring names the chip as the writer that erases others.
- **Tightening (AD-7, plus one Conventions row):**
  - Pin the timing. The park happens on the path and at the time of the release or re-send it replaces (orphan, triage or review catch-up, after their quiet windows), never on the turn-ended event.
  - "Once per invocation" is recorded only after a later read shows the label, or shows the ticket left the flow.
  - Conventions: every Plane label writer applies a delta to a read taken immediately before its PATCH, as Pilot `editIssue` does. The chip moves its Read Issue next to Write Labels.

### H3. "Latest ended turn" is ambiguous, so the park lands on the wrong state (Krebs AD-7 × PM verdict / `px claim` / owner / 33GOD-148)

- **Unit A, Krebs:** It parks when "the latest ended turn on a ticket is `cancelled_by_operator`" (33GOD-157 item 1).
- **Unit B, several writers that obey their own rules:**
  - (i) The PM review turn already ran `px release` (sent back) or `px close`, or the triage turn already added `lifecycle:triaged`, before the cancel won the finalizer claim. `_operator_stop` claims only the outcome, not the turn's earlier tool calls.
  - (ii) A worker `px claim`s the ticket, or the owner re-dispatches it, and a new turn starts. The cancelled turn is still the latest *ended* one.
  - (iii) 33GOD-148 item 5 gives each episode its own `thread_id`. Two turns on one ticket correlation can then run at once, because the per-thread lock no longer serialises them.
  - (iv) The owner adds `lifecycle:human` after the Stop. Krebs skips the ticket (157 item 4). The owner later removes `human` to hand the ticket back, and Krebs then parks it, because no park was journaled for that invocation.
- **Collision:**
  - The park can land on a ticket that has already been decided, which leaves a Done or released ticket holding `needs-input`.
  - It can land on a ticket another live turn is working. That turn's handback then sits behind a hold, so review never runs.
  - It can land right after the owner's explicit resume.
- **Tightening (AD-7):** The cancel parks only while it is still the ticket's current fact. All of these must hold:
  - the cancelled invocation is the ticket's most recently *started* turn;
  - no other turn on the correlation is live (`orphans.liveness`);
  - the ticket shows no outcome since that turn started: no handback, `triaged`, verdict, lane change or hold;
  - no hold label was added or removed since the cancel time. This uses the same episode rule the catch-up already reads from the activity log.

  Otherwise the cancel is superseded and the normal flow applies.

## Medium

### M1. Classifier precedence with 33GOD-148 (Krebs AD-7 × Krebs capacity classifier)

- **Unit A, 33GOD-148:** The first comment on 33GOD-148 shows the gateway's terminal record often lacks the 429 cause, closing as `hermes_turn_error` or `native.terminal_missing`. So 148 may classify from a second source: the `bloodbank.llm.allowance.observed` window. It then labels "any failed turn while the route is exhausted" as capacity, and releases it uncounted.
- **Unit B, AD-7:** It parks on the typed `cancelled_by_operator`.
- **Collision:** The operator Stops a turn that is stuck in 429 retries, which is exactly when Stop gets pressed. If the inferred capacity rule is evaluated first, the Stop is released and re-dispatched after the back-off. 33GOD-157 says "keep one classifier" but gives no order.
- **Tightening (AD-7, one line):** Precedence is a typed `cancelled_by_operator` first, then capacity, then an ordinary failure. An inferred cause never overrides a typed `error_code`.

### M2. AD-8 against 33GOD-148's back-off, and two knobs on one quantity

- **Unit A, Krebs implementing 148 item 3:** It adds a per-agent dispatch back-off. Read literally, AD-8 forbids that as "a cap in a dispatcher".
- **Unit B, a gateway implementer reading AD-8:** "A change to fleet-wide concurrency is a change to the gateway's slot config", so the back-off goes into the gateway lane, for example by holding a profile's queue on 429.
- **Collision:**
  - Either 148 is blocked by the spine, or two back-offs stack on one cause.
  - Separately, polish scopes get Krebs WIP 4 (`lifecycle.v2.yaml:83`) against the gateway's `max_inflight_per_profile: 3`. Two knobs cap the same quantity, the turns on one PM profile, and raising WIP silently does nothing. (The rubric's L3 has this half.)
- **Tightening (AD-8):**
  - Back-off on provider capacity is admission, not a concurrency cap. Krebs owns it for its own dispatches (33GOD-148), the gateway never throttles slots on provider capacity, and route choice stays with the AutomaticAI router.
  - Krebs WIP is ticket occupancy. Turns above the per-profile slots queue at the gateway and count as live.

### M3. A Stop issued during a gateway restart is lost (Holocene/voice × gateway `shutdown_interrupt: retry`)

- **Unit A, Holocene:** It obeys AD-1 and AD-4 and emits a cancel by `invocation_id` while the gateway is draining or restarting, a window of about 6 minutes.
- **Unit B, the gateway:** It obeys AD-3 and AD-6.
  - With `shutdown_interrupt: retry` (`~/.hermes/config.yaml`), the interrupted start is NAKed and re-dispatched by the next process.
  - If the new process takes the cancel before re-fetching the start, `_apply_cancel` finds no live record and a non-terminal journal row. It answers `unknown_invocation`, which is not journaled (`adapter.py:2757-2766`).
  - The redelivered start then runs.
- **Collision:** The operator sees "unknown", and the turn runs anyway. The Stop is answered but not honoured.
- **Tightening (AD-3):** A cancel for an invocation the owner's journal holds as accepted but not running is recorded as a tombstone. The owner applies it when the invocation resumes, closing it with `cancelled_by_operator` before dispatch. It is not answered `unknown_invocation`.

### M4. Every cancel parks the ticket, including an agent's (AD-9 × AD-7)

- **Unit A, an agent that cancels:** For example a supervisor, Crank, or a PM stopping a runaway turn so it can re-run. AD-9 explicitly protects this.
- **Unit B, Krebs:** It parks on every `cancelled_by_operator`, and it may not gate on `actor.type` (AD-9). With C1's fix, that park waits for the owner.
- **Collision:** An agent that means "stop and retry" produces an owner-held ticket. That is agent tax, and the code name `cancelled_by_operator` lies about it. The design is coherent only if cancel *means* stop-and-hold for every actor. (The rubric's L2 raises the same point at low. It is medium here because C1's fix turns it into an owner page.)
- **Tightening (AD-9 or Conventions):** `cancel` means stop and hold, whoever sends it, and `cancelled_by` says who. There is no cancel-and-retry verb: an agent that wants a re-run lets the turn end. Scope AD-9 to code consumers of AD-3 commands. An AD-2 recipient, which is an agent, may weigh `actor` as context.

### M5. A judgement message that works a ticket is a second dispatcher Stop cannot hold (AD-2 × AD-5/AD-7)

- **Unit A, a voice surface:** It obeys AD-2 and sends "work on TOLT-224 now" to the PM. The PM `px claim`s the ticket and works it inside that turn, whose correlation is the voice command's, not the ticket's.
- **Unit B, Krebs:** It obeys AD-5 and AD-7, but only ticket-correlation turns are visible to it as the ticket's turns.
- **Collision:** That turn skips triage and WIP order. When the operator Stops it, there is no ticket-correlation `cancelled_by_operator` event, so there is no park. The claimed ticket is orphan-released 30 minutes later and re-dispatched.
- **Tightening (AD-2, one line):** A judgement message may re-rank, relabel or comment, but it never claims or runs a ticket. A ticket is worked only in a Krebs dispatch, which carries `fleet.ticketCorrelationId` so that AD-7 sees it. The rubric's H1, the in-gateway kanban dispatcher, is the same class of hole.

## Low

- **L1. Resume re-enters the loop guard.** Removing the park leaves the ticket In Progress with no turn. Thirty minutes later the orphan release fires, and that release *counts* toward "2 in 7 days, then `agent:failed`". Tightening: the Stop park moves the ticket to Todo in the same write, keeping `triaged`, as the rubric's M1 proposes. That amends AD-7's "lane does not change". Resume is then just dispatch. If the lane must stay, the release that follows a park is uncounted.
- **L2. Other ways to stop a turn bypass AD-7.** A surface that stops a bus turn by injecting into its Hermes session (busy-input "stop", or `/stop`) ends it as `processing_cancelled` (`adapter.py:3112-3114`). Krebs treats that as an orphan and re-dispatches. Tightening for AD-1: the only operator Stop path for a bus turn is `agent.invocation.cancel`.
- **L3. Stop loses the race to the turn's own end.** The gateway answers `cancel_rejected already_terminal`, on the cancel's correlation, not the ticket's. Krebs treats the turn's own failure as ordinary and releases it. This is acceptable: Holocene already shows "the run already failed". Write it down in the Scope-of-cancel convention so nobody "fixes" it with a ticket-level cancel.
- **L4. "Exactly three owners" vs serialisers.** Krebs `board_turns.per_scope: 1`, the gateway per-thread lock, the desk lease and `max_detached` are correctness serialisers or sub-limits inside an owner. AD-8 should say so, or someone will delete `per_scope` as a "fourth limiter". (The rubric's H2 covers the same ground.)
- **L5. Two keys for "this turn is about ticket X".** The chip keys on `data.context.{workspace,board_id,ticket_id}` plus `reason`. Krebs liveness and AD-7 key on the correlation id. Every Krebs dispatch carries both today. Tightening for Conventions: any turn on a ticket carries both, and AD-7 keys on the correlation.

## Checked and holding

- **HOLOC-70 review feedback against a Stop.** `review-evidence.ts:76` treats a failed feedback turn as terminal, and resending needs an owner decision with a new identity. No collision.
- **Cancel of a turn not tied to a ticket.** Krebs watch routes by `context.board_id`, so a turn with no ticket is not parked. Correct.
- **Cancel before dispatch.** The gateway publishes started and failed together, and the chip adds then removes the label in stream order. The park is correct: the turn never runs.
- **`lifecycle:human` at the time of the cancel.** Krebs leaves the ticket alone, as 33GOD-157 item 4 says. Only the later removal is a hole, covered by H3 (iv).
- **AD-1 and AD-3 against Holocene's Stop.** The local 404/409 refusal publishes nothing, the uuid5 id is per invocation, and the actor is `operator:holocene`. These conform.
- **Terminal correlation.** `invocation.failed` carries the target invocation's correlation, the ticket's (`contract.py:573`), so Krebs can join it to the ticket.

## Minimal change set

| AD | Change |
| --- | --- |
| AD-7 | The park comment is a `Jarad:` owner ask (C1). The park happens on the replaced path and timing, and "once" is recorded only after the label is verified (H2). It applies only while the cancel is still the ticket's current fact (H3). `cancelled_by_operator` takes precedence over capacity (M1). Consider moving the ticket to Todo (L1). |
| AD-4 | The target id is the instance acted on. AD-2 messages use an id per utterance. A retry re-publishes the frozen envelope. A cancel names `invocation_id` (H1). |
| AD-3 | A cancel that arrives during a restart or redelivery is held as a tombstone (M3). |
| AD-8 | Back-off is admission, not a cap. Krebs WIP is occupancy. Serialisers are not owners (M2, L4). |
| AD-9 | Cancel means stop and hold for every actor. The AD is scoped to AD-3 code consumers (M4). |
| AD-2 | A message never claims or runs a ticket (M5). |
| Conventions | Label writes apply a delta to a fresh read (H2). The only Stop path is the cancel command (L2). A ticket turn carries both the correlation and the context (L5). |
| Spec | `lifecycle.v2.yaml` `needs-input.cleared_by` gets the owner-ask exception (C1). |
