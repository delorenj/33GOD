# Lineage authority (`krebs authority`)

The one writer of ticket lineage and human-root provenance for I-19, contract
[`krebs-i19-authority/3`](../_bmad-output/planning-artifacts/i19-lineage-binding/authority-contract.md)
§1–4. Node ESM, `node:sqlite`, zero dependencies. Tests: `test/authority/`
(V01–V13, V26–V30; `mise run test`).

```bash
krebs authority init|mutate|operation|close|snapshot|publish|backup|restore|payload-hash --json < request.json
```

Exit codes: 0 ok, 2 bad request (nothing stored), 3 refused or conflict, 4 unknown, 1 internal.
Unknown is never "did not happen".

| File | What |
|---|---|
| `store.mjs` | schema, pragmas (WAL, `synchronous=FULL`, `BEGIN IMMEDIATE`), host pin, incarnations, backup/restore |
| `mutate.mjs` | the cut: validation, refusals, root bumps, history, operation row and outbox in one transaction |
| `read.mjs` | `operation`, `close`, `snapshot` (any revision, as one cut) |
| `publish.mjs` | outbox publisher: 60 s lease, revision order, stop at first failure, `bb-emit --strict --ack` |
| `principal.mjs` | principal checks against `~/.hermes/agents-registry.yaml` and operator evidence |
| `canonical.mjs` | canonical JSON, `payload_sha256`, uuid5 event ids |
| `cli.mjs` | stdin/stdout CLI; a committing `mutate` publishes before it exits; `krebs tick` publishes first |

## Choices the contract left open

- **`payload_sha256`** is sha256 of canonical JSON (keys sorted recursively, no whitespace) of
  the request without `principal` and `payload_sha256`. `payload-hash` prints it.
- **Principal.** `agent_id` must be an `agents:` key in the registry (`KREBS_AUTHORITY_REGISTRY`
  overrides the path). The member UUID is checked against `authority-identities.json` beside the
  store when present; an agent using an operator member UUID is `principal_mismatch`. Agent id
  `operator` is accepted only with operator evidence for that same member.
- **Operator evidence** is `evidence.source` in {`plane_activity`, `plane_webhook`} with
  `actor_member_uuid` in the operator set (`init` field `operator_member_uuids`, else
  `KREBS_OPERATOR_MEMBER_UUIDS`). It is required for `root_claim`, `root_release`, demoting a human
  root, and creating a ticket with origin `human`. Every mutate needs `evidence.source` and
  `evidence.actor_member_uuid` (`evidence_missing_actor`, stored).
- **Refusals are stored**, conflicts never: `wrong_incarnation`, `principal_*`,
  `registry_unreadable`, `evidence_missing_actor`, `unknown_workspace`, `stale_revision`,
  `duplicate_ticket`, `unknown_ticket`, `tombstoned`, `cycle`, `unauthorised_root_change`,
  `origin_unverified`, `origin_not_human`, `not_root`, `no_change`, `no_assertion`, `closed_operation`.
- **`history.human_root_after`** is an added column so a pinned snapshot reads `human_root` as of N.
- **Snapshots.** N past head is `pending`; an old incarnation at `latest` is unknown
  `incarnation_superseded`; an old incarnation's N inside its range is complete with
  `historical: true` and `head_revision: null`. A pinned snapshot never substitutes head.
- **Events.** Payload `{id, type, subject, ordering_key, correlationid: operation_id, causationid,
  actor:{type:"agent", id}, data}`; id = uuid5(`NS_KREBS`, operation_id + type), `NS_KREBS` =
  uuid5(DNS, `krebs.33god.delo.sh`). `bb-emit` is `KREBS_BB_EMIT` or `bb-emit` on PATH.
  `KREBS_AUTHORITY_PUBLISH=0` skips the post-commit publish. Until BB-97 registers the `ticket`
  domain, strict emit refuses and rows stay unpublished; that is expected.

## Backup and restore

Candybar `krebs-authority-backups` (`.candybars/`) runs `backup {dir, keep: 14}` daily into
`${KREBS_STATE_DIR:-~/.local/state/krebs}/backups/`. Copies are made with SQLite's online
backup API and marked `restore_pending`.

```bash
printf '{"from":"%s"}' ~/.local/state/krebs/backups/authority-<stamp>.sqlite3 | krebs authority restore --json
```

A restore mints a new incarnation and reports `previous_incarnation` and `heads`. Writers holding
the old incarnation are refused `wrong_incarnation`; the old revisions stay readable as history.
A raw copy into place answers unknown until `krebs authority init`. The store is pinned to
`/etc/machine-id`: another host reads unknown `wrong_host`.

## Not here

V12's provider PATCH and readback are Pilot's (PX-56..59); this side proves a provider timeout
never reverses or re-commits a cut. The Redis projection (V10's projection half) is 33GOD-204.
