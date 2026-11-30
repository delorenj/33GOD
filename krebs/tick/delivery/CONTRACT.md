# Delivery contract v1 — revised prerequisite, not activated

Krebs owns this protocol; Pilot consumes verification and PJangler admits observations. Neither consumer owns a Git verdict or a second delivery ledger. Executable validators: [`schema.mjs`](schema.mjs); candidate CLI: [`../../bin/krebs.mjs`](../../bin/krebs.mjs). Canonical PATH `krebs` still runs shared main until independently reviewed source lands. This is not installed enforcement or full recovery.

## Invocation and bounded result

```text
krebs delivery admit --input /absolute/observation.json --json
krebs delivery verify --input /absolute/request.json --json
```

Arguments are ordered as shown. Input is one regular JSON file, at most 1 MB. stdout is one JSON object plus newline with `version:1`, `ok:boolean`, `reason:string`. Exit 0 means `ADMITTED`/`REPLAY`, `INTEGRATED`, or separately authenticated `ALLOWED_OUTCOME`; 2 invalid input/usage; 3 refusal/unknown, including runtime/remote failures. A signal, timeout, nonzero exit, malformed/missing output or unknown version always refuses completion. Whole operation deadline: 40 seconds; native-authority children and Git/Worktrunk subprocesses: at most 8 seconds within that budget; native Git identity probes: 2 seconds. Caller timeout: 45 seconds, output cap: 2 MB.

A zero-dependency Node >=22 caller uses `spawnSync('krebs', ['delivery','verify','--input', absolutePath,'--json'], {encoding:'utf8',timeout:45000,maxBuffer:2000000})`. Existing Pilot/Bloodbank configuration is inherited; no new credentials or enrollment. The installed launcher pins Node24; the [consumer fixture](../test/fixtures/delivery-consumer.mjs) invokes the candidate with that runtime without editing the live launcher.

## Automatic native authority, not caller authority

Identity is exact provider + instance URL + workspace + board UUID + ticket UUID, with ref/scope checked against the native provider, Bloodbank board resolver, registry and registered `.project.json`. Candidate identity is SHA256 of `[qualified repository, immutable candidate OID, qualified target repository, full target ref]`. Paths and remote names are locators, not grants. Each obligation must resolve inside its registered owner's real Git repository. An uninitialized child resolving to its parent refuses; cross-repository source/target forks are unsupported in v1.

The sole manual owner-comment authority in rejected checkpoint `fbf7a7023a7e673fac0c82a764eb2c6f40a07821` was insufficient. The automatic producer [`machine.mjs`](machine.mjs), invoked by the existing native reader, now joins:

1. Fresh GET-only provider identity, current started/completed lane, complete lifecycle labels and registered board owner. Human/blocked/needs-input/failed holds refuse.
2. The existing native tick journal's exact scope/workspace/board/ticket/ref `dispatch.intent`, matching successful `dispatch.write` and `dispatch.publish`, with no dropped dispatch. An observation or ticket branch alone cannot grant authority.
3. Registered Git roots/common directories and manifests, enumerated independently of the caller's obligation set. All eligible registered scopes must be readable. Inventory is capped at 64 repositories; journal at 8 MB; the bounded native child may refuse large inventories rather than guess completeness.
4. Ticket-named local branches (exact ref or ref followed by `-` or `/`) and a contiguous ticket-qualified non-merge commit-message range, at most 128 commits. Each candidate requires one remote and its freshly advertised symbolic default HEAD. Multiple remotes, unknown target, nonstandard range or absent candidates refuse instead of taking the caller's proposed target.

Machine provenance is `issuer:"krebs-native-dispatch"`, `comment:null`, source kind `native-dispatch-standing-policy-v1`, with dispatch/command IDs and inventory digest. It is not an agent comment relabeled as owner provenance. The real `runTick` producer plus actual admission/verification CLI is exercised with and without native actor mapping, with no owner declaration. This is a bounded conventional-code path, not a universal complete inventory claim: missing/unsupported scopes, non-ticket branches, changed ranges or unavailable journal/remote remain unknown. No live enrollment or authority write was performed.

### Optional explicit declaration source

Existing GET-only native declarations remain supported for explicit applicability/allowance and reviewed rewrite evidence. The registered `company_identity.plane.native_actor_id` must authenticate their actual comment actor; missing mapping does not disable the machine path. A declaration contains `<pre data-krebs-delivery="1">JSON</pre>` with `kind:"krebs-delivery-authority"`, `version:1`, `complete:true`, positive generation, project ID, exact ticket, applicability and exhaustive obligations. Highest unique generation wins; malformed/conflicting owner-authored declarations refuse. The repair does **not** supply or claim production adoption of a producer for these optional declarations. They are not the required ordinary-code enrollment step. Caller files cannot substitute for native provenance.

Code requires all obligations integrated. Mixed additionally requires authenticated `allowance:{issuer:<scope>,evidence:<native-owner-evidence>,allowedOutcome:"completed"}`; non-code requires that allowance and zero code obligations. An owner exception preserves listed candidates and returns `ALLOWED_OUTCOME`, `integrated:false`, optionally `localOnly:true`. Local-only without allowance refuses. Holds override all allowances; deployment/store publication remain `unknown`.

Completed creation (`operation:"create",destinationGroup:"completed"`) returns `PRECREATE_UNBOUND` before native reads/admission. Pilot must enforce it before provider preparations in every shared create path. Already-Done verification is always fresh, never a cached PASS.

