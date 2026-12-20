---
name: I-19 value and shared evidence
type: architecture-spine
purpose: build-substrate
altitude: initiative
paradigm: event-driven ownership with rebuildable projections
scope: I-19 post-cutover provenance, effort, attribution and value; shared Agent Lake evidence seam
status: final
created: 2026-12-20
updated: 2026-12-20
binds: [I-19, I-20, FR-1, FR-2, FR-3, FR-4, FR-5, FR-6, FR-7, FR-8, FR-9, FR-10, FR-11, FR-12, FR-13, FR-14, FR-15, FR-16, FR-17, FR-18, FR-19, FR-20, FR-21]
sources:
  - ../../prds/prd-33GOD-2026-12-20/prd.md
  - ../../prds/prd-33GOD-2026-12-20/addendum.md
  - ../../research/ticket-provenance-value-2026-12-20/README.md
  - ../../research/ticket-provenance-value-2026-12-20/survey.json
  - ../../value-evidence-build-flow.md
companions: []
---

# Architecture Spine — I-19 value and shared evidence

**Final architecture design; shared contract and runtime proof remain outstanding.** Independent architecture review of repaired candidate `044c0897` is complete. This design is not an exact owner-accepted shared wire contract or evidence of deployed functionality; affected component owners must validate and accept a compatible contract revision before implementation of dependent seams. These are technical integration gates, not a request for renewed operator authorization. The operator has authorized execution of the approved scope and ten-minute crank activation after technical checks, subject only to actual reserved, migration or access holds. Existing capabilities below are source observations, not proof of deployed functionality. The final PRD and addendum are the requirements authority; their FR consequences and metrics remain binding in full. The local Agent Lake assessment is `/home/delorenj/.hermes/profiles/33god-pm/cache/scratch/agent-lake-assessment-20261220.md`; it is research, not runtime proof.

## Design Paradigm

Event-driven ownership with rebuildable projections: authoritative facts have one owner, consumers join stable identities and explicit versions, and displays do not own or infer authority. The immediately neighboring level is every new 33GOD-workspace provenance tree, not just one router or project; the historical evidence audit is a separately scoped consumer.

```mermaid
flowchart LR
    H[Operator and runtimes] --> B[Bloodbank hooks and facts]
    H --> P[Pilot provider boundary]
    J[PJangler project identity] --> B
    P --> K[Krebs lifecycle and candidate lineage authority]
    B --> K
    B --> C[Candystore history, spend and evidence]
    K --> C
    G[Client-portal gateway request facts] --> B
    K --> X[Pilot lineage composition]
    C --> X
    C --> W[Waybill replay]
    C --> O[Holocene views]
    C --> G
```

Arrows express allowed data/contract dependencies, not a claim that a direct production integration already exists. Bloodbank owns event schemas/ingress/transport; Candystore owns durable event history and spend projections; gateway owns its request ledger and sweep; Krebs owns dispatch; Pilot owns provider operations; PJangler owns project identity; Holocene and Waybill consume. Proposed new interfaces require owner agreement and are not commands that exist today.

## Invariants & Rules

### AD-1 — Stable ticket identity and singular seam owners

- **Binds:** FR-1–FR-7, FR-11–FR-12, FR-19–FR-21, I-20 joins.
- **Prevents:** mutable ticket references becoming identity, two lineage authorities, or a competing spend store.
- **Rule:** Use the Plane issue ID within its verified destination workspace namespace as ticket identity; refs are changeable display aliases, with current and historical aliases mapped to that identity, and deleted nodes retained as tombstones for historical reports. The candidate assigns provenance record, structural read model and session binding to Krebs; provider writes and lineage presentation to Pilot; request/node spend and value/evidence projections to Candystore; fact contracts to Bloodbank. This is an architectural assignment awaiting owner acceptance, not proof an atom or API exists. Candidate interface: versioned lineage snapshot and change history keyed by ticket ID; request attribution and per-node totals keyed by the same ID, window and freshness; provider display refs resolved at the Pilot boundary. No other component becomes a second writer of those facts. Before cutover, the migration owner must test and retain an auditable old (workspace, issue ID, ref) → new (workspace, issue ID, ref) mapping, including changed IDs on recreation and historical references; ambiguous, missing or failed mappings remain unresolved and hold the affected cutover rather than imply continuity.

