import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, chmodSync, existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { confirmedSize, estimatePx, initialEstimateValid, observedSize } from "../triage-runner.mjs";

const runner = fileURLToPath(new URL("../triage-runner.mjs", import.meta.url));
const ticket = { id: "id-1", project: "board", ref: "T-1", name: "small task", description_text: "x".repeat(400), state_group: "unstarted", state_name: "Todo", label_names: [], comments: [], sub_issues: [], priority: "low", size: null, estimate_point: null, estimate: { status: "unset", value: null, point: null } };
const receipt = (size = "S", extra = {}) => ({ ok: true, estimate: { ref: "T-1", id: "id-1", size, previous: null, estimate_point: "point-s", changed: true, reason: null, if_unset: true, comment_id: "comment", ...extra } });
const wrapped = (document, status = 0) => ({ document, status, signal: null, error: null });

test("Pilot-shaped set and concurrent winner receipts are strict", () => {
  assert.deepEqual(confirmedSize(wrapped(receipt("S", { scheme_provisioned: "created" })), ticket, "S"), { size: "S", source: "written" });
  for (const size of ["XS", "S", "M", "L", "XL", "XXL"]) assert.deepEqual(confirmedSize(wrapped(receipt(size, { changed: false, previous: size, reason: "already_sized", comment_id: null })), ticket, "S"), { size, source: "existing" });
  const invalid = [
    { id: "other" }, { ref: "T-2" }, { if_unset: false }, { changed: "true" }, { estimate_point: null }, { size: "XXL" }, { previous: "M" }, { reason: "already_sized" }, { comment_id: null },
    { changed: false, previous: "M", reason: "already_sized" }, { changed: false, previous: "HUGE", size: "HUGE", reason: "already_sized" },
  ];
  for (const fields of invalid) assert.equal(confirmedSize(wrapped(receipt("S", fields)), ticket, "S"), null, JSON.stringify(fields));
  assert.equal(confirmedSize(wrapped(receipt(), 1), ticket, "S"), null);
  assert.equal(confirmedSize({ ...wrapped(receipt()), signal: "SIGTERM" }, ticket, "S"), null);
  assert.equal(confirmedSize(wrapped({ ok: true }), ticket, "S"), null);
});

test("receipt and readback require nonempty matching identities on both sides", () => {
  const read = { ok: true, estimate: { ref: ticket.ref, id: ticket.id, status: "set", size: "S", estimate_point: "p" } };
  for (const key of ["ref", "id"]) for (const value of [undefined, null, "", "  ", "other"]) {
    const changed = { ...ticket, [key]: value };
    const write = receipt("S", { [key]: value });
    const snapshot = { ...read, estimate: { ...read.estimate, [key]: value } };
    if (value !== "other") {
      assert.equal(confirmedSize(wrapped(write), changed, "S"), null);
      assert.equal(observedSize(wrapped(snapshot), changed), null);
    }
    assert.equal(confirmedSize(wrapped(write), ticket, "S"), null);
    assert.equal(observedSize(wrapped(snapshot), ticket), null);
    assert.equal(confirmedSize(wrapped(receipt()), changed, "S"), null);
    assert.equal(observedSize(wrapped(read), changed), null);
  }
});

test("initial metadata distinguishes unknown, inconsistent, supported and legacy", () => {
  assert.equal(initialEstimateValid(ticket), true);
  for (const e of [ { status: "unknown", point: "p", value: null }, { status: "unset", point: "p", value: null }, { status: "set", point: "p", value: "S" }, { status: "set", point: "p", value: "HUGE" } ]) assert.equal(initialEstimateValid({ ...ticket, estimate: e }), false);
  assert.equal(initialEstimateValid({ ...ticket, size: "XXL", estimate_point: "p", estimate: { status: "set", point: "p", value: "XXL" } }), true);
  assert.equal(initialEstimateValid({ size: "S" }), true);
  assert.equal(initialEstimateValid({ size: null, estimate_point: "orphan" }), false);
  assert.equal(initialEstimateValid({ ...ticket, estimate: null }), false);
});

