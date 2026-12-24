import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import * as fs from 'node:fs';
import {makeAuthority,WS,T,AGENT,OPERATOR_MEMBER,agentEvidence,operatorEvidence,withDb} from './helpers.mjs';
import {bind,observeTurn} from '../../binding/index.mjs';

function setup() {
 const a=makeAuthority(); a.create('a'); a.create('b');
 const emitter=`${a.dir}/emit`, log=`${a.dir}/emit.log`;
 fs.writeFileSync(emitter,'#!/bin/sh\nprintf "%s\\n" "$*" >> "$EMIT_LOG"\nif [ "$EMIT_FAIL" = 1 ]; then exit 1; fi\nexit 0\n',{mode:0o755});
 const env={...process.env,KREBS_AUTHORITY_MACHINE_ID_FILE:`${a.dir}/machine`,KREBS_AUTHORITY_REGISTRY:`${a.dir}/registry`,KREBS_BB_EMIT:emitter,EMIT_LOG:log}; delete env.KREBS_AUTHORITY_PUBLISH;
 fs.writeFileSync(env.KREBS_AUTHORITY_MACHINE_ID_FILE,'host-big-chungus'); fs.writeFileSync(env.KREBS_AUTHORITY_REGISTRY,'agents:\n  grolf:\n');
 withDb(a.dbPath,db=>db.prepare("UPDATE outbox SET published_at='prior'").run());
 const run=(verb,body,extra={})=>{const p=spawnSync(process.execPath,['--no-warnings','bin/krebs.mjs','authority',verb,'--db',a.dbPath,'--json'],{cwd:new URL('../../',import.meta.url),env:{...env,...extra},input:JSON.stringify(body),encoding:'utf8'});return {status:p.status,stderr:p.stderr,body:JSON.parse(p.stdout)};};
 const r={principal:AGENT,operation_id:randomUUID(),incarnation:a.incarnation,workspace_key:WS,binding_key:'hermes:review:12:34',prompt_id:'first',turn_seq:1,evidence:agentEvidence({certified:true,ref:'prompt'}),candidates:{match:{ticket_key:T('a'),evidence:agentEvidence({certified:true,ref:'match'})}}};
 const rows=()=>withDb(a.dbPath,db=>db.prepare('SELECT * FROM binding ORDER BY binding_key,binding_rev').all());
 const pending=()=>withDb(a.dbPath,db=>db.prepare("SELECT count(*) n FROM outbox WHERE published_at IS NULL AND type='bloodbank.ticket.binding.recorded'").get().n);
 const emitted=()=>fs.existsSync(log)?fs.readFileSync(log,'utf8').trim().split('\n').length:0;
 return {a,run,r,rows,pending,emitted};
}

test('real submit CLI rejects uncertified selected, late and child facts without upgrading or transitioning',()=>{
 const {run,r,rows}=setup();
 for(const certified of [false,undefined]) {
  const evidence=agentEvidence({ref:`bad-${certified}`,certified});
  for(const source of ['explicit','dispatch','claim','match']) {
   const candidate={ticket_key:T('b'),evidence:{...evidence,verified:true,held:true}};
   const p=run('submit',{...r,candidates:{[source]:candidate}});
   assert.equal(p.body.outcome,'open'); assert.match(p.stderr,/warning:/); assert.equal(rows().length,0);
  }
 }
 const good=run('submit',r); assert.equal(good.body.outcome,'committed');
 assert.equal(JSON.parse(rows()[0].evidence).certified,true);
 const before=rows();
 const late=run('submit',{...r,kind:'late_first_turn',late_evidence_id:'late',candidates:{explicit:{ticket_key:T('b'),evidence:agentEvidence({certified:false,ref:'late'})}}});
 assert.equal(late.body.outcome,'open'); assert.match(late.stderr,/warning:/); assert.deepEqual(rows(),before);
 const child=run('submit',{...r,prompt_id:'second',turn_seq:2,evidence:agentEvidence({certified:true}),children:[{evidence:agentEvidence({certified:false})}]});
 assert.equal(child.body.outcome,'open'); assert.match(child.stderr,/warning:/); assert.deepEqual(rows(),before);
 for(const [label,candidates,expected] of [
  ['explicit',{explicit:r.candidates.match,dispatch:{ticket_key:T('b'),evidence:agentEvidence({certified:true,held:true,verified:true})}},'explicit'],
  ['dispatch',{dispatch:{ticket_key:T('a'),evidence:agentEvidence({certified:true,held:true,verified:true})},claim:{ticket_key:T('b'),evidence:agentEvidence({certified:true,held:true,verified:true})}},'dispatch'],
  ['claim',{claim:{ticket_key:T('a'),evidence:agentEvidence({certified:true,held:true,verified:true})},match:r.candidates.match},'claim']
 ]) {const key=`hermes:${label}:1:2`; assert.equal(run('submit',{...r,binding_key:key,prompt_id:label,candidates}).body.outcome,'committed'); assert.equal(rows().find(x=>x.binding_key===key).source,expected);}
 const fallback=run('submit',{...r,binding_key:'hermes:fallback:1:2',prompt_id:'fallback',candidates:{dispatch:{ticket_key:T('b'),evidence:agentEvidence({certified:true,held:false,verified:false})},match:r.candidates.match}});
 assert.equal(fallback.body.outcome,'committed'); assert.equal(rows().find(x=>x.binding_key==='hermes:fallback:1:2').source,'match');
});