### AD-2 — Human-rooted provenance is not a correlation graph

- **Binds:** FR-1–FR-3, FR-6, FR-20; I-20.
- **Prevents:** cycles, inferred human authorization, agent/crank roots, legacy adoption, and duplicated totals through epic/evidence links.
- **Rule:** Each eligible post-cutover ticket has exactly one authoritative provenance parent or a human-root claim; parent edges may cross boards, but only within the 33GOD workspace. Refuse cycles, self-links and invalid or pre-cutover parents; keep actor, timestamp, evidence, old and new edge/root claim and version. An operator creator or an agent with a verifiable operator directive can establish a human root; directive evidence identifies native session, message and text hash. Operator identities and untagged human session messages are distinct from agents, tagged crank/relay messages and unverified relays; an unresolved creator is treated as an agent. Only the operator may promote without directive or demote a root. Unknown/malformed links stop traversal with a reason. Orphans created after cutover are queued within an hour; Grolf proposes and the operator confirms. Existing tickets are never adopted, though an open pre-cutover ticket may be linked for session attribution outside any tree. Epic membership and many-to-many evidence are not parent edges.

### AD-3 — Versioned shape only in Redis

- **Binds:** FR-4–FR-7, FR-12.
- **Prevents:** stale shape, changes to nonstructural fields invalidating trees, partial reparent visibility and loss of canonical history.
- **Rule:** The provenance record is authoritative; cross-board edges remain in the record, and same-board Plane state is a mirror and candidate input. A verified operator UI edit enters the authoritative mutation boundary, which checks actor, eligibility, cycles and expected revision; an accepted edit is recorded and projected, not erased as drift. Concurrent authoritative mutations are ordered against the expected revision: stale/conflicting candidates are revalidated or rejected with a reason. Reconciliation must preserve accepted edits; invalid, unauthorized or unresolvable-actor edits are rejected or reverted and reported, and only unaccepted mirror drift yields to the record. A rebuildable Redis projection contains only IDs, parent/child relationships, root/edge evidence and structural versions. Create, delete, reparent and root-claim changes are the only invalidators; title, state, labels, comments, estimate and spend are fresh overlays. A reparent has one committed lineage cut or equivalent correlated root-version set, covering both old and new roots. All multi-root compositions and subtree accounting must observe a complete pre-change or post-change cut, or return pending/unknown; a mixed view must never be marked complete. Writers report success only when the committed cut is read-visible on both roots; retain its identity for reproducible reports. Failed or uncertain mirror/projection work is reported and reconciled, not claimed atomic across systems. Before shared mutation implementation, owners agree version authority, same-root handling, concurrent serialization/fencing, read-visible commit criterion and idempotent crash/rebuild recovery. Event-driven UI updates target five minutes and hourly Candybar-driven reconciliation bounds lost events. Read empty caches through the authoritative record, rebuild idempotently, report unknown or malformed stops. Preserve FR-5 p95 budgets (200 ms overall, 10 ms structural, 200-node warm tree) as targets pending measurement. Plane event parent-field completeness is unverified; do not promise the five-minute UI gate until an owner proves its source or supplies an equivalent path.

### AD-4 — Effort and the start boundary

