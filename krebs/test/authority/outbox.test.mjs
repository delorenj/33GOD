// Outbox and publisher vectors: V09, V30, event shape and ordering, the
// bb-emit argv, and the CLI routes. Every emitter here is a fake; nothing
// reaches the real bus. krebs-i19-authority/3, sections 3 and 4.

import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { A, AGENT, T, WS, countRows, makeAuthority, readLines, release, runChild, withDb } from "./helpers.mjs";

const KREBS = fileURLToPath(new URL("../../bin/krebs.mjs", import.meta.url));

test("outbox rows commit with the cut: lineage.updated every cut, provenance.recorded for create; ids and fields per section 4", () => {
  const a = makeAuthority();
  const r = a.create("R");
  const rows = withDb(a.dbPath, (db) => db.prepare("SELECT * FROM outbox ORDER BY rowid").all());
  assert.deepEqual(rows.map((x) => [x.type, x.subject, x.ordering_key, x.revision]), [
    ["bloodbank.ticket.lineage.updated", "bloodbank.evt.ticket.lineage.updated", `workspace:${WS}`, 1],
    ["bloodbank.ticket.provenance.recorded", "bloodbank.evt.ticket.provenance.recorded", `ticket:${T("R")}`, 1],
  ]);
  for (const row of rows) {
    const p = JSON.parse(row.payload);
    assert.equal(row.event_id, A.eventId(r.operation_id, row.type));
    assert.equal(p.id, row.event_id);
    assert.equal(p.correlationid, r.operation_id);
    assert.deepEqual(p.actor, { type: "agent", id: AGENT.agent_id });
    assert.equal(p.data.contract, "krebs-i19-authority/3");
    assert.deepEqual([p.data.operation_id, p.data.workspace_key, p.data.incarnation, p.data.revision], [r.operation_id, WS, a.incarnation, 1]);
    assert.equal(p.data.evidence.actor_member_uuid, AGENT.plane_member_uuid);
    assert.deepEqual(p.data.root_vector, r.root_vector);
  }
  assert.deepEqual(JSON.parse(rows[0].payload).data.history, r.history);
  assert.deepEqual(JSON.parse(rows[1].payload).data.ticket, { ticket_key: T("R"), aliases: [], origin: "agent", human_root: false });
  const refused = a.m("reparent", T("R"), { parent_key: T("R") });
  assert.equal(refused.outcome, "refused");
  assert.equal(countRows(a.dbPath, "outbox"), 2, "a refusal writes no event");
});

test("V09 an ack lost to a crash resends the same id; the consumer keeps one", async () => {
  const a = makeAuthority();
  a.create("R");
  const emitLog = join(a.dir, "emitted.jsonl");
  const crashed = await runChild({ op: "publish", opts: a.opts, emitLog, killAfterEmit: true });
  assert.equal(crashed.signal, "SIGKILL");
  assert.equal(countRows(a.dbPath, "outbox", "published_at IS NOT NULL"), 0, "acked by the bus, never marked");
  // the dead publisher's lease is still live; a later run after it expires takes over
  const blocked = await A.publish({}, { ...a.opts, emit: async () => ({ ok: true }) });
  assert.equal(blocked.status, "leased");
  const consumer = new Map();
  for (const e of readLines(emitLog)) consumer.set(e.id, e);
  const later = await A.publish({}, { ...a.opts, nowMs: () => Date.now() + 120_000, emit: async (row) => (consumer.set(row.event_id, row), { ok: true }) });
  assert.equal(later.status, "ok");
  assert.equal(later.sent, 2);
  assert.equal(readLines(emitLog).length, 1);
  assert.equal(consumer.size, 2, "the resent row has the same id, so the consumer holds two distinct events, not three");
  assert.equal(countRows(a.dbPath, "outbox", "published_at IS NULL"), 0);
});

test("a row written while another publisher holds the lease goes out with that publisher's run", async () => {
  const a = makeAuthority();
  a.create("R");
  let late;
  const out = await A.publish({}, {
    ...a.opts,
    emit: async () => {
      if (!late) {
        a.create("S", "R");
        late = await A.publish({}, { ...a.opts, emit: async () => assert.fail("the lease is not theirs") });
      }
      return { ok: true };
    },
  });
  assert.equal(late.status, "leased");
  assert.deepEqual([out.status, out.sent], ["ok", 4]);
  assert.equal(countRows(a.dbPath, "outbox", "published_at IS NULL"), 0);
  assert.equal(countRows(a.dbPath, "publisher_lease"), 0, "and lets go of the lease");
});

