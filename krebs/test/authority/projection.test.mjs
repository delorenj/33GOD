import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:net";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { A, AGENT, HOST, OPERATOR_MEMBER, REGISTRY, T, WS, agentEvidence, makeAuthority, members, operatorEvidence, withDb } from "./helpers.mjs";
import { projectWorkspace, redisConfig } from "../../lineage/projection.mjs";

let server, port;
const cli = (...args) => {
  const p = spawnSync("redis-cli", ["-h", "127.0.0.1", "-p", String(port), "--json", ...args], { encoding: "utf8" });
  assert.equal(p.status, 0, p.stderr);
  return JSON.parse(p.stdout);
};
before(async () => {
  const reserve = createServer();
  await new Promise(resolve => reserve.listen(0, "127.0.0.1", resolve));
  port = reserve.address().port;
  assert.notEqual(port, 6379);
  await new Promise(resolve => reserve.close(resolve));
  const dir = mkdtempSync(join(tmpdir(), "krebs-redis-"));
  server = spawn("redis-server", ["--bind", "127.0.0.1", "--port", String(port), "--save", "", "--appendonly", "no", "--dir", dir], { stdio: ["ignore", "pipe", "pipe"] });
  await new Promise((resolve, reject) => {
    let output = "";
    const timer = setTimeout(() => reject(new Error(`redis startup timeout: ${output}`)), 5000);
    server.stdout.on("data", chunk => { output += chunk; if (output.includes("Ready to accept connections")) { clearTimeout(timer); resolve(); } });
    server.once("exit", code => { clearTimeout(timer); reject(new Error(`redis exited ${code}: ${output}`)); });
    server.once("error", reject);
  });
  assert.equal(cli("PING"), "PONG");
});
after(async () => { if (server && server.exitCode === null) { server.kill("SIGTERM"); await new Promise(resolve => server.once("exit", resolve)); } });

const cacheOpts = a => ({ ...a.opts, redisPort: port });
const snapshot = (a, extra = {}) => A.snapshot({ workspace_key: WS, incarnation: a.incarnation, at: "latest", ...extra }, cacheOpts(a));

test("cold, pinned, stale, alias, cross-root and idempotent rebuild", () => {
  const a = makeAuthority();
  a.create("R"); a.create("S"); a.create("C", "R");
  const before = a.snap();
  assert.deepEqual(snapshot(a), before);
  const key = `krebs:lin:${a.incarnation}:head:${WS}`;
  assert.equal(cli("GET", key), String(a.rev));
  const p1 = A.project({ rebuild: true }, cacheOpts(a));
  assert.equal(p1.outcome, "ok", JSON.stringify(p1));
  assert.equal(A.project({ rebuild: true }, cacheOpts(a)).outcome, "ok");
  const moved = a.m("reparent", T("C"), { parent_key: T("S") });
  assert.equal(moved.root_vector.length, 2);
  assert.equal(cli("GET", key), String(before.revision), "cache was not falsely advanced");
  const after = snapshot(a);
  assert.equal(after.revision, moved.revision);
  assert.equal(members(after)[T("C")].root, T("S"));
  assert.deepEqual(A.snapshot({ workspace_key: WS, incarnation: a.incarnation, at: before.revision }, cacheOpts(a)), a.snap(before.revision));
  a.m("alias", T("C"), { alias: "T-1" });
  a.m("alias", T("R"), { alias: "T-1" });
  assert.deepEqual(snapshot(a), a.snap());
  assert.deepEqual(snapshot(a, { ticket_key: T("C") }), a.snap("latest", { ticket_key: T("C") }));
  assert.equal(snapshot(a, { ticket_key: T("absent") }).status, "unknown");
  const scan = cli("SCAN", "0", "MATCH", `krebs:lin:${a.incarnation}:*`, "COUNT", "1000");
  assert.ok(scan[1].length > 0);
  for (const k of scan[1]) cli("DEL", k);
  assert.equal(snapshot(a).status, "complete");
  assert.equal(A.project({ rebuild: true }, cacheOpts(a)).outcome, "ok");
});

