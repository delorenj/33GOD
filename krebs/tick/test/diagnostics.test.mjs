import { test } from "node:test";
import assert from "node:assert/strict";
import { loadBloodbank } from "../deps.mjs";
import { scopesFromRegistry } from "../registry.mjs";
import { runTick } from "../run.mjs";
import { MemoryJournal } from "../journal.mjs";
import { failureDiagnostic, observeIdentity } from "../diagnostics.mjs";
import { FakePlane, NOW, TOLT, SOLO, OTHER, issue, registryFixture, fakePublisher } from "./helpers.mjs";
import { pathToFileURL } from "node:url";
import { join } from "node:path";

const { fleet, nats, registry: bbRegistry } = loadBloodbank();
const id = "292ac356-3640-474e-ac01-8b0611ed6a91";
const secret = "s3cret-value-EXAMPLE";

function setup() {
  const registry = registryFixture();
  const { scopes, skipped } = scopesFromRegistry(registry, { activation: bbRegistry.bloodbankActivation, executionMode: () => "legacy" });
  const plane = new FakePlane({ [TOLT]: { issues: [] }, [SOLO]: { issues: [] }, [OTHER]: { issues: [] } });
  const journal = new MemoryJournal();
  const publish = fakePublisher();
  let identities = 0;
  plane.me = async () => { identities++; return { id, display_name: "Runner Name", email: secret, token: secret }; };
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
  assert.equal(f.identities(), 1);
  for (const r of receipts) {
    assert.equal(r.tick, report.tickId);
    assert.equal(r.tick, tick.tick);
    assert.equal(r.ts, NOW.toISOString());
    assert.equal(r.trigger, "plane-edit");
    assert.equal(r.failure.operation, "issues");
    assert.equal(r.failure.status, r.board_id === TOLT ? 403 : 503);
    assert.equal(r.failure.error, "http_error");
    assert.equal(r.failure.code, null);
    assert.deepEqual(r.identity, { status: "known", id, display_name: "Runner Name" });
    assert.ok(report.scopes.some((s) => s.agentId === r.agent_id && s.boardId === r.board_id && s.errors.length === r.error_count));
  }
  assert.doesNotMatch(JSON.stringify(receipts), /s3cret|https|token|email/);
  assert.equal(f.publish.sent.length, 0);
});

test("identity missing, throwing, hanging, malformed, or fallback-sensitive never masks scope error", async () => {
  for (const kind of ["missing", "throws", "malformed", "fallback"]) {
    const f = setup();
    f.plane.issues = async () => { throw Object.assign(new Error(secret), { status: 403 }); };
    if (kind === "missing") delete f.plane.me;
    if (kind === "throws") f.plane.me = async () => { throw new Error(secret); };
    if (kind === "malformed") f.plane.me = async () => ({ id: secret, display_name: secret });
    if (kind === "fallback") { f.plane.agentKey = true; f.plane.me = async () => { throw new Error("must not run"); }; }
    const report = await f.run();
    const receipts = f.journal.read().filter((x) => x.action === "tick.scope_error");
    assert.equal(report.ok, false, kind);
    assert.ok(receipts.length);
    assert.ok(receipts.every((r) => r.identity.status === "unknown" && r.failure.status === 403));
    assert.doesNotMatch(JSON.stringify(receipts), /s3cret/);
  }
  assert.deepEqual(await observeIdentity({ me: () => new Promise(() => {}) }, { timeoutMs: 5 }), { status: "unknown" });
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

test("public Pilot Plane.me observes the exact client used by tick", async () => {
  const { Plane } = await import(pathToFileURL(join(process.env.KREBS_PILOT_DIR, "src/plane.js")).href);
  const plane = Object.create(Plane.prototype);
  const seen = [];
  plane.get = async (url) => { seen.push(url); return { id, display_name: "Runner Name", email: secret }; };
  plane.cfg = { base: "https://fixture.invalid" };
  assert.deepEqual(await observeIdentity(plane), { status: "known", id, display_name: "Runner Name" });
  assert.deepEqual(seen, ["https://fixture.invalid/api/v1/users/me/"]);
});

test("diagnostic values are strict allowlists, not truncated hostile messages", () => {
  assert.deepEqual(failureDiagnostic("issues", { status: 403, code: secret, message: secret, headers: { authorization: secret } }), { operation: "issues", status: 403, code: null, error: "http_error" });
  assert.deepEqual(failureDiagnostic("issues", { status: "403", code: "request_timeout" }), { operation: "issues", status: null, code: "request_timeout", error: "classified_error" });
});
