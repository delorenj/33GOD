# Krebs lineage, binding and start authority contract

**Revision:** `krebs-i19-authority/3` (2026-12-23; revised the same day after an independent adversarial review: restore incarnation, ancestor holds, append-only binding intervals, start outcome states, entity allowlist, ordered publishing, snapshot identity fields, subtree moves, close races, native start detection). **Owner:** Grolf / Krebs. **Ticket:** 33GOD-195.
**Vectors:** `krebs-i19-authority/3-vectors/1` (section 9). **Supersedes as the working contract:**
`krebs-i19-authority/1-counter1`, `krebs-i19-fields-routes/1-counter1`, `krebs-i19-vectors/1-counter1`
and the r2 offer of 2026-12-22. Those stay as history; nothing in them is rewritten.

## 0. Status: settled by operator direction

Every affected owner accepted the Krebs semantics (PX-54 2026-12-22 00:41, CANDYS-94 00:42, BB-97 00:55,
PORTAL-3 01:03, HOLOC-132 HC-K-1, PJAN-256). Each then asked for the same thing: a concrete store, callable
routes, field paths and test cases instead of semantic names. The r2 terms only existed in a private
checkpoint that no peer could read, so nobody could build. On 2026-12-23 Jarad directed the desk to push
33GOD-195 through. This file is the settlement. It is a **design contract**: the store, routes and events
below do not exist yet. Each one names the ticket that builds it, and those tickets start now.

How the contract changes from here: a peer that finds a defect comments on its own contract ticket and on
33GOD-195 with the section number, and keeps building against r3. Krebs answers with an r4 commit to this
file. There is no re-approval round and nobody waits for one (`homelab-is-not-a-nasa-lab`,
`reversible-beats-cautious`). Named owner holds stay in force: PX-30 and PX-36 (native Plane writer
discovery and fencing) are not cleared by this file, and section 7 says exactly what that leaves unsupported.

