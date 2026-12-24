import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {spawnSync, fork} from 'node:child_process';
import {once} from 'node:events';
import {makeAuthority, WS, T, AGENT, agentEvidence, withDb} from './helpers.mjs';
import {bind,binding,observeTurn} from '../../binding/index.mjs';
import {intake} from '../../binding/intake.mjs';
import {submit} from '../../binding/submit.mjs';

function fixture(){const a=makeAuthority(); a.create('a'); a.create('b'); return a;}
function req(a,extra={}){return {principal:AGENT,operation_id:randomUUID(),incarnation:a.incarnation,workspace_key:WS,binding_key:'hermes:s:123:456',source:'match',ticket_key:T('a'),predecessor_rev:null,from_turn:1,to_turn:null,evidence:agentEvidence({certified:true}),...extra};}

test('SQLite V14 V15 V16 V17 V18 V34: replay, CAS, turn order and retained history',()=>{
 const a=fixture(), r=req(a), opts=a.opts;
 assert.equal(bind(r,opts).outcome,'committed'); assert.deepEqual(bind(r,opts),bind(r,opts));
 const e=req(a,{source:'explicit',ticket_key:T('b'),predecessor_rev:1}); assert.equal(bind(e,opts).binding_rev,2);
 assert.equal(observeTurn(req(a,{turn_seq:1}),opts).outcome,'ok');
 assert.equal(binding({binding_key:r.binding_key,turn:1},opts).ticket_key,T('b'));
 for(let n=2;n<=4;n++) assert.equal(observeTurn(req(a,{turn_seq:n}),opts).outcome,'ok');
 const c=req(a,{source:'correction',ticket_key:T('a'),predecessor_rev:2,from_turn:5}); assert.equal(bind(c,opts).binding_rev,3);
 assert.equal(bind({...c,operation_id:randomUUID()},opts).reason,'stale_predecessor');
 assert.equal(binding({binding_key:r.binding_key,turn:4},opts).ticket_key,T('b'));
 assert.equal(observeTurn(req(a,{turn_seq:5}),opts).outcome,'ok'); assert.equal(observeTurn(req(a,{turn_seq:6}),opts).outcome,'ok');
 assert.equal(binding({binding_key:r.binding_key,turn:6},opts).ticket_key,T('a'));
 assert.equal(binding({binding_key:r.binding_key,turn:6,as_of_binding_rev:2},opts).ticket_key,T('b'));
 const child='claude:child:987:654';
 assert.equal(bind(req(a,{binding_key:child,source:'explicit',ticket_key:T('b'),from_turn:3,evidence:agentEvidence({certified:true,independent_child:true})}),opts).outcome,'committed');
 assert.equal(bind(req(a,{binding_key:child,source:'inherited',predecessor_rev:1,parent_binding_key:r.binding_key,to_turn:4,evidence:agentEvidence({certified:true,verified_parent_edge:true,parent_turn:5,parent_binding_rev:3,child_from_turn:1,child_to_turn:4})}),opts).outcome,'committed');
 for(let n=1;n<=3;n++) assert.equal(observeTurn(req(a,{binding_key:child,turn_seq:n}),opts).outcome,'ok');
 assert.equal(binding({binding_key:child,turn:2},opts).ticket_key,T('a')); assert.equal(binding({binding_key:child,turn:3},opts).ticket_key,T('b'));
 const late='codex:late:55:66'; bind(req(a,{binding_key:late}),opts);
 bind(req(a,{binding_key:late,source:'late_repair',predecessor_rev:1,ticket_key:T('b'),to_turn:2,evidence:agentEvidence({certified:true,first_turn:true})}),opts);
 for(let n=1;n<=2;n++) assert.equal(observeTurn(req(a,{binding_key:late,turn_seq:n}),opts).outcome,'ok');
 assert.equal(binding({binding_key:late,turn:1},opts).ticket_key,T('b')); assert.equal(binding({binding_key:late,turn:2},opts).ticket_key,T('a'));
 assert.equal(withDb(a.dbPath,db=>db.prepare("SELECT COUNT(*) n FROM outbox WHERE type='bloodbank.ticket.binding.recorded'").get().n),7);
});

