// TEST ONLY. Synthetic already-accepted authority, not a comment producer,
// native acceptance implementation, or supported caller override.
import {readFileSync, realpathSync} from "node:fs";
import {join, resolve} from "node:path";
import {spawnSync} from "node:child_process";
import {loadBloodbank, loadPlane} from "../../deps.mjs";
import {scopesFromRegistry} from "../../registry.mjs";
import {hash, identity, ticketKey} from "../../delivery/schema.mjs";
async function read(ticket) {
  identity(ticket);
  process.env.PILOT_READ_ONLY = "1";
  process.env.PLANE_META_CACHE_TTL_S = process.env.PLANE_RECENT_CACHE_TTL_S = "0";
  const f = JSON.parse(readFileSync(process.env.KREBS_TEST_TRUSTED_BOUNDARY));
  if (f.missing || f.actor && f.actor !== "fixture-native-owner") throw new Error("synthetic trusted record absent");
  const {registry: binding, fleet} = loadBloodbank();
  const registry = await binding.loadHermesRegistry(binding.hermesRegistryPath());
  const scopes = scopesFromRegistry(registry, {activation: binding.bloodbankActivation}).scopes;
  const scope = scopes.find(s => s.agentId === ticket.scope && s.boardId === ticket.board && s.workspace === ticket.workspace);
  if (!scope) throw new Error("fixture scope mismatch");
  const {plane, base} = await loadPlane();
  if (base.replace(/\/+$/, "") !== ticket.instance) throw new Error("fixture instance mismatch");
  const issue = await plane.issue(ticket.ticket, ticket.workspace, ticket.board);
  const labels = await plane.collection("labels", ticket.workspace, ticket.board);
  const names = issue.labels.map(id => labels.find(l => l.id === id)?.name);
  if (names.some(n => !n || ["lifecycle:human", "lifecycle:blocked", "lifecycle:needs-input", "agent:failed"].includes(n))) throw new Error("fixture held");
  if (issue.project !== ticket.board || issue.id !== ticket.ticket || `${scope.identifier}-${issue.sequence_id}` !== ticket.ref || fleet.resolveFleetAgentForBoard(registry, ticket.board, null, names).agentId !== ticket.scope) throw new Error("fixture identity mismatch");
  const authority = f.authority;
  if (ticketKey(authority.ticket) !== ticketKey(ticket)) throw new Error("fixture authority mismatch");
  const project = path => JSON.parse(readFileSync(join(path, ".project.json")));
  const manifest = project(scope.projectPath);
  const common = path => {
    const p = spawnSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], {cwd:path,encoding:"utf8",timeout:2000});
    if (p.status !== 0) throw new Error("fixture repository unavailable"); return realpathSync(p.stdout.trim());
  };
  for (const o of authority.obligations) {
    const owner = scopes.find(s => s.agentId === o.owner);
    if (!owner || common(owner.projectPath) !== common(o.repoPath)) throw new Error("fixture owner locator mismatch");
    const m = project(owner.projectPath);
    if (m.ticket_provider.board_id !== owner.boardId || m.ticket_provider.workspace !== owner.workspace) throw new Error("fixture repository binding mismatch");
  }
  return {authority, issuer:ticket.scope, comment:null, source:{kind:"test-only-trusted-boundary"}, manifest:{projectId:manifest.project_id,repository:resolve(scope.projectPath),digest:hash(JSON.stringify(manifest))}, registryDigest:hash(JSON.stringify(registry))};
}
try {process.stdout.write(JSON.stringify({ok:true,...await read(JSON.parse(readFileSync(0,"utf8")))}));}
catch {process.stdout.write(JSON.stringify({ok:false}));process.exitCode=3;}
