---
title: '33GOD-196: Stop triage on unresolved estimate writes'
type: 'bugfix'
created: '2026-12-21'
status: 'done'
route: 'dispatch'
baseline_commit: 'd57f8b8c86457416bf3d3e62d6a5856bc1deb566'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

Fix every sized-triage estimate outcome: an unsuccessful or uncertain estimate stops the affected attempt before Hermes triage or its success stamp. Preserve another writer's size and record a truthful failed outcome.

## Boundaries & Constraints

**Always:** Preserve row-locked `--if-unset`, pending 176 child-intent replay, and scoped routing. Current-state diagnostic readback cannot establish authorship, cause, or future remote effects. Dry run remains read-only. Use isolated fakes.

**Never:** Change Pilot, Fibonacci vocabulary, rejected 175 budget work, retry semantics, live boards, deployment, clocks, or add a cross-attempt recovery protocol. No automatic outer setup/retry on any failed estimate, including `no_scheme`: Pilot provisions internally.

## I/O & Edge-Case Matrix

| Scenario | State | Expected behavior |
|---|---|---|
| Set | Valid Pilot set and basis-comment receipt | Execute requested supported size. |
| Race | Valid `already_sized` receipt | Use supported winner, map XXL to XL; do not overwrite. |
| Failure | Refusal, malformed response, timeout, nonzero success, setup failure | Stop, no repeat estimate; diagnostic readback distinguishes supported current retained state from unknown. No claim of causality. |
| Initial state | Explicit unknown or inconsistent size/status/point | Stop before sizing or Hermes. Legacy ticket fixtures without estimate metadata remain compatible. |
| Dry run | Unsized ticket | No estimate, ticket, journal or Hermes write/call; Jev may run unless disabled. |
| Escalation | Auto-written size asks to escalate | First model already ran; stop before escalation comment, unconditional update, model 2 or stamp. Existing/forced path unchanged. |

</frozen-after-approval>

## Code Map

- `krebs/tick/triage-runner.mjs`: `px` currently parses success on abnormal process exit; `writeSize` redundantly provisions; `runTriage` continues after write failure. Gate before context/Hermes/apply. Capture subprocess metadata only for estimates. `recordEnd` journals launched attempts when `command_id` exists; JSONL is best effort.
- `triage-runner.mjs` pending-intent replay remains untouched; escalation reread is not CAS. Stop unsafe auto escalation before posting its comment.
- Pilot read-only reference `/home/delorenj/code/33GOD/pilot` HEAD `ef2e67abea79233543d259dde3d2c9ef62bc0edd`: `src/commands/estimate.js` commits bridge write before comment and emits afterward; `src/estimates.js` performs bounded internal setup; `src/plane-admin/estimates.py` row-locks. `src/commands/show.js` exposes `estimate.status`.
- `krebs/tick/test/sized-triage.test.mjs` tests `writeSize` and fakes; `triage-intent-retry.test.mjs` and `triage-child-retry.test.mjs` protect 176. Add isolated `triage-estimate-stop.test.mjs`.

## Tasks & Acceptance

**Execution:**
- [x] `krebs/tick/triage-runner.mjs` — use subprocess termination metadata and validate successful Pilot receipt: zero exit, `ok === true`, matching resolved ref/id, `if_unset === true`, boolean `changed`, canonical supported size and nonempty point. Changed: requested size, `previous === null`, nonempty `comment_id`; unchanged: `reason === 'already_sized'`, supported size including XXL, null comment allowed. Failed/nonzero/contradictory output is not success. No external setup or retry.
- [x] `krebs/tick/triage-runner.mjs` — validate ordinary unforced initial metadata (`unknown`, or inconsistent `set`/`unset`, size, point, value fails); preserve legacy absent metadata. Return a failed error code on unresolved estimate. Optionally read once via `px estimate REF` solely to classify supported current retained vs unknown; do not claim comment failure or writer identity. Journal actual failure for launched attempts; do not claim crash persistence. Stop auto escalation before comment/write/second model. Preserve forced/existing escalation and intent replay.
- [x] `krebs/tick/test/triage-estimate-stop.test.mjs` and relevant `sized-triage.test.mjs` fakes — isolated subprocess tests for real-shaped success and race receipts, malformed/contradictory receipts, nonzero JSON success, spawn failure, timeout, unsupported values, initial unknown/inconsistency, internal provision receipt, refusal/no_scheme, retained and mismatching/unreadable diagnostics, dry-run and escalation race. Check no Hermes or success marker after unresolved sizing; verify journal and 176 replay.

