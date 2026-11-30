# 33GOD-151 — observation review fixes and ship closure

## Candidate and scope

This correction continues branch/worktree `33GOD-151-delivery-recovery` from independently rejected observation candidate `4f32deb96b2c7022ad069fc1f90c7ed10f9a2208`. The exact new commit is returned in the handback. Original root baseline remains `7ac2ef81d0df11e5aa46ad7332aa2aa45ae0cc14`; earlier unaccepted completion source remains in branch history/tree and must not be mistaken for reviewed enforcement. Parent independent review must examine the complete root publication diff and reachable public dependency closure before landing, not only this incremental fix.

Live read-only ticket gate parsed from `px show` nested `ticket`: In Progress, `lifecycle:triaged` plus parent's previous `lifecycle:blocked`, no human/review. Direct instruction resumes this same worker; parent owns board labels. No board write, redispatch or owner permission request.

## Reproduced and repaired

Four regression groups ran against the rejected candidate before fixes: **0 passed / 4 failed**, test exit **1**, duration **3962.593359 ms**. Actual failures were nested bare identity admitted (0 instead of 2), 4096 astral Unicode string refused (2 instead of 0), malformed UTF-8 validated (0 instead of 2), and completion verbs still advertised in public help. Test expansion then covered every review variant below.

1. **Bare repository root:** canonical file identity now requires `realpath(rev-parse --absolute-git-dir) === realpath(file URI)`, after native bare check. Root and symlink root deduplicate; `objects`, `refs` and non-bare repository refuse. Inaccessible native identity stays unknown, not verified. No scan, rewrite, fetch or authority added.
2. **Validator agreement:** native length uses Unicode code points. The portable schema rejects query/fragment/encoded/credential/dot-segment repository forms and dot-prefixed Git ref components, retaining existing invalid-ref rules. Validate and ingest call the same stateless URI parser for source, target and remote observations. Validation performs no Git probe; ingestion additionally checks native identity and retained lineage. The portable/native corpus has **18 cases**, including 4096/4097 astral characters, malformed URI in all repository positions, credentials/dot segments, two hidden ref positions, existing invalid Git ref forms and valid SSH. Python Draft202012 and actual native validate/ingest agree; invalid inputs create no state. Invalid refs also fail actual `git check-ref-format`.
3. **Strict UTF-8:** observation input, direct import and stored snapshot/record use fatal TextDecoder before JSON.parse. Invalid UTF-8 input exits **2** before state writes; malformed retained UTF-8 or schema exits **3** as corruption, not invalid caller input. Bytes remain exact only after successful validation. Legacy prototype decoding is unchanged.
4. **Dark completion prototype:** remove completion verbs, imports, execution branches and help/usage exposure from public CLI, with no env opt-in, hidden route or replacement public command. Preserve all unique verifier/authority/native/store/schema/remote source. Its 20 existing regression groups now use a fixture-only subprocess driver; native lifecycle tests still invoke the real public tick CLI. This is not consumer enforcement or completion readiness.

Mental model: **Why is `--is-bare-repository` insufficient for canonical file identity?** Git discovers upward from nested directories; only matching the supplied real path to the actual absolute Git directory establishes the named root.

## Actual ship/dependency closure

Public delivery commands remain only `ingest`, `validate-observation`, `read-observation`, `read-snapshot`, `observation-schema` and observation help. Production changes reachable from them are:

- `krebs/bin/krebs.mjs`: observation-only routing/results/help plus unchanged ordinary lifecycle commands.
- `krebs/tick/delivery/observations.mjs`: strict decode/validation, conservative native identity, immutable intake/readback.
- `krebs/tick/delivery/observation-v1.schema.json`: shared portable schema, read as data.
- `krebs/krebs.usage.kdl`: observation commands only.
- Existing `krebs/tick/journal.mjs` (`stateDir`) and `krebs/tick/lock.mjs` (`acquireLock`) are unchanged imports; all other observation imports are Node built-ins. No completion prototype module is reachable through new observation imports.

The actual public CLI's existing eager ordinary-lifecycle imports remain unchanged except removing completion imports. Native loader hooks executed during instrumented actual CLI tests record/refuse every `tick/delivery/` module except `observations.mjs`; all cases pass with only that delivery module loaded. Observation schema is read directly, not executable code. Prototype test driver lives only at `krebs/tick/test/fixtures/delivery-prototype.mjs`; neither CLI nor package bin imports/exposes it. There is no test-only opt-in in production. Documentation explicitly marks historical commands unavailable publicly.

