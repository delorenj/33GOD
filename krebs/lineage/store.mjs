// The lineage authority store: one SQLite file on one host (contract
// krebs-i19-authority/3, section 1). Opening, schema, host pin, incarnations,
// backup and restore live here; the verbs are in mutate.mjs, read.mjs and
// publish.mjs.

import { DatabaseSync, backup as sqliteBackup } from "node:sqlite";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir } from "node:os";
import { randomUUID } from "node:crypto";

export const SCHEMA_VERSION = 1;

export const DDL = `
CREATE TABLE IF NOT EXISTS authority_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS workspace_head (
  workspace_key TEXT PRIMARY KEY,
  revision      INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS ticket (
  ticket_key      TEXT PRIMARY KEY,
  workspace_key   TEXT NOT NULL REFERENCES workspace_head,
  project_uuid    TEXT NOT NULL,
  origin          TEXT NOT NULL CHECK (origin IN ('human','agent','crank','unknown')),
  origin_evidence TEXT NOT NULL,
  human_root      INTEGER NOT NULL DEFAULT 0,
  created_rev     INTEGER NOT NULL,
  tombstoned_rev  INTEGER
);
CREATE TABLE IF NOT EXISTS ticket_alias (
  workspace_key TEXT NOT NULL,              -- added: aliases and their intervals live on one workspace's revision clock
  alias TEXT NOT NULL, ticket_key TEXT NOT NULL REFERENCES ticket,
  valid_from_rev INTEGER NOT NULL, valid_to_rev INTEGER,
  PRIMARY KEY (workspace_key, alias, valid_from_rev)
);
CREATE INDEX IF NOT EXISTS ticket_alias_ticket ON ticket_alias (ticket_key);
CREATE TABLE IF NOT EXISTS edge (
  ticket_key TEXT NOT NULL REFERENCES ticket,
  parent_key TEXT REFERENCES ticket,
  root_key   TEXT NOT NULL REFERENCES ticket,
  valid_from_rev INTEGER NOT NULL, valid_to_rev INTEGER,
  PRIMARY KEY (ticket_key, valid_from_rev)
);
CREATE INDEX IF NOT EXISTS edge_current_parent ON edge (parent_key) WHERE valid_to_rev IS NULL;
CREATE INDEX IF NOT EXISTS edge_root ON edge (root_key);
CREATE TABLE IF NOT EXISTS root_version (
  root_key TEXT NOT NULL REFERENCES ticket,
  root_rev INTEGER NOT NULL,
  workspace_rev INTEGER NOT NULL,
  PRIMARY KEY (root_key, root_rev)
);
CREATE TABLE IF NOT EXISTS cut (
  workspace_key TEXT NOT NULL, revision INTEGER NOT NULL,
  incarnation TEXT NOT NULL, operation_id TEXT NOT NULL,
  committed_at TEXT NOT NULL,
  root_vector TEXT NOT NULL,
  PRIMARY KEY (workspace_key, revision)
);
CREATE TABLE IF NOT EXISTS history (
  workspace_key TEXT NOT NULL, revision INTEGER NOT NULL, seq INTEGER NOT NULL,
  ticket_key TEXT NOT NULL,
  change TEXT NOT NULL CHECK (change IN ('create','reparent','root_move','root_claim','root_release','tombstone','alias')),
  old_parent TEXT, new_parent TEXT, old_root TEXT, new_root TEXT,
  actor TEXT NOT NULL, evidence TEXT NOT NULL,
  human_root_after INTEGER,  -- 203 addition: human_root after this row, when it set it (pinned snapshots)
  PRIMARY KEY (workspace_key, revision, seq)
);
CREATE INDEX IF NOT EXISTS history_ticket ON history (ticket_key, revision);
CREATE TABLE IF NOT EXISTS operation (
  operation_id TEXT PRIMARY KEY,
  principal TEXT NOT NULL, kind TEXT NOT NULL,
  payload_sha256 TEXT NOT NULL,
  target_keys TEXT NOT NULL,
  incarnation TEXT NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('committed','refused','closed')),
  revision INTEGER,
  result TEXT NOT NULL,
  recorded_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS outbox (
  event_id TEXT PRIMARY KEY,
  type TEXT NOT NULL, subject TEXT NOT NULL, ordering_key TEXT NOT NULL,
  payload TEXT NOT NULL, workspace_key TEXT NOT NULL, revision INTEGER NOT NULL,
  published_at TEXT
);
CREATE INDEX IF NOT EXISTS outbox_pending ON outbox (workspace_key, revision) WHERE published_at IS NULL;
CREATE TABLE IF NOT EXISTS publisher_lease (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  holder TEXT NOT NULL, expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS binding (
  binding_key TEXT NOT NULL,
  binding_rev INTEGER NOT NULL,
  workspace_key TEXT NOT NULL,
  ticket_key TEXT,
  source TEXT NOT NULL CHECK (source IN ('explicit','dispatch','claim','match','correction','inherited','late_repair')),
  predecessor_rev INTEGER,
  from_turn INTEGER NOT NULL,
  to_turn INTEGER,
  parent_binding_key TEXT,
  evidence TEXT NOT NULL, operation_id TEXT NOT NULL,
  PRIMARY KEY (binding_key, binding_rev)
);
CREATE TABLE IF NOT EXISTS start_decision (
  operation_id TEXT PRIMARY KEY,
  ticket_key TEXT NOT NULL, actor TEXT NOT NULL,
  decision TEXT NOT NULL CHECK (decision IN ('permitted','refused','unknown')),
  reasons TEXT NOT NULL,
  inputs TEXT NOT NULL,
  policy_rev TEXT NOT NULL, writer TEXT NOT NULL,
  provider_transition TEXT NOT NULL,
  provider_outcome TEXT NOT NULL DEFAULT 'none'
    CHECK (provider_outcome IN ('none','in_flight','confirmed','not_applied','unknown')),
  provider_receipt TEXT
);
`;

