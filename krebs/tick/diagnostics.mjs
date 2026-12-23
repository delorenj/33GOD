// Failure receipts deliberately carry no provider messages, bodies, URLs or headers.
// A short classification plus the provider's numeric HTTP status is enough to
// distinguish an access failure from an unknown transport failure without copying secrets.
const SAFE_CODES = new Set(["request_timeout", "read_only", "ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "ENOTFOUND", "EAI_AGAIN"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function observeFailureActor(plane, failedRequest) {
  const unknown = { status: "UNKNOWN", actor: null, failedRequestActor: "UNKNOWN" };
  try {
    if (typeof plane?.observeNativeActor !== "function") return unknown;
    const result = await plane.observeNativeActor({ failedRequest, timeoutMs: 2000 });
    if (result?.status !== "OBSERVED" || typeof result.actor?.id !== "string" || !UUID.test(result.actor.id)) return unknown;
    return { status: "OBSERVED", actor: { id: result.actor.id }, failedRequestActor: result.failedRequestActor === "OBSERVED_ACTOR" ? "OBSERVED_ACTOR" : "UNKNOWN" };
  } catch {
    return unknown;
  }
}

export function failureDiagnostic(operation, err) {
  const status = Number.isInteger(err?.status) && err.status >= 100 && err.status <= 599 ? err.status : null;
  const code = SAFE_CODES.has(err?.code) ? err.code : null;
  return { operation, status, code, error: status ? "http_error" : code ? "classified_error" : "unknown_error" };
}
