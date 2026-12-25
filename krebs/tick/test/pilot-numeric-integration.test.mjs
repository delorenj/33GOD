import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { confirmOwnWork, migrationEvidence } from "../own-work-adapter.mjs";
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
test("consume real Pilot retained conversion journal without a conversion write", async () => {
  const { createLineageJournal } = await load("lineage-journal.js"), { lineageIntentDigest } = await load("lineage-adapter.js");
  const directory=mkdtempSync(join(tmpdir(),"pilot-migration-")), journal=createLineageJournal(directory);
  const plan={version:1,status:"planned",workspace:"fixture",board:"board",issue:"child",previous:{point:"legacy",value:"S"},points:2,evidence:{updated_at:"2026-01-01T00:00:00Z"}};
  const request={operation_id:id,workspace:"fixture",board:"board",issue:"child",actor:"actor",points:2,convert:true,previous_point:"legacy",if_unset:false,evidence:plan};
  await journal.reserve(id,{request,payload_sha256:lineageIntentDigest(request),authority:{outcome:"unknown"},provider:{outcome:"unknown"}});
  await journal.phase(id,"provider",{status:"reported",outcome:"applied_reported",operation_id:id,issue_id:"child",previous:{point:"legacy",value:"S"},result:{point:"numeric",value:"2"}});
  const ticket={id:"child",project:"board",own_work:{status:"set",points:2,point:"numeric"}};
  assert.equal((await migrationEvidence({operationId:id,directory,ticket,workspace:"fixture"})).status,"recorded");
  assert.equal((await migrationEvidence({operationId:id,directory,ticket:{...ticket,id:"other"},workspace:"fixture"})).status,"unavailable");
});
