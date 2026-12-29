---
title: 'Automatic Pushback candidate detection with operator-owned assessment'
type: 'feature'
created: '2026-12-28'
status: 'superseded'
superseded_by: 'spec-conversation-signals.md'
route: 'dispatch'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

Automatically capture possible operator challenges and observed agent adoption across content-bearing conversation sources, using the existing Pushback provenance/report workflow. Lifetime influence is requested on demand through a review artifact and depends solely on the operator's determination and scoring, not detector confidence or a computed contribution rate. Generalize across project/harness conversation sources, not only the closure-policy example (`belsky-doctrine`).

## Boundaries & Constraints

**Always:** preserve exact source event/turn/thread relationships and observed excerpts privately; emit bounded metadata-only candidate facts with explicit gaps. Candidate detection and observed adoption are evidence, not proof of improvement. Keep existing accepted/manual cases intact. Reuse Bloodbank transport, Candystore queries and artifact publication. Exclude known automation/Crank/subagent turns; make uncertain human attribution explicit. Freeze deterministic source-based IDs and retry state before acknowledging consumption.

**Never:** invent missing reply text, merge by correlation or timestamps alone, copy hidden reasoning, score the operator automatically, auto-publish private prompts publicly, add a timer/polling clock, or require the operator to verify every candidate. The operator requests review artifacts when desired; candidates do not create a compulsory review queue.

## I/O & Edge-Case Matrix

| Source condition | Behavior |
|---|---|
| Prior assistant recommendation, challenging prompt, same-turn explicit revised reply | Record one possible Pushback candidate with observed-adoption evidence and source IDs |
| Ordinary question/agreement, quoted example, known automation | No positive candidate; explicit exclusions |
| Missing/truncated reply, ambiguous thread/turn/project | Preserve coverage reason; never claim adoption or guess provenance |
| Duplicate delivery/restart/outbox retry | Stable candidate ID, no duplicated candidate effect |
| Operator requests lifetime review | Artifact lists bounded captured cases, gaps and empty operator-owned determination/score fields |
| Operator supplies assessment | Validate explicit operator-attributed source and scale; preserve as new assessment, not model quality fact |

</frozen-after-approval>

## Code Map

- `33god-platform/pushback/pushback.py`: existing manual repo-decision record/query, report snapshots and immutable v1 renderer. Extend beside it with detector/candidate and operator-review modules; preserve v1 bytes.
- Existing `outcomes/outcomes.py` strict JSON/Candystore client and Pushback query/publish helpers: reuse small primitives, not a universal provenance engine.
- Bloodbank conversation schemas and native adapters: already emit prompt/reply fields where available. OpenCode reply fallback can be absent; no harness repair or claimed full coverage in this slice.
- Existing canonical `bb emit --strict --ack --print-ids` and `repo.decision.recorded` schema: candidate means actual decision to flag evidence; no new incident or quality schema. Actor identifies detector, source references identify carriers.
- NATS JetStream `BLOODBANK_EVENTS`, exact conversation.turn.started/completed filters: durable event-driven consumer. Private SQLite stores bounded source window, dedupe and pending output; no shared source/state fold elsewhere.
- Platform source hub reference, component registry, pipeline changelog and systemd user unit: operator discovery and one event-driven execution unit. No new recurring schedule.

## Tasks & Acceptance

- [ ] Implement strict, bounded rules-based detector with exact native thread/turn/actor namespace joins, explicit disagreement/adoption evidence, exclusions and source gaps. State/rule version recorded; rule-based coverage limitation documented.
- [ ] Add durable future-only-on-first-create JetStream consumer, bounded source cache and transactional output spool; publish metadata-only candidate through owner publisher, confirm Candystore readback; retry on redelivery/restart without rerunning inference unnecessarily.
- [ ] Add candidate list/show and on-demand review artifact using versioned responsive HTML/Markdown plus input manifest; full source snapshots remain private. Clearly label copy-back form as copying, not saving. Operator determination and score/scale/rationale are blank until explicitly supplied.
- [ ] Add operator assessment import with exact source attribution and explicit scale/window/cohort, no inferred lifetime percentage or product-quality claim; update hub/docs/unit/changelog and focused tests.
- [ ] Independently review, land/push source, start detector, prove event-driven receipt with isolated transport and honest supported-source replay; publish one sanitized review artifact without fabricating source gaps or scores.

**Acceptance Criteria:**
- Given a complete supported three-message chain, when events arrive, then a source-linked candidate is recorded automatically without an agent manually authoring a case.
- Given replay, unrelated/interleaved sessions or missing content, when consumed, then no duplicates or fabricated recommendation/adoption links appear.
- Given an on-demand lifetime review, when rendered, then the operator can provide their own determination/score with scope and source, and no model-generated score is displayed as theirs.
- Given stored private source content, when a candidate/report is published, then only reviewed/sanitized summaries and opaque identifiers/digests are disclosed, never private prompt bodies by default.

## Implementation Notes

The first version is explicit rules-based candidate detection with conservative adoption markers, not semantic/objective-quality evaluation. A candidate with uncertain attribution remains labeled; no automatic accepted-improvement fact is emitted. Runtime watches new events; no broad historical backfill. Tests use synthetic isolated events; historical closure example retains its missing assistant-event gap rather than being reported as successfully auto-detected. Runtime handles prompts with source platform markers separately from user role; the event actor can name a carrier and is not itself proof of a human author. Human-scoring collection uses artifact copy-back plus explicit CLI import, not an unimplemented network form.

## Verification

Unit tests cover every matrix row, interleaved turns, source identity/conflicts, strict JSON/limits, restart/outbox idempotency and artifact escaping/versioning. A disposable NATS transport test drives actual callback/consumer without publishing fake cases into production. Live unit registration/readback and a bounded real source candidate if available are distinct from simulated detection. No unrun check is marked passed.
