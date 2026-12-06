---
title: '33GOD-151: reconcile candidate delivery through Worktrunk'
type: 'feature'
created: '2026-11-30'
status: 'in-review'
baseline_commit: '7ac2ef81d0df11e5aa46ad7332aa2aa45ae0cc14'
baseline_capture_note: 'Recorded late during continuation; earlier code preceded required frontmatter capture. baseline_commit identifies the original base, not the later checkpoint candidate.'
route: 'dispatch'
review_loop_iteration: 3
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

## Fresh supervised continuation — 2026-12-06

Start revision: `431797ffd0b8041960afa6a4c48c8b88d19f469e`, fresh `origin/main`; isolated Worktrunk branch `33GOD-151-native-recovery-20261206`. Preserve the historical baseline and frozen intent above. Build accepted handoff and recovery for every registered dispatched scope, not a ticket-name convention. The supervisor accepts explicit exhaustive immutable obligations and explicit target policy under its actual gateway dispatch/run; observations cannot make those grants. Independent exact-candidate review and parent landing remain required. Unknown worker/lease or protections preserve all work. No child edits or board writes in this implementation turn.

## Resumed first slice — observation ingestion, not completion admission

Direct owner clarification resumes this same worker from `2a2bcb6cb6b11dbeae529798b0c1b5917de52e61`. Deliver the independently usable observation schema and intake/readback without waiting for accepted-handoff authority, fleet inventory or consumers. The blocked label is the parent's prior handback; parent owns its reconciliation. Frozen full-ticket intent and baseline remain unchanged.

Implement `observation-v1.schema.json` (`krebs.delivery.observation.v1`) and native validation; CLI `delivery ingest|validate-observation --input ABSOLUTE_JSON --json`, `read-observation --id SHA256 --json`, `read-snapshot --sha256 SHA256 --json`, `observation-schema --json`. The observation re-review removes completion verbs/imports from CLI/help/usage entirely. Preserve their unique prototype source dark, experimental/not ready and fail-closed, exercised only through the test fixture driver. Ordinary tick/status/watch are unchanged.

Candidate identity binds conservative canonical qualified source repository, immutable OID, proposed qualified target repository/full ref (or explicit null unknown). Tickets, project aliases, manifests, paths, scans and timestamps only associate observations. Preserve exact original bytes/digest/state-relative reference and incomplete/error coverage, registered project/manifest claims, terminal tickets, unresolved owner/protections, Worktrunk configuration/reason and source/time/OID-bound remote evidence. Local Git reads may verify repository identity/object existence; no target grant is inferred. Cross-ticket/project aliases add associations to the same verified identity; forks remain separate. Rewrite lineage explicitly references an existing different-OID record at the same canonical source+target, with retained evidence; never patch-dedupe.

Use the existing delivery lock and atomic immutable snapshot convention. Validate before writes, scope corruption to the requested candidate/snapshot, publish snapshot before atomic record update, exact replay is idempotent, refreshed metadata preserves candidate/action identity. Import/readback must never invoke integration, push, removal, dispatch, native completion authority, network or LLM. Effective authorization/worker/hold/remote/integration/cleanup remain unknown regardless of observational claims.

Acceptance for this slice: actual CLI/disposable Git+Worktrunk fixtures demonstrate schema invalid/no writes, exact bytes/digest readback, replay/relocation/project alias stability, multiple ticket associations including terminal, distinct evidence-linked rewritten OID retaining source, refused cross-repo/target lineage, preserved unknown/incomplete/error evidence and measured zero effect/turn/model calls on repeat. Run focused then native package suite with Node24 and canonical dependency overrides. Commit scoped source incrementally; no push/landing before independent review. Full ticket stays open; schema/intake readiness never means completion verifier or recovery readiness.

**Observation re-review correction:** [Review-fix receipt](33god-151-observation-review-fixes.md) supersedes the 5/226 checkpoint evidence: four new groups reproduced RED **0/4**, then all observation tests passed **9/9** and the pinned Node24 native package suite **230/230**. Fixes bind file identity to the real absolute bare Git root, share stateless URI checks, count Unicode code points, reject dot-prefixed ref components and fatally decode UTF-8 with input-2/corruption-3 semantics. An 18-case Python Draft202012/native validate/actual-ingest corpus and native loader/effect observer ran. The shipped public delta is observation-only; prior completion source remains preserved but unimported, with a test-only driver. Independent review must cover the complete root diff, not just the latest repair commit. No landing/activation or full-ticket readiness is claimed.

