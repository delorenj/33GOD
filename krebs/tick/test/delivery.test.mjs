// Remote-effect/store mechanics under explicitly SYNTHETIC trusted input.
// Positives use a test-only subprocess loader, never the production authority
// adapter. authority-review negatives remove that loader and exercise refusal.
// These tests do NOT establish native owner acceptance or completion readiness.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync, spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, unlinkSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { childTickRunner } from "../watch.mjs";
import { runTick } from "../run.mjs";
import { Journal, defaultJournalPath } from "../journal.mjs";
import { loadBloodbank } from "../deps.mjs";
import { scopesFromRegistry } from "../registry.mjs";
import { FakePlane, fakePublisher, issue } from "./helpers.mjs";

async function acceptedDispatch(f) {
  const bb = loadBloodbank();
  const registry = await bb.registry.loadHermesRegistry(f.registry);
  const { scopes, skipped } = scopesFromRegistry(registry, { activation: bb.registry.bloodbankActivation });
  const plane = new FakePlane({ [f.ticket.board]: { issues: [{ ...issue({ seq: 1, state: "todo", labels: ["lifecycle:triaged"], updated: "2026-01-01T00:00:00Z" }), id: f.ticket.ticket, project: f.ticket.board }] } });
  const journal = new Journal(defaultJournalPath(f.env));
  const report = await runTick({ registry, scopes, skipped, plane, fleet: bb.fleet, nats: bb.nats, journal, publish: fakePublisher(), now: () => new Date("2026-11-30T17:00:00Z") });
  assert.equal(report.scopes[0].dispatches[0].result, "dispatched", JSON.stringify(report));
  assert.ok(journal.read().some((e) => e.action === "dispatch.publish" && e.ok));
}