Governing decisions: AD-1..AD-9 in the
[architecture spine](../../../../_bmad-output/planning-artifacts/architecture/architecture-i19-value-evidence-2026-12-20/ARCHITECTURE-SPINE.md),
the PRD and its addendum (FR-1..FR-20, A3), and the [Krebs stories](epics.md). Pilot's
[exact answer](../../../../pilot/_bmad-output/planning-artifacts/i19-provider-lineage/epics.md#exact-pilot-contract-answer),
the [start-writer inventory](start-writers.md) and the [value rubric](value-report-rubric.md) keep their own
boundaries.

## 1. Authority store

One SQLite database on one host. NEW, built by **33GOD-203**.

| Item | Value |
| --- | --- |
| Path | `${KREBS_STATE_DIR:-$HOME/.local/state/krebs}/authority.sqlite3` on big-chungus |
| Driver | Node's built-in `node:sqlite` (`DatabaseSync`; host runs Node 24). No new dependency. |
| Pragmas at open | `journal_mode=WAL`, `synchronous=FULL`, `foreign_keys=ON`, `busy_timeout=5000` |
| Writes | Every mutation is one `BEGIN IMMEDIATE` … `COMMIT`. SQLite serialises writers across processes on the host. |
| Host pin | `authority_meta.host_id` holds `/etc/machine-id` at init. A process on another host refuses every write and answers reads `unknown`. This is the split-brain rule: one host, enforced at open, not assumed. |
| Incarnation | `authority_meta.incarnation` is a UUIDv4 minted by `krebs authority init`. **Every restore mints a new incarnation**, because an intact backup proves integrity, not that it holds every acknowledged cut; reusing the incarnation could reissue a revision number for different history. The old incarnation's cuts stay readable as history (`snapshot` with the old `incarnation`) as far as the backup holds them. Consumers treat a changed incarnation as "every pinned revision from the old one is history, not head". |
| Backup | `sqlite3 authority.sqlite3 ".backup <dest>"` only. Never copy the file while a writer is open. Scheduling a backup is a Candybar job owned by 33GOD-203. |

Redis is a projection, never the authority (section 2.4).

### 1.1 Tables

Logical DDL. 33GOD-203 owns the exact SQL and migrations; it may add columns and indexes but not drop or
rename these without an r4.

```sql
CREATE TABLE authority_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  -- incarnation, host_id, schema_version, created_at

CREATE TABLE workspace_head (
  workspace_key TEXT PRIMARY KEY,          -- 'plane:<workspace_uuid>'
  revision      INTEGER NOT NULL           -- last committed cut; starts at 0
);

CREATE TABLE ticket (
  ticket_key     TEXT PRIMARY KEY,         -- 'plane:<workspace_uuid>:<issue_uuid>' (immutable)
  workspace_key  TEXT NOT NULL REFERENCES workspace_head,
  project_uuid   TEXT NOT NULL,
  origin         TEXT NOT NULL CHECK (origin IN ('human','agent','crank','unknown')),
  origin_evidence TEXT NOT NULL,           -- JSON, see 2.1
  human_root     INTEGER NOT NULL DEFAULT 0, -- 1 only for verified human origin with no parent
  created_rev    INTEGER NOT NULL,
  tombstoned_rev INTEGER                   -- set on provider deletion; row never deleted
);

CREATE TABLE ticket_alias (               -- 'BB-97', '33GOD-195'; display only, never identity
  alias TEXT NOT NULL, ticket_key TEXT NOT NULL REFERENCES ticket,
  valid_from_rev INTEGER NOT NULL, valid_to_rev INTEGER,
  PRIMARY KEY (alias, valid_from_rev)
);

CREATE TABLE edge (                       -- revision-interval parent and root of every ticket
  ticket_key TEXT NOT NULL REFERENCES ticket,
  parent_key TEXT REFERENCES ticket,       -- NULL only for a root
  root_key   TEXT NOT NULL REFERENCES ticket,
  valid_from_rev INTEGER NOT NULL, valid_to_rev INTEGER, -- NULL = current
  PRIMARY KEY (ticket_key, valid_from_rev)
);

CREATE TABLE root_version (
  root_key TEXT NOT NULL REFERENCES ticket,
  root_rev INTEGER NOT NULL,               -- per-root counter, +1 per cut that touches the root
  workspace_rev INTEGER NOT NULL,
  PRIMARY KEY (root_key, root_rev)
);

CREATE TABLE cut (
  workspace_key TEXT NOT NULL, revision INTEGER NOT NULL,
  incarnation TEXT NOT NULL, operation_id TEXT NOT NULL,
  committed_at TEXT NOT NULL,              -- RFC 3339, informational only
  root_vector TEXT NOT NULL,               -- JSON, see 2.2
  PRIMARY KEY (workspace_key, revision)
);

CREATE TABLE history (
  workspace_key TEXT NOT NULL, revision INTEGER NOT NULL, seq INTEGER NOT NULL,
  ticket_key TEXT NOT NULL,
  change TEXT NOT NULL CHECK (change IN ('create','reparent','root_move','root_claim','root_release','tombstone','alias')),
  -- 'root_move': a descendant whose root changed because an ancestor was reparented across roots
  old_parent TEXT, new_parent TEXT, old_root TEXT, new_root TEXT,
  actor TEXT NOT NULL, evidence TEXT NOT NULL, -- JSON
  PRIMARY KEY (workspace_key, revision, seq)
);

CREATE TABLE operation (                  -- written only inside the committing transaction
  operation_id TEXT PRIMARY KEY,           -- caller-minted UUIDv7
  principal TEXT NOT NULL, kind TEXT NOT NULL,
  payload_sha256 TEXT NOT NULL,            -- sha256 of canonical JSON (sorted keys, no whitespace)
  target_keys TEXT NOT NULL,               -- JSON array of ticket/binding keys
  incarnation TEXT NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('committed','refused','closed')),
  revision INTEGER,                        -- the cut, when committed
  result TEXT NOT NULL,                    -- the exact response body returned the first time
  recorded_at TEXT NOT NULL
);

CREATE TABLE outbox (
  event_id TEXT PRIMARY KEY,               -- uuid5(NS_KREBS, operation_id || ':' || type)
  type TEXT NOT NULL, subject TEXT NOT NULL, ordering_key TEXT NOT NULL,
  payload TEXT NOT NULL, workspace_key TEXT NOT NULL, revision INTEGER NOT NULL,
  published_at TEXT                        -- NULL until Bloodbank acks
);

CREATE TABLE publisher_lease (            -- one row; see section 4, Delivery
  id INTEGER PRIMARY KEY CHECK (id = 1),
  holder TEXT NOT NULL, expires_at TEXT NOT NULL
);

CREATE TABLE binding (                    -- append-only assertions; never updated in place
  binding_key TEXT NOT NULL,               -- '<harness>:<native_session_id>:<session_incarnation>'
  binding_rev INTEGER NOT NULL,            -- per-key counter: what was known, and when
  workspace_key TEXT NOT NULL,
  ticket_key TEXT,                         -- NULL = explicitly unbound
  source TEXT NOT NULL CHECK (source IN ('explicit','dispatch','claim','match','correction','inherited','late_repair')),
  predecessor_rev INTEGER,                 -- must equal the key's max binding_rev at commit (CAS)
  from_turn INTEGER NOT NULL,              -- half-open [from_turn, to_turn) of harness turn_seq, see 5.2
  to_turn INTEGER,                         -- NULL = open-ended
  parent_binding_key TEXT,                 -- set for 'inherited'
  evidence TEXT NOT NULL, operation_id TEXT NOT NULL,
  PRIMARY KEY (binding_key, binding_rev)
);

CREATE TABLE start_decision (
  operation_id TEXT PRIMARY KEY,
  ticket_key TEXT NOT NULL, actor TEXT NOT NULL,
  decision TEXT NOT NULL CHECK (decision IN ('permitted','refused','unknown')),
  reasons TEXT NOT NULL,                   -- JSON array of reason codes, see 6
  inputs TEXT NOT NULL,                    -- JSON: estimate, child set + cut rev, hold, provider read
  policy_rev TEXT NOT NULL, writer TEXT NOT NULL,
  provider_transition TEXT NOT NULL,       -- JSON: from_state, to_state, issue updated_at read
  provider_outcome TEXT NOT NULL DEFAULT 'none'
    CHECK (provider_outcome IN ('none','in_flight','confirmed','not_applied','unknown')),
  provider_receipt TEXT                    -- JSON, filled by Pilot after the PATCH, see 6
);
```

## 2. Lineage semantics

### 2.1 Identity, origin and human roots

- A ticket's identity is `ticket_key`, built from Plane's workspace UUID and issue UUID. Workspace slugs,
  project identifiers and sequence numbers (`33GOD-195`) are aliases with revision intervals. A rename adds an
  alias row; it never changes identity.
- `origin` comes from authenticated creation evidence: Plane's issue activity record
  (`GET /api/v1/workspaces/{slug}/projects/{project_id}/issues/{issue_id}/activities/`, first `created`
  entry) gives the creating member UUID. The member UUID maps to `human` only when it is the operator's Plane
  member; every agent key maps to `agent`, and a crank-typed directive (Crank tag in the description, or a
  crank principal) maps to `crank`. Anything else is `unknown`.
- `human_root = 1` requires `origin = 'human'` **and** no parent. A crank or agent origin is never promoted to
  a human root by inference. Promotion or demotion of a root is a `root_claim` / `root_release` mutation that
  only an operator principal may make. Tickets that predate the cutover keep `origin = 'unknown'` unless the
  activity record proves otherwise.
- Deleting a Plane issue writes `tombstoned_rev`; the row, its aliases and its history stay forever.

### 2.2 Revisions and cuts

- `workspace_head.revision` advances by exactly 1 per committed mutation. It is serial within
  `(workspace_key, incarnation)`. Consumers compare revisions only for equality and order, and only within
  one incarnation.
- A reparent inside one root advances that root's `root_rev` once. A move across roots advances both roots
  in the same transaction and the same workspace revision.
- A move across roots moves the whole subtree. The same transaction closes (`valid_to_rev`) and reopens the
  `edge` interval of the moved ticket **and of every descendant**, writes a `reparent` history row for the
  moved ticket and a `root_move` row for each descendant. Older cuts still read the old intervals.
- `cut.root_vector` is the complete, sorted list of affected roots:

  ```json
  [{"root_key": "plane:…:…", "before_rev": 7, "after_rev": 8},
   {"root_key": "plane:…:…", "before_rev": null, "after_rev": 1}]
  ```

  `before_rev: null` means the root did not exist before this cut; `after_rev: null` means the cut retired it.
  There is no implicit side.
- A mutation is reported as committed only after its transaction has written the cut, the history rows, the
  operation row and the outbox rows together. A reader that asks for that revision gets all of them or
  nothing.
- Cycles, stale `expected_revision`, wrong incarnation, unknown tickets and unauthorised root changes are
  refused inside the transaction. A refusal writes an `operation` row with `outcome = 'refused'` so its replay
  returns the same refusal.

### 2.3 Plane is never in the transaction

Plane and SQLite never share a transaction. The order is fixed:

1. The caller mints `operation_id` and persists its intent locally before sending anything (Pilot already
   journals provider calls; 33GOD-203 adds the Krebs side).
2. The authority mutation commits (or refuses) first.
3. The provider effect, if any, is sent by Pilot with the same `operation_id` in its request journal.
4. Provider outcome is recorded separately (`start_decision.provider_receipt`, or Pilot's own receipt for
   parent writes). A provider timeout is `unknown` until Pilot reads the issue back and its activity record
   shows this attempt's change by this principal. A matching end state alone is not proof that this attempt
   made it.

No blind retry with a new id, no adopting a coincidental state, no compensating write over a later operator
edit.

#### 2.3.1 Create ordering (r3 clarification, 2026-12-24; answers PX-56 via 33GOD-215)

No semantic change: this is the order the r3 implementation (`lineage/mutate.mjs`, `lineage/reconcile.mjs`)
already enforces, and the contract id stays `krebs-i19-authority/3`. A `create` cannot commit first, because
its `ticket_key` is Plane's issue UUID (2.1) and its `origin` comes from Plane's activity record; neither
exists before Plane creates the issue. So `create` is the one mutation whose provider effect comes first,
and that effect is limited to the bare issue:

1. Pilot mints `operation_id` and journals the create intent (project, title, intended parent) before
   sending. The Plane create uses Pilot's durable create-or-get (`--idempotency-key`), so a lost answer reads
   back the same issue instead of making a second one.
2. Pilot creates the Plane issue **without a parent**. The parent is not part of the provider create.
3. Pilot reads the issue's activity list and builds `origin` and `origin_evidence` with Krebs'
   `originFromActivity` (`lineage/reconcile.mjs`): the first `created` entry gives the member UUID, the
   activity id is `ref`.
4. Pilot calls `mutate` with `kind: "create"`, the same `operation_id`, `targets: [ticket_key]`,
   `parent_key` (the intended parent, or null for a root), `ticket: {project_uuid, origin, origin_evidence,
   aliases}`, and `evidence: {source: "plane.activity", ref, observed_at, actor_member_uuid}`. A `human`
   origin commits only when both the mutation evidence and the cited creation record name the same operator
   member (`origin_unverified` otherwise).
5. Only after `committed` does Pilot write the parent to Plane. That write follows the normal 2.3 order:
   the authority already holds the edge, the provider write carries the same `operation_id`, and its outcome
   is recorded separately.
6. Recovery: `unknown` resends the journaled request byte for byte (exact replay returns the stored outcome).
   `stale_revision` is stored under its id, so the next try uses a derived id
   (`uuid5(<operation_id>:attempt:<n>)`, n ≤ 3) at the new head, as `reconcileParentObserved` does. A crash
   after step 2 resumes from the journal at step 3. A refused create (for example `unknown_ticket` for the
   parent) leaves a parentless Plane issue with no Krebs row; Pilot does not write the parent, and 33GOD-205's
   orphan discovery records the issue from its activity record.

### 2.4 Redis projection

NEW, built by **33GOD-204**. Keys on the production Redis `127.0.0.1:6379`, namespace `krebs:lin:`:

| Key | Value |
| --- | --- |
| `krebs:lin:<incarnation>:head:<workspace_key>` | last projected workspace revision |
| `krebs:lin:<incarnation>:root:<root_key>` | hash: `rev`, `members` (JSON list of ticket keys with parent), `projected_at_rev` |
| `krebs:lin:<incarnation>:node:<ticket_key>` | hash: `parent`, `root`, `rev` |

Rebuild is `krebs authority project --rebuild`: it reads cuts from SQLite in revision order and rewrites
keys with `SCAN` + `DEL` of exact keys, never `FLUSH*`. Structural changes (create, reparent, root claim or
release, tombstone) invalidate the affected roots; title, state, estimate and spend never touch the
projection. A reader that finds `head` behind the revision it needs falls back to SQLite, or returns
`pending`. The projection is never served as a complete head when it is behind.

## 3. Callable routes

Krebs is Node. Two equal entry points, same request and response bodies:

- **CLI, for every component in any language:** `krebs authority <verb> --json`, request JSON on stdin,
  response JSON on stdout. Exit codes: `0` ok, `3` refused or conflict, `4` unknown, `2` bad request,
  `1` internal error. Bin: `~/code/33GOD/krebs/bin/krebs.mjs`; the verbs are added to
  `krebs/krebs.usage.kdl` by the building ticket.
- **Library, for Node callers such as Pilot:** `krebs/lineage/index.mjs`, `krebs/binding/index.mjs`,
  `krebs/start/index.mjs`, each exporting the same verbs as functions that take and return the same objects.

Principal: the caller passes `principal = {agent_id, plane_member_uuid}`. The authority checks `agent_id`
against `~/.hermes/agents-registry.yaml` and the member UUID against that agent's enrolled Plane identity
(`px identity`). This host has one OS user, so local process identity is the trust boundary. An operator
principal is only accepted from evidence carried by a Plane activity record or webhook for the operator's
member UUID, never from a self-declared flag.

| Verb | Builds in | Request (beyond `principal`) | Response |
| --- | --- | --- | --- |
| `init` | 33GOD-203 | `workspace_key` | `{incarnation, revision: 0}` |
| `mutate` | 33GOD-203 | `operation_id`, `workspace_key`, `incarnation`, `expected_revision`, `kind` (`create`\|`reparent`\|`root_claim`\|`root_release`\|`tombstone`\|`alias`), `targets[]`, `parent_key`, `evidence` | `{outcome: "committed", revision, root_vector, history[]}`, or `refused`/`conflict` with `reason`, or `unknown` |
| `operation` | 33GOD-203 | `operation_id`, `payload_sha256` | the exact first response, or `{outcome: "unknown"}` |
| `close` | 33GOD-203 | `operation_id`, `payload_sha256` | see "Close" below |
| `snapshot` | 33GOD-203, 33GOD-204 | `workspace_key`, `incarnation`, `at` (`<revision>` or `"latest"`), `roots[]` or `ticket_key` | `{status: "complete"\|"pending"\|"unknown", incarnation, revision, head_revision, workspace_key, roots[{root_key, root_rev, human_root, origin, origin_evidence, members[{ticket_key, project_uuid, parent_key, origin, origin_evidence, aliases[], tombstoned_rev}]}], history[]}` |
| `bind` | 33GOD-207 | `operation_id`, `binding_key`, `workspace_key`, `ticket_key`, `source`, `predecessor_rev`, `from_turn`, `to_turn`, `evidence` | `{outcome, binding_rev, from_turn, to_turn}` |
| `binding` | 33GOD-207 | `binding_key`, `turn` (int) or `"current"`, optional `as_of_binding_rev` | `{status: "bound"\|"unbound"\|"pending"\|"unknown", ticket_key, source, binding_rev, from_turn, to_turn, evidence}` (resolution rule in 5.3) |
| `start` | 33GOD-208 | `operation_id`, `ticket_key`, `actor`, `to_state`, `provider_read` (see 6) | `{decision: "permitted"\|"refused"\|"unknown", reasons[], policy_rev}` |
| `start-receipt` | 33GOD-208 | `operation_id`, `provider_receipt` | `{provider_outcome}` |
| `start-reconcile` | 33GOD-208 | `operation_id`, fresh issue read and activity list | `{provider_outcome}` (see 6) |
| `project` | 33GOD-204 | `--rebuild` or none | projection status |
| `publish` | 33GOD-203 | none | number of outbox rows sent |

Replay rules for every verb that takes `operation_id`:

- Same id, same `payload_sha256`, same principal: return the stored `result`, do nothing else.
- Same id with any difference: `conflict`.
- No row and the store is reachable: `unknown`. Missing never means "did not happen". The caller either
  waits and asks again or calls `close`, which turns "maybe" into a durable "no" for that id.
- Store unreachable, wrong host or wrong incarnation: `unknown`.
- Operation rows are kept for as long as their cut is kept, which is forever: nothing is garbage-collected.

Close: `close` and `mutate` both run inside `BEGIN IMMEDIATE`, so one of them always sees the other's row.

| Existing row for the id | `close` returns |
| --- | --- |
| none | writes `outcome = 'closed'` bound to the caller's principal and `payload_sha256`, returns `{outcome: "closed"}`; a later `mutate` with that id is refused `closed_operation` |
| `committed`, `refused` or `closed` with the same principal and hash | that row's stored result, unchanged |
| any row with a different principal or hash | `conflict` |

`conflict` is a response, never a stored outcome: a conflicting request leaves the first row untouched.

Lineage snapshots carry identity and origin evidence. Completion eligibility (a human root whose Plane state
is in the `completed` group, with the activity id and actor of that move) is a provider overlay that Pilot
composes onto the pinned snapshot (PX-59). Holocene reads the composed view, so a root's completion can be
`pending` while its lineage is `complete`.

`snapshot` with a number never substitutes head. `latest` returns head and sets `head_revision`. During a
projection rebuild or after an uncertain restore, `status` is `pending` or `unknown`, never a mixed cut.

## 4. Events

Bloodbank owns names, schemas and transport (BB-97, then BB-101..107). This is the Krebs request, written
against `bloodbank/docs/event-naming.md`. It needs one new domain, `ticket`, added to §6 and to
`ALLOWED_DOMAINS` in `services/agent-hooks/core/validate.py`, and six entity pairings added to §7 (and to
whatever validator enforces §7): `provenance`, `lineage`, `binding`, `start_decision`, `parent` and `state`,
each with domain `ticket`. BB-97 makes both changes. `ticket` is the domain the PRD addendum A3
already sketched. A3's `lineage.changed` becomes `lineage.updated`, because `changed` is not in the §8.1
action list.

| Fact | `type` | Subject | Schema file (NEW) | Producer | `ordering_key` |
| --- | --- | --- | --- | --- | --- |
| A human-root claim, origin or parent assertion was committed | `bloodbank.ticket.provenance.recorded` | `bloodbank.evt.ticket.provenance.recorded` | `schemas/bloodbank/ticket/provenance.recorded.json` | Krebs outbox | `ticket:<ticket_key>` |
| A lineage cut was committed | `bloodbank.ticket.lineage.updated` | `bloodbank.evt.ticket.lineage.updated` | `schemas/bloodbank/ticket/lineage.updated.json` | Krebs outbox | `workspace:<workspace_key>` |
| A session binding revision was recorded (initial, correction, inherited, late repair) | `bloodbank.ticket.binding.recorded` | `bloodbank.evt.ticket.binding.recorded` | `schemas/bloodbank/ticket/binding.recorded.json` | Krebs outbox | `binding:<binding_key>` |
| An agent-start decision was recorded | `bloodbank.ticket.start_decision.recorded` | `bloodbank.evt.ticket.start_decision.recorded` | `schemas/bloodbank/ticket/start_decision.recorded.json` | Krebs outbox | `ticket:<ticket_key>` |
| A native Plane parent or estimate edit was observed | `bloodbank.ticket.parent.observed` | `bloodbank.evt.ticket.parent.observed` | `schemas/bloodbank/ticket/parent.observed.json` | Bloodbank Plane intake (BB-101) | `ticket:<ticket_key>` |
| A native Plane state transition was observed | `bloodbank.ticket.state.observed` | `bloodbank.evt.ticket.state.observed` | `schemas/bloodbank/ticket/state.observed.json` | Bloodbank Plane intake (BB-101) | `ticket:<ticket_key>` |

The gateway's planned `bloodbank.session.ticket.bound` (PORTAL-3, FR-11) maps to
`bloodbank.ticket.binding.recorded`. `session` is not a §6 domain, so the old name cannot pass the validator.

Every Krebs-produced event carries the base envelope (`id` = `outbox.event_id`, `actor`, `ordering_key`,
`correlationid` = `operation_id`, `causationid`) and these `data` fields:

| Field | Type | Carried by | Notes |
| --- | --- | --- | --- |
| `data.contract` | string | all four | `krebs-i19-authority/3` |
| `data.operation_id` | string | all four | |
| `data.workspace_key` | string | all four | |
| `data.incarnation` | string | all four | |
| `data.revision` | integer | all four | workspace revision of the cut |
| `data.evidence` | object | all four | `{source, ref, observed_at, actor_member_uuid}` |
| `data.root_vector` | array | lineage, provenance | as in 2.2 |
| `data.history` | array | lineage | the cut's history rows |
| `data.ticket` | object | provenance, start | `{ticket_key, aliases[], origin, human_root}` |
| `data.binding` | object | binding | `{binding_key, harness, native_session_id, session_incarnation, binding_rev, predecessor_rev, ticket_key, source, from_turn, to_turn, parent_binding_key}` |
| `data.decision` | object | start | `{decision, reasons[], policy_rev, writer, provider_transition}` |

`bloodbank.ticket.parent.observed` carries `data.ticket_key`, `data.parent` with explicit presence
(`{"present": false}` = no assertion, `{"present": true, "value": null}` = parent removed,
`{"present": true, "value": "<ticket_key>"}` = parent set), `data.actor_member_uuid` from the Plane
activity record (not the webhook integration identity), `data.activity_id` and `data.provider_updated_at`.
`bloodbank.ticket.state.observed` carries `data.ticket_key`, `data.from_state`, `data.to_state` (name and
group), `data.actor_member_uuid` and `data.activity_id` from the same activity record. It is how Krebs sees a
native start it did not decide (section 6). Until BB-101 produces it, `krebs tick` reads the activity list of
every ticket that entered a started-group state since its last pass and treats any start without a matching
`start_decision` as `native_start` (operator member: exempt; anyone else: parked, section 6).

Delivery: `krebs authority publish` sends unpublished outbox rows through `bb emit --strict --ack` and marks
`published_at` on ack. Only the holder of `publisher_lease` publishes: a publisher takes or renews the lease
(60 s) inside `BEGIN IMMEDIATE`, and any other process that finds a live lease returns at once. The holder
looks for new rows in the transaction that lets go of the lease, so it also sends theirs. Within a
workspace rows go out in revision order, and the publisher stops at the first failed row, so revision 11 is
never sent before revision 10. A crash after Bloodbank acks but before `published_at` is written resends that
row once more, which consumers drop by `id`. `publish` runs at the end of every committing CLI call and at the
start of every `krebs tick` (already scheduled by Candybar), so it adds no new clock. Delivery is at least
once. Consumers deduplicate on `id`. A missing event never proves that a mutation did not commit; ask
`snapshot` or `operation`.

## 5. Native session binding

### 5.1 Identity

`binding_key = <harness>:<native_session_id>:<session_incarnation>`, scoped to a verified workspace.

| Part | Source | Owner |
| --- | --- | --- |
| `harness` | `claude`, `codex`, `hermes`, `opencode`, `pi` | ASM (BB-33) |
| `native_session_id` | the harness's own session id as its hooks report it (Claude Code hook `session_id`, Codex thread id, Hermes session id) | ASM (BB-33) |
| `session_incarnation` | `<pid>:<process start time>` of the process that owns the session, so a resumed or reused id gets a new incarnation | ASM (BB-33) |

Until BB-33 lands (ASM rows currently carry empty or duplicate session ids), a binding whose incarnation is
not certified is recorded with `session_incarnation = "uncertified"` and every read of it answers `unknown`.
It is still recorded, so the history is there when certification arrives.

### 5.2 Turn order

- `turn_seq` is a per-binding-key counter that starts at 1, advanced by the harness's prompt-submit hook
  (Claude Code `UserPromptSubmit`; the equivalent hook elsewhere) and carried on ASM's session events with
  the hook's `submitted_at`. ASM/BB-33 owns producing it; Krebs only consumes it.
- Inside one session, order is `turn_seq`. Wall-clock time never orders two turns of the same session.
- Joining a gateway request (on the VM) to a turn (on big-chungus) uses `submitted_at` of turn N and turn
  N+1 on NTP-synced clocks with a ±2 s guard band. A request inside a guard band is attributed `unknown`
  between the two bindings rather than guessed. PORTAL-3 and Candystore own that join.

### 5.3 Precedence and corrections

Bindings are append-only assertions. A row says "for turns `[from_turn, to_turn)` of this session, the ticket
is X, from this source". `binding_rev` records what was known when. Nothing is updated in place, so every
earlier answer stays reproducible.

**Resolving turn `t` as of `binding_rev r`** (default `r` = latest): take the rows with
`binding_rev <= r` whose interval contains `t`. Rank them by tier, then by `binding_rev`, highest first:

| Tier | Sources |
| --- | --- |
| 1 | `explicit`, `correction`, `late_repair` |
| 2 | `dispatch`, `claim` |
| 3 | `inherited` |
| 4 | `match` |

The top row wins. Two tier-1 rows with the same `binding_rev` cannot exist, because of the CAS below. No row
gives `unbound`. A row whose `session_incarnation` is `uncertified` gives `unknown`.

**Writing:** every `bind` names `predecessor_rev`, which must equal the key's current maximum `binding_rev`
inside the transaction, or the write is a `conflict`. This serialises concurrent corrections.

1. **Initial binding** (`from_turn = 1`, `to_turn = NULL`): verified explicit ticket intent (`--ticket`, a
   `px claim` by this session, an explicit ticket header from Krebs dispatch for this session) outranks a held
   dispatch or claim, which outranks matching context (pjangler project resolution, `pji-context-cases/2`).
   An independently verified interactive binding beats a stale launch header. Two independently evidenced,
   conflicting tier-1 intents for the same turn with no turn order between them: the second write records
   evidence with `ticket_key = NULL` and source `explicit`, and reads give `unknown` until a correction.
2. **Later mentions never rebind.** Saying another ticket's key in a prompt writes nothing.
3. **Correction:** an authorised `bind` with `source = 'correction'` writes `[T + 1, NULL)`, where `T` is the
   session's latest `turn_seq` when it commits. Turns up to `T` keep resolving as before. Two corrections
   with the same predecessor: the second gets `conflict`.
4. **Late first-turn repair:** when evidence for turn 1 arrives after turn 1 was resolved by matching, a
   `late_repair` row covers `[1, 2)` only, at a new `binding_rev`. Reading with the old `binding_rev` still
   gives the old answer, so old report revisions stay as they were.
5. **Children:** a verified parent-child native session edge (subagent spawn evidence from the harness)
   writes an `inherited` row on the child's key over the child's proven interval, including when the edge is
   found late. It is tier 3, so it never outranks an explicit binding on the child, and request-level explicit
   attribution (a ticket header) is used before any binding.
6. **Unbound context** (a session started outside any project) clears only a default board. Explicit and
   earlier bindings survive.
7. Binding and intake never start lifecycle work. Only `start` (section 6) does.

Independently proven attribution (a request that carries a Krebs dispatch ticket header, or a direct
dispatch record) is usable without any native-session join.

### 5.4 Wire terms (r4 clarification, 2027-01-02; the contract id stays `krebs-i19-authority/3`)

Decided for BB-33, BB-102, MONI-8 and CANDYS. It adds fields and says what a number means. No earlier rule changes.

**What a turn number certifies.** `turn_seq` counts the prompt submits the hook hub accepted for one binding
key, in the order it accepted them. The binding writer and the cost reader use the same number, so they agree
with each other. A submit whose hook never reached the hub has no number, and its requests are joined to the
turn before it. So one lost hook can move at most the requests of that one turn, and only when a binding changed
at exactly that turn. A turn submitted before the last counted one (a late replay) gets no number.

**Turn event.** `bloodbank.conversation.turn.started` carries `harness`, `native_session_id`,
`session_incarnation`, `turn_seq` and `submitted_at` in `data`. `bloodbank.conversation.turn.completed` carries the
same, for the turn it ends. `bloodbank.agent.session.started` and `.ended` carry the first three.
`session_incarnation` is `<pid>:<start time in clock ticks since boot>` of the agent process, read by the hook client
while that process is waiting for it. When it cannot be read it is `uncertified`, and `turn_seq` is absent.

**Request.** `bloodbank.llm.usage.recorded` carries two optional objects, copied from the gateway ledger row and
absent when the row does not have them:

| Field | Meaning |
| --- | --- |
| `data.ledger.incarnation` | `pg:<system identifier of the ledger's Postgres cluster>`. A rebuilt ledger is another ledger. |
| `data.ledger.logical_request_id` | the id the gateway mints once at the request door and keeps through its retries |
| `data.ledger.cost_scope` | `request` for a completed relay (ledger row type 2), whose figure is the whole request's; `attempt` for a failed one (type 5), keyed by its row |
| `data.ledger.usage_source` | `operator_correction`, `completed`, `provisional` or `heuristic`, when the row states it |
| `data.work.binding_key` | the session the request named; its incarnation is `uncertified` unless the caller stated it |
| `data.work.turn_seq`, `data.work.dispatch_ticket` | as the request stated them |

`request_id` is never a certificate: it can be made up from the row number. A row without
`data.ledger.logical_request_id` or `data.ledger.incarnation` is not a certified request.

**Joining a request that names a session but not its process.** The harness sends its session id with each
request and cannot send its own pid. So the reader looks up which process had that session: of all certified
turns of `(harness, native_session_id)`, the process of the last turn submitted before the request, with the
±2 s guard band. If the guard band holds turns of two processes, or two processes of one session submitted turns in
alternation, the process is not known and the request is `unknown`.

### 5.5 Session intake (r5 clarification, 2027-01-02; the contract id stays `krebs-i19-authority/3`)

Decided for BB-103, BB-104, BB-105 and PX's `px bind`. One set of verbs turns what the hook hub saw into
bindings. Krebs decides, reads Plane and writes; a caller states facts and never names a ticket key, a binding
revision or an operation id. The writer is the relay agent, and the evidence names the native session and turn.

**What it adds to 5.2 and 5.3**

1. **Turns.** The hub's counter is the order (5.4). A turn that never reached Krebs is a gap and does not stop
   the later ones; one that arrives late is kept in its place.
2. **First binding at turn N.** A session that has no ticket can get its first one at any turn N that Krebs has
   observed: the row covers `[N, NULL)`. Turns before N stay unattributed. A row is refused when a later own row
   already exists, so a slow answer for turn 3 never moves turn 4.
3. **A mention never rebinds.** Once a turn has a ticket, refs in later prompts write nothing. A new verified
   Krebs dispatch is not a mention: it binds from its own turn unless a tier 1 row holds.
4. **The same session in another process.** A resumed session has a new binding key. At its first turn without a row
   it takes over what the earlier process's next turn would have resolved to, so a correction made after its last turn
   counts. The source stays the same (a correction or repair is carried as `explicit`), with `evidence.carried_from`. It is not matched again. `inherited` rows are not carried: the
   edge is between sessions, so rule 5 gives them again.
5. **Children.** An edge says session C was started by session P. Each turn of C takes the ticket of P's last turn
   submitted before it, written as open-ended `inherited` rows `[t, NULL)`, a new one only where the ticket
   changes. When P is bound or corrected later, its children are worked out again, and theirs, so a late
   parent binding reaches children that already ran. C's own tier 1 and 2 rows always win. A missing edge, a parent
   turn nobody observed, or an unbound parent writes nothing.
6. **Correction** (`session-bind` on a session that has a ticket) starts at the turn after the last observed one.
   The current turn and the ones before it do not move.
7. **Which evidence, in order.** The ticket named in the prompt, when a person typed it and it names exactly one open
   ticket (pasted blocks, addresses, file paths and branch names name nothing; Plane's own ticket address does); then a dispatch or a launch Krebs finds in its own journal; then a verified parent; then Jev. Several
   named tickets, or none that is open, is not a choice. Jev's answer binds only from
   `binding/policy.json` `match_threshold`, which stays `null` until it is calibrated on real sessions: until then it is a
   suggestion, and it is kept with its confidence so the threshold can be measured.
8. **Attribution only.** Binding registers the ticket and its ancestors in the lineage (origin from Plane's
   activity, as `start` does). It never creates a ticket, never changes a state and is not a start. A ticket the
   start cutover covers must already be registered.
9. **Who may ask for a new ticket.** Only an operator's own untagged prompt that asks for a ticket, or says yes within
   three turns after the agent was told to ask. The directive names that prompt by its event id. Krebs settles it when the turn
   arrives, because the words are not kept; what it cannot tell is a no, and the agent asks. A Crank tag anywhere in the prompt is a no. Under a parent, only when the parent is covered by the cutover.

**Verbs.** All answer `{outcome: "ok" | "refused" | "unknown" | "bad_request", ...}`; `reasons` is `[{code, text}]`.
`session` below is `harness, native_session_id`.

| Verb | Request | Answer |
| --- | --- | --- |
| `session-intake` | `schema: "krebs.session-intake/1"`, session, `session_incarnation`, `turn_seq`, `submitted_at`, `event_id` (the turn's `conversation.turn.started`), `origin_kind`, `prompt` (text or null), `board` (below, or null), `parent` `{harness, native_session_id, source}` or null, `dispatch` `{platform, sender_id, profile}` or null, `command_id` or null, `lookup?: true` | `action`: `bound`, `carried`, `inherited`, `unchanged`, `ask` or `none`; `ticket` `{ref, title, ticket_key}` or null, `source`, `binding_rev`, `from_turn`, `why`, `suggestion` `{ref, title, confidence, relation}` or null, `line` (one line for the agent, or null), `replayed`. With `lookup` nothing is done: `found` and, if so, the first answer |
| `session-edge` | `schema: "krebs.session-edge/1"`, `child` session, `parent` session, `observed_at`, `source`, `ref` | `action`: `recorded`, `known` or `conflict` (a child has one parent, the first) |
| `session-bind` | `schema: "krebs.session-bind/1"`, session, `request_id` (UUID), and `ref` + `workspace_slug`, or `skip: true`; `directive_event_id?` | `action`: `bound`, `corrected`, `unchanged` or `skipped`; `ticket`, `from_turn`, `binding_rev`, `line` |
| `session-directive` | `schema: "krebs.session-directive/1"`, session, `parent_ref?`, `workspace_slug?` | `ok` with `event_id`, `turn_seq`, `submitted_at`; or `refused` with reasons |
| `session-show` | `schema: "krebs.session-show/1"`, session | `known`, `binding_key`, `turn_seq`, `status`, `ticket`, `source`, `from_turn`, `next` `{from_turn, ticket}` when the next prompt resolves differently, `last` (the last intake's `action`, `why`, `suggestion`) |

`board` is what the project's owner answers: `{state, project_id, board_uuid, workspace_slug, identifier, detail}` with
`state` one of `ok`, `no_project`, `no_board`, `trello`, `other_workspace`, `stale`, `conflict`, `unavailable`. Only `ok`
gives a default board. Any other state is said in the one question a session gets and stops nothing: a named ticket, a dispatch and an
earlier binding need no default board.

**Replay.** The operation is the turn: the same `event_id` (or `request_id`) commits once, and asking again returns the
first answer. So a caller that lost the answer sends the same request again.

## 6. Start authority

`krebs authority start` is the single agent-start decision. NEW, built by **33GOD-208**; Pilot wires every
Pilot start writer through it (PX-58).

Inputs, read fresh from Plane by the caller immediately before the call and passed as `provider_read`. The
ancestors are the ticket's chain at the authority's head; the caller gets it from `snapshot` and reads each
one from Plane:

```json
{"lineage_revision": 41,
 "issue": {"ticket_key": "…", "updated_at": "…", "state": "Todo", "estimate_point": 3,
           "labels": ["lifecycle:triaged"], "assignees": ["<member_uuid>"]},
 "children": [{"ticket_key": "…", "state_group": "started"}],
 "ancestors": [{"ticket_key": "…", "updated_at": "…", "labels": [], "assignees": []}],
 "read_at": "…"}
```

Rules, evaluated inside one `BEGIN IMMEDIATE`:

| Check | Refusal reason |
| --- | --- |
| `lineage_revision` is not head, or `ancestors` does not list exactly the ticket's ancestors at head | decision `unknown`, reason `stale_lineage` (the caller re-reads and asks again) |
| Leaf ticket with estimate unset or not in `{1, 2, 3, 5, 8, 13, 21}` | `estimate_missing` |
| The provider child set differs from the authority's child set at head | `children_mismatch` (the caller reconciles, then asks again) |
| The ticket or any ancestor carries a human hold (`lifecycle:human`, `lifecycle:needs-input`, `lifecycle:blocked`) or is assigned to the operator | `held` |
| `actor` unknown or not a registered agent | `actor_unknown` |
| An earlier decision for this ticket has `provider_outcome` `in_flight` or `unknown` | `start_in_flight` |
| Authority unreachable, stale incarnation or uncertified actor | decision `unknown` |

A verified operator move (operator member UUID in the Plane activity record) is not an agent start: it is
exempt from the estimate rule and never needs a decision. An unknown actor is never treated as the operator.

Provider outcome of a `permitted` decision:

1. The decision commits with `provider_outcome = 'in_flight'`.
2. Pilot sends the state PATCH, reads the issue back and its activity list, and calls `start-receipt`:
   - the activity shows this PATCH by this principal and no other writer between `issue.updated_at` and the
     PATCH: `confirmed`;
   - Plane refused the PATCH: `not_applied`;
   - anything else (timeout, another writer interleaved, the activity cannot be read): `unknown`.
3. `confirmed` and `not_applied` are terminal and clear the in-flight guard. `unknown` keeps the guard and
   Krebs parks the ticket in `lifecycle:needs-input`. Nothing is reversed.
4. `start-reconcile` re-reads the issue and activity for the same `operation_id` and may move `in_flight` or
   `unknown` to `confirmed` or `not_applied` when the activity now proves it. `krebs tick` calls it for any
   decision `in_flight` for more than 15 minutes with no receipt. An operator move of the ticket also ends the
   guard: it is recorded as the operator's decision.

This is read-decide-write-verify. It is not a fence, because Plane has no conditional write. Section 7
lists what that leaves uncovered.

As built (33GOD-208, `krebs/start/`, 2027-01-02; no change to the contract id):

- `estimate_missing` refuses a leaf created at or after `cutover` in `krebs/start/policy.json`. For any other
  leaf it is an advisory in the permitted decision. `provider_read.issue` therefore also carries `created_at`.
- `actor` is the agent being started. The principal is that agent, or the relay agent `33god-pm`.
- `provider_receipt` is `{writer_member_uuid, patch: applied|refused|unknown, to_state_id, issue: {state},
  activities: [rows]}`. `provider_read.last_activity_at`, the newest row read before asking, tells an old edit
  from a new one.
- An `unknown` decision stores nothing, so its operation id can be used again.
- `unknown` also ends, as `confirmed` or `not_applied`, once the ticket has left the started state.
- `native_start` is recorded always. It is parked only for a ticket created at or after `cutover`.
- `start` takes an optional `expected: {to_state_id, writer_member_uuid, labels[], assignees[]}`: what the PATCH
  writes, and with whose key. A reconcile judges the start by it, so a claim's label and assignee rows belong to
  the claim. It is kept with the decision's inputs and is not in the published event.

A writer outside the tick uses two verbs over the same gate (PX-58, `krebs/start/external.mjs`), so nothing but
Krebs reads Plane for a decision:

- `start-begin` `{schema: "krebs.start-begin/1", workspace_slug, board_uuid, issue_uuid, identifier, to_state_uuid,
  writer_member_uuid, client, writer, request_id, also_writes?, base?}` answers `{proceed, decision: permitted|
  refused|undecided|not_asked, reasons: [{code, text}], undecided, cutover_in_force, updated_at, started}`. The
  caller writes only when `proceed`, and only while the ticket's `updated_at` is still the one decided on. The same
  request gets the same answer until its start is settled, then `request_finished`. A `request_id` sent with another
  ticket, lane, writer or `also_writes` is another request.
- `start-settle` `{schema: "krebs.start-settle/1", started, patch: applied|refused|unknown, writer_member_uuid?}`
  answers `{provider_outcome, why}`. `in_flight` is settled by the board's next sweep, or by the next
  `start-begin` of that ticket.
- The actor is the agent the authority certified `writer_member_uuid` to be (`agent_identities`). A caller never
  names one. The operator's member with no agent client is the operator: `not_asked`, and free to go. Any other
  member has no registered agent: `not_asked` with `no_registered_agent`, which goes through until the cutover
  covers the ticket and is held from then on.
- `undecided` proceeds before the cutover and holds after it, as in the tick.

Writer coverage (inventory in [start-writers.md](start-writers.md)):

| Writer | Path | Status under r3 |
| --- | --- | --- |
| Krebs tick and watch dispatch | `krebs/tick/select.mjs`, `run.mjs` | calls `start` (33GOD-208) |
| Pilot claim, move, create, override, lifecycle callers, landing sweep | Pilot `PlaneBoard.edit` / `move` and the creates (PX-58) | call `start-begin` and `start-settle` |
| An attended agent session (Claude Code, Codex, ...) through Pilot | the operator's or a shared agent key | `not_asked`: it has no registered identity. It needs one before a cutover is set |
| Operator in the Plane UI | native | exempt (operator move) |
| Plane automation, imports, bulk edits, other API keys | native | detected only, through `ticket.state.observed` / `ticket.parent.observed` (or the tick's activity read until BB-101 lands) and parked; held under PX-30/PX-36 |

## 7. Unsupported, with owners

These are stated as unsupported so that nobody builds as if they work.

| Capability | Why | Owner |
| --- | --- | --- |
| Preventing a native Plane writer from starting or reparenting a ticket between the read and the PATCH | Plane has no conditional write. r3 detects the interleave and parks the ticket. | Infrastructure/Plane under PX-30 and PX-36 (holds stay) |
| Discovering every external Plane writer (automations, imports, other keys) | not enumerated yet | Infrastructure/Plane, PX-30 and PX-36 |
| A turn number for a prompt whose hook never reached the hook hub | the hook is fail-open; §5.4 says what that costs | Bloodbank/ASM |
| More than one authority host, or failover | single host by design | Krebs; a change needs an r4 |
| Gateway per-attempt to logical-request mapping when the retry id is lost | gateway ledger may not carry it | gateway, PORTAL-5 and PORTAL-6 |
| As-of spend composition and frozen snapshots | Candystore's projection | Candystore, CANDYS-95..99 |
| Value grade writer and display formula | not in this contract | Grolf (33GOD-209) and Holocene |

## 8. What each owner asked for, and where it is answered

| Owner | Asked for | Answer | They build |
| --- | --- | --- | --- |
| Pilot PX-54 | 1. Actual source and callable mutate/lookup/snapshot/start/bind routes | §1, §3 (CLI + Node library) | PX-56 adapter on the library |
| | 2. Serial revisions, same-root once, complete old/new cut before success, provider separate | §2.2, §2.3 | PX-59 composition reads `snapshot` |
| | 3. Payload-bound operation id, lost-response lookup, exact-attempt closure, deleted targets | §3 replay rules, `operation`, `close`; tombstones §2.1 | Pilot journals `operation_id` before every send |
| | 4. Authenticated editor and old/new parent, absent/null/value, correction preserving later edits | §4 `ticket.parent.observed`; §2.3 no compensation | PX-57 activity-record mapping |
| | 5. One fresh estimate/children/hold/transition decision for every start writer, operator exemption | §6 | PX-58 wires every start writer |
| | 6. Session incarnation, turn and child order, predecessor, late repair, next-turn correction | §5 | none (consumes) |
| Bloodbank BB-97 | 1. Authority transaction plus authenticated operation lookup with stable replay | §1, §3 | none |
| | 2. Complete old/new root versions and a read-visible cut barrier, provider separate | §2.2, `snapshot` | none |
| | 3. Native session incarnation and prompt order, late children, child overrides | §5.1, §5.2, §5.3 items 4-5 | BB-33 `turn_seq` and incarnation |
| | 4. Authenticated editor and parent evidence, real provider/start capability | §4 `actor_member_uuid` from the activity record; §6, §7 | BB-101 Plane intake producing `ticket.parent.observed` |
| | 5. Canonical schema paths, routes and vectors | §4 table, §9 | BB-97 allocates the `ticket` domain, its six entity pairings and six schemas, then BB-101..107 |
| Candystore CANDYS-94 | 1. Durable authority source, callable authorised pinned snapshot, serial revision, complete same-root/two-root cut manifest | §1, §3 `snapshot`, §2.2 `root_vector` | Candystore pins `(incarnation, revision)` with each usage and attribution revision |
| | 2. Durable history with every affected root read-visible, separate outcomes, same-operation crash recovery | §2.2, §2.3, §3 replay rules | none |
| | 3. Session incarnation, request-to-turn order, verified child edges, interval revisions, late repair, next-turn correction | §5, `binding` with `as_of_binding_rev` | Candystore attributes from `ticket.binding.recorded` |
| Gateway PORTAL-3 | Six accepted terms | kept as written: logical request id separate from delivery id; operator > completed totals > provisional > heuristic; retained as-of inputs; binding beats a stale header (§5.3.1); join on `(harness, native session id)` with next-turn correction (§5.3.3); effort-only sweep per A6 | gateway ledger emits `binding_key` and `turn_seq` when known |
| | Counterproposal A: per-attempt retry rows map to one logical request | **accepted**: the gateway owns that mapping; lost mappings are `unknown` and never summed twice (§7) | PORTAL-5, PORTAL-6 |
| | Counterproposal B: Candystore `/spend/strategy` splits effort credit from value | **accepted**: Candystore owns it; this contract supplies no value figures | Candystore |
| | Canonical carrier | `bloodbank.ticket.binding.recorded` replaces `bloodbank.session.ticket.bound` (§4) | PORTAL-7 consumes the new type |
| Pjangler PJAN-256 | Krebs as the sole durable binding and start authority | §5, §6 | none |
| | Lookup by harness/native session with qualified ticket, source, evidence, version | `binding` verb | pj calls `krebs authority binding --json` |
| | Native prompt and turn order with submission time | §5.2 (`turn_seq`, `submitted_at`) | none |
| | Explicit > held dispatch/claim > matching; later mentions never rebind | §5.3 items 1-2 | `pji-context-cases/2` supplies the matching tier's reasons |
| | Authorised next-turn correction with retained intervals; idempotent intake; uncertain-result recovery | §5.3 item 3, §3 replay rules | intake mints `operation_id` per intake |
| Holocene HOLOC-132 | Verified workspace, issue and project identity; root and completion eligibility with evidence | §2.1; `snapshot` returns `workspace_key`, `project_uuid`, `origin`, `origin_evidence`, `human_root`; completion is Pilot's overlay on the pinned snapshot (§3, PX-59) | none |
| | Opaque incarnation and revision; coherent retained cut covering both roots and history | §2.2, §3 `snapshot` | none |
| | Pinned versus latest, pending and unknown, separate provider outcomes | §3 `snapshot` statuses, §2.3 | Holocene renders the three statuses |
| | Certified native turn intervals | §5 | none |
| | Grolf names the concrete authenticated read source and test revision | `krebs authority snapshot --json` and `binding --json`; vectors `krebs-i19-authority/3-vectors/1` | Holocene reads through Candystore/Pilot projections, never a new command producer |
| ASM BB-33 | (provider of identity, not a requester) | §5.1, §5.2 name exactly what Krebs consumes | BB-33: certified `session_id`, incarnation and `turn_seq` |

## 9. Vectors `krebs-i19-authority/3-vectors/1`

Required cases. 33GOD-203/204/207/208 turn them into `krebs/test/authority/*.test.mjs`, run against a
throwaway SQLite file and a throwaway `redis-server` on a random port, never production Redis. Peers reuse the
case ids in their own tests.

| Id | Given | When | Then |
| --- | --- | --- | --- |
| V01 | Root R rev 3 with children A, B | reparent B under A | one cut, R rev 4, workspace rev +1, one history row |
| V02 | Roots R1 rev 2, R2 rev 5; C under R1 | move C under R2 | one cut; `root_vector` holds R1 2→3 and R2 5→6; `snapshot` at that revision shows C under R2 and both roots |
| V03 | A under B | reparent B under A | `refused`, reason `cycle`; operation row stored; replay gives the same refusal |
| V04 | Two writers both read workspace rev 9 | both `mutate` with `expected_revision: 9` | one commits at 10, the other is refused `stale_revision` |
| V05 | Process killed after `BEGIN IMMEDIATE`, before `COMMIT` | `operation` for that id | `unknown`; no cut, no history, no outbox row |
| V06 | `mutate` committed; response lost | same request again | stored result returned unchanged; revision not advanced; no new outbox row |
| V07 | Same `operation_id`, different payload | `mutate` | `conflict` |
| V08 | No operation row for id X | `close` X, then `mutate` X | `closed`, then `refused` `closed_operation` |
| V09 | Outbox row sent twice (ack lost) | consumer reads both | same `id`; consumer keeps one |
| V10 | Projection rebuilding, head 20, projected 14 | `snapshot` `latest` | served from SQLite, or `pending`; never a mixed cut |
| V11 | Report pinned at rev 12; reparent at rev 13 | `snapshot` at 12 | returns rev 12 membership unchanged |
| V12 | Plane PATCH times out | Pilot reads back, activity shows another member's edit | provider outcome `unknown`; no retry under a new id; no reversal |
| V13 | `parent.observed` with `present: false`, then `value: null`, then a value | Krebs reconciles | no change; parent removed; parent set; each needs `actor_member_uuid` |
| V14 | Session turn 1 matched by context; explicit claim arrives at turn 1 | `bind` explicit | explicit wins for turn 1 |
| V15 | Bound to T1 since turn 1; correction to T2 committed during turn 4 | `binding` at turns 4 and 5 | turn 4 is T1, turn 5 is T2; revision 1 is still readable |
| V16 | Two corrections, same predecessor | both `bind` | first commits, second `conflict` |
| V17 | Turn 1 attributed by matching; dispatch evidence for turn 1 arrives at turn 6 | `bind` `late_repair` | turn 1 re-attributed in a new revision; turns 2-6 unchanged; the old report revision is still readable |
| V18 | Child session found late; child has an explicit binding for turns 3+ | inherit from parent | child turns 1-2 inherited; 3+ keep their explicit binding |
| V19 | Leaf with no estimate | `start` | `refused` `estimate_missing` |
| V20 | Provider shows a child the authority lacks | `start` | `refused` `children_mismatch` |
| V21 | `permitted`; another writer edits before the PATCH | `start-receipt`: the activity shows the other writer | `provider_outcome` `unknown`; ticket parked `lifecycle:needs-input`; nothing reversed |
| V22 | Operator drags the ticket to In Progress in the Plane UI | Krebs observes | no decision required; no estimate refusal |
| V23 | Gateway request inside the ±2 s band between turns 4 and 5 that have different bindings | Candystore attributes | `unknown` between the two, not summed into either |
| V24 | Request carries a Krebs dispatch ticket header; no session join | Candystore attributes | attributed to the header's ticket |
| V25 | Retry attempts with no logical-request mapping | Candystore sums | attempts `unknown`, counted once at most |
| V26 | C under R1 with grandchildren D, E | move C under R2 | edges of C, D and E all close and reopen under R2 at one revision; one `reparent` and two `root_move` rows; the previous revision still shows D and E under R1 |
| V27 | Restore from a backup | `init` after restore | new incarnation; old revisions readable under the old incarnation; pinned readers of the old one see history, not head |
| V28 | `close` and `mutate` for the same id race | both orders | exactly one wins; the other returns the winner's stored result, or `refused` `closed_operation` |
| V29 | `close` by a different principal for a committed id | `close` | `conflict`; the committed row is untouched |
| V30 | Two publishers start together; revision 10's send fails | both run `publish` | one holds the lease; revision 11 is not sent before 10 |
| V31 | Parent ticket carries `lifecycle:needs-input`; leaf is clean | `start` on the leaf | `refused` `held` |
| V32 | `provider_read.ancestors` omits one ancestor at head | `start` | `unknown` `stale_lineage` |
| V33 | `permitted`, then PATCH timeout | `start-receipt` `unknown`, then `start-reconcile` after the activity shows the PATCH | `unknown` then `confirmed`; a second `start` in between is refused `start_in_flight` |
| V34 | Correction at rev 2 to T2 from turn 5 | `binding` at turn 6 with `as_of_binding_rev: 1` | T1 (what was known then); with the default, T2 |
| V35 | Plane automation moves a ticket to In Progress | Krebs observes `ticket.state.observed` (or the tick's activity read) | no matching decision: `native_start`; parked `lifecycle:needs-input`; nothing reversed |

## 10. Unblock map

33GOD-195 closes with this commit. Each blocked ticket then follows its own remaining links:

| Ticket | Now |
| --- | --- |
| 33GOD-203 authority store and cuts | **Todo now.** Builds §1, §2, §3 lineage verbs, outbox, V01-V13. |
| 33GOD-206 Fibonacci triage sizing | **Todo now.** 33GOD-196 is Done; uses the §6 estimate scale. |
| 33GOD-209 Grolf value reports | waits for 203 (new link: it needs real `snapshot` data); 33GOD-201 is Done |
| 33GOD-210 Waybill replay | waits for 203 (new link: it replays pinned cuts by `(incarnation, revision)`); 33GOD-202 is Done |
| 33GOD-204 Redis projection | waits for 203 (link stays) |
| 33GOD-205 native parent reconcile | waits for 204 (link stays) |
| 33GOD-207 session bindings | waits for 203 (link stays) |
| 33GOD-208 start decision | waits for 206 (link stays) |
| PJAN-256 | unblocked; Pjangler maps `pji-context-cases/2` onto §5.3 and closes its contract ticket |
| BB-97 | unblocked; allocates the `ticket` domain, its entity pairings and the six §4 schemas, then releases BB-101..107 |
| PX-54 | unblocked; Pilot builds PX-56..59 against §3 and §6. PX-30 and PX-36 stay held. |
| CANDYS-94 | unblocked; Candystore pins cuts and consumes `ticket.binding.recorded` |
| HOLOC-132 | unblocked; Holocene renders `complete`, `pending` and `unknown` from §3 |
| PORTAL-3 | unblocked; PORTAL-5/6/7 build against §4, §5.2 and the accepted counterproposals |
