# 33GOD-151 — bounded prerequisite repair evidence

This is source repair following the independent **FAIL** of `fbf7a7023a7e673fac0c82a764eb2c6f40a07821`, not full delivery acceptance. Governing read-only review: `/home/delorenj/code/33GOD/runtime/coordination/33god151-independent-review.md`. All changes remain in the exclusive `33GOD-151-delivery-recovery` worktree. The exact revised commit is returned in the worker handback; parent independent re-review is required before push/landing.

## Four repaired findings

| Finding | Source change | Exercised proof |
|---|---|---|
| Sole manually authored owner declaration | New `krebs/tick/delivery/machine.mjs` derives ordinary code authority from actual accepted native dispatch journal, current registered provider/owner/holds and independent registered Git discovery; native reader falls back automatically | Real `runTick` creates successful intent/write/publish journal; actual CLI admits/verifies without any declaration, both with and without native actor mapping. Branch/observation without dispatch refuses. Human hold, multiple remotes and dropped dispatch refuse. Machine issuer is `krebs-native-dispatch`, comment is null. |
| Historical integration passed after revert | `remote.mjs` now checks current candidate-touched path mode/type/object equality or deletion absence after historical landing proof | Actual CLI/real remote normal, cherry-pick `-x` and squash pass landed and unrelated evolution; revert and overwrite each refuse. Remote still contains the intentional replacement after verifier calls. Same-path successor and deleted-file-to-directory replacement refuse. |
| Unrelated corruption claimed every identity | `store.mjs` directly resolves complete provider/instance/workspace/board/ticket hash, exposes scoped `present/absent/corrupt`, validates ref/scope | A corrupt other-board/instance record does not affect a healthy record or absent third identities; healthy same UUIDs on another instance remain separate. |
| Observation stole ordinary lifecycle without recovery | Removed delivery takeover from native tick, status and quiet-window inspection | `run.mjs` and `status.mjs` have no diff from original baseline `7ac2ef81d0df11e5aa46ad7332aa2aa45ae0cc14`. Actual CLI dry-run plans remain identical before/after code, mixed and zero-obligation non-code admission, changed generation, reopened/review/Done/archived states. Native orphan release/refill remains enabled. Original owed-publication behavior is restored; existing full-suite republish cases pass. |

Caller files are observations, not new grants. Optional authenticated declarations are retained only as an explicit source for applicability/allowance/rewrite evidence; this repair does not invent their producer/adoption or attribute an agent comment as owner provenance.

## Executed commands and results

All commands used Node24 `v24.15.0`, canonical read-only dependency paths, and profile `TMPDIR=/home/delorenj/.hermes/profiles/33god-pm/cache/scratch`. Bare remotes, repositories, actual Worktrunk `v0.76.0` worktrees and loopback GET-only provider children were disposable there. No paid/model calls, live authority writes, restart, child edits or scheduler changes.

```sh
export PATH=/home/delorenj/.local/share/mise/installs/node/24/bin:$PATH
export KREBS_PILOT_DIR=/home/delorenj/code/33GOD/pilot
export KREBS_BLOODBANK_N8N_DIR=/home/delorenj/code/33GOD/bloodbank/integrations/n8n-nodes-bloodbank
node --test --test-name-pattern='review:' krebs/tick/test/delivery.test.mjs
```

The first four regressions ran **before repair**, **0 passed / 4 failed**, duration `5248.377455 ms`, test exit **1**. Log `33god151-review-red.log`; wrapper exit 0 did not mean tests passed.

```sh
export KREBS_MACHINE_RECEIPT="$TMPDIR/33god151-review-machine-receipt.json"
node --test --test-name-pattern='review:|observation state|multi-obligation' \
  krebs/tick/test/delivery.test.mjs krebs/tick/test/orphans.test.mjs
```

Revised focused execution: **8 passed / 0 failed**, `31335.078146 ms`, exit **0** (`33god151-review-focus.log`).

```sh
export KREBS_DELIVERY_RECEIPT="$TMPDIR/33god151-review-node24-receipt.json"
export KREBS_CONSUMER_NODE=/home/delorenj/.local/share/mise/installs/node/22/bin/node
export KREBS_CONSUMER_RECEIPT="$TMPDIR/33god151-review-node22-consumer.json"
npm --prefix krebs test
```

