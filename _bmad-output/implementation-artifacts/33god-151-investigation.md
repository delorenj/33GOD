# 33GOD-151 investigation and source checkpoint — 2026-11-30

> **Superseded checkpoint:** The 214-test evidence and takeover implementation described below belong to rejected candidate `fbf7a7023a7e673fac0c82a764eb2c6f40a07821`, not a passing acceptance claim. Independent review reproduced four defects. The [repair evidence](33god-151-review-repair.md) and revised [contract](../../krebs/tick/delivery/CONTRACT.md) govern the corrected prerequisite: automatic native-dispatch authority, current-effect proof, qualified corruption scope and **no ordinary-lifecycle takeover**. Revised native suite passed 219/219; full recovery and activation remain deferred.

## Authority, isolation and scope

The checkpoint's first read-only `px --workspace 33god --board 15258893-0206-4e8f-aea6-340eb217988c show 33GOD-151 --json` exited 0 and returned In Progress with only `agent:working` and `lifecycle:triaged`; no human/hold/review label was present. No board write was made. This is historical eligibility evidence, not a replacement status ledger: re-read the live ticket before continuing.

All source changes are in `/home/delorenj/code/33GOD/.worktrees/33GOD-151-delivery-recovery`, branch `33GOD-151-delivery-recovery`, from full baseline `7ac2ef81d0df11e5aa46ad7332aa2aa45ae0cc14`. The baseline frontmatter was captured after initial code; that sequencing violation remains disclosed. Shared main, the older 33GOD-64 worktree and child repositories were not edited. The checkpoint records an independently reviewable prerequisite, not completion of the five live acceptance criteria. 33GOD-120/PX-30 held work and 33GOD-48 remain outside its ownership.

## Installed seam versus candidate source

- Last installed-path inspection found `~/.local/bin/krebs` pinned to Node24 and canonical-root source, not this worktree. The existing watcher consumes Plane/gateway events and invokes `childTickRunner`; Candybar's tick remains the backstop. This checkpoint did not deploy, restart or re-probe installed enforcement. Candidate CLI/tick/watch-child execution in disposable fixtures is not native activation evidence.
- Installed Worktrunk `v0.76.0` supplies actual schema-2 inspection with summary/CI collection disabled. Local integration/upstream flags are observations, not fresh remote delivery. `wt merge --no-remove` would preserve the source while publication/proof remain separate; `wt step push` moves a local target. No integration/removal runner is implemented or invoked here. No force, bulk cleanup, scheduler change or hook bypass was used.
- Candystore's inspected recent-activity API is not an exhaustive current worker/lease inventory with completeness and generation. Missing activity cannot authorize integration or cleanup. The existing lifecycle/worker owner must expose this affirmative authority before the mutation runner can safely proceed; this is not a routine operator approval request.

## Implemented prerequisite

`krebs delivery admit|verify --input ABSOLUTE_JSON_PATH --json` now has versioned request/response, exits 0/2/3 and bounded native/Git/Worktrunk subprocesses. Admission authenticates the native provider, registry, registered project manifest and uniquely highest complete owner declaration; it retains immutable producer snapshot bytes with digest and record readback. The earlier protected-local-file authority design was replaced, not retained as a production PASS path. Every declared repository/candidate/target obligation is checked; missing/conflicting authority refuses.

Verification is read-only with respect to provider/lifecycle/integration/cleanup and performs no LLM turn. It freshly checks native authority, record generation and qualified remote target, including already-Done requests. Ordinary ancestry and supported complete cherry-pick/squash mappings require content and provenance; a pushed feature branch or matching content alone is insufficient. Authenticated non-code/owner-exception outcomes remain distinct from `INTEGRATED`; deployment/store state stays unknown. Cross-repository source/target mapping, changed authority/candidate revisions and global cross-ticket action deduplication remain unsupported and fail closed.

Admission now takes the native tick lock before its admission lock, fencing ordinary lifecycle effects. Tick suppresses ordinary orphan/triage/review/implementation handling, including owed implementation publication, for delivery associations before terminal/archive filtering. Genuine active occupied slots are retained. Status exposes `delivery-pending`, including terminal associations; quiet-window rearming uses ordinary tickets only. These last source patches were included in the final native-suite run below.

