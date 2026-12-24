// Durable intake journal. The provider is injected; this module never invokes Plane.
// createOrGet must be Pilot's durable keyed create and must create without a parent.
import { canonicalJson, isUuid, payloadSha256 } from '../lineage/canonical.mjs';
import { defaultDbPath, openDb, checkStore, readHostId, AuthorityUnavailable } from '../lineage/store.mjs';
import { storeInfo, mutate } from '../lineage/index.mjs';
import { originFromActivity } from '../lineage/reconcile.mjs';

function dbOpen(opts) {const db=openDb(opts.dbPath ?? defaultDbPath(opts.env)); try {checkStore(db,opts.hostId ?? readHostId(opts.env)); return db;} catch(e){db.close(); throw e;} }
function tx(db,fn){db.exec('BEGIN IMMEDIATE');try {const x=fn();db.exec('COMMIT');return x;}catch(e){db.exec('ROLLBACK');throw e;}}
function schema(db){db.exec(`CREATE TABLE IF NOT EXISTS binding_intake (operation_id TEXT PRIMARY KEY, principal TEXT NOT NULL, payload_sha256 TEXT NOT NULL, request TEXT NOT NULL, phase TEXT NOT NULL, provider_result TEXT, result TEXT)`);}
const unknown = reason=>({outcome:'unknown',reason});
/**
 * Explicitly injected adapter has createOrGet({operation_id,project_uuid,title,parent_key:null}),
 * readActivity(issue), and applyParent({operation_id,issue,parent_key}). Calls on an existing
 * intent use recoverCreate, never createOrGet: it must reconcile or safely replay Pilot's exact
 * durable keyed operation; unknown means stop, without inventing a second id.
 */
export async function intake(req,adapter,opts={}) {
  if(!req || !isUuid(req.operation_id) || !req.principal || !req.project_uuid || !req.title || !req.workspace_key || !req.incarnation) return {outcome:'bad_request',reason:'invalid_intake'};
  if(!adapter || typeof adapter.createOrGet!=='function' || typeof adapter.recoverCreate!=='function' || typeof adapter.readActivity!=='function' || typeof adapter.applyParent!=='function' || typeof adapter.recoverParent!=='function') return {outcome:'bad_request',reason:'incomplete_adapter'};
  const info=storeInfo(opts); if(info.outcome!=='ok') return info;
  if(info.incarnation!==req.incarnation) return unknown('wrong_incarnation');
  // Authorize with exactly the same authority check before any provider call.
  const { principalRefusal, loadRegistryIds, defaultRegistryPath } = await import('../lineage/principal.mjs');
  const registry=opts.registry ? new Set(opts.registry) : loadRegistryIds(defaultRegistryPath(opts.env));
  const why=principalRefusal(req.principal,req.evidence,{registry,identities:info.identities,operators:new Set(info.operators)});
  if(why) return {outcome:'refused',reason:why};
  let db; try {db=dbOpen(opts); schema(db);} catch(e){if(e instanceof AuthorityUnavailable) return unknown(e.reason); throw e;}
  const principal=canonicalJson(req.principal), hash=payloadSha256(req);
  let entry;
  try {entry=tx(db,()=>{const old=db.prepare('SELECT * FROM binding_intake WHERE operation_id=?').get(req.operation_id);if(old) return old;db.prepare('INSERT INTO binding_intake VALUES (?,?,?,?,?,?,?)').run(req.operation_id,principal,hash,JSON.stringify(req),'intent',null,null);return null;});} finally {db.close();}
  if(entry && (entry.principal!==principal || entry.payload_sha256!==hash)) return {outcome:'conflict',reason:'operation_id_reused'};
  if(entry?.result) return JSON.parse(entry.result);
  const save=(phase, provider, result)=>{const d=dbOpen(opts);try{tx(d,()=>d.prepare('UPDATE binding_intake SET phase=?, provider_result=COALESCE(?,provider_result), result=COALESCE(?,result) WHERE operation_id=?').run(phase,provider?JSON.stringify(provider):null,result?JSON.stringify(result):null,req.operation_id));}finally{d.close();}};
  let issue=entry?.provider_result ? JSON.parse(entry.provider_result) : null;
  try {
    if(!issue) {
      const args={operation_id:req.operation_id,project_uuid:req.project_uuid,title:req.title,parent_key:null};
      const response=entry ? await adapter.recoverCreate(args) : await adapter.createOrGet(args);
      if(!response || response.outcome!=='confirmed' || !response.ticket_key) return unknown('provider_create_uncertain');
      issue=response; save('created',issue,null);
    }
    const activities=await adapter.readActivity(issue);
    const origin=originFromActivity(activities,{operators:info.operators,agentMembers:Object.values(info.identities)});
    if(!origin.origin_evidence?.ref) return unknown('creation_activity_unavailable');
    const request={principal:req.principal,operation_id:req.operation_id,workspace_key:req.workspace_key,incarnation:req.incarnation,expected_revision:req.expected_revision,kind:'create',targets:[issue.ticket_key],parent_key:req.parent_key??null,ticket:{project_uuid:req.project_uuid,...origin,aliases:issue.aliases??[]},evidence:origin.origin_evidence};
    const result=mutate(request,opts);
    if(result.outcome!=='committed') {if(result.outcome!=='unknown') save('authority_refused',null,result); return result;}
    if (entry?.phase !== 'parent_in_flight') save('authority_committed',null,null);
    if(req.parent_key) {
      const recovering = entry?.phase === 'parent_in_flight';
      if (!recovering) save('parent_in_flight',null,null);
      const args={operation_id:req.operation_id,issue,parent_key:req.parent_key};
      const parent=await (recovering ? adapter.recoverParent(args) : adapter.applyParent(args));
      if(parent?.outcome!=='confirmed') return unknown('provider_parent_uncertain');
    }
    const out={outcome:'committed',ticket_key:issue.ticket_key,authority:result}; save('complete',null,out); return out;
  } catch {return unknown('provider_or_journal_uncertain');}
}
