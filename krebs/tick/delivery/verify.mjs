// Pure verification path: no Worktrunk integration/removal, lifecycle turns or provider writes.
import { readFileSync } from "node:fs";
import { hash, keyFor, ticketKey, validateRequest, validateObservation } from "./schema.mjs";
import { loadAuthority, assertAuthorized } from "./authority.mjs";
import { loadRecord, snapshotPath } from "./store.mjs";
import { prove, deadline } from "./remote.mjs";

const refusal = (reason, detail, item = null, ticket = null) => ({ version: 1, ok: false, reason, detail, recovery: { item, owner: "krebs-tick", nextAction: ticket ? `krebs status --board ${ticket.board} --ticket ${ticket.ref} --json` : "krebs delivery verify --input ABSOLUTE_REQUEST_JSON_PATH --json" }, integrated: false, deployed: "unknown", storePublished: "unknown" });
export function verify(request, env = process.env) {
  validateRequest(request);
  deadline(40_000);
  if (request.operation === "create" || !request.ticket.ticket) return refusal("PRECREATE_UNBOUND", "completed creation needs an existing native ticket");
  let record, owner, digest, provenance;
  try {
    ({ authority: owner, digest, provenance } = loadAuthority(request.ticket, env));
    record = loadRecord(request.ticket, env);
  } catch (err) { return refusal("AUTHORITY_UNKNOWN", err.message, `delivery:${ticketKey(request.ticket)}`, request.ticket); }
  const id = record.item;
  if (record.ticket.ref !== request.ticket.ref || record.ticket.scope !== request.ticket.scope || record.authorityDigest !== digest || record.generation !== owner.generation) return refusal("GENERATION_CHANGED", "identity, authority digest or generation changed", id, request.ticket);
  if (owner.humanHold) return refusal("APPLICABILITY_UNKNOWN", "protected native outcome", id, request.ticket);
  let observation;
  try {
    observation = validateObservation(JSON.parse(readFileSync(snapshotPath(record.snapshot, env), "utf8")));
    assertAuthorized(observation, owner);
    if (JSON.stringify(record.obligations) !== JSON.stringify(observation.obligations.map(keyFor).sort())) throw new Error("snapshot/record obligations differ");
    if (owner.humanHold || (owner.localOnly && owner.applicability !== "owner-exception")) throw new Error("protected owner hold");
  } catch (err) { return refusal("APPLICABILITY_UNKNOWN", err.message, id, request.ticket); }
  const proofs = [];
  const proofObligations = owner.applicability === "owner-exception" ? [] : observation.obligations;
  for (const o of proofObligations) {
    try {
      const a = owner.obligations.find((v) => keyFor(v) === keyFor(o));
      if (!a) throw new Error("missing owned obligation");
      proofs.push(prove({ ...o, repoPath: a.repoPath, remoteName: a.remoteName }, a));
    } catch (err) { return refusal("REMOTE_UNPROVEN", err.message, id, request.ticket); }
  }
  try {
    const end = loadRecord(request.ticket, env);
    const reread = loadAuthority(request.ticket, env);
    if (end.generation !== record.generation || end.snapshot !== record.snapshot || end.authorityDigest !== record.authorityDigest || reread.digest !== digest) throw new Error("authority changed during verification");
    // Revalidate every remote ref after all obligations: an earlier proof must
    // not become stale while a later repository is checked.
    for (const [i, o] of proofObligations.entries()) {
      const a = owner.obligations.find((v) => keyFor(v) === keyFor(o));
      const current = prove({ ...o, repoPath: a.repoPath, remoteName: a.remoteName }, a);
      if (current.target !== proofs[i].target) throw new Error("remote target drifted during verification");
    }
    const finalAuthority = loadAuthority(request.ticket, env);
    if (finalAuthority.digest !== digest || loadRecord(request.ticket, env).snapshot !== record.snapshot) throw new Error("authority changed during final remote check");
  } catch (err) { return refusal("GENERATION_CHANGED", err.message, id, request.ticket); }
  const integrated = ["code", "mixed"].includes(owner.applicability);
  const recovery = `krebs status --board ${request.ticket.board} --ticket ${request.ticket.ref} --json`;
  return { version: 1, ok: true, reason: integrated ? "INTEGRATED" : "ALLOWED_OUTCOME", verificationId: hash(JSON.stringify([request, record.generation, record.snapshot, proofs])), request, applicability: owner.applicability, allowance: owner.allowance ?? null, authority: provenance, record: { item: id, generation: record.generation, snapshot: record.snapshot, snapshotReference: `delivery/snapshots/${record.snapshot}.json`, ticket: record.ticket, obligations: record.obligations }, obligations: owner.obligations, recovery: { item: id, owner: "krebs-tick", nextAction: recovery }, proofs, integrated, deployed: "unknown", storePublished: "unknown", verifiedAt: new Date().toISOString() };
}
