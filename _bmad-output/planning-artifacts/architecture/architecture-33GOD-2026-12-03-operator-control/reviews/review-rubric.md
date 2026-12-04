---
review: rubric
spine: ARCHITECTURE-SPINE.md (status final, updated 2026-12-04)
reviewer: independent (read-only), 2026-12-04
---

# Rubric review: Operator control of agent work

**Verdict:** The spine has the right shape. AD-7 and AD-9 match the shipped gateway and Holocene code. But AD-5 and AD-8 miss a live second dispatcher, AD-8 and AD-9 claim more scope than the code supports, and AD-7 leaves the resume path undefined. Fix the three high findings before the spine binds anything new.

AD IDs are stable: AD-1..AD-6 keep their numbers, and AD-7..AD-9 are additive. No earlier AD is weakened. AD-5 was rewritten in place (see L1). Stop scope, cap, identity and Director-state deletion all have a recorded answer.

## Critical

None.

## High

### H1. AD-5 / AD-8: a live second dispatcher and a fourth limiter are missing

- **Problem:** AD-5 says "Krebs is the only dispatcher", and AD-8 says concurrency has "exactly three owners". The Hermes kanban dispatcher runs inside the same gateway. It has its own 60 s loop and its own in-progress cap, and it spawns worker processes. Those workers bypass the Bloodbank lanes, so they are invisible to the gateway slots, to Krebs and to Holocene's Stop. Its loop is also a private clock, which breaks the Candybar-only rule.
- **Evidence:**
  - `~/.hermes/config.yaml:580-582` sets `kanban: dispatch_in_gateway: true, dispatch_interval_seconds: 60`.
  - `~/.hermes/logs/gateway.log:25677,25680` (2026-12-04 08:29) logs "kanban dispatcher: ... memory-derived default max_in_progress=8" and "embedded in gateway (interval=60.0s)".
  - `~/.hermes/kanban.db` holds 18 `todo` and 6 `blocked` tasks. Its last run was `t_5bf37480` on profile `holocene-dev`, on 2026-11-29 from 11:58 to 13:59.
- **Fix:** Name it in AD-5 and decide its fate. The default should be to retire it: set `kanban.dispatch_in_gateway: false`, and move or close the 24 open tasks into Plane so Krebs dispatches them. If it is kept, list it in AD-8 as a bounded exception with an owner, and give it a Candybar trigger instead of its own interval. Either way, add it to Binds.

### H2. AD-8 claims a fleet-wide cap that the lane slots do not provide

- **Problem:** The rule says "Running agent turns are capped fleet-wide by the gateway's lane slots". The memlog (line 23) correctly says *bus-dispatched* turns, but the AD drops that qualifier. The lane slots only gate the `bloodbank` platform. These other sources of agent turns pass no lane slot:
  - Telegram, a2a and relay turns, served by the same multiplexed gateway.
  - Hermes delegation children, up to 10 per turn.
  - Agent sessions in panes (Claude Code, Codex) under `zellij-ark`.

  So the rule recreates the defect it lists under Prevents: a "fleet-wide" cap that sees only one dispatch path. It also lets a reader treat `max_concurrent_children` as a forbidden "fourth limiter".
- **Evidence:**
  - `~/.hermes/config.yaml:618` sets `multiplex_profiles: true`.
  - `:631-657` holds the lane limits, which sit only under `platforms.bloodbank.extra`.
  - 31 profiles have `platforms.telegram.enabled: true` (for example `~/.hermes/profiles/33god-pm/config.yaml`).
  - `gateway.log` shows "telegram connected (profile: voxxy-pm)".
  - `~/.hermes/config.yaml:411` sets `max_concurrent_children: 10`.
- **Fix:** Reword the Rule as follows: "Bus-dispatched agent turns are capped by the gateway's Bloodbank lane slots." List the owner-internal sub-limits that are *not* a fourth limiter:
  - Hermes `max_concurrent_children`
  - Krebs `board_turns.per_scope` and its per-tick caps
  - the gateway's `queued_capacity`

  State explicitly that chat-platform turns and pane sessions are uncapped by decision. Revisit that if a measured saturation traces to them, and name the lever.

### H3. AD-9 binds every command consumer, but billing verifies signed operator identity

