Daily Developer Report — 2026-11-29
Deterministic render — no narration (narrator could not start: [Errno 7] Argument list too long: '/home/delorenj/.local/bin/hermes'). Every status below was derived by the pipeline from files it read.

SUMMARY
-------
5 of 5 sections completed; report status partial. No narration this run (narrator could not start: [Errno 7] Argument list too long: '/home/delorenj/.local/bin/hermes').

Section detail follows below.

DEVELOPER ACTIVITY
------------------
**Status (authoritative): complete**

441562 events across 34 project(s) on 2026-11-29: 1043 session(s) started or ended, 159 decision(s), 29 committing session(s), 246 commit(s) across 10 of 10 configured repository(ies) read across all refs of each repository (225 on the checked-out branch, 21 only on other refs); peak 2026-11-29T11:00:00Z (31058 events).
Metrics: candystore_reachable=True, candystore_url=http://127.0.0.1:8683, commit_count=29, decision_count=159, event_count=441562, git_commit_count=246, git_commit_replays_collapsed=0, git_commits_off_head=21, git_commits_on_head=225, git_repos_failed=0, git_repos_logged=10, git_repos_missing=0, git_repos_no_commits=0, git_repos_with_off_head_commits=3, git_root_name_collisions=0, git_roots_active_in_events=6, git_roots_configured=10, git_roots_duplicated=0, git_roots_unread=0, git_roots_unusable=0, git_scope=all-refs, heatmap_read=True, peak_hour=2026-11-29T11:00:00Z, peak_hour_event_count=31058, project_count=34, projects_without_root=28, session_count=1043
Caveats:
  projects truncated: showing 20 of 35
  decisions truncated: showing 30 of 159
  operational events truncated: showing 20 of 48
  git scope is 'all-refs': every ref of each configured repository was read for 2026-11-29 -- branches, tags and fetched remote-tracking refs, excluding refs/stash, refs/notes/* -- not only the checked-out branch; work that exists only in a clone this host has not fetched is out of reach
  21 of 246 commit(s) are not reachable from their repository's checked-out branch (unmerged or otherwise off-HEAD work) and are counted here: james-brennan 11 of 18 (checked out: HEAD), pjangler 5 of 88 (checked out: main), bloodbank 5 of 21 (checked out: main)
  28 project(s) active in events have no configured project root, so no git log was read for them: 33god, bb, candybar, client-portal, deckard, delodocs, delonet, dresscode, and 20 more
Detail:
  === Events by CLI ===
    hermes                       257533
    unknown                      110487
    claude                        73421
    codex                           118
    reportctl                         2
    memory_performance_analyzer       1
  
  === Events by project ===
    unknown              296468
    phonograph            17020
    mobile-deploy-hub     16121
    candybar              13325
    holocene              13100
    greeninbetween        12765
    pjangler               6142
    lost-things-forge      5979
    earshot                5790
    bb                     5735
    tolt                   4808
    flume                  4213
    px                     4155
    genesis                3780
    transcription-queue    3775
    skillex                3275
    dresscode              3223
    gruvato                3003
    james-brennan          2818
    33god                  2471
    ... showing 20 of 35 projects
  
  === Decisions recorded ===
    [TOLT] TOLT-239: TOLT-239 accepted and landed on main: probe cleanup helper + generated test tokens, zero critical rescan findings; pre-existing test failure and review nits split to TOLT-271/TOLT-272
    [TOLT] TOLT-208: Close TOLT-208: Forge Secret Win lint and authoring requirements satisfied
    [TOLT] TOLT-265: Accepted TOLT-265 (source-only pack-repair validation route) into Todo, blocks-gated on TOLT-238 and TOLT-267; unstalled TOLT-267 to Todo
    [wingman] WING-8: Accept WING-8 backend delivery after independent technical review and verified ordinary landing
    [pilot] (no issue): Select concrete PX-36 wire-contract defaults for infra-pm agreement without enabling or implementing protected transport.
    [infra] INFR-178: Reuse the running provider source turn and existing gated fixture dependency; propose a workspace-wide protected snapshot protocol for Pilot rather than incomplete target-only guards.
    [navi] NAVI-56: NAVI-56 needs a scope ruling after exact-head gate failure; preserve reviewed pushed candidate without landing
    [HOLOC] HOLOC-81: Return HOLOC-81 for criterion 3: unrelated tool volume still truncates project aggregates
    [INFR] PX-36: Cancelled duplicate INFR-180 and retained Pilot's INFR-179 as the single isolated-fixture dependency for PX-36.
    [INFR] PX-36: Accepted PX-36's provider-owned follow-up as INFR-178 for the Plane guarded-mutation server seam and INFR-180 for the separately authorized isolated fixture.
    [pilot] PX-36: Hold PX-36 on existing provider implementation and isolated-verification dependency INFR-178; preserve PX-36 blocking FLUME-112.
    [VOXXY] VOXXY-8: Hold VOXXY-8 after review: provider-side local fix done, but delegated-responder and managed-worker reply-voice propagation require a Hermes-owner seam
    [pilot] (no issue): Accept and refine PX-36 for actual provider delivery and PX-40 for explicit relation replacement; both triaged Todo, PX-36 first.
    [phonograph] (no issue): Land independently reviewed release pipeline source; hold full acceptance for unresolved post-landing checks and real CI, staging, registry, route and rollback proof.
    [NAVI] NAVI-62: NAVI-62: land independently reviewed regression/evidence update; request reserved staging spend before real same-row deploy proof
    [flume] FLUME-90: Close resolved WING ownership blocker and remove obsolete FLUME-73 to FLUME-105 serialization
    [bloodbank] BB-72: Accept BB-72 into Todo at the front of the queue for Krebs dispatch
    [VOXXY] VOXXY-8: Accept VOXXY-8 into Todo for Krebs with existing local-only criteria
    [tolt] (no issue): Landed independently reviewed full-check-green Android billing bootstrap without inventing product ID or enabling purchase. Keep full ticket In Progress lifecycle:blocked for TOLT-128 bootstrap delivery and actual Play product verification; no app release/product creation performed.
    [flume] FLUME-112: Retain reviewed local Pilot refusal consumer; keep recovery blocked on open provider implementation intake PX-36
    [phonograph] PHONOGRAPH-41: Preserve independently reviewed M3 partial candidate remotely; hold physical qualification and keep M5 blocked
    [pilot] PX-37: Accept PX-37 independently reviewed local-only classification checkpoint without publication or protected-writer enablement
    [flume] FLUME-111: Land reviewed read-only PM observation slice; keep FLUME-111 blocked on actual provider follow-through
    [pjangler] PJAN-57: Accept bounded decomposed coverage for PJAN-57 evidence closeout and close Done after verified main landing
    [earshot] (no issue): Accept EARS-65 as a reviewed local-only implementation; scoped roles are isolated under explicit trusted provider administration, not containment of provider administrators.
    [bloodbank] (no issue): Hold BB-34 with needs-input for circular acceptance gate: accepted landed router source can unblock Forge adoption, but full BB-34 proof depends on that adoption; do not add reverse blocker or falsely close.
    [33god] 33GOD-145: Own AAI-74 dispatch-policy coordination on33GOD-145, held needs-input. Preserve intentional automaticai exclusion; no existing policy-compliant execution route verified. Require explicit owner disposition or evidence of existing authorization before a narrowly read-only investigation may be routed.
    [lost-things-forge] TOLT-72: Hold TOLT-72 on explicit TOLT-264 action-template and TOLT-265 game-admission dependencies
    [client-portal] AAI-74: Recover AAI-74 into the owned triaged queue with an explicit hold; preserve VOXXY-7 listening HOLD and request the platform's authorized dispatch path
    [AAI] AAI-74: Recover AAI-74 into the owned triaged queue with an explicit hold; preserve VOXXY-7 listening HOLD and request the platform's authorized dispatch path
    ... showing 30 of 159 decisions
  
  === Sessions that committed ===
    lost-things-forge (claude, 2 turns): 1 commit(s)
    deckard (claude, 2 turns): 1 commit(s)
    lasertoast-studios (claude, 8 turns): 3 commit(s)
    earshot (claude, 1 turns): 3 commit(s)
    lasertoast-studios (claude, 1 turns): 3 commit(s)
    mobile-deploy-hub (claude, 12 turns): 142 commit(s)
    holocene (claude, 1 turns): 5 commit(s)
    mobile-deploy-hub (claude, 0 turns): 1 commit(s)
    mobile-deploy-hub (claude, 1 turns): 3 commit(s)
    mobile-deploy-hub (claude, 1 turns): 4 commit(s)
    deckard (claude, 0 turns): 1 commit(s)
    greeninbetween (claude, 0 turns): 6 commit(s)
    flume (claude, 4 turns): 15 commit(s)
    mobile-deploy-hub (claude, 1 turns): 3 commit(s)
    mobile-deploy-hub (claude, 1 turns): 4 commit(s)
    mobile-deploy-hub (claude, 0 turns): 1 commit(s)
    mobile-deploy-hub (claude, 1 turns): 1 commit(s)
    mobile-deploy-hub (claude, 1 turns): 1 commit(s)
    mobile-deploy-hub (claude, 1 turns): 1 commit(s)
    mobile-deploy-hub (claude, 1 turns): 5 commit(s)
    mobile-deploy-hub (claude, 1 turns): 1 commit(s)
    mobile-deploy-hub (claude, 1 turns): 1 commit(s)
    mobile-deploy-hub (claude, 1 turns): 3 commit(s)
    mobile-deploy-hub (claude, 1 turns): 2 commit(s)
    mobile-deploy-hub (claude, 1 turns): 3 commit(s)
    mobile-deploy-hub (claude, 0 turns): 1 commit(s)
    mobile-deploy-hub (claude, 0 turns): 1 commit(s)
    33god (claude, 3 turns): 43 commit(s)
    mobile-deploy-hub (claude, 1 turns): 4 commit(s)
  
  === Operational notes ===
    [unknown] exited: Observed unmanaged container exit: gib-test-cockpit-bf2f21-nats-init status=exited exit_code=0 restart_policy=no compose_file=/home/delorenj/code/green-in-between/.worktrees/pool-191-land/admin/tests/compose.integration.yml
    [unknown] exited: Observed unmanaged container exit: gib-test-client-auth-21d2f0-nats-init status=exited exit_code=0 restart_policy=no compose_file=/home/delorenj/code/green-in-between/.worktrees/pool-191-land/server/tests/compose.test.yml
    [unknown] completed: (no detail)
    [unknown] started: (no detail)
    [unknown] updated: (no detail)
    [unknown] updated: (no detail)
    [unknown] updated: (no detail)
    [unknown] updated: (no detail)
    [unknown] updated: (no detail)
    [unknown] started: (no detail)
    [unknown] completed: (no detail)
    [unknown] started: (no detail)
    [unknown] exited: restarted container after HTTP 502 on https://plane.delo.sh/api/
    [unknown] updated: (no detail)
    [unknown] updated: (no detail)
    [unknown] updated: (no detail)
    [unknown] updated: (no detail)
    [unknown] updated: (no detail)
    [unknown] updated: (no detail)
    [unknown] updated: (no detail)
    ... showing 20 of 48 operational events
  
  === Git log by repository ===
  === 33GOD ===
    bff18bd feat(krebs/tp): plane create_board says whether it created the board (PJAN-172)
    8d1d447 overnight shelf: Earshot line follows the Hermes-first catalog tagline (EARS-53)
    a97a843 perf(tick): blocker state lookups use pilot's recent cache (planner reads, not guards)
    45b6fb3 perf(launch-pass): incremental board cache - sync template hermes-agent-template 23a73c8
    c8e3850 chore: advance pilot (Agent Session Plane user for agent sessions)
    ff3b275 chore(atlas): drift heal 2026-11-29 (moved evidence lines, re-render)
    eabeb9c chore: advance pilot, flume, bloodbank (px agent-session attribution, POOL-258)
    56cb29c feat(krebs): an unnamed lifecycle:blocked hold lapses after 3 quiet days
    ed86078 chore(submodule): track lifecycle declarations in components
    7424e7b chore(lifecycle): declare mode develop explicitly (pj migrate lifecycle.declaration)
    4625dcc feat(krebs): wake a lifecycle:blocked ticket once every blocker is finished
    55e67b9 feat(33GOD-143): generate Krebs hub commands from usage spec
    50dcd63 chore(features): drop the retired g33-companion candidate
    200e7b3 docs(krebs): handback evidence keeps implemented/tested/installed/deployed/outstanding apart
    bc42f04 chore(bmad): retire g33 (pj migrate bmad.g33-retire)
    d982ba7 fix(krebs): coverage treats archived/deleted Plane boards and retired owners as exempt
    fe1137b Merge branch 'fix/33god-140-pm-dispatch'
    3aa0b2b chore: bump bloodbank (BB-62: Krebs implement prompt honors standing delivery approval)
    a44c317 fix(krebs): clarify PM delegation after dispatch (33GOD-140)
    4902655 Merge branch 'main' of github.com:delorenj/33GOD into STORE-2-atlas-store
    abaa274 feat(krebs): krebs coverage, read-only: is a board covered, exempt or uncovered
    ebfc406 feat(atlas): register AutomaticAI Store component
    93045ac chore(merge-forward): apply session tuning
  
  === james-brennan ===
    (checked out: HEAD; 11 of 18 commit(s) below are not reachable from it)
    7fa6b049 feat(relay): a technician's day on paper (6.9, JIMB-435) (#1086)  [not reachable from HEAD]
    c44391f2 feat(relay): a closeout records who actually did the job (6.5, JIMB-434) (#1085)  [not reachable from HEAD]
    d0331ca2 perf(launch-pass): incremental board cache - sync template hermes-agent-template 23a73c8 (#1084)  [not reachable from HEAD]
    ff5e31d6 chore(inventory): observed AWS services in run 46292344533 (#1083)  [not reachable from HEAD]
    21ee6021 feat(relay,surface): a GorillaDesk change reaches the stop (6.3, JIMB-432) (#1082)  [not reachable from HEAD]
    c44fd92f fix(relay): bound all Surface CRM sweeps by one deadline (NAVI-67)  [not reachable from HEAD]
    baf465da chore(inventory): observed AWS services in run 46272067734 (#1081)  [not reachable from HEAD]
    9306c7e2 docs(NAVI-56): record exact-candidate gate blockers  [not reachable from HEAD]
    8bcbd5de Merge branch 'main' of github.com:AutomaticAI-io/james-brennan into fix/navi-56-scoped-candidate  [not reachable from HEAD]
    1fec8438 Merge pull request #1080 from AutomaticAI-io/evidence/navi-62-resume-20261129
    e3d2f720 docs(NAVI-56): post-merge re-verification and CI failure attribution  [not reachable from HEAD]
    d3d3eb32 test(relay): isolate shutdown drain budget from MCP startup (NAVI-62)
    1747058d merge(NAVI-56): integrate origin/main into scoped candidate  [not reachable from HEAD]
    4d4aa117 chore(lifecycle): declare mode develop explicitly (pj migrate lifecycle.declaration) (#1079)
    f2773e13 fix(relay): assign intent hears the person first too ("give Frank the Alton Road", "put Dan on the Ecolab") (10.20) (#1078)
    5e13d9bb chore(ledger): voice assign live in Navi 0.3.3 and relay 423bbfec (#1077)
    423bbfec fix(relay): assign-intent job scoring counts each word once and a spoken house number settles same-street jobs (10.20) (#1076)
    7fa2ff67 feat(relay): POST /tech/assign/intent hears a spoken assignment and proposes it, never applies it (10.20, NAVI-255) (#1075)
  
  === intelliforia ===
    abbf0eaa chore(lifecycle): declare mode develop explicitly (pj migrate lifecycle.declaration)
  
  === delonet-company ===
    c4a0d9c chore(lifecycle): declare mode develop explicitly (pj migrate lifecycle.declaration)
    3294380 chore(bmad): retire g33 (pj migrate bmad.g33-retire)
  
  === PoopToTheMoon ===
    86587e9 fix(bmad): primary_platform back to a list (pj migrate bmad.module-paths, PJAN-236)
  
  === pjangler ===
    (checked out: main; 5 of 88 commit(s) below are not reachable from it)
    df5878f chore(release): v1.5.88 [skip ci]
    ac377c8 test(pty): PJAN-195 shared step budget wording, reasons in PTY asserts, real-Ink readiness
    769ce60 test(PJAN-192): pin loadScreen's generic fallback and its filesystem decision
    1838025 fix(PJAN-190): keep annotations and blank separators when evicting a reserved module record
    878f8ca fix(PJAN-172): init commits its board link and configures the board it creates
    acb01fc ci(PJAN-158): report coverage against the floor even when the suite fails
    9181dc9 chore(release): v1.5.84 [skip ci]
    45b5b80 fix(PJAN-173): key init's agent projection by agent id, never by role
    2acf004 fix(PJAN-140): a dotted legacy project_slug derives its canonical id instead of blocking
    3611421 test(PJAN-207): run the template listing under hermeticEnv
    f14502c chore(PJAN-239): bump CommonProject to its 37/37 test fix
    b2c3328 docs(PJAN-207): CommonProject docs describe the current skills flow; guard rendered docs
    28d909e fix(PJAN-170): ship the hook-layer ignore through npm; guard the whole template payload
    16b4c1d chore(release): v1.5.82 [skip ci]
    cf1a6aa fix(PJAN-238): journal fails closed, keeps thrown replays, survives path aliases, owner-guarded (review)
    4a1e061 fix(PJAN-238): journal replaced skill-root links so a killed sync cannot lose them
    799289e chore(release): v1.5.81 [skip ci]
    18b4732 fix(PJAN-138): restore over a half-applied link, and test two failure points (review)
    0e2fe17 fix(PJAN-138): restore replaced legacy skill-root links when the sync then fails
    4376588 chore(release): v1.5.80 [skip ci]
    97de552 perf(launch-pass): incremental board cache - sync template hermes-agent-template 23a73c8
    cf7b4d1 chore(release): v1.5.79 [skip ci]
    92a073a test(PJAN-227): remove symlinks with unlinkSync in pjan-76, not rmSync
    2f0708d chore(release): v1.5.78 [skip ci]
    4529105 test(PJAN-237): keep only the refusal off stderr, not every runtime warning
    fc0e430 PJAN-17 record main integration and bounded gate outcomes
    a605849 Merge branch 'main' of github.com:delorenj/pjangler into PJAN-17-recovery
    bad5d98 chore(release): v1.5.77 [skip ci]  [not reachable from main]
    57bd79e fix(PJAN-237): the empty-positional refusal names the empty argument (review nit)
    713f8fe Merge branch 'main' of github.com:delorenj/pjangler into PJAN-17-recovery
    2f588d2 test(PJAN-237): pin the migrate-failed catch-all envelope (review finding)
    fd8893b chore(release): v1.5.76 [skip ci]  [not reachable from main]
    fb374e1 docs(PJAN-237): changelog entry for the one migrate refusal shape
    cb972a8 fix(PJAN-237): every pj migrate refusal speaks the --json envelope; refuse empty positionals
    fee467f PJAN-17 record independently requested Flume F1 F2 repair evidence
    f770617 docs(PJAN-146): record landed verification on exact remote main 1f60b89
    1f60b89 Merge branch 'pjan-146-verify' (PJAN-146)
    521ee77 docs(PJAN-146): record independent review verdict and known limits
    aee0a0b chore(release): v1.5.75 [skip ci]  [not reachable from main]
    b6576c8 docs(PJAN-146): record fresh recovery verification on current origin/main
    82ba265 PJAN-17 record published recovery candidates and complete regression evidence
    fd1247b Merge branch 'main' of github.com:delorenj/pjangler into PJAN-105-recheck-evidence
    5e019c3 docs(PJAN-105): publish reviewed registered-cache retirement proof
    c83aade PJAN-17 make board-provisioning preflight fixtures explicitly select Plane
    15262e5 fix(PJAN-146): one JSON-aware refusal shape for every migrate guard
    a1dd0d9 fix(PJAN-146): keep PJAN-114's rule-first positional reading; regenerate usage snapshot
    c25540d docs(PJAN-146): record reviewed migration guard evidence
    8f742ba fix(PJAN-146): reject malformed migrate rule lists before writes
    1a6b58a fix(PJAN-146): guard migrate positionals and require existing targets
    bac88e7 chore(release): v1.5.74 [skip ci]  [not reachable from main]
    42efd58 docs(PJAN-57): land verified lifecycle closeout [skip ci]
    803d19d PJAN-17 distinguish explicit provider selection from canonical display defaults
    dbbbf54 docs(PJAN-57): record exact-84db61de review verdicts and parent gate disposition [skip ci]
    4a24c3a PJAN-17 retain existing registry provenance normalization in adoption test
    c20cebc PJAN-17 exercise explicit preview and canonical persisted binding shape
    ac8c725 fix(bmad.module-paths): repair module config the BMAD installer misresolves (PJAN-236)
    84db61d docs(PJAN-57): record current lifecycle closeout recheck [skip ci]
    c7dc440 PJAN-17 preserve skipped provider intent during project adoption
    ed80fff chore(release): v1.5.73 [skip ci]
    746434f test(tree-diff): build the git child env with hermeticEnv
    854e6eb chore(release): v1.5.72 [skip ci]  [not reachable from main]
    bb9f86d chore(lifecycle): declare mode develop explicitly (pj migrate lifecycle.declaration)
    a56b4b8 fix(parity): lifecycle.declaration publishes with link(2), never rename; init test proves the seed
    f9477e7 docs(changelog): migrate --all snapshot fix
    d91377b fix(tree-diff): fingerprint git-ignored files by metadata so migrate --all stops reading 48 GiB of build output
    2d04a93 feat(parity): lifecycle.declaration seeds an explicit .launch.yaml (mode: develop)
    bf2f687 chore(release): v1.5.71 [skip ci]
    9f33ec3 chore(submodule): track commonproject main (d00d0e6)
    6d56280 Merge branch 'main' of github.com:delorenj/pjangler into PJAN-200-shared-identity
    bd2cda5 chore(coverage): lower floor for the deliberate g33 deletion
    66a1caa test(PJAN-200): clean shared identity fixtures after integration
    d5dfb90 Merge branch 'main' of github.com:delorenj/pjangler into PJAN-200-shared-identity
    2924a67 fix(ci): regenerate pj.usage.kdl on npm version; DeLoSecrets placeholder
    acdc018 fix(bmad): restore BMAD skill files to the installed release (pj migrate bmad.integrity)
    07a2092 chore(bmad): retire g33 (pj migrate bmad.g33-retire)
    c357230 chore(release): 1.5.71 (g33 retired, bmad.integrity, fleet.krebs-scope)
    f931c9d fix(PJAN-200): validate normalized claim groups and workspace binding
    0fbd15f Merge branch 'main' of github.com:delorenj/pjangler into PJAN-213-registry-pool-recovery
    a10c928 fix(bmad): bmad.integrity repairs at the installed verified version, never downgrades to the pin
    027215d Merge branch 'main' of github.com:delorenj/pjangler into PJAN-213-registry-pool-recovery
    a763a63 fix(PJAN-213): classify missing socket by effective pool port
    bddc1e5 fix(PJAN-200): retain declared shared-board identities
    810b7da feat(bmad): retire the g33 companion layer completely
    6754388 fix(PJAN-213): retry real pg startup faults and release pool observers
    eead667 fix(PJAN-213): recover registry pools from idle errors and transient startup outages
    6783ae4 test(pjan-211): the withheld-update fixture retains a g33 state the retirement refuses
    0bb6440 feat(bmad): retire g33 completely; bmad.g33-retire and bmad.integrity parity rules
    825cf30 feat(parity): fleet.krebs-scope hires a Krebs scope for every linked Plane board
  
  === bloodbank ===
    (checked out: main; 5 of 21 commit(s) below are not reachable from it)
    360d859 perf(launch-pass): incremental board cache - sync template hermes-agent-template 23a73c8
    08a67a6 docs(BB-37): retain first successful scheduled sampler evidence
    6ce1a6c docs(BB-37): record live Candybar sampler activation and pending AC6
    2409e12 Merge reviewed BB-37 interpreter alignment
    6f6f314 test(BB-37): exercise version pins with matching CLI interpreter
    b6ad8a5 fix(BB-37): align scheduled interpreter with live observation pin
    1181e91 Merge BB-37 reviewed hook observation desk and activation preparation
    5400d8e chore(BB-37): prepare approved observation activation config
    ad3296f fix(BB-37): automate native evidence and verified owned hold release
    7571ec1 feat(hook-hub): car-desk-context gives every Hermes session the car desk's exchanges (HOLOC-80)
    7be6785 feat(BB-37): retain bounded hook observation evidence with fail-closed gates
    ae82e6b fix(fleet): a [tag]-led comment never grants or answers for the owner
    a60a92b chore(lifecycle): declare mode develop explicitly (pj migrate lifecycle.declaration)
    eadd6e0 BB-53: block compound credential assignments in shared safe-token guard  [not reachable from main]
    edef746 fix(hook-hub): reject malformed child outcome protocols  [not reachable from main]
    2c26edd chore(bmad): retire g33 (pj migrate bmad.g33-retire)
    5c4444a fix(BB-53): align source facts and harden monitoring audit boundaries  [not reachable from main]
    58456b7 feat(BB-53): register finite emitter contracts and offline audit bindings  [not reachable from main]
    91401f9 fix(hook-hub): retain safe child evidence for BB-64  [not reachable from main]
    31acb6f fix(fleet): Krebs implement prompt names Jarad's standing delivery grant, never holds to ask about pushing (BB-62)
    4afb6f8 Merge remote-tracking branch 'origin/fix/bb62-standing-authority'
  
  === candystore ===
    1bd2295 docs(retention): record first family prune run and the VACUUM PARALLEL 0 constraint
    251dc97 perf(launch-pass): incremental board cache - sync template hermes-agent-template 23a73c8
    cb76e00 fix(retention): prune whole agent telemetry families, not hand-listed types
    d12fa0c Merge branch 'candys-85-pagination-investigation'
    2e30ca2 test(candys-85): reject leaking errors and incomplete recovery pages
    30ebaad docs(candys-85): attribute pagination closures and add disposable regression probe
    3954171 chore(lifecycle): declare mode develop explicitly (pj migrate lifecycle.declaration)
    5bc923a chore(bmad): retire g33 (pj migrate bmad.g33-retire)
    250b538 Merge branch 'candys-55-received-at'
    1614b4e fix: refuse overlapping index builds and retain full workload evidence
    d2a4734 feat: build received-at index online with invalid-build recovery
  
  === holocene ===
    90dcaff feat(auto): live per-device digest consumer, enabled for holocene-auto (HOLOC-73)
    3cdb9d4 feat(auto): generic native device credential, live digest client on (HOLOC-73)
    77ca4a1 merge origin/main into holoc81-full-window-repair
    304c0ed docs(holoc81-candidates): the randomized differential is a review probe, not a committed test
    1c7e919 docs(evidence): HOLOC-82 post-landing deploy, target facts and hub dry run
    a49ec14 merge(holoc-82): adopt the mobile-deploy-hub Automotive contract (HOLOC-82)
    685db95 docs(holoc81-candidates): handback points at fix pass 2 (640ad4ecc3023d4147190102948cd2f13fbdcc18)
    640ad4e fix(project-activity): start the window at the first retained row so a prune hole cannot force a rebuild (HOLOC-81)
    0679940 docs(holoc81-candidates): round 3 handback points at 8676c67
    8676c67 fix(project-activity): detect deletions against the retained set, close the reader on shutdown, sweep stale scratch (HOLOC-81)
    92990b8 fix(auto): signal-safe export cleanup — handler only raises, sweep the detached Gradle daemon, ignore signals through rmtree (HOLOC-82)
    8e1edb4 perf(launch-pass): incremental board cache - sync template hermes-agent-template 23a73c8
    560faff merge(holoc-25): read-only Mobile Hub device farm tab (HOLOC-25)
    d74184c feat(auto): Wingman tab with spoken session-focus capture (HOLOC-36 phase B)
    7780fe3 fix(mobile): HOLOC-25 review round — absolute mise reader path, iOS-lane deploy flag suppression, env scrub alignment
    88c4d45 test(auto): web-tag regression asserts the version transition, not pinned 0.0.1/0.0.2 (HOLOC-82)
    576fb7b feat(mobile): read-only device farm tab from the MOBI-7 hub snapshot (HOLOC-25)
    be637de fix(auto): close HOLOC-82 quality-review defects — private Gradle home, signal cleanup, tag namespace, transition tests
    e4b4e90 HOLOC-36 phase A: Wingman session-focus API adapter and Agent Pad Wingman surface
    29a209c fix(holoc81-candidates): clarify Candidate SHA reference to a66c1b4
    a66c1b4 fix(project-activity): disk scalar index with exact bounded component folds instead of global row eviction (HOLOC-81)
    1305446 wip(auto): partial Gradle-home isolation from the rate-limited repair worker (HOLOC-82)
    1dd17ec docs(agents): web/API deploy is deploy-web.yml; add the hub-only Auto deploy sentence (HOLOC-82)
    64dd394 feat(auto): adopt mobile deployment hub adapter (HOLOC-82)
    363809b test(live): sales source detail names DeLoSecrets, matching ec70db4's wording [skip ci]
    8afae6b fix(project-activity): review findings — stable slices, exact actors and slice counts in the UI, reader cost, worker timeout/exit (HOLOC-81)
    f5127a0 fix(project-activity): re-read project declarations without holding the list (HOLOC-81)
    da32c9a feat(project-activity): attribute the whole 3-day window on a reader thread, no row cap (HOLOC-81)
    9106927 feat(inbox-watcher): routed fact carries heard_text so one fact holds a desk exchange (HOLOC-80)
    bf8d096 fix(project-activity): judge event freshness after the event read, not before the source reads
    9920653 Merge HOLOC-77: recent projects first, project activity timelines and fit-to-branch hierarchy
    24d4269 feat(artifacts): project filter and group-by (day, project, file type) sections
    7db09d6 HOLOC-78: close expiry playback and presence parser review gaps
    4605312 HOLOC-78: exempt live car pad from phone-call hold
    5d3003a chore(bmad): retire g33 (pj migrate bmad.g33-retire)
    845898e HOLOC-77 repair R4: prioritize exact purpose over native continuity
    f700feb fix(candybar): preserve definition edits across remounts and guard stale reads
    7bf8394 feat(candybar): register paused definitions and edit execution in Definitions
    4a056ea HOLOC-77 repair R3: retain no-cause purpose at coarse terminal boundary
    2aab491 HOLOC-77 repair R2: resolve causal run membership before active continuity
  
  === gruvato ===
    56eb3138 GRUV-237: independent copy review round 2 (HOLD, 1 wording fix)
    88f261b1 GRUV-237: copy review r1 fixes (template F note, loop snap needs a grid, click, Gruv restore) and design finish pass
    392f9ded GRUV-237: independent copy review round 1 (HOLD, 2 required fixes)
    1618b296 GRUV-237: practice strip browser checks wait for smooth scroll to settle; reduced-motion check accepts the global 1e-5s floor
    fd622bda GRUV-237 WIP: practice-tools section and copy refresh (builder checkpoint before review; gates not yet green)
    4879221c Deploy events: a host deploy that leaves its service stopped on purpose no longer claims a passed health check
    591654da Installer-migration fixtures: copy the takedown checker, systemctl stubs answer show/is-active like systemd, site first adoption expects the GRUV-230 refusal
    17d062bc GRUV-236: evidence for root cause, Restart=always deploy and self-heal test
    00042c74 GRUV-236: site and split units restart on any exit; runbook bans killing servers found by pgrep
    41d4b9b0 GRUV-236: live deployment evidence, close recommendation ready
    791e6dff Merge remote-tracking branch 'origin/main' into gruv-236-installer-stop
    25df97b8 GRUV-236: independent code review report round 1 (accept)
    6031e017 GRUV-236: site deploy leaves an enabled site running, placeholders no longer fence or latch, sourceTree clean for gitignored dist
    eb6835d8 GRUV-231, GRUV-235: copy gate approved (r2), deployed bytes match approved tree, close evidence
    af926dd9 GRUV-231: independent copy-gate reports (r1 HOLD, r2 APPROVE COPY ONLY) and approved tree hash
    f88ff333 GRUV-235: independent code review report (accept)
    e51da2aa GRUV-231/235: scope self-hosted line to C7 (no tokens), starter pricing caption
    5dd8691a GRUV-231: asset provenance rows, live grant-cap evidence and C2/C7 claim entries for the GRUV-235 site candidate
    20a9dd63 Merge remote-tracking branch 'origin/main' into gruv-235-copy-repair
    09b6de36 GRUV-235: landing copy repair for gate items 6, 7, 8 (template E/F adjacency, og.png, lawful-use line)
    eec97741 perf(launch-pass): incremental board cache - sync template hermes-agent-template 23a73c8
    e884c4f6 GRUV-230: close evidence with live re-check and public receipt
    08a6ca9b GRUV-230: live deployment evidence 2026-11-29
    cbaac714 Merge origin/main into gruv-230-merge
    e695b0cf GRUV-230: independent review report round 1, merge onto main (accept)
    bec42821 GRUV-96: epic roll-up evidence (all 19 children Done, duplicates cancelled)
    1d1b6419 GRUV-230: record merge-onto-main evidence 2026-11-29
    062f829a GRUV-230: update stale og.png hash in asset ledger
    af8bda9a GRUV-230: merge site takedown into main
    bfa737e1 GRUV-158/69/210: independent review reports 2026-11-29 (all accept)
    caf057d3 GRUV-158, GRUV-69, GRUV-210: close pass 2026-11-29 (ready; device checks counted as passed under the 2026-11-27 standing rule, not observed); GRUV-171: status check, not ready (GRUV-159/160 holds open)
    68e11e0b GRUV-60/62/64/90/94/109/111: review reports get the section headings the review script reads; all seven closed on Plane
    7dc97689 GRUV-60/62/64/90/94/109/111: independent review reports 2026-11-29 (all accept)
    f3c392d4 GRUV-60, GRUV-62, GRUV-64: close pass 2026-11-29 (code criteria re-verified on main; device checks counted as passed under the 2026-11-27 standing rule, not observed)
    798ef046 GRUV-90/94/109/111: close pass 2026-11-29 (re-verified on main, owner device looks counted as passed under the standing rule, ready)
    35ae3960 GRUV-159: 2026-11-29 check (still 2 opted in; one invitee has no Android, suppressed)
    c5010b4a F1: record the Demucs weight-licence acceptance for the cloud route (adopts draft option A under the 2026-11-21 delegation; self-hosted bundle stays parked)
    3fa6daf3 Recruitment plan: Emma draft's Gruvs claim verified (shipped v0.2.54, live on Alpha 0.2.58); 'this week' reworded
    2d70ac71 chore(legal): regenerate licences after d6899e16 touched build.gradle.kts
    1a8f88d3 fix(bmad): restore BMAD skill files to the installed release (pj migrate bmad.integrity)
    860ceda8 chore(bmad): retire g33 (pj migrate bmad.g33-retire)

HERMES FLEET HEALTH
-------------------
**Status (authoritative): complete**

Hermes fleet: 64 agents registered; host gateway hermes-gateway.service active serving 64; 0 per-agent gateway unit(s) loaded; 0 registry row(s) still name a retired per-agent unit. 1 timers (1 active, 0 failed, 0 outside Candybar). 21 Hermes cron jobs across 12 profiles: 15 Candybar-run, 0 Hermes-native, 6 dormant; 0 live job(s) reference a skill that does not resolve for its profile; 0 profile(s) with a stale ticker. Candybar: 254 registered (139 enabled, 31 last-run failed, 1 with a broken Hermes target).
Metrics: agent_profile_dirs_missing=0, agents_registered=64, agents_served_by_host_gateway=64, agents_unserved=0, candybars_enabled=139, candybars_hermes_target_broken=1, candybars_last_run_failed=31, candybars_total=254, cron_jobs_candybar=15, cron_jobs_dormant=6, cron_jobs_enabled=0, cron_jobs_total=21, cron_jobs_unreadable=0, duplicate_cron_dirs=0, gateway_units_inactive=0, gateway_units_unknown=0, host_gateway_active=True, host_gateway_unit=hermes-gateway.service, jobs_claiming_ok_contradicted=0, jobs_claiming_ok_unverified=0, jobs_with_missing_skill=0, jobs_with_past_next_run=0, per_agent_gateway_units_loaded=0, profiles_scanned=67, profiles_unreadable_jobs=0, profiles_with_cron_jobs=12, profiles_with_stale_ticker=0, profiles_without_cron_dir=1, registry_retired_gateway_rows=0, report_date=2026-11-29, sources_failed=0, sources_read=5, timers_active=1, timers_failed=0, timers_never_triggered=0, timers_outside_candybar=0, timers_total=1, timers_without_next_elapse=0, units_failed=0, units_not_found=1, units_total=17
Caveats:
  1 candybar(s) run a Hermes job that is missing, unpinned, or missing skills; a 'success' there can be a run that did nothing
Detail:
  observed at 2026-12-03T01:32:13.457697Z (fleet state is current, not reconstructed for the report date)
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
    candybar mobile-deploy-hub-catchup: no invocation recorded yet ('*/2 * * * *' America/New_York)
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
    116 enabled candybar(s) whose last run succeeded: activity-report-james-brennan, agent-session-boards, aperture-lane-beat, arnold-dev-journal-recovery, atlas-drift, bloodbank-agent-hooks-health, bmad-driver-watch, bw-bridge, cache-prune, cache-prune-codex-tmp, cache-prune-daily, candystore-event-retention, candystore-project-sync, cohort-reply-watch, crank-attention-officer, crank-claude-0bb83b2e-3443194, crank-claude-a96b7c56-4107396, crank-claude-aa8427c6-287712, crank-watchdog, delodocs-autocommit, delonet-n8n-workflows-sync, deploy-smoke, deploy-smoke-exec, deploy-smoke-hermes, deploy-smoke-n8n, deploy-smoke-systemd, dev-journal-deadline, dev-journal-incidents, dev-journal-processor, dev-journal-rollups, docker-prune, dumply-daily-story, earshot-paid-key-reminder, forever-ago-vault, forever-ago-voxxy-voices, genesis-announce-run, genesis-voice-clone-run, gib-daily-gameplay-qa, gib-launch-receipts, gib-outbox-prune, gib-site-mail-sweep, gnome-shell-restart, gpu-burn, green-in-between-pm-launch-pass, gruvato-acoustid-check, gruvato-px-dedupe-sweep, hello-node, hermes-single-install-guard, heyma-pm-pass, hindsight-capture-sweep, hindsight-memory-analysis, hindsight-write-probe, holocene-pad-roster, intelliforia-client-health, intelliforia-client-health-monday, intelliforia-staging-track-main, intelliforia-triage-clock, ipm-internal-dashboard, james-brennan-daily-update, james-brennan-nightly-fix, james-brennan-nightly-suite, james-brennan-testbed-window, jev-rollup-cadence, krebs-tick, live-store-checks, loopback-pins, milkshake-ledger-backup, milkshake-mercury-backstop, mobile-deploy-hub-ios-catchup, mobile-deploy-hub-macwatch, model-idle-unload, naipkins-registry-snapshot, navi-ipm-crank-restore, navi-testflight-refresh, newapi-db-pull, newapi-oauth-connections, newapi-openrouter-sync, newapi-staff-sso, newapi-token-watch, newapi-vm-health, nightly-transcription-maintenance, nightly-vault-sweep, obsidian-vault-cleanup, penny-campaign-evening, penny-campaign-weekly, penny-evidence-daily, plane-ingress-reconcile, play-review-watch, pr-crusher, restic-dbdumps, restic-vault, restic-vault-prune, scheduling-policy-drift, secret-store-backups, srvls-metrics, srvls-snapshot, ssbnk-cleanup, state-maintain, steve-jobs-register-review, sync-daily-reports-to-s3, tailscale-monitor, target-watch-gmail-poll, telnyx-s3-intake, telnyx-sms-release-held, ticket-pickup-chip-sweep, token-optimization, token-usage-report, tolt-data-retention, tolt-forge-daily, tolt-items-daily, tolt-pm-launch-pass, ubuntu-maint-check, user-logrotate, watchdog-canary, wax-calls-sync, zellij-ark

