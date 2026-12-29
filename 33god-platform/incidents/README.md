# Incident records

Thin authoring and report client. Bloodbank validates and publishes; Candystore owns history and lifecycle; artifact-service owns publication. This client does not implement a broker, write a database or operate a scheduler.

```sh
CLI=33god-platform/incidents/incident.py
python3 "$CLI" record fact.json --dry-run
python3 "$CLI" record fact.json --apply
python3 "$CLI" replay                 # all frozen facts, or replay <event-id>
python3 "$CLI" resolve INCIDENT_UUID --action-event-id ACTION_UUID --apply
python3 "$CLI" report INCIDENT_UUID --output ./incident-report
python3 "$CLI" report INCIDENT_UUID --output ./incident-report --publish
```

Input is `{"action":"opened", "id":"<event-uuid>", "data":{...}}`; action is one of `opened`, `recorded`, `resolved`, `reopened`, `corrected`, `report_linked`. Supply a stable UUID for retryable authored facts and optionally `time` and `actor`; data follows Bloodbank's incident schema. An omitted UUID generates a fresh fact. Validate inputs first: `BLOODBANK_EMIT` can name a command or source-candidate path. The installed default is `~/code/33GOD/bloodbank/bin/bb-emit`; it must support `--replay-envelope PATH --strict --ack --check` and schema validation. The payload is public incident data: do not include hidden reasoning, raw private sources or secrets. Full source snapshots must already be retained privately; cite their opaque durable `private_ref` and digest in source references. Never assume a public report can fetch them.

`--apply` validates exact serialized bytes first, then atomically freezes them mode 0600 under `${INCIDENT_STATE_DIR:-${XDG_STATE_HOME:-~/.local/state}/33god/incidents}/events` before invoking Bloodbank with PubAck. The frozen file remains after success: retry with the same ID and content or `replay`. A changed fact with the same ID is rejected; omitted envelope time is recovered from the spool. A transport acknowledgement is not Candystore persistence. `resolve` checks that the referenced action belongs to the incident and has `result=applied`, and uses its current state head; it does not assert unrun checks or impose an operator gate. After reopening, the action must be new, not predate the reopening, and explicitly reference that reopening via `causationid` or a source reference with `relation` `derived_from` or `caused_by`.

Reports read all Candystore history pages (`CANDYSTORE_URL`, default `http://127.0.0.1:8683`) and refuse inconsistent pagination. The manifest contains canonical JSON digests of the stored event representations, sorted by explicit causal references then timestamp and event ID; these are not claims about original wire bytes. Report-link facts are excluded to avoid recursive revisions. It includes opaque source IDs, hashes of private refs, source gaps and projection conflicts, not private snapshots. Only the author's sanitized public body, source prompt text, and selected provenance are rendered; review that material for disclosure before `--publish`. HTML is escaped, Markdown text is escaped, and source URLs are limited to query-free HTTPS hosts in `INCIDENT_PUBLIC_HOSTS` (default `s3.delo.sh,github.com`).

The output directory is an explicit frozen snapshot: an identical rerun is safe, but changed bytes or extra files are refused. Use a new output directory for a new revision. It contains only `index.html`, `report.md`, and `manifest.json`. The existing artifacts client publishes a digest-specific name. A pending receipt is not verification and is retained with its command ID. Reconcile the original command through the artifact service; after obtaining its terminal JSON receipt, use `report ... --publish --receipt terminal.json`. A receipt must have the same pending command ID. A link is emitted only for published, duplicate or superseded receipts with a single publication event retrieved from Candystore, matching name, URL and file digests, and after all three published files read back byte-for-byte. A superseded receipt without that evidence or a missing event is not proof. A verified terminal receipt replaces the pending cached receipt. The publisher's acknowledgement alone does not prove the report-linked fact was ingested.

The API needs `GET /incidents/<uuid>?limit=100&offset=N` returning `{incident_id,state,state_event_id,conflicts,history:[envelopes],history_total,offset,has_more,project_id?}` with a complete stable ordered paginated history. `GET /events/<publication-event-id>/raw` must return the actual CloudEvent, with `data.artifact` including `artifact_id`, `name`, `entry_url`, and per-file `path`/`sha256`. A modified history is a new snapshot; input event hashes cover canonical JSON, not raw wire.

Run focused tests: `python3 -m unittest discover -s 33god-platform/incidents -v`.