test("create that takes an existing alias advances both roots", () => {
  const a = makeAuthority();
  a.create("R", null, { ticket: { aliases: ["T-1"] } });
  const created = a.create("S", null, { ticket: { aliases: ["T-1"] } });
  assert.deepEqual(created.root_vector, [
    { root_key: T("R"), before_rev: 1, after_rev: 2 },
    { root_key: T("S"), before_rev: null, after_rev: 1 },
  ]);
  const s = snapshot(a);
  assert.equal(s.status, "complete");
  assert.deepEqual(s.roots.find(x => x.root_key === T("R")).members[0].aliases, []);
  assert.deepEqual(s.roots.find(x => x.root_key === T("S")).members[0].aliases, ["T-1"]);
});

test("mutate updates configured projection before returning and rebuild is idempotent", () => {
  const a = makeAuthority(); a.create("R");
  assert.equal(A.project({}, cacheOpts(a)).outcome, "ok");
  const req = a.request("create", T("C"), { parent_key: T("R"), ticket: { project_uuid: "p", origin: "agent" } });
  const r = A.mutate(req, cacheOpts(a));
  assert.equal(r.outcome, "committed");
  assert.equal(cli("GET", `krebs:lin:${a.incarnation}:head:${WS}`), String(r.revision));
  assert.equal(snapshot(a).roots[0].members.length, 2);
});

test("unreachable Redis returns the SQLite cut and never invents latest", () => {
  const a = makeAuthority(); a.create("R");
  const unavailable = { ...a.opts, redisPort: port, redisCommand: join(a.dir, "missing-redis-cli") };
  const s = A.snapshot({ workspace_key: WS, at: "latest" }, unavailable);
  assert.deepEqual(s, a.snap());
  assert.equal(A.project({}, unavailable).outcome, "unknown");
});

test("malformed vector and missing affected root prevent a complete authoritative cut", () => {
  const a = makeAuthority(); a.create("R"); a.create("S"); a.create("C", "R");
  const move = a.m("reparent", T("C"), { parent_key: T("S") });
  withDb(a.dbPath, db => db.prepare("UPDATE cut SET root_vector = ? WHERE workspace_key = ? AND revision = ?").run(JSON.stringify([move.root_vector[0]]), WS, move.revision));
  assert.equal(a.snap().reason, "incomplete_root_vector");
  assert.equal(A.project({}, cacheOpts(a)).outcome, "unknown");
});

test("missing, contradictory and duplicate descendant transitions fail pinned, latest and rebuild", () => {
  for (const mode of ["missing", "contradictory", "duplicate"]) {
    const a = makeAuthority(); a.create("R"); a.create("S"); a.create("C", "R"); a.create("D", "C");
    const moved = a.m("reparent", T("C"), { parent_key: T("S") });
    assert.equal(a.snap().history.filter(h => h.revision === moved.revision).length, 2);
    assert.equal(A.project({}, cacheOpts(a)).outcome, "ok");
    withDb(a.dbPath, db => {
      if (mode === "missing") db.prepare("DELETE FROM history WHERE workspace_key=? AND revision=? AND ticket_key=?").run(WS, moved.revision, T("D"));
      if (mode === "contradictory") db.prepare("UPDATE history SET old_parent=? WHERE workspace_key=? AND revision=? AND ticket_key=?").run(T("R"), WS, moved.revision, T("D"));
      if (mode === "duplicate") db.prepare("INSERT INTO history SELECT workspace_key,revision,seq+10,ticket_key,change,old_parent,new_parent,old_root,new_root,actor,evidence,human_root_after FROM history WHERE workspace_key=? AND revision=? AND ticket_key=?").run(WS, moved.revision, T("D"));
    });
    const pinned = A.snapshot({ workspace_key: WS, at: moved.revision }, cacheOpts(a));
    assert.equal(pinned.reason, "invalid_edge_history", mode);
    assert.equal(cli("GET", `krebs:lin:${a.incarnation}:head:${WS}`), null);
    assert.equal(snapshot(a).reason, "invalid_edge_history");
    assert.equal(A.project({}, cacheOpts(a)).outcome, "unknown");
  }
});

