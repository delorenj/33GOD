# Operational incident records

For substantive operational failures, search existing incidents using Candystore before repeating an investigation. A matching supported recurrence belongs to the same incident; append a reopened fact with its predecessor and a new occurrence. Do not silently merge on a generic symptom or erase previous resolutions.

Use `33god-platform/incidents/incident.py` and its README for authoring, retry, resolution, reports and environment overrides. Bloodbank owns schemas and transport; Candystore owns complete history and state. Freeze stable event IDs, source prompt/session/turn identities and source times. Preserve full available source material in an authorized durable private source before telemetry expires; put only opaque references, explicit gaps, and sanitized material on the event bus. Never capture hidden reasoning.

Record investigation starts, material findings, hypotheses, actions, checks and unknowns as distinct facts. An applied action with `result=applied` supports `resolve <incident> --action-event-id <event>` by default; failed or merely proposed work does not. Closure is not proof of root cause or unrun checks. Append corrections and expose conflicts rather than rewriting history.

Build a snapshot report with `report <incident> --output DIR`; only publish deliberately sanitized content with `--publish`. A pending artifact receipt retains its command ID for reconciliation, not a verified URL or report-link fact. Report independently whether the event was acknowledged, projected, and whether the artifact was terminally verified. No new scheduler or separate storage writer belongs here.
