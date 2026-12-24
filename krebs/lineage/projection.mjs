// Redis is an optional, disposable projection of SQLite authority, never a writer.
// redis-cli keeps the public snapshot API synchronous for existing Node callers.
import { spawnSync } from "node:child_process";
import { snapshotInDb } from "./read.mjs";
import { createHash } from "node:crypto";

const prefix = "krebs:lin:";

export function redisConfig(opts = {}) {
  const env = opts.env ?? process.env;
  const port = opts.redisPort ?? env.KREBS_LINEAGE_REDIS_PORT;
  if (port == null || port === "") return null;
  const n = Number(port);
  if (!Number.isInteger(n) || n < 1 || n > 65535) throw new Error("invalid Redis port");
  return { host: opts.redisHost ?? env.KREBS_LINEAGE_REDIS_HOST ?? "127.0.0.1", port: n, command: opts.redisCommand ?? "redis-cli" };
}

function redis(config, args, input) {
  const p = spawnSync(config.command, ["-h", config.host, "-p", String(config.port), "--json", ...(input === undefined ? [] : ["-x"]), ...args], { input, encoding: "utf8", timeout: 3000, maxBuffer: 32 * 1024 * 1024 });
  if (p.error || p.status !== 0) throw new Error(`redis unavailable: ${p.error?.message ?? p.stderr.trim()}`);
  const value = JSON.parse(p.stdout);
  if (typeof value === "string" && value.startsWith("ERR ")) throw new Error(value);
  return value;
}

const snapshotKey = (inc, ws) => `${prefix}${inc}:snapshot:${ws}`;
const headKey = (inc, ws) => `${prefix}${inc}:head:${ws}`;
const digestKey = (inc, ws) => `${prefix}${inc}:digest:${ws}`;
const digest = raw => createHash("sha256").update(raw).digest("hex");

// All keys for one workspace are replaced in one Redis script. A slower writer
// cannot overwrite a newer cut. No unscoped deletion and no FLUSH command.
const replaceScript = `
local old = redis.call('GET', KEYS[1])
if old and tonumber(old) and tonumber(old) > tonumber(ARGV[1]) then return 'newer' end
local cursor = '0'
local stale = {}
repeat
  local page = redis.call('SCAN', cursor, 'MATCH', ARGV[4], 'COUNT', 1000)
  cursor = page[1]
  for _, key in ipairs(page[2]) do
    if string.sub(key, 1, string.len(ARGV[5])) == ARGV[5] or string.sub(key, 1, string.len(ARGV[6])) == ARGV[6] then
      table.insert(stale, key)
    end
  end
until cursor == '0'
for _, key in ipairs(stale) do redis.call('DEL', key) end
local oldkeys = redis.call('SMEMBERS', KEYS[2])
for _, key in ipairs(oldkeys) do
  if key == KEYS[3] or string.sub(key, 1, string.len(ARGV[5])) == ARGV[5] or string.sub(key, 1, string.len(ARGV[6])) == ARGV[6] then redis.call('DEL', key) end
end
redis.call('DEL', KEYS[2])
local payload = cjson.decode(ARGV[7])
local data = payload.data
for _, item in ipairs(data.roots) do
  redis.call('HSET', item.key, 'rev', item.rev, 'members', item.members, 'projected_at_rev', ARGV[1])
  redis.call('SADD', KEYS[2], item.key)
end
for _, item in ipairs(data.nodes) do
  redis.call('HSET', item.key, 'parent', item.parent, 'root', item.root, 'rev', item.rev)
  redis.call('SADD', KEYS[2], item.key)
end
redis.call('SET', KEYS[3], payload.snapshot)
redis.call('SET', KEYS[4], payload.digest)
redis.call('SADD', KEYS[2], KEYS[3], KEYS[4])
redis.call('SET', KEYS[1], ARGV[1])
return 'ok'`;

// Check each cut's declared roots against all affected history and alias owners,
// including the old holder of a moved alias, then verify both version sides.
export function validateCuts(db, ws, head) {
  try { validateCutsUnchecked(db, ws, head); }
  catch (err) {
    if (err instanceof SyntaxError || /^(missing_cut|malformed_root_vector|ambiguous_edge|incomplete_root_vector|invalid_root_vector_versions)$/.test(err.message)) err.projectionIntegrity = true;
    throw err;
  }
}

