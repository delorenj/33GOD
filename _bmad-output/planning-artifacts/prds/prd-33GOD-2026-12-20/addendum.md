# Addendum: I-19 ticket provenance, effort and hindsight value

Technical depth the PRD deliberately leaves out. Proposals for the architecture step, not decisions, unless marked
"operator".

## A1. Lineage cache in Redis (operator: use Redis; structural invalidation only)

The operator's reasoning: the branch changes only when a child or parent is added, so it is an ideal cache. Content,
comments and state changes never alter it.

Proposed shape:

- `lineage:tree:<root-ref>`: the root's whole tree (nodes with ref, board, provenance parent, children, evidence), one
  JSON value or hash, with a `version`.
- `lineage:node:<ref>` → `<root-ref>`: the pointer that makes any ticket's branch one or two lookups.
- Estimates and spend are **not** in the structural cache: estimates change without changing structure, and spend
  changes on every request. `px lineage` overlays them on read (estimates in one Plane batch read, or a small separate
  `lineage:est:<root-ref>` hash invalidated on estimate change; spend from Candystore in one call per tree).
- Invalidation sources: px writes (create with parent, parent change), Krebs creates, the Plane webhook (UI reparents,
  deletes, moves), and a periodic reconciliation pass (Candybar job) as the backstop.
- A reparent across trees touches two roots: remove from the old, add to the new, under one version bump each.
- Redis `127.0.0.1:6379` is production. Tests use a throwaway `redis-server` on a random port and delete exact keys only;
  never `FLUSH*` (33god-features rule).
- The cache is a read model: losing it costs one cold read per tree.

## A2. Ownership proposal (for the architecture step)

| Piece | Owner | Why |
| --- | --- | --- |
| `ticket.lineage` atom (provenance records, cache, invalidation, reconciliation) | Krebs | owns ticket lifecycle and dispatch; already watches the Plane webhook |
| Creation rule, `px lineage`, `px estimate` points, `px claim` gate | pilot (px) | control surface over Plane writes; composes, owns no primitive |
| Claim gate in dispatch, sizer on points | Krebs | the one dispatcher |
| Node and subtree spend, value projection | Candystore | owns `llm.spend.attribution` |
| Provenance and value events | Bloodbank | facts belong on the bus (observability doctrine) |
| Ticket ref on requests | Krebs dispatch env plus each runtime's gateway header; gateway already accepts `X-AutomaticAI-Task` | |
| Value report | Grolf (`33god-pm`) | named by the operator |
| Value queue, return reports | Holocene | control plane display |
| Sweep scoring | client-portal gateway (`ops/strategy-sweep.py`) | consumer |

## A3. Events (sketch)

- `bloodbank.ticket.provenance.recorded` (ref, parent or human-root claim, evidence, actor).
- `bloodbank.ticket.lineage.changed` (root refs touched, version): the invalidation signal.
- `bloodbank.llm.task.annotated` already exists; split its kinds into `effort` (Fibonacci) and `value_grade` /
  `value_report`, and stop mirroring Plane size as "value".

## A4. Why value is hindsight-only (operator, with analysis)

Predicted value at intake is a guess shaped by enthusiasm; realized value after use captures what nobody could predict,
including ripple effects through the pipeline. That makes it the label, and effort the feature. Consequences:

- Labels are sparse (one per human root) and late (weeks). The hourly sweep cannot wait for them, so it scores on effort
  (FR-17); value drives slower decisions: which mode or strategy is worth its spend for which kind of work (FR-18).
- Grades are ordinal and subjective: compare only across enough graded roots, always show the count, and never let a
  single grade move routing.
- Selection bias: important-looking work may get pricier routing. The sweep's random exploration keeps comparisons
  honest.
- v2 can train a value predictor (Jev reading the root's description) on graded roots and use it to choose a mode before
  work starts. That is where the "secret recipe" compounds.

## A5. Defects found by the survey (2026-12-20)

1. Candystore mirrors Plane T-shirt size as a `fib` "value" and the router divides by it (`candystore/spend.py:746-758`,
   `spend_report.py:107-115`). Effort used as value.
2. Candystore treats HOLOC-119 and HOLOC-120 each as their own root although Plane shows 120 as a child of 119
   (`spend_report.py:208-225` accepts an existing root before walking cached parents).
3. The sweep's "valued roots" counts every distinct root, valued or not (`spend_report.py:38-48`,
   `strategy-sweep.py:71-92`). The mixed-basis ranking was fixed in client-portal `824ee37c`.
4. Krebs' sizer records a failed size write and continues triage (`krebs/tick/triage-runner.mjs:762-784`).
