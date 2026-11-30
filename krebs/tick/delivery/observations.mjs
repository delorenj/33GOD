// Observation intake only. No completion authority, network, lifecycle runner or effect adapter.
import { readFileSync, statSync, mkdirSync, realpathSync, openSync, closeSync, writeFileSync, fsyncSync, renameSync, unlinkSync } from "node:fs";
import { dirname, join, isAbsolute } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { randomUUID, createHash } from "node:crypto";
import { stateDir } from "../journal.mjs";
import { acquireLock } from "../lock.mjs";

export const observationHash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const hash = observationHash;
// Observation decoding is deliberately separate from the preserved dark completion prototype.
const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
export function parseInventory(bytes) {
  let text;
  try { text = utf8.decode(bytes); } catch { invalid("observation must be valid UTF-8 JSON"); }
  return JSON.parse(text);
}
export function readInventoryInput(path) {
  if (!isAbsolute(path)) invalid("input path must be absolute");
  const stat = statSync(path);
  if (!stat.isFile() || stat.size > 1_000_000) invalid("input must be a regular file up to 1 MB");
  const bytes = readFileSync(path);
  if (bytes.length > 1_000_000) invalid("input exceeds 1 MB");
  return { bytes, value: parseInventory(bytes) };
}

export const observationSchema = JSON.parse(readFileSync(new URL("./observation-v1.schema.json", import.meta.url)));
const invalid = (message) => { throw Object.assign(new Error(message), { usage: true }); };
const sha = /^[a-f0-9]{64}$/;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const unknown = () => ({ authorization: "unknown", worker: "unknown", hold: "unknown", remote: "unknown", integrated: "unknown", cleanup: "unknown", deployed: "unknown", storePublished: "unknown" });
const root = (env) => stateDir(env);
const recordPath = (id, env) => join(root(env), "delivery", "observations", `${id}.json`);
const snapshotRef = (digest) => `delivery/snapshots/${digest}.json`;

