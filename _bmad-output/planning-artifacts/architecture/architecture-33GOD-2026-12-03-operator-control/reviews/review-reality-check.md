---
review: reality-check
spine: ../ARCHITECTURE-SPINE.md (updated 2026-12-04)
memlog: ../.memlog.md (2026-12-04 constraint entries)
reviewer: independent (read-only on the spine)
date: 2026-12-04
lens: every committed decision checked against live code, config and Candystore, not asserted
---

# Reality check: operator control of agent work

**Verdict:** I checked the spine's factual claims against the source, and almost all of them hold. Nothing makes 33GOD-157 infeasible. Three claims go further than the code does: AD-8's "fleet-wide" turn cap, the cancel's process scope, and AD-6 as a present-tense rule. The ticket also needs three precision fixes before an implementer can build it without guessing: match the stage, define the resume path, and make the hold stick.

## What was verified (confirmed)

| Claim | Evidence |
| --- | --- |
| Gateway Stop goes through Hermes' own `/stop`; Hermes hard-interrupts the agent, bumps the run generation and reaps the turn's processes; the adapter falls back to `cancel_session_processing` | `bloodbank/services/hermes-gateway/bloodbank_hermes_gateway/adapter.py:2494-2537`; `~/.hermes/hermes-agent/gateway/slash_commands.py:431-490`; `~/.hermes/hermes-agent/gateway/run_agent_cache.py:507-543` |
| Covers batch, interactive and detached turns (one `_records` map per process; a detached handler keeps its record until it ends) | `adapter.py:538`, `adapter.py:1385`, `adapter.py:1647-1648`, `adapter.py:2641-2672`; `tests/test_cancel.py:274,322`; README.md:308-310 |
| Every accepted cancel publishes `agent.invocation.failed error_code=cancelled_by_operator`, dispatched or not, whatever the actor | `adapter.py:2749-2760` (claim takes `envelope.get("actor")` with no type check), `adapter.py:2818-2878`, `adapter.py:2880-2943`; `contract.py:84-86` |
| `actor` is validated only as well formed and copied to `cancelled_by` (also `cancel_command_id`, `cancel_reason`) | `contract.py:273-277`; `adapter.py:146-158` |
| The terminal failed event carries the **started command's** correlation id and echoes `data.context` (reason, ticket_key, board_id) | `contract.py:573`, `contract.py:613-626`, `contract.py:1007-1031` |
| Krebs puts `fleet.ticketCorrelationId(board, ticket)` on dispatch, triage and review commands | `krebs/tick/run.mjs:182`, `run.mjs:243`, `run.mjs:302`; mapped to `correlationid` in `bloodbank/integrations/n8n-nodes-bloodbank/src/nats.ts:253-270` |
| Krebs reads the ticket's correlation history from Candystore (7 days, 1000 rows) | `krebs/tick/liveness.mjs:219`, `liveness.mjs:249-261` |
| In live data, ended events on ticket correlations come only from the gateway (60 sampled ticket correlations, 145 ends, all `bloodbank-hermes-gateway`) | Candystore `GET /events?correlationid=…` sample, 2026-12-04 |
| Lane slots: batch `max_inflight: 20`, `max_inflight_per_profile: 3`, interactive `max_inflight: 2`, `max_detached: 2` | `~/.hermes/config.yaml:631-657` |
| Orphan release: In Progress, unchanged 30 min, no live turn → Todo, only `agent:working` removed (keeps `lifecycle:triaged`), freed slot refills the same tick | `krebs/tick/select.mjs:148-159`; `run.mjs:671-707`; `spec/lifecycle.v2.yaml:157` |
| Loop guard: a third release inside 7 days becomes `+agent:failed` | `run.mjs:42-43`, `run.mjs:631-659` |
| Triage and review catch-up re-send a board turn that ended with no outcome | `run.mjs:807-845`; `krebs/tick/turns.mjs:14-19,36-51` |
| Nothing else turns `invocation.failed` into `agent:failed` (no n8n or service code does) | repo-wide search; only Krebs writes `agent:failed` |
| The gateway never writes Plane | no `plane` reference in `bloodbank_hermes_gateway/*.py` |
| Holocene names exactly three command types; Stop emits `operator`/`operator:holocene` with deterministic `command_id` = correlation; refuses 404/409 locally | `holocene/CLAUDE.md`; `holocene/apps/api/src/invocation-control.ts:75-76,196-204,243-245` |
| `bb-emit` defaults to a uuid4 `command_id`; `idempotency_key` = uuid5(type:correlation), so it is deterministic when the correlation is | `bloodbank/bin/bb-emit:534-536` |
| `cancel` is in validator `COMMAND_ACTIONS` | `bloodbank/services/agent-hooks/core/validate.py:178-187` |
| Scheduling: `krebs-watch.service` active (turn ends via `bloodbank.evt.agent.invocation.{completed,failed}`, gateway-only filter); Candybar `krebs-tick` enabled `*/10`, 2922 runs | `systemctl --user` 2026-12-04; `candybar show krebs-tick`; `krebs/tick/watch.mjs:21,108-124` |
| Cited commits exist: holocene `7ee4014` (Stop), bloodbank `e4eb9ce` (portfolio retired); no `portfolio` schema dir remains | `git log` |
| Live proof: 2 `cancelled_by_operator` facts on 2026-12-03, `cancelled_by={type: operator, agent_id: operator:holocene}`, `turn_stopped: true`, batch lane | Candystore, `type=bloodbank.agent.invocation.failed` since 2026-12-01 |

