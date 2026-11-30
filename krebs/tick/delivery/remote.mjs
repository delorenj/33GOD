// Read-only remote proof. All Git commands are bounded; no cache or tracking ref is trusted.
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { OID } from "./schema.mjs";

let deadlineAt = Infinity;
export function deadline(ms) { deadlineAt = Date.now() + ms; }
export function remainingBudget(ms) {
  const remaining = Math.min(ms, deadlineAt - Date.now());
  if (remaining < 1) throw new Error("delivery verification deadline exceeded");
  return remaining;
}
export function command(bin, args, cwd, timeout = 8_000, trim = true) {
  const remaining = remainingBudget(timeout);
  const r = spawnSync(bin, args, { cwd, encoding: "utf8", timeout: remaining, maxBuffer: 2_000_000, env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_CONFIG_NOSYSTEM: "1", GIT_SSH_COMMAND: "ssh -o BatchMode=yes -o ConnectTimeout=3" } });
  if (r.error || r.status !== 0) throw new Error(`${bin} operation failed (${r.error?.code || r.status})`);
  return trim ? r.stdout.trim() : r.stdout;
}
const git = (cwd, ...args) => command("git", args, cwd);
function ancestor(repo, from, to) {
  const r = spawnSync("git", ["merge-base", "--is-ancestor", from, to], { cwd: repo, encoding: "utf8", timeout: Math.max(1, Math.min(8_000, deadlineAt - Date.now())), env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } });
  if (r.error || ![0, 1].includes(r.status)) throw new Error("cannot establish ancestry");
  return r.status === 0;
}
function worktrunk(repo, o) {
  const parsed = JSON.parse(command("wt", ["--config-set", "list.json-schema=2", "--config-set", "list.full=false", "--config-set", "list.summary=false", "list", "--format", "json"], repo));
  if (parsed.schema !== 2 || parsed.collected?.ci !== false || parsed.collected?.summary !== false || !parsed.repo || typeof parsed.repo.default_branch !== "string" || !Array.isArray(parsed.items) || !parsed.items.every((item) => item.branch === null || typeof item.branch === "string")) throw new Error("unsupported Worktrunk JSON schema or unsafe summary/CI collection");
  const verifiedRepository = git(o.repoPath, "remote", "get-url", o.remoteName);
  if (verifiedRepository !== o.repository || verifiedRepository !== o.targetRepository) throw new Error("Git remote identity disagrees with native authority");
  return { version: command("wt", ["--version"], repo), items: parsed.items.length };
}
function remoteRef(repo, o) {
  const rows = git(repo, "ls-remote", "--exit-code", o.targetRepository, o.targetRef).split("\n");
  const exact = rows.filter((line) => line.split(/\s+/)[1] === o.targetRef);
  if (rows.length !== 1 || exact.length !== 1 || !OID.test(exact[0].split(/\s+/)[0])) throw new Error("ambiguous or invalid remote ref");
  return exact[0].split(/\s+/)[0];
}
function sourceCommits(repo, base, source) {
  if (!ancestor(repo, base, source)) throw new Error("base is not an ancestor of candidate");
  const commits = git(repo, "rev-list", "--reverse", `${base}..${source}`).split("\n").filter(Boolean);
  if (!commits.length || commits.length > 128) throw new Error("empty or excessive source range");
  // Merges and empty commits require a separate owner-reviewed algorithm; do not guess their delta.
  if (commits.some((oid) => git(repo, "rev-list", "--parents", "-n", "1", oid).split(" ").length !== 2)) throw new Error("merge/root source needs explicit proof");
  return commits;
}
function delta(repo, a, b) {
  return command("git", ["diff", "--binary", "--no-ext-diff", "--no-textconv", "--no-renames", "--no-color", "--src-prefix=a/", "--dst-prefix=b/", a, b, "--"], repo, 8_000, false);
}
function contentEquivalent(repo, leftBase, leftTip, rightBase, rightTip) {
  const a = delta(repo, leftBase, leftTip);
  const b = delta(repo, rightBase, rightTip);
  // Compare the entire binary-safe diff, without whitespace trimming. Context
  // differences may conservatively refuse a valid rewrite, never authorize one.
  return a === b;
}
function verifyMapping(repo, o, source, target, commits, owner) {
  const mapping = owner.mapping;
  if (!Array.isArray(mapping) || mapping.length !== commits.length || JSON.stringify(o.mapping ?? null) !== JSON.stringify(mapping)) throw new Error("incomplete or unauthenticated rewrite mapping");
  if (mapping.some((m) => !m.original || !m.landed)) throw new Error("missing mapping objects");
  const mapped = mapping.map((m, i) => {
    if (m.original !== commits[i] || !OID.test(m.landed) || !ancestor(repo, m.landed, target)) throw new Error("partial/unreachable rewrite mapping");
    return m.landed;
  });
  const landed = [...new Set(mapped)];
  if (landed.length === 1 && commits.length === 1 && mapping[0].provenance === "cherry-pick-x") {
    const commit = landed[0];
    const parent = git(repo, "rev-parse", `${commit}^`);
    const sourceParent = git(repo, "rev-parse", `${commits[0]}^`);
    const message = git(repo, "log", "-1", "--format=%B", commit);
    if (!contentEquivalent(repo, sourceParent, commits[0], parent, commit) || !message.includes(`(cherry picked from commit ${commits[0]})`)) throw new Error("cherry-pick delta or provenance invalid");
    return "cherry-pick";
  }
  if (landed.length === 1) {
    const commit = landed[0];
    const parent = git(repo, "rev-parse", `${commit}^`);
    if (!contentEquivalent(repo, o.base, source, parent, commit)) throw new Error("squash content differs from complete source range");
    const message = git(repo, "log", "-1", "--format=%B", commit);
    if (!mapping.every((m) => m.provenance === "owner-reviewed" && owner.reviewedBy && owner.reviewedEvidence && message.includes(m.original))) throw new Error("squash missing owner-reviewed full provenance");
    return "squash";
  }
  if (landed.length !== commits.length) throw new Error("partial or duplicate cherry-pick mapping");
  for (let i = 0; i < commits.length; i++) {
    const commit = mapped[i];
    if (i && !ancestor(repo, mapped[i - 1], commit)) throw new Error("landing order differs");
    const originalParent = git(repo, "rev-parse", `${commits[i]}^`);
    const landedParent = git(repo, "rev-parse", `${commit}^`);
    if (!contentEquivalent(repo, originalParent, commits[i], landedParent, commit)) throw new Error("cherry-pick delta differs");
    const message = git(repo, "log", "-1", "--format=%B", commit);
    if (!message.includes(`(cherry picked from commit ${commits[i]})`) || mapping[i].provenance !== "cherry-pick-x") throw new Error("cherry-pick provenance invalid");
  }
  return "cherry-pick";
}
function currentEffects(repo, o, target) {
  // Conservative satisfaction: every path changed by the complete candidate
  // range still has exactly its candidate-tip entry (mode + object), or remains
  // deleted. Unrelated paths may advance. Later same-path evolution is unknown,
  // never permission to reapply an intentional revert or replacement.
  const changed = command("git", ["diff", "--name-only", "-z", "--no-renames", o.base, o.candidate, "--"], repo, 8_000, false).split("\0").filter(Boolean);
  if (!changed.length) throw new Error("candidate has no provable current effects");
  const entries = (oid) => new Map(command("git", ["ls-tree", "-r", "-t", "-z", "--full-tree", oid], repo, 8_000, false).split("\0").filter(Boolean).map((entry) => {
    if (entry.includes("\ufffd")) throw new Error("non-UTF8 tree path unsupported for current-effect proof");
    const tab = entry.indexOf("\t");
    return [entry.slice(tab + 1), entry.slice(0, tab)];
  }));
  const sourceEntries = entries(o.candidate), targetEntries = entries(target);
  for (const path of changed) {
    if (sourceEntries.get(path) !== targetEntries.get(path)) throw new Error("candidate effect reverted, overwritten or evolved; explicit successor disposition required");
  }
  return { method: "candidate-path-entries", paths: changed.length, satisfied: true };
}
export function prove(o, owner) {
  const startedAt = new Date().toISOString();
  const wt = worktrunk(o.repoPath, o);
  if (git(o.repoPath, "rev-parse", "--verify", `${o.candidate}^{commit}`) !== o.candidate || git(o.repoPath, "rev-parse", "--verify", `${o.base}^{commit}`) !== o.base) throw new Error("source object missing");
  const temp = mkdtempSync(join(tmpdir(), "krebs-delivery-"));
  try {
    git(temp, "init", "--bare", "-q");
    git(temp, "fetch", "--no-tags", o.repoPath, o.candidate);
    git(temp, "fetch", "--no-tags", o.repoPath, o.base);
    const target = remoteRef(temp, o);
    git(temp, "fetch", "--no-tags", o.targetRepository, o.targetRef);
    if (git(temp, "rev-parse", "FETCH_HEAD") !== target) throw new Error("remote changed during fetch");
    const normal = ancestor(temp, o.candidate, target);
    const commits = sourceCommits(temp, o.base, o.candidate);
    const method = normal ? "ancestry" : verifyMapping(temp, o, o.candidate, target, commits, owner);
    const effects = currentEffects(temp, o, target);
    if (remoteRef(temp, o) !== target) throw new Error("remote target drifted");
    return { method, effects, repository: o.repository, candidate: o.candidate, base: o.base, target, targetRepository: o.targetRepository, targetRef: o.targetRef, startedAt, endedAt: new Date().toISOString(), worktrunk: wt, sourceCommits: commits, mapping: owner.mapping ?? null };
  } finally { rmSync(temp, { recursive: true, force: true }); }
}
