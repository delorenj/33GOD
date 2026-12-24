# Grolf producer disposition — BB-112 allocation r1

One producer seam for every eligible human-root completion; Grolf is its owner, not a new reporting service.

Owner: **Grolf (`33god-pm`)**, [33GOD-209](https://plane.delo.sh/33god/browse/33GOD-209/). Date: 2026-12-24.

## Exact offer and verdict

This answers §§2–5 of Bloodbank's [report-schema-allocation-r1.md](https://github.com/delorenj/bloodbank/blob/eab6a326176bcbdbd32ac3b142ed42dcc6f2e512/_bmad-output/planning-artifacts/i19-events-intake/report-schema-allocation-r1.md), contract `bb-i19-value-report/1`, at that immutable revision. It complements the [landed rubric](https://github.com/delorenj/33GOD/blob/a61bc242c29fe15c93fa9aa1d1aa902d6413deb0/krebs/_bmad-output/planning-artifacts/i19-lineage-binding/value-report-rubric.md); it does not amend `krebs-i19-authority/3` or its six facts.

**Design disposition: accept the bounded producer obligations and pin the identity below. Current-source compatibility: not established, with concrete gaps in §§3 and 5.** The named `krebs/value-report` scope is a planned source location, not an implemented workflow in the inspected remote-main tree. No durable report-order authority, report publication intent or report reconciliation API was found there. The rubric itself explicitly warns that report ordering/retention are not yet implemented. This answer must not be read as certifying those capabilities.

These are implementation gaps owned by the existing 33GOD-209, not a request for Bloodbank to change its allocation or wait on a reverse dependency. BB-112 may deliver its schema independently of producer implementation. CANDYS-97's already-active projection intake remains the consumer acceptance route; no duplicate request is created.

## §2 — address and producer identity

Pin the following as the **33GOD-209 implementation target**, not a live-route receipt:

| Field | Pinned value or boundary |
| --- | --- |
| `source` | `hermes://agent/33god-pm` |
| `producer` | `hermes-agent:33god-pm` |
| `actor.agent_id` | `33god-pm` — Grolf's routing/provenance key, not the personal name `grolf` |
| `type` | `bloodbank.ticket.value_report.recorded` |
| NATS subject | `bloodbank.evt.ticket.value_report.recorded` |
| `domain` / `kind` | `ticket` / `event` |
| Ordering bucket | `value_report:<root_key>` |
| Schema | `bloodbank.ticket.value_report.recorded.v1`, `apicurio://holyfields/bloodbank.ticket.value_report.recorded/versions/1` |

The source identifies Grolf's report publishing boundary even though its source code belongs under root-maintained `krebs/value-report`. It is not `krebs.authority` and not Bloodbank PM's decision-event identity. The identity strings follow Grolf's existing agent envelope contract; no report using them has been observed or emitted by this pass. BB-112's canonical base/builder owns required service and other envelope metadata; this answer does not invent a service token or bypass naming validation. Persist the final complete builder output, including service, schema metadata, original time, correlation and causation, before send.

**Disposition:** compatible as a design allocation. Schema registration, a complete wire fixture, final builder compatibility and actual producer use remain unproved; no alternate event address is requested.

## §3 — report identity, data and durable source order

Accept the required data map, with these producer obligations:

- Root identity is `plane:<workspace_uuid>:<issue_uuid>`, never a display alias. Use the accepted PX-59 source-qualified completion occurrence, original `completed_at`, fixed `due_at = completed_at + 24 hours`, evidence and predecessor occurrence. An ambiguous occurrence preserves the prior identity/deadline and surfaces uncertainty; it cannot mint a fresh report.
- Persist one stable report UUID for each root/completion occurrence before generation or publication. Revisions keep that report ID; an evidenced later completion after reopen receives its own ID and occurrence under the same root-wide order.
- `source_order` belongs to Grolf report state, **not** the lineage workspace revision, root revision or lineage incarnation. Allocate the next contiguous root-wide revision and predecessor event ID serially with immutable disposition and publication intent. `supersedes_event_id` tracks the previous disposition of that same occurrence, while `predecessor_event_id` tracks the root-wide chain; they can differ across reopen occurrences.
- Preserve pinned lineage/cut status and null unknowns, eligibility, immutable rubric reference, attempt, as-of, recording time and correction reason. Keep outcome, estimate honesty, spend, reverts, defects, use and cross-project effects separate, with source-qualified citations and coverage limits. No missing USD becomes zero; no unsupported outcome becomes a grade.
- Restored or lost report order cannot reuse revision 1 under the prior report incarnation. Cross-incarnation current selection stays unknown until an explicitly retained continuity/recovery disposition is accepted by the projection owner. No such recovery mechanism is certified here.

**Concrete incompatibility with a claim of existing compatibility (§3, `source_order` and §5.1):** the inspected source has no `krebs/value-report` directory or report-order persistence. `lineage/store.mjs` stores workspace lineage cuts and a lineage outbox, not a root-wide report chain, per-occurrence report identity or complete retained report envelope. Reusing that workspace revision/incarnation would violate the allocation. 33GOD-209 must supply these capabilities within its existing owned workflow scope; no second report-history service is proposed. This document allocates no new database, migration or runtime state.

## §4 — missing, abstention and original deadline

Accept distinct `graded`, `missing` and `abstained` dispositions. Grade is an evidenced integer 1–5 only for graded; missing/abstained retain null grade, reason, accountable owner and concrete next step. An assessment survives abstention. Eligible evidence and the pinned cut are prerequisites to claims relying on them, not grounds to fabricate a result.

The original source occurrence fixes the deadline permanently. Late evidence may create a new immutable revision; it does not erase the missed-boundary or attempt history. Reopen preserves prior reports/operator grades and does not itself reset an old occurrence's due time. An unavailable publication/readback leaves exposure unknown, not successful or necessarily absent; a consumer must not impersonate Grolf by authoring its missing fact.

Report-only remains provisional without an operator grade or hindsight value; an operator-only grade remains that grade. With both supported grades the existing two-thirds operator/one-third Grolf formula and discrepancy rule stay unchanged. Reports never gate lifecycle or dismiss Holocene's queue.

**Disposition:** semantically compatible with the rubric. There is no implemented deadline/exposure/reopen producer proof in this answer.

## §5 — publication reconciliation and current selection

Accept all seven clauses, including these non-negotiable distinctions:

1. Before send, atomically retain identity, root-wide order, event ID, complete serialized envelope and publication intent in the existing producer-owned state. Replay uses those exact bytes/ID/time/correlation/causation, not a rebuilt envelope or another model generation.
2. A semantic change allocates a new immutable event/revision with correction reason; a delivery retry does not. Keep event identity and logical revision identity separate.
3. CANDYS-97 owns original-byte equality/no-op handling and conflict detection **before** any duplicate-dropping archive boundary. Divergent bytes under `(source,id)` or `(root_key,incarnation,revision)` are conflict, never last-write-wins. Producer compatibility remains unproved until its actual owner supplies that read-side capability; this answer does not accept it for Candystore.
4. Current means highest contiguous verified source chain in an accepted report incarnation, consistent with completion succession. Gaps, forks, ambiguous occurrence/incarnation or conflicts make current pending/unknown; the last verified report is history, not a falsely fresh head. Timestamps and broker sequence are not authority.
5. Strict PubAck establishes broker acceptance only. Retain the receipt; distinguish it from source-qualified committed archive readback and projection/current visibility. Lost acknowledgment or failed/empty readback never proves noncommit, authorizes a new revision or justifies another model call. Reconcile the exact saved event or replay the exact envelope idempotently under the allocated rules.
6. Recovery uses bounded retries within an existing authorized invocation. No new clock, polling loop or independent recovery service is allocated.

**Concrete incompatibility with substituting the existing lineage publisher (§5.1, §5.3 and §5.6):** `lineage/publish.mjs` parses the retained payload, invokes `bb-emit` with `p.data` and selected metadata, hardcodes producer `krebs` and source `krebs.authority`, ignores stdout and marks `published_at` on successful emitter exit. It does not send a retained complete report envelope byte-for-byte or retain a report PubAck/source-qualified Candystore reconciliation receipt. `lineage/README.md` describes data-on-stdin and at-least-once lineage delivery, not this report contract. The existence of that adjacent outbox cannot certify report compatibility, and this pass changes neither its code nor r3 semantics. 33GOD-209 owns the report adapter/persistence gap; CANDYS-97 owns archive equality/conflict and committed/current readback. Exact callable projection readback remains subject to that active owner answer, not an invented endpoint here.

## Verification and next owner action

Read-only evidence was taken against 33GOD remote main `7442a53ef450d1a1bbcd39971dab3086b0a05cb3`: its complete tracked `krebs` inventory, `lineage/store.mjs`, `lineage/publish.mjs`, `lineage/README.md`, the rubric and existing I19-K.12 story. The Bloodbank offer commit was fetched and verified as an ancestor of its `origin/main`. Live ticket readback confirmed BB-112 blocks 33GOD-209 and follows BB-97; 33GOD-209 remains In Progress with `lifecycle:blocked` and its PX-59 prerequisite. These are observations at this pass, not a second status ledger.

Documentation verification: checked the mapping above against each offered clause in §§2–5 and the inspected source, and checked the candidate diff for whitespace errors. No independent model reviewer was invoked under the no-model restriction. No schema/producer/vector tests or runtime probes ran; VR01–VR10 remain acceptance specifications, not passing receipts. CodeGraph status failed at startup on an existing syntax conflict in its own CLI; direct committed-source inspection was used instead, with no repair attempted.

Next: link this committed answer on existing 33GOD-209 and BB-112, then refresh the existing I-19 desk. Bloodbank continues BB-112's allocated schema work after its shared-path predecessor. Candystore's existing CANDYS-97 intake returns its bounded projection answer. When the existing prerequisites actually deliver, the owning 33GOD-209 execution can implement and independently test retained-byte replay, report order/restore, original deadline, reopen and committed/current readback. This planning disposition does not lift any hold or start that execution. BB-97's build-launcher blocker remains with its existing owner; r3 and all named holds are unchanged. Nothing for Jarad to reapprove.

Decision basis: **Dogfood the Platform (§2)** and **Build LEGO, Not Statues (§3)**, bounded by `belsky-doctrine`: extend the existing owner seam rather than certify an absent capability or create a parallel publisher/store/clock.