test('uncertified stored but unreadable; unsupported order creates no binding',()=>{
 const a=fixture(), k='pi:session:uncertified';
 assert.equal(bind(req(a,{binding_key:k,evidence:agentEvidence()}),a.opts).outcome,'committed');
 assert.equal(binding({binding_key:k,turn:1},a.opts).status,'unknown');
 assert.equal(observeTurn(req(a,{turn_seq:2}),a.opts).reason,'turn_gap_or_reordering');
 const b=req(a,{source:'correction',from_turn:2}); assert.equal(bind(b,a.opts).outcome,'unknown');
});

test('real CLI bind and binding with isolated store',()=>{
 const a=fixture(); const r=req(a); const env={...process.env,KREBS_AUTHORITY_PUBLISH:'0',KREBS_AUTHORITY_MACHINE_ID_FILE:`${a.dir}/machine`,KREBS_AUTHORITY_REGISTRY:`${a.dir}/registry`};
 // Real CLI reads the registry and machine pin; no live config or services.
 const fs=awaitImport(); fs.writeFileSync(env.KREBS_AUTHORITY_MACHINE_ID_FILE,'host-big-chungus');fs.writeFileSync(env.KREBS_AUTHORITY_REGISTRY,'agents:\n  grolf:\n');
 const run=(verb,body)=>spawnSync(process.execPath,['--no-warnings','bin/krebs.mjs','authority',verb,'--db',a.dbPath,'--json'],{cwd:new URL('../../',import.meta.url),env,input:JSON.stringify(body),encoding:'utf8'});
 const wr=run('bind',r); assert.equal(wr.status,0,wr.stdout+wr.stderr);assert.equal(JSON.parse(wr.stdout).outcome,'committed');
 assert.equal(run('observe-turn',{...r,operation_id:randomUUID(),turn_seq:1}).status,0);
 const rd=run('binding',{binding_key:r.binding_key,turn:1}); assert.equal(rd.status,0);assert.equal(JSON.parse(rd.stdout).ticket_key,T('a'));
});
import * as fs from 'node:fs';
function awaitImport(){return fs;}

test('real CLI unsupported submit warns without binding transition',()=>{
 const a=fixture(), r=req(a); const env={...process.env,KREBS_AUTHORITY_PUBLISH:'0',KREBS_AUTHORITY_MACHINE_ID_FILE:`${a.dir}/machine`,KREBS_AUTHORITY_REGISTRY:`${a.dir}/registry`};
 fs.writeFileSync(env.KREBS_AUTHORITY_MACHINE_ID_FILE,'host-big-chungus'); fs.writeFileSync(env.KREBS_AUTHORITY_REGISTRY,'agents:\n  grolf:\n');
 const run=body=>spawnSync(process.execPath,['--no-warnings','bin/krebs.mjs','authority','submit','--db',a.dbPath,'--json'],{cwd:new URL('../../',import.meta.url),env,input:JSON.stringify(body),encoding:'utf8'});
 const before=withDb(a.dbPath,db=>db.prepare('SELECT count(*) n FROM binding').get().n);
 for(const body of [{...r,binding_key:'unsupported:x',prompt_id:'p',turn_seq:1},{...r,prompt_id:'gap',turn_seq:2}]) {const p=run(body);assert.equal(p.status,0,p.stdout+p.stderr);assert.equal(JSON.parse(p.stdout).outcome,'open');assert.match(p.stderr,/warning:/);}
 assert.equal(withDb(a.dbPath,db=>db.prepare('SELECT count(*) n FROM binding').get().n),before);
});

test('real CLI submit replays the retained initial request across processes',()=>{
 const a=fixture(); const r=req(a); const env={...process.env,KREBS_AUTHORITY_PUBLISH:'0',KREBS_AUTHORITY_MACHINE_ID_FILE:`${a.dir}/machine`,KREBS_AUTHORITY_REGISTRY:`${a.dir}/registry`};
 fs.writeFileSync(env.KREBS_AUTHORITY_MACHINE_ID_FILE,'host-big-chungus'); fs.writeFileSync(env.KREBS_AUTHORITY_REGISTRY,'agents:\n  grolf:\n');
 const run=body=>spawnSync(process.execPath,['--no-warnings','bin/krebs.mjs','authority','submit','--db',a.dbPath,'--json'],{cwd:new URL('../../',import.meta.url),env,input:JSON.stringify(body),encoding:'utf8'});
 const s={...r,prompt_id:'cli-p1',turn_seq:1,candidates:{match:{ticket_key:T('a'),evidence:agentEvidence({certified:true})}}};
 const first=run(s), replay=run(s); assert.equal(first.status,0,first.stdout+first.stderr); assert.equal(replay.status,0,replay.stdout+replay.stderr); assert.deepEqual(JSON.parse(first.stdout),JSON.parse(replay.stdout));
 const changed=run({...s,candidates:{match:{ticket_key:T('b'),evidence:agentEvidence({certified:true})}}}); assert.equal(changed.status,3,changed.stdout+changed.stderr);
});

