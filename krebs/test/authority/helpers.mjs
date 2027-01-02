// Shared fixtures for the lineage authority vectors (krebs-i19-authority/3,
// section 9). Every store is a throwaway SQLite file in a mkdtemp directory;
// nothing here touches ~/.local/state/krebs, production Redis or the bus.

import { mkdtempSync, writeFileSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { transact } from "../../binding/index.mjs";
import * as A from "../../lineage/index.mjs";

export { A };
export const WS = "plane:ws-33god";
export const OPERATOR_MEMBER = "member-operator";
export const AGENT = { agent_id: "grolf", plane_member_uuid: "member-grolf" };
export const OTHER_AGENT = { agent_id: "pilot-pm", plane_member_uuid: "member-pilot" };
export const REGISTRY = ["grolf", "pilot-pm", "33god-pm"];
export const RELAY = { agent_id: "33god-pm", plane_member_uuid: "member-relay" };
export const IDENTITIES = { grolf: "member-grolf", "pilot-pm": "member-pilot", "33god-pm": "member-relay" };
export const HOST = "host-big-chungus";
export const CHILD = fileURLToPath(new URL("./child.mjs", import.meta.url));

export const T = (name) => `${WS}:${name}`;
export const agentEvidence = (extra = {}) => ({ source: "plane_activity", ref: `act-${randomUUID().slice(0, 8)}`, observed_at: "2026-12-23T12:00:00Z", actor_member_uuid: AGENT.plane_member_uuid, ...extra });
export const operatorEvidence = (extra = {}) => agentEvidence({ actor_member_uuid: OPERATOR_MEMBER, ...extra });

/** A fresh authority with one workspace; m() commits against the tracked head. */
export function makeAuthority({ hostId = HOST } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "krebs-authority-"));
  const dbPath = join(dir, "authority.sqlite3");
  const opts = { dbPath, hostId, registry: REGISTRY, operators: [OPERATOR_MEMBER] };
  // enrolled identities come from the store (init's agent_identities), as in production
  const init = A.init({ workspace_key: WS, operator_member_uuids: [OPERATOR_MEMBER], agent_identities: IDENTITIES }, opts);
  const auth = {
    dir,
    dbPath,
    opts,
    incarnation: init.incarnation,
    rev: 0,
    request(kind, target, extra = {}) {
      return {
        principal: AGENT,
        operation_id: randomUUID(),
        workspace_key: WS,
        incarnation: auth.incarnation,
        expected_revision: auth.rev,
        kind,
        targets: [target],
        evidence: agentEvidence(),
        ...extra,
      };
    },
    send(req) {
      const r = A.mutate(req, opts);
      if (r.outcome === "committed") auth.rev = r.revision;
      return r;
    },
    m(kind, target, extra = {}) {
      return auth.send(auth.request(kind, target, extra));
    },
    create(name, parent = null, extra = {}) {
      const r = auth.m("create", T(name), { parent_key: parent ? T(parent) : null, ticket: { project_uuid: "proj-1", origin: "agent", ...(extra.ticket ?? {}) }, ...extra.req });
      if (r.outcome !== "committed") throw new Error(`create ${name}: ${JSON.stringify(r)}`);
      return r;
    },
    snap(at = "latest", extra = {}) {
      return A.snapshot({ workspace_key: WS, incarnation: auth.incarnation, at, ...extra }, opts);
    },
  };
  return auth;
}

/** Put turns of a binding key on record, as session intake does. */
export function observe(auth, key, ...turns) {
  const session = key.split(":").slice(0, -2).join(":");
  transact(auth.opts, (db, ctx) => {
    for (const n of turns) db.prepare("INSERT INTO binding_turn_fact VALUES (?, ?, ?, ?, ?, ?, ?)").run(key, n, session, new Date(Date.UTC(2027, 0, 2, 12, n)).toISOString(), `${key}#${n}`, "operator", ctx.incarnation);
  });
}

/** Bump a root to a given root_rev by creating throwaway children under it. */
export function bumpRoot(auth, root, targetRev) {
  let n = 0;
  for (;;) {
    const s = auth.snap("latest", { roots: [T(root)] });
    const cur = s.roots[0]?.root_rev ?? 0;
    if (cur >= targetRev) return;
    auth.create(`${root}-pad-${n++}`, root);
  }
}

export function members(snapshot) {
  const out = {};
  for (const r of snapshot.roots) for (const m of r.members) out[m.ticket_key] = { parent: m.parent_key, root: r.root_key };
  return out;
}

export function countRows(dbPath, table, where = "1=1", params = []) {
  return withDb(dbPath, (db) => db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`).get(...params).n);
}

export function withDb(dbPath, fn) {
  const db = new DatabaseSync(dbPath);
  try {
    return fn(db);
  } finally {
    db.close();
  }
}

/** Run child.mjs with a JSON job; resolves {code, signal, out}. */
export function runChild(job) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ["--no-warnings", CHILD, JSON.stringify(job)], { stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("close", (code, signal) => {
      let parsed = null;
      try {
        parsed = out.trim() ? JSON.parse(out.trim().split("\n").pop()) : null;
      } catch {
        parsed = null;
      }
      resolve({ code, signal, out: parsed, stderr: err });
    });
  });
}

export function release(barrier) {
  writeFileSync(barrier, "go");
}

export async function waitFor(path, timeoutMs = 10_000) {
  const start = Date.now();
  while (!existsSync(path)) {
    if (Date.now() - start > timeoutMs) throw new Error(`timed out waiting for ${path}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}

export const readLines = (path) => (existsSync(path) ? readFileSync(path, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