**Historical slice checkpoint:** source `1992710a6c3e216b4349611afcb4dd883aa2c59a` and `4f32deb96b2c7022ad069fc1f90c7ed10f9a2208` implemented the first interface but failed independent observation review. [Earlier native receipt](33god-151-observation-intake-receipt.md) is historical evidence, not the current validation/dependency-closure claim.

## Current checkpoint — prerequisite NOT READY

Independent review rejected `fbf7a7023a7e673fac0c82a764eb2c6f40a07821` for four defects. The next candidate `6d94475d0d06bc93f4edd33005d2c83144978562` repaired current-effect proof, exact corruption scope and ordinary lifecycle, but independently failed again: remote symbolic HEAD was promoted to target authority and ticket branch/message scanning certified completeness while omitting unqualified/detached obligations. Its 219 passing tests did not establish sound authority.

The bounded correction chooses the parent's explicitly allowed safe fallback: **remove `machine.mjs` and its native-reader import/invocation, retain fail-closed behavior, and mark the prerequisite not ready.** No supported accepted-handoff producer has been implemented. There is no claim that an implementation-start dispatch is accepted completion, that remote HEAD grants a target, or that naming conventions establish an exhaustive obligation set. No new policy, routine owner approval, credentials or enrollment is invented.

## Contract and gates

One obligation binds canonical repository, immutable candidate/base, qualified target repository/full ref and qualified ticket. Fresh GET-only registry/provider/manifest reads bind native identity, owner routing and holds. Caller cwd, paths, remote names, branch names, commit text and observations are not authority. Unknown identity, target, exhaustive handoff, worker or holds must refuse/preserve. Code requires all accepted owned obligations; mixed/non-code/exception additionally require authenticated allowed-outcome evidence. Local-only is never integration. Report `integrated`, deployed and store-published separately.

Historical `delivery admit|verify` mechanics are now inaccessible from the public CLI/help/usage and outside its dependency closure. Unique prototype modules remain preserved and regression-tested through `krebs/tick/test/fixtures/delivery-prototype.mjs` only. Their versioned mechanics, timeouts and Node22 consumer fixture below describe experimental code, not a shipping command, consumer contract or completion-readiness claim.

Without a qualifying authenticated native declaration, admission refuses and verification returns `AUTHORITY_UNKNOWN`; a real successful dispatch, conventional candidate, remote main landing or caller-proposed target cannot change that. Retained authenticated owner-declaration parsing supports disposable verification/applicability/rewrite fixtures, but has no supported production producer/adoption demonstrated here. It remains an unresolved enrollment dependency, not the accepted ordinary delivery path. Do not manufacture owner comments to bypass the gap. Caller observations cannot mint provenance or completeness.

A supported continuation must run a supervised scoped `delivery handoff` producer under existing successful dispatch authority, persisting **accepted completion/handoff**, qualified ticket/repository, immutable candidate/base, explicit accepted target, exhaustive obligations and provenance bound to actual worker ownership plus run/dispatch generation. Target comes from explicit existing native policy/handoff; completeness from an accepted lifecycle record. Inventory discovery is not that record. Validate producer ownership and prevent producer observations from generating these grants. No such supported producer is claimed by this checkpoint.

Durable state uses `$KREBS_STATE_DIR/delivery/records/<fully-qualified-ticket-key>.json` and immutable `delivery/snapshots/<sha256>.json`, file/parent fsync and atomic replacement. Admission takes native tick lock then admission lock. Exact replay can refresh metadata/locators without changing action identity; changed authority/candidate/generation currently refuses pending reconciliation. Fresh authority is reread even for already-Done or previously admitted records, so old heuristic grants cannot independently produce a PASS. Scoped `present|absent|corrupt` lookup never scans unrelated records or invents fleet ownership. Completed creation refuses `PRECREATE_UNBOUND`; Pilot must guard before preparations.

