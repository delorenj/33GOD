---
title: '33GOD-187 blocker-aware triage'
type: 'bugfix'
created: '2026-12-15'
status: 'review-complete'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Across Krebs scopes, triage can choose an older blocked ticket before dispatchable work and ignores Todo rank; status must show the same queue.

**Approach:** Prefer tickets without open blockers, then sort order, priority and oldest update. Preserve blocked candidates, existing dispatch/turn guards and review order. Reuse a per-run relation snapshot and bounded reads; retain uncertainty rather than treating unreadable data as no blockers.

</frozen-after-approval>

## Implementation Notes

- One neighboring level: every Krebs board and scope. Existing relation provider remains authoritative. Independent review completed; delivery is authorized.
- Relation classification requires inspecting every eligible candidate for exact global ordering; budget exhaustion is explicitly unknown rather than clear.
- Review corrections: ranking has separate numeric relation and external issue budgets; wake and dispatch retain fresh reads. Status consumes skipped/capped decisions, ranked liveness and sized-executor epic eligibility. Independent review passed with documented limits for candidate `ddbffa1bb0eedb6903c4c081c7c06456109ec478`.
- Re-review: classify currently quiet-window-eligible tickets only; allocate the capped relation window round-robin across scopes, rotating stable queues by ten-minute epoch. Future quiet-window status is unknown. Propagate triage and review skips into status and project a live skip only if its future busy-until is known. External issue-read exhaustion can still leave state unknown; this is not an unbounded-read guarantee.
