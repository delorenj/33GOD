# Independent adversarial seam review — I-19 / I-20

## Bounded follow-up — candidate 044c0897b85d5510822c343271f20b62013fde3b

**Verdict: the six original counterexamples are forbidden by the repaired candidate; no remaining must-fix from those examples.** This is a narrow document re-review, not owner acceptance, runtime proof, a final architecture decision or a new review of adjacent seams. The current checkout HEAD was `59a44fe`; its spine and memlog had no working-tree diff against candidate `044c089` at review time. The earlier review below is retained as historical context, not the current verdict.

1. **Operator UI vs drift — forbidden.** AD-3 admits verified operator edits at the authoritative boundary, validates and records accepted edits, orders concurrent mutations by expected revision, and preserves accepted edits during reconciliation. The previously plausible unconditional drift-revert builder is no longer compliant. Actual provider payload, ordering and five-minute timing still require owner proof.
2. **Partial cross-root reparent — forbidden as a complete result.** AD-3 requires a committed lineage cut or correlated root-version set for multi-root composition and subtree accounting, and requires pending/unknown rather than a mixed complete view. The old $0/$20 combined snapshot is forbidden as complete; success waits for both roots to be read-visible. Version authority, recovery and implementation remain gated owner work, not demonstrated behavior.
3. **Header vs correction and initial prompt precedence — forbidden.** AD-6 explicitly puts the initial prompt reference ahead of a held dispatch/claim binding, and an effective verified interactive binding ahead of a stale launch header; subsequent mentions do not rebind, and unresolved conflicts stay visible/unknown. Therefore the original turn-2 stale-header result cannot be reported as the effective B binding. Actual harness identity and attribution evidence remain unproven.
4. **Late binding / child inheritance — forbidden.** AD-5 mandates recomputation of eligible provisional requests in the effective interval, including verified descendants that started before binding arrival; AD-6 makes a child without an independent explicit binding follow time-effective parent corrections, preserves independent explicit bindings and leaves unprovable equal-time ordering unknown. The original dropped late R and permanent inherited-A cases are no longer compliant under those stated premises. Proving identities and ordering remains an owner integration gate.
5. **Logical usage identity / revision — forbidden as accepted accounting.** AD-5 distinguishes a logical request from delivery identities, prohibits counting corrections as new contributions and keeps uncorrelatable observations unknown. Its pre-build gate requires participating owners to accept the mapping, correction/precedence and as-of contract before affected producer/consumer implementation; it does not pretend those concrete IDs or owner acceptances already exist. The original L/E/E2 double-sum is forbidden as complete spend. Actual source capabilities and the compatible versioned contract remain outstanding gates.
6. **Cohort scope — forbidden.** AD-9 now requires 20–30 runs from one project, seeks successful/recovered/failed mix where available and records actual evidenced mix, missing categories, unknowns and denominators; fewer than 20 holds the cohort gate. The four-project sample cannot pass. No unavailable category is fabricated or required, and historical audit remains independent of cutover.

**Disposition:** No further correction requested within the six examples. The draft remains subject to the explicitly stated parent review, exact-revision owner acceptance, contract tests and subsequent runtime/rollout proof. No code, ticket, schedule, runtime, peer review or remote was changed by this follow-up.

---

# Original review at 3158378

**Verdict: changes required before shared contract acceptance and component implementation handoff.** Reviewed `ARCHITECTURE-SPINE.md` at 3158378 (identical in the current working tree), final PRD, addendum and build flow. The candidate's owner validation and named deferred investigations are real gates; the issues below are the smaller behavioral decisions those owners must share. Examples are contract counterexamples, not claims that production currently behaves this way.

## 1. Operator Plane edits versus record-wins reconciliation

**Sources:** spine AD-2–3, lines 54–66; PRD FR-1 and FR-6, lines 182–193 and 248–261; addendum A1, lines 17–25.

**Counterexample:** Operator changes same-board child C's Plane parent from A to B. Builder K treats every Plane/record discrepancy as drift, restores A, and reports the repair: the record won and no non-operator UI edit survived. Builder P treats the authenticated operator edit as a command, validates and records B, then projects B to Redis. Both readings fit AD-3's record-wins sentence and its specific prohibition only on *non-operator* UI edits, but only P implements the PRD's operator UI reparent consequence. Repeated update events and reconciliation while the update is in flight make the ambiguity observable.

