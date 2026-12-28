# Incident records: searchable history with provenance

Status: proposed implementation plan, 2026-12-28. No incident runtime, schemas, queries, skills or lifecycle events are installed by this plan.

## 1. Outcome and operating policy

Build incident records for **operational investigations across 33GOD**, with the reboot investigation as the first case (`belsky-doctrine`). One compact ledger row answers what broke, what we did, and its current disposition. Its append-only timeline preserves the original report, investigation, findings, actions, resolution and later recurrence. A readable report is a versioned view of that history, not a second system of record.

Operator decision, 2026-12-28: **resolve by default after a corrective action is actually applied; reopen on recurrence or contrary evidence.** No verification queue, compulsory observation period, operator sign-off or scheduled reminder is required. Keep checks, confidence and unknowns as factual detail, not closure gates. A proposal, failed application, unavailable access or explicit decision to leave the issue unfixed does not count as an applied fix. Never label an unrun check passed or turn operational closure into a claim of proven root cause.

This replaces the earlier suggestion of keeping the reboot in “resolution unverified.” Its intended incident disposition is **resolved**, basis **corrective action applied**; long-term stability remains an unmeasured fact. This plan does not itself publish that resolution event.

### Terms

- **Incident:** one tracked problem/investigation, stable ID, potentially multiple occurrences and sessions.
- **Occurrence:** one manifestation, such as a particular watchdog reset.
- **Incident event:** one immutable fact/assertion in the timeline.
- **Incident report:** HTML and Markdown snapshot of the incident at a specified timeline revision.
- **Provenance:** explicit links showing where a statement came from. Time proximity and shared session identity are not proof of causation.

This is a lightweight incident register, not a ticketing replacement or an on-call platform. Ordinary edits, expected tool failures and every alert pulse do not automatically become incidents.

## 2. Existing foundations, verified and bounded

| Foundation | Current finding | Design consequence |
|---|---|---|
| Bloodbank | `schemas/bloodbank/reporting/incident.observed.json` already represents dated Dev Journal observations | Preserve its semantics and consumers; link observations into incidents rather than silently redefining it |
| Candystore | Generic event/session queries and context handoffs exist; no incident API/CLI/projection found | Add an incident-specific read model instead of relying on Hindsight or sampled session summaries |
| Original prompt | Candystore raw event `129afa2f-7800-5e21-a815-127a4f5b65e2` verified | Seed provenance can refer to the actual initiating prompt |
| Artifact service | Atlas component exists at `33god-platform/components/artifact-service.yaml`, owned by Bloodbank, status `partial`; current publisher reports service-only path | Reuse existing artifact commands and publication facts. Consolidation into a separate repository is not a dependency |
| Skills | Platform and Bloodbank hubs have repo-owned sources with vendored catalog copies; other relevant definitions currently live in Skillex | Edit sources at their owners; reconcile local catalog changes before propagation |
| Retention | High-volume tool events can leave online storage after 30 days; archives also expire. Prompt capture varies by harness | Preserve essential bounded evidence in durable incident facts, not only expiring references |
| I-20 / Waybill | Existing reproducible-evidence initiative and prompt-flight recorder overlap with provenance needs | Consume their references where available; no parallel hooks, session identity system or proof platform |

Research used local revisions: platform `64b9606dfe14e26b8e0d622793bbf01320bb1dee`, Bloodbank `c27dc63daf572208df4dcc8cee007f0d76209351`, Candystore `45d49f0b7ae7d66936f00296f78ee89517b06cbd`, Skillex `12d732f7e6558d88a2f8fb1f4b4067c04b71c670`. Bloodbank's inspected checkout lagged its remote; implementation owners must reconcile current contracts before adopting these proposals. Readiness is not implied by source presence or a running service.

## 3. Ownership and minimum architecture

```text
Operator report / observed failure
       │ exact source event + bounded prompt snapshot
       ▼
Platform incident authoring workflow (thin client; no new always-on service)
       │ schema-validated incident facts
       ▼
Bloodbank transport ──► Candystore events + replayable incident projection
                               │ list / search / show / provenance
                               ▼
                      Incident report renderer
                               │ existing artifact.create command
                               ▼
                      Artifact service → artifact.published
                               │ verified publication ID + manifest digest
                               ▼
                      incident report-link fact → Candystore
```

| Owner | Responsibility and proposed home |
|---|---|
| 33GOD platform | Incident authoring policy, thin workflow/client, report content model/renderer and cross-owner acceptance; propose `33god-platform/incidents/` and the hub's `subskills/incidents/` |
| Bloodbank | Canonical incident schemas/naming, compatible provenance contract and existing publishing transport; no incident state fold in the bus |
| Candystore | Durable history, rebuildable incident rows/timeline/search, complete pagination and coverage; not remediation execution |
| Artifact service | Existing storage, verification, receipts and publication facts; no incident lifecycle or incident-specific renderer |
| Skillex | Distribution and capability discovery, with source ownership preserved |
| Monitoring / Dev Journal | Optional existing observation sources and recurrence evidence; no second incident store |
| Hindsight | Optional derived memory for discovery; never authoritative incident status |

