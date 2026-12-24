# 33GOD-204 partial checkpoint — not ready for acceptance

Base commit: `2ddd29e8a84d253051d6052cf44cf04797ee2f3e` (obtained from `git rev-parse HEAD` before edits; matched local `origin/main`). Branch: `33GOD-204-lineage-projection`. This report and the accompanying change are a partial candidate, not a completed projection.

## Ownership and outcome

Owned paths in this checkpoint: `krebs/lineage/read.mjs`, `krebs/test/authority/snapshot-integrity.test.mjs`, and this directory's `spec.md` and `report.md`. No board, contract, peer, production Redis, or production authority write was made. No push, merge or deployment.

Snapshot now refuses missing/ambiguous edges, missing or malformed roots, missing parents, cycles, absent root versions, unknown requested tickets/roots and syntactically malformed JSON evidence rather than silently emitting incomplete structure. It validates the whole workspace cut before selecting roots. Historical and current reads stay synchronous. This change itself still needs independent review; notably it does not prove that every cut's affected-root vector is complete.

## Acceptance mapping

1. Pinned/latest SQLite behavior existed and V11, V02 and V26 passed in the authority suite. New malformed/orphan regressions passed. Branch selection still returns the root as existing r3 snapshot specifies. Redis reads are **not implemented**.
2. Structural corruption tests cover absent edge/parent, cycles, root mismatch, absent requested identity and invalid JSON. Full cut/root-vector validation and projector concurrency are **not implemented**.
3. Redis projection is **not implemented**; overlay exclusion is therefore not established.
4. Projection invalidation of create/tombstone/reparent/root changes and identity aliases is **not implemented**. Existing authority alias revisions are exercised in `lineage.test.mjs`.
5. Redis loss/rebuild and `krebs authority project --rebuild` are **not implemented**.
6. Existing authority suite tests isolated initialization and enrollment using `makeAuthority` but no new production-shaped UUID/Flume init regression was added. Production was not initialized.
7. No Redis benchmark or Pilot composition seam was implemented or measured. No p95 or zero-Plane benchmark claim is made; tests for this partial change never invoke Plane. Pilot source was not yet analyzed sufficiently to claim composition compatibility.
8. Existing authority pinned/latest, mutation concurrency, restore and alias tests passed; Redis-specific tests remain absent.

## Actual checks

Run in the assigned worktree's `krebs/` with `TMPDIR=/home/delorenj/.hermes/profiles/33god-pm/cache/scratch` (inherited).

- `node --no-warnings --test test/authority/snapshot-integrity.test.mjs test/authority/lineage.test.mjs`: exit 0; 18 passed, 0 failed, 0 cancelled.
- `node --no-warnings --test test/authority/*.test.mjs`: exit 0; 54 passed, 0 failed, 0 cancelled.
- `KREBS_PILOT_DIR=/home/delorenj/code/33GOD/pilot npm test`: exit 1; 179 tests, 140 passed, 39 failed, 0 cancelled. Many failures report absent worktree Bloodbank `dist/fleet.js`; `watch` also reports missing `yaml`; several delivery tests have separate assertion failures and were not diagnosed. Full output was saved by the runtime at `/home/delorenj/.hermes/profiles/33god-pm/cache/terminal-output/out-1798132442-4902-a3f0.log`.
- `git diff --check`: exit 0 before final report.

## Next runnable step

Continue from this branch, not shared main: `cd /home/delorenj/code/33GOD/.worktrees/33GOD-204-lineage-projection/krebs && node --no-warnings --test test/authority/*.test.mjs`. Implement and test ordered, concurrency-fenced r3 Redis projection and CLI using a disposable Redis server bound to a randomized non-6379 port; verify complete root vectors and cut integrity before caching; add explicit initialization and 200-node benchmark tests; inspect the actual Pilot composition source read-only. Resolve missing Bloodbank test dependencies in an isolated fixture or documented configured path, then rerun the full gate and independently review the full candidate. Do not treat this checkpoint as an acceptance handoff.
