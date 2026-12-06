// Actual candidate CLI refusal against disposable native-shaped journals, NOT acceptance.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync, spawn } from "node:child_process";
import { hash } from "../delivery/schema.mjs";
import { prove, deadline } from "../delivery/remote.mjs";

const cli = resolve(dirname(fileURLToPath(import.meta.url)), "../../bin/krebs.mjs");
export function fixture(instance = "https://plane.example.invalid", source = null) {
  const dir = mkdtempSync(join(tmpdir(), "krebs-native-handoff-")), home = join(dir, "home"), root = join(home, ".hermes"), state = join(dir, "state"), profile = "fixture-pm";
  mkdirSync(join(root, "profiles", profile), { recursive: true });
  const commandId = "a".repeat(36), supervisor = "supervisor", worker = "worker", reviewer = "reviewer";
  const ticket = { provider: "plane", instance, workspace: "fixture", board: "11111111-1111-4111-8111-111111111111", ticket: "22222222-2222-4222-8222-222222222222", ref: "FIX-1", scope: profile };
  const repo = source?.repository || "file:///fixture/remote.git";
  const obligation = source ? { repository: repo, targetRepository: repo, targetRef: "refs/heads/main", candidate: source.candidate, base: source.base, owner: profile, repoPath: source.worktree, remoteName: "origin" } : { repository: repo, targetRepository: repo, targetRef: "refs/heads/main", candidate: "b".repeat(40), base: "c".repeat(40), owner: profile, repoPath: dir, remoteName: "origin" };
  const authority = { version: 1, complete: true, generation: 1, exhaustive: true, targetPolicy: "explicit-ref", projectId: "fixture", ticket, applicability: "code", obligations: [obligation] };
  const run = { commandId, dispatchId: "dispatch-one", envelopeDigest: "envelope-one", startedEvent: "event-one" };
  const material = hash(JSON.stringify({ ticket, projectId: "fixture", generation: 1, run, authority }));
  const result = (schema, more = {}) => JSON.stringify({ schema: `krebs.delivery.${schema}.v1`, complete: true, material, ...more });
  const workerResult = result("worker-result"), reviewResult = result("review", { verdict: "accepted" });
  const gateway = new DatabaseSync(join(root, "bloodbank-hermes-gateway-state.sqlite3"));
  gateway.exec("CREATE TABLE executions (command_id TEXT, envelope_digest TEXT, profile TEXT, state TEXT, outcome TEXT, started_events TEXT, created_at TEXT)");
  const started = [{ id: "event-one", service: "bloodbank-hermes-gateway", type: "bloodbank.agent.invocation.started", correlationid: "correlation-one", data: { command_id: commandId, profile_name: profile, target_agent_id: profile, context: { dispatcher: "krebs-tick", reason: "ticket-delegation", ticket_id: ticket.ticket, ticket_key: ticket.ref, board_id: ticket.board, workspace: ticket.workspace, dispatch_id: "dispatch-one" } } }];
  gateway.prepare("INSERT INTO executions VALUES (?,?,?,?,?,?,?)").run(commandId, "envelope-one", profile, "started", null, JSON.stringify(started), new Date().toISOString()); gateway.close();
  const sessions = new DatabaseSync(join(root, "profiles", profile, "state.db"));
  sessions.exec("CREATE TABLE sessions (id TEXT, runtime_generation INTEGER, parent_session_id TEXT, source TEXT, chat_id TEXT, profile_name TEXT, started_at REAL, ended_at REAL); CREATE TABLE messages (id INTEGER PRIMARY KEY, session_id TEXT, role TEXT, active INTEGER, content TEXT, tool_calls TEXT, finish_reason TEXT)");
  const insert = sessions.prepare("INSERT INTO sessions VALUES (?,?,?,?,?,?,?,?)");
  insert.run(supervisor, 0, null, "bloodbank", `bloodbank:correlation-one:${commandId}`, profile, Date.now() / 1000, null);
  insert.run(worker, 0, supervisor, "subagent", null, profile, Date.now() / 1000, 1);
  insert.run(reviewer, 0, supervisor, "subagent", null, profile, Date.now() / 1000, 1);
  sessions.prepare("INSERT INTO messages (session_id,role,active,content,tool_calls,finish_reason) VALUES (?,?,?,?,?,?)").run(worker, "assistant", 1, workerResult, null, "stop");
  sessions.prepare("INSERT INTO messages (session_id,role,active,content,tool_calls,finish_reason) VALUES (?,?,?,?,?,?)").run(reviewer, "assistant", 1, reviewResult, null, "stop"); sessions.close();
  const handoff = { schema: "krebs.delivery.handoff.v1", version: 1, complete: true, generation: 1, ticket, projectId: "fixture", run, supervisor: { session: supervisor, generation: 0 }, workers: [{ session: worker, generation: 0, sha256: hash(workerResult) }], reviews: [{ session: reviewer, generation: 0, sha256: hash(reviewResult) }], authority, material };
  const input = join(dir, "handoff.json"), ticketInput = join(dir, "ticket.json"); writeFileSync(ticketInput, JSON.stringify(ticket));
  const env = { ...process.env, HOME: home, KREBS_STATE_DIR: state, HERMES_SESSION_ID: supervisor, HERMES_SESSION_MESSAGE_ID: commandId, HERMES_SESSION_PROFILE: profile };
  const call = (action, v = handoff, path = input) => {
    writeFileSync(path, JSON.stringify(v));
    const proc = spawnSync(process.execPath, [cli, "delivery", action, "--input", path, "--json"], { env, encoding: "utf8", timeout: 10000 });
    assert.ok(proc.stdout, proc.stderr); return { exit: proc.status, ...JSON.parse(proc.stdout) };
  };
  return { dir, root, state, ticket, handoff, material, env, call, input, ticketInput, commandId, profile, obligation };
}
test("rejected v1 cannot accept, replay or read back even with matching native-shaped journals", async () => {
  const f = fixture();
  for (const action of ["accept", "read-handoff", "read-record"]) assert.equal(f.call(action).exit, 2);
  const { acceptHandoff, readHandoff, handoffPath } = await import("../delivery/handoff.mjs");
  assert.throws(() => acceptHandoff(f.handoff, f.env), /NOT READY/);
  assert.equal(existsSync(f.state), false);
  // Previously saved rejected material is retained, but cannot grant authority.
  const path = handoffPath(f.ticket, f.env);
  mkdirSync(dirname(path), {recursive: true});
  const bytes = Buffer.from(JSON.stringify(f.handoff)); writeFileSync(path, bytes);
  assert.throws(() => readHandoff(f.ticket, f.env), /NOT READY/);
  const next = structuredClone(f.handoff); next.generation = next.authority.generation = 2;
  assert.throws(() => acceptHandoff(next, f.env), /NOT READY/);
  assert.deepEqual(readFileSync(path), bytes, "revision refusal never overwrites prior evidence");
  const revised = structuredClone(f.handoff); revised.authority.obligations[0].candidate = "d".repeat(40);
  assert.throws(() => acceptHandoff(revised, f.env), /NOT READY/);
  assert.deepEqual(readFileSync(path), bytes, "changed candidate retains the rejected generation without promotion");
  const { readNativeAuthority } = await import("../delivery/native.mjs");
  await assert.rejects(readNativeAuthority(f.ticket), /NOT READY/);
  const { supervisedEvidence } = await import("../delivery/supervision.mjs");
  assert.throws(() => supervisedEvidence(f.profile, f.handoff.run, f.ticket, f.handoff, {accepting:true, env:f.env}), /environment is routing context only/);
});
test("missing native worker, reviewer or accepted target policy never produces a record", () => {
  for (const edit of [
    (h) => { h.workers = []; },
    (h) => { h.reviews = []; },
    (h) => { h.reviews = h.workers; },
    (h) => { h.authority.targetPolicy = "advertised-head"; },
    (h) => { h.authority.exhaustive = false; },
  ]) {
    const f = fixture(), altered = structuredClone(f.handoff); edit(altered);
    assert.equal(f.call("accept", altered).exit, 2);
    assert.equal(existsSync(join(f.state, "delivery", "handoffs")), false);
  }
});

