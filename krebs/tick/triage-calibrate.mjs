#!/usr/bin/env node
// Calibrate the pre-triage sizer against how big the work really was.
//
//   node tick/triage-calibrate.mjs [--since ISO] [--until ISO] [--limit N] [--no-jev] [--out FILE]
//        [--write-policy]
//
// Ground truth is the IMPLEMENTATION, not the old triage's cost (the old one-size triage cost
// about the same for every ticket, so it cannot tell a sizer right from wrong):
//   1. tickets: every ticket a one-size triage ran on in the window (triage-baseline.mjs rows;
//      the most expensive root session per ticket)
//   2. the brief AS TRIAGE SAW IT: px show for the ticket, then its Plane activity log. The first
//      description edit at or after the triage started carries the old text (old_value), and labels
//      added after it are dropped, so the triage's own rewrite does not leak into the features
//   3. implementation size: commits in the PM's repo (and its submodules) whose message names the
//      ticket, numstat over code only (_bmad-output, docs, *.md, lockfiles and snapshots excluded):
//      files and insertions, binned files <=2/5/15/40/>40 and insertions <=50/250/1000/3000/>3000,
//      size = the larger bin (the triage design's proxy). Tickets with no commit are listed, not fitted
//   4. one Jev call per brief (cached by brief hash in the state dir)
//   5. the sizer's thresholds are grid-searched on the even half (by a hash of the ticket key) and
//      reported on the odd half, which the search never saw: exact, within-one, mean absolute error
//      in sizes, Spearman against code insertions and files, and both confusion matrices
// --write-policy writes the fitted `sizer` block into the triage hub's policy.json.
// Reads Plane, git and the state.db files; writes only --out, the Jev cache and (asked) the policy.

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { collectBaseline } from "./triage-baseline.mjs";
import { DEFAULT_SIZER, SIZES, briefFromTicket, chooseTriageSize, jevClassify } from "./triage-size.mjs";
import { hubDir, loadPolicy } from "./triage-policy.mjs";
import { loadBloodbank } from "./deps.mjs";

const args = process.argv.slice(2);
const opt = (name, dflt) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : dflt;
};
const STATE = join(homedir(), ".local/state/triage");

// ---- pure helpers (tested) -------------------------------------------------------------------

const FILE_BINS = [2, 5, 15, 40];
const INS_BINS = [50, 250, 1000, 3000];
const bin = (v, edges) => {
  const i = edges.findIndex((e) => v <= e);
  return i < 0 ? edges.length : i;
};
/** The implementation size of {files, insertions}: the larger of the two bins. */
export function implementationSize({ files, insertions }) {
  return SIZES[Math.max(bin(files, FILE_BINS), bin(insertions, INS_BINS))];
}

const NOT_CODE = /(?:^|\/)(?:_bmad-output|docs?|\.agents|\.claude|\.pilot|node_modules|dist|vendor)\/|\.(?:md|mdx|txt|lock|snap|svg|png|jpe?g|gif|webp|ico|pdf|csv)$|(?:package-lock\.json|pnpm-lock\.yaml|uv\.lock|yarn\.lock|Cargo\.lock|poetry\.lock)$|\.jsonl$/i;
/** Sum a `git log --numstat --format=@%H` text over code files: {commits, files, insertions}. */
export function codeStats(text) {
  const commits = new Set();
  const files = new Set();
  let insertions = 0;
  let current = null;
  for (const line of String(text ?? "").split("\n")) {
    if (line.startsWith("@")) {
      current = line.slice(1).trim();
      continue;
    }
    const m = line.match(/^(\d+|-)\t(\d+|-)\t(.+)$/);
    if (!m || !current) continue;
    const path = m[3].replace(/\{[^}]*=> ([^}]*)\}/, "$1").replace(/^.* => /, "");
    if (NOT_CODE.test(path)) continue;
    commits.add(current);
    files.add(path);
    insertions += m[1] === "-" ? 0 : Number(m[1]);
  }
  return { commits: commits.size, files: files.size, insertions };
}

const stripHtml = (h) => String(h ?? "").replace(/<br\s*\/?>/gi, "\n").replace(/<\/(?:p|li|h\d|div)>/gi, "\n").replace(/<li[^>]*>/gi, "- ").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\n{3,}/g, "\n\n").trim();

/**
 * The ticket as the triage saw it: the description before the first edit at or after `startedMs`
 * (an activity's old_value), and the labels minus those added at or after it.
 */