const cli = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "bin", "krebs.mjs");
const prototype = fileURLToPath(new URL("./fixtures/delivery-prototype.mjs", import.meta.url));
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
  writeFileSync(calls, "");
  const env = { ...process.env, KREBS_STATE_DIR: state, HERMES_AGENTS_REGISTRY: registry, PLANE_BASE: ticket.instance, PLANE_API_KEY: "fixture-read-only",
    // Mechanics-only trusted boundary. Never a production authority interface.
    NODE_OPTIONS: `--import=${fileURLToPath(new URL("./fixtures/delivery-boundary-loader.mjs", import.meta.url))}`,
    KREBS_TEST_TRUSTED_BOUNDARY: providerFile,
    // The fixture rewrites the board out of band (providerFile), which no pilot write invalidates.
    PLANE_META_CACHE_DIR: join(dir, "plane-cache"), PLANE_RECENT_CACHE_TTL_S: "0" };
  const input = join(dir, "observation.json"), request = join(dir, "request.json");
  writeFileSync(input, JSON.stringify(observation));
  writeFileSync(request, JSON.stringify({ version: 1, ticket, operation: "close", destinationGroup: "completed" }));
  const call = (verb, file = verb === "admit" ? input : request) => {
    const r = spawnSync(process.execPath, [prototype, "delivery", verb, "--input", file, "--json"], { env, encoding: "utf8", timeout: 45000 });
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
async function dispatchedFixture(t, { nativeActor = true } = {}) {
  const f = await fixture(t);
  run("git", ["branch", "-m", "TST-1-candidate"], f.candidateRepo);
  run("git", ["commit", "--amend", "-qm", "TST-1: accepted implementation"], f.candidateRepo);
  f.obligation.candidate = run("git", ["rev-parse", "HEAD"], f.candidateRepo);
  f.obligation.base = f.base;
  writeFileSync(f.input, JSON.stringify(f.observation));
  const registry = JSON.parse(readFileSync(f.registry));
  if (!nativeActor) delete registry.agents["tst-pm"].company_identity;
  writeFileSync(f.registry, JSON.stringify(registry));
  writeFileSync(f.providerFile, JSON.stringify({ authority: f.authority, missing: true }));
  await acceptedDispatch(f);
  delete f.env.NODE_OPTIONS;
  delete f.env.KREBS_TEST_TRUSTED_BOUNDARY;
  return f;
}

test("authority-review: advertised preview HEAD cannot grant an accepted target", async (t) => {
  const f = await dispatchedFixture(t);
  run("git", ["push", "-q", "origin", "HEAD:preview"], f.candidateRepo);
  run("git", ["symbolic-ref", "HEAD", "refs/heads/preview"], f.bare);
  f.obligation.targetRef = "refs/heads/preview";
  writeFileSync(f.input, JSON.stringify(f.observation));
  assert.equal(run("git", ["rev-parse", "refs/heads/main"], f.bare), f.base);
  assert.equal(run("git", ["rev-parse", "refs/heads/preview"], f.bare), f.obligation.candidate);
  const admitted = f.call("admit");
  assert.equal(admitted.code, 3, "advertised preview is discovery, never an accepted target grant");
  const verdict = f.call("verify");
  assert.equal(verdict.code, 3);
  assert.equal(verdict.reason, "AUTHORITY_UNKNOWN");
  assert.notEqual(verdict.integrated, true);
});

test("authority-review: unqualified and detached obligations cannot be omitted as complete", async (t) => {
  const f = await dispatchedFixture(t);
  run("git", ["symbolic-ref", "HEAD", "refs/heads/main"], f.bare);
  run("git", ["push", "-q", "origin", "HEAD:main"], f.candidateRepo);
  run("wt", ["-C", f.repo, "switch", "-c", "unqualified-worker", "--base", f.base, "-y"], f.repo);
  const other = join(f.repo, ".worktrees", "unqualified-worker");
  writeFileSync(join(other, "unqualified.txt"), "unlanded obligation\n");
  run("git", ["add", "unqualified.txt"], other);
  run("git", ["commit", "-qm", "TST-1: second implementation obligation"], other);
  const omitted = run("git", ["rev-parse", "HEAD"], other);
  assert.notEqual(omitted, f.obligation.candidate);
  assert.notEqual(spawnSync("git", ["merge-base", "--is-ancestor", omitted, "refs/heads/main"], { cwd: f.bare }).status, 0);
  const assertUnknown = (why) => {
    assert.equal(f.call("admit").code, 3, why);
    assert.equal(f.call("verify").reason, "AUTHORITY_UNKNOWN", why);
  };
  assertUnknown("a one-obligation observation cannot certify a hidden unqualified candidate");
  run("git", ["checkout", "--detach", "-q", omitted], other);
  run("git", ["branch", "-D", "unqualified-worker"], other);
  assertUnknown("a detached worker candidate still lacks accepted exhaustive handoff");
  f.obligation.base = f.obligation.candidate;
  writeFileSync(f.input, JSON.stringify(f.observation));
  assertUnknown("caller base substitution cannot supply handoff authority");
  f.obligation.base = f.base;
  writeFileSync(join(f.candidateRepo, "file.txt"), "base\nchange\nlater tip\n");
  run("git", ["add", "file.txt"], f.candidateRepo);
  run("git", ["commit", "-qm", "TST-1: arbitrary later branch tip"], f.candidateRepo);
  f.obligation.candidate = run("git", ["rev-parse", "HEAD"], f.candidateRepo);
  run("git", ["push", "-q", "origin", "HEAD:main"], f.candidateRepo);
  writeFileSync(f.input, JSON.stringify(f.observation));
  assertUnknown("old dispatch cannot authorize arbitrary later matching branch tips");
});

test("authority-review: dispatch alone refuses with or without native actor mapping", async (t) => {
  for (const nativeActor of [true, false]) {
    const f = await dispatchedFixture(t, { nativeActor });
    run("git", ["symbolic-ref", "HEAD", "refs/heads/main"], f.bare);
    run("git", ["push", "-q", "origin", "HEAD:main"], f.candidateRepo);
    assert.equal(f.call("admit").code, 3, "successful dispatch has no accepted candidate/target/handoff binding");
    assert.equal(f.call("verify").reason, "AUTHORITY_UNKNOWN");
    assert.ok(readFileSync(f.calls, "utf8").trim().split("\n").filter(Boolean).every((line) => line.startsWith("GET ")));
  }
});

test("review: current remote effects survive normal, cherry-pick and squash landing", async (t) => {
  for (const method of ["ancestry", "cherry-pick", "squash"]) {
    const f = await fixture(t);
    if (method === "ancestry") run("git", ["merge", "--ff-only", "candidate"], f.repo);
    else {
      writeFileSync(join(f.repo, "unrelated.txt"), "parallel\n");
      run("git", ["add", "unrelated.txt"], f.repo);
      run("git", ["commit", "-qm", "parallel"], f.repo);
      if (method === "cherry-pick") run("git", ["cherry-pick", "-x", f.candidate], f.repo);
      else {
        run("git", ["merge", "--squash", "candidate"], f.repo);
        run("git", ["commit", "-qm", `squash ${f.candidate}`], f.repo);
      }
    }
    const landed = run("git", ["rev-parse", "HEAD"], f.repo);
    if (method !== "ancestry") {
      f.obligation.mapping = [{ original: f.candidate, landed, provenance: method === "cherry-pick" ? "cherry-pick-x" : "owner-reviewed" }];
      f.authority.obligations = [{ ...f.obligation, ...(method === "squash" ? { reviewedBy: "tst-pm", reviewedEvidence: "fixture-reviewed" } : {}) }];
      replaceAuthority(f); writeFileSync(f.input, JSON.stringify(f.observation));
    }
    assert.equal(f.call("admit").code, 0);
    run("git", ["push", "-q", "origin", "main"], f.repo);
    assert.equal(f.call("verify").code, 0);
    writeFileSync(join(f.repo, "later-unrelated.txt"), "preserve\n");
    run("git", ["add", "later-unrelated.txt"], f.repo);
    run("git", ["commit", "-qm", "unrelated successor"], f.repo);
    run("git", ["push", "-q", "origin", "main"], f.repo);
    assert.equal(f.call("verify").code, 0, "unrelated target changes remain allowed");
    run("git", ["revert", "--no-edit", landed], f.repo);
    run("git", ["push", "-q", "origin", "main"], f.repo);
    assert.equal(f.call("verify").code, 3, `${method} intentional revert is not current integration`);
    writeFileSync(join(f.repo, "file.txt"), "overwritten\n");
    run("git", ["add", "file.txt"], f.repo);
    run("git", ["commit", "-qm", "intentional replacement"], f.repo);
    run("git", ["push", "-q", "origin", "main"], f.repo);
    assert.equal(f.call("verify").code, 3, `${method} overwritten effect refuses`);
    assert.equal(run("git", ["show", "main:file.txt"], f.bare), "overwritten", "verification never reapplies effects");
  }
});

test("review: same-path successor is conservatively unknown without authenticated disposition", async (t) => {
  const f = await fixture(t);
  const original = { ...f.obligation };
  changeCandidate(f, "base\nchange\nsuccessor\n");
  f.authority.obligations = f.observation.obligations = [original, { ...f.obligation }];
  replaceAuthority(f); writeFileSync(f.input, JSON.stringify(f.observation));
  assert.equal(f.call("admit").code, 0);
  run("git", ["push", "-q", "origin", "candidate:main"], f.candidateRepo);
  assert.equal(f.call("verify").code, 3, "historical earlier obligation is not silently waived");
});

test("review: deletion cannot pass after a directory replaces the deleted path", async (t) => {
  const f = await fixture(t);
  unlinkSync(join(f.candidateRepo, "file.txt"));
  run("git", ["add", "file.txt"], f.candidateRepo);
  run("git", ["commit", "-qm", "delete file"], f.candidateRepo);
  f.obligation.candidate = run("git", ["rev-parse", "HEAD"], f.candidateRepo);
  replaceAuthority(f); writeFileSync(f.input, JSON.stringify(f.observation));
  assert.equal(f.call("admit").code, 0);
  run("git", ["merge", "--ff-only", "candidate"], f.repo);
  run("git", ["push", "-q", "origin", "main"], f.repo);
  assert.equal(f.call("verify").code, 0);
  mkdirSync(join(f.repo, "file.txt"));
  writeFileSync(join(f.repo, "file.txt", "replacement"), "different type\n");
  run("git", ["add", "file.txt"], f.repo);
  run("git", ["commit", "-qm", "replace deletion with directory"], f.repo);
  run("git", ["push", "-q", "origin", "main"], f.repo);
  assert.equal(f.call("verify").code, 3);
});

test("review: corrupt record is scoped to complete native identity", async (t) => {
  const f = await fixture(t);
  const { hasDeliveryRecord, inspectDeliveryRecord, recordPath } = await import("../delivery/store.mjs");
  assert.equal(f.call("admit").code, 0);
  const other = { ...f.ticket, instance: "https://other.invalid", workspace: "other", board: "33333333-3333-4333-8333-333333333333" };
  writeFileSync(recordPath(other, f.env), "{corrupt");
  assert.equal(hasDeliveryRecord(f.ticket, f.env), true);
  assert.equal(inspectDeliveryRecord(other, f.env).state, "corrupt");
  const localRecord = JSON.parse(readFileSync(recordPath(f.ticket, f.env)));
  const sameIds = { ...f.ticket, instance: "https://other-instance.invalid" };
  writeFileSync(recordPath(sameIds, f.env), JSON.stringify({ ...localRecord, ticket: sameIds, item: `delivery:${(await import("../delivery/schema.mjs")).ticketKey(sameIds)}` }));
  assert.equal(hasDeliveryRecord(sameIds, f.env), true, "healthy same UUIDs on another instance remain separate");
  for (const ticket of [{ ...other, instance: "https://third.invalid" }, { ...other, workspace: "third" }, { ...other, board: f.ticket.board }, { ...other, ticket: "44444444-4444-4444-8444-444444444444" }]) {
    assert.equal(hasDeliveryRecord(ticket, f.env), false, "unrelated corrupt record cannot claim identity");
  }
});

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
    const consumer = spawnSync(process.env.KREBS_CONSUMER_NODE, [fileURLToPath(new URL("./fixtures/delivery-consumer.mjs", import.meta.url)), process.execPath, prototype, f.request], { env: f.env, encoding: "utf8", timeout: 45_000 });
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
  writeFileSync(join(f.candidateRepo, "second.txt"), "independent obligation\n");
  run("git", ["add", "second.txt"], f.candidateRepo);
  run("git", ["commit", "-qm", "second source obligation"], f.candidateRepo);
  const next = run("git", ["rev-parse", "HEAD"], f.candidateRepo);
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
  assert.ok(readFileSync(f.calls, "utf8").trim().split("\n").filter(Boolean).every((line) => line.startsWith("GET ")));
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

test("review: observation admission never takes over ordinary lifecycle", async (t) => {
  const f = await fixture(t);
  const env = { ...f.env, KREBS_CANDYSTORE_URL: f.ticket.instance };
  const plan = () => {
    const result = JSON.parse(run(process.execPath, [cli, "tick", "--dry-run", "--board", f.ticket.board, "--json"], f.dir, env));
    const s = result.scopes[0];
    // Strip volatile Candystore request timestamps; lifecycle decisions remain exact.
    return JSON.parse(JSON.stringify({ dispatches: s.dispatches, orphans: s.orphans, reviews: s.reviews, triage: s.triage, warnings: s.warnings, occupied: s.occupied }).replace(/from=[^&\s)]+/g, "from=<bounded-window>"));
  };
  for (const applicability of ["code", "non-code", "mixed"]) {
    f.authority.applicability = f.observation.applicability = applicability;
    f.authority.obligations = f.observation.obligations = applicability === "non-code" ? [] : [f.obligation];
    if (applicability !== "code") f.authority.allowance = { issuer: "tst-pm", evidence: "fixture-allowance", allowedOutcome: "completed" };
    else delete f.authority.allowance;
    replaceAuthority(f); writeFileSync(f.input, JSON.stringify(f.observation));
    // Separate native state roots prevent one applicability fixture from revising another record.
    env.KREBS_STATE_DIR = f.env.KREBS_STATE_DIR = join(f.dir, `state-${applicability}`);
    const before = plan();
    assert.equal(f.call("admit").code, 0);
    assert.deepEqual(plan(), before, `${applicability} admission cannot withhold board work`);
    f.authority.generation++;
    replaceAuthority(f);
    assert.equal(f.call("verify").code, 3);
    assert.deepEqual(plan(), before, "changed generation cannot trap ordinary work");
    for (const disposition of [{ lane: "todo" }, { lane: "ip", review: true }, { lane: "done" }, { lane: "done", archived: true }]) {
      writeFileSync(f.providerFile, JSON.stringify({ authority: f.authority, ...disposition }));
      const populated = plan();
      const saved = env.KREBS_STATE_DIR;
      env.KREBS_STATE_DIR = join(f.dir, "no-admission");
      assert.deepEqual(plan(), populated, "reopened/review/terminal lifecycle is independent of observations");
      env.KREBS_STATE_DIR = saved;
    }
    replaceAuthority(f);
  }
  const outcome = await childTickRunner({ script: cli, env })(f.ticket.board, { trigger: "turn-ended", detail: "fixture" });
  assert.equal(outcome.error, undefined);
  assert.ok(readFileSync(f.calls, "utf8").trim().split("\n").filter(Boolean).every((line) => line.startsWith("GET ")));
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
