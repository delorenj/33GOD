import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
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
 assert.equal(bind(req(a,{binding_key:child,source:'inherited',predecessor_rev:1,parent_binding_key:r.binding_key,evidence:agentEvidence({certified:true,verified_parent_edge:true,parent_turn:5})}),opts).outcome,'committed');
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

test('real CLI submit replays the retained initial request across processes',()=>{
 const a=fixture(); const r=req(a); const env={...process.env,KREBS_AUTHORITY_PUBLISH:'0',KREBS_AUTHORITY_MACHINE_ID_FILE:`${a.dir}/machine`,KREBS_AUTHORITY_REGISTRY:`${a.dir}/registry`};
 fs.writeFileSync(env.KREBS_AUTHORITY_MACHINE_ID_FILE,'host-big-chungus'); fs.writeFileSync(env.KREBS_AUTHORITY_REGISTRY,'agents:\n  grolf:\n');
 const run=body=>spawnSync(process.execPath,['--no-warnings','bin/krebs.mjs','authority','submit','--db',a.dbPath,'--json'],{cwd:new URL('../../',import.meta.url),env,input:JSON.stringify(body),encoding:'utf8'});
 const s={...r,prompt_id:'cli-p1',turn_seq:1,candidates:{match:{ticket_key:T('a'),evidence:agentEvidence({certified:true})}}};
 const first=run(s), replay=run(s); assert.equal(first.status,0,first.stdout+first.stderr); assert.equal(replay.status,0,replay.stdout+replay.stderr); assert.deepEqual(JSON.parse(first.stdout),JSON.parse(replay.stdout));
 const changed=run({...s,candidates:{match:{ticket_key:T('b'),evidence:agentEvidence({certified:true})}}}); assert.equal(changed.status,3,changed.stdout+changed.stderr);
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

test('intake serializes in-flight provider and recovers stale revision',async()=>{
 const a=fixture(); let enter,release, creates=0,recovers=0;
 const entered=new Promise(r=>enter=r), gate=new Promise(r=>release=r);
 const issue={outcome:'confirmed',ticket_key:T('stale-created')};
 const adapter={async createOrGet(){creates++; enter(); await gate; return issue;},async recoverCreate(){recovers++; return issue;},async readActivity(){return [{verb:'created',actor:AGENT.plane_member_uuid,id:'act',created_at:'2026-12-23T00:00:00Z'}];},async applyParent(){return {outcome:'confirmed'}},async recoverParent(){return {outcome:'confirmed'}}};
 const r={operation_id:randomUUID(),principal:AGENT,workspace_key:WS,incarnation:a.incarnation,project_uuid:'p',title:'new',expected_revision:0,evidence:agentEvidence()};
 const first=intake(r,adapter,a.opts); await entered; assert.equal((await intake(r,adapter,a.opts)).reason,'intake_in_flight'); release();
 assert.equal((await first).outcome,'committed'); assert.equal((await intake(r,adapter,a.opts)).outcome,'committed'); assert.equal(creates,1); assert.equal(recovers,0);
});

test('intake journals before create, uncertain recovery uses the same keyed operation',async()=>{
 const a=fixture(); let creates=0, recovers=0; const issue={outcome:'confirmed',ticket_key:T('created')};
 const adapter={async createOrGet(x){creates++;assert.equal(x.parent_key,null);assert.equal(withDb(a.dbPath,db=>db.prepare('SELECT count(*) n FROM binding_intake').get().n),1);throw Error('lost');},async recoverCreate(){recovers++;return issue;},async readActivity(){return [{verb:'created',actor:AGENT.plane_member_uuid,id:'a',created_at:'2026-12-23T00:00:00Z'}];},async applyParent(){throw Error('must not parent root');},async recoverParent(){throw Error('must not parent root');}};
 const r={operation_id:randomUUID(),principal:AGENT,workspace_key:WS,incarnation:a.incarnation,project_uuid:'p',title:'new',expected_revision:a.rev,evidence:agentEvidence()};
 assert.equal((await intake(r,adapter,a.opts)).outcome,'unknown'); assert.equal((await intake(r,adapter,a.opts)).outcome,'committed'); assert.equal((await intake(r,adapter,a.opts)).outcome,'committed'); assert.equal(creates,1);assert.equal(recovers,1);
});