## Findings

### Critical

None. Every fact 33GOD-157 depends on is real:

- The failed event exists with `error_code` and `cancelled_by`.
- It lands on the ticket's correlation id.
- Krebs already reads that correlation from Candystore.
- Krebs already parses `error_code` once (`liveness.mjs:128`).

### High

None.

### Medium

**M1. AD-8 overstates the fleet-wide cap.**
- *Claim (spine:89):* "Running agent turns are capped fleet-wide by the gateway's lane slots". It is also the premise of the Deferred "no measured saturation" entry (spine:113).
- *Evidence:* The lanes cap only **top-level, bus-dispatched Hermes turns**. Each turn may fan out up to `delegation.max_concurrent_children: 10` (`~/.hermes/config.yaml:411`), so 20 batch turns can run about 200 workers. Turns outside the bus are not gated by these lanes at all: Telegram and Slack platform turns (`config.yaml:505`, `plugins.enabled` telegram-platform/slack-platform), Claude Code and codex sessions in panes, and bmad-loop workers. The memlog wording is accurate ("Every bus-dispatched turn passes the one hermes-gateway", memlog:23). The spine rule broadened it.
- *Fix:* Reword AD-8 to "bus-dispatched Hermes turns are capped by the gateway's lane slots". Name `delegation.max_concurrent_children` as the second gateway-side lever. State that sessions outside the bus are out of scope for this cap, and that this is accepted under `heavy`. The decision (no new limiter) can stand; only the premise changes.

**M2. AD-6 is written as an adopted invariant, but it only holds for cancel.**
- *Claim (spine:73-77):* "An operator-issued command whose target does not resolve produces a terminal failure event".
- *Evidence:* For `agent.invocation.cancel` this is true: `unknown_target` produces `cancel_rejected` (`adapter.py:2774-2777`). For `agent.invocation.start` and `.invoke`, which AD-2 makes the judgement path for operator surfaces, an unresolvable `target_agent_id` raises `RouteInvalid` at `adapter.py:1294-1297`. That happens before the durable claim, so `record` is None. The handler then logs and calls `message.term()` with no event (`adapter.py:1572-1591`). The spine's "today" remark is still accurate for these lanes, but no bound ticket implements the rule (`binds:` lists BB-77, which covered only cancel).
- *Fix:* Mark AD-6 as satisfied for cancel. Either file a BB ticket to publish a typed failure (for example `invocation.failed error_code=unknown_target`, or a `rejected` fact) for start/invoke routes that cannot resolve, and add it to `binds`, or scope AD-6 down to cancel.

