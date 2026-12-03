Daily Developer Report — 2026-11-30
Deterministic render — no narration (narrator could not start: [Errno 7] Argument list too long: '/home/delorenj/.local/bin/hermes'). Every status below was derived by the pipeline from files it read.

SUMMARY
-------
5 of 5 sections completed; report status partial. No narration this run (narrator could not start: [Errno 7] Argument list too long: '/home/delorenj/.local/bin/hermes').

Section detail follows below.

DEVELOPER ACTIVITY
------------------
**Status (authoritative): complete**

411647 events across 25 project(s) on 2026-11-30: 1008 session(s) started or ended, 85 decision(s), 12 committing session(s), 192 commit(s) across 10 of 10 configured repository(ies) read across all refs of each repository (154 on the checked-out branch, 39 only on other refs); peak 2026-11-30T15:00:00Z (29319 events).
Metrics: candystore_reachable=True, candystore_url=http://127.0.0.1:8683, commit_count=12, decision_count=85, event_count=411647, git_commit_count=192, git_commit_replays_collapsed=1, git_commits_off_head=39, git_commits_on_head=154, git_repos_failed=0, git_repos_logged=7, git_repos_missing=0, git_repos_no_commits=3, git_repos_with_off_head_commits=3, git_root_name_collisions=0, git_roots_active_in_events=5, git_roots_configured=10, git_roots_duplicated=0, git_roots_unread=0, git_roots_unusable=0, git_scope=all-refs, heatmap_read=True, peak_hour=2026-11-30T15:00:00Z, peak_hour_event_count=29319, project_count=25, projects_without_root=20, session_count=1008
Caveats:
  projects truncated: showing 20 of 26
  decisions truncated: showing 30 of 85
  operational events truncated: showing 20 of 77
  git scope is 'all-refs': every ref of each configured repository was read for 2026-11-30 -- branches, tags and fetched remote-tracking refs, excluding refs/stash, refs/notes/* -- not only the checked-out branch; work that exists only in a clone this host has not fetched is out of reach
  3 configured project root(s) were read across all refs of each repository and had no commits on 2026-11-30: intelliforia, delonet-company, PoopToTheMoon
  39 of 193 commit(s) are not reachable from their repository's checked-out branch (unmerged or otherwise off-HEAD work) and are counted here: james-brennan 2 of 2 (checked out: HEAD), pjangler 34 of 39 (checked out: main), gruvato 3 of 92 (checked out: main)
  1 commit(s) repeat the author date and subject of another commit in the same window (rebase or cherry-pick copies) and were counted once, not twice: pjangler 1
  20 project(s) active in events have no configured project root, so no git log was read for them: 33god, bb, candybar, client-portal, delodocs, earshot, flume, greeninbetween, and 12 more
Detail:
  === Events by CLI ===
    hermes                       237608
    unknown                      105761
    claude                        65092
    codex                          3183
    reportctl                         2
    memory_performance_analyzer       1
  
  === Events by project ===
    unknown               281024
    earshot                31956
    greeninbetween         28926
    lost-things-forge      22286
    gruvato                10299
    holocene                6752
    infra                   6222
    tolt                    5966
    pjangler                5546
    33god                   4159
    tower-of-lost-things    2443
    mobile-deploy-hub       1600
    james-brennan           1552
    flume                   1037
    candystore               744
    bb                       252
    px                       247
    candybar                 211
    storefront               201
    client-portal            105
    ... showing 20 of 26 projects
  
  === Decisions recorded ===
    [EARS] EARS-92: Accept EARS-92 (Android paired receipts) into Todo now that EARS-91 and EARS-73 are Done
    [earshot] EARS-73: Accept EARS-73 Linux client and EARS-91 protected receipts on independent evidence; source landed and both tickets closed
    [green-in-between] POOL-309: Refine POOL-309 in place as a High owner-reported discovery-to-invitation UX bug; preserve Todo and menu-UX membership.
    [green-in-between] POOL-308: Refine POOL-308 in place as an urgent owner-reported gameplay bug: shared physically grounded hidden soft speed ceiling, preserve Todo and Gameplay Mechanics membership.
    [POOL] POOL-308: Refine POOL-308 in place as an urgent owner-reported gameplay bug: shared physically grounded hidden soft speed ceiling, preserve Todo and Gameplay Mechanics membership.
    [lost-things-forge] (no issue): Accepted full-frame motion review after independent spec and quality approvals, final integrated gates and verified origin/main landing
    [earshot] EARS-73: Recovered EARS-73 through release, top rank and Krebs tick; live delegation verified
    [EARS] EARS-73: Recover EARS-73 through release, top rank and Krebs tick after its protected receipt prerequisite landed
    [tolt] (no issue): Refined the existing Todo ticket as one bounded full-gate repair with separate import-crash and load-timeout acceptance controls; preserve High priority, launch epic and routing. No implementation or state change. Exposure absent by binding; cycles disabled and modules owner-curated.
    [lost-things-forge] TOLT-286: Keep Wrecking Ball Alley release on existing TOLT-286 turn; authorize the minimal unregistered-v1 timing repair before Forge publication
    [earshot] (no issue): Land independently reviewed EARS-91 protected receipt producer and matching SPEC; keep EARS-91 held for actual Linux CLI AC5, clear resolved EARS-73 relay hold, track Android adoption as EARS-92.
    [infra] INFR-184: Accept independently reviewed Wax and Orwell bounded owner contracts; keep production qualification separate
    [infra] INFR-185: Land independently reviewed partial container-ingress tooling; keep acceptance blocked on supported authenticated owner interfaces and drift resolution, with production unchanged
    [earshot] (no issue): Accepted all four criteria after supervised implementation, independent spec-security and quality reviews, parent probe reproduction and verified origin/main ancestry; source landed and ticket closed Done. No deployment.
    [33god] 33GOD-151: Deliver the independently reviewed observation-ingestion interface before authoritative completion/recovery and consumer fleet inventory; keep those unfinished gates explicit.
    [infra] (no issue): Land independently reviewed partial host-contract tooling; retain needs-input for curator behavior and unfinished workflow contracts; keep production unchanged and fail-closed
    [earshot] EARS-73: Hold EARS-73 for EARS-91 protected receipts; preserve pushed candidate
    [EARS] EARS-73: Preserve EARS-73 candidate and hold completion for EARS-91 protected receipts
    [lost-things-forge] TOLT-222: Accept and close TOLT-222 after independent temporal quality adoption and verified slim landing
    [green-in-between] (no issue): Refine POOL-306 in place as an urgent owner-reported PRACTICE scrolling bug, reconciling earlier POOL-297 work and coordinating shared input with POOL-305. Preserve Todo and existing menu-UX module; no implementation dispatch in this turn.
    [infra] INFR-182: Land reviewed partial compatibility tooling; hold migration for supported owner interfaces
    [mobile-deploy-hub] MOBI-57: Accept MOBI-57 High and rank first among current Todo work; preserve Holocene Auto highest priority
    [tolt] (no issue): Retain TOLT-258 physical acceptance incomplete after current reachable-iPad probe; replace stale prose-only waiting with verified MOBI-57 blocked_by relation and prerequisite intake sent to mobile-deploy-hub-pm. No source rewrite or new release.
    [lost-things-forge] TOLT-281: Accept TOLT-281 after confirmed shared catalog-withdrawal contract; rank below TOLT-284 and TOLT-283
    [lost-things-forge] (no issue): Accept TOLT-284 then TOLT-283 as top Todo agent-tax work; accept TOLT-285 at ordinary priority
    [lost-things-forge] TOLT-279: Accept and close Secret Win structural landing gate after independent repaired-candidate reviews and verified main landing
    [flume] FLUME-128: Land independently reviewed canonical delivery policy; hold executable binding and fleet rollout on existing owners
    [green-in-between] POOL-273: Triage POOL-273 as high-priority agent-tax for remaining shared Godot gate timing failures after POOL-208 and POOL-219.
    [POOL] POOL-273: Triage POOL-273 as high-priority agent-tax for remaining shared Godot gate timing failures after POOL-208 and POOL-219.
    [green-in-between] (no issue): File the two-minute polish input-window coverage gap for the shared bounded QA runner; replenish Todo with existing agent-tax work, serialized behind POOL-219 to protect overlapping gate files. No gameplay defect or clearance claimed.
    ... showing 30 of 85 decisions
  
  === Sessions that committed ===
    px (claude, 0 turns): 6 commit(s)
    holocene (codex, 1 turns): 1 commit(s)
    holocene (codex, 0 turns): 4 commit(s)
    gruvato (claude, 3 turns): 2 commit(s)
    holocene (codex, 2 turns): 1 commit(s)
    holocene (codex, 2 turns): 2 commit(s)
    greeninbetween (claude, 2 turns): 2 commit(s)
    greeninbetween (claude, 9 turns): 33 commit(s)
    greeninbetween (claude, 4 turns): 15 commit(s)
    gruvato (claude, 3 turns): 3 commit(s)
    greeninbetween (claude, 6 turns): 5 commit(s)
    greeninbetween (claude, 11 turns): 2 commit(s)
  
  === Operational notes ===
    [unknown] exited: Observed unmanaged container exit: gib-foundation-test-74b944ba81ac-db status=exited exit_code=0 restart_policy=no
    [unknown] completed: (no detail)
    [unknown] started: (no detail)
    [unknown] exited: Observed unmanaged container exit: gib-foundation-test-3b73a6ae8b22-db status=exited exit_code=0 restart_policy=no
    [unknown] updated: (no detail)
    [unknown] updated: (no detail)
    [unknown] exited: Observed unmanaged container exit: gib-test-client-auth-46531070533-1-68c710-nats-init status=exited exit_code=0 restart_policy=no compose_file=/home/delorenj/actions-runner/gib1/_work/green-in-between/green-in-between/server/tests/compose.test.yml
    [unknown] exited: Observed unmanaged container exit: gib-foundation-test-4afd1737d90b-db status=exited exit_code=0 restart_policy=no
    [unknown] updated: (no detail)
    [unknown] updated: (no detail)
    [unknown] updated: (no detail)
    [unknown] updated: (no detail)
    [unknown] updated: (no detail)
    [unknown] updated: (no detail)
    [unknown] exited: Observed unmanaged container exit: gib-test-client-auth-46479552274-1-3c5b51-nats-init status=exited exit_code=0 restart_policy=no compose_file=/home/delorenj/actions-runner/gib1/_work/green-in-between/green-in-between/server/tests/compose.test.yml
    [unknown] exited: Observed unmanaged container exit: gib-test-core-46479552274-1-4616a8-nats-init status=exited exit_code=0 restart_policy=no compose_file=/home/delorenj/actions-runner/gib1/_work/green-in-between/green-in-between/server/tests/compose.test.yml
    [unknown] exited: Observed unmanaged container exit: gib-test-match-949f54-nats-init status=exited exit_code=0 restart_policy=no compose_file=/home/delorenj/code/green-in-between/server/tests/compose.test.yml
    [unknown] exited: Observed unmanaged container exit: james-brennan-local-migrate-1 status=exited exit_code=0 restart_policy=no compose_file=/home/delorenj/code/james-brennan/.worktrees/outbox/devops/local/compose.yml
    [unknown] exited: Observed unmanaged container exit: james-brennan-local-migrate-1 status=exited exit_code=0 restart_policy=no compose_file=/home/delorenj/code/james-brennan/.worktrees/outbox/devops/local/compose.yml
    [unknown] exited: Observed unmanaged container exit: gib-test-client-auth-46473854891-1-9572be-nats-init status=exited exit_code=0 restart_policy=no compose_file=/home/delorenj/actions-runner/gib1/_work/green-in-between/green-in-between/server/tests/compose.test.yml
    ... showing 20 of 77 operational events
  
  === Git log by repository ===
  === 33GOD ===
    2f3fe8b Merge branch 'main' of github.com:delorenj/33GOD into 33GOD-151-delivery-recovery
    cd4ca09 fix(krebs): harden observation validation and darken prototype (33GOD-151)
    4f32deb fix(krebs): retain observed landing mappings without revision grants (33GOD-151)
    1992710 feat(krebs): add observation-only delivery intake (33GOD-151)
    2a2bcb6 fix(krebs): remove guessed delivery authority (33GOD-151)
    6d94475 fix(krebs): repair native delivery verifier prerequisites (33GOD-151)
    fbf7a70 feat(krebs): checkpoint native delivery contract and verifier (33GOD-151)
    ffd1e42 docs(33GOD-152): record reviewed live verification
    118b6d3 fix(33GOD-152): link flagship headings to demo footage
    065d30f chore(pm): recompose 33god-pm (flume 5aadf0d, template 2c655fd): agent tax is launch-critical
    7ac2ef8 chore(atlas): drift heal 2026-11-30 (moved evidence lines, re-render)
    a13d750 chore: bump submodule pointers to the GRUV-229 desk sync (template a57f124)
    9acde68 chore(pm): sync template hermes-agent-template a57f124 (GRUV-229 owner-delegated publish press)
    a9aa019 chore(pm): sync template hermes-agent-template 800061c (GRUV-229 owner-delegated publish press)
    d508838 chore(pm): sync template hermes-agent-template a447bb6 (GRUV-229 owner-delegated publish press)
    bc136ff chore(pm): sync template hermes-agent-template 17364b6 (GRUV-229 owner-delegated publish press)
    73b8f09 chore(pm): sync template hermes-agent-template 21dd778 (GRUV-229 owner-delegated publish press)
  
  === james-brennan ===
    (checked out: HEAD; 2 of 2 commit(s) below are not reachable from it)
    f800ee44 chore(inventory): observed AWS services in run 46529403929 (#1088)  [not reachable from HEAD]
    e58c66fb feat(relay,surface): one outbox discipline for every write to GorillaDesk (JIMB-489, GDX-13) (#1087)  [not reachable from HEAD]
  
  === intelliforia ===
  (no commits)
  
  === delonet-company ===
  (no commits)
  
  === PoopToTheMoon ===
  (no commits)
  
  === pjangler ===
    (checked out: main; 34 of 39 commit(s) below are not reachable from it)
    72830b1 chore(pm): recompose pjangler-pm (flume 5aadf0d, template 2c655fd): agent tax is launch-critical  [not reachable from main; same author date and subject as 8521cbb, counted once]
    8521cbb chore(pm): recompose pjangler-pm (flume 5aadf0d, template 2c655fd): agent tax is launch-critical
    e5f5457 chore(release): v1.5.97 [skip ci]  [not reachable from main]
    e3209a6 Merge branch 'main' of github.com:delorenj/pjangler into PJAN-221-verify  [not reachable from main]
    8953b0c fix(coverage): PJAN-221 follow-up, merge c8 coverage incrementally  [not reachable from main]
    69368da fix(parity): PJAN-221 refuse unknown-provenance links before the _bmad/scripts restore writes  [not reachable from main]
    7a29e40 PJAN-206: mark fleet stories 1.9-1.22 as moved to Flume in sprint-status  [not reachable from main]
    272a5f9 fix(parity): PJAN-221 prove retired BMAD pack ownership before unlinking  [not reachable from main]
    0773d38 chore(release): v1.5.96 [skip ci]  [not reachable from main]
    db65a27 PJAN-240: exercise migrated setup tasks against controlled Plane stub  [not reachable from main]
    419aaf8 PJAN-240: retire the legacy setup-plane.py placeholder writer in adopted projects  [not reachable from main]
    ea5714f chore(release): v1.5.95 [skip ci]  [not reachable from main]
    6f7e767 PJAN-159: strengthen hotspot regressions after independent review  [not reachable from main]
    d2c6a30 PJAN-241: no test bundle under node_modules, so coverage sees every bundled suite  [not reachable from main]
    6136b7a PJAN-159: add behavioral hotspot coverage regressions and measured hold  [not reachable from main]
    e885e70 PJAN-241: no test bundle under node_modules, so coverage sees every bundled suite  [not reachable from main]
    eb18301 chore(release): v1.5.94 [skip ci]  [not reachable from main]
    c1383c8 PJAN-159: behavioural suites for the functions coverage showed as unexercised  [not reachable from main]
    b732bc7 Merge branch 'main' of github.com:delorenj/pjangler into PJAN-197-starvation  [not reachable from main]
    d4009f6 docs(PJAN-197): record integrated verification and independent review  [not reachable from main]
    2b57669 Merge branch 'main' of github.com:delorenj/pjangler into PJAN-197-starvation  [not reachable from main]
    49d1022 chore(release): v1.5.93 [skip ci]  [not reachable from main]
    30f689b PJAN-197: bound functional lock waits and validate fault probes  [not reachable from main]
    e08da73 PJAN-197: hooks-capture starvation — fix three real product defects, make the schedstat policy explicit  [not reachable from main]
    5ed48e8 chore(release): v1.5.92 [skip ci]  [not reachable from main]
    8c6cf89 PJAN-226: mise run setup no longer drops a placeholder .plane.json  [not reachable from main]
    e6976df PJAN-197 isolate functional hooks capture fixtures from deadline probes  [not reachable from main]
    f0b23b6 chore(release): v1.5.91 [skip ci]  [not reachable from main]
    5b6a9e8 PJAN-157: every esbuild-bundled suite carries an inline sourcemap, so coverage sees src/  [not reachable from main]
    e3706e7 PJAN-157: Lower coverage floor to reflect src-only measurement
    f0052bf PJAN-157: Modify coverage-ratchet.mjs to compute totals from src/ only
    d82f1cc chore(release): v1.5.90 [skip ci]  [not reachable from main]
    4e100bb PJAN-157: Add inline sourcemaps to esbuild-bundled test suites
    32dbc87 Merge remote-tracking branch 'origin/main' into pjangler-pm-tmp-PJAN-233  [not reachable from main]
    4347a82 PJAN-233: a blocked migration no longer leaves an adopted repo unregistered  [not reachable from main]
    280a29a chore(release): v1.5.89 [skip ci]  [not reachable from main]
    ab9201a PJAN-171: one mise-versioning engine across template, pjangler and the skill  [not reachable from main]
    6737df2 PJAN-151: truthful naming, shared containment helper, integration coverage of the shim skip
    1b5a94f fix(lifecycle): PJAN-151 truthful mise-shim skip, one containment gate, real-MCP skip coverage  [not reachable from main]
  
  === bloodbank ===
    90a1d00 chore(pm): recompose bloodbank-pm (flume 5aadf0d, template 2c655fd): agent tax is launch-critical
    f36bde6 chore(pm): sync template hermes-agent-template a57f124 (GRUV-229 owner-delegated publish press)
    1da9dde chore(pm): sync template hermes-agent-template 800061c (GRUV-229 owner-delegated publish press)
    6dce609 chore(pm): sync template hermes-agent-template a447bb6 (GRUV-229 owner-delegated publish press)
    5967589 chore(pm): sync template hermes-agent-template 17364b6 (GRUV-229 owner-delegated publish press)
    853f61c chore(pm): sync template hermes-agent-template 21dd778 (GRUV-229 owner-delegated publish press)
  
  === candystore ===
    7153c05 chore(pm): recompose candystore-pm (flume 5aadf0d, template 2c655fd): agent tax is launch-critical
    e3b74ad Merge branch 'candys-86-events-reliability'
    636c909 fix(events): cover registry faults and abort after attempted header writes (CANDYS-86)
    5cce5fb docs(candys-86): durable evidence for /events reliability candidate
    c0d0f47 feat(events): bounded /events failure boundary and deferred page projection (CANDYS-86)
    0c11ba3 chore(pm): sync template hermes-agent-template a57f124 (GRUV-229 owner-delegated publish press)
    c7e5f06 chore(pm): sync template hermes-agent-template 800061c (GRUV-229 owner-delegated publish press)
    04a9c6d chore(pm): sync template hermes-agent-template a447bb6 (GRUV-229 owner-delegated publish press)
    fc13b4b chore(pm): sync template hermes-agent-template 17364b6 (GRUV-229 owner-delegated publish press)
  
  === holocene ===
    1b6813e docs(auto): preserve independent HOLOC-86 approval and source handback
    cac9d66 Merge branch 'main' of github.com:delorenj/holocene into holoc-86-launcher-integration
    073523a Merge HOLOC-84 reviewed causation recency repair R5
    3ba1aa5 Merge branch 'main' of github.com:delorenj/holocene into holoc-84-causation-recency
    7941965 feat(auto): add build-only AAB bundle hook for mobile-deploy-hub
    46a5ff4 fix(api): bound orphan negative context by retained causal order (HOLOC-84 R5)
    ad63a76 docs(auto): record HOLOC-86 integrated launcher proof
    73e4cfc docs(auto): accept independently reviewed local launcher candidate
    8164180 docs(auto): HOLOC-74 independent vision review — PASS on exact candidate 53af1d7
    573b844 docs(auto): checkpoint launcher checks and blocked visual review
    785fc67 feat(auto): create local Holocene launcher candidate and review evidence
    9ff4ed1 chore(pm): recompose holocene-pm (flume 5aadf0d, template 2c655fd): agent tax is launch-critical
    bd47550 docs(HOLOC-85): record independent acceptance and live conformance
    343053b fix(HOLOC-85): retire the out-of-hub web version-mutation surface
    3a5268a test(api): drop dead no-tool-turn ternary from HOLOC-84 scope-isolation fixtures (typecheck)
    3a9b849 fix(api): veto orphan promotion from a closing routine terminal in production tool shape (HOLOC-84 R4)
    cdc1c48 fix(api): retain orphan uncertainty from partial turn terminals
    ee815f5 docs(HOLOC-36): record reviewed publication and hub policy gate
    551fbf6 fix(api): preserve purpose uncertainty for orphaned activity
    e3f3a3e fix(HOLOC-36): close encoded-route bypass and recover retained focus safely
    021c273 HOLOC-36: Wingman session-focus surface, secured API adapter, native device-auth transport
    5443f0b fix(api): absent external causationId no longer blanks direct project evidence (HOLOC-84)
    30f0040 Merge remote-tracking branch 'origin/main' into holoc-36-wingman
    bdea502 chore(pm): sync template hermes-agent-template a57f124 (GRUV-229 owner-delegated publish press)
    7d678f1 chore(pm): sync template hermes-agent-template 800061c (GRUV-229 owner-delegated publish press)
    54356e7 chore(pm): sync template hermes-agent-template a447bb6 (GRUV-229 owner-delegated publish press)
    8607269 chore(pm): sync template hermes-agent-template 17364b6 (GRUV-229 owner-delegated publish press)
    d90c6dc chore(pm): sync template hermes-agent-template 21dd778 (GRUV-229 owner-delegated publish press)
  
  === gruvato ===
    (checked out: main; 3 of 92 commit(s) below are not reachable from it)
    fe3efcb3 D4 fix round: review-d4 dispositions, D5/D6/S4 obligations in plan.md, GRUV-252 and GRUV-253 close evidence
    6933863b D4 review fixes: a hidden kit walk ends (M1), strip cells loop from bar 1 (L1), no BPM beside No steady beat (L2), a second compaction tier (L3), no-grid and target assertions (L4, L7)
    b1eccfbf D4 review: verdict ACCEPT WITH FOLLOW-UPS (M1 kit walk swallowed by hidden settings, L1-L7)
    33a342f1 D4 rebase onto D3: keep the song's cover picture in the Practice LCD title row
    fb88ecb0 D4 Practice screen: LCD, beat keys, source keys, transport and bottom keys
    2caa285b D3 review: verdict ACCEPT WITH FOLLOW-UPS (M1, M2 fixed in 8eb6b4de)
    8eb6b4de D3 review fixes: self-hosted Library before a ready backend is the heading only (no 00 songs, no No songs yet, no Add bar); prepared Library count is the library total and absent while loading; restore the unpaired intake assertion
    672d68a9 D3 Library screen: numbered LCD rows for every state, private flag plus one legend, one lime Add a song bar, hardware inbox sheet and banner
    3d789e50 GRUV-252: correct dependency evidence and pin quick verification receipt  [not reachable from main]
    4996e507 GRUV-252: link D4 dependency checkpoint to Plane handoff  [not reachable from main]
    ea105233 GRUV-252: record D4 composition dependency before M1 checkpoint  [not reachable from main]
    7a4a52a5 D2 review: fix round (M1 deferred to D4 as GRUV-252, L1-L5 fixed, metronome-ticks filed as GRUV-253)
    23ec2aeb D2 fix round (review-d2 M1): name exit ticket GRUV-252 at the interim transport media queries
    a06c5e88 D2 fix round (review-d2 L2-L5): placeholder noun, stale pass message, tab-label truncation and sheet-over-Practice Back tests
    15617e73 D2 fix round (review-d2 L1): Kit Live stays dark on replug until the kit is heard again
    ac8a06db D2 review: verdicts for the D1 fix round (ACCEPT) and D2 (ACCEPT WITH FOLLOW-UPS)
    952c8420 D2: device-preparation holds the read before the song's row is brought back (the selected song remounts at once)
    e46c1c74 D2: keep each tab's scroll across the Practice history entry, retarget device-preparation and self-hosted-preparation (song stays mounted under Library)
    09e9199e D2: app shell on the chassis, retarget remaining suites (Practice host, banner placement, short-phone bands)
    00bd5c58 D2 (WIP): four-tab app shell on the chassis, PracticeHost, Android Back to Library; retarget browser suites
    98a00119 Wave 2 V-1: restore the detection-word scan of ui-labels with a dated note
    8592d907 Wave 2 fix round verification: PASS, one low finding (ui-labels test deleted without a note)
    723ff3f8 Wave 2 review: fix round results after rebase
    dc3492c9 Wave 2 review: fix round section (2026-11-30)
    88176fa1 Wave 2 fix round: restore the five speed chips and Slower/Faster steps, Clear loop is Off, walk lifecycle, part/category in memoryGruvPort
    8d0d0256 D1 review: fix commit SHA as landed
    2b3d0cd4 D1 review: record the fix commit
    78961452 D1 review: fix round section (finding to fix mapping, what D2 inherits)
    1c293b5f D1 review fix round: rename dj-transport/dj-timeline hardware roots (B1), fit tab and legend labels (M1, M2), a11y and Knob snap (L3-L5, L7), guard tests
    751e1383 GRUV-245: close evidence for the S3 site embed spike (level 3, independently accepted)
    869e1d7e Wave 2 independent review: D0, D8a, S3, S6 (ACCEPT, three with follow-ups)
    dfff6241 D1 independent review: REJECT until the dj-transport class collision with the live player is fixed
    d6031b0f D1: ds hardware primitives, gallery and browser tests
    7a865b26 S3: follow ds.css @import (D0 tokens.css) in the embed collision test; note it in the spike doc
    7d484fc6 S3 spike: run the app's player on the site (level 3 proven)
    79dd7311 D8a: new behaviours as pure lib, no UI (11 practice speeds, bar-back/forward, click voices, lead-in, Clear loop default, Gruv part/category, ui-labels)
    6289b032 GRUV-244: close evidence for S2 site truth fix
    42c42eb8 S2 fix round: independent re-review, APPROVE COPY ONLY (live hashes verified)
    0815a9ab S2 deploy receipt: site truth fix live on gruvato.com
    c489225f S2 fix round: og.png ledger row and claims entries (review 2026-11-30-site-truth-fix)
    134f9d46 GRUV-243: evidence uses rebased fix SHA
    68605662 GRUV-243: close evidence for S1 course-correction record
    e9e6cf60 S1 review fixes (GRUV-243): spine supersession callout, updated date, AD heading amendment tags, 2026-11-30 notes on three decision records
    88e2ada3 D0 design overhaul: sampler hardware decision record, --gv-hw-* tokens, dot-matrix glyph table, ds-tokens test
    cd548287 S6: Walk the kit logic layer (kit-walk, GM drum table, saved pad inventory) with a temporary KitController button
    b7a8bb8d Design overhaul 2026-11-30: design-system spec (sampled tokens, components), code gap map, and D0-D8 story plan sequenced with S3/S4
    521b6a4d S2 site truth fix: independent copy gate review, REQUEST CHANGES (og.png ledger row and claims entries missing)
    426c7440 Design overhaul 2026-11-30: owner's DESIGN_OVERHAUL.pdf and rendered screens (Library, Practice, settings sheet, count-in, Grooves, tab bar)
    e696e850 S2 site truth fix: remove the groove sheet, hit lanes and drum analysis from the built site
    8efba40e S1: record the 2026-11-30 course correction (manual Gruvs): decision record, product-intent, AGENTS.md, spine AD-20, epics, pointers
    92685537 Correct course 2026-11-30: APPROVED by owner with answers (Gruvs client-side, sharing = send to students, start now, free-text categories)
    b7015772 Correct course 2026-11-30: proposal — the product is the app as built (manual Gruvs) + site parity overhaul (PROPOSED, awaiting owner)
    f1b27adc GRUV-125: read-only readiness check 2026-11-30 (not ready as written; re-scope proposal routed to PM)
    5874dd42 chore(pm): recompose gruvato-pm (flume 5aadf0d, template 2c655fd): agent tax is launch-critical
    e798e023 GRUV-159: Gmail check 2026-11-30 — no reply to the 11-28 drummer invite
    c262c157 GRUV-239/229 closed; GRUV-160 Alpha 0.2.60 review passed; GRUV-159/207 read-only checks
    a5ee29c9 chore(setup): replace the legacy setup-plane.py writer with the read-only reporter
    a07a128a GRUV-217: close; device and kit checks counted as passed under the standing rule
    b2ef6cec GRUV-228: evidence; iPad device check counted as passed under the standing rule
    099ba42a GRUV-229: evidence and independent review report
    3ab2d0d3 chore(pm): sync template hermes-agent-template a57f124 (GRUV-229 owner-delegated publish press)
    75b25628 chore(pm): sync template hermes-agent-template 800061c (GRUV-229 owner-delegated publish press)
    67a2b82e chore(pm): sync template hermes-agent-template a447bb6 (GRUV-229 owner-delegated publish press)
    ce8c2ed2 GRUV-239: the short-phone player keeps the beat lane's canvas on screen
    b2c074e9 GRUV-239: evidence — final independent acceptance recorded
    bde18248 GRUV-239: accept independent review after evidence reconciliation
    0c920a95 chore(pm): sync template hermes-agent-template 17364b6 (GRUV-229 owner-delegated publish press)
    073a7ea2 GRUV-239: evidence handoff — independent review recorded, screenshots preserved
    a3592b92 GRUV-229: Play publish press delegated to agents under GRUV-160; desk scripts synced to template 21dd778
    813379f0 GRUV-239: final evidence — merged candidate verified
    0c6d4526 GRUV-229: launch dashboard unpacks the four-field ref_dirs (template 2c5a034)
    0b212a50 Merge main (GRUV-240/241/242) into gruv-239-short-player and adapt
    4db12bfa GRUV-160: Alpha refresh to 0.2.60 sent for Google review
    d40c8b85 GRUV-240: evidence wording for the close gate
    3e852d99 GRUV-240/241/242: evidence (0.2.60 released Android-only, S26 installed, Play internal 2060, split server live)
    786b7337 GRUV-239: the short-phone player keeps the beat lane's canvas on screen
    1e6f7140 chore(release): v0.2.60
    37adb2c0 GRUV-240/241/242: review fixes (chip breakpoint 399px after the button rule, Count it row asserted, 384 width) and review reports
    2c1912f3 GRUV-240/241/242: deck polish at phone widths
    cb202b00 GRUV-238: evidence wording for the close gate
    bc0c46a7 GRUV-238: evidence (0.2.59 released, S26 installed, Play internal 2059, split server live)
    b3185f25 chore(release): v0.2.59
    21925f02 GRUV-238: independent review (code and design, accept)
    8d27d1a2 GRUV-238: deck treatment in the design system; library and player rebuilt on it
    33ae7a40 GRUV-238: decision record for the owner's Stitch deck direction
    3f6c6d88 GRUV-232: evidence amended per independent review (six Gruv commands, playthrough log, current AVD proofs)
    85468d98 GRUV-232: independent review
    d6c7159f GRUV-232: evidence for Gruvs slice 1 gathered for the close gate (gate refresh on agent evidence)
    9dc45716 GRUV-159: r/drums and r/drumming drafts (copy gate APPROVE COPY ONLY, held for owner), subreddit rule read, recruitment state 2026-11-29
    160f9586 GRUV-237: evidence and review report, site refresh deployed (live hash equals approved hash)
    378d6578 GRUV-237: independent copy review round 3 (APPROVE COPY ONLY)
    7edd598e GRUV-237: copy review r2 fix, loop snap heading and lead hedged to 'once the app has found the bars'

HERMES FLEET HEALTH
-------------------
**Status (authoritative): complete**

Hermes fleet: 64 agents registered; host gateway hermes-gateway.service active serving 64; 0 per-agent gateway unit(s) loaded; 0 registry row(s) still name a retired per-agent unit. 1 timers (1 active, 0 failed, 0 outside Candybar). 21 Hermes cron jobs across 12 profiles: 15 Candybar-run, 0 Hermes-native, 6 dormant; 0 live job(s) reference a skill that does not resolve for its profile; 0 profile(s) with a stale ticker. Candybar: 254 registered (139 enabled, 31 last-run failed, 1 with a broken Hermes target).
Metrics: agent_profile_dirs_missing=0, agents_registered=64, agents_served_by_host_gateway=64, agents_unserved=0, candybars_enabled=139, candybars_hermes_target_broken=1, candybars_last_run_failed=31, candybars_total=254, cron_jobs_candybar=15, cron_jobs_dormant=6, cron_jobs_enabled=0, cron_jobs_total=21, cron_jobs_unreadable=0, duplicate_cron_dirs=0, gateway_units_inactive=0, gateway_units_unknown=0, host_gateway_active=True, host_gateway_unit=hermes-gateway.service, jobs_claiming_ok_contradicted=0, jobs_claiming_ok_unverified=0, jobs_with_missing_skill=0, jobs_with_past_next_run=0, per_agent_gateway_units_loaded=0, profiles_scanned=67, profiles_unreadable_jobs=0, profiles_with_cron_jobs=12, profiles_with_stale_ticker=0, profiles_without_cron_dir=1, registry_retired_gateway_rows=0, report_date=2026-11-30, sources_failed=0, sources_read=5, timers_active=1, timers_failed=0, timers_never_triggered=0, timers_outside_candybar=0, timers_total=1, timers_without_next_elapse=0, units_failed=0, units_not_found=1, units_total=17
Caveats:
  1 candybar(s) run a Hermes job that is missing, unpinned, or missing skills; a 'success' there can be a run that did nothing
Detail:
  observed at 2026-12-03T01:32:21.288169Z (fleet state is current, not reconstructed for the report date)
  gateway: hermes-gateway.service loaded/active/running -- the one host gateway; it serves 64 of 64 registered agents (there is no per-agent gateway unit)
  registry: 64 agents, 0 missing profile dir(s), 0 row(s) naming a retired per-agent gateway unit, 0 naming an unknown unit
  systemd units: 17 matching, 0 failed, 1 not-found
    unit hermes-tonnybox-pm-consumer.service: not-found/inactive/dead
  timers: 1 matching, 1 active, 0 failed, 0 with no next elapse, 0 never triggered, 0 active outside Candybar's exception register
    timer hermes-gateway-watchdog.timer: Candybar policy exception (last 2026-12-03T01:31:23.132535Z)
  cron: 67 profiles scanned (1 without a cron dir), 12 with jobs, 21 jobs: 15 pinned to Candybar, 0 Hermes-native enabled (a second clock), 6 dormant; 0 stale ticker(s), 0 shared cron dir(s)
    job 33god-pm/delonet-daily-report: scheduler=external (candybar-managed by dev-journal-nightly; schedule and run facts in the candybar registry)
    job 33god-pm/cronjob_manage: scheduler=external (candybar-managed by crank-beat; schedule and run facts in the candybar registry)
    job 33god-pm/crank-watchdog: scheduler=external (candybar-managed; schedule and run facts in the candybar registry)
    job 33god-pm/cronjob_manage: scheduler=external (candybar-managed by jev-rollup-cadence; schedule and run facts in the candybar registry)
    job 33god-pm/aperture-lane-beat: scheduler=external (candybar-managed by aperture-lane-beat; schedule and run facts in the candybar registry)
    job arnold-communications/arnold-dev-journal-recovery: scheduler=external (candybar-managed; schedule and run facts in the candybar registry)
    job dumply/daily-story: scheduler=external (candybar-managed by dumply-daily-story; schedule and run facts in the candybar registry)
    job earshot-pm/Earshot launch pass (hourly): scheduler=external (candybar-managed; schedule and run facts in the candybar registry)
    job green-in-between-pm/Green-In-Between polish pass (every 15m): scheduler=external (candybar-managed; schedule and run facts in the candybar registry)
    job gruvato-pm/Gruvato launch pass (hourly): scheduler=external (candybar-managed; schedule and run facts in the candybar registry)
    job heyma-pm/HeyMa PM pass (hourly): scheduler=external (candybar-managed; schedule and run facts in the candybar registry)
    job peter-griffin/Quarter-day token report + daily/weekly trajectory: scheduler=external (candybar-managed by token-usage-report; schedule and run facts in the candybar registry)
    job peter-griffin/Quarter-day token optimization and blocker removal: scheduler=external (candybar-managed by token-optimization; schedule and run facts in the candybar registry)
    job skillex-pm/skillex nightly skill sweep: scheduler=external (candybar-managed; schedule and run facts in the candybar registry)
    job tolt-pm/Tolt launch pass (hourly): scheduler=external (candybar-managed; schedule and run facts in the candybar registry)
    6 dormant Hermes cron entr(ies) -- disabled, unpinned, scheduled by nothing; their last_status is history, not a claim: 33god-pm/Board Cranker implementation loop, 33god-pm/HOLOC-12 delivery supervision, pile-of-dumb-things-pm/foundry-daily, rererere/Damian overnight bounded continuation, rererere/IPM internal bug review — Damian and Rererere, rererere/PJangler repair — verified result relay. Remove them or migrate them to Candybar.
  candybar: 254 registered (139 enabled), 31 last-run failure(s), 1 Hermes runner target problem(s)
    candybar intelliforia-pull-prod: last run failed (scheduled 2026-12-02T09:15:03.077748+00:00) ('15 4 * * *' America/New_York)
    candybar honda-hunt-daily-check: disabled, last run failed (scheduled 2026-10-27T13:00:12.676887+00:00) ('0 9 * * *' America/New_York)
    candybar delodocs-wiki-self-tuning-weekly: disabled, last run failed (scheduled 2026-11-02T13:45:00.230672+00:00) ('45 8 * * 1' America/New_York)
    candybar aai-free-scout: disabled, last run succeeded (scheduled 2026-11-12T09:39:33.269172+00:00) ('37 4 * * *' America/New_York)
    candybar newapi-allowances: last run failed (scheduled 2026-12-03T01:30:24.250985+00:00) ('*/5 * * * *' UTC)
    candybar newapi-claude-token: disabled, last run failed (scheduled 2026-11-12T20:30:00.434380+00:00) ('*/30 * * * *' UTC)
    candybar crank-beat: no invocation recorded yet ('*/5 * * * *' America/New_York)
    candybar delodocs-triage-second-pass: disabled, last run failed (scheduled 2026-11-03T14:00:02.056218+00:00), runs hermes delodocs-pm:fc39bd8b33c8 but job fc39bd8b33c8 is not in delodocs-pm's cron/jobs.json ('0 9 * * *' America/New_York)
    candybar hindsight-template-sweep: last run failed (scheduled 2026-12-02T09:30:00.559358+00:00) ('30 4 * * *' America/New_York)
    candybar backup-drill: last run failed (scheduled 2026-12-01T14:01:45.690145+00:00) ('0 9 1 * *' America/New_York)
    candybar ifvault-nightly: last run failed (scheduled 2026-12-02T06:40:05.028572+00:00) ('40 1 * * *' America/New_York)
    candybar delodocs-inbox-cleanup: disabled, last run failed (scheduled 2026-11-04T02:10:00.323520+00:00) ('*/10 * * * *' America/New_York)
    candybar skillex-hermes-resync: last run failed (scheduled 2026-12-03T01:23:33.673526+00:00) ('7,22,37,52 * * * *' America/New_York)
    candybar sync-vault-to-drive: disabled, last run failed (scheduled 2026-10-28T08:30:16.953534+00:00) ('30 */2 * * *' America/New_York)
    candybar james-brennan-billing-ledger: disabled, last run succeeded (scheduled 2026-10-29T10:17:02.449743+00:00) ('17 6 * * *' America/New_York)
    candybar dev-journal-reconcile: last run failed (scheduled 2026-12-03T01:00:01.693655+00:00) ('0 * * * *' America/New_York)
    candybar ipm-metrics: disabled, last run failed (scheduled 2026-11-12T20:00:01.602994+00:00) ('*/5 * * * *' America/New_York)
    candybar sync-jim-dropbox: disabled, last run failed (scheduled 2026-11-12T20:00:34.764944+00:00) ('*/10 * * * *' UTC)
    candybar dev-journal-nightly: last run failed (scheduled 2026-12-02T11:01:55.258588+00:00) ('0 6 * * *' America/New_York)
    candybar dev-journal-ensure-nightly: last run failed (scheduled 2026-12-02T11:16:53.645047+00:00) ('15 6 * * *' America/New_York)
    candybar gruvato-nigel-tf-check-nov3: disabled, last run succeeded (scheduled 2026-11-04T03:00:06.815759+00:00) ('0 22 3 11 *' America/New_York)
    candybar gruvato-nigel-tf-check-nov4: disabled, last run succeeded (scheduled 2026-11-04T15:00:10.456465+00:00) ('0 10 4 11 *' America/New_York)
    candybar gruvato-one-time-candybar-cleanup-nov5: disabled, last run succeeded (scheduled 2026-11-05T14:17:11.190023+00:00) ('17 9 5 11 *' America/New_York)
    candybar gruvato-nigel-tf-check-nov5: disabled, last run succeeded (scheduled 2026-11-05T23:00:08.587664+00:00) ('0 18 5 11 *' America/New_York)
    candybar gruvato-nigel-tf-check-nov4-5pm: disabled, last run succeeded (scheduled 2026-11-04T22:00:06.496611+00:00) ('0 17 4 11 *' America/New_York)
    candybar gruvato-nigel-signin-watch-nov5: disabled, last run succeeded (scheduled 2026-11-06T04:45:03.752166+00:00) ('*/15 18-23 5 11 *' America/New_York)
    candybar orwell-morning-clock-in: disabled, last run failed (scheduled 2026-11-12T13:19:11.461688+00:00) ('0 8 * * 1-5' America/New_York)
    candybar rft-queue-monday-digest: disabled, no invocation recorded yet ('0 9 * * 1' America/New_York)
    candybar telephony-damian-call-watch: disabled, last run succeeded (scheduled 2026-11-07T18:05:00.808010+00:00) ('* * * * *' UTC)
    candybar autosync-proof-9064d326-project: disabled, no invocation recorded yet ('0 0 1 1 *' UTC)
    candybar autosync-proof-9064d326-legacy: disabled, no invocation recorded yet ('0 0 1 1 *' UTC)
    candybar autosync-proof-41a817ed-project: disabled, last run succeeded (manual 2026-11-08T02:52:30.782541+00:00) ('0 0 1 1 *' UTC)
    candybar autosync-proof-41a817ed-legacy: disabled, last run succeeded (manual 2026-11-08T02:52:30.996699+00:00) ('0 0 1 1 *' UTC)
    candybar autosync-proof-daf054ca-project: disabled, last run succeeded (manual 2026-11-08T11:14:48.966769+00:00) ('0 0 1 1 *' UTC)
    candybar autosync-proof-daf054ca-legacy: disabled, last run succeeded (manual 2026-11-08T11:14:49.212828+00:00) ('0 0 1 1 *' UTC)
    candybar tolt-items-cutover-verify-20261109: disabled, last run succeeded (scheduled 2026-11-09T11:17:01.608172+00:00) ('17 6 9 11 *' America/New_York)
    candybar nightly-transcription-maintanence: disabled, last run succeeded (scheduled 2026-11-11T17:12:03.012301+00:00) ('12 * * * *' America/New_York)
    candybar green-in-between-launch-weekly: disabled, last run succeeded (scheduled 2026-11-16T15:02:59.764745+00:00) ('0 10 * * 1' America/New_York)
    candybar trinote-sessions-daily: last run failed (scheduled 2026-12-02T12:02:00.304914+00:00) ('2 7 * * *' America/New_York)
    candybar gruvato-em-pass: disabled, last run succeeded (scheduled 2026-11-18T15:11:12.907868+00:00) ('0 8-23 * * *' America/New_York)
    candybar asc-invite-resend-2026-11-11: disabled, last run succeeded (scheduled 2026-11-11T23:10:05.775101+00:00) ('0,10,20,30,40,50 17-23 11 11 *' America/New_York)
    candybar navi-public-link-jimb-465: disabled, last run succeeded (scheduled 2026-11-12T21:20:07.570949+00:00) ('*/20 * 12-19 11 *' America/New_York)
    candybar gruvato-launch-director-pass: disabled, last run succeeded (scheduled 2026-11-18T15:31:55.114572+00:00) ('30 8-22 * * *' America/New_York)
    candybar tolt-launch-director-pass: disabled, last run succeeded (scheduled 2026-11-18T15:30:06.964972+00:00) ('30 8-22 * * *' America/New_York)
    candybar green-in-between-launch-groom: disabled, last run succeeded (scheduled 2026-11-18T15:08:47.878673+00:00) ('7 * * * *' America/New_York)
    candybar tolt-em-pass: disabled, last run succeeded (scheduled 2026-11-18T15:00:43.702193+00:00) ('0 8-22 * * *' America/New_York)
    candybar mac-canary: disabled, no invocation recorded yet ('5 * * * *' America/New_York)
    candybar job: disabled, no invocation recorded yet ('0 * * * *' UTC)
    candybar mac-hindsight-capture-sweep: disabled, no invocation recorded yet ('*/10 * * * *' UTC)
    candybar newapi-conformance: last run failed (scheduled 2026-12-02T13:45:16.367863+00:00) ('45 8 * * *' America/New_York)
    candybar newapi-owner-audit-drift: disabled, no invocation recorded yet ('40 8 * * *' America/New_York)
    candybar newapi-owner-audit-spend: disabled, no invocation recorded yet ('*/15 * * * *' UTC)
    candybar newapi-lend-guard: disabled, no invocation recorded yet ('*/5 * * * *' America/New_York)
    candybar mac-dev-journal-nightly: disabled, no invocation recorded yet ('0 6 * * *' America/New_York)
    candybar mac-jev-rollup: disabled, no invocation recorded yet ('*/10 * * * *' America/New_York)
    candybar mac-skillex-hermes-resync: disabled, no invocation recorded yet ('*/15 * * * *' UTC)
    candybar tolt-director-pass: disabled, last run failed (scheduled 2026-11-18T15:30:04.856218+00:00) ('0,30 8-22 * * *' America/New_York)
    candybar earshot-pm-launch-pass: disabled, last run succeeded (scheduled 2026-11-20T13:23:55.393299+00:00) ('23 8-22 * * *' America/New_York)
    candybar gruvato-pm-launch-pass: no invocation recorded yet ('31 8-22 * * *' America/New_York)
    candybar crank-claude-1c2336c3-3407216: disabled, last run succeeded (scheduled 2026-11-18T18:00:06.402045+00:00) ('0-59/5 * * * *' America/New_York)
    candybar crank-claude-1c2336c3-1815192: disabled, last run succeeded (scheduled 2026-11-18T22:11:00.812769+00:00) ('1-59/5 * * * *' America/New_York)
    candybar crank-claude-0169ce36-1299119: disabled, last run succeeded (scheduled 2026-11-21T03:00:01.465562+00:00) ('0-59/5 * * * *' America/New_York)
    candybar crank-claude-8f7ffa7d-1381555: disabled, last run succeeded (scheduled 2026-11-19T05:19:00.649880+00:00) ('4-59/5 * * * *' America/New_York)
    candybar crank-claude-1bd556b6-2247422: disabled, no invocation recorded yet ('3-59/5 * * * *' America/New_York)
    candybar crank-claude-08f4595c-2247422: disabled, last run succeeded (scheduled 2026-11-20T00:34:00.621244+00:00) ('4-59/5 * * * *' America/New_York)
    candybar penny-campaign-morning: last run failed (scheduled 2026-12-02T12:45:50.015805+00:00) ('40 7 * * *' America/New_York)
    candybar penny-campaign-midday: last run failed (scheduled 2026-12-02T17:44:38.840890+00:00) ('40 12 * * 1-5' America/New_York)
    candybar crank-claude-756bcb8d-3447969: disabled, no invocation recorded yet ('52 17 * * *' America/New_York)
    candybar crank-claude-62469a6e-3737179: disabled, no invocation recorded yet ('3-59/5 * * * *' America/New_York)
    candybar crank-claude-511818fc-3832965: disabled, last run succeeded (scheduled 2026-11-19T16:23:03.151208+00:00) ('3-59/5 * * * *' America/New_York)
    candybar crank-claude-f805a94c-3758911: disabled, last run succeeded (scheduled 2026-11-19T06:13:01.189327+00:00) ('3-59/5 * * * *' America/New_York)
    candybar factory-forge: disabled, last run failed (scheduled 2026-11-28T07:30:46.893385+00:00) ('40 1 * * *' America/New_York)
    candybar crank-claude-33c56d4d-4029494: disabled, no invocation recorded yet ('27 * * * *' America/New_York)
    candybar crank-claude-f5c075a3-4029494: disabled, last run succeeded (scheduled 2026-11-19T17:49:17.628480+00:00) ('49 * * * *' America/New_York)
    candybar crank-claude-2ca01979-3832965: disabled, last run succeeded (scheduled 2026-11-20T00:41:03.345788+00:00) ('1-59/5 * * * *' America/New_York)
    candybar crank-claude-2a9011ef-462017: disabled, last run succeeded (scheduled 2026-11-19T18:31:41.564574+00:00) ('1-59/5 * * * *' America/New_York)
    candybar crank-claude-f805a94c-3758911-r2: disabled, no invocation recorded yet ('14-59/15 * * * *' America/New_York)
    candybar crank-claude-f805a94c-3758911-r3: disabled, last run succeeded (scheduled 2026-11-20T15:28:03.211050+00:00) ('13-59/15 * * * *' America/New_York)
    candybar crank-claude-d5bc62ec-586619: disabled, no invocation recorded yet ('0 9 * * *' America/New_York)
    candybar crank-claude-bf60a1fe-603035: disabled, last run succeeded (scheduled 2026-11-23T17:01:31.041042+00:00) ('1 12 * * *' America/New_York)
    candybar crank-claude-f795f346-3758911: disabled, last run succeeded (scheduled 2026-11-24T21:50:11.921660+00:00) ('5-59/15 * * * *' America/New_York)
    candybar crank-claude-3a399152-1381555: disabled, no invocation recorded yet ('3-59/5 * * * *' America/New_York)
    candybar crank-claude-c5f80064-959390: disabled, last run succeeded (scheduled 2026-11-23T10:10:03.862087+00:00) ('0-59/5 * * * *' America/New_York)
    candybar crank-claude-08f4595c-2247422-r2: disabled, last run succeeded (scheduled 2026-11-21T11:06:03.301466+00:00) ('1-59/5 * * * *' America/New_York)
    candybar crank-claude-7806dfa8-343655: disabled, last run succeeded (scheduled 2026-11-30T11:13:03.299023+00:00) ('3-59/5 * * * *' America/New_York)
    candybar crank-claude-0169ce36-1299119-r2: disabled, last run succeeded (scheduled 2026-11-23T18:15:28.298473+00:00) ('0-59/5 * * * *' America/New_York)
    candybar 1pass-migration: disabled, last run succeeded (scheduled 2026-11-28T17:00:29.440260+00:00) ('0 12 * * *' America/New_York)
    candybar 33god-fleet-recovery: disabled, last run succeeded (scheduled 2026-11-23T01:35:20.498908+00:00) ('*/5 * * * *' America/New_York)
    candybar executor-reap-proof: disabled, last run succeeded (manual 2026-11-23T09:40:56.778425+00:00) ('0 0 1 1 *' UTC)
    candybar crank-claude-c5f80064-563051: disabled, no invocation recorded yet ('2-59/5 * * * *' America/New_York)
    candybar crank-claude-c5f80064-717865: disabled, last run succeeded (scheduled 2026-11-25T00:45:03.664353+00:00) ('0-59/5 * * * *' America/New_York)
    candybar crank-claude-de52ea52-1567703: disabled, last run succeeded (scheduled 2026-11-23T20:58:03.293402+00:00) ('3-59/5 * * * *' America/New_York)
    candybar crank-claude-2abd5763-4006582: disabled, last run succeeded (scheduled 2026-11-26T05:22:03.280128+00:00) ('2-59/5 * * * *' America/New_York)
    candybar crank-claude-0169ce36-2240279: disabled, last run succeeded (scheduled 2026-11-26T01:02:12.308488+00:00) ('2-59/5 * * * *' America/New_York)
    candybar skill-sweep: last run failed (scheduled 2026-12-02T07:40:19.192270+00:00) ('40 2 * * *' America/New_York)
    candybar crank-claude-61e1b168-603035: disabled, no invocation recorded yet ('2 11 * * *' America/New_York)
    candybar crank-claude-9098d4be-981234: disabled, last run succeeded (scheduled 2026-11-25T19:17:37.914045+00:00) ('17 14 * * *' America/New_York)
    candybar crank-claude-f795f346-3014330: disabled, no invocation recorded yet ('0-59/15 * * * *' America/New_York)
    candybar crank-claude-6c9629eb-3014330: disabled, last run succeeded (scheduled 2026-11-25T18:24:21.641133+00:00) ('9-59/15 * * * *' America/New_York)
    candybar hermes-fleet-drift: last run failed (scheduled 2026-11-30T14:15:58.916996+00:00) ('15 9 * * 1' America/New_York)
    candybar hermes-fork-drift: last run failed (scheduled 2026-11-30T14:00:07.000568+00:00) ('0 9 * * 1' America/New_York)
    candybar crank-claude-914e1a00-717865: disabled, last run succeeded (scheduled 2026-11-25T00:50:03.156144+00:00) ('0-59/5 * * * *' America/New_York)
    candybar crank-claude-c651f5be-166066: disabled, last run succeeded (scheduled 2026-11-26T04:27:03.204576+00:00) ('2-59/5 * * * *' America/New_York)
    candybar gib-social-campaign: disabled, last run succeeded (scheduled 2026-11-29T17:30:01.392975+00:00) ('30 12 * * *' America/New_York)
    candybar crank-claude-74b37aee-3014330: disabled, last run succeeded (scheduled 2026-11-29T13:46:04.501084+00:00) ('1-59/15 * * * *' America/New_York)
    candybar crank-claude-9098d4be-21769: disabled, last run succeeded (scheduled 2026-12-02T15:47:03.160168+00:00) ('47 10 * * *' America/New_York)
    candybar crank-claude-67215bb3-391719: disabled, no invocation recorded yet ('12-59/15 * * * *' America/New_York)
    candybar crank-claude-5b1a52ad-402980: disabled, last run succeeded (scheduled 2026-11-26T02:19:00.514053+00:00) ('4-59/15 * * * *' America/New_York)
    candybar crank-claude-33e26b7d-1129288: disabled, last run succeeded (scheduled 2026-11-26T21:05:30.631012+00:00) ('0-59/5 * * * *' America/New_York)
    candybar crank-claude-d09932f2-2313179: disabled, last run succeeded (scheduled 2026-11-27T10:00:03.838236+00:00) ('0-59/5 * * * *' America/New_York)
    candybar crank-claude-2abd5763-4175206: disabled, no invocation recorded yet ('1-59/5 * * * *' America/New_York)
    candybar crank-claude-cbafc499-4175206: disabled, last run succeeded (scheduled 2026-11-29T12:02:04.318852+00:00) ('2-59/5 * * * *' America/New_York)
    candybar crank-claude-3aaad57b-1129288: disabled, last run succeeded (scheduled 2026-11-28T14:37:00.511299+00:00) ('2-59/5 * * * *' America/New_York)
    candybar crank-claude-79b61022-2313179: no invocation recorded yet ('2-59/5 * * * *' America/New_York)
    candybar frontier-checkin-2026-11-30: disabled, last run failed (scheduled 2026-11-30T11:31:45.171808+00:00) ('30 6 30 11 *' America/New_York)
    candybar crank-claude-55119468-1129288: disabled, last run succeeded (scheduled 2026-11-29T10:05:03.431117+00:00) ('0-59/5 * * * *' America/New_York)
    candybar holoc79-acceptance-20261129-020208: disabled, no invocation recorded yet ('15 1 1 1 *' America/New_York)
    candybar holoc79-ui-20261128-210815: disabled, no invocation recorded yet ('30 3 2 1 *' UTC)
    candybar crank-claude-df4d9614-1129288: disabled, no invocation recorded yet ('1-59/5 * * * *' America/New_York)
    candybar crank-claude-f14b1113-693166: disabled, last run succeeded (scheduled 2026-11-30T11:06:26.426593+00:00) ('1-59/5 * * * *' America/New_York)
    candybar crank-claude-4cd0399d-713255: disabled, no invocation recorded yet ('4-59/5 * * * *' America/New_York)
    candybar crank-claude-8e5f1537-713255: disabled, last run succeeded (scheduled 2026-11-30T11:31:00.757522+00:00) ('1-59/5 * * * *' America/New_York)
    candybar mobile-deploy-hub-health: disabled, no invocation recorded yet ('*/2 * * * *' America/New_York)
    candybar crank-claude-8cbf4fa5-2334175: disabled, last run succeeded (scheduled 2026-12-02T20:57:17.689751+00:00) ('2-59/5 * * * *' America/New_York)
    candybar crank-claude-e5cd423d-4175206: last run failed (scheduled 2026-12-03T01:31:35.351759+00:00) ('0-59/5 * * * *' America/New_York)
    candybar bb37-hook-observation: last run failed (scheduled 2026-12-03T01:30:03.584192+00:00) ('*/10 * * * *' UTC)
    candybar crank-claude-74b37aee-489098: disabled, last run succeeded (scheduled 2026-12-03T01:07:18.001099+00:00) ('7-59/15 * * * *' America/New_York)
    candybar crank-claude-badfd680-3794978: disabled, last run succeeded (scheduled 2026-11-30T01:33:27.033635+00:00) ('3-59/5 * * * *' America/New_York)
    candybar crank-claude-30f7ad1d-3794978: disabled, last run succeeded (scheduled 2026-11-30T11:24:00.679224+00:00) ('4-59/5 * * * *' America/New_York)
    candybar crank-claude-70498b1f-3443194: disabled, last run succeeded (scheduled 2026-11-30T15:18:28.057443+00:00) ('3-59/5 * * * *' America/New_York)
    candybar crank-claude-6b1ca46a-4107396: disabled, last run succeeded (scheduled 2026-11-30T17:14:24.077558+00:00) ('4-59/5 * * * *' America/New_York)
    candybar crank-claude-282b05ee-713255: disabled, last run succeeded (scheduled 2026-11-30T14:39:29.989755+00:00) ('4-59/5 * * * *' America/New_York)
    candybar penny-campaign-watch: last run failed (scheduled 2026-12-02T21:57:32.448142+00:00) ('*/8 8-16 * * 1-5' America/New_York)
    candybar crank-claude-623613b2-713255: disabled, last run succeeded (scheduled 2026-11-30T16:30:41.438519+00:00) ('0-59/5 * * * *' America/New_York)
    candybar crank-claude-7028b555-713255: disabled, last run succeeded (scheduled 2026-11-30T16:41:01.047605+00:00) ('1-59/5 * * * *' America/New_York)
    candybar crank-claude-ccd81202-2819527: disabled, no invocation recorded yet ('38 9 * * *' America/New_York)
    candybar crank-claude-d4dc9386-2855855: disabled, last run succeeded (scheduled 2026-12-02T21:07:00.329177+00:00) ('2-59/5 * * * *' America/New_York)
    117 enabled candybar(s) whose last run succeeded: activity-report-james-brennan, agent-session-boards, aperture-lane-beat, arnold-dev-journal-recovery, atlas-drift, bloodbank-agent-hooks-health, bmad-driver-watch, bw-bridge, cache-prune, cache-prune-codex-tmp, cache-prune-daily, candystore-event-retention, candystore-project-sync, cohort-reply-watch, crank-attention-officer, crank-claude-0bb83b2e-3443194, crank-claude-a96b7c56-4107396, crank-claude-aa8427c6-287712, crank-watchdog, delodocs-autocommit, delonet-n8n-workflows-sync, deploy-smoke, deploy-smoke-exec, deploy-smoke-hermes, deploy-smoke-n8n, deploy-smoke-systemd, dev-journal-deadline, dev-journal-incidents, dev-journal-processor, dev-journal-rollups, docker-prune, dumply-daily-story, earshot-paid-key-reminder, forever-ago-vault, forever-ago-voxxy-voices, genesis-announce-run, genesis-voice-clone-run, gib-daily-gameplay-qa, gib-launch-receipts, gib-outbox-prune, gib-site-mail-sweep, gnome-shell-restart, gpu-burn, green-in-between-pm-launch-pass, gruvato-acoustid-check, gruvato-px-dedupe-sweep, hello-node, hermes-single-install-guard, heyma-pm-pass, hindsight-capture-sweep, hindsight-memory-analysis, hindsight-write-probe, holocene-pad-roster, intelliforia-client-health, intelliforia-client-health-monday, intelliforia-staging-track-main, intelliforia-triage-clock, ipm-internal-dashboard, james-brennan-daily-update, james-brennan-nightly-fix, james-brennan-nightly-suite, james-brennan-testbed-window, jev-rollup-cadence, krebs-tick, live-store-checks, loopback-pins, milkshake-ledger-backup, milkshake-mercury-backstop, mobile-deploy-hub-catchup, mobile-deploy-hub-ios-catchup, mobile-deploy-hub-macwatch, model-idle-unload, naipkins-registry-snapshot, navi-ipm-crank-restore, navi-testflight-refresh, newapi-db-pull, newapi-oauth-connections, newapi-openrouter-sync, newapi-staff-sso, newapi-token-watch, newapi-vm-health, nightly-transcription-maintenance, nightly-vault-sweep, obsidian-vault-cleanup, penny-campaign-evening, penny-campaign-weekly, penny-evidence-daily, plane-ingress-reconcile, play-review-watch, pr-crusher, restic-dbdumps, restic-vault, restic-vault-prune, scheduling-policy-drift, secret-store-backups, srvls-metrics, srvls-snapshot, ssbnk-cleanup, state-maintain, steve-jobs-register-review, sync-daily-reports-to-s3, tailscale-monitor, target-watch-gmail-poll, telnyx-s3-intake, telnyx-sms-release-held, ticket-pickup-chip-sweep, token-optimization, token-usage-report, tolt-data-retention, tolt-forge-daily, tolt-items-daily, tolt-pm-launch-pass, ubuntu-maint-check, user-logrotate, watchdog-canary, wax-calls-sync, zellij-ark

