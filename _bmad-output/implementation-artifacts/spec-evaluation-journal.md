---
title: 'Shared evaluation journal and live operator inspector'
type: 'feature'
created: '2026-12-29'
status: 'done'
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

- [x] Bloodbank: closed metadata-only run/assessment schemas, bounded result/usage fields, revision identity and privacy/naming tests.
- [x] Platform: reusable journal; atomic admission/transitions/chunk attempts/results/outbox; resume successful chunks. Capture optional request ID, requested versus returned model, reported tokens/cost, latency and safe error code. Private inspector freezes input/definitions and source-validity state.
- [x] Candystore: indexed bounded filtering/aggregation. Separate cycles, attempts, bucket evaluations, exclusions and failures; rates show time window and usage completeness.
- [x] Holocene: live journal with project/framework/bucket/status/time filters, pause/resume, coverage matrix and private inspector. Explicit feedback/rationale persists separately with retry/readback; preserve incumbent UI/auth boundaries.
- [x] Focused tests, independent review, component-first main landing, deployment and live event/readback. C4 specialist separately depicts current paths and proposed extension.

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

## Interface contract (approved 2026-12-29, "approve and continue")

The Bloodbank schemas (`schemas/bloodbank/evaluation/{run,assessment}.recorded.json`) and the semantic checks in
`services/agent-hooks/core/validate.py::_validate_evaluation` are the authority for both events. The rest is below.

### Meaning
- **Cycle** = one evaluator + one trigger. `evaluation_id = uuid5(NS, json([evaluator_id, trigger_key]))`,
  `NS = uuid5(NAMESPACE_URL, "https://33god.dev/evaluations/v1")`, compact JSON separators. The trigger key is the trigger
  event id, or `sha256:<hex of the raw bytes>` when the input has no readable id.
- **Revision** = full snapshot. Publish one when a cycle settles and when status, reason, `retrying` or the newest error code
  changes; while an outage repeats the same failure, publish only when the attempt count reaches a power of two.
- **Attempt** = one HTTP request. It is stored before the request goes out. One found unfinished at start is `unknown`.
- Statuses: `waiting` (needs another input), `completed` (every enabled bucket is matched/no_match/not_evaluated), `partial`
  (some chunks scored, some not), `failed` (nothing scored, last try failed), `excluded` (policy: automation), `gap`
  (evidence missing, ambiguous or too large), `rejected` (malformed input), `invalidated` (settled, then a conflicting source
  arrived; results stay as they were).

### Private inspector: HTTP over a Unix socket
`$XDG_RUNTIME_DIR/33god-evaluations/inspector.sock`, override `EVALUATION_INSPECTOR_SOCKET`; directory 0700, socket 0600. JSON,
`Cache-Control: no-store`. Errors are `{"error": "<code>"}`.
- `GET /health` -> `{status, evaluators:[{id, ready, activated_at}]}`
- `GET /evaluators` -> `{evaluators:[{id, version, activated_at, trigger_event_types, buckets:[{id, version, sha256, enabled,
  threshold, description}], sources:[{carrier, support: supported|partial|unsupported, note}]}]}`. This is the configured state.
- `GET /evaluations/<uuid>` -> `{evaluation_id, run (newest snapshot = event data), revisions:[{revision, event_id, recorded_at,
  status, reason, published}], model_inputs:[{chunk_index, sha256, bytes, bucket_ids, request (the exact JSON sent)}],
  definitions:[bucket with its sha256], sources:[{event_id, role: trigger|start|prior|conflict, type, time, state:
  available|missing|truncated, conflicted: bool, content: {prompt_text|reply_text|...}|null}], assessments:[assessment]}`;
  404 `evaluation_not_found`.
- `POST /evaluations/<uuid>/assessments` body `{assessment_id (uuid from the client), revision, bucket_id|null,
  verdict: valid|invalid|uncertain, rationale: string|null (<=4000), supersedes: uuid|null}` ->
  `{assessment, duplicate: bool, published: bool}`. The same id and body replays the first answer; the same id with another
  body is 409 `assessment_conflict`. `assessment` = event data plus `rationale`.
An assessment is stored with its outbox envelope in one transaction, then published; if the bus is down it is `published:false`
and is sent later by the same service.

### Candystore (loopback, unauthenticated, metadata only)
- `GET /evaluations?from&to&evaluator&project&cli&bucket&status&disposition&limit(1..200,=50)&before=<cursor>` ->
  `{window:{from,to}, evaluations:[run data + {event_id, revisions, assessments:[assessment data]}], next: cursor|null}`; newest
  `timing.admitted_at` first; only the newest revision of each cycle; the window filters `admitted_at`; default last 24 h, max 31
  days. `disposition` with `bucket` matches the same row. `project=none` means unresolved.
- `GET /evaluations/<uuid>` -> `{evaluation: run data + event_id, revisions:[{event_id, recorded_at, run data}], assessments:[...]}`
- `GET /evaluations/summary` (same filters, no paging) -> `{window, activated_at (first run fact ever, per evaluator), cycles:
  {total, by_status, evaluated, per_minute, last_admitted_at}, buckets:[{evaluator, bucket_id, bucket_sha256, bucket_version,
  matched, no_match, not_evaluated, failed, pending, disabled, reviewed, valid, invalid, uncertain}], reasons:[{status, reason,
  count}], attempts:{total, succeeded, failed, unknown}, latency_ms:{p50, p95, samples, attempts}, usage:{input_tokens, output_tokens,
  attempts_with_tokens, cost_usd, attempts_with_cost, attempts}, series:[{start, cycles, evaluated}] (at most 60 equal steps),
  coverage:[{cli, observed_started, observed_completed, first_observed_at, last_observed_at, admitted, evaluated, excluded, gap,
  failed, waiting, rejected, last_evaluated_at}]}`. `evaluated` = at least one bucket scored. Null, never zero, for anything the
  provider did not report. Coverage observes `conversation.turn.*` facts, whose window is event time.

### Holocene
- API: `GET /api/modules/evaluations/overview` with the list filters -> `{generated_at, list, summary, configured
  (inspector /evaluators or null), errors:[{part, code}]}`, each part failing alone; `GET
  /api/modules/evaluations/private/<uuid>` and `POST /api/modules/evaluations/private/<uuid>/assessments` sit behind the existing
  Google operator guard, no-store, and relay the socket.
- Web `/evaluations`; the private calls go through the same-origin operator proxies with the operator's token.
- Live: the page subscribes to `/api/events/stream` with `type=bloodbank.evaluation.` and merges by evaluation_id, highest
  revision wins; on reset or reconnect it reloads the overview.
