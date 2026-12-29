# 33GOD Pipeline Changelog

This changelog records changes that affect more than one 33GOD component. It is
fed by `changes/*.jsonl`; update both when a contract shifts.

## 2026-12-29

### Add-accomplishment is agentic artifact authoring

Correct the misleading list-first command to `/add-accomplishment`, retaining its stable canonical record ID and retiring the old public name without an alias. The model researches the original prompt, discussion, decisions and delivery evidence, then authors an audience-reviewed accomplishment artifact linked to a durable recognition. Listing/showing/filtering remain deterministic `outcomes.py` CLI operations; `command-create` remains agentic planning.

The deterministic report packager renders HTML, Markdown and a digest manifest from researched inputs and verifies exact recognition readback when requested. It does not research, publish or emit events. Artifact delivery uses the existing artifact-service and verified terminal receipt. Same-ID command rename now previews and retires only unchanged receipt-owned stale outputs in selected native roots, preserving foreign files, aliases, other commands and the shared plugin manifest.

## 2026-12-28

### Operator Pushback companion

The platform provides source-linked operator correction capture, query, reassessment history and versioned HTML/Markdown reports through existing repo-decision events and Candystore. The hub routes to that workflow. Pushback is not an incident or independent proof of quality; contribution metrics remain unavailable without a defined decision cohort. Publication-link decisions preserve exact report revisions separately from adoption assessments.

### Canonical commands: one registry, six native projections

The platform command validator/renderer and receipt-managed preview/apply/check interface now consume single authored records from the private agents repository. `accomplishments` and `command-create` are installed as native projections for OpenCode, Claude, Codex, Kimi, Gemini and Agy. Skillex owns authoring semantics and lazy lineage; platform agent-CLI owns native plumbing; PJangler and Flume remain identity authorities. Existing identity adapters, legacy commands and directory aliases are preserved.

OpenCode native invocations verified filtered and default accomplishments plus inspection-only command authoring. Codex reached the correct workflow but sandbox network restrictions blocked the query; the other clients retain individually documented configuration, model, login or permission limits. Renderer tests and no-op installs are not universal runtime parity. See `agent-cli/VERIFICATION.md`. Supported Skillex vendor refresh still refuses preserved digest drift; source-qualified routing is not catalog activation.

### Operator-recognized system outcomes

The platform source hub routes daily recognition and private source-linked outcome queries through Bloodbank and Candystore. Recognition is an operator assessment, not independent I-20 verification; publication and activation are separate from this source change. Private prompts are not committed to this public repository.

### Source-linked operational incidents

Bloodbank defines append-only incident facts and exact-envelope replay. Candystore persists incident facts independently of telemetry retention and exposes list/search/show/trace with resolution, recurrence and content-conflict visibility. The platform authors facts, resolves applied fixes by default, freezes report inputs, and links verified versioned HTML/Markdown publications through the existing artifact service. Full source snapshots remain in an authorized private archive. The hub routes agents to the workflow; existing Dev Journal observations, Operator Pushback and outcome recognitions retain their distinct meanings.

### DeLoDocs knowledge workspace boundary

DeLoDocs now owns its knowledge-workspace hub, while Skillex distributes it and the official Obsidian CLI definition. Originals and independent annotations remain distinct from producer-managed projections; source ownership follows the producing component. The accepted decision is `docs/decisions/2026-12-28-delodocs-knowledge-workspace.md`. Desktop access is explicit and verified, without making headless producers depend on Obsidian. This is a source contract; activation and live verification are separate steps.

## 2026-12-20

### Marketing site owns its nightly refinement

The front page and component Tour now live in the `marketing/site` submodule
(`delorenj/33god-overnight`), not `33god-platform/overnight`. The nginx read-only
mount follows the canonical checkout. Flagship exhibits link directly to their
Tour sections; dated snapshots no longer claim to be current-week/current-day.
The Atlas launch-page record now points at that owner and describes the actual
flagship-and-Tour experience rather than the retired overnight story.