// Execute precisely the JSON Schema vocabulary used by the portable schema. No second shape definition.
function check(value, rule, path = "$") {
  if (rule.$ref) check(value, observationSchema.$defs[rule.$ref.split("/").at(-1)], path);
  if (rule.anyOf && !rule.anyOf.some((r) => { try { check(value, r, path); return true; } catch { return false; } })) invalid(`${path}: no schema alternative matches`);
  if (Object.hasOwn(rule, "const") && !same(value, rule.const)) invalid(`${path}: wrong constant`);
  if (rule.enum && !rule.enum.some((v) => same(value, v))) invalid(`${path}: unsupported value`);
  if (rule.type) {
    const type = value === null ? "null" : Array.isArray(value) ? "array" : typeof value;
    if (type !== rule.type) invalid(`${path}: expected ${rule.type}`);
  }
  if (typeof value === "string") {
    const length = Array.from(value).length;
    if (rule.minLength !== undefined && length < rule.minLength || rule.maxLength !== undefined && length > rule.maxLength || rule.pattern && !new RegExp(rule.pattern).test(value)) invalid(`${path}: invalid string`);
    if (rule.format === "date-time" && !Number.isFinite(Date.parse(value))) invalid(`${path}: invalid date-time`);
  }
  if (Array.isArray(value)) {
    if (value.length > (rule.maxItems ?? Infinity)) invalid(`${path}: excessive items`);
    if (rule.items) value.forEach((v, i) => check(v, rule.items, `${path}[${i}]`));
  } else if (value !== null && typeof value === "object") {
    for (const key of rule.required ?? []) if (!Object.hasOwn(value, key)) invalid(`${path}.${key}: required`);
    for (const [key, v] of Object.entries(value)) {
      if (Object.hasOwn(rule.properties ?? {}, key)) check(v, rule.properties[key], `${path}.${key}`);
      else if (rule.additionalProperties === false) invalid(`${path}.${key}: unexpected field`);
    }
  }
}
export function validateInventory(value) {
  check(value, observationSchema);
  const target = value.candidate.target;
  if ((target.repository === null) !== (target.ref === null)) invalid("unknown target requires both repository and ref null");
  // Shared non-stateful URI checks: validation never probes Git or retained records.
  for (const repository of [value.candidate.repository, target.repository, ...value.remoteObservations.map((r) => r.repository)]) if (repository !== null) repositoryURI(repository);
  if (value.lineage && !sha.test(value.lineage.evidence.sha256 ?? "")) invalid("lineage evidence requires sha256");
  // Landed mappings describe the original candidate; only explicit lineage asserts a revision link.
  for (const r of value.remoteObservations) if (Date.parse(r.endedAt) < Date.parse(r.startedAt)) invalid("remote observation end precedes start");
  return value;
}
function git(path, args) {
  const r = spawnSync("git", ["--no-optional-locks", "-C", path, ...args], {
    encoding: "utf8", timeout: 2000, maxBuffer: 131072,
    env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0", GIT_NO_LAZY_FETCH: "1" },
  });
  if (r.error || r.status !== 0) throw new Error("local repository identity unavailable");
  return r.stdout.trim();
}
function repositoryURI(input) {
  check(input, observationSchema.$defs.repository, "repository");
  let text = input;
  const scp = /^([A-Za-z0-9._-]+)@([A-Za-z0-9.-]+):([^/].*)$/.exec(text);
  if (scp) text = `ssh://${scp[1]}@${scp[2]}/${scp[3]}`;
  let u;
  try { u = new URL(text); } catch { invalid("repository must be a qualified unambiguous URI"); }
  if (!["https:", "ssh:", "file:"].includes(u.protocol) || u.search || u.hash || u.password || /[%\\\s]/.test(text) || /(?:^|\/)\.{1,2}(?:\/|$)/.test(text.replace(/^[a-z]+:\/\//, ""))) invalid("ambiguous repository URI");
  if (u.protocol === "file:") {
    if (u.host || u.username || !u.pathname.startsWith("/")) invalid("file repository must be a local absolute URI");
  } else {
    if (!u.hostname || u.pathname === "/" || !/^\/[A-Za-z0-9._/-]+$/.test(u.pathname) || u.pathname.includes("//") || u.protocol === "https:" && u.username) invalid("ambiguous repository authority/path");
    u.hostname = u.hostname.toLowerCase();
    if (u.protocol === "ssh:" && u.port === "22") u.port = "";
  }
  return u;
}
/** Conservative URI equivalence only. No host aliases, protocol, .git, path case or fork guessing. */
export function canonicalRepository(input) {
  const u = repositoryURI(input);
  if (u.protocol === "file:") {
    try {
      const path = realpathSync(fileURLToPath(u));
      if (git(path, ["rev-parse", "--is-bare-repository"]) !== "true") invalid("file identity must name a bare Git repository");
      const gitRoot = realpathSync(git(path, ["rev-parse", "--absolute-git-dir"]));
      if (gitRoot !== path) invalid("file identity must name the bare Git repository root, not a subdirectory");
      return { canonical: pathToFileURL(gitRoot).href, verification: "native-local-bare" };
    } catch (e) {
      if (e.usage) throw e;
      return { canonical: u.href, verification: "unknown" };
    }
  }
  return { canonical: u.href, verification: "syntax-only" };
}
function prepare(value) {
  validateInventory(value);
  const source = canonicalRepository(value.candidate.repository);
  const target = value.candidate.target.repository === null ? null : canonicalRepository(value.candidate.target.repository);
  const identity = { repository: source.canonical, oid: value.candidate.oid, targetRepository: target?.canonical ?? null, targetRef: value.candidate.target.ref };
  const id = hash(JSON.stringify(identity));
  let sourceVerification = source.verification;
  const path = value.candidate.locator?.repositoryPath;
  if (path) {
    try {
      git(path, ["cat-file", "-e", `${identity.oid}^{commit}`]);
      const config = git(path, ["config", "--get-regexp", "^remote\\..*\\.url$"]);
      const matches = config.split("\n").some((line) => canonicalRepository(line.slice(line.indexOf(" ") + 1)).canonical === source.canonical);
      if (matches) sourceVerification = "native-local-object-and-remote";
    } catch { sourceVerification = "unknown"; }
  }
  return { id, identity, repositoryIdentity: { source: sourceVerification, target: target?.verification ?? "unknown" } };
}
function atomic(path, bytes) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const tmp = `${path}.${randomUUID()}.tmp`;
  try {
    const fd = openSync(tmp, "wx", 0o600);
    try { writeFileSync(fd, bytes); fsyncSync(fd); } finally { closeSync(fd); }
    renameSync(tmp, path);
    const parent = openSync(dirname(path), "r");
    try { fsyncSync(parent); } finally { closeSync(parent); }
  } finally { try { unlinkSync(tmp); } catch { /* rename already consumed it */ } }
}
function parseStored(bytes, label) {
  try { return parseInventory(bytes); } catch { throw new Error(`${label} corrupt; preserve existing evidence`); }
}
export function readInventorySnapshot(digest, env = process.env) {
  if (!sha.test(digest)) invalid("snapshot digest must be sha256");
  const bytes = readFileSync(join(root(env), snapshotRef(digest)));
  if (hash(bytes) !== digest) throw new Error("observation snapshot corrupt; preserve record");
  let value;
  try { value = validateInventory(parseStored(bytes, "observation snapshot")); }
  catch { throw new Error("observation snapshot corrupt; preserve existing evidence"); }
  return { sha256: digest, artifact: snapshotRef(digest), bytes, value };
}
export function readInventory(id, env = process.env) {
  if (!sha.test(id)) invalid("record id must be sha256");
  const envelope = parseStored(readFileSync(recordPath(id, env)), "observation record");
  const r = envelope.record;
  if (!r || hash(JSON.stringify(r)) !== envelope.sha256 || r.schema !== "krebs.delivery.candidate-observation.v1" || r.id !== id || hash(JSON.stringify(r.identity)) !== id || r.actionIdentity !== `candidate:${id}` || r.phase !== "observed" || !same(r.effective, unknown()) || !Array.isArray(r.observations) || !r.observations.length) throw new Error("observation record corrupt; preserve existing evidence");
  for (const o of r.observations) {
    if (o.artifact !== snapshotRef(o.sha256)) throw new Error("invalid observation artifact reference");
    let s;
    try { s = readInventorySnapshot(o.sha256, env); }
    catch { throw new Error("referenced observation snapshot missing/corrupt; preserve existing record"); }
    if (s.value.candidate.oid !== r.identity.oid) throw new Error("observation candidate association corrupt");
  }
  return r;
}
function previousRecord(prepared, value, env) {
  if (!value.lineage) return;
  const prior = readInventory(value.lineage.previousRecord, env);
  const a = prior.identity, b = prepared.identity;
  if (a.repository !== b.repository || a.targetRepository !== b.targetRepository || a.targetRef !== b.targetRef || a.oid === b.oid || prior.id === prepared.id) invalid("lineage must reference a different OID at the same qualified repository and target");
  if (!prior.observations.some((o) => o.sha256 === value.lineage.evidence.sha256)) invalid("lineage evidence sha256 must reference a retained snapshot of the previous record");
  return prior;
}
const union = (items, next, key) => [...new Map([...items, ...next].map((v) => [key(v), v])).values()];
export function ingestInventory(value, bytes, env = process.env) {
  // Every shape/URI/lineage error is detected before lock directories/snapshots are created.
  if (!Buffer.isBuffer(bytes) || bytes.length > 1_000_000 || !same(parseInventory(bytes), value)) invalid("snapshot bytes do not match observation");
  const p = prepare(value);
  previousRecord(p, value, env);
  const lock = acquireLock(join(root(env), "delivery", "admit.lock"));
  if (!lock) throw new Error("delivery intake busy; retry identical observation");
  try {
    previousRecord(p, value, env);
    let previous;
    try { previous = readInventory(p.id, env); } catch (e) { if (e.code !== "ENOENT") throw e; }
    const digest = hash(bytes), artifact = snapshotRef(digest);
    if (previous?.observations.some((o) => o.sha256 === digest)) return { record: previous, replay: true, snapshot: { sha256: digest, artifact } };
    const descriptor = { sha256: digest, artifact, schema: value.schema, version: value.version, producer: value.producer, projectId: value.projectId, scanId: value.scanId, observedAt: value.observedAt, manifestLocator: value.manifestLocator, originalArtifactLocator: value.originalArtifactLocator, coverage: value.coverage, repositoryIdentity: p.repositoryIdentity };
    const tickets = union(previous?.tickets ?? [], value.tickets, (t) => JSON.stringify([t.provider, t.instance, t.workspace, t.board, t.ticket, t.ref, t.scope ?? null, t.lane]));
    const projects = union(previous?.projects ?? [], [{ projectId: value.projectId, manifestLocator: value.manifestLocator, producer: value.producer }], JSON.stringify);
    const lineage = union(previous?.lineage ?? [], value.lineage ? [{ ...value.lineage, snapshot: digest }] : [], JSON.stringify);
    const record = { schema: "krebs.delivery.candidate-observation.v1", version: 1, id: p.id, identity: p.identity, actionIdentity: `candidate:${p.id}`, phase: "observed", effective: unknown(), tickets, projects, lineage, observations: [...(previous?.observations ?? []), descriptor] };
    // Persist exact bytes first. A crash may leave an immutable unreferenced snapshot,
    // never a published record pointing at missing bytes. Retry safely reuses that snapshot.
    const path = join(root(env), artifact);
    try { if (hash(readFileSync(path)) !== digest) throw new Error("snapshot digest collision/corruption"); }
    catch (e) { if (e.code !== "ENOENT") throw e; atomic(path, bytes); }
    atomic(recordPath(p.id, env), JSON.stringify({ sha256: hash(JSON.stringify(record)), record }));
    return { record, replay: false, snapshot: { sha256: digest, artifact } };
  } finally { lock.release(); }
}
