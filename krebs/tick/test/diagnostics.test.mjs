import { test } from "node:test";
import assert from "node:assert/strict";
import { loadBloodbank } from "../deps.mjs";
import { scopesFromRegistry } from "../registry.mjs";
import { runTick } from "../run.mjs";
import { MemoryJournal } from "../journal.mjs";
import { failureDiagnostic } from "../diagnostics.mjs";
import { FakePlane, NOW, TOLT, SOLO, OTHER, issue, registryFixture, fakePublisher } from "./helpers.mjs";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { pathToFileURL } from "node:url";
import { join } from "node:path";

const { fleet, nats, registry: bbRegistry } = loadBloodbank();
const secret = "s3cret-value-EXAMPLE";
const unknown = { status: "unknown", reason: "bounded_same_client_interface_unavailable" };

function setup() {
  const registry = registryFixture();
  const { scopes, skipped } = scopesFromRegistry(registry, { activation: bbRegistry.bloodbankActivation, executionMode: () => "legacy" });
  const plane = new FakePlane({ [TOLT]: { issues: [] }, [SOLO]: { issues: [] }, [OTHER]: { issues: [] } });
  const journal = new MemoryJournal();
  const publish = fakePublisher();
  let identities = 0;
  plane.me = async () => { identities++; throw new Error("identity read must not happen"); };
  return { plane, journal, publish, identities: () => identities, run: (extra = {}) => runTick({ registry, scopes, skipped, plane, fleet, nats, journal, publish, now: () => NOW, ...extra }) };
}

test("natural tick receipt associates each failing scope and the exact tick with sanitized actual board error", async () => {
  const f = setup();
  const issues = f.plane.issues.bind(f.plane);
  f.plane.issues = async (options) => {
    if (options.board === TOLT || options.board === SOLO) throw Object.assign(new Error(`GET https://host/?token=${secret}\n${secret}`), { status: options.board === TOLT ? 403 : 503, code: secret, body: secret });
    return issues(options);
  };
  const report = await f.run({ trigger: "plane-edit", boardFilter: "all" });
  assert.equal(report.ok, false);
  const lines = f.journal.read();
  const tick = lines.find((x) => x.action === "tick");
  const receipts = lines.filter((x) => x.action === "tick.scope_error");
  assert.equal(receipts.length, 4);
  assert.equal(tick.errors, 4);
  assert.equal(f.identities(), 0);
  for (const r of receipts) {
    assert.equal(r.tick, report.tickId);
    assert.equal(r.tick, tick.tick);
    assert.equal(r.ts, NOW.toISOString());
    assert.equal(r.trigger, "plane-edit");
    assert.equal(r.failure.operation, "issues");
    assert.equal(r.failure.status, r.board_id === TOLT ? 403 : 503);
    assert.equal(r.failure.error, "http_error");
    assert.equal(r.failure.code, null);
    assert.deepEqual(r.identity, unknown);
    assert.ok(report.scopes.some((s) => s.agentId === r.agent_id && s.boardId === r.board_id && s.errors.length === r.error_count));
  }
  assert.doesNotMatch(JSON.stringify(receipts), /s3cret|https|token|email/);
  assert.equal(f.publish.sent.length, 0);
});

test("concurrent fallback after request starts cannot attribute its later failure to the replacement actor", async () => {
  const f = setup();
  const origIssues = f.plane.issues.bind(f.plane);
  const origCollection = f.plane.collection.bind(f.plane);
  let release;
  const fallback = new Promise((resolve) => { release = resolve; });
  let started = false;
  f.plane.agentKey = true;
  f.plane.fellBack = false;
  f.plane.issues = async (options) => {
    if (options.board !== SOLO || !options.summary) return origIssues(options);
    started = true;
    await fallback;
    throw Object.assign(new Error("in-flight failure"), { status: 500 });
  };
  f.plane.collection = async (kind, ws, board) => {
    if (board === SOLO) queueMicrotask(() => { if (started) { f.plane.fellBack = true; release(); } });
    return origCollection(kind, ws, board);
  };
  const report = await f.run();
  const receipts = f.journal.read().filter((x) => x.action === "tick.scope_error" && x.board_id === SOLO);
  assert.equal(report.ok, false);
  assert.equal(f.plane.fellBack, true);
  assert.equal(f.identities(), 0);
  assert.equal(receipts.length, 1);
  assert.deepEqual(receipts[0].identity, unknown);
  assert.deepEqual(receipts[0].failure, { operation: "issues", status: 500, code: null, error: "http_error" });
});

