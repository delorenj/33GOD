---
title: Canonical skill-workflow commands with accomplishments as the first consumer
type: feature
created: '2026-12-28'
status: in-review
baseline_commit: d4596b53c1110a2e40484c85c60d2a88a70412af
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
- [x] `33god-platform/agent-cli/prompt_commands.py` — bounded stdlib definition validation, route resolution, deterministic native rendering, dry-run/check/apply, per-file ownership and collision diagnostics. Reuse client-native installers for copied plugins; do not manually modify managed installation registries. Explicit source/home/output options allow isolated tests.
- [x] `33god-platform/agent-cli/tests/test_prompt_commands.py` — cover every matrix row, definition errors, path escape/symlinks, unlike native renderers, unchanged reinstall and preservation/refusal. Exercise real parser/discovery interfaces when available without inferring invocation from generated files alone.
- [x] Agents `commands/definitions/accomplishments.json` — authored thin definition; source hub and ordered route to existing workflow, no duplicated business logic. Empty input lists; date/project input queries; explicit recognition follows existing privacy/dry-run/readback rules.
- [x] Skillex source hub `subskills/canonical-commands/SUBSKILL.md` with ownership/registry and native-framework references — encapsulate authoring, existing investigation, explicit leaf lineage, maintainer versus bindings, and absent-engine handoff. This source-only workflow can land independently; it must not claim command installation.
- [x] `33god-platform/agent-cli/README.md` and source hub extension references — route authoring to the Skillex sub-skill; document native invocation, installation/reload and evidence limits. Platform changelog records the implemented command path only when it exists.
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

## Implementation handoff (approved 2026-12-28)

The operator explicitly approved all recommendations and asked to begin the implementation loop. Work only in this isolated platform worktree; no live client changes, agents-repository writes, catalog writes, commits or pushes in the worker. Parent owns the real registry records, installer application, source-distribution reconciliation and native live checks. Implement the platform code/tests/docs slice and return it for independent review. Source authoring contract already exists in `/home/delorenj/code/skillex/skills/skillex-skill-registry/subskills/canonical-commands/` (read SUBSKILL.md and references/contract.md,frameworks.md); do not repeat native framework research.

Choose and document a closed, versioned JSON definition with stable ID, name/aliases, description, maintainer, typed handler, explicit source/skill-relative lineage, input/default policy, effects, optional fixed project/agent bindings and client set. Ship a sanitized synthetic example, never real prompt evidence. A schema/template for authors belongs to the Skillex authoring contract; expose it through the platform CLI without a second independently maintained schema. Parent can coordinate its owning file after your implementation. Core CLI `python3 33god-platform/agent-cli/prompt_commands.py`: list/show/validate, render to explicit output, install default preview with explicit --apply, check read-only, and prompt NAME --arguments-text TEXT (safe generated prompt, not an executor). Explicit --registry-dir/--home/--state-dir/--platform-root and resolver injection support hermetic tests. Resolve real hubs via `skillex skill show NAME --json` data.skill.path and source checkouts via `skillex vendor show SOURCE --json` data.checkout.root. Runtime supplied identities use owner tools; never create a second registry. Fixed optional binding validation can fail explicitly if owner interface unavailable; unbound accomplishments must work. Component-view/delegation definitions require concrete documented contract refs; no actual auto-dispatch in renderer. Keep project filters distinct from binding.

Validate explicit predecessor references/route links: local Markdown links for hub->nested procedure, declared source refs where procedural docs are outside vendored hub. Require file existence, containment and known root identity, reject repeats/cycles/ambiguous names, unknown keys, oversized/invalid JSON. Wild skill starts at itself. No naive directory-only parent inference. Render a tiny instruction to load actual hub/lineage and pass literal trailing data; instructions/default policy live once in definition and behavior in handler docs. Do not embed procedure bodies. No shell injection blocks; avoid native placeholder-like syntax in other metadata and test quotes/newlines/dollars/backticks/template delimiters.

Native outputs: OpenCode and Claude managed single Markdown file in existing global commands roots (preserve directory symlinks and siblings); Gemini TOML serialized with stdlib-safe basic strings; Codex wrapper SKILL.md plus explicit-only agents/openai.yaml inside existing platform `agent-cli/codex/33god/skills/`; Kimi commands inside platform `agent-cli/kimi/33god/` with minimal kimi.plugin.json if absent (one plugin, no hooks/MCP); Agy wrapper in its private native skills root, not global shared skills. Support --clients subset; native plugin installation is a separate documented step, not manually edited installed registries. Single globally known command ID remains provenance in generated files. Noninteractive source generation must preserve existing identity adapters entirely. Allow a platform-root destination for generated plugin source; do not commit generated bodies whose SSOR record is private. Installed untracked source projections need an effective ignore pattern or state-managed plugin overlay; parent owns ignore reconciliation if needed.

