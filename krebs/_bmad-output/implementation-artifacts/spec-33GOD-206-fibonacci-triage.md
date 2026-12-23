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

Partial candidate only: strict point validation, legacy guidance and incomplete rollup helpers have isolated tests. They are not wired to the runner or a CLI, and do not accept or print points for a ticket. The runner still uses Pilot's legacy t-shirt estimate path. PX-57's actual numeric CLI, read/write receipt and per-ticket migration evidence schema are not delivered in the Pilot plan or installed CLI; do not guess those contracts. Existing runner safety tests pass against the legacy adapter, not a numeric one. No approval or board action was requested.

Focused points/sizer/estimate-stop tests: 20 passed. Sized-triage initially failed because the worktree lacks Bloodbank dist; with the existing sibling dist override it passed 26. Child/intent retry tests from the combined run passed 14 with three explicit skips; that run exited 1 due to the missing dist. Node v26.5.0.

Next: consume PX-57's real interface and migration evidence, provide actual own-work sizing and runner integration, then run numeric end-to-end safety and budget tests before independent review. This candidate does not meet the story and must not be presented as complete.

## Spec Change Log

## Review Triage Log

- Independent review of `ec0dfbab7b326bcbc966328f097f5d6fe2731faa` found sparse arrays could falsely produce a complete rollup. Normalize holes as unset and test both mixed and length-only arrays. These remain unexposed helper-level results, not live integration evidence.
- Acceptance remains incomplete: no own-work point selection or user-visible output, no numeric Pilot read/write, no recorded migration evidence consumption, no exposed rollup, and no numeric-path process/receipt/identity, concurrent winner, failed-write, budget/hold or value-separation proof. Existing t-shirt runner remains unchanged.
- Latest owner-provided live state: PX-57 is Todo and blocked by PX-56 (In Progress); Pilot owns the missing numeric writer and migration. Once PX-57 delivers, inspect its actual interface and evidence, integrate and exercise it, then obtain independent review. Preserve 33GOD-175/184 holds and candidates; do not land the inert partial helpers on main as a completed feature.

## Verification

Run focused Node tests with scratch TMPDIR and report actual output. Independent review is performed by the parent on the candidate commit.

Post-review sparse fix: `TMPDIR=/home/delorenj/.hermes/profiles/33god-pm/cache/scratch KREBS_BLOODBANK_N8N_DIR=/home/delorenj/code/33GOD/bloodbank/integrations/n8n-nodes-bloodbank KREBS_PILOT_DIR=/home/delorenj/code/33GOD/pilot node --test krebs/tick/test/own-work-points.test.mjs krebs/tick/test/triage-size.test.mjs krebs/tick/test/triage-estimate-stop.test.mjs krebs/tick/test/sized-triage.test.mjs` exited 0: 46 passed, 0 failed, 0 skipped, Node v26.5.0. Sibling dependency overrides are not pinned to this candidate; runner tests exercise the legacy adapter, not PX-57 numeric integration.
