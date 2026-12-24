// Isolated fake provider, persisted separately from authority; controlled by parent IPC.
import {DatabaseSync} from 'node:sqlite';
import {intake} from '../../binding/intake.mjs';
const {req,opts,providerPath,pause}=JSON.parse(process.argv[2]);
const db=new DatabaseSync(providerPath);
db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS effects (kind TEXT NOT NULL, operation_id TEXT NOT NULL, payload TEXT NOT NULL)');
function effect(kind,args){db.prepare('INSERT INTO effects VALUES (?,?,?)').run(kind,args.operation_id,JSON.stringify(args));}
function exists(kind,op){return Boolean(db.prepare('SELECT 1 FROM effects WHERE kind=? AND operation_id=?').get(kind,op));}
async function checkpoint(phase){ if(pause!==phase)return; process.send({phase}); await new Promise(resolve=>process.once('message',resolve)); }
const issue={outcome:'confirmed',ticket_key:`${req.workspace_key}:provider-created`};
const adapter={
 async createOrGet(args){effect('create',args); await checkpoint('create'); return issue;},
 async recoverCreate(args){effect('recoverCreate',args); return exists('create',args.operation_id)?issue:{outcome:'unknown'};},
 async readActivity(){return [{verb:'created',actor:req.principal.plane_member_uuid,id:'provider-created-activity',created_at:'2026-12-23T00:00:00Z'}];},
 async applyParent(args){effect('applyParent',args); await checkpoint('parent'); return {outcome:'confirmed'};},
 async recoverParent(args){effect('recoverParent',args); return exists('applyParent',args.operation_id)?{outcome:'confirmed'}:{outcome:'unknown'};}
};
try {const result=await intake(req,adapter,opts); process.send({result},()=>{db.close();process.disconnect();});}
catch(e){process.send({error:String(e.stack??e)},()=>{db.close();process.disconnect();});}
