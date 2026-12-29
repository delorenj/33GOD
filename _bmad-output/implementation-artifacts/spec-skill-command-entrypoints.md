---
title: Canonical skill-workflow commands with accomplishments as the first consumer
type: feature
created: '2026-12-28'
status: draft
route: dispatch
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

Build accomplishments for Jarad; build thin explicit entrypoints for any selected hub's nested workflow (`belsky-doctrine`, `framework-agnostic`). A command is a parameterizable prompt wrapper, not another skill definition or implementation of its workflow. Preserve lazy loading: load the named hub, then precisely declared paths at invocation time, including deeply nested procedures. Do not advertise every nested skill.

The tracked private agents repository owns `commands/definitions/`, exposed locally at `~/.agents/commands/definitions/`. Store one structured command record per stable ID; native Markdown scanners do not load its JSON definitions. Keep existing Markdown commands intact. Skillex owns the reusable authoring procedure and skill-lineage/semantic contract under `skillex-skill-registry/subskills/canonical-commands/SUBSKILL.md`. Platform `33god-platform/agent-cli/` owns native rendering and install/check plumbing; it consumes that contract rather than maintaining a second authoring workflow. `/accomplishments` is the first definition, pointing to a concrete system-outcomes procedure through `33god-hub`, not just the hub router.

## Boundaries & Constraints

**Always:** One editable definition per command in the private agents repository; native files are deterministic generated projections. Separate the accountable definition maintainer, typed implementation handler, and optional project/repo or named-agent binding. Default to one concrete non-hub procedure with explicit hub/enclosing-procedure lineage; orchestration can call several skills without joint ownership. Preserve existing wild skill ownership without fabricating a hub. Read-only component views and delegation through an established dispatch/handoff contract are bounded typed exceptions, never arbitrary prompt escapes. Resolve project/domain identity through PJangler and recipient identity through Flume; bindings do not grant authority or change the current session's identity. Resolve skill locations through supported Skillex interfaces and use exact ordered relative paths inside their resolved roots. Verify existence and realpath containment; missing or ambiguous routes refuse, never fuzzy-match. Use a named source checkout for procedures outside a vendored hub. Commands carry trailing input as prompt data, never shell interpolation. The actual procedure owns parsing, validation, side effects and reporting. Preserve unselected commands and foreign files, including existing directory symlinks. Preview before apply. Track generated output hashes; modified/foreign collisions refuse before changing that target. Distinguish rendering, installation, reload and actual invocation evidence.

**Never:** Create a second skill catalog, flatten sub-skills into the global root, add an execution daemon/clock, copy outcome business logic into adapters, change global skill selection, or claim native spelling/argument parity without evidence. No private prompts, secrets, or recognition records in public source/tests. No removal of old commands or migration of their ownership in this slice. Do not silently fix unrelated client settings or enable unrelated plugins/capabilities.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|---|---|---|---|
| Default | accomplishments with no arguments | Read-only today's recognized outcomes in America/New_York; retain coverage/conflict caveats | Upstream failure is not empty success |
| Parameters | date/project or explicit recognition request | Original argument text reaches existing workflow; writes require explicit requested recording | No argument execution at template expansion |
| Deep route | Valid hub plus ordered paths, any depth | Hub first, only specified procedures next; no global sub-skill advertisement | Missing/escaping/ambiguous route refuses |
| Native dialects | OpenCode/Claude, Codex, Kimi, Gemini, Agy | Correct native prompt or explicit skill wrapper, documented native spelling | Unsupported or unverified behavior labeled, never simulated as live proof |
| Reinstall | Unchanged definition and destinations | Check clean; second apply changes zero bytes | Foreign or modified output refuses; other commands preserved |
| Text fidelity | Quotes, newlines, backticks, dollars, template delimiters | Preserve supplied text via documented native expansion or conversational skill input | No shell blocks or eval |

</frozen-after-approval>

## Code Map