function validateCutsUnchecked(db, ws, head) {
  const cuts = db.prepare("SELECT revision, root_vector FROM cut WHERE workspace_key = ? AND revision <= ? ORDER BY revision").all(ws, head);
  if (cuts.length !== head || cuts.some((c, i) => c.revision !== i + 1)) throw new Error("missing_cut");
  const history = db.prepare("SELECT old_root, new_root FROM history WHERE workspace_key = ? AND revision = ?");
  const aliases = db.prepare("SELECT ticket_key FROM ticket_alias WHERE workspace_key = ? AND (valid_from_rev = ? OR valid_to_rev = ?)");
  const edge = db.prepare("SELECT root_key, parent_key FROM edge WHERE ticket_key = ? AND valid_from_rev <= ? AND (valid_to_rev IS NULL OR valid_to_rev > ?)");
  const version = db.prepare("SELECT MAX(root_rev) AS rev FROM root_version WHERE root_key = ? AND workspace_rev <= ?");
  const versionAt = db.prepare("SELECT root_rev FROM root_version WHERE root_key = ? AND workspace_rev = ?");
  for (const cut of cuts) {
    const n = cut.revision;
    const vector = JSON.parse(cut.root_vector);
    if (!Array.isArray(vector)) throw new Error("malformed_root_vector");
    const affected = new Set();
    for (const h of history.all(ws, n)) { if (h.old_root) affected.add(h.old_root); if (h.new_root) affected.add(h.new_root); }
    for (const a of aliases.all(ws, n, n)) for (const at of [n - 1, n]) {
      const e = edge.all(a.ticket_key, at, at);
      if (e.length > 1) throw new Error("ambiguous_edge");
      if (e[0]) affected.add(e[0].root_key);
    }
    const keys = [...affected].sort();
    if (!keys.length || vector.length !== keys.length || vector.some((v, i) => !v || v.root_key !== keys[i])) throw new Error("incomplete_root_vector");
    for (const v of vector) {
      const previous = edge.all(v.root_key, n - 1, n - 1);
      const current = edge.all(v.root_key, n, n);
      if (previous.length > 1 || current.length > 1) throw new Error("ambiguous_edge");
      const wasRoot = previous[0]?.root_key === v.root_key && previous[0]?.parent_key === null;
      const isRoot = current[0]?.root_key === v.root_key && current[0]?.parent_key === null;
      const lastVersion = version.get(v.root_key, n - 1).rev;
      const before = wasRoot ? lastVersion : null;
      const after = isRoot ? versionAt.get(v.root_key, n)?.root_rev ?? null : null;
      if ((wasRoot && before == null) || (isRoot && (after == null || after !== (lastVersion ?? 0) + 1)) || v.before_rev !== before || v.after_rev !== after) throw new Error("invalid_root_vector_versions");
    }
  }
}

export function projectWorkspace(db, incarnation, ws, config, hooks = {}) {
  const snap = snapshotInDb(db, { workspace_key: ws, incarnation, at: "latest" }, { incarnation });
  if (snap.status !== "complete") return snap;
  db.exec("BEGIN");
  try {
    const head = db.prepare("SELECT revision FROM workspace_head WHERE workspace_key = ?").get(ws)?.revision;
    if (head !== snap.revision) return { status: "pending", reason: "head_changed", workspace_key: ws };
    validateCuts(db, ws, head);
    const roots = [], nodes = [];
    for (const root of snap.roots) {
      roots.push({ key: `${prefix}${incarnation}:root:${root.root_key}`, rev: String(root.root_rev), members: JSON.stringify(root.members.map(m => ({ ticket_key: m.ticket_key, parent_key: m.parent_key }))) });
      for (const m of root.members) nodes.push({ key: `${prefix}${incarnation}:node:${m.ticket_key}`, parent: m.parent_key ?? "", root: root.root_key, rev: String(root.root_rev) });
    }
    const rootPrefix = `${prefix}${incarnation}:root:${ws}:`;
    const nodePrefix = `${prefix}${incarnation}:node:${ws}:`;
    const escapeGlob = s => s.replace(/[\\*?\[\]]/g, "\\$&");
    const raw = JSON.stringify(snap);
    hooks.beforePublish?.();
    const payload = JSON.stringify({ data: { roots, nodes }, snapshot: raw, digest: digest(raw) });
    const result = redis(config, ["EVAL", replaceScript, "4", headKey(incarnation, ws), `${prefix}${incarnation}:keys:${ws}`, snapshotKey(incarnation, ws), digestKey(incarnation, ws), String(head), "", "", `${escapeGlob(prefix + incarnation)}:*:${escapeGlob(ws)}:*`, rootPrefix, nodePrefix], payload);
    return result === "ok" ? { status: "ok", workspace_key: ws, incarnation, revision: head, roots: roots.length, nodes: nodes.length } : { status: "pending", reason: "newer_projection", workspace_key: ws };
  } catch (err) {
    return { status: "unknown", reason: String(err?.message ?? err), workspace_key: ws };
  } finally { db.exec("COMMIT"); }
}

export function readProjection(config, incarnation, ws, head) {
  try {
    const values = redis(config, ["MGET", headKey(incarnation, ws), snapshotKey(incarnation, ws), digestKey(incarnation, ws)]);
    if (!Array.isArray(values) || values[0] !== String(head) || typeof values[1] !== "string" || values[2] !== digest(values[1])) return null;
    const snap = JSON.parse(values[1]);
    if (snap.status !== "complete" || snap.incarnation !== incarnation || snap.workspace_key !== ws || snap.revision !== head || snap.head_revision !== head || !Array.isArray(snap.roots) || !Array.isArray(snap.history)) return null;
    // Refuse malformed cached trees, including duplicates, broken parents and cycles.
    const seen = new Map();
    for (const root of snap.roots) {
      if (!root || typeof root.root_key !== "string" || !Number.isInteger(root.root_rev) || !Array.isArray(root.members)) return null;
      for (const m of root.members) {
        if (!m || typeof m.ticket_key !== "string" || seen.has(m.ticket_key) || !Array.isArray(m.aliases) || !Object.hasOwn(m, "origin_evidence")) return null;
        seen.set(m.ticket_key, { m, root: root.root_key });
      }
    }
    for (const [key, node] of seen) {
      let cursor = key; const visited = new Set();
      while (cursor !== node.root) {
        if (visited.has(cursor)) return null;
        visited.add(cursor);
        const item = seen.get(cursor);
        if (!item || item.root !== node.root || typeof item.m.parent_key !== "string") return null;
        cursor = item.m.parent_key;
      }
      const root = seen.get(node.root);
      if (!root || root.root !== node.root || root.m.parent_key !== null) return null;
    }
    return snap;
  } catch { return null; }
}