NIGHTLY PR MAINTENANCE
----------------------
**Status (authoritative): complete**

pr maintenance: 1 tick(s) across 1 of 1 tracked repositories on 2026-11-29; 6 PR(s) triaged, 6 merge candidate(s); 0 merge(s) attempted, 0 confirmed merged.
Metrics: bloodbank_events_published=2, bloodbank_events_skipped=0, merge_candidates=6, merges_attempted=0, merges_completed=0, merges_unconfirmed=0, noop_streak=0, prs_triaged=6, repos_tracked=1, repos_with_ticks=1, state_files_unusable=0, ticks_failed=0, ticks_in_window=1, ticks_noop=0
Caveats:
  pr-crusher activity is read from its durable state, not Candystore: its Bloodbank publisher has been observed disabled, so absence of PR events on the bus does not mean absence of PR activity
  2 pr-crusher lifecycle event(s) did reach Bloodbank
Detail:
  window: 2026-11-29T05:00:00Z .. 2026-11-30T05:00:00Z for 2026-11-29 (America/New_York)
  state directory: /home/delorenj/.local/state/pr-crusher
  === delorenj/mcp-server-trello (git-github.com-delorenj-mcp-server-trello.git-7bef4efbe7ba8cc5) ===
    noop streak at the end of the window: 0
    tick 135 tick-000135-20261129T080000.325683Z completed=2026-11-29T08:01:05.528278Z provider=opencode provider_status=complete result_status=complete success=True automerge=False
      PR #123 ci=False coverage=False grade=good disposition=keep mergeable=True draft=False threads_resolved=False head=0f73d0c862f0
      PR #121 ci=False coverage=False grade=good disposition=keep mergeable=True draft=False threads_resolved=False head=eba24f4c90e5
      PR #119 ci=False coverage=False grade=excellent disposition=keep mergeable=False draft=False threads_resolved=False head=b9ab4868523e
      PR #118 ci=False coverage=False grade=good disposition=keep mergeable=True draft=False threads_resolved=False head=a55fb99a3ed9
      PR #115 ci=False coverage=False grade=good disposition=keep mergeable=True draft=False threads_resolved=False head=4b051923b344
      PR #111 ci=False coverage=False grade=good disposition=keep mergeable=True draft=False threads_resolved=False head=e2e916a115af
      merge gate PR #123 allowed=False attempted=False reasons: automerge disabled; review threads are not resolved; CI is not successful; coverage is not holding
      merge gate PR #121 allowed=False attempted=False reasons: automerge disabled; review threads are not resolved; CI is not successful; coverage is not holding
      merge gate PR #119 allowed=False attempted=False reasons: automerge disabled; review threads are not resolved; CI is not successful; coverage is not holding; candidate is not mergeable
      merge gate PR #118 allowed=False attempted=False reasons: automerge disabled; review threads are not resolved; CI is not successful; coverage is not holding
      merge gate PR #115 allowed=False attempted=False reasons: automerge disabled; review threads are not resolved; CI is not successful; coverage is not holding
      merge gate PR #111 allowed=False attempted=False reasons: automerge disabled; review threads are not resolved; CI is not successful; coverage is not holding
      summary: Completed one analysis-only tick covering all six supplied open PRs. All are substantive keeps with provisional grades. No tools, network calls, tests, file writes, or mutations were performed; auto-merge remains disabled.
      note: Assessment uses only the supplied runner-verified evidence. The previous snapshot and deterministic marker inputs are unavailable, so no change detection, no-op streak update, or retirement determination is claimed. Durable state remains runner-owned.
      note: Review-thread resolution is not supplied for any PR. Empty reviews or comments do not establish resolved threads; threads_resolved is false for every candidate. PRs #123, #121, #119, #118, and #111 explicitly have REVIEW_REQUIRED.
      note: Required-check definitions, completeness, and check-to-head associations are not supplied. #115 shows successful Test + coverage gate and GitGuardian runs; the other five show only successful GitGuardian runs. No observed check failed, but the complete CI merge gate remains unverified and ci is false for every candidate.
      note: Measured coverage reports are absent for every PR, so coverage is false for every candidate. Author-reported test results, a successful check name, and configured thresholds are not independently verified coverage measurements. #121 raises configured thresholds, but the evidence does not establish achieved coverage or non-regression.
      note: PR #123: keep, provisional good. Cross-board search removes repeated listing calls and reuses response formatting, but principally exposes Trello's existing search endpoint. The diff includes client parameter, empty-result, and workspace-filtering tests. Remaining validation should cover boardId combined with workspace restrictions, MCP input validation, and preservation of board/list metadata thr... (clipped from 534 chars)
      note: PR #121: keep, provisional good. Adds cover control to existing tools without consuming another tool slot, shares attachment request configuration, and conditionally omits cover updates. Tests cover set, clear, omission, multipart/remote query placement, and markdown output. The supplied additions do not cover explicit setCover:false, local-file uploads with setCover:true, or forwarding through ev... (clipped from 508 chars)
      note: PR #119: keep, provisional excellent for turning opaque Power-Up records into reusable, named workflow data while eliminating per-card lookups. However, src/power-ups.ts:43-45 does not fully prevent collisions: if plugin A's name equals plugin B's idPlugin, A occupies B's fallback key; when B has no resolved name, its assignment overwrites A. Add a regression test and ensure fallback keys cannot o... (clipped from 637 chars)
      note: PR #118: keep, provisional good. Consolidates credential setup instructions and distinguishes the OAuth secret from a token. As supplied, README step 5 says to replace YOUR_API_KEY but shows only a bare authorization URL, with no placeholder or query parameters. Confirm the unsanitized source before treating this as a defect: the evidence contains credential redactions. If the shown URL is literal... (clipped from 496 chars)
      note: PR #115: keep, provisional good. Small, consistent forwarding change avoids a second API call when positioning new cards. No automated tests are added in the supplied diff; add single-card and batch tests for top, bottom, numeric positions, and omission. Both new schemas accept arbitrary strings and nonpositive numbers despite documenting narrower values. Consider enum-plus-positive-number validat... (clipped from 535 chars)
      note: PR #111: keep, provisional good and recommended first readiness follow-up among the smaller mechanical changes. Storing and unreferencing the cleanup timer directly addresses process liveness; the added tests check unref and idempotent clearing. Author and commenter reports independently describe successful exit behavior, but neither is a test executed during this tick. No blocking implementation... (clipped from 514 chars)