The reusable `marketing-site` skill in the Skillex catalog owns bootstrap and
bounded refinement execution. The marketing repository declares pipeline/Atlas/
store sources, full front/Tour coverage, and its check/deploy interfaces. Candybar
`33god-marketing-refinement` is the sole nightly clock (02:17 America/New_York).
The pass uses Impeccable and antislop, preserves factual availability and dated
figures, and can commit, push and deploy useful refinements without a human gate.
A reasoned no-change sweep is valid. No Hermes recurring job or extra timer was
created. Runtime state, overlap locks and token accounting stay outside Git.

## 2026-11-01

### Stitch UX ideation handed into BMAD UX

Skillex selects the canonical Stitch CLI 0.12.1 skill in `min-global`, and the
33GOD hub routes UX ideation through Stitch and BMAD UX. BMAD Discovery captures
intent first. Screen/variant generation is optional and requires authorization
for the target project and external content; generated concepts are not UX
decisions. The user chooses a direction, exports live under the BMAD run's
`.working/stitch/<screen-id>/<unique-export>/`, and `.working/stitch/handoff.md`
records prompts, IDs, provenance, selection and open questions. BMAD Finalize
reconciles chosen ideas into DESIGN.md and EXPERIENCE.md; those spines win on
conflict. The bounded read-only backfill checks canonical links and set membership,
not CLI authentication, actual generation, or global/fleet activation. The
pre-existing global activation ownership blocker remains outside this slice.
The tracked `skills/33god-hub` directory is a separate stale copy, not treated
as canonical or silently migrated here.

## 2026-10-27

### Candybar schedule view handed to Holocene (I-7)

Candybar's `holocene-view-contract.md` now pins the live-stream wire format:
the SSE event names and payloads, `<candybarId>@<fireTime>` patch keys and
patch rules, `Last-Event-ID` resume with `reset` on a gap, and the id-only
frames sent outside a requested window. The API is live at
`https://candybar.delo.sh`. The view itself is Holocene scope, filed as
`HOLOC-24`. Candybar keeps the contract and the API in step through tests that
parse the contract file.

## 2026-10-26

### Candybar component identity corrected

Registered Candybar as the live Bloodbank cron framework, with its registry,
minute dispatcher, host executor and reversible migration ledger. The platform
skill route and product card no longer describe the retired topology UI.
This records the existing component boundary; it does not move scheduler
ownership into the platform Compose projection.

## 2026-10-23

### Aperture G2 isolated integration-plane artifact

Added the `god-g2` bundle: fresh n8n/Postgres, three newly authored sanitized
workflows and a local HTTP→JetStream demo outbox. The synthetic webhook is the
only active workflow; Plane ingress is an inactive fail-closed
`TEMPLATE-NOT-LIVE`, with credential binding explicitly unresolved. No live n8n
state, credentials, host ports or production networks are adopted. Curator is
explicitly deferred pending extraction from its vault-local implementation.
Per-image arm64/amd64 manifest checks and host execution evidence live in the
bundle's `PROOF.md`; amd64 proof is not arm64 deployment acceptance. No G1
attachment, production cutover or paid-hosting authorization is implied.


## 2026-10-16

### Holocene Wax tab released over the HeyMa control surface

Holocene's read-only Wax tab shipped to production (holocene `caeb75b..aac0916`).
The API route `/api/modules/wax/catalog` reads `wax catalog --json` from the live
HeyMa checkout, allowlist-projects the payload (no env, no command bodies, no
stderr), caches within a TTL, and reports a DOWN source on CLI failure rather
than healthy emptiness. The tab draws passes with bounded outcome counts,
pipeline cards with authored/compiled drift, recent runs with machine reason
codes only, and the worker freshness strip (live heartbeat, busy state).
Deployed and verified live: `holocene-api.service` rebuilt and restarted, the
`holocene-web` container force-restarted under compose project `33god-platform`
and healthy with `/wax` in the build manifest, and an authenticated browser
check of `https://holocene.delo.sh/wax` rendered live data with zero console
errors. Boundary unchanged: Holocene stays read-only — pass enablement, pipeline
compiles and runs happen only in the Wax CLI or n8n, and n8n can never become a
second scheduler. The Wax daemon + n8n adapter deploy in HeyMa is a separate
slice owned there. Parent integration: holocene gitlink `a8bdfa9` → `aac0916`.

