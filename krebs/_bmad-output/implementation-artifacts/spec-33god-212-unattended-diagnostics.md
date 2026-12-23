---
title: '33GOD-212 unattended tick diagnostics'
type: 'bugfix'
created: '2026-12-22'
status: 'in-review'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

Enable diagnosis of GLOW and every Krebs board scope by retaining bounded, safe failure evidence in the existing tick journal from the actual unattended tick. Preserve tick, trigger, board, agent and the same Plane client's native identity when safely available; represent unavailable observations as UNKNOWN. Do not infer the GLOW cause from another process. Keep dry-run and status read-only and all lifecycle decisions unchanged. No new collector, clock, service change, identity override, live or manual tick, Plane edit, or sibling edit. The parent arranges independent candidate review and later natural-run proof.

</frozen-after-approval>

## Implementation Notes

- `tick/run.mjs`: capture the actual failing board snapshot operation and structured status/code without changing snapshot semantics; write a separate bounded, allowlisted receipt for each failed scope with the existing tick id and trigger. Never persist arbitrary error text or HTTP bodies in the new receipt.
- `tick/diagnostics.mjs`: extract only supported public Plane.me identity fields; probe after lifecycle actions with a bound and no changes to the client. Pilot's agent-key 403 fallback can change keys even on GET, so do not call it when such fallback remains possible; mark UNKNOWN. If a fallback happened after the scope failure, identity is also UNKNOWN for that failure. Identity lookup is diagnostic only and cannot affect the report or dispatch.
- `tick/test/diagnostics.test.mjs`: fake tests for exact scope association, aggregate failure, hostile inputs, identity failure/timeout/fallback, and read-only behavior. Existing guard and dispatch tests remain required.
- The prior natural GLOW error and runner identity remain unknown until the reviewed candidate is delivered and naturally executed. The observation is best-effort; it is not a recovery or an authority decision.
