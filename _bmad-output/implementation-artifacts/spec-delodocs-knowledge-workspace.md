---
title: DeLoDocs knowledge workspace and native Obsidian access
type: feature
created: 2026-12-28
status: done
route: dispatch
review_loop_iteration: 0
baseline_commit: 6d076ca0eebda13c916959983cb5e9377b70fd6c
context:
  - /home/delorenj/code/skillex/docs/skills/hub-skill-standard.md
  - /home/delorenj/code/skillex/AGENTS.md
---

<frozen-after-approval reason="Jarad approved the conversational design and requested completion on 2026-12-28">

## Intent

Make DeLoDocs a curated knowledge workspace with a repo-owned Skillex hub and official Obsidian CLI capability. Authority follows each item's owner, not its display location. Context is a task-time use of information, not a new store. Generalize to knowledge-workspace operations (`belsky-doctrine`), keep document portability and agent-framework independence.

## Boundaries & Constraints

Always distinguish original notes, managed projections and independent synthesis. DeLoDocs owns originals and interpretations authored there; project/domain repos own their specifications; Plane owns work state; Wax owns pipeline outputs; artifact-service owns published storage; Candystore owns event evidence; memory and rollups are retrieval leads requiring source verification. Current explicit operator direction can supersede old decisions; update the owner rather than strand truth in notes.

CLI-first for agents' semantic note operations, explicit vault selection and exact note paths, verify output and state because command errors can exit zero. Keep headless projection and justified large/surgical filesystem edits. Avoid active-note defaults, unwanted tabs, eval-based mutations, managed-file renames and silent fallbacks when desktop access fails. No new service, database, scheduler, bidirectional sync, vault migration, automatic memory ingestion or dependency of background services on Obsidian. Never publish private notes or share tokens to demonstrate the workflow.

## I/O & Edge-Case Matrix

| Scenario | Input/state | Expected behavior | Failure handling |
|---|---|---|---|
| Original note | Selected vault and exact path | CLI-aware read, property, append and link-aware rename | Inspect errors and read back target |
| Projection/transcript | Artifact metadata or producer-managed source | Read; author separate linked annotation; use owner for corrections | Unknown ownership means inspect, not mutate |
| Desktop unavailable | CLI fails or times out | Report actual failure; retain headless producer paths | No wrong-vault or silent file-write fallback |
| Publication | Explicitly shareable original | Existing publish.py/service, verified receipt; projection is derivative | Pending is not verified delivery |
| Concurrent/stale sources | Conflicting note and owner | Preserve disagreement and verify owner | No claim of atomic edit safety or complete artifact history |

</frozen-after-approval>

## Code Map

All source edits use these isolated worktrees, not their shared main checkouts:
- `~/code/DeLoDocs/.worktrees/feat-delodocs-knowledge-hub`: clean vault worktree, manifest project_id=delodocs, no root AGENTS or existing skills. Actual live vault remains `~/code/DeLoDocs`, not this worktree.
- `~/code/skillex/.worktrees/feat-delodocs-selection`: registry worktree; its initialized `all-skills` submodule is on `feat-delodocs-cli-import` from remote main, clean. Use installed skillex with explicit --registry-root here.
- `~/code/33GOD/.worktrees/feat-delodocs-workspace-boundary`: platform ADR, source hub and pipeline change records. Other shared checkouts contain unrelated edits; preserve them.
- `~/code/skillex/docs/architecture/ADR-0002-repo-owned-hub-skills.md`: hub source and link declaration contract. Catalog `sources.toml` declares link sources; upstream vendor definitions retain provenance there, not inside owned hub.
- Official CLI skill: `https://github.com/obsidianmd/obsidian-skills/tree/main/plugins/obsidian/skills/obsidian-cli`, reviewed commit `43d0e1faa2c671b07264cfd5e2406d6f5745eba5`, MIT. Import dry-run already resolved that exact commit. Installed Obsidian 1.16.2 supports `raw`; upstream prose says no escape, so local compatibility guidance must consult help.
- Existing catalog `obsidian/SKILL.md` is filesystem-first and hermes-base references it; retain as redirect. `obsidian-plugin-development` references it. `delodocs-vault-pipeline` contains obsolete no-Git and removed `_vault` claims; replace executable obsolete advice with safe discovery route, not invented repairs.
- Live artifact projector copies verified public/private files plus pointers; republish updates untouched copies, preserves edits; delete doesn't remove copies. artifact_id is location identity, not revision. No service changes needed.

