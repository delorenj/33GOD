---
title: 'Configurable Jev conversation signals across agent platforms'
type: 'feature'
created: '2026-12-29'
status: 'implemented'
baseline_commit: 'e60ffc82232fc7cf799053cced4a4b07b5a7bacb'
route: 'dispatch'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

Replace the unimplemented Pushback-only detector proposal with one extensible conversation-signal watcher for sessions across agent platforms (`belsky-doctrine`). User-editable buckets ask Jev to classify source-bound excerpts; one excerpt may match multiple buckets or none. Pushback is the first enabled bucket. Dependency mentions and important facts are example bucket definitions, initially observation-only/disabled until enabled. Classification does not itself dispatch PM work, retain Hindsight memories, prove adoption/quality, or score the operator. Lifetime influence remains operator-determined through an on-demand review artifact.

## Boundaries & Constraints

**Always:** consume canonical Bloodbank conversation events; preserve actual carrier namespace, native thread/turn and source IDs; use PJangler/Candystore project attribution, not a private resolver. Keep private excerpts in restricted runtime state and emit only bounded metadata/digests. Bucket definitions are declarative data, not shell code. Use Jev's configured ingress and existing secret reference resolved in memory. Register a new generic fact schema in Bloodbank. Configuration changes get new fingerprints and affect future inputs, not silent historical relabeling.

**Never:** invent missing content, interpret model probability as truth or human score, join solely on timestamps/correlation, claim unsupported harness coverage, run arbitrary handlers named by config, add polling schedules, overwrite existing accepted cases, publish private transcripts, or bypass an unavailable Jev with fake classifications. Known Crank/subagent/automation is excluded by default; missing attribution remains explicit.

## I/O & Edge-Case Matrix

| Input/state | Expected behavior |
|---|---|
| Eligible completed turn with exact prompt/reply | Assemble bounded excerpt and ask all applicable enabled bucket questions |
| Several positive answers / all negative | Emit independent matches / record no-match without inventing a catch-all |
| Missing/truncated/ambiguous source | Visible gap/exclusion; bucket eligibility may require richer context |
| Jev timeout/429/malformed | Durable retry/failure visibility, never silently no-match |
| Duplicate/restart/config revision | Stable fingerprint-derived IDs; avoid duplicate effects and repeated paid inference |
| New bucket TOML definition | Validate and reload without code change or service per bucket |
| Future action or human influence assessment | Detection only; explicit downstream policy/operator score required |

</frozen-after-approval>

## Code Map

- New `33god-platform/conversation-signals/`: Python component/CLI, bucket definitions, source normalization/context, Jev adapter, private SQLite ledger/outbox, runtime and tests. No universal workflow engine.
- Bloodbank `services/agent-hooks/core/validate.py`, `schemas/bloodbank/conversation/signal.detected.json`, `docs/event-naming.md`: register `signal` entity paired to conversation and detected fact. Existing turn.annotated retains its Jev/Clairic meaning.
- Jev ingress `https://jev.delo.sh/typesafe/v1/systemone`: `{model,state,questions}` with independent noul questions. Existing reference via JEV_API_KEY_REF/host.env; no raw provider access or new credentials. Source conventions in candybar steward/jev.py and Bloodbank turn-enricher; reuse service interface, not scheduling/project-classifier logic.
- Candystore `GET /events/<id>/raw` and `/events/<id>`: raw source and resolved project. Precise source joins use namespace/thread/turn. No direct reads of harness session DBs; adapter content gaps are not repaired in this slice.
- Existing `pushback/pushback.py` versioned reports/manual assessments: keep unchanged; add read-side adapter for generic Pushback signals. Classification remains a candidate rather than silently publishing accepted assessment.
- Platform component registry, source hub and Skillex vendor route: discoverability and one event-driven user service.

## Tasks & Acceptance

- [x] Bloodbank: closed metadata-only detected-signal schema, allowlist/naming, canonical bounds/ID/digest tests. Stable identity includes completion source, excerpt fingerprint, bucket and config/classifier revision.
- [x] Platform: strict TOML buckets with ID/description/instructions/criteria/threshold/context and eligibility; list/validate/add-or-copy/reload CLI. Ship Pushback enabled plus disabled dependency/fact examples; test adding a fourth bucket without editing code.
- [ ] Durable worker: exact started/completed JetStream filters, future-only first creation then bind existing cursor; validate consumer shape; private source/processing/output persistence, source conflicts, bounded windows and cache/dedup. Reload config atomically. Jev requests bounded/chunked with independent probabilities, strict finite validation and explicit failures.
- [x] Read/report: list/show signals and private evidence with coverage; Pushback candidate view and on-demand sanitized HTML/Markdown review artifact with empty operator-owned determination/score/scale/rationale and honest copy-back semantics. No automatic action handlers or scores.
- [ ] Integration: independent review, real Jev probe using safe synthetic excerpt, isolated broker callback/restart test, source/schema/pipeline landing, one live event-driven service and verified source-bound live processing, hub distribution and truthful harness coverage.

