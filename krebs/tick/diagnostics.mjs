// Failure receipts deliberately carry no provider messages, bodies, URLs or headers.
// A short classification plus the provider's numeric HTTP status is enough to
// distinguish an access failure from an unknown transport failure without copying secrets.
const SAFE_CODES = new Set(["request_timeout", "read_only", "ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "ENOTFOUND", "EAI_AGAIN"]);

export function failureDiagnostic(operation, err) {
  const status = Number.isInteger(err?.status) && err.status >= 100 && err.status <= 599 ? err.status : null;
  const code = SAFE_CODES.has(err?.code) ? err.code : null;
  return { operation, status, code, error: status ? "http_error" : code ? "classified_error" : "unknown_error" };
}

// Pilot may replace an agent-session key on a GET 403; never let a diagnostic
// invoke that fallback or claim the post-fallback actor was the earlier actor.
export async function observeIdentity(plane, { timeoutMs = 1500 } = {}) {
  if (!plane || typeof plane.me !== "function" || (plane.agentKey && !plane.fellBack)) return { status: "unknown" };
  let timer;
  try {
    const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve(null), timeoutMs); });
    const user = await Promise.race([Promise.resolve().then(() => plane.me()).catch(() => null), timeout]);
    const id = typeof user?.id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(user.id) ? user.id : null;
    if (!id) return { status: "unknown" };
    const name = typeof user.display_name === "string" && /^[\p{L}\p{M} .'-]{1,80}$/u.test(user.display_name) ? user.display_name : null;
    return { status: "known", id, ...(name ? { display_name: name } : {}) };
  } catch {
    return { status: "unknown" };
  } finally {
    clearTimeout(timer);
  }
}
