import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync, spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, unlinkSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { childTickRunner } from "../watch.mjs";

const cli = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "bin", "krebs.mjs");
function run(bin, args, cwd, env = process.env) {
  const r = spawnSync(bin, args, { cwd, env, encoding: "utf8", timeout: 45000 });
  assert.equal(r.status, 0, `${bin} ${args.join(" ")}: ${r.stderr || r.stdout}`);
  return r.stdout.trim();
}
async function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "krebs-delivery-test-"));
  const bare = join(dir, "remote.git");
  const repo = join(dir, "repo");
  run("git", ["init", "--bare", "-q", bare], dir);
  run("git", ["init", "-q", "-b", "main", repo], dir);
  run("git", ["config", "user.email", "test@example.invalid"], repo);
  run("git", ["config", "user.name", "Test"], repo);
  run("git", ["remote", "add", "origin", `file://${bare}`], repo);
  writeFileSync(join(repo, "file.txt"), "base\n");
  run("git", ["add", "file.txt"], repo);
  run("git", ["commit", "-qm", "base"], repo);
  const base = run("git", ["rev-parse", "HEAD"], repo);
  run("git", ["push", "-q", "origin", "main"], repo);
  run("wt", ["-C", repo, "switch", "-c", "candidate", "-y"], repo);
  const candidateRepo = join(repo, ".worktrees", "candidate");
  writeFileSync(join(candidateRepo, "file.txt"), "base\nchange\n");
  run("git", ["add", "file.txt"], candidateRepo);
  run("git", ["commit", "-qm", "change"], candidateRepo);
  const candidate = run("git", ["rev-parse", "HEAD"], candidateRepo);
  const ticket = { provider: "plane", instance: "https://plane.example.invalid", workspace: "fleet", board: "11111111-1111-4111-8111-111111111111", ticket: "22222222-2222-4222-8222-222222222222", ref: "TST-1", scope: "tst-pm" };
  const obligation = { repository: `file://${bare}`, targetRepository: `file://${bare}`, targetRef: "refs/heads/main", remoteName: "origin", candidate, base, repoPath: candidateRepo, owner: "tst-pm" };
  const observation = { version: 1, producer: "pj-fixture", projectId: "tst", scanId: "scan-1", observedAt: new Date().toISOString(), coverage: { complete: true }, ticket, applicability: "code", obligations: [obligation] };
  const authority = { version: 1, complete: true, generation: 1, projectId: "tst", ticket, applicability: "code", obligations: [obligation] };
  const state = join(dir, "state"), auth = join(dir, "authority"), providerFile = join(dir, "provider.json"), calls = join(dir, "provider-calls.log");
  mkdirSync(auth, { mode: 0o700 });
  const server = spawn(process.execPath, [fileURLToPath(new URL("./fixtures/delivery-provider.mjs", import.meta.url)), providerFile, calls], { stdio: ["ignore", "pipe", "pipe"] });
  t.after(() => server.kill());
  const port = await new Promise((accept, reject) => { server.stdout.once("data", (b) => accept(Number(String(b).trim()))); server.once("error", reject); });
  ticket.instance = `http://127.0.0.1:${port}`;
  const registry = join(dir, "registry.yaml");
  writeFileSync(registry, JSON.stringify({ schema_version: 1, agents: { "tst-pm": { repo: "tst", role: "pm", project_path: repo, profile_name: "tst-pm", bloodbank: { enabled: true, gateway_scope: "fleet", target_agent_id: "tst-pm" }, plane: { workspace: ticket.workspace, project_id: ticket.board, identifier: "TST" }, company_identity: { plane: { attribution_mode: "native", native_actor_id: "fixture-native-owner" } } } } }));
  writeFileSync(join(repo, ".project.json"), JSON.stringify({ project_id: "tst", ticket_provider: { type: "plane", state: "linked", workspace: ticket.workspace, board_id: ticket.board } }));
  writeFileSync(providerFile, JSON.stringify({ authority }));
  const env = { ...process.env, KREBS_STATE_DIR: state, HERMES_AGENTS_REGISTRY: registry, PLANE_BASE: ticket.instance, PLANE_API_KEY: "fixture-read-only" };
  const input = join(dir, "observation.json"), request = join(dir, "request.json");
  writeFileSync(input, JSON.stringify(observation));
  writeFileSync(request, JSON.stringify({ version: 1, ticket, operation: "close", destinationGroup: "completed" }));
  const call = (verb, file = verb === "admit" ? input : request) => {
    const r = spawnSync(process.execPath, [cli, "delivery", verb, "--input", file, "--json"], { env, encoding: "utf8", timeout: 45000 });
    assert.ok(r.stdout, r.stderr || String(r.error));
    return { code: r.status, ...JSON.parse(r.stdout) };
  };
  return { dir, bare, repo, candidateRepo, base, candidate, observation, authority, obligation, input, request, auth, env, call, providerFile, calls, ticket, registry };
}
function replaceAuthority(f) {
  writeFileSync(f.providerFile, JSON.stringify({ authority: f.authority }));
}
function changeCandidate(f, content) {
  writeFileSync(join(f.candidateRepo, "file.txt"), content);
  run("git", ["add", "file.txt"], f.candidateRepo);
  run("git", ["commit", "-qm", "second source change"], f.candidateRepo);
  const next = run("git", ["rev-parse", "HEAD"], f.candidateRepo);
  f.obligation.candidate = next;
  f.observation.obligations = [f.obligation];
  f.authority.obligations = [f.obligation];
  replaceAuthority(f);
  writeFileSync(f.input, JSON.stringify(f.observation));
  return next;
}
test("CLI admission replay and normal remote-target proof; feature push alone refuses", async (t) => {
  const f = await fixture(t);
  assert.equal(f.call("admit").reason, "ADMITTED");
  assert.equal(f.call("admit").reason, "REPLAY");
  assert.equal(f.call("verify").code, 3);
  run("git", ["push", "-q", "origin", "candidate"], f.candidateRepo);
  assert.equal(f.call("verify").code, 3, "pushed feature is not the integration target");
  run("git", ["push", "-q", "origin", "candidate:main"], f.candidateRepo);
  const pass = f.call("verify");
  assert.equal(pass.code, 0, JSON.stringify(pass));
  assert.equal(pass.proofs[0].target, f.candidate);
  assert.equal(pass.proofs[0].method, "ancestry");
  if (process.env.KREBS_DELIVERY_RECEIPT) writeFileSync(process.env.KREBS_DELIVERY_RECEIPT, JSON.stringify({ runtime: process.execPath, node: process.version, fixture: f.dir, observation: f.observation, request: JSON.parse(readFileSync(f.request)), nativeAuthority: f.authority, response: pass }, null, 2));
  assert.equal(f.call("verify").code, 0);
  if (process.env.KREBS_CONSUMER_NODE) {
    const consumer = spawnSync(process.env.KREBS_CONSUMER_NODE, [fileURLToPath(new URL("./fixtures/delivery-consumer.mjs", import.meta.url)), process.execPath, cli, f.request], { env: f.env, encoding: "utf8", timeout: 45_000 });
    assert.equal(consumer.status, 0, consumer.stderr || consumer.stdout);
    const result = JSON.parse(consumer.stdout);
    assert.match(result.callerNode, /^v22\./);
    assert.equal(result.response.reason, "INTEGRATED");
    if (process.env.KREBS_CONSUMER_RECEIPT) writeFileSync(process.env.KREBS_CONSUMER_RECEIPT, consumer.stdout);
  }
  const wrong = JSON.parse(readFileSync(f.request)); wrong.ticket.workspace = "wrong";
  writeFileSync(f.request, JSON.stringify(wrong));
  assert.equal(f.call("verify").code, 3);
});
test("real cherry-pick requires exact owner mapping, complete content and -x provenance", async (t) => {
  const f = await fixture(t);
  run("git", ["checkout", "-q", "main"], f.repo);
  writeFileSync(join(f.repo, "other.txt"), "parallel\n");
  run("git", ["add", "other.txt"], f.repo);
  run("git", ["commit", "-qm", "parallel"], f.repo);
  run("git", ["cherry-pick", "-x", f.candidate], f.repo);
  const landed = run("git", ["rev-parse", "HEAD"], f.repo);
  run("git", ["push", "-q", "origin", "main"], f.repo);
  f.obligation.mapping = [{ original: f.candidate, landed, provenance: "cherry-pick-x" }];
  f.authority.obligations = [f.obligation];
  f.observation.obligations = [f.obligation];
  replaceAuthority(f);
  writeFileSync(f.input, JSON.stringify(f.observation));
  assert.equal(f.call("admit").code, 0);
  const pass = f.call("verify");
  assert.equal(pass.code, 0, JSON.stringify(pass));
  assert.equal(pass.proofs[0].method, "cherry-pick");
  f.authority.obligations[0].mapping[0].landed = f.base;
  replaceAuthority(f);
  assert.equal(f.call("verify").code, 3);
});
test("real squash with complete owner-reviewed range is distinguished from ancestry", async (t) => {
  const f = await fixture(t);
  run("git", ["checkout", "-q", "main"], f.repo);
  writeFileSync(join(f.repo, "file.txt"), "base\nchange\n");
  run("git", ["add", "file.txt"], f.repo);
  run("git", ["commit", "-qm", `squash source ${f.candidate}`], f.repo);
  const landed = run("git", ["rev-parse", "HEAD"], f.repo);
  run("git", ["push", "-q", "origin", "main"], f.repo);
  f.obligation.mapping = [{ original: f.candidate, landed, provenance: "owner-reviewed" }];
  f.obligation.reviewedBy = "tst-pm";
  f.obligation.reviewedEvidence = "fixture-reviewed";
  f.authority.obligations = [{ ...f.obligation, reviewedBy: "tst-pm", reviewedEvidence: "fixture-reviewed" }];
  f.observation.obligations = [{ ...f.obligation }];
  delete f.observation.obligations[0].reviewedBy;
  delete f.observation.obligations[0].reviewedEvidence;
  replaceAuthority(f);
  writeFileSync(f.input, JSON.stringify(f.observation));
  assert.equal(f.call("admit").code, 0);
  const pass = f.call("verify");
  assert.equal(pass.code, 0, JSON.stringify(pass));
  assert.equal(pass.proofs[0].method, "squash");
});

