# Claude Code desks: running ticket turns on the Claude subscription

Status: design, 2026-12-05. Operator decision (Jarad, 2026-12-05): Claude may do board work, but only through a real Claude Code session driven in a zellij pane, never as a raw model route for another agent. This supersedes the 2026-09-05 "terminal injection is OUT" note on 33GOD-58. Ticket: 33GOD-58.

Level (belsky-doctrine): implementation turns on every Krebs-driven board can run on a Claude Code desk pane. TOLT is the first user.

## Why not intercept model requests

Not workable. Here is what breaks for an agent-loop caller like Hermes:
1. Tool calls. Hermes sends its own tool schemas and expects tool_calls with ids back, then sends role:tool results on the next request. Claude Code in a pane runs its own tools and cannot return Hermes' calls. If you made it reply with JSON tool calls, you would have two agents acting on the box, and parsing would be fragile.
2. History. Each step of the Hermes loop resends the whole conversation (system prompt plus up to hundreds of thousands of tokens). A pane holds its own session and cannot take that in through its input box. The two contexts drift apart after either side compacts.
3. Streaming and timeouts. The pane only gives final text when Claude Code stops, so the stream would have to be faked as one chunk. A pane turn takes minutes, while the timeout chain allows about 2 minutes (gateway stream deadline 95 s, client 110 s, Caddy 115 s, Cloudflare 125 s). Requests would time out, and the gateway's retry and fallback ladder would start duplicate pane turns.
4. Concurrency. Every in-flight request, including Hermes subagents across 23+ desks, needs its own pane. Hermes sends no session key to tie a request to a pane.
5. Cost. A Hermes turn takes 20 to 80 model steps. Each step would become a full Claude Code turn with its own large system prompt.
6. Token accounting. The pane returns no usage block, so the hermes token's ledger (bloodbank.llm.usage.recorded) would show zeros or guesses. The real spend would land on the claude-code token, which skews the allowance gauges.
7. Network. The gateway runs on the cloud VM (aai-cloud), so the relay on big-chungus would need a tunnel back in.
8. Policy. Hermes would still be the agent and Claude would still be its model. That is exactly what commit 25485c00 rules out ("Hermes is not Claude Code"). INV-TOK-09 would not notice, because the relay channel is not provider=claude, so the guard would be defeated silently.

## Why whole ticket turns work

This works, because a whole ticket turn needs only a prompt in and a handback out, and that matches how Claude Code runs.

What exists:
- Krebs (/home/delorenj/code/33GOD/krebs/tick/run.mjs) is the one dispatcher. It sends bloodbank.cmd.agent.invocation.start for the delegation, grooming and review turns. Each command carries the prompt and a context block (reason, ticket_key, board_id, repo) and has a deterministic command id. Krebs keeps a journal and checks liveness through Candystore (liveness.mjs). krebs watch reruns a board when a turn ends. Krebs also already handles provider_unavailable outages.
- The hermes-gateway adapter (/home/delorenj/code/33GOD/bloodbank/services/hermes-gateway) is the reference executor: lifecycle events (queued, started, progressed, completed, failed, detached), the context echoed back, an at-most-once journal, a per-turn wall clock and the BB-77 cancel lane.
- Claude Code hooks already publish conversation.turn.started with prompt_text and conversation.turn.completed with the final reply (agent-hooks/clients/claude.py). ASM tracks agent state and pids.
- `pj crank panes --json` (checked live) maps each pane to its pid, Claude session id, cwd and busy or idle status.
- zcrank-send types tagged text into a pane only after checking the screen, and also handles /compact and /exit. zcrank.py has dump, classify and last_response. crank v2 (pj crank attach/fire, crank-pane) pokes stalled panes.
- The standard launcher is op run --env-file ~/.agents/providers/automaticai/claude-code.env.op -- claude --settings ... --dangerously-skip-permissions.
- Claude five-hour and weekly allowance figures are already collected (collect-allowances.py).

What is missing:
1. An executor that consumes the command, starts and owns the pane, publishes the lifecycle events, decides when the turn ends and closes the pane.
2. A routing split. Today the Hermes adapter takes the whole start subject and closes an unroutable target with a published failure, which would race a second consumer.
3. Krebs only accepts registry rows with profile_name and gateway_scope fleet. Its watch.mjs and liveness.mjs only trust turn ends from service bloodbank-hermes-gateway.
4. An executor choice in Krebs (per scope and per turn reason) with a capacity gate and a fallback to Hermes.
5. A prompt for a coder. Today's delegation prompt tells a PM to delegate the coding to someone else.
6. A rule for when an interactive turn is done. A Stop event is not the same as done.
7. A dedicated zellij session so desk panes never share space with the operator's Workspace panes.
8. A fix for ASM session ids, which have been broken since 2026-09-13 (BB-33, still Todo).

