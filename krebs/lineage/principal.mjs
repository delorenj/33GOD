// Principal and operator checks (contract krebs-i19-authority/3, section 3).
//
// A principal is {agent_id, plane_member_uuid}. agent_id must be an agent in
// ~/.hermes/agents-registry.yaml. When the agent's enrolled Plane member is
// known (authority-identities.json beside the store, or opts.identities), the
// member UUID must equal it. The operator is never a self-declared flag: an
// `operator` principal, and every operator-only change, needs evidence from a
// Plane activity record or webhook whose actor is a configured operator member.

import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { canonicalJson } from "./canonical.mjs";

export const OPERATOR_AGENT_ID = "operator";
export const OPERATOR_EVIDENCE_SOURCES = new Set(["plane_activity", "plane_webhook"]);

export const defaultRegistryPath = (env = process.env) => env.KREBS_AUTHORITY_REGISTRY || join(homedir(), ".hermes", "agents-registry.yaml");

/** Agent ids: the keys directly under the top-level `agents:` map. No yaml dependency. */
export function registryAgentIds(text) {
  const ids = new Set();
  let inAgents = false;
  let indent = null;
  for (const line of text.split("\n")) {
    if (/^\S/.test(line)) {
      inAgents = /^agents:\s*(#.*)?$/.test(line);
      indent = null;
      continue;
    }
    if (!inAgents) continue;
    const m = /^( +)([A-Za-z0-9_.-]+|"[^"]+"|'[^']+'):\s*(#.*)?$/.exec(line);
    if (!m) continue;
    if (indent === null) indent = m[1].length;
    if (m[1].length === indent) ids.add(m[2].replace(/^["']|["']$/g, ""));
  }
  return ids;
}

export function loadRegistryIds(path) {
  try {
    return registryAgentIds(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
}

export function loadIdentities(path) {
  if (!existsSync(path)) return {};
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8"));
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export const principalString = (p) => canonicalJson({ agent_id: p.agent_id, plane_member_uuid: p.plane_member_uuid });

export function validPrincipalShape(p) {
  return p && typeof p === "object" && typeof p.agent_id === "string" && p.agent_id && typeof p.plane_member_uuid === "string" && p.plane_member_uuid;
}

/** Evidence proves an operator action: a Plane activity record or webhook by a configured operator member. */
export function operatorEvidence(evidence, operators) {
  return Boolean(evidence && OPERATOR_EVIDENCE_SOURCES.has(evidence.source) && evidence.actor_member_uuid && operators.has(evidence.actor_member_uuid));
}

/** Returns null when the principal is acceptable, otherwise a refusal reason. */
export function principalRefusal(principal, evidence, { registry, identities, operators }) {
  if (principal.agent_id === OPERATOR_AGENT_ID) {
    if (!operators.has(principal.plane_member_uuid)) return "principal_unverified";
    if (!operatorEvidence(evidence, operators) || evidence.actor_member_uuid !== principal.plane_member_uuid) return "principal_unverified";
    return null;
  }
  if (!registry) return "registry_unreadable";
  if (!registry.has(principal.agent_id)) return "principal_unknown";
  if (operators.has(principal.plane_member_uuid)) return "principal_mismatch"; // an agent never acts as the operator's member
  const enrolled = identities?.[principal.agent_id];
  if (!enrolled) return "principal_unenrolled"; // fail closed: no enrolled Plane identity, no write (section 3)
  if (enrolled !== principal.plane_member_uuid) return "principal_mismatch";
  return null;
}