This is a cross-repo feature candidate, initially coordinated by the existing platform. Do not create a feature repository solely because integrations exist. Assess promotion under I-9 if the distributed capability becomes difficult to maintain. Artifact-system repository consolidation is a separate structural decision; do not implement another storage writer or registry.

## 4. Incident contract proposal

All names below are **proposed**, not installed commands or accepted schemas. Prefer the existing `system` domain and a new `incident` entity, subject to Bloodbank owner acceptance:

| Proposed CloudEvents type | Meaning |
|---|---|
| `bloodbank.system.incident.opened` | Incident identity, initial occurrence and original report recorded |
| `bloodbank.system.incident.recorded` | Investigation, finding, action/result, check, occurrence, relation or status-neutral note added; payload discriminates the entry kind |
| `bloodbank.system.incident.resolved` | Corrective action applied; concise resolution and supporting action reference |
| `bloodbank.system.incident.reopened` | Recurrence or contrary evidence makes the problem active again |
| `bloodbank.system.incident.corrected` | An earlier statement/link is superseded with a reason; original retained |
| `bloodbank.system.incident.report_linked` | Exact verified report publication revision associated with the incident |

Subjects follow `bloodbank.evt.system.incident.<action>`. Incident facts extend the existing CloudEvents base, use `ordering_key=incident:<uuid>` and carry a stable `incident_id` distinct from event/session/turn IDs. Short display labels are presentation only; UUID remains the canonical identity. Preserve original correlation IDs; do not rewrite historical conversation events into the incident correlation.

### Core fields

- Incident UUID, title, severity, project and affected host/components; symptom tags and optional diagnostic signature.
- Source/occurred time and recorded time, actor and author attribution (including relay/automation where known).
- Occurrence ID/time and optional boot ID; source observation ID/fingerprint for Dev Journal imports.
- Entry kind and bounded text, separating **reported symptom**, **observed finding**, **hypothesis**, **action attempted**, **action applied/failed**, **check passed/failed/not run**, and **unknown**.
- Explicit references with relation kind: `reported_by`, `derived_from`, `supports`, `contradicts`, `caused_by`, `supersedes`, `related_to`, `publication_of`. Immediate actual cause belongs in `causationid`; multiple evidence parents live in typed data references.
- Prompt source event, native session/thread/turn and optional I-19 ticket/root references where observed; missing IDs remain null with a reason, never guessed from timestamps.
- Publication references: published event ID, artifact ID, file manifest/digests, report revision and evidence watermark; allowed URL only for the authorized audience.

Initial recommended envelope budget: at most 64 KiB serialized, bounded counts, up to 8 KiB scrubbed prompt excerpt and 32 KiB evidence excerpt per entry, explicit truncation markers. Owners must validate these limits against current transport and renderer constraints. Excerpts are search/display aids, not the sole preserved source: retain the **full available initiating prompt and material raw findings** in incident-protected evidence, inline when suitable or through the existing private artifact path with a digest and source locator. Apply scrubbing and authorization; record any redaction, missing capture, truncation or unavailable original bytes explicitly. Preserve the stored representation's digest without claiming it equals original wire bytes. No hidden model reasoning is captured; “investigation” means recorded tool observations and explicit findings. Retaining every routine tool log is unnecessary.

### Lifecycle, retries and ordering

Current lifecycle values are `open`, `investigating`, `resolved`, `reopened`. An investigation-start entry moves open/reopened to investigating; material findings and reports never reopen resolved incidents by themselves. Resolution requires an applied-action reference or an explicit correction recording why a previously reported problem was not real. No confidence badge blocks resolution.

One logical fact has one stable event ID across retries. Reuse owner publishing/spooling primitives rather than copying transport code; a transport ack is not durable projection. Candystore de-duplicates identical IDs and flags same-ID/different-content conflicts instead of silently accepting conflicting content. State transitions carry an explicit predecessor transition/event revision. Replay uses those links, not arrival order alone. Late findings do not regress state; missing predecessors and concurrent competing transitions are visible reconciliation conflicts, not fabricated certainty. This is incident concurrency handling, not a human verification queue.

Corrections append new facts. Do not update/delete the historical resolved event after a recurrence. Reopen the same incident with a new occurrence for a supported recurrence; use a separate related incident for a distinct problem. Fingerprints return matching candidates; generic symptoms such as “slow” must not silently merge unrelated failures. Existing Dev Journal observed/open status is evidence, not a closure override by itself.

## 5. Query and provenance experience

