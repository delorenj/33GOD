---
title: '33GOD-151: reconcile candidate delivery through Worktrunk'
type: 'feature'
created: '2026-11-30'
status: 'in-progress'
baseline_commit: '7ac2ef81d0df11e5aa46ad7332aa2aa45ae0cc14'
baseline_capture_note: 'Recorded late during continuation; earlier code preceded required frontmatter capture. baseline_commit identifies the original base, not the later checkpoint candidate.'
route: 'dispatch'
review_loop_iteration: 1
context: ['krebs/spec/lifecycle.v2.yaml', 'runtime/coordination/33god151-pjan242-interface-decisions.md']
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** A finished implementation turn or terminal ticket can conceal a candidate that never reached its remote integration target, leaving reviewed work stranded and unsafe worktrees tempting cleanup.

**Approach:** Make Krebs's existing tick reconcile one durable candidate-to-target record for any registered project; admit producer observations through a checked interface, use installed Worktrunk for Git actions, and prove actual remote integration before declaring delivery or removing a worktree. HOLOC-86 is the first owner-coordinated acceptance candidate, not a new implementation dispatch.

## Boundaries & Constraints

**Always:** Krebs owns record, admission, verdict, and deduplicated recovery. Pilot consumes delivery proof and remains completion writer; PJangler supplies registered identity/inventory. Bind candidate to qualified repository, immutable OID, qualified remote repository/full target ref; source ticket(s) and worktree/branch are associations/locators. Publish an independently usable ingestion contract before fleet inventory. Respect holds, owner/worker uncertainty, terminal tickets, existing tick lock, event/Candybar backstop, reviewed candidate scopes, and each repo's native landing procedure. Report integrated separately from deployed/store-published.

**Never:** Treat Worktrunk's local integration flag, branch push, local main, PR, review, stale tracking ref, or ticket Done as remote proof; blindly retry failed Git operations; conflate rewrite with original candidate; call `wt step prune`, force-remove unique/dirty work, bypass hooks, write child repos/Pilot/PJangler, start a second scheduler or HOLOC-86 implementer, or release a human hold.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|---------------|---------------------------|----------------|
| Admission | Valid producer snapshot, repeated under relocated worktree | Exact bytes retained once under state-root `delivery/snapshots/<sha256>.json`; stable candidate key and provenance, replay no new turn | Schema/identity/target disagreement refused, no side effects |
| Delivery | Clean reviewed candidate, known idle worker, explicit native target | Worktrunk integrates, remote OID freshly checked against candidate content/provenance, state records `integrated` | Push reject, conflict, changed target or lost remote yields actionable pending/unknown; retain candidate |
| Alternate landing | Squash/cherry-pick with traceable source | Content and provenance tied to freshly read target OID, original candidate retained | Matching tree alone without provenance remains unknown |
| Cleanup | Remote integrated; no owned pending work, active lease or local-only hold | Worktrunk removes only safe owned worktree/branch after fresh guard | Dirty/untracked/unpublished, ambiguous worker, rejected unique or superseded candidate retained with durable disposition |
| Repeat/recovery | Duplicate event, process crash, unchanged review, terminal ticket | Durable phase/evidence key resumes exactly unfinished action; no redundant implementation/review/LLM use | In-flight ambiguity blocks second implementer; changed OID invalidates only affected checks |

</frozen-after-approval>

## Corrected contract and gates (independent review FAIL addressed)

**Boundary:** One candidate-target obligation per verified canonical repository/OID/qualified remote+full ref; one ticket may own many obligations across projects. Provider instance, workspace, board UUID, ticket UUID/ref and scope are bound by native registry plus authoritative admission, never caller cwd. A missing record, unmatched identity, multiple conflicting authorities, incomplete owned-candidate enumeration, unknown worker/hold, or unauthenticated applicability fails closed. Code requires every owned obligation; mixed requires all code obligations plus authenticated non-code allowance; non-code and owner exception require scoped issuer evidence and an independently authenticated allowed terminal outcome. Local-only/no-publication is protected and never `integrated`. An owner may coordinate native landing under the standing grant; this does not create a routine operator approval dependency.