Per-file installer receipt in user state tracks canonical ID, physical resolved output path and content hash. Preflight all selected destinations before any write; refuse foreign or modified existing files even same name, preserve owned unchanged idempotently, no broad deletion. Avoid output path traversal, stale-parent symlink redirection and receipts writing inside source roots. Record partial failure honestly and don't infer ownership solely from a marker string. Explicit native root directory aliases are supported, so don't blanket-reject legitimate Claude/OpenCode directory symlinks. Check return drift nonzero; render/install do not claim invoked. No automatic fallback to a less capable adapter.

Tests cover closed shapes/unique ID and names, deep/wild lineage, malformed/missing/escaping routes, each native renderer format, forbidden interpolation, existing alias directories/foreign siblings, edited managed destination refusal before other writes, repeated no-op, definition changes, check drift, unsupported binding/handler, safe raw data and CLI smoke. No model calls, no new dependencies, no production state changes. README supplies exact schema/authoring/install/check/runtime evidence distinctions and names; source hub route changes limited to needed extension reference docs; don't change outcomes semantics or existing identity source/tests. Parent extends real accomplishments procedure only if command-oriented instructions are missing.

## Review Triage Log

| Finding | Verdict and evidence | Disposition |
|---|---|---|
| Concurrent install receipts can overwrite newer ownership | High: isolated reviewer reproduced two independently planned empty snapshots; second apply lost the first command's ownership. | Serialize/reject stale receipt before any publication; regression required. |
| DEL control metadata creates invalid Gemini TOML | Low but direct correction: validator accepts U+007F and serializer emits literal DEL; tomllib rejects it. | Reject forbidden metadata controls and test native parsing. |
| Agy CLI-private root allegedly unsupported | False: official Antigravity docs list antigravity-cli/skills as an additional CLI root; reviewer withdrew. config/skills is an actual shared-root alias on this host and cannot hold wrappers. | Keep private CLI root; verify actual invocation separately. |
| Component/delegation handlers accept arbitrary document without typed contract | Medium: existence alone does not encode view read-only or handoff semantics. | Type-specific reviewed contract declarations and distinct generated instructions; renderer never executes them. |
| Wild flag can disguise hub; cross-source route accepts substring | Medium: real 33god-hub was accepted as single wild leaf; incidental string is not authoritative route linkage. | Restrict wild to verified catalog classification; explicit source-qualified route links; regressions. |
| Agent-only/domain eligibility ignores relevant conflicts | Medium: relevant malformed/truncation/conflict and employment eligibility require shape-specific checks, not fleet-wide cleanliness. | Tighten owner response handling without inventing identity facts. |
| Subset records default to every client | Medium: valid Claude-only definition plain install fails due all-client default. | Default to declared clients; explicit unsupported selection still refuses. |
| Schema/template authoring interface absent | Low: later handoff clarified validator is executable schema authority, not a duplicate schema engine; template remains useful actual interface. | Add validator-consistent synthetic template; source authoring docs reference it. |

## Verification

Focused stdlib tests, source-hub lint, native parser/discovery checks, actual safe read-only invocations with bounded timeouts, and second install/check. Distinguish tests against renderers from client execution. Do not manufacture parity where a native limitation or unrelated startup error prevents proof.

## Pre-rollout implementation verification progress

Platform validator, template, literal prompt generation, six native projections and receipt-managed preview/apply/check are implemented. Twenty-three focused isolated tests pass after independent review repairs: stale snapshot ownership loss, control-character TOML, explicit wildcard classification, cross-source links, subset clients and typed contracts. Maintainers and the two private records validate against live owner read interfaces. Source-qualified command-create avoids replacing the refused vendor copy; it is not catalog activation. Remaining known limits include final existing-file check-to-replace not atomic CAS, unsupported domain owner shape on the installed PJangler, and unavailable wild classification when Skillex graph is partial. Native invocation proof is pending parent install checks; do not treat the source or test result as delivery.

## Rollout result

Source implementation landed at platform474bac2; private registry records and reusable projection ignore policy are committed/pushed in agents; dotfiles ignore support is committed/pushed. Both real commands validate, all six managed projections are installed, check clean, repeat apply changes zero files. Codex native supported reinstall cache and Kimi native TUI trust/install/reload preserve existing plugins. OpenCode registered and successfully invoked accomplishments with filtered and empty input, and command-create with inspection-only input. Source/installer/outcome tests and affected hub lint pass.

The two-unlike-runtimes successful-query criterion is not satisfied: Codex native skill reaches the correct query but sandbox network access is denied; Claude model routes reject; Kimi requires re-login; Gemini has existing invalid editor configuration; Agy headless tool access is denied. None was bypassed. Status stays in-review rather than falsely claiming full acceptance. Detailed observed evidence and remaining boundaries are in agent-cli/VERIFICATION.md; deferred-work entries retain native/client and catalog reconciliation. The successful OpenCode probes returned existing recognition results; they did not publish a new recognition. Source-qualified routes do not waive the still-refused catalog activation.
