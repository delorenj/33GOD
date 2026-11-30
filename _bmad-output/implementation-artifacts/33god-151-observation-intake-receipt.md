# 33GOD-151 — observation-only intake receipt

## Delivered source, not deployed completion enforcement

Incremental source commit: `1992710a6c3e216b4349611afcb4dd883aa2c59a`, based on safety checkpoint `2a2bcb6cb6b11dbeae529798b0c1b5917de52e61`, exclusive branch/worktree `33GOD-151-delivery-recovery`. The final follow-up distinguishes observed squash/cherry-pick landing mappings from candidate revisions; its exact candidate OID is returned in the handback. This receipt covers **observation schema, validation, ingestion and readback only**. It is usable without accepted-handoff authority, fleet inventory, consumer implementation, new credentials or owner-comment enrollment. Parent must independently review before landing and relay readiness after landing. 33GOD-151 remains open.

Live read before work: In Progress, `lifecycle:triaged` + `lifecycle:blocked`, no human/review. The direct request explicitly resumed this worker through the prior self-handback; parent owns label reconciliation. No board writes.

Portable schema: `krebs/tick/delivery/observation-v1.schema.json`, draft 2020-12, `$id: urn:33god:krebs:delivery:observation:1`, discriminator `schema:"krebs.delivery.observation.v1",version:1`. Native validation consumes that schema plus semantic URI/target/lineage checks. Contract: `krebs/tick/delivery/OBSERVATIONS.md`. No dependency/install step.

Actual candidate help:

```text
Observation intake (krebs.delivery.observation.v1; never completion authority):
  krebs delivery ingest|validate-observation --input ABSOLUTE_JSON_PATH --json
  krebs delivery read-observation --id SHA256 --json
  krebs delivery read-snapshot --sha256 SHA256 --json
  krebs delivery observation-schema --json
Exit 0: ingested/replay/read/schema-valid; 2: invalid input; 3: busy/missing/corrupt/runtime.
Experimental admit|verify remain NOT READY for completion; use their distinct legacy format.
```

Until reviewed native landing, invoke pinned Node24 and the explicit worktree `krebs/bin/krebs.mjs`; source command availability is not canonical activation.

## Established behavior

Candidate identity excludes ticket/project/path/branch/manifest/time: conservative canonical source repository + immutable candidate OID + proposed canonical target repository/full ref (or null unknown). Terminal tickets/project aliases add associations to the same tuple/action identity. Narrow syntax/native-local equivalence never guesses fork/protocol/`.git`/host-alias equivalence. Registration, owner, coverage, protections, remote and Worktrunk fields are observations. Every effective authorization/worker/hold/remote/integrated/cleanup/deployed/storePublished field remains unknown.

Exact original bytes are retained under SHA256 at `delivery/snapshots/<digest>.json` with relative references. Readback verifies bytes/base64, original document, record checksum and referenced digests. Source disappearance/state relocation preserves evidence. Existing delivery lock and fsync/rename publish immutable bytes before atomic candidate record, retain originals, refuse scoped corruption and recover dead lock holders. Missing referenced snapshot is corruption, never an absent record. Known candidate rewrites require explicit same-source/target different-OID lineage plus a retained previous snapshot digest. Observed squash/cherry-pick landing mappings do **not** require candidate revision or grant completion; they remain evidence about the original candidate. No patch/tree dedupe or repeated implementation.

## Final executed verification

Node **v24.15.0**, Worktrunk **wt v0.76.0**, canonical read-only dependencies:

```sh
export PATH=/home/delorenj/.local/share/mise/installs/node/24/bin:$PATH
export KREBS_PILOT_DIR=/home/delorenj/code/33GOD/pilot
export KREBS_BLOODBANK_N8N_DIR=/home/delorenj/code/33GOD/bloodbank/integrations/n8n-nodes-bloodbank
node --test krebs/tick/test/observations.test.mjs
npm --prefix krebs test
node krebs/bin/krebs.mjs delivery --help
node krebs/bin/krebs.mjs delivery observation-schema --json
```

