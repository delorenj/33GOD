// Strict v1 delivery wire format. Inventory is an observation, never a ticket or Git authority.
import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { isAbsolute } from "node:path";

export const VERSION = 1;
export const OID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const REF = /^refs\/heads\/[A-Za-z0-9][A-Za-z0-9._/-]*$/;
const URL = /^(?:https:\/\/[A-Za-z0-9.-]+\/[A-Za-z0-9._/-]+|ssh:\/\/[A-Za-z0-9@.:-]+\/[A-Za-z0-9._/-]+|[A-Za-z0-9._-]+@[A-Za-z0-9.-]+:[A-Za-z0-9._/-]+|file:\/\/\/[^\s]+)$/;
const plain = (v) => v && typeof v === "object" && !Array.isArray(v);
const text = (v) => typeof v === "string" && v.length > 0 && v.length < 500 && !/[\r\n\0]/.test(v);
const fail = (why) => { throw Object.assign(new Error(why), { usage: true }); };
export const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
export function readJson(path) {
  if (!isAbsolute(path)) fail("input path must be absolute");
  const stat = statSync(path);
  if (!stat.isFile() || stat.size > 1_000_000) fail("input must be a regular file up to 1 MB");
  const bytes = readFileSync(path);
  if (bytes.length > 1_000_000) fail("input exceeds 1 MB");
  return { bytes, value: JSON.parse(bytes) };
}
export function identity(v) {
  if (!plain(v) || v.provider !== "plane" || !text(v.instance) || !text(v.workspace) || !/^[0-9a-f-]{36}$/i.test(v.board) || !/^[0-9a-f-]{36}$/i.test(v.ticket) || !text(v.ref) || !text(v.scope)) fail("invalid native ticket identity");
  return v;
}
export function validateObservation(v) {
  if (!plain(v) || v.version !== VERSION || !text(v.producer) || !text(v.projectId) || !text(v.scanId) || !text(v.observedAt) || !plain(v.coverage) || v.coverage.complete !== true) fail("invalid or incomplete observation v1");
  identity(v.ticket);
  const allowed = new Set(["version", "producer", "projectId", "scanId", "observedAt", "coverage", "ticket", "applicability", "obligations"]);
  if (Object.keys(v).some((k) => !allowed.has(k))) fail("unexpected observation field");
  if (Object.keys(v.ticket).some((k) => !["provider", "instance", "workspace", "board", "ticket", "ref", "scope"].includes(k))) fail("unexpected ticket field");
  if (!Array.isArray(v.obligations) || v.obligations.length > 32 || (["code", "mixed"].includes(v.applicability) && !v.obligations.length)) fail("missing or excessive obligations");
  for (const o of v.obligations) {
    if (!plain(o) || !URL.test(o.repository) || !URL.test(o.targetRepository) || !REF.test(o.targetRef) || !OID.test(o.candidate) || !OID.test(o.base) || !isAbsolute(o.repoPath ?? "") || !text(o.owner) || !/^[A-Za-z0-9._-]+$/.test(o.remoteName ?? "")) fail("invalid qualified candidate/target obligation");
    if (o.repository !== o.targetRepository) fail("cross-repository target requires explicit native mapping (unsupported in v1)");
    if (Object.keys(o).some((k) => !["repository", "targetRepository", "targetRef", "candidate", "base", "repoPath", "owner", "remoteName", "mapping"].includes(k))) fail("unexpected obligation field");
    if (o.mapping !== undefined && (!Array.isArray(o.mapping) || !o.mapping.every((m) => plain(m) && OID.test(m.original) && OID.test(m.landed) && ["cherry-pick-x", "owner-reviewed"].includes(m.provenance) && Object.keys(m).every((k) => ["original", "landed", "provenance"].includes(k))))) fail("invalid rewrite mapping");
  }
  if (new Set(v.obligations.map(keyFor)).size !== v.obligations.length) fail("duplicate candidate/target obligation");
  if (!Number.isFinite(Date.parse(v.observedAt))) fail("invalid observation timestamp");
  if (!["code", "non-code", "mixed", "owner-exception"].includes(v.applicability)) fail("explicit applicability is required");
  return v;
}
export function validateRequest(v) {
  if (!plain(v) || v.version !== VERSION || !plain(v.ticket) || !text(v.operation) || !text(v.destinationGroup) || !["completed"].includes(v.destinationGroup)) fail("invalid completed verification request");
  if (v.operation !== "create") identity(v.ticket);
  if (Object.keys(v).some((k) => !["version", "ticket", "operation", "destinationGroup"].includes(k)) || Object.keys(v.ticket).some((k) => !["provider", "instance", "workspace", "board", "ticket", "ref", "scope"].includes(k))) fail("unexpected verification field");
  return v;
}
export function keyFor(o) { return hash(JSON.stringify([o.repository, o.candidate, o.targetRepository, o.targetRef])); }
export function ticketKey(ticket) { return hash(JSON.stringify([ticket.provider, ticket.instance, ticket.workspace, ticket.board, ticket.ticket])); }
