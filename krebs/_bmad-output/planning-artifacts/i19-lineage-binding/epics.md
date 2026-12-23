---
stepsCompleted: [step-01-validate-prerequisites, step-02-design-epics, step-03-create-stories, step-04-final-validation]
inputDocuments:
  - ../../../../_bmad-output/planning-artifacts/prds/prd-33GOD-2026-12-20/prd.md
  - ../../../../_bmad-output/planning-artifacts/prds/prd-33GOD-2026-12-20/addendum.md
  - ../../../../_bmad-output/planning-artifacts/architecture/architecture-i19-value-evidence-2026-12-20/ARCHITECTURE-SPINE.md
workflow: bmad-create-epics-and-stories
owner: 33god-pm
initiative: I-19
planning_authorization: i19-desk kickoff; unattended completion explicitly requested
---

# Krebs I-19 — Epic Breakdown

## Overview

Give this workstream reliable provenance and effort decisions; build the same path for every eligible new 33GOD-workspace ticket tree. This is component planning for root-maintained `krebs/`, not a root implementation loop. Krebs has no separate repository, board binding or BMAD installation: root supplies the workflow/configuration and 33GOD board; the component plan lives here. Grolf report and Waybill work remain in their existing owning locations.

One user-value epic: **Know which human work each ticket and session serves, what effort may start, and what value was delivered.** The board is the only execution-status record. All examples, future operations and source locations below are planned, not deployed capabilities. The held architecture and historical local negotiation packets are referenced, not republished or edited.

The operator supplied final requirements, exact seam, one-epic structure, ready/blocked routing and standing authorization. Interactive workflow menus are advanced under that explicit unattended direction; no renewed sign-off is sought. The root customization resolver returned empty prepend/append/facts and no completion hook. No UX design is needed for this authority component; Holocene owns displays.

## Requirements Inventory

### Functional Requirements

- FR-1: Retain post-cutover parent/root provenance, verified actor/directive evidence and changes; forbid cycles and unauthorized root promotion/demotion; expose malformed stops.
- FR-2: Refuse agent creation without eligible parent or verified directive, including unresolved actors and crank-sourced root claims. Pilot owns provider enforcement; Krebs-created children obey the same rule.
- FR-3: Detect bypass-created orphans within one hour, propose adoption for operator confirmation, never adopt pre-cutover tickets.
- FR-4: Supply one-call branch structure, ancestors, whole root tree and evidence to Pilot; fresh content/estimate and Candystore spend are overlays with completeness/freshness.
- FR-5: Warm structure reads call no Plane; measure structural p95 below 10 ms and composed Pilot p95 below 200 ms for up to 200 nodes.
- FR-6: Invalidate only on create/delete/reparent/root claim; command success includes complete affected-root visibility; authenticated UI changes update within five minutes; hourly reconciliation bounds loss.
- FR-7: Answer cold from authority, warm Redis, and rebuild idempotently.
- FR-8: Own-work points exactly 1,2,3,5,8,13,21; warn at 21; recorded XS/S/M/L/XL/XXL conversion 1/2/3/5/8/13; reject legacy inputs after migration; failed/uncertain sizing stops triage. Pilot owns scheme/provider migration.
- FR-9: Sum own work and unique descendants; unset contributes arithmetic zero but explicitly makes the rollup incomplete.
- FR-10: One Krebs start boundary checks fresh estimate and provider-inclusive children with the transition; uncertain/unestimated leaves hold; unauthorized agent bypasses are detected/corrected safely; authenticated operator manual work is unblocked.
- FR-14: Supply Grolf report and missing reason to the ungraded-root queue; Holocene owns queue/dismiss/grade UI and Candystore owns projection.
- FR-15: Start a cheap-model adversarial report at root development completion; file within 24 hours or expose missing reason; retain one current report and prior revisions, evidence, separate estimate honesty and cross-project effects; ungraded reports provisional.
- FR-19: Consume PJangler project/board context and native session identity; unbound/unsupported warns once and continues; no cwd-keyed binding.
- FR-20: Initial explicit ref precedes held verified dispatch/claim, then matching; persist one intake outcome per native session/prompt including uncertain create; no state change; timeout fail-open/retry; correction starts next turn; crank text never creates a root.
- FR-21: Durable native-session binding survives restart/resume/continuation/compaction/closure; initial effective submission includes late first-turn requests and verified prior children; independent explicit child binding survives; native turn order governs correction, not timestamps/arrival.
- Consumer constraints FR-11/12/13/16/17/18: node spend never moves on reparent; no double count through epic/evidence; operator grades are not Grolf reports or effort; approved 2/3 operator plus 1/3 report weighting, provisional report-only state and two-point discrepancy remain Candystore/Holocene responsibilities; no value gate or sweep-value mixing.
- I-20: Waybill consumes existing retained evidence for replay/source references. Metadata characterization is independent; verified outcome claims require accepted source representation and claim-specific receipt. Historical cohorts never become provenance trees.

