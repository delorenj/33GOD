// Automatic code authority from existing native dispatch + registered Git evidence.
// The request supplies only ticket identity. No owner comment or caller observation grants authority.
import { readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { defaultJournalPath } from "../journal.mjs";
import { command } from "./remote.mjs";
import { hash } from "./schema.mjs";

export function dispatchedAuthority({ ticket, issue, states, scopes, projectId }) {
  const state = states.find((s) => s.id === (typeof issue.state === "string" ? issue.state : issue.state?.id));
  if (!["started", "completed"].includes(state?.group)) throw new Error("native dispatch is not in accepted implementation/completed lane");
  const bytes = readFileSync(defaultJournalPath());
  if (bytes.length > 8_000_000) throw new Error("native dispatch journal exceeds bounded reader");
  const entries = bytes.toString("utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line));
  const dispatches = new Map();
  for (const e of entries) {
    if (!e?.dispatch_id) continue;
    if (e.action === "dispatch.intent") dispatches.set(e.dispatch_id, { intent: e, written: false, published: false, dropped: false });
    const d = dispatches.get(e.dispatch_id);
    if (!d) continue;
    if (e.action === "dispatch.write" && e.command_id === d.intent.command_id) d.written = e.ok === true;
    if (e.action === "dispatch.publish" && e.command_id === d.intent.command_id && e.ok === true) d.published = true;
    if (e.action === "dispatch.dropped") d.dropped = true;
  }
  const accepted = [...dispatches.values()].filter((d) => d.written && d.published && !d.dropped).map((d) => d.intent).filter((e) => e.agent_id === ticket.scope && e.board_id === ticket.board && e.workspace === ticket.workspace && e.ticket_id === ticket.ticket && e.key === ticket.ref && e.command_id);
  const dispatch = accepted.at(-1);
  if (!dispatch) throw new Error("no successful native dispatch for this qualified owner/ticket");
  // Discover all ticket-named branches across registered projects, not the caller's obligation set.
  const repositories = new Map();
  const obligations = [];
  const inventory = [];
  const token = new RegExp(`(^|[^A-Za-z0-9])${ticket.ref.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^A-Za-z0-9]|$)`, "i");
  for (const scope of [...scopes].sort((a, b) => Number(b.agentId === ticket.scope) - Number(a.agentId === ticket.scope) || a.agentId.localeCompare(b.agentId))) {
    if (!scope.projectPath) throw new Error("registered repository inventory incomplete");
    const path = realpathSync(scope.projectPath);
    const git = (...args) => command("git", args, path, 2000);
    if (realpathSync(git("rev-parse", "--show-toplevel")) !== path) throw new Error("registered project is not a Git root");
    const common = realpathSync(git("rev-parse", "--path-format=absolute", "--git-common-dir"));
    if (repositories.has(common)) continue;
    repositories.set(common, path);
    if (repositories.size > 64) throw new Error("registered inventory exceeds bounded machine producer");
    const manifest = JSON.parse(readFileSync(join(path, ".project.json"), "utf8"));
    if (!manifest.project_id || manifest.ticket_provider?.type !== "plane" || manifest.ticket_provider.state !== "linked" || manifest.ticket_provider.workspace !== scope.workspace || manifest.ticket_provider.board_id !== scope.boardId) throw new Error("registered repository binding incomplete");
    inventory.push([manifest.project_id, scope.agentId, scope.workspace, scope.boardId]);
    const branches = git("for-each-ref", "--format=%(refname:short)", "refs/heads").split("\n").filter((b) => b.toLowerCase() === ticket.ref.toLowerCase() || b.toLowerCase().startsWith(ticket.ref.toLowerCase() + "-") || b.toLowerCase().startsWith(ticket.ref.toLowerCase() + "/"));
    if (!branches.length) continue;
    const remotes = git("remote").split("\n").filter(Boolean);
    if (remotes.length !== 1) throw new Error("machine target ambiguous: expected one registered repository remote");
    const remoteName = remotes[0], repository = git("remote", "get-url", remoteName);
    const advertised = git("ls-remote", "--symref", repository, "HEAD");
    const targets = [...advertised.matchAll(/^ref: (refs\/heads\/[^\s]+)\s+HEAD$/gm)].map((m) => m[1]);
    if (targets.length !== 1) throw new Error("native remote default target unavailable or ambiguous");
    for (const branch of branches) {
      const candidate = git("rev-parse", `refs/heads/${branch}^{commit}`);
      const range = git("rev-list", "--first-parent", "--max-count=129", candidate).split("\n");
      let base = null, count = 0;
      for (const oid of range) {
        if (!token.test(git("log", "-1", "--format=%B", oid))) { base = oid; break; }
        if (git("rev-list", "--parents", "-n", "1", oid).split(" ").length !== 2) throw new Error("machine candidate range has merge/root ambiguity");
        count++;
      }
      if (!base || !count || count > 128) throw new Error("ticket branch lacks bounded contiguous ticket-qualified commit range");
      obligations.push({ repository, targetRepository: repository, targetRef: targets[0], remoteName, candidate, base, repoPath: path, owner: scope.agentId });
    }
  }
  if (!obligations.length) throw new Error("no unambiguous native ticket-qualified code candidates");
  return { authority: { version: 1, complete: true, generation: accepted.length, projectId, ticket, applicability: "code", obligations }, issuer: "krebs-native-dispatch", comment: null, source: { kind: "native-dispatch-standing-policy-v1", dispatchId: dispatch.dispatch_id, commandId: dispatch.command_id, inventoryDigest: hash(JSON.stringify(inventory.sort())) } };
}
