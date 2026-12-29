---
title: 'Source-linked incident records: first usable end-to-end slice'
type: 'feature'
created: '2026-12-28'
status: 'done'
baseline_commit: '33dae5bad2322a1403591cc565ac30365a088807'
route: 'dispatch'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

Implement the approved incident-record plan as one usable path for operational incidents across 33GOD, beginning with the reboot investigation. An agent records the initiating prompt, material investigation/actions, resolution and report; Candystore exposes one searchable current-state row with the immutable history. Resolve by default once a corrective action is applied. Reopen on supported recurrence; no human verification queue.

## Boundaries & Constraints

**Always:** reuse Bloodbank schemas/publisher, Candystore ingestion/history, artifact-service publication and source-owned skill routing. Preserve original prompt event IDs, native turn/session identity, source times and correction history. Keep lifecycle disposition separate from actual checks and uncertainty. Work in isolated worktrees and land component-first. Keep source material out of public report bundles unless explicitly sanitized.

**Never:** change existing reporting.incident.observed semantics, add another storage writer, create a new scheduler, restart Workspace, erase unrelated work, represent source implementation as live deployment, or claim unrun tests passed. Broader alert integration, dashboards and fleet backfill are outside this slice.

## I/O & Edge-Case Matrix

| Scenario | Expected behavior |
|---|---|
| Original problem + applied fix | One incident with exact prompt provenance and resolved state |
| Recurrence | New occurrence/reopened fact; original resolution retained |
| Retry | Stable event IDs and bytes; no duplicate facts |
| Late/missing predecessor or competing transitions | Rebuild deterministic projection; expose conflicts, do not silently invent order |
| Same ID, changed content | Visible conflict rather than silent overwrite |
| Artifact pending/failure | Incident remains persisted/resolved; no verified report claim; retry same request |
| Missing/redacted source | Preserve explicit gap, never reconstruct missing content |

</frozen-after-approval>

## Code Map

- Bloodbank `schemas/bloodbank/system/incident.*.json`, `_common/incident.v1.json`, `services/agent-hooks/core/validate.py`, `docs/event-naming.md`: schema-first contract. `incident`, `system`, opened/recorded/resolved already legal; reopened/corrected/report_linked need registration.
- Bloodbank `bin/bb-emit`: existing explicit event ID, schema validation and PubAck. Reuse transport, add exact-envelope replay only if required for byte-stable retries rather than implementing NATS in platform.
- Candystore `db.py:insert_event`: event insert transaction and ID dedup; extend only incident handling with exact-content conflict detection. `ingest.py` subscribes to all facts already.
- Candystore `main.py`, `cli.py`, migrations and new `incidents.py`: incident read model/query/CLI; existing stdlib HTTP/psycopg2 patterns. No changes to `/events` feed semantics.
- Platform `33god-platform/incidents/`: thin authoring CLI, local durable request spool, HTML/Markdown report rendering with frozen input manifest; call owner publisher and artifact client.
- Platform `skills/33god-hub/`: source-owned incident subskill and route. Skillex distribution must preserve dirty vendored copies.
- Source case `infra/recovery/README.md`, commit `c98d0e8a26fb590143f3cb53f5d61899ea0bc90c`; original prompt event `129afa2f-7800-5e21-a815-127a4f5b65e2` verified in Candystore.

## Tasks & Acceptance

**Execution:**
- [x] Bloodbank: six incident fact schemas and validation/docs/tests; stable-envelope publishing/replay reuse.
- [x] Candystore: transactional incident fact projection, list/search/show/trace API and CLI; retention protection; duplicate/conflict/replay tests.
- [x] Platform: authoring workflow and spool, report templates/input manifests, publication receipt linking, source-owned subskill and README/tests.
- [x] Integration: focused independent review, component merges/pushes, live deployment/readback, seed reboot import, verified HTML/MD report, hub availability, platform changelog/pointers.

