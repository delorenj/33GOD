# Addendum: I-19 ticket provenance, effort and hindsight value

Technical depth the PRD deliberately leaves out. These are proposals for the architecture step, not decisions, unless
marked "operator".

## A1. Provenance record and lineage cache (operator: use Redis; structural invalidation only)

The operator's reasoning: the branch changes only when a child or parent is added, so it is an ideal cache. Content,
comments and state changes never alter it.

**Identity.** Every key uses a workspace-qualified, immutable ticket identity (`<workspace>/<plane-issue-uuid>`), never
a display ref like `HOLOC-121`: refs change when a ticket moves project, and a board prefix is not unique across
workspaces. An alias table maps display refs (current and historical) to identities, so `px lineage HOLOC-121` keeps
working after a move. A deleted ticket keeps its identity in the record, marked deleted, so old reports stay reproducible.

**Provenance record.** The authoritative store of edges, root claims, evidence and history, owned by the lineage owner
(A2). Plane's parent field can only express a same-board edge, so:

- A same-board edge is written to both the record and Plane's parent field.
- A cross-board or cross-workspace edge lives only in the record; px is the surface that edits it.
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

Adding `ticket.lineage` to `features.toml [atoms]` happens when architecture accepts an owner, not before.

## A3. Events (sketch)

- `bloodbank.ticket.provenance.recorded` (identity, parent or human-root claim, evidence, actor).
- `bloodbank.ticket.lineage.changed` (root identities touched, versions): the invalidation signal.
- `bloodbank.llm.task.annotated` already exists. Split its kinds into `effort` (Fibonacci) and `value_grade` /
  `value_report`, and stop mirroring Plane size as "value".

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
