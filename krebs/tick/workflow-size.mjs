#!/usr/bin/env node
// Own-work points are stored by Pilot; workflow sizes are runner-only budgets.
import { spawnSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ownWorkPoints } from "./triage-size.mjs";

export function sizeMain(argv, { spawn = spawnSync, output = console } = {}) {
  const json = argv.includes("--json");
  if (argv.includes("--help") || argv.includes("-h")) {
    output.log("usage: krebs size REF [1|2|3|5|8|13|21 [--if-unset]] [--json]");
    return 0;
  }
  const positional = argv.filter(a => !a.startsWith("--"));
  if (positional.length < 1 || positional.length > 2 || argv.some(a => a.startsWith("--") && !["--json", "--if-unset"].includes(a)) || (positional.length === 1 && argv.includes("--if-unset"))) {
    output.error("usage: krebs size REF [1|2|3|5|8|13|21 [--if-unset]] [--json]");
    return 2;
  }
  if (positional.length === 2) {
    const v = positional[1];
    const parsed = ownWorkPoints(/^(1|2|3|5|8|13|21)$/.test(v) ? Number(v) : v);
    if (parsed.status !== "set") {
      if (json) output.log(JSON.stringify({ ok: false, code: "bad_points", error: parsed.error }));
      else output.error(parsed.error);
      return 1;
    }
  }
  const args = ["estimate", ...positional, ...(argv.includes("--if-unset") ? ["--if-unset"] : []), "--json"];
  const r = spawn(process.env.TRIAGE_PX_BIN || "px", args, { encoding: "utf8", timeout: 180000, maxBuffer: 32 * 1024 * 1024 });
  let doc;
  try { doc = JSON.parse(r.stdout); } catch { output.error(String(r.stderr || r.error || "Pilot returned invalid output")); return 1; }
  if (r.status !== 0 || r.signal || r.error || !doc.ok) {
    if (json) output.log(JSON.stringify(doc)); else output.error(doc.error || "Pilot estimate failed");
    return 1;
  }
  const w = doc.own_work;
  if (!w || !["set", "unset", "unknown"].includes(w.status) || (w.status === "set" && ownWorkPoints(w.points).status !== "set")) {
    output.error("Pilot returned invalid own-work state"); return 1;
  }
  const warning = w.status === "set" && w.points === 21 ? "21 points: consider splitting the work" : null;
  if (json) output.log(JSON.stringify({ ...doc, warning }));
  else output.log(`${doc.estimate?.ref ?? positional[0]}  points: ${w.status === "set" ? w.points : w.status}${warning ? `  ${warning}` : ""}`);
  return 0;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = sizeMain(process.argv.slice(2));
