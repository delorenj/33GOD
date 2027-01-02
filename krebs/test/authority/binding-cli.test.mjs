import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import * as fs from 'node:fs';
import {makeAuthority,WS,T,AGENT,OPERATOR_MEMBER,agentEvidence,operatorEvidence,withDb} from './helpers.mjs';
import {bind} from '../../binding/index.mjs';

function setup() {
 const a=makeAuthority(); a.create('a'); a.create('b');
 const emitter=`${a.dir}/emit`, log=`${a.dir}/emit.log`;
 fs.writeFileSync(emitter,'#!/bin/sh\nprintf "%s\\n" "$*" >> "$EMIT_LOG"\nif [ "$EMIT_FAIL" = 1 ]; then exit 1; fi\nexit 0\n',{mode:0o755});
 const env={...process.env,KREBS_AUTHORITY_MACHINE_ID_FILE:`${a.dir}/machine`,KREBS_AUTHORITY_REGISTRY:`${a.dir}/registry`,KREBS_BB_EMIT:emitter,EMIT_LOG:log}; delete env.KREBS_AUTHORITY_PUBLISH;
 fs.writeFileSync(env.KREBS_AUTHORITY_MACHINE_ID_FILE,'host-big-chungus'); fs.writeFileSync(env.KREBS_AUTHORITY_REGISTRY,'agents:\n  grolf:\n');
 withDb(a.dbPath,db=>db.prepare("UPDATE outbox SET published_at='prior'").run());
 const run=(verb,body,extra={})=>{const p=spawnSync(process.execPath,['--no-warnings','bin/krebs.mjs','authority',verb,'--db',a.dbPath,'--json'],{cwd:new URL('../../',import.meta.url),env:{...env,...extra},input:JSON.stringify(body),encoding:'utf8'});return {status:p.status,stderr:p.stderr,body:JSON.parse(p.stdout)};};
 const r={principal:AGENT,operation_id:randomUUID(),incarnation:a.incarnation,workspace_key:WS,binding_key:'hermes:review:12:34',source:'match',ticket_key:T('a'),predecessor_rev:null,from_turn:1,to_turn:null,evidence:agentEvidence({certified:true,ref:'prompt'})};
 const rows=()=>withDb(a.dbPath,db=>db.prepare('SELECT * FROM binding ORDER BY binding_key,binding_rev').all());
 const pending=()=>withDb(a.dbPath,db=>db.prepare("SELECT count(*) n FROM outbox WHERE published_at IS NULL AND type='bloodbank.ticket.binding.recorded'").get().n);
 const emitted=()=>fs.existsSync(log)?fs.readFileSync(log,'utf8').trim().split('\n').length:0;
 return {a,run,r,rows,pending,emitted};
}

test('a binding needs certified evidence by the one who writes it',()=>{
 const {a,run,r,rows}=setup(); const bad=agentEvidence({certified:true,actor_member_uuid:'other'});
 for(const certified of [false,undefined]) assert.equal(run('bind',{...r,evidence:agentEvidence({certified})}).body.reason,'uncertified_identity_or_order');
 assert.equal(run('bind',{...r,evidence:bad}).body.reason,'evidence_actor_mismatch'); assert.equal(rows().length,0);
 const op={...r,binding_key:'hermes:operator:2:3',operation_id:randomUUID(),principal:{agent_id:'operator',plane_member_uuid:OPERATOR_MEMBER},evidence:operatorEvidence({certified:true})};
 assert.equal(bind(op,a.opts).outcome,'committed');
 assert.equal(bind({...op,binding_key:'hermes:operatorbad:2:3',operation_id:randomUUID(),evidence:bad},a.opts).outcome,'refused');
});

test('the CLI publishes what it commits, once; a replay publishes nothing and a failed publish keeps the row',()=>{
 const {run,r,pending,emitted}=setup();
 assert.equal(run('bind',r).body.outcome,'committed'); assert.equal(pending(),0); assert.equal(emitted(),1);
 assert.equal(run('bind',r).body.outcome,'committed'); assert.equal(emitted(),1);
 const other=(name)=>({...r,binding_key:`hermes:${name}:1:2`,operation_id:randomUUID()});
 assert.equal(run('bind',other('disabled'),{KREBS_AUTHORITY_PUBLISH:'0'}).body.outcome,'committed'); assert.equal(pending(),1); assert.equal(emitted(),1);
 const result=run('bind',other('failure'),{EMIT_FAIL:'1'}); assert.equal(result.body.outcome,'committed'); assert.match(result.stderr,/publish stopped/); assert.equal(pending(),2); assert.equal(emitted(),2);
});
