// EXPERIMENTAL / REJECTED completion adapter, always refuses.
// Observation intake is the only shipped delivery entry point. Retain the
// unique native checks below without treating journal joins as acceptance.
import { spawnSync } from "node:child_process";
import { readFileSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { loadBloodbank, loadPlane } from "../deps.mjs";
import { readHandoff } from "./handoff.mjs";
import { scopesFromRegistry } from "../registry.mjs";
import { hash, identity } from "./schema.mjs";

function commonDir(path) {
  const result = spawnSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: path, encoding: "utf8", timeout: 2000, maxBuffer: 4096 });
  if (result.error || result.status !== 0) throw new Error("registered repository is unavailable");
  return realpathSync(result.stdout.trim());
}
export async function readNativeAuthority(ticket) {
  identity(ticket);
  throw new Error("completion prerequisite NOT READY: native accepted obligation/owner interface unavailable");
  // Rejected implementation retained below for bounded repair, not activation.
  // No cache or write-capable provider path participates in this query.
  process.env.PILOT_READ_ONLY = "1";
  process.env.PLANE_META_CACHE_TTL_S = "0";
  process.env.PLANE_RECENT_CACHE_TTL_S = "0";
  process.env.PLANE_READ_MAX_ATTEMPTS = "1";
  const bb = loadBloodbank();
  const registryPath = bb.registry.hermesRegistryPath();
  const registryBefore = hash(readFileSync(registryPath));
  const registry = await bb.registry.loadHermesRegistry(registryPath);
  const scopes = scopesFromRegistry(registry, { activation: bb.registry.bloodbankActivation, defaultWorkspace: "33god" }).scopes;
  const scope = scopes.find((s) => s.agentId === ticket.scope && s.boardId === ticket.board && s.workspace === ticket.workspace);
  if (!scope?.projectPath) throw new Error("ticket has no registered native scope");
  const { plane, base } = await loadPlane();
  if (base.replace(/\/+$/, "") !== ticket.instance.replace(/\/+$/, "")) throw new Error("provider instance disagrees with native Pilot binding");
  const issue = await plane.issue(ticket.ticket, ticket.workspace, ticket.board);
  if (issue.id !== ticket.ticket || issue.project !== ticket.board || issue.deleted_at) throw new Error("native ticket identity disagrees");
  const labelRows = await plane.collection("labels", ticket.workspace, ticket.board);
  const labelMap = new Map(labelRows.map((l) => [l.id, l.name]));
  if (!Array.isArray(issue.labels)) throw new Error("native hold labels unavailable");
  const labels = issue.labels.map((l) => typeof l === "string" ? labelMap.get(l) : l.name);
  if (labels.some((l) => !l)) throw new Error("native hold labels incomplete");
  if (labels.some((l) => ["lifecycle:human", "lifecycle:blocked", "lifecycle:needs-input", "agent:failed"].includes(l))) throw new Error("native ticket is held");
  const route = bb.fleet.resolveFleetAgentForBoard(registry, ticket.board, null, labels);
  if (!route.eligible || route.matchedBy !== "board" || route.agentId !== ticket.scope) throw new Error("native owner routing disagrees");
  if (`${scope.identifier}-${issue.sequence_id}` !== ticket.ref) throw new Error("native ref disagrees");
  const row = registry.agents[ticket.scope];
  const registryDigest = hash(JSON.stringify({ scope: ticket.scope, board: scope.boardId, workspace: scope.workspace, profile: row.profile_name }));
  const manifestPath = join(scope.projectPath, ".project.json");
  const manifestBytes = readFileSync(manifestPath);
  const manifest = JSON.parse(manifestBytes);
  const binding = manifest.ticket_provider;
  if (binding?.type !== "plane" || binding.state !== "linked" || binding.workspace !== ticket.workspace || binding.board_id !== ticket.board || !manifest.project_id) throw new Error("registered manifest binding disagrees");
  const { handoff, run, evidence } = readHandoff(ticket);
  const selected = { authority: handoff.authority, comment: null, issuer: ticket.scope, source: { kind: "supervised-native-handoff", run, evidence, material: handoff.material } };
  if (handoff.projectId !== manifest.project_id || handoff.authority.projectId !== manifest.project_id) throw new Error("handoff project identity disagrees");
  const projects = new Map();
  for (const o of selected.authority.obligations) {
    const registered = scopes.find((s) => s.agentId === o.owner);
    if (!registered?.projectPath) throw new Error("candidate has no registered repository owner");
    const top = spawnSync("git", ["rev-parse", "--show-toplevel"], { cwd: registered.projectPath, encoding: "utf8", timeout: 2000, maxBuffer: 4096 });
    if (top.status !== 0 || realpathSync(top.stdout.trim()) !== realpathSync(registered.projectPath) || commonDir(o.repoPath) !== commonDir(registered.projectPath)) throw new Error("candidate locator is outside registered repository");
    const mpath = join(registered.projectPath, ".project.json");
    const mbytes = readFileSync(mpath), m = JSON.parse(mbytes), tp = m.ticket_provider;
    if (!m.project_id || tp?.type !== "plane" || tp.state !== "linked" || tp.workspace !== registered.workspace || tp.board_id !== registered.boardId) throw new Error("candidate repository manifest disagrees");
    projects.set(mpath, { bytes: hash(mbytes), digest: hash(JSON.stringify({ project: m.project_id, binding: tp, owner: o.owner, repository: o.repository })) });
  }
  if ([...projects].some(([path, p]) => hash(readFileSync(path)) !== p.bytes) || hash(readFileSync(registryPath)) !== registryBefore || hash(readFileSync(manifestPath)) !== hash(manifestBytes)) throw new Error("native registry changed during query");
  return { ...selected, manifest: { projectId: manifest.project_id, repository: resolve(scope.projectPath), digest: hash(JSON.stringify({ projectId: manifest.project_id, binding, repositories: [...projects.values()].map((p) => p.digest).sort() })) }, registryDigest };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const result = await readNativeAuthority(JSON.parse(readFileSync(0, "utf8")));
    process.stdout.write(JSON.stringify({ ok: true, ...result }));
  } catch {
    // Provider error bodies can contain credentials or private text; never forward them.
    process.stdout.write(JSON.stringify({ ok: false, reason: "native authority unavailable, held, incomplete or conflicting" }));
    process.exitCode = 3;
  }
}
