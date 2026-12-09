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

export const ROUTES = new Set(["automaticai/auto/fast", "automaticai/auto/subagent", "automaticai/auto/strong"]);
/** Toolsets a triage run may name: none of them writes, browses, delegates or reaches an MCP server. */
export const SAFE_TOOLSETS = new Set(["todo"]);
const LIMITS = { max_turns: 20, token_budget: 2_000_000, wall_seconds: 3600 };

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
    dir,
    reference: (size) => refs[size],
  };
}

/** The next size up, or null at XL. */
export function sizeUp(size) {
  const i = SIZES.indexOf(size);
  return i >= 0 && i < SIZES.length - 1 ? SIZES[i + 1] : null;
}

/** The argv of one capped Hermes one-shot (the launcher's only model call). */
export function hermesArgv(policy, size, { profile, queryFile }) {
  const p = policy.sizes[size];
  return [
    "-p", profile, "chat", "-Q",
    "--query-file", queryFile,
    "-m", p.route,
    "--max-turns", String(p.max_turns),
    "-t", policy.toolsets,
    "--ignore-rules",
    "--source", "tool",
  ];
}

/**
 * The prompt. It starts with "Triage the ticket <KEY>" (the fleet's triage signature),
 * carries the policy version and digest, the size's workflow verbatim, and the context
 * pack. The model has no tools that write; it answers one JSON object.
 */
export function buildPrompt(policy, size, { key, pack, escalatedFrom = null }) {
  return [
    `Triage the ticket ${key} at size ${size} (policy ${policy.version} ${policy.digest}).`,
    escalatedFrom ? `This ticket was escalated from ${escalatedFrom}; do not escalate it again unless it is truly bigger still.` : "",
    "",
    "You have no tools that read or write anything: everything you may use is in the context pack below.",
    "Do not ask to browse. Answer with exactly ONE JSON object, no prose before or after it, following",
    "the proposal schema and the workflow for this size. A deterministic applier validates it and writes",
    "the ticket; anything outside the JSON is ignored.",
    "",
    "Proposal schema: {\"verdict\": \"triaged|needs_input|escalate\", \"summary\", \"acceptance_criteria\": [], \"scope_in\": [],",
    "\"scope_out\": [], \"test_notes\": [], \"risks\": [], \"labels_add\": [], \"priority\": \"urgent|high|medium|low|null\",",
    "\"subtasks\": [{\"title\", \"why\"}], \"plan_outline\": [], \"question\", \"escalate_to\", \"escalate_reason\"}.",
    "labels_add: only names from pack.board_labels. Never lifecycle:*, agent:* or repo:* labels.",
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
