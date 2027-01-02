import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import * as fs from 'node:fs';
import {spawnSync, fork} from 'node:child_process';
import {once} from 'node:events';
import {makeAuthority, observe, WS, T, AGENT, agentEvidence, withDb} from './helpers.mjs';
import {bind,binding} from '../../binding/index.mjs';
import {intake} from '../../binding/intake.mjs';

function fixture(){const a=makeAuthority(); a.create('a'); a.create('b'); return a;}
function req(a,extra={}){return {principal:AGENT,operation_id:randomUUID(),incarnation:a.incarnation,workspace_key:WS,binding_key:'hermes:s:123:456',source:'match',ticket_key:T('a'),predecessor_rev:null,from_turn:1,to_turn:null,evidence:agentEvidence({certified:true}),...extra};}

test('SQLite V14 V15 V16 V17 V18 V34: replay, CAS, turn order and retained history',()=>{
 const a=fixture(), r=req(a), opts=a.opts;
 assert.equal(bind(r,opts).outcome,'committed'); assert.deepEqual(bind(r,opts),bind(r,opts));
 const e=req(a,{source:'explicit',ticket_key:T('b'),predecessor_rev:1}); assert.equal(bind(e,opts).binding_rev,2);
 observe(a,r.binding_key,1);
 assert.equal(binding({binding_key:r.binding_key,turn:1},opts).ticket_key,T('b'));
 observe(a,r.binding_key,2,3,4);
 const c=req(a,{source:'correction',ticket_key:T('a'),predecessor_rev:2,from_turn:5}); assert.equal(bind(c,opts).binding_rev,3);
 assert.equal(bind({...c,operation_id:randomUUID()},opts).reason,'stale_predecessor');
 assert.equal(binding({binding_key:r.binding_key,turn:4},opts).ticket_key,T('b'));
 observe(a,r.binding_key,5,6);
 assert.equal(binding({binding_key:r.binding_key,turn:6},opts).ticket_key,T('a'));
 assert.equal(binding({binding_key:r.binding_key,turn:6,as_of_binding_rev:2},opts).ticket_key,T('b'));
 const child='claude:child:987:654';
 assert.equal(bind(req(a,{binding_key:child,source:'explicit',ticket_key:T('b'),from_turn:3,evidence:agentEvidence({certified:true,independent_child:true})}),opts).outcome,'committed');
 assert.equal(bind(req(a,{binding_key:child,source:'inherited',predecessor_rev:1,parent_binding_key:r.binding_key,to_turn:4,evidence:agentEvidence({certified:true,verified_parent_edge:true,parent_turn:5,parent_binding_rev:3,child_from_turn:1,child_to_turn:4})}),opts).outcome,'committed');
 observe(a,child,1,2,3);
 assert.equal(binding({binding_key:child,turn:2},opts).ticket_key,T('a')); assert.equal(binding({binding_key:child,turn:3},opts).ticket_key,T('b'));
 const late='codex:late:55:66'; bind(req(a,{binding_key:late}),opts);
 bind(req(a,{binding_key:late,source:'late_repair',predecessor_rev:1,ticket_key:T('b'),to_turn:2,evidence:agentEvidence({certified:true,first_turn:true})}),opts);
 observe(a,late,1,2);
 assert.equal(binding({binding_key:late,turn:1},opts).ticket_key,T('b')); assert.equal(binding({binding_key:late,turn:2},opts).ticket_key,T('a'));
 assert.equal(withDb(a.dbPath,db=>db.prepare("SELECT COUNT(*) n FROM outbox WHERE type='bloodbank.ticket.binding.recorded'").get().n),7);
});

test('uncertified stored but unreadable; unsupported order creates no binding',()=>{
 const a=fixture(), k='pi:session:uncertified';
 assert.equal(bind(req(a,{binding_key:k,evidence:agentEvidence()}),a.opts).outcome,'committed');
 assert.equal(binding({binding_key:k,turn:1},a.opts).status,'unknown');
 const b=req(a,{source:'correction',from_turn:2}); assert.equal(bind(b,a.opts).outcome,'unknown');
});

test('real CLI bind and binding with isolated store',()=>{
 const a=fixture(); const r=req(a); const env={...process.env,KREBS_AUTHORITY_PUBLISH:'0',KREBS_AUTHORITY_MACHINE_ID_FILE:`${a.dir}/machine`,KREBS_AUTHORITY_REGISTRY:`${a.dir}/registry`};
 // Real CLI reads the registry and machine pin; no live config or services.
 fs.writeFileSync(env.KREBS_AUTHORITY_MACHINE_ID_FILE,'host-big-chungus');fs.writeFileSync(env.KREBS_AUTHORITY_REGISTRY,'agents:\n  grolf:\n');
 const run=(verb,body)=>spawnSync(process.execPath,['--no-warnings','bin/krebs.mjs','authority',verb,'--db',a.dbPath,'--json'],{cwd:new URL('../../',import.meta.url),env,input:JSON.stringify(body),encoding:'utf8'});
 const wr=run('bind',r); assert.equal(wr.status,0,wr.stdout+wr.stderr);assert.equal(JSON.parse(wr.stdout).outcome,'committed');
 observe(a,r.binding_key,1);
 const rd=run('binding',{binding_key:r.binding_key,turn:1}); assert.equal(rd.status,0);assert.equal(JSON.parse(rd.stdout).ticket_key,T('a'));
});
test('a first binding answers a prompt: provenance, backdating, and the turns nobody saw',()=>{
 const a=fixture(), opts=a.opts, r=req(a); observe(a,r.binding_key,1,2,3);
 assert.equal(binding({binding_key:r.binding_key,turn:4},opts).status,'pending');
 assert.equal(bind(req(a,{from_turn:2}),opts).reason,'invalid_initial_interval','turn 2 is not the newest and nobody says whose prompt it answers');
 assert.equal(bind(req(a,{from_turn:2,evidence:agentEvidence({certified:true,turn_event_id:`${r.binding_key}#3`})}),opts).reason,'invalid_initial_interval');
 const slow={from_turn:2,evidence:agentEvidence({certified:true,turn_event_id:`${r.binding_key}#2`})};
 assert.equal(bind(req(a,slow),opts).outcome,'committed');
 assert.equal(binding({binding_key:r.binding_key,turn:1},opts).status,'unbound'); assert.equal(binding({binding_key:r.binding_key,turn:3},opts).ticket_key,T('a'));
 assert.equal(bind(req(a,{source:'explicit',ticket_key:T('b'),predecessor_rev:1,from_turn:1,evidence:agentEvidence({certified:true,turn_event_id:`${r.binding_key}#1`})}),opts).reason,'later_binding_exists');
 assert.equal(bind(req(a,{source:'explicit',ticket_key:T('b'),predecessor_rev:1,from_turn:3}),opts).outcome,'committed','a person beats a match');
 assert.equal(bind(req(a,{source:'explicit',ticket_key:T('a'),predecessor_rev:2,from_turn:3}),opts).reason,'invalid_initial_interval','after that only a correction');
 assert.equal(bind(req(a,{binding_key:'hermes:dispatch:1:2',source:'dispatch',evidence:agentEvidence({certified:true,verified:false,held:false})}),opts).reason,'dispatch_or_claim_unverified');
 assert.equal(bind(req(a,{binding_key:'hermes:child:1:2',source:'inherited',parent_binding_key:'missing',evidence:agentEvidence({certified:true,verified_parent_edge:true})}),opts).reason,'parent_edge_unverified');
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
