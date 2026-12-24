import { CONTRACT, eventId, isUuid, payloadSha256, TICKET_KEY_RE, WORKSPACE_KEY_RE, workspaceOfTicket } from '../lineage/canonical.mjs';
import { checkStore, openDb, defaultDbPath, readHostId, AuthorityUnavailable, getMeta } from '../lineage/store.mjs';
import { defaultRegistryPath, loadRegistryIds, loadIdentities, principalRefusal, principalString, validPrincipalShape } from '../lineage/principal.mjs';
import { replayExisting } from '../lineage/mutate.mjs';
import { dirname, join } from 'node:path';
import { parseBindingKey, resolveBinding } from './resolve.mjs';

const sources = new Set(['explicit','dispatch','claim','match','correction','inherited','late_repair']);
const positive = n => Number.isSafeInteger(n) && n > 0;
const bad = reason => ({outcome:'bad_request',reason});
const unknown = reason => ({outcome:'unknown',reason});
const envOf = opts => opts.env ?? process.env;
const now = opts => (opts.now ? opts.now() : new Date()).toISOString();
function withDb(opts, fn) {
  let db;
  try {
    const path = opts.dbPath ?? defaultDbPath(envOf(opts));
    db = openDb(path);
    const incarnation = checkStore(db, opts.hostId ?? readHostId(envOf(opts)));
    let ids = {}; try { ids = JSON.parse(getMeta(db,'agent_identities') ?? '{}'); } catch {}
    let operators = []; try { operators = JSON.parse(getMeta(db,'operator_member_uuids') ?? '[]'); } catch {}
    const ctx = {incarnation, registry: opts.registry ? new Set(opts.registry) : loadRegistryIds(defaultRegistryPath(envOf(opts))), identities:{...ids,...loadIdentities(join(dirname(path),'authority-identities.json')),...opts.identities},operators:new Set(opts.operators ?? operators)};
    return fn(db,ctx);
  } catch(e) { if(e instanceof AuthorityUnavailable) return unknown(e.reason); throw e; }
  finally { db?.close(); }
}
function transaction(db,fn) { db.exec('BEGIN IMMEDIATE'); try {const x=fn(); db.exec('COMMIT'); return x;} catch(e) { db.exec('ROLLBACK'); throw e; } }
function evidenceOk(e) { return e && typeof e === 'object' && ['source','ref','observed_at','actor_member_uuid'].every(k => typeof e[k] === 'string' && e[k]); }
function identity(req) { return parseBindingKey(req.binding_key); }
function checkPrincipal(req,ctx) { return principalRefusal(req.principal,req.evidence,ctx); }
function validateBase(req) {
  if (!req || !validPrincipalShape(req.principal)) return 'principal required';
  if (!isUuid(req.operation_id)) return 'operation_id must be UUID';
  if (!WORKSPACE_KEY_RE.test(req.workspace_key ?? '')) return 'workspace_key invalid';
  if (!req.incarnation || typeof req.incarnation !== 'string') return 'incarnation required';
  if (!identity(req)) return 'binding_key invalid';
  if (!evidenceOk(req.evidence)) return 'evidence incomplete';
  if (req.payload_sha256 !== undefined && req.payload_sha256 !== payloadSha256(req)) return 'payload_sha256 mismatch';
  return null;
}
function putOperation(db,req,ctx,hash,outcome,result,revision=null) {
  db.prepare('INSERT INTO operation (operation_id, principal, kind, payload_sha256, target_keys, incarnation, outcome, revision, result, recorded_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(req.operation_id,principalString(req.principal),'bind',hash,JSON.stringify([req.binding_key]),ctx.incarnation,outcome,revision,JSON.stringify(result),now(ctx.opts));
}
// ASM delivers ordered prompt-submit facts; a gap is unknown, never filled by a clock.
export function observeTurn(req,opts={}) {
  const problem=validateBase(req); if(problem) return bad(problem);
  if(!positive(req.turn_seq)) return unknown('uncertified_turn');
  if(identity(req).session_incarnation === 'uncertified' || req.evidence.certified !== true) return unknown('uncertified_identity_or_order');
  return withDb(opts,(db,ctx)=>transaction(db,()=>{
    if(req.incarnation!==ctx.incarnation) return unknown('wrong_incarnation');
    const why=checkPrincipal(req,ctx); if(why) return {outcome:'refused',reason:why};
    if(!db.prepare('SELECT 1 FROM workspace_head WHERE workspace_key=?').get(req.workspace_key)) return unknown('unknown_workspace');
    db.exec('CREATE TABLE IF NOT EXISTS binding_turn (binding_key TEXT PRIMARY KEY, workspace_key TEXT NOT NULL, turn_seq INTEGER NOT NULL, evidence TEXT NOT NULL)');
    const old=db.prepare('SELECT * FROM binding_turn WHERE binding_key=?').get(req.binding_key);
    if(old && old.workspace_key!==req.workspace_key) return {outcome:'conflict',reason:'workspace_mismatch'};
    if(old && old.turn_seq===req.turn_seq) return {outcome:'ok',turn_seq:old.turn_seq};
    if(db.prepare('SELECT 1 FROM binding WHERE binding_key=? AND workspace_key<>?').get(req.binding_key,req.workspace_key)) return {outcome:'conflict',reason:'workspace_mismatch'};
    if(req.turn_seq!==(old?.turn_seq ?? 0)+1) return unknown('turn_gap_or_reordering');
    db.prepare('INSERT INTO binding_turn VALUES (?, ?, ?, ?) ON CONFLICT(binding_key) DO UPDATE SET turn_seq=excluded.turn_seq,evidence=excluded.evidence').run(req.binding_key,req.workspace_key,req.turn_seq,JSON.stringify(req.evidence));
    return {outcome:'ok',turn_seq:req.turn_seq};
  }));
}
export function bindDetailed(req,opts={}) {
  const problem=validateBase(req); if(problem) return {response:bad(problem)};
  if(!sources.has(req.source)) return {response:bad('invalid source')};
  if(req.ticket_key !== null && (!TICKET_KEY_RE.test(req.ticket_key ?? '') || workspaceOfTicket(req.ticket_key)!==req.workspace_key)) return {response:bad('ticket_key invalid')};
  if(req.predecessor_rev !== null && !positive(req.predecessor_rev)) return {response:bad('predecessor_rev invalid')};
  if(!positive(req.from_turn) || (req.to_turn !== null && (!positive(req.to_turn)||req.to_turn<=req.from_turn))) return {response:bad('turn interval invalid')};
  const hash=payloadSha256(req), id=identity(req);
  return withDb(opts,(db,ctx)=>transaction(db,()=>{
    ctx.opts=opts;
    const prior=db.prepare('SELECT * FROM operation WHERE operation_id=?').get(req.operation_id);
    if(prior) return {response:replayExisting(prior,principalString(req.principal),hash)};
    if(req.incarnation!==ctx.incarnation) return {response:unknown('wrong_incarnation')};
    const refuse=reason=>{const response={outcome:'refused',reason,operation_id:req.operation_id}; putOperation(db,req,ctx,hash,'refused',response); return {response};};
    const why=checkPrincipal(req,ctx); if(why) return {response:{outcome:'refused',reason:why}};
    const head=db.prepare('SELECT revision FROM workspace_head WHERE workspace_key=?').get(req.workspace_key);
    if(!head) return {response:unknown('unknown_workspace')};
    const rows=db.prepare('SELECT * FROM binding WHERE binding_key=? ORDER BY binding_rev').all(req.binding_key);
    if(rows.some(r=>r.workspace_key!==req.workspace_key)) return {response:{outcome:'conflict',reason:'workspace_mismatch'}};
    const max=rows.at(-1)?.binding_rev ?? null;
    if(req.predecessor_rev!==max) return {response:{outcome:'conflict',reason:'stale_predecessor'}};
    if(req.ticket_key!==null && !db.prepare('SELECT 1 FROM ticket WHERE ticket_key=? AND workspace_key=? AND tombstoned_rev IS NULL').get(req.ticket_key,req.workspace_key)) return refuse('unknown_ticket');
    if(req.source==='inherited' && (!req.parent_binding_key || req.evidence.verified_parent_edge!==true)) return refuse('parent_edge_unverified');
    if(req.source!=='inherited' && req.parent_binding_key != null) return refuse('unexpected_parent');
    if(req.source==='late_repair' && (req.from_turn!==1 || req.to_turn!==2)) return refuse('invalid_late_repair');
    if(['match','dispatch','claim'].includes(req.source) && (req.from_turn!==1 || req.to_turn!==null)) return refuse('invalid_initial_interval');
    if(req.source==='correction') {
      let turn; try {turn=db.prepare('SELECT * FROM binding_turn WHERE binding_key=?').get(req.binding_key);} catch {}
      if(!turn || turn.workspace_key!==req.workspace_key || req.evidence.certified!==true || req.from_turn!==turn.turn_seq+1 || req.to_turn!==null) return {response:unknown('uncertified_turn')};
    } else if(id.session_incarnation!=='uncertified' && req.evidence.certified!==true) return {response:unknown('uncertified_identity_or_order')};
    let ticket=req.ticket_key;
    if(req.source==='explicit' && req.from_turn===1 && rows.some(r=>r.source==='explicit' && r.from_turn===1 && r.ticket_key!==ticket && r.ticket_key!==null) && req.evidence.ordered !== true) ticket=null;
    const rev=(max??0)+1;
    db.prepare('INSERT INTO binding VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(req.binding_key,rev,req.workspace_key,ticket,req.source,max,req.from_turn,req.to_turn,req.parent_binding_key??null,JSON.stringify(req.evidence),req.operation_id);
    const response={outcome:'committed',operation_id:req.operation_id,binding_rev:rev,from_turn:req.from_turn,to_turn:req.to_turn};
    putOperation(db,req,ctx,hash,'committed',response,head.revision);
    const type='bloodbank.ticket.binding.recorded', event_id=eventId(req.operation_id,type), subject='bloodbank.evt.ticket.binding.recorded', ordering_key=`binding:${req.binding_key}`;
    const data={contract:CONTRACT,operation_id:req.operation_id,workspace_key:req.workspace_key,incarnation:ctx.incarnation,revision:head.revision,evidence:req.evidence,binding:{binding_key:req.binding_key,...id,binding_rev:rev,predecessor_rev:max,ticket_key:ticket,source:req.source,from_turn:req.from_turn,to_turn:req.to_turn,parent_binding_key:req.parent_binding_key??null}};
    const payload={id:event_id,type,subject,ordering_key,correlationid:req.operation_id,causationid:req.causation_id??null,actor:{type:'agent',id:req.principal.agent_id},data};
    db.prepare('INSERT INTO outbox(event_id,type,subject,ordering_key,payload,workspace_key,revision) VALUES (?,?,?,?,?,?,?)').run(event_id,type,subject,ordering_key,JSON.stringify(payload),req.workspace_key,head.revision);
    opts.hooks?.beforeCommit?.();
    return {response,committed:true};
  }));
}
export function bind(req,opts={}) { const d=bindDetailed(req,opts); return d.response ?? d; }
export function binding(req,opts={}) {
  if(!req || !identity(req)) return {status:'unknown',reason:'unsupported_identity'};
  const out=withDb(opts,(db,ctx)=>{
    if(req.incarnation!==undefined && req.incarnation!==ctx.incarnation) return {status:'unknown',reason:'wrong_incarnation'};
    let turn=req.turn;
    if(turn==='current') {try {turn=db.prepare('SELECT turn_seq FROM binding_turn WHERE binding_key=?').get(req.binding_key)?.turn_seq;} catch {turn=undefined;} }
    const rows=db.prepare('SELECT * FROM binding WHERE binding_key=? ORDER BY binding_rev').all(req.binding_key).map(r=>({...r,evidence:JSON.parse(r.evidence)}));
    return resolveBinding({...req,turn},rows);
  });
  return out.outcome==='unknown' ? {status:'unknown',reason:out.reason} : out;
}