### NonFunctional Requirements

- Durable versioned authority, operation recovery and pinned old/new reads; Redis loss must not lose provenance or replay provider effects.
- Complete coherent cuts across affected roots, explicit pending/unknown on partial visibility, and distinct authority/provider/mirror outcomes.
- Native session incarnation, prompt order, child evidence and correction boundaries; unsupported joins stay unknown and intake remains fail-open.
- Timing: five-minute UI repair, hourly reconciliation, one-hour orphan discovery and 24-hour report/missing reason; Candybar is the only recurring clock.
- Tests use isolated fixture boards and disposable Redis on explicit random ports; never production Redis flush or live write probes.

### Additional Requirements

AD-1/2 require namespaced native ticket identity, aliases, tombstones, no historical tree adoption and one provenance parent distinct from epic/evidence links. AD-3 requires expected serial authority revision, same-root once/cross-root complete version vector, durable intent and operation-bound recovery. AD-4 requires points and one start decision without pretending a lease/fresh GET is provider CAS. AD-6 requires certified session incarnation/native turn order and next-turn corrections. AD-7 separates report/value/effort/outcomes. AD-8/9 preserve evidence ownership and independent metadata preparation. No greenfield template, new recorder, history store, scheduler or duplicate provider implementation.

### UX Design Requirements

No component-owned UI. Preserve operator fail-open behavior, one-line binding context, warning/unknown reasons and machine-readable source references. Holocene plans its own visual/interaction work.

### FR Coverage Map