test("readback is current supported matching state only", () => {
  const read = { ok: true, estimate: { ref: "T-1", id: "id-1", status: "set", size: "M", estimate_point: "p" } };
  assert.equal(observedSize(wrapped(read), ticket), "M");
  for (const patch of [{ id: "other" }, { ref: "T-2" }, { status: "unknown" }, { size: "HUGE" }, { estimate_point: null }]) assert.equal(observedSize(wrapped({ ok: true, estimate: { ...read.estimate, ...patch } }), ticket), null);
});

test("estimate subprocess status and spawn errors survive parsing", () => {
  const out = JSON.stringify(receipt());
  assert.equal(estimatePx([], { spawnImpl: () => ({ stdout: out, status: 1 }) }).status, 1);
  assert.match(estimatePx([], { spawnImpl: () => ({ error: new Error("ENOENT"), status: null }) }).error, /ENOENT/);
  assert.equal(estimatePx([], { spawnImpl: () => ({ error: new Error("ETIMEDOUT"), status: null, signal: "SIGTERM" }) }).signal, "SIGTERM");
  const real = estimatePx([], { spawnImpl: (_bin, _args, opts) => spawnSync(process.execPath, ["-e", "process.stdout.write(JSON.stringify({ok:true}));setTimeout(()=>{},10000)"], { ...opts, timeout: 200 }) });
  assert.match(real.error, /ETIMEDOUT/); assert.equal(real.signal, "SIGTERM"); assert.equal(real.status, null);
});

function world(config = {}) {
  const dir = mkdtempSync(join(tmpdir(), "estimate-stop-"));
  const file = join(dir, "state.json"), journal = join(dir, "journal.jsonl");
  writeFileSync(file, JSON.stringify({ ticket, calls: [], modelCalls: 0, ...config }));
  const px = join(dir, "px"), hermes = join(dir, "hermes");
  writeFileSync(px, `#!/usr/bin/env node
const fs=require('fs'),f=${JSON.stringify(file)},s=JSON.parse(fs.readFileSync(f)),a=process.argv.slice(2).filter(x=>x!=='--json'),t=s.ticket; s.calls.push(a); let out={ok:true};
if(a[0]==='show'){if(s.modelCalls && s.raceAfterModel){t.size='M';t.estimate_point='point-m';t.estimate={status:'set',point:'point-m',value:'M'}}out={ok:true,ticket:t}}
else if(a[0]==='estimate'&&a.length===2){out=s.readback||{ok:true,estimate:{id:t.id,ref:t.ref,status:t.size?'set':'unset',size:t.size,estimate_point:t.estimate_point}}}
else if(a[0]==='estimate'){const size=a[2];if(s.mutateOnFail){t.size=size;t.estimate_point='point-s'} if(s.raceWinner){t.size=s.raceWinner;t.estimate_point='winner';out={ok:true,estimate:{id:t.id,ref:t.ref,size:t.size,previous:t.size,estimate_point:t.estimate_point,changed:false,reason:'already_sized',if_unset:true,comment_id:null}}}else if(s.writeResponse)out=s.writeResponse;else {t.size=size;t.estimate_point='point-s';out={ok:true,estimate:{id:t.id,ref:t.ref,size,previous:null,estimate_point:t.estimate_point,changed:true,reason:null,if_unset:true,comment_id:'comment',...(s.provisioned?{scheme_provisioned:'created'}:{})}}}}
else if(a[0]==='schema')out={ok:true,labels:[]};else if(a[0]==='task'&&a[1]==='list')out={ok:true,issues:[]};else if(a[0]==='label')t.label_names.push(a[3]);else if(a[0]==='comment')t.comments.push({text:a[a.indexOf('-m')+1]});
fs.writeFileSync(f,JSON.stringify(s));if(s.malformed && a[0]==='estimate' && a.length>2)process.stdout.write('not json');else process.stdout.write(JSON.stringify(out));if(s.writeExit && a[0]==='estimate'&&a.length>2)process.exitCode=s.writeExit;`);
  writeFileSync(hermes, `#!/usr/bin/env node
const fs=require('fs'),f=${JSON.stringify(file)},s=JSON.parse(fs.readFileSync(f));s.modelCalls++;fs.writeFileSync(f,JSON.stringify(s));console.log(JSON.stringify(s.answer||{verdict:'triaged',summary:'ok',acceptance_criteria:['one']}));`);
  chmodSync(px, 0o755); chmodSync(hermes, 0o755);
  const run = (extra = [], journalPath = journal) => {
    const r = spawnSync(process.execPath, ["--no-warnings", runner, "--project-path", dir, "--ref", "T-1", "--profile", "fake-pm", "--no-jev", "--command-id", "command-1", "--journal", journalPath, ...extra], { encoding: "utf8", env: { ...process.env, TRIAGE_PX_BIN: px, TRIAGE_HERMES_BIN: hermes, TRIAGE_STATE_DIR: join(dir, "runtime"), TRIAGE_HUB_DIR: process.env.TRIAGE_HUB_DIR || "/home/delorenj/code/skillex/all-skills/triage" } });
    assert.equal(r.status, 0, r.stderr); return { result: JSON.parse(r.stdout), state: JSON.parse(readFileSync(file)), journal: existsSync(journal) ? readFileSync(journal, "utf8").trim().split("\n").map(JSON.parse) : [] };
  };
  const failJournal = () => spawnSync(process.execPath, ["--no-warnings", runner, "--project-path", dir, "--ref", "T-1", "--profile", "fake-pm", "--no-jev", "--command-id", "command-1", "--journal", dir], { encoding: "utf8", env: { ...process.env, TRIAGE_PX_BIN: px, TRIAGE_HERMES_BIN: hermes, TRIAGE_STATE_DIR: join(dir, "runtime"), TRIAGE_HUB_DIR: process.env.TRIAGE_HUB_DIR || "/home/delorenj/code/skillex/all-skills/triage" } });
  return { run, failJournal };
}