- **Binds:** FR-8–FR-10, FR-17.
- **Prevents:** different estimators, stale leaf checks and incomplete rollups appearing complete.
- **Rule:** Store own-work Fibonacci estimates only from {1, 2, 3, 5, 8, 13, 21}; migrate XS/S/M/L/XL/XXL to 1/2/3/5/8/13 with per-ticket records, warn on 21, reject legacy inputs, and stop triage on failed writes. Sum own estimates plus descendants once; unset is visible and makes rollup incomplete, not silently zero. All agent starts through dispatch, claim and other permitted Pilot paths invoke one Krebs-owned boundary: fresh estimate and child count plus transition must be concurrency-safe as one decision, holding on uncertainty. Unpermitted agent UI/API starts are detected, reversed and reported; operator manual moves remain unblocked. Prove cross-provider concurrency rather than claiming an unimplemented distributed transaction.

### AD-5 — Per-request attribution with replay and correction

- **Binds:** FR-11–FR-12, FR-17–FR-18, FR-21; I-20 accounting.
- **Prevents:** duplicate spend from replay, stale attribution, unrepeatable reparented reports and evidence-join fanout.
- **Rule:** Candystore projects each logical gateway request once, recording occurrence time, ingestion time, tokens, USD, worked ticket ID or unknown, attribution source and revision. Logical request namespace/key is distinct from an event-delivery identity: ledger observations and deliveries are mapped to the logical request, repeated deliveries are idempotent, and a correction revises that request rather than adding a contribution. Before implementing affected producer/consumer seams, owners must accept a versioned contract specifying the authoritative namespace/key and mapping for every admitted producer, delivery versus correction, deterministic precedence or conflict/unknown treatment, and retained inputs and as-of versions needed to reproduce reports. Uncorrelatable observations remain unknown and cannot be silently summed as separate spend. Existing Candystore usage upsert is a mutable current projection, not proof of a retained versioned ledger. A proven explicit request or effective session binding is explicit; prompt, branch and heuristic session inference remain separately labelled, never authorization. Unknown is unattributed, not zero. A validated late binding must recompute all eligible already-ingested provisional unattributed/inferred requests in its effective interval idempotently, including verified descendant sessions started before binding arrival; retain the prior revision and reason. Independently explicit child bindings and other independently explicit attribution must not silently move; unresolved conflicts remain unknown and visible. User rebinds take effect on the next turn and do not rewrite earlier attributed requests. Direct node spend is anchored to the worked ticket, not its root. Subtree totals sum unique logical request contributions across unique descendants in the selected coherent lineage cut; a reparent changes ancestor rollups, not node attribution. Every report identifies its time window, tree version, attribution/usage revision or as-of boundary and ingest freshness; revisions and source facts must permit reproduction. Evidence joins never multiply spend.

### AD-6 — Durable, time-effective thread binding

- **Binds:** FR-11, FR-19–FR-21.
- **Prevents:** cross-session leakage, launch-only headers missing the first request, guessed child links and blocking the operator.
- **Rule:** Resolve cwd using PJangler's declared project/board identity; unbound, out-of-workspace and unavailable cases warn once and continue. Key a durable binding by harness and native session ID, with ticket ID, source, evidence, version, effective prompt/turn and submission time; do not key by directory or shared adapter fallback. For initial intake, an explicit prompt ref wins over a held dispatch/claim binding; otherwise that held binding wins before the bounded board-first then workspace candidate set with none-of-these. Once bound, later prompt mentions alone do not rebind: only an explicit authorized correction changes the binding from the next turn. Unbound directories retain explicit refs and prior bindings. For a verified interactive session, its effective binding outranks a stale launch-time task header; verified dispatch attribution applies to dispatch work, and unresolved conflicting or unjoinable identity/evidence is unknown rather than silently overridden. Carry attribution source and conflict disposition. Create or bind idempotently per harness/session/prompt, including uncertain provider results; no duplicate tickets or competing bindings. No match asks for an operator directive; crank-tagged text cannot create a root. An intake timeout or failure never blocks and retries on the next prompt; no ticket state transition is implied. Binding applies from the triggering prompt submission, even if the request arrives first; continuation, resume, compaction and verified child sessions inherit it. A proven child without an independent explicit binding follows its parent's time-effective binding and subsequent corrections, including children created before late binding; a child's independently explicit binding persists unless independently and explicitly corrected. Effective intervals start at the specified prompt/turn and end at the next correction; a correction starts next turn and never rewrites prior-turn spend. For equal timestamps or concurrent turns, use an owner-agreed stable turn order when proven; otherwise the ambiguous boundary is unknown, not guessed. Ticket closure does not unbind. Gateway and hooks must prove the same native ID per harness; absent or ambiguous IDs/child parentage stay unattributed. Supported harnesses and Pi's adapter condition remain as PRD FR-19; independently prove first-turn, resume, concurrency and child behavior per harness.

