#!/usr/bin/env node
// The t-shirt triage runner: one ticket, sized, triaged under its size's caps, applied.
//
//   node tick/triage-runner.mjs --project-path DIR --ref KEY --profile PM-PROFILE
//        [--command-id ID --triage-id ID --agent-id ID --board-id UUID --ticket-id UUID]
//        [--size XS|S|M|L|XL] [--no-jev] [--dry-run] [--json]
//
// krebs tick starts it detached (systemd-run --user) for every Todo ticket it would
// have triaged through the gateway. Steps:
//   1. read the ticket live (px show); stop on a hold, lifecycle:human, triaged, or not Todo
//   2. size it unless it already has a size (an existing size always wins): Jev plus
//      structural floors (triage-size.mjs), written with px estimate --if-unset plus a
//      one-line basis comment
//   3. build the size's bounded context pack and prompt (triage-policy.mjs, from the
//      triage skill hub), and run ONE capped Hermes one-shot: the size's model route,
//      max turns, toolsets `todo` (no terminal, file, MCP or delegation), killed at the
//      size's wall clock
//   4. parse and validate the JSON proposal; escalate one size up at most once per
//      episode; apply through px: triage comment (marker-idempotent), thin-description
//      rewrite, existing labels, priority, then lifecycle:triaged LAST
//   5. journal triage.end (outcome, tokens, session) and append a receipt
//
// --dry-run reads only: no size write, no model call, no ticket write; it prints the
// size, the argv and the pack it would use.

import { spawn, spawnSync } from "node:child_process";
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { Journal, defaultJournalPath, PROVIDER_UNAVAILABLE_CAUSE } from "./journal.mjs";
import { SIZES, SIZER_VERSION, sizeTicket } from "./triage-size.mjs";
import { buildPrompt, hermesArgv, loadPolicy, sizeUp } from "./triage-policy.mjs";

export const RUNNER_VERSION = "triage:v1";
export const HOLD_LABELS = ["lifecycle:needs-input", "lifecycle:blocked", "agent:failed", "lifecycle:human", "agent:working"];
const TRIAGED = "lifecycle:triaged";
const PRIORITIES = new Set(["urgent", "high", "medium", "low"]);
const THIN_DESCRIPTION = 200;
const HERMES = process.env.TRIAGE_HERMES_BIN || join(homedir(), ".local", "bin", "hermes");
const PX = process.env.TRIAGE_PX_BIN || "px";

export function triageStateDir(env = process.env) {
  return env.TRIAGE_STATE_DIR || join(env.XDG_STATE_HOME || join(homedir(), ".local", "state"), "triage");
}

// ---- px ---------------------------------------------------------------------------------