test("changed snapshot metadata may replay but changed content is refused", async (t) => {
  const f = await fixture(t);
  assert.equal(f.call("admit").code, 0);
  f.observation.scanId = "scan-2";
  f.observation.observedAt = new Date(Date.now() + 1000).toISOString();
  writeFileSync(f.input, JSON.stringify(f.observation));
  assert.equal(f.call("admit").code, 0);
  f.observation.obligations[0].base = f.candidate;
  writeFileSync(f.input, JSON.stringify(f.observation));
  assert.equal(f.call("admit").code, 3);
});
test("failed remote and refused exception do not produce a verification PASS", async (t) => {
  const f = await fixture(t);
  assert.equal(f.call("admit").code, 0);
  run("git", ["remote", "set-url", "origin", "file:///missing-delivery-remote"], f.candidateRepo);
  const failed = f.call("verify");
  assert.equal(failed.code, 3);
  assert.equal(failed.reason, "REMOTE_UNPROVEN");
  run("git", ["remote", "set-url", "origin", f.obligation.repository], f.candidateRepo);
  f.observation.applicability = "owner-exception";
  writeFileSync(f.input, JSON.stringify(f.observation));
  assert.equal(f.call("admit").code, 3);
  assert.equal(f.call("verify").code, 3);
});
test("multi-obligation ticket requires all candidates on remote target", async (t) => {
  const f = await fixture(t);
  const original = { ...f.obligation };
  const next = changeCandidate(f, "base\nchange\nsecond\n");
  const second = { ...f.obligation, candidate: next, base: f.candidate };
  f.authority.obligations = [original, second];
  f.observation.obligations = [original, second];
  replaceAuthority(f);
  writeFileSync(f.input, JSON.stringify(f.observation));
  assert.equal(f.call("admit").code, 0);
  run("git", ["push", "-q", "origin", `${f.candidate}:main`], f.candidateRepo);
  assert.equal(f.call("verify").code, 3);
  run("git", ["push", "-q", "origin", "candidate:main"], f.candidateRepo);
  assert.equal(f.call("verify").code, 0);
});
test("fabricated cherry-pick mapping, failed fetch, and unbound create fail closed", async (t) => {
  const f = await fixture(t);
  run("git", ["checkout", "-q", "main"], f.repo);
  writeFileSync(join(f.repo, "other.txt"), "parallel\n");
  run("git", ["add", "other.txt"], f.repo);
  run("git", ["commit", "-qm", "parallel"], f.repo);
  run("git", ["cherry-pick", "-x", f.candidate], f.repo);
  const landed = run("git", ["rev-parse", "HEAD"], f.repo);
  run("git", ["push", "-q", "origin", "main"], f.repo);
  f.obligation.mapping = [{ original: f.candidate, landed: f.base, provenance: "cherry-pick-x" }];
  f.authority.obligations = [f.obligation];
  f.observation.obligations = [f.obligation];
  replaceAuthority(f);
  writeFileSync(f.input, JSON.stringify(f.observation));
  assert.equal(f.call("admit").code, 0);
  assert.equal(f.call("verify").code, 3);
  const req = JSON.parse(readFileSync(f.request)); req.operation = "create";
  writeFileSync(f.request, JSON.stringify(req));
  assert.equal(f.call("verify").reason, "PRECREATE_UNBOUND");
});
test("CLI refuses missing obligation and generation drift", async (t) => {
  const f = await fixture(t);
  f.observation.obligations = [];
  writeFileSync(f.input, JSON.stringify(f.observation));
  assert.equal(f.call("admit").code, 2);
  f.observation.obligations = [f.obligation];
  writeFileSync(f.input, JSON.stringify(f.observation));
  assert.equal(f.call("admit").code, 0);
  f.authority.generation = 2;
  replaceAuthority(f);
  assert.equal(f.call("verify").reason, "GENERATION_CHANGED");
});