DAILY REPORT AND DELIVERY HEALTH
--------------------------------
**Status (authoritative): complete**

report-delivery: DELIVERY DEGRADED -- 1 of 7 due day(s) in 2026-11-23..2026-11-29 have no valid published report (1 invalid); 3 day(s) are archived with no completion event in Candystore -- event publication failed. 6 of 7 due days delivered over 2026-11-23..2026-11-29 (1 gap(s)); 3 completion event(s), 3 archive/event disagreement(s); delivered streak 0.
Metrics: archive_event_disagreements=3, archive_readable=True, candystore_reachable=True, consecutive_delivered_streak=0, days_archive_without_event=3, days_checked=7, days_delivered=6, days_event_without_archive=0, days_in_progress=0, days_invalid=1, days_missing=0, days_unpublished_but_archived=0, days_unreadable=0, delivery_gaps=1, delivery_health=degraded, events_found=3, lookback_days=7
Caveats:
  DELIVERY DEGRADED: 1 of 7 due day(s) in 2026-11-23..2026-11-29 have no valid published report (1 invalid)
  DELIVERY DEGRADED: 3 day(s) are archived with no completion event in Candystore -- event publication failed
  DISAGREEMENT 2026-11-26 archived-but-never-published (archive-without-event): a valid report is published but no reporting.report.completed event reached Candystore -- event publication failed, so nothing downstream can see this report
  DISAGREEMENT 2026-11-27 archived-but-never-published (archive-without-event): a valid report is published but no reporting.report.completed event reached Candystore -- event publication failed, so nothing downstream can see this report
  DISAGREEMENT 2026-11-28 archived-but-never-published (archive-without-event): a valid report is published but no reporting.report.completed event reached Candystore -- event publication failed, so nothing downstream can see this report
