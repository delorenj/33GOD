// Adapter for Pilot's numeric own-work interface. Workflow sizes never pass here.
import { createHash, randomBytes } from "node:crypto";
import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { pilotDir } from "./deps.mjs";
import { OWN_WORK_POINTS } from "./triage-size.mjs";

const validText = (s) => typeof s === "string" && s.trim().length > 0;
const validPoint = (w) => w?.status === "set" && OWN_WORK_POINTS.includes(w.points) && validText(w.point);
export function classifyOwnWork(ticket) {
  const w = ticket?.own_work;
  if (validPoint(w)) return { status: "set", points: w.points, point: w.point, warning: w.points === 21 ? "21 points: consider splitting the work" : null };
  if (w?.status === "unset" && w.points === null && w.point === null) return { status: "unset", points: null };
  const legacy = typeof ticket?.size === "string" && ["XS", "S", "M", "L", "XL", "XXL"].includes(ticket.size);
  return { status: legacy ? "legacy" : "unknown", points: null };
}

// Structural estimate of implementation work, not a mapping from workflow budget.
export function proposeOwnWork(ticket) {
  const text = String(ticket.description_text ?? "");
  const n = text.split(/\r?\n/).filter(line => /^\s*(?:[-*+]\s+|\d+[.)]\s+)\S/.test(line)).length;
  const children = Array.isArray(ticket.sub_issues) ? ticket.sub_issues.length : 0;
  const points = children >= 8 ? 21 : children >= 5 ? 13 : children >= 3 ? 8 : children >= 2 || text.length > 5000 ? 5 : n >= 6 || text.length > 2000 ? 3 : text.length < 150 && n <= 1 ? 1 : 2;
  return { points, warning: points === 21 ? "21 points: consider splitting the work" : null, basis: "structural own-work estimate" };
}

export function confirmOwnWork(result, ticket, requested, operationId) {
  const d = result?.document, e = d?.estimate, w = d?.own_work, r = d?.own_work_write;
  if (result?.status !== 0 || result.signal || result.error || d?.ok !== true || !validText(ticket?.ref) || !validText(ticket?.id) || e?.ref !== ticket.ref || e?.id !== ticket.id || e.if_unset !== true || !validPoint(w) || r?.status !== "reported" || r.operation_id !== operationId || r.issue_id !== ticket.id || !validText(r.actor_member_uuid) || !validText(r.result?.point) || r.result.point !== w.point || String(r.result.value) !== String(w.points)) return null;
  if (r.outcome === "applied_reported" && r.previous?.point === null && w.points === requested && e.changed === true) return { ...w, source: "written", warning: w.points === 21 ? "21 points: consider splitting the work" : null };
  if (r.outcome === "unchanged_reported" && e.changed === false && r.previous?.point === r.result.point && String(r.previous?.value) === String(r.result.value)) return { ...w, source: "existing", warning: w.points === 21 ? "21 points: consider splitting the work" : null };
  return null;
}

export async function migrationEvidence({ operationId, directory, ticket, workspace, pilot = pilotDir() }) {
  if (!operationId || !directory) return { status: "unavailable" };
  try {
    const { createLineageJournal } = await import(pathToFileURL(join(pilot, "src", "lineage-journal.js")).href);
    const { lineageIntentDigest } = await import(pathToFileURL(join(pilot, "src", "lineage-adapter.js")).href);
    const journal = createLineageJournal(directory), record = await journal.load(operationId), receipt = await journal.phase(operationId, "provider");
    const q = record?.request, plan = q?.evidence;
    if (!q || record.payload_sha256 !== lineageIntentDigest(q)) return { status: "unavailable" };
    if (q.convert !== true || q.operation_id !== operationId || q.issue !== ticket.id || q.board !== ticket.project || q.workspace !== workspace || plan?.issue !== ticket.id || plan?.board !== q.board || plan?.workspace !== q.workspace || plan?.previous?.point !== q.previous_point || plan?.points !== q.points || !validText(plan?.evidence?.updated_at) || receipt?.status !== "reported" || receipt?.outcome !== "applied_reported" || receipt.issue_id !== ticket.id || receipt.operation_id !== operationId || receipt.previous?.point !== q.previous_point || receipt.result?.point !== ticket.own_work?.point || String(receipt.result?.value) !== String(ticket.own_work?.points)) return { status: "unavailable" };
    return { status: "recorded", operation_id: operationId, previous: plan.previous, points: q.points, updated_at: plan.evidence.updated_at };
  } catch { return { status: "unavailable" }; }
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