## Design

Level: implementation turns on every Krebs-driven board (47 registry rows with a plane scope) can run on Claude Code desk panes. TOLT is the first user. This is one level up, and no further: not every CLI or terminal backend.

The design is one executor, chosen by Krebs, and it is not a second dispatcher.
(a) Krebs owns the dispatch atom. A registry row knob next to plane.wip, `executor: {delegation: claude-pane}`, sends only implementation turns to a desk. Triage and review stay with the Hermes PM, so the reviewer is never the implementer. At dispatch Krebs checks a capacity gate: a free desk slot plus Claude five-hour and weekly allowance under a threshold. If the gate is closed, the same turn goes to the Hermes PM as it does today. A desk turn gets a coder prompt with the same handback rule.
(b) Bloodbank gets a new services/pane-gateway beside hermes-gateway. It reuses the same contract and lifecycle builders, and the Hermes adapter skips any command whose executor is not Hermes before claiming it. It runs on big-chungus as an event-driven user service with no clock.
(c) Each turn starts a fresh claude process in a new pane in a dedicated detached zellij session, 'Desks', with one tab per board, in the scope's project_path. It uses the standard launcher, a separate token `claude-code-desk`, and --dangerously-skip-permissions. The prompt goes in as the launch argument, so nothing is typed. That answers both findings behind the 2026-09-05 "terminal injection is OUT" decision on 33GOD-58: backticks executed in a shell, and Enter selected a permission option.
(d) The executor publishes queued and started with the ticket context, finds the session by pid and start time, and reads the final reply from hook-hub's turn.completed. The turn ends on Stop plus idle plus a handback on the ticket, or on the wall clock, or when the pane is gone. It then publishes the answer and completed or failed (a rate limit is reported as provider_unavailable) and sends /exit. Cancels are honoured.
(e) Each desk pane gets a crank binding when it starts, so a desk that stops early gets poked through zcrank-send. That is the only typed input.

The handback stays px. Krebs watch then sends the tolt-pm Hermes review turn as it does now.

## Build steps

- 1. 33GOD root: record the operator's new decision, which supersedes the 2026-09-05 'terminal injection OUT' on 33GOD-58. Open a root epic. Add [candidate.claude-desk] to /home/delorenj/code/33GOD/features.toml, requiring dispatch, pane.topology, pane.input, agent.session, agent.state and project.identity.
- 2. client-portal: mint a `claude-code-desk` gateway token. It is a Claude Code consumer, so it passes INV-TOK-09. Give it its own scope and reserve so desk turns fall off the Claude subscription before the operator's own sessions do, and so its usage is counted separately.
- 3. bloodbank: add an `executor` field to the start command schema (or give it its own subject). The Hermes adapter acks commands whose executor is not Hermes before claiming them, with no events. Add tests.
- 4. bloodbank: build services/pane-gateway MVP. It consumes the command; spawns the pane in the 'Desks' session with the prompt as the launch argument; finds the session by pid and start time (pj crank panes for now); publishes queued and started with context; follows hook-hub turn.completed; ends on Stop plus idle plus a ticket handback, the wall clock, or the pane being gone; publishes the answer and completed or failed (rate limit as provider_unavailable); sends /exit. It also needs a journal keyed by command id, a cancel lane and a user systemd unit.
- 5. krebs: add the registry executor knob (delegation only), the capacity gate (desk pool cap plus Claude allowance) with fallback to the Hermes PM, and the coder prompt variant in tick/prompt.mjs. Accept bloodbank-pane-gateway in watch.mjs and liveness.mjs, and show the executor in krebs status.
- 6. crank (provisional homes: pjangler src/crank and delorenj/agents jev-clairic): attach a crank binding to every desk pane when it starts. The officer brief carries the desk's handback rule.
- 7. tolt root: turn it on in the tolt-pm row for delegation only. Prove the seam on one repo:game ticket: Krebs dispatch, then desk pane, then px handback, then a krebs watch turn-ended, then the tolt-pm review turn on Hermes, then close. Leave it on. Other boards opt in with a one-line registry edit.
- 8. Later, per I-9: move pane calls from zcrank-send and raw zellij actions to terminal-driver, and the session lookup from pj crank panes to asmctl, once those owners ship and pass a live differential.

## Risks

