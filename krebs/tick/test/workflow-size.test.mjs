import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { sizeMain } from "../workflow-size.mjs";
import { commandFor, fileChildren } from "../triage-runner.mjs";

const TOOL = fileURLToPath(new URL("../workflow-size.mjs", import.meta.url));
function call(args, doc = {ok:true,estimate:{ref:"T-1"},own_work:{status:"set",points:2,point:"p"}}, result = {}) {
  const messages = [], calls = [];
  const status = sizeMain(args, {output:{log:s=>messages.push(s),error:s=>messages.push(s)},spawn:(bin,argv)=>{calls.push({bin,argv});return {status:0,stdout:JSON.stringify(doc),...result};}});
  return {status,messages,calls};
}
test("effort CLI sends supported points to Pilot and warns on 21", () => {
  for (const n of [1,2,3,5,8,13,21]) {
    const r=call(["T-1",String(n),"--if-unset"],{ok:true,estimate:{ref:"T-1"},own_work:{status:"set",points:n,point:"p"}});
    assert.equal(r.status,0); assert.deepEqual(r.calls[0].argv,["estimate","T-1",String(n),"--if-unset","--json"]); assert.match(r.messages[0],new RegExp(`points: ${n}`));
    assert.equal(r.messages[0].includes("consider splitting"),n===21);
  }
});
test("effort CLI rejects nonpoints and legacy sizes without invoking Pilot", () => {
  for(const n of ["0","4","22","01","1.0","S","XS","XXL","foo"]) { const r=call(["T-1",n,"--json"]); assert.equal(r.status,1);assert.equal(r.calls.length,0);assert.equal(JSON.parse(r.messages[0]).code,"bad_points"); }
  assert.match(call(["T-1","S"]).messages[0],/migration guidance/);
});
test("read reports unset and unknown distinctly and fails on subprocess error",()=>{
  for(const status of ["unset","unknown"]) { const r=call(["T-1"],{ok:true,estimate:{ref:"T-1"},own_work:{status,points:null,point:null}}); assert.equal(r.status,0);assert.match(r.messages[0],new RegExp(status)); }
  assert.equal(call(["T-1"],undefined,{status:1}).status,1);
  assert.equal(spawnSync(process.execPath,[TOOL],{encoding:"utf8"}).status,2);
});
test("numeric estimates are sent to Pilot",()=>assert.deepEqual(commandFor(["estimate","T-1","2","--if-unset"])[1],["estimate","T-1","2","--if-unset","--json"]));
test("child workflow guidance is not written as native own-work", () => {
  const pxImpl = (a) => {
    if (a[0] === "estimate") assert.fail("workflow size must not be written as points");
    if (a[0] === "link") return { ok: true, link: { from: { ref: a[2] }, to: { ref: a[3] }, type: "blocks", verified: true, dry_run: false } };
    return { ok: true, id: "T-2", ref: "T-2", created: { id: "T-2", ref: "T-2", created: true, adopted: false }, was_created: true, adopted: false, idempotencyKey: a[a.indexOf("--idempotency-key") + 1], idempotency: { fingerprint_verified: true, outcome: "created", reconcile: { winner: { id: "T-2", ref: "T-2" } } } };
  };
  const intent = { intent_id: "x", rule: { state: "todo", blocks_parent: true }, handle: null };
  const { children, errors } = fileChildren({ ref: "T-1", id: "p", label_names: [] }, { subtasks: [{ title: "api", why: "w", size: "M" }] }, "L", { pxImpl, intent });
  assert.deepEqual(errors, []); assert.equal(children[0].blocks_parent, true); assert.equal(children[0].size, "M");
});