## Wire and durable readback

Observation fields: `version,producer,projectId,scanId,observedAt,coverage:{complete:true},ticket,applicability,obligations`. Obligations contain `repository,targetRepository,targetRef,remoteName,candidate,base,repoPath,owner`, optional mapping. Request fields: `version:1,ticket,operation,destinationGroup:"completed"`. Missing obligations, caller-added request targets, wrong workspace/scope, malformed full OIDs, duplicates or unknown schema fields refuse. Arbitrary nested authority fields are not claimed to be strictly rejected.

State follows existing `KREBS_STATE_DIR`, otherwise XDG/default `~/.local/state/krebs`. `delivery/records/<ticket-key>.json` retains qualified identity, generation, authority provenance/digest, obligation keys, producer/project/scan/time/coverage and immutable snapshot reference. Snapshot bytes live at `delivery/snapshots/<SHA256>.json`; reads rehash them. Admission takes native `tick.lock`, then `delivery/admit.lock`, refuses busy without waiting, and fsyncs file/parent with atomic replacement. Exact replay reuses the record; locator/metadata/reordered-obligation refresh preserves action identity and cannot redirect verification from the native registered locator. Changed authority/generation/candidate still refuses pending later reconciliation.

Lookup addresses the exact provider/instance/workspace/board/ticket hash; it never scans unrelated files. `inspectDeliveryRecord(ticket)` distinguishes `present`, `absent`, `corrupt` with a scoped item/detail; `hasDeliveryRecord(ticket)` is true only for a validated present record. No fleet-wide ownership is invented from unrelated corruption.

**An observation is not a finished-code handoff.** Record existence does not suppress orphan release, triage, review, implementation dispatch, owed publication, slot accounting or quiet-window rearming. `run.mjs` and `status.mjs` are restored to original baseline behavior. Zero-obligation, changed-generation, reopened and terminal observations cannot trap native work. A future recovery runner needs validated finished-code takeover and a revision escape before changing that behavior.

Successful verification returns authenticated authority, exact request, record/generation/snapshot, full obligations, fresh proofs, verification ID/time and separate integration/deployment/store states. Refusal reasons include `PRECREATE_UNBOUND`, `AUTHORITY_UNKNOWN`, `GENERATION_CHANGED`, `APPLICABILITY_UNKNOWN`, `REMOTE_UNPROVEN`; usage is `INVALID_REQUEST`, outer admission failure `ADMISSION_REFUSED`. Ticket-bound refusals name a stable item, owner and read-only `krebs status` next action, not an implemented retry API. No `delivery-pending` status or automatic takeover remains.

## Fresh historical landing AND current candidate effects

Each proof invokes actual installed `wt list` with schema 2, CI/full and summary collection disabled; validates remote identity; fetches immutable source/base and fresh advertised target into a disposable bare repository under profile TMPDIR; then rechecks the full target ref. No tracking-ref cache is authority. All obligations are re-proved at the end and authority/record reread; drift refuses. This is operation-bound evidence, not a provider/Git transaction or remote lock.

Ordinary proof requires candidate ancestry of the fresh target. Rewritten proof requires complete ordered original-to-landed mapping for every source commit, at most 128 non-merge commits. Landed OIDs must be target-reachable. Cherry-pick needs complete binary-diff equality, order and exact `-x` full-OID provenance; squash needs complete-range equality, all original provenance OIDs and authenticated owner `reviewedBy`/`reviewedEvidence`. Neither content nor trailer alone passes. Comparisons preserve whitespace and disable external diff/textconv.

Historical landing is insufficient: every path changed in `base..candidate` must still have exactly its candidate-tip mode/type/object entry in the current target, including deletion absence. Recursive tree entries include directories, preventing a replaced deleted path from passing. Unrelated paths may evolve. Empty effects, non-UTF8 paths, revert, overwrite or same-path evolution conservatively refuse with `REMOTE_UNPROVEN`. No supported authenticated successor-disposition relaxation exists yet; even legitimate same-path successors refuse rather than silently waiving an older obligation. Verification never reapplies intentional reverts.

## Execution evidence and remaining gates

[Repair evidence](../../../_bmad-output/implementation-artifacts/33god-151-review-repair.md) distinguishes the four new regressions first failing (0/4) from revised focused success (8/8, `31335.078146 ms`) and actual native package suite (219/219, `71972.803257 ms`, exit 0). Runtime: Node24 `v24.15.0`; Worktrunk `v0.76.0`; Node22 `v22.22.2` consumer returned status 0/`INTEGRATED`. All Git remotes/worktrees and GET-only provider fixtures were disposable under profile TMPDIR. Candidate CLI dry-run tick/watch-child tests are not installed watcher/Candybar activation. The earlier contract receipt is historical evidence of the rejected checkpoint, not repaired correctness.

Still deferred: integration/push/cleanup runner, durable effect/retry/crash reconciliation, affirmative worker/lease generation, protective unique-object refs, scoped review reuse/rewrite lineage and terminal-record recovery independent of board listing. Automatic producer inventory conventions and optional declaration producer adoption remain limited as above. AC5 requires independent re-review of the exact revised commit, reviewed landing, canonical activation, Pilot enforcement and HOLOC-86 owner's remote integration/safe-cleanup receipt. Do not clear PX-41/PJAN-242 readiness or claim full AC completion. No push/merge, live provider write, restart, child-source edit or new scheduler was performed.