**Acceptance Criteria:**
- Given unsuccessful sizing, when the runner executes, then the affected attempt fails before Hermes triage and `lifecycle:triaged`; launched attempts journal failed outcome and precise code. Jev may already have run.
- Given a valid concurrent `already_sized` receipt, when the runner proceeds, then it uses the supported winner without overwriting it, mapping XXL to XL.
- Given an auto-sized escalation, when no atomic replacement is available, then the runner records `escalation_size_unprotected` before comment/write/second model/stamp; existing and forced escalation remain unchanged.
- Given dry run or pending child replay, when executed, then dry run is write-free or the existing 176 replay semantics persist.

## Design Notes

A runner-local guard reuses Pilot's CAS (`belsky-doctrine`, `dogfood-the-platform`, `build-lego-not-statues`). No new cross-attempt fence: a delayed remote effect can still resolve after this attempt; a readback does not prove otherwise. Failure after a retained readback is not proof that our write or comment failed. Journal `ok` concerns the event append, not triage success. A manual invocation has a returned result and best-effort receipt, not a guaranteed journal record.

## Verification

Set TMPDIR to `/home/delorenj/.hermes/profiles/33god-pm/cache/scratch`, `KREBS_PILOT_DIR=/home/delorenj/code/33GOD/pilot`, `KREBS_BLOODBANK_N8N_DIR=/home/delorenj/code/33GOD/bloodbank/integrations/n8n-nodes-bloodbank`, and `TRIAGE_HUB_DIR=/home/delorenj/code/skillex/all-skills/triage`. From `krebs`, run focused estimate, sized, size, intent-retry and child-retry tests; run `node --check tick/triage-runner.mjs`, `git diff --check`, and full `npm test` if feasible. No production network or model. Independent final quality review passed; source landing follows the current authorized delivery. No deployment is authorized. Shared checkout updates may activate source automatically.

## Implementation Notes

- Independent source quality review of `6687e3d64be60d5271633a52e0fa795eeebf6611` returned REVISE: matching absent/null identity let malformed show and estimate receipts through. Require nonempty resolved and receipt/readback `ref` and `id`; fail malformed initial show as `ticket_identity_invalid` before sizing, and treat invalid readback identity as unknown. Real-runner tests cover absent, null, blank and mismatched identities, no model/stamp, and failure journal.
- Candidate was merged with fetched origin/main `a61bc242c29fe15c93fa9aa1d1aa902d6413deb0` before the fix; no conflict. On the resulting source, isolated focused tests passed 60/60 and full suite 331/331, none skipped; Node v26.5.0. Independent final re-review passed; source landing is the next step. The earlier reviewer reported 40/57 focused tests passing in their sandbox, with detached fake Hermes spawning denied `EACCES`; that is not a passing result and this separate successful run does not explain the environmental difference.
- Reproduction on this host: from `krebs`, run `bash /home/delorenj/.hermes/profiles/33god-pm/cache/scratch/33GOD-196-sandbox-test.sh focused` or the same command with `full`. Script uses `heavy bwrap --unshare-user --unshare-net --ro-bind / /`, scratch-only writable bind, a scratch HOME with Worktrunk `worktree-path = "{{ repo_path }}/.worktrees/{{ branch | sanitize }}"`, and local dependency paths. Scratch logs `33GOD-196-focused-final.log` and `33GOD-196-full-final.log` and matching `.exit` files record actual results; scratch may be pruned. No live board or model tested.

## Spec Change Log

- Independent spec review REVISE: removed cross-attempt fence and outer setup retry; specified initial estimate consistency, real subprocess/receipt validation, diagnostic-only readback, escalation ordering and precise journal limits.

## Review Triage Log

- Independent specification review: REVISE, corrections adopted in implementation.
- Independent final source quality re-review: PASS on `060b91187584fb90411d0578838328e599293a98`; original missing-ID probe stops before sizing/model/stamp, independent focused suite 60/60 with no skips. The historical 40/57 sandbox failure had detached fake-Hermes `EACCES`; the later exact worker sandbox passed. An initial worker full run missing Worktrunk configuration had 30 failures also reproduced against base; with fixture configuration the full suite passed 331/331. Source review is not deployment or live-provider proof.
