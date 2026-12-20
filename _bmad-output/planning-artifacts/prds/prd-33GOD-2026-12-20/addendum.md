# Addendum: I-19 ticket provenance, effort and hindsight value

Technical depth the PRD deliberately leaves out. These are proposals for the architecture step, not decisions, unless
marked "operator".

## A1. Provenance record and lineage cache (operator: use Redis; structural invalidation only)

The operator's reasoning: the branch changes only when a child or parent is added, so it is an ideal cache. Content,
comments and state changes never alter it.

**Identity.** Every key uses Plane's immutable issue id (`<plane-issue-uuid>`), never a display ref like `HOLOC-121`:
refs change when a ticket moves project. Everything lives in the one 33GOD workspace (operator, 2026-12-20), so the id
needs no workspace prefix. An alias table maps display refs (current and historical) to ids, so `px lineage HOLOC-121`
keeps working after a move. A deleted ticket keeps its id in the record, marked deleted, so old reports stay
reproducible.

**Provenance record.** The authoritative store of edges, root claims, evidence and history, owned by the lineage owner
(A2). Plane's parent field can only express a same-board edge, so:

- A same-board edge is written to both the record and Plane's parent field.
- A cross-board edge lives only in the record; px is the surface that edits it.
- A same-board parent change made in the Plane UI is applied to the record when the actor is an operator identity. An
  agent identity's UI change is reverted and reported (FR-2 applies to edges too).
- On disagreement the record wins, and reconciliation reports the conflict.

**Cache shape.**

- `lineage:tree:<root-id>`: the root's whole tree (identities, provenance parent, children, evidence), one JSON value or
  hash, with a `version`.
- `lineage:node:<id>` → `<root-id>`: the pointer that makes any ticket's branch one or two lookups.
- Estimates and spend are **not** in the structural cache: estimates change without changing structure, and spend
  changes on every request. `px lineage` lays them over the shape on read (titles, states and estimates in one Plane
  batch read; spend from Candystore in one call per tree, with its ingest age).

**Invalidation.** px writes (create with parent, parent change), Krebs creates, Plane events (issue update compared with
the recorded parent, issue delete), and an hourly reconciliation pass (a Candybar job) as the bound. Krebs' watcher
debounces Plane edits for 60-180 s (`krebs/tick/watch.mjs`), so the invalidation consumer should be its own durable
consumer on `bloodbank.evt.repo.task.updated|deleted`, not a board tick. Plane's update webhook arrives as
`task.updated` with the lossless provider entity (`bloodbank/docs/plane-event-normalization.md`); whether the entity
carries `parent` on every update is the first thing architecture verifies (PRD FR-6 assumption).

- A reparent across trees touches two roots: remove from the old, add to the new, one version bump each.
- Cycle check on every edge write: walk the proposed parent's ancestors (cached) and refuse if the child appears.
- Redis `127.0.0.1:6379` is production. Tests use a throwaway `redis-server` on a random port and delete exact keys only;
  never `FLUSH*` (33god-features rule).
- The cache is a read model: losing it costs one cold read per tree.

## A2. Ownership proposal (for the architecture step)

