import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { mkdtempSync, mkdirSync, writeFileSync, chmodSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { confirmOwnWork, confirmRefusal, migrationEvidence } from "../own-work-adapter.mjs";
import { launchArgv } from "../triage-launch.mjs";
const root = process.env.KREBS_PILOT_DIR;
const load = (p) => import(pathToFileURL(join(root, "src", p)).href);
const id = "018f0000-0000-7000-8000-000000000001";
const cfg = { provider:"plane", base:"https://invalid.invalid", workspace:"fixture", board:"board", identifier:"PX" };
const issue = { id:"child", sequence_id:2, name:"test", project:"board", state:"todo", labels:[], assignees:[] };
class FakePlane {
  async issues() { return [issue]; }
  async get(url) { if (url.includes("expand=estimate_point")) return { estimate_point:null }; const m = /issues\/PX-2\//.test(url); if (m) return issue; throw Error(`unexpected ${url}`); }
  boardUrl() { return "/board"; }
}
test("actual Pilot estimate command with injected writer emits a receipt our adapter admits", async () => {
  const { estimate } = await load("commands/estimate.js"), { setJson } = await load("output.js");
  const original = console.log, lines=[]; let request;
  globalThis.fetch = () => { throw Error("network forbidden"); };
  console.log = line => lines.push(line); setJson(true);
  try { await estimate(cfg,["PX-2","2"],{"if-unset":true,"operation-id":id},FakePlane,{writeOwnWork: async p => { request=p; return {status:"reported",outcome:"applied_reported",operation_id:id,issue_id:"child",actor_member_uuid:"actor",previous:{point:null,value:null},result:{point:"point",value:"2"}}; }}); }
  finally { console.log=original; setJson(false); }
  const document=JSON.parse(lines.join("\n"));
  assert.equal(request.ifUnset,true); assert.equal(request.points,2);
  assert.equal(confirmOwnWork({status:0,document},{id:"child",ref:"PX-2"},2,id).points,2);
});
test("actual Pilot read-only refusal is classified without a provider write", () => {
  const script=`import {estimate} from ${JSON.stringify(pathToFileURL(join(root,"src/commands/estimate.js")).href)};import {setJson} from ${JSON.stringify(pathToFileURL(join(root,"src/output.js")).href)};
const i=${JSON.stringify(issue)};class P{async issues(){return [i]} async get(u){if(u.includes('expand=estimate_point'))return {estimate_point:null};throw Error('unexpected')} boardUrl(){return '/board'}};
setJson(true);await estimate({...${JSON.stringify(cfg)}},['PX-2','2'],{'if-unset':true,'operation-id':${JSON.stringify(id)}},P);`;
  const p=spawnSync(process.execPath,["--input-type=module","-e",script],{encoding:"utf8",env:{...process.env,PILOT_READ_ONLY:"1"}});
  assert.equal(p.status,1,p.stderr);
  const refusal=confirmRefusal({status:p.status,document:JSON.parse(p.stdout)}, {id:"child",ref:"PX-2"}, id);
  assert.equal(refusal?.reason,"read_only");
});
test("launcher carries Pilot state root without requiring manual migration flags", () => {
  const {argv}=launchArgv({key:'PX-2',projectPath:'/fixture',agentId:'a',commandId:'abc',triageId:'def',boardId:'board',ticketId:'child'},{env:{HOME:'/home/test',XDG_STATE_HOME:'/state'}});
  assert.ok(argv.includes('--setenv=XDG_STATE_HOME=/state')); assert.ok(!argv.some(a=>a.startsWith('--migration-')));
});
test("consume real Pilot retained conversion journal without a conversion write", async () => {
  const { createLineageJournal } = await load("lineage-journal.js"), { lineageIntentDigest } = await load("lineage-adapter.js");
  const directory=mkdtempSync(join(tmpdir(),"pilot-migration-")), journal=createLineageJournal(directory);
  const plan={version:1,status:"planned",workspace:"fixture",board:"board",issue:"child",previous:{point:"legacy",value:"S"},points:2,evidence:{updated_at:"2026-01-01T00:00:00Z"}};
  const request={operation_id:id,workspace:"fixture",board:"board",issue:"child",actor:"actor",points:2,convert:true,previous_point:"legacy",if_unset:false,evidence:plan};
  await journal.reserve(id,{request,payload_sha256:lineageIntentDigest(request),authority:{outcome:"unknown"},provider:{outcome:"unknown"}});
  await journal.phase(id,"provider",{status:"reported",outcome:"applied_reported",operation_id:id,issue_id:"child",actor_member_uuid:"actor",previous:{point:"legacy",value:"S"},result:{point:"numeric",value:"2"}});
  const ticket={id:"child",project:"board",own_work:{status:"set",points:2,point:"numeric"}};
  assert.equal((await migrationEvidence({operationId:id,directory,ticket,workspace:"fixture"})).status,"recorded");
  assert.equal((await migrationEvidence({operationId:id,directory,ticket:{...ticket,id:"other"},workspace:"fixture"})).status,"unavailable");
  const dir=mkdtempSync(join(tmpdir(),"pilot-migration-runner-")), px=join(dir,"px");
  const shown={...ticket,ref:"PX-2",name:"test",description_text:"test",label_names:[],comments:[],sub_issues:[],state_group:"unstarted"};
  writeFileSync(px,`#!/usr/bin/env node\nconst a=process.argv.slice(2);console.log(JSON.stringify(a[0]==='show'?{ok:true,ticket:${JSON.stringify(shown)}}:a[0]==='schema'?{ok:true,labels:[]}:{ok:true,issues:[]}));`); chmodSync(px,0o755);
  const runner=fileURLToPath(new URL("../triage-runner.mjs",import.meta.url));
  const args=[runner,"--project-path",dir,"--ref","PX-2","--profile","test","--no-jev","--size","S","--dry-run","--migration-operation-id",id,"--migration-journal-dir",directory,"--migration-workspace","fixture"];
  const run=spawnSync(process.execPath,args,{encoding:"utf8",env:{...process.env,TRIAGE_PX_BIN:px,TRIAGE_STATE_DIR:join(dir,"state"),TRIAGE_HUB_DIR:process.env.TRIAGE_HUB_DIR||"/home/delorenj/code/skillex/all-skills/triage"}});
  assert.equal(run.status,0,run.stderr); assert.equal(JSON.parse(run.stdout).migration_evidence.status,"recorded");
  const incomplete=spawnSync(process.execPath,args.slice(0,-2),{encoding:"utf8"}); assert.equal(incomplete.status,2);
});
