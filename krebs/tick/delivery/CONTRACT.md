# Completion handoff candidate v1 — review gate, NOT READY for consumers

**Observation intake remains separate and usable:** see [OBSERVATIONS.md](OBSERVATIONS.md), portable [observation-v1.schema.json](observation-v1.schema.json), and `krebs delivery ingest|validate-observation|read-observation|read-snapshot|observation-schema`. Intake grants no completion, delivery, cleanup or dispatch authority.

**Current source candidate, not accepted/released:** `krebs delivery accept|read-handoff|admit|verify|read-record` are wired in this isolated branch; neither a reviewed landing nor canonical activation nor Pilot consumer enforcement has occurred. Do not clear PX-41 or PJAN-242 holds. The former comment-declaration route is removed from `native.mjs`; it is no longer an enrollment option. Old prototype tests that expect owner-comment success are obsolete and must be migrated rather than treated as evidence for this candidate. There is still no integrated recovery/Worktrunk push/cleanup runner.

## Supervised handoff producer and boundaries

`krebs delivery accept --input /absolute/handoff.json --json` accepts a single `krebs.delivery.handoff.v1` object only in the live dispatched supervisor's process (matching native `HERMES_SESSION_ID`, `HERMES_SESSION_MESSAGE_ID`, profile, gateway execution start event/context and generation). Exact registered Plane/project authority is rechecked by `native.mjs` before admission and on verification. The handoff binds a qualified ticket, project ID, immutable candidate/base and explicit full target ref per obligation, `targetPolicy:"explicit-ref"`, `exhaustive:true`, complete applicability, run command/dispatch/envelope/start event, supervisor session generation, and all finished supervised child worker and independent reviewer final-message digests. Each child final must attest the identical material hash with `krebs.delivery.worker-result.v1` or `krebs.delivery.review.v1` (`verdict:"accepted"`); all children of that supervisor must be present and finished. No branch name, commit message, advertised remote HEAD, producer observation or caller-built snapshot supplies those facts. This is a supervisor-accepted declaration, not a cryptographic proof of exhaustive host-wide worker/lease ownership; unknown worker or hold protection never licenses cleanup.

Acceptance writes one fsynced immutable `delivery/handoffs/<qualified-ticket-hash>.json` under the existing native tick lock; exact replay is idempotent and altered generation/material refuses. `read-handoff` joins the saved object back to read-only native gateway/session journals. `admit` persists a separate snapshot/record after native provider and registry checks; `read-record` returns the record only when its snapshot hash and handoff material still join. `verify` rechecks native authority and remote target on each operation, returns `INTEGRATED` only when the current candidate effects survive on the explicitly bound target, or an explicit non-code/mixed allowance. An accepted handoff is not itself integration proof. Retired command examples and test outcomes below are historical, not current results.

## Historical prototype invocation and bounded result (now source candidate, not production activation)

```text
krebs delivery admit --input /absolute/observation.json --json
krebs delivery verify --input /absolute/request.json --json
```

Arguments are ordered as shown. Input is one regular JSON file, at most 1 MB. stdout is one JSON object plus newline with `version:1`, `ok:boolean`, `reason:string`. Exit 0 means `ADMITTED`/`REPLAY`, `INTEGRATED`, or separately authenticated `ALLOWED_OUTCOME`; 2 invalid input/usage; 3 refusal/unknown, including runtime/remote failures. A signal, timeout, nonzero exit, malformed/missing output or unknown version always refuses completion. Whole operation deadline: 40 seconds; native-authority children and Git/Worktrunk subprocesses: at most 8 seconds within that budget; native Git identity probes: 2 seconds. Caller timeout: 45 seconds, output cap: 2 MB.

A zero-dependency Node >=22 caller can invoke the separately pinned Node24 candidate with `spawnSync`, using existing Pilot/Bloodbank configuration. The [consumer fixture](../test/fixtures/delivery-consumer.mjs) exercises subprocess compatibility, not production authority readiness. No new credentials or live enrollment were performed.

## Historical rejected authority — no longer an enrollment route

Identity is exact provider + instance URL + workspace + board UUID + ticket UUID, with ref/scope checked against native provider, Bloodbank board resolver, registry and registered `.project.json`. Candidate identity is SHA256 of `[qualified repository, immutable candidate OID, qualified target repository, full target ref]`. Paths and remote names are locators, not grants. Each obligation must resolve inside its registered owner's real Git repository. An uninitialized child resolving to its parent refuses; cross-repository source/target forks are unsupported in v1.

Independent review rejected both a manual comment ceremony and heuristic `machine.mjs` fallback. Both are absent from the new candidate's authority path. The authenticated supervised handoff above is the sole source for completion policy and obligations; a dispatch alone still proves only that work started.

The rest of this section preserves historical analysis of the rejected prototype, not current implementation behavior.

### Rejected historical comment declaration (removed)

GET-only comment parsing was formerly used by the prototype. A `company_identity.plane.native_actor_id` matched the comment actor and a `<pre data-krebs-delivery="1">JSON</pre>` block purported to bind policy; independent review rejected this as the sole enrollment ceremony. **The current `native.mjs` does not parse comments or accept that declaration.** No comment should be manufactured to unblock delivery.

The old prototype also separated code, mixed, non-code and owner-exception outcomes. Current acceptance still requires an explicit allowance for non-code or mixed; `localOnly` is always refused as a completion handoff, and human/blocked/needs-input/failed holds override allowances. Deployment/store publication remain `unknown`.

Completed creation (`operation:"create",destinationGroup:"completed"`) returns `PRECREATE_UNBOUND` before native reads/admission. Pilot must enforce it before provider preparations in every shared create path. Already-Done verification is always fresh, never a cached PASS.

## Wire and durable readback

