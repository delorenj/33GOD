// Native provider readback, not filesystem permissions, authenticates a delivery declaration.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { hash, keyFor, ticketKey, validateObservation } from "./schema.mjs";
import { remainingBudget } from "./remote.mjs";

export function loadAuthority(ticket, env = process.env) {
  const result = spawnSync(process.execPath, [fileURLToPath(new URL("./native.mjs", import.meta.url))], {
    input: JSON.stringify(ticket), encoding: "utf8", timeout: remainingBudget(8_000), maxBuffer: 1_000_000, env,
  });
  if (result.error || result.status !== 0) throw new Error("native owner authority unavailable or refused");
  const native = JSON.parse(result.stdout);
  if (native.ok !== true) throw new Error("native owner authority unavailable");
  const authority = native.authority;
  if (ticketKey(authority.ticket) !== ticketKey(ticket) || authority.ticket.ref !== ticket.ref || authority.ticket.scope !== ticket.scope || authority.version !== 1 || authority.complete !== true || !Number.isSafeInteger(authority.generation) || authority.generation < 1) throw new Error("native authority identity/generation disagrees");
  if (authority.generation !== 1 || authority.targetPolicy !== "explicit-ref" || authority.exhaustive !== true || native.source?.kind !== "supervised-native-handoff") throw new Error("unsupported completion authority");
  validateObservation({ version: 1, producer: "native-owner", projectId: authority.projectId, scanId: "authority", observedAt: new Date().toISOString(), coverage: { complete: true }, ticket: authority.ticket, applicability: authority.applicability, obligations: authority.obligations.map(({ reviewedBy, reviewedEvidence, ...o }) => o) });
  if (authority.humanHold) throw new Error("native human hold prohibits completion");
  if (authority.applicability === "non-code" && authority.obligations.length) throw new Error("non-code must not conceal code obligations");
  if (authority.obligations.some((o) => o.mapping?.some((m) => m.provenance === "owner-reviewed") && (o.reviewedBy !== ticket.scope || !o.reviewedEvidence))) throw new Error("rewrite lacks native owner's reviewed evidence");
  if (authority.applicability !== "code" && (!authority.allowance || authority.allowance.issuer !== ticket.scope || authority.allowance.allowedOutcome !== "completed" || !authority.allowance.evidence)) throw new Error("missing authenticated terminal allowance");
  if (authority.localOnly) throw new Error("local-only is not an accepted completion handoff");
  const provenance = { issuer: native.issuer, comment: native.comment, source: native.source ?? { kind: "native-owner-declaration" }, manifest: native.manifest, registryDigest: native.registryDigest };
  const material = { ...authority, obligations: authority.obligations.map(({ repoPath, remoteName, ...o }) => o).sort((a, b) => keyFor(a).localeCompare(keyFor(b))) };
  // Relocation is a locator change, not a new candidate or a new review input.
  const materialProvenance = { issuer: provenance.issuer, source: provenance.source, manifest: { projectId: native.manifest.projectId, digest: native.manifest.digest }, registryDigest: provenance.registryDigest };
  return { authority, provenance, digest: hash(JSON.stringify({ authority: material, provenance: materialProvenance })) };
}
export function assertAuthorized(observation, authority) {
  const expected = authority.obligations.map(keyFor).sort();
  const received = observation.obligations.map(keyFor).sort();
  if (expected.length !== received.length || expected.some((v, i) => v !== received[i]) || new Set(expected).size !== expected.length) throw new Error("missing, duplicate or unauthorized owned candidate obligation");
  if (observation.applicability !== authority.applicability || observation.projectId !== authority.projectId) throw new Error("project or applicability disagrees with native authority");
  for (const o of observation.obligations) {
    const a = authority.obligations.find((item) => keyFor(item) === keyFor(o));
    if (o.owner !== a.owner || o.base !== a.base || JSON.stringify(o.mapping ?? null) !== JSON.stringify(a.mapping ?? null)) throw new Error("base, mapping or owner disagrees with native authority");
  }
}