test("native actor, missing declaration and fresh human holds refuse without provider mutation", async (t) => {
  const f = await fixture(t);
  writeFileSync(f.providerFile, JSON.stringify({ authority: f.authority, actor: "other-owner" }));
  assert.equal(f.call("admit").code, 3);
  writeFileSync(f.providerFile, JSON.stringify({ authority: f.authority, missing: true }));
  assert.equal(f.call("admit").code, 3);
  replaceAuthority(f);
  assert.equal(f.call("admit").code, 0);
  run("git", ["push", "-q", "origin", "candidate:main"], f.candidateRepo);
  assert.equal(f.call("verify").code, 0);
  writeFileSync(f.providerFile, JSON.stringify({ authority: f.authority, human: true }));
  assert.equal(f.call("verify").code, 3, "already Done still checks fresh holds");
  assert.ok(readFileSync(f.calls, "utf8").trim().split("\n").every((line) => line.startsWith("GET ")));
});

test("native non-code, mixed and allowed local-only exception are distinct outcomes", async (t) => {
  for (const applicability of ["non-code", "mixed", "owner-exception"]) {
    const f = await fixture(t);
    f.authority.applicability = f.observation.applicability = applicability;
    if (applicability !== "mixed") f.authority.obligations = f.observation.obligations = [];
    f.authority.allowance = { issuer: "tst-pm", evidence: "native-owner-reviewed", allowedOutcome: "completed" };
    if (applicability === "owner-exception") f.authority.localOnly = true;
    replaceAuthority(f);
    writeFileSync(f.input, JSON.stringify(f.observation));
    assert.equal(f.call("admit").code, 0);
    if (applicability === "mixed") {
      assert.equal(f.call("verify").code, 3);
      run("git", ["push", "-q", "origin", "candidate:main"], f.candidateRepo);
    }
    const pass = f.call("verify");
    assert.equal(pass.code, 0, JSON.stringify(pass));
    assert.equal(pass.integrated, applicability === "mixed");
    assert.equal(pass.reason, applicability === "mixed" ? "INTEGRATED" : "ALLOWED_OUTCOME");
  }
});