test("changed Pilot fallback state after a failing board cannot misattribute that failure", async () => {
  const f = setup();
  const original = f.plane.issues.bind(f.plane);
  f.plane.issues = async (options) => {
    if (options.board === TOLT) throw Object.assign(new Error("denied"), { status: 403 });
    if (options.board === SOLO && options.summary) f.plane.fellBack = true;
    return original(options);
  };
  await f.run();
  const receipts = f.journal.read().filter((x) => x.action === "tick.scope_error" && x.board_id === TOLT);
  assert.ok(receipts.length);
  assert.ok(receipts.every((x) => x.identity.status === "unknown"));
});

test("read-only planning has no identity probe or journal append; guards still dispatch only eligible work", async () => {
  const f = setup();
  f.plane.boards[SOLO].issues.set("i-1", issue({ seq: 1, labels: ["lifecycle:triaged"] }));
  f.plane.boards[SOLO].issues.set("i-2", issue({ seq: 2, labels: ["lifecycle:triaged", "lifecycle:human"] }));
  const planned = await f.run({ dryRun: true });
  assert.equal(planned.ok, true);
  assert.equal(f.journal.read().length, 0);
  assert.equal(f.identities(), 0);
  assert.equal(f.plane.writes().length, 0);
  const live = await f.run();
  assert.equal(live.ok, true);
  assert.deepEqual(f.plane.writes().map((x) => x.id), ["i-1"]);
  assert.equal(f.identities(), 0);
});

test("failed tick makes no real Pilot identity request or orphan socket and child exits naturally", async () => {
  let requests = 0;
  const sockets = new Set();
  const server = createServer(() => { requests++; }); // Deliberately never answers.
  server.on("connection", (socket) => { sockets.add(socket); socket.on("close", () => sockets.delete(socket)); });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const pilotUrl = pathToFileURL(join(process.env.KREBS_PILOT_DIR || new URL("../../../pilot", import.meta.url).pathname, "src/plane.js")).href;
    const program = `
      import { Plane } from ${JSON.stringify(pilotUrl)};
      import { loadBloodbank } from ${JSON.stringify(new URL("../deps.mjs", import.meta.url).href)};
      import { scopesFromRegistry } from ${JSON.stringify(new URL("../registry.mjs", import.meta.url).href)};
      import { runTick } from ${JSON.stringify(new URL("../run.mjs", import.meta.url).href)};
      import { MemoryJournal } from ${JSON.stringify(new URL("../journal.mjs", import.meta.url).href)};
      import { FakePlane, SOLO, NOW, registryFixture, fakePublisher } from ${JSON.stringify(new URL("./helpers.mjs", import.meta.url).href)};
      const native = new Plane({base:process.argv[1],keyRef:'fixture-key',workspace:'fixture',agentSession:null});
      const plane = new FakePlane({[SOLO]:{issues:[]}});
      plane.me = native.me.bind(native);
      plane.issues = async () => { throw Object.assign(new Error('denied'), {status:403}); };
      const registry=registryFixture(), bb=loadBloodbank(), journal=new MemoryJournal();
      const {scopes,skipped}=scopesFromRegistry(registry,{activation:bb.registry.bloodbankActivation,executionMode:()=> 'legacy',board:'SOLO'});
      const result=await runTick({registry,scopes,skipped,plane,fleet:bb.fleet,nats:bb.nats,publish:fakePublisher(),journal,now:()=>NOW});
      process.stdout.write(JSON.stringify({ok:result.ok,receipt:journal.read().find(e=>e.action==='tick.scope_error')}));
    `;
    const child = spawn(process.execPath, ["--input-type=module", "-e", program, `http://127.0.0.1:${server.address().port}`], { env: process.env, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "", stderr = "";
    child.stdout.on("data", (v) => { stdout += v; });
    child.stderr.on("data", (v) => { stderr += v; });
    const watchdog = setTimeout(() => child.kill(), 3000);
    const [exit, signal] = await new Promise((resolve) => child.on("exit", (c, s) => resolve([c, s])));
    clearTimeout(watchdog);
    assert.equal(exit, 0, `${signal ?? ""} ${stderr}`);
    const result = JSON.parse(stdout);
    assert.equal(result.ok, false);
    assert.deepEqual(result.receipt.identity, unknown);
    assert.equal(result.receipt.failure.status, 403);
    assert.equal(requests, 0);
    assert.equal(sockets.size, 0);
  } finally {
    for (const socket of sockets) socket.destroy();
    await new Promise((resolve) => server.close(resolve));
  }
});

test("diagnostic values are strict allowlists, not truncated hostile messages", () => {
  assert.deepEqual(failureDiagnostic("issues", { status: 403, code: secret, message: secret, headers: { authorization: secret } }), { operation: "issues", status: 403, code: null, error: "http_error" });
  assert.deepEqual(failureDiagnostic("issues", { status: "403", code: "request_timeout" }), { operation: "issues", status: null, code: "request_timeout", error: "classified_error" });
});
