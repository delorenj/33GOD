// Adapter for Pilot's numeric own-work interface. Workflow sizes never pass here.
import { createHash, randomBytes } from "node:crypto";
import { closeSync, constants, fstatSync, fsyncSync, mkdirSync, openSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join, isAbsolute } from "node:path";
import { homedir } from "node:os";
import { pathToFileURL } from "node:url";
import { pilotDir } from "./deps.mjs";
import { OWN_WORK_POINTS } from "./triage-size.mjs";

const validText = (s) => typeof s === "string" && s.trim().length > 0;
const validPoint = (w) => w?.status === "set" && OWN_WORK_POINTS.includes(w.points) && validText(w.point);
export function classifyOwnWork(ticket) {
  const w = ticket?.own_work;
  if (validPoint(w)) return { status: "set", points: w.points, point: w.point, warning: w.points === 21 ? "21 points: consider splitting the work" : null };
  if (w?.status === "unset" && w.points === null && w.point === null) return { status: "unset", points: null };
  if (legacySize(ticket)) return { status: "legacy", points: null, size: ticket.size, point: w.point };
  return { status: "unknown", points: null };
}

const LEGACY_SIZES = Object.freeze(["XS", "S", "M", "L", "XL", "XXL"]);
const sizeText = (v) => (typeof v === "string" ? v.trim().toUpperCase() : null);
/**
 * The size string alone proves nothing: the point Plane holds must be the one that says this size.
 * Pilot reports that point's value in own_work, or in `estimate` when the issue came back unexpanded.
 * Any field that is present and disagrees makes the estimate unknown.
 */
function legacySize(ticket) {
  const w = ticket?.own_work, e = ticket?.estimate, size = ticket?.size;
  if (!LEGACY_SIZES.includes(size) || w?.status !== "unknown" || w.points !== null || !validText(w.point)) return false;
  if (ticket.estimate_point !== undefined && ticket.estimate_point !== w.point) return false;
  const named = e?.status === "set" && e.point === w.point && sizeText(e.value) === size;
  if (e !== undefined && !named) return false;
  return w.value === undefined ? named : sizeText(w.value) === size;
}
// Proven not-attempted refusals that describe the BOARD: it has no active Fibonacci scheme, so no
// ticket on it can hold points. Any other refusal is about this ticket or this write, and stops triage.
export const BOARD_WITHOUT_POINTS = Object.freeze(["numeric_scheme_unavailable", "inactive_numeric_scheme", "ambiguous_numeric_scheme"]);

/**
 * An own-work state triage may proceed from (33GOD-223): confirmed points; a legacy t-shirt size, left
 * exactly as it is; or unset on a board proven unable to store points. Points are never invented for
 * the last two: they stay null, visible, and out of any complete rollup.
 */
export function settledOwnWork(w) {
  if (w?.status === "set") return validPoint(w);
  if (w?.status === "legacy") return LEGACY_SIZES.includes(w.size) && validText(w.point);
  return w?.status === "unset" && w.points === null && BOARD_WITHOUT_POINTS.includes(w.unstorable);
}

/** The ticket still carries the settled own-work state: any change since is someone else's write. */
export function sameOwnWork(settled, ticket) {
  const now = classifyOwnWork(ticket);
  if (!settledOwnWork(settled) || now.status !== settled.status) return false;
  if (now.status === "set") return now.points === settled.points && now.point === settled.point;
  return now.status === "unset" || (now.size === settled.size && now.point === settled.point);
}

// Structural estimate of implementation work, not a mapping from workflow budget.
export function proposeOwnWork(ticket) {
  const text = String(ticket.description_text ?? "");
  const n = text.split(/\r?\n/).filter(line => /^\s*(?:[-*+]\s+|\d+[.)]\s+)\S/.test(line)).length;
  const points = text.length > 5000 ? 5 : n >= 6 || text.length > 2000 ? 3 : text.length < 150 && n <= 1 ? 1 : 2;
  return { points, warning: points === 21 ? "21 points: consider splitting the work" : null, basis: "structural own-work estimate" };
}