test("actual CLI tick, watcher child and schedule repeat never redispatch admitted implementation", async (t) => {
  const f = await fixture(t);
  assert.equal(f.call("admit").code, 0);
  const env = { ...f.env, KREBS_CANDYSTORE_URL: f.ticket.instance };
  for (const disposition of [{ lane: "ip" }, { lane: "done" }, { lane: "done", archived: true }]) {
    writeFileSync(f.providerFile, JSON.stringify({ authority: f.authority, ...disposition }));
    const tick = spawnSync(process.execPath, [cli, "tick", "--board", f.ticket.board, "--json", "--trigger", "schedule"], { env, encoding: "utf8", timeout: 45000 });
    assert.equal(tick.status, 0, tick.stderr || tick.stdout);
    const report = JSON.parse(tick.stdout);
    assert.equal(report.scopes[0].dispatches.length, 0);
    assert.equal(report.scopes[0].orphans.length, 0);
    assert.match(report.scopes[0].warnings.join(" "), /delivery record/);
  }
  const outcome = await childTickRunner({ script: cli, env })(f.ticket.board, { trigger: "turn-ended", detail: "fixture" });
  assert.equal(outcome.error, undefined);
  assert.ok(readFileSync(f.calls, "utf8").trim().split("\n").every((line) => line.startsWith("GET ")));
});

