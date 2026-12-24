# Lineage authority (`krebs authority`)

The one writer of ticket lineage and human-root provenance for I-19, contract
[`krebs-i19-authority/3`](../_bmad-output/planning-artifacts/i19-lineage-binding/authority-contract.md)
§1–4. Node ESM, `node:sqlite`, zero dependencies. Tests: `test/authority/`
(V01–V13, V26–V30; `mise run test`).

```bash
krebs authority init|mutate|operation|close|snapshot|project|publish|backup|restore|payload-hash --json < request.json
```

Exit codes: 0 ok, 2 bad request (nothing stored), 3 refused or conflict, 4 unknown, 1 internal.
Unknown is never "did not happen".

| File | What |
|---|---|
| `store.mjs` | schema, pragmas (WAL, `synchronous=FULL`, `BEGIN IMMEDIATE`), host pin, incarnations, backup/restore |
| `mutate.mjs` | the cut: validation, refusals, root bumps, history, operation row and outbox in one transaction |
| `read.mjs` | `operation`, `close`, `snapshot` (any revision, as one cut) |
| `projection.mjs` | disposable Redis projection, cut validation, atomic workspace publication and stale-writer fencing |
| `publish.mjs` | outbox publisher: 60 s lease, revision order, stop at first failure, `bb-emit --strict --ack` |
| `principal.mjs` | principal checks against `~/.hermes/agents-registry.yaml` and operator evidence |
| `canonical.mjs` | canonical JSON, `payload_sha256`, uuid5 event ids |
| `cli.mjs` | stdin/stdout CLI; a committing `mutate` publishes before it exits; `krebs tick` publishes first |
| `reconcile.mjs` | Krebs as a caller (§2.3): intent journal, `recoverIntents`, `reconcileParentObserved`, `originFromActivity` |

## Choices the contract left open

- **`payload_sha256`** is sha256 of canonical JSON (keys sorted recursively, no whitespace) of
  the request without `principal` and `payload_sha256`. `payload-hash` prints it.
- **Principal.** `agent_id` must be an `agents:` key in the registry (`KREBS_AUTHORITY_REGISTRY`
  overrides the path). Enrollment fails closed: the member UUID must match that agent's enrolled
  identity, from `init` field `agent_identities` (`{agent_id: member_uuid}`, merged into the
  store), then `authority-identities.json` beside the store. No enrollment is
  `principal_unenrolled`; another member, or an operator member UUID, is `principal_mismatch`.
  Agent id `operator` is accepted only with operator evidence for that same member. `close` of an
  id with no row runs the same check and stores nothing when it fails.