export class AuthorityUnavailable extends Error {
  constructor(reason, detail) {
    super(detail ?? reason);
    this.reason = reason;
  }
}

export function stateDir(env = process.env) {
  if (env.KREBS_STATE_DIR) return env.KREBS_STATE_DIR;
  return join(env.XDG_STATE_HOME || join(homedir(), ".local", "state"), "krebs");
}

export const defaultDbPath = (env = process.env) => join(stateDir(env), "authority.sqlite3");

export function readHostId(env = process.env) {
  const file = env.KREBS_AUTHORITY_MACHINE_ID_FILE || "/etc/machine-id";
  try {
    const id = readFileSync(file, "utf8").trim();
    if (id) return id;
  } catch {
    // fall through
  }
  throw new AuthorityUnavailable("host_unidentified", `cannot read machine id from ${file}`);
}

/** Open an existing store (or create one when `create`). Applies the section 1 pragmas. */
export function openDb(path, { create = false } = {}) {
  if (!create && !existsSync(path)) throw new AuthorityUnavailable("store_missing", `no authority store at ${path}; run krebs authority init`);
  if (create) mkdirSync(dirname(path), { recursive: true });
  let db;
  try {
    db = new DatabaseSync(path);
    db.exec("PRAGMA busy_timeout=5000");
    db.exec("PRAGMA journal_mode=WAL");
    db.exec("PRAGMA synchronous=FULL");
    db.exec("PRAGMA foreign_keys=ON");
  } catch (err) {
    try {
      db?.close();
    } catch {
      // closing
    }
    throw new AuthorityUnavailable("store_unreachable", String(err?.message ?? err));
  }
  return db;
}

export function getMeta(db, key) {
  try {
    return db.prepare("SELECT value FROM authority_meta WHERE key = ?").get(key)?.value ?? null;
  } catch {
    return null;
  }
}

