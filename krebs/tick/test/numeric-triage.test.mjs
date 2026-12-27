import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, chmodSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { readdirSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { classifyOwnWork, confirmOwnWork, proposeOwnWork, reserveEstimate, clearEstimate, pendingEstimate, sameOwnWork, settledOwnWork } from "../own-work-adapter.mjs";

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
  assert.equal(classifyOwnWork({ ...t, own_work: { status: "unknown", points: null, point: "p", value: "XL" }, size: "XL" }).status, "legacy");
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
  // `ticket` last: spread earlier, the option replaced the whole ticket and every run died on "no such ticket".
  writeFileSync(state, JSON.stringify({ calls: [], model: 0, ...options, ticket: { ...t, ...options.ticket } }));
  writeFileSync(px, `#!/usr/bin/env node
const fs=require('fs'), f=${JSON.stringify(state)}, s=JSON.parse(fs.readFileSync(f)), a=process.argv.slice(2), t=s.ticket; s.calls.push(a); let out={ok:true};
if(a[0]==='show') out={ok:true,ticket:t};
else if(a[0]==='estimate'){const id=a[a.indexOf('--operation-id')+1], n=s.winner||Number(a[2]); if(s.refuse) {out={ok:false,estimate:{id:t.id,ref:t.ref,if_unset:true},own_work_write:{status:'refused',outcome:'not_attempted',operation_id:s.wrongOp?'wrong':id,reason:s.reason||'numeric_scheme_unavailable'}}} else if(!s.fail) {t.own_work={status:'set',points:n,point:'p'};out={ok:true,estimate:{ref:t.ref,id:t.id,if_unset:true,changed:!s.winner},own_work:t.own_work,own_work_write:{status:'reported',outcome:s.winner?'unchanged_reported':'applied_reported',operation_id:id,issue_id:t.id,actor_member_uuid:'actor',previous:{point:s.winner?'p':null,value:s.winner?String(n):null},result:{point:'p',value:String(n)}}}} else out={ok:false,own_work_write:{status:'unknown',outcome:'unknown'}}; }
else if(a[0]==='schema')out={ok:true,labels:[]};else if(a[0]==='task'&&a[1]==='list')out={ok:true,issues:[]};else if(a[0]==='label')t.label_names.push(a[3]);
fs.writeFileSync(f,JSON.stringify(s));console.log(JSON.stringify(out));if((s.fail||s.refuse)&&a[0]==='estimate')process.exitCode=1;`);
  writeFileSync(hermes, `#!/usr/bin/env node\nconst fs=require('fs'),f=${JSON.stringify(state)},s=JSON.parse(fs.readFileSync(f));s.model++;if(s.resizeTo){s.ticket.size=s.resizeTo}if(s.ownWorkTo){s.ticket.own_work=s.ownWorkTo}fs.writeFileSync(f,JSON.stringify(s));console.log(JSON.stringify({verdict:'triaged',summary:'ok',acceptance_criteria:['test']}));`);
  chmodSync(px, 0o755); chmodSync(hermes, 0o755);
  const journal = join(dir, "journal.jsonl"), pendingDir = join(dir, "runtime", "own-work-intents");
  const run = (args = ["--size", "S"]) => { const r = spawnSync(process.execPath, ["--no-warnings", runner, "--project-path", dir, "--ref", "T-1", "--profile", "test", "--no-jev", "--command-id", "cmd-1", "--journal", journal, ...args], { encoding:"utf8", env:{ ...process.env, TRIAGE_PX_BIN:px, TRIAGE_HERMES_BIN:hermes, TRIAGE_STATE_DIR:join(dir,"runtime"), TRIAGE_HUB_DIR:process.env.TRIAGE_HUB_DIR || "/home/delorenj/code/skillex/all-skills/triage" } }); assert.equal(r.status,0,r.stderr); return { result:JSON.parse(r.stdout), state:JSON.parse(readFileSync(state)) }; };
  const ends = () => readFileSync(journal, "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((e) => e.action === "triage.end");
  const reservations = () => (existsSync(pendingDir) ? readdirSync(pendingDir) : []);
  return { run, ends, reservations, update: fn => { const s=JSON.parse(readFileSync(state)); fn(s); writeFileSync(state,JSON.stringify(s)); } };
}
test("a refusal about this ticket or write stops triage and retires its reservation; a malformed one stays fenced", () => {
  const w=world({refuse:true,reason:"estimate_changed"}); const first=w.run();
  assert.equal(first.result.error_code,"estimate_refused"); assert.equal(first.state.model,0); assert.deepEqual(w.reservations(),[]);
  assert.equal(w.ends()[0].retryable,true,"the next run may read a settled estimate"); assert.match(w.ends()[0].error,/estimate_changed/);
  w.update(s=>{s.refuse=false}); const second=w.run();
  assert.equal(second.result.outcome,"triaged"); assert.equal(second.state.calls.filter(a=>a[0]==='estimate').length,2);
  const bad=world({refuse:true,wrongOp:true}); assert.equal(bad.run().result.error_code,"estimate_unconfirmed_state_unknown");
  bad.update(s=>{s.refuse=false}); assert.equal(bad.run().result.error_code,"estimate_pending_reconciliation");
  assert.deepEqual(bad.ends().map((e) => e.retryable),[false,false],"a fenced write is repeated by every run until a person reconciles it");
  const managed=world({refuse:true,reason:"managed_board"}); const m=managed.run();
  assert.equal(m.result.error_code,"estimate_refused"); assert.equal(m.state.model,0); assert.equal(managed.ends()[0].retryable,false);
});
test("33GOD-223: an unsized ticket on a board that cannot store points is triaged, and stays unset", () => {
  for (const reason of ["numeric_scheme_unavailable","inactive_numeric_scheme","ambiguous_numeric_scheme"]) {
    const w=world({refuse:true,reason}); const {result:r,state:s}=w.run();
    assert.equal(r.outcome,"triaged",JSON.stringify(r)); assert.equal(s.model,1);
    assert.deepEqual(r.own_work,{status:"unset",points:null,unstorable:reason}); assert.equal(r.proposed_own_work.points,2);
    assert.equal(r.estimate_diagnostic.reason,reason); assert.equal(r.own_work_rollup.total,null);
    assert.deepEqual(s.ticket.own_work,t.own_work); assert.ok(s.ticket.label_names.includes("lifecycle:triaged"));
    assert.deepEqual(w.reservations(),[]); assert.equal(w.ends()[0].outcome,"triaged"); assert.ok(!Object.hasOwn(w.ends()[0],"retryable"));
  }
});
test("33GOD-223: a legacy-sized ticket is triaged at its size with no estimate write", () => {
  const legacy={size:"XS",own_work:{status:"unknown",points:null,point:"uuid-xs",value:"XS"}};
  const w=world({ticket:legacy}); const {result:r,state:s}=w.run([]);
  assert.equal(r.outcome,"triaged",JSON.stringify(r)); assert.equal(r.size,"XS"); assert.equal(r.size_source,"existing");
  assert.deepEqual(r.own_work,{status:"legacy",points:null,size:"XS",point:"uuid-xs"}); assert.equal(r.proposed_own_work.points,2);
  assert.ok(!s.calls.some(a=>a[0]==='estimate')); assert.equal(s.ticket.size,"XS"); assert.ok(s.ticket.label_names.includes("lifecycle:triaged"));
  assert.equal(world({ticket:legacy}).run(["--size","S"]).result.size,"S","--size still wins");
});
test("33GOD-223: an own-work change while the model runs still stops the write-up", () => {
  for (const options of [
    {ticket:{size:"S",own_work:{status:"unknown",points:null,point:"uuid-s",value:"S"}},resizeTo:"M"},
    {ticket:{size:"S",own_work:{status:"unknown",points:null,point:"uuid-s",value:"S"}},ownWorkTo:{status:"unknown",points:null,point:"uuid-m"}},
    {refuse:true,ownWorkTo:{status:"set",points:5,point:"p-5"}},
  ]) { const {result:r,state:s}=world(options).run(); assert.equal(r.outcome,"failed",JSON.stringify(r)); assert.equal(s.model,1); assert.ok(!s.calls.some(a=>a[0]==='comment'||a[0]==='label'||a[1]==='create')); assert.deepEqual(s.ticket.label_names,[]); }
});
test("settled own-work: only confirmed, legacy or proven-unstorable states, and only while unchanged", () => {
  const set={status:"set",points:5,point:"p-5"}, legacy={status:"legacy",points:null,size:"M",point:"m"}, unset={status:"unset",points:null,unstorable:"numeric_scheme_unavailable"};
  for (const w of [set,legacy,unset]) assert.equal(settledOwnWork(w),true,JSON.stringify(w));
  for (const w of [null,{},{status:"unknown",points:null},{status:"set",points:4,point:"p"},{status:"legacy",size:"HUGE",point:"p"},{status:"legacy",size:"M"},{status:"legacy",size:"M",point:null},{status:"unset",points:null},{status:"unset",points:null,unstorable:"managed_board"}]) assert.equal(settledOwnWork(w),false,JSON.stringify(w));
  assert.equal(sameOwnWork(set,{own_work:set}),true); assert.equal(sameOwnWork(set,{own_work:{...set,points:8}}),false);
  assert.equal(sameOwnWork(legacy,{size:"M",own_work:{status:"unknown",points:null,point:"m",value:"M"}}),true); assert.equal(sameOwnWork(legacy,{size:"L",own_work:{status:"unknown",points:null,point:"m",value:"L"}}),false);
  assert.equal(sameOwnWork(unset,{own_work:{status:"unset",points:null,point:null}}),true); assert.equal(sameOwnWork(unset,{own_work:set}),false);
});
test("33GOD-223: a size is legacy only when the ticket's own point says so; anything else is unknown and stops", () => {
  const w={status:"unknown",points:null,point:"m",value:"M"}, e={status:"set",value:"M",point:"m"}, bare={status:"unknown",points:null,point:"m"};
  // Both shapes Pilot prints: the point expanded in own_work, or only named in `estimate`.
  for (const ticket of [{size:"M",own_work:w},{size:"M",own_work:{...w,value:" m "}},{size:"M",estimate_point:"m",estimate:e,own_work:w},{size:"M",estimate_point:"m",estimate:e,own_work:bare}]) assert.equal(classifyOwnWork(ticket).status,"legacy",JSON.stringify(ticket));
  const unknown=[{size:"M"},{size:"M",own_work:null},{size:"M",own_work:{}},{size:"M",own_work:bare},{size:"M",own_work:{...w,point:null}},{size:"M",own_work:{...w,value:"L"}},{size:"M",own_work:{...w,points:3}},{size:"M",own_work:{status:"set",points:4,point:"m"}},
    {size:"M",own_work:w,estimate_point:"other"},{size:"M",own_work:w,estimate:null},{size:"M",own_work:w,estimate:{...e,value:"L"}},{size:"M",own_work:w,estimate:{...e,point:"other"}},{size:"M",own_work:bare,estimate:{...e,status:"unknown"}}];
  for (const ticket of unknown) { assert.equal(classifyOwnWork(ticket).status,"unknown",JSON.stringify(ticket)); assert.equal(sameOwnWork({status:"legacy",points:null,size:"M",point:"m"},ticket),false); }
  const {result:r,state:s}=world({ticket:{size:"M",own_work:{status:"unknown",points:null,point:null}}}).run();
  assert.equal(r.error_code,"estimate_initial_unknown"); assert.equal(s.model,0); assert.deepEqual(s.ticket.label_names,[]);
});
test("runner calls numeric Pilot once and preserves concurrent winner", () => {
  for (const options of [{}, {winner:8}, {winner:21}]) { const {result:r,state:s}=world(options).run(); assert.equal(r.outcome,"triaged",JSON.stringify(r)); assert.equal(r.own_work.points,options.winner||2); assert.equal(Boolean(r.own_work.warning),options.winner===21); assert.equal(r.own_work_rollup.status,"incomplete"); assert.equal(r.own_work_rollup.total,null); const writes=s.calls.filter(a=>a[0]==='estimate'); assert.equal(writes.length,1); assert.equal(writes[0][2],"2"); assert.ok(writes[0].includes('--if-unset')); assert.ok(!writes[0].includes('-m')); }
});
test("failed write remains fenced on next runner; unknown own-work never writes", () => {
  const w=world({fail:true}), first=w.run(), second=w.run(); assert.equal(first.result.error_code,"estimate_unconfirmed_state_unknown"); assert.equal(second.result.error_code,"estimate_pending_reconciliation"); assert.equal(second.state.calls.filter(a=>a[0]==='estimate').length,1); assert.equal(second.state.model,0);
  const u=world({ticket:{own_work:{status:'unknown',points:null,point:null}}}); const {result:r,state:s}=u.run(); assert.equal(r.error_code,'estimate_initial_unknown'); assert.equal(s.model,0); assert.ok(!s.calls.some(a=>a[0]==='estimate'));
  assert.equal(u.ends()[0].retryable,true,"a later read can settle it");
});