- **Final focused:** 5 passed, 0 failed/skipped/cancelled/todo, **3274.739871 ms**, exit 0.
- **Final native package suite:** 226 passed, 0 failed/skipped/cancelled/todo, **56426.94952 ms**, exit 0.
- Both final runs followed the landing-mapping/revision correction and exercised its added observational squash-mapping case. Earlier 5/226 runs also passed but are superseded by these final logs.
- Python `jsonschema.Draft202012Validator.check_schema` accepted the actual exported schema. Changed executable syntax checks and whitespace checks passed; no executable change after the final runs.
- Incremental source diff was staged/saved/read before commit (`33god151-observation-slice.diff`, 667 lines); final follow-up is inspected separately before commit.
- Tick/status and completion `store/native/remote/verify.mjs` unchanged from resumed checkpoint. Existing fresh normal/rewrite proof tests run unchanged in the package suite. No authority fallback restored.

Fixtures use real Git bare remotes and Worktrunk-created worktrees under profile `TMPDIR=/home/delorenj/.hermes/profiles/33god-pm/cache/scratch`. Cases cover invalid schema/no writes; exact bytes/source disappearance; replay and manifest/worktree/state relocation; native symlink aliases; Done/Cancelled tickets; rewritten OID lineage/original retention; cross-repo/target/unretained-digest refusal; unknown/incomplete/error preservation; observation-only squash mappings; unrelated corruption; missing snapshots; live/dead locks.

Test preload records actual CLI starts, instruments child-process/network paths, permits only enumerated read-only Git probes and logs/refuses effect/model/turn processes and network. Tests assert the observer ran and zero prohibited calls, rather than trusting a static result. Actual final native receipt:

| Case | CLI processes | Local Git reads | Effect processes | LLM/turn invocations |
|---|---:|---:|---:|---:|
| Exact bytes | 7 | 5 | 0 | 0 |
| Replay/relocation/aliases | 4 | 15 | 0 | 0 |
| Rewrite lineage | 7 | 25 | 0 | 0 |
| Unknown/repeated intake | 5 | 16 | 0 | 0 |

Unchanged repeat also proved remote main remained original, source HEAD unchanged, worker worktree present and no lifecycle journal created. Exact-byte native sample: record `53749705612b76b03a500b2cd9a13510081d55d154e9571ea9c525fd53e60516`, digest `c7e1ae8b67e10145f68d21217f5369bcd56e51b8939f8db9ecef73c371afb820`, relative artifact `delivery/snapshots/c7e1ae8b67e10145f68d21217f5369bcd56e51b8939f8db9ecef73c371afb820.json`. These are executed disposable-fixture values, not live fleet output.

Final ephemeral scratch originals, with results durably retained above:

| File | SHA256 |
|---|---|
| `33god151-observation-final-focused.log` | `6eef8446cca2340d6c3f32863a97fce0d90e0d243de8a72ca47c7d9b6947db50` |
| `33god151-observation-native-suite.log` | `472df471f8118f2aadd4fcaf2e10dc91cd4e7e5b302b4e9684e9bfc655d041fa` |
| `33god151-observation-native-receipt.json` | `5070583bdf57dbdfc4798a42cc466d4c79c36bbe9435fecd4a505a2ab5f61c4d` |

## Limits and ownership

Intake does not call legacy `store.admit`/`loadAuthority`, certify exhaustive obligations, worker absence, no holds, fresh remote integration, safe cleanup or completion. `admit|verify` remains experimental/not ready and fail-closed. Ordinary tick/status/watch and scheduler unchanged; no intake integration/push/remove/dispatch/LLM/network path. Full recovery, accepted-handoff/worker authority, effect retries, installed activation, Pilot enforcement and HOLOC-86 owner's acceptance remain unfinished. Unknown-to-qualified target/unproven aliases remain separate rather than guessed identity merges. Lifetime candidate readback/snapshot growth is not compacted; evidence intentionally retained. Intake cannot infer producer-omitted rewrite lineage between independently discovered candidates.

No shared-main/child edits, submodule operations, skill writes, board mutations, remote push/merge, restart, deployment, hook bypass or new scheduler. Parent owns independent review and post-landing readiness relay to pjangler-pm, pilot-pm and flume-pm. No reverse blocker on consumers or fleet inventory. Call economy was a target, not used to skip native execution or final evidence correction.