export function confirmOwnWork(result, ticket, requested, operationId) {
  const d = result?.document, e = d?.estimate, w = d?.own_work, r = d?.own_work_write;
  if (result?.status !== 0 || result.signal || result.error || d?.ok !== true || !validText(ticket?.ref) || !validText(ticket?.id) || e?.ref !== ticket.ref || e?.id !== ticket.id || e.if_unset !== true || !validPoint(w) || r?.status !== "reported" || r.operation_id !== operationId || r.issue_id !== ticket.id || !validText(r.actor_member_uuid) || !validText(r.result?.point) || r.result.point !== w.point || String(r.result.value) !== String(w.points)) return null;
  if (r.outcome === "applied_reported" && r.previous?.point === null && w.points === requested && e.changed === true) return { ...w, source: "written", warning: w.points === 21 ? "21 points: consider splitting the work" : null };
  if (r.outcome === "unchanged_reported" && e.changed === false && r.previous?.point === r.result.point && String(r.previous?.value) === String(r.result.value)) return { ...w, source: "existing", warning: w.points === 21 ? "21 points: consider splitting the work" : null };
  return null;
}

export function confirmRefusal(result, ticket, operationId) {
  const d = result?.document, e = d?.estimate, r = d?.own_work_write;
  const early = ["read_only", "managed_board", "actor_unknown"].includes(r?.reason);
  const reasons = ["bad_points", "actor_unknown", "bad_operation", "not_found", "ambiguous_numeric_scheme", "numeric_scheme_unavailable", "inactive_numeric_scheme", "estimate_changed", "conversion_source_mismatch", "legacy_or_unknown", "operation_conflict", "witness_ambiguous"];
  if (result?.status !== 1 || result.signal || result.error || d?.ok !== false || !validText(ticket?.id) || !validText(ticket?.ref) || e?.id !== ticket.id || e?.ref !== ticket.ref || e.if_unset !== true || r?.status !== "refused" || r.outcome !== "not_attempted" || !validText(r.reason) || !(early || reasons.includes(r.reason))) return null;
  if (r.operation_id !== undefined && r.operation_id !== operationId) return null;
  if (!early && r.operation_id !== operationId) return null;
  if (r.issue_id !== undefined && r.issue_id !== ticket.id) return null;
  return { status: "refused", outcome: "not_attempted", reason: r.reason, operation_id: operationId, issue_id: ticket.id };
}

export async function migrationEvidence({ operationId, directory, ticket, workspace, pilot = pilotDir() }) {
  if (!operationId || !directory) return { status: "unavailable" };
  try {
    const { createLineageJournal } = await import(pathToFileURL(join(pilot, "src", "lineage-journal.js")).href);
    const { lineageIntentDigest } = await import(pathToFileURL(join(pilot, "src", "lineage-adapter.js")).href);
    const journal = createLineageJournal(directory), record = await journal.load(operationId), receipt = await journal.phase(operationId, "provider");
    const q = record?.request, plan = q?.evidence;
    if (!q || record.payload_sha256 !== lineageIntentDigest(q)) return { status: "unavailable" };
    const { LEGACY_POINTS } = await import(pathToFileURL(join(pilot, "src", "own-work.js")).href);
    if (q.convert !== true || q.if_unset !== false || q.operation_id !== operationId || !validText(q.actor) || q.issue !== ticket.id || q.board !== ticket.project || !validText(workspace) || q.workspace !== workspace || plan?.version !== 1 || plan?.status !== "planned" || plan?.issue !== ticket.id || plan?.board !== q.board || plan?.workspace !== q.workspace || !validText(q.previous_point) || plan?.previous?.point !== q.previous_point || !Object.hasOwn(LEGACY_POINTS, plan?.previous?.value ?? "") || LEGACY_POINTS[plan.previous.value] !== q.points || plan.points !== q.points || !validPoint(ticket.own_work) || !validText(plan?.evidence?.updated_at) || receipt?.status !== "reported" || receipt?.outcome !== "applied_reported" || receipt.issue_id !== ticket.id || receipt.operation_id !== operationId || receipt.actor_member_uuid !== q.actor || receipt.previous?.point !== q.previous_point || receipt.previous?.value !== plan.previous.value || receipt.result?.point !== ticket.own_work.point || String(receipt.result?.value) !== String(q.points) || ticket.own_work.points !== q.points) return { status: "unavailable" };
    return { status: "recorded", operation_id: operationId, previous: plan.previous, points: q.points, updated_at: plan.evidence.updated_at };
  } catch { return { status: "unavailable" }; }
}