**Acceptance Criteria:**
- Given a supported content-bearing event pair, when consumed, then Jev categorizes its bounded excerpt and Candystore durably receives matches with exact source/config fingerprints.
- Given overlapping bucket definitions, when enabled, then multiple matches work and a new definition needs no new worker/code.
- Given missing content or classifier failure, when observed, then status exposes a gap/failure rather than a successful classification.
- Given duplicate events/restart, when replayed, then stored input/inference/output IDs are reused and conflicting bytes remain visible.
- Given a requested review artifact, when opened, then the operator can supply their judgment without any generated contribution or quality score.

## Implementation Notes

Approved by attended operator via question tool 2026-12-29. Implementation worker owns platform source only in `/home/delorenj/code/33GOD/.worktrees/feat-conversation-signals`; parent owns Bloodbank schema in `/home/delorenj/code/33GOD/bloodbank/.worktrees/feat-conversation-signals-schema` and deployment/integration. Do not spawn more agents or run another BMAD workflow: implement this approved spec. Exact shared detected fact field/ID contract is `/home/delorenj/.claude/tmp/opencode/conversation-signals/contract.json`, read before coding. Worker should commit platform-owned changes locally, no live publish/model calls/deployment; parent tests live Jev/transport/readback. Parent handles spec updates, global catalog and gitlink landing. Source independent references in Code Map already investigated; no need repeat broad research. A transport timeout and redelivery inside one event-driven invocation is execution, not a second clock. Readiness/failure commands are CLI, not new metrics pipeline.

Replaces the earlier draft spec-pushback-auto-detection.md, which was never approved/implemented. General conversation context is bounded (default current prompt/reply plus previous completed eligible turn; optional bucket requirement prior context); positives are independent noul thresholds, not a one-choice taxonomy. Default taxonomy is finite per request but extensible on disk with chunks, not an unbounded single request. Start with metadata-only detections and no model-written prose. No broad retrospective scan. Platform owns semantic classification, Bloodbank schema/transport, Candystore durable history. Existing turn-enricher remains running and untouched; document distinct duties to avoid accidental replacement.

## Verification

Implemented and activated 2026-12-29. Independent schema and runtime reviews repaired concrete identity/privacy/retry/source-admission defects. Bloodbank focused tests: 7 tests plus 10 subtests; full schema gate: 257 schemas before a concurrent unrelated schema addition, naming gate: 245 contracts. Watcher: 25 focused tests passed including two disposable-NATS tests; real output uses canonical Bloodbank validation. A live Jev synthetic Pushback probe returned 0.97; an isolated-broker/real-Jev/full-output test matched, published, acknowledged with zero pending output/failures. No synthetic conversation events were inserted into production.

Source is on platform main e87eed3 and Bloodbank main ca1a62b; source-owned workflow was vendor-synced to catalog dc74961 and Skillex parent d18174c. The enabled `conversation-signals.service` registered its future-only durable on 2026-12-29T16:47:24Z; exact two input filters, max_deliver=-1, no restart at first readback. Live state processed Claude completed event 344e0bb4-211d-5f53-8b8d-797eef38ae64 as no-match and Hermes completed event 625de5ed-85b9-5abf-9bbf-4291ee2ccb87 as automation-excluded; both source IDs verified against Candystore raw readback. There is not yet a natural positive detected-signal/Candystore readback: do not claim this acceptance branch passed. All-harness capture remains content-dependent, not a live full-fleet census.

Initial metadata-only zero-detection review snapshot 4470ba129c7549a67ee6e2a4275ec6131e288d9d3e912de14c1f5e507590108b published through artifact-service with terminal verified receipt: https://s3.delo.sh/projects/33god/2026-12-29/conversation-signals-review-4470ba129c7549a6/index.html . Kapture opened it and tested the copy-back form with explicitly synthetic values (never retained as operator assessment). Console showed only an unreferenced favicon.ico 403, no form-script error. Review snapshot has no score/determination supplied. Optional advisor tool/command was unavailable; independent code reviews were performed instead, not represented as an advisor consultation.

Implementation limits: private source cap is a visible intake safety halt, not rolling eviction/archiving; default live capacity 2,000,000 sources, unlimited delayed durable retries subject to broker retention. Per-source conflict history and failures remain on disk. Prior context is a verified eligible causally linked pair, not an inferred chronological previous turn. Exact source/config/result dedupe avoids normal reinference, but crash after remote inference before local commit can repeat a paid call. Late conflicts suppress unsent output and invalidate local source status; already published immutable detections are not retracted. Deferred work records these long-term retention/validity and live-positive verification gaps. No gateway/workspace restart or automatic action handler was added.