NIGHTLY PR MAINTENANCE
----------------------
**Status (authoritative): complete**

pr maintenance: 1 tick(s) across 1 of 1 tracked repositories on 2026-11-30; 6 PR(s) triaged, 6 merge candidate(s); 0 merge(s) attempted, 0 confirmed merged.
Metrics: bloodbank_events_published=2, bloodbank_events_skipped=0, merge_candidates=6, merges_attempted=0, merges_completed=0, merges_unconfirmed=0, noop_streak=0, prs_triaged=6, repos_tracked=1, repos_with_ticks=1, state_files_unusable=0, ticks_failed=0, ticks_in_window=1, ticks_noop=0
Caveats:
  pr-crusher activity is read from its durable state, not Candystore: its Bloodbank publisher has been observed disabled, so absence of PR events on the bus does not mean absence of PR activity
  2 pr-crusher lifecycle event(s) did reach Bloodbank
Detail:
  window: 2026-11-30T05:00:00Z .. 2026-12-01T05:00:00Z for 2026-11-30 (America/New_York)
  state directory: /home/delorenj/.local/state/pr-crusher
  === delorenj/mcp-server-trello (git-github.com-delorenj-mcp-server-trello.git-7bef4efbe7ba8cc5) ===
    noop streak at the end of the window: 0
    tick 136 tick-000136-20261130T080000.519526Z completed=2026-11-30T08:01:05.653481Z provider=opencode provider_status=complete result_status=complete success=True automerge=False
      PR #111 ci=False coverage=False grade=good disposition=keep mergeable=False draft=False threads_resolved=False head=e2e916a115af
      PR #121 ci=False coverage=False grade=good disposition=keep mergeable=False draft=False threads_resolved=False head=eba24f4c90e5
      PR #119 ci=False coverage=False grade=good disposition=keep mergeable=False draft=False threads_resolved=False head=b9ab4868523e
      PR #123 ci=False coverage=False grade=good disposition=keep mergeable=False draft=False threads_resolved=False head=0f73d0c862f0
      PR #118 ci=False coverage=False grade=good disposition=keep mergeable=False draft=False threads_resolved=False head=a55fb99a3ed9
      PR #115 ci=False coverage=False grade=good disposition=keep mergeable=False draft=False threads_resolved=False head=4b051923b344
      merge gate PR #111 allowed=False attempted=False reasons: automerge disabled; review threads are not resolved; CI is not successful; coverage is not holding; candidate is not mergeable
      merge gate PR #121 allowed=False attempted=False reasons: automerge disabled; review threads are not resolved; CI is not successful; coverage is not holding; candidate is not mergeable
      merge gate PR #119 allowed=False attempted=False reasons: automerge disabled; review threads are not resolved; CI is not successful; coverage is not holding; candidate is not mergeable
      merge gate PR #123 allowed=False attempted=False reasons: automerge disabled; review threads are not resolved; CI is not successful; coverage is not holding; candidate is not mergeable
      merge gate PR #118 allowed=False attempted=False reasons: automerge disabled; review threads are not resolved; CI is not successful; coverage is not holding; candidate is not mergeable
      merge gate PR #115 allowed=False attempted=False reasons: automerge disabled; review threads are not resolved; CI is not successful; coverage is not holding; candidate is not mergeable
      summary: Completed one analysis-only tick for delorenj/mcp-server-trello using only the supplied evidence. All six PRs are substantive keeps; none is verified merge-ready. Prioritize #111 for its narrowly scoped process-lifecycle fix. No tools, mutations, tests, or external verification were performed; auto-merge remains disabled.
      note: PR #111: provisional grade good; highest-priority follow-up. Storing and unref'ing the cleanup interval directly addresses the reported event-loop leak, with focused tests for unref and idempotent cleanup. The independent reproduction in the supplied comment strengthens the reported impact but is not a reproduction performed during this tick. No actionable correctness defect identified in the supp... (clipped from 410 chars)
      note: PR #121: provisional grade good. Extends existing tools rather than adding a tool slot, preserves omitted-cover behavior, and centralizes attachment query configuration. Tests cover cover assignment, clearing, omission, and several attachment paths. Follow-up: add explicit setCover:false coverage and forwarding tests through the client/tool handlers, including local-file uploads. No confirmed corr... (clipped from 450 chars)
      note: PR #119: provisional grade good, with strong workflow value from decoding and naming Power-Up data without per-card reads. P2 correctness finding at src/power-ups.ts:44: fallback keys are not checked for collisions. If plugin A's name equals plugin B's idPlugin, A occupies that key; B then falls back to the same idPlugin and overwrites A. Multiple records for one plugin can also overwrite the fall... (clipped from 538 chars)
      note: PR #123: provisional grade good. Cross-board discovery removes repeated list scans, and the supplied diff applies a post-search workspace filter. Follow-up: test workspace restriction together with explicit boardId, disallowed-board results, and listBoards failure. The supplied evidence does not include formatCardListResponse's implementation, so preservation of board/list metadata through the fin... (clipped from 450 chars)
      note: PR #118: provisional grade good. The documentation addresses concrete credential-onboarding confusion. In the supplied README diff, step 5 says to replace YOUR_API_KEY but displays only the bare authorization endpoint. The evidence contains credential redactions, so this may reflect evidence sanitization rather than the actual source. The runner or maintainer should verify that the real instructio... (clipped from 507 chars)
      note: PR #115: provisional grade good. A small existing-tool extension eliminates a follow-up position update. No automated regression tests are added for single creation, batch forwarding, or omitted pos. The new schemas accept arbitrary strings and nonpositive numbers despite documenting top/bottom or positive numbers; narrow validation and add boundary tests. The supplied Copilot review raises the sa... (clipped from 453 chars)
      note: Review-thread gap, all six PRs: review-thread resolution data is absent. Empty reviews/comments arrays do not establish that all threads are resolved. threads_resolved is therefore false for every candidate, meaning not verified satisfied.
      note: Coverage gap, all six PRs: measured head-specific coverage and comparison against the enforced baseline are absent. #121 changes threshold literals, but those values are configuration, not independently measured results. Author-reported test outcomes are not runner-verified coverage. coverage is false for every candidate.
      note: Required-check completeness gap, all six PRs: the required-check policy and complete head-bound results are not supplied. #115 has a successful Test + coverage gate in the evidence; all six have successful GitGuardian checks. These observations do not establish that every required check passed. ci is conservatively false for every candidate.
      note: Mergeability gap, all six PRs: mergeable is UNKNOWN in the evidence. Candidate mergeable is false to indicate that this gate is not verified satisfied, not that a conflict has been established.
      note: Approval gap: #123, #121, #119, #118, and #111 report REVIEW_REQUIRED with no supplied approvals. #115 has an empty reviewDecision and only a COMMENTED review. No approval requirement is established as satisfied. All six PRs are explicitly non-draft.
      note: All grades are provisional evidence-only assessments; full surrounding-code conventions, execution results, and live merge gates were not inspected. The runner owns durable state, resume-marker comparison, no-op accounting, and result persistence. No snapshot or result file was written.