**Independent first slice:** `krebs delivery admit --input <absolute-json> --json` and `krebs delivery verify --input <absolute-json> --json` have a versioned schema, executable valid/invalid examples, bounded subprocess timeouts, strict output and exit semantics; a Node >=22 zero-dependency Pilot subprocess of the pinned `krebs` launcher needs no enrollment/new secrets. Input names exact provider/workspace/board/ticket/operation/target state; no pre-create native ticket means completed creation is refused by Pilot before preparations (outside this ticket). Verification is read-only: no tick, Worktrunk integration/cleanup, provider preparation or LLM. Authoritative record is in `$KREBS_STATE_DIR/delivery/records`, snapshot bytes in `delivery/snapshots/<sha256>.json`; immutable snapshot digest/readback and store generation are checked on every query, including already-Done. Return stable reason, current obligations, bound proof(s), recovery item/owner/next action and distinct deployment/store status. Exit 0 only for authenticated allowed outcome, 3 for deterministic refusal/unknown/runtime or remote failure, 2 for invalid request. Caller timeout 45 seconds; whole operation deadline 40 seconds, each native-authority/Git/Worktrunk subprocess at most 8 seconds; fail closed if exceeded. No atomic provider/Git transaction claim.

**Proof:** Successful operation-bound remote read/fetch must identify qualified remote and full ref, start/end timestamps and exact target OID; refetch/recheck target after proof and refuse drift, failed fetch, stale generation or changed authority. For normal landing original candidate OID must be ancestor of freshly fetched target. Alternate landing must supply complete original commit-range-to-landed mapping: each source commit's content delta and authenticated owner provenance (native `-x` or reviewed immutable explicit mapping) bound to the exact reachable landed OID; no partial, same-tree-only, trailer-only, one-patch or fabricated mapping is proof. All obligations must pass, including current candidate-touched path mode/object equality (or absence for deletion) against the fresh target. Historical landing alone cannot pass after revert/overwrite; unrelated path changes remain allowed. Same-path evolution or successor dispositions are not guessed and conservatively refuse. Validate installed `wt list --format json` schema 2 (`.items`) and fail closed on unknown schema; `wt` local status never proves remote.

**Recovery (later runner, not this prerequisite):** Existing tick/watch/backstop takes a bounded per-candidate+phase+evidence-revision intent with fenced generation, attempt cap and command timeout before effects; result records applied/refused/uncertain. On restart reconcile remote and actual Git/worker state before retry; uncertain effect cannot blindly repeat. Suppress ordinary orphan-release and implementation dispatch only after a durable validated finished-code handoff plus bounded revision escape exists. Mere observation, non-code/mixed ongoing work and reopened/new-generation tickets must retain ordinary lifecycle behavior; no takeover is enabled in this prerequisite. Per-input fingerprint (candidate, target, review scope, remote, hold/worker authority) invalidates only dependent checks; locator, timestamp, label-only changes are not implementation revisions. No LLM on unchanged passes. An authoritative complete worker/lease/hold scan with generation is needed before actions; unknown preserves. Preserve actual unique Git objects of rejected/superseded candidates in stable refs before any eventual cleanup; JSON record alone is not preservation. Push reject, conflict, failed remote read, retry exhaustion and local-only are durable actionable dispositions. `wt merge --no-remove`, then native push/fresh proof, then guarded `wt remove`; no force or bulk deletion.

**Test obligations:** Real bare remotes/worktrees through installed CLI/tick/watch and backstop, normal/squash/cherry-pick, complete/partial/fake mapping, wrong native identity, record generation, multiple obligations, code/non-code/mixed/exception/hold, failed fetch, target drift, push reject, conflict, retry exhaustion, crash boundaries, duplicates, active dirty worker, and zero provider preparations/LLM on refusals and unchanged passes. Early slice must demonstrate both admission and verification with real Git and notify Pilot/PJangler/Flume only after independent review of executable receipt. Full activation evidence (installed canonical launcher and native watcher/tick) and owner-coordinated HOLOC remote/cleanup evidence are separate later gates; preserve 33GOD-120/PX-30 holds and file ownership.

## Durable recovery design and bounded continuation