**The full proposed branch landing is larger than three runtime files.** Against original root baseline it also carries six dark prototype modules (`authority/native/schema/store/remote/verify.mjs`), their CONTRACT/history/tests/provider/consumer/test driver, observation docs/tests/audit, ticket-specific BMAD evidence/spec and I-14 seam map. They are preserved as source, not activated or certified. Review the full root diff; ordinary `run.mjs` and `status.mjs` match baseline exactly. No child pointer/source, installed launcher, watcher service, scheduler, package dependency or publication configuration is changed. This is a proposed landing scope, not an actual deployment; no landing/restart/activation occurred.

## Final real execution

Pinned Node **v24.15.0**, Worktrunk **v0.76.0**, disposable real bare remotes plus actual Worktrunk-created worktrees under profile TMPDIR. Production source stopped changing before these final runs:

```sh
export PATH=/home/delorenj/.local/share/mise/installs/node/24/bin:$PATH
export KREBS_PILOT_DIR=/home/delorenj/code/33GOD/pilot
export KREBS_BLOODBANK_N8N_DIR=/home/delorenj/code/33GOD/bloodbank/integrations/n8n-nodes-bloodbank
node --test krebs/tick/test/observations.test.mjs
npm --prefix krebs test
node krebs/bin/krebs.mjs delivery --help
```

- All observation tests: **9 passed / 0 failed**, no skipped/cancelled/todo, **9874.751631 ms**, exit **0**.
- Native package: **230 passed / 0 failed**, no skipped/cancelled/todo, **59646.809733 ms**, exit **0**. Dark prototype regressions remain exercised, not disabled to make suite green.
- Actual help lists only observations. Removed completion actions return exit 2 with no state, provider, Git or effects.
- Native syntax and whitespace checks passed. `run.mjs` / `status.mjs` equality against original baseline returned `ORDINARY_LIFECYCLE_UNCHANGED=OK`.
- Python Draft202012 schema validation/check and boundary comparisons ran inside the focused/native tests; Python/jsonschema is test-only, not a shipped dependency.
- Loader/subprocess/network/model/turn observation ran in actual CLI processes; receipt groups total **68 CLI processes, 118 local Git reads**, only `observations.mjs` loaded from delivery, **zero effect/network/model/turn calls**. Additional identity/corruption cases also assert the observer actually ran.

| Receipt group | CLI processes | Local Git reads | Effects/model/turn |
|---|---:|---:|---:|
| Portable/native boundaries | 36 | 14 | 0 |
| Fatal UTF-8/corruption | 7 | 8 | 0 |
| Public observation-only closure | 2 | 0 | 0 |
| Exact bytes | 7 | 8 | 0 |
| Replay/relocation/aliases | 4 | 24 | 0 |
| Rewrite lineage | 7 | 40 | 0 |
| Unknown repeated intake | 5 | 24 | 0 |

Durable result summary above; ephemeral original logs under profile scratch:

| File | SHA256 |
|---|---|
| `33god151-observation-review-red.log` | `a2f317c7bc85a577ab17e7dab570807e9cffc2b4d3f5ab5b897252f90c825b62` |
| `33god151-observation-review-focused.log` | `16b40ed66c74bfe4e3fbede4472e4e1d66a5f7cbb377a653ce432ee172aa9798` |
| `33god151-observation-review-native.log` | `ca1a5f940fc8ff120bd989b3361a0eed2e203a76b76ace23ba60de12d6fb9309` |
| `33god151-observation-review-native-receipt.json` | `72c6e35256fa67a556a3222e4db706e1a4e55506f329cdf606ac3faa24d5cf55` |

## Limits / issues

One whole-file write was safely refused by the file tool's stale/partial-read protection; no file changed from that attempt, and targeted patches applied the intended edits. No fabricated result, alternate Git engine, new authority or cleanup feature. Semantic/native checks beyond portable schema remain documented; validation cannot prove root availability or retained lineage. Unknown evidence always stays unknown. Full 151 recovery/completion/cleanup, installed activation and HOLOC-86 acceptance remain unfinished; earlier prototype receipts are historical. Parent reviewer must approve exact full-root closure before standing ordinary landing is exercised. No push, main/shared/child/skill write, submodule operation, hook bypass, service restart, live provider write or new clock occurred.