### AD-7 — Effort, observed outcomes and hindsight value remain different

- **Binds:** FR-13–FR-18; I-20.
- **Prevents:** treating story points, agent judgments, closure or inferred success as human value.
- **Rule:** Only a development-complete human root may receive an operator 1–5 grade after use; revisions persist and value never gates lifecycle. Grolf's adversarial report has its own revisions, evidence, estimate-honesty finding and cross-project effects; initiate on completion and report within 24 hours or expose missing reason. A report alone is provisional. With a grade and report, value is 2/3 latest operator grade plus 1/3 latest Grolf grade; with only a grade use that grade; show both and flag a difference of at least two. Holocene exposes the ungraded queue with dismissal and grade action. Gateway sweep uses the PRD A6 dollars-per-effort-point rule, including successful-request proportional credit, failure/cancel/rework cost without credit and one-basis role-wide fallback when any arm has fewer than the proposed ten scored tickets; never read value into the sweep. Monthly reports show distinct graded/ungraded counts, explicit spend, estimates, mixed mode below the 60% threshold, and insufficient below five roots; inferred/unattributed spend remains visible but excluded from value-per-dollar. Treat proposed changes as associations for operator decision, never automatic switches.

### AD-8 — Evidence links do not create authority

- **Binds:** I-20 shared evidence; FR-1, FR-12, FR-15–FR-18.
- **Prevents:** a second recorder/store, false success claims, unrepeatable exports and many-to-many fanout accounting.
- **Rule:** Extend Bloodbank facts, Candystore raw history and read models, Waybill replay and Holocene views; do not create a second recorder, publisher or history store. Candystore stores structured JSONB event envelopes, not guaranteed original wire bytes: whitespace, key order, duplicate keys and pre-sanitization content may be unavailable. A frozen evidence snapshot names selection criteria and boundary, arrival/occurrence ordering with stable tie-breaks, late-arrival policy, dedupe rule, versioned canonical representation/export and digest, source event/field coordinates in that representation, capture/sanitization/byte-unavailability gaps, truncation/redaction and parent-child link confidence. The digest proves that defined representation, not original wire-byte integrity. Preserve concurrent children rather than inventing a causal order; a previous-event causation field is not by itself a dependency edge. Separate agent assertions, tool observations, independently verified exact revision/artifact/test/deployment/review/recipient receipts and optional evaluator predictions. Metadata audits, source-linked timelines and provisional run/ticket associations may proceed without asserting a verified outcome; disclose ambiguous identity and coverage. Only an asserted independently verified outcome link requires the affected owners' accepted shared identity/attribution contract, a reproducible snapshot and a claim-specific independent receipt. Many-to-many associations do not create lineage or multiply spend. Missing or conflicting evidence is unknown; closure is not a receipt. A judge is optional after reproducibility and never supplies an operator grade, independent proof, closure, deployment or approval authority. Preserve evaluator/rubric version, snapshot digest, confidence, abstention and source citations if used.

### AD-9 — Parallel execution and honest cutover