test('CLI late repair and verified pre-existing child requests survive process boundaries',()=>{
 const a=fixture(), r=req(a), child='codex:cli-child:55:66'; const env={...process.env,KREBS_AUTHORITY_PUBLISH:'0',KREBS_AUTHORITY_MACHINE_ID_FILE:`${a.dir}/machine`,KREBS_AUTHORITY_REGISTRY:`${a.dir}/registry`};
 fs.writeFileSync(env.KREBS_AUTHORITY_MACHINE_ID_FILE,'host-big-chungus'); fs.writeFileSync(env.KREBS_AUTHORITY_REGISTRY,'agents:\n  grolf:\n');
 const run=(verb,body)=>{const p=spawnSync(process.execPath,['--no-warnings','bin/krebs.mjs','authority',verb,'--db',a.dbPath,'--json'],{cwd:new URL('../../',import.meta.url),env,input:JSON.stringify(body),encoding:'utf8'}); assert.equal(p.status,0,p.stdout+p.stderr); return JSON.parse(p.stdout);};
 const initial={...r,prompt_id:'cli-first',turn_seq:1,evidence:agentEvidence({certified:true,ref:'cli-prompt'}),candidates:{match:{ticket_key:T('a'),evidence:agentEvidence({certified:true})}}};
 assert.equal(run('submit',initial).outcome,'committed');
 const edge={edge_id:'cli-edge',binding_key:child,from_turn:1,to_turn:3,parent_turn:1,parent_binding_rev:1,evidence:agentEvidence({certified:true,verified_parent_edge:true}),requests:[{request_id:'existing',turn_seq:1}]};
 const next={...initial,prompt_id:'cli-next',turn_seq:2,evidence:agentEvidence({certified:true}),children:[edge]};
 assert.equal(run('submit',next).children[0].requests[0].request_id,'existing');
 const late={...initial,kind:'late_first_turn',late_evidence_id:'cli-late',candidates:{explicit:{ticket_key:T('b'),evidence:agentEvidence({certified:true,ref:'cli-late'})}}};
 assert.equal(run('submit',late).result.binding_rev,2); assert.equal(run('submit',late).result.binding_rev,2);
 assert.equal(run('binding',{binding_key:r.binding_key,turn:1}).ticket_key,T('b')); assert.equal(run('binding',{binding_key:r.binding_key,turn:2}).ticket_key,T('a')); assert.equal(run('binding',{binding_key:r.binding_key,turn:1,as_of_binding_rev:1}).ticket_key,T('a'));
 assert.equal(run('observe-turn',{...r,binding_key:child,turn_seq:1}).outcome,'ok'); assert.equal(run('binding',{binding_key:child,turn:1}).ticket_key,T('a'));
});

