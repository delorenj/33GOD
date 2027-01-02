// The tick's side of the start decision: read Plane fresh, register the ticket's
// family with the authority, ask, and later say what Plane did with the answer.
//
// Before the cutover (start/policy.json) an authority that cannot answer does not
// stop a dispatch: decide() answers {proceed: true, undecided: why}. From the
// cutover it holds. A refusal (held, in flight, children that differ) always holds.

import { NS_KREBS, sha256Hex, canonicalJson, uuid5 } from "../lineage/canonical.mjs";
import * as A from "../lineage/index.mjs";
import { originFromActivity } from "../lineage/reconcile.mjs";
import { activitiesOf } from "../tick/episode.mjs";
import { RELAY_AGENT, SETTLE_MS, coveredByCutover, cutoverInForce, holdDone, holdsDue, lineageView, openStarts, recordNativeStarts, start, startPolicy, startReceipt, startReconcile, startsSince, unwatched } from "./index.mjs";

export const WRITER = "krebs-tick";
/** The label the tick writes in the same PATCH as the state. */
const WORKING = "agent:working";
const MAX_DEPTH = 20;
/** Activity lists read per board per tick while looking for native starts; the rest wait for the next one. */
export const NATIVE_READ_CAP = 20;
/** Plane logs an edit a moment after making it, so a ticket's activity is read once the ticket has been quiet this long. */
const QUIET_MS = 60_000;

const idOf = (v) => (v && typeof v === "object" ? v.id : v) ?? null;
const idsOf = (list) => (list ?? []).map(idOf).filter(Boolean);
const message = (err) => (err instanceof Error ? err.message : String(err)).split("\n")[0].slice(0, 300);
const notFound = (err) => err?.status === 404;
const newest = (rows) => rows.reduce((at, r) => (at === "" || Date.parse(r.created_at) > Date.parse(at) ? r.created_at : at), "");

/** A reason the authority could not decide. */
class Undecided extends Error {}
const undecided = (why) => {
  throw new Undecided(why);
};