**Minimal contract:** A verified operator UI edit is an input to the authoritative mutation boundary, not an independently authoritative Plane state: validate it against eligibility, cycle and revision rules, record an accepted change and project it; reject/revert invalid, unauthorized, stale or unresolvable changes with reason. Define ordering of a UI command versus concurrent authoritative mutations so reconciliation cannot reverse an accepted operator edit. Retain record-wins for unaccepted mirror drift. Keep provider event contents and writer mechanics deferred pending proof.

## 2. A reparent can expose two individually current but mutually inconsistent roots

**Sources:** AD-2, AD-3 and AD-5, spine lines 56–66 and 74–78; PRD FR-6 and FR-12, lines 253–261 and 325–336; addendum A1, lines 42–46.

**Counterexample:** C, with $10 direct spend, moves from root A to root B. One compliant-looking implementation writes A's new cache version, then B's, and waits for both before reporting success. During the interval, a reader fetching A and B sees C in neither tree; with the reverse update order, it sees C in both. Another implementation offers only a coherent old or new cross-root view. Both wait for both versions before mutation success; that promise alone does not prevent the partial visibility AD-3 says it prevents. A consumer combining the two apparently versioned roots can report $0 or $20 instead of $10.

**Minimal contract:** Define one committed lineage revision/cut or an equivalent correlated old/new version set for a reparent. Any composition using affected roots must observe the pre-change or post-change set, or explicitly return pending/unknown; never publish a mixed set as complete. The selected lineage cut must travel with subtree totals and be reproducible. Owners may choose locking, revision validation/retry or another implementation; no Redis–Plane distributed transaction or endpoint is prescribed.

## 3. Explicit request headers conflict with effective binding and next-turn correction

**Sources:** AD-5–6, spine lines 74–84 and deferred line 139; PRD FR-11 and FR-21, lines 314–323 and 385–405; addendum A7, lines 150–154 and 170–171.

**Counterexample:** Interactive session S starts with launch-time explicit task header A; it receives a durable binding to A. The operator corrects to B for turn 2; the running process cannot update its launch header, and turn 2's request still carries A. Builder G uses the valid explicit request header and refuses silently moving an explicitly attributed request; builder C uses the effective B binding, as required for interactive correction and the addendum's binding-first attribution rung. Both can describe their result as explicit, but they charge different tickets. A similar conflict arises when an explicit first-prompt ref disagrees with a prior dispatch/claim binding: AD-6 says both win, while addendum A7 orders prompt ref before held binding.

**Minimal contract:** Agree, before producer/consumer implementation, on an evidence precedence table by request/session type, including prompt ref versus held dispatch/claim, effective interactive binding versus stale launch header, verified dispatch task, and absent/ambiguous identity. Carry source and conflict disposition so an explicit correction is an auditable revision rather than a silent reassignment. Preserve FR-11's server-side interactive binding and FR-21's next-turn boundary; do not treat an unverified header as a valid authority merely because it is present. Verify actual source fields with owners separately.

## 4. Late bindings and child-session inheritance lack a shared interval rule

**Sources:** AD-5–6, spine lines 78–84; PRD FR-20–21, lines 370–381 and 385–405; addendum A7, lines 181–196.

**Counterexample:** Parent P submits prompt T1; child C starts and issues request R before T1's binding arrives. Later the binding for T1 arrives, then the operator corrects P from A to B at T2. Builder X applies the late effective binding to R and uses B for C requests after the correction; builder Y keeps R inferred/unknown because AD-5 says a late binding *may* replace provisional inference, or snapshots C's inherited A forever because AD-6 only says child sessions inherit. Both can claim idempotent versioned binding, but their accounting differs; leaving R unknown also fails FR-21's required late application and pre-binding child proof.