Actual native package suite: **219 tests / 219 passed / 0 failed**, no cancelled/skipped/todo, `71972.803257 ms`, exit **0** (`33god151-review-native-suite.log`). Node22 `v22.22.2` consumer returned status **0**, `INTEGRATED`. The Node22 fixture uses the optional declaration path; the independent machine-authority fixture uses the actual CLI on Node24 without declarations. This does not prove installed canonical activation or live Candybar execution.

### Actual machine receipt excerpt

Parsed values from the executed native suite, not fabricated live service output:

- `nativeActor:false`; actual native journal intent/write/publish dispatch ID `00adbfe8-1ea3-5329-a645-aebb4ea2305e`, command ID `05c603c2-fc75-5722-bdfd-644a21b04149`.
- CLI admission exit 0 / `ADMITTED`; verification exit 0 / `INTEGRATED`.
- Authority issuer `krebs-native-dispatch`, `comment:null`, source kind `native-dispatch-standing-policy-v1`.
- Candidate and freshly fetched target `8c392dbc79582b26f6874578747c1f1ab0e88e78`; base `a145def72d42e5a49af74df1db7c83d39762b58a`.
- Proof `ancestry`; current effects `{method:"candidate-path-entries",paths:1,satisfied:true}`; actual Worktrunk `wt v0.76.0`, 2 items.
- Verification ID `25fcb48cc5737a3949fa2386974d5a19a8d306fa462a94520a16c47e427809a2`, verified `2026-11-30T18:03:09.213Z`; deployed/storePublished remain `unknown`.

Scratch files are ephemeral, not reusable endpoints. SHA256 of exact retained scratch bytes:

| Filename | SHA256 |
|---|---|
| `33god151-review-red.log` | `955d45b25d0e05288f607096d51fc410df23166e85eb289269cb60111204e80d` |
| `33god151-review-focus.log` | `832b77fcdc7d71473aab731a06ea1f10c15ba487c7a65e50e6ad18570ba8089c` |
| `33god151-review-native-suite.log` | `34616544b8709c0a2bc7bbbecb0a484914bb722478c05a2a7398c390847d3e76` |
| `33god151-review-machine-receipt.json` | `a1511597bbdace604a1e9249a314cfaa17ee185496f0b2ad6dd3c03c126c02da` |
| `33god151-review-node24-receipt.json` | `afd16007c5a940919012f07a823dac8f04fe4264a71ebf85400179b68005ecf4` |
| `33god151-review-node22-consumer.json` | `dacd9519a29dfebe1099994cc7d4d83cd536c86c66658b1c657a1436eee6a4ee` |

## Explicit limits / not solved

- Machine discovery supports only readable eligible registered Git roots, ticket-prefixed local branches and contiguous ticket-qualified non-merge ranges, one remote and its advertised default HEAD. Nonstandard branches/ranges, missing/excess inventory, absent dispatch journal and ambiguous/custom targets remain unsupported or unknown; no production fleet-wide completeness proof exists. The source returns completeness for its bounded discovered convention, not an independently accepted universal inventory. Parent review must assess this authority/target policy before adoption.
- Native journal reader caps 8 MB and 64 repositories; authority child remains 8 seconds. Large real inventories may time out/refuse. No production scalability or live completion claim.
- No supported authenticated successor-disposition relaxation exists. Legitimate same-path evolution is conservatively refused. No automatic reapplication of reverted effects.
- Changed authority/candidate/generation still requires later reconciliation; observation cannot suppress ordinary work while that mechanism is missing.
- Full integration/publication/cleanup runner, durable retries/crash reconciliation, worker/lease completeness, retained unique-object refs, scoped review reuse and terminal-record recovery remain deferred. No full AC2–AC5 claim.
- Canonical PATH/watcher source is not activated; Pilot completion writers/readiness and PJangler consumption remain separate. PX-41/PJAN-242 holds are not cleared.
- HOLOC-86 remains with its existing owner to refresh exact candidate/target, worker/hold/review authority and prove remote integration plus safe cleanup later. No child source or worktree was taken over; no repeat implementer.
- The original late BMAD baseline capture remains disclosed. The repeated compaction recovery exceeded the requested call economy; this is not represented as a compliant <=30-call execution.

No push, merge, deploy/restart, board mutation, shared-main/child source edit, cleanup or hook bypass occurred. The revised source is a candidate for independent re-review, not self-approved delivery.
