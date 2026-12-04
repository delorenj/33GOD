---
name: 'Operator control of agent work'
type: architecture-spine
purpose: build-substrate
altitude: initiative
paradigm: 'event-driven command/event (CQRS-lite): commands go to the owner of the state, every effect comes back as an event'
scope: 'How an operator surface (Holocene first) controls agent work over Bloodbank; retirement of the DeLoNET Director service and the Bloodbank portfolio domain'
status: final
created: '2026-12-03'
updated: '2026-12-04'
binds: [I-15, HOLOC-21, BB-77, 33GOD-155, 33GOD-157, 33GOD-158, 33GOD-159]
sources:
  - holocene/_bmad-output/planning-artifacts/holoc-21-director-controls-spec.md (superseded)
  - bloodbank/docs/portfolio-orchestration-contracts.md
  - holocene/CLAUDE.md (three-command rule)
  - bloodbank/services/hermes-gateway (BB-77 cancel lane)
  - krebs/spec/lifecycle.v2.yaml (orphans, holds)
companions: [initiatives.md I-15]
---

# Architecture Spine: operator control of agent work

## Design Paradigm

Event-driven command/event. An operator surface (Holocene, voice, Telegram) sends a **command** on Bloodbank. Exactly one component, the one that owns the state, consumes it. Every effect comes back as an **event**, which other owners react to and surfaces display. Nothing changes another component's state over HTTP.

```mermaid
flowchart LR
  H[Holocene<br/>client] -- "bb-emit, explicit click" --> BB[(Bloodbank<br/>BLOODBANK_COMMANDS)]
  BB -- "agent.invocation.start<br/>(judgement)" --> GW[hermes-gateway<br/>owns turns + lane slots] --> A[agent desk<br/>e.g. delonet-director]
  BB -- "agent.invocation.cancel<br/>(state change)" --> GW
  GW -- "agent.invocation.* events" --> EV[(bloodbank.evt.&gt; / Candystore)]
  EV --> H
  EV -- "cancelled_by_operator" --> K[Krebs<br/>owns ticket lifecycle]
  K -- "hold label" --> P[(Plane)]
  K -- "agent.invocation.start<br/>(dispatch)" --> BB
```

Dependency direction: surfaces depend on the bus and on events only; owners (gateway, Krebs) never call a surface; Krebs never calls the gateway except through a command on the bus.

## Invariants & Rules

### AD-1: Surfaces are clients [ADOPTED]

- **Binds:** Holocene, and any future operator surface
- **Prevents:** control logic, state machines or canonical schemas growing inside a front end; HTTP writes that bypass the bus
- **Rule:** A surface emits one command per explicit operator click through `bb-emit` and renders outcomes from events it already collects. It never calls another component's write API. Each new command type a surface produces is named in that surface's agent guide (holocene `CLAUDE.md`). The only operator Stop path for a bus turn is `agent.invocation.cancel`; injecting "stop" into a Hermes session ends the turn as `processing_cancelled`, which Krebs reads as an orphan.

### AD-2: Judgement goes to an agent, as a message

- **Binds:** reprioritise, escalate, approve, "own this seam", any verb with no state object
- **Prevents:** a typed schema per authority ("director commands") for decisions an agent makes anyway
- **Rule:** Send `bloodbank.agent.invocation.start` (or `.invoke`) with `target_agent_id` and `prompt`. An authority marker (for example `context.authority: "director"`) is optional and lives in `context`. No new schema, entity or domain. A judgement message may re-rank, relabel or comment, but it never claims or runs a ticket: a ticket is worked only in a Krebs dispatch, whose ticket correlation is what AD-7 reads. Its `command_id` is a fresh uuid per utterance, frozen with its envelope.

### AD-3: State changes go to the owner of the state, in code

- **Binds:** cancel, stop, release, and any verb that changes a record
- **Prevents:** an LLM deciding whether to honour a state change; slow, non-idempotent, prose-only answers
- **Rule:** Use `bloodbank.cmd.<domain>.<entity>.<verb>` with a schema in that domain. The component that owns the entity consumes it in code and answers with a typed terminal event. The first instance is `agent.invocation.cancel`, consumed by hermes-gateway, which stops the running turn and publishes a terminal `agent.invocation.*` event that says it was cancelled.