- `33god-platform/agent-cli/` — existing owner of native integrations. Reuse its single `33god` plugin per plugin-based client; do not build a Skillex UI-command subsystem.
- `33god-platform/skills/33god-hub/subskills/agent-cli-extensions/SUBSKILL.md` and `references/` — current adapter contract and installer/reload guidance. Amend for prompt-workflow commands versus display-only component views; keep identity unchanged.
- `33god-platform/outcomes/README.md`, `outcomes.py`, hub `references/system-outcomes.md` — existing source of accomplishment semantics and executable. Do not duplicate it.
- Agents repository `commands/` — canonical authored prompts; OpenCode's global command directory aliases it. New JSON definitions must not be emitted as accidental Markdown commands. Claude has a foreign dotfiles-root command symlink to preserve.
- Skillex `skill show NAME --json` at `data.skill.path`; `vendor show SOURCE --json` at `data.checkout.root` — verified discovery boundaries. Resolve through these instead of guessing repository locations.
- Codex existing `agent-cli/codex/33god/` ships explicit-only skills and uses copied plugin caches. Kimi needs a `33god` plugin with commands and a copied managed installation; no global commands-directory adapter was established.

## Tasks & Acceptance

**Execution:**
- [ ] `33god-platform/agent-cli/prompt_commands.py` — bounded stdlib definition validation, route resolution, deterministic native rendering, dry-run/check/apply, per-file ownership and collision diagnostics. Reuse client-native installers for copied plugins; do not manually modify managed installation registries. Explicit source/home/output options allow isolated tests.
- [ ] `33god-platform/agent-cli/tests/test_prompt_commands.py` — cover every matrix row, definition errors, path escape/symlinks, unlike native renderers, unchanged reinstall and preservation/refusal. Exercise real parser/discovery interfaces when available without inferring invocation from generated files alone.
- [ ] Agents `commands/definitions/accomplishments.json` — authored thin definition; source hub and ordered route to existing workflow, no duplicated business logic. Empty input lists; date/project input queries; explicit recognition follows existing privacy/dry-run/readback rules.
- [ ] Skillex source hub `subskills/canonical-commands/SUBSKILL.md` with ownership/registry and native-framework references — encapsulate authoring, existing investigation, explicit leaf lineage, maintainer versus bindings, and absent-engine handoff. This source-only workflow can land independently; it must not claim command installation.
- [ ] `33god-platform/agent-cli/README.md` and source hub extension references — route authoring to the Skillex sub-skill; document native invocation, installation/reload and evidence limits. Platform changelog records the implemented command path only when it exists.
- [ ] Install narrowly and verify actual no-argument and date/project invocations in available clients; independently review source changes; land owned repositories and refresh the source hub using supported vendor sync.

**Acceptance Criteria:**
- Given one canonical definition, when it changes, then native projections derive from it without independently edited prompt bodies.
- Given any declared deeply nested procedure, when invoked, then its hub and explicit ordered files are available without altering global discovery membership.
- Given accomplishments in two unlike runtimes, when queried for the existing recognition date/project, then the same recorded result and honest coverage appear; all remaining client verification gaps are individually reported.
- Given installed plugins and foreign commands, when adding this command, then identity and unrelated entries retain their contents and behavior.

## Design Notes

OpenCode and Claude Markdown use `$ARGUMENTS`; Gemini uses TOML `{{args}}`. Codex uses its existing plugin's explicit-only skill `/33god:accomplishments`, not deprecated `/prompts:`. Kimi uses `/33god:accomplishments` with its native command substitution. Antigravity is a separate executable: generate a wrapper only in its private native skill/plugin surface, never shared `~/.agents/skills`. Its slash skill receives trailing input conversationally; do not assert placeholder expansion. Agy's explicit-only advertisement policy is not established and must be disclosed. Standalone Gemini currently reports an unrelated preferred-editor configuration error; it is not a command-parser pass.

## Implementation Notes

Read-only ownership and native-dialect investigation completed. No generalized adapters or live command installation have been changed. The operator requested encapsulating command creation under the Skillex hub and raised project/agent bindings. The authoring workflow captures prior investigation rather than repeating it; native adapter implementation remains platform-owned. Maintainer, implementation and binding are distinct in the revised proposal. The current work builds that reusable skill procedure and revises this still-draft adapter spec; it is not approval or proof of the pending runtime engine.

## Verification

Focused stdlib tests, source-hub lint, native parser/discovery checks, actual safe read-only invocations with bounded timeouts, and second install/check. Distinguish tests against renderers from client execution. Do not manufacture parity where a native limitation or unrelated startup error prevents proof.
