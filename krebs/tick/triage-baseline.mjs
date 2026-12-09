#!/usr/bin/env node
// The triage baseline: what one-size triage cost, and what it produced, from the PM profiles' state.db.
//
//   node tick/triage-baseline.mjs [--days 7] [--since ISO] [--until ISO] [--out FILE] [--json]
//
// One row per triage ROOT session (parent_session_id null, first user message "Triage the ticket ..."
// or the pre-2026-11-14 "Groom the ticket that was just created ...", the bloodbank prompt the token
// sweep classifies as :triage), plus the sized runner's own sessions ("Triage the ticket KEY at size S").
// Two token definitions, both reported, never mixed:
//   root       input + cache_read + cache_write of the root session: the weekly token sweep's number
//   inclusive  the same plus output, over the root AND every descendant session (delegate_task children,
//              found by parent_session_id), counted once: what the ticket's triage really cost
// "Produced" is read from the root's own tool calls (terminal commands that ran px): comments posted,
// labels added (by name), descriptions rewritten, tickets created, sizes set, questions asked. These are
// the commands the model issued, a lower bound of intent, not proof that each write succeeded.
// Read-only: SQLite opened readOnly; nothing is written except --out.

import { existsSync, readdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const KEY = String.raw`(?=[A-Z0-9]*[A-Z])[A-Z0-9]{2,12}-\d{1,6}`;
export const OLD_TRIAGE_HEAD = new RegExp(String.raw`^(?:Triage the ticket that just entered \S+|Groom the ticket that was just created) on the \S+ board: (${KEY})`);
export const SIZED_TRIAGE_HEAD = new RegExp(String.raw`^Triage the ticket (${KEY}) at size (XS|S|M|L|XL)\b`);

/** {ref, kind: "old"|"sized", size} for a first user message, or null. */
export function triageHead(first) {
  const text = String(first ?? "");
  const old = text.match(OLD_TRIAGE_HEAD);
  if (old) return { ref: old[1], kind: "old", size: null };
  const sized = text.match(SIZED_TRIAGE_HEAD);
  if (sized) return { ref: sized[1], kind: "sized", size: sized[2] };
  return null;
}

const PX_WRITE = [
  ["comments", /\bpx\b[^\n|;&]*\scomment\s/],
  ["descriptions", /\bpx\b[^\n|;&]*\stask\s+update\s[^\n]*--description/],
  ["created", /\bpx\b[^\n|;&]*\s(?:task|todo|backlog)\s+create\s/],
  ["sized", /\bpx\b[^\n|;&]*\sestimate\s+\S+\s+(?:XS|S|M|L|XL)\b/i],
  ["questions", /\bpx\b[^\n|;&]*\sattention\s/],
  ["relations", /\bpx\b[^\n|;&]*\s(?:link|epic)\s+add\s/],
];
const LABEL_ADD = /\bpx\b[^\n|;&]*\slabel\s+add\s+\S+\s+("[^"]+"|'[^']+'|\S+)/g;
const AC_HINT = /acceptance criteria|\bAC\b|- \[ \]/i;

/** What one session's tool calls produced: counts, label names, whether AC text was written. */
export function producedFrom(toolCallRows) {
  const out = { comments: 0, descriptions: 0, created: 0, sized: 0, questions: 0, relations: 0, labels: [], ac_written: false, tools: {} };
  for (const raw of toolCallRows) {
    let calls;
    try {
      calls = JSON.parse(raw);
    } catch {
      continue;
    }
    for (const c of Array.isArray(calls) ? calls : []) {
      const name = c?.function?.name ?? "?";
      out.tools[name] = (out.tools[name] ?? 0) + 1;
      if (name !== "terminal") continue;
      let cmd = "";
      try {
        cmd = String(JSON.parse(c.function.arguments ?? "{}").command ?? "");
      } catch {
        cmd = String(c.function.arguments ?? "");
      }
      for (const [k, re] of PX_WRITE) if (re.test(cmd)) out[k]++;
      for (const m of cmd.matchAll(LABEL_ADD)) out.labels.push(m[1].replace(/^["']|["']$/g, ""));
      if ((/\scomment\s/.test(cmd) || /--description/.test(cmd)) && AC_HINT.test(cmd)) out.ac_written = true;
    }
  }
  out.labels = [...new Set(out.labels)];
  return out;
}

function arg(args, name, dflt) {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : dflt;
}

/** Every triage root session in [since, until) across the profiles under `home`. */
export function collectBaseline({ since, until, home = homedir() } = {}) {
  const root = join(home, ".hermes", "profiles");
  const rows = [];
  for (const profile of existsSync(root) ? readdirSync(root).sort() : []) {
    const db = join(root, profile, "state.db");
    if (!existsSync(db)) continue;
    let con;
    try {
      con = new DatabaseSync(db, { readOnly: true });
      const sessions = con.prepare(
        `select id, source, model, parent_session_id parent, started_at, coalesce(input_tokens,0) i, coalesce(cache_read_tokens,0) cr,
                coalesce(cache_write_tokens,0) cw, coalesce(output_tokens,0) o, coalesce(api_call_count,0) calls, coalesce(tool_call_count,0) tools
         from sessions`).all();
      const children = new Map();
      for (const s of sessions) if (s.parent) (children.get(s.parent) ?? children.set(s.parent, []).get(s.parent)).push(s);
      const firstUser = con.prepare("select content from messages where session_id = ? and role = 'user' order by id limit 1");
      const toolCalls = con.prepare("select tool_calls from messages where session_id = ? and role = 'assistant' and tool_calls is not null");
      for (const s of sessions) {
        if (s.parent || !(s.started_at >= since && s.started_at < until)) continue;
        const head = triageHead(firstUser.get(s.id)?.content);
        if (!head) continue;
        const desc = [];
        const stack = [...(children.get(s.id) ?? [])];
        while (stack.length) {
          const c = stack.pop();
          desc.push(c);
          stack.push(...(children.get(c.id) ?? []));
        }
        const all = [s, ...desc];
        const sum = (xs, f) => xs.reduce((n, x) => n + f(x), 0);
        const produced = producedFrom(toolCalls.all(s.id).map((r) => r.tool_calls));
        rows.push({
          profile, session: s.id, source: s.source, model: s.model, started: s.started_at, ref: head.ref, kind: head.kind, sized_at: head.size,
          tokens: s.i + s.cr + s.cw, // root, the sweep's definition (kept under its old name for the calibrator)
          tokens_root_out: s.i + s.cr + s.cw + s.o,
          tokens_inclusive: sum(all, (x) => x.i + x.cr + x.cw + x.o),
          calls: s.calls, calls_inclusive: sum(all, (x) => x.calls), tool_calls: s.tools, descendants: desc.length,
          produced,
        });
      }
    } catch (err) {
      rows.push({ profile, error: String(err.message ?? err).slice(0, 200) });
    } finally {
      try {
        con?.close();
      } catch {
        // ignore
      }
    }
  }
  return rows.sort((a, b) => (a.started ?? 0) - (b.started ?? 0));
}

const stats = (xs) => {
  const v = xs.filter(Number.isFinite).sort((a, b) => a - b);
  if (!v.length) return { n: 0 };
  const q = (p) => v[Math.min(v.length - 1, Math.floor(p * v.length))];
  return { n: v.length, mean: Math.round(v.reduce((a, b) => a + b, 0) / v.length), median: q(0.5), p90: q(0.9), max: v.at(-1) };
};

/** The summary block: both token definitions, calls, and how often each output was produced. */
export function summarize(rows) {
  const ok = rows.filter((r) => !r.error);
  const old = ok.filter((r) => r.kind === "old");
  const pct = (f) => (old.length ? Math.round((100 * old.filter(f).length) / old.length) : 0);
  const tools = {};
  for (const r of old) for (const [k, v] of Object.entries(r.produced.tools)) tools[k] = (tools[k] ?? 0) + v;
  return {
    sessions: old.length, tickets: new Set(old.map((r) => r.ref)).size,
    root_tokens: stats(old.map((r) => r.tokens)), inclusive_tokens: stats(old.map((r) => r.tokens_inclusive)),
    calls: stats(old.map((r) => r.calls)), with_descendants: old.filter((r) => r.descendants > 0).length,
    produced_share_pct: {
      comment: pct((r) => r.produced.comments > 0), acceptance_criteria: pct((r) => r.produced.ac_written),
      description_rewrite: pct((r) => r.produced.descriptions > 0), labels: pct((r) => r.produced.labels.length > 0),
      tickets_created: pct((r) => r.produced.created > 0), size_set: pct((r) => r.produced.sized > 0), question: pct((r) => r.produced.questions > 0),
    },
    tool_calls_by_name: Object.fromEntries(Object.entries(tools).sort((a, b) => b[1] - a[1]).slice(0, 15)),
    sized_runs: stats(ok.filter((r) => r.kind === "sized").map((r) => r.tokens_inclusive)),
  };
}

async function main() {
  const args = process.argv.slice(2);
  const now = Date.now() / 1000;
  const days = Number(arg(args, "days", "7"));
  const since = arg(args, "since", null) ? Date.parse(arg(args, "since")) / 1000 : now - days * 86400;
  const until = arg(args, "until", null) ? Date.parse(arg(args, "until")) / 1000 : now;
  const rows = collectBaseline({ since, until });
  const summary = summarize(rows);
  const out = arg(args, "out", null);
  const doc = { generated_at: new Date().toISOString(), window: { since: new Date(since * 1000).toISOString(), until: new Date(until * 1000).toISOString() }, definitions: { root: "input+cache_read+cache_write of the root session (the weekly sweep)", inclusive: "input+cache_read+cache_write+output over the root and all descendants" }, summary, rows };
  if (out) writeFileSync(out, JSON.stringify(doc, null, 1));
  if (args.includes("--json")) console.log(JSON.stringify(doc, null, 1));
  else console.log(JSON.stringify({ window: doc.window, ...summary }, null, 1));
}

if (import.meta.url === `file://${process.argv[1]}`) main();