**Acceptance Criteria:**
- Given the verified reboot prompt, when the case is imported, then show/trace returns its actual source ID and complete preserved prompt/findings rather than a sampled session summary.
- Given an applied-action entry, when resolved is recorded, then the current row says resolved without waiting on the operator; evidence accurately lists actual checks and unknowns.
- Given a resolved case, when a supported recurrence is recorded, then the state reopens and previous resolved facts remain.
- Given retries and late arrivals, when ingestion/replay occurs, then IDs dedupe, conflicts/missing lineage remain visible, and a replay yields the same state.
- Given a report, when published, then its immutable input manifest and exact artifact publication event/digests identify the revision; pending reports never masquerade as verified publication.
- Given unrelated dirty files, when landing, then only owned task paths/gitlinks are committed and pushed.

## Implementation Notes

Implementation working directories are the existing clean owned worktrees: platform `/home/delorenj/code/33GOD/.worktrees/feat-incident-records` (baseline above), Bloodbank `/home/delorenj/code/33GOD/bloodbank/.worktrees/feat-incident-contract` at `31e747782efe32d81c45c056f39e8a0ce8c8c4a6`, Candystore `/home/delorenj/code/33GOD/candystore/.worktrees/feat-incident-records` at `45d49f0b7ae7d66936f00296f78ee89517b06cbd`. Shared main checkouts are dirty; preserve all unrelated work. Implementation worker owns these three worktrees and task source changes; do not delegate to additional agents. Commit component source locally for review, with remote landing/deployment/integration performed by parent session after return. No unrelated observations/outcomes implementation work: another session landed the distinct outcomes workflow and hub route; rebase before landing and preserve its route. No DeLoDocs notes are needed. Filesystem source reads and API queries are available for prompt/raw findings, but never copy hidden model reasoning or unrelated credentials. Read repo AGENTS before changes. Use existing artifact command path, not storage writes.

Contract coordination is in this spec and a shared data contract written before parallel implementation. Owner components keep internal implementation. Proposed event payload core: incident_id, project_id, occurred_at, summary, body, source_refs; opened additionally title/severity/hosts/components/symptoms/source_prompt; recorded additionally entry_kind/result; resolved action_event_id and previous_state_event_id; reopened previous_state_event_id and occurrence_id; corrected supersedes_event_id; report_linked publication_event_id/artifact_id/revision/manifest_sha256/entry_url. Only state-changing events carry predecessor links. Investigation-start is an explicit recorded entry kind. Field bounds and complete schemas settle in Bloodbank before live publication.

- Bloodbank contract landed remote/local main through `5d1fe10` (full canonical revision in Git). Six fact schemas, exact-byte replay/dry-run and source integrity checks implemented; independent review found UTF16/32 acceptance, opaque-locator grammar and digest validation gaps, all patched with regression tests. Twelve focused tests plus 63 subtests passed; 256 schema validation and244naming checks passed. Combined historical smoke attempt failed an unrelated artifact-sidecar interpreter test; not reported passed.
- Private source archive: DeLoDocs commit `f5d22a659739ac045c75b70bf68d1d33f6964634`, `Notes/Incident Records/2026-12-28-reboot-and-pushback-source-snapshots.json`, 14 exact available prompt/tool fields, 80628bytes, SHA256 `15e65270ab09c6c615dc358c51727f2287587702eab704639d654d43c450afac`. Preserved all source field hashes; no hidden reasoning. Source capture is a structured stored-field representation, not original wire bytes.
- Original implementation worker completed only schemas and pure fold; continued in focused units for Candystore persistence/API/CLI and platform authoring/report clients. Companion Operator Pushback explicitly authorized separately; distinct existing repo-decision semantics, no incident misclassification or lifetime-score claims. Outcomes implementation from other session preserved.
- Parent reconciled stale Bloodbank main without losing foreign local planning file: byte-identical copy held in approved scratch, fast-forwarded, restored as local modification. Main now has schema/publisher support; no host/workspace restart.