test("failed or malformed estimate stops before model and stamps; journal records failure", () => {
  for (const config of [
    { writeResponse: { ok: false, code: "no_scheme" }, writeExit: 1 },
    { writeResponse: { ok: false, code: "cross_scope_write" }, writeExit: 1 },
    { writeResponse: { ok: false, error: "comment failed" }, writeExit: 1, mutateOnFail: true },
    { malformed: true, mutateOnFail: true },
    { writeResponse: receipt(), writeExit: 1 },
    { writeResponse: receipt("S", { id: "wrong" }) },
    { raceWinner: "HUGE" },
  ]) {
    const { result, state, journal } = world(config).run();
    assert.equal(result.outcome, "failed", JSON.stringify(config));
    assert.match(result.error_code, /^estimate_unconfirmed_/);
    assert.equal(state.modelCalls, 0); assert.ok(!state.ticket.label_names.includes("lifecycle:triaged"));
    assert.equal(state.calls.filter(a => a[0] === "estimate" && a.length > 2).length, 1);
    assert.ok(!state.calls.some(a => a[0] === "estimate" && a[1] === "setup"));
    assert.equal(journal.at(-1).action, "triage.end"); assert.equal(journal.at(-1).outcome, "failed"); assert.equal(journal.at(-1).error_code, result.error_code);
    if (config.mutateOnFail) assert.equal(result.error_code, "estimate_unconfirmed_current_size_retained");
  }
});

test("mismatching diagnostic and initial unknown fail closed", () => {
  const badRead = { ok: true, estimate: { id: "wrong", ref: "T-1", status: "set", size: "S", estimate_point: "p" } };
  const first = world({ writeResponse: { ok: false }, mutateOnFail: true, readback: badRead }).run();
  assert.equal(first.result.error_code, "estimate_unconfirmed_state_unknown"); assert.equal(first.state.modelCalls, 0);
  const initial = world({ ticket: { ...ticket, estimate: { status: "unknown", point: "p", value: null } } }).run();
  assert.equal(initial.result.error_code, "estimate_initial_unknown"); assert.equal(initial.state.modelCalls, 0); assert.ok(!initial.state.calls.some(a => a[0] === "estimate"));
});

