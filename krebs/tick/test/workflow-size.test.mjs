// krebs size, and the runner's routing to it (px estimate refuses t-shirt sizes since PX-57).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { workflowSize } from "../workflow-size.mjs";
import { commandFor, confirmedSize, estimatePx, fileChildren } from "../triage-runner.mjs";
import { pilotDir } from "../deps.mjs";

const TOOL = fileURLToPath(new URL("../workflow-size.mjs", import.meta.url));
const ISSUE = { id: "i-1", name: "A ticket" };
const hasPilot = existsSync(join(pilotDir(), "src", "estimates.js"));

async function fakePilot({ admin, commentError, provider = "plane" } = {}) {
  const est = await import(pathToFileURL(join(pilotDir(), "src", "estimates.js")).href);
  const seen = { admin: [], comments: [], dropped: [], purpose: null };
  const board = {
    plane: { boardUrl: () => "https://plane/b", get: async () => ({ estimate_point: { id: "p-m", value: "M" } }), recentDrop: (u) => seen.dropped.push(u) },
    resolveRef: async (_ref, { purpose }) => ((seen.purpose = purpose), ISSUE), ref: () => "T-1", url: () => "https://plane/T-1", me: async () => ({ id: "me" }),
    comment: async (_i, text) => { if (commentError) throw new Error(commentError); seen.comments.push(text); return { id: "c-1" }; },
  };
  return { seen, pilot: {
    SIZES: est.SIZES, sizeOf: est.sizeOf, setSizeProvisioning: est.setSizeProvisioning,
    runEstimateAdmin: (p) => (seen.admin.push(p), admin(p, est)),
    loadConfig: () => ({ workspace: "ws", board: "b-1" }), requireBoard: () => {}, providerName: () => provider, openBoard: () => board,
  } };
}

const ran = (document) => ({ document, status: 0, signal: null, error: null });

test("a written size is a receipt the runner confirms", { skip: !hasPilot }, async () => {
  const { pilot, seen } = await fakePilot({ admin: () => ({ ok: true, changed: true, size: "S", previous: null, estimate_point: "p-s" }) });
  const doc = await workflowSize({ ref: "T-1", size: "s", ifUnset: true, message: "basis" }, { pilot });
  assert.deepEqual(confirmedSize(ran(doc), { ref: "T-1", id: "i-1" }, "S"), { size: "S", source: "written" });
  assert.equal(seen.purpose, "write");
  assert.deepEqual(seen.admin, [{ op: "set", workspace: "ws", board: "b-1", issue: "i-1", value: "S", if_unset: true, actor_id: "me", origin: "krebs" }]);
  assert.deepEqual(seen.comments, ["basis"]);
  assert.equal(seen.dropped.length, 1);
});

test("a size already set wins, with no comment", { skip: !hasPilot }, async () => {
  const { pilot, seen } = await fakePilot({ admin: () => ({ ok: true, changed: false, reason: "already_sized", size: "L", previous: "L", estimate_point: "p-l" }) });
  const doc = await workflowSize({ ref: "T-1", size: "S", ifUnset: true, message: "basis" }, { pilot });
  assert.deepEqual(confirmedSize(ran(doc), { ref: "T-1", id: "i-1" }, "S"), { size: "L", source: "existing" });
  assert.deepEqual(seen.comments, []);
});

test("points, a refused write and a lost comment all fail; a numeric scheme is never replaced", { skip: !hasPilot }, async () => {
  const set = () => ({ ok: true, changed: true, size: "S", previous: null, estimate_point: "p-s" });
  await assert.rejects(workflowSize({ ref: "T-1", size: "3" }, await fakePilot({ admin: set })), { code: "bad_size" });
  await assert.rejects(workflowSize({ ref: "T-1", size: "S" }, await fakePilot({ admin: set, provider: "trello" })), { code: "unsupported_provider" });
  await assert.rejects(workflowSize({ ref: "T-1", size: "S", message: "b" }, await fakePilot({ admin: set, commentError: "503" })), /503/);
  const numeric = await fakePilot({ admin: (p, est) => { if (p.op === "ensure") return { ok: true, boards: [{ status: "conflict", action: "none" }] }; throw new est.EstimateRefusal("no_scheme", "no t-shirt scheme"); } });
  await assert.rejects(workflowSize({ ref: "T-1", size: "S", ifUnset: true }, numeric), { code: "no_scheme" });
  assert.deepEqual(numeric.seen.admin.map((p) => p.op), ["set", "ensure", "set"]);
});

test("a read reports the current size", { skip: !hasPilot }, async () => {
  const { pilot, seen } = await fakePilot({ admin: () => assert.fail("a read never writes") });
  const doc = await workflowSize({ ref: "T-1" }, { pilot });
  assert.equal(doc.estimate.size, "M");
  assert.equal(seen.purpose, "read");
});

test("the runner sends size writes to krebs size and everything else to px", () => {
  const [bin, argv] = commandFor(["estimate", "T-1", "S", "--if-unset", "-m", "basis"], {});
  assert.equal(bin, process.execPath);
  assert.deepEqual(argv, ["--no-warnings", TOOL, "T-1", "S", "--if-unset", "-m", "basis", "--json"]);
  assert.deepEqual(commandFor(["estimate", "T-1"], {})[1], ["estimate", "T-1", "--json"]);
  assert.deepEqual(commandFor(["show", "T-1"], {})[1], ["show", "T-1", "--json"]);
  let spawned;
  estimatePx(["estimate", "T-1", "S", "--if-unset"], { spawnImpl: (b, a) => ((spawned = a), { status: 0, stdout: "{}" }) });
  if (!process.env.TRIAGE_PX_BIN) assert.equal(spawned[1], TOOL);
});

test("the process answers JSON and a nonzero exit on a refusal", { skip: !hasPilot }, () => {
  const r = spawnSync(process.execPath, ["--no-warnings", TOOL, "T-1", "3", "--json"], { encoding: "utf8" });
  assert.equal(r.status, 1);
  assert.equal(JSON.parse(r.stdout).code, "bad_size");
  assert.equal(spawnSync(process.execPath, ["--no-warnings", TOOL], { encoding: "utf8" }).status, 2);
});

test("a child whose size is refused is filed and linked, but the apply is not a success", () => {
  const pxImpl = (a) => {
    if (a[0] === "estimate") return { ok: false, error: "no_scheme" };
    if (a[0] === "link") return { ok: true, link: { from: { ref: a[2] }, to: { ref: a[3] }, type: "blocks", verified: true, dry_run: false } };
    return { ok: true, id: "T-2", ref: "T-2", created: { id: "T-2", ref: "T-2", created: true, adopted: false }, was_created: true, adopted: false, idempotencyKey: a[a.indexOf("--idempotency-key") + 1], idempotency: { fingerprint_verified: true, outcome: "created", reconcile: { winner: { id: "T-2", ref: "T-2" } } } };
  };
  const intent = { intent_id: "x", rule: { state: "todo", blocks_parent: true }, handle: null };
  const { children, errors } = fileChildren({ ref: "T-1", id: "p", label_names: [] }, { subtasks: [{ title: "api", why: "w", size: "M" }] }, "L", { pxImpl, intent });
  assert.deepEqual(errors, ["T-2 size M: no_scheme"]);
  assert.equal(children[0].blocks_parent, true);
  assert.equal(children[0].size_error, "no_scheme");
});
