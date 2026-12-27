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

2026-12-25 review repair: own-work proposals exclude child count; proven Pilot no-effect refusals retire their reservations while uncertain results remain fenced. Legacy v1 child intents replay only after stable numeric reads. Normal triage discovers matching conversions in Pilot's default private journal and validates plan, mapping, actor and result through Pilot's retained records. The explicit journal interface remains available for non-default locations. See the repair handoff for exact tested revision and offline results.

2026-12-25 resumed: numeric CLI delegates to Pilot; the workflow budget no longer writes a t-shirt estimate. The runner validates the numeric estimate on post-model and child-intent replay reads, and explicit migration journal flags expose the recorded Pilot conversion. Offline triage and child-intent suites were exercised; see the final worker handoff for exact revision and results. No live provider tests were authorized. Pending unknown write intents fence further attempts; a supported operator reconciliation/clear procedure is not yet implemented, so do not claim automated crash recovery.

2026-12-25 further continuation: the real Pilot `estimate` command is now exercised offline with its injected writer, and the adapter reads an actual Pilot journal through Pilot's library with a bound conversion plan/receipt. A runner invocation may explicitly supply `--migration-operation-id`, `--migration-journal-dir` and `--migration-workspace`; automatic discovery is not implemented. Already numeric tickets do not require migration evidence. Runner results now expose a deliberately incomplete, `subtree_unverified` rollup; direct-child listings cannot prove a complete subtree. Focused `numeric-triage`, `pilot-numeric-integration`, `sized-triage`, `workflow-size` and `triage-size` gates exited 0, 43 passed, 0 skipped, before the final digest check; log `~/.hermes/profiles/33god-pm/cache/scratch/33god-206-continuation-gates.log`. The legacy `triage-estimate-stop.test.mjs` still has eight failures against obsolete t-shirt-shaped fake responses (the earlier 14-failure combined log also contained now-fixed suite failures); it has not been adapted and remains a required gate. CLI effort surface, end-to-end evidence discovery and numeric safety regressions remain incomplete. No review-ready claim.

2026-12-25 continuation: **partial, not review-ready**. Added `tick/own-work-adapter.mjs` and wired the normal runner path to numeric `px estimate` with a pre-write local intent, stable UUIDv7 and Pilot receipt validation. Unknown write outcomes leave the intent in place and block later runs; legacy native estimates stop with proposed points rather than converting. Workflow size selection and escalation no longer write the native estimate; child workflow sizes remain guidance. Numeric set tickets do not require migration. No board migration or provider writes were performed.

The remaining acceptance gaps are material: Pilot's real command/provider is not exercised by the new fixture, conversion evidence is not consumed, rollups remain unexposed, durable unknown-intent reconciliation is not implemented, the legacy workflow-size CLI remains active, and safety/regression fixtures still expect legacy behavior. Do not land or activate this partial candidate. In particular, the supported Pilot writer is documented to refuse managed boards and inactive numeric schemes; actual provider availability remains unproven. Review all pending-intent crash and cross-process cases, identity consistency on re-read and child-intent replay before treating this as safe.

Focused test `TMPDIR=/home/delorenj/.hermes/profiles/33god-pm/cache/scratch KREBS_BLOODBANK_N8N_DIR=/home/delorenj/code/33GOD/bloodbank/integrations/n8n-nodes-bloodbank KREBS_PILOT_DIR=/home/delorenj/code/33GOD/pilot node --test krebs/tick/test/numeric-triage.test.mjs krebs/tick/test/own-work-points.test.mjs` exited 0: 8 passed. `/home/delorenj/.hermes/profiles/33god-pm/cache/scratch/33god-206-numeric-focused.log`.

Regression command `TMPDIR=/home/delorenj/.hermes/profiles/33god-pm/cache/scratch KREBS_BLOODBANK_N8N_DIR=/home/delorenj/code/33GOD/bloodbank/integrations/n8n-nodes-bloodbank KREBS_PILOT_DIR=/home/delorenj/code/33GOD/pilot node --test krebs/tick/test/triage-estimate-stop.test.mjs krebs/tick/test/sized-triage.test.mjs krebs/tick/test/workflow-size.test.mjs krebs/tick/test/triage-size.test.mjs` exited 1: 36 passed, 14 failed. Full output: `/home/delorenj/.hermes/profiles/33god-pm/cache/scratch/33god-206-regressions.log`. Most failures reflect fixtures and assertions still tied to legacy size writes; they have not been individually remediated or waived. Prior merged-baseline log: `/home/delorenj/.hermes/profiles/33god-pm/cache/scratch/33god-206-merged-baseline.log` (53 passed before this change). Preserve 175/184 holds and candidates; no independent review has been performed.

