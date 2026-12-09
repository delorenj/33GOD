// The t-shirt triage policy: the caps and workflow text of each size, read from the
// triage skill hub (skillex all-skills/triage: policy.json + references/<size>.md). The
// hub is the single source; this module only loads, validates and renders it, so a cap
// changed there reaches every board's PM on the next run, and a PM hired tomorrow gets
// it with no per-profile edit.

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { SIZES } from "./triage-size.mjs";

/**
 * The AutomaticAI auto names a size may route to. A PM profile's gateway key is scoped to what the
 * PM template lists (auto, auto/orchestrator, auto/subagent, auto/fast); auto/strong is a valid name
 * but PM keys get HTTP 403 for it, which is why the runner also checks the profile (routeServable).
 */
export const ROUTES = new Set(["automaticai/auto/fast", "automaticai/auto/subagent", "automaticai/auto/orchestrator", "automaticai/auto/strong"]);
/** Toolsets a triage run may name: none of them writes, browses, delegates or reaches an MCP server. */
export const SAFE_TOOLSETS = new Set(["todo"]);
const LIMITS = { max_turns: 20, token_budget: 2_000_000, wall_seconds: 3600 };
/**
 * The token-budget gate's constants (policy.json `budget` overrides them). preamble_tokens is the
 * fixed per-call cost of a `-t todo --ignore-rules` one-shot (measured 2026-12-09: about 1,300
 * tokens), rounded up; chars_per_token is deliberately low, so the estimate errs high.
 */
export const BUDGET_DEFAULTS = Object.freeze({ preamble_tokens: 2000, chars_per_token: 3.0, poll_seconds: 2 });

export function hubDir(env = process.env) {
  return env.TRIAGE_HUB_DIR || join(homedir(), ".agents", "skills", "triage");
}

/** Throw unless the policy is complete and inside the hard limits; return it. */
export function validatePolicy(policy) {
  if (!policy || typeof policy !== "object" || !policy.sizes) throw new Error("triage policy: no sizes");
  const toolsets = String(policy.toolsets ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!toolsets.length || toolsets.some((t) => !SAFE_TOOLSETS.has(t))) {
    throw new Error(`triage policy: toolsets must be drawn from ${[...SAFE_TOOLSETS].join(", ")} (got ${policy.toolsets})`);
  }
  for (const size of SIZES) {
    const p = policy.sizes[size];
    if (!p) throw new Error(`triage policy: no ${size} row`);
    if (!ROUTES.has(p.route)) throw new Error(`triage policy: ${size} route ${p.route} is not an AutomaticAI auto route`);
    for (const [k, max] of Object.entries(LIMITS)) {
      if (!(Number.isInteger(p[k]) && p[k] > 0 && p[k] <= max)) throw new Error(`triage policy: ${size}.${k} must be an integer in 1..${max}`);
    }
    if (!p.pack || typeof p.pack !== "object") throw new Error(`triage policy: ${size} has no pack`);
    for (const k of ["comments", "comments_chars"]) {
      if (p.pack[k] !== undefined && !(Number.isInteger(p.pack[k]) && p.pack[k] >= 0 && p.pack[k] <= 50_000)) throw new Error(`triage policy: ${size}.pack.${k} must be a non-negative integer`);
    }
    if (p.output_reserve !== undefined && !(Number.isInteger(p.output_reserve) && p.output_reserve > 0 && p.output_reserve < p.token_budget)) {
      throw new Error(`triage policy: ${size}.output_reserve must be a positive integer under its token budget`);
    }
  }
  for (const [size, c] of Object.entries(policy.children ?? {}).filter(([k]) => k !== "doc")) {
    if (!SIZES.includes(size)) throw new Error(`triage policy: children.${size} is not a size`);
    if (!["todo", "backlog"].includes(c.state)) throw new Error(`triage policy: children.${size}.state must be todo or backlog`);
    if (!(Number.isInteger(c.max) && c.max > 0 && c.max <= 15)) throw new Error(`triage policy: children.${size}.max must be 1..15`);
    if (!SIZES.includes(c.max_size) || SIZES.indexOf(c.max_size) >= SIZES.indexOf(size)) throw new Error(`triage policy: children.${size}.max_size must be smaller than ${size}`);
  }
  return policy;
}

/** {version, digest, toolsets, sizes, dir, reference(size)}; throws when the hub is missing or invalid. */
export function loadPolicy(dir = hubDir()) {
  const file = join(dir, "policy.json");
  if (!existsSync(file)) throw new Error(`triage policy: ${file} not found (is the triage skill linked in ~/.agents/skills?)`);
  const raw = readFileSync(file, "utf8");
  const policy = validatePolicy(JSON.parse(raw));
  const refs = {};
  for (const size of SIZES) {
    const ref = join(dir, "references", `${size.toLowerCase()}.md`);
    refs[size] = existsSync(ref) ? readFileSync(ref, "utf8") : "";
    if (!refs[size]) throw new Error(`triage policy: ${ref} missing`);
  }
  const digest = createHash("sha256").update(raw).update(SIZES.map((s) => refs[s]).join("\n")).digest("hex").slice(0, 12);
  return {
    version: policy.version,
    digest,
    toolsets: policy.toolsets,
    escalations: Number(policy.escalations_per_episode ?? 1),
    sizes: policy.sizes,
    sizer: policy.sizer ?? null,
    children: policy.children ?? {},
    epic_containers: policy.epic_containers ?? null,
    budget: { ...BUDGET_DEFAULTS, ...(policy.budget ?? {}) },
    dir,
    reference: (size) => refs[size],
  };
}

