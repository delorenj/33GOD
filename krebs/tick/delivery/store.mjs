// Atomic admission. Never trust a producer snapshot as target or completion authority.
import { mkdirSync, readFileSync, writeFileSync, renameSync, openSync, closeSync, fsyncSync } from "node:fs";
import { dirname, join } from "node:path";
import { randomUUID } from "node:crypto";
import { stateDir } from "../journal.mjs";
import { acquireLock } from "../lock.mjs";
import { deadline } from "./remote.mjs";
import { hash, identity, keyFor, ticketKey, validateObservation } from "./schema.mjs";
import { assertAuthorized, loadAuthority } from "./authority.mjs";

const root = (env) => join(stateDir(env), "delivery");
function atomic(path, bytes) {
  const tmp = `${path}.${randomUUID()}.tmp`;
  const fd = openSync(tmp, "wx", 0o600);
  try { writeFileSync(fd, bytes); fsyncSync(fd); } finally { closeSync(fd); }
  renameSync(tmp, path);
  const parent = openSync(dirname(path), "r");
  try { fsyncSync(parent); } finally { closeSync(parent); }
}
export function recordPath(ticket, env = process.env) { identity(ticket); return join(root(env), "records", `${ticketKey(ticket)}.json`); }
export function snapshotPath(digest, env = process.env) { return join(root(env), "snapshots", `${digest}.json`); }
export function loadRecord(ticket, env = process.env) {
  const record = JSON.parse(readFileSync(recordPath(ticket, env), "utf8"));
  if (ticketKey(record.ticket) !== ticketKey(ticket) || record.version !== 1 || !Number.isSafeInteger(record.generation) || record.generation < 1 || !/^[a-f0-9]{64}$/.test(record.authorityDigest)) throw new Error("delivery record identity invalid");
  if (record.ticket.ref !== ticket.ref || record.ticket.scope !== ticket.scope || record.item !== `delivery:${ticketKey(ticket)}` || !Array.isArray(record.obligations) || record.obligations.some((key) => !/^[a-f0-9]{64}$/.test(key))) throw new Error("delivery record obligation identity invalid");
  if (!/^[a-f0-9]{64}$/.test(record.snapshot)) throw new Error("delivery snapshot identity invalid");
  let bytes;
  try { bytes = readFileSync(snapshotPath(record.snapshot, env)); }
  catch { throw new Error("delivery snapshot unavailable; preserve existing record"); }
  if (hash(bytes) !== record.snapshot) throw new Error("delivery snapshot digest invalid");
  return record;
}
export function inspectDeliveryRecord(ticket, env = process.env) {
  // Never scan unrelated files or collapse different providers/workspaces.
  // Integrity failure is visible for this exact hash-qualified association only.
  const path = recordPath(ticket, env);
  try {
    loadRecord(ticket, env);
    return { state: "present", path, item: `delivery:${ticketKey(ticket)}` };
  } catch (err) {
    if (err.code === "ENOENT") return { state: "absent", path };
    return { state: "corrupt", path, item: `delivery:${ticketKey(ticket)}`, detail: String(err.message).slice(0, 200) };
  }
}
export function hasDeliveryRecord(ticket, env = process.env) {
  return inspectDeliveryRecord(ticket, env).state === "present";
}
export function admit(observation, bytes, env = process.env) {
  validateObservation(observation);
  deadline(40_000);
  // The same lock as the installed tick fences admission from ordinary lifecycle
  // writes/publishes. No record can appear between a tick's plan and its effects.
  const tickLock = acquireLock(join(stateDir(env), "tick.lock"));
  if (!tickLock) throw new Error("native tick busy; retry existing delivery admission");
  let lock;
  try {
    lock = acquireLock(join(root(env), "admit.lock"));
    if (!lock) throw new Error("delivery admission busy; retry existing item");
    return admitLocked(observation, bytes, env);
  } finally {
    lock?.release();
    tickLock.release();
  }
}
function admitLocked(observation, bytes, env) {
  const { authority, digest: authorityDigest, provenance } = loadAuthority(observation.ticket, env);
  assertAuthorized(observation, authority);
  const path = recordPath(observation.ticket, env);
  let previous = null;
  try { previous = loadRecord(observation.ticket, env); }
  catch (err) { if (err.code !== "ENOENT") throw err; }
  if (previous && previous.authorityDigest !== authorityDigest) throw new Error("authority changed: existing record requires explicit owner reconciliation");
  const keys = observation.obligations.map(keyFor).sort();
  if (previous && (previous.generation !== authority.generation || JSON.stringify(previous.obligations) !== JSON.stringify(keys))) throw new Error("record generation or obligation changed: explicit revision required");
  const previousBytes = previous ? readFileSync(snapshotPath(previous.snapshot, env)) : null;
  const semantic = (value) => JSON.stringify({ ticket: value.ticket, projectId: value.projectId, applicability: value.applicability, obligations: value.obligations.map((o) => ({ repository: o.repository, targetRepository: o.targetRepository, targetRef: o.targetRef, candidate: o.candidate, base: o.base, mapping: o.mapping ?? null })).sort((a, b) => keyFor(a).localeCompare(keyFor(b))) });
  if (previousBytes && semantic(JSON.parse(previousBytes)) !== semantic(observation)) throw new Error("candidate, target or mapping changed: explicit owner generation required");
  const digest = hash(bytes);
  if (previous && previous.snapshot === digest) {
    if (loadAuthority(observation.ticket, env).digest !== authorityDigest) throw new Error("native authority changed during replay");
    return { record: previous, replay: true };
  }
  const snapshot = snapshotPath(digest, env);
  mkdirSync(join(root(env), "records"), { recursive: true, mode: 0o700 });
  mkdirSync(join(root(env), "snapshots"), { recursive: true, mode: 0o700 });
  try {
    if (hash(readFileSync(snapshot)) !== digest) throw new Error("snapshot digest collision or corruption");
  } catch (err) {
    if (err.code !== "ENOENT") throw err;
    atomic(snapshot, bytes);
  }
  // Same obligations, newer scan: replace only the observation, not the generation or action identity.
  const record = { version: 1, ticket: observation.ticket, generation: authority.generation, authorityDigest, authority: provenance, snapshot: digest, snapshotReference: `delivery/snapshots/${digest}.json`, producer: observation.producer, projectId: observation.projectId, scanId: observation.scanId, observedAt: observation.observedAt, coverage: observation.coverage, obligations: keys, applicability: authority.applicability, item: `delivery:${ticketKey(observation.ticket)}`, phase: "observed", deployed: "unknown", storePublished: "unknown" };
  if (loadAuthority(observation.ticket, env).digest !== authorityDigest) throw new Error("native authority changed during admission");
  atomic(path, JSON.stringify(record));
  return { record, replay: false };
}
