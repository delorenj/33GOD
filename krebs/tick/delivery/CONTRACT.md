# Delivery contract — observation intake available; completion NOT READY

## Public interface

The only supported `krebs delivery` commands are:

```text
krebs delivery ingest|validate-observation --input ABSOLUTE_JSON_PATH --json
krebs delivery read-observation --id SHA256 --json
krebs delivery read-snapshot --sha256 SHA256 --json
krebs delivery observation-schema --json
```

See [OBSERVATIONS.md](OBSERVATIONS.md) and [observation-v1.schema.json](observation-v1.schema.json). Observations preserve exact bytes, canonical candidate identity, associations, uncertainty and evidence. They grant **no** completion, target selection, exhaustive obligations, integration, cleanup, takeover or dispatch authority. The public dependency-closure audit permits only `observations.mjs` from the delivery directory and measures no network, effect, model or turn calls.

`accept`, `admit`, `verify`, `read-handoff` and `read-record` are **not public commands**. Help and usage omit them; invoking them returns `OBSERVATION_INVALID`, exit 2, without completion-state writes. Missing/nonzero/malformed output never permits a consumer to complete a ticket. Do not use a test driver or Node loader as a consumer endpoint. Do not clear PX-41 completion-enforcement or other consumer gates on this checkpoint.

## Independent rejection and safe correction

Independent review rejected source `20327adbc934dc968cb82232fc711bf1bb3568a7` versus fresh start `431797ffd0b8041960afa6a4c48c8b88d19f469e`. Its submitted `explicit-ref`/`exhaustive` flags and material hashes did not establish prior target/completeness grants. Caller environment did not authenticate a supervisor. A final-message digest did not establish independent review, complete descendant/lease ownership or a supported retry/revision protocol. Its public CLI accepted an ungranted preview target and an arbitrary non-code exemption. Its synthetic focused passes were not native acceptance proof.

The correction intentionally retires that public surface, not the ticket requirement:

- `readNativeAuthority()` validates identity then refuses `completion prerequisite NOT READY` before provider, registry, journal or Git reads.
- `acceptHandoff()` and `readHandoff()` unconditionally refuse before reading or writing a handoff. Previously stored rejected v1 bytes cannot become authority, including on replay or a changed candidate/generation.
- `supervisedEvidence(..., {accepting:true})` refuses: environment is routing context only. Its remaining journal joins are experimental diagnostics, not execution authentication or acceptance.
- Unique rejected handoff/supervision/native mechanics are preserved behind these refusals. No fallback comment parsing, remote-HEAD target inference, branch/message completeness scan, manual enrollment or environment override was added.
- Ordinary `run.mjs`, `status.mjs` and `watch.mjs` are unchanged from the fresh start. Observation records do not suppress implementation dispatch, orphan release, owed publication, review, slots or quiet windows. This checkpoint does not implement finished-work takeover.

## Concrete owner-interface dependency

The installed Hermes checkout `/home/delorenj/.hermes/hermes-agent` at `a4a21828208d87de2b63963c6a696504834882e6` has a genuine process-bound worker claim: `gateway/session_worker.py` binds profile/principal, PID birth, private claim, execution and generation. Krebs must consume that boundary rather than approximate it with environment strings or direct SQLite writes.

The maintained `WorkerExecutionRepository.persist_operation()` interface and its closed handler dispatcher do **not** supply accepted delivery obligations. An executable no-store probe of the installed dispatcher returned `invalid_params` for `delivery.accept`, `delivery.handoff`, `delivery.read`, and `delivery.worker-inventory`. These operation names are diagnostic requests, **not proposed supported APIs**. `execution.finish` accepts only an empty payload and terminates runtime execution; `delegation.complete` carries an arbitrary result, not independently accepted target policy/applicability/exhaustiveness. A transcript entry carrying JSON is still transcript content. This is evidence about these maintained interfaces, not a claim that every possible owner API has been exhaustively searched.

**Owner:** `hermes-agent-pm` for the worker/accepted-result interface; `bloodbank-pm` for the actual gateway invocation/run join. Parent `33god-pm` owns this cross-component coordination. PJangler supplies registered identity/observations, not completion grants. Existing repo source-delivery permission is not missing and does not substitute for a lifecycle accepted-obligation record.

