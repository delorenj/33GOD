// `krebs authority <verb> --json`: request JSON on stdin, response JSON on
// stdout (contract krebs-i19-authority/3, section 3). Exit codes: 0 ok,
// 3 refused or conflict, 4 unknown, 2 bad request, 1 internal error.

import { existsSync, readFileSync } from "node:fs";
import { VERBS, exitCodeFor, mutateDetailed, publish } from "./index.mjs";
import { defaultDbPath } from "./store.mjs";
import { bindDetailed, binding } from "../binding/index.mjs";
import { sessionBind, sessionDirective, sessionEdge, sessionIntake, sessionShow } from "../binding/session.mjs";
import { startDetailed, startReceipt, startReconcile, startStatus } from "../start/index.mjs";
import { startBegin, startSettle } from "../start/external.mjs";
import { loadPlane } from "../tick/deps.mjs";

export const AUTHORITY_USAGE = `krebs authority: the I-19 lineage authority (contract krebs-i19-authority/3)

Usage: krebs authority <verb> [--json] [--db PATH] < request.json

Verbs (request JSON on stdin, response JSON on stdout):
  init          {workspace_key, operator_member_uuids?}     create the store / register a workspace;
                                                            mints a new incarnation after a restore
  mutate        {principal, operation_id, workspace_key, incarnation, expected_revision,
                 kind: create|reparent|root_claim|root_release|tombstone|alias, targets[1],
                 parent_key | parent{present,value}, ticket{project_uuid, origin, aliases[]}, alias,
                 evidence{source, ref, observed_at, actor_member_uuid}}
  operation     {principal, operation_id, payload_sha256}    the exact first response, conflict or unknown
  close         {principal, operation_id, payload_sha256}    durable "no" for an id with no row
  snapshot      {workspace_key, incarnation?, at: N|"latest", roots[]? | ticket_key?}
  project       [--rebuild]                                  rebuild Redis from authority cuts
  binding       {binding_key, turn: N|"current", as_of_binding_rev?} read a binding interval
  bind          {principal, operation_id, workspace_key, incarnation, binding_key, ticket_key,
                 source, predecessor_rev, from_turn, to_turn, evidence} append assertion
  session-intake     {schema, harness, native_session_id, session_incarnation, turn_seq, submitted_at, event_id,
                      origin_kind, prompt, board, parent, dispatch, command_id} one prompt of one session, as the
                     hook hub saw it: which ticket is it for? Krebs reads Plane, its journal and Jev itself;
                     {schema, harness, native_session_id, event_id, lookup: true} only reads the first answer
  session-edge       {schema, child, parent, observed_at, source, ref} who started a session
  session-bind       {schema, harness, native_session_id, request_id, ref + workspace_slug | skip,
                      directive_event_id?}                  what "px bind" asks for
  session-directive  {schema, harness, native_session_id, parent_ref?, workspace_slug?}
                                                            did the operator ask for a new ticket?
  session-show       {schema, harness, native_session_id}   the ticket of the session's newest turn
  start         {principal, operation_id, ticket_key, actor, to_state, provider_read, evidence?,
                 writer?, causation_id?}                    may this agent start this ticket? (section 6)
  start-receipt {operation_id, provider_receipt{writer_member_uuid, patch: applied|refused|unknown,
                 to_state_id?, issue{state}, activities[]}} what Plane did with a permitted start
  start-reconcile  the same request                         settle an open start, or change nothing
  start-begin   {schema, workspace_slug, board_uuid, issue_uuid, identifier, to_state_uuid,
                 writer_member_uuid, client, writer, request_id, also_writes?{labels[], assignees[]}}
                                                            a writer outside the tick asks before its PATCH;
                                                            Krebs reads Plane and names the actor itself
  start-settle  {schema, started, patch: applied|refused|unknown, writer_member_uuid?}
                                                            and says afterwards what became of it
  start-status  {}                                          the policy in force and the tallies so far
  publish       {}                                          send unpublished outbox rows (bb-emit --strict --ack)
  backup        {dest}                                      SQLite online backup (marked restore_pending)
  restore       {from}                                      restore a backup and mint a new incarnation
  payload-hash  <any request>                               payload_sha256 = sha256(canonical JSON minus principal)

Store: \${KREBS_STATE_DIR:-~/.local/state/krebs}/authority.sqlite3 (--db overrides). A committing
verb publishes the outbox before it exits (KREBS_AUTHORITY_PUBLISH=0 skips); krebs tick
publishes first thing too. Exit: 0 ok, 3 refused/conflict, 4 unknown, 2 bad request, 1 internal.`;

