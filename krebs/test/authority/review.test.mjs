// Regression vectors for the independent review of 33GOD-203 (wf_609be270):
// fail-closed enrollment, close principal checks, origin bound to its evidence,
// workspace-scoped aliases, provenance on every reparent, the per-workspace
// publish limit, the emitter deadline, the fenced mark and restore into a live
// store. Throwaway stores and fake emitters only.

import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { A, AGENT, HOST, OPERATOR_MEMBER, REGISTRY, T, WS, agentEvidence, countRows, makeAuthority, members, operatorEvidence, withDb } from "./helpers.mjs";
import { publishOutbox } from "../../lineage/publish.mjs";
import { originFromActivity } from "../../lineage/reconcile.mjs";

test("enrollment fails closed: an agent with no enrolled Plane identity cannot write", () => {
  const dir = mkdtempSync(join(tmpdir(), "krebs-authority-"));
  const opts = { dbPath: join(dir, "authority.sqlite3"), hostId: HOST, registry: REGISTRY, operators: [OPERATOR_MEMBER] };
  const init = A.init({ workspace_key: WS, operator_member_uuids: [OPERATOR_MEMBER] }, opts);
  const req = { principal: AGENT, operation_id: randomUUID(), workspace_key: WS, incarnation: init.incarnation, expected_revision: 0, kind: "create", targets: [T("R")], parent_key: null, ticket: { project_uuid: "p", origin: "agent" }, evidence: agentEvidence() };
  const r = A.mutate(req, opts);
  assert.deepEqual([r.outcome, r.reason], ["refused", "principal_unenrolled"]);
  assert.equal(countRows(opts.dbPath, "history"), 0);
});

test("close with no row checks the principal first: an unknown agent is refused and nothing is stored", () => {
  const a = makeAuthority();
  const id = randomUUID();
  const r = A.close({ principal: { agent_id: "nobody", plane_member_uuid: "m" }, operation_id: id, payload_sha256: "0".repeat(64), incarnation: a.incarnation }, a.opts);
  assert.equal(r.outcome, "refused");
  assert.equal(countRows(a.dbPath, "operation", "operation_id = ?", [id]), 0);
});

test("a human origin is bound to its own evidence: origin_evidence from another actor is origin_unverified", () => {
  const a = makeAuthority();
  const r = a.m("create", T("H"), { parent_key: null, ticket: { project_uuid: "p", origin: "human", origin_evidence: agentEvidence() }, evidence: operatorEvidence() });
  assert.deepEqual([r.outcome, r.reason], ["refused", "origin_unverified"]);
  const bad = a.m("create", T("H"), { parent_key: null, ticket: { project_uuid: "p", origin: "human", origin_evidence: "operator said so" }, evidence: operatorEvidence() });
  assert.equal(bad.outcome, "bad_request");
});

test("create admission shares reader evidence rules, including unknown Plane origin", () => {
  const a = makeAuthority(); a.create("R");
  const before = a.snap();
  for (const origin of ["human", "agent", "crank", "unknown"]) {
    for (const value of [{}, { source: "plane_activity", actor_member_uuid: OPERATOR_MEMBER }, [], { ...agentEvidence(), observed_at: "" }]) {
      const req = a.request("create", T(`invalid-${origin}`), { ticket: { project_uuid: "p", origin, origin_evidence: value }, evidence: origin === "human" ? operatorEvidence() : agentEvidence() });
      const result = A.mutate(req, a.opts);
      assert.equal(result.outcome, "bad_request", `${origin}: ${JSON.stringify(value)}`);
      assert.equal(countRows(a.dbPath, "operation", "operation_id = ?", [req.operation_id]), 0);
      assert.equal(A.storeInfo(a.opts).heads[WS], before.revision);
      assert.deepEqual(a.snap(), before);
    }
  }
  for (const origin of ["human", "agent"]) {
    const ev = origin === "human" ? operatorEvidence() : agentEvidence();
    const result = a.m("create", T(`valid-${origin}`), { ticket: { project_uuid: "p", origin, origin_evidence: ev }, evidence: ev });
    assert.equal(result.outcome, "committed");
    assert.equal(a.snap(result.revision).status, "complete");
    assert.equal(a.snap().status, "complete");
  }
  const unknown = originFromActivity([]);
  assert.deepEqual(unknown, { origin: "unknown", origin_evidence: null });
  const result = a.m("create", T("unknown"), { ticket: { project_uuid: "p", ...unknown } });
  assert.equal(result.outcome, "committed");
  assert.equal(a.snap(result.revision).status, "complete");
  const node = a.snap().roots.find(root => root.root_key === T("unknown"));
  assert.equal(node.origin, "unknown");
  assert.equal(node.origin_evidence, null);
  assert.equal(node.members[0].origin_evidence, null);
});

test("evidence without ref or observed_at is refused evidence_incomplete", () => {
  const a = makeAuthority();
  const r = a.m("create", T("R"), { parent_key: null, ticket: { project_uuid: "p", origin: "agent" }, evidence: { source: "plane_activity", actor_member_uuid: AGENT.plane_member_uuid } });
  assert.deepEqual([r.outcome, r.reason], ["refused", "evidence_incomplete"]);
});