/** The next size up, or null at XL. */
export function sizeUp(size) {
  const i = SIZES.indexOf(size);
  return i >= 0 && i < SIZES.length - 1 ? SIZES[i + 1] : null;
}

/**
 * Admission: the worst-case cost of one model call (preamble + this prompt + the size's output
 * reserve, estimated high) and how many turns the size's token budget affords at that cost. The
 * run gets min(max_turns, budget / per_call) turns, so the budget, not a hopeful max_turns, bounds
 * it; turns < 1 means the prompt alone would not fit and the caller must shrink the pack or refuse.
 */
export function admission(policy, size, promptChars, budget = policy.sizes[size].token_budget) {
  const p = policy.sizes[size];
  const b = { ...BUDGET_DEFAULTS, ...(policy.budget ?? {}) };
  const reserve = p.output_reserve ?? Math.round(p.token_budget / 20);
  const perCall = b.preamble_tokens + Math.ceil(promptChars / b.chars_per_token) + reserve;
  const turns = Math.min(p.max_turns, Math.floor(Math.max(0, budget) / perCall));
  return { per_call: perCall, turns, budget, ok: turns >= 1 };
}

/**
 * The argv of one capped Hermes one-shot (the launcher's only model call). The gateway freezes
 * these as the session's launch policy: model route, toolsets (no MCP, terminal, file or delegation)
 * and max turns are enforced there, not asked of the model. `--source oneshot` is a finite run:
 * hidden from human pickers, and the gateway skips its paid LLM title call (a `tool` session got one,
 * about 550 tokens, 20% of an XS run).
 */
export function hermesArgv(policy, size, { profile, queryFile, maxTurns }) {
  const p = policy.sizes[size];
  return [
    "-p", profile, "chat", "-Q",
    "--query-file", queryFile,
    "-m", p.route,
    "--max-turns", String(Math.max(1, Math.min(p.max_turns, maxTurns ?? p.max_turns))),
    "-t", policy.toolsets,
    "--ignore-rules",
    "--source", "oneshot",
  ];
}

/**
 * The prompt. It starts with "Triage the ticket <KEY>" (the fleet's triage signature),
 * carries the policy version and digest and the run's nonce (the runner finds the session by
 * it), the size's workflow verbatim, and the context pack. The model has no tools that write;
 * it answers one JSON object. `mode` "epic" is the XL workflow's epic-planning pass on an
 * epic container.
 */
export function buildPrompt(policy, size, { key, pack, escalatedFrom = null, nonce = null, mode = "ticket" }) {
  return [
    `Triage the ticket ${key} at size ${size} (policy ${policy.version} ${policy.digest}${nonce ? `, run ${nonce}` : ""}).`,
    escalatedFrom ? `This ticket was escalated from ${escalatedFrom}; do not escalate it again unless it is truly bigger still.` : "",
    mode === "epic" ? "This ticket is an EPIC CONTAINER: this is its planning pass. Write the planning page and the story breakdown; the epic itself is never implemented as one unit." : "",
    "",
    "You have no tools that read or write anything: everything you may use is in the context pack below.",
    "Do not ask to browse. Answer with exactly ONE JSON object, no prose before or after it, following",
    "the proposal schema and the workflow for this size. A deterministic applier validates it and writes",
    "the ticket; anything outside the JSON is ignored.",
    "",
    "Proposal schema: {\"verdict\": \"triaged|needs_input|escalate\", \"summary\", \"acceptance_criteria\": [], \"scope_in\": [],",
    "\"scope_out\": [], \"test_notes\": [], \"risks\": [], \"labels_add\": [], \"priority\": \"urgent|high|medium|low|null\",",
    "\"subtasks\": [{\"title\", \"why\", \"size\": \"XS|S|M|L\"}], \"plan_outline\": [], \"planning_doc\": \"markdown (XL only)\",",
    "\"question\", \"escalate_to\", \"escalate_reason\"}.",
    "labels_add: only names from pack.board_labels. Never lifecycle:*, agent:* or repo:* labels.",
    "pack.ticket.comments (oldest first) are newer than the description: where a later comment refines, narrows or",
    "replaces the scope or the design, follow the latest one, write the acceptance criteria for the ticket as it stands",
    "now, and name the comment you followed in the summary.",
    "",
    `--- workflow (${size}) ---`,
    policy.reference(size).trim(),
    "--- end workflow ---",
    "",
    "--- context pack (JSON) ---",
    JSON.stringify(pack, null, 1),
    "--- end context pack ---",
  ].filter((l, i, all) => l !== "" || all[i - 1] !== "").join("\n");
}