- **Binds:** I-19, I-20, component handoffs and runtime operations.
- **Prevents:** holding independent research on fleet cutover, converting architecture into a child backlog, or presenting scheduling as authority.
- **Rule:** Begin one local metadata-only audit of 20–30 recorded runs from one project independently of I-19. Freeze selection criteria and seek a mix of successful, recovered and failed runs where available; report actual count and evidenced mix, unknowns, missing categories, numerator/denominator and gaps for prompts/replies, tool pairs, child joins, usage and available outcome links. Never fabricate labels or require unavailable categories; fewer than 20 available means report actual count and hold the cohort gate. Historical runs are descriptive, local and never adopted into post-cutover trees. Owner-only migration of client-portal and james-brennan boards into the single workspace is a full-cutover prerequisite, not a blanket planning or audit block. Root coordinates I-19/I-20 integration outcomes 33GOD-193/194 (reported Backlog), while component PMs own implementation, component BMAD and their own lifecycle; never run a root implementation loop. The separately owned ten-minute Candybar crank is attendance only, not architecture, approval, acceptance or a second status authority. Production clock remains Candybar; use isolated fixture boards and throwaway state for tests, no production Redis flush.

## Consistency Conventions

| Concern | Convention |
| --- | --- |
| Identity | Provider issue ID within a verified workspace namespace, migration mapping, alias history, tombstone; harness + native session ID; logical request identity distinct from delivery identity; distinguish run, correlation, session, message and ticket IDs. |
| Time and changes | Version lineage, binding, attribution and source correction; record effective and observed/ingested times; reproduce reports with fixed boundaries; never infer hidden timestamps. |
| Uncertainty | Label explicit/inferred/unattributed, missing/unset/incomplete/conflict and freshness. Do not equate unknown with zero or failure. |
| Mutation | Pilot handles Plane writes; Krebs owns lifecycle and candidate lineage/binding policy; Bloodbank publishes facts; Candystore projects them. Provider and event schema names must be owner-validated, not invented here. |
| Environment | Extend existing self-hosted components; no new runtime technology or version selected. Owner-specific deployment and isolated tests must prove actual versions and event delivery before rollout. |

## Capability → Architecture Map

| Requirement | Owning seam / governing decisions |
| --- | --- |
| FR-1, FR-2, FR-3 | Krebs candidate provenance; Pilot provider; Bloodbank facts — AD-1, AD-2, AD-9 |
| FR-4, FR-5, FR-6, FR-7 | Krebs candidate lineage/cache; Pilot composition; Candystore spend — AD-1, AD-3, AD-5 |
| FR-8, FR-9, FR-10 | Pilot estimates; Krebs sizer/start boundary — AD-4 |
| FR-11, FR-12 | Runtimes/gateway facts; Candystore attribution; Krebs candidate lineage — AD-1, AD-5, AD-6 |
| FR-13, FR-14, FR-15, FR-16 | Operator and Grolf grades/reports; Candystore projection; Holocene queue — AD-7 |
| FR-17, FR-18 | Client-portal gateway sweep; Candystore report; Holocene view — AD-5, AD-7 |
| FR-19, FR-20, FR-21 | PJangler identity; Bloodbank hook intake; candidate Krebs binding; gateway ledger; Candystore projection — AD-1, AD-5, AD-6 |
| I-20 local evidence and outcome linkage | Candystore projection, Bloodbank sources, Waybill, Holocene and receipt owners — AD-5, AD-8, AD-9 |

## Component handoff gates and first vertical slice