test("aliases are scoped per workspace: the same key in two workspaces never collides", () => {
  const a = makeAuthority();
  A.init({ workspace_key: "plane:ws-two" }, a.opts);
  a.create("R", null, { ticket: { aliases: ["X-1"] } });
  const other = A.mutate({ ...a.request("create", "plane:ws-two:Q", { ticket: { project_uuid: "p", origin: "agent", aliases: ["X-1"] } }), workspace_key: "plane:ws-two", expected_revision: 0, parent_key: null }, a.opts);
  assert.equal(other.outcome, "committed");
  assert.deepEqual(a.snap().roots[0].members[0].aliases, ["X-1"], "workspace one keeps its alias");
});

test("every committed reparent records provenance, not only create", () => {
  const a = makeAuthority();
  a.create("R");
  a.create("R2");
  a.create("C", "R");
  const r = a.m("reparent", T("C"), { parent_key: T("R2") });
  assert.equal(r.outcome, "committed");
  const types = withDb(a.dbPath, (db) => db.prepare("SELECT type FROM outbox WHERE revision = ? ORDER BY rowid").all(r.revision).map((x) => x.type));
  assert.deepEqual(types, ["bloodbank.ticket.lineage.updated", "bloodbank.ticket.provenance.recorded"]);
  assert.equal(members(a.snap())[T("C")].root, T("R2"));
});

test("the publish limit is per workspace: a failing backlog in one never starves another", async () => {
  const a = makeAuthority();
  A.init({ workspace_key: "plane:ws-two" }, a.opts);
  a.create("R");
  a.create("S");
  A.mutate({ ...a.request("create", "plane:ws-two:Q", { ticket: { project_uuid: "p", origin: "agent" } }), workspace_key: "plane:ws-two", expected_revision: 0, parent_key: null }, a.opts);
  const db = new DatabaseSync(a.dbPath);
  try {
    const out = await publishOutbox(db, { limit: 1, emit: async (row) => (row.workspace_key === WS ? { ok: false, detail: "down" } : { ok: true }) });
    assert.equal(out.sent, 1);
    assert.equal(withDb(a.dbPath, (d) => d.prepare("SELECT workspace_key FROM outbox WHERE published_at IS NOT NULL").get().workspace_key), "plane:ws-two");
  } finally {
    db.close();
  }
});

test("bbEmitter settles on its own deadline even when bb-emit ignores SIGTERM", async () => {
  const dir = mkdtempSync(join(tmpdir(), "krebs-emit-"));
  const fake = join(dir, "bb-emit");
  writeFileSync(fake, `#!/usr/bin/env node\nprocess.on("SIGTERM", () => {});\nsetInterval(() => {}, 1000);\n`);
  chmodSync(fake, 0o755);
  const start = Date.now();
  const r = await A.bbEmitter({ command: fake, timeoutMs: 300, killGraceMs: 200 })({ type: "t", event_id: randomUUID(), ordering_key: "k", payload: { correlationid: randomUUID(), data: {} } });
  assert.equal(r.ok, false);
  assert.match(r.detail, /timed out/);
  assert.ok(Date.now() - start < 2000, "the promise does not wait for the child");
});

test("the published mark is fenced: a publisher whose lease was taken mid-send records nothing and reports lease_lost", async () => {
  const a = makeAuthority();
  a.create("R");
  const db = new DatabaseSync(a.dbPath);
  try {
    const out = await publishOutbox(db, {
      holder: "me",
      emit: async () => {
        withDb(a.dbPath, (d) => d.prepare("UPDATE publisher_lease SET holder = 'thief', expires_at = ? WHERE id = 1").run(new Date(Date.now() + 60_000).toISOString()));
        return { ok: true };
      },
    });
    assert.equal(out.status, "lease_lost");
    assert.equal(countRows(a.dbPath, "outbox", "published_at IS NOT NULL"), 0);
    assert.equal(withDb(a.dbPath, (d) => d.prepare("SELECT holder FROM publisher_lease").get().holder), "thief", "the thief's lease is left alone");
  } finally {
    db.close();
  }
});

test("restore writes into the live database: a connection held open across it sees the new incarnation", async () => {
  const a = makeAuthority();
  a.create("R");
  const backupPath = join(a.dir, "backup.sqlite3");
  await A.backup({ dest: backupPath }, a.opts);
  a.create("A", "R");
  const held = new DatabaseSync(a.dbPath);
  try {
    const before = held.prepare("SELECT value FROM authority_meta WHERE key = 'incarnation'").get().value;
    const restored = await A.restore({ from: backupPath }, a.opts);
    assert.equal(restored.restored, true);
    const after = held.prepare("SELECT value FROM authority_meta WHERE key = 'incarnation'").get().value;
    assert.notEqual(after, before);
    assert.equal(after, restored.incarnation);
    assert.equal(held.prepare("SELECT revision FROM workspace_head").get().revision, 1, "the open handle reads the restored cut, not the unlinked file");
  } finally {
    held.close();
  }
});