## Tasks & Acceptance

**Execution:**
- [x] DeLoDocs `AGENTS.md`, `skills/delodocs/SKILL.md`, lazy ownership/access references and author/synthesize/annotate procedures: implement small router (<200 lines) and source boundaries. No machine-path-only cross-hub references; no nested SKILL.md or hub symlinks. Give unknown-managed-path detection practical metadata/producer checks, not broad Projects exclusion. Retain privacy on export and backups.
- [x] DeLoDocs focused tests and 2–3 realistic eval prompts: cover matrix decisions and hub topology. Use stdlib tests; no production mutations in tests.
- [x] Registry catalog: `skillex import` official subtree after matching preview commit, retain MIT license and provenance; declare DeLoDocs link source; redirect old obsidian skill, update plugin note route and retire unsafe obsolete vault-pipeline instructions. Select both delodocs and obsidian-cli explicitly in the committed DeLoDocs `.agents/skills.json` project manifest while preserving global inheritance and unrelated selections; parent selects both individually globally.
- [x] Platform: short accepted decision under `33god-platform/docs/decisions/`, source `33god-platform/skills/33god-hub` route/reference and machine/human pipeline changelog entries. Link by skill identity; do not consolidate service implementation here.
- [x] Parent session: review actual diffs, independent review, lint/tests; land component sources then registry/root updates while preserving unrelated edits. Preview and apply supported global selection; verify canonical links and real Claude Code/Hermes resolution and CLI invocation.
- [x] Parent session: retained harmless original-note pilot exercises create/read/property/append/link rename. Publish only a deliberately non-sensitive example through existing artifact path; check receipt/projection and separate annotation without changing managed copy. Record exact completed checks and unknowns; no broad parity claims.

**Acceptance Criteria:**
- Given any agent, when it requests DeLoDocs knowledge work, then the same repo-owned policy and official CLI definition are discoverable in Claude Code and Hermes.
- Given a managed projection or Wax output, when asked to annotate it, then the procedure routes to separate original commentary or the owning writer, not automatic overwrite/republish.
- Given a native note, when renamed through the pilot, then its incoming link and property/content survive and are read back.
- Given source registration and selection, when sync is previewed again, then no managed changes remain for this addition; unrelated foreign content is preserved.
- Given upstream import, when provenance and license are inspected, then they identify the reviewed official revision without a duplicate locally maintained command guide.

## Implementation Notes

User explicitly approved design and requested completion; this spec records that approval, no repeat approval gate. Source worker implemented source/tests; parent performed activation, publication, final verification and landing. Unrelated changes remain untouched. The BMAD render was rooted in infra because that was the session CWD; this spec lives with platform coordination.

Completed: repo-owned 58-line hub, official upstream import at reviewed revision with MIT license and documented local raw compatibility patch, explicit project/global selection, canonical global routing, legacy obsidian and obsolete watchdog guidance redirects, owner platform ADR and pipeline changelog. Live catalog platform-only additions were preserved in the committed source before supported vendor refresh; the conditional dedupe wording was reconciled by independent review.