**Minimal contract:** A validated binding must recompute all eligible already-ingested provisional requests in its effective interval, including proven descendants started before arrival; retain previous revisions and never silently override an independent explicit attribution. Specify whether a verified child follows the parent's time-effective corrections or has a separately recorded binding and exactly how that is established, and define ordering/boundaries for concurrent/equal-time turns and ambiguous ancestry. Those choices must be one shared rule, not independently guessed by gateway, binding and spend owners. Unknown identity/parentage remains unattributed.

## 5. Request identity and revisions are deferred at the point accounting must converge

**Sources:** AD-5 and consistency conventions, spine lines 74–78 and 104–110; deferred line 139; PRD FR-12, lines 325–337; build flow lines 15–20.

**Counterexample:** One gateway call appears as a request-ledger row L and a Bloodbank fact E, each with its own stable event ID; a corrected usage amount later arrives as event E2. Builder A keys by event ID and records L, E and E2 as separate contributions. Builder B identifies one logical gateway request, treats L/E as observations and E2 as a revision. Each is idempotent for redelivery of its own stable source IDs; only B preserves one request and one corrected amount. AD-5 asks for a stable “source/request identity” and corrections but explicitly defers usage identity, correction precedence and retention, without a common mapping or conflict rule. The actual source capabilities are unverified, so this is a contract counterexample, not an assertion that these particular fields exist.

**Minimal contract:** Before accepting the consuming seam, agree on the authoritative logical usage namespace/key and mapping across every admitted producer; what constitutes a delivery versus a correction; deterministic precedence/conflict/unknown treatment; and the revision/as-of meaning and retention required to reconstruct a report. Missing or ambiguous correlation must not be silently summed as distinct spend. Owners may first prove source capabilities and choose storage and horizon; if they cannot, hold that accounting seam rather than present complete totals.

## 6. Audit cohort scope omits the one-project and mix constraints

**Sources:** AD-9, spine lines 98–102 and gate 1, lines 127–129; build flow Phase B, line 18; PRD parallel amendment, lines 36–45.

**Counterexample:** Builder A freezes 24 runs across four projects, all marked successful, and produces honest counts. Builder B freezes 24 runs in one project, mixing successful, recovered and failed where actually available. Both satisfy AD-9's explicit fixed 20–30 recorded-run cohort and no-historical-adoption rule; only B follows Phase B's specified sampling scope. A coverage number from A cannot be accepted as the requested local cohort proof.

**Minimal contract:** Carry the build-flow's one-project scope and available-outcome mix into the audit exit gate, with selection criteria, actual mix, missing categories and denominator; preserve the existing fewer-than-20 hold. Do not require unavailable failed/recovered examples or invent labels. This is independent of cutover: pre-cutover runs remain descriptive only, while FR-20 can bind an open pre-cutover ticket for attribution without adding it to a tree.

## Checked without a must-fix finding

- **Value and outcome authority:** AD-7 correctly keeps the PRD's 2/3 operator + 1/3 Grolf value, operator-only value when no report exists and provisional Grolf-only report; AD-8 keeps optional evaluator predictions separate from grades and independent receipts. A report may be initiated before grading, but cannot replace that grade.
- **Many-to-many evidence:** AD-2, AD-5 and AD-8 explicitly keep evidence edges outside the single-parent tree and prevent evidence join fanout of request spend. Acceptance still needs a fixture with one request linked to multiple runs/outcomes, but a specific join algorithm can be chosen by the owner.
- **Legitimate deferred mechanisms:** exact schemas/endpoints, CAS/serialization and crash recovery, source-event payload verification, implementation of frozen snapshot cursors and per-harness feasibility can remain deferred with the stated owner proof gates. Unlike findings 1–5, choosing among equivalent mechanisms does not itself grant different cross-component semantics. Snapshot reproducibility and independent outcome receipts must still be proven before linkage, not inferred from selection of a mechanism.

## Scope and evidence limits

Read-only except this review file; no code, ticket, runtime, schedule or peer review changed. Current root HEAD is 5bf3bfe, not 3158378; `git diff 3158378 -- <spine>` was empty at review time. The workspace contains unrelated dirty files and nested repos; they were not altered. CodeGraph status could not run because its installed CLI has an unresolved syntax-conflict marker; no repair attempted. No provider or runtime behavior was exercised, and no owner acceptance is implied.