test("review regressions: submitted flags, spoofed env, unknown ownership and revision attempts never grant authority", () => {
  const scenarios = [
    ["ungranted-preview-alone", (f) => { f.handoff.authority.obligations[0].targetRef = "refs/heads/preview"; }],
    ["non-code-caller-allowance", (f) => { Object.assign(f.handoff.authority, { applicability: "non-code", obligations: [], allowance: { issuer: f.profile, allowedOutcome: "completed", evidence: "arbitrary-caller-string" } }); }],
    ["spoofed-supervisor-env", (f) => { f.env.HERMES_SESSION_ID = "supervisor"; }],
    ["unknown-worker", (f, db) => { db.exec("CREATE TABLE worker_executions (execution_id TEXT, session_id TEXT, status TEXT)"); db.prepare("INSERT INTO worker_executions VALUES (?,?,?)").run("unknown", "worker", "unknown"); }],
    ["reviewer-implemented", (f, db) => { db.prepare("INSERT INTO messages (id,session_id,role,active,content,tool_calls,finish_reason) VALUES (0,?,?,?,?,?,?)").run("reviewer", "assistant", 1, "", JSON.stringify([{function: {name: "terminal", arguments: JSON.stringify({command: "git commit -am implementation"})}}]), "tool_calls"); }],
    ["live-grandchild", (f, db) => { db.prepare("INSERT INTO sessions VALUES (?,?,?,?,?,?,?,?)").run("live-descendant", 0, "worker", "subagent", null, f.profile, Date.now()/1000, null); }],
    ["finished-grandchild-omitted-product", (f, db) => { db.prepare("INSERT INTO sessions VALUES (?,?,?,?,?,?,?,?)").run("omitted-product", 0, "worker", "subagent", null, f.profile, Date.now()/1000, 1); db.prepare("INSERT INTO messages (session_id,role,active,content,finish_reason) VALUES (?,?,?,?,?)").run("omitted-product", "assistant", 1, JSON.stringify({candidate: "d".repeat(40), status: "finished-code"}), "stop"); }],
    ["ordinary-prose-results", (f, db) => { db.prepare("UPDATE messages SET content=? WHERE session_id=?").run("Implemented the requested candidate; independent review is still required.", "worker"); }],
    ["prior-rejected-attempt", (f, db) => { db.prepare("INSERT INTO sessions VALUES (?,?,?,?,?,?,?,?)").run("prior-rejected", 0, "supervisor", "subagent", null, f.profile, Date.now()/1000, 1); }],
    ["generation-two", (f) => { f.handoff.generation = f.handoff.authority.generation = 2; }],
  ];
  for (const [name, edit] of scenarios) {
    const f = fixture();
    const db = new DatabaseSync(join(f.root, "profiles", f.profile, "state.db"));
    edit(f, db);
    f.handoff.material = hash(JSON.stringify({ticket: f.ticket, projectId: f.handoff.projectId, generation: f.handoff.generation, run: f.handoff.run, authority: f.handoff.authority}));
    if (name !== "ordinary-prose-results") {
      for (const [session, kind, extra] of [["worker", "worker-result", {}], ["reviewer", "review", {verdict: "accepted"}]]) {
        const content = JSON.stringify({schema: `krebs.delivery.${kind}.v1`, complete: true, material: f.handoff.material, ...extra});
        db.prepare("UPDATE messages SET content=? WHERE session_id=? AND finish_reason='stop'").run(content, session);
        f.handoff[session === "worker" ? "workers" : "reviews"][0].sha256 = hash(content);
      }
    }
    db.close();
    const result = f.call("accept");
    assert.notEqual(result.exit, 0, `${name}: caller-authored journals/material are not native acceptance`);
    assert.equal(existsSync(f.state), false, `${name}: no completion state may be written`);
    for (const action of ["read-handoff", "read-record", "admit", "verify"]) assert.notEqual(f.call(action, f.ticket).exit, 0, `${name}: ${action} stays unavailable`);
  }
});