export function preTriage(ticket, activities, startedMs) {
  const after = (a) => Date.parse(a.created_at) >= startedMs - 60_000;
  const desc = (activities ?? []).filter((a) => a.field === "description" && after(a)).sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))[0];
  const added = new Set((activities ?? []).filter((a) => a.field === "labels" && after(a) && a.new_value).map((a) => String(a.new_value).toLowerCase()));
  return {
    ...ticket,
    description_text: desc ? stripHtml(desc.old_value) : ticket.description_text,
    label_names: (ticket.label_names ?? []).filter((l) => !added.has(String(l).toLowerCase())),
    pre_triage_description: Boolean(desc),
  };
}

function rank(xs) {
  const idx = xs.map((x, i) => [x, i]).sort((a, b) => a[0] - b[0]);
  const r = new Array(xs.length);
  for (let i = 0; i < idx.length;) {
    let j = i;
    while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
    for (let k = i; k <= j; k++) r[idx[k][1]] = (i + j) / 2 + 1;
    i = j + 1;
  }
  return r;
}
/** Spearman rank correlation (ties averaged); null below 3 points. */
export function spearman(a, b) {
  if (a.length < 3) return null;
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
  return da && db ? Number((num / Math.sqrt(da * db)).toFixed(3)) : 0;
}

/** Fit metrics of predicted vs actual sizes over rows {pred, actual, insertions, files}. */
export function fit(rows) {
  const n = rows.length;
  const d = rows.map((r) => SIZES.indexOf(r.pred) - SIZES.indexOf(r.actual));
  const matrix = SIZES.map(() => SIZES.map(() => 0));
  for (const r of rows) matrix[SIZES.indexOf(r.actual)][SIZES.indexOf(r.pred)]++;
  return {
    n,
    exact: n ? Number((d.filter((x) => x === 0).length / n).toFixed(3)) : null,
    within_one: n ? Number((d.filter((x) => Math.abs(x) <= 1).length / n).toFixed(3)) : null,
    mae_sizes: n ? Number((d.reduce((a, x) => a + Math.abs(x), 0) / n).toFixed(3)) : null,
    over: n ? Number((d.filter((x) => x > 0).length / n).toFixed(3)) : null,
    under: n ? Number((d.filter((x) => x < 0).length / n).toFixed(3)) : null,
    spearman_insertions: spearman(rows.map((r) => SIZES.indexOf(r.pred)), rows.map((r) => r.insertions)),
    spearman_files: spearman(rows.map((r) => SIZES.indexOf(r.pred)), rows.map((r) => r.files)),
    predicted: Object.fromEntries(SIZES.map((s) => [s, rows.filter((r) => r.pred === s).length])),
    confusion: { rows: "actual XS..XL", cols: "predicted XS..XL", matrix },
  };
}

/** Every sizer the grid search tries (the provisional defaults included). */
export function sizerGrid() {
  const out = [];
  for (const jev_min_confidence of [0, 0.4, 0.5, 0.6, 0.7])
    for (const jev_shift of [-1, 0, 1])
      for (const xs_difficulty of [null, 0.5, 0.8, 1.2]) // Jev's difficulty score runs 0..3
        for (const spec_link of [null, "M", "L"])
          for (const long_chars_m of [1500, 2500, 4000, null])
            for (const items_m of [6, 9, null])
              for (const children_l of [2, 3])
                out.push({ ...DEFAULT_SIZER, version: "fitted", jev_min_confidence, jev_shift, xs_difficulty, spec_link, long_chars_m, items_m, children_l });
  return out;
}

/** Lower is better: mean absolute error in sizes, then fewer misses beyond one size, then more exact. */
export const objective = (f) => f.mae_sizes * 1000 + (1 - f.within_one) * 100 + (1 - f.exact);

const evenHalf = (ref) => createHash("sha1").update(ref).digest()[0] % 2 === 0;

// ---- I/O ----------------------------------------------------------------------------------------

function run(cmd, argv, { cwd, timeout = 60_000 } = {}) {
  return new Promise((done) => {
    const child = spawn(cmd, argv, { cwd, stdio: ["ignore", "pipe", "ignore"] });
    let out = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), timeout);
    child.stdout.on("data", (d) => (out += d));
    child.on("close", (code) => (clearTimeout(timer), done({ code, out })));
    child.on("error", () => (clearTimeout(timer), done({ code: -1, out: "" })));
  });
}