## 2026-10-03

### Pilot adopted as a monorepo submodule (33GOD-79)

The Pilot repository (px, the Plane board CLI every agent and human on the
fleet drives) moved from `~/code/pilot` into the monorepo as a genuine git
submodule (`pilot/`, origin `git@github.com:delorenj/pilot.git`, gitlink
160000). Local checkout state and history are preserved: a 498-file pre/post
hash comparison plus all 65 snapshot symlink targets initially showed only the
intended `.project.json` `repo_path` change. A subsequent project-only Skillex
projection regeneration converged the five copied skill files
(`bmad-loop-setup` SKILL.md + assets/module.yaml; `bmad-loop-sweep` SKILL.md,
migration-mode.md, automation-mode.md) byte-for-byte to the
`skillex/all-skills` canon and reanchored 56 skill symlinks one directory
deeper (`../../../skillex/...` to `../../../../skillex/...`), each preserving
its same canonical absolute destination; all 107 current skill links resolve
with zero dangling. The 373 displaced original copied-skill payloads are
durably preserved, hash-verified against the pre-adoption archive, in the
ignored untracked `pilot/.bmad-loop/import-originals/2026-10-03-pilot-adoption/`
together with that archive itself; the /tmp evidence copies remain in place.
The pjangler project registry was
reindexed so project `px` resolves at the new canonical path. The PATH
executables `px`, `pilot`, and `px-supervised` now resolve into the monorepo
checkout; a compatibility symlink keeps the legacy `~/code/pilot` path working
for external references. Git history, board, project, and agent identity are
unchanged (child HEAD still `cda8257`, equal to `origin/main`; PX board,
project `px`, no deployed agent). A platform component record now
describes Pilot in `components/pilot.yaml`. Parent integration: 33GOD-79.

Status of this change: landed 2026-10-06. The child `.project.json` path edit
is pilot `8e02b20`, and the parent submodule metadata (`.gitmodules` + gitlink
at `8e02b20`) is committed here; both are pushed. The `~/code/pilot`
compatibility symlink is no longer present, so the monorepo path is the only
one. The reusable `pj import` feature remains PJAN-165, requested and not
implemented.

## 2026-10-02

### Real-speech and durable-answer seams

After HOLOC-9's accepted fixture baseline, I-2.2 requests durable final assistant
answers from Bloodbank; I-2.3 requests isolated emulator speech recognition and
local diagnostic playback from Holocene. These independent slices preserve the
full driving/Vox product goal without labeling local audio or processing receipts
as live agent conversation. Known synthetic input is authorized, not room recording,
assistant-default changes, account updates, Play uploads, or vehicle work. Runtime
activation and eventual integrated verification remain separate, serialized gates.

### Honda AAOS fixture experiment and refreshed integration findings

HOLOC-9 produced an isolated native Android diagnostic fixture and installed it
on Honda's API 33 9-inch emulator candidate. Independent build and specification
checks reproduced the artifact, synthetic labels, bounded microphone plumbing,
recognizer no-match, and pause cancellation. The image is not exact Civic firmware;
no actual vehicle installation or driving conversation is claimed.

Quality review reproduced cold Gradle integrity, incomplete image-install, and
license-receipt defects, followed by two installer recovery regressions. All five
are repaired and independently cleared. Final checks include 27 tooling tests,
10 Android tests, substantive Android lint/build, and TypeScript checks; existing
workspace lint remains stub-only. Specification review and the canonical acceptance
gate pass. Holocene main publishes `41d9ba22bf97b55be2b7a50dccbec2e787abeee4`;
this parent pins that exact accepted diagnostic slice.