| Piece | Proposed owner | Why |
| --- | --- | --- |
| `ticket.lineage` atom (provenance record, cache, invalidation, reconciliation) | Krebs | owns ticket lifecycle and dispatch; already consumes Plane events |
| Creation rule, `px lineage`, `px estimate` points, `px claim` | pilot (px) | control surface over Plane writes; composes, owns no primitive |
| The In Progress transition boundary (FR-10), sizer on points | Krebs | the one dispatcher; px calls it |
| Node and subtree spend, value projection | Candystore | owns `llm.spend.attribution` |
| Provenance and value events | Bloodbank | facts belong on the bus (observability doctrine) |
| Ticket ref on requests | Krebs dispatch env plus each runtime's gateway header; the gateway already accepts `X-AutomaticAI-Task` | |
| Value report | Grolf (`33god-pm`) | named by the operator |
| Value queue, return reports | Holocene | control-plane display |
| Sweep scoring | client-portal gateway (`ops/strategy-sweep.py`) | consumer |
| Session intake hook (FR-19, FR-20): cwd to board, first-prompt detection, the one-line context, the warning | Bloodbank hook-hub (a handler in `services/hook-hub/handlers.toml`, fanned out by `hooks.master.json`) | Bloodbank owns hook intake (`features.toml [atoms]`) |
| cwd to project and board | pjangler (`project.identity`) | the registry already holds every `.project.json`; a resolve-by-cwd endpoint is planned, so read the registry until it lands |
| Native session id, resume and subagent lineage | ASM (`agent.session`) | owns session identity; BB-33 (empty session ids) must be fixed first |
| Session binding (FR-21): the durable record and its decisions | Krebs, beside `ticket.lineage` | the ticket-lifecycle owner; consumes ASM and pjangler, never the reverse |
| Prompt-to-ticket matching | TypeSafe Jev (SystemOne), called by the intake | the typed decision model already used by the gateway classifier and Wax |
| Spend through bindings | Candystore, a new top rung in `spend.py` attribution | owns `llm.spend.attribution` |
| Native session id on every ledger row | client-portal gateway (`request_facts.go`) | the join key for bindings |

Adding `ticket.lineage` to `features.toml [atoms]` happens when architecture accepts an owner, not before.

## A3. Events (sketch)

- `bloodbank.ticket.provenance.recorded` (identity, parent or human-root claim, evidence, actor).
- `bloodbank.ticket.lineage.changed` (root identities touched, versions): the invalidation signal.
- `bloodbank.llm.task.annotated` already exists. Split its kinds into `effort` (Fibonacci) and `value_grade` /
  `value_report`, and stop mirroring Plane size as "value".
- `bloodbank.session.ticket.bound` (event id, harness, native session id, parent session id if any, ticket id, effective
  turn and time, source `explicit|dispatch|link|child|root|correction`, Jev confidence, binding version): the binding
  fact. Candystore and the gateway read models materialize it; replaying it is idempotent.

## A4. Why value is hindsight-only (operator, with analysis)

Predicted value at intake is a guess shaped by enthusiasm. Realized value after use captures what nobody could predict,
including ripple effects through the pipeline. That makes it the label, and effort the feature.

- **The secret recipe works now, not only in v2.** The operator's experience of the product is a signal no model has.
  From the first graded root it adds depth to every return figure: two trees with the same effort and spend can be
  worth 1 or 5, and only the grade says which.
- Labels are sparse (one per human root) and late (weeks). The hourly sweep cannot wait for them, so it scores on
  effort (FR-17). Value drives the slower decisions: which mode or strategy is worth its spend for which kind of work,
  and its budget (FR-18, monthly, operator-applied).
- Grades are ordinal and subjective. Compare only across enough graded roots, always show the count, and never let a
  single grade move routing.
- Mixed-mode roots: value is a property of the root, not of each request, so it is never split across modes. A root
  counts toward the mode that carried most of its spend (60%), and the rest are reported as mixed. That is association,
  not proof a mode caused the value.
- Selection bias: important-looking work may get pricier routing. The sweep's random exploration keeps comparisons
  honest.
- v2 can train a value predictor (Jev reading the root's description) on graded roots and use it to choose a mode before
  work starts. That is where the recipe compounds.

## A5. Defects found by the survey (2026-12-20)

1. Candystore mirrors Plane T-shirt size as a `fib` "value" and the router divides by it (`candystore/spend.py:746-758`,
   `spend_report.py:107-115`). Effort is used as value. Fixed by A3's split and FR-16.
2. Candystore treats HOLOC-119 and HOLOC-120 each as their own root although Plane shows 120 as a child of 119
   (`spend_report.py:208-225` accepts an existing root before walking cached parents). Fixed by reading roots from the
   lineage owner.
3. The sweep's "valued roots" counts every distinct root, valued or not (`spend_report.py:38-48`,
   `strategy-sweep.py:71-92`). FR-18 requires graded and ungraded roots counted apart. The mixed-basis ranking was fixed
   in client-portal `824ee37c`.