Fresh remote proof invokes actual installed `wt list --format json` schema 2, validates remote identity, fetches immutable source/base and explicit target into disposable TMPDIR storage, rechecks target drift and rereads authority/record. Normal landing requires ancestry. Cherry-pick requires complete ordered mapping, exact binary diff and `-x` original OIDs. Squash requires complete-range content/provenance and authenticated review evidence. All methods also require candidate-touched path mode/type/object equality or deletion absence at current target. Unrelated evolution may pass; intentional revert, overwrite or same-path successor conservatively refuses without a supported authenticated successor disposition. Never reapply intentional reverts. Integration is not deployment/store publication.

**Observation is not finished-code takeover.** Native `run.mjs`/`status.mjs` remain at original baseline behavior: orphan release, triage, reviews, implementation dispatch, owed publication, slots and quiet-window behavior are not suppressed by observations, including zero-obligation, reopened, terminal and changed-generation records.

## Remaining recovery design — not implemented

Use the existing tick/watch/backstop, never a new scheduler. Proposed phases remain `observed -> review-pending -> ready -> integrate-intent -> integrated-local -> publish-intent -> remote-proven -> cleanup-intent -> clean`, with dispositions `local-only`, `conflict`, `push-rejected`, `authority-unknown`, `retry-exhausted`, `rejected-retained`, `superseded-retained`. Persist/fsync immutable candidate+generation+phase+dependent-evidence intents before effects, record applied/refused/uncertain results afterward, reconcile uncertainty before retry and fence against stale authority.

Proposed bounds: one effect per candidate per tick, four candidates per tick, three attempts per phase/evidence revision, bounded subprocesses. Repeated events reuse operation identity, not event timestamps. Never repeat implementation. Candidate changes invalidate dependent content/review checks; target drift invalidates remote/cleanup proof, not independent source checks; locator/time/label refresh is not implementation revision. Unchanged passes consume no LLM turn. Validated finished-code takeover requires a bounded revision escape before native dispatch behavior changes.

A complete/current affirmative worker/lease and hold inventory with generation is missing; bounded Candystore activity is not absence proof. Unknown preserves. Before retiring rejected/superseded unique work, retain actual objects under stable `refs/krebs/retained/<candidate-key>/<full-oid>`; JSON is insufficient. Worktrunk owns Git mechanisms: `wt merge --no-remove`, native explicit publication/fresh proof, then guarded non-force `wt remove`. No default merge that prematurely removes source, force removal, bulk prune or hook bypass.

## Code Map and ownership

- `krebs/bin/krebs.mjs`, `krebs/krebs.usage.kdl`: candidate admission/verification CLI; canonical launcher remains a separate activation gate.
- `krebs/tick/delivery/{schema,authority,native,store,remote,verify}.mjs`: validated protocol, fresh native reads, durable records, exact lookup and current remote proof. `machine.mjs` is removed, not an alternate Git/authority engine.
- `krebs/tick/delivery/CONTRACT.md`, `krebs/tick/test/delivery.test.mjs`, `krebs/tick/test/fixtures/delivery-*.mjs`: executable contract mechanics and affected disposable CLI/real-Git tests.
- `krebs/tick/{run,status,journal,watch,liveness}.mjs`: existing lifecycle/journal/event/lock seams. Recovery changes are deferred; tick/status restored to baseline.
- `krebs/spec/lifecycle.v2.yaml`: unchanged; earlier attempted documentation patch failed validation and did not land.
- `_bmad-output/planning-artifacts/initiatives.md`: I-14 seam/ownership map only. Parent-child source boundaries, 33GOD-120/PX-30 holds, 33GOD-48 and older 33GOD-64 worktree remain untouched.
- Installed Worktrunk `v0.76.0`: inspection/integration/removal mechanisms. Local integration or `wt step push` local-ref motion is not remote proof; no child source ownership is acquired by observation.

## Tasks and acceptance coverage