test("V30 two publishers start together and revision 10 fails: one holds the lease, 11 is never sent before 10", async () => {
  const a = makeAuthority();
  a.create("R");
  while (a.rev < 11) a.create(`c${a.rev}`, "R");
  const emitLog = join(a.dir, "emitted.jsonl");
  const barrier = join(a.dir, "go");
  const jobs = [0, 1].map(() => runChild({ op: "publish", opts: a.opts, barrier, emitLog, failRevision: 10, emitDelayMs: 40 }));
  await new Promise((r) => setTimeout(r, 150));
  release(barrier);
  const outs = (await Promise.all(jobs)).map((j) => j.out);
  const statuses = outs.map((o) => o.status).sort();
  assert.ok(statuses.includes("leased"), `one publisher found the live lease: ${JSON.stringify(outs)}`);
  const sent = readLines(emitLog);
  assert.ok(sent.every((e) => e.revision < 10), "nothing at or after the failed revision went out");
  const revs = sent.map((e) => e.revision);
  assert.deepEqual(revs, [...revs].sort((x, y) => x - y), "revision order");
  assert.equal(new Set(sent.map((e) => e.pid)).size, 1, "one publisher sent everything");
  assert.equal(countRows(a.dbPath, "outbox", "published_at IS NULL AND revision >= 10"), 4, "two rows per create cut, revisions 10 and 11");
  // once revision 10 goes through, 11 follows in order
  const order = [];
  const fixed = await A.publish({}, { ...a.opts, emit: async (row) => (order.push(row.revision), { ok: true }) });
  assert.equal(fixed.status, "ok");
  assert.deepEqual(order, [10, 10, 11, 11]);
});

test("publish stops per workspace: a failure in one workspace does not hold another back", async () => {
  const a = makeAuthority();
  A.init({ workspace_key: "plane:ws-two" }, a.opts);
  a.create("R");
  const other = A.mutate({ ...a.request("create", "plane:ws-two:Q", { ticket: { project_uuid: "p", origin: "agent" } }), workspace_key: "plane:ws-two", expected_revision: 0 }, a.opts);
  assert.equal(other.outcome, "committed");
  const out = await A.publish({}, { ...a.opts, emit: async (row) => (row.workspace_key === WS ? { ok: false, detail: "down" } : { ok: true }) });
  assert.equal(out.status, "stopped");
  assert.equal(out.sent, 2);
  assert.deepEqual(out.failed.map((f) => f.workspace_key), [WS]);
});

test("bbEmitter shells bb-emit --strict --ack with the row id, type, ordering key and correlation", async () => {
  const a = makeAuthority();
  a.create("R");
  const argvLog = join(a.dir, "argv.json");
  const fake = join(a.dir, "bb-emit");
  writeFileSync(fake, `#!/usr/bin/env node\nconst fs = require("fs");\nconst data = fs.readFileSync(0, "utf8");\nfs.appendFileSync(${JSON.stringify(argvLog)}, JSON.stringify(process.argv.slice(2).concat(["<stdin>", data])) + "\\n");\nprocess.exit(process.argv.includes("bloodbank.ticket.provenance.recorded") ? 3 : 0);\n`);
  chmodSync(fake, 0o755);
  const out = await A.publish({}, { ...a.opts, emit: A.bbEmitter({ command: fake }) });
  assert.equal(out.status, "stopped", "a strict-validation refusal leaves the row unpublished");
  const calls = readLines(argvLog);
  assert.equal(calls.length, 2);
  const argv = calls[0];
  const flag = (name) => argv[argv.indexOf(name) + 1];
  assert.ok(argv.includes("--strict") && argv.includes("--ack"));
  assert.equal(flag("--type"), "bloodbank.ticket.lineage.updated");
  assert.equal(flag("--ordering-key"), `workspace:${WS}`);
  assert.ok(!argv.includes("--data"), "data travels on stdin, never argv");
  assert.equal(JSON.parse(flag("<stdin>")).contract, "krebs-i19-authority/3");
  assert.equal(countRows(a.dbPath, "outbox", "published_at IS NULL"), 1);
});

function cli(args, input, env) {
  const r = spawnSync(process.execPath, ["--no-warnings", KREBS, "authority", ...args], { input: input === undefined ? "" : JSON.stringify(input), env: { ...process.env, ...env }, encoding: "utf8" });
  let body = null;
  try { body = JSON.parse(r.stdout.trim().split("\n").pop()); } catch {}
  return { code: r.status, body, stdout: r.stdout, stderr: r.stderr };
}