The old HeyMa missing-final-transcript-fields finding is superseded: Wax now
finalizes canonical fields through its outbox. Mobile ingress/correlation, runtime
identity and answer publication, Vox playback, category/OEM distribution, and
non-screen driving behavior remain explicit integration gates.

### Holocene Auto targets factory Honda AAOS

Vehicle identification corrects the earlier unrestricted-head-unit assumption:
Holocene Auto targets the 2026 Civic Si's factory 9-inch Google built-in AAOS
system. Honda's 9-inch API 33 emulator is a development candidate, not an exact
firmware claim; Honda explicitly excludes ADB on actual vehicles.

The eight capabilities retain driving-first hands-free use. Host UX restrictions,
category eligibility, Automotive testing/distribution, and non-screen mic/assistant
access are now explicit feasibility gates. The next owner-led request is a bounded
Holocene emulator spike; no SDK license acceptance, Play upload, or car installation
is implied by this planning update.

## 2026-09-30

### Holocene Auto cross-project spec

Defined the standalone Android head-unit walking skeleton and `33GOD:I-2`
integrated outcome. First release must support hands-free agent selection,
normalized activity summaries, confirmed targeted instructions, explicit broadcast
facts, and real spoken replies while driving; detailed browsing remains parked-only.

The spec separates existing event/replay and logical-thread invocation seams from
missing session joins, mobile voice ingress, schema-aligned transcription, answer
publication, and Vox bus adapters. Child PMs own implementation. This is planning
only: no tickets, commands, app installation, or runtime activation were dispatched.

## 2026-09-20

### The workforce leaves PJangler for Flume

PJangler is a project bootstrapper and registry. It was also the entire Hermes
agent fleet -- deploy, profiles, systemd, the org chart, health -- which was
about half its source. All of it moved to **Flume**, revived as the workforce
component and back in the registry: `src/fleet/**` (20,090 L), the provisioning
chain, `HermesAgentRecipe`, the eight `hermes.*` / `systemd.sentinel` parity
rules, `contracts/fleet-contract.yaml` (now `contracts/handbook.yaml`), the
`templates/hermes-agent` submodule, eleven test suites and the
`agent-fleet-operations` runbook.

The command surface is corporate, because an agent is an employee:
`flume hire` / `onboard` / `offboard`, `flume roster` (alias `org`),
`flume record`, `flume review`, `flume handbook validate`, `flume audit` /
`remediate`. A review still returns three verdicts, not two -- in good standing,
on notice, and **unable to assess** for an observation that could not be trusted.

**The two-way cycle is cut.** The template used to shell into `pj migrate
hermes.runtime-singleton`, and PJangler used to run the template's
`providers/*.sh` inside a fake Hermes role tree to create a *project's* ticket
board. The adapters are canonical in `krebs/adapters/tp/` now -- where
`components/krebs.yaml` had declared Krebs's source of truth all along, behind a
README describing that exact interface with nothing implementing it -- and the
template vendors a mirror with a byte-equality test. The runtime-singleton
redirect is a config key (`[fleet] flume_bin`), which reaches all 74 deployed
copies of `20-runtime-repo.sh` on this host; `fleet-sync` iterates the registry
and would have reached only 25. `flume remediate` keeps `migrate` as a frozen
alias so that argv keeps working.

Ownership follows the handbook rather than habit: `.project.json.agents` is a
one-way projection Flume writes and PJangler reads, and `pj project identity`
now reports an abandoned agent instead of deleting its row.

Not activated by this change: nothing about the live workforce moved. 25
employees, 18 active gateways and every `~/.hermes/*` file are byte-unchanged,
verified against a snapshot taken before the split.

## 2026-09-17

### Momo, Pilot and Krebs execution contract v2

Krebs now owns the ticket execution implementation, with Postgres attempts,
fenced commands, provider intents, recovery and an event outbox. Pilot exposes
the authenticated command path through Bloodbank; Momo supplies the shared PM
playbook; PJangler validates manifest bindings; Hermes provides supervised run
adapters. Existing project-health behavior is kept in a separate Krebs module.