test("malformed shown identity stops the real runner before estimate or model", () => {
  for (const key of ["ref", "id"]) for (const value of [undefined, null, "", "  "]) {
    const { result, state, journal } = world({ ticket: { ...ticket, [key]: value } }).run();
    assert.equal(result.error_code, "ticket_identity_invalid", `${key}: ${value}`);
    assert.equal(result.outcome, "failed"); assert.equal(state.modelCalls, 0);
    assert.ok(!state.calls.some(a => a[0] === "estimate" || a[0] === "label"));
    assert.equal(journal.at(-1).outcome, "failed"); assert.equal(journal.at(-1).error_code, result.error_code);
  }
});

test("invalid receipt or diagnostic identity cannot admit the real runner", () => {
  for (const key of ["ref", "id"]) for (const value of [undefined, null, "", "  ", "other"]) {
    const readback = { ok: true, estimate: { id: ticket.id, ref: ticket.ref, status: "set", size: "S", estimate_point: "p", [key]: value } };
    const { result, state } = world({ writeResponse: receipt("S", { [key]: value }), readback }).run();
    assert.equal(result.error_code, "estimate_unconfirmed_state_unknown", `${key}: ${value}`);
    assert.equal(state.modelCalls, 0); assert.ok(!state.ticket.label_names.includes("lifecycle:triaged"));
  }
});

test("journal append failure is surfaced instead of claimed durable", () => {
  const p = world({ writeResponse: { ok: false }, writeExit: 1 }).failJournal();
  assert.notEqual(p.status, 0); assert.match(p.stderr, /EISDIR|illegal operation/i);
});

test("successful provisioned size and concurrent winner use actual size", () => {
  for (const config of [{ provisioned: true }, { raceWinner: "M" }]) {
    const { result, state } = world(config).run();
    assert.equal(result.outcome, "triaged", JSON.stringify(result)); assert.equal(state.modelCalls, 1);
    assert.equal(result.size, config.raceWinner || "S"); assert.equal(state.ticket.size, config.raceWinner || "S");
    if (config.provisioned) assert.equal(result.scheme_provisioned, "created");
  }
});

test("auto escalation stops before comment or overwrite even when a concurrent writer wins", () => {
  const { result, state, journal } = world({ raceAfterModel: true, answer: { verdict: "escalate", escalate_to: "M" } }).run();
  assert.equal(result.error_code, "escalation_size_unprotected"); assert.equal(state.modelCalls, 1); assert.equal(state.ticket.size, "M");
  assert.equal(state.calls.filter(a => a[0] === "estimate").length, 1); assert.ok(!state.calls.some(a => a[0] === "comment" || a.includes("lifecycle:triaged"))); assert.equal(journal.at(-1).error_code, result.error_code);
});

test("forced and existing escalation paths remain unchanged", () => {
  const cases = [
    { config: {}, args: ["--size", "S"], source: "forced" },
    { config: { ticket: { ...ticket, size: "S", estimate_point: "p", estimate: { status: "set", point: "p", value: "S" } } }, args: [], source: "existing" },
  ];
  for (const c of cases) {
    const { result, state } = world({ ...c.config, answer: { verdict: "escalate", escalate_to: "L" } }).run(c.args);
    assert.equal(result.outcome, "parked"); assert.equal(result.size_source, c.source); assert.equal(state.modelCalls, 2);
    assert.equal(state.ticket.size, c.source === "existing" ? "S" : null);
    assert.equal(state.calls.filter(a => a[0] === "comment").length, 1);
    assert.ok(!state.calls.some(a => a[0] === "estimate"));
  }
});

test("dry run does not mutate or call Hermes or write journal", () => {
  const { result, state, journal } = world().run(["--dry-run"]);
  assert.equal(result.outcome, "planned"); assert.equal(state.modelCalls, 0); assert.deepEqual(journal, []);
  assert.ok(!state.calls.some(a => ["estimate", "comment", "label", "attention"].includes(a[0])));
});