export function setMeta(db, key, value) {
  db.prepare("INSERT INTO authority_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key, String(value));
}

export function incarnations(db) {
  try {
    return JSON.parse(getMeta(db, "incarnations") ?? "[]");
  } catch {
    return [];
  }
}

export function headsMap(db) {
  const out = {};
  for (const r of db.prepare("SELECT workspace_key, revision FROM workspace_head").all()) out[r.workspace_key] = r.revision;
  return out;
}

/**
 * The guard every verb runs first: the store belongs to this host, carries a
 * schema we know, and is not a restored copy waiting for `init`. Returns the
 * current incarnation.
 */
export function checkStore(db, hostId) {
  const host = getMeta(db, "host_id");
  const incarnation = getMeta(db, "incarnation");
  if (!host || !incarnation) throw new AuthorityUnavailable("store_uninitialised", "authority store has no incarnation; run krebs authority init");
  if (host !== hostId) throw new AuthorityUnavailable("wrong_host", "authority store belongs to another host");
  const version = Number(getMeta(db, "schema_version"));
  if (version !== SCHEMA_VERSION) throw new AuthorityUnavailable("schema_mismatch", `store schema ${version}, code ${SCHEMA_VERSION}`);
  if (getMeta(db, "restore_pending") === "1") throw new AuthorityUnavailable("restore_pending", "restored store: run krebs authority init to mint a new incarnation");
  return incarnation;
}

function mintIncarnation(db, nowIso) {
  const incarnation = randomUUID();
  const list = incarnations(db);
  const previous = getMeta(db, "incarnation");
  const heads = headsMap(db);
  for (const entry of list) {
    if (entry.incarnation === previous && !entry.superseded_at) {
      entry.superseded_at = nowIso;
      entry.end = heads;
    }
  }
  list.push({ incarnation, minted_at: nowIso, base: heads });
  setMeta(db, "incarnations", JSON.stringify(list));
  setMeta(db, "incarnation", incarnation);
  return { incarnation, previous };
}

/**
 * init: create the store (first run), mint a new incarnation for a restored
 * copy, register a workspace (revision 0) and optionally set the operator
 * member UUIDs. Idempotent otherwise.
 */
export function initStore(path, { hostId, workspaceKey, operatorMemberUuids, agentIdentities, nowIso }) {
  const fresh = !existsSync(path);
  const db = openDb(path, { create: true });
  try {
    db.exec("BEGIN IMMEDIATE");
    try {
      db.exec(DDL);
      let restored = false;
      let previousIncarnation = null;
      if (fresh || !getMeta(db, "incarnation")) {
        setMeta(db, "host_id", hostId);
        setMeta(db, "schema_version", SCHEMA_VERSION);
        setMeta(db, "created_at", nowIso);
        mintIncarnation(db, nowIso);
      } else {
        if (getMeta(db, "host_id") !== hostId) throw new AuthorityUnavailable("wrong_host", "authority store belongs to another host");
        if (getMeta(db, "restore_pending") === "1") {
          ({ previous: previousIncarnation } = mintIncarnation(db, nowIso));
          db.prepare("DELETE FROM authority_meta WHERE key = 'restore_pending'").run();
          db.prepare("DELETE FROM publisher_lease").run();
          setMeta(db, "restored_at", nowIso);
          restored = true;
        }
      }
      if (Array.isArray(operatorMemberUuids)) setMeta(db, "operator_member_uuids", JSON.stringify([...new Set(operatorMemberUuids)]));
      if (agentIdentities) {
        let current = {};
        try {
          current = JSON.parse(getMeta(db, "agent_identities") ?? "{}") ?? {};
        } catch {
          current = {};
        }
        setMeta(db, "agent_identities", JSON.stringify({ ...current, ...agentIdentities }));
      }
      if (workspaceKey) db.prepare("INSERT INTO workspace_head (workspace_key, revision) VALUES (?, 0) ON CONFLICT(workspace_key) DO NOTHING").run(workspaceKey);
      const incarnation = getMeta(db, "incarnation");
      const revision = workspaceKey ? db.prepare("SELECT revision FROM workspace_head WHERE workspace_key = ?").get(workspaceKey).revision : null;
      db.exec("COMMIT");
      const out = { outcome: "ok", incarnation, workspace_key: workspaceKey ?? null, revision, heads: headsMap(db) };
      if (restored) Object.assign(out, { restored: true, previous_incarnation: previousIncarnation });
      return out;
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
  } finally {
    db.close();
  }
}

/**
 * backup: SQLite's online backup API into `dest` (never a raw file copy). The
 * copy is marked restore_pending, so a store restored from it answers
 * `unknown` until `init` mints a new incarnation.
 */
export async function backupStore(path, dest, { hostId }) {
  const db = openDb(path);
  try {
    checkStore(db, hostId);
    mkdirSync(dirname(dest), { recursive: true });
    const tmp = `${dest}.partial-${process.pid}`;
    rmSync(tmp, { force: true });
    await sqliteBackup(db, tmp);
    const copy = new DatabaseSync(tmp);
    try {
      copy.exec("PRAGMA journal_mode=DELETE");
      setMeta(copy, "restore_pending", "1");
      setMeta(copy, "backup_of", getMeta(db, "incarnation"));
    } finally {
      copy.close();
    }
    renameSync(tmp, dest);
    return { outcome: "ok", backup: dest, incarnation: getMeta(db, "incarnation") };
  } finally {
    db.close();
  }
}

/**
 * restore: copy a backup into place through the backup API and mint a new
 * incarnation (the same thing `init` does to a store marked restore_pending).
 * A live store is never unlinked or renamed over: the copy (already marked
 * restore_pending) is backed up INTO the live database, under SQLite's own
 * locking, so connections that are already open see the restored, pending
 * store on their next transaction instead of writing to an orphaned file.
 */
export async function restoreStore(path, from, { hostId, nowIso }) {
  if (!existsSync(from)) throw new AuthorityUnavailable("backup_missing", `no backup at ${from}`);
  const src = new DatabaseSync(from, { readOnly: true });
  const staged = `${path}.restore-${process.pid}`;
  try {
    if (getMeta(src, "host_id") !== hostId) throw new AuthorityUnavailable("wrong_host", "backup belongs to another host");
    mkdirSync(dirname(path), { recursive: true });
    rmSync(staged, { force: true });
    await sqliteBackup(src, staged);
    const copy = new DatabaseSync(staged);
    try {
      copy.exec("PRAGMA journal_mode=DELETE");
      setMeta(copy, "restore_pending", "1");
    } finally {
      copy.close();
    }
  } finally {
    src.close();
  }
  if (!existsSync(path)) {
    renameSync(staged, path);
  } else {
    const stagedDb = new DatabaseSync(staged, { readOnly: true });
    try {
      for (let attempt = 0; ; attempt++) {
        try {
          await sqliteBackup(stagedDb, path);
          break;
        } catch (err) {
          if (attempt >= 50 || !/busy|locked/i.test(String(err?.message))) throw err;
          await new Promise((r) => setTimeout(r, 100));
        }
      }
    } finally {
      stagedDb.close();
      rmSync(staged, { force: true });
    }
  }
  return initStore(path, { hostId, nowIso });
}
