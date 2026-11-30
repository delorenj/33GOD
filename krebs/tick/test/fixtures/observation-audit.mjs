// Test-only preload: observes and refuses effect subprocess/network/turn/model paths.
import * as module from "node:module";
import { appendFileSync } from "node:fs";
const require = module.createRequire(import.meta.url);
const cp = require("node:child_process");
const record = (event) => appendFileSync(process.env.KREBS_OBSERVATION_AUDIT, JSON.stringify(event) + "\n");
record({ kind: "start", pid: process.pid });
module.registerHooks({
  load(url, context, nextLoad) {
    if (url.includes("/tick/delivery/")) {
      record({ kind: "delivery-module", url });
      if (!url.endsWith("/delivery/observations.mjs")) throw new Error("public observation CLI loaded a dark completion module");
    }
    return nextLoad(url, context);
  },
});
for (const method of ["spawn", "spawnSync", "exec", "execSync", "execFile", "execFileSync", "fork"]) {
  const original = cp[method];
  cp[method] = function (bin, args, ...rest) {
    const verb = Array.isArray(args) && args[0] === "--no-optional-locks" && args[1] === "-C" ? args[3] : null;
    const allowed = method === "spawnSync" && bin === "git" && ["rev-parse", "cat-file", "config"].includes(verb);
    record({ kind: allowed ? "git-read" : "effect-process", method, bin: String(bin), args });
    if (!allowed) throw new Error("observation intake attempted an effect/LLM/turn process");
    return original.call(this, bin, args, ...rest);
  };
}
for (const name of ["node:http", "node:https", "node:net", "node:tls"]) {
  const api = require(name);
  for (const method of ["request", "get", "connect", "createConnection"]) if (typeof api[method] === "function") api[method] = () => { record({ kind: "network", name, method }); throw new Error("observation intake attempted network"); };
}
globalThis.fetch = () => { record({ kind: "network", method: "fetch" }); throw new Error("observation intake attempted fetch"); };
module.syncBuiltinESMExports();