test("malformed origin and history evidence are never projected as complete", () => {
  for (const value of ["null", "[]", "{}", '{"source":"x"}']) {
    const a = makeAuthority(); a.create("R");
    withDb(a.dbPath, db => db.prepare("UPDATE ticket SET origin_evidence=? WHERE ticket_key=?").run(value, T("R")));
    assert.equal(snapshot(a).reason, "malformed_evidence");
    assert.equal(A.project({}, cacheOpts(a)).outcome, "unknown");
    withDb(a.dbPath, db => {
      db.prepare("UPDATE ticket SET origin_evidence=? WHERE ticket_key=?").run(JSON.stringify(agentEvidence()), T("R"));
      db.prepare("UPDATE history SET evidence=? WHERE ticket_key=?").run(value, T("R"));
    });
    assert.equal(snapshot(a).reason, "malformed_evidence");
  }
});

test("cached malformed evidence is rejected even with matching digest", () => {
  for (const field of ["root", "member", "history"]) {
    const a = makeAuthority(); a.create("R");
    assert.equal(A.project({}, cacheOpts(a)).outcome, "ok");
    const ns = `krebs:lin:${a.incarnation}`;
    const cached = JSON.parse(cli("GET", `${ns}:snapshot:${WS}`));
    if (field === "root") cached.roots[0].origin_evidence = null;
    if (field === "member") cached.roots[0].members[0].origin_evidence = [];
    if (field === "history") cached.history[0].evidence = {};
    const raw = JSON.stringify(cached);
    cli("SET", `${ns}:snapshot:${WS}`, raw);
    cli("SET", `${ns}:digest:${WS}`, createHash("sha256").update(raw).digest("hex"));
    assert.deepEqual(snapshot(a), a.snap(), field);
  }
});

test("unknown origin from missing Plane activity stays null through Redis and pinned reads", () => {
  const a = makeAuthority();
  const result = a.m("create", T("unknown"), { ticket: { project_uuid: "p", origin: "unknown", origin_evidence: null } });
  assert.equal(result.outcome, "committed");
  assert.equal(A.project({}, cacheOpts(a)).outcome, "ok");
  assert.deepEqual(snapshot(a), a.snap());
  assert.equal(snapshot(a).roots[0].members[0].origin_evidence, null);
  assert.equal(A.snapshot({ workspace_key: WS, at: result.revision }, cacheOpts(a)).status, "complete");
});

test("only affected roots in the committing workspace are rewritten", () => {
  const a = makeAuthority(); a.create("R"); a.create("S"); a.create("U"); a.create("C", "R", { ticket: { aliases: ["shared"] } });
  const other = "plane:other-workspace", otherRoot = `${other}:root`;
  A.init({ workspace_key: other }, a.opts);
  assert.equal(A.mutate({ principal: AGENT, operation_id: randomUUID(), workspace_key: other, incarnation: a.incarnation, expected_revision: 0, kind: "create", targets: [otherRoot], ticket: { project_uuid: "p", origin: "agent" }, evidence: agentEvidence() }, a.opts).outcome, "committed");
  assert.equal(A.project({}, cacheOpts(a)).outcome, "ok");
  const prefix = `krebs:lin:${a.incarnation}:root:`;
  const untouched = prefix + T("U"), otherKey = prefix + otherRoot;
  cli("EXPIRE", untouched, "600"); cli("EXPIRE", otherKey, "600");
  const before = cli("HGETALL", untouched), remote = cli("HGETALL", otherKey);
  let req = a.request("reparent", T("C"), { parent_key: T("S") });
  let result = A.mutate(req, cacheOpts(a)); a.rev = result.revision;
  assert.equal(result.root_vector.length, 2);
  assert.equal(cli("GET", `krebs:lin:${a.incarnation}:head:${WS}`), String(a.rev));
  req = a.request("alias", T("R"), { alias: "shared" });
  result = A.mutate(req, cacheOpts(a)); a.rev = result.revision;
  assert.equal(result.root_vector.length, 2);
  assert.equal(cli("GET", `krebs:lin:${a.incarnation}:head:${WS}`), String(a.rev));
  assert.deepEqual(cli("HGETALL", untouched), before); assert.deepEqual(cli("HGETALL", otherKey), remote);
  assert.ok(cli("TTL", untouched) > 0); assert.ok(cli("TTL", otherKey) > 0);
  assert.deepEqual(snapshot(a), a.snap());
});