DAILY REPORT AND DELIVERY HEALTH
--------------------------------
**Status (authoritative): complete**

report-delivery: DELIVERY DEGRADED -- 1 of 7 due day(s) in 2026-11-24..2026-11-30 have no valid published report (1 invalid); 4 day(s) are archived with no completion event in Candystore -- event publication failed. 6 of 7 due days delivered over 2026-11-24..2026-11-30 (1 gap(s)); 2 completion event(s), 4 archive/event disagreement(s); delivered streak 0.
Metrics: archive_event_disagreements=4, archive_readable=True, candystore_reachable=True, consecutive_delivered_streak=0, days_archive_without_event=4, days_checked=7, days_delivered=6, days_event_without_archive=0, days_in_progress=0, days_invalid=1, days_missing=0, days_unpublished_but_archived=0, days_unreadable=0, delivery_gaps=1, delivery_health=degraded, events_found=2, lookback_days=7
Caveats:
  DELIVERY DEGRADED: 1 of 7 due day(s) in 2026-11-24..2026-11-30 have no valid published report (1 invalid)
  DELIVERY DEGRADED: 4 day(s) are archived with no completion event in Candystore -- event publication failed
  DISAGREEMENT 2026-11-26 archived-but-never-published (archive-without-event): a valid report is published but no reporting.report.completed event reached Candystore -- event publication failed, so nothing downstream can see this report
  DISAGREEMENT 2026-11-27 archived-but-never-published (archive-without-event): a valid report is published but no reporting.report.completed event reached Candystore -- event publication failed, so nothing downstream can see this report
  DISAGREEMENT 2026-11-28 archived-but-never-published (archive-without-event): a valid report is published but no reporting.report.completed event reached Candystore -- event publication failed, so nothing downstream can see this report
  DISAGREEMENT 2026-11-29 archived-but-never-published (archive-without-event): a valid report is published but no reporting.report.completed event reached Candystore -- event publication failed, so nothing downstream can see this report