**Proposed** CLI surface, owned by Candystore for reads and platform workflow for authoring:

```text
candystore incidents list --project infra --status resolved
candystore incidents search "watchdog" --host big-chungus
candystore incidents show <incident-id> --json
candystore incidents trace <incident-id>
```

List returns one current-state row per incident, with occurrence count and report availability:

```text
<id> | RESOLVED | big-chungus | recurring watchdog resets | ASM4242 runtime PM disabled | 2026-12-28
```

Show returns the complete paginated timeline, source/evidence links and gaps, not the 60/120-event session-handoff sample. Search filters include project, component, host, date range, symptom, signature, status and previous action text. Similarity/semantic lookup can be added later; indexed lexical/faceted search is sufficient for v1. Trace traverses explicit provenance with cycle/size bounds and reports archived/missing/redacted/truncated sources distinctly.

The one-line row is a **projection**, not the only event. Compressing an investigation into one mutable row would discard the audit history being requested.

## 6. Report standard and durable evidence

Canonical structured incident data renders both Markdown and a self-contained, phone-readable HTML report. Template sections:

1. Incident ID, title, **current status**, last update and snapshot revision.
2. Original report: exact bounded quote, source event/turn/session, reported time and attribution.
3. Impact and occurrences.
4. Investigation timeline and factual findings, with numbered source references.
5. Hypotheses and uncertainty, distinguished from observations.
6. Corrective actions, results, commits/configuration and optional rollback reference.
7. Resolution: operational basis, checks actually run, known limitations; no required human-verification checklist.
8. Recurrences/corrections and links to previous resolutions/reports.
9. Provenance appendix and missing-source/retention coverage.

Publish version-specific names so future updates do not overwrite cited report bytes. Before rendering, freeze an input manifest: incident ID, schema/template versions, ordered included event IDs and digests of their stored representations, exact evidence-object references/digests, selected state-transition head and coverage gaps. Its digest is the immutable report revision; that concrete manifest, not a clock cutoff alone, defines the evidence watermark. Order causal predecessors before successors with a documented stable tie-break for unrelated entries; presentation order does not invent causation. Late arrivals/corrections produce a new manifest/revision and never alter an old snapshot. Preserve the manifest with the report bundle. After terminal verified artifact publication, append `report_linked` with its published-event ID and manifest. The report need not contain its own future publication event: reverse lookup by incident/revision completes that edge without circular republishing. A publication-link event must not trigger another report forever.

Source incident facts remain authoritative if rendering/publishing fails. A pending receipt means report pending, not an unresolved incident. Preserve the create-command identity for safe retry and attach the actual terminal publication, never a guessed URL. Retention explicitly protects low-frequency incident facts, full available prompt/evidence source snapshots, input manifests and referenced report revisions for the incident's retained lifetime, rather than the telemetry/archive expiry window; test that telemetry pruning cannot cascade into them. For archival evidence, expose availability/restore behavior instead of treating a missing online row as “never happened.”

Choose audience before rendering. Public/unlisted reports must contain sanitized evidence and opaque provenance IDs, not raw secrets, bearer links or private transcript contents. Private source retrieval requires the authorized query surface; the public report can show copyable IDs without promising anonymous access. HTML-escape raw findings and treat logs/prompts as data, not executable markup or instructions.

Append-only is the normal history policy, not permission to retain leaked secrets forever. If sensitive content is discovered after ingestion/publication, use the existing authorized owner-controlled redaction/removal paths: artifact-service handles affected evidence/report objects and caches; Candystore's owner handles event payloads, indexes and retained archive copies. No new general-purpose erasure service is needed. Record a safe correction/tombstone identifying affected IDs, authorization, reason and scope without reproducing removed content; replace reports with a sanitized revision and explicitly mark old digests unavailable due to redaction. Preserve non-sensitive provenance. Do not silently rewrite a snapshot, expose the old bytes through an archive, or perform reserved data deletion without authority.

## 7. Agent workflow and distribution

Add the incident workflow to the repo-owned platform hub. Teach it to:

1. Recognize a substantive reported operational problem; search prior incidents **before** repeating the investigation.
2. Open a new incident or append an occurrence/reopen an existing match using explicit source provenance.
3. Record material findings/actions/checks at checkpoints; not one incident event per tool call.
4. When the corrective action is applied, emit resolved by default and publish/link the readable report.
5. On recurrence, retrieve the previous action/evidence and reopen without erasing the earlier closeout.
6. Report both persistence and publication truthfully; don't rely on a Hindsight retain as the incident receipt.

Skillex distributes that route and relevant resources across harnesses. Platform hub owns lifecycle instructions, Bloodbank hub owns wire conventions, Candystore context skill routes incident retrieval, and artifacts skill points to the incident template/owner rather than owning status. Reconcile dirty vendored hub copies rather than overwriting them. Test the same workflow through at least OpenCode and Hermes; no fresh parallel event hooks or global instruction-file duplication.