## Executed final checks

Pinned runtime: `/home/delorenj/.local/share/mise/installs/node/24/bin/node`, reporting `v24.15.0`. Every disposable Git fixture used profile `TMPDIR=/home/delorenj/.hermes/profiles/33god-pm/cache/scratch`; no production remotes were written.

```sh
PATH=/home/delorenj/.local/share/mise/installs/node/24/bin:$PATH \
KREBS_BLOODBANK_N8N_DIR=/home/delorenj/code/33GOD/bloodbank/integrations/n8n-nodes-bloodbank \
KREBS_PILOT_DIR=/home/delorenj/code/33GOD/pilot \
KREBS_DELIVERY_RECEIPT="$TMPDIR/33god151-checkpoint-node24-receipt.json" \
KREBS_CONSUMER_NODE=/home/delorenj/.local/share/mise/installs/node/22/bin/node \
KREBS_CONSUMER_RECEIPT="$TMPDIR/33god151-checkpoint-node22-consumer.json" \
npm --prefix krebs test > "$TMPDIR/33god151-checkpoint-native-suite.log" 2>&1
```

Exit **0**, **214 tests passed, 0 failed**, duration `39449.413388 ms`. Node22 `v22.22.2` invoked the separately pinned Krebs runtime and returned status 0 / `INTEGRATED`. The actual suite covers real Git/Worktrunk ordinary/cherry-pick/squash verification, fabricated/partial mappings, failed fetch, identity/generation/applicability/hold failures, multiple registered repositories, replay/locator refresh and CLI tick/watch-child/schedule-triggered dispatch protection. It does not execute a live Candybar firing or prove the unimplemented mutation path.

The [durable contract receipt](33god-151-contract-receipt.json) preserves the parsed fixture observation/request/native authority/response, consumer excerpt, executed command and exact test summary. Its historical scratch paths and provider port are not live authority or reusable service endpoints. Temporary full suite log: `/home/delorenj/.hermes/profiles/33god-pm/cache/scratch/33god151-checkpoint-native-suite.log`. The complete pre-documentation owned diff, including untracked source/tests, was inspected in `/home/delorenj/.hermes/profiles/33god-pm/cache/scratch/33god151-checkpoint-final.diff`; initial `git diff --check` exited 0. Documentation/evidence reconciliation followed without further executable-source changes. The final checkpoint command validates evidence against the captured fixture JSON, checks syntax and whitespace, then records the explicit owned paths without pushing.

## Remaining acceptance and recovery

- **AC1 prerequisite implemented/tested, not activated:** ingestion plus bounded fresh verifier and independently replayable real-Git fixtures. Live native owner-declaration adoption and Pilot/PJangler acceptance/readiness notification remain separate gates.
- **AC2 partial:** ordinary redispatch/orphan suppression and diagnostics exist. Durable intent/result recovery, fenced effects, retry exhaustion, scoped review reuse, changed-candidate lineage and terminal-record recovery independent of board listing are not implemented.
- **AC3 incomplete:** no integration/publication/cleanup runner or protective Git refs for rejected/superseded unique objects. Unknown worker authority must preserve work.
- **AC4 partial:** prerequisite proof/refusal/lifecycle-invocation fixtures passed; mutation conflicts, push rejection, crash/restart, retry exhaustion, active-worker/dirty-work cleanup and destructive-boundary cases are not implemented/tested. No full acceptance claim.
- **AC5 incomplete:** independent review of the exact checkpoint commit, reviewed landing, canonical launcher/watch/tick activation, Pilot-owned completion guards and owner-coordinated HOLOC remote/cleanup evidence remain required. No push/merge or consumer hold clearing occurs in this checkpoint.

The earlier read-only HOLOC investigation found an existing retained `holoc-74-launcher` candidate and an owner-prepared `holoc-86-launcher-integration` carrier; these are historical observations, not current delivery proof. The existing HOLOC-86 owner must recheck authority/worker/holds/review/remote state, admit its accepted candidate/carrier and perform native integration plus safe cleanup. Do not take over that worktree, repeat its implementer, infer main delivery from a carrier push or claim app/store release. No routine Jarad approval gap was found.