test('review regressions: provenance, turn conflict, backdating, future and prompt submission',()=>{
 const a=fixture(), r=req(a), opts=a.opts;
 const s={...r,prompt_id:'p1',turn_seq:1,candidates:{match:{ticket_key:T('a'),evidence:agentEvidence({certified:true})}}};
 assert.equal(submit(s,opts).outcome,'committed');
 assert.equal(submit(s,opts).outcome,'committed', 'identical prompt replay must not conflict');
 assert.equal(submit({...s,candidates:{match:{ticket_key:T('b'),evidence:agentEvidence({certified:true})}}},opts).reason,'submission_payload_changed');
 assert.equal(observeTurn({...r,turn_seq:1,evidence:agentEvidence({certified:true,ref:'other'})},opts).reason,'turn_fact_conflict');
 assert.equal(binding({binding_key:r.binding_key,turn:2},opts).status,'pending');
 assert.equal(submit({...s,prompt_id:'p2',turn_seq:2,evidence:agentEvidence({certified:true}),candidates:{explicit:{ticket_key:T('b'),evidence:agentEvidence({certified:true})}}},opts).action,'unchanged');
 assert.equal(bind(req(a,{source:'explicit',ticket_key:T('b'),predecessor_rev:1,from_turn:2}),opts).reason,'invalid_initial_interval');
 assert.equal(bind(req(a,{binding_key:'hermes:dispatch:1:2',source:'dispatch',evidence:agentEvidence({certified:true,verified:false,held:false})}),opts).reason,'dispatch_or_claim_unverified');
 assert.equal(bind(req(a,{binding_key:'hermes:child:1:2',source:'inherited',parent_binding_key:'missing',evidence:agentEvidence({certified:true,verified_parent_edge:true})}),opts).reason,'parent_edge_unverified');
 assert.equal(submit({...s,binding_key:'unsupported:x'},opts).outcome,'open');
});

test('submit late evidence preserves prompt fact, subsequent turns and pinned revision',()=>{
 const a=fixture(), opts=a.opts, r=req(a), prompt=agentEvidence({certified:true,ref:'prompt-1'});
 const initial={...r,prompt_id:'p1',turn_seq:1,evidence:prompt,candidates:{match:{ticket_key:T('a'),evidence:agentEvidence({certified:true})}}};
 assert.equal(submit(initial,opts).result.binding_rev,1);
 for(let n=2;n<=6;n++) assert.equal(submit({...initial,prompt_id:`p${n}`,turn_seq:n,evidence:agentEvidence({certified:true}),candidates:{}},opts).action,'unchanged');
 const late={...initial,kind:'late_first_turn',late_evidence_id:'late-evidence-1',candidates:{explicit:{ticket_key:T('b'),evidence:agentEvidence({certified:true,ref:'late-evidence-1'})}}};
 const result=submit(late,opts); assert.equal(result.result.binding_rev,2); assert.deepEqual(submit(late,opts),result);
 assert.equal(submit({...late,prompt_id:'another-prompt'},opts).reason,'prompt_identity_conflict');
 assert.equal(submit({...late,candidates:{explicit:{...late.candidates.explicit,ticket_key:T('a')}}},opts).reason,'submission_payload_changed');
 assert.equal(binding({binding_key:r.binding_key,turn:1},opts).ticket_key,T('b'));
 assert.equal(binding({binding_key:r.binding_key,turn:1,as_of_binding_rev:1},opts).ticket_key,T('a'));
 assert.equal(binding({binding_key:r.binding_key,turn:6},opts).ticket_key,T('a'));
 assert.equal(submit({...late,late_evidence_id:'prompt-1'},opts).outcome,'open');
});

test('verified child interval and pre-existing requests preserve independent child and lifecycle state',()=>{
 const a=fixture(), opts=a.opts, r=req(a), child='claude:child-submit:987:654';
 const initial={...r,prompt_id:'p1',turn_seq:1,evidence:agentEvidence({certified:true}),candidates:{match:{ticket_key:T('a'),evidence:agentEvidence({certified:true})}}};
 assert.equal(submit(initial,opts).outcome,'committed');
 assert.equal(bind(req(a,{binding_key:child,source:'explicit',ticket_key:T('b'),from_turn:3,evidence:agentEvidence({certified:true,independent_child:true})}),opts).outcome,'committed');
 const edge={edge_id:'edge-1',binding_key:child,from_turn:1,to_turn:4,parent_turn:1,parent_binding_rev:1,evidence:agentEvidence({certified:true,verified_parent_edge:true}),requests:[{request_id:'old-child-request',turn_seq:2}]};
 const follow={...initial,prompt_id:'p2',turn_seq:2,evidence:agentEvidence({certified:true}),candidates:{explicit:{ticket_key:T('b'),evidence:agentEvidence({certified:true})}},children:[edge]};
 const out=submit(follow,opts); assert.equal(out.action,'unchanged'); assert.equal(out.children[0].outcome,'committed'); assert.deepEqual(out.children[0].requests,edge.requests);
 assert.deepEqual(submit(follow,opts),out);
 for(let n=1;n<=4;n++) assert.equal(observeTurn(req(a,{binding_key:child,turn_seq:n}),opts).outcome,'ok');
 assert.equal(binding({binding_key:child,turn:2},opts).ticket_key,T('a')); assert.equal(binding({binding_key:child,turn:3},opts).ticket_key,T('b'));
 assert.equal(binding({binding_key:child,turn:4},opts).ticket_key,T('b'));
 for(const kind of ['resume','compaction','closed']) assert.equal(submit({...initial,kind},opts).binding.ticket_key,T('a'));
 const other={...initial,binding_key:'hermes:other-session:999:123',prompt_id:'other',cwd:'/same/path',candidates:{explicit:{ticket_key:T('b'),evidence:agentEvidence({certified:true})}}};
 assert.equal(submit(other,opts).outcome,'committed'); assert.equal(binding({binding_key:other.binding_key,turn:1},opts).ticket_key,T('b')); assert.equal(binding({binding_key:r.binding_key,turn:1},opts).ticket_key,T('a'));
 const unverified=submit({...follow,prompt_id:'p3',turn_seq:3,evidence:agentEvidence({certified:true}),children:[{...edge,edge_id:'bad',evidence:{...edge.evidence,verified_parent_edge:false}}]},opts);
 assert.equal(unverified.children[0].reason,'uncertified_child_edge');
});

