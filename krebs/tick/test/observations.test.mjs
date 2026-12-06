// Actual CLI + real Git/Worktrunk observation-intake contract. No fixture authority producer.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, existsSync, mkdirSync, symlinkSync, unlinkSync, renameSync, readdirSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { canonicalRepository } from "../delivery/observations.mjs";

const cli = resolve(dirname(fileURLToPath(import.meta.url)), "../../bin/krebs.mjs");
const audit = fileURLToPath(new URL("./fixtures/observation-audit.mjs", import.meta.url));
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const receipt = [];
function run(bin, args, cwd) {
  const r = spawnSync(bin, args, { cwd, encoding: "utf8", timeout: 30000 });
  assert.equal(r.status, 0, `${bin} ${args.join(" ")}: ${r.stderr || r.stdout}`);
  return r.stdout.trim();
}
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "krebs-observation-")), repo = join(dir, "source"), bare = join(dir, "remote.git"), state = join(dir, "state"), log = join(dir, "effects.jsonl");
  run("git", ["init", "--bare", "-q", bare], dir);
  run("git", ["init", "-q", "-b", "main", repo], dir);
  run("git", ["config", "user.name", "Fixture"], repo);
  run("git", ["config", "user.email", "fixture@example.invalid"], repo);
  run("git", ["remote", "add", "origin", `file://${bare}`], repo);
  writeFileSync(join(repo, "code.txt"), "original\n");
  run("git", ["add", "code.txt"], repo); run("git", ["commit", "-qm", "base"], repo);
  const base = run("git", ["rev-parse", "HEAD"], repo);
  run("git", ["push", "-q", "origin", "main"], repo);
  run("wt", ["-C", repo, "switch", "-c", "unqualified", "--base", "main", "-y"], repo);
  const worker = join(repo, ".worktrees", "unqualified");
  writeFileSync(join(worker, "code.txt"), "candidate\n");
  run("git", ["add", "code.txt"], worker); run("git", ["commit", "-qm", "unqualified candidate"], worker);
  const oid = run("git", ["rev-parse", "HEAD"], worker);
  const at = "2026-11-30T20:00:00Z", evidence = { source: "fixture-scan", observedAt: at, reference: "scan://fixture/1" };
  const observation = {
    schema: "krebs.delivery.observation.v1", version: 1, producer: "pj-fixture", projectId: "registered-fixture", scanId: "scan-1", observedAt: at,
    manifestLocator: join(repo, ".project.json"), originalArtifactLocator: "scan://fixture/original.json", coverage: { complete: false, scope: "registered-fixture", errors: ["worker and hold scan unavailable"] },
    candidate: { repository: `file://${bare}`, oid, base, target: { repository: `file://${bare}`, ref: "refs/heads/main" }, locator: { repositoryPath: worker, worktree: worker, branch: "unqualified", remoteName: "origin" } },
    tickets: [{ provider: "plane", instance: "https://plane.example.invalid", workspace: "fleet", board: "fixture-board", ticket: "ticket-1", ref: "TST-1", scope: "fixture-pm", lane: "Done" }],
    owner: { state: "unresolved", agent: null, evidence: null }, protections: { worker: { state: "unknown", complete: false, evidence: null }, hold: { state: "unknown", complete: false, evidence: null }, dispositions: [{ kind: "unknown", evidence: null }] },
    worktrunk: { state: "observed", version: run("wt", ["--version"], repo), config: "fixture-native-config", integrationReason: "not-integrated", evidence, errors: [] },
    remoteObservations: [{ state: "error", method: "producer-cached-read", source: "fixture", startedAt: at, endedAt: at, repository: `file://${bare}`, ref: "refs/heads/main", oid: null, errors: ["fresh read unavailable"] }],
  };
  const input = join(dir, "input.json");
  const env = { ...process.env, KREBS_STATE_DIR: state, NODE_OPTIONS: `--import=${audit}`, KREBS_OBSERVATION_AUDIT: log, PLANE_BASE: "http://127.0.0.1:1", KREBS_CANDYSTORE_URL: "http://127.0.0.1:1", NATS_URL: "nats://127.0.0.1:1" };
  const call = (action, flag = "--input", value = input) => {
    const args = [cli, "delivery", action, ...(action === "observation-schema" ? ["--json"] : [flag, value, "--json"])];
    const r = spawnSync(process.execPath, args, { env, encoding: "utf8", timeout: 30000, maxBuffer: 4000000 });
    assert.ok(r.stdout, r.stderr || String(r.error));
    return { code: r.status, ...JSON.parse(r.stdout) };
  };
  const save = (v = observation, suffix = "\n") => { const bytes = Buffer.from(JSON.stringify(v, null, 2) + suffix); writeFileSync(input, bytes); return bytes; };
  save();
  return { dir, repo, bare, worker, state, log, base, oid, observation, input, env, call, save, evidence };
}
test("observation review: bare roots and symlinks are canonical but nested/nonbare identities refuse", () => {
  const f = fixture(); const first = f.call("ingest");
  const alias = join(f.dir, "native-symlink.git"); symlinkSync(f.bare, alias);
  const linked = structuredClone(f.observation); linked.candidate.repository = `file://${alias}`; f.save(linked);
  assert.equal(f.call("ingest").record.id, first.record.id);
  for (const path of [join(f.bare, "objects"), join(f.bare, "refs"), f.repo]) {
    const invalid = structuredClone(f.observation); invalid.candidate.repository = `file://${path}`; f.save(invalid);
    assert.equal(f.call("ingest").code, 2, `must not certify ${path}`);
  }
  noEffects(f);
});
test("observation review: portable/native Unicode URI and full-ref boundary corpus agree", () => {
  const f = fixture();
  const cases = [
    ["astral-over-limit", (v) => { v.producer = "😀".repeat(4097); }, false],
    ["query-uri", (v) => { v.candidate.repository = "https://example.invalid/team/repo?token=x"; }, false],
    ["target-query", (v) => { v.candidate.target.repository = "https://example.invalid/team/repo?token=x"; }, false],
    ["remote-query", (v) => { v.remoteObservations[0].repository = "https://example.invalid/team/repo?token=x"; }, false],
    ["uri-credentials", (v) => { v.candidate.repository = "https://name:secret@example.invalid/team/repo"; }, false],
    ["uri-dot-segment", (v) => { v.candidate.repository = "https://example.invalid/team/../repo"; }, false],
    ...[".hidden/x", "feature/.hidden", "feature..x", "feature.lock/x", "feature//x", "feature/", "feature.", "feature@{x", "feature x", "feature?x"].map((ref) => [ref, (v) => { v.candidate.target.ref = `refs/heads/${ref}`; }, false]),
    ["astral-at-limit", (v) => { v.producer = "😀".repeat(4096); }, true],
    ["valid-ssh", (v) => { v.candidate.repository = "ssh://git@EXAMPLE.invalid:22/team/repo.git"; }, true],
  ];
  const schema = resolve(dirname(cli), "../tick/delivery/observation-v1.schema.json");
  for (const [name, mutate, valid] of cases) {
    const value = structuredClone(f.observation); mutate(value); f.save(value);
    const python = spawnSync("python3", ["-c", "import json,sys,jsonschema; s=json.load(open(sys.argv[1])); jsonschema.Draft202012Validator.check_schema(s); v=json.load(open(sys.argv[2])); print(jsonschema.Draft202012Validator(s).is_valid(v))", schema, f.input], { encoding: "utf8", timeout: 10000 });
    assert.equal(python.status, 0, python.stderr);
    assert.equal(python.stdout.trim(), valid ? "True" : "False", name);
    assert.equal(f.call("validate-observation").code, valid ? 0 : 2, name);
    assert.equal(f.call("ingest").code, valid ? 0 : 2, name);
    if (!valid) {
      assert.equal(existsSync(f.state), false, `${name}: invalid input writes no state`);
      if (name.startsWith(".") || name.startsWith("feature")) assert.notEqual(spawnSync("git", ["check-ref-format", value.candidate.target.ref]).status, 0, name);
    }
  }
  const measured = noEffects(f);
  receipt.push({ case: "portable-native-boundaries", corpus: cases.length, ...measured });
});
test("observation review: malformed UTF8 refuses before writes and stored corruption returns 3", () => {
  const f = fixture();
  const bytes = f.save(); const marker = Buffer.from("pj-fixture"); const at = bytes.indexOf(marker); assert.ok(at > 0);
  const malformed = Buffer.concat([bytes.subarray(0, at), Buffer.from([0xff]), bytes.subarray(at + marker.length)]);
  writeFileSync(f.input, malformed);
  assert.equal(f.call("validate-observation").code, 2);
  assert.equal(f.call("ingest").code, 2); assert.equal(existsSync(f.state), false);
  f.save(); const a = f.call("ingest"); const badDigest = digest(malformed);
  writeFileSync(join(f.state, "delivery/snapshots", `${badDigest}.json`), malformed);
  assert.equal(f.call("read-snapshot", "--sha256", badDigest).code, 3);
  assert.equal(f.call("read-observation", "--id", a.record.id).code, 0);
  const record = join(f.state, "delivery/observations", `${a.record.id}.json`);
  const originalRecord = readFileSync(record);
  writeFileSync(record, malformed);
  assert.equal(f.call("read-observation", "--id", a.record.id).code, 3);
  writeFileSync(record, originalRecord);
  const invalidShape = Buffer.from(JSON.stringify({ ...f.observation, producer: 0 }));
  const shapeDigest = digest(invalidShape);
  writeFileSync(join(f.state, "delivery/snapshots", `${shapeDigest}.json`), invalidShape);
  assert.equal(f.call("read-snapshot", "--sha256", shapeDigest).code, 3);
  receipt.push({ case: "fatal-utf8", ...noEffects(f) });
});
test("observation CLI: completion is dark and outside the public dependency closure", () => {
  const f = fixture();
  const help = run(process.execPath, [cli, "delivery", "--help"], f.dir);
  assert.doesNotMatch(help, /accept|admit|verify|read-handoff|read-record/);
  const usage = run(process.execPath, [cli, "--usage-spec"], f.dir);
  assert.ok(usage.includes("observation"));
  assert.doesNotMatch(usage, /cmd "(?:accept|admit|verify|read-handoff|read-record)"/);
  for (const action of ["accept", "admit", "verify", "read-handoff", "read-record"]) assert.equal(f.call(action).code, 2);
  assert.equal(existsSync(f.state), false);
  assert.equal(f.call("validate-observation").code, 0);
  receipt.push({ case: "public-completion-dark", ...noEffects(f) });
});
function noEffects(f) {
  const entries = existsSync(f.log) ? readFileSync(f.log, "utf8").trim().split("\n").filter(Boolean).map(JSON.parse) : [];
  assert.ok(entries.length > 0, "preload observer actually ran");
  const modules = entries.filter((e) => e.kind === "delivery-module");
  assert.ok(modules.length > 0, "native loader observed public dependency closure");
  assert.ok(modules.every((e) => e.url.endsWith("/delivery/observations.mjs")), "no completion prototype loaded");
  const effects = entries.filter((e) => !["start", "git-read", "delivery-module"].includes(e.kind));
  assert.deepEqual(effects, [], "no effect process, network, LLM or turn invocation");
  assert.equal(existsSync(join(f.state, "tick-journal.jsonl")), false);
  return { observedCliProcesses: entries.filter((e) => e.kind === "start").length, observedDeliveryModules: [...new Set(modules.map((e) => e.url.split("/").at(-1)))], localGitReads: entries.filter((e) => e.kind === "git-read").length, effectProcesses: effects.length, llmOrTurnInvocations: 0 };
}
test("observation CLI: portable schema, invalid input writes nothing, exact bytes immutable readback", () => {
  const f = fixture();
  assert.equal(f.call("observation-schema").schema.$id, "urn:33god:krebs:delivery:observation:1");
  const bad = structuredClone(f.observation); bad.coverage.complete = "yes"; f.save(bad);
  assert.equal(f.call("ingest").code, 2); assert.equal(existsSync(f.state), false);
  const extra = structuredClone(f.observation); extra.candidate.authorized = true; f.save(extra);
  assert.equal(f.call("ingest").code, 2); assert.equal(existsSync(f.state), false);
  const bytes = f.save();
  assert.equal(f.call("validate-observation").reason, "OBSERVATION_VALID"); assert.equal(existsSync(f.state), false);
  const a = f.call("ingest"); assert.equal(a.code, 0); assert.equal(a.reason, "OBSERVATION_INGESTED");
  assert.equal(a.snapshot.sha256, digest(bytes));
  const stored = f.call("read-snapshot", "--sha256", a.snapshot.sha256);
  assert.deepEqual(Buffer.from(stored.bytes, "base64"), bytes);
  assert.deepEqual(readFileSync(join(f.state, a.snapshot.artifact)), bytes);
  unlinkSync(f.input);
  assert.equal(f.call("read-observation", "--id", a.record.id).record.id, a.record.id);
  receipt.push({ case: "exact-bytes", id: a.record.id, sha256: a.snapshot.sha256, artifact: a.snapshot.artifact, ...noEffects(f) });
});
test("observation CLI: replay, manifest/worktree relocation, terminal ticket/project aliases preserve identity", () => {
  const f = fixture(); const a = f.call("ingest"); const replay = f.call("ingest");
  assert.equal(replay.reason, "OBSERVATION_REPLAY"); assert.deepEqual(replay.record, a.record);
  const symlink = join(f.dir, "remote-alias.git"); symlinkSync(f.bare, symlink);
  const b = structuredClone(f.observation); b.projectId = "registered-alias"; b.manifestLocator = "/relocated/.project.json"; b.observedAt = "2026-12-01T01:00:00Z"; b.scanId = "scan-2";
  b.candidate.repository = `file://${symlink}`; b.candidate.target.repository = `file://${symlink}`;
  b.candidate.locator = { repositoryPath: f.repo, worktree: "/relocated/worker", branch: "new-name", remoteName: "not-a-grant" };
  b.tickets = [{ ...b.tickets[0], ticket: "ticket-2", ref: "TST-2", lane: "Cancelled" }];
  f.save(b); const refreshed = f.call("ingest"); assert.equal(refreshed.code, 0);
  assert.equal(refreshed.record.id, a.record.id); assert.equal(refreshed.record.actionIdentity, a.record.actionIdentity);
  assert.equal(refreshed.record.projects.length, 2); assert.equal(refreshed.record.tickets.length, 2); assert.equal(refreshed.record.observations.length, 2);
  assert.deepEqual(refreshed.record.tickets.map((t) => t.lane), ["Done", "Cancelled"]);
  const relocatedState = join(f.dir, "relocated-state"); renameSync(f.state, relocatedState); f.env.KREBS_STATE_DIR = relocatedState;
  assert.equal(f.call("read-observation", "--id", a.record.id).record.id, a.record.id);
  receipt.push({ case: "replay-relocation-aliases", id: a.record.id, associations: refreshed.record.tickets.length, ...noEffects(f) });
});
test("observation CLI: rewrite is distinct, evidence-bound lineage preserves source and refuses wrong repository/target", () => {
  const f = fixture(); const a = f.call("ingest");
  run("git", ["commit", "--amend", "-qm", "rewritten candidate same patch"], f.worker);
  const rewritten = run("git", ["rev-parse", "HEAD"], f.worker); assert.notEqual(rewritten, f.oid);
  const b = structuredClone(f.observation); b.candidate.oid = rewritten; b.candidate.rewriteMapping = [{ original: f.oid, landed: rewritten, method: "rebase", evidence: f.evidence }];
  b.lineage = { kind: "supersedes", previousRecord: a.record.id, evidence: { ...f.evidence, sha256: a.snapshot.sha256 } };
  const before = readdirSync(join(f.state, "delivery/snapshots")).length;
  const wrong = structuredClone(b); wrong.candidate.target.ref = "refs/heads/other"; f.save(wrong);
  assert.equal(f.call("ingest").code, 2); assert.equal(readdirSync(join(f.state, "delivery/snapshots")).length, before);
  const other = join(f.dir, "fork.git"); run("git", ["init", "--bare", "-q", other], f.dir);
  const fork = structuredClone(b); fork.candidate.repository = `file://${other}`; f.save(fork); assert.equal(f.call("ingest").code, 2);
  const missingEvidence = structuredClone(b); missingEvidence.lineage.evidence.sha256 = "e".repeat(64); f.save(missingEvidence);
  assert.equal(f.call("ingest").code, 2);
  f.save(b); const next = f.call("ingest"); assert.equal(next.code, 0); assert.notEqual(next.record.id, a.record.id);
  assert.equal(next.record.lineage[0].previousRecord, a.record.id);
  assert.equal(f.call("read-observation", "--id", a.record.id).record.identity.oid, f.oid);
  assert.equal(f.call("read-snapshot", "--sha256", a.snapshot.sha256).observation.candidate.oid, f.oid);
  receipt.push({ case: "rewrite-lineage", original: a.record.id, successor: next.record.id, ...noEffects(f) });
});
test("observation CLI: unknown target/protections/errors remain unknown; repeat invokes no effect or model", () => {
  const f = fixture(); f.observation.candidate.target = { repository: null, ref: null };
  f.observation.candidate.rewriteMapping = [{ original: f.oid, landed: f.base, method: "squash", evidence: f.evidence }];
  f.save();
  const a = f.call("ingest"); assert.equal(a.code, 0);
  for (const v of Object.values(a.record.effective)) assert.equal(v, "unknown");
  assert.equal(a.record.observations[0].coverage.complete, false);
  assert.equal(f.call("read-snapshot", "--sha256", a.snapshot.sha256).observation.remoteObservations[0].state, "error");
  for (let i = 0; i < 3; i++) assert.equal(f.call("ingest").reason, "OBSERVATION_REPLAY");
  assert.equal(run("git", ["rev-parse", "refs/heads/main"], f.bare), f.base);
  assert.equal(run("git", ["rev-parse", "HEAD"], f.worker), f.oid); assert.equal(existsSync(f.worker), true);
  receipt.push({ case: "unknown-no-effects", id: a.record.id, ...noEffects(f) });
});
test("observation CLI: URI equivalence is narrow and unrelated corruption never takes over", () => {
  assert.equal(canonicalRepository("git@EXAMPLE.invalid:team/repo.git").canonical, canonicalRepository("ssh://git@example.invalid:22/team/repo.git").canonical);
  assert.notEqual(canonicalRepository("https://example.invalid/team/fork.git").canonical, canonicalRepository("https://example.invalid/team/repo.git").canonical);
  assert.notEqual(canonicalRepository("https://example.invalid/team/repo").canonical, canonicalRepository("https://example.invalid/team/repo.git").canonical);
  for (const uri of ["https://name:secret@example.invalid/team/repo", "https://example.invalid/team/../repo", "https://example.invalid/team/repo?token=private"]) assert.throws(() => canonicalRepository(uri));
  const f = fixture(); const a = f.call("ingest");
  writeFileSync(join(f.state, "delivery/observations", `${"f".repeat(64)}.json`), "broken");
  assert.equal(f.call("ingest").reason, "OBSERVATION_REPLAY");
  const originalBytes = readFileSync(join(f.state, a.snapshot.artifact));
  const recordPath = join(f.state, "delivery/observations", `${a.record.id}.json`);
  const recordBytes = readFileSync(recordPath);
  writeFileSync(join(f.state, a.snapshot.artifact), "corrupt");
  assert.equal(f.call("ingest").code, 3);
  assert.equal(readFileSync(join(f.state, a.snapshot.artifact), "utf8"), "corrupt");
  writeFileSync(join(f.state, a.snapshot.artifact), originalBytes);
  unlinkSync(join(f.state, a.snapshot.artifact));
  assert.equal(f.call("ingest").code, 3, "missing referenced snapshot is corruption, not an absent record");
  assert.deepEqual(readFileSync(recordPath), recordBytes);
  writeFileSync(join(f.state, a.snapshot.artifact), originalBytes);
  writeFileSync(join(f.state, "delivery/admit.lock"), String(process.pid));
  assert.equal(f.call("ingest").code, 3, "live holder refuses without record mutation");
  unlinkSync(join(f.state, "delivery/admit.lock"));
  writeFileSync(join(f.state, "delivery/admit.lock"), "2147483647");
  assert.equal(f.call("ingest").reason, "OBSERVATION_REPLAY", "dead holder restart reuses the original record");
  noEffects(f);
  if (process.env.KREBS_OBSERVATION_RECEIPT) writeFileSync(process.env.KREBS_OBSERVATION_RECEIPT, JSON.stringify({ runtime: process.version, worktrunk: run("wt", ["--version"], f.repo), cases: receipt }, null, 2) + "\n");
});
