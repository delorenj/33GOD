// `krebs coverage`: does a board have a Krebs scope, and if not, may it have one?
//
// Read-only: the registry decides, then the CLI reads each uncovered board once
// on Plane (withPlaneState: archived or deleted boards are exempt). No NATS, no
// journal. Eligibility is
// Krebs's decision (spec out_of_scope, tick/registry.mjs), so this module asks
// scopesFromRegistry and its constants instead of keeping a second list:
//
//   covered    a scope owns the board (a registry row `scopesFromRegistry` accepts)
//   exempt     Krebs will never own it: client workspace, exempt board, plane.krebs
//              false, a fenced repo, a non-Plane provider, an unlinked board, a
//              project that is not active, a retired owner (flume rehire), a board
//              archived or deleted on Plane
//   uncovered  eligible and nobody owns it: `flume hire pm` would give it a scope
//
// A repo's board comes from its `.project.json` ticket_provider. A bare
// `--board KEY` has no workspace to judge, so it can only say covered, exempt by
// what the registry rows say, or uncovered.

import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { CLIENT_WORKSPACES, EXEMPT_BOARDS, executionModeAt, launchModeAt, scopesFromRegistry } from "./registry.mjs";

export const COVERED = "covered";
export const EXEMPT = "exempt";
export const UNCOVERED = "uncovered";

const DEFAULT_WORKSPACE = "33god";

const text = (value) => (typeof value === "string" ? value.trim() : typeof value === "number" ? String(value) : "");
const mapping = (value) => (value !== null && typeof value === "object" && !Array.isArray(value) ? value : undefined);
const same = (a, b) => text(a).toLowerCase() === text(b).toLowerCase();

/** Skipped-row reasons (registry.mjs wording) that mean "the owner keeps Krebs out", not "nobody got round to it". */
const EXEMPT_SKIP = [/^plane\.krebs is false/, /^client workspace /, /is out of scope/, /^fenced: /, /^retired /];

function entry(fields) {
  return { board: null, boardId: null, workspace: null, status: UNCOVERED, agent: null, agents: [], reason: "", ...fields };
}

/**
 * Coverage of one board.
 *
 * opts.board        board key (identifier, any case) or board id, as `krebs tick --board`
 * opts.workspace    when given, a scope in another workspace does not count
 * opts.identifier   the board's identifier, when `board` is an id (for the exempt-board check)
 * opts.activation   bloodbankActivation from the n8n package (required)
 * opts.executionMode, opts.launchMode  passed to scopesFromRegistry (tests)
 */
export function boardCoverage(registry, { board, workspace, identifier, activation, executionMode = executionModeAt, launchMode = launchModeAt } = {}) {
  if (!board) throw new Error("boardCoverage needs a board key or id");
  const { scopes, skipped, matchedRows } = scopesFromRegistry(registry, { activation, executionMode, launchMode, board, defaultWorkspace: DEFAULT_WORKSPACE });
  const owning = workspace ? scopes.filter((s) => same(s.workspace, workspace)) : scopes;
  const shown = text(identifier) || owning[0]?.identifier || (/^[A-Za-z][A-Za-z0-9]{0,9}$/.test(board) ? board.toUpperCase() : null);
  const base = { board: shown ?? board, boardId: owning[0]?.boardId ?? (shown && same(shown, board) ? null : board), workspace: text(workspace) || owning[0]?.workspace || null };

  if (owning.length) {
    const agents = owning.map((s) => s.agentId);
    return entry({
      ...base,
      status: COVERED,
      agent: agents[0],
      agents,
      reason: agents.length === 1 ? `owned by ${agents[0]}` : `owned by ${agents.join(", ")}`,
    });
  }

  // The owner's lists, from the shared constants.
  if (workspace && CLIENT_WORKSPACES.some((w) => same(w, workspace))) {
    return entry({ ...base, status: EXEMPT, reason: `client workspace ${workspace}: owner-reserved, Krebs never writes there` });
  }
  if (shown && EXEMPT_BOARDS.some((b) => same(b, shown))) {
    return entry({ ...base, status: EXEMPT, reason: `board ${shown} is out of scope (owner keeps its own lanes)` });
  }
  const exemptRow = skipped.find((s) => EXEMPT_SKIP.some((re) => re.test(s.why)));
  if (exemptRow) {
    // A retired owner comes back with `flume rehire`, never a fresh `flume hire`.
    const hint = /^retired /.test(exemptRow.why) ? ` (bring it back with flume rehire ${exemptRow.agentId})` : "";
    return entry({ ...base, status: EXEMPT, reason: `${exemptRow.agentId}: ${exemptRow.why}${hint}` });
  }

  if (!matchedRows) {
    return entry({ ...base, reason: `no agents-registry row names board ${shown ?? board}` });
  }
  const rows = skipped.map((s) => `${s.agentId}: ${s.why}`);
  return entry({ ...base, reason: `no scope owns board ${shown ?? board}; ${rows.join("; ")}`, rows });
}