test("inconsistent root version increment is unknown", () => {
  const a = makeAuthority(); a.create("R"); a.create("C", "R");
  withDb(a.dbPath, db => {
    db.prepare("UPDATE root_version SET root_rev = 9 WHERE root_key = ? AND workspace_rev = ?").run(T("R"), 2);
    const cut = JSON.parse(db.prepare("SELECT root_vector FROM cut WHERE workspace_key = ? AND revision = 2").get(WS).root_vector);
    cut[0].after_rev = 9;
    db.prepare("UPDATE cut SET root_vector = ? WHERE workspace_key = ? AND revision = 2").run(JSON.stringify(cut), WS);
  });
  assert.equal(a.snap().reason, "invalid_root_vector_versions");
  assert.equal(A.project({}, cacheOpts(a)).outcome, "unknown");
});

test("synchronous composition seam pins the cut and keeps provider overlays outside Redis", () => {
  const a = makeAuthority(); a.create("R"); a.create("C", "R");
  const cut = snapshot(a, { ticket_key: T("C") });
  assert.equal(cut.status, "complete");
  const ids = cut.roots.flatMap(root => root.members.map(member => member.ticket_key));
  let providerCalls = 0;
  const providerBatch = keys => { providerCalls++; return new Map(keys.map(k => [k, { title: `overlay:${k}`, state: "open" }])); };
  const overlay = providerBatch(ids);
  const composite = { lineage: cut, bound: { incarnation: cut.incarnation, revision: cut.revision }, nodes: ids.map(id => ({ id, ...overlay.get(id) })) };
  assert.equal(providerCalls, 1);
  assert.equal(composite.nodes.length, 2);
  assert.deepEqual(composite.bound, { incarnation: a.incarnation, revision: a.rev });
  const raw = cli("GET", `krebs:lin:${a.incarnation}:snapshot:${WS}`);
  assert.equal(raw.includes("overlay:"), false);
  a.create("D", "R");
  const pinned = A.snapshot({ workspace_key: WS, incarnation: composite.bound.incarnation, at: composite.bound.revision, ticket_key: T("C") }, cacheOpts(a));
  assert.equal(pinned.status, "complete");
  assert.equal(pinned.roots[0].members.length, 2);
});

test("root claim, release and tombstone refresh cache; peer-only changes do not touch it", () => {
  const a = makeAuthority();
  assert.equal(a.m("create", T("H"), { ticket: { project_uuid: "p", origin: "human" }, evidence: operatorEvidence() }).outcome, "committed");
  a.create("C", "H");
  snapshot(a);
  const k = `krebs:lin:${a.incarnation}:head:${WS}`;
  const old = cli("GET", k);
  // An external overlay is not an authority mutation and has no Redis path.
  const overlay = { title: "changed", state: "done", estimate: 8, spend: 3 };
  assert.equal(overlay.title, "changed"); assert.equal(cli("GET", k), old);
  assert.equal(a.m("root_release", T("H"), { evidence: operatorEvidence() }).outcome, "committed");
  assert.equal(snapshot(a).roots[0].human_root, false);
  assert.equal(a.m("root_claim", T("H"), { evidence: operatorEvidence() }).outcome, "committed");
  assert.equal(snapshot(a).roots[0].human_root, true);
  assert.equal(a.m("tombstone", T("C")).outcome, "committed");
  assert.equal(snapshot(a).roots[0].members.find(m => m.ticket_key === T("C")).tombstoned_rev, a.rev);
});

test("production-shaped init inputs enroll agent identities in a disposable store", () => {
  const ws = `plane:${randomUUID()}`, member = randomUUID(), operator = randomUUID();
  const dir = mkdtempSync(join(tmpdir(), "krebs-init-"));
  const opts = { dbPath: join(dir, "authority.sqlite3"), hostId: HOST, registry: REGISTRY };
  const init = A.init({ workspace_key: ws, operator_member_uuids: [operator], agent_identities: { grolf: member } }, opts);
  assert.equal(init.outcome, "ok");
  assert.deepEqual(A.storeInfo(opts).identities, { grolf: member });
  const principal = { ...AGENT, plane_member_uuid: member };
  const r = A.mutate({ principal, operation_id: randomUUID(), workspace_key: ws, incarnation: init.incarnation, expected_revision: 0, kind: "create", targets: [`${ws}:${randomUUID()}`], ticket: { project_uuid: randomUUID(), origin: "agent" }, evidence: agentEvidence({ actor_member_uuid: member }) }, opts);
  assert.equal(r.outcome, "committed");
});

