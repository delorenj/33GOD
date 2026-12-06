// EXPERIMENTAL / REJECTED: preserved for repair, never completion authority.
// Native runtime owner acceptance, target policy and exhaustive obligations are
// not provided by the maintained journal interfaces. Environment is not identity.
import { mkdirSync, openSync, writeFileSync, readFileSync, closeSync, fsyncSync, renameSync } from "node:fs";
import { dirname, join } from "node:path";
import { randomUUID } from "node:crypto";
import { stateDir } from "../journal.mjs";
import { acquireLock } from "../lock.mjs";
import { hash, identity, keyFor, ticketKey, validateObservation } from "./schema.mjs";
import { gatewayRun, supervisedEvidence } from "./supervision.mjs";

export const handoffPath = (ticket, env = process.env) => join(stateDir(env), "delivery", "handoffs", `${ticketKey(ticket)}.json`);
function validate(v) {
  if (v?.schema !== "krebs.delivery.handoff.v1" || v.version !== 1 || v.complete !== true || !v.ticket || !v.run?.commandId || !v.supervisor?.session || !Number.isSafeInteger(v.supervisor.generation) || !Array.isArray(v.workers) || !Array.isArray(v.reviews) || v.generation !== 1 || !v.authority || v.authority.generation !== v.generation || v.authority.complete !== true || v.authority.version !== 1) throw new Error("invalid or incomplete supervised handoff");
  identity(v.ticket);
  const a = v.authority;
  if (ticketKey(a.ticket) !== ticketKey(v.ticket) || a.ticket.ref !== v.ticket.ref || a.ticket.scope !== v.ticket.scope || a.projectId !== v.projectId || a.localOnly || a.humanHold || a.targetPolicy !== "explicit-ref" || a.exhaustive !== true) throw new Error("handoff policy, owner, scope or completeness disagrees");
  validateObservation({ version: 1, producer: "supervised-native", projectId: a.projectId, scanId: "handoff", observedAt: new Date().toISOString(), coverage: { complete: true }, ticket: a.ticket, applicability: a.applicability, obligations: a.obligations.map(({ reviewedBy, reviewedEvidence, ...o }) => o) });
  if (a.applicability === "non-code" && a.obligations.length) throw new Error("non-code cannot conceal code");
  if (a.applicability !== "code" && (!a.allowance || a.allowance.issuer !== v.ticket.scope || a.allowance.allowedOutcome !== "completed" || !a.allowance.evidence)) throw new Error("missing explicit terminal allowance");
  if (a.obligations.some((o) => o.mapping?.some((m) => m.provenance === "owner-reviewed") && (o.reviewedBy !== v.ticket.scope || !o.reviewedEvidence))) throw new Error("rewrite mapping lacks owner review");
  const material = hash(JSON.stringify({ ticket: v.ticket, projectId: v.projectId, generation: v.generation, run: v.run, authority: a }));
  if (v.material !== material) throw new Error("handoff material digest disagrees");
  if (Object.keys(v).some((k) => !["schema", "version", "complete", "ticket", "run", "supervisor", "workers", "reviews", "generation", "authority", "projectId", "material"].includes(k))) throw new Error("unknown handoff field");
  return v;
}
export function readHandoff(ticket, env = process.env, accepting = false) {
  throw new Error("completion prerequisite NOT READY: accepted native owner interface unavailable");
  // Preserve rejected readback mechanics; no stored v1 file can become authority.
  identity(ticket);
  const v = validate(JSON.parse(readFileSync(handoffPath(ticket, env), "utf8")));
  if (ticketKey(v.ticket) !== ticketKey(ticket) || v.ticket.ref !== ticket.ref || v.ticket.scope !== ticket.scope) throw new Error("handoff identity disagrees");
  const run = gatewayRun(v.ticket.scope, v.run.commandId, ticket, env);
  if (run.dispatchId !== v.run.dispatchId || run.envelopeDigest !== v.run.envelopeDigest || run.startedEvent !== v.run.startedEvent) throw new Error("native dispatch generation disagrees");
  const { state, ...stableRun } = run;
  const evidence = supervisedEvidence(v.ticket.scope, run, ticket, v, { accepting, env });
  return { handoff: v, run: stableRun, evidence };
}
export function acceptHandoff(value, env = process.env) {
  throw new Error("completion prerequisite NOT READY: accepted native owner interface unavailable");
  // Preserve rejected write mechanics, but never trust submitted flags or env.
  const v = validate(value);
  // Re-check the read-only native journals before *and* under the tick lock.
  const run = gatewayRun(v.ticket.scope, v.run.commandId, v.ticket, env);
  if (run.state !== "started" || run.dispatchId !== v.run.dispatchId || run.envelopeDigest !== v.run.envelopeDigest || run.startedEvent !== v.run.startedEvent) throw new Error("native run cannot accept this handoff");
  supervisedEvidence(v.ticket.scope, run, v.ticket, v, { accepting: true, env });
  const lock = acquireLock(join(stateDir(env), "tick.lock"));
  if (!lock) throw new Error("native lifecycle busy");
  try {
    const path = handoffPath(v.ticket, env);
    let old;
    try { old = readFileSync(path); } catch (err) { if (err.code !== "ENOENT") throw err; }
    const bytes = Buffer.from(JSON.stringify(v));
    if (old) {
      if (!old.equals(bytes)) throw new Error("handoff generation already accepted; preserve old authority");
      readHandoff(v.ticket, env);
      return { replay: true, path, sha256: hash(bytes), handoff: v };
    }
    // Check the operation and child results again within the lifecycle fence.
    const latest = gatewayRun(v.ticket.scope, v.run.commandId, v.ticket, env);
    if (latest.state !== "started" || latest.dispatchId !== run.dispatchId) throw new Error("run changed during handoff acceptance");
    supervisedEvidence(v.ticket.scope, latest, v.ticket, v, { accepting: true, env });
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    const tmp = `${path}.${randomUUID()}.tmp`;
    const fd = openSync(tmp, "wx", 0o600);
    try { writeFileSync(fd, bytes); fsyncSync(fd); } finally { closeSync(fd); }
    renameSync(tmp, path);
    const parent = openSync(dirname(path), "r");
    try { fsyncSync(parent); } finally { closeSync(parent); }
    return { replay: false, path, sha256: hash(bytes), handoff: v };
  } finally { lock.release(); }
}