- **Problem:** AD-9 binds "every command consumer" and says "Nothing signs or verifies operator identity". The billing domain does both. The Farm bridge HMAC-verifies each request. It publishes the actor as a *claimed* identity, and its consumer trusts that identity only after re-verifying the signature, then decides "on its own ledger who may ask for what". Billing is also a Jarad-reserved spending action with external human principals, so this spine's single-operator premise does not hold there. Read literally, AD-9 orders that authorization removed.
- **Evidence:**
  - `bloodbank/services/farm-command-bridge/main.py:1-9` (signed commands; the ledger authorizes).
  - `main.py:354-355`: "The CLAIMED actor: the consumer trusts it only after it re-verifies the signature."
- **Fix:** Scope AD-9 to agent-work commands (`bloodbank.cmd.agent.*` and the Krebs reactions to their events). Add one line saying that domains with external principals or reserved actions keep their own verification and are outside this spine. Make the same scoping edit in the Identity row of Consistency Conventions.

## Medium

### M1. AD-7: the resume path re-enters the loop guard, and a PM may lift a Stop

- **Problem:** The park leaves the ticket In Progress with `lifecycle:needs-input`. Removing the label makes it occupy a slot again with no live turn. After 30 quiet minutes the orphan sweep releases it to Todo, and that release *counts* toward the "2 releases in 7 days, then `agent:failed`" guard.

  So the AD's promise that a Stop "never counts toward the loop guard" holds for the park only. A Stop, a resume and any one other release in a week end in `agent:failed`, and every resume waits at least 30 minutes.

  Separately, the lifecycle spec lets "the PM relaying the answer" clear `needs-input`, so a PM pass can undo a Stop. Neither the AD nor 33GOD-157 defines the resume path.
- **Evidence:**
  - `krebs/spec/lifecycle.v2.yaml:57-60` (`needs-input` set_by and cleared_by).
  - `:84` (`occupied_by`).
  - `:153-159` (release, and the loop_guard that counts releases).
  - 33GOD-157, Done-means items 2-3 ("rejoins the normal flow").
- **Fix:** Say in the AD that the park is one write: move the ticket to Todo, keep `lifecycle:triaged`, add `needs-input`, and journal it as `stop.park`, not `orphan.release`. Resume is then just a dispatch candidate on the next tick, since a Plane edit triggers `krebs watch` within about 60 s, and it never counts as a release. Also say that only the operator, or an explicit operator answer relayed by a PM, lifts a Stop park, and amend `cleared_by` to match.

  Add one more line saying the trigger is level-based: "the latest ended turn on the correlation is `cancelled_by_operator`, read from Candystore at release, triage and review time". Then a park still happens when the `krebs watch` event path missed the event. 33GOD-157 already says this, but the AD does not.

### M2. AD-4's id formula differs from the code and is unsafe for correlation-targeted cancels

- **Problem:** The spine gives `uuid5(namespace, <target id>:<verb>)`. The code and Holocene's guide use `uuid5(NAMESPACE_URL, "bloodbank:agent.invocation.cancel:<invocation_id>")`. A second surface built from the spine would mint different ids, so cross-surface dedupe would fail.

  Worse, the gateway also accepts a correlation-only cancel. A Krebs ticket correlation is constant per ticket, so an AD-4 id derived from "the target" would be the same for every later Stop on that ticket. The gateway journals the first outcome under that id, dedupes every later one and publishes nothing new. Each later Stop is silently dropped, which breaks AD-4's own "never silently dropped".
- **Evidence:**
  - `contract.py:116-124` (`cancel_command_id`) and `invocation-control.ts:72-77`.
  - `contract.py:127-145` (`cancel_target_key` includes `target_correlationid`).
  - `contract.py:299-310` (a correlation-only cancel is valid).
  - `adapter.py:2564-2581` (journal dedupe that republishes nothing).
  - `adapter.py:2657-2672` (a correlation match picks one turn).
  - `lifecycle.v2.yaml:143` (`ticketCorrelationId(board, ticket)`).
- **Fix:** Make AD-4 cite `contract.cancel_command_id` as the one derivation. In AD-7 or the Conventions, require that an operator cancel names `invocation_id`. A `target_correlationid`-only cancel is not a surface command: it selects one turn, and it is not a request or ticket cancel.

### M3. Brownfield operator commands contradict AD-4 and the Identity convention

- **Problem:** AD-4 binds "every command an operator surface emits". Holocene's own harvest command mints random ids. It also sends `actor.agent_id=holocene` with no `actor.type=operator`, against the `operator:<surface>` convention. Review feedback sets `actor.agent_id` to the author's name, and the Farm uses `farm:<email>`. Because the actor is the only "who stopped it" signal (AD-7 comment, AD-9) and drives the Deferred revisit trigger, attribution formats need to agree.
- **Evidence:**
  - `holocene/apps/api/src/transcript-harvest.ts:143-154` (`randomUUID()` for the command and the correlation; `--actor-id holocene`).
  - `bloodbank/services/agent-hooks/core/review_feedback.py:70`.
  - `farm-command-bridge/main.py:355`.