- [x] Versioned admission/read-only verifier mechanics, immutable snapshot/store integrity and exact qualified corruption scope.
- [x] Fresh normal/cherry-pick/squash historical plus current-effect proof through actual Git/Worktrunk fixtures.
- [x] Restore ordinary lifecycle unchanged; observation alone never takes over native work.
- [x] Remove guessed target/completeness authority and reproduce hostile regressions RED before correction.
- [x] I-14 ownership/seam map; no typed status ledger.
- [ ] Supported accepted machine-native handoff producer and sound ordinary authority without manual enrollment; prerequisite **NOT READY**.
- [ ] Candidate revision/lineage, scoped review reuse, dependent-check invalidation and cross-ticket action deduplication.
- [ ] Real integration/publication/cleanup runner, fenced durable intents/results/retries, crash reconciliation and terminal-record recovery.
- [ ] Affirmative complete worker/lease authority and actual protective unique-object retention.
- [ ] Real mutation/conflict/push-reject/restart/live-worker/dirty cleanup fixtures and installed native-lifecycle activation proof.
- [ ] Exact independent review, reviewed landing, canonical activation, Pilot enforcement/consumer acceptance and existing HOLOC-86 owner's remote integration/safe-cleanup receipt.

**AC1:** verifier mechanics exist but supported authority/consumer readiness remains unresolved. **AC2:** native lifecycle restored; recovery/review/revision machinery unfinished. **AC3:** Worktrunk inspection/proof exists; integration/retention/cleanup unfinished. **AC4:** affected prerequisite fixtures pass; mutation/restart/installed lifecycle proofs incomplete. **AC5:** I-14 map only; reviewed landing, activation, enforcement and real owner acceptance incomplete. No AC is certified complete by this checkpoint.

## Given/When/Then acceptance — full target, not current completion

- Given an admitted accepted handoff, when observations repeat or locators relocate, then exact immutable snapshots and canonical identity persist and unchanged checks consume no LLM turn.
- Given finished implementation or terminal ticket, when existing event/backstop fires, then authorized delivery advances once or named recoverable refusal remains; no repeated implementation or completion from a Git attempt.
- Given normal/rewrite landing, when proof is requested, then explicit fresh target content/provenance AND current effects establish integration, never deployment; drift/revert prevents completion/cleanup.
- Given active, dirty, untracked, unpublished, held or uniquely rejected work, when cleanup is considered, then removal refuses and actual unique work remains recoverable.
- Given reviewed source landed natively, when the existing HOLOC-86 owner accepts the stranded candidate, then remote-target and safe-cleanup receipts establish the outcome without another implementer.

## Review triage and verification

Review iteration 2 accepts both new authority findings; the safe-removal alternative is used instead of rushing an unproved handoff producer. Frozen intent is unchanged. `33god-151-review-repair.md` and earlier receipts are historical evidence of rejected candidates, not current sound-authority claims. The late baseline capture remains disclosed.

Three `authority-review:` tests ran first against rejected source: **0/3**, `2825.207693 ms`, test exit 1. After removal, `node --test krebs/tick/test/delivery.test.mjs` passed **20/20**, no failures/skips/cancellations, `95352.625119 ms`, exit 0, Node24 `v24.15.0`, actual Worktrunk `v0.76.0`. It exercises actual `runTick`-produced dispatch and CLI refusal for preview HEAD/main lacking the candidate, unqualified and detached obligations, substituted base, changed tip and both actor-mapping variants; retained remote-effect/store/lifecycle/declaration fixtures also pass. Full package and Node22 consumer were not repeated; previous 219-pass evidence remains historical only.

[Authority-removal evidence](33god-151-authority-removal.md) identifies the exact prior out-of-scope skill write and its preserved hash; it grants no skill publication authority. No new skill edits, live provider writes, main/child edits, board mutations, pushes, merges, service restarts or schedulers. Exact candidate requires parent independent re-review; parent handles handback and branch preservation. Full recovery remains unfinished.

## Review Triage Log — rejected 20327ad

This continuation supersedes the first 2026-12-06 handoff claim, not the frozen intent or historical baseline. Independent report: canonical `runtime/coordination/33god151-execution-20261206/independent-review.md`, exact rejected source `20327adbc934dc968cb82232fc711bf1bb3568a7`. Same worker and isolated branch, no landing. All six blocking claims are verified, not dismissed because the first handback called itself a candidate. The permitted fail-closed incomplete checkpoint is used while the maintained native accepted-result interface is unresolved; it is not a fix delivering the full story.

