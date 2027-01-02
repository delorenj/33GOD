// Registering a ticket with its ancestors in the lineage, from a fresh Plane read. A start needs it
// (start/gate.mjs) and so does binding a session to a ticket (binding/session.mjs).

import { NS_KREBS, canonicalJson, uuid5 } from "../lineage/canonical.mjs";
import * as A from "../lineage/index.mjs";
import { originFromActivity } from "../lineage/reconcile.mjs";
import { activitiesOf } from "../tick/episode.mjs";
import { coveredByCutover } from "./index.mjs";

const MAX_DEPTH = 20;

export const idOf = (v) => (v && typeof v === "object" ? v.id : v) ?? null;
export const notFound = (err) => err?.status === 404;
export const message = (err) => (err instanceof Error ? err.message : String(err)).split("\n")[0].slice(0, 300);

/** A reason the authority could not decide. */
export class Undecided extends Error {}
export const undecided = (why) => {
  throw new Undecided(why);
};

/** The reads a decision needs, never from Pilot's caches. Test planes without the HTTP layer answer directly. */
export function reader(plane) {
  const http = typeof plane.request === "function" && typeof plane.boardUrl === "function";
  let member = null;
  return {
    writer: async () => (member ??= (await plane.me()).id),
    issue: (id, ws, board) => (http ? plane.request("GET", `${plane.boardUrl(ws, board)}/issues/${id}/?expand=estimate_point`) : plane.issue(id, ws, board)),
    rows: (ws, board) => (http ? plane.pages(`${plane.boardUrl(ws, board)}/issues/?fields=id,parent,state&per_page=100`, (url) => plane.request("GET", url)) : plane.issues({ ws, board })),
    activities: (id, ws, board) => activitiesOf(plane, id, ws, board),
  };
}

/**
 * `c` says where and as whom: {ws, board, identifier, info (storeInfo), workspace, principal, evidence, keyOf(id),
 * view(keys) -> {revision, incarnation, parents}}.
 */
export function createRegistrar({ read, policy, opts }) {
  /** One ticket and its parent, as Plane has them, in the authority. */
  async function ensure(raw, c) {
    const key = c.keyOf(raw.id);
    const parentKey = idOf(raw.parent) ? c.keyOf(idOf(raw.parent)) : null;
    let activity = null;
    for (let attempt = 0; attempt < 4; attempt++) {
      const view = c.view([key]);
      const registered = Object.hasOwn(view.parents, key);
      if (registered && view.parents[key] === parentKey) return;
      if (!registered && coveredByCutover(policy, raw.created_at)) undecided("ticket_not_registered");
      const base = { principal: c.principal, operation_id: null, workspace_key: c.workspace, incarnation: view.incarnation, expected_revision: view.revision, targets: [key] };
      let req;
      if (registered) {
        req = { ...base, kind: "reparent", parent_key: parentKey, evidence: c.evidence };
      } else {
        // Only an enrolled agent member proves an origin here. The operator's member also signs px and Krebs
        // writes, so it never makes a ticket `human`.
        activity ??= originFromActivity(await read.activities(raw.id, c.ws, c.board), { agentMembers: Object.values(c.info.identities) });
        const evidence = activity.origin_evidence;
        req = { ...base, kind: "create", parent_key: parentKey, evidence: evidence ?? c.evidence, ticket: { project_uuid: c.board, origin: activity.origin, origin_evidence: evidence, aliases: c.identifier && raw.sequence_id ? [`${c.identifier}-${raw.sequence_id}`] : [] } };
      }
      req.operation_id = uuid5(NS_KREBS, `start.register:${view.incarnation}:${view.revision}:${canonicalJson({ ...req, principal: null })}`);
      const res = A.mutate(req, opts);
      if (res.outcome !== "committed" && !["stale_revision", "duplicate_ticket", "no_change"].includes(res.reason)) undecided(`register: ${res.reason ?? res.outcome}`);
    }
    undecided("register: the lineage kept moving");
  }

  /** The chain above an issue, nearest first. */
  async function chainOf(raw, c) {
    const chain = [];
    for (let id = idOf(raw.parent); id; id = idOf(chain.at(-1).parent)) {
      if (chain.length >= MAX_DEPTH) undecided("ancestors deeper than 20, or a cycle");
      chain.push(await read.issue(id, c.ws, c.board));
    }
    return chain;
  }

  async function ensureFamily(raw, c) {
    const chain = await chainOf(raw, c);
    for (const a of [...chain].reverse()) await ensure(a, c);
    await ensure(raw, c);
    return chain;
  }

  return { ensure, chainOf, ensureFamily };
}
