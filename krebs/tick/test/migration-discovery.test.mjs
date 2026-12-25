import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, chmodSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { migrationEvidence } from '../own-work-adapter.mjs';
import { systemdLauncher } from '../triage-launch.mjs';

const pilot=process.env.KREBS_PILOT_DIR;
const load=p=>import(pathToFileURL(join(pilot,'src',p)).href);
const id='018f0000-0000-7000-8000-000000000002';
const plan={version:1,status:'planned',workspace:'fixture',board:'board',issue:'child',previous:{point:'legacy',value:'S'},points:2,evidence:{source:'provider_read',updated_at:'2026-01-01T00:00:00Z'}};
const ticket={id:'child',project:'board',ref:'PX-2',name:'test',description_text:'test',label_names:[],comments:[],sub_issues:[],state_group:'unstarted',own_work:{status:'set',points:2,point:'numeric'}};

test('normal runner discovers actual Pilot conversion in default journal',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'conversion-discovery-'));
  const state=join(dir,'xdg'), journal=join(state,'pilot','own-work-journal'); mkdirSync(journal,{recursive:true,mode:0o700});
  const {writeOwnWork}=await load('own-work-provider.js');
  const board={cfg:{workspace:'fixture',board:'board'},ref:()=>ticket.ref,freshScopedIssue:async()=>({id:'child'}),me:async()=>({id:'actor'}),plane:{boardUrl:()=>'/board',recentDrop:()=>{}}};
  const result=await writeOwnWork({board,issue:{id:'child'},points:2,operationId:id,directory:journal,previousPoint:'legacy',convert:true,evidence:plan,run:async()=>({ok:true,changed:true,previous:{point:'legacy',value:'S'},result:{point:'numeric',value:'2'}})});
  assert.equal(result.outcome,'applied_reported');
  writeFileSync(join(dir,'.project.json'),JSON.stringify({ticket_provider:{type:'plane',workspace:'fixture',board_id:'board'}}));
  const px=join(dir,'px'); writeFileSync(px,`#!/usr/bin/env node\nconst a=process.argv.slice(2); console.log(JSON.stringify(a[0]==='show'?{ok:true,ticket:${JSON.stringify(ticket)}}:a[0]==='schema'?{ok:true,labels:[]}:{ok:true,issues:[]}));`); chmodSync(px,0o755);
  const runner=fileURLToPath(new URL('../triage-runner.mjs',import.meta.url));
  const p=spawnSync(process.execPath,[runner,'--project-path',dir,'--ref','PX-2','--profile','test','--no-jev','--size','S','--dry-run'],{encoding:'utf8',env:{...process.env,XDG_STATE_HOME:state,PILOT_CONFIG_DIR:join(dir,'config'),KREBS_MANIFESTS:'[]',PLANE_BOARD:'',PLANE_WORKSPACE:'',TRIAGE_PX_BIN:px,TRIAGE_STATE_DIR:join(dir,'runtime')}});
  assert.equal(p.status,0,p.stderr); assert.equal(JSON.parse(p.stdout).migration_evidence.status,'recorded',p.stdout);
});