## 8. Dependency-ordered delivery slices

| Slice | Owners and deliverable | Acceptance / dependency |
|---|---|---|
| 1. Contract and owner agreement | Platform + Bloodbank + Candystore; settle proposed naming, fields, transition/replay and retention semantics | Valid schema examples for reboot and recurrence; preserve existing reporting observation contract. No feature repo or artifact extraction required |
| 2. Durable write/read spine | Platform thin authoring workflow + Bloodbank schemas/publisher + Candystore migration/projection/query/CLI | Real opened → recorded applied-action → resolved facts durably read back; one searchable row. Retry, out-of-order and correction tests |
| 3. Report snapshot | Platform renderer/template + existing artifact service + report-link projection | Verified HTML/MD snapshot, exact publication digest, complete provenance path; pending/retry does not duplicate or change lifecycle |
| 4. First historical case | Infra evidence imported through the same workflow | Reboot case resolved by default, exact original prompt link, current mitigation commit and truthful unknowns. Mark import time vs historic occurrence times |
| 5. Skill adoption | Platform, Bloodbank, Skillex and Candystore context routing | Both unlike harnesses can discover/search/record/resolve/reopen; source and effective catalog verified, unrelated skills preserved |
| 6. Existing-source integration | Dev Journal/monitoring owners | Existing incident observations link idempotently, repeated daily alerts do not reopen merely because they were replayed |

Report-template work and read-only query fixtures can proceed after the candidate contract is written; live writes and projection activation wait for schema/owner acceptance. Broader I-19/I-20 delivery, a Holocene dashboard, artifact repository consolidation, semantic search, remediation automation, new schedules and fleet-wide historical backfills are **not v1 prerequisites**. Referenced shared-identity gaps remain explicit rather than universally blocking incident recording.

Implementation owner requests and tickets are a next step, not dispatched by this planning document. Component owners plan their own internal stories. Add the eventual shared-contract changelog/backfill entries when those contracts actually change, not as if this draft were already deployed.

## 9. First record: reboot seed

This is a **proposed import**, not an emitted incident event or minted incident ID:

- Problem statement: “Every day, I come back to a rebooted machine.”
- Source event: `129afa2f-7800-5e21-a815-127a4f5b65e2`, `bloodbank.conversation.turn.started`, `2026-12-28T16:53:44.089Z`.
- Native thread/session: `ses_d426d8963ffegDu96BdaYJSjtX`; turn: `msg_2bd92769d00176g37BtX0MKQKh`.
- Original source correlation: `591122b0-fa62-5d11-8c2a-a3c0a6bdfb40`; preserve separately from any incident correlation.
- Occurrence: new boot 2026-12-27 22:56:43 EST; previous journal ends 22:55; firmware reports hardware watchdog expiration.
- Findings: ASM4242 bridge at 12:00.0 failed D3cold → D0 at 22:48:08; runtime-PM workers blocked; memory exhaustion not supported by sar. Six retained resets show watchdog expiry; ASM4242 causation for all resets remains unproven.
- Applied action: disable runtime suspend for ASM4242 PCI vendor/device family; seven functions read back on/active/D0; persistent udev rule installed. No reboot/workspace restart/watchdog disablement.
- Resolution: **resolved, corrective action applied**, per operator policy. Checks: udev rule validation, three scope tests, independent review and live readback. Long-term stability and reboot persistence not demonstrated at closure.
- Change: infra `c98d0e8a26fb590143f3cb53f5d61899ea0bc90c`; evidence/rollback in `recovery/README.md`; legacy implementation spec at `_bmad-output/implementation-artifacts/spec-asm4242-runtime-pm.md` preserves the then-current uncertainty wording, superseded for incident workflow by this operator policy.
- Existing supplementary memory: Hindsight document `cli_put_20261228_120023`; useful discovery source, not the incident authority.

## 10. End-to-end completion checks

- The original vague prompt leads to one incident row and traceable evidence, not merely a session summary.
- Applying a fix closes it automatically; no operator checklist or accumulating unverified queue.
- A subsequent supported recurrence reopens it and preserves the old resolution plus the new occurrence.
- Replaying or retrying facts creates neither duplicate incidents nor duplicate timeline entries; conflicts remain visible.
- A report links to its precise investigation snapshot and initiating prompt, even if raw telemetry later leaves online storage.
- Report publication failure/pending status does not discard the incident or falsely claim a verified artifact.
- Private/redacted/missing provenance remains navigable as IDs and explicit gaps, never invented full coverage.
- A second harness uses the same contracts; no copied storage writer, identity reader, state fold or scheduler.

Acceptance of this plan authorizes implementation planning; it does not retroactively declare new services, schemas, owner agreements or incident events delivered.
