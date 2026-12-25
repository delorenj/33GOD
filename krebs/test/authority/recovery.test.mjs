// Recovery and concurrency vectors, with real processes: V04, V05, V06, V10,
// V12 (authority side), V27, V28, V29 and the host pin. krebs-i19-authority/3.

import { test } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { A, AGENT, OTHER_AGENT, T, countRows, makeAuthority, members, release, runChild, waitFor } from "./helpers.mjs";

test("V04 two processes both mutate with expected_revision 9: one commits at 10, the other is refused stale_revision", async () => {
  const a = makeAuthority();
  a.create("R");
  while (a.rev < 9) a.create(`c${a.rev}`, "R");
  const barrier = join(a.dir, "go");
  const jobs = ["X", "Y"].map((name) => runChild({ op: "mutate", opts: a.opts, barrier, req: a.request("create", T(name), { parent_key: T("R"), ticket: { project_uuid: "p", origin: "agent" } }) }));
  await new Promise((r) => setTimeout(r, 150));
  release(barrier);
  const results = (await Promise.all(jobs)).map((j) => j.out);
  const outcomes = results.map((r) => (r.outcome === "committed" ? `committed@${r.revision}` : `${r.outcome}:${r.reason}`)).sort();
  assert.deepEqual(outcomes, ["committed@10", "refused:stale_revision"]);
  assert.equal(a.snap().head_revision, 10);
});

test("V05 a process killed after BEGIN IMMEDIATE and before COMMIT leaves unknown: no cut, no history, no outbox row", async () => {
  const a = makeAuthority();
  a.create("R");
  const req = a.request("create", T("Lost"), { parent_key: T("R"), ticket: { project_uuid: "p", origin: "agent" } });
  const before = { cut: countRows(a.dbPath, "cut"), history: countRows(a.dbPath, "history"), outbox: countRows(a.dbPath, "outbox") };
  const child = await runChild({ op: "mutate", opts: a.opts, req, hook: "kill-before-commit" });
  assert.equal(child.signal, "SIGKILL");
  const looked = A.operation({ principal: AGENT, operation_id: req.operation_id, payload_sha256: A.payloadSha256(req) }, a.opts);
  assert.deepEqual([looked.outcome, looked.reason], ["unknown", "no_operation_row"]);
  assert.deepEqual({ cut: countRows(a.dbPath, "cut"), history: countRows(a.dbPath, "history"), outbox: countRows(a.dbPath, "outbox") }, before);
  assert.equal(a.snap().head_revision, 1);
  const retry = a.send(req);
  assert.equal(retry.outcome, "committed", "the same id commits once the caller retries it");
  assert.equal(retry.revision, 2);
});

test("V06 committed, response lost (process killed after COMMIT): the same request returns the stored result and adds nothing", async () => {
  const a = makeAuthority();
  a.create("R");
  const req = a.request("create", T("Kept"), { parent_key: T("R"), ticket: { project_uuid: "p", origin: "agent" } });
  const child = await runChild({ op: "mutate", opts: a.opts, req, hook: "kill-after-commit" });
  assert.equal(child.signal, "SIGKILL");
  assert.equal(child.out, null, "the caller never saw a response");
  const outbox = countRows(a.dbPath, "outbox");
  const head = a.snap().head_revision;
  const replay = A.mutate(req, a.opts);
  assert.equal(replay.outcome, "committed");
  assert.equal(replay.revision, 2);
  assert.equal(a.snap().head_revision, head);
  assert.equal(countRows(a.dbPath, "outbox"), outbox);
  assert.deepEqual(A.operation({ principal: AGENT, operation_id: req.operation_id, payload_sha256: A.payloadSha256(req) }, a.opts), replay);
});

test("V10 latest is served from SQLite as one cut: a reader during an uncommitted writer sees the previous complete cut, never a mix", async () => {
  const a = makeAuthority();
  a.create("R1");
  a.create("R2");
  a.create("C", "R1");
  a.create("D", "C");
  const before = a.snap();
  const signalFile = join(a.dir, "holding");
  const writer = runChild({ op: "mutate", opts: a.opts, hook: "hold-before-commit", signalFile, holdMs: 700, req: a.request("reparent", T("C"), { parent_key: T("R2") }) });
  await waitFor(signalFile);
  const during = a.snap();
  assert.equal(during.status, "complete");
  assert.deepEqual(during, before, "the in-flight cut is invisible as a whole");
  const done = await writer;
  assert.equal(done.out.outcome, "committed");
  const after = A.snapshot({ workspace_key: before.workspace_key, at: "latest" }, a.opts);
  assert.equal(after.head_revision, done.out.revision);
  assert.deepEqual([members(after)[T("C")].root, members(after)[T("D")].root], [T("R2"), T("R2")]);
});