test("disposable real Git and installed Worktrunk prove target effect, not branch push or reverted ancestry", () => {
  const dir = mkdtempSync(join(tmpdir(), "krebs-handoff-git-")), bare = join(dir, "remote.git"), repo = join(dir, "repo");
  const git = (cwd, ...args) => {
    const p = spawnSync("git", args, { cwd, encoding: "utf8", timeout: 10000 });
    assert.equal(p.status, 0, p.stderr || p.stdout); return p.stdout.trim();
  };
  git(dir, "init", "--bare", "-q", bare); git(dir, "init", "-q", "-b", "main", repo);
  git(repo, "config", "user.email", "fixture@example.invalid"); git(repo, "config", "user.name", "Fixture"); git(repo, "remote", "add", "origin", `file://${bare}`);
  writeFileSync(join(repo, "effect.txt"), "base\n"); git(repo, "add", "effect.txt"); git(repo, "commit", "-qm", "base");
  const base = git(repo, "rev-parse", "HEAD"); git(repo, "push", "-q", "origin", "main");
  const wt = spawnSync("wt", ["-C", repo, "switch", "-c", "feature", "--base", "main", "-y"], { cwd: repo, encoding: "utf8", timeout: 20000 });
  assert.equal(wt.status, 0, wt.stderr || wt.stdout);
  const worktree = join(repo, ".worktrees", "feature");
  writeFileSync(join(worktree, "effect.txt"), "base\nchange\n"); git(worktree, "add", "effect.txt"); git(worktree, "commit", "-qm", "candidate");
  const candidate = git(worktree, "rev-parse", "HEAD");
  const f = fixture("https://plane.example.invalid", { repository: `file://${bare}`, worktree, candidate, base });
  assert.equal(f.call("accept").exit, 2);
  const proof = () => { deadline(40000); return prove(f.obligation, f.obligation); };
  assert.throws(proof, /operation failed|rewrite|remote/i);
  git(worktree, "push", "-q", "origin", "feature"); assert.throws(proof, /operation failed|rewrite|remote/i);
  git(worktree, "push", "-q", "origin", "feature:main");
  assert.equal(proof().target, candidate);
  git(repo, "fetch", "-q", "origin", "main"); git(repo, "merge", "--ff-only", "origin/main"); git(repo, "revert", "--no-edit", candidate); git(repo, "push", "-q", "origin", "main");
  assert.throws(proof, /effect reverted|rewritten|candidate effect/i);
  assert.equal(f.call("read-handoff", f.ticket, f.ticketInput).exit, 2, "remote proof never supplies accepted handoff authority");
});