test("CLI: krebs authority <verb> --json, stdin in, stdout out, exit 0/2/3/4", () => {
  const a = makeAuthority();
  const machineId = join(a.dir, "machine-id");
  writeFileSync(machineId, "cli-host\n");
  const registry = join(a.dir, "agents-registry.yaml");
  writeFileSync(registry, "schema_version: 1\ngateways:\n  bloodbank:\n    scope: fleet\nagents:\n  grolf:\n    repo: 33god\n    plane:\n      board: x\n  pilot-pm:\n    repo: pilot\n");
  const env = { KREBS_STATE_DIR: a.dir + "/cli", KREBS_AUTHORITY_MACHINE_ID_FILE: machineId, KREBS_AUTHORITY_REGISTRY: registry, KREBS_AUTHORITY_PUBLISH: "0", KREBS_OPERATOR_MEMBER_UUIDS: "" };
  const init = cli(["init", "--json"], { workspace_key: WS, operator_member_uuids: ["member-operator"], agent_identities: { grolf: AGENT.plane_member_uuid } }, env);
  assert.equal(init.code, 0);
  const req = { principal: AGENT, operation_id: "0193f000-0000-7000-8000-0000000000a1", workspace_key: WS, incarnation: init.body.incarnation, expected_revision: 0, kind: "create", targets: [T("R")], parent_key: null, ticket: { project_uuid: "p", origin: "agent" }, evidence: { source: "plane_activity", ref: "a", observed_at: "t", actor_member_uuid: AGENT.plane_member_uuid } };
  const m = cli(["mutate", "--json"], req, env);
  assert.deepEqual([m.code, m.body.outcome, m.body.revision], [0, "committed", 1]);
  const hash = cli(["payload-hash", "--json"], req, env).body.payload_sha256;
  assert.equal(hash, A.payloadSha256(req));
  assert.deepEqual(cli(["operation", "--json"], { principal: AGENT, operation_id: req.operation_id, payload_sha256: hash }, env).body, m.body);
  const refused = cli(["mutate", "--json"], { ...req, operation_id: "0193f000-0000-7000-8000-0000000000a2" }, env);
  assert.deepEqual([refused.code, refused.body.reason], [3, "stale_revision"]);
  const unknown = cli(["operation", "--json"], { principal: AGENT, operation_id: "0193f000-0000-7000-8000-0000000000a3", payload_sha256: hash }, env);
  assert.deepEqual([unknown.code, unknown.body.outcome], [4, "unknown"]);
  assert.equal(cli(["mutate", "--json"], { nope: 1 }, env).code, 2);
  const bad = spawnSync(process.execPath, ["--no-warnings", KREBS, "authority", "snapshot", "--json"], { input: "{not json", env: { ...process.env, ...env }, encoding: "utf8" });
  assert.equal(bad.status, 2);
  const snap = cli(["snapshot", "--json"], { workspace_key: WS, at: "latest" }, env);
  assert.deepEqual([snap.code, snap.body.status, snap.body.head_revision], [0, "complete", 1]);
  const stranger = cli(["mutate", "--json"], { ...req, operation_id: "0193f000-0000-7000-8000-0000000000a4", expected_revision: 1, targets: [T("S")], principal: { agent_id: "not-registered", plane_member_uuid: "x" } }, env);
  assert.deepEqual([stranger.code, stranger.body.reason], [3, "principal_unknown"]);
  assert.equal(cli(["--help"], undefined, env).code, 0);
  assert.equal(cli(["frobnicate", "--json"], {}, env).code, 2);
});

test("CLI: a committing mutate publishes the outbox before it exits", () => {
  const a = makeAuthority();
  const machineId = join(a.dir, "machine-id");
  writeFileSync(machineId, "cli-host\n");
  const registry = join(a.dir, "agents-registry.yaml");
  writeFileSync(registry, "agents:\n  grolf:\n    repo: 33god\n");
  const emitted = join(a.dir, "emitted.jsonl");
  const fake = join(a.dir, "bb-emit");
  writeFileSync(fake, `#!/usr/bin/env node\nrequire("fs").appendFileSync(${JSON.stringify(emitted)}, JSON.stringify({type: process.argv[process.argv.indexOf("--type") + 1]}) + "\\n");\n`);
  chmodSync(fake, 0o755);
  const env = { KREBS_STATE_DIR: a.dir + "/cli", KREBS_AUTHORITY_MACHINE_ID_FILE: machineId, KREBS_AUTHORITY_REGISTRY: registry, KREBS_BB_EMIT: fake, KREBS_AUTHORITY_PUBLISH: "1" };
  const init = cli(["init", "--json"], { workspace_key: WS, agent_identities: { grolf: AGENT.plane_member_uuid } }, env);
  const req = { principal: AGENT, operation_id: "0193f000-0000-7000-8000-0000000000b1", workspace_key: WS, incarnation: init.body.incarnation, expected_revision: 0, kind: "create", targets: [T("R")], ticket: { project_uuid: "p", origin: "agent" }, evidence: { source: "plane_activity", ref: "a", observed_at: "t", actor_member_uuid: AGENT.plane_member_uuid } };
  assert.equal(cli(["mutate", "--json"], req, env).code, 0);
  assert.deepEqual(readLines(emitted).map((e) => e.type), ["bloodbank.ticket.lineage.updated", "bloodbank.ticket.provenance.recorded"]);
  assert.equal(countRows(join(a.dir, "cli", "authority.sqlite3"), "outbox", "published_at IS NULL"), 0);
});
