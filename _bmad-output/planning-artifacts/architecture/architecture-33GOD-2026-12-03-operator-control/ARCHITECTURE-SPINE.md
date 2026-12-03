---
name: 'Operator control of agent work'
type: architecture-spine
purpose: build-substrate
altitude: initiative
paradigm: 'event-driven command/event (CQRS-lite): commands go to the owner of the state, every effect comes back as an event'
scope: 'How an operator surface (Holocene first) controls agent work over Bloodbank; retirement of the DeLoNET Director service and the Bloodbank portfolio domain'
status: draft
created: '2026-12-03'
updated: '2026-12-03'
binds: [I-15, HOLOC-21]
sources:
  - holocene/_bmad-output/planning-artifacts/holoc-21-director-controls-spec.md (superseded)
  - bloodbank/docs/portfolio-orchestration-contracts.md
  - holocene/CLAUDE.md (two-command rule)
companions: [initiatives.md I-15]
---

# Architecture Spine: operator control of agent work

## Design Paradigm

Event-driven command/event. An operator surface (Holocene, voice, Telegram) sends a **command** on Bloodbank. Exactly one component, the one that owns the state, consumes it. Every effect comes back as an **event**, which surfaces project and display. Nothing changes another component's state over HTTP.

```mermaid
flowchart LR
  H[Holocene<br/>client] -- "bb-emit, explicit click" --> BB[(Bloodbank<br/>BLOODBANK_COMMANDS)]
  BB -- "agent.invocation.start<br/>(judgement)" --> GW[hermes-gateway] --> A[agent desk<br/>e.g. delonet-director]
  BB -- "agent.invocation.cancel<br/>(state change)" --> GW
  GW -- "agent.invocation.* events" --> EV[(bloodbank.evt.&gt;)]
  EV --> H
  K[Krebs] -- "agent.invocation.start<br/>(dispatch)" --> BB
```

## Invariants & Rules

### AD-1: Surfaces are clients [ADOPTED]

- **Binds:** Holocene, and any future operator surface
- **Prevents:** control logic, state machines or canonical schemas growing inside a front end; HTTP writes that bypass the bus
- **Rule:** A surface emits one command per explicit operator click through `bb-emit` and renders outcomes from events it already collects. It never calls another component's write API. Each new command type a surface produces is named in that surface's agent guide (holocene `CLAUDE.md`).

### AD-2: Judgement goes to an agent, as a message

- **Binds:** reprioritise, escalate, approve, "own this seam", any verb with no state object
- **Prevents:** a typed schema per authority ("director commands") for decisions an agent makes anyway
- **Rule:** Send `bloodbank.agent.invocation.start` (or `.invoke`) with `target_agent_id` and `prompt`. An authority marker (for example `context.authority: "director"`) is optional and lives in `context`. No new schema, entity or domain.

### AD-3: State changes go to the owner of the state, in code

- **Binds:** cancel, stop, release, and any verb that changes a record
- **Prevents:** an LLM deciding whether to honour a state change; slow, non-idempotent, prose-only answers
- **Rule:** Use `bloodbank.cmd.<domain>.<entity>.<verb>` with a schema in that domain. The component that owns the entity consumes it in code and answers with a typed terminal event. The first instance is `agent.invocation.cancel`, consumed by hermes-gateway, which stops the running turn and publishes a terminal `agent.invocation.*` event that says it was cancelled.

### AD-4: Operator commands are idempotent by construction

- **Binds:** every command an operator surface emits
- **Prevents:** a double click or retry running the effect twice (`bb-emit` mints a uuid4 `command_id` today)
- **Rule:** `command_id` = uuid5(namespace, `<target id>:<verb>`), which is the HOLOC-70 technique. The consumer dedupes on `command_id`. A command for a target that is already terminal answers with a no-op terminal event; it is never silently dropped.

### AD-5: No portfolio domain, no Director service [retire]

- **Binds:** delonet-company, bloodbank `schemas/bloodbank/portfolio`, the validator's portfolio invariants, Holocene's Director projection
- **Prevents:** dead contracts drawing new work (HOLOC-21), and a second dispatcher competing with Krebs
- **Rule:** Krebs is the only dispatcher. It owns WIP/capacity, sequencing and routing to PMs. A global concurrency cap, if one is ever wanted, is a Krebs knob. The `delonet-director` agent stays as a Flume director desk reached under AD-2.

### AD-6: An unknown target is answered, never swallowed

- **Binds:** hermes-gateway command intake
- **Prevents:** a control button that gets no answer (today `RouteInvalid` only writes a log line)
- **Rule:** An operator-issued command whose target does not resolve produces a terminal failure event with a typed `error_code` the surface can show.

## Consistency Conventions

| Concern | Convention |
| --- | --- |
| Naming | Commands: `bloodbank.cmd.<domain>.<entity>.<verb>`; the verb comes from validator `COMMAND_ACTIONS` (`cancel` is already there) |
| Identity | Operator commands: `actor.type=operator`, `actor.agent_id=operator:<surface>`; `command_id` and `idempotency_key` are deterministic (AD-4) |
| Outcomes | Terminal events carry a typed `error_code` or outcome; surfaces never parse prose for state |
| Scope of cancel | Stops the running LLM turn only. It does not move the ticket and does not undo work (the ticket's lane stays Krebs/PM business) |

## Deferred

- **Operator identity verification** (the gateway checking an actor signed by the surface): until then any agent can claim `operator`. Revisit when an agent is caught cancelling another's work, or when a second human operator exists.
- **Global concurrency cap:** no evidence the box is swamped; Krebs' per-scope WIP plus `heavy` hold. Revisit on a measured saturation event.
- **Cancel of a Krebs dispatch or hold** (ticket-level stop): different owner (Krebs/Plane); file separately if the turn-level stop proves insufficient.
- **The readiness/drift view** (reason codes across 57 projects): move into `pj audit` only if someone asks for it; nobody acts on it today.

## Open (Jarad)

These are defaults, not answers. Crank asserted "design locked per earlier answers", but no answers were given.

1. On cancel, what dies: the turn (assumed), the dispatch, or the request?
2. Do you want a global cap? (assumed no)
3. Should operator verbs be verified? (assumed later)