test("V12 (authority side) a provider timeout never reverses or re-commits the cut", () => {
  // The provider PATCH and its readback are Pilot's (PX-56..59); the authority's part is that
  // its committed cut stands on its own, replays unchanged, and is never compensated.
  const a = makeAuthority();
  a.create("R");
  a.create("A", "R");
  a.create("B", "R");
  const req = a.request("reparent", T("B"), { parent_key: T("A") });
  const committed = a.send(req);
  const head = a.rev;
  // provider timed out: the caller asks again with the same id, never a new one
  assert.deepEqual(A.mutate(req, a.opts), committed);
  assert.deepEqual(A.operation({ principal: AGENT, operation_id: req.operation_id, payload_sha256: A.payloadSha256(req) }, a.opts), committed);
  assert.equal(a.snap().head_revision, head);
  assert.equal(members(a.snap())[T("B")].parent, T("A"));
  assert.equal(countRows(a.dbPath, "history", "ticket_key = ? AND change = 'reparent'", [T("B")]), 1);
});

test("V27 restore mints a new incarnation; old revisions read as history; the old latest is not head", async () => {
  const a = makeAuthority();
  a.create("R");
  a.create("A", "R");
  const backupPath = join(a.dir, "backup.sqlite3");
  const b = await A.backup({ dest: backupPath }, a.opts);
  assert.equal(b.outcome, "ok");
  const atBackup = a.snap(2);
  a.create("B", "R"); // rev 3: acknowledged, but not in the backup
  const old = a.incarnation;
  const restored = await A.restore({ from: backupPath }, a.opts);
  assert.equal(restored.restored, true);
  assert.notEqual(restored.incarnation, old);
  assert.equal(restored.previous_incarnation, old);
  assert.deepEqual(restored.heads, { "plane:ws-33god": 2 });
  const hist = A.snapshot({ workspace_key: atBackup.workspace_key, incarnation: old, at: 2 }, a.opts);
  assert.equal(hist.status, "complete");
  assert.equal(hist.historical, true);
  assert.equal(hist.head_revision, null);
  assert.deepEqual(hist.roots, atBackup.roots);
  assert.deepEqual([A.snapshot({ workspace_key: atBackup.workspace_key, incarnation: old, at: "latest" }, a.opts).reason], ["incarnation_superseded"]);
  assert.equal(A.snapshot({ workspace_key: atBackup.workspace_key, incarnation: old, at: 3 }, a.opts).status, "unknown", "the lost cut is not invented");
  const stale = a.m("create", T("Z"), { parent_key: T("R"), ticket: { project_uuid: "p", origin: "agent" } });
  assert.deepEqual([stale.outcome, stale.reason], ["unknown", "wrong_incarnation"]);
  a.incarnation = restored.incarnation;
  a.rev = 2;
  const next = a.create("B2", "R");
  assert.equal(next.revision, 3);
  assert.equal(next.incarnation, restored.incarnation);
  assert.equal(A.snapshot({ workspace_key: atBackup.workspace_key, incarnation: restored.incarnation, at: 3 }, a.opts).status, "complete");
});

test("V27 a backup copied into place answers unknown until init mints a new incarnation", async () => {
  const a = makeAuthority();
  a.create("R");
  const backupPath = join(a.dir, "backup.sqlite3");
  await A.backup({ dest: backupPath }, a.opts);
  for (const s of ["", "-wal", "-shm"]) rmSync(`${a.dbPath}${s}`, { force: true });
  copyFileSync(backupPath, a.dbPath);
  assert.deepEqual([a.snap().status, a.snap().reason], ["unknown", "restore_pending"]);
  const m = a.m("create", T("X"), { parent_key: T("R"), ticket: { project_uuid: "p", origin: "agent" } });
  assert.deepEqual([m.outcome, m.reason], ["unknown", "restore_pending"]);
  const init = A.init({ workspace_key: "plane:ws-33god" }, a.opts);
  assert.equal(init.restored, true);
  assert.notEqual(init.incarnation, a.incarnation);
  assert.equal(A.init({ workspace_key: "plane:ws-33god" }, a.opts).incarnation, init.incarnation, "init is idempotent afterwards");
});

