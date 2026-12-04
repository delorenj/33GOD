# krebs tick

The Krebs lifecycle v2 dispatcher ([spec](../spec/lifecycle.v2.yaml), [explainer](../docs/lifecycle.md)). It is the only thing that moves a ticket from Todo to In Progress. Candybar runs it every 10 minutes as the backstop ([`../.candybars/krebs-tick.candybar.toml`](../.candybars/krebs-tick.candybar.toml)), and `krebs watch` ([`../deploy/krebs-watch.service`](../deploy/krebs-watch.service), [ADR 0002](../docs/adr/0002-event-driven-runs.md)) runs it for one board when a Plane ticket is edited or an agent turn ends.

```bash
node ~/code/33GOD/krebs/bin/krebs.mjs status --board PX         # what is happening, and when each ticket moves
node ~/code/33GOD/krebs/bin/krebs.mjs coverage --repo ~/code/foo  # does this repo's linked board have a scope?
node ~/code/33GOD/krebs/bin/krebs.mjs tick --dry-run            # read-only plan, every scope
node ~/code/33GOD/krebs/bin/krebs.mjs tick --dry-run --board TOLT --verbose
node ~/code/33GOD/krebs/bin/krebs.mjs tick --json               # what Candybar runs (live)
cd ~/code/33GOD/krebs && npm test                               # node:test; disposable real Git plus provider fakes
```

It has no dependencies and no install step. It reads Candystore at `KREBS_CANDYSTORE_URL` (default `http://127.0.0.1:8683`) to tell whether an agent turn is live. It loads Pilot's Plane client from `../pilot/src` and the bloodbank n8n package's built `dist/` from `../bloodbank/integrations/n8n-nodes-bloodbank`. `KREBS_PILOT_DIR` and `KREBS_BLOODBANK_N8N_DIR` override those paths. If `dist/` is stale, rebuild it there; Krebs takes the routing, the command ids, the delegation prompt and the envelope from it.

## Observation intake (33GOD-151 first slice)

The public [observation contract](delivery/OBSERVATIONS.md) exposes `krebs delivery ingest|validate-observation|read-observation|read-snapshot|observation-schema`. It retains valid unknown/incomplete producer evidence, exact bytes and stable candidate associations. Exit 0 is observation success, **never** completion, integration, cleanup or dispatch authority. This intake requires no accepted-handoff producer, registry/provider call or manual enrollment.

The prior completion prototype is retained safely as **dark, NOT READY source**: no public CLI/help/usage route or import from the observation dependency closure. Existing prototype regressions use a test-only driver, not an optional public feature. Ordinary orphan repair, triage, review, owed publication, slot accounting, tick/status/watch and Candybar remain unchanged. Full accepted authority, recovery, integration, cleanup, consumer enforcement and installed activation remain unfinished.

## What one tick does

For each scope, in agent-id order:

