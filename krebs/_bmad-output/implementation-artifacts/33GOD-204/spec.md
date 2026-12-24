---
title: '33GOD-204 versioned lineage projection'
type: 'feature'
created: '2026-12-24'
status: 'in-progress'
route: 'dispatch'
review_loop_iteration: 0
baseline_commit: '2ddd29e8a84d253051d6052cf44cf04797ee2f3e'
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Structural lineage consumers need cheap, reproducible reads without mistaking an incomplete or stale projection for the authority's complete head.

**Approach:** Implement the r3 Redis projection and retain synchronous snapshot compatibility for any eligible workspace tree, using SQLite as authority and fresh peer overlays separately.

## Boundaries & Constraints

**Always:** Preserve incarnation/revision and the complete affected-root cut, aliases, evidence and tombstones; reject malformed/orphan results as pending or unknown. Rebuild from retained SQLite cuts; test using disposable stores and Redis on a random nonproduction port. Inspect all staged changes before exact-path commits.

**Never:** Access production Redis, initialize production, replay provider calls, change contract or peer implementations, publish, push or modify board state. Do not cache content, state, estimates or spend. Do not report composed latency as measured without an actual Pilot measurement.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|---------------|----------------------------|----------------|
| Current and pinned | Current tree and earlier cut | Return exact requested complete revision and its structural evidence | Never substitute current for pinned |
| Missing or malformed | Missing edge, parent, root, requested ticket, corrupt JSON, cycle or mismatched root | Stop with pending or unknown | Never silently omit nodes |
| Cross-root move | Atomic cut affects two roots | Both root versions and members correspond to the same cut | Never expose a mixed complete cut |
| Cache loss and concurrency | Empty Redis or stale/competing projector | Authority remains readable; idempotent rebuild from SQLite | Do not mark stale data latest |
| Alias and overlays | Alias changes or peer-only content changes | Alias change refreshes affected identities; peer overlays do not change structure | Do not store peer content |

</frozen-after-approval>

## Code Map

- `krebs/lineage/read.mjs` -- existing synchronous SQLite snapshot transaction and historical cuts; validate completeness before returning.
- `krebs/lineage/index.mjs` -- callable Node verbs and host/incarnation guard; preserve existing API.
- `krebs/lineage/mutate.mjs` -- cut, history and root vectors written atomically; aliases advance both relevant roots.
- `krebs/lineage/store.mjs` -- SQLite store, incarnation/restore and enrollment metadata; retain authority.
- `krebs/lineage/cli.mjs` and `krebs/krebs.usage.kdl` -- CLI parsing and help.
- `krebs/test/authority/` -- disposable database tests and r3 vectors; add isolated Redis tests.
- `krebs/_bmad-output/planning-artifacts/i19-lineage-binding/authority-contract.md` §§1–4, 9 -- accepted interface and required semantics.

## Tasks & Acceptance

**Execution:**
- [ ] `krebs/lineage/read.mjs` -- validate structure and preserve complete cut semantics.
- [ ] `krebs/lineage/` -- implement Redis projection, ordered rebuild and compatible reads.
- [ ] `krebs/lineage/cli.mjs`, `krebs/krebs.usage.kdl` -- expose project rebuild and status.
- [ ] `krebs/test/authority/` -- exercise matrix, concurrency, initialization, rebuild and latency with disposable Redis.
- [ ] `krebs/_bmad-output/implementation-artifacts/33GOD-204/` -- durable actual evidence and Pilot composition seam.

**Acceptance Criteria:**
- Given retained cuts, when reading pinned/latest, then all returned roots and member history correspond to one complete cut and unresolved structure stops explicitly.
- Given authority changes and Redis loss, when projecting or rebuilding, then aliases and every affected root reflect the authority without provider replay and stale data is not labeled latest.
- Given a 200-node warm tree, when measuring structural reads, then report measured samples and p95 and zero Plane calls; distinguish the Pilot composition seam from an end-to-end measurement.

## Implementation Notes

The user authorizes unattended advancement and assigns independent review to the parent; do not spawn reviewers or mutate the board. Project root is the assigned worktree, not the shared checkout. Parent supplied the existing rendered workflow and completed activation and step 1.

## Spec Change Log

## Review Triage Log

## Verification

- `node --no-warnings --test test/authority/*.test.mjs` from `krebs/` with TMPDIR set to the designated scratch directory.
- `npm test` from `krebs/` under the same isolation; report failures and cancellations separately.
- Benchmark actual warm structural reads and inspect actual Redis keys on a throwaway server bound to a randomized port only.