**M3. 33GOD-157 does not say how the cancel is matched to the stage.**
- *Claim (ticket, Done 1):* "When the latest ended turn on a ticket (implementation, triage or review) is … `cancelled_by_operator`, Krebs adds `lifecycle:needs-input` instead of an orphan release, a triage re-send or a review re-send."
- *Evidence:* `turnState` returns only `lastEnd = {type, at}` (`liveness.mjs:146-149,157`). It does not return the event, its `error_code` or its `context.reason`. A worker the PM turn launched outside Hermes' reaper can outlive the Stop (see L1) and hand back, which adds `lifecycle:review`. The review catch-up then sees "latest ended turn = cancelled" and parks a ticket whose *first* review was never sent. A cancelled `ticket-delegation` turn would block the review stage.
- *Fix:* In the ticket, require `turnState` (or the shared 33GOD-148 classifier) to return the last **gateway** end (`service == GATEWAY_SERVICE`, as `watch.mjs:110-112` already filters) with `error_code`, `invocation_id`, `context.reason` and `cancelled_by`. Park only when the cancelled invocation's `context.reason` matches the stage being decided:
  - `ticket-delegation` → orphan release
  - `ticket-grooming` → triage
  - `ticket-review` → review

**M4. The resume path in 33GOD-157 still counts toward the loop guard and adds a hidden 30-minute delay.**
- *Claim (ticket, Done 2-3):* The park "does not count toward the … loop guard"; after the label is removed "the ticket rejoins the normal flow".
- *Evidence:* After the operator removes `lifecycle:needs-input` from an In Progress ticket, it occupies a slot again with no live turn. The only way back to Todo is the orphan sweep: it waits until the ticket has been unchanged for 30 minutes (`select.mjs:150-154`), then journals `orphan.release` (`run.mjs:693`). `releaseCounts` counts that release (`run.mjs:375,631`). Two stop-and-resume cycles in 7 days therefore turn the third resume into `agent:failed`, which is exactly what Done 2 tries to avoid. Resume also takes at least 30 minutes plus a tick.
- *Fix:* Add to the ticket that a release which follows an operator-stop park (same invocation id in the journal) is journaled as `orphan.resume`, or is excluded from `releaseCounts`. Optionally let the first tick after the label is removed release it without the 30-minute quiet window. Add a test: stop, resume, stop, resume, stop, resume does not reach `agent:failed`.

**M5. The `lifecycle:needs-input` hold does not stick, and nobody is notified.**
- *Claim (spine AD-7 Prevents):* "a Stop undone by … re-dispatching".
- *Evidence:* The spec lets "the PM relaying the answer" clear `needs-input` (`krebs/spec/lifecycle.v2.yaml:57-60`). px lets any agent remove it; only `lifecycle:human` is owner-only (`pilot/src/commands/label.js:50,76`; `pilot/src/surface.js:372-373`). So a PM pass can quietly resume an operator-stopped ticket. Also, a park that Krebs writes straight through `plane.js` skips the attention push that `px attention` sends (`label.js:190-192`, PX-43). Under AD-9 the canceller may be an agent, so Jarad may never learn that a ticket is parked.
- *Fix:* Either accept this explicitly in AD-7 (reversible-beats-cautious), or have the park comment tell PMs not to clear it, and send the PX-43 attention emit from the Krebs park (reuse `emitAttention`) so the hold is visible on the operator's surfaces.

### Low

**L1. The cancel's process scope is overstated.**
- *Claim (spine:104):* "Stops the running LLM turn and the shell processes it spawned".
- *Evidence:* Hermes reaps only processes in its `process_registry` that were started since the turn's baseline (`gateway/run.py:2580-2611`, `kill_started_since`). It skips the reap entirely when a newer turn has claimed the session (`run_agent_cache.py:538`). Anything daemonised (`setsid`, `nohup … &`, `heavy`/systemd-run, a zellij pane, a codex/claude worker in a worktree) escapes the reap. The gateway also publishes `cancelled_by_operator` when Hermes did not confirm the stop (`turn_stopped: false`, `adapter.py:2843`).
- *Fix:* Say "the turn's registered tool processes (best effort; `turn_stopped` says whether Hermes confirmed)". Link to the Deferred request-wide cancel.

**L2. "Silently undone about 30 minutes later" holds only for implementation turns.**
- *Evidence:*
  - A release posts a comment (`run.mjs:702`).
  - The re-dispatch happens on the same tick only if the released ticket is first in Todo order (`run.mjs:707` then slot math).
  - A stopped review turn is re-sent no sooner than 3 h after the last send (`turns.mjs:15`).
  - A stopped triage turn is re-sent after 30 min (`turns.mjs:18`).
  - Both are capped at 3 per episode, then parked with `agent:failed`.