| Finding | Verdict / route | Actual evidence and disposition |
|---|---|---|
| 1. Caller target-policy label is not a target grant | high / bad_spec | `reproduction-red.log`: `ungranted-preview-alone` returned accepted/admitted/`INTEGRATED` with the candidate only on ungranted preview. New regression first failed before correction (`regressions-red.log`, exit 1). Public completion routes removed and direct native/handoff functions refuse before effects; exact same CLI probe now returns exit 2. An actual accepted explicit policy reference is still required; no remote HEAD or caller flag is promoted. |
| 2. Caller exhaustive set/applicability and arbitrary non-code allowance | high / bad_spec | RED omitted finished second-product grandchild still returned `INTEGRATED`; caller exemption returned `ALLOWED_OUTCOME`. Current hostile scenarios cover omitted product and arbitrary allowance; public accept/admit/verify never succeed or write state. No replacement authoritative completeness/applicability producer is claimed. |
| 3. Environment impersonates supervisor | high / bad_spec | RED same invocation changed only `HERMES_SESSION_ID`: ordinary caller refused, forged supervisor accepted. Current CLI refuses both; direct `supervisedEvidence(...,{accepting:true})` throws before journal reads. Installed Hermes has a real private process-bound claim; reading its rows or matching environment is not consuming that claim boundary. |
| 4. Reviewer independence, descendants and unknown worker not authoritative | high / bad_spec | RED reviewer implementation history, live grandchild and unknown worker cases accepted. Current regression covers all plus omitted finished product; direct adapters refuse. Positive remote-effect tests use explicit synthetic trusted input only and do not certify independence or idle/cleanup. The affirmative native role/descendant/lease record is unresolved. |
| 5. Generation 1/all-child/revision trap | high / bad_spec | RED generation 2 and changed candidate refused after initial acceptance; earlier rejected child poisoned a later attempt. Current source accepts no generation and retained rejected bytes cannot grant authority or be overwritten, including direct replay/changed-candidate calls. A valid superseding accepted-generation protocol and scoped review reuse are still absent, not papered over by lifting a numeric check. |
| 6. No usable real producer/recovery/activation | high / bad_spec | Independent real child had ordinary prose rather than required attestations. Installed native interface audit shows the generic receipt dispatcher refuses delivery operations `invalid_params`; `execution.finish` accepts no acceptance payload, delegation completion is an arbitrary result. Root tick/status/watch are unchanged. Recovery, cleanup and native activation remain unimplemented; concrete owner/interface dependency below. |
| Native-suite verification gap | high / patch (test boundary migration) | Historical independent full suite 230/248, 18 failures. Seventeen fixtures assumed retired comment authority: migrated mechanics to an explicit test-only already-trusted adapter, never restored public comment acceptance. Remaining loop test expected inline YAML; fixed format assertion for existing block YAML while retaining exact 3 attempts/3 hours, 3 attempts/30 minutes and 12-per-tick constants. Current focused 47/47 and full package 249/249, exit 0; this proves refusal plus retained mechanics, not missing native acceptance/recovery. |

## Concrete interface dependency and executable next action

Installed owner repo `/home/delorenj/.hermes/hermes-agent`, full revision `a4a21828208d87de2b63963c6a696504834882e6`, was read without modifying it. `gateway/session_worker.py:17-52` has the supported profile/principal/PID-birth/private-claim/execution-generation checks. `persistence/workers/executions.py:195-203` exposes generic persisted operations and empty `execution.finish`, not completion obligations. `persistence/sqlite/workers/_receipt.py:125-162` has a closed handler set; the executable audit calls its real dispatcher with a holder that rejects all store access and observes `invalid_params` for delivery acceptance/read/inventory requests. `persistence/workers/delegations.py:46-52,111-112` permits arbitrary result dictionaries; their persistence alone does not give accepted target/exhaustiveness/role semantics. This is a bounded audit of these maintained interfaces, not a claim that source search proves global absence.