This section specifies the remaining runner; it is not a claim it exists in the first contract slice. Use phases `observed -> review-pending -> ready -> integrate-intent -> integrated-local -> publish-intent -> remote-proven -> cleanup-intent -> clean`, with protected dispositions `local-only`, `conflict`, `push-rejected`, `authority-unknown`, `retry-exhausted`, `rejected-retained`, `superseded-retained`. Per-operation immutable intent/result contains schema version, candidate-target key, owning ticket associations, owner generation, phase, per-input evidence digest, actual command/locator, expected source/target OIDs, operation ID, attempt, start/end, and `applied|refused|uncertain`. Operation ID is the digest of candidate-target + generation + phase + dependent evidence revision, not event ID or observation time. Persist and fsync intent before effects; persist result after fresh observed state. Fence every action/result against the still-current authority generation and evidence inputs; stale results cannot advance new work.

One tick may attempt at most one effect per candidate, four candidates overall, and each phase has at most three attempts at the same evidence revision. Replays reuse operation identity and attempts; uncertain intent consumes an attempt and requires actual Worktrunk/local-ref/remote/worker reconciliation before any retry. Never repeat implementation. Retry exhaustion is a visible owner action, not a clock reset. Existing tick lock serializes ticks; admission lock alone is insufficient for the later effect runner, which must recheck admission generation before effects/results. Each mutation subprocess is bounded to eight seconds, one candidate reconciliation to forty seconds. A timeout/push ambiguity is `uncertain`, not evidence no effect occurred.

Inputs are separate candidate/base, target/ref, review scope/result, worker/lease authority generation/completeness, hold generation/completeness and fresh remote target. A changed candidate invalidates its content/review dependencies; target drift invalidates remote proof/cleanup, not independent source checks. Locator/time/label refresh is not a new implementation revision. Stable protective refs under `refs/krebs/retained/<candidate-key>/<full-oid>` must retain actual rejected/superseded objects before any candidate association can be retired. Worktrunk still owns integration/removal mechanisms (`wt merge --no-remove`, explicit native remote publication, fresh proof, `wt remove` without force); no new Git/worktree engine.

**Missing installed authority:** the inspected Candystore activity reader returns bounded recent activity, not an exhaustive worker/lease inventory with completeness and generation. The first slice therefore invokes no effect runner. The smallest safe continuation is for the existing lifecycle/worker owner to expose an affirmative complete/current scope+candidate worker/lease observation through its native interface; unknown/incomplete stays protected. This is an implementation-interface dependency, not a request for Jarad's merge approval. Parent should coordinate that owner and the existing HOLOC-86 owner, not dispatch a duplicate implementer. First reviewed contract admission/verification is independently reviewable before inventory, but do not call the broader recovery path active.

## Code Map

- `krebs/bin/krebs.mjs:36-104,417-531` — installed tick/status/watch/coverage; add schema-backed admission/status CLI without weakening command validation.
- `krebs/tick/run.mjs:325-426,459-545,800-915` — lock-backed tick, owner routing and existing review/publish gates; add bounded delivery reconciliation outside board-turn dispatch, including terminal records.
- `krebs/tick/journal.mjs:21-61` — state-root convention and append-only journal; keep delivery state/snapshot under same root, not ticket `updated_at`.
- `krebs/tick/watch.mjs`, `krebs/bin/krebs.mjs:318-415` — existing event-to-board tick; no second consumer or timer. `krebs/tick/liveness.mjs:111-260` provides activity but is not affirmative worker-lease absence.
- `krebs/spec/lifecycle.v2.yaml:174-217`, `krebs/tick/README.md` — document delivery gates separately from existing ticket lanes/holds. `krebs/tick/test/{cli,watch,scopebusy}.test.mjs` — existing test harness.
- Installed Worktrunk v0.76.0: `wt list --format json` supplies local change/branch/integration observations; `wt merge --no-remove` integrates to the **local** target (default squash+rebase+hooks), then separately publish by native procedure; `wt step push` moves **local** ref only. Neither proves remote landing. `wt remove` has content-aware checks but no worker/remote guard; `--force/-D` are forbidden. Never invoke default `wt merge` before remote proof: it removes the source worktree prematurely.

