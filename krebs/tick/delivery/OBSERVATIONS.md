# Observation intake v1 — independently usable, not completion admission

Portable schema: [`observation-v1.schema.json`](observation-v1.schema.json), draft 2020-12, `$id: urn:33god:krebs:delivery:observation:1`, wire discriminator `schema: "krebs.delivery.observation.v1", version: 1`. Native validator reads that exact schema and implements its used vocabulary; additional semantic checks enforce target pairing, chronological remote reads, qualified URI constraints and retained lineage references. There is no model/provider/registry call or accepted-handoff prerequisite. PJangler supplies registered project/manifest/owner **claims**, not authority grants.

## Commands

```text
krebs delivery --help
krebs delivery observation-schema --json
krebs delivery validate-observation --input /absolute/observation.json --json
krebs delivery ingest --input /absolute/observation.json --json
krebs delivery read-observation --id <64-hex-candidate-id> --json
krebs delivery read-snapshot --sha256 <64-hex-byte-digest> --json
```

Before reviewed landing, invoke the candidate explicitly with pinned Node24: `node /absolute/worktree/krebs/bin/krebs.mjs delivery ...`. Canonical launcher activation is not claimed by source tests. Readiness for this observation format is independent of the experimental legacy `delivery admit|verify` format, which remains **NOT READY** for completion. The two paths use separate candidate/ticket records and never promote observation intake into legacy completion admission. No consumer or fleet inventory prerequisite is imposed.

One regular UTF-8 JSON input, absolute path, up to 1 MB. Exact original bytes (including formatting/newline) are retained. stdout is one JSON response/newline: `version:1, ok, reason` plus result. Exit **0** is `OBSERVATION_VALID`, `OBSERVATION_INGESTED`, `OBSERVATION_REPLAY`, `OBSERVATION_RECORD`, `OBSERVATION_SNAPSHOT`, or `OBSERVATION_SCHEMA`; **2** invalid input/usage/schema/lineage; **3** busy, unavailable, corrupt or runtime failure. An intake PASS means only retained observations. Consumers must never interpret exit 0 as integrated, completed, deployed, store-published, safe cleanup, idle worker or permission to dispatch. `read-snapshot` returns `encoding:"base64",bytes:<exact original>,sha256,artifact,observation`; hash the decoded bytes to verify the digest. `read-observation` verifies record checksum and all referenced snapshot digests before returning it. No directory scan is used for readback.

## Observation shape

Required top-level fields are `schema,version,producer,projectId,scanId,observedAt,manifestLocator,originalArtifactLocator,coverage,candidate,tickets,owner,protections,worktrunk,remoteObservations`. The portable schema defines every field/type and rejects extras. See the real CLI [fixture](../test/observations.test.mjs) for executable valid/invalid examples.

- `coverage:{complete:boolean,scope,errors:[]}` preserves incomplete/error scans; they are valid evidence, not complete ownership authority.
- `candidate:{repository,oid,target:{repository,ref},base?,locator?,rewriteMapping?}` binds full SHA1/SHA256 candidate OID. Target is a proposed fully qualified remote repository plus full `refs/heads/...`, or **both null** if unknown. No default from origin/HEAD/upstream/main. `locator` may name repositoryPath, worktree, branch and remoteName, none is a grant or part of the record key. Optional original/landed rewrite mappings retain producer evidence only.
- `tickets` are fully qualified provider/instance/workspace/board/ticket/ref associations, optional scope and explicit lane including Done/Cancelled/unknown. Multiple aliases and historical lane observations are retained, not used for slot/authority decisions.
- `owner:{state:"observed"|"unresolved",agent,evidence}` records provenance or unresolved ownership without native impersonation.
- `protections:{worker,hold,dispositions}` retains completeness, source/time/reference evidence, unknown/error/observed-present/observed-absent and named dirty/untracked/unpublished/local-only/no-publication/human-held/rejected/superseded/conflict/push-rejected exceptions. Observation of absence never becomes effective absence authority.
- `worktrunk` retains observed/unknown/error state, version/config/integrationReason, evidence and errors. No Worktrunk merge/remove or generated commit command is invoked by intake.
- `remoteObservations` retain method/source/start/end, actual proposed repository/ref, observed OID or null, state and errors. These are not fresh operation-bound proof.
- Evidence contains `source,observedAt,reference` and optional `sha256`. No credentials/raw private content/repos belong in this wire format.

## Canonical candidate identity and aliases

