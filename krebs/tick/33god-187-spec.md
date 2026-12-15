---
title: '33GOD-187 blocker-aware triage'
type: 'bugfix'
created: '2026-12-15'
status: 'in-progress'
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

- One neighboring level: every Krebs board and scope. Existing relation provider remains authoritative. Independent review and landing belong to supervising PM.
- Relation classification requires inspecting every eligible candidate for exact global ordering; a fixed numeric cap cannot establish exact order for arbitrary input without deferring some candidates. Bound relation requests by unique candidates instead and report this distinction to the reviewer.