### AD-4: Operator commands are idempotent by construction

- **Binds:** every command an operator surface emits
- **Prevents:** a double click or retry running the effect twice (`bb-emit` mints a uuid4 `command_id` today)
- **Rule:** `command_id` = uuid5(namespace, `<target id>:<verb>`), which is the HOLOC-70 technique. The target id names the instance acted on (`invocation_id` for cancel, the revision for review feedback), never a long-lived entity such as an agent or a ticket correlation, or a later command is deduplicated away. A cancel from an operator surface names `invocation_id`, not `target_correlationid`. A retry re-publishes the frozen envelope, never a re-minted one. The consumer dedupes on `command_id`. A command for a target that is already terminal answers with a no-op terminal event; it is never silently dropped.

### AD-5: No portfolio domain, no Director service [retire]

- **Binds:** delonet-company, bloodbank `schemas/bloodbank/portfolio`, the validator's portfolio invariants, Holocene's Director projection
- **Prevents:** dead contracts drawing new work (HOLOC-21), and a second dispatcher competing with Krebs
- **Rule:** Krebs is the only dispatcher of ticket work. It owns per-scope WIP slots, sequencing and routing to PMs; other concurrency limits are governed by AD-8. The `delonet-director` agent stays as a Flume director desk reached under AD-2. Hermes' own kanban dispatcher (`kanban.dispatch_in_gateway` in `~/.hermes/config.yaml`) is a second dispatcher whose workers bypass the lanes and Stop; it carries no ticket work and is switched off (33GOD-158).

### AD-6: An unknown target is answered, never swallowed

- **Binds:** hermes-gateway cancel intake (the start and invoke lanes still only log an unresolvable target; see Deferred)
- **Prevents:** a control button that gets no answer
- **Rule:** An operator-issued cancel whose target does not resolve produces a typed answer (`cancel_rejected` with a reason) the surface can show.

### AD-7: A stopped ticket turn holds its ticket; nothing re-runs it silently

- **Binds:** Krebs (orphan release, triage and review catch-up), the PM launch pass, any future dispatcher, every surface that can cancel a turn
- **Prevents:** a Stop undone by the orphan sweep re-dispatching the ticket about 30 minutes later, by a PM clearing the hold, or by a label race; a surface growing a ticket-level cancel command; a second owner of ticket state
- **Rule:** Cancel stays turn-scoped at the gateway (AD-3); no surface emits a dispatch- or request-level cancel. It means stop-and-hold for every actor; `cancelled_by` says who (AD-9). Krebs reacts to the terminal `agent.invocation.failed` with `error_code=cancelled_by_operator` on a ticket's correlation, and only when the cancel is still the ticket's current fact: the cancelled invocation is the most recently started turn, no other turn on the correlation is live, and nothing has been decided since it started (no handback, verdict, lane change or hold). Then Krebs adds `lifecycle:needs-input` in one delta write, moving an In Progress implementation ticket to Todo with `lifecycle:triaged` kept (a triage or review stop changes no lane), and comments once. The comment starts `Jarad:` so a PM's `unhold` leaves it for the owner. The park is made on the release or re-send path it replaces, after that path's quiet window, never on the turn-ended event, and "once per invocation" is journaled only after a read shows the label. It is not a release and never counts toward the `agent:failed` loop guard. A typed `cancelled_by_operator` outranks an inferred capacity cause (33GOD-148), which outranks an ordinary failure. Removing the label resumes normal flow. Implementation: 33GOD-157.

### AD-8: Concurrency has exactly three owners

