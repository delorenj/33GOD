#!/usr/bin/env node
// The t-shirt triage runner: one ticket, sized, triaged under its size's caps, applied.
//
//   node tick/triage-runner.mjs --project-path DIR --ref KEY --profile PM-PROFILE
//        [--command-id ID --triage-id ID --agent-id ID --board-id UUID --ticket-id UUID]
//        [--size XS|S|M|L|XL] [--no-jev] [--dry-run] [--json] [--journal PATH]
//
// krebs tick starts it detached (systemd-run --user) for every Todo ticket it would
// have triaged through the gateway. Steps:
//   1. read the ticket live (px show); stop on a hold, lifecycle:human, triaged, or not Todo.
//      An epic container (label epic / epic:<slug>) is planned with the XL workflow.
//   2. size it unless it already has a size (an existing size always wins): Jev plus
//      structural floors (triage-size.mjs, thresholds from the hub's fitted `sizer` block),
//      written with px estimate --if-unset plus a one-line basis comment
//   3. build the size's bounded context pack and prompt (triage-policy.mjs, from the
//      triage skill hub), admit it against the size's token budget (the turns the budget
//      affords; the pack shrinks first), and run ONE capped Hermes one-shot at the gateway:
//      the size's model route, those turns, toolsets `todo` (no terminal, file, MCP or
//      delegation). The token gate reads the session's usage while it runs and interrupts
//      the gateway session at the budget; the wall clock interrupts it too
//   4. parse and validate the JSON proposal; escalate one size up at most once per
//      episode (counted from the ticket's own escalation comments, so a retry cannot
//      escalate again; a second request parks it); apply through px: L/XL child tickets
//      (idempotent, each blocking the parent), the planning page, the triage comment
//      (marker-idempotent), thin-description rewrite, existing labels, priority, then
//      lifecycle:triaged LAST
//   5. journal triage.end (outcome, tokens, session) and append a receipt
//
// --dry-run reads only: no size or ticket write and no Hermes triage call; the Jev
// sizer may still run. It prints the size, the argv and the pack it would use.