Record ID is SHA256 of serialized `{repository:<canonical>,oid,targetRepository:<canonical|null>,targetRef:<full ref|null>}` in that property order. `actionIdentity: "candidate:<id>"` is stable association identity reserved for later recovery, **not an action launched here**. Project, manifest, ticket, lane, timestamp, branch and worktree never enter the key. Same canonical tuple adds project/ticket/snapshot associations rather than another job. Source/target forks remain different identities.

Equivalence is deliberately narrow: HTTPS/SSH scheme/host/default-port URI normalization; scp-style `user@host:path` equals `ssh://user@host/path`; path case, `.git` suffix, protocols, host aliases and forks are **not guessed equivalent**. Query/fragment/password, HTTPS credentials, percent-encoded/ambiguous/dot-segment paths are refused. A `file://` identity is explicitly host-local; a reachable real bare Git root permits native realpath/symlink equivalence. Local non-bare file identities refuse. Inaccessible native identity is marked unknown, not verified. An optional source locator allows bounded `git cat-file` and remote-config matching to report native local object/repository evidence; failure does not block retention or grant anything. No fetch/network/Git writes. Missing/unverifiable identity is visible in each descriptor, never authority to recover/delete.

Only defensible equivalences deduplicate. Unproven HTTPS-versus-SSH aliases or previously unavailable paths may remain separate rather than falsely merging forks. A later qualified target replacing null is a distinct tuple, not a silently retargeted record. This slice does not implement an alias-administration platform or merge unknown records into authoritative jobs.

## Immutable storage, replay and lineage

State root is `KREBS_STATE_DIR`, otherwise the existing XDG/default Krebs state directory. Snapshot path and returned relative artifact are `delivery/snapshots/<sha256-of-exact-bytes>.json`. Candidate records use `delivery/observations/<candidate-id>.json`, separate from experimental ticket authority records. Record envelope checksum detects corruption; snapshots are independently rehashed on every read. Each observation descriptor keeps schema/version/digest/artifact, producer/project/scan/time/coverage, original artifact and manifest locators and repository-identity status. Full original observations remain in snapshots. State-root relocation is supported because no stored artifact reference is absolute.

Validation and semantic lineage checks precede lock/state writes. Import uses existing `delivery/admit.lock`; live lock refuses, dead holder is restart-recoverable. Under lock recheck existing record and lineage, retain immutable snapshot by temp/fsync/rename/parent fsync, then atomically publish the record. Snapshot corruption/collision or missing referenced bytes refuses without overwriting the record. A crash can leave an unreferenced immutable snapshot, never a committed record with bytes intentionally omitted; retry reuses it. No old evidence is deleted. Unrelated corrupt records do not take over or block other candidates. Exact replay leaves record bytes unchanged; metadata/locator/manifest/time refresh adds a snapshot association while preserving candidate ID/action identity. No tick lock or journal is required because intake cannot mutate lifecycle or spawn work.

A rewrite changes OID and therefore creates a distinct record. Producers reporting a known rewrite must provide `lineage:{kind:"supersedes"|"equivalent",previousRecord:<id>,evidence:{source,observedAt,reference,sha256:<retained previous snapshot digest>}}`. A landed cherry-pick/squash mapping is evidence about the original candidate, not a candidate revision, and needs no revision link. Import validates that previous record exists and has a **different OID but same canonical source and target**, with evidence digest actually retained by it. Original record/snapshot and lineage evidence remain unchanged. No content/tree/patch-ID dedupe; equivalence is only an observed link, not integration/review grant. Intake does not infer that two independent discoveries are successive implementations; it cannot invent lineage where producers omit knowledge.

## Safety boundary and evidence

Every record's `effective` authorization/worker/hold/remote/integrated/cleanup/deployed/storePublished is **unknown**. Producer claims never change that. There is no integration, push, removal, dispatch, network, native completion authority or model invocation in intake/readback; ordinary tick/status/watch are unchanged. Full bounded recovery, accepted-handoff producer, authoritative completion enforcement and installed activation remain unfinished. Do not close 33GOD-151 or clear PX-41 on schema readiness.

`observations.test.mjs` uses disposable real Git remotes and Worktrunk-created worktrees, actual CLI subprocesses, and a test preload that observes/refuses every effect subprocess and network path while allowing only enumerated read-only Git probes. The preload records that it actually ran; repeat tests count observed CLI/read calls, require zero effect/model/turn calls and unchanged remote/source/worktree state. Coverage includes invalid/no writes, exact bytes/source disappearance, relocation/replay/aliases/terminal tickets, rewritten lineage and cross-repo/target/digest refusal, unknown/error preservation, unrelated corruption, missing snapshots, live/dead locks and no effects. Source test success is not reviewed landing or canonical deployment.