- Candystore source landed and app activated from platform compose (app-only recreate; DB and sidecar untouched). Focused39tests passed against disposable PostgreSQL after content-collision/episode fixes, then32unit/API/retention tests passed including one-line ledger. Rerun kept actual incident9facts, resolved, no conflicts; trace21refs includes original prompt exactID available.
- Real imported incident `edab8f53-9a12-59b4-bf38-8d69b336fb52`; resolution event `7a4d1b4a-4ece-5d0a-b251-4dbd1b465402`; report publication `b82aedf9-3063-5248-8355-31e0dc85292f`, report-link `799f8501-721e-53a7-ae8a-713121a3feb3`; report input SHA256 `07852b092e178b621df578e036d73990eeece5925da7dae004f7d9954e679807`. Terminal publication and all3servedfiles verified. BrowserDOM readback confirmed headings/content; only favicon403 observed in console. No visual pixel review or physicalmobile test claimed.
- Companion imported separately: case `467c54a6-937b-4576-a3b4-b3e113a4125d`, assessment event `7a843e9b-0272-450d-a3ea-349187c8edd2`; report publication `9868a37a-5f57-55ff-85a8-210c5ee1ba6a`, link `e79ce68e-666c-56a4-8126-c046c36fbfaa`, source input digest `5858c7ac819aa96e7e7f46d65a944daf03aa102b49bc6bfc783cad358276dfd9`. Retry returned already_recorded, no score fabricated.
- Platform11incident and11pushback tests passed; rendering detector returned no findings. Platform registry validation blocked by pre-existing git-hooks component repo path `/home/delorenj/code/.config/git/hooks`, unchanged by this task. Advisor unavailable; independent reviews performed instead, no advisor completion claim. Full unlike-harness live session dogfood not run; CLI is harness-neutral and actual OpenCode sources exercised, no claim Hermes live session tested.

- Delivery pointers: Bloodbank `5d1fe1080485fab85b01464290ef718a107f84f7`; Candystore `d770690ab203bfb607ec69bb00f2fb7da38e2236`; Skillex catalog `417c8eda09439af35ca358506bc3021d9afe385a`, parent `6f615e95bba9413319a1938b0b7e871f396aff2b`. Updated active global hub source bytes verified and repeated vendor preview reports unchanged. Cadence/owner hooks require no new schedules. Catalog vendoring also carried already-committed command-authoring route from another session, preserved rather than overwritten.
- Completion means first incident write/read/report and companion capture/report are live; deferred broader integrations are not implied. No automatic Pushback classifier or lifetime-score denominator collection was built. The next agent uses source hub routes and owner CLI, with explicit invocation rather than invisible capture.

## Review Triage Log

- High, patched: UTF16/32 replay accepted bytes that Candystore could not decode; strictUTF8 parsing regression passes.
- Medium, patched: private locators could contain bearerURLs/paths; canonical opaque locator validation and tests added.
- Medium, patched: source text digest shape accepted false provenance; canonical UTF8sha match required.
- High, patched: reopened could reuse priorfix; new action must follow/refer currentreopening, oldaction refused in fold/client.
- Medium, patched: terminal receipt reconciliation left pendingcache; cache now persisted after verification.
- Medium, patched: flattened sourcerefs lost owningfact; manifest/report now include owner_event_id.
- Medium, patched: pushback reportlink depended latesttemplate; frozen renderer version dispatch preserves priorrevision.
- Medium, patched: conflict-only incidents invisible and generic collisions silentlydropped; exposeIDs/content and record bothcollision directions.
- Low, patched: UUIDcase broke lineage; normalize identities for lookup while preserving rawenvelopes.

## Verification

Focused schema and lifecycle tests; Candystore unit/API/CLI and isolated Postgres migration/ingest tests; platform rendering/escaping/retry/receipt tests. Deploy only changed owner services, prove exact incident events in Candystore and report bytes through verified artifact receipts. Record limitations rather than inventing harness proof or forcing extra operator checks.