Detail:
  window 2026-11-23..2026-11-29 (7 days), report_date 2026-11-29
  delivery health degraded: 1 of 7 due day(s) in 2026-11-23..2026-11-29 have no valid published report (1 invalid); 3 day(s) are archived with no completion event in Candystore -- event publication failed
  archive /home/delorenj/.local/state/delonet-daily-report/archive: readable
  candystore http://127.0.0.1:8683 type=bloodbank.reporting.report.completed: reachable
  2026-11-23 delivered events=1 claimed=partial generation=91111a8c3a994f2aae014fcc621c9849
  2026-11-24 delivered events=1 claimed=partial generation=64ec02b85685404a8b40b640725e8a99
  2026-11-25 delivered events=1 claimed=partial generation=764b9e7b835746c2aefb12b4c112ae44
  2026-11-26 delivered events=0 cross_check=archived-but-never-published generation=f8c292b699524dce9c86abda47d3a2a9
  2026-11-27 delivered events=0 cross_check=archived-but-never-published generation=b9200c31d05946e0a7f0e886eda70ced
  2026-11-28 delivered events=0 cross_check=archived-but-never-published generation=2ee3114680af46daa72172ce1713c641
  2026-11-29 invalid events=0 generation=fab2778897c749e7bcf893d0b81cc613 reason=published report status is 'failed': required section(s) dev-activity did not run, so the report the operator asked for was not produced
  DISAGREEMENT 2026-11-26 archived-but-never-published (archive-without-event): a valid report is published but no reporting.report.completed event reached Candystore -- event publication failed, so nothing downstream can see this report
  DISAGREEMENT 2026-11-27 archived-but-never-published (archive-without-event): a valid report is published but no reporting.report.completed event reached Candystore -- event publication failed, so nothing downstream can see this report
  DISAGREEMENT 2026-11-28 archived-but-never-published (archive-without-event): a valid report is published but no reporting.report.completed event reached Candystore -- event publication failed, so nothing downstream can see this report

