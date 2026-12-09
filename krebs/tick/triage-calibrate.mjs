#!/usr/bin/env node
// Calibrate the pre-triage sizer against what triage actually cost.
//
//   node tick/triage-calibrate.mjs [--baseline FILE] [--limit N] [--no-jev] [--out FILE]
//
// Reads the baseline (one row per bloodbank triage session from the PM profiles'
// state.db: ref, tokens, calls; see `--baseline`), re-reads each ticket with px show,
// sizes it exactly as the runner would (Jev + structural floors, NO write), and prints:
//   - the per-ticket table: predicted size, source, Jev confidence, actual tokens, calls
//   - mean / median actual tokens per predicted size
//   - a confusion matrix of predicted size against the actual-cost quintile
//   - Spearman rank correlation of predicted size against actual tokens
//   - the projected tokens per session if each ticket ran at its size's budget
// Read-only: px show and one Jev call per ticket. The current description may already
// carry the triage's own write-up (leakage toward larger sizes); the report says so.

import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { SIZES, sizeTicket } from "./triage-size.mjs";
import { loadPolicy } from "./triage-policy.mjs";

const args = process.argv.slice(2);
const opt = (name, dflt) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : dflt;
};
const baselineFile = opt("baseline", join(homedir(), ".local/state/triage/baseline-2026-12-09.json"));
const limit = Number(opt("limit", "1000"));
const noJev = args.includes("--no-jev");
const out = opt("out", null);

const rows = JSON.parse(readFileSync(baselineFile, "utf8")).filter((r) => r.ref);
// One row per ticket: the most expensive session of that ref (a retry repeats the triage).
const byRef = new Map();
for (const r of rows) if (!byRef.has(r.ref) || byRef.get(r.ref).tokens < r.tokens) byRef.set(r.ref, r);
const picked = [...byRef.values()].sort((a, b) => b.started - a.started).slice(0, limit);

const policy = loadPolicy();
const table = [];
for (const r of picked) {
  let ticket;
  try {
    ticket = JSON.parse(execFileSync("px", ["show", r.ref, "--json"], { cwd: join(homedir(), "code/33GOD"), encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 60_000 })).ticket;
  } catch {
    table.push({ ref: r.ref, error: "unreadable", tokens: r.tokens, calls: r.calls });
    continue;
  }
  const s = await sizeTicket(ticket, { jev: noJev ? false : undefined });
  table.push({
    ref: r.ref, profile: r.profile, size: s.size, source: s.source, floor: s.floor,
    jev: s.jev?.size ?? null, conf: s.jev?.confidence ?? null, existing: ticket.size ?? null,
    chars: s.brief.descriptionLength, items: s.brief.acceptanceCount, children: s.brief.childCount,
    tokens: r.tokens, calls: r.calls, tool_calls: r.tool_calls,
  });
}

const ok = table.filter((t) => t.size);
const rank = (xs) => {
  const idx = xs.map((x, i) => [x, i]).sort((a, b) => a[0] - b[0]);
  const r = new Array(xs.length);
  for (let i = 0; i < idx.length;) {
    let j = i;
    while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
    for (let k = i; k <= j; k++) r[idx[k][1]] = (i + j) / 2 + 1;
    i = j + 1;
  }
  return r;
};
const spearman = (a, b) => {
  const ra = rank(a);
  const rb = rank(b);
  const n = a.length;
  const ma = ra.reduce((x, y) => x + y, 0) / n;
  const mb = rb.reduce((x, y) => x + y, 0) / n;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < n; i++) {
    num += (ra[i] - ma) * (rb[i] - mb);
    da += (ra[i] - ma) ** 2;
    db += (rb[i] - mb) ** 2;
  }
  return da && db ? num / Math.sqrt(da * db) : 0;
};
const rho = ok.length > 2 ? spearman(ok.map((t) => SIZES.indexOf(t.size)), ok.map((t) => t.tokens)) : null;
const sortedTokens = ok.map((t) => t.tokens).sort((a, b) => a - b);
const quint = (v) => {
  const below = sortedTokens.filter((x) => x < v).length;
  return Math.min(4, Math.floor((below / sortedTokens.length) * 5));
};
const matrix = SIZES.map(() => SIZES.map(() => 0));
for (const t of ok) matrix[SIZES.indexOf(t.size)][quint(t.tokens)]++;
const perSize = SIZES.map((s) => {
  const xs = ok.filter((t) => t.size === s).map((t) => t.tokens).sort((a, b) => a - b);
  return { size: s, n: xs.length, mean: xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null, median: xs.length ? xs[Math.floor(xs.length / 2)] : null, budget: policy.sizes[s].token_budget };
});
const actualMean = ok.length ? Math.round(ok.reduce((a, t) => a + t.tokens, 0) / ok.length) : 0;
const projectedMean = ok.length ? Math.round(ok.reduce((a, t) => a + policy.sizes[t.size].token_budget, 0) / ok.length) : 0;

const report = {
  baseline: baselineFile, tickets: table.length, sized: ok.length, policy: `${policy.version} ${policy.digest}`,
  spearman_size_vs_tokens: rho === null ? null : Number(rho.toFixed(3)),
  size_counts: Object.fromEntries(SIZES.map((s) => [s, ok.filter((t) => t.size === s).length])),
  per_size: perSize, actual_mean_tokens: actualMean, projected_mean_at_budget: projectedMean,
  confusion: { rows: "predicted size XS..XL", cols: "actual triage-cost quintile Q1(cheapest)..Q5", matrix },
  jev_used: ok.filter((t) => t.source !== "heuristic").length,
  caveat: "descriptions are read today, after triage rewrote many of them: the brief leaks the triage's own output toward larger sizes",
  table,
};
if (out) writeFileSync(out, JSON.stringify(report, null, 1));
const pad = (s, n) => String(s ?? "").padEnd(n);
console.log(`${pad("ref", 12)}${pad("size", 5)}${pad("src", 7)}${pad("jev", 9)}${pad("chars", 7)}${pad("items", 6)}${pad("kids", 5)}${pad("tokens", 11)}calls`);
for (const t of table) {
  console.log(t.error ? `${pad(t.ref, 12)}(${t.error})` : `${pad(t.ref, 12)}${pad(t.size, 5)}${pad(t.source === "heuristic" ? "heur" : "jev", 7)}${pad(t.jev ? `${t.jev} ${t.conf?.toFixed(2)}` : "-", 9)}${pad(t.chars, 7)}${pad(t.items, 6)}${pad(t.children, 5)}${pad(t.tokens.toLocaleString(), 11)}${t.calls}`);
}
console.log("\nper predicted size (actual tokens of the old one-size triage):");
for (const p of perSize) console.log(`  ${pad(p.size, 3)} n=${pad(p.n, 3)} mean=${pad(p.mean?.toLocaleString() ?? "-", 11)} median=${pad(p.median?.toLocaleString() ?? "-", 11)} new budget=${p.budget.toLocaleString()}`);
console.log(`\nconfusion (rows predicted XS..XL, cols actual-cost quintile Q1..Q5):`);
for (const [i, r] of matrix.entries()) console.log(`  ${pad(SIZES[i], 3)} ${r.map((v) => pad(v, 4)).join("")}`);
console.log(`\nSpearman(size, actual tokens) = ${report.spearman_size_vs_tokens}; actual mean ${actualMean.toLocaleString()}; projected mean at each size's budget ${projectedMean.toLocaleString()}`);
console.log(`caveat: ${report.caveat}`);
