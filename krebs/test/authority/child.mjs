// A separate OS process for the crash, race and publisher vectors. Usage:
//   node child.mjs '<json job>'
// job: {op: "mutate"|"close"|"publish", opts, req, barrier?, hook?, signalFile?,
//       emitLog?, failRevision?, emitDelayMs?, killAfterEmit?, leaseMs?}
// Prints the response as one JSON line. Hooks kill the process with SIGKILL at
// the named point, which is a real crash: no finally blocks, no ROLLBACK.

import { existsSync, appendFileSync, writeFileSync } from "node:fs";
import * as A from "../../lineage/index.mjs";

const job = JSON.parse(process.argv[2]);
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

if (job.barrier) {
  const start = Date.now();
  while (!existsSync(job.barrier)) {
    if (Date.now() - start > 15_000) process.exit(9);
    sleep(2);
  }
}

const hooks = {};
if (job.hook === "kill-before-commit") hooks.beforeCommit = () => process.kill(process.pid, "SIGKILL");
if (job.hook === "kill-after-commit") hooks.afterCommit = () => process.kill(process.pid, "SIGKILL");
if (job.hook === "hold-before-commit") {
  hooks.beforeCommit = () => {
    writeFileSync(job.signalFile, "holding");
    sleep(job.holdMs ?? 800);
  };
}

const opts = { ...job.opts, hooks };
let out;
if (job.op === "mutate") out = A.mutate(job.req, opts);
else if (job.op === "close") out = A.close(job.req, opts);
else if (job.op === "publish") {
  const emit = async (row) => {
    if (job.emitDelayMs) await new Promise((r) => setTimeout(r, job.emitDelayMs));
    if (row.revision === job.failRevision) return { ok: false, detail: "injected failure" };
    appendFileSync(job.emitLog, JSON.stringify({ id: row.event_id, revision: row.revision, type: row.type, pid: process.pid }) + "\n");
    if (job.killAfterEmit) process.kill(process.pid, "SIGKILL");
    return { ok: true };
  };
  out = await A.publish({}, { ...opts, emit, leaseMs: job.leaseMs });
}
process.stdout.write(JSON.stringify(out) + "\n");
