// The outbox publisher (contract krebs-i19-authority/3, section 4, Delivery).
//
// Only the holder of publisher_lease publishes. A publisher takes or renews
// the 60 s lease inside BEGIN IMMEDIATE; any other process that finds a live
// lease returns at once. Within a workspace rows go out in revision order and
// the publisher stops at the first failed row, so revision 11 is never sent
// before revision 10. Delivery is at least once: a crash after the ack and
// before published_at is written resends that row, which consumers drop by id.

import { spawn } from "node:child_process";
import { hostname } from "node:os";
import { randomUUID } from "node:crypto";

export const LEASE_MS = 60_000;

export function newHolder() {
  return `${hostname()}:${process.pid}:${randomUUID().slice(0, 8)}`;
}

function tx(db, fn) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const out = fn();
    db.exec("COMMIT");
    return out;
  } catch (err) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // already rolled back
    }
    throw err;
  }
}

/** Take or renew the lease. Returns {held: true} or {held: false, holder, expires_at}. */
export function takeLease(db, holder, nowMs, leaseMs = LEASE_MS) {
  return tx(db, () => {
    const row = db.prepare("SELECT holder, expires_at FROM publisher_lease WHERE id = 1").get();
    if (row && row.holder !== holder && Date.parse(row.expires_at) > nowMs) return { held: false, holder: row.holder, expires_at: row.expires_at };
    const expires = new Date(nowMs + leaseMs).toISOString();
    db.prepare("INSERT INTO publisher_lease (id, holder, expires_at) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET holder = excluded.holder, expires_at = excluded.expires_at").run(holder, expires);
    return { held: true, holder, expires_at: expires };
  });
}

export function releaseLease(db, holder) {
  tx(db, () => db.prepare("DELETE FROM publisher_lease WHERE id = 1 AND holder = ?").run(holder));
}

/**
 * Send unpublished outbox rows through `emit(row)` (async; resolves on ack,
 * rejects or returns {ok:false} on failure). Returns {status, sent, failed[]}.
 */
export async function publishOutbox(db, { emit, holder = newHolder(), now = () => Date.now(), leaseMs = LEASE_MS, limit = 1000 } = {}) {
  const lease = takeLease(db, holder, now(), leaseMs);
  if (!lease.held) return { status: "leased", holder: lease.holder, expires_at: lease.expires_at, sent: 0, failed: [] };
  const sent = [];
  const failed = [];
  let lost = false;
  try {
    const rows = db.prepare("SELECT event_id, type, subject, ordering_key, payload, workspace_key, revision FROM outbox WHERE published_at IS NULL ORDER BY workspace_key, revision, rowid LIMIT ?").all(limit);
    const stopped = new Set();
    for (const row of rows) {
      if (stopped.has(row.workspace_key)) continue;
      if (!takeLease(db, holder, now(), leaseMs).held) {
        lost = true;
        break;
      }
      let ok = false;
      let detail = null;
      try {
        const r = await emit({ ...row, payload: JSON.parse(row.payload) });
        ok = r === undefined || r === true || r?.ok === true;
        if (!ok) detail = r?.detail ?? "emit refused";
      } catch (err) {
        detail = String(err?.message ?? err).slice(0, 300);
      }
      if (!ok) {
        failed.push({ event_id: row.event_id, workspace_key: row.workspace_key, revision: row.revision, detail });
        stopped.add(row.workspace_key);
        continue;
      }
      tx(db, () => db.prepare("UPDATE outbox SET published_at = ? WHERE event_id = ? AND published_at IS NULL").run(new Date(now()).toISOString(), row.event_id));
      sent.push(row.event_id);
    }
  } finally {
    if (!lost) releaseLease(db, holder);
  }
  return { status: lost ? "lease_lost" : failed.length ? "stopped" : "ok", sent: sent.length, sent_ids: sent, failed };
}

/**
 * The default emitter: `bb-emit --strict --ack` with the row's id, type,
 * ordering key and correlation. Until BB-97 registers the `ticket` domain the
 * strict validator refuses these, so rows stay unpublished; that is expected.
 */
export function bbEmitter({ command = process.env.KREBS_BB_EMIT || "bb-emit", timeoutMs = 20_000 } = {}) {
  return (row) =>
    new Promise((resolve) => {
      const p = row.payload;
      const args = ["--type", row.type, "--id", row.event_id, "--ordering-key", row.ordering_key, "--correlation", p.correlationid, "--data", JSON.stringify(p.data), "--producer", "krebs", "--source", "krebs.authority", "--strict", "--ack"];
      if (p.causationid) args.push("--causation", p.causationid);
      if (p.actor?.id) args.push("--actor-type", p.actor.type ?? "agent", "--actor-id", p.actor.id);
      let stderr = "";
      let child;
      try {
        child = spawn(command, args, { stdio: ["ignore", "ignore", "pipe"] });
      } catch (err) {
        resolve({ ok: false, detail: String(err?.message ?? err) });
        return;
      }
      const timer = setTimeout(() => child.kill("SIGTERM"), timeoutMs);
      child.stderr.on("data", (d) => {
        stderr += d;
      });
      child.on("error", (err) => {
        clearTimeout(timer);
        resolve({ ok: false, detail: String(err?.message ?? err) });
      });
      child.on("close", (code) => {
        clearTimeout(timer);
        resolve(code === 0 ? { ok: true } : { ok: false, detail: `bb-emit exit ${code}: ${stderr.trim().split("\n").pop() ?? ""}`.slice(0, 300) });
      });
    });
}