test('binding facts require evidence actor to equal agent or operator principal',()=>{
 const {a,run,r,rows}=setup(); const bad=agentEvidence({certified:true,actor_member_uuid:'other'});
 const submitBad=run('submit',{...r,evidence:bad}); assert.equal(submitBad.body.reason,'evidence_actor_mismatch'); assert.equal(rows().length,0);
 const candBad=run('submit',{...r,candidates:{explicit:{ticket_key:T('a'),evidence:bad}}}); assert.equal(candBad.body.reason,'evidence_actor_mismatch'); assert.equal(rows().length,0);
 const raw={...r,source:'match',ticket_key:T('a'),predecessor_rev:null,from_turn:1,to_turn:null,evidence:bad};
 assert.equal(observeTurn({...raw,turn_seq:1},a.opts).reason,'evidence_actor_mismatch'); assert.equal(bind(raw,a.opts).reason,'evidence_actor_mismatch');
 assert.equal(run('submit',r).body.outcome,'committed'); const before=rows();
 const child=run('submit',{...r,prompt_id:'next',turn_seq:2,evidence:agentEvidence({certified:true}),children:[{evidence:bad}]}); assert.equal(child.body.reason,'evidence_actor_mismatch'); assert.deepEqual(rows(),before);
 const op={...raw,binding_key:'hermes:operator:2:3',operation_id:randomUUID(),principal:{agent_id:'operator',plane_member_uuid:OPERATOR_MEMBER},evidence:operatorEvidence({certified:true})};
 assert.equal(bind(op,a.opts).outcome,'committed'); assert.equal(observeTurn({...op,operation_id:randomUUID(),turn_seq:1},a.opts).outcome,'ok');
 const mismatch={...op,binding_key:'hermes:operatorbad:2:3',operation_id:randomUUID(),evidence:bad}; assert.equal(bind(mismatch,a.opts).outcome,'refused');
});

test('real submit CLI publishes initial, late and child-only commits; replay and no-op do not publish',()=>{
 const {run,r,pending,emitted}=setup();
 assert.equal(run('submit',r).body.outcome,'committed'); assert.equal(pending(),0); assert.equal(emitted(),1);
 assert.equal(run('submit',r).body.outcome,'committed'); assert.equal(emitted(),1);
 const next={...r,prompt_id:'second',turn_seq:2,evidence:agentEvidence({certified:true,ref:'second'})};
 assert.equal(run('submit',next).body.action,'unchanged'); assert.equal(emitted(),1);
 const edge={edge_id:'edge',binding_key:'codex:child:4:5',from_turn:1,to_turn:3,parent_turn:1,parent_binding_rev:1,evidence:agentEvidence({certified:true,verified_parent_edge:true}),requests:[]};
 const child=run('submit',{...next,children:[edge]}); assert.equal(child.body.children[0].outcome,'committed'); assert.equal(pending(),0); assert.equal(emitted(),2);
 assert.equal(run('submit',{...next,children:[edge]}).body.children[0].outcome,'committed'); assert.equal(emitted(),2);
 const late={...r,kind:'late_first_turn',late_evidence_id:'late',candidates:{explicit:{ticket_key:T('b'),evidence:agentEvidence({certified:true,ref:'late'})}}};
 assert.equal(run('submit',late).body.outcome,'committed'); assert.equal(pending(),0); assert.equal(emitted(),3);
 const partial={...r,binding_key:'hermes:partial:1:2',prompt_id:'partial',children:[{edge_id:'invalid',evidence:agentEvidence({certified:true})}]};
 const part=run('submit',partial); assert.equal(part.body.outcome,'committed'); assert.equal(part.body.children[0].outcome,'open'); assert.equal(pending(),0); assert.equal(emitted(),4);
 const disabled={...r,binding_key:'hermes:disabled:1:2',prompt_id:'disabled'}; assert.equal(run('submit',disabled,{KREBS_AUTHORITY_PUBLISH:'0'}).body.outcome,'committed'); assert.equal(pending(),1); assert.equal(emitted(),4);
 const fail={...r,binding_key:'hermes:failure:1:2',prompt_id:'failure'}; const result=run('submit',fail,{EMIT_FAIL:'1'}); assert.equal(result.body.outcome,'committed'); assert.match(result.stderr,/publish stopped/); assert.equal(pending(),2); assert.equal(emitted(),5);
});