- **Fix:** Either scope AD-4 and the Identity row to agent-work commands, or file a HOLOC ticket to derive the harvest id deterministically and set `--actor-type operator --actor-id operator:holocene`. Also widen the convention to `operator:<surface>[:<human>]` so that Farm and review attribution fit it.

### M4. AD-6 is still unimplemented on the start lane, which AD-2 routes operator commands through

- **Problem:** The cancel lane answers an unknown target with `cancel_rejected unknown_target`. On `invocation.start`, an unresolvable `target_agent_id` raises `RouteInvalid` before the claim, so `record is None`, and the handler only logs and terminates. That is exactly the gap AD-6 names under "Prevents". AD-2 sends judgement verbs from surfaces (voice, Telegram) as `invocation.start`, so a misspelt desk gets no answer.
- **Evidence:**
  - `adapter.py:1293-1297` (resolve before the claim).
  - `adapter.py:1572-1590` (`record is None`, then log and `term()`).
- **Fix:** Add `Implementation: BB-<n>` to AD-6 for the start lane: claim and publish `invocation.failed` with `error_code=unknown_target` for operator-issued starts. Until that ships, mark AD-6 as cancel-lane only.

## Low

### L1. AD-5 was rewritten in place without an amendment marker

- **Problem:** The old Rule said "A global concurrency cap ... is a Krebs knob", and the new AD-8 contradicts it. The memlog records the amendment, but the spine body does not.
- **Evidence:** `git diff` of the spine at line 71, and memlog line 24.
- **Fix:** Add "(amended 2026-12-04: cap ownership moved to AD-8)" to AD-5.

### L2. Every accepted cancel parks the ticket, whoever sent it

- **Problem:** `cancelled_by_operator` is emitted for every accepted cancel, whatever the actor. Combined with AD-7 and AD-9, an agent's or Crank's cancel parks the ticket until a human acts, so there is no cancel-and-retry. That is a sound choice, but it is implicit, and the code's name invites someone to gate on the actor later.
- **Evidence:** memlog line 20, and `adapter.py:145-158`.
- **Fix:** Add a Conventions row: "`cancelled_by_operator` = stopped by a cancel command (any actor; who is in `cancelled_by`); any cancel parks; retry = Stop + resume."

### L3. AD-8 does not settle how Krebs WIP and the per-profile cap interact

- **Problem:** A polish scope gets 4 WIP slots, plus a board turn, all sent to one scope owner. The gateway allows 3 turns per profile, so the extra turns wait in the gateway queue while holding Krebs slots (queues of up to 55 minutes have been measured).
- **Evidence:** `lifecycle.v2.yaml:83,146`, and `~/.hermes/config.yaml:632`.
- **Fix:** State the precedence in one line. Either queuing is accepted, or Krebs per-scope WIP must be at most the gateway's `max_inflight_per_profile` minus 1.

### L4. The operational envelope omits the Stop's runtime expectations

- **Problem:** The Structural Seed says nothing about the Stop's answer latency (8.2 s measured), what a Stop does during a gateway restart or drain (intake is frozen for about 6 minutes, and a `retry` interrupt redelivers the turn), or that Candystore is a hard dependency of AD-7 (when it is unreachable, Krebs touches nothing).
- **Evidence:**
  - memlog line 18.
  - `~/.hermes/config.yaml:631-657` (`shutdown_interrupt: retry`).
  - `lifecycle.v2.yaml:151`.
- **Fix:** Add one sentence on each to the Structural Seed.

### L5. The memlog does not record the Q4 deletion or the authority for it

- **Problem:**
  - `~/.local/state/attic/delonet-director-retired-2026-12-03/` is already gone, but no `(event)` line records the deletion.
  - The delegation quoted in memlog line 19 covers "stop-button tradeoffs". 33GOD-155 item 4 says deleting this state "is reserved for you".
  - 33GOD-155 is still in Todo with `lifecycle:needs-input`.
- **Evidence:** memlog lines 19 and 26; `ls` of the attic path returns "No such file"; `px show 33GOD-155`.
- **Fix:**
  - Add an `(event)` line for the deletion.
  - Record whether the delegation was untagged (Jarad's own words) and that it covered item 4. If it did not, list that under Needs Jarad.
  - Comment the answers on 33GOD-155 and close it.