## Tasks & Acceptance

**Implemented source checkpoint (independent re-review pending):**
- [x] `krebs/tick/delivery/{schema,store,authority,native,machine,remote,verify}.mjs`, `krebs/bin/krebs.mjs`, `krebs/krebs.usage.kdl` — versioned admission/read-only verification; automatic accepted-native-dispatch authority independent of owner-comment enrollment; exact record lookup/corruption scope; current-effect remote proof for normal/cherry-pick/squash. Optional native declarations still authenticate explicit applicability/rewrite evidence; their adoption is not claimed.
- [x] `krebs/tick/run.mjs`, `krebs/tick/status.mjs`, quiet-window hook — restored to original baseline behavior. Observations never suppress orphan/triage/review/implementation or owed publication. Admission still serializes with the native tick lock.
- [x] `krebs/tick/delivery/CONTRACT.md`, `krebs/tick/README.md`, `krebs/tick/test/delivery.test.mjs`, `krebs/tick/test/fixtures/delivery-*.mjs`, `krebs/tick/test/orphans.test.mjs` — hostile CLI regressions and actual `runTick`-produced dispatch journal, no magic owner comment. Exact revised execution evidence is recorded in `33god-151-review-repair.md`; the earlier `33god-151-contract-receipt.json` remains historical rejected-checkpoint evidence.
- [x] `_bmad-output/planning-artifacts/initiatives.md` — I-14 seam/ownership map only, no typed status ledger.

**Incomplete continuation (not supplied by this checkpoint):**
- [ ] Durable candidate revision/lineage, per-input evidence invalidation, scoped review reuse and global cross-ticket candidate-target action deduplication. Changed authority/generation/candidate transitions currently refuse instead of mutating the existing record.
- [ ] Worktrunk integration/publication/removal adapter and durable intent/result phases, generation fencing, attempt caps, uncertain-effect reconciliation, independent terminal-record recovery and actionable conflict/push-rejected/retry-exhausted dispositions.
- [ ] Affirmative exhaustive current worker/lease authority with completeness/generation from the existing lifecycle/worker owner; rejected/superseded unique-object retention in actual Git refs before retirement. Unknown must preserve work.
- [ ] Remaining real mutation fixtures: conflicts, push rejection, crash/restart boundaries, retry exhaustion, dirty/untracked/unpublished/live-worker cleanup protection and safe removal. Candidate CLI/watch-child/schedule-trigger fixtures are not installed native lifecycle or live Candybar execution evidence.
- [ ] Independent review of the exact committed checkpoint, reviewed landing, consumer readiness notification/acceptance, canonical launcher/watch/tick activation, Pilot-owned completion writers and HOLOC-86 owner remote/cleanup proof. No consumer dependency or held work is cleared here. The lifecycle YAML delivery documentation was not changed: an attempted patch failed syntax validation.

**Acceptance coverage:**
- **AC1:** prerequisite source/fixtures revised after rejected checkpoint; consumer readiness, explicit applicability/rewrite producer adoption and native activation remain outstanding.
- **AC2:** takeover deliberately deferred; ordinary lifecycle restored unchanged. Effect recovery/retries/review reuse/revision handling incomplete.
- **AC3:** real Worktrunk inspection and remote proof implemented; integration/publication/cleanup and protective Git refs incomplete.
- **AC4:** prerequisite real-Git normal/rewrite/refusal and CLI/tick/watch-child/schedule-trigger tests passed; mutation/restart/cleanup and installed activation proof incomplete.
- **AC5:** I-14 seam map implemented; independent source review, reviewed landing, activation and owner-coordinated HOLOC evidence outstanding.

**Given/When/Then acceptance remains the full target, not a claim of current completion:**
- Given an admitted candidate, when producer observations repeat or locators relocate, then the exact immutable snapshot and canonical key persist and unchanged checks consume no LLM turn.
- Given a completed implementation or terminal ticket, when existing event/backstop tick runs, then authorized pending delivery advances once, or a named conflict/unknown/local-only disposition remains recoverable; no ticket is silently completed by a Git attempt.
- Given squash, cherry-pick or ordinary integration, when remote proof is requested, then verified target OID, content and provenance establish integration without claiming deployment; target drift prevents cleanup.
- Given active, dirty, untracked, unpublished, held or uniquely rejected work, when cleanup is considered, then Worktrunk removal is refused and the exact work remains retrievable.
- Given independently reviewed source landed through native owner procedure, when the previously stranded HOLOC-86 candidate is assessed by its owner, then remote-target and safe-cleanup receipts are recorded; deployment/store state remains distinct.