Verification: seven focused DeLoDocs tests and both affected hub lints pass. Global sync apply followed by preview yields zero changes. Actual Claude native Skill and Hermes skill_view loaded both definitions; version and vault-path terminal probes returned 1.16.2 (installer 1.16.2) and the live DeLoDocs path. Hermes needed the official companion CLI with same-user runtime directory; all three terminal probes exited zero, though gateway CLI result exited 1 (separate wrapper anomaly, not concealed).

Live pilot: explicit note create/read/property/append/raw/backlink rename passed; command b0abad48-5cb4-4b19-b46f-4eab8dfbce87 published a deliberately non-sensitive export, anonymous bytes matched sha256 bb8cf2939f3b9c98a23f3ae10c815172e29ac43ef43d2513ec632db13761f19b. Existing projection appeared under Projects/ObsOps; separate original commentary left managed bytes unchanged; changing original did not republish. No broad parity or archival-completeness claim.

Three read-only candidate/baseline policy scenarios ran, not performance or causal proof. One missed explicit source-privacy check was clarified; uncertain mutation responses now require checking actual state before retry. The generated review viewer was published and its static feedback path adapted to download rather than contact a nonexistent API; browser console error list is empty after repair.

Dogfood caught Note Status blanket metadata mutation of new skill/eval Markdown. Only defaultStatusForNewNotes was set to null (supported None); plugin reloaded, known source-only contamination restored against the pre-contamination revision while retaining intentional edits, and delayed fresh-note readback had no pipeline-status. Manual status commands remain registered. No managed note cleanup or transcript mutation was performed.

Skillex mandatory pre-push gate passed: lint, typecheck, 1416 Node tests (1 skipped), 975 Python tests (9 skipped). Existing platform-wide validation fails at the unrelated git-hooks repo locator. Project-only skill sync refuses foreign BMAD activation content; global union works and was verified. Skillex deferred ledger records missing set regeneration, project activation ownership, gateway exit anomaly and validator locator; none was bypassed. Existing global/foreign skill content and unrelated work were preserved.

## Spec Change Log

## Review Triage Log

- Blind 1: false as a source implementation defect; catalog-before-parent commit and clean gitlink are explicitly pending parent landing steps, not delivered yet.
- Blind 2: medium, reproduced selected watchdog-recovery still contains removed _vault recovery commands; retire stale operational guidance through compatibility routing.
- Blind 3: medium, upstream backslash paragraph conflicts with actual raw capability; minimally adapt imported capability with recorded patch provenance.
- Blind 4: medium, author procedure acknowledges races but lacked actionable change detection; capture baseline, re-read before replacement, stop on intervening edits without promising atomicity.
- Blind 5: medium, backlinks after rename alone cannot prove preservation; capture incoming references before mutation and compare them afterward.
- Blind 6: medium, new synthesis shareability must include its source quotes, embedded content and links; clarify audience checks.
- Blind 7: medium, prose prompts plus structural tests do not establish behavior; run bounded candidate/baseline policy evaluations and label their limits.
- Blind 8: false as missing source behavior; global activation and actual-client probes remain explicit parent tasks and will not be reported complete before execution.
- Verification Other 1: medium, same independently reproduced stale watchdog recovery guidance as Blind 2; same repair, separate finding retained.
- Verification Other 2: medium, same raw/filesystem conflict as Blind 3; same repair, separate finding retained.
- Edge 1: medium, reproduced native fresh-checkout set omission; use supported explicit per-project and global skill selections instead. Skillex DW-1 records separate resolver repair. Source intent unchanged.
- Preservation reviewer: medium, live catalog hub assumed persistent notification suppression while its subskill says conditional/pending; source owner now says only when available, no runtime change.
- Global-routing reviewer: no concrete conflict in six-line canonical AGENTS routing addition; source availability is verified separately.

## Verification

Run DeLoDocs focused unittest discovery; skillex skill lint --path <hub>; import/provenance checks; installed CLI help and targeted read-back pilot; supported global dry-run/apply and client discovery. No new proof platform. Required independent review is a single focused pass; fixes rerun affected tests only.
