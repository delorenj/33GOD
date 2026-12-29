---
title: Correct accomplishments to agentic artifact-first add-accomplishment
created: '2026-12-29'
status: in-progress
route: dispatch
baseline_commit: 83c3f026073ba7ad870a40e1f34c9c429b78a92d
context: []
---

<frozen-after-approval>
## Intent

Fix add-accomplishment for the operator; make canonical command renames safe for every same-ID command (`belsky-doctrine`). The operator clarified the command is agentic research and authoring, not a listing shortcut. Rename its invocation to add-accomplishment, retain stable record ID canonical-accomplishments, no old alias. A model researches original prompts, discussion, decisions and delivery evidence, synthesizes a report, and delivers an accomplishment artifact linked to its durable recognition. Deterministic CLI remains responsible for list/show/filter/dedupe/validation/persistence. command-create stays agentic and otherwise unchanged. No new direct model-free command layer.

## Boundaries

One private canonical record, source-qualified hub/leaf, native generated adapters. Artifact authoring uses audience-safe synthesis with private full evidence separate; publishing only through existing artifacts service and verified terminal receipt, never raw private prompts. Missing subject/context is elicited, never defaults to today list. Missing source IDs or receipt/readback is an explicit incomplete stage, never fabricated success. No actual recognition needed just to change this feature. Do not modify pre-existing recognitions.

Renaming must retire only obsolete unchanged receipt-owned projections for that same stable ID in selected client roots. Preserve all foreign/modified files, shared Kimi manifest, directory aliases, other commands and old historical docs/evidence. Preview reports creates and retirements; check detects stale old names; explicit apply uses existing lock and truthful recovery. Do not manually unlink native files or edit receipt/cache registries. Native caches reinstall through supported client paths. No runtime permission, credential or provider setting changes.

## Matrix

| Given | When | Then |
|---|---|---|
| Old-name files and stable ID | New-name install preview/apply | New projections appear, only owned unchanged old files retire, repeat zero changes |
| Edited old output or foreign sibling | Rename apply | Refuse before publication and preserve all affected files |
| Selected subset and second command | Rename subset | Other clients, command-create and Kimi manifest remain untouched |
| Interrupted stale retirement | Retry | Receipt retains/reconciles intent; no false complete or deletion of foreign replacement |
| Empty add input | Native invocation | Ask subject, no list or publication |
| Research context | Agentic procedure | Research/synthesize artifact, link record and receipt, distinguish draft/persisted/published |

</frozen-after-approval>

## Code Map

- `33god-platform/agent-cli/prompt_commands.py`: existing plan/apply receipt hash+journal, flock, source route and six projections. Extend existing installer rather than shell cleanup.
- `33god-platform/agent-cli/tests/test_prompt_commands.py`: existing isolated tests with injected owner/source resolvers; add rename coverage.
- `33god-platform/skills/33god-hub/references/system-outcomes.md`: current wrong list-first procedure; parent owns rewrite to artifact-first.
- `33god-platform/outcomes/README.md`, `outcomes.py`: existing deterministic CLI; keep list/show/record semantics, parent adds authoring guide/template.
- Private agents commands/definitions/canonical-accomplishments.json: parent edits name/default/effects, stable ID unchanged, no alias. command-create record untouched.

## Tasks

- [ ] Runtime worker: implement safe rename retirement and tests; README describe supported same-ID lifecycle. Work only prompt_commands.py, tests/test_prompt_commands.py, agent-cli/README.md. No live changes, commits or pushes; parent owns integration and actual record migration.
- [ ] Parent: rewrite command procedure artifact-first, add report outline and focused workflow contract tests, update private definition/docs, source hub guide and current verification/changelog without erasing historical probes.
- [ ] Parent: independently review focused code changes, land source then registry, preview/apply actual rename across six projections, refresh copied plugin caches, reload and verify native old-name absent/new-name present, empty-input elicitation and command-create unchanged. Existing client auth/permission blockers stay explicit.

## Rename design

Add optional closed `retired_names` array to v1 record, disjoint from current name/aliases, allowing only canonical command-name syntax. It is explicit bounded same-ID rename history, not arbitrary receipt pruning. Parent adds retired_names [accomplishments] to real record. For each selected client derive exact old paths through projections layout, resolve physical roots exactly as new plan, intersect same-ID receipt; do not delete directories. Seven old files across six clients; never Kimi manifest. Foreign/mutated/symlinked old path conflicts refuse all publication. Check reports stale known files. Add separate retire plan/helper compatible with existing plan tests (or backward-compatible planned record type) and pass it through CLI. Receipt journal records deleting state with original digest/dev/ino, fsync before unlink and after directory change, remove entry after success; interrupted retry absent reconciles, replaced/mutated file refuses. All under existing flock + snapshot version. Current other definitions claiming a retired name is a conflict. Existing external writer check-to-unlink remains non-atomic and must be disclosed, not a new concurrency platform. Native cache files are not manipulated here.

## Implementation Notes

Approved directly by user's implement-proposed-changes objective, no additional design choice required. No real public artifact or recognition will be fabricated to test feature installation; synthetic authoring exercises are labeled and run without live publication. Artifact linkage uses existing source/evidence/result references, not a new event or registry. Parent can hand runtime worker targeted lifecycle findings. README/template are source resources, not a replacement artifact service or business-logic renderer.

## Verification

Focused command/outcome tests, workflow contract assertions, source-hub lint and diff checks; live registry validation/install/check and native discovery. Actual agent exercise on synthetic evidence checks source report behavior without emitting a fact. Report all clients' real install/discovery/invoke state, do not repeat unchanged failure probes.