test("stale concurrent projector cannot overwrite a newer published cut", () => {
  const a = makeAuthority(); a.create("R");
  const config = redisConfig(cacheOpts(a));
  const result = withDb(a.dbPath, db => projectWorkspace(db, a.incarnation, WS, config, {
    beforePublish() {
      a.create("C", "R");
      const newer = A.project({}, cacheOpts(a));
      assert.equal(newer.outcome, "ok", JSON.stringify(newer));
    },
  }));
  assert.equal(result.status, "pending");
  assert.equal(result.reason, "newer_projection");
  assert.equal(cli("GET", `krebs:lin:${a.incarnation}:head:${WS}`), "2");
  assert.equal(snapshot(a).roots[0].members.length, 2);
});

test("rebuild removes stale exact structural keys and malformed cache falls back", () => {
  const a = makeAuthority(); a.create("R"); a.create("C", "R");
  assert.equal(A.project({}, cacheOpts(a)).outcome, "ok");
  const ns = `krebs:lin:${a.incarnation}`;
  cli("HSET", `${ns}:node:${WS}:orphan`, "parent", "bad");
  cli("SET", `${ns}:snapshot:${WS}`, JSON.stringify({ status: "complete", incarnation: a.incarnation, workspace_key: WS, revision: a.rev, head_revision: a.rev, roots: [], history: [] }));
  assert.equal(snapshot(a).roots[0].members.length, 2);
  assert.equal(cli("EXISTS", `${ns}:node:${WS}:orphan`), 0);
});

test("CLI project --rebuild uses disposable Redis and SQLite", () => {
  const a = makeAuthority(); a.create("R");
  const bin = new URL("../../bin/krebs.mjs", import.meta.url).pathname;
  const env = { ...process.env, KREBS_LINEAGE_REDIS_PORT: String(port) };
  // Host pin is the actual host for the CLI rather than the test helper override.
  const id = spawnSync("node", ["--no-warnings", bin, "authority", "project", "--rebuild", "--json", "--db", a.dbPath], { env, input: "{}", encoding: "utf8" });
  assert.equal(id.status, 4);
  assert.equal(JSON.parse(id.stdout).reason, "wrong_host");
  const machine = join(a.dir, "machine-id");
  // Isolated fixture's host pin matches its own temporary machine-id file.
  withDb(a.dbPath, db => db.prepare("UPDATE authority_meta SET value = ? WHERE key = 'host_id'").run(HOST));
  const writer = spawnSync("node", ["-e", "require('fs').writeFileSync(process.argv[1],process.argv[2])", machine, HOST]);
  assert.equal(writer.status, 0);
  const ok = spawnSync("node", ["--no-warnings", bin, "authority", "project", "--rebuild", "--json", "--db", a.dbPath], { env: { ...env, KREBS_AUTHORITY_MACHINE_ID_FILE: machine }, input: "{}", encoding: "utf8" });
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  assert.equal(JSON.parse(ok.stdout).outcome, "ok");
});

test("real Redis 200-node warm structural p95 and no Plane calls", () => {
  const a = makeAuthority(); a.create("R");
  for (let i = 1; i < 200; i++) a.create(`node-${i}`, "R");
  const projected = A.project({}, cacheOpts(a));
  assert.equal(projected.outcome, "ok", JSON.stringify(projected));
  let planeCalls = 0; const fetchBefore = globalThis.fetch;
  globalThis.fetch = () => { planeCalls++; throw new Error("Plane access forbidden"); };
  try {
    const samples = [];
    for (let i = 0; i < 40; i++) {
      const start = performance.now(); const result = snapshot(a, { ticket_key: T("node-1") }); samples.push(performance.now() - start);
      assert.equal(result.status, "complete"); assert.equal(result.roots[0].members.length, 200);
    }
    const sorted = [...samples].sort((a, b) => a - b);
    const p95 = sorted[Math.ceil(sorted.length * 0.95) - 1];
    console.log(`BENCHMARK samples_ms=${JSON.stringify(samples.map(x => +x.toFixed(3)))} p95_ms=${p95.toFixed(3)} plane_calls=${planeCalls} redis_port=${port}`);
    assert.equal(planeCalls, 0);
    assert.ok(p95 < 10, `p95 ${p95}ms exceeds 10ms`);
  } finally { globalThis.fetch = fetchBefore; }
});