## Implementation Notes

### Native authority implemented in the prerequisite

The initial sole owner-comment authority was rejected by independent review. `machine.mjs` now automatically derives ordinary code authority from the existing native journal's successful accepted dispatch, current GET-only ticket/lane/hold/routing readback and registered Git evidence. The caller's observation is not supplied to this producer. Across eligible registered Git roots it enumerates ticket-prefixed branches and bounded contiguous ticket-qualified commit ranges, requires one remote with a freshly advertised symbolic HEAD, and binds full candidate/base/target IDs. Missing/unavailable inventory, no exact dispatch/candidate, nonstandard ambiguous range or multiple remotes refuses. Machine provenance is `krebs-native-dispatch` with `comment:null`; it never labels an agent-authored comment as owner provenance and needs no native actor mapping/enrollment. The real tick-generated journal path is exercised in disposable fixtures with and without that mapping.

Existing authenticated native declarations remain an optional explicit source for non-code/mixed/exception or reviewed rewrite evidence. They are not automatically produced or production-adopted by this repair; unusual scopes without an unambiguous machine candidate remain unknown rather than taking caller files as new grants. No live declarations, credentials, registry or provider writes were made.

Native authority and record generation are reread during admission/verification, including already-Done. Non-code/mixed/owner-exception require authenticated allowed completion; local-only without allowance refuses and never means integrated. Multi-repository obligations are required; cross-repository source-to-target mapping is unsupported in v1. Native locators must match registered Git common-directory/project bindings. Verification neither integrates nor cleans, prepares provider writes or invokes an LLM. Whole operation is bounded to forty seconds, subprocesses to eight seconds (native Git identity probes to two); Node22 callers invoke the separately pinned Node24 runtime.

### Checkpoint truth

The baseline frontmatter was recorded after initial code, not retroactively claimed to precede it; `baseline_commit` identifies the original source base. Candidate `fbf7a7023a7e673fac0c82a764eb2c6f40a07821` passed its original 214-test suite but independently failed four hostile probes; that receipt does not establish correctness of the revised source. This repair runs focused and native checks again with separate evidence. The source remains partial, not installed enforcement, consumer readiness or authority to clear PX-41/PJAN-242 dependencies. No push/merge, deploy/restart, child writes or board mutations occurred.

## Spec Change Log

- Reconciled implemented prerequisite versus remaining recovery/activation work and final native-suite evidence; no feature expansion in the bounded checkpoint.

## Review Triage Log

- Four independently reproduced failures accepted: (1) sole manual-comment authority, (2) historical-only integration after revert, (3) unscoped corrupt-record takeover, (4) observation-only lifecycle freeze. All route to in-scope repair under the parent's explicit direction; keep strict schema, fresh provider/remote checks, actual Worktrunk and ownership isolation. Exact revised commit requires parent independent re-review before push/landing.

## Verification

Revised focused hostile checks passed **8/8**, duration `31335.078146 ms`, after the four new regressions first failed **0/4** against rejected source. Pinned Node24 `v24.15.0` actual native package `npm --prefix krebs test` passed **219/219**, duration `71972.803257 ms`, exit 0; Node22 `v22.22.2` consumer returned status 0 / `INTEGRATED`. [Repair evidence](33god-151-review-repair.md) records the exact commands, real tick-generated machine authority and limits. Historical [contract receipt](33god-151-contract-receipt.json) and original investigation remain explicitly superseded checkpoint evidence. Only documentation/evidence changed after the revised native run. Full mutation/crash/conflict/push-reject/cleanup cases, installed activation, consumer enforcement and HOLOC owner proof remain unimplemented/unverified. Exact revised commit requires parent independent re-review; no self-approval, push or merge.
