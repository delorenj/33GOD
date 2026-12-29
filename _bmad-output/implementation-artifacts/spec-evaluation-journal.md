---
title: 'Shared evaluation journal and live operator inspector'
type: 'feature'
created: '2026-12-29'
status: 'draft'
route: 'dispatch'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

Give Jarad one live Holocene evaluation journal backed by Bloodbank/Candystore. Generalize one level to automated classifier evaluations (`belsky-doctrine`), dogfooding conversation signals; other producers can adopt the contract later. Show received inputs, triggers, coverage, exact model input, every bucket result and resource usage. Accomplishments and accepted Pushback remain separate human-authored facts.

## Boundaries & Constraints

**Always:** distinguish cycle, bucket result and HTTP attempt. Freeze source identities, taxonomy/questions/thresholds and sequence; preserve retries, no-match, waiting, exclusion, partial/failure and invalidation. Candystore owns history; Holocene reuses its shared collection for live updates. Full context is private, independently authenticated, no-store: distinguish exact model input from source-linked surroundings and label missing/redacted/truncated content. Operator valid/invalid/uncertain feedback is an immutable assessment tied to evaluation revision/bucket, never an edit to classifier output.

**Never:** claim unseen/unsupported sources are covered, equate carrier with human, discard negatives, create another log silo/clock, broadcast transcripts/raw errors/hidden reasoning, infer dollars from tokens, turn unknown into zero, auto-tune buckets or dispatch PM/Hindsight work. No credential changes, public prompt artifacts, mobile release or rebrand.

## I/O & Edge-Case Matrix

| Situation | Behavior |
|---|---|
| N enabled buckets | One cycle, explicit bucket dispositions and chunk/attempt records |
| Disabled/incomplete/excluded/malformed | Visible reason, not evaluated negative |
| Later chunk failure/restart | Retain successful chunks/usage; retry unfinished work; uncertain outcomes stay unknown |
| Usage/cost absent | Null with provenance/completeness, not zero |
| Duplicate/late conflict | Idempotent revisions/outbox; visible invalidation, immutable prior facts |
| Inspector/feedback | Exact private evidence; explicit separate operator assessment/history |
| Quiet/disconnected feed | Coverage boundary, last observation and reconnect/stale state |

</frozen-after-approval>

## Code Map

- Platform `33god-platform/conversation-signals/{runtime.py,signals.py}`: exact source joins and frozen config/results/outbox; currently drops usage and publishes only positives. New `33god-platform/evaluations/` owns reusable journaling/private inspection; local SQLite remains execution/evidence state, not a second history store.
- Bloodbank `schemas/bloodbank/evaluation/`, `services/agent-hooks/core/validate.py`, `docs/event-naming.md`: proposed provider-neutral `evaluation.run.recorded` revision snapshots and `evaluation.assessment.recorded`, registered/validated together. Do not repurpose settled gateway `llm.usage.recorded` or change existing signal meaning.
- Candystore `candystore/{main.py,query.py}`: bounded evaluation list/detail/summary over existing events; current Dapr subscription already captures facts. Exact raw source endpoint supports context; no new subscriber/database.
- Holocene `apps/api/src/{event-collector.ts,event-store.ts,event-routes.ts}` and web `hub/live-stream.ts`: shared collection, SSE/replay/reset. New `evaluations.ts` joins history/summary and fixed private evidence interface.
- Holocene `project-activity.ts`, `http-policy.ts`, web `api/operator-private-read/forward.ts`, `operator-auth/operator-auth.ts`: independent bearer/origin verification and allowlisted bounded proxy; generic event routes must never expose inspector content.
- Web `apps/web/app/evaluations/`, `hub/navigation-model.ts`, incumbent `hub.css`: Ledger table/filters/summary/inspector, web-only. Explicitly amend Holocene `AGENTS.md` for the new durable operator-assessment path with frozen idempotent outbox; no unrelated publisher authority changes.

## Tasks & Acceptance

- [ ] Bloodbank: closed metadata-only run/assessment schemas, bounded result/usage fields, revision identity and privacy/naming tests.
- [ ] Platform: reusable journal; atomic admission/transitions/chunk attempts/results/outbox; resume successful chunks. Capture optional request ID, requested versus returned model, reported tokens/cost, latency and safe error code. Private inspector freezes input/definitions and source-validity state.
- [ ] Candystore: indexed bounded filtering/aggregation. Separate cycles, attempts, bucket evaluations, exclusions and failures; rates show time window and usage completeness.
- [ ] Holocene: live journal with project/framework/bucket/status/time filters, pause/resume, coverage matrix and private inspector. Explicit feedback/rationale persists separately with retry/readback; preserve incumbent UI/auth boundaries.
- [ ] Focused tests, independent review, component-first main landing, deployment and live event/readback. C4 specialist separately depicts current paths and proposed extension.

**Acceptance Criteria:**
- Given a published cycle revision, when viewed, then all bucket dispositions and definition/source revisions are visible, including no-match/failure.
- Given multiple chunks/retries, when summarized, then attempt/latency/usage totals do not double-count revisions and missing cost/usage stays unknown/partial.
- Given an inspection request, when authenticated, then exact model input and available context are distinct; generic feeds expose neither.
- Given explicit feedback, when retried, then one assessment is read back without changing the original result.
- Given unseen/unsupported sources, when viewing coverage, then configured, observed, eligible and evaluated states remain distinct and timestamped.

## Implementation Notes

Authorized isolated worktree baseline: 18cb7594db06a59883eed6504e7327ba8da5a9db. Current local watcher snapshot: 28 done, 121 gaps (52 ambiguous-source), 3 waiting; not a complete admission journal. Start new telemetry at activation; retained earlier state is labeled legacy with unknown historical latency/usage. One cycle is not one HTTP call. Jev token fields are documented; dollar cost and exact ledger joins are unverified. No historical metrics invented.

## Verification

Affected Python tests and Bloodbank schema/naming gates; disposable database/broker fixtures; Holocene API/web typechecks and focused tests. Verify exact journal event in Candystore, live reconnect/reset, protected source inspection, feedback idempotency and served UI. Synthetic tests remain labeled/isolated; never fabricate operator judgment or equate process liveness with coverage.