import { spawn, spawnSync } from "node:child_process";
import { appendFileSync, closeSync, existsSync, fsyncSync, linkSync, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { createHash, randomUUID } from "node:crypto";
import { Journal, defaultJournalPath, PROVIDER_UNAVAILABLE_CAUSE } from "./journal.mjs";
import { isContainer } from "./lifecycle.mjs";
import { SIZES, SIZER_VERSION, sizeTicket, rollupOwnWork } from "./triage-size.mjs";
import { BOARD_WITHOUT_POINTS, classifyOwnWork, sameOwnWork, settledOwnWork, proposeOwnWork, confirmOwnWork, confirmRefusal, reserveEstimate, clearEstimate, pendingEstimate, migrationEvidence, discoverMigrationEvidence } from "./own-work-adapter.mjs";
import { admission, buildPrompt, hermesArgv, loadPolicy, sizeUp } from "./triage-policy.mjs";
import { pilotDir } from "./deps.mjs";
import { pathToFileURL } from "node:url";
import { readEpisode } from "./episode.mjs";

export const RUNNER_VERSION = "triage:v1";
export const HOLD_LABELS = ["lifecycle:needs-input", "lifecycle:blocked", "agent:failed", "lifecycle:human", "agent:working"];
const TRIAGED = "lifecycle:triaged";
const PRIORITIES = new Set(["urgent", "high", "medium", "low"]);
const THIN_DESCRIPTION = 200;
const HERMES = process.env.TRIAGE_HERMES_BIN || join(homedir(), ".local", "bin", "hermes");
const PX = process.env.TRIAGE_PX_BIN || "px";
const SIZE_TOOL = fileURLToPath(new URL("./workflow-size.mjs", import.meta.url));
const HERMES_PYTHON = process.env.TRIAGE_HERMES_PYTHON || join(homedir(), ".hermes", "hermes-agent", "venv", "bin", "python");
const INTERRUPT = fileURLToPath(new URL("./hermes-interrupt.py", import.meta.url));
/** Provider-outage stderr: an HTTP 429/5xx status, a rate limit, an overloaded or unreachable upstream. */
export const OUTAGE = /\b(?:HTTP[ /]?(?:429|5\d\d)|(?:status|code)[ =:]+(?:429|5\d\d)|rate.?limit(?:ed)?|overloaded|ECONNREFUSED|ECONNRESET|provider (?:is )?unavailable|service unavailable|bad gateway|gateway time-?out)\b/i;
/** After this many outage-ended runs of one ticket in a day, an outage counts as an attempt (so a persistent failure that only looks like one still parks). */
export const OUTAGE_GRACE = 3;

export function triageStateDir(env = process.env) {
  return env.TRIAGE_STATE_DIR || join(env.XDG_STATE_HOME || join(homedir(), ".local", "state"), "triage");
}

// ---- px ---------------------------------------------------------------------------------

/**
 * The command behind a runner call. A workflow-size write (`estimate REF SIZE`) goes to krebs' own
 * size tool: `px estimate` writes own-work points and refuses t-shirt sizes (PX-57). Everything
 * else is px. An overridden px (TRIAGE_PX_BIN) answers every call itself.
 */
export function commandFor(args, env = process.env) {
  return [PX, [...args, "--json"]];
}

/** Run px with --json in the bound repo; returns the parsed document (ok false included). */
export function px(args, { cwd, session, input } = {}) {
  const [bin, argv] = commandFor(args);
  const r = spawnSync(bin, argv, {
    cwd,
    encoding: "utf8",
    input,
    timeout: 180_000,
    maxBuffer: 32 * 1024 * 1024,
    env: { ...process.env, PX_AGENT_CLIENT: "krebs-triage", PX_AGENT_SESSION: session ?? "" },
  });
  const out = String(r.stdout ?? "").trim();
  try {
    return JSON.parse(out);
  } catch {
    return { ok: false, error: (r.stderr || out || `px exited ${r.status}`).toString().trim().split("\n").slice(-2).join(" ") };
  }
}

// ---- guards and packs -------------------------------------------------------------------

/** Why this ticket must not be triaged now, or null. */
export function triageBlock(t) {
  const labels = (t.label_names ?? []).map((l) => String(l).toLowerCase());
  if (labels.includes("lifecycle:human")) return "lifecycle:human (the owner's hold)";
  if (labels.includes(TRIAGED)) return "already lifecycle:triaged";
  const hold = HOLD_LABELS.find((h) => labels.includes(h));
  if (hold) return `held: ${hold}`;
  if (t.state_group && t.state_group !== "unstarted") return `not in Todo (${t.state_name ?? t.state_group})`;
  return null;
}

const cut = (s, n) => (String(s ?? "").length > n ? `${String(s).slice(0, n)}\n[... cut at ${n} chars]` : String(s ?? ""));
const SPEC_PATH = /(?:^|[\s`(\[])((?:~\/|\.\/|\/home\/|_bmad-output\/|docs\/)[\w./-]+\.(?:md|ya?ml|txt))/g;

/** Spec documents the description names, read from the repo (or an absolute/home path), up to `budget` chars. */
export function specExcerpts(text, projectPath, budget) {
  if (!budget) return [];
  const out = [];
  let left = budget;
  const seen = new Set();
  for (const m of String(text ?? "").matchAll(SPEC_PATH)) {
    let p = m[1].replace(/^~\//, `${homedir()}/`);
    if (!isAbsolute(p)) p = resolve(projectPath, p);
    if (seen.has(p) || !existsSync(p)) continue;
    seen.add(p);
    try {
      if (!statSync(p).isFile()) continue;
      const body = readFileSync(p, "utf8");
      const take = Math.min(left, 8000, body.length);
      out.push({ path: p.replace(homedir(), "~"), excerpt: cut(body, take) });
      left -= take;
    } catch {
      continue;
    }
    if (left <= 0) break;
  }
  return out;
}

/** Comments that are the triage machinery's own bookkeeping, not scope: the sizer's basis and the escalation markers. */
const MACHINE_COMMENT = new RegExp(`^\\s*\\[(?:${SIZER_VERSION.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b|${RUNNER_VERSION} \\S+ escalate\\])`);

/**
 * The ticket's comments for the pack: the newest `count` within `chars` (each cut so one long comment
 * cannot crowd out the rest), oldest first, the triage machinery's own comments left out and px's
 * `[px-agent:...]` provenance tags stripped. A design refined in discussion lives here, not in the
 * description. Returns {comments, omitted}.
 */
export function packComments(comments, count, chars) {
  if (!count || !chars) return { comments: [], omitted: 0 };
  const human = (comments ?? [])
    .map((c) => ({ at: c.created_at ?? null, by: c.actor_name ?? c.actor ?? null, text: String(c.text ?? "").replace(/\[px-agent:[^\]]*\]\s*/g, "").trim() }))
    .filter((c) => c.text && !MACHINE_COMMENT.test(c.text))
    .sort((a, b) => String(a.at ?? "").localeCompare(String(b.at ?? "")));
  const perComment = Math.max(1500, Math.floor(chars / 2));
  const kept = [];
  let left = chars;
  for (let i = human.length - 1; i >= 0 && kept.length < count && left >= 200; i--) {
    const c = human[i];
    const take = Math.min(c.text.length, left, perComment);
    kept.unshift({ at: c.at ? String(c.at).slice(0, 16).replace("T", " ") + "Z" : null, by: c.by, text: cut(c.text, take) });
    left -= take;
  }
  return { comments: kept, omitted: human.length - kept.length };
}

/**
 * The size's bounded context pack: only what its workflow allows. `trim` sheds the optional parts
 * when the budget gate needs a smaller prompt: 1 drops spec excerpts, 2 the README, 3 neighbours.
 * Comments are never shed: they can carry the current scope.
 */
export function buildPack(ticket, size, policy, { projectPath, boardLabels = [], neighbours = [], projectJson = null, trim = 0 }) {
  const full = policy.sizes[size].pack;
  const p = { ...full, spec_chars: trim >= 1 ? 0 : full.spec_chars, readme_chars: trim >= 2 ? 0 : full.readme_chars, neighbours: trim >= 3 ? 0 : full.neighbours };
  const pack = {
    ticket: {
      key: ticket.ref,
      title: ticket.name,
      state: ticket.state_name,
      priority: ticket.priority ?? null,
      labels: ticket.label_names ?? [],
      parent: ticket.parent_ref?.ref ? `${ticket.parent_ref.ref} ${ticket.parent_ref.name ?? ""}`.trim() : null,
      description: cut(ticket.description_text, p.description_chars),
      sub_issues: size === "L" || size === "XL" ? (ticket.sub_issues ?? []).map((s) => `${s.ref} ${s.name} [${s.state_name ?? "?"}]`) : undefined,
      epics: (ticket.epics ?? []).map((e) => e.ref ?? e.id),
    },
    board_labels: boardLabels,
  };
  const { comments, omitted } = packComments(ticket.comments, full.comments ?? 0, full.comments_chars ?? 0);
  if (comments.length) pack.ticket.comments = comments;
  if (omitted) pack.ticket.comments_omitted = omitted;
  const exposure = projectJson?.activity_report?.board?.exposure_labels;
  if (exposure) pack.exposure_labels = exposure;
  if (p.neighbours) pack.neighbours = neighbours.slice(0, p.neighbours);
  if (p.readme_chars) {
    const readme = join(projectPath, "README.md");
    if (existsSync(readme)) pack.readme_head = cut(readFileSync(readme, "utf8"), p.readme_chars);
  }
  if (p.spec_chars) {
    const specs = specExcerpts(ticket.description_text, projectPath, p.spec_chars);
    if (specs.length) pack.linked_specs = specs;
  }
  return pack;
}

// ---- the model call -----------------------------------------------------------------------

/** Ask the gateway to stop a session's running turn (hermes-interrupt.py); {ok, ...}. */
export function interruptSession(profile, sessionId, { spawnImpl = spawnSync } = {}) {
  if (!profile || !sessionId) return { ok: false, error: "no session" };
  const r = spawnImpl(HERMES_PYTHON, [INTERRUPT, profile, sessionId], { encoding: "utf8", timeout: 30_000 });
  try {
    return JSON.parse(String(r.stdout ?? "").trim().split("\n").pop());
  } catch {
    return { ok: false, error: String(r.stderr ?? r.error ?? "interrupt failed").trim().slice(0, 300) };
  }
}

/** The session a run's prompt opened, found by its nonce in the first user message (the -Q client prints the id only at the end). */
export function findSession(profile, nonce, home = homedir()) {
  if (!profile || !nonce) return null;
  const db = join(home, ".hermes", "profiles", profile, "state.db");
  if (!existsSync(db)) return null;
  let con;
  try {
    con = new DatabaseSync(db, { readOnly: true });
    const row = con.prepare("select session_id from messages where role = 'user' and content like ? order by id desc limit 1").get(`%run ${nonce})%`);
    return row?.session_id ?? null;
  } catch {
    return null;
  } finally {
    try {
      con?.close();
    } catch {
      // ignore
    }
  }
}

/**
 * Run the capped one-shot. Two stops, both at the GATEWAY (killing the client only detaches it):
 * the wall clock, and the token gate, which reads the session's usage every `pollMs` and
 * interrupts once it reaches `budget` (the overshoot is the one call in flight).
 */
export function runHermes(argv, { wallSeconds, cwd, spawnImpl = spawn, profile = null, nonce = null, budget = null, pollMs = 2000,
  tokensImpl = sessionTokens, findImpl = findSession, interruptImpl = interruptSession } = {}) {
  return new Promise((done) => {
    const started = Date.now();
    const child = spawnImpl(HERMES, argv, { cwd, detached: true, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, PX_AGENT_CLIENT: "krebs-triage" } });
    let stdout = "";
    let stderr = "";
    let stopReason = null;
    let session = null;
    let interrupted = null;
    let peak = 0;
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    const signal = (sig) => {
      try {
        process.kill(-child.pid, sig);
      } catch {
        // already gone
      }
    };
    let retry = null;
    const tryInterrupt = () => {
      session ??= findImpl(profile, nonce);
      if (!session) return false;
      const r = interruptImpl(profile, session);
      interrupted = r;
      return Boolean(r?.ok);
    };
    const stop = (why) => {
      if (stopReason) return;
      stopReason = why;
      // A stop can come before the session is on disk (a short wall clock): keep trying until
      // the gateway takes the interrupt or the client is gone, so the turn never runs on detached.
      if (!tryInterrupt()) {
        interrupted ??= { ok: false, error: "session not found yet" };
        retry = setInterval(() => {
          if (tryInterrupt()) clearInterval(retry);
        }, Math.max(250, Math.min(pollMs, 1000)));
      }
      // The interrupted client exits by itself; a client that hangs is killed (the turn is already stopped).
      setTimeout(() => signal("SIGTERM"), 15_000).unref();
      setTimeout(() => signal("SIGKILL"), 25_000).unref();
    };
    const timer = setTimeout(() => stop("wall_clock"), wallSeconds * 1000);
    const gate = budget
      ? setInterval(() => {
          session ??= findImpl(profile, nonce);
          if (!session) return;
          const t = tokensImpl(profile, session);
          if (t) peak = Math.max(peak, t.total);
          if (t && t.total >= budget) stop("token_budget");
        }, pollMs)
      : null;
    child.on("close", (code) => {
      clearTimeout(timer);
      if (gate) clearInterval(gate);
      if (retry) clearInterval(retry);
      const named = stderr.match(/session_id:\s*(\S+)/)?.[1] ?? stdout.match(/session_id:\s*(\S+)/)?.[1] ?? null;
      session ??= named;
      // A stopped run whose interrupt never landed: one last try now that the client named its session.
      if (stopReason && !interrupted?.ok) tryInterrupt();
      done({ code, killed: Boolean(stopReason), stop_reason: stopReason, interrupted, stdout, stderr, session: named ?? session ?? findImpl(profile, nonce), wall_ms: Date.now() - started, peak_tokens: peak });
    });
  });
}

/** The first balanced JSON object in the model's answer, or null. */
export function extractJson(text) {
  const s = String(text ?? "").replace(/```(?:json)?/g, "");
  for (let start = s.indexOf("{"); start >= 0; start = s.indexOf("{", start + 1)) {
    let depth = 0;
    let inStr = false;
    for (let i = start; i < s.length; i++) {
      const c = s[i];
      if (inStr) {
        if (c === "\\") i++;
        else if (c === '"') inStr = false;
      } else if (c === '"') inStr = true;
      else if (c === "{") depth++;
      else if (c === "}" && --depth === 0) {
        try {
          return JSON.parse(s.slice(start, i + 1));
        } catch {
          break;
        }
      }
    }
  }
  return null;
}

const strings = (v, max) => (Array.isArray(v) ? v.map((x) => (typeof x === "string" ? x : x?.title ? `${x.title}${x.why ? ` - ${x.why}` : ""}` : JSON.stringify(x))).map((x) => x.trim()).filter(Boolean).slice(0, max) : []);

/** The children rule of a size (policy.children) or, for an epic container, the epic rule. */
export function childRule(policy, size, mode = "ticket") {
  if (mode === "epic") {
    const e = policy.epic_containers ?? {};
    return { state: e.stories_state ?? "backlog", min: e.min ?? 2, max: e.max ?? 12, max_size: e.max_size ?? "L", blocks_parent: false, epic: true };
  }
  return policy.children?.[size] ?? null;
}

/** Structured subtasks: [{title, why, size}] capped by the rule; a size is clamped below the parent's. */
export function subtasksOf(raw, rule) {
  if (!rule || !Array.isArray(raw)) return [];
  const seen = new Set();
  const out = [];
  for (const x of raw) {
    const title = String(typeof x === "string" ? x : x?.title ?? "").replace(/\s+/g, " ").trim().slice(0, 180);
    if (!title || seen.has(title.toLowerCase())) continue;
    seen.add(title.toLowerCase());
    const want = String(x?.size ?? "").toUpperCase();
    const size = SIZES.includes(want) ? SIZES[Math.min(SIZES.indexOf(want), SIZES.indexOf(rule.max_size))] : null;
    out.push({ title, why: String(x?.why ?? "").trim().slice(0, 1500), size });
    if (out.length >= rule.max) break;
  }
  return out;
}

/** Validate a proposal against its size; returns {ok, proposal} or {ok:false, why}. */
export function validateProposal(raw, size, policy, boardLabels = [], { mode = "ticket", existingChildren = [] } = {}) {
  if (!raw || typeof raw !== "object") return { ok: false, why: "no JSON object in the answer" };
  const verdict = String(raw.verdict ?? "").toLowerCase().replace(/-/g, "_");
  if (verdict === "needs_input") {
    const q = String(raw.question ?? "").trim();
    return q ? { ok: true, proposal: { verdict, question: q.slice(0, 2000) } } : { ok: false, why: "needs_input without a question" };
  }
  if (verdict === "escalate") {
    const to = String(raw.escalate_to ?? "").toUpperCase();
    if (!SIZES.includes(to) || SIZES.indexOf(to) <= SIZES.indexOf(size)) return { ok: false, why: `escalate_to ${raw.escalate_to} is not a larger size than ${size}` };
    return { ok: true, proposal: { verdict, escalate_to: to, escalate_reason: String(raw.escalate_reason ?? "").slice(0, 500) } };
  }
  if (verdict !== "triaged") return { ok: false, why: `unknown verdict ${raw.verdict}` };
  const [, acMax] = policy.sizes[size].ac ?? [1, 12];
  const ac = strings(raw.acceptance_criteria, acMax);
  if (!ac.length) return { ok: false, why: "no acceptance criteria" };
  const known = new Map(boardLabels.map((l) => [l.toLowerCase(), l]));
  const labels = strings(raw.labels_add, 8)
    .map((l) => l.toLowerCase())
    // epic / epic:<slug> make a ticket a container that krebs never dispatches (lifecycle.isContainer);
    // a triage result never adds one: epic membership is a relation (px epic add), not a label.
    .filter((l) => !/^(?:lifecycle:|agent:|repo:)/.test(l) && !isContainer([l]) && known.has(l))
    .map((l) => known.get(l));
  const big = size === "L" || size === "XL";
  const rule = big ? childRule(policy, size, mode) : null;
  const subtasks = subtasksOf(raw.subtasks, rule);
  const proposal = {
    verdict,
    summary: String(raw.summary ?? "").trim().slice(0, 1500),
    acceptance_criteria: ac,
    scope_in: strings(raw.scope_in, 10),
    scope_out: strings(raw.scope_out, 10),
    test_notes: size === "XS" ? [] : strings(raw.test_notes, 8),
    risks: size === "XS" || size === "S" ? [] : strings(raw.risks, big ? 6 : 2),
    labels_add: [...new Set(labels)].slice(0, 5),
    priority: PRIORITIES.has(String(raw.priority ?? "").toLowerCase()) ? String(raw.priority).toLowerCase() : null,
    subtasks,
    plan_outline: size === "XL" ? strings(raw.plan_outline, 12) : [],
    planning_doc: size === "XL" ? String(raw.planning_doc ?? "").trim().slice(0, 20_000) : "",
  };
  if (rule && subtasks.length && subtasks.length < rule.min && !existingChildren.length) {
    return { ok: false, why: `${size} splits into ${rule.min}..${rule.max} subtasks or none (got ${subtasks.length})` };
  }
  if (size === "XL" && !proposal.plan_outline.length && !proposal.planning_doc) return { ok: false, why: "XL needs a planning page (planning_doc or plan_outline)" };
  if (size === "XL" && subtasks.length < (rule?.min ?? 2) && !existingChildren.length) return { ok: false, why: "XL needs a story breakdown" };
  return { ok: true, proposal };
}

/** The triage write-up: plain text with px-friendly lists (px keeps - lists and # headings). */
export function writeUp(proposal, size, marker, { children = [] } = {}) {
  const sec = (title, items, numbered = false) => (items?.length ? [`${title}:`, ...items.map((x, i) => (numbered ? `${i + 1}. ${x}` : `- ${x}`)), ""] : []);
  const kids = children.length
    ? children.map((c) => `${c.ref ?? "(not filed)"} ${c.title}${c.size ? ` (${c.size})` : ""}`)
    : (proposal.subtasks ?? []).map((t) => `${t.title}${t.size ? ` (${t.size})` : ""}${t.why ? ` - ${t.why}` : ""}`);
  return [
    marker,
    proposal.summary ? `${proposal.summary}\n` : "",
    ...sec("Acceptance criteria", proposal.acceptance_criteria, true),
    ...sec("In scope", proposal.scope_in),
    ...sec("Out of scope", proposal.scope_out),
    ...sec("Test notes", proposal.test_notes),
    ...sec("Risks", proposal.risks),
    ...sec(size === "XL" ? "Planning outline" : "Plan", proposal.plan_outline),
    ...sec(size === "XL" ? "Stories (filed in Backlog; each blocks this ticket)" : "Subtasks (filed; this ticket waits for them)", kids),
  ].join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

// ---- receipts -----------------------------------------------------------------------------

/**
 * Root (and child) tokens of a session, from the profile's state.db: input + cache + output.
 * session_model_usage is preferred: it also carries the auxiliary calls (a title generation)
 * that the sessions row leaves out; the sessions row is the fallback.
 */
export function sessionTokens(profile, sessionId, home = homedir()) {
  if (!sessionId) return null;
  const db = join(home, ".hermes", "profiles", profile, "state.db");
  if (!existsSync(db)) return null;
  let con;
  try {
    con = new DatabaseSync(db, { readOnly: true });
    const q = `select id, coalesce(input_tokens,0) i, coalesce(cache_read_tokens,0) cr, coalesce(cache_write_tokens,0) cw,
                      coalesce(output_tokens,0) o, coalesce(api_call_count,0) calls, coalesce(tool_call_count,0) tools, model
               from sessions where id = ? or parent_session_id = ?`;
    const rows = con.prepare(q).all(sessionId, sessionId);
    if (!rows.length) return null;
    const sum = (xs, k) => xs.reduce((n, r) => n + Number(r[k] ?? 0), 0);
    let usage = [];
    try {
      const ids = rows.map((r) => r.id);
      usage = con.prepare(`select coalesce(input_tokens,0) i, coalesce(cache_read_tokens,0) cr, coalesce(cache_write_tokens,0) cw,
                                  coalesce(output_tokens,0) o, coalesce(api_call_count,0) calls, task, model
                           from session_model_usage where session_id in (${ids.map(() => "?").join(",")})`).all(...ids);
    } catch {
      usage = [];
    }
    const src = usage.length ? usage : rows;
    let runtime = null;
    try {
      const head = con.prepare("select model_config from sessions where id = ?").get(sessionId);
      runtime = JSON.parse(head?.model_config ?? "null")?.gateway_runtime ?? null;
    } catch {
      runtime = null;
    }
    const served = [...new Set((usage.length ? usage.filter((u) => !u.task) : rows).map((r) => r.model).filter(Boolean))];
    return {
      input_side: sum(src, "i") + sum(src, "cr") + sum(src, "cw"),
      output: sum(src, "o"),
      total: sum(src, "i") + sum(src, "cr") + sum(src, "cw") + sum(src, "o"),
      calls: sum(src, "calls"),
      aux_calls: usage.filter((u) => u.task).reduce((n, u) => n + Number(u.calls ?? 0), 0),
      tool_calls: sum(rows, "tools"),
      sessions: rows.length,
      model: rows[0].model ?? null,
      served_models: served,
      fallback_active: runtime ? Boolean(runtime.fallback_active) : null,
      source: usage.length ? "session_model_usage" : "sessions",
    };
  } catch {
    return null;
  } finally {
    try {
      con?.close();
    } catch {
      // ignore
    }
  }
}

/**
 * Whether the PM profile can call `route` at all: its config.yaml lists the AutomaticAI model names
 * its gateway key is scoped to (the PM template's providers.automaticai.models). A route missing
 * there 403s at the gateway and Hermes' fallback chain then serves the run on a lower role without
 * saying so (XL on auto/strong, 2026-12-09), so the runner refuses it before any spend. A profile
 * with no such list (or no readable config) is not second-guessed. {ok, why?}.
 */
export function routeServable(profile, route, home = homedir()) {
  if (!profile || !route) return { ok: true };
  const file = join(home, ".hermes", "profiles", profile, "config.yaml");
  let text;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return { ok: true };
  }
  const listed = [...text.matchAll(/^\s*-\s*(automaticai\/\S+)\s*$/gm)].map((m) => m[1]);
  if (!listed.length || listed.includes(route)) return { ok: true };
  return { ok: false, why: `${route} is not among the ${listed.length} AutomaticAI models profile ${profile} lists (its gateway key is not scoped to it)` };
}

/** Did the gateway serve the run on its planned route? false when Hermes' fallback chain took over. */
export function routeHonoured(route, tokens) {
  if (!tokens) return null;
  if (tokens.fallback_active) return false;
  const served = tokens.served_models?.length ? tokens.served_models : tokens.model ? [tokens.model] : [];
  return served.length ? served.every((m) => m === route) : null;
}

/** Escalations this ticket already used: the runner's own escalation comments (they survive a retry). */
export function escalationsUsed(ticket) {
  const mark = `[${RUNNER_VERSION} ${ticket.ref} escalate]`;
  return (ticket.comments ?? []).filter((c) => String(c.text ?? "").includes(mark)).length;
}

/** Outage-ended runs of this ticket in the last day, from the receipts (OUTAGE_GRACE turns them into attempts). */
export function recentOutages(ticketId, { dir = triageStateDir(), nowMs = Date.now() } = {}) {
  const file = join(dir, "receipts.jsonl");
  if (!ticketId || !existsSync(file)) return 0;
  let n = 0;
  for (const line of readFileSync(file, "utf8").split("\n").slice(-2000)) {
    try {
      const r = JSON.parse(line);
      if (r.ticket_id === ticketId && r.error_code === PROVIDER_UNAVAILABLE_CAUSE && nowMs - Date.parse(r.ts) < 86_400_000) n++;
    } catch {
      // a torn line
    }
  }
  return n;
}

function lock(ticketId, wallSeconds) {
  const dir = join(triageStateDir(), "locks");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${ticketId}.lock`);
  try {
    if (existsSync(file) && Date.now() - statSync(file).mtimeMs > (wallSeconds * 2 + 600) * 1000) rmSync(file, { force: true });
    closeSync(openSync(file, "wx"));
    return () => rmSync(file, { force: true });
  } catch {
    return null;
  }
}

/** Estimate calls additionally need process status: success JSON from a killed or failed px is not a receipt. */
export function estimatePx(args, { cwd, session, spawnImpl = spawnSync } = {}) {
  const [bin, argv] = commandFor(args);
  const r = spawnImpl(bin, argv, {
    cwd, encoding: "utf8", timeout: 180_000, maxBuffer: 32 * 1024 * 1024,
    env: { ...process.env, PX_AGENT_CLIENT: "krebs-triage", PX_AGENT_SESSION: session ?? "" },
  });
  let document = null;
  try { document = JSON.parse(String(r.stdout ?? "").trim()); } catch { /* unconfirmed */ }
  return { document, status: r.status, signal: r.signal ?? null, error: r.error?.message ?? null };
}

const supportedEstimate = (size) => typeof size === "string" && [...SIZES, "XXL"].includes(size);
const nonempty = (value) => typeof value === "string" && value.trim().length > 0;
const validIdentity = (value) => nonempty(value?.ref) && nonempty(value?.id);
const cleanExit = (result) => result?.status === 0 && !result.signal && !result.error;

/** Validate the optional metadata supplied by Pilot's show; older providers may omit it. */
export function initialEstimateValid(ticket) {
  if (ticket.estimate === undefined) return ticket.size ? supportedEstimate(ticket.size) : ticket.estimate_point == null || ticket.estimate_point === "";
  if (ticket.estimate === null) return false;
  const e = ticket.estimate;
  if (!e || typeof e !== "object" || Array.isArray(e)) return false;
  if (e.status === "unset") return (ticket.size == null || ticket.size === "") && e.point == null && e.value == null && (ticket.estimate_point == null || ticket.estimate_point === "");
  if (e.status !== "set" || !supportedEstimate(ticket.size) || e.value !== ticket.size || !nonempty(e.point)) return false;
  return ticket.estimate_point === undefined || ticket.estimate_point === e.point;
}

/** A single conditional estimate request; Pilot owns any internal provisioning. */
export function writeSize(ref, size, message, { projectPath, session, pxImpl = estimatePx } = {}) {
  return pxImpl(["estimate", ref, size, "--if-unset", "-m", message], { cwd: projectPath, session });
}

export function confirmedSize(result, ticket, requested) {
  const d = result?.document, e = d?.estimate;
  if (!cleanExit(result) || d?.ok !== true || !validIdentity(ticket) || !validIdentity(e) || e.ref !== ticket.ref || e.id !== ticket.id || e.if_unset !== true ||
      typeof e.changed !== "boolean" || !supportedEstimate(e.size) || !nonempty(e.estimate_point)) return null;
  if (e.changed) return e.size === requested && e.previous === null && e.reason === null && nonempty(e.comment_id) ? { size: e.size, source: "written" } : null;
  return e.reason === "already_sized" && e.previous === e.size ? { size: e.size, source: "existing" } : null;
}

/** Readback is an observed current size only, never proof of who wrote it or why the request failed. */
export function observedSize(result, ticket) {
  const e = result?.document?.estimate;
  return cleanExit(result) && result.document?.ok === true && validIdentity(ticket) && validIdentity(e) && e.ref === ticket.ref && e.id === ticket.id &&
    e.status === "set" && supportedEstimate(e.size) && nonempty(e.estimate_point) ? e.size : null;
}

// ---- the run ------------------------------------------------------------------------------

/** A repo's ticket binding: {board, scope, isDefault} from its .project.json, or null. */
function bindingOf(dir) {
  try {
    const tp = JSON.parse(readFileSync(join(dir, ".project.json"), "utf8")).ticket_provider ?? {};
    const board = tp.board_id ?? tp.project_id ?? null;
    return board ? { board, scope: tp.scope_label ? String(tp.scope_label).toLowerCase() : null, isDefault: tp.scope_default === true } : null;
  } catch {
    return null;
  }
}

/**
 * The checkout px must run from to write this ticket. A shared board (TOLT: root, game and forge
 * bind one Plane board) gives each repo a scope_label, and px refuses a write from the wrong one
 * (cross_scope_write); children created there would also be stamped with the wrong repo: label.
 * The scope's own repo is used when it owns the ticket; else the binding of the same board in its
 * neighbourhood (its subdirectories, then its siblings) whose scope_label is the ticket's repo:
 * label, or the board's scope_default binding for a ticket with none. Falls back to `home`.
 */
export function scopeRepo(home, labels = []) {
  const own = bindingOf(home);
  if (!own?.scope) return home;
  const wanted = [...new Set((labels ?? []).map((l) => String(l).toLowerCase()).filter((l) => l.startsWith("repo:")))];
  if (wanted.length > 1) return home; // a scope conflict: px refuses it anywhere; leave the error to px
  const fits = (b) => b && b.board === own.board && (wanted.length ? b.scope === wanted[0] : b.isDefault);
  if (fits(own)) return home;
  const dirsOf = (d) => {
    try {
      return readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith(".") && e.name !== "node_modules").map((e) => join(d, e.name));
    } catch {
      return [];
    }
  };
  for (const dir of [...dirsOf(home), ...dirsOf(dirname(home)).filter((d) => d !== home)]) if (fits(bindingOf(dir))) return dir;
  return home;
}

// Pending intent is immutable until completion. Its identity does not depend on the changing dispatch id.
function intentPath(ticket) {
  const key = createHash("sha256").update(`${ticket.project ?? ""}\0${ticket.id}`).digest("hex");
  return join(triageStateDir(), "pending", `${key}.json`);
}

function intentDigest(data) {
  return createHash("sha256").update(JSON.stringify(data)).digest("hex");
}

function readIntent(path, ticket) {
  let raw;
  try {
    let stat;
    try { stat = lstatSync(path); } catch (err) { if (err.code === "ENOENT") return null; throw err; }
    if (!stat.isFile()) throw new Error("pending triage intent is not a regular file");
    raw = readFileSync(path, "utf8");
  } catch (err) { throw new Error(`pending triage intent unreadable: ${err.message}`); }
  const envelope = JSON.parse(raw);
  const p = envelope?.data;
  if (!p || envelope.digest !== intentDigest(p) || p.version !== 1 || p.ticket_id !== ticket.id || p.ref !== ticket.ref || p.board !== (ticket.project ?? null) ||
      typeof p.project_path !== "string" || !isAbsolute(p.project_path) || !["ticket", "epic"].includes(p.mode) || !SIZES.includes(p.size) || typeof p.intent_id !== "string" || !/^[0-9a-f-]{36}$/.test(p.intent_id) ||
      !(p.workspace === null || (typeof p.workspace === "string" && p.workspace.length > 0)) || !(p.episode === null || Number.isFinite(p.episode)) || (p.mode === "ticket" && Object.hasOwn(p, "own_work") && !settledOwnWork(p.own_work)) || p.proposal?.verdict !== "triaged" || !Array.isArray(p.proposal.subtasks) || !p.proposal.subtasks.length ||
      !["todo", "backlog"].includes(p.rule?.state) || typeof p.rule.blocks_parent !== "boolean" || !(p.handle === null || typeof p.handle === "string") ||
      !["acceptance_criteria", "scope_in", "scope_out", "test_notes", "risks", "labels_add", "plan_outline"].every((k) => Array.isArray(p.proposal[k]) && p.proposal[k].every((v) => typeof v === "string")) ||
      !p.proposal.subtasks.every((t) => t && typeof t.title === "string" && t.title && typeof t.why === "string" && (t.size === null || typeof t.size === "string"))) {
    throw new Error("pending triage intent is corrupt or does not match the ticket");
  }
  return p;
}

function syncDir(dir) {
  const fd = openSync(dir, "r");
  try { fsyncSync(fd); } finally { closeSync(fd); }
}

function saveIntent(path, data) {
  const dir = dirname(path);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const tmp = `${path}.${randomUUID()}.tmp`;
  try {
    const fd = openSync(tmp, "wx", 0o600);
    try { writeFileSync(fd, JSON.stringify({ data, digest: intentDigest(data) })); fsyncSync(fd); }
    finally { closeSync(fd); }
    // Never overwrite a competing intent; only the winner may perform child effects.
    linkSync(tmp, path);
    syncDir(dir);
  } finally { rmSync(tmp, { force: true }); }
}

function clearIntent(path) {
  rmSync(path);
  syncDir(dirname(path));
}

async function currentTriageEpisode(ticket, opts, projectPath) {
  if (opts.readEpisodeImpl) return opts.readEpisodeImpl(ticket);
  if (!ticket.id || !ticket.project) return { ok: false, why: "ticket has no board or id" };
  try {
    const dir = pilotDir();
    const { Plane } = await import(pathToFileURL(join(dir, "src", "plane.js")).href);
    const { loadConfig } = await import(pathToFileURL(join(dir, "src", "config.js")).href);
    const binding = loadConfig({}, { cwd: projectPath });
    if (binding.provider !== "plane" || !binding.workspace || binding.board !== ticket.project) throw new Error("project provider or board binding does not match ticket");
    const result = await readEpisode(new Plane(binding), { ticket: { id: ticket.id, stateName: ticket.state_name }, stage: "triage", ws: binding.workspace, board: binding.board });
    return { ...result, workspace: binding.workspace };
  } catch (err) { return { ok: false, why: `activity log unreadable: ${err.message}` }; }
}

function episodeValue(value) {
  if (value === Number.NEGATIVE_INFINITY) return null;
  if (!Number.isFinite(value)) throw new Error("invalid triage episode");
  return value;
}

export async function runTriage(opts) {
  const { projectPath: homePath, ref, profile, dryRun = false, noJev = false } = opts;
  let projectPath = homePath;
  const session = (opts.triageId ?? opts.commandId ?? "manual").slice(0, 8);
  const receipt = {
    ts: new Date().toISOString(), runner: RUNNER_VERSION, key: ref, profile, project_path: projectPath,
    command_id: opts.commandId ?? null, triage_id: opts.triageId ?? null, board_id: opts.boardId ?? null, ticket_id: opts.ticketId ?? null,
    dry_run: dryRun, runs: [],
  };
  let policy;
  try {
    policy = loadPolicy();
  } catch (err) {
    return { ...receipt, outcome: "failed", error_code: "policy_unavailable", error: err.message };
  }
  receipt.policy = { version: policy.version, digest: policy.digest };

  const shown = px(["show", ref], { cwd: projectPath, session });
  if (!shown.ok) return { ...receipt, outcome: "failed", error_code: "ticket_unreadable", error: shown.error };
  let ticket = shown.ticket;
  if (!validIdentity(ticket)) return { ...receipt, outcome: "failed", error_code: "ticket_identity_invalid", error: "resolved ticket must have a nonempty ref and id" };
  const shownIdentity = { id: ticket.id, project: ticket.project, ref: ticket.ref };
  receipt.ticket_id ??= ticket.id;
  // Every write goes through the checkout that owns the ticket's scope on a shared board.
  projectPath = scopeRepo(homePath, ticket.label_names);
  if (projectPath !== homePath) receipt.px_cwd = projectPath;
  const blocked = triageBlock(ticket);
  if (blocked) {
    // A crash after the final stamp may leave a stale file. Only our own completed
    // write-up, in the same episode, proves this intent can be retired.
    if (!dryRun && blocked === "already lifecycle:triaged") {
      try {
        const path = intentPath(ticket);
        const done = readIntent(path, ticket);
        if (done && (ticket.comments ?? []).some((c) => String(c.text ?? "").includes(`[${RUNNER_VERSION} ${ref} ${done.size} ${done.intent_id.slice(0, 8)}]`))) {
          const episode = await currentTriageEpisode(ticket, opts, projectPath);
          if (episode.ok && (episode.workspace ?? null) === done.workspace && episodeValue(episode.startMs) === done.episode) clearIntent(path);
        }
      } catch { /* Leave uncertain state for inspection, never turn a skip into a write. */ }
    }
    return { ...receipt, outcome: "skipped", why: blocked };
  }

  if (pendingEstimate(ticket, triageStateDir())) return { ...receipt, outcome: "failed", error_code: "estimate_pending_reconciliation", error: "prior own-work request is unresolved; do not retry blindly" };
  const pendingPath = intentPath(ticket);
  let pending;
  try { pending = readIntent(pendingPath, ticket); }
  catch (err) { return { ...receipt, outcome: "failed", error_code: "intent_unreadable", error: err.message }; }
  if (pending && !dryRun) {
    const replayEstimate = pending.mode === "epic" ? null : (pending.own_work ?? classifyOwnWork(ticket));
    if (pending.mode !== "epic" && !sameOwnWork(replayEstimate, ticket)) return { ...receipt, outcome: "failed", error_code: "estimate_changed_or_unknown", error: "pending child intent requires the same own-work estimate" };
    const episode = await currentTriageEpisode(ticket, opts, projectPath);
    let current;
    try { if (!episode.ok) throw new Error(episode.why); current = episodeValue(episode.startMs); }
    catch (err) { return { ...receipt, outcome: "failed", error_code: "intent_episode_unreadable", error: err.message }; }
    if (current !== pending.episode || (episode.workspace ?? null) !== pending.workspace) return { ...receipt, outcome: "failed", error_code: "intent_episode_changed", error: "pending child intent belongs to a different triage episode or workspace" };
    if (pending.project_path !== resolve(projectPath)) return { ...receipt, outcome: "failed", error_code: "intent_scope_changed", error: "pending child intent belongs to a different project binding" };
    const again = px(["show", ref], { cwd: projectPath, session });
    if (!again.ok) return { ...receipt, outcome: "failed", error_code: "ticket_unreadable", error: again.error };
    ticket = again.ticket;
    const late = triageBlock(ticket);
    if (late) return { ...receipt, outcome: "skipped", why: `changed during triage: ${late}` };
    const finalEpisode = await currentTriageEpisode(ticket, opts, projectPath);
    if (pending.mode !== "epic" && !sameOwnWork(replayEstimate, ticket)) return { ...receipt, outcome: "failed", error_code: "estimate_changed_or_unknown", error: "own-work changed during intent replay" };
    try {
      if (!finalEpisode.ok || (finalEpisode.workspace ?? null) !== pending.workspace || episodeValue(finalEpisode.startMs) !== pending.episode) throw new Error(finalEpisode.why ?? "triage episode or workspace changed");
    } catch (err) { return { ...receipt, outcome: "failed", error_code: "intent_episode_changed", error: err.message }; }
    const replayMode = isContainer((ticket.label_names ?? []).map((l) => String(l).toLowerCase())) ? "epic" : "ticket";
    if (ticket.id !== pending.ticket_id || ticket.project !== pending.board || ticket.ref !== pending.ref || replayMode !== pending.mode || (replayMode === "epic" && epicHandle(ticket.label_names) !== pending.handle) || resolve(scopeRepo(homePath, ticket.label_names)) !== pending.project_path) return { ...receipt, outcome: "failed", error_code: "intent_scope_changed", error: "ticket identity or project binding changed" };
    const applied = applyProposal(ticket, pending.proposal, pending.size, { projectPath, session, triageId: pending.intent_id, policy, mode: pending.mode, intent: pending });
    if (applied.outcome === "triaged") {
      try { clearIntent(pendingPath); } catch (err) { applied.warnings = [...(applied.warnings ?? []), `intent cleanup: ${err.message}`]; }
    }
    return { ...receipt, size: pending.size, mode: pending.mode, intent_replayed: true, ...applied };
  }

  // ---- numeric own-work and independent workflow budget -----------------------------------
  const mode = isContainer((ticket.label_names ?? []).map((l) => String(l).toLowerCase())) ? "epic" : "ticket";
  receipt.mode = mode;
  const proposalPoints = proposeOwnWork(ticket);
  // A direct-child listing does not establish complete descendant membership.
  receipt.own_work_rollup = { ...rollupOwnWork([classifyOwnWork(ticket).points, null]), scope: "subtree_unverified" };
  if (mode !== "epic") {
    const current = classifyOwnWork(ticket);
    receipt.own_work = current;
    if (pendingEstimate(ticket, triageStateDir())) return { ...receipt, outcome: "failed", error_code: "estimate_pending_reconciliation", error: "prior own-work request is unresolved; do not retry blindly" };
    // A legacy t-shirt estimate is never converted or overwritten here (Pilot's migration owns that): triage goes on beside it.
    if (current.status === "legacy") receipt.proposed_own_work = proposalPoints;
    if (current.status === "unknown") return { ...receipt, outcome: "failed", error_code: "estimate_initial_unknown", proposed_own_work: proposalPoints, error: "native own-work state is unknown" };
    if (current.status === "unset") {
      receipt.proposed_own_work = proposalPoints;
      if (!dryRun) {
        const reservation = reserveEstimate(ticket, proposalPoints.points, triageStateDir());
        if (reservation.pending) return { ...receipt, outcome: "failed", error_code: "estimate_pending_reconciliation" };
        const operationId = reservation.intent.operation_id;
        const wrote = estimatePx(["estimate", ref, String(proposalPoints.points), "--if-unset", "--operation-id", operationId], { cwd: projectPath, session });
        const confirmed = confirmOwnWork(wrote, ticket, proposalPoints.points, operationId);
        if (!confirmed) {
          const refusal = confirmRefusal(wrote, ticket, operationId);
          if (refusal) {
            clearEstimate(reservation);
            receipt.estimate_diagnostic = refusal;
            if (!BOARD_WITHOUT_POINTS.includes(refusal.reason)) return { ...receipt, outcome: "failed", error_code: "estimate_refused", error: `Pilot refused the estimate without attempting a write: ${refusal.reason}` };
            // Nothing was written and nothing can be on this board: the ticket stays visibly unset.
            receipt.own_work = { ...current, unstorable: refusal.reason };
          } else return { ...receipt, outcome: "failed", error_code: "estimate_unconfirmed_state_unknown", error: "numeric estimate outcome unconfirmed; pending intent retained", estimate_diagnostic: { write: wrote, operation_id: operationId } };
        } else {
          receipt.own_work = confirmed;
          clearEstimate(reservation);
        }
      }
    }
  }
  receipt.own_work_rollup = { ...rollupOwnWork([receipt.own_work?.points ?? null, null]), scope: "subtree_unverified" };
  if (mode !== "epic" && classifyOwnWork(ticket).status === "set") receipt.migration_evidence = opts.migrationOperationId && opts.migrationJournalDir && opts.migrationWorkspace ? await migrationEvidence({ operationId: opts.migrationOperationId, directory: opts.migrationJournalDir, workspace: opts.migrationWorkspace, ticket }) : await discoverMigrationEvidence({ ticket, projectPath });
  let size;
  let sizeSource;
  if (mode === "epic") { size = "XL"; sizeSource = "container"; }
  else if (opts.size) { size = opts.size; sizeSource = "forced"; }
  // A legacy t-shirt size IS a workflow size (this runner or a person wrote it as one), so it still picks the budget.
  else if (receipt.own_work.status === "legacy") { size = receipt.own_work.size === "XXL" ? "XL" : receipt.own_work.size; sizeSource = "existing"; }
  else {
    const sized = await sizeTicket(ticket, { jev: noJev ? false : undefined, sizer: policy.sizer ?? undefined });
    size = sized.size; sizeSource = sized.source;
    receipt.sizer = { version: SIZER_VERSION, thresholds: policy.sizer?.version ?? "default", size: sized.size, source: sized.source, floor: sized.floor, basis: sized.basis, jev: sized.jev?.size ? { size: sized.jev.size, confidence: sized.jev.confidence, model: sized.jev.model, latency_ms: sized.jev.latency_ms } : { error: sized.jev?.error ?? null } };
  }
  receipt.size = size;
  receipt.size_source = sizeSource;

  // ---- context the packs share --------------------------------------------------------------
  const schema = px(["schema", "export"], { cwd: projectPath, session });
  const boardLabels = (schema.labels ?? []).map((l) => l.name).filter((n) => n && !/^(?:lifecycle:|agent:|repo:)/i.test(n) && !isContainer([n.toLowerCase()]));
  const listed = px(["task", "list"], { cwd: projectPath, session });
  const neighbours = (listed.issues ?? [])
    .filter((i) => i.id !== ticket.id && (i.state_group === "unstarted" || i.state_group === "started"))
    .sort((a, b) => String(b.updated_at ?? "").localeCompare(String(a.updated_at ?? "")))
    .map((i) => `${ticket.identifier ? `${ticket.identifier}-` : "#"}${i.sequence_id} ${i.name} [${i.state_name}]${i.size ? ` (${i.size})` : ""}`);
  let projectJson = null;
  try {
    projectJson = JSON.parse(readFileSync(join(projectPath, ".project.json"), "utf8"));
  } catch {
    projectJson = null;
  }

  // ---- run, escalating at most once per episode ---------------------------------------------
  let escalatedFrom = null;
  // Escalations already spent on this ticket survive a retry: they are its own escalate comments.
  let escalations = escalationsUsed(ticket);
  if (escalations) receipt.escalations_before = escalations;
  for (;;) {
    let startingEpisode = null;
    let startingWorkspace = null;
    if (!dryRun && childRule(policy, size, mode)) {
      const episode = await currentTriageEpisode(ticket, opts, projectPath);
      try { if (!episode.ok) throw new Error(episode.why); startingEpisode = episodeValue(episode.startMs); startingWorkspace = episode.workspace ?? null; }
      catch (err) { return { ...receipt, outcome: "failed", error_code: "intent_episode_unreadable", error: err.message }; }
    }
    const caps = policy.sizes[size];
    const nonce = randomUUID().replace(/-/g, "").slice(0, 12);
    // Admission: the pack shrinks until one call fits the budget; the turns are what the budget affords.
    let trim = 0;
    let pack;
    let prompt;
    let adm;
    for (;;) {
      pack = buildPack(ticket, size, policy, { projectPath, boardLabels, neighbours, projectJson, trim });
      prompt = buildPrompt(policy, size, { key: ticket.ref, pack, escalatedFrom, nonce, mode });
      adm = admission(policy, size, prompt.length);
      if (adm.ok || trim >= 3) break;
      trim++;
    }
    const queryFile = join(tmpdir(), `krebs-triage-${ticket.id}-${size}-${nonce}.txt`);
    const argv = hermesArgv(policy, size, { profile, queryFile, maxTurns: adm.turns });
    const planned = { route: caps.route, max_turns: adm.turns, policy_max_turns: caps.max_turns, token_budget: caps.token_budget, per_call_estimate: adm.per_call, pack_trim: trim, wall_seconds: caps.wall_seconds };
    if (dryRun) {
      const servable = routeServable(profile, caps.route);
      return { ...receipt, outcome: adm.ok && servable.ok ? "planned" : "failed", ...(adm.ok ? (servable.ok ? {} : { error_code: "route_unavailable", error: servable.why }) : { error_code: "budget_admission" }), ...planned, argv: [HERMES, ...argv], prompt_chars: prompt.length, pack_keys: Object.keys(pack), comments_in_pack: pack.ticket.comments?.length ?? 0, prompt: opts.showPrompt ? prompt : undefined };
    }
    if (!adm.ok) return { ...receipt, outcome: "failed", error_code: "budget_admission", error: `one ${size} call (~${adm.per_call} tokens) does not fit the ${caps.token_budget} budget even with the pack trimmed` };
    // The size's model role is a cap like the others: a route the profile's key cannot call would be
    // served silently by the fallback chain, so it is refused before any spend.
    const servable = routeServable(profile, caps.route);
    if (!servable.ok) return { ...receipt, outcome: "failed", error_code: "route_unavailable", error: servable.why, runs: [...receipt.runs, { size, mode, ...planned }] };
    writeFileSync(queryFile, prompt, "utf8");
    const res = await runHermes(argv, { wallSeconds: caps.wall_seconds, cwd: projectPath, profile, nonce, budget: caps.token_budget, pollMs: (policy.budget?.poll_seconds ?? 2) * 1000 });
    rmSync(queryFile, { force: true });
    const tokens = sessionTokens(profile, res.session);
    const honoured = routeHonoured(caps.route, tokens);
    const run = {
      size, mode, ...planned, nonce,
      session_id: res.session, exit: res.code, killed: res.killed, stop_reason: res.stop_reason, interrupted: res.interrupted?.ok ?? null,
      wall_ms: res.wall_ms, tokens, over_budget: tokens ? tokens.total > caps.token_budget : null, prompt_chars: prompt.length,
      comments_in_pack: pack.ticket.comments?.length ?? 0,
      served_model: tokens?.served_models?.join(",") || tokens?.model || null, route_honoured: honoured,
    };
    receipt.runs.push(run);
    if (honoured === false) receipt.route_fallback = { planned: caps.route, served: run.served_model };
    if (res.stop_reason === "token_budget") return { ...receipt, outcome: "failed", error_code: "token_budget", error: `stopped at ${tokens?.total ?? res.peak_tokens} tokens (budget ${caps.token_budget})` };
    if (res.stop_reason) return { ...receipt, outcome: "failed", error_code: "wall_clock", error: `stopped at ${caps.wall_seconds}s` };
    if (res.code !== 0 || !res.stdout.trim()) {
      const tail = res.stderr.trim().split("\n").slice(-3).join(" ");
      // An outage does not count as an attempt, but only OUTAGE_GRACE times a day per ticket:
      // a failure that merely looks like one cannot retry forever.
      const outage = OUTAGE.test(tail) && recentOutages(receipt.ticket_id) < OUTAGE_GRACE;
      return { ...receipt, outcome: "failed", error_code: outage ? PROVIDER_UNAVAILABLE_CAUSE : "model_failed", error: tail.slice(0, 400) };
    }
    const existingChildren = (ticket.sub_issues ?? []).map((c) => c.name);
    const checked = validateProposal(extractJson(res.stdout), size, policy, boardLabels, { mode, existingChildren });
    if (!checked.ok) return { ...receipt, outcome: "failed", error_code: "invalid_proposal", error: checked.why };
    const proposal = checked.proposal;

    // Re-read before any write: a person may have moved, held or triaged it meanwhile.
    const again = px(["show", ref], { cwd: projectPath, session });
    if (!again.ok) return { ...receipt, outcome: "failed", error_code: "ticket_unreadable", error: again.error };
    ticket = again.ticket;
    const late = triageBlock(ticket);
    if (late) return { ...receipt, outcome: "skipped", why: `changed during triage: ${late}` };
    if (mode !== "epic" && (ticket.id !== shownIdentity.id || ticket.ref !== shownIdentity.ref || ticket.project !== shownIdentity.project || !sameOwnWork(receipt.own_work, ticket))) return { ...receipt, outcome: "failed", error_code: "estimate_changed_or_unknown", error: "ticket identity or own-work changed or is no longer confirmed" };
    // Workflow escalation changes only the budget, never native own-work points.
    if (proposal.verdict === "escalate") {
      const next = decideEscalation({ size, escalations, allowed: policy.escalations, mode, to: proposal.escalate_to });
      if (next) {
        escalations++;
        const note = `[${RUNNER_VERSION} ${ticket.ref} escalate] ${size} -> ${next}: ${proposal.escalate_reason || "the triage found more scope than its size"}`;
        // The marker comment is what counts the escalation across retries, so it is always posted.
        px(["comment", ref, "-m", note], { cwd: projectPath, session });
        escalatedFrom = size;
        size = next;
        receipt.escalated_from = escalatedFrom;
        receipt.size = size;
        continue;
      }
      const why = `[${RUNNER_VERSION} ${ticket.ref}] triage at ${size} asked to escalate again (${proposal.escalate_reason || "no reason given"}); parked instead of looping. Review the workflow budget and remove lifecycle:needs-input.`;
      const parked = px(["attention", ref, "-m", why], { cwd: projectPath, session });
      return { ...receipt, outcome: "parked", why, ok_write: parked.ok };
    }
    if (proposal.verdict === "needs_input") {
      const asked = px(["attention", ref, "-m", proposal.question], { cwd: projectPath, session });
      return { ...receipt, outcome: asked.ok ? "needs_input" : "failed", ...(asked.ok ? {} : { error_code: "apply_failed", error: asked.error }) };
    }
    let intent = null;
    if (proposal.subtasks?.length && childRule(policy, size, mode)) {
      const episode = await currentTriageEpisode(ticket, opts, projectPath);
      let episodeStart;
      try { if (!episode.ok) throw new Error(episode.why); episodeStart = episodeValue(episode.startMs); }
      catch (err) { return { ...receipt, outcome: "failed", error_code: "intent_episode_unreadable", error: err.message }; }
      if (episodeStart !== startingEpisode || (episode.workspace ?? null) !== startingWorkspace) return { ...receipt, outcome: "failed", error_code: "intent_episode_changed", error: "triage episode or workspace changed while generating proposal" };
      // Close the gap between the episode read and the first child mutation.
      const final = px(["show", ref], { cwd: projectPath, session });
      if (!final.ok) return { ...receipt, outcome: "failed", error_code: "ticket_unreadable", error: final.error };
      ticket = final.ticket;
      const finalBlock = triageBlock(ticket);
      if (finalBlock) return { ...receipt, outcome: "skipped", why: `changed during triage: ${finalBlock}` };
      if (mode !== "epic" && !sameOwnWork(receipt.own_work, ticket)) return { ...receipt, outcome: "failed", error_code: "estimate_changed_or_unknown", error: "own-work changed before child effects" };
      const finalEpisode = await currentTriageEpisode(ticket, opts, projectPath);
      try { if (!finalEpisode.ok || (finalEpisode.workspace ?? null) !== startingWorkspace || episodeValue(finalEpisode.startMs) !== episodeStart) throw new Error(finalEpisode.why ?? "triage episode or workspace changed"); }
      catch (err) { return { ...receipt, outcome: "failed", error_code: "intent_episode_changed", error: err.message }; }
      const actualMode = isContainer((ticket.label_names ?? []).map((l) => String(l).toLowerCase())) ? "epic" : "ticket";
      if (ticket.id !== shownIdentity.id || ticket.project !== shownIdentity.project || ticket.ref !== shownIdentity.ref || actualMode !== mode || (mode === "epic" && epicHandle(ticket.label_names) !== epicHandle(again.ticket.label_names)) || scopeRepo(homePath, ticket.label_names) !== projectPath) return { ...receipt, outcome: "failed", error_code: "intent_scope_changed", error: "ticket scope or container identity changed during triage" };
      intent = { version: 1, ticket_id: ticket.id, ref: ticket.ref, board: ticket.project ?? null, workspace: startingWorkspace, project_path: resolve(projectPath), episode: episodeStart, intent_id: randomUUID(), size, mode, own_work: mode === "epic" ? null : receipt.own_work, rule: childRule(policy, size, mode), handle: mode === "epic" ? epicHandle(ticket.label_names) : null, proposal };
      try { saveIntent(pendingPath, intent); }
      catch (err) { return { ...receipt, outcome: "failed", error_code: "intent_write_failed", error: err.message }; }
    }
    const applied = applyProposal(ticket, proposal, size, { projectPath, session, triageId: intent?.intent_id ?? opts.triageId, policy, mode, intent });
    if (intent && applied.outcome === "triaged") {
      try { clearIntent(pendingPath); } catch (err) { applied.warnings = [...(applied.warnings ?? []), `intent cleanup: ${err.message}`]; }
    }
    return { ...receipt, ...applied };
  }
}

/** The size an escalation moves to (one up, never a jump), or null when it must park instead. */
export function decideEscalation({ size, escalations, allowed, mode = "ticket", to }) {
  if (mode === "epic") return null; // an epic is planned at XL already
  const up = sizeUp(size);
  if (!up || escalations >= allowed) return null;
  return SIZES.indexOf(to) >= SIZES.indexOf(up) ? up : null;
}

/** The epic:<slug> handle of a container's labels, or null (a bare `epic` label has none). */
export function epicHandle(labels) {
  return (labels ?? []).map(String).find((l) => /^epic:[a-z0-9][a-z0-9-]*$/i.test(l)) ?? null;
}

/**
 * File the proposal's children through px. A persisted intent uses its UUID and child index as the
 * key; direct callers without an intent use the legacy parent/title key. Pilot verifies the payload
 * on adoption. A child of an
 * L/XL ticket blocks the parent (so the dispatch guard's "no open blocking relation" holds the
 * parent until its children are done); an epic container's stories join the epic instead (the
 * epic is a container and is never dispatched). Returns {children, errors}.
 */
export function fileChildren(ticket, proposal, size, { policy, mode = "ticket", projectPath, session, pxImpl = px, intent = null }) {
  const rule = intent?.rule ?? childRule(policy, size, mode);
  const children = [];
  const errors = [];
  if (!rule) return { children, errors };
  const verb = rule.state === "todo" ? "todo" : "backlog";
  const handle = mode === "epic" ? (intent ? intent.handle : epicHandle(ticket.label_names)) : null;
  const seenRefs = new Set();
  const proposedRefs = new Set();
  const linkChild = (child) => {
    if (seenRefs.has(child.ref)) return;
    seenRefs.add(child.ref);
    if (rule.blocks_parent) {
      const linked = pxImpl(["link", "add", child.ref, ticket.ref, "--blocks"], { cwd: projectPath, session });
      const l = linked.link;
      child.blocks_parent = Boolean(linked.ok && l?.verified === true && l.dry_run === false && l.type === "blocks" && l.from?.ref === child.ref && l.to?.ref === ticket.ref);
      if (!child.blocks_parent) errors.push(`${child.ref} blocks ${ticket.ref}: ${linked.error ?? "relation not confirmed"}`);
    }
    children.push(child);
  };
  (proposal.subtasks ?? []).forEach((t, i) => {
    // Only Pilot's keyed create establishes ownership; title equality is not provenance.
    const key = intent
      ? `krebs-triage:${ticket.id}:${intent.intent_id}:${i}`
      : `krebs-triage:${ticket.id}:${createHash("sha1").update(t.title.toLowerCase()).digest("hex").slice(0, 12)}`;
    const args = [verb, "create", t.title, "--idempotency-key", key, "--idempotency-source", "krebs-triage",
      "-d", `${t.why || t.title}\n\nFiled by triage of ${ticket.ref} (${mode === "epic" ? "epic story" : `${size} subtask`}).`];
    if (mode !== "epic" || !handle) args.push("--parent", ticket.ref);
    const made = pxImpl(args, { cwd: projectPath, session });
    const idem = made.idempotency;
    const winner = idem?.reconcile?.winner;
    const outcome = idem?.outcome;
    const validOutcome = (outcome === "created" && made.was_created === true && made.adopted === false) ||
      (["adopted", "recovered", "lost_race"].includes(outcome) && made.was_created === false && made.adopted === true);
    const identityConfirmed = made.ok && made.idempotencyKey === key && idem?.fingerprint_verified === true && validOutcome &&
      typeof made.id === "string" && made.id.length > 0 && typeof made.ref === "string" && made.ref.length > 0 && winner?.id === made.id && winner?.ref === made.ref &&
      made.created && typeof made.created === "object" && !Array.isArray(made.created) && made.created.id === made.id && made.created.ref === made.ref &&
      made.created.created === made.was_created && made.created.adopted === made.adopted;
    const childRef = identityConfirmed ? made.ref : null;
    if (!childRef) {
      errors.push(`child ${i + 1} ${t.title}: ${made.error ?? "keyed child identity not confirmed"}`);
      return;
    }
    if (proposedRefs.has(childRef)) {
      errors.push(`child ${i + 1} ${t.title}: duplicate child ref ${childRef}`);
      return;
    }
    proposedRefs.add(childRef);
    const child = { ref: childRef, title: t.title, size: t.size, adopted: Boolean(made.adopted) };
    linkChild(child);
    // Child workflow size is planning guidance only; its own-work is estimated in its own triage.
  });
  if (handle && children.length) {
    const joined = pxImpl(["epic", "add", ticket.ref, ...children.map((c) => c.ref)], { cwd: projectPath, session });
    if (!joined.ok) errors.push(`epic add: ${joined.error}`);
    for (const c of children) c.epic = joined.ok ? handle : null;
  }
  return { children, errors };
}

/**
 * Apply a validated triaged proposal through px; lifecycle:triaged is the last write. L/XL file
 * their children first (a failed child is apply_failed: no stamp, so the next tick retries and
 * the idempotency keys adopt what landed). An XL's planning page goes into a thin description,
 * else into its own marked comment.
 */
export function applyProposal(ticket, proposal, size, { projectPath, session, triageId, pxImpl = px, policy = null, mode = "ticket", intent = null }) {
  const ref = ticket.ref;
  const writes = [];
  const errors = [];
  const step = (what, args) => {
    const r = pxImpl(args, { cwd: projectPath, session });
    writes.push({ what, ok: Boolean(r.ok) });
    if (!r.ok) errors.push(`${what}: ${r.error}`);
    return r;
  };
  const marker = `[${RUNNER_VERSION} ${ref} ${size}${triageId ? ` ${triageId.slice(0, 8)}` : ""}]`;
  const comments = ticket.comments ?? [];
  // A prior write-up is not evidence that every dependency is present.
  const already = comments.some((c) => intent
    ? String(c.text ?? "").includes(marker)
    : String(c.text ?? "").includes(`[${RUNNER_VERSION} ${ref} `) && !/ (?:escalate|plan)\]/.test(String(c.text ?? "")));
  let children = [];
  if (policy && proposal.subtasks?.length) {
    const filed = fileChildren(ticket, proposal, size, { policy, mode, projectPath, session, pxImpl, intent });
    children = filed.children;
    writes.push({ what: "children", ok: !filed.errors.length, refs: children.map((c) => c.ref) });
    if (filed.errors.length) return { outcome: "failed", error_code: "apply_failed", error: filed.errors.join("; "), writes, children };
  }
  const body = writeUp(proposal, size, marker, { children });
  const thin = String(ticket.description_text ?? "").trim().length < THIN_DESCRIPTION;
  const plan = size === "XL" && proposal.planning_doc ? proposal.planning_doc : "";
  if (thin) {
    // A thin description becomes the triaged one: the author's words first, then the write-up (and the planning page).
    const file = join(tmpdir(), `krebs-triage-desc-${ticket.id}-${process.pid}.txt`);
    const original = String(ticket.description_text ?? "").trim();
    writeFileSync(file, `${original ? `${original}\n\n` : ""}${body.replace(marker, "").trim()}${plan ? `\n\n# Planning\n\n${plan}` : ""}\n`, "utf8");
    step("description", ["task", "update", ref, "--description-file", file]);
    rmSync(file, { force: true });
  } else if (plan) {
    const planMark = `[${RUNNER_VERSION} ${ref} XL plan]`;
    if (!comments.some((c) => String(c.text ?? "").includes(planMark))) step("planning page", ["comment", ref, "-m", `${planMark}\n\n${plan}`]);
  }
  if (!already) step("comment", ["comment", ref, "-m", thin ? `${marker} triaged at ${size}: acceptance criteria are in the description.${children.length ? ` Children: ${children.map((c) => c.ref).join(", ")}.` : ""}` : body]);
  const have = new Set((ticket.label_names ?? []).map((l) => l.toLowerCase()));
  for (const label of proposal.labels_add) if (!have.has(label.toLowerCase())) step(`label ${label}`, ["label", "add", ref, label]);
  if (proposal.priority && (!ticket.priority || ticket.priority === "none")) step("priority", ["task", "update", ref, "--priority", proposal.priority]);
  // The pipeline's completion marker, last, only when the write-up (and planning page) landed.
  const core = writes.filter((w) => w.what === "comment" || w.what === "description" || w.what === "planning page");
  const landed = core.every((w) => w.ok) && (already || core.some((w) => w.ok));
  if (!landed) return { outcome: "failed", error_code: "apply_failed", error: errors.join("; "), writes, children };
  const stamped = step("triaged", ["label", "add", ref, TRIAGED]);
  return stamped.ok
    ? { outcome: "triaged", writes, children, ...(errors.length ? { warnings: errors } : {}) }
    : { outcome: "failed", error_code: "apply_failed", error: errors.join("; "), writes, children };
}

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const key = a.replace(/^--/, "").replace(/-([a-z])/g, (_, c) => c.toUpperCase());
    if (["dryRun", "noJev", "json", "showPrompt"].includes(key)) out[key] = true;
    else out[key] = argv[++i];
  }
  return out;
}

// Failures another run would repeat exactly, until a person changes something. Krebs parks the ticket on the
// first one instead of spending every retry on it (turns.mjs). Anything a later read could change is not here.
const UNRETRYABLE = new Set(["estimate_pending_reconciliation", "estimate_unconfirmed_state_unknown", "intent_unreadable"]);
export function unretryable(result) {
  return UNRETRYABLE.has(result.error_code) || (result.error_code === "estimate_refused" && result.estimate_diagnostic?.reason === "managed_board");
}

/** Journal triage.end (only for a krebs-launched run) and append the receipt. */
export function recordEnd(result, { journalPath = defaultJournalPath(), agentId } = {}) {
  const total = result.runs?.reduce((n, r) => n + (r.tokens?.total ?? 0), 0) ?? 0;
  const calls = result.runs?.reduce((n, r) => n + (r.tokens?.calls ?? 0), 0) ?? 0;
  const final = { ...result, tokens_total: total, calls_total: calls };
  if (!result.dry_run) {
    try {
      const dir = triageStateDir();
      mkdirSync(dir, { recursive: true });
      appendFileSync(join(dir, "receipts.jsonl"), `${JSON.stringify({ ...final, prompt: undefined })}\n`);
    } catch {
      // receipts are best effort; the journal below is what krebs reads
    }
    if (result.command_id) {
      new Journal(journalPath).append({
        ts: new Date().toISOString(),
        action: "triage.end",
        ok: true,
        command_id: result.command_id,
        triage_id: result.triage_id,
        agent_id: agentId ?? result.profile,
        board_id: result.board_id,
        ticket_id: result.ticket_id,
        key: result.key,
        outcome: result.outcome,
        error_code: result.error_code ?? null,
        ...(result.outcome === "failed" ? { error: String(result.error ?? "").slice(0, 300), retryable: !unretryable(result) } : {}),
        size: result.size ?? null,
        escalated_from: result.escalated_from ?? null,
        session_ids: (result.runs ?? []).map((r) => r.session_id).filter(Boolean),
        tokens: total,
        calls,
        served_models: [...new Set((result.runs ?? []).map((r) => r.served_model).filter(Boolean))],
        route_honoured: (result.runs ?? []).some((r) => r.route_honoured === false) ? false : (result.runs ?? []).some((r) => r.route_honoured) ? true : null,
      });
    }
  }
  return final;
}

async function main() {
  const a = parseArgs(process.argv.slice(2));
  if (!a.projectPath || !a.ref || !a.profile) {
    console.error("usage: triage-runner.mjs --project-path DIR --ref KEY --profile PM [--command-id ID --triage-id ID --board-id UUID --ticket-id UUID] [--size S] [--no-jev] [--dry-run] [--journal PATH] [--migration-operation-id ID --migration-journal-dir DIR --migration-workspace WORKSPACE]");
    process.exit(2);
  }
  if ([a.migrationOperationId, a.migrationJournalDir, a.migrationWorkspace].some(Boolean) && ![a.migrationOperationId, a.migrationJournalDir, a.migrationWorkspace].every(Boolean)) {
    console.error("migration evidence requires --migration-operation-id ID --migration-journal-dir DIR --migration-workspace WORKSPACE");
    process.exit(2);
  }
  if (a.size && !SIZES.includes(String(a.size).toUpperCase())) {
    console.error(`--size takes ${SIZES.join(", ")}`);
    process.exit(2);
  }
  const opts = { ...a, size: a.size ? String(a.size).toUpperCase() : undefined };
  let policyWall = 1200;
  try {
    policyWall = Math.max(...Object.values(loadPolicy().sizes).map((s) => s.wall_seconds));
  } catch {
    // runTriage reports the policy error
  }
  const release = opts.dryRun ? () => {} : lock(opts.ticketId ?? opts.ref, policyWall * 2);
  if (!release) {
    console.log(JSON.stringify({ ok: true, outcome: "skipped", why: "another triage run holds this ticket" }));
    return;
  }
  let result;
  try {
    result = await runTriage(opts);
  } catch (err) {
    result = { key: opts.ref, profile: opts.profile, command_id: opts.commandId ?? null, triage_id: opts.triageId ?? null, board_id: opts.boardId ?? null, ticket_id: opts.ticketId ?? null, outcome: "failed", error_code: "runner_crashed", error: String(err?.stack ?? err).slice(0, 800), runs: [] };
  } finally {
    release();
  }
  const final = recordEnd(result, { agentId: opts.agentId, ...(opts.journal ? { journalPath: opts.journal } : {}) });
  console.log(JSON.stringify({ ok: final.outcome !== "failed", ...final }, null, opts.json ? 2 : 0));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
