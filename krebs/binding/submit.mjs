// Consume certified owner facts; never inspect hooks or a request ledger.
import { NS_KREBS, uuid5 } from '../lineage/canonical.mjs';
import { bindDetailed, binding, observeTurn, prepareSubmission, retainPromptIdentity } from './index.mjs';
import { parseBindingKey } from './resolve.mjs';

const positive = n => Number.isSafeInteger(n) && n > 0;
const open = warning => ({outcome:'open', warning});

function children(req, opts, markCommitted) {
  if (req.children === undefined) return [];
  if (!Array.isArray(req.children)) return null;
  return req.children.map(edge => {
    const evidence=edge?.evidence;
    if (!edge || typeof edge.edge_id !== 'string' || !edge.edge_id || !parseBindingKey(edge.binding_key) || edge.binding_key===req.binding_key || !positive(edge.from_turn) || !positive(edge.to_turn) || edge.to_turn<=edge.from_turn || !positive(edge.parent_turn) || !positive(edge.parent_binding_rev) || evidence?.certified!==true || evidence?.verified_parent_edge!==true || !Array.isArray(edge.requests) || edge.requests.some(r=>!r || typeof r.request_id!=='string' || !r.request_id || !positive(r.turn_seq) || r.turn_seq<edge.from_turn || r.turn_seq>=edge.to_turn)) return {edge_id:edge?.edge_id ?? null,outcome:'open',reason:'uncertified_child_edge'};
    const parent=binding({binding_key:req.binding_key,turn:edge.parent_turn,as_of_binding_rev:edge.parent_binding_rev,incarnation:req.incarnation},opts);
    if(parent.status!=='bound') return {edge_id:edge.edge_id,outcome:'open',reason:'parent_binding_unavailable'};
    const base={principal:req.principal,workspace_key:req.workspace_key,incarnation:req.incarnation,binding_key:edge.binding_key};
    const operation_id=uuid5(NS_KREBS,`binding-child:${req.workspace_key}:${req.binding_key}:${edge.binding_key}:${edge.edge_id}`);
    const childEvidence={...evidence,parent_turn:edge.parent_turn,parent_binding_rev:edge.parent_binding_rev,child_from_turn:edge.from_turn,child_to_turn:edge.to_turn};
    const payload={...base,edge,parent_binding_key:req.binding_key,evidence:childEvidence};
    const prepared=prepareSubmission(payload,{...base,operation_id,ticket_key:parent.ticket_key,source:'inherited',from_turn:edge.from_turn,to_turn:edge.to_turn,parent_binding_key:req.binding_key,evidence:childEvidence},opts);
    if(prepared.outcome!=='ok') return {edge_id:edge.edge_id,...prepared};
    const detail=bindDetailed(prepared.request,opts);
    if(detail.committed) markCommitted();
    const result=detail.response ?? detail;
    return {edge_id:edge.edge_id,binding_key:edge.binding_key,requests:edge.requests,result,outcome:result.outcome};
  });
}

/** Caller supplies a certified original prompt fact, plus any separately certified evidence. */
function submitInternal(req, opts, markCommitted) {
  if (!req || !parseBindingKey(req.binding_key)) return open('native session unsupported; no binding transition');
  if (['resume','compaction','closed'].includes(req.kind)) return {outcome:'ok',action:'unchanged',binding:binding({binding_key:req.binding_key,turn:'current',incarnation:req.incarnation},opts)};
  if (!positive(req.turn_seq) || typeof req.prompt_id!=='string' || !req.prompt_id || req.evidence?.certified!==true) return open('native session or prompt order unsupported; no binding transition');
  const late=req.kind==='late_first_turn';
  if(late && (req.turn_seq!==1 || typeof req.late_evidence_id!=='string' || !req.late_evidence_id || req.late_evidence_id===req.evidence.ref)) return open('late first-turn evidence identity unsupported; no binding transition');
  const candidates=req.candidates ?? {};
  const selected=(req.turn_seq===1 || late) ? (candidates.explicit ?? ((candidates.dispatch?.evidence?.verified===true && candidates.dispatch?.evidence?.held===true) ? candidates.dispatch : null) ?? ((candidates.claim?.evidence?.verified===true && candidates.claim?.evidence?.held===true) ? candidates.claim : null) ?? candidates.match) : null;
  if(selected && selected.evidence?.certified!==true) return open('selected evidence uncertified; no binding transition');
  if(late && selected && selected.evidence.ref!==req.late_evidence_id) return open('late evidence must be separately certified and identified');
  if(Array.isArray(req.children) && req.children.some(edge=>edge?.evidence?.certified!==true)) return open('child evidence uncertified; no binding transition');
  if([req.evidence,selected?.evidence,...(Array.isArray(req.children)?req.children.map(edge=>edge?.evidence):[])].some(e=>e && e.actor_member_uuid!==req.principal?.plane_member_uuid)) return {outcome:'refused',reason:'evidence_actor_mismatch'};
  const base={principal:req.principal,workspace_key:req.workspace_key,incarnation:req.incarnation,binding_key:req.binding_key};
  const id=(suffix)=>uuid5(NS_KREBS,`binding-submit:${req.workspace_key}:${req.binding_key}:${req.prompt_id}:${suffix}`);
  const turn=observeTurn({...base,operation_id:id('turn'),turn_seq:req.turn_seq,evidence:req.evidence},opts);
  if(turn.outcome!=='ok') return open(`turn not certified: ${turn.reason ?? turn.outcome}`);
  const prompt=retainPromptIdentity({...base,operation_id:id('turn'),turn_seq:req.turn_seq,prompt_id:req.prompt_id,evidence:req.evidence,require_existing:late},opts);
  if(prompt.outcome!=='ok') return prompt.outcome==='conflict' ? prompt : open(`prompt identity not certified: ${prompt.reason ?? prompt.outcome}`);
  let response;
  if(req.turn_seq!==1 && !late) response={outcome:'ok',action:'unchanged',binding:binding({binding_key:req.binding_key,turn:req.turn_seq},opts)};
  else {
    if(!selected) response={outcome:'ok',action:'unbound'};
    else {
      const source=selected===candidates.explicit?'explicit':selected===candidates.dispatch?'dispatch':selected===candidates.claim?'claim':'match';
      const prepared=prepareSubmission(req,{...base,operation_id:id(late?`late:${req.late_evidence_id}`:'initial'),ticket_key:selected.ticket_key,source:late?'late_repair':source,from_turn:1,to_turn:late?2:null,evidence:{...selected.evidence,...(late?{first_turn:true}:{})}},opts);
      if(prepared.outcome!=='ok') return prepared;
      const detail=bindDetailed(prepared.request,opts);
      if(detail.committed) markCommitted();
      const result=detail.response ?? detail;
      response={outcome:result.outcome,action:late?'late_repair':'initial',result};
    }
  }
  if(req.children!==undefined) {
    const results=children(req,opts,markCommitted);
    if(results===null) return {...response,children:[],children_warning:'invalid child list'};
    response.children=results;
  }
  return response;
}

export function submitDetailed(req,opts={}) {
  let committed=false;
  const response=submitInternal(req,opts,()=>{committed=true;});
  return {response,committed};
}
export function submit(req,opts={}) { return submitDetailed(req,opts).response; }