- Pane count and machine load: each desk is a Claude Code process plus its tool children (Godot builds). 47 boards at WIP 2 could ask for 94 panes. Start with a global desk cap of about 3 and 1 per scope, and run builds through heavy.
- Claude subscription: desks share the five-hour and weekly limits with the operator's own Claude Code sessions. Gate dispatch on the allowance figures and give the desk token an earlier fallback. A rate-limited turn closes as provider_unavailable, so Krebs never counts it against the ticket.
- Failure detection: Stop does not mean done (Claude stops to ask questions), hook events can be lost, and ASM session ids are broken (BB-33 Todo). Use pid and start-time liveness, the Stop + idle + ticket-state rule, a wall clock and crank pokes. A dead pane or zellij crash ends as failed, and Krebs's orphan release takes it from there.
- Operator panes: desks run in their own zellij session. The executor types only into panes it started, checked by pid and start time, and the first prompt is a launch argument. If the operator types into a desk pane, treat it as a takeover: publish detached and stop managing that pane.
- First-run dialogs (folder trust, the bypass-permissions warning) can stall a fresh pane. Launch only in already-trusted project paths. When the screen classifier sees a dialog, fail the turn and never press Enter.
- Duplicate runs: a JetStream redelivery or an executor restart must not start a second pane for the same command. Journal command id to pane at claim, following the same at-most-once rule as hermes-gateway.
- Plane attribution: px writes from a desk pane carry whatever identity px resolves in that environment, likely the operator's, not tolt-pm's company identity. Set it in the desk environment or accept the attribution.
- Review independence: only implementation turns go to desks. If reviews were routed there too, the implementer could end up grading its own work.
- Decision drift: 33GOD-58's 2026-09-05 note rejects terminal injection. Record the operator's reversal so later agents do not undo this as a violation.

## Pieces that already exist

- Krebs dispatch, triage and review publishing: /home/delorenj/code/33GOD/krebs/tick/run.mjs (COMMAND_TYPE bloodbank.agent.invocation.start, resolveFleetAgentForBoard, journal, owed republish)
- Krebs prompts: /home/delorenj/code/33GOD/krebs/tick/prompt.mjs (dispatchPrompt carries a PM-only 'delegate the coding' clause; reviewPrompt)
- Krebs liveness and turn-end watch: /home/delorenj/code/33GOD/krebs/tick/liveness.mjs (GATEWAY_SERVICE, provider_unavailable outage path) and /home/delorenj/code/33GOD/krebs/tick/watch.mjs (turn ends accepted only from bloodbank-hermes-gateway)
- Krebs scope eligibility: /home/delorenj/code/33GOD/krebs/tick/registry.mjs (needs profile_name and gateway_scope fleet)
- Reference executor: /home/delorenj/code/33GOD/bloodbank/services/hermes-gateway (lanes in contract.py, at-most-once journal, wall clock, detach, BB-77 cancel, context echo); it consumes the whole bloodbank.cmd.agent.invocation.start subject and closes unroutable targets with a published failure
- Claude Code hook events with the final reply: /home/delorenj/code/33GOD/bloodbank/services/agent-hooks/clients/claude.py (turn.started prompt_text, turn.completed last_assistant_message)
- ASM: /home/delorenj/code/33GOD/bloodbank/services/agent-hooks/core/asm.py and asm.lua (working, tool_running, awaiting_human, idle, gone; session ids broken per BB-33)
- Provisional pane topology and session lookup: `pj crank panes --json` (pane, pid, sessionId, cwd, status; checked live)
- Pane input and screen reading: /home/delorenj/.agents/tools/jev-clairic/bin/zcrank-send (tagged, screen-checked, ZCRANK_SESSION selects the zellij session), zcrank.py (dump, classify, last_response), crank-pane (stall gate plus officer)
- Claude launcher env: /home/delorenj/.agents/providers/automaticai/claude-code.env.op (gateway base URL, claude-code token ref, auto/orchestrator); resurrection launcher /home/delorenj/.config/zshyzsh/zellij/scripts/agent-pane
- Claude-Code-only rule: /home/delorenj/code/client-portal/gateway/ops/aai.py (claude_code_only_problem, NON_CLAUDE_CODE_CONSUMERS), conformance/live.py INV-TOK-09
- Claude allowance figures (five_hour, seven_day): /home/delorenj/code/client-portal/gateway/ops/collect-allowances.py
- zdrive is not usable here: /home/delorenj/code/zellij-driver (pane registry, intent log, snapshots; no send or read verbs). features.toml makes terminal-driver (repo not yet created) the owner of pane.input and pane.topology
- 33GOD-58 (Backlog): its 2026-09-05 scope change says terminal injection is OUT and records the backtick and permission-dialog failures. Its ASM candidate resolution (core/agents.py, board.py) is built