Detail:
  window 2026-11-24..2026-11-30 (7 days), report_date 2026-11-30
  delivery health degraded: 1 of 7 due day(s) in 2026-11-24..2026-11-30 have no valid published report (1 invalid); 4 day(s) are archived with no completion event in Candystore -- event publication failed
  archive /home/delorenj/.local/state/delonet-daily-report/archive: readable
  candystore http://127.0.0.1:8683 type=bloodbank.reporting.report.completed: reachable
  2026-11-24 delivered events=1 claimed=partial generation=64ec02b85685404a8b40b640725e8a99
  2026-11-25 delivered events=1 claimed=partial generation=764b9e7b835746c2aefb12b4c112ae44
  2026-11-26 delivered events=0 cross_check=archived-but-never-published generation=f8c292b699524dce9c86abda47d3a2a9
  2026-11-27 delivered events=0 cross_check=archived-but-never-published generation=b9200c31d05946e0a7f0e886eda70ced
  2026-11-28 delivered events=0 cross_check=archived-but-never-published generation=2ee3114680af46daa72172ce1713c641
  2026-11-29 delivered events=0 cross_check=archived-but-never-published generation=7f774ee1ef784244ad01a65e21078689
  2026-11-30 invalid events=0 generation=74a5858caca74293aa68b35d40f71d0e reason=published report status is 'failed': required section(s) dev-activity did not run, so the report the operator asked for was not produced
  DISAGREEMENT 2026-11-26 archived-but-never-published (archive-without-event): a valid report is published but no reporting.report.completed event reached Candystore -- event publication failed, so nothing downstream can see this report
  DISAGREEMENT 2026-11-27 archived-but-never-published (archive-without-event): a valid report is published but no reporting.report.completed event reached Candystore -- event publication failed, so nothing downstream can see this report
  DISAGREEMENT 2026-11-28 archived-but-never-published (archive-without-event): a valid report is published but no reporting.report.completed event reached Candystore -- event publication failed, so nothing downstream can see this report
  DISAGREEMENT 2026-11-29 archived-but-never-published (archive-without-event): a valid report is published but no reporting.report.completed event reached Candystore -- event publication failed, so nothing downstream can see this report

