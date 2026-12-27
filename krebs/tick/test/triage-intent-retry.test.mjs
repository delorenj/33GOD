import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, chmodSync, readdirSync, mkdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import { pilotDir } from "../deps.mjs";
import { applyProposal, validateProposal } from "../triage-runner.mjs";

const runner = fileURLToPath(new URL("../triage-runner.mjs", import.meta.url));
const hub = process.env.TRIAGE_HUB_DIR || "/home/delorenj/code/skillex/all-skills/triage";
const proposal = (...names) => ({ verdict: "triaged", summary: "s", acceptance_criteria: ["a", "b", "c", "d", "e"], subtasks: names.map((title) => ({ title, why: title, size: "S" })) });
function world(extra = {}) {
  const dir = mkdtempSync(join(tmpdir(), "triage-intent-"));
  const state = join(dir, "provider.json");
  const initial = { ticket: { id: "parent", project: "board", ref: "T-1", name: "Parent", description_text: "x".repeat(400), state_group: "unstarted", state_name: "Todo", label_names: [], comments: [], sub_issues: [], priority: "low", own_work: { status: "set", points: 5, point: "p-5" } }, byKey: {}, relations: ["T-90>T-91"], calls: [], next: 2, answers: [proposal("API", "UI"), proposal()], episode: 42, ...extra };
  writeFileSync(state, JSON.stringify(initial));
  const px = join(dir, "px");
  writeFileSync(px, `#!/usr/bin/env node
const fs=require('fs'), p=${JSON.stringify(state)}, s=JSON.parse(fs.readFileSync(p)), a=process.argv.slice(2).filter(x=>x!=='--json'); s.calls.push(a); const t=s.ticket, flag=f=>a[a.indexOf(f)+1]; let out={ok:true};
if(a[0]==='show')out={ok:true,ticket:t}; else if(a[0]==='estimate'){out={ok:false,estimate:{id:t.id,ref:t.ref,if_unset:true},own_work_write:{status:'refused',outcome:'not_attempted',operation_id:flag('--operation-id'),reason:'numeric_scheme_unavailable'}};process.exitCode=1} else if(a[0]==='schema')out={ok:true,labels:[]};else if(a[0]==='task'&&a[1]==='list')out={ok:true,issues:[]};
else if(a[1]==='create'){const title=a[2],key=flag('--idempotency-key'),payload=JSON.stringify(a.filter((x,i)=>i!==a.indexOf('--idempotency-key')+1)); if(s.unverifiedCreate===title){out={ok:true,ref:'T-50',id:'wrong',created:{id:'wrong',ref:'T-50',created:false,adopted:true},was_created:false,adopted:true,idempotencyKey:key,idempotency:{fingerprint_verified:false,outcome:'adopted',reconcile:{confirmed:true,winner:{id:'wrong',ref:'T-50'}}}}}else if(s.failCreate===title){s.failCreate=null;out={ok:false,error:'create failed'}}else{let c=s.byKey[key];const adopted=!!c;if(c && c.payload!==payload)out={ok:false,error:'fingerprint conflict'};else{if(!c){c={ref:'T-'+s.next++,name:title,payload};s.byKey[key]=c;t.sub_issues.push(c)}if(s.loseCreate===title){s.loseCreate=null;out={ok:false,error:'response lost'}}else out={ok:true,id:c.ref,ref:c.ref,created:{id:c.ref,ref:c.ref,created:!adopted,adopted},was_created:!adopted,adopted,idempotencyKey:key,idempotency:{fingerprint_verified:true,outcome:adopted?'adopted':'created',reconcile:{confirmed:true,winner:{id:c.ref,ref:c.ref}}}}}}}
else if(a[0]==='link'){const from=a[2],to=a[3],k=from+'>'+to;if(s.failLink===from){s.failLink=null;if(s.commitOnFail&&!s.relations.includes(k))s.relations.push(k);out={ok:false,error:'readback unavailable'}}else {if(!s.relations.includes(k))s.relations.push(k);out={ok:true,link:{from:{ref:from},to:{ref:to},type:'blocks',verified:!s.unconfirmed,dry_run:false}}}}
else if(a[0]==='comment')t.comments.push({text:flag('-m')});else if(a[0]==='label')t.label_names.push(a[3]);fs.writeFileSync(p,JSON.stringify(s));console.log(JSON.stringify(out));`);
  const hermes = join(dir, "hermes");
  writeFileSync(hermes, `#!/usr/bin/env node
const fs=require('fs'),p=${JSON.stringify(state)},s=JSON.parse(fs.readFileSync(p));s.modelCalls=(s.modelCalls||0)+1;const answer=s.answers.shift();fs.writeFileSync(p,JSON.stringify(s));console.log(JSON.stringify(answer));`);
  const harness = join(dir, "run.mjs");
  writeFileSync(harness, `import {readFileSync} from 'node:fs';import {runTriage} from ${JSON.stringify(new URL(`file://${runner}`).href)};const opts={projectPath:${JSON.stringify(dir)},ref:'T-1',profile:'fake-intent',noJev:true,size:'L'};if(!process.env.REAL_EPISODE)opts.readEpisodeImpl=async()=>{const s=JSON.parse(readFileSync(${JSON.stringify(state)}));return s.episodeError?{ok:false,why:'unreadable'}:{ok:true,startMs:s.episode}};const r=await runTriage(opts);console.log(JSON.stringify(r));`);
  chmodSync(px, 0o755); chmodSync(hermes, 0o755);
  const read = () => JSON.parse(readFileSync(state));
  const update = (fn) => { const s = read(); fn(s); writeFileSync(state, JSON.stringify(s)); };
  const run = (over = {}) => { const p = spawnSync(process.execPath, ["--no-warnings", harness], { encoding: "utf8", env: { ...process.env, TRIAGE_PX_BIN: px, TRIAGE_HERMES_BIN: hermes, TRIAGE_STATE_DIR: join(dir, "runtime"), TRIAGE_HUB_DIR: hub, ...over } }); assert.equal(p.status, 0, p.stderr); return JSON.parse(p.stdout.trim()); };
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

test("legacy v1 child intent is preserved until numeric state is confirmed", () => {
  const w = world({ failCreate: "UI" }); assert.equal(w.run().outcome, "failed");
  const folder=join(w.dir,"runtime","pending"), file=join(folder,readdirSync(folder)[0]);
  const envelope=JSON.parse(readFileSync(file)); delete envelope.data.own_work;
  envelope.digest=createHash("sha256").update(JSON.stringify(envelope.data)).digest("hex");
  writeFileSync(file,JSON.stringify(envelope));
  const original=readFileSync(file,"utf8"), before=w.read();
  w.update(s=>{s.ticket.own_work={status:"unknown",points:null,point:null};});
  assert.equal(w.run().error_code,"estimate_changed_or_unknown");
  assert.equal(readFileSync(file,"utf8"),original);
  assert.equal(w.read().calls.filter(a=>a[1]==="create").length,before.calls.filter(a=>a[1]==="create").length);
  w.update(s=>{s.ticket.own_work={status:"set",points:5,point:"p-5"};});
  assert.equal(w.run().outcome,"triaged");
  const after=w.read(); assert.deepEqual(after.ticket.sub_issues.map(c=>c.name),["API","UI"]); assert.equal(after.modelCalls,1);
  assert.equal(Object.keys(after.byKey).length,2);
});

test("child intent replay refuses a concurrent estimate change", () => {
  const w = world({ failCreate: "UI" });
  assert.equal(w.run().outcome, "failed");
  const before = w.read();
  w.update(s => { s.ticket.own_work = {status:"set",points:8,point:"p-8"}; });
  const result = w.run(), after = w.read();
  assert.equal(result.error_code, "estimate_changed_or_unknown");
  assert.equal(after.modelCalls, before.modelCalls);
  assert.equal(after.calls.filter(a => a[1] === "create" || a[0] === "link").length, before.calls.filter(a => a[1] === "create" || a[0] === "link").length);
  assert.ok(!after.ticket.label_names.includes("lifecycle:triaged"));
});

test("33GOD-223: children file and replay on a t-shirt board, sized or unsized, and a change in between still stops", () => {
  for (const [own, change] of [
    [{ size: "L", own_work: { status: "unknown", points: null, point: "uuid-l", value: "L" } }, (t) => { t.size = "M"; Object.assign(t.own_work, { point: "uuid-m", value: "M" }); }],
    [{ size: null, own_work: { status: "unset", points: null, point: null } }, (t) => { t.own_work = { status: "set", points: 5, point: "p-5" }; }],
  ]) {
    const start = () => { const w = world({ failCreate: "UI" }); w.update((s) => Object.assign(s.ticket, structuredClone(own))); assert.equal(w.run().error_code, "apply_failed"); return w; };
    const w = start(), again = w.run(), s = w.read();
    assert.equal(again.outcome, "triaged", JSON.stringify(again)); assert.equal(s.modelCalls, 1);
    assert.deepEqual(s.ticket.sub_issues.map((c) => c.name), ["API", "UI"]); assert.deepEqual(s.ticket.own_work, own.own_work);
    const moved = start(), before = moved.read().calls.filter((a) => a[1] === "create").length;
    moved.update((x) => change(x.ticket));
    assert.equal(moved.run().error_code, "estimate_changed_or_unknown");
    assert.equal(moved.read().calls.filter((a) => a[1] === "create").length, before);
  }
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

test("unverified Pilot keyed adoption never links or completes", () => {
  const w = world({ unverifiedCreate: "API" });
  w.update((s) => s.ticket.sub_issues.push({ ref: "T-50", name: "different work" }));
  const result = w.run(); const s = w.read();
  assert.equal(result.outcome, "failed");
  assert.ok(!s.relations.includes("T-50>T-1"));
  assert.ok(!s.ticket.label_names.includes("lifecycle:triaged"));
  assert.equal(readdirSync(join(w.dir, "runtime", "pending")).length, 1);
});

test("real Pilot keyed adoption without fingerprint is refused by applier", { skip: !existsSync(join(pilotDir(), "src", "commands", "keyed.js")) }, async () => {
  const { createKeyed, describeOutcome } = await import(pathToFileURL(join(pilotDir(), "src", "commands", "keyed.js")));
  const { externalPair, fingerprint } = await import(pathToFileURL(join(pilotDir(), "src", "idempotency.js")));
  const idem = { ...externalPair("sample", "krebs-triage"), fingerprint: fingerprint({ title: "API" }) };
  const board = { lookupKey: async () => ({ kind: "one", issue: { id: "wrong", sequence_id: 50, name: "Different child", description_html: "<p>token removed</p>" } }), ref: (i) => `T-${i.sequence_id}`, url: (i) => `fake:${i.id}` };
  const found = await createKeyed({ board, idem, lanes: [], post: async () => { throw Error("unexpected create"); } });
  const idempotency = describeOutcome(board, idem, found);
  assert.equal(found.outcome, "adopted"); assert.equal(idempotency.fingerprint_verified, false);
  const policy = { sizes: { L: { ac: [1, 10] } }, children: { L: { state: "todo", min: 2, max: 6, max_size: "M", blocks_parent: true } } };
  const p = validateProposal(proposal("API", "UI"), "L", policy).proposal;
  const calls = [];
  const result = applyProposal({ id: "parent", ref: "T-1", description_text: "x".repeat(400), comments: [], label_names: [] }, p, "L", { policy, pxImpl: (a) => {
    calls.push(a);
    if (a[1] === "create") return { ok: true, ...found.ticket, created: { ...found.ticket, created: false, adopted: true }, was_created: false, adopted: true, idempotencyKey: a[a.indexOf("--idempotency-key") + 1], idempotency };
    return { ok: true };
  } });
  assert.equal(result.outcome, "failed");
  assert.ok(!calls.some((a) => a[0] === "link" || a.includes("lifecycle:triaged")));
});

test("actual episode adapter uses project Pilot binding, not home workspace", { skip: !existsSync(join(pilotDir(), "src", "config.js")) }, () => {
  const w = world(); const pilot = join(w.dir, "fake-pilot"); mkdirSync(join(pilot, "src"), { recursive: true });
  writeFileSync(join(pilot, "package.json"), '{"type":"module"}');
  writeFileSync(join(pilot, "src", "config.js"), `export {loadConfig} from ${JSON.stringify(pathToFileURL(join(pilotDir(), "src", "config.js")).href)};`);
  writeFileSync(join(pilot, "src", "plane.js"), `export class Plane {constructor(cfg){this.cfg=cfg} boardUrl(ws,board){return 'http://fake/'+ws+'/'+board} async get(url){if(!url.includes('/target-workspace/board/')&&!url.includes('/other-workspace/board/'))throw new Error('wrong workspace '+url);return {results:[{verb:'created',field:null,created_at:'2026-01-01T00:00:00Z'}]}}}`);
  writeFileSync(join(w.dir, ".project.json"), JSON.stringify({ ticket_provider: { type: "plane", workspace: "target-workspace", board_id: "board" } }));
  const config = join(w.dir, "pilot-config"); mkdirSync(config);
  writeFileSync(join(config, "config.json"), JSON.stringify({ defaultWorkspace: "home-workspace", defaultBoard: "home-board" }));
  const env = { REAL_EPISODE: "1", KREBS_PILOT_DIR: pilot, PILOT_CONFIG_DIR: config, KREBS_MANIFESTS: "[]", PLANE_WORKSPACE: "", PLANE_BOARD: "" };
  w.update((s) => { s.failCreate = "UI"; });
  const first = w.run(env); assert.equal(first.error_code, "apply_failed", JSON.stringify(first));
  const before = w.read().calls.filter((a) => a[1] === "create").length;
  writeFileSync(join(w.dir, ".project.json"), JSON.stringify({ ticket_provider: { type: "plane", workspace: "target-workspace", board_id: "wrong-board" } }));
  const wrongBoard = w.run(env); assert.equal(wrongBoard.error_code, "intent_episode_unreadable", JSON.stringify(wrongBoard));
  assert.equal(w.read().calls.filter((a) => a[1] === "create").length, before);
  writeFileSync(join(w.dir, ".project.json"), JSON.stringify({ ticket_provider: { type: "plane", workspace: "other-workspace", board_id: "board" } }));
  const wrongWorkspace = w.run(env); assert.equal(wrongWorkspace.error_code, "intent_episode_changed", JSON.stringify(wrongWorkspace));
  assert.equal(w.read().calls.filter((a) => a[1] === "create").length, before);
  writeFileSync(join(w.dir, ".project.json"), JSON.stringify({ ticket_provider: { type: "plane", workspace: "target-workspace", board_id: "board" } }));
  const retry = w.run(env); assert.equal(retry.outcome, "triaged", JSON.stringify(retry));
});

test("real Pilot create and adopt JSON satisfies applier retry", { skip: !existsSync(join(pilotDir(), "test", "fakes", "plane-server.js")) }, async () => {
  const { startFakePlane } = await import(pathToFileURL(join(pilotDir(), "test", "fakes", "plane-server.js")));
  const { create } = await import(pathToFileURL(join(pilotDir(), "src", "commands", "task.js")));
  const { setJson } = await import(pathToFileURL(join(pilotDir(), "src", "output.js")));
  const server = await startFakePlane();
  try {
    const parent = server.seed({ name: "Parent" });
    const cfg = { provider: "plane", base: server.base, workspace: server.workspace, board: server.board, identifier: "PX", keyRef: server.key, execution: null };
    const ticket = { id: parent.id, ref: `PX-${parent.sequence_id}`, description_text: "x".repeat(400), comments: [], label_names: [] };
    const policy = { sizes: { L: { ac: [1, 10] } }, children: { L: { state: "todo", min: 2, max: 6, max_size: "M", blocks_parent: true } } };
    const p = validateProposal(proposal("API", "UI"), "L", policy).proposal;
    const args = [];
    applyProposal(ticket, p, "L", { policy, pxImpl: (a) => { if (a[1] === "create") args.push(a); return { ok: false }; } });
    const invoke = async (a) => {
      const logs = [], original = console.log; setJson(true); console.log = (s) => logs.push(s);
      try { await create(cfg, "todo", a[2], { description: a[a.indexOf("-d") + 1], parent: ticket.ref, "idempotency-key": a[a.indexOf("--idempotency-key") + 1], "idempotency-source": "krebs-triage" }); }
      finally { console.log = original; setJson(false); }
      return JSON.parse(logs.join("\n"));
    };
    server.barrier(2);
    const raceLogs = [], original = console.log; setJson(true); console.log = (s) => raceLogs.push(s);
    try {
      const a = args[0];
      const flags = { description: a[a.indexOf("-d") + 1], parent: ticket.ref, "idempotency-key": a[a.indexOf("--idempotency-key") + 1], "idempotency-source": "krebs-triage" };
      await Promise.all([create(cfg, "todo", a[2], flags), create(cfg, "todo", a[2], flags)]);
    } finally { console.log = original; setJson(false); }
    const race = raceLogs.map((line) => JSON.parse(line));
    const won = race.find((r) => r.idempotency.outcome === "created");
    const lost = race.find((r) => r.idempotency.outcome === "lost_race");
    assert.ok(won && lost); assert.equal(won.id, lost.id);
    server.faults.ack("drop");
    const recovered = await invoke(args[1]);
    assert.equal(recovered.idempotency.outcome, "recovered");
    const created = [lost, recovered];
    const adopted = []; for (const a of args) adopted.push(await invoke(a));
    assert.ok(won.was_created && typeof won.created === "object" && won.idempotency.fingerprint_verified);
    assert.ok(created.every((r) => !r.was_created && r.adopted && r.idempotency.fingerprint_verified));
    assert.ok(adopted.every((r) => !r.was_created && r.adopted && r.idempotency.fingerprint_verified));
    const relations = new Set(); let fail = true;
    const apply = (outputs) => { let i = 0; return applyProposal(ticket, p, "L", { policy, pxImpl: (a) => {
      if (a[1] === "create") return outputs[i++];
      if (a[0] === "link") { const key = `${a[2]}>${a[3]}`; relations.add(key); if (fail && i === 2) return { ok: false, error: "lost readback" }; return { ok: true, link: { from: { ref: a[2] }, to: { ref: a[3] }, type: "blocks", verified: true, dry_run: false } }; }
      return { ok: true };
    } }); };
    assert.equal(apply([won, recovered]).outcome, "failed"); assert.equal(relations.size, 2);
    fail = false; assert.equal(apply(created).outcome, "triaged"); assert.equal(apply(adopted).outcome, "triaged"); assert.equal(relations.size, 2);
  } finally { await server.close(); }
});

test("corrupt pending intent fails closed before model or child effects", () => {
  const w = world({ failCreate: "UI" }); assert.equal(w.run().outcome, "failed");
  const folder = join(w.dir, "runtime", "pending"); const file = join(folder, readdirSync(folder)[0]); writeFileSync(file, "{broken");
  const before = w.read(); const r = w.run(); assert.equal(r.outcome, "failed"); const after = w.read(); assert.equal(after.modelCalls, before.modelCalls); assert.equal(after.calls.filter((x) => x[1] === "create").length, before.calls.filter((x) => x[1] === "create").length);
});