test('intake serializes in-flight provider and recovers stale revision',async()=>{
 const a=fixture(); let enter,release, creates=0,recovers=0;
 const entered=new Promise(r=>enter=r), gate=new Promise(r=>release=r);
 const issue={outcome:'confirmed',ticket_key:T('stale-created')};
 const adapter={async createOrGet(){creates++; enter(); await gate; return issue;},async recoverCreate(){recovers++; return issue;},async readActivity(){return [{verb:'created',actor:AGENT.plane_member_uuid,id:'act',created_at:'2026-12-23T00:00:00Z'}];},async applyParent(){return {outcome:'confirmed'}},async recoverParent(){return {outcome:'confirmed'}}};
 const r={operation_id:randomUUID(),principal:AGENT,workspace_key:WS,incarnation:a.incarnation,project_uuid:'p',title:'new',expected_revision:0,evidence:agentEvidence()};
 const first=intake(r,adapter,a.opts); await entered; assert.equal((await intake(r,adapter,a.opts)).reason,'intake_in_flight'); release();
 assert.equal((await first).outcome,'committed'); assert.equal((await intake(r,adapter,a.opts)).outcome,'committed'); assert.equal(creates,1); assert.equal(recovers,0);
});

for(const phase of ['create','parent']) test(`intake ${phase} lost response: live contention and dead-owner recovery use one provider effect`,{timeout:15000},async t=>{
 const a=fixture(), providerPath=`${a.dir}/provider.sqlite`, r={operation_id:randomUUID(),principal:AGENT,workspace_key:WS,incarnation:a.incarnation,project_uuid:'p',title:'process',expected_revision:0,parent_key:T('a'),evidence:agentEvidence()};
 const start=pause=>{const p=fork(new URL('./binding-intake-child.mjs',import.meta.url),[JSON.stringify({req:r,opts:a.opts,providerPath,pause})],{execArgv:['--no-warnings'],stdio:['ignore','ignore','pipe','ipc']}); t.after(()=>{if(p.exitCode===null && p.signalCode===null)p.kill('SIGKILL');});return p;};
 const first=start(phase); assert.equal((await once(first,'message'))[0].phase,phase);
 const attemptsBefore=phase==='parent'?withDb(a.dbPath,db=>db.prepare('SELECT operation_id,request FROM binding_intake_attempt ORDER BY operation_id').all()):[];
 const contender=start(null); assert.equal((await once(contender,'message'))[0].result.reason,'intake_in_flight'); await once(contender,'exit');
 const exited=once(first,'exit'); first.kill('SIGKILL'); await exited;
 // Advance the lineage head after the authority attempt was prepared or committed.
 a.rev=withDb(a.dbPath,db=>db.prepare('SELECT revision FROM workspace_head WHERE workspace_key=?').get(WS).revision); a.create(`advance-${phase}`);
 const recovery=start(null), result=(await once(recovery,'message'))[0]; assert.equal(result.result?.outcome,'committed',JSON.stringify(result)); await once(recovery,'exit');
 const replay=start(null), replayed=(await once(replay,'message'))[0]; assert.deepEqual(replayed.result,result.result); await once(replay,'exit');
 if(phase==='parent') assert.deepEqual(withDb(a.dbPath,db=>db.prepare('SELECT operation_id,request FROM binding_intake_attempt ORDER BY operation_id').all()),attemptsBefore);
 const effects=withDb(providerPath,db=>db.prepare('SELECT kind, count(*) n FROM effects GROUP BY kind').all());
 const counts=Object.fromEntries(effects.map(x=>[x.kind,x.n])); assert.equal(counts.create,1); assert.equal(counts.applyParent,1);
 assert.equal(counts.recoverCreate??0,phase==='create'?1:0); assert.equal(counts.recoverParent??0,phase==='parent'?1:0);
 assert.equal(withDb(a.dbPath,db=>db.prepare('SELECT phase FROM binding_intake WHERE operation_id=?').get(r.operation_id).phase),'complete');
});

