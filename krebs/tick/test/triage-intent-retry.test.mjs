import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, chmodSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const runner = fileURLToPath(new URL("../triage-runner.mjs", import.meta.url));
const hub = process.env.TRIAGE_HUB_DIR || "/home/delorenj/code/skillex/all-skills/triage";
const proposal = (...names) => ({ verdict: "triaged", summary: "s", acceptance_criteria: ["a", "b", "c", "d", "e"], subtasks: names.map((title) => ({ title, why: title, size: "S" })) });
function world(extra = {}) {
  const dir = mkdtempSync(join(tmpdir(), "triage-intent-"));
  const state = join(dir, "provider.json");
  const initial = { ticket: { id: "parent", project: "board", ref: "T-1", name: "Parent", description_text: "x".repeat(400), state_group: "unstarted", state_name: "Todo", label_names: [], comments: [], sub_issues: [], priority: "low", size: "L" }, byKey: {}, relations: ["T-90>T-91"], calls: [], next: 2, answers: [proposal("API", "UI"), proposal()], episode: 42, ...extra };
  writeFileSync(state, JSON.stringify(initial));
  const px = join(dir, "px");
  writeFileSync(px, `#!/usr/bin/env node
const fs=require('fs'), p=${JSON.stringify(state)}, s=JSON.parse(fs.readFileSync(p)), a=process.argv.slice(2).filter(x=>x!=='--json'); s.calls.push(a); const t=s.ticket, flag=f=>a[a.indexOf(f)+1]; let out={ok:true};
if(a[0]==='show')out={ok:true,ticket:t}; else if(a[0]==='schema')out={ok:true,labels:[]};else if(a[0]==='task'&&a[1]==='list')out={ok:true,issues:[]};
else if(a[1]==='create'){const title=a[2],key=flag('--idempotency-key'),payload=JSON.stringify(a.filter((x,i)=>i!==a.indexOf('--idempotency-key')+1)); if(s.failCreate===title){s.failCreate=null;out={ok:false,error:'create failed'}}else{let c=s.byKey[key];if(c && c.payload!==payload)out={ok:false,error:'fingerprint conflict'};else{if(!c){c={ref:'T-'+s.next++,name:title,payload};s.byKey[key]=c;t.sub_issues.push(c)}if(s.loseCreate===title){s.loseCreate=null;out={ok:false,error:'response lost'}}else out={ok:true,ref:c.ref,adopted:true}}}}
else if(a[0]==='link'){const from=a[2],to=a[3],k=from+'>'+to;if(s.failLink===from){s.failLink=null;if(s.commitOnFail&&!s.relations.includes(k))s.relations.push(k);out={ok:false,error:'readback unavailable'}}else {if(!s.relations.includes(k))s.relations.push(k);out={ok:true,link:{from:{ref:from},to:{ref:to},type:'blocks',verified:!s.unconfirmed,dry_run:false}}}}
else if(a[0]==='comment')t.comments.push({text:flag('-m')});else if(a[0]==='label')t.label_names.push(a[3]);fs.writeFileSync(p,JSON.stringify(s));console.log(JSON.stringify(out));`);
  const hermes = join(dir, "hermes");
  writeFileSync(hermes, `#!/usr/bin/env node
const fs=require('fs'),p=${JSON.stringify(state)},s=JSON.parse(fs.readFileSync(p));s.modelCalls=(s.modelCalls||0)+1;const answer=s.answers.shift();fs.writeFileSync(p,JSON.stringify(s));console.log(JSON.stringify(answer));`);
  const harness = join(dir, "run.mjs");
  writeFileSync(harness, `import {readFileSync} from 'node:fs';import {runTriage} from ${JSON.stringify(new URL(`file://${runner}`).href)};const r=await runTriage({projectPath:${JSON.stringify(dir)},ref:'T-1',profile:'fake-intent',noJev:true,readEpisodeImpl:async()=>{const s=JSON.parse(readFileSync(${JSON.stringify(state)}));return s.episodeError?{ok:false,why:'unreadable'}:{ok:true,startMs:s.episode}}});console.log(JSON.stringify(r));`);
  chmodSync(px, 0o755); chmodSync(hermes, 0o755);
  const read = () => JSON.parse(readFileSync(state));
  const update = (fn) => { const s = read(); fn(s); writeFileSync(state, JSON.stringify(s)); };
  const run = () => { const p = spawnSync(process.execPath, ["--no-warnings", harness], { encoding: "utf8", env: { ...process.env, TRIAGE_PX_BIN: px, TRIAGE_HERMES_BIN: hermes, TRIAGE_STATE_DIR: join(dir, "runtime"), TRIAGE_HUB_DIR: hub } }); assert.equal(p.status, 0, p.stderr); return JSON.parse(p.stdout.trim()); };
  return { dir, read, update, run };
}

test("runTriage replays original missing child after failed create, not an empty new answer", () => {
  const w = world({ failCreate: "UI" });
  assert.equal(w.run().outcome, "failed");
  assert.equal(w.run().outcome, "triaged");
  const s = w.read(); assert.deepEqual(s.ticket.sub_issues.map((c) => c.name), ["API", "UI"]); assert.equal(s.modelCalls, 1);
  assert.deepEqual(s.relations.sort(), ["T-2>T-1", "T-3>T-1", "T-90>T-91"]);
  assert.equal(w.run().outcome, "skipped"); assert.equal(Object.keys(w.read().byKey).length, 2);
});

test("lost create response adopts its keyed child on replay", () => {
  const w = world({ loseCreate: "UI" });
  assert.equal(w.run().outcome, "failed"); assert.equal(w.run().outcome, "triaged");
  const s = w.read(); assert.equal(Object.keys(s.byKey).length, 2); assert.deepEqual(s.ticket.sub_issues.map((c) => c.name), ["API", "UI"]); assert.deepEqual(s.relations.sort(), ["T-2>T-1", "T-3>T-1", "T-90>T-91"]);
});

test("runTriage replays original payload after lost relation response despite renamed model answer", () => {
  const w = world({ failLink: "T-3", commitOnFail: true, answers: [proposal("API", "UI"), proposal("API revised", "UI")] });
  assert.equal(w.run().outcome, "failed"); assert.equal(w.run().outcome, "triaged");
  const s = w.read(); assert.equal(s.modelCalls, 1); assert.deepEqual(s.ticket.sub_issues.map((c) => c.name), ["API", "UI"]); assert.deepEqual(s.relations.sort(), ["T-2>T-1", "T-3>T-1", "T-90>T-91"]);
});

test("runTriage never adopts or links unrelated children even when titles match", () => {
  const w = world(); w.update((s) => s.ticket.sub_issues.push({ ref: "T-50", name: "API" }, { ref: "T-51", name: "Other" }));
  assert.equal(w.run().outcome, "triaged"); const s = w.read(); assert.equal(Object.keys(s.byKey).length, 2); assert.deepEqual(s.relations.sort(), ["T-2>T-1", "T-3>T-1", "T-90>T-91"]);
});

test("runTriage fails closed on unconfirmed links and changed or unreadable episode", () => {
  const w = world({ unconfirmed: true }); assert.equal(w.run().outcome, "failed");
  w.update((s) => { s.unconfirmed = false; s.episode = 43; }); const changed = w.run(); assert.equal(changed.outcome, "failed");
  w.update((s) => { s.episode = 42; s.episodeError = true; }); assert.equal(w.run().outcome, "failed");
  w.update((s) => { s.episodeError = false; }); assert.equal(w.run().outcome, "triaged"); assert.equal(w.read().modelCalls, 1);
});

test("holds prevent replay and completion cleanup retires a stamped same-episode intent", () => {
  const w = world({ failCreate: "UI" }); assert.equal(w.run().outcome, "failed");
  const folder = join(w.dir, "runtime", "pending"), file = join(folder, readdirSync(folder)[0]);
  const saved = readFileSync(file, "utf8");
  w.update((s) => s.ticket.label_names.push("lifecycle:blocked")); assert.equal(w.run().outcome, "skipped");
  w.update((s) => { s.ticket.label_names = []; }); assert.equal(w.run().outcome, "triaged");
  assert.deepEqual(readdirSync(folder), []);
  writeFileSync(file, saved); assert.equal(w.run().outcome, "skipped"); assert.deepEqual(readdirSync(folder), []);
});

test("corrupt pending intent fails closed before model or child effects", () => {
  const w = world({ failCreate: "UI" }); assert.equal(w.run().outcome, "failed");
  const folder = join(w.dir, "runtime", "pending"); const file = join(folder, readdirSync(folder)[0]); writeFileSync(file, "{broken");
  const before = w.read(); const r = w.run(); assert.equal(r.outcome, "failed"); const after = w.read(); assert.equal(after.modelCalls, before.modelCalls); assert.equal(after.calls.filter((x) => x[1] === "create").length, before.calls.filter((x) => x[1] === "create").length);
});