The implementation passed adversarial corrections and its required integration gate.
The updated Momo skill has been loaded through the native 33GOD and James Brennan
Hermes runtimes, and isolated transport/provider checks plus a live Candystore
event probe are recorded. **No board is activated for managed execution yet.**
A pinned host release is installed with passing migration/health and disabled startup.
Native actor enrollment and verified writer cutover remain per-board gates.
See `../krebs/docs/rollout-evidence.md` for exact proof and limitations.

## 2026-09-13

### Global Git ignore policy and reviewed repository parity

CommonProject no longer copies a developer's global ignore into generated
repositories or emits negations that make client-specific agent directories
durable project state. It preserves existing `.gitignore` content and appends
only the portable project contract. PJangler's `bmad.cli-roots` parity rule now
removes only its exact retired override lines, keeps `.agents/` canonical, and
leaves the Git index untouched.

Skillex distributes the standalone `gitignore-maintenance` skill through the
minimum global set. That skill owns effective-rule provenance, repo
simplification, and the reviewed already-tracked parity workflow with local-file
preservation plus commit/push. The `gitignore-global-policy-v1` read-only
backfill inventories old component repos without silently untracking anything.

## 2026-08-26

### Canonical event journey and skill dependency reconciliation

Documented and live-verified the full facts and intent journeys: Plane workspace
tenants use one raw-body HMAC n8n provenance boundary; n8n publishes canonical
facts to Bloodbank; Candystore durably projects them; Holocene reads the
projection; command producers publish intent to the Bloodbank work queue; and
the Hermes gateway validates, registry-gates, journals, dispatches, and returns
correlated lifecycle facts.

The active workflow `iMw484J1ZCqKME2C` was reconciled after its trust/routing
parameters drifted. The restored active version selects 1Password references by
`webhook_id`, rejects invalid HMAC before publication, and resolves canonical
project identity before publishing. A signed test event was observed on
JetStream and read back from Candystore as
`6f51892f-14c4-5883-9885-c40602fdba7b`; the paired invalid-signature test
published nothing. Port `8477` remains retired.

Audited 184 Skillex packages and 67 activated 33GOD skill packages, then updated
the eight direct dependency owners across Bloodbank, Skillex, 33god-platform,
PJangler, Krebs, and Momo. Stale `.plane.json`, `task.inbox.new`, duplicate
ticket-fact emission, per-agent command consumers, and Plane `/event` guidance
were removed or explicitly prohibited. The root editable Excalidraw source now
contains platform context, Plane component focus, event/producer trace, and
command/consumer trace views.

The command success path remains historically proven by five completed journal
entries, but current fleet configuration has zero enabled Bloodbank routes.
That default-deny present state is now explicit everywhere; service health is
not reported as dispatch eligibility.

Reconciled the root semantic gate and component architecture with the live
Candystore durable subscription: `bloodbank.evt.>` receives every subject
admitted by `BLOODBANK_EVENTS`, including its v1 wildcard and explicit v2
maintenance subject. The stream remains the admission boundary; broadening the
durable-history consumer does not authorize arbitrary event versions.

## 2026-08-21

### Toad retirement and recursive fanout guard

Toad is retired from the active 33GOD component graph. Its submodule,
component manifest, catalog entries, and projected agent skills were removed;
the remote repository remains the recovery boundary. PJangler is now the sole
deterministic project lifecycle authority, with Momo retaining ongoing project
orchestration.

CommonProject `4d1b8dd` adds a fail-before-mutation topology check to skill
fanout. It rejects any projected destination that is equal to or nested inside
the resolved skill source, including catalog aliases that resolve to a project
root. PJangler `ff29bfc` pins that guard. The focused topology suite and the
full CommonProject suite pass; the repository-wide PJangler suite reaches an
unrelated pre-existing PJAN-57 fixture incompatibility with the installed
`mise` parser after all fanout and security checks pass.

## 2026-08-13

### ACP BMAD and Plane traceability