test('superseded intake worker cannot overwrite a recovered terminal result', {timeout:15000},async t=>{
 const a=fixture(),providerPath=`${a.dir}/provider.sqlite`,r={operation_id:randomUUID(),principal:AGENT,workspace_key:WS,incarnation:a.incarnation,project_uuid:'p',title:'fenced',expected_revision:a.rev,evidence:agentEvidence()};
 const start=pause=>{const p=fork(new URL('./binding-intake-child.mjs',import.meta.url),[JSON.stringify({req:r,opts:a.opts,providerPath,pause})],{execArgv:['--no-warnings'],stdio:['ignore','ignore','pipe','ipc']});t.after(()=>{if(p.exitCode===null&&p.signalCode===null)p.kill('SIGKILL');});return p;};
 const first=start('create'); assert.equal((await once(first,'message'))[0].phase,'create');
 // Simulate a superseded claim without killing the old worker, then resume it after recovery.
 withDb(a.dbPath,db=>db.prepare('UPDATE binding_intake_claim SET pid=?,start=? WHERE operation_id=?').run(2147483647,'gone',r.operation_id));
 const recovery=start(null), recovered=(await once(recovery,'message'))[0];assert.equal(recovered.result?.outcome,'committed',JSON.stringify(recovered));await once(recovery,'exit');
 const waiting=once(first,'message'); first.send('continue'); const old=(await waiting)[0];assert.equal(old.result?.outcome,'unknown');await once(first,'exit');
 const row=withDb(a.dbPath,db=>db.prepare('SELECT phase,result FROM binding_intake WHERE operation_id=?').get(r.operation_id));assert.equal(row.phase,'complete');assert.deepEqual(JSON.parse(row.result),recovered.result);
 assert.equal(withDb(providerPath,db=>db.prepare("SELECT count(*) n FROM effects WHERE kind='create'").get().n),1);
});

test('intake journals before create, uncertain recovery uses the same keyed operation',async()=>{
 const a=fixture(); let creates=0, recovers=0; const issue={outcome:'confirmed',ticket_key:T('created')};
 const adapter={async createOrGet(x){creates++;assert.equal(x.parent_key,null);assert.equal(withDb(a.dbPath,db=>db.prepare('SELECT count(*) n FROM binding_intake').get().n),1);throw Error('lost');},async recoverCreate(){recovers++;return issue;},async readActivity(){return [{verb:'created',actor:AGENT.plane_member_uuid,id:'a',created_at:'2026-12-23T00:00:00Z'}];},async applyParent(){throw Error('must not parent root');},async recoverParent(){throw Error('must not parent root');}};
 const r={operation_id:randomUUID(),principal:AGENT,workspace_key:WS,incarnation:a.incarnation,project_uuid:'p',title:'new',expected_revision:a.rev,evidence:agentEvidence()};
 assert.equal((await intake(r,adapter,a.opts)).outcome,'unknown'); assert.equal((await intake(r,adapter,a.opts)).outcome,'committed'); assert.equal((await intake(r,adapter,a.opts)).outcome,'committed'); assert.equal(creates,1);assert.equal(recovers,1);
});
