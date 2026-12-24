// Consume owner-supplied prompt/session facts; never inspect hooks or a request ledger.
import { NS_KREBS, uuid5 } from '../lineage/canonical.mjs';
import { bind, binding, observeTurn, prepareSubmission } from './index.mjs';
import { parseBindingKey } from './resolve.mjs';

/** The caller supplies the certified prompt fact and qualified, owner-verified candidates. */
export function submit(req, opts={}) {
  if (!req || !parseBindingKey(req.binding_key) || !Number.isSafeInteger(req.turn_seq) || req.turn_seq<1 || !req.prompt_id || req.evidence?.certified!==true) return {outcome:'open',warning:'native session or prompt order unsupported; no binding transition'};
  const base={principal:req.principal,workspace_key:req.workspace_key,incarnation:req.incarnation,binding_key:req.binding_key};
  const id=(suffix)=>uuid5(NS_KREBS,`binding-submit:${req.workspace_key}:${req.binding_key}:${req.prompt_id}:${suffix}`);
  const turn=observeTurn({...base,operation_id:id('turn'),turn_seq:req.turn_seq,evidence:req.evidence},opts);
  if(turn.outcome!=='ok') return {outcome:'open',warning:`turn not certified: ${turn.reason ?? turn.outcome}`};
  if(req.turn_seq!==1 && req.kind!=='late_first_turn') return {outcome:'ok',action:'unchanged',binding:binding({binding_key:req.binding_key,turn:req.turn_seq},opts)};
  const candidates=req.candidates ?? {};
  const selected=candidates.explicit ?? ((candidates.dispatch?.evidence?.verified===true && candidates.dispatch?.evidence?.held===true) ? candidates.dispatch : null) ?? ((candidates.claim?.evidence?.verified===true && candidates.claim?.evidence?.held===true) ? candidates.claim : null) ?? candidates.match;
  if(!selected) return {outcome:'ok',action:'unbound'};
  const source=selected===candidates.explicit?'explicit':selected===candidates.dispatch?'dispatch':selected===candidates.claim?'claim':'match';
  const late=req.kind==='late_first_turn';
  const prepared=prepareSubmission(req,{...base,operation_id:id(late?'late':'initial'),ticket_key:selected.ticket_key,source:late?'late_repair':source,from_turn:1,to_turn:late?2:null,evidence:{...selected.evidence,certified:true,...(late?{first_turn:true}:{})}},opts);
  if(prepared.outcome!=='ok') return prepared;
  const result=bind(prepared.request,opts);
  return {outcome:result.outcome,action:late?'late_repair':'initial',result};
}