test('normal launch forwards a custom Pilot journal to the runner without falling back',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'conversion-launch-'));
  const state=join(dir,'xdg'), defaultJournal=join(state,'pilot','own-work-journal'), custom=join(dir,'custom');
  mkdirSync(defaultJournal,{recursive:true,mode:0o700}); mkdirSync(custom,{mode:0o700});
  const {writeOwnWork}=await load('own-work-provider.js');
  const board={cfg:{workspace:'fixture',board:'board'},ref:()=>ticket.ref,freshScopedIssue:async()=>({id:'child'}),me:async()=>({id:'actor'}),plane:{boardUrl:()=>'/board',recentDrop:()=>{}}};
  await writeOwnWork({board,issue:{id:'child'},points:2,operationId:id,directory:custom,previousPoint:'legacy',convert:true,evidence:plan,run:async()=>({ok:true,changed:true,previous:{point:'legacy',value:'S'},result:{point:'numeric',value:'2'}})});
  writeFileSync(join(dir,'.project.json'),JSON.stringify({ticket_provider:{type:'plane',workspace:'fixture',board_id:'board'}}));
  const px=join(dir,'px'); writeFileSync(px,`#!/usr/bin/env node\nconst a=process.argv.slice(2); console.log(JSON.stringify(a[0]==='show'?{ok:true,ticket:${JSON.stringify(ticket)}}:a[0]==='schema'?{ok:true,labels:[]}:{ok:true,issues:[]}));`); chmodSync(px,0o755);
  const spec={key:'PX-2',projectPath:dir,agentId:'test',commandId:'abc',triageId:'def',boardId:'board',ticketId:'child'};
  const base={...process.env,XDG_STATE_HOME:state,PILOT_CONFIG_DIR:join(dir,'config'),KREBS_MANIFESTS:'[]',PLANE_BOARD:'',PLANE_WORKSPACE:'',TRIAGE_PX_BIN:px,TRIAGE_STATE_DIR:join(dir,'runtime')};
  async function launch(value){
    const launchEnv={...base}; if(value === undefined) delete launchEnv.TRIAGE_PILOT_JOURNAL_DIR; else launchEnv.TRIAGE_PILOT_JOURNAL_DIR=value;
    let output, forwarded;
    const launch=systemdLauncher({env:launchEnv,spawn:(_command,argv)=>{
      const env={...base}; delete env.TRIAGE_PILOT_JOURNAL_DIR;
      for(const arg of argv.filter(a=>a.startsWith('--setenv='))){const pair=arg.slice(9), i=pair.indexOf('='); env[pair.slice(0,i)]=pair.slice(i+1);}
      forwarded=env.TRIAGE_PILOT_JOURNAL_DIR;
      const index=argv.indexOf(process.execPath);
      const p=spawnSync(argv[index], [...argv.slice(index+1),'--dry-run','--no-jev','--size','S'],{encoding:'utf8',env});
      assert.equal(p.status,0,p.stderr); output=JSON.parse(p.stdout); return {status:0};
    }});
    await launch(spec); return {output,forwarded};
  }
  const configured=await launch(custom); assert.equal(configured.forwarded,custom); assert.equal(configured.output.migration_evidence.status,'recorded');
  const absent=await launch(undefined); assert.equal(absent.forwarded,undefined); assert.equal(absent.output.migration_evidence.status,'unavailable');
  await writeOwnWork({board,issue:{id:'child'},points:2,operationId:id,directory:defaultJournal,previousPoint:'legacy',convert:true,evidence:plan,run:async()=>({ok:true,changed:true,previous:{point:'legacy',value:'S'},result:{point:'numeric',value:'2'}})});
  assert.equal((await launch(undefined)).output.migration_evidence.status,'recorded');
  const relative=await launch('relative/path'); assert.equal(relative.output.migration_evidence.reason,'journal_path_invalid');
  const empty=await launch(''); assert.equal(empty.output.migration_evidence.reason,'journal_path_invalid');
});

test('migration evidence rejects contradictory retained mapping, result and actor',async()=>{
 const {createLineageJournal}=await load('lineage-journal.js'), {lineageIntentDigest}=await load('lineage-adapter.js');
 for(const variant of ['valid','result','actor','mapping','previous']){
  const dir=mkdtempSync(join(tmpdir(),'conversion-validation-')), j=createLineageJournal(dir);
  const p=structuredClone(plan), q={operation_id:id,workspace:'fixture',board:'board',issue:'child',actor:'actor',points:2,convert:true,previous_point:'legacy',if_unset:false,evidence:p};
  const r={status:'reported',outcome:'applied_reported',operation_id:id,issue_id:'child',actor_member_uuid:'actor',previous:{point:'legacy',value:'S'},result:{point:'numeric',value:'2'}};
  let current=ticket;
  if(variant==='result'){r.result.value='8';current={...ticket,own_work:{status:'set',points:8,point:'numeric'}};}
  if(variant==='actor')r.actor_member_uuid='other';
  if(variant==='mapping')p.previous.value='M';
  if(variant==='previous')r.previous.value='M';
  await j.reserve(id,{request:q,payload_sha256:lineageIntentDigest(q),authority:{outcome:'unknown'},provider:{outcome:'unknown'}}); await j.phase(id,'provider',r);
  const evidence=await migrationEvidence({operationId:id,directory:dir,ticket:current,workspace:'fixture'});
  assert.equal(evidence.status,variant==='valid'?'recorded':'unavailable',variant);
 }
});
