// EXPERIMENTAL / REJECTED: journal joins are diagnostics, NOT owner authority.
// No public entry point loads this module. Runtime ownership and role/lease
// acceptance must come from the maintained runtime interface, not process env.
import { DatabaseSync } from "node:sqlite";
import { homedir } from "node:os";
import { join } from "node:path";
import { hash } from "./schema.mjs";

const safeName = (s) => typeof s === "string" && /^[a-zA-Z0-9_-]+$/.test(s);
export function nativeStores(profile) {
  if (!safeName(profile)) throw new Error("invalid native profile");
  const root = join(homedir(), ".hermes");
  return { sessions: join(root, "profiles", profile, "state.db"), gateway: join(root, "bloodbank-hermes-gateway-state.sqlite3") };
}
function read(path, fn) {
  const db = new DatabaseSync(path, { readOnly: true, timeout: 2000 });
  try { db.exec("PRAGMA query_only=ON; BEGIN"); return fn(db); }
  finally { db.close(); }
}
export function gatewayRun(profile, commandId, ticket, env = process.env) {
  return read(nativeStores(profile, env).gateway, (db) => {
    const row = db.prepare("SELECT command_id, envelope_digest, profile, state, outcome, started_events, created_at FROM executions WHERE command_id=?").get(commandId);
    if (!row || row.profile !== profile || !["started", "completed"].includes(row.state) || (row.state === "completed" && row.outcome !== "success")) throw new Error("native dispatch run unavailable or unsuccessful");
    const started = JSON.parse(row.started_events);
    const starts = started.filter((e) => e.service === "bloodbank-hermes-gateway" && e.type === "bloodbank.agent.invocation.started" && e.data?.command_id === commandId);
    if (starts.length !== 1) throw new Error("native dispatch start is ambiguous");
    const event = starts[0], c = event.data.context;
    if (event.data.target_agent_id !== ticket.scope || event.data.profile_name !== profile || c?.dispatcher !== "krebs-tick" || c.reason !== "ticket-delegation" || c.ticket_id !== ticket.ticket || c.ticket_key !== ticket.ref || c.board_id !== ticket.board || c.workspace !== ticket.workspace || !c.dispatch_id) throw new Error("native dispatch identity disagrees");
    return { commandId, dispatchId: c.dispatch_id, envelopeDigest: row.envelope_digest, startedEvent: event.id, correlationId: event.correlationid, createdAt: row.created_at, profile, state: row.state };
  });
}
function generation(row, requested) {
  if (!row || row.runtime_generation !== requested) throw new Error("native session generation changed");
}
export function supervisedEvidence(profile, run, ticket, declaration, { accepting = false, env = process.env } = {}) {
  if (accepting) throw new Error("native execution ownership is unavailable: environment is routing context only");
  return read(nativeStores(profile, env).sessions, (db) => {
    const supervisor = db.prepare("SELECT * FROM sessions WHERE id=?").get(declaration.supervisor.session);
    generation(supervisor, declaration.supervisor.generation);
    if (supervisor.parent_session_id || supervisor.source !== "bloodbank" || supervisor.chat_id !== `bloodbank:${run.correlationId}:${run.commandId}` || supervisor.profile_name !== profile || !Number.isFinite(supervisor.started_at) || supervisor.started_at < Date.parse(run.createdAt) / 1000 - 2) throw new Error("handoff is not the dispatched native supervisor");
    if (accepting && (supervisor.ended_at !== null || env.HERMES_SESSION_ID !== supervisor.id || env.HERMES_SESSION_MESSAGE_ID !== run.commandId || env.HERMES_SESSION_PROFILE !== profile)) throw new Error("only the current dispatched supervisor can accept handoff");
    const inspect = (evidence, kind) => {
      const row = db.prepare("SELECT * FROM sessions WHERE id=?").get(evidence.session);
      generation(row, evidence.generation);
      if (row.parent_session_id !== supervisor.id || row.source !== "subagent" || row.ended_at === null) throw new Error("worker/reviewer is not a finished supervised child");
      const final = db.prepare("SELECT content, tool_calls, finish_reason FROM messages WHERE session_id=? AND role='assistant' AND active=1 ORDER BY id DESC LIMIT 1").get(row.id);
      if (!final?.content || final.tool_calls && final.tool_calls !== "[]" || final.finish_reason !== "stop") throw new Error("native child final result unavailable");
      const bytes = Buffer.from(final.content);
      if (hash(bytes) !== evidence.sha256) throw new Error("native child final digest disagrees");
      const result = JSON.parse(final.content);
      if (result.schema !== `krebs.delivery.${kind}.v1` || result.complete !== true || result.material !== declaration.material) throw new Error("native child did not attest the exact exhaustive handoff material");
      if (kind === "review" && result.verdict !== "accepted") throw new Error("independent review did not accept this exact material");
      return { session: row.id, generation: row.runtime_generation, sha256: evidence.sha256 };
    };
    const workers = declaration.workers.map((w) => inspect(w, "worker-result"));
    const reviews = declaration.reviews.map((r) => inspect(r, "review"));
    const ids = [...workers, ...reviews].map((r) => r.session);
    if (!workers.length || !reviews.length || new Set(ids).size !== ids.length) throw new Error("handoff requires disjoint supervised worker and independent reviewer evidence");
    const children = db.prepare("SELECT id, ended_at FROM sessions WHERE parent_session_id=?").all(supervisor.id);
    if (children.some((child) => child.ended_at === null || !ids.includes(child.id)) || children.length !== ids.length) throw new Error("supervised child inventory incomplete or still live");
    // This is an exact run/session closure, NOT an exhaustive host worker/lease inventory.
    return { supervisor: declaration.supervisor, workers, reviews, run: { ...run, state: undefined }, ticket: ticket.ticket };
  });
}
