---
title: '33GOD-206 Fibonacci triage sizing'
type: 'feature'
created: '2026-12-23'
status: 'in-progress'
route: 'dispatch'
review_loop_iteration: 0
baseline_commit: 'f0999055166894065dd9b0e1cf68041d560e1675'
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

Build Fibonacci own-work points for every eligible Krebs ticket without confusing workflow budgets or hindsight value with points. Consume Pilot's native estimate writer and its migration evidence; never duplicate its migration or pretend prose is retained. Preserve 33GOD-196's receipt, process termination, identity and concurrent-write protections, and 33GOD-175/184's budget holds.

## Boundaries & Constraints

Pilot PX-57 owns the numeric provider interface, its migration and evidence. Do not implement provider writes in Krebs or change other repositories. Legacy t-shirt inputs are rejected with the explicit migration mapping, not silently converted. Warn on 21. Unknown and unset remain visible, and incomplete rollups must not report a complete sum.

## I/O & Edge-Case Matrix

| Input | Expected |
|---|---|
| 1, 2, 3, 5, 8, 13, 21 | Valid own-work points; 21 warns |
| Other values including legacy sizes | Rejected; legacy mapping is guidance only |
| Missing or invalid member in a rollup | Incomplete with no complete total |
| Missing or uncertain native write, failed process, invalid identity | Stop before downstream model and triaged marker |
| Concurrent confirmed native estimate | Preserve winner; never overwrite |

</frozen-after-approval>

## Code Map

- `krebs/tick/triage-size.mjs`: existing t-shirt workflow sizer. Keep it distinct from native own-work points; do not map workflow size to an estimate.
- `krebs/tick/triage-runner.mjs`: `initialEstimateValid`, `writeSize`, `confirmedSize`, `observedSize` and the sizing branch implement legacy Pilot receipt checks. Preserve until an actual numeric interface is available; a speculative numeric receipt or migration schema is not integration.
- `krebs/tick/test/triage-estimate-stop.test.mjs`: private subprocess checks for 33GOD-196, including uncertain writes and identity.
- Pilot's I-19 `epics.md` PX-57 states numeric writing and migration are not delivered and does not specify wire schema.

## Tasks & Acceptance

**Execution:**
- [ ] `krebs/tick/triage-size.mjs` -- implement strict point validation, explicit legacy guidance, incomplete rollups and separate own-work selection.
- [ ] `krebs/tick/triage-runner.mjs` -- consume the actual PX-57 numeric writer and migration evidence, preserve receipt guards and budget paths.
- [ ] `krebs/tick/test/` -- cover point rules, rollups, native runner and existing safety regressions with isolated adapters.

**Acceptance Criteria:** Native integration is not claimed until PX-57's callable interface and recorded migration evidence exist and are exercised. No live board writes or runtime changes.

## Implementation Notes

Recovery checkpoint after merging `origin/main` at `c3789f19ae02a1ea14e298dccfc0445d587b03e5` into the saved candidate. This is still incomplete: the runner continues to write t-shirt workflow size through `workflow-size.mjs`, which uses the legacy estimate slot and refuses the active numeric scheme. The point validation and rollup helpers are not integrated. Do not treat the merged baseline as a completed feature.

Pilot source inspected read-only at `141c62744fd5050f589caa99cff5f8bbc67cceb4`. `px estimate REF POINTS --if-unset` emits `own_work` and `own_work_write`; its numeric writer refuses `-m`, journals its operation, and reports `applied_reported`, `unchanged_reported`, or an uncertain/refused outcome. The conversion command accepts an explicit retained provider-read plan binding workspace, board, issue, prior point and updated_at; Pilot's journal retains the evidence. Numeric reads alone do not prove conversion provenance. Its provider boundary also refuses managed boards and ordinary writes against an inactive numeric scheme; do not assume all boards are ready or run setup/migration here. Pilot's provider document qualifies concurrency and live compatibility; fixtures are not live proof.

Remaining: implement an independently selected numeric own-work estimate, consume the real Pilot writer and conversion evidence with identity and uncertainty guards, separate all workflow budget sizing and child paths from native points, expose incomplete rollups, and adapt the 196 regression fixtures to the numeric contract. Preserve 175/184 holds and candidates. No board or provider writes, deployment or independent review were performed.

Merged baseline test: `TMPDIR=/home/delorenj/.hermes/profiles/33god-pm/cache/scratch KREBS_BLOODBANK_N8N_DIR=/home/delorenj/code/33GOD/bloodbank/integrations/n8n-nodes-bloodbank KREBS_PILOT_DIR=/home/delorenj/code/33GOD/pilot node --test krebs/tick/test/own-work-points.test.mjs krebs/tick/test/triage-size.test.mjs krebs/tick/test/triage-estimate-stop.test.mjs krebs/tick/test/sized-triage.test.mjs krebs/tick/test/workflow-size.test.mjs` exited 0: 53 passed, 0 failed, 0 skipped. Log: `/home/delorenj/.hermes/profiles/33god-pm/cache/scratch/33god-206-merged-baseline.log`. These are legacy-path baseline tests, not numeric integration proof. CodeGraph status failed because its installed Python source contains unresolved conflict markers.

## Spec Change Log

## Review Triage Log

- Independent review of `ec0dfbab7b326bcbc966328f097f5d6fe2731faa` found sparse arrays could falsely produce a complete rollup. Normalize holes as unset and test both mixed and length-only arrays. These remain unexposed helper-level results, not live integration evidence.
- Acceptance remains incomplete: no own-work point selection or user-visible output, no numeric Pilot read/write, no recorded migration evidence consumption, no exposed rollup, and no numeric-path process/receipt/identity, concurrent winner, failed-write, budget/hold or value-separation proof. Existing t-shirt runner remains unchanged.
- Latest owner-provided live state: PX-57 is Todo and blocked by PX-56 (In Progress); Pilot owns the missing numeric writer and migration. Once PX-57 delivers, inspect its actual interface and evidence, integrate and exercise it, then obtain independent review. Preserve 33GOD-175/184 holds and candidates; do not land the inert partial helpers on main as a completed feature.

## Verification

Run focused Node tests with scratch TMPDIR and report actual output. Independent review is performed by the parent on the candidate commit.

Post-review sparse fix: `TMPDIR=/home/delorenj/.hermes/profiles/33god-pm/cache/scratch KREBS_BLOODBANK_N8N_DIR=/home/delorenj/code/33GOD/bloodbank/integrations/n8n-nodes-bloodbank KREBS_PILOT_DIR=/home/delorenj/code/33GOD/pilot node --test krebs/tick/test/own-work-points.test.mjs krebs/tick/test/triage-size.test.mjs krebs/tick/test/triage-estimate-stop.test.mjs krebs/tick/test/sized-triage.test.mjs` exited 0: 46 passed, 0 failed, 0 skipped, Node v26.5.0. Sibling dependency overrides are not pinned to this candidate; runner tests exercise the legacy adapter, not PX-57 numeric integration.