/** Run px with --json in the bound repo; returns the parsed document (ok false included). */
export function px(args, { cwd, session, input } = {}) {
  const r = spawnSync(PX, [...args, "--json"], {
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

/** The size's bounded context pack: only what its workflow allows. */
export function buildPack(ticket, size, policy, { projectPath, boardLabels = [], neighbours = [], projectJson = null }) {
  const p = policy.sizes[size].pack;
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

/** Run the capped one-shot; kill the process group at the wall clock. */
export function runHermes(argv, { wallSeconds, cwd, spawnImpl = spawn }) {
  return new Promise((done) => {
    const started = Date.now();
    const child = spawnImpl(HERMES, argv, { cwd, detached: true, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, PX_AGENT_CLIENT: "krebs-triage" } });
    let stdout = "";
    let stderr = "";
    let killed = false;
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    const timer = setTimeout(() => {
      killed = true;
      try {
        process.kill(-child.pid, "SIGTERM");
      } catch {
        // already gone
      }
      setTimeout(() => {
        try {
          process.kill(-child.pid, "SIGKILL");
        } catch {
          // already gone
        }
      }, 5000).unref();
    }, wallSeconds * 1000);
    child.on("close", (code) => {
      clearTimeout(timer);
      const session = stderr.match(/session_id:\s*(\S+)/)?.[1] ?? stdout.match(/session_id:\s*(\S+)/)?.[1] ?? null;
      done({ code, killed, stdout, stderr, session, wall_ms: Date.now() - started });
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

/** Validate a proposal against its size; returns {ok, proposal} or {ok:false, why}. */
export function validateProposal(raw, size, policy, boardLabels = []) {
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
    .filter((l) => !/^(?:lifecycle:|agent:|repo:)/.test(l) && known.has(l))
    .map((l) => known.get(l));
  const big = size === "L" || size === "XL";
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
    subtasks: big ? strings(raw.subtasks, 12) : [],
    plan_outline: size === "XL" ? strings(raw.plan_outline, 12) : [],
  };
  if (size === "XL" && !proposal.subtasks.length && !proposal.plan_outline.length) return { ok: false, why: "XL needs a plan outline or a story breakdown" };
  return { ok: true, proposal };
}

/** The triage write-up: plain text with px-friendly lists (px keeps - lists and # headings). */
export function writeUp(proposal, size, marker) {
  const sec = (title, items, numbered = false) => (items?.length ? [`${title}:`, ...items.map((x, i) => (numbered ? `${i + 1}. ${x}` : `- ${x}`)), ""] : []);
  return [
    marker,
    proposal.summary ? `${proposal.summary}\n` : "",
    ...sec("Acceptance criteria", proposal.acceptance_criteria, true),
    ...sec("In scope", proposal.scope_in),
    ...sec("Out of scope", proposal.scope_out),
    ...sec("Test notes", proposal.test_notes),
    ...sec("Risks", proposal.risks),
    ...sec(size === "XL" ? "Planning outline" : "Plan", proposal.plan_outline),
    ...sec(size === "XL" ? "Story breakdown (proposed; the PM files them)" : "Proposed subtasks (the PM splits)", proposal.subtasks),
  ].join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

// ---- receipts -----------------------------------------------------------------------------

/** Root (and descendant) tokens of a session, from the profile's state.db: input + cache + output. */
export function sessionTokens(profile, sessionId, home = homedir()) {
  if (!sessionId) return null;
  const db = join(home, ".hermes", "profiles", profile, "state.db");
  if (!existsSync(db)) return null;
  let con;
  try {
    con = new DatabaseSync(db, { readOnly: true });
    const q = `select coalesce(input_tokens,0) i, coalesce(cache_read_tokens,0) cr, coalesce(cache_write_tokens,0) cw,
                      coalesce(output_tokens,0) o, coalesce(api_call_count,0) calls, coalesce(tool_call_count,0) tools, model
               from sessions where id = ? or parent_session_id = ?`;
    const rows = con.prepare(q).all(sessionId, sessionId);
    if (!rows.length) return null;
    const sum = (k) => rows.reduce((n, r) => n + Number(r[k] ?? 0), 0);
    return {
      input_side: sum("i") + sum("cr") + sum("cw"),
      output: sum("o"),
      total: sum("i") + sum("cr") + sum("cw") + sum("o"),
      calls: sum("calls"),
      tool_calls: sum("tools"),
      sessions: rows.length,
      model: rows[0].model ?? null,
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

/**
 * The sizer's write: px estimate --if-unset (an existing size always wins). A board made after
 * the fleet-wide `px estimate setup --all --apply` (pj init and the PM hiring scripts create
 * boards straight through Plane's API, not px board create) has no t-shirt scheme yet: px
 * refuses with no_scheme, so the scheme is provisioned here, once, and the write retried. Every
 * new board gets estimates the first time one of its tickets is triaged. Returns {wrote, provisioned}.
 */
export function writeSize(ref, size, message, { projectPath, session, pxImpl = px } = {}) {
  const args = ["estimate", ref, size, "--if-unset", "-m", message];
  let wrote = pxImpl(args, { cwd: projectPath, session });
  let provisioned = null;
  if (!wrote.ok && wrote.code === "no_scheme") {
    const setup = pxImpl(["estimate", "setup", "--apply"], { cwd: projectPath, session });
    provisioned = setup.ok ? setup.setup?.boards?.[0]?.action ?? "ok" : `failed: ${setup.error ?? "unknown"}`;
    if (setup.ok) wrote = pxImpl(args, { cwd: projectPath, session });
  }
  return { wrote, provisioned };
}

// ---- the run ------------------------------------------------------------------------------

export async function runTriage(opts) {
  const { projectPath, ref, profile, dryRun = false, noJev = false } = opts;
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
  receipt.ticket_id ??= ticket.id;
  const blocked = triageBlock(ticket);
  if (blocked) return { ...receipt, outcome: "skipped", why: blocked };

  // ---- size -------------------------------------------------------------------------------
  let size;
  let sizeSource;
  if (opts.size) {
    size = opts.size;
    sizeSource = "forced";
  } else if (ticket.size) {
    size = ticket.size === "XXL" ? "XL" : ticket.size;
    sizeSource = "existing";
  } else {
    const sized = await sizeTicket(ticket, { jev: noJev ? false : undefined });
    size = sized.size;
    sizeSource = sized.source;
    receipt.sizer = { version: SIZER_VERSION, size: sized.size, source: sized.source, floor: sized.floor, basis: sized.basis, jev: sized.jev?.size ? { size: sized.jev.size, confidence: sized.jev.confidence, model: sized.jev.model, latency_ms: sized.jev.latency_ms } : { error: sized.jev?.error ?? null } };
    if (!dryRun) {
      const marker = `[${SIZER_VERSION} ${opts.triageId ?? ticket.id}]`;
      const { wrote, provisioned } = writeSize(ref, size, `${marker} ${sized.basis}`, { projectPath, session });
      if (provisioned) receipt.scheme_provisioned = provisioned;
      if (wrote.ok && wrote.estimate) {
        if (!wrote.estimate.changed && wrote.estimate.size) {
          // Someone sized it between our read and our write: their size wins.
          size = wrote.estimate.size === "XXL" ? "XL" : wrote.estimate.size;
          sizeSource = "existing";
        }
      } else {
        receipt.size_write_error = wrote.error ?? "estimate write failed";
      }
    }
  }
  receipt.size = size;
  receipt.size_source = sizeSource;

  // ---- context the packs share --------------------------------------------------------------
  const schema = px(["schema", "export"], { cwd: projectPath, session });
  const boardLabels = (schema.labels ?? []).map((l) => l.name).filter((n) => n && !/^(?:lifecycle:|agent:|repo:)/i.test(n));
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

  // ---- run, escalating at most once ---------------------------------------------------------
  let escalatedFrom = null;
  let escalations = 0;
  for (;;) {
    const caps = policy.sizes[size];
    const pack = buildPack(ticket, size, policy, { projectPath, boardLabels, neighbours, projectJson });
    const prompt = buildPrompt(policy, size, { key: ticket.ref, pack, escalatedFrom });
    const queryFile = join(tmpdir(), `krebs-triage-${ticket.id}-${size}-${process.pid}.txt`);
    const argv = hermesArgv(policy, size, { profile, queryFile });
    if (dryRun) {
      return { ...receipt, outcome: "planned", route: caps.route, max_turns: caps.max_turns, token_budget: caps.token_budget, wall_seconds: caps.wall_seconds, argv: [HERMES, ...argv], prompt_chars: prompt.length, pack_keys: Object.keys(pack), prompt: opts.showPrompt ? prompt : undefined };
    }
    writeFileSync(queryFile, prompt, "utf8");
    const res = await runHermes(argv, { wallSeconds: caps.wall_seconds, cwd: projectPath });
    rmSync(queryFile, { force: true });
    const tokens = sessionTokens(profile, res.session);
    const run = {
      size, route: caps.route, max_turns: caps.max_turns, token_budget: caps.token_budget, wall_seconds: caps.wall_seconds,
      session_id: res.session, exit: res.code, killed: res.killed, wall_ms: res.wall_ms, tokens,
      over_budget: tokens ? tokens.total > caps.token_budget : null, prompt_chars: prompt.length,
    };
    receipt.runs.push(run);
    if (res.killed) return { ...receipt, outcome: "failed", error_code: "wall_clock", error: `killed at ${caps.wall_seconds}s` };
    if (res.code !== 0 || !res.stdout.trim()) {
      const provider = /\b(?:429|5\d\d|rate.?limit|overloaded|provider|unavailable|ECONNRE)/i.test(res.stderr);
      return { ...receipt, outcome: "failed", error_code: provider ? PROVIDER_UNAVAILABLE_CAUSE : "model_failed", error: res.stderr.trim().split("\n").slice(-2).join(" ").slice(0, 400) };
    }
    const checked = validateProposal(extractJson(res.stdout), size, policy, boardLabels);
    if (!checked.ok) return { ...receipt, outcome: "failed", error_code: "invalid_proposal", error: checked.why };
    const proposal = checked.proposal;

    // Re-read before any write: a person may have moved, held or triaged it meanwhile.
    const again = px(["show", ref], { cwd: projectPath, session });
    if (!again.ok) return { ...receipt, outcome: "failed", error_code: "ticket_unreadable", error: again.error };
    ticket = again.ticket;
    const late = triageBlock(ticket);
    if (late) return { ...receipt, outcome: "skipped", why: `changed during triage: ${late}` };
    // A size someone set while the model ran is theirs: an escalation must not overwrite it.
    const nowSized = ticket.size === "XXL" ? "XL" : ticket.size;
    if (sizeSource !== "existing" && sizeSource !== "forced" && nowSized && nowSized !== size) sizeSource = "existing";

    if (proposal.verdict === "escalate") {
      const up = sizeUp(size);
      if (escalations < policy.escalations && up && SIZES.indexOf(proposal.escalate_to) >= SIZES.indexOf(up)) {
        escalations++;
        const next = up; // one size up, never a jump
        const note = `[${RUNNER_VERSION} ${ticket.ref} escalate] ${size} -> ${next}: ${proposal.escalate_reason || "the triage found more scope than its size"}`;
        // A size the sizer wrote is ours to raise; a person's or agent's size is left as it is.
        if (sizeSource !== "existing" && sizeSource !== "forced") px(["estimate", ref, next, "-m", note], { cwd: projectPath, session });
        else px(["comment", ref, "-m", note], { cwd: projectPath, session });
        escalatedFrom = size;
        size = next;
        receipt.escalated_from = escalatedFrom;
        receipt.size = size;
        continue;
      }
      const why = `[${RUNNER_VERSION} ${ticket.ref}] triage at ${size} asked to escalate again (${proposal.escalate_reason || "no reason given"}); parked instead of looping. Re-size it (px estimate ${ticket.ref} <SIZE>) and remove lifecycle:needs-input.`;
      const parked = px(["attention", ref, "-m", why], { cwd: projectPath, session });
      return { ...receipt, outcome: "parked", why, ok_write: parked.ok };
    }
    if (proposal.verdict === "needs_input") {
      const asked = px(["attention", ref, "-m", proposal.question], { cwd: projectPath, session });
      return { ...receipt, outcome: asked.ok ? "needs_input" : "failed", ...(asked.ok ? {} : { error_code: "apply_failed", error: asked.error }) };
    }
    return { ...receipt, ...applyProposal(ticket, proposal, size, { projectPath, session, triageId: opts.triageId }) };
  }
}

/** Apply a validated triaged proposal through px; lifecycle:triaged is the last write. */
export function applyProposal(ticket, proposal, size, { projectPath, session, triageId, pxImpl = px }) {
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
  const already = (ticket.comments ?? []).some((c) => String(c.text ?? "").includes(`[${RUNNER_VERSION} ${ref} `) && !String(c.text ?? "").includes(" escalate]"));
  const body = writeUp(proposal, size, marker);
  const thin = String(ticket.description_text ?? "").trim().length < THIN_DESCRIPTION;
  if (thin) {
    // A thin description becomes the triaged one: the author's words first, then the write-up.
    const file = join(tmpdir(), `krebs-triage-desc-${ticket.id}-${process.pid}.txt`);
    const original = String(ticket.description_text ?? "").trim();
    writeFileSync(file, `${original ? `${original}\n\n` : ""}${body.replace(marker, "").trim()}\n`, "utf8");
    step("description", ["task", "update", ref, "--description-file", file]);
    rmSync(file, { force: true });
  }
  if (!already) step("comment", ["comment", ref, "-m", thin ? `${marker} triaged at ${size}: acceptance criteria are in the description.` : body]);
  const have = new Set((ticket.label_names ?? []).map((l) => l.toLowerCase()));
  for (const label of proposal.labels_add) if (!have.has(label.toLowerCase())) step(`label ${label}`, ["label", "add", ref, label]);
  if (proposal.priority && (!ticket.priority || ticket.priority === "none")) step("priority", ["task", "update", ref, "--priority", proposal.priority]);
  // The pipeline's completion marker, last, only when the write-up landed.
  const landed = writes.filter((w) => w.what === "comment" || w.what === "description").every((w) => w.ok) && (already || writes.some((w) => (w.what === "comment" || w.what === "description") && w.ok));
  if (!landed) return { outcome: "failed", error_code: "apply_failed", error: errors.join("; "), writes };
  const stamped = step("triaged", ["label", "add", ref, TRIAGED]);
  return stamped.ok
    ? { outcome: "triaged", writes, ...(errors.length ? { warnings: errors } : {}) }
    : { outcome: "failed", error_code: "apply_failed", error: errors.join("; "), writes };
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
        size: result.size ?? null,
        escalated_from: result.escalated_from ?? null,
        session_ids: (result.runs ?? []).map((r) => r.session_id).filter(Boolean),
        tokens: total,
        calls,
      });
    }
  }
  return final;
}

async function main() {
  const a = parseArgs(process.argv.slice(2));
  if (!a.projectPath || !a.ref || !a.profile) {
    console.error("usage: triage-runner.mjs --project-path DIR --ref KEY --profile PM [--command-id ID --triage-id ID --board-id UUID --ticket-id UUID] [--size S] [--no-jev] [--dry-run]");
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
  const final = recordEnd(result, { agentId: opts.agentId });
  console.log(JSON.stringify({ ok: final.outcome !== "failed", ...final }, null, opts.json ? 2 : 0));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