The delegated `33god-pm` BMAD flow produced and adversarially reviewed the ACP
product delta, PRD reconciliation, architecture spine, seven epics, 21 stories,
readiness assessment, dependency/ownership ledger, evidence ledger, and session
memlog. Git/BMAD remains authoritative; this completes Stage 0 planning only and
does not prove or authorize an ACP deployment.

The stale archived `33GPM` board binding was replaced with the active `33GOD
Platform` binding. Plane now contains `33GOD-4` through `33GOD-32`: one ordinary-
issue initiative container, seven epics, and 21 stories. All 28 non-root parent
links passed authoritative readback. Bloodbank thread and command lineage, every
real Plane ID, and the operator approval boundary are preserved in
`knowledge/33god-pm-litellm-acp-dispatch.yaml`.

The dispatch exposed a credential-loader defect: the upstream Plane adapter
sourced the entire shared fleet dotenv, allowing unrelated command substitutions
or credential helpers to execute. `PJAN-58` is complete. The generated 33GOD PM
adapter reads only `PLANE_<WORKSPACE>_API_KEY` as inert data; the canonical Hermes
template (`7f32bd2`) and PJangler projection (`4959e45`) carry the same fix. A
regression test proves unrelated dotenv commands are never evaluated.

### Agent session broker boundary

Approved the LiteLLM Agent Control Plane for a gated evaluation as 33GOD's
subordinate agent execution/session broker. ACP is explicitly not the 33GOD
control plane: Flume retains workforce and delegation policy; PJangler and the
fleet registry retain permanent identity; Bloodbank retains command ingress;
Candystore retains audit history; Hindsight retains durable memory; DeLoNET
LiteLLM retains provider credentials, budgets, aliases, and fallbacks; Holocene
and DeLoHQ retain operator experience.

The decision defines the `33god-hermes` adapter mapping, the missing correlated
assistant-message contract, a removable four-stage pilot, security and shutdown
gates, and BMAD deliverables owned by `33god-pm`. ACP, Flume, DeLoHQ, and
OpenNotebook remain integration boundaries rather than active component
registry members until each satisfies the normal repository/deployment,
lifecycle, health, source-of-truth, and validation gates.

### 33GOD research custody

Declared OpenNotebook a searchable research/read model over canonical Git and
BMAD evidence. The deterministic project corpus is named
`33GOD - Platform Architecture and Control Plane`. Notebook sources, chats,
summaries, and insights are non-authoritative until promoted into Git/BMAD.
Secrets and runtime state are excluded from ingestion. Source custody may begin
without embeddings while the new OpenNotebook deployment has no configured
model provider; provider credentials must not be added until its tracked
encryption/database secret debt is removed.

The notebook is now live with ID `notebook:5n0x8mn63mvijhj7b2zl`. All 11
provenance-stamped initial sources completed processing with embeddings off and
no configured model provider. The exact source IDs, revisions, classifications,
and ingestion hashes are recorded in
`knowledge/open-notebook-33god.yaml`.

The ACP BMAD handoff expanded the corpus to 22 sources: eight reviewed BMAD
artifacts, the PM/Plane receipt, refreshed current copies of the integration
decision and parent BMAD architecture, and two explicitly labeled superseded
snapshots retained for provenance. All 22 sources report completed processing;
20 are active/current-or-historical inputs and two are superseded snapshots.
Embeddings remain off and no model provider is configured.

## 2026-08-11

### One Lifecycle Machine

`momo/lifecycle/` is deleted. Krebs is now the only ticket-lifecycle machine,
satisfying FR12.

This was not a plain delete. Comparing the two specs semantically rather than
textually showed Krebs was **missing** content the Momo copy carried:

- `blocked -> backlog` via `operator_reopen`. The rationale doc is explicit that
  `blocked` is "terminal for the loop, re-openable by operator" — without this
  edge a blocked ticket could never return to the board.
- `on_fail: blocked_funnel` on all three failure edges into `blocked`, the
  "single blocked funnel" the rationale calls a promoted gotcha fix. Krebs's
  schema also had to gain `transitions[].on_fail`, since it set
  `additionalProperties: false`.