Unsatisfied interface: a process-bound native owner-accepted result/receipt and supported readback carrying qualified run/worker generation, exact candidate/base, registered explicit target-policy reference, accepted exhaustive obligations/applicability, independent reviewer role/scope, revision/supersession and complete affirmative descendant/lease protection. Ordinary source-delivery permission remains valid; it is not the missing fact. PJangler identity/observation is also not that fact. Root cannot fabricate the runtime owner claim/role record by writing a JSON file or SQLite table.

Owners: `hermes-agent-pm` for the existing worker/result receipt boundary, `bloodbank-pm` for the actual gateway command/run join; parent `33god-pm` coordinates. No child ticket was created/changed and no owner request was sent by this worker. Prepared owner request, audit source and actual receipts are in canonical root `runtime/coordination/33god151-execution-20261206/`. Parent can execute the documented checked owner request through the existing invocation command; it asks the owner to identify an existing supported boundary first or implement the narrow extension in its own BMAD. No new operator ceremony, invented owner comment, scheduler, crypto platform or duplicate implementation dispatch.

Reproduce the exact bounded installed-interface check (does not open a live store):

```text
/home/delorenj/.hermes/hermes-agent/.venv/bin/python /home/delorenj/code/33GOD/runtime/coordination/33god151-execution-20261206/interface-audit.py
```

After owner-provided native evidence is available, root's exact next implementation is to replace the dark adapter with that accepted boundary, model revisions/accepted attempts separately, then integrate fenced bounded Worktrunk phases and fresh remote/cleanup proof under existing tick/watch. Unknown owner/worker/hold remains preservation, never permission to remove. Do not absorb 33GOD-120/PX-30 provenance/fence or 33GOD-48; existing scope/holds are unchanged.

## Revised checkpoint verification and remaining acceptance

- Actual reviewer probe source is preserved in canonical evidence; RED and AFTER receipts are separate. Same actual candidate CLI/disposable Git/installed Worktrunk probe ran after shutdown: all 14 completion cases refuse, harness exit 0. No provider writes or native acceptance were performed.
- New hostile regression captured RED exit 1 on its first scenario; only that scenario was individually proved RED by this added test. The independent probe covers the wider rejected behavior. Current tests additionally assert direct native/handoff refusal, retained rejected bytes on replay/revision, and public observation dependency closure/no effect calls.
- `heavy mise exec node@24 -- node --test krebs/tick/test/handoff.test.mjs krebs/tick/test/observations.test.mjs krebs/tick/test/delivery.test.mjs krebs/tick/test/loops.test.mjs`: final executable tree 47/47, no fail/skip/cancel, exit 0, 73140.413471 ms (`focused-exact.{log,json}`, log SHA256 `ea27b8d2289a5e983f6814558ba78a3f70205a4faa589ef4194beb97340180ff`).
- `heavy mise exec node@24 -- npm --prefix krebs test`: final executable tree 249/249, no fail/skip/cancel, exit 0, 73772.983593 ms (`full-native-exact.{log,json}`, log SHA256 `9b71c98dd4aff83be83f0da12426d4caf06766a980ee7b3d0a20b7450e29e060`). Only documentation/frontmatter/evidence changed afterward; canonical handback pins the committed source manifest. Intermediate migration failures remain visible, not relabelled passes.
- Test positives preserve original useful current-effect, normal, complete cherry-pick and squash, revert/replacement, multi-obligation and integrity coverage. They run under `delivery-boundary-loader.mjs` / `delivery-trusted-boundary.mjs`, explicitly synthetic already-trusted inputs. Production has no fixture override. These passes cannot prove authority or a real owner.
- Public CLI is observation-only and the retained direct completion adapter always refuses. All unique rejected modules remain. No implementation recovery/Worktrunk mutation runner, object retention, revision/review protocol, terminal takeover, installed activation or real HOLOC-86 acceptance exists.

**Acceptance for independent review is bounded to safe incomplete source checkpointing. No AC1–5 is certified complete.** Parent still owns exact-candidate review, any landing/activation, board handback and owner coordination. No push, board write, child edit, profile/skill edit, service restart, scheduler change or unsafe cleanup occurred in this correction. The legacy worktree handback is marked superseded; real current evidence is in canonical root runtime coordination.
