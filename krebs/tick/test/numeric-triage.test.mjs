import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, chmodSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { classifyOwnWork, confirmOwnWork, proposeOwnWork, reserveEstimate, clearEstimate, pendingEstimate } from "../own-work-adapter.mjs";

const t = { id: "id", ref: "T-1", project: "board", name: "test", description_text: "routine".repeat(30), label_names: [], comments: [], sub_issues: [], state_group: "unstarted", state_name: "Todo", own_work: { status: "unset", points: null, point: null } };
const id = "018f0000-0000-7000-8000-000000000001";
const result = (points = 2) => ({ status: 0, document: { ok: true, estimate: { id: t.id, ref: t.ref, if_unset: true, changed: true }, own_work: { status: "set", points, point: "p" }, own_work_write: { status: "reported", outcome: "applied_reported", issue_id: t.id, operation_id: id, actor_member_uuid: "actor", previous: { point: null, value: null }, result: { point: "p", value: String(points) } } } });
test("Pilot numeric receipts: strict identity, outcome and concurrent winner", () => {
  assert.equal(confirmOwnWork(result(), t, 2, id).source, "written");
  const win = result(8); Object.assign(win.document.estimate, { changed: false }); Object.assign(win.document.own_work_write, { outcome: "unchanged_reported", previous: { point: "p", value: "8" } });
  assert.equal(confirmOwnWork(win, t, 2, id).points, 8);
  for (const change of [r => r.status = 1, r => r.signal = "SIGTERM", r => r.document.estimate.id = "other", r => r.document.own_work_write.issue_id = "other", r => r.document.own_work_write.operation_id = "wrong", r => r.document.own_work_write.status = "unknown", r => r.document.own_work_write.result.point = "other", r => r.document.own_work.points = 4]) { const r = result(); change(r); assert.equal(confirmOwnWork(r, t, 2, id), null); }
});
test("unknown is not unset; legacy is not silently converted; estimates independent of workflow", () => {
  assert.equal(classifyOwnWork(t).status, "unset");
  assert.equal(classifyOwnWork({ ...t, own_work: { status: "unknown", point: "p" }, size: "XL" }).status, "legacy");
  assert.equal(classifyOwnWork({ ...t, own_work: { status: "unknown" } }).status, "unknown");
  assert.equal(proposeOwnWork(t).points, 2);
  assert.equal(proposeOwnWork({ ...t, sub_issues: Array(8).fill({}) }).points, 2);
});
test("write-ahead intent survives unresolved outcomes and blocks a new attempt", () => {
  const dir = mkdtempSync(join(tmpdir(), "points-intent-"));
  const reservation = reserveEstimate(t, 2, dir);
  assert.equal(pendingEstimate(t, dir), true);
  assert.equal(reserveEstimate(t, 3, dir).pending, true);
  clearEstimate(reservation); assert.equal(pendingEstimate(t, dir), false);
});
const runner = fileURLToPath(new URL("../triage-runner.mjs", import.meta.url));
function world(options = {}) {
  const dir = mkdtempSync(join(tmpdir(), "numeric-runner-")), state = join(dir, "state.json"), px = join(dir, "px"), hermes = join(dir, "hermes");
  writeFileSync(state, JSON.stringify({ ticket: { ...t, ...options.ticket }, calls: [], model: 0, ...options }));
  writeFileSync(px, `#!/usr/bin/env node
const fs=require('fs'), f=${JSON.stringify(state)}, s=JSON.parse(fs.readFileSync(f)), a=process.argv.slice(2), t=s.ticket; s.calls.push(a); let out={ok:true};
if(a[0]==='show') out={ok:true,ticket:t};
else if(a[0]==='estimate'){const id=a[a.indexOf('--operation-id')+1], n=s.winner||Number(a[2]); if(s.refuse) {out={ok:false,estimate:{id:t.id,ref:t.ref,if_unset:true},own_work_write:{status:'refused',outcome:'not_attempted',operation_id:s.wrongOp?'wrong':id,reason:'inactive_numeric_scheme'}}} else if(!s.fail) {t.own_work={status:'set',points:n,point:'p'};out={ok:true,estimate:{ref:t.ref,id:t.id,if_unset:true,changed:!s.winner},own_work:t.own_work,own_work_write:{status:'reported',outcome:s.winner?'unchanged_reported':'applied_reported',operation_id:id,issue_id:t.id,actor_member_uuid:'actor',previous:{point:s.winner?'p':null,value:s.winner?String(n):null},result:{point:'p',value:String(n)}}}} else out={ok:false,own_work_write:{status:'unknown',outcome:'unknown'}}; }
else if(a[0]==='schema')out={ok:true,labels:[]};else if(a[0]==='task'&&a[1]==='list')out={ok:true,issues:[]};else if(a[0]==='label')t.label_names.push(a[3]);
fs.writeFileSync(f,JSON.stringify(s));console.log(JSON.stringify(out));if((s.fail||s.refuse)&&a[0]==='estimate')process.exitCode=1;`);
  writeFileSync(hermes, `#!/usr/bin/env node\nconst fs=require('fs'),f=${JSON.stringify(state)},s=JSON.parse(fs.readFileSync(f));s.model++;fs.writeFileSync(f,JSON.stringify(s));console.log(JSON.stringify({verdict:'triaged',summary:'ok',acceptance_criteria:['test']}));`);
  chmodSync(px, 0o755); chmodSync(hermes, 0o755);
  const run = () => { const r = spawnSync(process.execPath, ["--no-warnings", runner, "--project-path", dir, "--ref", "T-1", "--profile", "test", "--no-jev", "--size", "S"], { encoding:"utf8", env:{ ...process.env, TRIAGE_PX_BIN:px, TRIAGE_HERMES_BIN:hermes, TRIAGE_STATE_DIR:join(dir,"runtime"), TRIAGE_HUB_DIR:process.env.TRIAGE_HUB_DIR || "/home/delorenj/code/skillex/all-skills/triage" } }); assert.equal(r.status,0,r.stderr); return { result:JSON.parse(r.stdout), state:JSON.parse(readFileSync(state)) }; };
  return { run, update: fn => { const s=JSON.parse(readFileSync(state)); fn(s); writeFileSync(state,JSON.stringify(s)); } };
}
test("proven refusal retires reservation; malformed refusal remains fenced", () => {
  const w=world({refuse:true}); const first=w.run();
  assert.equal(first.result.error_code,"estimate_refused"); assert.equal(first.state.model,0);
  w.update(s=>{s.refuse=false}); const second=w.run();
  assert.equal(second.result.outcome,"triaged"); assert.equal(second.state.calls.filter(a=>a[0]==='estimate').length,2);
  const bad=world({refuse:true,wrongOp:true}); assert.equal(bad.run().result.error_code,"estimate_unconfirmed_state_unknown");
  bad.update(s=>{s.refuse=false}); assert.equal(bad.run().result.error_code,"estimate_pending_reconciliation");
}
);
test("runner calls numeric Pilot once and preserves concurrent winner", () => {
  for (const options of [{}, {winner:8}, {winner:21}]) { const {result:r,state:s}=world(options).run(); assert.equal(r.outcome,"triaged",JSON.stringify(r)); assert.equal(r.own_work.points,options.winner||2); assert.equal(Boolean(r.own_work.warning),options.winner===21); assert.equal(r.own_work_rollup.status,"incomplete"); assert.equal(r.own_work_rollup.total,null); const writes=s.calls.filter(a=>a[0]==='estimate'); assert.equal(writes.length,1); assert.equal(writes[0][2],"2"); assert.ok(writes[0].includes('--if-unset')); assert.ok(!writes[0].includes('-m')); }
});
test("failed write remains fenced on next runner; legacy and unknown never write", () => {
  const w=world({fail:true}), first=w.run(), second=w.run(); assert.equal(first.result.error_code,"estimate_unconfirmed_state_unknown"); assert.equal(second.result.error_code,"estimate_pending_reconciliation"); assert.equal(second.state.calls.filter(a=>a[0]==='estimate').length,1); assert.equal(second.state.model,0);
  for (const ticket of [{size:'S',own_work:{status:'unknown',point:'p'}},{own_work:{status:'unknown',point:null}}]) { const {result:r,state:s}=world({ticket}).run(); assert.equal(r.outcome,'failed'); assert.equal(s.model,0); assert.ok(!s.calls.some(a=>a[0]==='estimate')); }
});