Required owner answer: identify an already-supported process-bound accepted-result read/receipt, or provide its narrow native extension, with actual owner execution/generation, candidate/base, explicit registered policy reference, accepted exhaustive obligations/applicability, independent reviewer role/scope, revision/supersession, and affirmative descendant/lease protection. Do not require every child in unrelated/earlier attempts to attest the latest material; later review must not invalidate a prior accepted record. Reuse the existing claim/receipt machinery, not a new security platform or operator ceremony. Root must then integrate the accepted boundary into its existing lifecycle. Parent's prepared owner request and executable audit live under canonical `runtime/coordination/33god151-execution-20261206/`; no request was dispatched by this worker.

## Preserved verifier mechanics — experimental, not authority

`authority.mjs`, `schema.mjs`, `store.mjs`, `remote.mjs` and `verify.mjs` retain useful mechanics for an **already trusted** record. They cannot authenticate submitted facts. Their subprocess production adapter always refuses. Tests substitute a clearly named test-only trusted boundary using `delivery-boundary-loader.mjs`; production CLI never imports that loader and has no such override.

Qualified identity is provider + instance + workspace + board + ticket. Candidate key binds canonical source repository, immutable candidate OID, qualified target repository and full ref; paths/remotes/tickets remain associations or locators. Experimental storage uses immutable exact-byte snapshots, exact qualified lookup and fsynced atomic records under the existing tick/admission locks. Corruption is scoped to the requested identity. Changed authority/revision is not reconciled by the preserved immutable v1 design.

Remote proof invokes installed Worktrunk inspection and actual Git against disposable bare storage under TMPDIR, fetches immutable source/base and the explicit target, and rechecks target drift. Ancestry alone is insufficient: every candidate-touched path must retain its candidate-tip mode/type/object or deletion absence. Unrelated paths may evolve; revert, overwrite and unsupported same-path successors refuse. Cherry-pick requires complete ordered binary-diff equality and full `-x` provenance. Squash requires complete range content/provenance plus already-trusted scoped review evidence. A test fixture supplying that evidence is not an owner producer. Verification never reapplies an intentional revert.

These tests retain normal/cherry-pick/squash positives, unrelated evolution, revert/replacement, multi-obligation, wrong target/generation, corruption and no-effects coverage. Their positive verdicts are **mechanics-only**. There is no supported completion wire or production PASS receipt in this checkpoint.

## Current execution evidence

Canonical durable evidence: `runtime/coordination/33god151-execution-20261206/` in the root checkout, not solely in the worktree.

- `independent-review.md`: rejected exact `20327ad…`; historical full suite 230/248, 18 failures.
- `reproduction-red.log`: actual candidate CLI reproduced preview `INTEGRATED`, arbitrary exemption `ALLOWED_OUTCOME`, spoofed environment acceptance and ownership/revision defects.
- `regressions-red.{log,json}`: new regression failed before shutdown, exit 1, first scenario `ungranted-preview-alone` (later scenarios were not individually established RED).
- `reproduction-exact.{log,json}` and `reproduction-exact-results.json`: durable-source rerun of the same reviewer probe. All 14 cases refuse completion; zero provider calls/writes. Harness exit 0 is successful probe execution, not delivery acceptance.
- `focused-exact.{log,json}`: final executable tree 47/47, no fail/skip/cancel, exit 0, 73140.413471 ms.
- `full-native-exact.{log,json}`: final executable tree pinned Node24 native package suite 249/249, no fail/skip/cancel, exit 0, 73772.983593 ms. Only documentation/frontmatter/evidence changed afterward; the handback pins the committed source manifest.
- `interface-audit-durable.{log,json}` and `interface-audit.py`: installed maintained code probe, no live store access; concrete unsupported operations and source hashes.

Node v24.15.0, Worktrunk v0.76.0; canonical read-only Pilot/Bloodbank dependency overrides. Intermediate failed migration runs remain in the directory; do not treat them as final green receipts. See the spec's **Review Triage Log — rejected 20327ad** for each finding and disposition.

## Unfinished acceptance and review boundary

AC1 accepted native authority/consumer contract is unresolved. AC2 bounded active/terminal recovery, revision and scoped review reuse are absent. AC3 real Worktrunk integration/publication, object retention and cleanup are absent. AC4 conflict/push-reject/crash/live-worker/dirty recovery paths are not proved. AC5 requires exact independent review, reviewed landing, canonical activation, Pilot enforcement and existing HOLOC-86 owner remote integration/safe-cleanup receipt. **No full AC is certified complete.**

Independent review may accept this only as a fail-closed incomplete source checkpoint retaining observation compatibility and verifier test coverage. It cannot accept it as full completion/recovery delivery. No push/merge, board/provider mutation, live acceptance, restart, schedule change or child-source edit occurred. Parent owns review, owner routing and landing; unknown worker/hold never permits removal.
