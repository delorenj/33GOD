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
- Independent review of `c85832af9ecf1457844896ccedc3cce045e54ec1` identified false attribution during concurrent fallback and an un-aborted HTTP request after the diagnostic timeout. The supported Pilot `me()` has no bounded, cancellable, no-fallback options. This slice therefore makes **no identity request** and records UNKNOWN with reason `bounded_same_client_interface_unavailable` for every failed scope. A Pilot-owned supported interface remains a prerequisite for the ticket's native-identity criterion.
- `tick/test/diagnostics.test.mjs`: isolated fake tests cover exact scope association, aggregate failure, hostile inputs, concurrent fallback, absence of an identity request/socket, and read-only behavior. Existing guard and dispatch tests remain required.
- The prior natural GLOW error and runner identity remain unknown. Future natural execution may retain the scope error, not the native identity; this slice is not recovery, full-ticket acceptance, or an authority decision.

## PX-61 continuation

The supported Pilot instance observes the original first failing snapshot error immediately, with a 2000 ms provider-owned deadline. The receipt separately carries observation-time actor and the provider's proven or UNKNOWN failed-request attribution. Missing, failed or malformed interfaces are UNKNOWN; no extra keys or provider messages enter the receipt. Shared-board scopes reuse their snapshot observation; ranking prepass and read-only planning do not make diagnostic requests. This candidate does not establish the actor or cause of the prior GLOW failure, change lifecycle gates, or prove natural pickup.
