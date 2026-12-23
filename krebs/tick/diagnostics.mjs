// Failure receipts deliberately carry no provider messages, bodies, URLs or headers.
// A short classification plus the provider's numeric HTTP status is enough to
// distinguish an access failure from an unknown transport failure without copying secrets.
const SAFE_CODES = new Set(["request_timeout", "read_only", "ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "ENOTFOUND", "EAI_AGAIN"]);

export function failureDiagnostic(operation, err) {
  const status = Number.isInteger(err?.status) && err.status >= 100 && err.status <= 599 ? err.status : null;
  const code = SAFE_CODES.has(err?.code) ? err.code : null;
  return { operation, status, code, error: status ? "http_error" : code ? "classified_error" : "unknown_error" };
}