- **Binds:** hermes-gateway lane slots, Krebs, `heavy`, any proposal for a "global cap"
- **Prevents:** a fourth limiter (a cap service, a cap in a surface or a dispatcher) contending with the gateway's slots; a claim of fleet-wide coverage the slots do not give; someone deleting a serialiser as a "fourth limiter"
- **Rule:** Bus-dispatched agent turns are capped by the gateway's lane slots (`max_inflight`, `max_inflight_per_profile`, interactive and detached limits in `~/.hermes/config.yaml`). Ticket WIP is a per-scope occupancy limit owned by Krebs; turns above the per-profile slots queue at the gateway and count as live. CPU- or memory-heavy jobs run under `heavy`. A change to concurrency is a change to the gateway's slot config, never a new component. Left uncapped on purpose: Telegram and Slack turns, pane sessions, bmad-loop, and the delegation fan-out inside a turn (`max_concurrent_children`, 10, is its own lever). Back-off on provider capacity is admission, not a cap: Krebs owns it for its own dispatches (33GOD-148), the gateway never throttles slots on it. Krebs `board_turns.per_scope`, the per-thread lock and the desk lease are serialisers inside their owners, not limiters.

### AD-9: A command's actor is attribution, not authority

- **Binds:** every code consumer of an AD-3 `cmd.agent.*` command (hermes-gateway, Krebs, future owners). A consumer that already authenticates for money (the billing command bridge's signed identity) is outside this AD.
- **Prevents:** one consumer trusting an unverifiable `actor.type=operator` while another ignores it, which splits the trust model; refusing an agent's legitimate cancel
- **Rule:** Consumers validate that `actor` is well formed and record it (the gateway copies it to `cancelled_by`). They never gate behaviour on `actor.type`. An agent recipient under AD-2 may weigh `actor` as context. Nothing signs or verifies operator identity (see Deferred).

## Consistency Conventions

| Concern | Convention |
| --- | --- |
| Naming | Commands: `bloodbank.cmd.<domain>.<entity>.<verb>`; the verb comes from validator `COMMAND_ACTIONS` (`cancel` is already there) |
| Identity | Operator commands: `actor.type=operator`, `actor.agent_id=operator:<surface>`; `command_id` and `idempotency_key` are deterministic (AD-4); `actor` is attribution only (AD-9) |
| Outcomes | Terminal events carry a typed `error_code` or outcome; surfaces and owners never parse prose for state |
| Scope of cancel | Stops the running LLM turn and the shell processes it spawned. The ticket is held by Krebs (AD-7); no work is undone. A Stop that loses the race to the turn's own end is answered `already_terminal`, and that is final: it never earns a ticket-level cancel |
| Plane label writes | Every writer applies a delta to a read taken immediately before its PATCH (Pilot `editIssue`); the n8n pickup chip's full-set write is the known offender (33GOD-159) |
| Ticket turns | A turn on a ticket carries both the ticket correlation id and `context.{workspace,board_id,ticket_id}`; AD-7 keys on the correlation |

## Structural Seed

Operational envelope: one host (big-chungus), one hermes-gateway process serving every profile, Bloodbank on NATS JetStream with Candystore as the event archive. Holocene deploys by push to main (`deploy-web.yml`). Krebs runs on `krebs-watch` events plus the Candybar `krebs-tick` schedule; no other scheduler. No staging lane.

## Deferred

- **Operator identity verification** (the gateway checking an actor signed by the surface): every agent can read DeLoSecrets, so a signature proves nothing on this box. Revisit when a second human operator exists, or when Candystore shows a cancel claiming `actor.type=operator` from a source that is not an operator surface.
- **Lowering the fleet-wide cap:** no measured saturation; gateway slots (20 batch, 3 per profile, 2 interactive, 2 detached), Krebs WIP and `heavy` hold. Revisit on a measured saturation event not explained by a `heavy` job; the lever is the gateway's slot config (AD-8).
- **Request-wide cancel** (every turn on a correlation, delegated children outside the turn's process tree): no owner of "request" exists. Revisit when a stopped turn's child work is seen still running after the Stop.
- **Start and invoke lanes answering an unresolvable target** (AD-6 covers cancel only): the gateway logs and drops them today. Revisit when an operator surface sends a start and gets no answer.
- **Stop during a gateway restart:** a cancel taken before the redelivered start is re-fetched is answered `unknown_invocation` and the turn then runs (`shutdown_interrupt: retry`). A tombstone the owner applies on resume would close it. Revisit when a Stop is seen to lose to a restart.
- **The readiness/drift view** (reason codes across 57 projects): move into `pj audit` only if someone asks for it; nobody acts on it today.