- **Operator evidence** is `evidence.source` in {`plane_activity`, `plane_webhook`} with
  `actor_member_uuid` in the operator set (`init` field `operator_member_uuids`, else
  `KREBS_OPERATOR_MEMBER_UUIDS`). It is required for `root_claim`, `root_release`, demoting a human
  root, and creating a ticket with origin `human`. A human origin is bound to its evidence:
  `ticket.origin_evidence` (default: the request's evidence) must itself be operator evidence for
  the same member, else `origin_unverified`. Every mutate needs `evidence.source` and
  `evidence.actor_member_uuid` (`evidence_missing_actor`), then `ref` and `observed_at`
  (`evidence_incomplete`); both are stored refusals.
- **Refusals are stored**, conflicts never: `principal_*`,
  `registry_unreadable`, `evidence_missing_actor`, `evidence_incomplete`, `unknown_workspace`, `stale_revision`,
  `duplicate_ticket`, `unknown_ticket`, `tombstoned`, `cycle`, `unauthorised_root_change`,
  `origin_unverified`, `origin_not_human`, `not_root`, `no_change`, `no_assertion`, `closed_operation`.
- **Wrong incarnation is unknown**, not a refusal (§3: "wrong incarnation: unknown"). Nothing is
  stored and the response carries the current `incarnation`; a replay of an id that did commit
  still returns its stored result first.
- **Aliases** are scoped per workspace (`ticket_alias` key `(workspace_key, alias,
  valid_from_rev)`). An alias changes a member's identity, so it advances the target's root and
  the root of the ticket that held the alias before.
- **Provenance** (`bloodbank.ticket.provenance.recorded`) is written for every create and every
  committed reparent, beside the `lineage.updated` row every cut gets.
- **`history.human_root_after`** is an added column so a pinned snapshot reads `human_root` as of N.
- **Snapshots.** N past head is `pending`; an old incarnation at `latest` is unknown
  `incarnation_superseded`; an old incarnation's N inside its range is complete with
  `historical: true` and `head_revision: null`. A pinned snapshot never substitutes head.
- **Events.** Payload `{id, type, subject, ordering_key, correlationid: operation_id, causationid,
  actor:{type:"agent", id}, data}`; id = uuid5(`NS_KREBS`, operation_id + type), `NS_KREBS` =
  uuid5(DNS, `krebs.33god.delo.sh`). `bb-emit` is `KREBS_BB_EMIT` or `bb-emit` on PATH.
  `KREBS_AUTHORITY_PUBLISH=0` skips the post-commit publish. Until BB-97 registers the `ticket`
  domain, strict emit refuses and rows stay unpublished; that is expected.
- **Publisher.** `data` goes to `bb-emit` on stdin, never argv, so a large cut cannot hit
  `E2BIG`. Each send has its own deadline (20 s): SIGTERM, SIGKILL after 2 s, and the promise
  settles on the deadline without waiting for the child. The lease is renewed before each send,
  and `published_at` is written only while this holder still holds a live lease; otherwise the run
  stops with `lease_lost` and the row is resent later (consumers drop it by id). The row limit is
  per workspace, so one workspace's failing backlog never starves another.

## Backup and restore

Candybar `krebs-authority-backups` (`.candybars/`) runs `backup {dir, keep: 14}` daily into
`${KREBS_STATE_DIR:-~/.local/state/krebs}/backups/`. Copies are made with SQLite's online
backup API and marked `restore_pending`.

```bash
printf '{"from":"%s"}' ~/.local/state/krebs/backups/authority-<stamp>.sqlite3 | krebs authority restore --json
```

A restore never unlinks or renames over a live store: it stages the copy, marks it
`restore_pending`, and writes it into the live database through the backup API (retrying while
busy), so a process holding the old file open reads the restored cut, not a deleted inode. It
then mints a new incarnation and reports `previous_incarnation` and `heads`. Writers holding
the old incarnation are refused `wrong_incarnation`; the old revisions stay readable as history.
A raw copy into place answers unknown until `krebs authority init`. The store is pinned to
`/etc/machine-id`: another host reads unknown `wrong_host`.

## Krebs as a caller (`reconcile.mjs`)

§2.3: Plane is never inside the transaction, so the caller persists intent first.

- **Intent journal** `${KREBS_STATE_DIR:-~/.local/state/krebs}/authority-intents.jsonl`.
  `journaledMutate` appends `{kind:"intent", operation_id, payload_sha256, request}` with fsync,
  calls `mutate`, then appends the settled result. A torn last line is ignored.
- **`recoverIntents`** asks `operation` for each open intent. A stored result closes it; an
  intent the store never saw (`no_operation_row`) is resent byte for byte under the same id; an
  unreachable store leaves it open.
- **`reconcileParentObserved(fact)`** turns `bloodbank.ticket.parent.observed` into a mutate
  (absent → `no_assertion`, `null` → remove, value → set). The operation id is
  uuid5(`NS_KREBS`, `parent.observed:<fact id>`), so redelivery replays the journaled request.
  `stale_revision` (the head moved) is a new attempt under `…:attempt:n`, up to 3. With the
  journal lost, an attempt id already held by this principal answers with its stored result: a
  commit is never re-applied, a stored `stale_revision` moves on to the next attempt. The
  principal is the agent enrolled for `actor_member_uuid`; an operator's edit is relayed as agent
  `operator` with operator evidence; anyone else is relayed by `33god-pm`.
- **`originFromActivity(activities)`** reads the issue's first `created` activity: operator →
  `human` (with that activity as `origin_evidence`), an enrolled agent → `agent`, a crank-typed
  directive → `crank` (never human, even on the operator's key), otherwise `unknown`.

Production init is not done yet: `krebs authority init` needs `workspace_key`
`plane:<workspace_uuid>`, `operator_member_uuids` and `agent_identities` from the Flume identity
bindings. Until then `backup` answers ok/`skipped: store_missing`.

## Redis projection

Set `KREBS_LINEAGE_REDIS_PORT` explicitly to enable Redis; `KREBS_LINEAGE_REDIS_HOST` defaults to `127.0.0.1`. Without a port, or if Redis is unavailable, snapshots use SQLite. Node options `redisPort` and `redisHost` supply the same seam. The synchronous API stays synchronous: it uses `redis-cli` and reads the SQLite workspace head before accepting a cached latest cut. Pinned and historical reads use SQLite. A cold latest read populates Redis from the authority. Committing mutations attempt a projection before return; a failed projection does not undo the committed operation.

`krebs authority project --rebuild --json` validates retained cuts, reconstructs each current workspace from SQLite, and publishes each workspace atomically. It scans the namespace and deletes exact matching stale structural keys, never flushes Redis. A stale concurrent projector cannot overwrite a newer projection. Each root hash retains `rev`, `members`, and `projected_at_rev`, each node hash its parent, root and revision. An atomic workspace snapshot and digest hold r3 structural evidence and history for coherent reads. These keys never hold provider overlays. The snapshot digest detects accidental partial/corrupt payloads, not hostile modification. Redis remains a cache, not an authority; any missing/malformed or stale cached document falls back to SQLite. A large workspace is serialized via stdin rather than argv. A committed cut incrementally replaces only affected roots and nodes when the preceding projection is present; otherwise it leaves the stale head in place so the next read falls back to SQLite and reconstructs the workspace.

Origin evidence must carry nonempty `source`, `ref`, `observed_at`, and `actor_member_uuid`. The explicit `{origin: "unknown", origin_evidence: null}` returned when `originFromActivity` finds no creation activity is also valid and remains null; missing evidence is not replaced with mutation evidence. When `origin_evidence` is omitted, the existing mutation-evidence fallback remains. For already-retained malformed evidence, reads remain unknown and rebuild does not publish it: preserve the store and obtain authenticated source evidence or restore a known-good backup through the existing authority recovery process; no automatic history rewrite is provided.

When a pinned read, cold read or explicit rebuild detects corrupted authority evidence or structure, it invalidates that workspace's cache head; subsequent reads cannot accept the old warm snapshot even if the workspace revision did not change. Redis unavailability may prevent that invalidation: isolate or clear the affected workspace's cache head before returning Redis to service. Warm cached reads cannot themselves detect out-of-band SQLite changes that do not advance its revision; detecting those requires an authoritative read or rebuild. Never repair missing evidence by inference.

A Pilot consumer can call the existing synchronous `snapshot({workspace_key, incarnation, at, ticket_key}, options)` export and overlay fresh provider fields only on `status: complete`; use `(incarnation, revision)` to bind subsequent composition. Pilot owns its own provider and spend overlays. No end-to-end `px lineage` timing is claimed here.

## Not here

V12's provider PATCH and readback are Pilot's (PX-56..59); this side proves a provider timeout
never reverses or re-commits a cut.