Both were ported into Krebs first; transition parity is now 14/14 and
`lifecycle.v1.yaml` validates against `lifecycle.schema.json`. Krebs keeps its
own `acquired` guard name, which is what PJangler's CommonProject steps already
call; Momo's `picked_up` was a local rename with no other consumer.

The copy's rationale (15K) and changelog moved to
`krebs/spec/lifecycle-rationale.md` and `krebs/spec/lifecycle-CHANGELOG.md`,
repointed to Krebs paths with a provenance banner.

Momo's `SKILL.md`, `board-clearing-loop.md`, and `docs/fleet-normalization.md`
all named `momo/lifecycle/` as the SSOT and now name `krebs/spec/`. Its
`lifecycle_pointer` already targeted Krebs.

`momo-lifecycle-duplicate-v1` passes and is retained as a reintroduction guard:
it scans all of Momo for the old path and for the fork's self-identifying
`kind: momo.ticket-lifecycle` marker. All five backfills now report OK.

### Company-Reporter Split Resolved

The company-reporter work spanned two repositories and had to be separated
rather than merged or dropped wholesale.

Kept, into `hermes-agent-template`:

- the `reporter` role in `copier.yml` and `SOUL.md.jinja`;
- a least-privilege reporter runtime contract — delta save mode, disabled
  toolsets, `no_mcp` platform toolsets, spawn depth 1, no MCP inheritance;
- reporters never inherit the staging profile's `.env`;
- reporters skip systemd gateway/consumer installation;
- `secret-scan.py`, now run against the rendered scaffold before anything is
  copied into the runtime;
- `reporter-watchdog.py`, the one file on the parent branch with no counterpart
  anywhere. Every deployment constant it hardcoded is now a `REPORTER_*`
  environment override.

Dropped:

- the parent's generated `agents/hermes/reporter/` profile, regenerable from the
  template now that the reporter role exists;
- its tracked `runtime` submodule and `.gitmodules` entry — the exact FR4
  violation;
- its `.done-*` provisioning markers;
- its `scrum-master/` tooling, already renamed to `sentinel/` upstream;
- its standalone `continuous-ticket-sentinel.sh` runner and second systemd
  timer, superseded by the fused `heartbeat.sh` and `sentinel.prompt.md.jinja`;
- `gh repo create` remote-runtime provisioning, `target_repo`-qualified review
  subjects, and a re-hoisted `already_done` that would have regressed main's
  legacy-consumer remediation ordering.

`test_runtime_bootstrap_scans_before_commit_and_push` asserted on `git add -A`
and `git push -u origin main` — code main deleted when runtimes moved local. It
was replaced with the equivalent local invariant plus a guard that provisioning
never resurrects a per-agent runtime remote. 60/60 template tests pass.

No worktrees remain in the family.

## 2026-08-10

### Trunk Checkpoint

- Folded every piece of in-flight work to `main` across the family and advanced
  all nine submodule pins to their `origin/main` tips — the first checkpoint
  where that has been true simultaneously.
- Pruned six worktrees. Four held branches already contained in `origin/main`;
  two more (`feature/PJAN-19-hermes-bloodbank-gateway`,
  `codex/reporting-contracts`) looked like thousands of lines of unmerged work
  but were stale pre-rebase duplicates. Content comparison against the merge
  base, not commit count, is the test. The gateway branch was byte-poorer than
  `main` and missing `execution_state.py`; every file conflicted add/add.
  Every one of the eight files the contracts branch added is byte-identical to
  `main`'s copy, so its work had already landed; its only live deltas are
  `validate.py` and `docs/event-naming.md`, both of which predate the `curator`
  domain and `skill` entity and would regress those allowlists if applied.
- Recorded FR14 (trunk discipline) so this state is a gate, not an accident.

### Skill Ownership Relocation

- Moved skill sources of truth out of root `skills/` and into the components
  whose contracts they describe: Bloodbank owns event-integration skills,
  PJangler owns provisioning and mise skills, Krebs owns lifecycle and triage
  skills, and `33god-platform/` owns cross-cutting skills.