/** The board binding in a repo's `.project.json`, or why it has none. */
export function repoBinding(repoPath) {
  const repo = resolve(repoPath);
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(join(repo, ".project.json"), "utf8"));
  } catch (err) {
    return { repo, exempt: `no readable .project.json (${err?.code ?? "invalid JSON"})` };
  }
  const root = mapping(manifest);
  if (!root) return { repo, exempt: ".project.json is not a JSON object" };
  const projectId = text(root.project_id) || null;
  const status = text(root.status) || "active";
  const provider = mapping(root.ticket_provider);
  const identifier = text(provider?.identifier) || null;
  const workspace = text(provider?.workspace) || DEFAULT_WORKSPACE;
  const found = { repo, projectId, identifier, workspace };
  if (status.toLowerCase() !== "active") return { ...found, exempt: `project status is ${status}; only active projects get a scope` };
  if (!provider) return { ...found, exempt: "no ticket_provider binding" };
  const type = text(provider.type).toLowerCase();
  if (!type) return { ...found, exempt: "ticket provider type is missing" };
  if (type !== "plane") return { ...found, exempt: `ticket provider is ${type}; Krebs reads Plane boards only` };
  const boardId = text(provider.board_id);
  const state = text(provider.state);
  if (!boardId) return { ...found, exempt: "no board is linked (no board_id)" };
  if (state !== "linked") return { ...found, exempt: `board binding is "${state || "unset"}", not linked` };
  return { ...found, boardId };
}

/** Coverage of the board a repo's `.project.json` binds. Never throws on a repo it cannot judge: that is `exempt`. */
export function repoCoverage(registry, repoPath, opts = {}) {
  const binding = repoBinding(repoPath);
  const where = { repo: binding.repo, projectId: binding.projectId ?? null };
  if (binding.exempt) {
    return entry({ ...where, board: binding.identifier ?? null, workspace: binding.workspace ?? null, status: EXEMPT, reason: binding.exempt });
  }
  return { ...where, ...boardCoverage(registry, { ...opts, board: binding.boardId, identifier: binding.identifier, workspace: binding.workspace }) };
}

/**
 * Every board the registry's plane blocks name, one entry each (sorted by key).
 * `workspace` keeps only boards of that workspace. Boards with no scope and no
 * reason to be exempt are the registry's own orphans (advisory rows only).
 */
export function registryCoverage(registry, { workspace, ...opts } = {}) {
  const agents = mapping(mapping(registry)?.agents);
  if (!agents) throw new Error("agents registry has no agents mapping");
  const boards = new Map();
  for (const id of Object.keys(agents).sort()) {
    const plane = mapping(mapping(agents[id])?.plane);
    if (!plane) continue;
    const boardId = text(plane.project_id) || text(plane.board_id);
    const identifier = text(plane.identifier) || null;
    const key = boardId || identifier;
    if (!key) continue;
    const ws = text(plane.workspace) || DEFAULT_WORKSPACE;
    if (workspace && !same(ws, workspace)) continue;
    if (!boards.has(key)) boards.set(key, { board: key, identifier, workspace: ws });
  }
  return [...boards.values()]
    .map((b) => boardCoverage(registry, { ...opts, ...b }))
    .sort((a, b) => String(a.board).localeCompare(String(b.board)));
}

/**
 * The board itself must still exist on Plane: an archived or deleted board is
 * dead, so it is exempt rather than a hire. Only `uncovered` entries with a board
 * id are checked (one project read each). `project(ws, boardId)` is the pilot
 * Plane client's read; it throws with a status on 404. A failed read leaves the
 * entry uncovered and says Plane was not checked, so callers can decide.
 */
export async function withPlaneState(entries, project) {
  const out = [];
  for (const e of entries) {
    if (e.status !== UNCOVERED || !e.boardId) { out.push(e); continue; }
    try {
      const p = await project(e.workspace || DEFAULT_WORKSPACE, e.boardId);
      if (p?.archived_at) out.push({ ...e, status: EXEMPT, reason: `board ${e.board} is archived on Plane (${String(p.archived_at).slice(0, 10)})` });
      else out.push(e);
    } catch (err) {
      const status = err?.status ?? err?.statusCode ?? (/\b404\b/.test(String(err?.message)) ? 404 : undefined);
      if (status === 404) out.push({ ...e, status: EXEMPT, reason: `board ${e.board} no longer exists on Plane (404)` });
      else out.push({ ...e, plane: "unchecked", reason: `${e.reason}; Plane not checked (${String(err?.message ?? err).split("\n")[0]})` });
    }
  }
  return out;
}

/** Plain-text report for one or more entries. */
export function formatCoverage(entries) {
  if (!entries.length) return "no boards.";
  const width = Math.max(...entries.map((e) => String(e.board ?? "?").length));
  const lines = entries.map((e) => `${String(e.board ?? "?").padEnd(width)}  ${e.status.padEnd(9)}  ${e.reason}`);
  const counts = { covered: 0, exempt: 0, uncovered: 0 };
  for (const e of entries) counts[e.status]++;
  lines.push("", `${counts.covered} covered, ${counts.exempt} exempt, ${counts.uncovered} uncovered`);
  return lines.join("\n");
}