1. **Owed publishes.** A dispatch whose publish failed on an earlier tick is republished with the same command. The tick republishes only while the ticket is still In Progress with no `lifecycle:review` and no hold label. The command is replayed from the journal byte for byte, because the gateway rejects a reused command id whose envelope digest differs. After 24 hours the tick drops the dispatch and reports it.
2. **Repairs.** It removes `lifecycle:review` from tickets that are not In Progress, and `agent:working` from Done and Cancelled tickets. Each repair is one delta label write.
2b. **Orphans** (spec `orphans`, 33GOD-93). A ticket unchanged for 30 minutes that holds a slot (In Progress, no `lifecycle:review`, no hold label, not an epic) or carries `agent:working` is checked against Candystore (`GET /events`, by the ticket correlation id, plus recent worker activity in a worktree named for the ticket; `tick/liveness.mjs`). With no live turn, a slot holder is released to Todo (one write: Todo and `-agent:working`, then one comment), and any other ticket loses its stale `agent:working`. A ticket already released twice in 7 days gets `+agent:failed` instead. **Provider outage:** when the latest ended turn failed with `error_code` `provider_unavailable` (the gateway's code for a turn the model provider could not serve; the classified reason is in `failure_data.failure_reason`), the release is journaled with `cause: "provider_unavailable"`, is not counted toward that limit (`releaseCounts` skips it), never leads to `agent:failed`, and its comment says the model provider was unavailable and the ticket is back in line. `krebs status` explains such a ticket as a provider outage. Caps: 2 releases per scope, 12 per tick, 30 label removals per tick. Candystore unreachable means the ticket is left alone with a warning. Released tickets count as Todo for the rest of the tick, so their slots refill at once.
3. **Slots.** `occupied` counts In Progress tickets that carry neither `lifecycle:review` nor a hold label. `free` is `plane.wip` (default 2) minus `occupied`, and never goes below 0. A scope over its limit drains: nothing is dispatched and nothing is evicted.
4. **Dispatch.** A candidate is a Todo ticket that carries `lifecycle:triaged`, has no `agent:working`, no hold label and no `epic`/`epic:*` label, and has no `blocked_by` relation to a ticket outside the completed and cancelled groups. Candidates are ordered by `sort_order`, then priority, then sequence id. For each pick, the tick re-reads the ticket live and checks the guard again. It then makes one Plane write (In Progress, `+agent:working`, and `start_date` if none is set) and publishes `bloodbank.agent.invocation.start` with reason `ticket-delegation` to the scope owner.

The command id is `fleetCommandId(dispatchId, "delegateTicket", agent)`, where `dispatchId = uuid5("krebs:dispatch:<board>:<ticket>:<updated_at before the write>")`. A retry of the same dispatch reuses the id. A later re-dispatch of the same ticket, for example after a SENT BACK, gets a new one.

6. **Triage** (spec `catch_up.triage`), after every scope has been repaired and dispatched. Krebs is the only triage sender: the n8n Ticket Triage lane was retired on 2026-11-18 (ADR 0001). A candidate is a Todo ticket in scope with no `lifecycle:triaged`, no hold label, no `agent:working`, no `epic`/`epic:*` label, and `updated_at` more than 10 minutes ago. Per scope one candidate is kept (one board turn per scope per tick, shared with review turns, alternating: after a triage turn the scope's oldest review goes first, after a review the oldest triage); across the tick triage turns come before reviews, oldest first, and 6 are published; the rest are listed as `capped`. Before a candidate takes the scope's turn, Candystore is asked whether a turn is already queued or running on it (the gateway's `agent.invocation.queued`, whoever sent it); if so it is skipped and the next oldest gets the turn, up to 3 checks per scope (ADR 0001). Each is re-read live (and re-checked) and then gets one `bloodbank.agent.invocation.start` with reason `ticket-grooming`: the Fleet node's `groomTicket` command, with `groomingPrompt` and the same context keys, routed by `resolveFleetAgentForBoard`. **Krebs writes nothing to Plane for triage**; the pickup chip sets `agent:working` when the invocation starts. A ticket gets at most 3 triage turns per episode (since it entered its Todo state, was created in it, or lost `lifecycle:triaged`), 30 minutes apart, then it is parked (step 7b).

The triage command id is `fleetCommandId(uuid5("krebs:triage:<board>:<ticket>:<updated_at>:triage"), "groomTicket", agent)` and `observedAt` is the ticket's `updated_at`, so a retry is byte-identical. A published command is journaled as `triage.publish`; a ticket version with an `ok` entry is never triaged again, and a failed publish is retried on the next tick. If the triage turn leaves the ticket unchanged, `updated_at` does not move, so it is not re-triaged; any edit makes a new version (after another 10 quiet minutes). `--dry-run` lists the planned triages (`triage catch-up:` per scope in the summary, `triage`, `triageCapped` and `triageSeen` in `--json`) and publishes and journals nothing.

7. **Review turns** (spec `catch_up.review`), in the same pass as triage catch-up. A candidate is an In Progress ticket with `lifecycle:review`, no hold label, no `agent:working`, no `epic`/`epic:*` label, and `updated_at` more than 30 minutes ago. It competes with triage candidates for the scope's one board turn (alternating, as above). The same Candystore check picks it (a live or unknown turn skips it), and it is re-read live before the publish. It then gets one `bloodbank.agent.invocation.start` with reason `ticket-review` and `dispatcher: krebs-tick` to the scope's PM, carrying `reviewPrompt` (judge each criterion on evidence; end with `px close`, `px release -m "returned: …"` or `px attention`). Krebs writes nothing to Plane. The command id is `uuid5("krebs:review:<board>:<ticket>:<updated_at>:<attempt>")` through `fleetCommandId(…, "reviewTicket", agent)`; a review with no verdict is sent again after 3 hours, at most 3 attempts per episode (since `lifecycle:review` was last added; the count is per ticket, not per version, because the pickup chip rewrites `updated_at` every turn), then the ticket is parked (step 7b). Journal action: `review.publish`.
7b. **Loop guard** (spec `catch_up_attempts`, `tick/episode.mjs`, `tick/turns.mjs`). Before a triage or review candidate is picked, a ticket that already has a published turn of that kind in the last 7 days has its activity log read (`GET …/issues/<id>/activities/`, cursor followed) to find the start of its episode: the latest of `lifecycle:review` added (review), a state change into the current Todo state, creation, or `lifecycle:triaged` removed (triage), or any hold label removed (both). Turns Krebs sent since then are the attempts: send the next one if the gap has passed (3 h review, 30 min triage), wait inside the gap, and at 3 **park** the ticket. A turn that ended `provider_unavailable` is no attempt (read from Candystore through the liveness probe's `outageIds`): it never counts toward the 3, though the retry gap still runs from it. A park is one `+agent:failed` write and one comment, made only after a live re-read passes the same guard the send would and Candystore shows no live turn; 12 per tick at most; journal action `loop.park`. An unreadable activity log means no send and no park, plus a warning. Why not `updated_at`: the pickup chip writes the ticket twice per turn (`agent:working` on, off), so the version changes every turn and a version-keyed count never passes 1 (33GOD-33: 50 review turns in 42 hours; HEYMA-39: 12 triage turns in 8 hours).

Every hold label stops all of the above. `lifecycle:human` (the owner took the ticket by hand) also keeps the ticket out of the orphan sweep and its liveness probe: Krebs reads it and writes nothing.

## Scopes

Scopes come from `~/.hermes/agents-registry.yaml`, one per row that has a `plane:` block, with these exceptions:

- **No board id.** A row whose plane block has no `project_id` is not a scope.
- **Advisory.** A row with `board_scope: advisory` is not a scope.
- **Retired.** `flume retire` turns bloodbank off and removes the plane claim, so a retired row has no plane block left. A row whose `status` or `employment` is `retired` or `suspended`, or that has `retired: true` or a `retired_at`, is also skipped.
- **Not fleet-addressable.** The tick applies the same checks as the n8n Fleet node and the gateway: `profile_name` is set, `bloodbank.enabled` is true or absent, `gateway_scope` is `fleet`, and `target_agent_id` equals the row id.
- **Fenced (best effort).** The tick reads `<project_path>/.project.json`. If `execution.mode` is present and is not `legacy`, the row is skipped. A missing or unreadable manifest counts as legacy. A row whose `project_path` is a parent repo is judged by the parent's manifest. For example, `tolt-pm` points at `~/code/tolt`, not at the game submodule.

On a shared board, each ticket is routed by `resolveFleetAgentForBoard`, the same resolver the n8n Fleet node and pickup chip use (`scope_label`, then `scope_default`). Krebs and the chip therefore always agree on which scope owns a ticket. Unlabelled TOLT intake belongs to `tolt-pm`.

Row knobs: `plane.wip` (non-negative integer, default 2) and `plane.review` (when `true`, handback is `lifecycle:review`; otherwise the ticket is closed Done). The handback rule and the registered PM recipient's delegation instructions are appended at the shared Krebs dispatch prompt boundary (`tick/prompt.mjs`): PMs supervise coding workers and independent reviewers rather than editing code or taking over the Todo-to-In Progress transition. This applies to all Krebs boards, not just HOLOC. The base prompt is Bloodbank's `delegationPrompt`; the retired n8n delegation lane retains a separate call to that base helper only as a refusal path, and is not an active implementation producer. No Bloodbank source or runtime changes are needed. The current registry's other covered role is `director`; its role contract does not forbid code edits, so no other role-specific exception is inferred. When the scope's repo commits a `.launch.yaml` with `mode: polish`, the scope runs more lanes: `max(plane.wip or 2, polish.wip or 4)`; the declared mode is carried on the scope as `mode` and shown in status headers (`mode:polish`, `mode:launch`) when it is not the default.

### Coverage: which boards have a scope

`krebs coverage [--board KEY] [--workspace W] [--repo PATH] [--json]` is read-only (no Plane write, no NATS, no journal, no lock). It reads the registry, then reads each still-uncovered board once on Plane: an archived or deleted board is `exempt`, and a board whose only owner is retired is `exempt` with a `flume rehire` hint, so pj never hires for a dead board (`KREBS_COVERAGE_NO_PLANE=1` skips the Plane read). It answers, per board, from the same `scopesFromRegistry` and the same exemption constants the tick uses (`tick/coverage.mjs`):

- **covered**: a scope owns the board; the agent is named.
- **exempt**: Krebs never owns it, with the reason: a client workspace (`CLIENT_WORKSPACES`), an exempt board (`EXEMPT_BOARDS`, TIKT), `plane.krebs: false`, a fenced repo, and, for `--repo` (judged from `.project.json`), a non-Plane provider, an unlinked board, or a project whose `status` is not `active`.
- **uncovered**: eligible and nobody owns it. `flume hire pm --yes --skip-telegram` in the repo appends the registry row; pjangler's `fleet.krebs-scope` rule does that (`pj migrate fleet.krebs-scope`, and `pj init` runs it as an optional phase) and re-runs coverage to confirm.

`--board KEY` takes an identifier or board id; a bare key has no workspace, so only `--repo` can tell a client board from an unowned one. With neither flag it lists every board the registry's plane blocks name. Exit 0 whatever the answer (the status says it), 1 when the registry cannot be read, 2 for a usage error. `--json`: `{ ok, entries: [{ board, boardId, workspace, status, agent, agents, reason, repo?, projectId?, rows? }] }`.

## Journal

`~/.local/state/krebs/tick-journal.jsonl`, relocated by `KREBS_STATE_DIR`, or `--journal`. Each action writes one line: `repair`, `orphan.release`, `orphan.unstick`, `orphan.fail`, `loop.park`, `triage.publish`, `review.publish`, `dispatch.intent` (which carries the full command), `dispatch.write`, `dispatch.publish`, `dispatch.dropped`, plus one `tick` summary line. A failed write whose outcome is unknown (a timeout, a 5xx) is left pending without verification. The next tick publishes only if the write is actually on the ticket. `tick.lock` in the same directory keeps a hand-run tick, a `krebs watch` board run and the scheduled tick from overlapping; a tick waits up to 45 s for a held lock before it reports `busy`. A dry run never writes the journal.

## Watching the pipeline

`krebs status` answers "what is happening on my board, and when will each ticket move?". It is read-only: no Plane write, no publish, no `tick.lock`, no journal line. It runs the tick's own dry-run plan (`runTick` with `dryRun` and an `inspect` hook, so triage eligibility, dispatch order, slot math, blockers and orphans are the tick's decisions, not a copy) and adds Candystore's live turns and a projection of the next ticks.

```bash
krebs status                       # every scope; idle and fully parked scopes collapse to one line
krebs status --board PX            # one board, every Todo / In Progress ticket
krebs status --board PX --json     # the same data as a stable object
krebs status --ticket PX-12        # one ticket, any lane: stage, why, ETA, turn history, journal trail
```

Per scope it prints: the header (board -> agent, WIP occupied/limit), the last tick and its result (the journal's last `tick` line), the next tick (an estimate); **in flight now** (turns Candystore says are queued or running, with how long); every ticket with a **stage**, the **reason** in plain English and an **ETA** for its next transition; the last 10 journal actions; and, when nothing is running, one **why nothing moved** line.

Stages: `waiting: quiet window`, `waiting: agent activity`, `next for triage`, `queued for triage #n`, `triage in flight`, `triage already sent` (a version the tick already triaged and that is still untriaged: edit it), `ready to dispatch`, `waiting for a WIP slot behind <slot holders>`, `blocked_by <ticket>`, `in progress (delegation running 12m)`, `in progress: no live turn` (orphan release ETA), `in review: waiting for quiet` / `review turn queued` / `turn already sent`, `held: <label>`, `epic: never dispatched`, `agent:working` with no live turn. `--ticket` also shows `backlog` and `done`.

### Timing: what fires when

| What | When | Notes |
|---|---|---|
| The tick | every 10 minutes on the mark (`:00 :10 :20 ...`), Candybar `krebs-tick` (the backstop), and per board on events: `krebs watch` runs `krebs tick --board <id> --trigger plane-edit\|turn-ended\|quiet-window` 60 s after the last Plane edit of a burst, 8 s after an agent turn ends, or when a quiet window ends | everything below happens inside a tick run; the journal line records the `trigger` |
| Triage eligibility | Todo, no `lifecycle:triaged`, no hold label, no `agent:working`, not an epic, `updated_at` older than 2 minutes (`board_turns.triage_quiet_seconds`) | any edit (a comment, a label, a move into Todo) restarts the 2-minute clock |
| Triage throughput | 1 board turn per scope at a time (none while one is queued or running for the scope: Candystore, `board_turns.per_scope`), 1 sent per scope per run, 6 per run across scopes, oldest `updated_at` first | the one turn is shared with review and alternates with it, so a review can take a triage turn's place; a turn end starts the next run, so triages chain back to back (about 5 minutes each) |
| Triage turn | starts at the tick, ends when the agent adds `lifecycle:triaged` (or `needs-input`) | minutes; the ticket cannot be dispatched until it ends |
| Dispatch | the first tick after `lifecycle:triaged` lands, into free WIP slots (`plane.wip`, default 2), in Todo order | a full scope waits for a handback, a hold label or Done |
| Review eligibility | In Progress + `lifecycle:review`, no hold, no `agent:working`, quiet 30 minutes | then 1 board turn per scope per tick as above; resent after 3 h, at most 3 times per handback, then parked with `agent:failed` |
| Orphan release | In Progress holding a slot (or any `agent:working`), quiet 30 minutes, no live turn in Candystore | back to Todo; a second release in 7 days becomes `agent:failed` (a release after a `provider_unavailable` turn is never counted) |

With `krebs watch` alive, N untriaged tickets dropped into Todo at once on one scope, assuming idle agents: the first triage starts about 2 to 3 minutes after the drop (60 s debounce, then the 2-minute window), and each next one starts when the previous turn ends (about 5 minutes each), so the last starts about 3+5(N-1) minutes after the drop. A triaged ticket dispatches into a free slot on the run that its triage turn's end starts. Without the watcher (service down) the old tick-only numbers apply: the first triage starts at the first tick after the window (up to 10 minutes) and one more every 10 minutes, so the last starts 10N to 10N+10 minutes after the drop. Each ticket is dispatchable one tick after its own triage ends, so the last is dispatched about 10N+20 minutes after the drop (when a slot is free). N = 8: about 90 minutes to finish triage and 100 to dispatch the last one. Already-triaged tickets skip the queue and go at the next tick while slots are free. The PX drop of 2026-11-20 (5 untriaged, 2 triaged): dispatch of the triaged pair at the next tick, triage of the five at +10 min steps, the last one ~72 minutes after the drop.

### `--json` shape (version 1)

```text
{ version: 1, generatedAt, estimates,
  tick: { everyMinutes: 10, last: {at, finishedAt, ok, scopes, dispatched, triaged, reviews, repaired, errors} | null,
          overdue: bool, nextEstimate },
  candystore: { ok, error, url },
  registry, journal,
  scopes: [ { board, boardId, agentId, scopeLabels, wip, mode, occupied: [key], free, overLimit, reviewRequired,
              idle: bool,                       // no Todo / In Progress ticket at all
              inFlight: [ {key, title, kind, reason, state: running|queued|detached|sent, since, runningMinutes, invocationId} ],
              idleReason: string | null,        // set when inFlight is empty
              tickets: [ {key, title, lane, state, labels, updatedAt,
                          stage, stageLabel, reason,
                          eta: ISO | null, etaNote: string | null,    // an estimate; null = depends on something else
                          queuePosition: n | null, blockedBy: string | null} ],
              counts: { <stage>: n },
              recent: [ {ts, ageMinutes, action, key, ok, detail} ],  // last 10 journal actions of this agent
              warnings, errors } ],
  ticket?: { ...row, scope, journal: [...], turns: [ {invocationId, reason, queuedAt, startedAt, endedAt, outcome, detachedAt} ] } }   // --ticket only
```

`stage` is one of: `ready`, `wait-slot`, `blocked-by`, `triage-next`, `triage-queued`, `quiet-window`, `triage-seen`, `triage-inflight`, `turn-inflight`, `working`, `in-progress`, `in-progress-idle`, `review-wait`, `review-inflight`, `review-sent`, `review-working`, `held`, `epic`, `other-lane`, `backlog`, `done`, `cancelled`. Exit code 0; 2 for a usage error. Candystore unreachable is reported under `candystore` and in the text, never a crash; stages then say they cannot tell.

### How accurate are the ETAs?

They are projections, marked `~`. A ticket with agent activity on it in the last 30 minutes (a review turn that just ended, a worker in its worktree) is skipped by the tick as "turn live" without using the scope's turn, so its ETA waits for the end of that quiet window (`waiting: agent activity`); status asks Candystore for this on every ticket in the board-turn pool. With `krebs watch` alive, a board turn is projected for the moment its window ends (the watcher re-arms the board for a Plane quiet window and for an agent-activity window alike) or 8 s after the scope's previous board turn ends (assumed 5 minutes long); without it, every tick is assumed to fire on the 10-minute mark. Either way they assume nobody edits a ticket meanwhile (an edit restarts its quiet window), turns end quickly, and the 6-per-tick cross-scope cap does not bite (on a busy tick a scope can lose its turn to older tickets elsewhere). A dispatch needing a slot has no ETA: it depends on when a running turn hands back. `blocked_by` is only read for tickets the dispatch walk reaches, so a ticket behind a full scope shows `waiting for a WIP slot` until a slot opens, then its blocker.