- Root `skills/` is now a link farm with no divergent copies.
- Split Skillex pack provisioning from skill fan-out in `mise.toml` so packs
  declared in `.agents/skills.json` resolve before sync runs.

### Registry Expansion

- Registered Momo (PM/EM orchestration agent) and Toad (project custodian
  agent), bringing the active component list to thirteen.
- Required every component to declare a runtime mode, so non-service components
  state an execution model rather than carrying an empty compose block.

### Lifecycle Authority

- Declared Krebs the single ticket-lifecycle authority (PRD FR12). One machine,
  five normalized `tp` bands, per-repo variation limited to label maps.
- Opened `momo-lifecycle-duplicate-v1`: `momo/lifecycle/` still carries the
  pre-promotion copy and both its spec and schema have drifted from
  `krebs/spec/`, while Momo's own agent spec already points at Krebs.

## 2026-07-15

### Root Compose Cutover

- Published Holocene `edaf31b`, pinned all four component gitlinks, and added
  formal Holocene and PJangler submodule mappings at the monorepo root.
- Replaced the three component-owned Compose lifecycles with the root project.
  Bloodbank core, one Candystore triplet, and Holocene web are live under
  `33god-platform`; PJangler remains clean, pinned, and run-only.
- Adopted the Holocene `/hq` plus `/_next/static` routing contract and removed
  the excluded legacy Bloodbank PostgreSQL container.

### Integrated Compose Target

- Replaced the readiness scaffold with a root-owned normalized projection for
  Bloodbank NATS/init/placement, one standalone Candystore triplet, Holocene
  host-API preflight and web, and opt-in run-only PJangler CLI/MCP tools.
- Preserved ports, three external network identities, and five adopted external
  volume identities; excluded Bloodbank's legacy Candystore services and kept
  detached legacy volumes outside the target.
- Added a semantic validator and focused tests for default, `tools`, `full`,
  and render-only unsupported `cloud` models.
- Extended the documentation drift gate to validate the candidate against an
  explicit source root. Cloud deployment remains blocked.
- Hardened every checked-in render task with `--no-env-resolution`, preserved
  caller-selected port overrides for validation, and suppressed captured
  Compose errors that could otherwise disclose component env-file values.
- Expanded semantic/adversarial gates for the canonical Candystore subscription
  and daprd placement path, exact Traefik Host/auth/proxy behavior, and exact
  per-service network isolation. The committed Holocene `/hq` router and its
  `/_next/static` asset path are the pinned baseline.

### Registry Truth Reconciliation

- Corrected PJangler, Hermes Fleet, and HeyMa paths to their live checkouts and
  restored PJangler's canonical npm health command.
- Removed Holyfields and Hookd from the active component list because neither
  repository is present in the current platform checkout. Their manifest files
  remain as historical definitions until those components are deliberately
  restored.
- Re-established the platform manifest validator as a live-truth gate.

## 2026-07-10

### Component Registry Repair

- Restored the Candybar, Holyfields, and Hookd component manifests referenced by
  `components.yaml`.
- Removed the incomplete Flume manifest from the active registry until the repo
  path and platform contract are real.
- Re-established `platform:validate` and `platform:components` as usable
  control-plane gates for the next director handoff.

## 2026-07-08

### Platform Control Plane Bootstrap

- Added the `33god-platform` control-plane scaffold.
- Indexed the current component constellation: Bloodbank, Candystore, Holocene,
  PJangler, Hermes Fleet, Skillex, Hindsight, Pipeline MCP Hub, Candybar, HeyMa,
  Holyfields, and Hookd.
- Established the first machine-readable change entry and read-only backfill
  checks for canonical Hindsight/Bloodbank hook migrations.
- Added a unified `33god-hub` skill entrypoint so agents start from one product
  map before drilling into component-specific skills.

Backfill checks introduced:

- `hindsight-canonical-hooks-v1`
- `bloodbank-canonical-agent-publisher-v1`
- `hermes-inherited-profile-config-v1`
- `skillex-33god-hub-v1`
