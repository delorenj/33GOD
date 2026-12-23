import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";
import { join } from "node:path";
import { loadBloodbank } from "../deps.mjs";
import { scopesFromRegistry } from "../registry.mjs";
import { runTick } from "../run.mjs";
import { MemoryJournal } from "../journal.mjs";
import { FakePlane, SOLO, NOW, registryFixture, fakePublisher } from "./helpers.mjs";
import { observeFailureActor } from "../diagnostics.mjs";

const { Plane } = await import(pathToFileURL(join(process.env.KREBS_PILOT_DIR || new URL("../../../pilot", import.meta.url).pathname, "src/plane.js")));
const id = "11111111-1111-4111-8111-111111111111";
const unknown = { status: "UNKNOWN", actor: null, failedRequestActor: "UNKNOWN" };
const bb = loadBloodbank();

async function fixture(handler) {
  const server = createServer(handler);
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  return { base: `http://127.0.0.1:${server.address().port}`, close: () => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }) };
}
function json(res, status, payload) { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(payload)); }
async function run(plane, extra = {}) {
  const registry = registryFixture(), journal = new MemoryJournal();
  const { scopes, skipped } = scopesFromRegistry(registry, { activation: bb.registry.bloodbankActivation, executionMode: () => "legacy", board: "SOLO" });
  const report = await runTick({ registry, scopes, skipped, plane, fleet: bb.fleet, nats: bb.nats, journal, publish: fakePublisher(), now: () => NOW, ...extra });
  return { report, receipts: journal.read().filter(e => e.action === "tick.scope_error") };
}
function native(base) {
  const plane = new Plane({ base, keyRef: "fixture-key", agentSession: null });
  const fake = new FakePlane({ [SOLO]: { issues: [] } });
  plane.states = fake.states.bind(fake);
  plane.collection = fake.collection.bind(fake);
  // Prepass remains separate; the actual summary fails in the real client.
  plane.issues = ({ summary }) => summary ? plane.request("GET", `${base}/failed`) : Promise.resolve([]);
  // Avoid the real uncached prepass path, which calls the HTTP fixture for metadata.
  plane.pages = undefined;
  return plane;
}

test("real same-client failure binds the observed actor to the exact snapshot error", async () => {
  let observations = 0;
  const f = await fixture((req, res) => {
    if (req.url === "/api/v1/users/me/") { observations++; return json(res, 200, { id, extra: "private" }); }
    json(res, 403, { detail: "private response" });
  });
  try {
    const plane = native(f.base), original = plane.observeNativeActor;
    let received;
    plane.observeNativeActor = function (arg) { received = arg; assert.equal(this, plane); return original.call(this, arg); };
    const { report, receipts } = await run(plane);
    assert.equal(report.ok, false); assert.equal(receipts.length, 1); assert.equal(observations, 1);
    assert.equal(received.timeoutMs, 2000); assert.equal(received.failedRequest.status, 403);
    assert.deepEqual(receipts[0].identity, { status: "OBSERVED", actor: { id }, failedRequestActor: "OBSERVED_ACTOR" });
    assert.equal(receipts[0].failure.operation, "issues"); assert.equal(receipts[0].failure.status, 403);
    assert.doesNotMatch(JSON.stringify(receipts), /private|fixture-key|127\.0\.0\.1/);
  } finally { await f.close(); }
});

test("real same-client changed selection keeps failed actor unknown", async () => {
  const f = await fixture((req, res) => req.url === "/api/v1/users/me/" ? json(res, 200, { id }) : json(res, 500, {}));
  try {
    const plane = native(f.base), observe = plane.observeNativeActor;
    plane.observeNativeActor = function (arg) { this.key = "different-fixture"; return observe.call(this, arg); };
    const { receipts } = await run(plane);
    assert.deepEqual(receipts[0].identity, { status: "OBSERVED", actor: { id }, failedRequestActor: "UNKNOWN" });
  } finally { await f.close(); }
});

test("malformed, missing and throwing interfaces remain bounded UNKNOWN", async () => {
  assert.deepEqual(await observeFailureActor({}, new Error()), unknown);
  assert.deepEqual(await observeFailureActor({ observeNativeActor() { throw new Error("private"); } }, new Error()), unknown);
  assert.deepEqual(await observeFailureActor({ observeNativeActor: async () => ({ status: "OBSERVED", actor: { id: "not-a-uuid", secret: "private" }, failedRequestActor: "OBSERVED_ACTOR" }) }, new Error()), unknown);
  assert.deepEqual(await observeFailureActor({ observeNativeActor: async () => ({ status: "OBSERVED", actor: { id, secret: "private" }, failedRequestActor: "untrusted", extra: "private" }) }, new Error()), { status: "OBSERVED", actor: { id }, failedRequestActor: "UNKNOWN" });
});

test("only first concurrent snapshot failure is observed; dry-run never observes", async () => {
  const fake = new FakePlane({ [SOLO]: { issues: [] } });
  const first = Object.assign(new Error("one"), { status: 403 });
  let calls = 0, captured;
  fake.states = async () => { throw new Error("two"); };
  fake.collection = async () => { throw first; };
  fake.issues = async () => { throw new Error("three"); };
  fake.observeNativeActor = async args => { calls++; captured = args.failedRequest; await new Promise(resolve => setTimeout(resolve, 5)); return unknown; };
  const { receipts } = await run(fake);
  assert.equal(calls, 1); assert.equal(captured, first); assert.equal(receipts[0].failure.operation, "labels");
  await run(fake, { dryRun: true }); assert.equal(calls, 1);
});

test("real Pilot aborts stalled identity body within total deadline", async () => {
  let requests = 0;
  const f = await fixture((req, res) => {
    if (req.url === "/api/v1/users/me/") { requests++; res.writeHead(200, { "content-type": "application/json" }); return res.write("{"); }
    json(res, 500, {});
  });
  try {
    const start = Date.now(); const { receipts } = await run(native(f.base));
    assert.equal(requests, 1); assert.deepEqual(receipts[0].identity, unknown);
    assert.ok(Date.now() - start < 5000);
  } finally { await f.close(); }
});