- The ticket's "Triage and review catch-up re-send their turns the same way" blurs these differences.
- *Fix:* Correct the memlog and ticket wording. Have Done 1 park at the first tick that sees the cancel, not at the next re-send time, so review parks do not lag by 3 h.

**L3. The lane inventory omits the feedback lane, and "3 per profile" is batch-only.**
- *Evidence:* The feedback lane is enabled with a default `max_inflight` of 1 (`adapter.py:639-641`; `config.yaml` `feedback.enabled: true`). `max_inflight_per_profile` applies to batch only; interactive has none (`config.yaml:643-657`).
- *Fix:* Write the list as "20 batch (≤3 per profile), 2 interactive, 2 detached, 1 feedback".

**L4. The AD-4 id format does not match the code.**
- *Claim:* `command_id = uuid5(namespace, "<target id>:<verb>")`.
- *Evidence:* The code uses `uuid5(NAMESPACE_URL, "bloodbank:agent.invocation.cancel:<invocation_id>")` (`contract.py:116-124`; `invocation-control.ts:75-76`). A second surface that follows the spine literally would mint a different id for the same Stop. It would then get `already_terminal` instead of deduplicating.
- *Fix:* Quote the exact formula, `uuid5(NAMESPACE_URL, "bloodbank:<command type>:<target id>")`. Also note that an already-terminal target is answered with `cancel_rejected reason=already_terminal`, or refused 409 at the surface, not with a "no-op terminal event".

**L5. Naming conflates subject and type.**
- *Claim (spine:101):* "Commands: `bloodbank.cmd.<domain>.<entity>.<verb>`".
- *Evidence:* That is the NATS **subject**. The CloudEvents type is `bloodbank.<domain>.<entity>.<verb>` (`contract.py:54-58`; `bb-emit:19-35`). AD-3 lists `release` and `stop` as verbs, but neither is in `COMMAND_ACTIONS` (`validate.py:178-187`).
- *Fix:* Say "subject `bloodbank.cmd.…`, type `bloodbank.<domain>.<entity>.<verb>`". Note that a new verb needs a validator `COMMAND_ACTIONS` entry.

**L6. "No consumer branches on `actor.type`" is literally false, but no command consumer does.**
- *Evidence:* The gateway only validates that `actor.type` is non-empty (`contract.py:276`). No Krebs code reads `actor.type`. Two **event-provenance matchers** do compare it: `bloodbank/services/agent-hooks/core/review_feedback.py:209` (`!= "agent_api"`) and `bloodbank/services/ntfy-router/lowwater_ownership.py:174`. Neither gates a command on an operator claim.
- *Fix:* Scope AD-9 to "command consumers never gate on the command's `actor.type`"; checking event provenance is out of scope.

**L7. The "recorded payload" 33GOD-157's tests need does not exist for a ticket turn yet.**
- *Evidence:* Both live `cancelled_by_operator` facts are synthetic test turns (`context.reason` `bb-77-live-cancel-test` / `holoc-21-live-stop-test`, no `ticket_key`). Their correlations are not ticket correlations.
- *Fix:* Let the ticket accept a recorded payload with a ticket correlation substituted and a `context` taken from a real `ticket-delegation` start. Or first record one live Stop on a throwaway ticket.

**L8. AD-7 does not say how far the "latest ended turn" can look back.**
- *Evidence:* Liveness reads 7 days and at most 1000 rows newest-first, including tool events (`liveness.mjs:40,219`). That is fine for the park, but the "same cancel never parks it again" check must use the journal, not Candystore, because the cancel ages out of the 7-day window.
- *Fix:* Done 3 already says to journal it. Add "decide re-park from the journal, not Candystore".

## Bottom line for 33GOD-157

It is feasible as specified. Before an implementer picks it up, fold M3, M4 and M5, plus the L2 timing note, into the ticket text. Coordinate the classifier change with 33GOD-148: it is In Progress and currently holds `agent:failed`, so build one classifier that returns the last gateway end with `error_code` and `context.reason`.