1. **Independent track now:** Candystore, Bloodbank and Waybill owners reconcile local audit intake CANDYS-91 and existing CANDYS-74 and CANDYS-4/21 before proposing duplicate work. Design the local metadata-only cohort audit and coverage manifest; no raw-history query or data export is performed by this architecture task. Source-linked timeline design can proceed in parallel.
2. **Pre-build compatibility gate:** Before implementing any affected shared producer/consumer seam, its owners accept one exact versioned contract revision or explicitly compatible provisional interface covering logical request and delivery identity mapping, correction precedence, binding/effective-time ordering, lineage cut and writer recovery, retained versions/as-of semantics and unknowns. Required contract-test coverage includes duplicate delivery, conflicting corrections, equal/concurrent effective times, stable report replay, concurrent reparent and crash/rebuild recovery; include affected bypass writers and supported harnesses. Agree the contract before implementation; implement and run its tests before acceptance of the resulting implementation. Record participating owner acceptance and contract/test revision; this final design is not that acceptance. Audit, source mapping, timeline preparation and ready component-local work without that seam continue independently; this is not renewed operator authorization.
3. **Minimum integration proof after owner planning:** on isolated fixture boards and disposable state, one post-cutover human root and one child, one bound first-turn request plus one child request, replay a usage event, deliver a late binding, correct a subsequent turn, reparent the child and query a versioned old/new tree. Demonstrate one contribution per request, unchanged direct node spend, changed ancestor totals, identity/source trace, root authority and explicit unknowns. Independently compare one snapshot to original fixture facts. This is a component-owned proof, not a root story, live cutover or a substitute for all PRD acceptance criteria.
4. **Outcome gate:** only an asserted verified outcome link requires accepted shared contract + reproducible snapshot + claim-specific independent receipt; metadata audit and provisional source associations do not. Value queue, monthly report and whole-fleet cutover are not prerequisites for a bounded evidenced join. Optional evaluator pilot additionally requires supported gateway/data route, frozen holdout and measured false claims, citation validity, abstention and cost.
5. **Full rollout gate:** each supported harness and bypass path is independently proven; FR latency, drift, orphan, sizing, value and coverage criteria are measured; operator completes workspace migration and owners verify stable mapping; then announce one cutover. An unproven surface remains unattributed or held, never presented as complete.

## Deferred

- **Lineage persistence and atomic cross-system writer mechanics:** Krebs/Pilot owners choose after testing provider CAS/serialization, reparent races and crash recovery; revisit before mutation implementation. Neither Plane nor Redis is presumed to offer a transaction spanning both.
- **Plane event parent payload and five-minute UI repair:** Bloodbank/Pilot owners inspect representative normalized events and prove timing or select an equivalent reconcile path before accepting FR-6. Hourly reconciliation remains required.
- **Usage identity, correction precedence and late-event horizon:** gateway/Candystore owners verify source request IDs, competing binding/direct-ref evidence and version-retention capabilities, then accept the compatible revision specified by the pre-build gate before implementing the affected seam or accepting AD-5. Missing USD and zero-cost/zero-credit reporting require explicit owner handling without fabricated values.
- **Snapshot boundary and evidence source map:** Candystore/Waybill owners define the versioned canonical representation and digest, stable selection cursor, source coordinates, byte/sanitization gaps and treatment of late arrivals from real capture capabilities before asserting reproducibility; event-time offset alone is not enough.
- **Session matching and harness feasibility:** calibrate Jev link/child thresholds on real first sessions, measure errors and budgets, and prove each harness native identity/child relation before its rollout. This design does not itself authorize new model calls or external exports.
- **Promotion and concrete schemas:** whether `ticket.lineage` is added to the atom catalog, exact event names, schema versions and endpoint shapes are settled by affected owners at contract acceptance, not invented as deployed interfaces. Promote a feature only if the coordination burden warrants it.
- **Independent review and acceptance:** rubric, technology-reality and adversarial follow-ups reviewed repaired candidate `044c0897`; see `reviews/review-rubric-followup-044c0897.md`, `reviews/review-reality.md` (narrow follow-up) and `reviews/review-adversarial.md` (bounded follow-up). Final design does not imply affected-owner acceptance, compatible interface tests, deployment or rollout proof. Independent component-local work remains ready to proceed. Repo has no root `PILLARS.md`; actual global pillars and alternatives are recorded in the memlog.