AGENT TURN FACTS
----------------
**Status (authoritative): complete**

On 2026-11-30 agents produced 1445 annotated turn(s) across 22 project(s); busiest: lost-things-forge (385), greeninbetween (292), earshot (192), and 19 more. 1280 turn(s) reported a blocker.
Metrics: annotated_turns=1445, avg_signal=0.873, candystore_reachable=True, candystore_url=http://127.0.0.1:8683, low_signal_turns=0, projects=22, turns_with_blockers=1280
Detail:
  33god: 27 turns, top actions: reply, committed, landed
  bb: 3 turns, top actions: verified, Stopped, Read-only reconciliation
  candybar: 3 turns, top actions: Recorded Candystore’s reviewed source-readiness handback, updated its existing durable handback, await
  candystore: 9 turns, top actions: reviewed source, reviewed_source_landed_and_pushed, reviewed candidate
  client-portal: 1 turns, top actions: finalized
  delodocs: 1 turns, top actions: wrote
  earshot: 192 turns, top actions: reply, Sent, review
  flume: 10 turns, top actions: reviewed, Recorded the readiness delta, landed
  greeninbetween: 292 turns, top actions: Send refused, Sent, reply
  gruvato: 67 turns, top actions: Sent continuation, Sent nothing, refreshed
  holocene: 109 turns, top actions: Send refused, reply, Sent nothing
  infra: 55 turns, top actions: review, committed, reply
  james-brennan: 7 turns, top actions: closed, live, holding it back
  lost-things-forge: 385 turns, top actions: Sent, review, Sent a nudge
  mobile-deploy-hub: 11 turns, top actions: review, Posted one concrete question, approve_checkpoint_only
  pjangler: 23 turns, top actions: review, triaged, Verified the receipt
  px: 3 turns, top actions: Recorded the split, requires, triaged
  storefront: 4 turns, top actions: deployed, amended candidate, changes_requested
  tolt: 94 turns, top actions: reply, review, handoff
  tower-of-lost-things: 26 turns, top actions: pushed_checkpoint_not_landed, pushed, Reviewed TOLT-289
  transcription-queue: 1 turns, top actions: landed
  unknown: 122 turns, top actions: watch, waiting, scanned
  tolt: BLOCKED - no failures
  gruvato: BLOCKED - the Play store listing
  gruvato: BLOCKED - publication and operator-only actions parked
  unknown: BLOCKED - vendor clock outside Candybar; migration or exception requires operator authorization, left unchanged
  lost-things-forge: BLOCKED - both implementation slots are occupied
  earshot: BLOCKED - operator-only, blocked, or owned by other active sessions
  lost-things-forge: BLOCKED - TOLT-286
  greeninbetween: BLOCKED - First disposable PostgreSQL run exhausted the reviewer's 30-connection limit
  tolt: BLOCKED - supported intake-classification route is not installed
  gruvato: BLOCKED - the hub dry run with `--play`
  gruvato: BLOCKED - publication and operator-only actions parked
  lost-things-forge: BLOCKED - no unblocked Forge work identified
  lost-things-forge: BLOCKED - 24 tickets with no scope label
  lost-things-forge: BLOCKED - publication holds on TOLT-286 and TOLT-254
  gruvato: BLOCKED - the site is live
  tolt: BLOCKED - missing
  greeninbetween: BLOCKED - no hold/review labels
  lost-things-forge: BLOCKED - Backlog scope details
  lost-things-forge: BLOCKED - publication hold
  earshot: BLOCKED - all remaining work is operator-only or outside this pane’s scope
  lost-things-forge: BLOCKED - publication holds
  lost-things-forge: BLOCKED - Done
  lost-things-forge: BLOCKED - real register and public-catalog receipt
  lost-things-forge: BLOCKED - publication holds on TOLT-286 and TOLT-254
  lost-things-forge: BLOCKED - Parent landing gate and closure
  lost-things-forge: BLOCKED - unresolved blocking dependency
  lost-things-forge: BLOCKED - TOLT-286
  lost-things-forge: BLOCKED - TOLT-290
  lost-things-forge: BLOCKED - publication holds
  tower-of-lost-things: BLOCKED - Dated native-launch test fixture expired under production retention
  lost-things-forge: BLOCKED - the separate TOLT-291 game-test blocker
  lost-things-forge: BLOCKED - Parent final integrated gates
  lost-things-forge: BLOCKED - publication holds on TOLT-286 and TOLT-254
  tolt: BLOCKED - Registration and publication were not performed; TOLT-290’s separate prerequisite remains
  lost-things-forge: BLOCKED - Parent-owned final broad gates, source landing and PM landing-gate verification before closure.
  infra: BLOCKED - INFR-186
  tolt: BLOCKED - []
  infra: BLOCKED - zero matching rows and zero D1 writes
  tolt: BLOCKED - Initial reviewed landing failed at live Plane read after the temporary fixture server stopped
  lost-things-forge: BLOCKED - stale block
  tolt: BLOCKED - unbounded red gate
  infra: BLOCKED - []
  lost-things-forge: BLOCKED - TOLT-286
  lost-things-forge: BLOCKED - review runs
  greeninbetween: BLOCKED - Public unsalted fingerprints disclose guessable pending strokes
  infra: BLOCKED - Source verdict only; no merge/deploy approval, fresh live calls, provider writes or pause/resume. Receipt not uploaded; parent will consolidate.
  lost-things-forge: BLOCKED - quality review
  lost-things-forge: BLOCKED - Initial test launch failed before execution because the disposable clone's mise configuration was untrusted
  unknown: BLOCKED - vendor clock outside Candybar; migration or exception requires operator authorization
  earshot: BLOCKED - Startup reconciliation signs retained previous-bucket history under a new protected enrollment
  lost-things-forge: BLOCKED - publication holds
  earshot: BLOCKED - operator-only or outside the agent’s scope
  infra: BLOCKED - Parent awaits independent re-review before landing
  unknown: BLOCKED - form requires two facts I won’t guess
  lost-things-forge: BLOCKED - Both forge slots are full
  lost-things-forge: BLOCKED - review holds no slot
  infra: BLOCKED - Malformed manifest disables moderation of all existing public links
  infra: BLOCKED - Independent source review is pending
  lost-things-forge: BLOCKED - spec review is still running
  tower-of-lost-things: BLOCKED - Native-launch owner must diagnose the reproducible acknowledgement failure
  tower-of-lost-things: BLOCKED - Two contract tests: contracts/capabilities.json is stale against the fresh TOLT-289 secret-win coverage description.
  lost-things-forge: BLOCKED - spec re-review hasn't finished yet
  lost-things-forge: BLOCKED - landing gates
  lost-things-forge: BLOCKED - publication holds on TOLT-286 and TOLT-254
  infra: BLOCKED - pause-state drift requires parent review
  lost-things-forge: BLOCKED - nonblocking note about partially obscured flame tips
  lost-things-forge: BLOCKED - one superseded commit is waived
  infra: BLOCKED - Wrangler dry-run reported a module-rule fallthrough warning and used placeholder bindings
  lost-things-forge: BLOCKED - Both forge worker slots are in use
  lost-things-forge: BLOCKED - avoid duplicate turns
  earshot: BLOCKED - Kotlin could not write to read-only /tmp
  unknown: BLOCKED - vendor clock outside Candybar; migration or exception requires operator authorization, left unchanged
  lost-things-forge: BLOCKED - PM turns are still running
  lost-things-forge: BLOCKED - publication holds
  gruvato: BLOCKED - app polish build is still the only agent working
  earshot: BLOCKED - operator-only or owned by active sessions/PM
  gruvato: BLOCKED - operator-only actions
  infra: BLOCKED - owner file only accepts two-character aliases
  earshot: BLOCKED - Done
  lost-things-forge: BLOCKED - Both forge slots are still taken
  unknown: BLOCKED - vocabulary
  lost-things-forge: BLOCKED - Krebs dispatch and publication holds
  tolt: BLOCKED - Parent authorization and verification of source-main landing, then the exact-SHA Secret Win landed gate
  tolt: BLOCKED - two consecutive green full gates were not achieved
  lost-things-forge: BLOCKED - Krebs has a free slot
  gruvato: BLOCKED - og.png and its two alt-text lines show the old player, and the redesigned app isn't on Play Alpha yet
  lost-things-forge: BLOCKED - without duplicating turns
  lost-things-forge: BLOCKED - The repair isn't finished
  lost-things-forge: BLOCKED - existing turn has ended
  earshot: BLOCKED - the framing is the only work in my scope that isn't
  earshot: BLOCKED - unblocked
  gruvato: BLOCKED - kit-emulator playtest still has to pass on the current main
  tolt: BLOCKED - QUALITY review is separate and pending
  lost-things-forge: BLOCKED - neither slot is free
  tolt: BLOCKED - TOLT-291
  tolt: BLOCKED - AC5 private-origin Foundry landing/readback, AC6 full heavy gate and independent quality review, and AC7 main landing and Forge handoff remain unverified
  gruvato: BLOCKED - Site deploy stays gated
  tolt: BLOCKED - full TOLT-291 acceptance remains HOLD
  unknown: BLOCKED - Terminal B
  lost-things-forge: BLOCKED - Both reviews of `f06bb93` failed
  lost-things-forge: BLOCKED - review coverage
  lost-things-forge: BLOCKED - production hold
  lost-things-forge: BLOCKED - without disturbing active work or publication holds
  greeninbetween: BLOCKED - owned work is complete, CI is green, and remaining work belongs to the PM
  lost-things-forge: BLOCKED - Both forge worker slots are taken
  lost-things-forge: BLOCKED - catalog race
  lost-things-forge: BLOCKED - Changes to catalog history do not invalidate a cached inventory when the current catalog bytes are unchanged
  lost-things-forge: BLOCKED - failed quality review
  lost-things-forge: BLOCKED - secret_win_backlog.py:53-83
  lost-things-forge: BLOCKED - Both forge worker slots are full
  lost-things-forge: BLOCKED - PM landing ownership and publication holds
  tower-of-lost-things: BLOCKED - Independent perceptual review and exact-candidate review binding are pending; parser-fixture review is not creative approval.
  lost-things-forge: BLOCKED - PM's TOLT-213 turn
  unknown: BLOCKED - None blocking for QUALITY
  tolt: BLOCKED - Coverage remains unverified pending separate QUALITY review and parent assembly
  greeninbetween: BLOCKED - owned work is complete, CI is green, and remaining work belongs to the PM
  unknown: BLOCKED - local:systemd:system:update-notifier-download.timer
  lost-things-forge: BLOCKED - keep review watches running, continue unblocked work, preserve holds, and avoid duplicate workers
  lost-things-forge: BLOCKED - publication holds on TOLT-286 and TOLT-254
  lost-things-forge: BLOCKED - publication holds on TOLT-286 and TOLT-254
  earshot: BLOCKED - EARS-87 already has an active PM turn
  greeninbetween: BLOCKED - owned work is complete, CI is green, and remaining work belongs to the PM
  lost-things-forge: BLOCKED - Neither TOLT-213 review has finished
  lost-things-forge: BLOCKED - PM-owned landing
  unknown: BLOCKED - secure payment access to Bitwarden is unavailable in this session
  lost-things-forge: BLOCKED - nothing else is unblocked
  lost-things-forge: BLOCKED - review-status check
  tolt: BLOCKED - TOLT-291
  tolt: BLOCKED - kept running terminal 5 times without making progress
  lost-things-forge: BLOCKED - nothing is ready to land or close yet
  lost-things-forge: BLOCKED - game slot
  lost-things-forge: BLOCKED - lifecycle:triaged
  tolt: BLOCKED - full_gate
  lost-things-forge: BLOCKED - triage TOLT-291 if still untriaged
  earshot: BLOCKED - ControllerIdle.await fixed point is unsound for io chains deeper than 2
  earshot: BLOCKED - asyncio.Lock
  unknown: BLOCKED - GitHub queued the optional image workflow despite a temporary disable
  lost-things-forge: BLOCKED - Both forge slots are taken by workers Krebs dispatched
  lost-things-forge: BLOCKED - avoid duplicate PM turns
  lost-things-forge: BLOCKED - forge publication deadlock
  lost-things-forge: BLOCKED - publication hold
  tolt: BLOCKED - writer-capability blocker
  tolt: BLOCKED - MOBI-57’s agent touch-control route
  tower-of-lost-things: BLOCKED - Native test hardcodes observed_at=2026-11-01T00:00:00Z against a current-clock ledger with 30-day retention. It expired at 2026-12-01T00:00:00Z. Native source, timestamps, clocks and assertions were not edited; parent must route this fixture-clock defect to its owner
  lost-things-forge: BLOCKED - the Forge publication receipt is still missing
  tolt: BLOCKED - TOLT-283
  lost-things-forge: BLOCKED - TOLT-290, Forge:
  lost-things-forge: BLOCKED - TOLT-290 — Forge:
  tolt: BLOCKED - Another active board-driver lease
  lost-things-forge: BLOCKED - watch runs
  earshot: BLOCKED - EARS-87 already has an active PM turn
  tolt: BLOCKED - TOLT-283
  lost-things-forge: BLOCKED - the Forge publication receipt is still missing
  gruvato: BLOCKED - the site goes live only after the redesigned app build is on Play Alpha and og.png is regenerated (S5)
  tolt: BLOCKED - unresolved blocking dependency
  lost-things-forge: BLOCKED - TOLT-289
  lost-things-forge: BLOCKED - publication deadlock
  lost-things-forge: BLOCKED - Neither ticket is stalled
  lost-things-forge: BLOCKED - terminal_117
  lost-things-forge: BLOCKED - Coordinate canonical digest-bound receipt/frame references while preserving logical evidence roles, provenance, review binding, and Forge’s immutable preflight/SHA push. Whitespace-only serialization changes are not a production repair.
  gruvato: BLOCKED - Site deploy gate stays on
  gruvato: BLOCKED - deploy gate
  earshot: BLOCKED - the S26 is only for post-deploy checks
  lost-things-forge: BLOCKED - unblocked
  greeninbetween: BLOCKED - owned work is complete, CI is green, and remaining work belongs to the PM
  lost-things-forge: BLOCKED - both forge slots are taken by tickets that are now waiting on decisions
  lost-things-forge: BLOCKED - publication holds
  tolt: BLOCKED - production receipt conflict requires parent decision
  lost-things-forge: BLOCKED - receipt clash
  greeninbetween: BLOCKED - iPad
  gruvato: BLOCKED - finish independent checks
  lost-things-forge: BLOCKED - TOLT-286
  lost-things-forge: BLOCKED - stalled-retry
  tolt: BLOCKED - Pending two complete frozen-candidate full gates; not run by reviewer.
  holocene: BLOCKED - HOLOC-70 requires an explicit operator Send click
  greeninbetween: BLOCKED - owned work is complete, CI is green, and remaining work belongs to the PM and active workers
  lost-things-forge: BLOCKED - no send
  lost-things-forge: BLOCKED - test failure
  lost-things-forge: BLOCKED - the Forge worker finishes
  tolt: BLOCKED - git commit --only with the exact owned guidance path returned exit 128: fatal: cannot do a partial commit during a merge. Stopped without a whole-index commit, broader staging, abort, reset, rebase or push. Merge remains in progress with no unresolved conflicts.
  unknown: BLOCKED - local:systemd:system:update-notifier-download.timer
  lost-things-forge: BLOCKED - active merge worker and bounded watch are running
  lost-things-forge: BLOCKED - merge conflict
  greeninbetween: BLOCKED - owned work is complete, CI passed, and remaining work belongs to the PM
  greeninbetween: BLOCKED - nothing
  lost-things-forge: BLOCKED - the Forge publication receipt isn't in
  earshot: BLOCKED - Both regression tests accept crashed background workers as success. Injected waiter and hammer failures produced pytest exit 0 with warnings.
  tolt: BLOCKED - no unfinished authorized work named
  greeninbetween: BLOCKED - POOL-196
  lost-things-forge: BLOCKED - verification depends on active landing work
  greeninbetween: BLOCKED - server CI
  greeninbetween: BLOCKED - avoid duplicate dispatch
  lost-things-forge: BLOCKED - TOLT-283 is still being landed by the PM's existing turn (`e1a3fbb1`). It has to reach `origin/main` and pass its landing check before I can close it
  gruvato: BLOCKED - GRUV-247: reviewed the teacher-copy and Emma-note task. It depends on S4, whose completion is unverified
  tolt: BLOCKED - no unfinished work named
  greeninbetween: BLOCKED - terminal_123
  lost-things-forge: BLOCKED - the worker doing the landing and Forge publication hasn't handed back
  lost-things-forge: BLOCKED - Parent final integrated gates, landing and landed verification
  tolt: BLOCKED - no
  greeninbetween: BLOCKED - existing watch is running
  earshot: BLOCKED - not a "Needs Jarad" blocker
  lost-things-forge: BLOCKED - the worker doing the final landing and Forge registration (`deleg_95edd28e`) is still running, and `origin/main` doesn't have the fix yet
  lost-things-forge: BLOCKED - terminal_117
  earshot: BLOCKED - phone deployment
  lost-things-forge: BLOCKED - nothing is ready to land or close yet
  earshot: BLOCKED - Raw-editor bypass after both publication and rollback failure remains explicitly excluded
  earshot: BLOCKED - avoid duplicating workers
  lost-things-forge: BLOCKED - Parent must run final integrated full gates, land source and verify mise run landed before closure
  lost-things-forge: BLOCKED - nothing else is unblocked
  lost-things-forge: BLOCKED - both reviews must pass
  tolt: BLOCKED - AGENTS.md
  lost-things-forge: BLOCKED - Neither worker has handed back yet
  greeninbetween: BLOCKED - Krebs's 30-minute quiet window
  greeninbetween: BLOCKED - without duplicating a turn
  earshot: BLOCKED - EARS-52
  earshot: BLOCKED - publication and spending parked
  lost-things-forge: BLOCKED - terminal_117
  earshot: BLOCKED - cycles and modules are disabled
  greeninbetween: BLOCKED - POOL-195
  greeninbetween: BLOCKED - avoiding duplicate PM turns
  lost-things-forge: BLOCKED - the quality review judged every consecutive frame rather than watching continuous playback
  lost-things-forge: BLOCKED - no
  lost-things-forge: BLOCKED - TOLT-286
  lost-things-forge: BLOCKED - Backlog triage
  earshot: BLOCKED - Raw editor bypass remains explicitly excluded and nonblocking
  lost-things-forge: BLOCKED - PASS
  gruvato: BLOCKED - workflows are still running, and the parked items require Jarad
  greeninbetween: BLOCKED - PM was active on the ticket 24 minutes earlier
  gruvato: BLOCKED - both change the Count-in keys in the settings sheet
  gruvato: BLOCKED - Jarad
  earshot: BLOCKED - Physical hearing and actual login/lock/suspend/logout remain explicitly unproved
  earshot: BLOCKED - Exact checkpoint requires parent-supervised independent re-review before landing; no independent approval is claimed
  gruvato: BLOCKED - site deploy waits on purpose
  greeninbetween: BLOCKED - hand delivery evidence to the PM
  unknown: BLOCKED - local:systemd:system:update-notifier-download.timer
  lost-things-forge: BLOCKED - TOLT-286
  greeninbetween: BLOCKED - PM's to close
  lost-things-forge: BLOCKED - route recovery only if needed
  earshot: BLOCKED - no blocking link
  earshot: BLOCKED - review-held tickets do not block Krebs from advancing eligible Todo work
  greeninbetween: BLOCKED - deployment
  greeninbetween: BLOCKED - PM closes it
  lost-things-forge: BLOCKED - no repaired TOLT-283 commit yet
  lost-things-forge: BLOCKED - missing TOLT-283 reviews
  holocene: BLOCKED - HOLOC-70 requires an explicit operator Send click
  greeninbetween: BLOCKED - MacBook Air (`carries-macbook-air`) has to be awake and online with Tailscale running before iOS can ship
  lost-things-forge: BLOCKED - Neither handback has returned yet
  earshot: BLOCKED - Independent QUALITY delta rereview of this exact candidate remains required
  lost-things-forge: BLOCKED - the quality review passes
  tolt: BLOCKED - no
  lost-things-forge: BLOCKED - Completion callback at secret age 4.503143 seconds, after the full 4.5-second show
  greeninbetween: BLOCKED - MacBook Air (`carries-macbook-air`) has to be awake and online with Tailscale running before iOS can ship
  greeninbetween: BLOCKED - finish the existing deploy
  lost-things-forge: BLOCKED - review of timing fix `5e04723` hasn't finished
  greeninbetween: BLOCKED - lifecycle:blocked
  greeninbetween: BLOCKED - AC6 live before/after peak telemetry remains unavailable in stored events (stated in doc, not substituted)
  greeninbetween: BLOCKED - missing integration delta is the regression, its UID and CI registration
  earshot: BLOCKED - Q-DOC-1
  greeninbetween: BLOCKED - MacBook Air (`carries-macbook-air`) has to be awake and online with Tailscale running before iOS can ship
  greeninbetween: BLOCKED - finish the existing deploy chain, verify and post evidence; park only the offline Mac, then continue unblocked work
  greeninbetween: BLOCKED - PASS
  lost-things-forge: BLOCKED - TOLT-286
  greeninbetween: BLOCKED - numeric_evidence
  lost-things-forge: BLOCKED - verify landing and Forge receipt before closing
  lost-things-forge: BLOCKED - bounded watch is running and continuations are queued
  greeninbetween: BLOCKED - no
  tolt: BLOCKED - required full gates remain unverified
  greeninbetween: BLOCKED - MacBook Air (`carries-macbook-air`) has to be awake and online with Tailscale running before iOS can ship
  holocene: BLOCKED - HOLOC-70 requires an explicit operator Send click
  earshot: BLOCKED - QR1
  greeninbetween: BLOCKED - offline Mac
  tolt: BLOCKED - the high defect under criteria.3 must be repaired and protected by a child that ignores SIGTERM; then the frozen full gates must run
  earshot: BLOCKED - reviewer Control contract omitted channels (EARSHOT_RELAY_CHANNELS default 'phone', 'replies' reserved)
  tolt: BLOCKED - no unfinished authorized work is named
  greeninbetween: BLOCKED - MacBook Air (`carries-macbook-air`) has to be awake and online with Tailscale running
  greeninbetween: BLOCKED - evidence handoff
  lost-things-forge: BLOCKED - bounded watch is running and
  holocene: BLOCKED - HOLOC-70 requires an explicit operator Send click
  greeninbetween: BLOCKED - MacBook Air (`carries-macbook-air`) still needs to be awake and online with Tailscale running
  greeninbetween: BLOCKED - offline Mac
  earshot: BLOCKED - R4
  lost-things-forge: BLOCKED - the TOLT-286 timing repair finishes
  lost-things-forge: BLOCKED - rejected candidate stays unlanded
  greeninbetween: BLOCKED - MacBook Air (`carries-macbook-air`) is offline
  greeninbetween: BLOCKED - offline Mac
  lost-things-forge: BLOCKED - REQUEST_CHANGES
  greeninbetween: BLOCKED - Mac is offline
  lost-things-forge: BLOCKED - Git-quoted Unicode paths bypass classification. Oversized add/delete ancestry passed the full canonical pack landing CLI and exact CI block with introduced_count=0.
  lost-things-forge: BLOCKED - spec review
  lost-things-forge: BLOCKED - quality handback
  earshot: BLOCKED - PM's independent reviews of both new candidates are still running
  lost-things-forge: BLOCKED - Git-quoted paths bypass budget, duplicate and history checks; actual landing pushed oversized add/delete ancestry to a private origin.
  greeninbetween: BLOCKED - Per-frame disable/re-enable cancels readiness and leave presses spanning frames
  tolt: BLOCKED - terminal_1
  earshot: BLOCKED - Jarad
  greeninbetween: BLOCKED - Mac build machine dropped off the network
  greeninbetween: BLOCKED - nothing
  greeninbetween: BLOCKED - land reviewed CI fixes
  gruvato: BLOCKED - red metronome browser test
  greeninbetween: BLOCKED - the S26 phone
  greeninbetween: BLOCKED - no
  tolt: BLOCKED - no
  greeninbetween: BLOCKED - Quality review
  greeninbetween: BLOCKED - nothing
  earshot: BLOCKED - []
  lost-things-forge: BLOCKED - TOLT-286
  greeninbetween: BLOCKED - cycle
  greeninbetween: BLOCKED - quality reviewer
  earshot: BLOCKED - no new candidate ready for review
  lost-things-forge: BLOCKED - the review passes
  earshot: BLOCKED - owner-only items parked
  tolt: BLOCKED - no
  greeninbetween: BLOCKED - the iOS build on the Mac runner
  lost-things-forge: BLOCKED - the forge PM turn that owns TOLT-283 is still running
  greeninbetween: BLOCKED - lifecycle:blocked
  lost-things-forge: BLOCKED - TOLT-286
  lost-things-forge: BLOCKED - otherwise replenish independent Backlog through the owning PM without duplicating active work
  greeninbetween: BLOCKED - Local review only. The original FAIL report was preserved; no application edits, board writes, publication, or ticket closure.
  lost-things-forge: BLOCKED - the PM conversation that has TOLT-286 is still mid-turn
  greeninbetween: BLOCKED - no publication, application edits, or board writes were made
  greeninbetween: BLOCKED - nothing for Jarad to do
  unknown: BLOCKED - local:unknown:hermes:earshot-pm:b0a35860840f
  lost-things-forge: BLOCKED - route the authorized timing repair through the existing PM now, preserve active workers, and continue review and landing as handbacks arrive
  greeninbetween: BLOCKED - Independent reviews of the new candidate remain pending
  lost-things-forge: BLOCKED - the Wrecking Ball Alley timing fix hasn't started
  earshot: BLOCKED - Both slots are held by the live turns above
  earshot: BLOCKED - nudge to check completed handbacks
  lost-things-forge: BLOCKED - Pack SPEC remains REJECTED
  lost-things-forge: BLOCKED - the Wrecking Ball Alley v1 timing fix
  tolt: BLOCKED - the-wrecking-ball-alley@1 still has an authentic SPEC REJECT for late completion cutting off the Secret Win. No gameplay repair or publication was attempted.
  greeninbetween: BLOCKED - quality review
  tolt: BLOCKED - unrelated gate investigation is complete and handed off, with no pending question or authorized work to resume
  greeninbetween: BLOCKED - AC1: Reversing direction within a gesture can make momentum continue opposite the final finger motion. touch_scroll.gd:228-240 retains pre-reversal samples; lines 264-279 derive velocity from the full window. A viewport-input reproduction moved down 30 px before release, yet the scroll coasted upward another 90 px.
  greeninbetween: BLOCKED - native/godot/ui/touch_scroll.gd:181-195
  greeninbetween: BLOCKED - quality review
  lost-things-forge: BLOCKED - TOLT-286
  greeninbetween: BLOCKED - Quality review
  lost-things-forge: BLOCKED - second independent code review rejected candidate
  greeninbetween: BLOCKED - another approval pause
  greeninbetween: BLOCKED - None blocking
  lost-things-forge: BLOCKED - rereview rejection
  greeninbetween: BLOCKED - Independent specification and quality reviews are pending. No playtest, device verification, push, merge, deploy or board write was performed.
  earshot: BLOCKED - Neither ticket has a review ready
  tolt: BLOCKED - unrelated gate investigation is complete and handed off
  greeninbetween: BLOCKED - review step
  lost-things-forge: BLOCKED - A blank Markdown \**Reviewer:\** field consumes the following heading as the reviewer name because the regex uses newline-matching whitespace
  lost-things-forge: BLOCKED - nothing
  lost-things-forge: BLOCKED - forge PM finishes TOLT-286
  lost-things-forge: BLOCKED - Nothing
  tolt: BLOCKED - verification finished, repair is already with the PM and assigned worker; no unblocked work named for this pane
  lost-things-forge: BLOCKED - nothing
  greeninbetween: BLOCKED - no agent input box available
  lost-things-forge: BLOCKED - no active owner remains
  unknown: BLOCKED - Google’s rule
  tolt: BLOCKED - automaticai/auto/fast didn't produce a reply this time, even after retries
  tolt: BLOCKED - no unblocked work named
  unknown: BLOCKED - one LinkedIn job alert from before the watermark
  earshot: BLOCKED - returned to Todo
  earshot: BLOCKED - Needs Jarad
  greeninbetween: BLOCKED - not implemented or shipped yet
  unknown: BLOCKED - penny-notify --help
  tolt: BLOCKED - The authentic exact-pack SPEC review REJECTS the-wrecking-ball-alley@1: a reachable late discovery is cut short by ordinary completion. The historical QUALITY record does not resolve that failure. No gameplay was changed; parent must choose the immutable-version repair route and obtain new independent verdicts.
  tolt: BLOCKED - closed test
  lost-things-forge: BLOCKED - PM turn has not ended
  lost-things-forge: BLOCKED - do not race an active PM
  earshot: BLOCKED - Krebs has released it twice
  greeninbetween: BLOCKED - iPad installation is still pending
  earshot: BLOCKED - owner-only asks parked
  lost-things-forge: BLOCKED - the required review found that finishing the building can cut the hidden celebration short, and the release evidence still hasn’t landed
  unknown: BLOCKED - one LinkedIn job alert, not actionable hiring mail
  lost-things-forge: BLOCKED - finishing the building can cut the hidden celebration short
  greeninbetween: BLOCKED - Play Games feature banner
  earshot: BLOCKED - R1
  lost-things-forge: BLOCKED - TOLT-284
  earshot: BLOCKED - Listener/editor/raw-writer defects are confirmed at the explicitly
  unknown: BLOCKED - state and log remain locally modified
  lost-things-forge: BLOCKED - waiting for that to finish so the two of us don't both land it
  lost-things-forge: BLOCKED - Parent owns full gates and landing
  ... showing 400 of 1302 detail lines

COVERAGE
--------
5 of 5 enabled sections completed.
No section is degraded.

| section | status | generated | fresh until | reason |
|---|---|---|---|---|
| dev-activity | complete | 2026-12-03T01:32:21.280740Z | 2026-12-04T01:32:21.280740Z | - |
| fleet-health | complete | 2026-12-03T01:32:21.288169Z | 2026-12-04T01:32:21.288169Z | - |
| pr-maintenance | complete | 2026-12-03T01:32:22.160644Z | 2026-12-04T01:32:22.160644Z | - |
| report-delivery | complete | 2026-12-03T01:32:22.284147Z | 2026-12-04T01:32:22.284147Z | - |
| turn-facts | complete | 2026-12-03T01:32:22.571750Z | 2026-12-04T01:32:22.571750Z | - |
Required: dev-activity (complete), report-delivery (complete).
Overall status partial is derived from the run manifest above, not asserted.

Run ddr-2026-11-30-e076ccf1 · generated 2026-12-03T01:32:22.602439Z · overall status: partial
