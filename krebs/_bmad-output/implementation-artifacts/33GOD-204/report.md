# 33GOD-204 candidate evidence — independent review required

Worktree branch `33GOD-204-lineage-projection`; base `2ddd29e8a84d253051d6052cf44cf04797ee2f3e` (verified by `git rev-parse origin/main` and `git rev-parse HEAD^` before the candidate commit). Earlier checkpoint `d61641fac1b44a8f26fde69e75b9b26f1f013ffb`. Obtain the final candidate SHA directly with `git rev-parse HEAD`; a file cannot contain its own commit hash without changing it.

## Ownership and result

Candidate paths are confined to `krebs/lineage/**`, `krebs/test/authority/**`, `krebs/krebs.usage.kdl` and this component-local implementation artifact directory. No board writes, contract or peer implementation changes, production authority initialization, production Redis, deployment, push or merge. Tests use disposable SQLite and loopback Redis on an OS-selected non-6379 port; deletion is exact-key scoped, never a Redis-wide flush.

SQLite is authoritative. Configured Redis caches complete structural snapshots and per-root/node structures scoped by incarnation/workspace; Lua atomically publishes and fences older revisions. Latest validates cached head against SQLite; pinned reads and cache misses fall back to SQLite. Committed mutations attempt projection after commit without changing the mutation outcome if projection is unavailable. `krebs authority project --rebuild --json` rebuilds from retained SQLite, without provider replay. Snapshot return remains synchronous.

## Acceptance evidence and limitations

1. Pinned/latest and root/ticket selection: existing V02, V11, V26 and projection tests compare pinned and latest SQLite/Redis results. Selection follows existing r3 snapshot API semantics (ticket selects its root).
2. Cut validation checks contiguous cuts, complete history/alias-affected root vectors, root revisions and structural integrity; tests deliberately corrupt vectors, version increments and orphan/cycle/edge structure. Racing projector test fences an old publish after the newer one. Unknown/pending is not presented as complete.
3. Snapshot and node/root caches contain structural identity, aliases, edges, evidence, revisions and history; no provider content/state/estimate/spend. Test composes a fake provider batch separately and verifies its title is absent from the cached document.
4. Tests exercise create, reparent across roots, tombstone, claim/release and alias transfers. Alias transfer on create now advances the old owner's root as well as the new root; overlays have no authority mutation path. Projector currently rewrites the full workspace rather than incrementally projecting only affected roots.
5. Exact-key removal simulates Redis loss; cold latest read and idempotent rebuild recover from SQLite, without provider replay. Missing redis-cli and malformed cached payload fall back to SQLite; CLI rebuild was exercised on isolated stores.
6. An isolated test initializes `plane:<workspace_uuid>`, `operator_member_uuids`, and `agent_identities`, then commits using an enrolled identity. It uses test bindings, not actual Flume production bindings; parent owns production input verification and initialization.
7. The existing exported `snapshot` API is the Krebs-side synchronous composition seam. A fixture batches fake provider fields only after a complete snapshot, pins incarnation/revision, demonstrates the old cut after a subsequent change, and confirms overlay exclusion from Redis. This is **not** Pilot runtime integration or a real Plane/Pilot composition measurement. Pilot's planning contract (canonical checkout `c95dc29842b596f50f294687ece5beeab1bcf17f`, `pilot/_bmad-output/planning-artifacts/i19-provider-lineage/CONTRACT.md` §4) assigns batching and spend overlay to Pilot; no peer code was changed. End-to-end 200 ms remains unmeasured and owner-dependent.
8. Full test outcomes follow. Independent spec/code review and production initialization are still required. Redis calls spawn `redis-cli`, full-workspace rebuild scans its scoped namespace inside a Lua script and synchronous mutations attempt it; large workspace latency/blocking and operational limits were not benchmarked. Redis is optional, not an authority; digest checks accidental cache corruption, not hostile tampering.

## Verified runs

From this worktree's `krebs/`, designated scratch TMPDIR inherited:

- `node --no-warnings --test test/authority/*.test.mjs`: exit 0, 67 passed, 0 failed, 0 cancelled, 0 skipped.
- `KREBS_PILOT_DIR=/home/delorenj/code/33GOD/pilot KREBS_BLOODBANK_N8N_DIR=/home/delorenj/code/33GOD/bloodbank/integrations/n8n-nodes-bloodbank npm test`: exit 0, 409 passed, 0 failed, 0 cancelled, 0 skipped. Canonical read-only import checkout heads: Pilot `c95dc29842b596f50f294687ece5beeab1bcf17f`; Bloodbank `c27dc63daf572208df4dcc8cee007f0d76209351`. No gitlinks changed.
- Authority run's actual disposable Redis warm 200-node structural samples (milliseconds, 40 calls): `[6.935,6.304,6.748,5.872,7.201,6.367,5.725,9.327,6.087,5.471,7.152,6.252,6.384,6.321,6.248,5.934,5.55,6.183,5.942,6.066,5.598,6.467,5.948,5.842,6.196,6.111,6.645,6.465,5.648,5.596,5.483,6.181,5.559,5.733,5.429,5.879,6.396,5.894,5.423,5.757]`; nearest-rank p95 **7.152 ms**; instrumented global `fetch` calls **0**, Redis port 35669. This proves no `fetch` calls in the test, not a general network trace. Timing includes the synchronous redis-cli subprocess and SQLite head read, not Pilot overlays.
- `git diff --check`: exit 0 before the final report update. Earlier full suite failed with absent dependency paths (140 pass/39 fail); the explicit dependency paths above resolved the suite without changes to dependency checkouts.