## Spec Change Log

- 2026-12-27, 33GOD-223: requiring numeric own-work before triage stopped every ticket on a t-shirt board (14 failed runs, 10 tickets, none triaged after `b58bf33`). Of the two options on the ticket, the compatible path was chosen, not a board migration (Grolf's disposition, 2026-12-25). A legacy size, or an unset estimate on a board Pilot proves cannot store points, no longer stops triage; neither is written or converted. A legacy size picks the workflow budget again, as it did before this spec. Numeric boards and every other stop are unchanged. Details: `krebs/tick/README.md`, "Numeric own-work and migration evidence".
- 2026-12-27, 33GOD-223 review of `db56678` ("do not land", 3 findings, all fixed): a size counts as legacy only when the ticket's own estimate point names it; a failure no retry can fix parks only the ticket version that failed; a sized run that never records an end is retried after 3 hours and parked after the third attempt.
- 2026-12-27, 33GOD-223 review of `9b33017` ("do not land", 4 findings): a sized failure counts only when it belongs to the ticket's latest triage send, so an old one no longer makes krebs repeat a gateway triage; a failure older than the 7 day attempt window is tried again under unused ids instead of being skipped forever; systemd stops a hung run (`RuntimeMaxSec`) before krebs presumes it dead. The fourth, a ticket edited after 3 failures is parked without a new run, is the episode cap working as designed; the README now says so.
- 2026-12-27, 33GOD-223 review of `992313f` ("do not land", 2 findings, both from that commit, both fixed): a version already sent is judged by every send of its episode, not only those of the last 7 days. A failure no retry can fix is therefore parked however old it is, and retries days apart still stop at 3.
- 2026-12-27, 33GOD-223 review of `f280551` ("do not land", 1 finding, from that commit, fixed): only sized runs count past 7 days. A gateway turn that old no longer has its outage on record, so counting it could park a ticket after one real attempt.

## Review Triage Log

- Independent review of `ec0dfbab7b326bcbc966328f097f5d6fe2731faa` found sparse arrays could falsely produce a complete rollup. Normalize holes as unset and test both mixed and length-only arrays. These remain unexposed helper-level results, not live integration evidence.
- Acceptance remains incomplete: no own-work point selection or user-visible output, no numeric Pilot read/write, no recorded migration evidence consumption, no exposed rollup, and no numeric-path process/receipt/identity, concurrent winner, failed-write, budget/hold or value-separation proof. Existing t-shirt runner remains unchanged.
- Latest owner-provided live state: PX-57 is Todo and blocked by PX-56 (In Progress); Pilot owns the missing numeric writer and migration. Once PX-57 delivers, inspect its actual interface and evidence, integrate and exercise it, then obtain independent review. Preserve 33GOD-175/184 holds and candidates; do not land the inert partial helpers on main as a completed feature.

## Verification

Run focused Node tests with scratch TMPDIR and report actual output. Independent review is performed by the parent on the candidate commit.

Post-review sparse fix: `TMPDIR=/home/delorenj/.hermes/profiles/33god-pm/cache/scratch KREBS_BLOODBANK_N8N_DIR=/home/delorenj/code/33GOD/bloodbank/integrations/n8n-nodes-bloodbank KREBS_PILOT_DIR=/home/delorenj/code/33GOD/pilot node --test krebs/tick/test/own-work-points.test.mjs krebs/tick/test/triage-size.test.mjs krebs/tick/test/triage-estimate-stop.test.mjs krebs/tick/test/sized-triage.test.mjs` exited 0: 46 passed, 0 failed, 0 skipped, Node v26.5.0. Sibling dependency overrides are not pinned to this candidate; runner tests exercise the legacy adapter, not PX-57 numeric integration.