test("V28 close and mutate for one id: in either order exactly one wins and the other sees it", async () => {
  // sequential, both orders
  {
    const a = makeAuthority();
    a.create("R");
    const req = a.request("create", T("X"), { parent_key: T("R"), ticket: { project_uuid: "p", origin: "agent" } });
    const lookup = { principal: AGENT, operation_id: req.operation_id, payload_sha256: A.payloadSha256(req) };
    assert.equal(A.close(lookup, a.opts).outcome, "closed");
    assert.deepEqual([A.mutate(req, a.opts).reason], ["closed_operation"]);
  }
  {
    const a = makeAuthority();
    a.create("R");
    const req = a.request("create", T("X"), { parent_key: T("R"), ticket: { project_uuid: "p", origin: "agent" } });
    const lookup = { principal: AGENT, operation_id: req.operation_id, payload_sha256: A.payloadSha256(req) };
    const committed = A.mutate(req, a.opts);
    assert.deepEqual(A.close(lookup, a.opts), committed);
  }
  // a real race between two processes, repeated
  for (let i = 0; i < 4; i += 1) {
    const a = makeAuthority();
    a.create("R");
    const req = a.request("create", T("X"), { parent_key: T("R"), ticket: { project_uuid: "p", origin: "agent" } });
    const lookup = { principal: AGENT, operation_id: req.operation_id, payload_sha256: A.payloadSha256(req) };
    const barrier = join(a.dir, "go");
    const jobs = [runChild({ op: "mutate", opts: a.opts, barrier, req }), runChild({ op: "close", opts: a.opts, barrier, req: lookup })];
    await new Promise((r) => setTimeout(r, 120));
    release(barrier);
    const [m, c] = (await Promise.all(jobs)).map((j) => j.out);
    if (m.outcome === "committed") {
      assert.deepEqual(c, m, "close returns the winner's stored result");
      assert.equal(a.snap().head_revision, 2);
    } else {
      assert.deepEqual([c.outcome, m.outcome, m.reason], ["closed", "refused", "closed_operation"]);
      assert.equal(a.snap().head_revision, 1);
    }
    assert.equal(countRows(a.dbPath, "operation", "operation_id = ?", [req.operation_id]), 1);
  }
});

test("V29 close by a different principal for a committed id is a conflict and leaves the row untouched", () => {
  const a = makeAuthority();
  a.create("R");
  const req = a.request("create", T("X"), { parent_key: T("R"), ticket: { project_uuid: "p", origin: "agent" } });
  const committed = a.send(req);
  const c = A.close({ principal: OTHER_AGENT, operation_id: req.operation_id, payload_sha256: A.payloadSha256(req) }, a.opts);
  assert.equal(c.outcome, "conflict");
  const otherHash = A.close({ principal: AGENT, operation_id: req.operation_id, payload_sha256: "f".repeat(64) }, a.opts);
  assert.equal(otherHash.outcome, "conflict");
  assert.deepEqual(A.operation({ principal: AGENT, operation_id: req.operation_id, payload_sha256: A.payloadSha256(req) }, a.opts), committed);
  assert.equal(countRows(a.dbPath, "operation", "operation_id = ? AND outcome = 'committed'", [req.operation_id]), 1);
});

test("host pin: another host's process refuses writes and reads unknown; a missing store is unknown", () => {
  const a = makeAuthority();
  a.create("R");
  const elsewhere = { ...a.opts, hostId: "some-other-host" };
  const m = A.mutate(a.request("create", T("X"), { parent_key: T("R"), ticket: { project_uuid: "p", origin: "agent" } }), elsewhere);
  assert.deepEqual([m.outcome, m.reason], ["unknown", "wrong_host"]);
  assert.deepEqual([A.snapshot({ workspace_key: "plane:ws-33god" }, elsewhere).status], ["unknown"]);
  assert.equal(A.operation({ principal: AGENT, operation_id: "0193f000-0000-7000-8000-000000000009", payload_sha256: "a".repeat(64) }, elsewhere).outcome, "unknown");
  assert.equal(A.init({ workspace_key: "plane:ws-33god" }, elsewhere).outcome, "unknown");
  const missing = { ...a.opts, dbPath: join(a.dir, "nope.sqlite3") };
  assert.deepEqual([A.snapshot({ workspace_key: "plane:ws-33god" }, missing).reason], ["store_missing"]);
  assert.equal(A.mutate(a.request("create", T("Y"), { ticket: { project_uuid: "p", origin: "agent" } }), missing).outcome, "unknown");
});

test("a pinned revision beyond head is pending, never head", () => {
  const a = makeAuthority();
  a.create("R");
  const s = a.snap(5);
  assert.deepEqual([s.status, s.revision, s.head_revision], ["pending", 5, 1]);
});

test("scheduled backup {dir, keep}: dated copies, newest kept, skipped (ok) before the first init", async () => {
  const a = makeAuthority();
  a.create("R");
  const dir = join(a.dir, "backups");
  let t = Date.parse("2026-12-23T03:00:00Z");
  const at = (opts) => ({ ...opts, now: () => new Date((t += 86_400_000)) });
  for (let i = 0; i < 4; i++) assert.equal((await A.backup({ dir, keep: 2 }, at(a.opts))).outcome, "ok");
  const left = readdirSync(dir).sort();
  assert.deepEqual(left, ["authority-20261226T030000Z.sqlite3", "authority-20261227T030000Z.sqlite3"]);
  assert.equal((await A.backup({ dir, keep: 0 }, a.opts)).outcome, "bad_request");
  assert.equal((await A.backup({}, a.opts)).outcome, "bad_request");
  const none = await A.backup({ dir }, { ...a.opts, dbPath: join(a.dir, "nothing", "authority.sqlite3") });
  assert.deepEqual([none.outcome, none.skipped], ["ok", "store_missing"]);
});