// Pilot has no listing method: enumerate only its intent envelopes to obtain IDs,
// then use Pilot's journal API for integrity and phase validation. Never write here.
export async function discoverMigrationEvidence({ ticket, projectPath, env = process.env, pilot = pilotDir(env) }) {
  try {
    const { loadConfig } = await import(pathToFileURL(join(pilot, "src", "config.js")).href);
    const binding = loadConfig({}, { cwd: projectPath });
    if (binding.provider !== "plane" || binding.board !== ticket.project || !validText(binding.workspace)) return { status: "unavailable", reason: "binding_unknown" };
    let directory;
    if (env.TRIAGE_PILOT_JOURNAL_DIR !== undefined) {
      directory = env.TRIAGE_PILOT_JOURNAL_DIR;
      if (typeof directory !== "string" || !isAbsolute(directory)) return { status: "unavailable", reason: "journal_path_invalid" };
    } else {
      const state = env.XDG_STATE_HOME || join(env.HOME || homedir(), ".local", "state");
      if (!isAbsolute(state)) return { status: "unavailable", reason: "journal_path_invalid" };
      directory = join(state, "pilot", "own-work-journal");
    }
    const { createLineageJournal } = await import(pathToFileURL(join(pilot, "src", "lineage-journal.js")).href);
    let journal;
    try { journal = createLineageJournal(directory); } catch (err) { return { status: "unavailable", reason: err.code === "ENOENT" ? "journal_absent" : "journal_unreadable" }; }
    const names = readdirSync(directory).filter(n => /^[a-f0-9]{64}\.intent\.json$/.test(n));
    if (names.length > 10000) return { status: "unavailable", reason: "journal_scan_limit" };
    const matches = [];
    for (const name of names) {
      const fd = openSync(join(directory, name), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      let raw;
      try {
        const st = fstatSync(fd);
        if (!st.isFile() || st.uid !== process.getuid() || (st.mode & 0o077) || st.size > 1048576) throw Error("invalid intent");
        raw = JSON.parse(readFileSync(fd, "utf8"));
      } finally { closeSync(fd); }
      const id = raw?.body?.operation_id;
      if (typeof id !== "string" || createHash("sha256").update(id.toLowerCase()).digest("hex") + ".intent.json" !== name) throw Error("invalid intent locator");
      const record = await journal.load(id);
      if (record?.request?.convert !== true || record.request.issue !== ticket.id || record.request.board !== ticket.project || record.request.workspace !== binding.workspace) continue;
      const evidence = await migrationEvidence({ operationId: id, directory, ticket, workspace: binding.workspace, pilot });
      if (evidence.status === "recorded") matches.push(evidence);
    }
    if (matches.length === 1) return matches[0];
    return { status: "unavailable", reason: matches.length ? "ambiguous" : "no_matching_conversion" };
  } catch { return { status: "unavailable", reason: "journal_or_binding_unreadable" }; }
}

function uuid7() {
  const b = randomBytes(16); b.writeUIntBE(Date.now(), 0, 6); b[6] = (b[6] & 15) | 0x70; b[8] = (b[8] & 63) | 0x80;
  const h = b.toString("hex"); return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`;
}
function syncDir(dir) { const fd = openSync(dir, "r"); try { fsyncSync(fd); } finally { closeSync(fd); } }
// A write intent exists before Pilot is invoked; an interrupted/unknown attempt blocks a fresh ID.
export function reserveEstimate(ticket, points, root) {
  const dir = join(root, "own-work-intents"); mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = join(dir, createHash("sha256").update(`${ticket.project ?? ""}\0${ticket.id}`).digest("hex") + ".json");
  const intent = { version: 1, ref: ticket.ref, id: ticket.id, board: ticket.project ?? null, points, operation_id: uuid7() };
  let fd;
  try { fd = openSync(file, "wx", 0o600); } catch (e) { if (e.code === "EEXIST") return { pending: true, file }; throw e; }
  try { writeFileSync(fd, JSON.stringify(intent)); fsyncSync(fd); } finally { closeSync(fd); }
  syncDir(dir);
  return { intent, file, dir };
}
export function clearEstimate(reservation) { unlinkSync(reservation.file); syncDir(reservation.dir); }
export function pendingEstimate(ticket, root) {
  const file = join(root, "own-work-intents", createHash("sha256").update(`${ticket.project ?? ""}\0${ticket.id}`).digest("hex") + ".json");
  try { readFileSync(file); return true; } catch (e) { if (e.code === "ENOENT") return false; throw e; }
}