/** The reads a start needs, never from Pilot's caches. Test planes without the HTTP layer answer directly. */
function reader(plane) {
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
 * opts: the authority options (dbPath, hostId, registry, operators, policy, now).
 * publish: sends the authority outbox (default: A.publish with opts).
 */
export function createStartGate({ plane, opts = {}, publish = () => A.publish({}, opts), pause = (ms) => new Promise((r) => setTimeout(r, ms)), flushMs = 10_000 } = {}) {
  const read = reader(plane);
  const policy = startPolicy(opts);
  const now = () => (opts.now ? opts.now() : new Date());
  let flushing = Promise.resolve();

  const relay = (info) => ({ agent_id: RELAY_AGENT, plane_member_uuid: info.identities[RELAY_AGENT] ?? undecided(`${RELAY_AGENT} has no enrolled member`) });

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

  /** Register the ticket with its ancestors and children, and read back what the decision needs. */
  async function prepare({ ws, board, identifier, ticket, agentId, labelName, stateName, ref, source }) {
    const info = A.storeInfo(opts);
    if (info.outcome !== "ok") undecided(info.reason);
    const first = await read.issue(ticket.id, ws, board);
    const workspace = `plane:${idOf(first.workspace)}`;
    if (!Object.hasOwn(info.heads, workspace)) undecided("workspace_not_registered");
    const principal = relay(info);
    const c = {
      ws, board, identifier, info, workspace, principal,
      keyOf: (id) => `${workspace}:${id}`,
      evidence: { source, ref, observed_at: now().toISOString(), actor_member_uuid: principal.plane_member_uuid },
      view: (keys = []) => {
        const v = lineageView({ workspace_key: workspace, ticket_key: `${workspace}:${ticket.id}`, keys, actor: agentId }, opts);
        return v.outcome === "ok" ? v : undecided(v.reason);
      },
    };
    await ensureFamily(first, c);
    const children = new Map((await read.rows(ws, board)).filter((r) => idOf(r.parent) === ticket.id).map((r) => [c.keyOf(r.id), r]));
    for (const row of children.values()) {
      if (!Object.hasOwn(c.view([c.keyOf(row.id)]).parents, c.keyOf(row.id))) await ensure(await read.issue(row.id, ws, board), c);
      else await ensure(row, c);
    }
    // A child the authority has and the board listing does not: moved, archived or deleted.
    for (const key of c.view().children.filter((k) => !children.has(k))) {
      let raw;
      try {
        raw = await read.issue(key.split(":")[2], ws, board);
      } catch (err) {
        if (!notFound(err)) throw err;
        const v = c.view();
        const req = { principal, workspace_key: workspace, incarnation: v.incarnation, expected_revision: v.revision, kind: "tombstone", targets: [key], evidence: c.evidence };
        A.mutate({ ...req, operation_id: uuid5(NS_KREBS, `start.tombstone:${v.incarnation}:${v.revision}:${key}:${ref}`) }, opts);
        continue;
      }
      if (idOf(raw.parent) === ticket.id) children.set(key, raw);
      else await ensureFamily(raw, c);
    }
    const activities = await read.activities(ticket.id, ws, board);
    // Last, so the version decided on is the newest one read. Its ancestors are read again for their holds.
    const issue = await read.issue(ticket.id, ws, board);
    const chain = await chainOf(issue, c);
    const view = c.view();
    const facts = (raw) => ({ ticket_key: c.keyOf(raw.id), updated_at: raw.updated_at, labels: idsOf(raw.labels).map(labelName).sort(), assignees: idsOf(raw.assignees).sort() });
    return {
      principal,
      evidence: c.evidence,
      settled: view.settled,
      lineage: { children: view.children, ...view.people },
      provider_read: {
        lineage_revision: view.revision,
        issue: { ...facts(issue), created_at: issue.created_at, state: stateName(idOf(issue.state)), estimate_point: issue.estimate_point?.value ?? idOf(issue.estimate_point) },
        children: [...children].map(([ticket_key, r]) => ({ ticket_key, state: stateName(idOf(r.state)) })),
        ancestors: chain.map(facts),
        last_activity_at: newest(activities) || null,
        read_at: now().toISOString(),
      },
    };
  }

  /**
   * May this ticket be started? {proceed, why?, undecided?, decision?, reasons?, started?, updatedAt?}.
   * `started` is what settle() needs after the PATCH; `updatedAt` is the ticket version decided on.
   *
   * The tick decides for its own PATCH. Another writer (start/external.mjs) also says who it is: `writer`,
   * `source` of the evidence, the member its PATCH carries, what else the PATCH writes, and the operation id of
   * each attempt. Without ticket.updatedAt any version may be decided on.
   */
  async function decide({ ws, board, identifier, ticket, agentId, dispatchId, commandId = null, toState, labelName, stateName, writer = WRITER, source = "krebs_tick", writerMember = null, alsoWrites = { labels: [WORKING], assignees: [] }, operationIdOf = null }) {
    try {
      let res, updatedAt;
      for (let attempt = 0; attempt < 2; attempt++) {
        const p = await prepare({ ws, board, identifier, ticket, agentId, labelName, stateName, ref: dispatchId, source });
        updatedAt = p.provider_read.issue.updated_at;
        if (ticket.updatedAt && updatedAt !== ticket.updatedAt) return { proceed: false, why: "changed while the start was being decided" };
        const ticketKey = p.provider_read.issue.ticket_key;
        // The same facts ask the same question: a refusal is stored and announced once, not once per tick.
        const { lineage_revision: _r, read_at: _t, last_activity_at: _a, ...facts } = p.provider_read;
        const operationId = operationIdOf?.(attempt) ?? uuid5(NS_KREBS, `start:${dispatchId}:${agentId}:${p.settled}:${policy.policy_rev}:${sha256Hex(canonicalJson({ facts, lineage: p.lineage }))}`);
        const expected = { to_state_id: toState.id, writer_member_uuid: writerMember ?? (await read.writer()), labels: alsoWrites.labels, assignees: alsoWrites.assignees };
        const req = { principal: p.principal, operation_id: operationId, ticket_key: ticketKey, actor: agentId, to_state: toState.name, writer, expected, causation_id: commandId, evidence: p.evidence, provider_read: p.provider_read };
        const stored = A.storedResult(operationId, p.principal, opts);
        res = stored?.decision === "refused" ? stored : start(req, opts);
        if (res.decision === "permitted") {
          flush();
          return { proceed: true, decision: "permitted", operationId, advisories: res.advisories, policyRev: res.policy_rev, updatedAt, started: { operationId, ws, board, ticketId: ticket.id, toStateId: toState.id, writerMember: expected.writer_member_uuid } };
        }
        if (!["stale_lineage", "children_mismatch"].includes(res.reason)) break;
      }
      if (res.decision !== "refused") undecided(res.reason);
      flush();
      return { proceed: false, decision: "refused", reasons: res.reasons, operationId: res.operation_id, policyRev: res.policy_rev, updatedAt, why: `start refused: ${res.reasons.join(", ")}` };
    } catch (err) {
      const why = message(err);
      if (cutoverInForce(policy, now().getTime())) return { proceed: false, why: `no start decision: ${why}` };
      return { proceed: true, undecided: why };
    }
  }

  /** What Plane shows for one start now, as a provider receipt. */
  async function receiptOf({ ws, board, ticketId, toStateId, writerMember = null }, patch) {
    const receipt = { writer_member_uuid: writerMember ?? (await read.writer()), patch, to_state_id: toStateId, issue: null, activities: null };
    if (patch === "refused") return receipt;
    try {
      const issue = await read.issue(ticketId, ws, board);
      receipt.issue = { state: idOf(issue.state), updated_at: issue.updated_at };
      receipt.activities = await read.activities(ticketId, ws, board);
    } catch (err) {
      if (!notFound(err)) return receipt;
      receipt.issue_missing = true;
    }
    return receipt;
  }

  /**
   * After the PATCH: settle the start if Plane's activity already proves it.
   * {provider_outcome, why, interleaved?, receipt?}. A start left `in_flight` is settled by a later sweep().
   * An interleaved one stays `in_flight` until the caller has held the ticket and says held().
   */
  async function settle(started, patch) {
    try {
      if (patch === "refused") return startReceipt({ operation_id: started.operationId, provider_receipt: await receiptOf(started, patch) }, opts);
      let res;
      for (let attempt = 0; attempt < 4; attempt++) {
        if (attempt) await pause(150);
        const provider_receipt = await receiptOf(started, patch);
        res = startReconcile({ operation_id: started.operationId, provider_receipt }, opts);
        if (res.why === "another_writer") {
          return { ...res, interleaved: res.other_fields, receipt: provider_receipt };
        }
        if (res.provider_outcome !== "in_flight") return res;
      }
      return res;
    } catch (err) {
      return { provider_outcome: "in_flight", why: message(err) };
    }
  }

  /** One open start, against what Plane shows now. */
  async function look(s, { ws, board, toStateId }) {
    const receipt = await receiptOf({ ws, board, ticketId: s.ticket_key.split(":")[2], toStateId: s.expected?.to_state_id ?? toStateId, writerMember: s.expected?.writer_member_uuid }, "unknown");
    return { receipt, res: startReconcile({ operation_id: s.operation_id, provider_receipt: receipt }, opts) };
  }

  /** Settle what Plane already proves about one ticket's open starts. A board no tick sweeps has only this. */
  async function settleOpen({ ws, board, ticketId }) {
    for (const s of openStarts({ project_uuid: board }, opts)) {
      if (s.ticket_key.split(":")[2] === ticketId && s.expected) await look(s, { ws, board });
    }
  }

  /**
   * The ticket of this park is held now. Only then is the start `unknown`, or the native start done with: a hold
   * that failed is asked for again by the next sweep. Returns the start's receipt, when the park is over a start.
   */
  function held({ operationId, receipt, ticketKey }) {
    if (ticketKey) return void holdDone(ticketKey, opts);
    return startReceipt({ operation_id: operationId, provider_receipt: receipt }, opts);
  }

  /**
   * One board's unfinished business: settle open starts, and record starts nobody asked about.
   * Returns {settled: [], parks: [{ticketId, reason, why}], native: [], warnings: []}. The caller holds each
   * park's ticket and passes the park to held().
   */
  async function sweep({ ws, board, lanes, tickets }) {
    const out = { settled: [], parks: [], native: [], warnings: [] };
    if (A.storeInfo(opts).outcome !== "ok") return out;
    for (const s of openStarts({ project_uuid: board }, opts)) {
      const ticketId = s.ticket_key.split(":")[2];
      try {
        const { receipt, res } = await look(s, { ws, board, toStateId: lanes.inProgress?.id });
        const overdue = now().getTime() - Date.parse(s.recorded_at) >= SETTLE_MS;
        if (res.provider_outcome === "in_flight" && (overdue || res.why === "another_writer")) {
          out.parks.push({ ticketId, operationId: s.operation_id, reason: "start_unproven", why: res.why, receipt });
        }
        if (res.provider_outcome !== s.provider_outcome) out.settled.push({ ticketId, operationId: s.operation_id, provider_outcome: res.provider_outcome, why: res.why });
      } catch (err) {
        out.warnings.push(`start ${s.operation_id} not settled: ${message(err)}`);
      }
    }
    try {
      await nativeStarts({ ws, board, lanes, tickets }, out);
      const laneOf = new Map(tickets.map((t) => [t.id, t.archived ? null : t.lane]));
      for (const { ticket_key: ticketKey, activity_id } of holdsDue(opts)) {
        const ticketId = ticketKey.split(":")[2];
        if (!laneOf.has(ticketId)) continue;
        if (laneOf.get(ticketId) === "started") out.parks.push({ ticketId, ticketKey, reason: "native_start", why: `no start decision (activity ${activity_id})` });
        else holdDone(ticketKey, opts);
      }
    } catch (err) {
      out.warnings.push(`native starts not read: ${message(err)}`);
    }
    return out;
  }

  async function nativeStarts({ ws, board, lanes, tickets }, out) {
    const since = startsSince(opts);
    if (!since) return;
    const started = tickets.filter((t) => t.lane === "started" && !t.archived && Date.parse(t.updatedAt) >= Date.parse(since) && now().getTime() - Date.parse(t.updatedAt) >= QUIET_MS);
    if (!started.length) return;
    const workspace = `plane:${idOf((await read.issue(started[0].id, ws, board)).workspace)}`;
    const states = [...lanes.groupOf].filter(([, group]) => group === "started").map(([id]) => id);
    const unread = unwatched(started.map((t) => ({ ticket_key: `${workspace}:${t.id}`, updated_at: t.updatedAt, id: t.id })), opts);
    for (const t of unread.slice(0, NATIVE_READ_CAP)) {
      const issue = await read.issue(t.id, ws, board);
      const activities = await read.activities(t.id, ws, board);
      for (const n of recordNativeStarts({ ticket_key: t.ticket_key, updated_at: t.updated_at, created_at: issue.created_at, activities, started_state_ids: states, since }, opts)) out.native.push({ ticketId: t.id, ...n });
    }
  }

  /** Send the outbox in the background, one sender at a time. */
  function flush() {
    flushing = flushing.then(publish).catch(() => null);
    return flushing;
  }

  /** Wait for what has been decided to reach the bus, but not for long: the tick goes on without it. */
  async function flushed(limitMs = flushMs) {
    let timer;
    await Promise.race([flushing, new Promise((r) => (timer = setTimeout(r, limitMs)))]);
    clearTimeout(timer);
  }

  return { policy, decide, settle, settleOpen, held, sweep, flushed };
}