All scoped requirements map to Epic I19-K / [33GOD-199](https://plane.delo.sh/33god/browse/33GOD-199/). Detailed coverage:

| Requirement | Stories | Peer boundary |
|---|---|---|
| FR-1/2 | I19-K.1, .6 | Pilot provider, Bloodbank native/directive facts |
| FR-3 | I19-K.8 | Operator confirms adoption |
| FR-4/5/7 | I19-K.6, .7 | Pilot composition, Candystore spend |
| FR-6 | I19-K.6–.8 | Native provider and event carrier |
| FR-8 | I19-K.2, .9 | Pilot numeric writer and migration |
| FR-9 | I19-K.7, .9 | Pilot fresh estimate overlay |
| FR-10 | I19-K.3, .11 | Native all-writer fence and Pilot callers |
| FR-14/15 | I19-K.4, .12 | Holocene queue; Candystore report projection |
| FR-19/20/21 | I19-K.1, .10 | PJangler context, Bloodbank intake, ASM/harness/gateway identity/order |
| I-20 / AD-8/9 | I19-K.5, .13 | Candystore snapshot and actual receipt owners |

FR-11/12/13/16/17/18 remain peer-owned consumers/constraints; they are not duplicated implementations here.

## Epic List

### Epic I19-K: Know the human work behind tickets, sessions, effort and delivered value

An operator or agent can trust one lineage/binding/start authority, see explicit missing evidence, and receive an adversarial report without confusing effort with hindsight value. Waybill adds source-linked replay without a parallel recorder. All implementation remains with component workers selected by Krebs.

## Epic I19-K: Know the human work behind tickets, sessions, effort and delivered value

Board container: [33GOD-199](https://plane.delo.sh/33god/browse/33GOD-199/). Existing seed tickets 33GOD-195 and 33GOD-196 are reused. Points below are Fibonacci own-work estimates, not rollups or value. Installed `px estimate` rejects numeric input (`bad_size`); points are therefore explicit in ticket descriptions/comments, not falsely claimed as native estimates. Pilot owns numeric scheme rollout. Local/shared is a scope classification, not a copied execution-status ledger.

### Story I19-K.1: Agree the authority source and affected-owner contract — 33GOD-195

As the accountable Krebs owner, I want one exact source/schema/recovery agreement, so consumers do not build competing authorities.

**Estimate:** 5. **Kind:** local owner coordination; exact peer agreement is its output, not a prerequisite to working the answer. **Scope:** contract only; no implementation dispatch. **Trace:** AD-1/2/3/4/6; FR-1/2/6/10/19/20/21.

**Acceptance Criteria:**

1. **Given** the final spine and existing owner proposals, **When** Grolf answers, **Then** name one concrete authority persistence/serialization/source candidate and exact field/route/case revisions, **And** preserve prior immutable offers and scoped acceptances.
2. **Given** same/cross-root mutation and lost-response cases, **When** owners disposition the offer, **Then** agree expected revision/fences, complete affected-root cut visibility and authorized operation-bound recovery, **And** keep provider effects separate from authority commits.
3. **Given** native parent, session and start inputs, **When** mapping is settled, **Then** identify authenticated native editor, session incarnation/order and provider-inclusive estimate/child/hold evidence, **And** list unsupported paths with accountable owners rather than claim a ready API.

Historical local counter1 and CandyStore r2 dispositions remain in the PM checkpoint store. Additive local `i19-krebs-authority-r2` selects single-host SQLite WAL/FULL durability with immediate transactions and planned owner library boundaries in `krebs/lineage`, `krebs/binding`, `krebs/start`. This is an offer, not peer acceptance or runtime proof. Pilot/native provider must still agree native fencing/receipt recovery; BB-97 canonical facts/editor evidence; harness/ASM/gateway native turns; Candystore retained cuts. Do not republish the held architecture or those historical local packets.

### Story I19-K.2: Stop unresolved estimate writes before triage — 33GOD-196

As a dispatcher, I want sizing uncertainty to stop triage, so a selected size is never mistaken for a retained estimate.

**Estimate:** 3. **Kind:** local. **Scope:** `krebs/tick/triage-runner.mjs` estimate-write path and focused tests. **Trace:** FR-8, AD-4.

**Acceptance Criteria:**

1. **Given** refusal, setup failure, malformed receipt or lost response, **When** estimate write is unresolved, **Then** record a durable truthful outcome and make zero subsequent model calls or triaged-marker writes, **And** dry-run remains read-only.
2. **Given** another writer set an estimate, **When** sizing races it, **Then** preserve that estimate, **And** distinguish proven retained estimate/comment-only failure from unknown provider effect without blind replay or ticket recreation.
3. **Given** isolated regressions and the exact candidate, **When** required review and landing occur, **Then** preserve separate 33GOD-175/184 budget holds/candidate and 33GOD-180 retry scope, **And** do not expand into points/provider protocol/deployment.

### Story I19-K.3: Inventory all start writers — 33GOD-200

As the Krebs owner, I want a source-grounded all-writer matrix, so no bypass is hidden behind a local preflight.

**Estimate:** 3. **Kind:** local. **Scope:** `start-writers.md` in this planning directory only. **Trace:** FR-10, AD-4.

**Acceptance Criteria:**

1. **Given** dispatch, claim, move/create/override, Board and native UI/API/import/background paths, **When** inspecting source, **Then** map each route to owner, child-set/estimate/hold source and actual concurrency/recovery capability, **And** mark unsupported explicitly.
2. **Given** child, estimate, stale-save and hold races, **When** specifying barrier cases, **Then** distinguish preventive decision from detection/safe reversal, **And** do not claim execution or change provider/runtime source.

### Story I19-K.4: Define Grolf's adversarial report rubric — 33GOD-201

As Grolf, I want a cited report rubric, so a report is useful before shared producer integration exists.

**Estimate:** 3. **Kind:** local. **Scope:** `value-report-rubric.md` here only. **Trace:** FR-14/15, AD-7.

**Acceptance Criteria:**

1. **Given** completion evidence and estimates/spend/reverts/defects/use observations, **When** defining the rubric, **Then** retain 1–5 report grade, separate estimate honesty, cross-project effects and source/window/cut citations, **And** missing evidence remains unknown.
2. **Given** report-only, operator-only and revised examples, **When** describing current/revision/missing behavior, **Then** report-only remains provisional with no synthesized operator grade, **And** specify cheap-model completion trigger and 24-hour missing reason without making calls or installing a clock.

### Story I19-K.5: Map existing Waybill evidence sources — 33GOD-202

As an evidence reader, I want a source-qualified replay map, so I-20 reuses history without another recorder.

**Estimate:** 3. **Kind:** local. **Scope:** `33god-platform/waybill/docs/i20-source-map.md` only; not 33GOD-144 catalog work. **Trace:** I-20, AD-8/9.

**Acceptance Criteria:**

1. **Given** existing collectors/schema/sanitization/order/source links, **When** inspecting source, **Then** map structured-envelope event/field coordinates and byte/harness/child/receipt gaps, **And** distinguish ordering from causality and assertions from receipts.
2. **Given** Candystore snapshot proposal, **When** returning a representation counterproposal, **Then** specify numeric/Unicode/tied-time/source-pointer vectors and coverage limits, **And** perform no raw capture/export, public sample or verified-outcome assertion.

### Story I19-K.6: Retain provenance and coherent mutations — 33GOD-203

As an agent, I want durable human-root provenance, so my work has one trustworthy source.

**Estimate:** 8. **Kind:** shared. **Prerequisite:** 33GOD-195. **Scope:** `krebs/lineage` authority and tests. **Trace:** FR-1/2/4/6/7, AD-1/2/3.

**Acceptance Criteria:**

1. **Given** the exact accepted source/schema/native-provider bundle, **When** mutating post-cutover lineage, **Then** retain namespaced native identity, aliases/tombstones, actor/directive and old/new history, **And** reject cycles, pre-cutover parents, crank roots and unauthorized promotion/demotion.
2. **Given** expected revision and operation intent, **When** committing same/cross-root changes, **Then** atomically retain revision/cut/member/outbox intent and complete affected-root vector, **And** same-root advances once and stale/conflicting reuse refuses.
3. **Given** crashes and unknown provider responses, **When** recovering under exact authorized identity, **Then** preserve separate authority/provider/mirror results and pinned history, **And** no blind replay, fabricated noncommit or production probes.

### Story I19-K.7: Read and rebuild structural Redis snapshots — 33GOD-204

As a worker, I want cheap branch/root reads, so I can locate human work without crawling Plane.

**Estimate:** 5. **Kind:** shared. **Prerequisites:** 33GOD-195, 33GOD-203. **Scope:** Krebs projection/read modules and tests. **Trace:** FR-4/5/6/7/9, AD-3.

**Acceptance Criteria:**

1. **Given** retained authority cuts, **When** reading pinned/latest shape, **Then** return branch, whole root, evidence/tombstones and explicit orphan/malformed stops, **And** incomplete roots are pending/unknown, never mixed complete or stale-as-latest.
2. **Given** content/state/estimate/spend edits, **When** overlays change, **Then** structure stays unchanged; only create/delete/reparent/root claim invalidates, **And** Pilot/Candystore own fresh overlays and unset incompleteness.
3. **Given** an empty disposable Redis, **When** cold-reading or rebuilding twice, **Then** reconstruct idempotently from authority without provider replay, **And** measure warm structural p95 below 10 ms on 200 nodes with no Plane call and provide the Pilot composed-200-ms measurement seam.

### Story I19-K.8: Reconcile edits and discover orphans — 33GOD-205

As the operator, I want accepted edits preserved and missing lineage exposed, so drift repair never erases my intent.

**Estimate:** 5. **Kind:** shared. **Prerequisites:** 33GOD-195, 33GOD-204. **Scope:** Krebs reconcile, tests and Candybar manifest. **Trace:** FR-3/6/7, AD-2/3/9.

**Acceptance Criteria:**

1. **Given** authenticated native parent/delete facts, **When** reconciling, **Then** submit valid operator candidates through authority and preserve accepted/newer edits/holds, **And** invalid or unknown actors are reported/corrected only through accepted safe provider behavior.
2. **Given** lost events and post-cutover orphans, **When** exercising event and scheduled paths, **Then** measure five-minute repair, at-least-hourly reconciliation and one-hour discovery, **And** Grolf proposes but operator alone confirms adoption; pre-cutover remains excluded.
3. **Given** recurring reconciliation, **When** installing through the separate execution story, **Then** commit manifest, read registered Candybar API and actual terminal invocation/effect, **And** disable competing clocks and retain policy-lint findings; no new native timer/poll loop.

### Story I19-K.9: Size triage in own-work Fibonacci points — 33GOD-206

As the dispatcher, I want Pilot's effort scale, so sizing and starts share one estimate meaning.

**Estimate:** 3. **Kind:** shared. **Prerequisites:** 33GOD-195, 33GOD-196; Pilot numeric interface is an affected contract term. **Scope:** `triage-size.mjs`, runner integration, focused tests. **Trace:** FR-8/9, AD-4.

**Acceptance Criteria:**

1. **Given** accepted numeric writer/migration, **When** sizing, **Then** accept exactly 1/2/3/5/8/13/21, warn at 21 and reject legacy inputs with mapping, **And** consume per-ticket migration evidence without duplicating Pilot migration.
2. **Given** workflow t-shirt budgets, hindsight grades or unset estimates, **When** reading effort, **Then** keep them distinct from own-work points and expose incomplete rollups, **And** retain failed-write stop/concurrent-estimate behavior and preserve unrelated budget/retry work.

### Story I19-K.10: Bind native threads with time-effective corrections — 33GOD-207

As an interactive user, I want my thread to keep its ticket, so attribution needs no relaunch or blocking step.

**Estimate:** 8. **Kind:** shared. **Prerequisites:** 33GOD-195, 33GOD-203. **Scope:** `krebs/binding` and tests. **Trace:** FR-19/20/21, AD-6.

**Acceptance Criteria:**

1. **Given** certified harness/session/incarnation and turn evidence, **When** binding, **Then** durably retain source, predecessor, effective interval and prompt submission; initial explicit ref precedes held verified dispatch/claim then matching, **And** later mentions alone never rebind.
2. **Given** late first binding, pre-existing verified children, resume/continue/compaction and closed ticket, **When** reading intervals, **Then** inherit correct time-effective binding and preserve independent explicit child binding, **And** next-turn correction never changes earlier spend and unordered equal timestamps remain unknown.
3. **Given** same-cwd sessions, uncertain create, timeout or missing native identity, **When** intake retries, **Then** reconcile durable session/prompt intent instead of duplicating and warn/fail open, **And** no fallback cwd identity, state transition, hook or gateway-ledger reimplementation.

### Story I19-K.11: Enforce the one agent-start boundary — 33GOD-208

As the operator, I want unestimated agent leaves held, so my manual work remains free while automation is consistent.

**Estimate:** 5. **Kind:** shared. **Prerequisites:** 33GOD-195, 33GOD-200, 33GOD-206. **Scope:** `krebs/start`, tick caller and tests. **Trace:** FR-10, AD-4.

**Acceptance Criteria:**

1. **Given** the exact native concurrency capability, **When** dispatch/Pilot callers request a start, **Then** check provider-inclusive child set, estimate, state and holds with the transition as one decision, **And** unestimated leaves/uncertainty hold without claiming a lease/SQLite-only lock is provider CAS.
2. **Given** child creation, estimate removal, stale full-save or human hold racing every admitted writer, **When** testing the native boundary, **Then** only a current eligible agent decision passes; unsupported paths remain explicit, **And** authenticated manual operator starts remain unblocked.
3. **Given** unauthorized agent bypass, **When** observed, **Then** detect/report and reverse only through accepted safe recovery preserving later operator actions, **And** distinguish detection from preventive proof.

### Story I19-K.12: Produce revisioned Grolf reports — 33GOD-209

As the operator, I want an adversarial second opinion after completion, so I can judge what the work was worth after use.

**Estimate:** 5. **Kind:** shared. **Prerequisites:** 33GOD-195, 33GOD-201. **Scope:** existing Grolf workflow in `krebs/value-report`, no new history store. **Trace:** FR-14/15, AD-7.

**Acceptance Criteria:**

1. **Given** accepted human-root/completion and report schema, **When** completion occurs, **Then** start one cheap-model report and retain one current revision plus history with grade/citations/honesty/cross-project effects, **And** expose report or missing reason within 24 hours with idempotent retry, not another clock.
2. **Given** no operator grade, **When** publishing through accepted Bloodbank/Candystore paths, **Then** mark provisional and never synthesize a grade or gate lifecycle, **And** Holocene queue, approved weighting and discrepancy remain separate peer responsibilities.

### Story I19-K.13: Replay frozen source-qualified evidence — 33GOD-210

As an evidence reader, I want reproducible replay, so every claim can be traced to the defined stored representation.

**Estimate:** 5. **Kind:** shared. **Prerequisites:** 33GOD-195, 33GOD-202; affected Candystore snapshot/source agreement required. **Scope:** existing Waybill reader/schema/tests only. **Trace:** I-20, AD-8/9.

**Acceptance Criteria:**

1. **Given** accepted snapshot membership, numeric serialization, digest and source coordinates, **When** Waybill replays, **Then** reproduce the exact defined representation or report unsupported, **And** disclose sanitization/redaction/truncation and original-byte gaps without claiming original wire integrity.
2. **Given** concurrent children and evidence/outcome links, **When** presenting, **Then** distinguish arrival/occurrence order from causality and assertion/observation/independent receipt, **And** no link creates lineage or adds spend; verified outcome requires its claim-specific receipt.

## Dependency and ownership validation

All prerequisites point to earlier stories; no back-edge from the contract to implementation. 33GOD-195 blocks each shared story directly as requested. Additional edges sequence authority/cache/reconcile, repair/points/start, rubric/report and source-map/replay. Local scopes are disjoint; existing budget/retry and Waybill catalog-adoption holds remain untouched. Story I19-K.1 is owner coordination rather than an implementation assignment. The component is brownfield; no starter or upfront entity/schema project is needed.

## Planning validation and next workflow

All scoped FRs have story coverage; peer-owned parts are explicitly assigned instead of copied. Every story has user value, Fibonacci estimate, Given/When/Then acceptance criteria, bounded paths and local/shared classification. This completes planning, not implementation. The governing settlement is now [krebs-i19-authority/3](authority-contract.md), with the [committed Krebs owner answer](r3-owner-answer.md). It supersedes the historical r2 negotiation language above; no affected-owner re-approval is required. Next is Krebs-selected per-ticket implementation with independent reviews, actual checks and permitted landing; root runs no implementation loop. Dashboard and tickets carry live status; this document does not.

## r3 implementation interpretation

This section aligns the existing stories to the settled contract; it creates no new epic, story, gate or authority.

- **33GOD-203:** implement contract §§1–3, the §4 durable outbox and publisher lease, and vectors V01–V13 plus V26–V30. Own the CLI lineage verbs in `krebs/bin/krebs.mjs` / `krebs/krebs.usage.kdl`, the `krebs/lineage/index.mjs` library, and isolated `krebs/test/authority/*.test.mjs` coverage. Build from the settled design, not an unimplemented native-provider fence; report authority, provider and publication outcomes separately. Event publication still uses Bloodbank's allocated naming/schema contract; fixtures do not establish live delivery.
- **33GOD-206:** implement the Fibonacci sizing path against the agreed scale now. Pilot owns numeric native writes and migration; verify that interface for integration without blocking local implementation on another contract approval. T-shirt workflow budgets remain separate. Preserve 33GOD-196 fail-closed behavior and 33GOD-175/184 holds and candidates.
- **33GOD-204, 33GOD-207, 33GOD-208:** use the remaining dependency edges in contract §10. Projection and bindings consume the landed 203 authority; start consumes the points story and the same authority's transaction model. Bindings use §5 and V14–V18/V34; start uses §6 and V19–V22/V31–V33/V35. Prioritize projection, binding, then start as directed by the desk; do not create a second dispatch mechanism or duplicate worker.
- **33GOD-209 and 33GOD-210:** both additionally require 33GOD-203, as recorded by §10 and the board, for real pinned snapshots. Rubric/source-map and peer-owned representation requirements remain.
- **Start and native edits:** r3 is read-decide-write-verify, not preventive native-writer fencing. Story I19-K.11 does not authorize a compensating reversal: detect and park unsupported/interleaved native starts as §6 specifies, preserving later operator actions. PX-30/PX-36 native-writer holds remain; BB-33 certification remains unsupported until supplied. Uncertified binding reads are `unknown`, not guessed.
- **Change procedure:** comment a concrete defect with the contract section on the affected ticket and 33GOD-195; keep building against r3. An r4, if needed, is a committed revision, never a new approval round. Historical private packets are not the callable answer or evidence of implementation.
