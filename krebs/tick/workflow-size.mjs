#!/usr/bin/env node
// krebs size: read or write a ticket's workflow size (XS, S, M, L, XL).
//
//   krebs size REF [SIZE [--if-unset] [-m BASIS]] [--json]     (from the bound repo)
//
// The size picks the triage workflow and its budget. It is not an effort estimate: since
// PX-57 `px estimate` writes own-work points (1, 2, 3, 5, 8, 13, 21) and refuses t-shirt
// sizes, so Krebs writes its own size here. Until 33GOD-206 gives the workflow size its own
// home, it is still stored in the board's t-shirt estimate scheme, through Pilot's library
// (setSizeProvisioning, the row-locked compare-and-set), never a copy of it. The --json
// receipt is the one `px estimate REF SIZE` printed before PX-57.

import { parseArgs } from "node:util";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { realpathSync } from "node:fs";
import { pilotDir } from "./deps.mjs";

async function loadPilot(env = process.env) {
  const load = (...path) => import(pathToFileURL(join(pilotDir(env), "src", ...path)).href);
  const [{ loadConfig, requireBoard }, { openBoard, providerName }, { SIZES, runEstimateAdmin, setSizeProvisioning, sizeOf }] =
    await Promise.all([load("config.js"), load("providers", "index.js"), load("estimates.js")]);
  return { loadConfig, requireBoard, openBoard, providerName, SIZES, runEstimateAdmin, setSizeProvisioning, sizeOf };
}

const refusal = (code, message) => Object.assign(new Error(message), { code });

/** Read (no size) or write one ticket's workflow size; returns the receipt document. */
export async function workflowSize({ ref, size, ifUnset = false, message }, { pilot } = {}) {
  const p = pilot ?? (await loadPilot());
  const value = size === undefined ? null : String(size).trim().toUpperCase();
  if (value !== null && !p.SIZES.includes(value)) throw refusal("bad_size", `size must be one of ${p.SIZES.join(", ")}, got ${size}`);
  const cfg = p.loadConfig({});
  if (p.providerName(cfg) !== "plane") throw refusal("unsupported_provider", "krebs size runs on Plane boards");
  p.requireBoard(cfg);
  const board = p.openBoard(cfg);
  const issue = await board.resolveRef(ref, { purpose: value === null ? "read" : "write" });
  const base = { ref: board.ref(issue), id: issue.id, name: issue.name, url: board.url(issue) };
  const issueUrl = `${board.plane.boardUrl()}/issues/${issue.id}/`;
  if (value === null) return { ok: true, estimate: { ...base, ...p.sizeOf(await board.plane.get(`${issueUrl}?expand=estimate_point`)) } };

  const me = await board.me().catch(() => null);
  const result = p.setSizeProvisioning({
    op: "set", workspace: cfg.workspace, board: cfg.board, issue: issue.id, value,
    if_unset: Boolean(ifUnset), actor_id: me?.id ?? null, origin: "krebs",
  }, p.runEstimateAdmin);
  if (result.changed) board.plane.recentDrop?.(issueUrl); // the bridge bypassed the client's read cache
  // A comment that fails after the write throws: the caller sees an unconfirmed write, not a success.
  const posted = result.changed && message ? await board.comment(issue, message) : null;
  return { ok: true, estimate: {
    ...base, size: result.size ?? null, previous: result.previous ?? null, estimate_point: result.estimate_point ?? null,
    changed: Boolean(result.changed), reason: result.reason ?? null, if_unset: Boolean(ifUnset), comment_id: posted?.id ?? null,
    ...(result.provisioned ? { scheme_provisioned: result.provisioned } : {}),
  } };
}

export async function sizeMain(argv, deps = {}) {
  let json = argv.includes("--json");
  try {
    const { values, positionals } = parseArgs({ args: argv, allowPositionals: true, strict: true, options: {
      "if-unset": { type: "boolean" }, message: { type: "string", short: "m" }, json: { type: "boolean" }, help: { type: "boolean", short: "h" },
    } });
    json = Boolean(values.json);
    if (values.help) {
      console.log("usage: krebs size REF [XS|S|M|L|XL [--if-unset] [-m BASIS]] [--json]");
      return 0;
    }
    if (positionals.length < 1 || positionals.length > 2) throw refusal("usage", "usage: krebs size REF [XS|S|M|L|XL [--if-unset] [-m BASIS]] [--json]");
    const doc = await workflowSize({ ref: positionals[0], size: positionals[1], ifUnset: values["if-unset"], message: values.message }, deps);
    const e = doc.estimate;
    console.log(json ? JSON.stringify(doc) : `${e.ref}  workflow size: ${e.size ?? (e.status === "unknown" ? "unknown" : "none")}${e.changed === false ? ` (${e.reason})` : ""}\n  ${e.name}`);
    return 0;
  } catch (err) {
    if (json) console.log(JSON.stringify({ ok: false, code: err.code ?? null, error: err.message }));
    else console.error(`krebs size: ${err.message}`);
    return err.code === "usage" || String(err.code).startsWith("ERR_PARSE_ARGS") ? 2 : 1;
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await sizeMain(process.argv.slice(2));