Observation fields: `version,producer,projectId,scanId,observedAt,coverage:{complete:true},ticket,applicability,obligations`. Obligations contain `repository,targetRepository,targetRef,remoteName,candidate,base,repoPath,owner`, optional mapping. Request fields: `version:1,ticket,operation,destinationGroup:"completed"`. Missing obligations, caller-added request targets, wrong workspace/scope, malformed full OIDs, duplicates or unknown schema fields refuse. Arbitrary nested authority fields are not claimed to be strictly rejected. Observation coverage is not a native exhaustive-handoff grant.

State follows existing `KREBS_STATE_DIR`, otherwise XDG/default `~/.local/state/krebs`. `delivery/records/<ticket-key>.json` retains qualified identity, generation, authority provenance/digest, obligation keys, producer/project/scan/time/coverage and immutable snapshot reference. Snapshot bytes live at `delivery/snapshots/<SHA256>.json`; reads rehash them. Admission takes native `tick.lock`, then `delivery/admit.lock`, refuses busy without waiting, and fsyncs file/parent with atomic replacement. Exact replay reuses the record; locator/metadata/reordered-obligation refresh preserves action identity and cannot redirect verification from the native registered locator. Changed authority/generation/candidate still refuses pending later reconciliation. Previously admitted guessed-authority records cannot pass fresh verification without native authority.

Lookup addresses the exact provider/instance/workspace/board/ticket hash; it never scans unrelated files. `inspectDeliveryRecord(ticket)` distinguishes `present`, `absent`, `corrupt` with a scoped item/detail; `hasDeliveryRecord(ticket)` is true only for a validated present record. No fleet-wide ownership is invented from unrelated corruption.

**A PJangler observation is not a finished-code handoff.** The newly accepted supervised handoff is also not yet an active recovery runner. Record existence does not suppress orphan release, triage, review, implementation dispatch, owed publication, slot accounting or quiet-window rearming. `run.mjs` and `status.mjs` retain original baseline behavior. A future recovery runner needs validated finished-code takeover, affirmative worker/lease protection and a revision escape before changing that behavior.

Successful verification returns authenticated authority, exact request, record/generation/snapshot, full obligations, fresh proofs, verification ID/time and separate integration/deployment/store states. Refusal reasons include `PRECREATE_UNBOUND`, `AUTHORITY_UNKNOWN`, `GENERATION_CHANGED`, `APPLICABILITY_UNKNOWN`, `REMOTE_UNPROVEN`; usage is `INVALID_REQUEST`, outer admission failure `ADMISSION_REFUSED`. Ticket-bound refusals name a stable item, owner and read-only `krebs status` next action, not an implemented retry API. No `delivery-pending` status or automatic takeover remains.

## Fresh historical landing AND current candidate effects

Each proof invokes actual installed `wt list` with schema 2, CI/full and summary collection disabled; validates remote identity; fetches immutable source/base and fresh advertised target into a disposable bare repository under profile TMPDIR; then rechecks the full explicitly bound target ref. No tracking-ref cache is authority. All obligations are re-proved at the end and authority/record reread; drift refuses. This is operation-bound evidence, not a provider/Git transaction or remote lock.

Ordinary proof requires candidate ancestry of the fresh target. Rewritten proof requires complete ordered original-to-landed mapping for every source commit, at most 128 non-merge commits. Landed OIDs must be target-reachable. Cherry-pick needs complete binary-diff equality, order and exact `-x` full-OID provenance; squash needs complete-range equality, all original provenance OIDs and authenticated owner `reviewedBy`/`reviewedEvidence`. Neither content nor trailer alone passes. Comparisons preserve whitespace and disable external diff/textconv.

Historical landing is insufficient: every path changed in `base..candidate` must still have exactly its candidate-tip mode/type/object entry in the current target, including deletion absence. Recursive tree entries include directories, preventing a replaced deleted path from passing. Unrelated paths may evolve. Empty effects, non-UTF8 paths, revert, overwrite or same-path evolution conservatively refuse with `REMOTE_UNPROVEN`. No supported authenticated successor-disposition relaxation exists yet; even legitimate same-path successors refuse rather than silently waiving an older obligation. Verification never reapplies intentional reverts.

## Execution evidence and remaining gates

[Authority-removal evidence](../../../_bmad-output/implementation-artifacts/33god-151-authority-removal.md) records three new regressions first failing (0/3), then the affected delivery test file passing **20/20**, `95352.625119 ms`, exit 0. This includes real native `runTick` dispatch followed by actual CLI refusals for preview HEAD, unqualified/detached obligations, base substitution, changed tip and both actor-mapping variants. Real Git/Worktrunk normal/cherry-pick/squash current-effect and existing declaration mechanics also pass. Node24 `v24.15.0`, Worktrunk `v0.76.0`; fixtures are disposable under profile TMPDIR.

Prior [repair evidence](../../../_bmad-output/implementation-artifacts/33god-151-review-repair.md), including its 219-test/Node22 receipts, describes independently rejected candidate `6d94475d0d06bc93f4edd33005d2c83144978562`. Those historical passes do not validate its guessed authority or establish this checkpoint's consumer readiness. The full package suite and Node22 consumer were not repeated in this bounded correction.

Still deferred: integration/push/cleanup runner; durable effect/retry/crash reconciliation; affirmative worker/lease generation; protective unique-object refs; scoped review reuse/rewrite lineage; terminal-record recovery independent of board listing; migration of obsolete comment-declaration fixtures. AC5 requires independent re-review of the exact revised commit, reviewed landing, canonical activation, Pilot enforcement and HOLOC-86 owner's remote integration/safe-cleanup receipt. No push/merge, live provider write, restart, child-source edit or new scheduler was performed. Parent owns handback and branch preservation.