async function pool(items, n, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  }));
  return out;
}

function submodules(repo) {
  const file = join(repo, ".gitmodules");
  if (!existsSync(file)) return [];
  return [...readFileSync(file, "utf8").matchAll(/^\s*path\s*=\s*(.+)$/gm)].map((m) => join(repo, m[1].trim())).filter((p) => existsSync(join(p, ".git")));
}

async function gitStats(ref, repos) {
  let text = "";
  for (const repo of repos) {
    const r = await run("git", ["-C", repo, "log", "--all", "-E", `--grep=${ref.replace("-", "-")}([^0-9]|$)`, "--numstat", "--format=@%H"], { timeout: 30_000 });
    if (r.code === 0) text += `${r.out}\n`;
  }
  return codeStats(text);
}

async function main() {
  const now = Date.now() / 1000;
  const since = Date.parse(opt("since", "2026-11-14T00:00:00-05:00")) / 1000;
  const until = opt("until", null) ? Date.parse(opt("until")) / 1000 : now;
  const limit = Number(opt("limit", "100000"));
  const noJev = args.includes("--no-jev");
  mkdirSync(STATE, { recursive: true });

  const rows = collectBaseline({ since, until }).filter((r) => !r.error && r.kind === "old");
  const byRef = new Map();
  for (const r of rows) if (!byRef.has(r.ref) || byRef.get(r.ref).tokens < r.tokens) byRef.set(r.ref, r);
  const picked = [...byRef.values()].sort((a, b) => b.started - a.started).slice(0, limit);

  const bb = loadBloodbank();
  const registry = await bb.registry.loadHermesRegistry(join(homedir(), ".hermes/agents-registry.yaml"));
  const agents = registry.agents ?? registry;
  const repoOf = (profile) => agents[profile]?.project_path ?? null;
  const key = (await run("op", ["read", "op://DeLoSecrets/Plane/Main/apiKey"], { timeout: 20_000 })).out.trim();
  const cacheFile = join(STATE, "calibration-jev-cache.json");
  const cache = existsSync(cacheFile) ? JSON.parse(readFileSync(cacheFile, "utf8")) : {};
  const policy = loadPolicy();

  const table = await pool(picked, 6, async (r) => {
    const repo = repoOf(r.profile);
    const cwd = repo && existsSync(repo) ? repo : join(homedir(), "code/33GOD");
    const shown = await run("px", ["show", r.ref, "--json"], { cwd, timeout: 60_000 });
    let ticket;
    try {
      ticket = JSON.parse(shown.out).ticket;
    } catch {
      return { ref: r.ref, profile: r.profile, error: "unreadable" };
    }
    let activities = [];
    try {
      // px show's workspace is the UUID; the API path takes the slug, which the ticket URL carries.
      const slug = String(ticket.url ?? "").match(/^https?:\/\/[^/]+\/([^/]+)\//)?.[1] ?? "33god";
      const res = await fetch(`https://plane.delo.sh/api/v1/workspaces/${slug}/projects/${ticket.project}/issues/${ticket.id}/activities/?per_page=200`, { headers: { "X-API-Key": key } });
      const body = await res.json();
      activities = body.results ?? body ?? [];
    } catch {
      activities = [];
    }
    const pre = preTriage(ticket, Array.isArray(activities) ? activities : [], r.started * 1000);
    const brief = briefFromTicket(pre);
    const h = createHash("sha1").update(JSON.stringify(brief)).digest("hex").slice(0, 16);
    let jev = cache[h];
    if (!jev && !noJev) {
      jev = await jevClassify(brief, {});
      if (!jev.error) cache[h] = { size: jev.size, confidence: jev.confidence, difficulty: jev.difficulty, model: jev.model };
    }
    const impl = repo && existsSync(repo) ? await gitStats(r.ref, [repo, ...submodules(repo)]) : { commits: 0, files: 0, insertions: 0 };
    return {
      ref: r.ref, profile: r.profile, started: r.started, pre_triage_description: pre.pre_triage_description,
      brief: { chars: brief.descriptionLength, items: brief.acceptanceCount, children: brief.childCount, type: brief.type, spec: brief.linkedArchitecturalSpec, labels: brief.labels.length },
      briefFull: brief, jev: jev && !jev.error ? jev : null,
      triage_tokens_root: r.tokens, triage_tokens_inclusive: r.tokens_inclusive, triage_calls: r.calls,
      impl, actual: impl.commits ? implementationSize(impl) : null,
    };
  });
  writeFileSync(cacheFile, JSON.stringify(cache));

  const joined = table.filter((t) => !t.error && t.actual);
  const predictWith = (sizer) => (t) => chooseTriageSize(t.briefFull, t.jev, sizer).size;
  const scoreRows = (rows, sizer) => rows.map((t) => ({ pred: predictWith(sizer)(t), actual: t.actual, insertions: t.impl.insertions, files: t.impl.files }));
  const train = joined.filter((t) => evenHalf(t.ref));
  const test = joined.filter((t) => !evenHalf(t.ref));
  let best = null;
  for (const sizer of sizerGrid()) {
    const f = fit(scoreRows(train, sizer));
    const o = objective(f);
    if (!best || o < best.o) best = { o, sizer, f };
  }
  const current = { ...DEFAULT_SIZER, ...(policy.sizer ?? {}) };
  const fitted = best.sizer;
  const report = {
    generated_at: new Date().toISOString(),
    window: { since: new Date(since * 1000).toISOString(), until: new Date(until * 1000).toISOString() },
    tickets: table.length, unreadable: table.filter((t) => t.error).length,
    joined_with_commits: joined.length, no_commits: table.filter((t) => !t.error && !t.actual).length,
    pre_triage_descriptions_recovered: table.filter((t) => t.pre_triage_description).length,
    jev_answered: table.filter((t) => t.jev).length,
    split: { train: train.length, test: test.length, rule: "sha1(ticket key) first byte even = train" },
    actual_sizes: Object.fromEntries(SIZES.map((s) => [s, joined.filter((t) => t.actual === s).length])),
    current_sizer: current, fitted_sizer: fitted,
    fit: {
      current_all: fit(scoreRows(joined, current)), current_test: fit(scoreRows(test, current)),
      fitted_train: best.f, fitted_test: fit(scoreRows(test, fitted)), fitted_all: fit(scoreRows(joined, fitted)),
      jev_alone_all: fit(joined.filter((t) => t.jev).map((t) => ({ pred: t.jev.size, actual: t.actual, insertions: t.impl.insertions, files: t.impl.files }))),
    },
    old_triage_cost_by_actual_size: SIZES.map((s) => {
      const xs = joined.filter((t) => t.actual === s);
      return { size: s, n: xs.length, mean_root: xs.length ? Math.round(xs.reduce((a, t) => a + t.triage_tokens_root, 0) / xs.length) : null, mean_inclusive: xs.length ? Math.round(xs.reduce((a, t) => a + t.triage_tokens_inclusive, 0) / xs.length) : null };
    }),
    spearman_old_cost_vs_insertions: spearman(joined.map((t) => t.triage_tokens_root), joined.map((t) => t.impl.insertions)),
    projected_mean_at_budget_fitted: joined.length ? Math.round(joined.reduce((a, t) => a + policy.sizes[predictWith(fitted)(t)].token_budget, 0) / joined.length) : null,
    caveats: [
      "implementation size is a proxy: commits whose message names the ticket, code files only; work committed without the key is missed",
      "children are counted as they are today; a sub-issue created after the triage leaks into the brief",
      "tickets whose description was never edited after triage started use today's description",
    ],
    table: table.map((t) => {
      const { briefFull, ...rest } = t;
      return { ...rest, pred_current: t.error ? null : predictWith(current)(t), pred_fitted: t.error ? null : predictWith(fitted)(t) };
    }),
  };
  const out = opt("out", join(STATE, `calibration-${new Date().toISOString().slice(0, 10)}.json`));
  writeFileSync(out, JSON.stringify(report, null, 1));
  if (args.includes("--write-policy")) {
    const file = join(hubDir(), "policy.json");
    const doc = JSON.parse(readFileSync(file, "utf8"));
    doc.sizer = { ...fitted, version: `fitted-${report.generated_at.slice(0, 10)}`, fitted_on: `${joined.length} tickets ${report.window.since.slice(0, 10)}..${report.window.until.slice(0, 10)}; held-out exact ${report.fit.fitted_test.exact}, within-one ${report.fit.fitted_test.within_one}` };
    writeFileSync(file, `${JSON.stringify(doc, null, 2)}\n`);
  }
  const { table: _t, ...summary } = report;
  console.log(JSON.stringify(summary, null, 1));
  console.error(`report: ${out}`);
}

if (import.meta.url === `file://${process.argv[1]}`) main();
