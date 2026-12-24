// Pure resolution for r3 append-only native-session binding assertions.
// This module does not write authority state or infer native identity/turn order.

const TIERS = Object.freeze({ explicit: 1, correction: 1, late_repair: 1, dispatch: 2, claim: 2, inherited: 3, match: 4 });
const HARNESSES = new Set(["claude", "codex", "hermes", "opencode", "pi"]);

/** The process incarnation is pid:start-time; IDs may themselves contain colons. */
export function parseBindingKey(key) {
  if (typeof key !== "string") return null;
  const split = key.indexOf(":");
  const harness = key.slice(0, split);
  if (split < 1 || !HARNESSES.has(harness)) return null;
  const rest = key.slice(split + 1);
  if (rest.endsWith(":uncertified")) {
    const native_session_id = rest.slice(0, -":uncertified".length);
    return native_session_id ? { harness, native_session_id, session_incarnation: "uncertified" } : null;
  }
  const match = /^(.*):([1-9][0-9]*):([^:\s]+)$/.exec(rest);
  if (!match || !match[1]) return null;
  return { harness, native_session_id: match[1], session_incarnation: `${match[2]}:${match[3]}` };
}

/** Resolve one certified turn as of a retained binding revision.
 * `rows` must be one key's complete, authoritative history, not a projection.
 * An absent or uncertified turn does not fall back to timestamps or row order.
 */
export function resolveBinding({ binding_key, turn, as_of_binding_rev }, rows) {
  const identity = parseBindingKey(binding_key);
  if (!identity) return { status: "unknown", reason: "unsupported_identity" };
  if (identity.session_incarnation === "uncertified") return { status: "unknown", reason: "uncertified_identity" };
  if (!Number.isSafeInteger(turn) || turn < 1) return { status: "unknown", reason: "uncertified_turn" };
  if (!Array.isArray(rows)) return { status: "unknown", reason: "history_unavailable" };
  const revisions = new Set();
  for (const row of rows) {
    if (!row || row.binding_key !== binding_key || !Number.isSafeInteger(row.binding_rev) || row.binding_rev < 1 || revisions.has(row.binding_rev) || !Object.hasOwn(TIERS, row.source) || !Number.isSafeInteger(row.from_turn) || row.from_turn < 1 || (row.to_turn !== null && (!Number.isSafeInteger(row.to_turn) || row.to_turn <= row.from_turn)) || (row.ticket_key !== null && (typeof row.ticket_key !== "string" || !row.ticket_key))) return { status: "unknown", reason: "invalid_history" };
    revisions.add(row.binding_rev);
  }
  const head = Math.max(0, ...revisions);
  if (as_of_binding_rev !== undefined && (!Number.isSafeInteger(as_of_binding_rev) || as_of_binding_rev < 0)) return { status: "unknown", reason: "invalid_binding_revision" };
  const at = as_of_binding_rev ?? head;
  if (at > head) return { status: "pending", reason: "binding_revision_not_committed" };
  const candidates = rows.filter((r) => r.binding_rev <= at && r.from_turn <= turn && (r.to_turn === null || turn < r.to_turn));
  candidates.sort((a, b) => TIERS[a.source] - TIERS[b.source] || b.binding_rev - a.binding_rev);
  const row = candidates[0];
  if (!row) return { status: "unbound", ticket_key: null };
  const result = { ticket_key: row.ticket_key, source: row.source, binding_rev: row.binding_rev, from_turn: row.from_turn, to_turn: row.to_turn, evidence: row.evidence };
  // A null explicit assertion represents conflicting unordered tier-1 intent.
  if (row.ticket_key === null && row.source === "explicit") return { status: "unknown", reason: "conflicting_explicit_intent", ...result };
  return { status: row.ticket_key === null ? "unbound" : "bound", ...result };
}
