// Canonical JSON, payload hashes and deterministic ids for the lineage
// authority (contract krebs-i19-authority/3, sections 1.1 and 4).

import { createHash } from "node:crypto";

export const CONTRACT = "krebs-i19-authority/3";

/** JSON with object keys sorted recursively and no whitespace. */
export function canonicalJson(value) {
  return JSON.stringify(sortDeep(value));
}

function sortDeep(value) {
  if (Array.isArray(value)) return value.map((v) => (v === undefined ? null : sortDeep(v)));
  if (value && typeof value === "object") {
    const out = {};
    for (const k of Object.keys(value).sort()) {
      if (value[k] !== undefined) out[k] = sortDeep(value[k]);
    }
    return out;
  }
  return value;
}

export function sha256Hex(text) {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

/**
 * payload_sha256 for a request: sha256 of the canonical JSON of the request
 * with `principal` and `payload_sha256` removed. Every language computes it the
 * same way; `krebs authority payload-hash` prints it for a request on stdin.
 */
export function payloadSha256(request) {
  const { principal: _p, payload_sha256: _h, ...rest } = request ?? {};
  return sha256Hex(canonicalJson(rest));
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (s) => typeof s === "string" && UUID_RE.test(s);

function uuidBytes(uuid) {
  return Buffer.from(uuid.replace(/-/g, ""), "hex");
}

function bytesToUuid(b) {
  const h = b.toString("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

/** RFC 4122 name-based UUID, version 5 (SHA-1). */
export function uuid5(namespace, name) {
  const hash = createHash("sha1").update(uuidBytes(namespace)).update(Buffer.from(name, "utf8")).digest();
  const b = Buffer.from(hash.subarray(0, 16));
  b[6] = (b[6] & 0x0f) | 0x50;
  b[8] = (b[8] & 0x3f) | 0x80;
  return bytesToUuid(b);
}

// RFC 4122 DNS namespace; NS_KREBS is fixed forever because event ids derive from it.
const NS_DNS = "6ba7b810-9dad-11d1-80b4-00c04fd430c8";
export const NS_KREBS = uuid5(NS_DNS, "krebs.33god.delo.sh");

/** outbox.event_id = uuid5(NS_KREBS, operation_id || ':' || type) */
export const eventId = (operationId, type) => uuid5(NS_KREBS, `${operationId}:${type}`);

export const WORKSPACE_KEY_RE = /^plane:[^:\s]+$/;
export const TICKET_KEY_RE = /^plane:[^:\s]+:[^:\s]+$/;
export const workspaceOfTicket = (ticketKey) => ticketKey.split(":").slice(0, 2).join(":");