4. Krebs' sizer records a failed size write and continues triage (`krebs/tick/triage-runner.mjs:762-784`). FR-8 requires
   it to stop.

## A6. Sweep score rule (FR-17)

For each role and window (the sweep's existing window):

1. **Scored tickets:** tickets that reached Done in the window, have a set effort estimate, and have explicitly
   attributed spend.
2. **Credit:** a ticket's estimate `E` is split across arms by successful requests: arm `a` gets `E × ok_a / ok_total`.
3. **Cost:** arm `a`'s dollars on that ticket, failed requests included.
4. **Waste:** dollars on tickets closed without being done, on rework children, and on failed requests add to the arm's
   cost and earn no credit.
5. **Score:** `usd_per_point(a) = (cost + waste) / credit`. Lower is better.
6. **Minimum:** each arm needs at least 10 scored tickets in the window `[proposal]`. If any arm of the role falls short,
   every arm of the role is scored on `usd_per_ok` instead (the one-basis rule from `824ee37c`).
7. Zero-credit arms with spend score as infinite cost; zero-spend arms are not scored.

Tests: a mixed-arm ticket, a zero-cost arm, a missing estimate, a cancelled ticket, a rework child, and a role that falls
back.

## A7. Session intake and binding (operator, 2026-12-20; FR-19..FR-21)

The operator's words: "This only works if we are diligent about ensuring a ticket ties to everything", so it must be
"as seamless and frictionless as possible". Survey of 2026-12-20 (workflow `wf_ecf9eb4b-023`):

**What exists.**
- `bloodbank/services/agent-hooks/hooks.master.json` maps session-start and prompt-submit hooks for Claude Code, Codex,
  Kimi Code, Gemini CLI, Hermes and OpenCode, and the installed configs carry them. Pi has extension events
  (`session_start`, `before_agent_start`) but no canonical mapping: adding one is part of this work.
- Hermes's prompt mapping is `pre_llm_call`, which can fire more than once per human turn. The intake must dedupe by
  turn.
- The hook-hub's prompt path has a ~14 s shared synchronous budget (`hook-hub/README.md`), already used by Hindsight
  recall (self-limited near 4 s) and the Crank tagger.
- The common adapter extracts a native session id from `session_id|sessionId|sessionID|thread_id|threadId`
  (`clients/base.py:207-226`) and preserves state on `source=resume` (`core/publisher.py:264-270`). Its fallback,
  a shared per-adapter file when no id is present, cannot tell concurrent sessions apart and must not be used for
  bindings.
- The gateway reads `X-AutomaticAI-Task` and parent-session headers (`request_facts.go:64-99`), but headers are fixed
  at launch: a hook cannot change its running parent's environment. Hence bindings are joined server-side by session
  id, not sent as headers.
- Candystore already attributes by task ref, prompt and branch patterns, parent session and invocation lineage
  (`spend.py:296-330`); a binding rung goes on top.
- Jev (TypeSafe SystemOne) answers typed `choice`/`noul`/`score` questions; historically about 250 ms warm, 4 s cold and
  $0.00003 per gateway decision (`AUTO-ROUTER.md:1373-1386`). Wax's project extraction ranks candidates the same way.
  No ticket-matching accuracy exists yet: calibrate before fixing thresholds.
- `px task create --parent --json` exists and is idempotent. A failed size write after create means a retry must look
  for the ticket before creating again.
- The registry (2026-12-20): 60 projects; 52 Plane boards on `33god`, 2 on `automaticai` (client-portal, james-brennan),
  2 Trello, 4 with no board (codegraph-voyage, docsidian, legofirst, vinyl). `GET /v1/resolve?cwd=` is planned, not
  live (404); px resolves the nearest `.project.json`.

**Flow.**

1. *Session start*: resolve cwd to project and board (nearest `.project.json`, cross-checked with the registry). Unbound
   → one warning line with the reason; a ref in a prompt or an existing binding still applies, but Jev has no default
   board. Bound → look up an existing binding for (harness, native session id); a
   resumed thread finds its binding here.
2. *First operator prompt* (a session start has no prompt yet, so classification waits for it). Precedence: a ref in the
   prompt, then a binding already held (dispatch, `px claim`), then Jev.
3. *Jev*: shortlist open tickets, the bound board's first (recent and in-progress first), then a bounded title search
   across the workspace; ask one `choice` including "none", and one `noul` per top candidate for "is this the same
   task" against "is this a subtask". Link above the link threshold (any open ticket); child above the child threshold
   with a parent created after the cutover; otherwise ask.
4. *Ask*: the hook adds context telling the agent to ask the operator one question (new root on <board>?). Harnesses
   that can block or prompt natively may ask directly; either way the session is never stopped. Yes → px creates the
   root with the prompt as directive evidence (session id, message id, text hash). A prompt with a `[crank` tag anywhere
   (`[crank]` or `[crank relay]`) defers the question to the next untagged prompt. Detection reads the raw prompt, not
   the Crank tagger's output, so handler order does not matter.
5. *Bind*: Krebs records the binding and emits `bloodbank.session.ticket.bound`. The hook adds the one-line context.
6. *Later prompts*: a binding exists, so nothing runs but the lookup. Subagents carry the parent session id; the
   binding applies to them through ASM's parent edge where the harness reports one, and they stay unattributed where it
   does not.
7. *Correction*: `px bind <ref>` (name to be settled) rebinds from the next turn and records a Jev miss (SM-7).

**Idempotency.** The intake is one operation keyed by (harness, native session id, prompt id or prompt hash). Its
pending and final outcomes are persisted before any Plane write, and px creates with an idempotency key derived from
the same tuple. A retry after a timeout or an uncertain Plane answer reads the stored outcome, or finds the ticket by
that key, before creating anything.

**Timing.** Intake within 2 s of the prompt on a warm path `[proposal]`, inside the hook-hub budget; on timeout the
session continues and the next prompt retries. A binding's effective start is the submission time of the prompt that
triggered it, so the first turn's requests land on the ticket even when the intake finishes after they start.
Candystore applies a binding that arrives after its requests were ingested to those requests (late binding), and
binding versions order corrections.

**Session id on gateway rows.** The gateway records task, agent and parent-session headers today, not each harness's
native session id (`request_facts.go:64-99`). The join needs that id on every ledger row: new gateway work, one header
or body field per harness (Claude Code, Codex and OpenCode already send session identifiers the gateway uses for
sticky routing, `AUTO-ROUTER.md:375-394`; Kimi, Gemini, Hermes and Pi are unproven).

**Proof per harness.** For each of the seven: start, first prompt, resume, continue, compaction, a subagent, two
sessions in one directory, hook failure (fail-open), the gateway join of the session id, a late binding, and a retry after a
timeout that must not duplicate a ticket. Tests use a throwaway
`redis-server` and fixture boards; never production Redis or real boards.

## A8. Parallel evidence sequencing (operator, 2026-12-20)

I-19 architecture is next and owns the shared identity, lineage and spend-attribution contract; the
ownership proposals in A2 remain proposals until architecture resolves them. Agent Lake may begin its
local metadata-only 20–30-run capture and join-coverage audit and source-linked timeline work in parallel.
Its historical cohort is descriptive only and never enters I-19's post-cutover provenance trees. Outcome
linkage waits for that contract and independent outcome receipts, not for the value queue, monthly report
or fleet cutover. Evidence-to-outcome associations may be many-to-many but cannot create provenance
parents or duplicate I-19 spend. Reuse Bloodbank, Candystore, Waybill, Holocene and existing Jev where
appropriate; no new parallel recorder/hooks or LangSmith migration. Optional evaluators follow reproducible
evidence, never substitute for receipts or change FR-16's value formula. The detailed gates and delegations
are in the [integration build flow](../../value-evidence-build-flow.md).