test("all registered repositories must pass and observation relocation cannot replace authority", async (t) => {
  const f = await fixture(t), g = await fixture(t);
  const registry = JSON.parse(readFileSync(f.registry));
  registry.agents["other-pm"] = { ...registry.agents["tst-pm"], repo: "other", project_path: g.repo, profile_name: "other-pm", bloodbank: { enabled: true, gateway_scope: "fleet", target_agent_id: "other-pm" }, plane: { workspace: f.ticket.workspace, project_id: "33333333-3333-4333-8333-333333333333", identifier: "OTH" } };
  writeFileSync(f.registry, JSON.stringify(registry));
  writeFileSync(join(g.repo, ".project.json"), JSON.stringify({ project_id: "other", ticket_provider: { type: "plane", state: "linked", workspace: f.ticket.workspace, board_id: registry.agents["other-pm"].plane.project_id } }));
  const second = { ...g.obligation, owner: "other-pm" };
  f.authority.obligations = f.observation.obligations = [f.obligation, second];
  replaceAuthority(f); writeFileSync(f.input, JSON.stringify(f.observation));
  assert.equal(f.call("admit").code, 0);
  run("git", ["push", "-q", "origin", "candidate:main"], f.candidateRepo);
  assert.equal(f.call("verify").code, 3);
  run("git", ["push", "-q", "origin", "candidate:main"], g.candidateRepo);
  assert.equal(f.call("verify").code, 0);
  f.observation.obligations = f.observation.obligations.map((o) => ({ ...o, repoPath: f.dir, remoteName: "untrusted-locator" }));
  f.observation.scanId = "relocated";
  writeFileSync(f.input, JSON.stringify(f.observation));
  assert.equal(f.call("admit").code, 0);
  assert.equal(f.call("verify").code, 0, "native repo locator wins over producer locator");
});

test("real failed fetch, missing record and partial squash mappings refuse", async (t) => {
  const f = await fixture(t);
  assert.equal(f.call("verify").code, 3, "absence never means non-code");
  assert.equal(f.call("admit").code, 0);
  run("git", ["merge", "--ff-only", "candidate"], f.repo);
  writeFileSync(join(f.repo, "target-only.txt"), "only in remote target\n");
  run("git", ["add", "target-only.txt"], f.repo);
  run("git", ["commit", "-qm", "advance remote target"], f.repo);
  run("git", ["push", "-q", "origin", "main"], f.repo);
  const target = run("git", ["rev-parse", "HEAD"], f.repo);
  // Corrupt only the disposable remote's target-only blob: advertisement works,
  // but upload-pack cannot supply the new graph absent from the source fetch.
  const blob = run("git", ["rev-parse", `${target}:target-only.txt`], f.repo);
  const object = join(f.bare, "objects", blob.slice(0, 2), blob.slice(2));
  const bytes = readFileSync(object);
  unlinkSync(object);
  assert.equal(f.call("verify").code, 3);
  writeFileSync(object, bytes);
  assert.equal(f.call("verify").code, 0);
  const g = await fixture(t);
  const next = changeCandidate(g, "base\nchange\nsecond\n");
  writeFileSync(join(g.repo, "file.txt"), "base\nchange\nsecond\n");
  run("git", ["add", "file.txt"], g.repo);
  run("git", ["commit", "-qm", `squash ${g.candidate} ${next}`], g.repo);
  const landed = run("git", ["rev-parse", "HEAD"], g.repo);
  run("git", ["push", "-q", "origin", "main"], g.repo);
  g.obligation.mapping = [{ original: g.candidate, landed, provenance: "owner-reviewed" }];
  g.authority.obligations = [{ ...g.obligation, reviewedBy: "tst-pm", reviewedEvidence: "partial-fixture" }];
  g.observation.obligations = [g.obligation];
  replaceAuthority(g); writeFileSync(g.input, JSON.stringify(g.observation));
  assert.equal(g.call("admit").code, 0);
  assert.equal(g.call("verify").code, 3, "all original commits must be mapped");
});