function readStdin() {
  if (process.stdin.isTTY) return "";
  try {
    return readFileSync(0, "utf8");
  } catch {
    return "";
  }
}

export async function authorityMain(args, { env = process.env, stdout = process.stdout, stderr = process.stderr } = {}) {
  const [verb, ...rest] = args;
  if (!verb || verb === "--help" || verb === "-h" || verb === "help") {
    stdout.write(`${AUTHORITY_USAGE}\n`);
    return 0;
  }
  const opts = { env };
  for (let i = 0; i < rest.length; i += 1) {
    const a = rest[i];
    if (a === "--json") continue;
    if (a === "--rebuild" && verb === "project") { opts.rebuild = true; continue; }
    if (a === "--db") {
      opts.dbPath = rest[++i];
      continue;
    }
    if (a === "--help" || a === "-h") {
      stdout.write(`${AUTHORITY_USAGE}\n`);
      return 0;
    }
    stdout.write(JSON.stringify({ outcome: "bad_request", reason: `unknown flag ${a}` }) + "\n");
    return 2;
  }
  const detailed = { mutate: mutateDetailed, bind: bindDetailed, start: startDetailed, "session-intake": sessionIntake, "session-edge": sessionEdge, "session-bind": sessionBind, "session-directive": sessionDirective, "session-show": sessionShow };
  const fn = detailed[verb] ?? { "start-begin": startBegin, "start-settle": startSettle }[verb] ?? ({ ...VERBS, binding, "start-receipt": startReceipt, "start-reconcile": startReconcile, "start-status": startStatus })[verb];
  if (!fn) {
    stdout.write(JSON.stringify({ outcome: "bad_request", reason: `unknown verb ${verb}; use krebs authority --help` }) + "\n");
    return 2;
  }
  let req = {};
  const raw = readStdin().trim();
  if (raw) {
    try {
      req = JSON.parse(raw);
    } catch (err) {
      stdout.write(JSON.stringify({ outcome: "bad_request", reason: `stdin is not JSON: ${String(err.message).slice(0, 200)}` }) + "\n");
      return 2;
    }
  }
  try {
    let response;
    let committed = false;
    if (verb === "start-begin" || verb === "start-settle") {
      response = await (verb === "start-begin" ? startBegin : startSettle)(req, opts, () => loadPlane(env));
      // After a permission the caller is waiting to write: its settle publishes the decision.
      committed = verb === "start-settle" || response.decision === "refused";
    } else if (detailed[verb]) {
      const d = await detailed[verb](req, opts, () => loadPlane(env));
      response = d.response ?? d;
      committed = Boolean(d.committed);
    } else {
      response = await fn(req, opts);
    }
    stdout.write(JSON.stringify(response) + "\n");
    if (committed && env.KREBS_AUTHORITY_PUBLISH !== "0") {
      try {
        const p = await publish({}, opts);
        if (p.status && p.status !== "ok" && p.status !== "leased") stderr.write(`krebs authority: publish ${p.status}${p.failed?.[0] ? `: ${p.failed[0].detail}` : ""}\n`);
      } catch (err) {
        stderr.write(`krebs authority: publish failed: ${String(err?.message ?? err).split("\n")[0]}\n`);
      }
    }
    return exitCodeFor(response);
  } catch (err) {
    stdout.write(JSON.stringify({ outcome: "internal_error", reason: String(err?.message ?? err).slice(0, 500) }) + "\n");
    return 1;
  }
}

/** krebs tick calls this first: publish pending outbox rows when an authority store exists. */
export async function publishIfPresent(env = process.env) {
  if (env.KREBS_AUTHORITY_PUBLISH === "0" || !existsSync(defaultDbPath(env))) return null;
  try {
    return await publish({}, { env });
  } catch {
    return null;
  }
}