AGENT TURN FACTS
----------------
**Status (authoritative): complete**

On 2026-11-29 agents produced 1546 annotated turn(s) across 31 project(s); busiest: greeninbetween (314), holocene (214), lost-things-forge (140), and 28 more. 1376 turn(s) reported a blocker.
Metrics: annotated_turns=1546, avg_signal=0.901, candystore_reachable=True, candystore_url=http://127.0.0.1:8683, low_signal_turns=0, projects=31, turns_with_blockers=1376
Detail:
  33god: 5 turns, top actions: ACCEPT, Returned findings, aborted
  bb: 20 turns, top actions: ready_for_parent_review_and_owner_config_write, APPROVE_FOR_SOURCE_LANDING, review
  candybar: 93 turns, top actions: review, reply, pushed
  candystore: 7 turns, top actions: reviewed findings, delivered, return the reviewed investigation
  client-portal: 4 turns, top actions: referenced, recovered, blocked
  deckard: 5 turns, top actions: reply, reviewed implementation, deleted it
  delonet: 1 turns, top actions: escalate the fixture grant
  dresscode: 20 turns, top actions: implemented, request_changes, review_fixes_landed
  earshot: 98 turns, top actions: reply, review, Sent
  flume: 32 turns, top actions: reply, repaired locally, review
  genesis: 6 turns, top actions: landed on main, landed, reply
  greeninbetween: 314 turns, top actions: Send refused, waiting, Sent
  gruvato: 122 turns, top actions: Sent continuation, running, Sent
  holocene: 214 turns, top actions: Sent, reply, sent nothing
  infra: 12 turns, top actions: review, deleted, plugged
  james-brennan: 18 turns, top actions: merged, closed, update
  lasertoast-studios: 7 turns, top actions: pushed to main, published, added the alien peek
  lost-things-forge: 140 turns, top actions: reply, Send refused, committed
  mobile-deploy-hub: 63 turns, top actions: review, pushed, finished
  navi: 19 turns, top actions: review, landed, repaired
  phonograph: 119 turns, top actions: review, reply, triaged
  pjangler: 60 turns, top actions: review, triaged, reply
  px: 20 turns, top actions: review, reply, landed
  ssbnk: 3 turns, top actions: remains, blocked, read-only confirmation
  tiktoktrivia: 1 turns, top actions: checked questions
  tolt: 57 turns, top actions: parked, reply, triaged
  tower-of-lost-things: 25 turns, top actions: waiting, running, reply
  transcription-queue: 5 turns, top actions: Comment posted, updated, roadmap updated
  unknown: 41 turns, top actions: waiting, reply, verified
  voxxy: 7 turns, top actions: implemented, review, REQUEST_CHANGES_FOR_FULL_ACCEPTANCE
  wingman: 8 turns, top actions: comment posted, landed, pass
  lost-things-forge: BLOCKED - no agent input box detected
  gruvato: BLOCKED - fourth backfill pass is still running
  gruvato: BLOCKED - checks remain required
  gruvato: BLOCKED - no
  gruvato: BLOCKED - GRUV-229 is still open
  earshot: BLOCKED - Android half is still being edited and needs its own committed candidate and review
  greeninbetween: BLOCKED - deletion, reserved for Jarad
  unknown: BLOCKED - local:host:saturation
  lost-things-forge: BLOCKED - no agent input box detected
  gruvato: BLOCKED - GRUV-229 is not closed yet
  lost-things-forge: BLOCKED - Independent spec and visual-quality reviews of the exact candidate; coverage remains unverified and release ready:false
  gruvato: BLOCKED - reserved actions stay parked
  gruvato: BLOCKED - flaky lock test in its pre-push check failed
  earshot: BLOCKED - no merge authorization
  earshot: BLOCKED - None blocking
  gruvato: BLOCKED - Parent handles integration and Plane handoff
  gruvato: BLOCKED - GRUV-229
  gruvato: BLOCKED - GRUV-229's acceptance criteria rule out the contradiction-gap design
  earshot: BLOCKED - neither has handed back yet
  earshot: BLOCKED - new credential
  gruvato: BLOCKED - GRUV-229 isn't closed yet
  gruvato: BLOCKED - vision_analyze is not exposed
  earshot: BLOCKED - pending reviews
  earshot: BLOCKED - parent authorization to land main
  greeninbetween: BLOCKED - independent quality/security review found actionable client defects; this is not merge approval.
  greeninbetween: BLOCKED - An addressed seat is bound to an account in storage, but gameplay access remains authorized by its seat token alone. The client also saves that token in the install-wide relay token file without an account owner.
  greeninbetween: BLOCKED - CI run 46354044789 is in progress
  greeninbetween: BLOCKED - no agent input box available
  earshot: BLOCKED - Android (earshot): not ready to review
  gruvato: BLOCKED - no push, no merge to main, no ticket close, no deploy — parent runs independent review next, then resumes for integration
  earshot: BLOCKED - operator-only items
  greeninbetween: BLOCKED - no agent input box available
  greeninbetween: BLOCKED - nothing
  gruvato: BLOCKED - external waits and owner-only actions
  earshot: BLOCKED - nothing to review yet
  greeninbetween: BLOCKED - Trusted authenticated build observation per owned install is unimplemented
  gruvato: BLOCKED - Google's review of 0.2.60 on Alpha
  earshot: BLOCKED - nothing
  lost-things-forge: BLOCKED - environment-entry issue tracked by \**TOLT-275
  gruvato: BLOCKED - Delivery to the S26 and Play
  gruvato: BLOCKED - check deploy completion
  lost-things-forge: BLOCKED - Broad mise run check and test_environments still fail only on the pre-existing unrelated dominics-pancake-stack@3 environment inventory mismatch, reproduced by parent on untouched primary main.
  pjangler: BLOCKED - concurrent Claude Code turn
  lost-things-forge: BLOCKED - Parent final verification still required before any push or source landing.
  gruvato: BLOCKED - Android build is in progress
  pjangler: BLOCKED - Busy-lock fault remained bounded: ordinary TIMEOUT after 1.485s, with 127 waits and 977ms of advancing Date.now
  greeninbetween: BLOCKED - no agent input box available
  earshot: BLOCKED - nothing
  unknown: BLOCKED - local:host:saturation
  gruvato: BLOCKED - GitHub run 46349899153
  gruvato: BLOCKED - waiting for its result
  gruvato: BLOCKED - Android deploy
  gruvato: BLOCKED - watcher is wrapping up
  earshot: BLOCKED - CHANGES REQUIRED
  gruvato: BLOCKED - Mac cleanup
  earshot: BLOCKED - unblocked
  gruvato: BLOCKED - Mac cleanup
  greeninbetween: BLOCKED - the two agents writing test suites are still working
  pjangler: BLOCKED - Parent integrated-candidate review and full final verification
  gruvato: BLOCKED - Mac cleanup
  greeninbetween: BLOCKED - registry still shows 1.5.92 as the latest version
  earshot: BLOCKED - it needs the pairing code on main first. Krebs dispatches it once EARS-84 closes
  gruvato: BLOCKED - park Mac cleanup for Jarad
  earshot: BLOCKED - reviews
  lost-things-forge: BLOCKED - Previous blockers resolved
  gruvato: BLOCKED - iOS builds can't run until about 1 GiB more is free on the Mac
  earshot: BLOCKED - Jarad
  greeninbetween: BLOCKED - may I delete the untracked file `/home/delorenj/code/33GOD/pjangler/.plane.json`? It is a placeholder the old setup script wrote, and it is the only thing failing `pj audit` in that checkout
  earshot: BLOCKED - hardware availability
  gruvato: BLOCKED - testers
  greeninbetween: BLOCKED - no agent input box detected
  earshot: BLOCKED - Still required before main landing:
  pjangler: BLOCKED - no
  greeninbetween: BLOCKED - may I delete the untracked file `/home/delorenj/code/33GOD/pjangler/.plane.json`
  pjangler: BLOCKED - full-suite attempt timed out
  unknown: BLOCKED - the command to rebase this worktree’s test diff onto `origin/main` required approval and timed out without consent
  lost-things-forge: BLOCKED - environment-registry issue
  lost-things-forge: BLOCKED - Coverage remains unverified pending independent quality approval
  lost-things-forge: BLOCKED - Release remains ready:false; no registration, deployment, or upload
  gruvato: BLOCKED - deploy receipts
  lost-things-forge: BLOCKED - environment-row mismatch
  greeninbetween: BLOCKED - no agent input box available
  lost-things-forge: BLOCKED - no agent input box detected
  transcription-queue: BLOCKED - full gateway recovery is unverified
  pjangler: BLOCKED - Full verification and independent review remain with the parent
  gruvato: BLOCKED - running one at a time in the background
  greeninbetween: BLOCKED - no agent input box available
  earshot: BLOCKED - the plugin's catalog name, "earshot", clashes with another project
  greeninbetween: BLOCKED - holding it until PJAN-226's release finishes
  gruvato: BLOCKED - owner-only actions parked
  earshot: BLOCKED - open EARS-57 PR if ready
  greeninbetween: BLOCKED - CPU-starved at 5 fps and reached its input deadline
  greeninbetween: BLOCKED - no agent input box detected
  gruvato: BLOCKED - iPad was unreachable
  lost-things-forge: BLOCKED - no agent input box detected
  gruvato: BLOCKED - GitHub run 46343603279) is still building 0.2.59
  gruvato: BLOCKED - failed jobs
  earshot: BLOCKED - no
  unknown: BLOCKED - don't merge this branch as it stands
  greeninbetween: BLOCKED - no agent input box detected
  earshot: BLOCKED - earshot-pm held EARS-84 because EARS-65's MinIO provisioner wasn't on relay main
  gruvato: BLOCKED - GRUV-241
  unknown: BLOCKED - local:systemd:system:update-notifier-download.timer
  earshot: BLOCKED - []
  pjangler: BLOCKED - Scheduler delay can fail priming/admission before the intended lock-expiry or child-timeout fault is installed
  gruvato: BLOCKED - the deploy refuses to go ahead if main moves past the commit the dry run checked
  greeninbetween: BLOCKED - rendering dropped to a median 8 fps
  earshot: BLOCKED - EARS-65’s required provisioner is backed up but absent from main
  lost-things-forge: BLOCKED - mise run check` still exits \**2\** on the pre-existing `dominics-pancake-stack@3` environment mismatch
  lost-things-forge: BLOCKED - no agent input box detected
  gruvato: BLOCKED - nothing
  gruvato: BLOCKED - the iPad build is running now
  gruvato: BLOCKED - finish the hub deploy
  earshot: BLOCKED - EARS-66 must land before Android; the supplied coordination state says EARS-66 remains blocked on the exact EARS-65 prerequisite missing from origin/main. EARS-65 remains explicitly local-only without owner push/main-merge permission. The EARS-84 agent backup comment is not an owner grant. No merge or release approval is given. These coordination facts were supplied by the caller, not refreshed through live services.
  lost-things-forge: BLOCKED - Payoff images show heavily overlapping, translucent tinted duck sprites. Individual shadow-family silhouettes are not sufficiently distinct at portrait scale.
  lost-things-forge: BLOCKED - Coverage remains unverified; four inherited art-size warnings
  gruvato: BLOCKED - iPad build on the Mac is still running
  gruvato: BLOCKED - GRUV-238 deployment and verification
  lost-things-forge: BLOCKED - mise run check and test:py remain red solely at the environment manifest's missing dominics-pancake-stack@3 row
  pjangler: BLOCKED - Independent review and landed-content checks remain for the parent
  earshot: BLOCKED - File-mutation verifier: 1 file edit(s) FAILED this turn despite any wording above that may suggest otherwise
  greeninbetween: BLOCKED - no agent input box detected
  gruvato: BLOCKED - lifecycle:triaged
  greeninbetween: BLOCKED - no agent input box detected
  earshot: BLOCKED - scope is at its limit of 2
  gruvato: BLOCKED - GRUV-238 hasn't shipped yet
  earshot: BLOCKED - operator-only actions
  greeninbetween: BLOCKED - Message not submitted (exit 3); did not retry
  greeninbetween: BLOCKED - authentication remains unavailable
  greeninbetween: BLOCKED - Trusted build and notification-capability sources, independent review, deployment and live private-route verification remain outstanding
  gruvato: BLOCKED - mobile-deploy-hub dry run
  gruvato: BLOCKED - two owner-account opt-ins
  gruvato: BLOCKED - ticket the four defects
  lost-things-forge: BLOCKED - Coverage remains unverified and release ready=false. Independent spec and visual-quality reviews, an authentic bound approval, and full admission/build are pending.
  gruvato: BLOCKED - nothing
  earshot: BLOCKED - blocked by EARS-84
  gruvato: BLOCKED - review
  earshot: BLOCKED - EARS-66 cannot be accepted against current main: its pairing contract names EARS-65 producer 48bd3abf31308cb83d92af70d37f2ce23e6eb624, which is not an ancestor of main c5bfeb301763d62cf4484b6e08adf4814dcca4f3. Main also lacks all seven tools/provision paths supplied by that producer. EARS-64 5e26c7e is contained in main.
  greeninbetween: BLOCKED - the PJAN-226 test run finishes
  earshot: BLOCKED - Independent exact-candidate spec/security and quality reviews and EARS-66 relay landing remain required before main integration
  gruvato: BLOCKED - GRUV-238 is still uncommitted while the browser suites finish
  greeninbetween: BLOCKED - CPU-starved at a median 6 fps
  gruvato: BLOCKED - finish verification, push owned changes, obtain independent review, then deploy through mobile-deploy-hub
  greeninbetween: BLOCKED - running both heavy jobs at once could make timing-sensitive tests fail
  earshot: BLOCKED - operator-only actions
  greeninbetween: BLOCKED - npm registry still shows 1.5.90 as the latest version
  lost-things-forge: BLOCKED - pack lint and Forge build admission reject unverified exact-candidate coverage
  gruvato: BLOCKED - builder agent never committed or pushed GRUV-238
  lost-things-forge: BLOCKED - Full repository check fails; the candidate adds a missing environments.json entry, while a separate missing entry already fails on base main. Exact-candidate Secret Win lint and admission also reject the unverified evidence.
  gruvato: BLOCKED - GRUV-238 still isn't committed
  transcription-queue: BLOCKED - Gateway remediation
  greeninbetween: BLOCKED - no agent input box detected
  gruvato: BLOCKED - builder completion
  holocene: BLOCKED - no agent input box available
  greeninbetween: BLOCKED - dependencies and publication approval
  earshot: BLOCKED - the EARS-84 relay worker stopped because the reviewed EARS-65 branch (`48bd3ab`), which the pairing work depends on, existed only on this disk
  gruvato: BLOCKED - GRUV-238 is still not committed
  earshot: BLOCKED - Q1
  earshot: BLOCKED - Only implemented output is FFmpeg's null muxer. Guard prohibits device output, and receipts intentionally report detected/failed. Nonzero PCM does not satisfy working Linux playback.
  holocene: BLOCKED - operator draft is unfinished
  greeninbetween: BLOCKED - no agent input box detected
  lost-things-forge: BLOCKED - no agent input box detected
  gruvato: BLOCKED - GRUV-238 isn't committed or released yet
  greeninbetween: BLOCKED - match launch wasn’t reached before the bounded budget ended
  gruvato: BLOCKED - required checks pass
  earshot: BLOCKED - Required EARS-65 implementation is absent from fetched main. Assignment explicitly prohibits broadening scope to merge this prerequisite.
  earshot: BLOCKED - Crank did not authorize the EARS-83 readiness exception
  greeninbetween: BLOCKED - operator-only deletion approval
  greeninbetween: BLOCKED - bumper file
  greeninbetween: BLOCKED - test suite is running now
  gruvato: BLOCKED - GRUV-238 is still being built
  lost-things-forge: BLOCKED - Exact-candidate pack lint remains unverified: the shared Secret Win runner cannot dispatch drag/move input, and independent review receipts are pending. Release remains ready:false
  unknown: BLOCKED - nothing
  pjangler: BLOCKED - Coverage cannot see ~24 esbuild-bundled suites: add inline sourcemaps and compute totals from src/ only
  greeninbetween: BLOCKED - CI run 46338035479 is in progress
  earshot: BLOCKED - Krebs controls dispatch from Todo
  greeninbetween: BLOCKED - no agent input box detected
  holocene: BLOCKED - no agent input box available
  greeninbetween: BLOCKED - Jarad
  earshot: BLOCKED - EARS-84
  unknown: BLOCKED - Decide Candybar ownership or retirement for both update-notifier timers and the unowned earshot-pm execution b0a35860840f
  earshot: BLOCKED - no-relay QR path
  greeninbetween: BLOCKED - Hindsight authentication remains unavailable
  greeninbetween: BLOCKED - workflow is still running
  holocene: BLOCKED - operator draft is unfinished
  lost-things-forge: BLOCKED - no agent input box detected
  greeninbetween: BLOCKED - no agent input box was available
  pjangler: BLOCKED - some tests passing, some failing
  holocene: BLOCKED - no agent input box available
  greeninbetween: BLOCKED - no backlog ticket is free to start
  greeninbetween: BLOCKED - check workflows, land after checks and reviews pass, park deletion for an exact ask
  greeninbetween: BLOCKED - pane is blocked or operator-only
  greeninbetween: BLOCKED - CI run 46334828948 is running
  greeninbetween: BLOCKED - waiting on Jarad to provide the canvas file
  pjangler: BLOCKED - full 141-suite gate or run the reported store repo
  greeninbetween: BLOCKED - PJAN-233 isn't closed yet
  holocene: BLOCKED - no agent input box available
  greeninbetween: BLOCKED - POOL-191
  greeninbetween: BLOCKED - posting the Facebook video requires Jarad’s approval
  earshot: BLOCKED - product decision
  gruvato: BLOCKED - nothing
  holocene: BLOCKED - operator draft is unfinished
  lost-things-forge: BLOCKED - no agent input box detected
  earshot: BLOCKED - keep reserved steps parked
  greeninbetween: BLOCKED - memory access needs its credential owner’s attention
  greeninbetween: BLOCKED - operator-only approval to post the Facebook video
  holocene: BLOCKED - operator draft is unfinished
  lost-things-forge: BLOCKED - send was not submitted (exit 3)
  gruvato: BLOCKED - tool-call limit
  greeninbetween: BLOCKED - iOS lane is still on its build, check and install step for the iPad
  greeninbetween: BLOCKED - verify build
  holocene: BLOCKED - no agent input box available
  tiktoktrivia: BLOCKED - project-memory access failed authentication
  greeninbetween: BLOCKED - operator-only approval to post the Facebook video
  holocene: BLOCKED - operator draft is unfinished
  lost-things-forge: BLOCKED - TOLT-274
  greeninbetween: BLOCKED - Real deploy 46329126053 is still building on both lanes
  holocene: BLOCKED - no agent input box available
  greeninbetween: BLOCKED - CI run (46334828948) is in progress
  greeninbetween: BLOCKED - Facebook publication is parked for Jarad
  holocene: BLOCKED - operator draft is unfinished
  pjangler: BLOCKED - missing `gittag-bare`
  lost-things-forge: BLOCKED - implementation dispatch stays with Krebs
  greeninbetween: BLOCKED - Version 0.0.176 isn't out yet
  greeninbetween: BLOCKED - Neither workflow has finished
  earshot: BLOCKED - owner-only or blocked
  lost-things-forge: BLOCKED - foundry/environments.json` lacks `dominics-pancake-stack@3`
  greeninbetween: BLOCKED - main had moved past the commit
  unknown: BLOCKED - agent turn ended without a proper handback
  tolt: BLOCKED - environment registry sync
  pjangler: BLOCKED - blocked parity migration without discarding `registry.upsert`
  pjangler: BLOCKED - Coverage reporting is currently broken and underreporting
  unknown: BLOCKED - unknown:hermes:earshot-pm:b0a35860840f
  earshot: BLOCKED - Jarad
  earshot: BLOCKED - operator-only items for Jarad
  greeninbetween: BLOCKED - ran out of steps for this turn (20 tool calls) before finishing
  greeninbetween: BLOCKED - background dry run
  greeninbetween: BLOCKED - unrelated error on `agent-fleet-operations` in that shared catalog
  greeninbetween: BLOCKED - check build page
  holocene: BLOCKED - terminal_100 -> pane not accessible for messaging (no input box available, shell/scrolled/busy state)
  greeninbetween: BLOCKED - discovery_wire_test
  lost-things-forge: BLOCKED - Without a valid ticket, I cannot:
  greeninbetween: BLOCKED - discovery_wire_test
  lost-things-forge: BLOCKED - no
  gruvato: BLOCKED - iPad/S26 hardware
  gruvato: BLOCKED - GRUV-228 waits on the iPad and GRUV-217 waits on the S26
  greeninbetween: BLOCKED - PJAN-171 CI
  gruvato: BLOCKED - Jarad's iPad as unavailable
  greeninbetween: BLOCKED - Review checks are not blockers
  gruvato: BLOCKED - no
  gruvato: BLOCKED - owner-filed High/Urgent bug or gate refresh
  holocene: BLOCKED - HOLOC-51
  greeninbetween: BLOCKED - publish step failed
  greeninbetween: BLOCKED - task failed due to timeouts and validation errors
  lost-things-forge: BLOCKED - pause interruption
  greeninbetween: BLOCKED - CI for PJAN-171 is still pending
  greeninbetween: BLOCKED - ran out of steps for this turn (20 tool calls) before finishing
  greeninbetween: BLOCKED - wait for PJAN-171 CI
  gruvato: BLOCKED - CRON_FAILURE
  earshot: BLOCKED - Jarad re-runs catalog scan on submission day, then opens one-file PR to NousResearch/hermes-agent with pr-description.md as body (via AutomaticAI-io member account)
  pjangler: BLOCKED - Done
  earshot: BLOCKED - Jarad to open
  greeninbetween: BLOCKED - CI run (46329122921) is pending
  earshot: BLOCKED - agent:working` should be removed before dispatch, but pilot's `px label` commands only support automatic lifecycle/agent labels—custom labels like `hermes`, `distribution`, `needs-jarad`, `agent:working` require a sweeper or manual removal
  holocene: BLOCKED - terminal_100 -> pane not accessible for messaging (no input box available, shell/scrolled/busy state)
  gruvato: BLOCKED - evidence-only
  greeninbetween: BLOCKED - symlink problem
  pjangler: BLOCKED - missing Plane API keys in test fixtures
  holocene: BLOCKED - terminal_100 -> pane not accessible for messaging (no input box available, shell/scrolled/busy state)
  gruvato: BLOCKED - Jarad
  greeninbetween: BLOCKED - skillex vendor sync` refuses to run because of an unrelated catalog error on `agent-fleet-operations`
  lost-things-forge: BLOCKED - Delegation backend misconfigured — cannot spawn worker. No direct authorization exists to implement TOLT-214
  gruvato: BLOCKED - terminal_3
  greeninbetween: BLOCKED - plan
  greeninbetween: BLOCKED - API quota error (429)
  gruvato: BLOCKED - more testers
  gruvato: BLOCKED - pnpm refuses to run scripts until it reinstalls dependencies
  greeninbetween: BLOCKED - CI run 46327285887 is in progress
  unknown: BLOCKED - systemd:system:update-notifier-download.timer
  greeninbetween: BLOCKED - unsafe source archive link
  greeninbetween: BLOCKED - ran out of steps for this turn (20 tool calls) before finishing
  greeninbetween: BLOCKED - full suite passes
  greeninbetween: BLOCKED - full gate
  greeninbetween: BLOCKED - POOL-191
  greeninbetween: BLOCKED - wait for deploy
  greeninbetween: BLOCKED - cancelled deploy shouldn't block the next one
  greeninbetween: BLOCKED - API rate limits
  holocene: BLOCKED - pane not accessible for messaging
  tolt: BLOCKED - operator/owner items remain
  unknown: BLOCKED - 0 human recruiter replies
  greeninbetween: BLOCKED - Two things in the repo don't match the live setup
  greeninbetween: BLOCKED - pause social campaign per operator "don't post anything"
  greeninbetween: BLOCKED - ran out of steps for this turn (20 tool calls) before finishing
  lost-things-forge: BLOCKED - environment issue (NumPy import failure in the foundry’s speech workflow)
  earshot: BLOCKED - the catalog only accepts submissions from the repo's owners
  greeninbetween: BLOCKED - the dashboard redeploy
  holocene: BLOCKED - no
  greeninbetween: BLOCKED - QA harness timeouts prevent polish findings
  lost-things-forge: BLOCKED - one of those tickets moves
  lost-things-forge: BLOCKED - stuck crank draft
  holocene: BLOCKED - no agent input box — the pane view is scrolled
  tolt: BLOCKED - operator-only actions and other owners' tickets
  earshot: BLOCKED - adversarial review workflow
  holocene: BLOCKED - stray '\'
  lost-things-forge: BLOCKED - the pane's input box holds an unsubmitted [crank]-tagged message
  gruvato: BLOCKED - 429
  lost-things-forge: BLOCKED - non-blocking
  lost-things-forge: BLOCKED - no
  greeninbetween: BLOCKED - posting the Facebook firehose video is a client-visible publication, which I can't approve
  tolt: BLOCKED - API-key auth error
  greeninbetween: BLOCKED - Nothing else is blocked or waiting on you
  tolt: BLOCKED - Desk vs template dashboard files have \**pre-existing drift at line 541\**: the template's `origin` heuristic includes `or "agent-filed" in labels`; the desk copy lacks it. Both are committed states — not introduced by this change — but the two copies are no longer in sync beyond this fix.
  earshot: BLOCKED - take EARS-57 now
  lost-things-forge: BLOCKED - one failure — `test_supplied_preflight_*`
  gruvato: BLOCKED - without holding for sign-off
  flume: BLOCKED - launch_blocker
  lost-things-forge: BLOCKED - pane scrolled/no input box
  greeninbetween: BLOCKED - server and cockpit CI checks on `bc662416` and the image build finish
  greeninbetween: BLOCKED - pause decision parked for Jarad
  earshot: BLOCKED - Glama description edit
  lost-things-forge: BLOCKED - freezer-eggs@9 pack_lint exits 1 with 2 pre-existing audio errors (set_goal ordering, unbuilt effect 'snick'); unrelated to Secret Win coverage — its coverage line is unknown as expected
  earshot: BLOCKED - Telegram and physical phones are untested with the plugin
  greeninbetween: BLOCKED - CI
  lost-things-forge: BLOCKED - pre-existing ltf-make-game failure test_job.JobTest.test_supplied_preflight_actual_tools_bytes_receipts_sdk_and_classic_regression
  gruvato: BLOCKED - Neither review has started
  gruvato: BLOCKED - Jarad
  lost-things-forge: BLOCKED - candidate bytes changed; evidence is stale
  greeninbetween: BLOCKED - the pane needs the operator's view restored before anything can land
  greeninbetween: BLOCKED - CI run 46317438932 (ac377c8) is running
  tolt: BLOCKED - dashboard board-read parse failure
  greeninbetween: BLOCKED - no submittable input box at the bottom right now
  lost-things-forge: BLOCKED - pane busy/no input box
  holocene: BLOCKED - stray '\'
  gruvato: BLOCKED - tool-call limit
  lost-things-forge: BLOCKED - pane busy on the already-queued TOLT-238 directive
  gruvato: BLOCKED - GRUV-237 workflow is still running
  gruvato: BLOCKED - operator-only
  lost-things-forge: BLOCKED - CI
  earshot: BLOCKED - live check
  unknown: BLOCKED - unknown:hermes:earshot-pm:b0a35860840f
  lost-things-forge: BLOCKED - pane view is scrolled/busy (exit 2 twice); needs the view at the bottom before a send will land
  greeninbetween: BLOCKED - Run 46315434784 (769ce60), for PJAN-190 and PJAN-192, is in progress
  lost-things-forge: BLOCKED - player delivery
  lost-things-forge: BLOCKED - Owner vetting (AC 7) is now his action
  gruvato: BLOCKED - Jarad
  greeninbetween: BLOCKED - zcrank-send returned exit 3 (not submitted, box cleared — pane likely busy with its 4 running shells)
  holocene: BLOCKED - zcrank-send refused (exit 2) — a stray '\' operator draft sits in the box, and it is not a finished instruction, so relaying it would be wrong and no other send path is permitted
  lost-things-forge: BLOCKED - zcrank-send refused with exit 2 (no agent input box — the foreground shell from its last turn is still running, same as the prior fire)
  holocene: BLOCKED - zcrank-send refused with exit 2 (no agent input box — shell, scrolled, or busy)
  tolt: BLOCKED - App Store Connect "Add for Review"/Submit is a client-visible store action reserved for Jarad, and the iPad UI Automation toggle sits on his physical device
  greeninbetween: BLOCKED - CI run
  greeninbetween: BLOCKED - zcrank-send refused (exit 2, no input box — pane is at a shell or busy)
  lost-things-forge: BLOCKED - shell is still running in the foreground
  lost-things-forge: BLOCKED - waiting on their blockers
  holocene: BLOCKED - stray `\` operator draft
  greeninbetween: BLOCKED - Run 46313490070 (`878f8ca`, PJAN-172) is still running
  holocene: BLOCKED - no agent input box
  tolt: BLOCKED - App Store Connect "Add for Review"/submit is a client-visible store action reserved for Jarad, and the iPad UI Automation toggle is his device setting
  greeninbetween: BLOCKED - CI run
  greeninbetween: BLOCKED - Jarad is typing his own answer
  gruvato: BLOCKED - Needs Jarad:
  greeninbetween: BLOCKED - npm doesn't show 1.5.85 yet
  gruvato: BLOCKED - no send
  gruvato: BLOCKED - testers (GRUV-159)
  greeninbetween: BLOCKED - full suite is still running
  earshot: BLOCKED - live check on two real gateways is still running
  lost-things-forge: BLOCKED - I cannot generate and validate the exact SHA256s live because the Forge pack directories are out-of-sync with the game repo's candidateHash computation at runtime
  holocene: BLOCKED - zcrank-send refused with exit 2 — no agent input box at the bottom of the pane (shell, scrolled view, or busy)
  greeninbetween: BLOCKED - nothing
  ... showing 400 of 1407 detail lines

COVERAGE
--------
5 of 5 enabled sections completed.
No section is degraded.

| section | status | generated | fresh until | reason |
|---|---|---|---|---|
| dev-activity | complete | 2026-12-03T01:32:13.451730Z | 2026-12-04T01:32:13.451730Z | - |
| fleet-health | complete | 2026-12-03T01:32:13.457697Z | 2026-12-04T01:32:13.457697Z | - |
| pr-maintenance | complete | 2026-12-03T01:32:14.416848Z | 2026-12-04T01:32:14.416848Z | - |
| report-delivery | complete | 2026-12-03T01:32:14.561155Z | 2026-12-04T01:32:14.561155Z | - |
| turn-facts | complete | 2026-12-03T01:32:14.770357Z | 2026-12-04T01:32:14.770357Z | - |
Required: dev-activity (complete), report-delivery (complete).
Overall status partial is derived from the run manifest above, not asserted.

Run ddr-2026-11-29-89e66900 · generated 2026-12-03T01:32:14.802865Z · overall status: partial
