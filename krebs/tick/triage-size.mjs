// The pre-triage sizer: a t-shirt size (XS, S, M, L, XL) for one ticket, before any
// model spends a token on it. One Jev call (jev.delo.sh, about $0.00003, 1.5 s timeout,
// no retry) plus structural floors; if Jev is down, malformed or unsure, the heuristic
// alone decides. Never the most expensive workflow by default: an outage sizes from the
// ticket's own structure, and the baseline is S.
//
// Pure functions (structuralFloor, chooseTriageSize, briefFromTicket, acceptanceCount)
// do no I/O. jevClassify is the one network call; sizeTicket composes them. Writing the
// size (px estimate --if-unset, so an existing size always wins) is the caller's job
// (triage-runner.mjs), which also posts the basis comment.

import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export const SIZES = ["XS", "S", "M", "L", "XL"];

// Own-work points are independent of the t-shirt workflow and its token budgets.
export const OWN_WORK_POINTS = Object.freeze([1, 2, 3, 5, 8, 13, 21]);
export const LEGACY_POINT_GUIDANCE = Object.freeze({ XS: 1, S: 2, M: 3, L: 5, XL: 8, XXL: 13 });

/** Validate an explicit point value. Legacy sizes are guidance, never a conversion. */
export function ownWorkPoints(value) {
  if (typeof value === "number" && OWN_WORK_POINTS.includes(value)) {
    return { status: "set", points: value, warning: value === 21 ? "21 points: consider splitting the work" : null };
  }
  if (value === null || value === undefined) return { status: "unset", points: null, warning: null };
  const legacy = typeof value === "string" && Object.hasOwn(LEGACY_POINT_GUIDANCE, value);
  return { status: "invalid", points: null, warning: null,
    error: !legacy ? "unsupported own-work points; use 1, 2, 3, 5, 8, 13 or 21" :
      `legacy size ${value} is not points; migration guidance: XS=1, S=2, M=3, L=5, XL=8, XXL=13` };
}

/** Sum only known own-work values; incomplete never masquerades as a total. */
export function rollupOwnWork(values) {
  if (!Array.isArray(values)) throw new TypeError("values must be an array");
  const parsed = Array.from(values, ownWorkPoints);
  const incomplete = parsed.filter((entry) => entry.status !== "set").length;
  const known = parsed.reduce((sum, entry) => sum + (entry.points ?? 0), 0);
  return { status: incomplete ? "incomplete" : "complete", total: incomplete ? null : known, known_points: known, missing: incomplete };
}
export const SIZER_VERSION = "triage-size:v1";
export const JEV_URL = process.env.JEV_SYSTEMONE_URL ?? "https://jev.delo.sh/typesafe/v1/systemone";
export const JEV_TIMEOUT_MS = 1500;
export const JEV_MIN_CONFIDENCE = 0.5;

/**
 * The sizer's tunable thresholds. The triage hub's policy.json `sizer` block overrides them
 * (triage-calibrate.mjs fits them against how big the work really was); these defaults are
 * the design's provisional numbers, used only when the hub has no block.
 *   jev_min_confidence  below it Jev's answer is ignored and the heuristic decides
 *   jev_shift           added to Jev's size index (Jev runs a size high: -1)
 *   xs_difficulty       Jev XS/S with a difficulty score (0..3) at or below it is XS (null: off)
 *   spec_link           the floor a linked architecture/spec document sets (null: none)
 *   children_l/_xl      sub-issue counts that floor the size at L / XL
 *   long_chars_m/l, items_m/l   description length and list-item counts that floor M / L
 */
export const DEFAULT_SIZER = Object.freeze({
  version: "provisional",
  jev_min_confidence: JEV_MIN_CONFIDENCE,
  jev_shift: 0,
  xs_difficulty: null,
  spec_link: "L",
  children_l: 2,
  children_xl: 5,
  long_chars_m: 1500,
  items_m: 6,
  long_chars_l: 4000,
  items_l: 8,
});

const num = (v, dflt) => (v === null ? Infinity : Number.isFinite(Number(v)) ? Number(v) : dflt);

/** Return the structural floor and its non-sensitive reasons. */
export function structuralFloor(brief = {}, sizer = DEFAULT_SIZER) {
  const s = { ...DEFAULT_SIZER, ...sizer };
  const type = String(brief.type ?? "").toLowerCase();
  const children = Math.max(0, Number(brief.childCount) || 0);
  const chars = Math.max(0, Number(brief.descriptionLength) || 0);
  const items = Math.max(0, Number(brief.acceptanceCount) || 0);
  if (type === "epic" || brief.epicContainer === true || children >= num(s.children_xl, 5)) {
    return { size: "XL", reasons: [type === "epic" || brief.epicContainer === true ? "epic" : "many-children"] };
  }
  if (children >= num(s.children_l, 2)) return { size: "L", reasons: ["multiple-children"] };
  if (chars > num(s.long_chars_l, 4000) && items >= num(s.items_l, 8)) return { size: "L", reasons: ["long-description-and-acceptance"] };
  const spec = brief.linkedArchitecturalSpec === true && SIZES.includes(s.spec_link) ? s.spec_link : null;
  if (spec === "L" || spec === "XL") return { size: spec, reasons: ["architectural-spec"] };
  if (chars > num(s.long_chars_m, 1500) || items >= num(s.items_m, 6)) return { size: "M", reasons: [chars > num(s.long_chars_m, 1500) ? "long-description" : "many-acceptance-items"] };
  if (spec === "M") return { size: "M", reasons: ["architectural-spec"] };
  return { size: "S", reasons: ["baseline"] };
}

/**
 * Accept only an explicit, confident Jev size; otherwise use the floor. A structural
 * floor above the baseline raises Jev's answer; the baseline itself never does (so Jev
 * can say XS).
 */
export function chooseTriageSize(brief, classification, sizer = DEFAULT_SIZER) {
  const s = { ...DEFAULT_SIZER, ...sizer };
  const floor = structuralFloor(brief, s);
  const candidate = typeof classification?.size === "string" ? classification.size.toUpperCase() : "";
  const confidence = classification?.confidence;
  const usable = SIZES.includes(candidate) && typeof confidence === "number" &&
    Number.isFinite(confidence) && confidence >= Number(s.jev_min_confidence ?? JEV_MIN_CONFIDENCE) && confidence <= 1;
  const floorIndex = floor.reasons[0] === "baseline" && usable ? 0 : SIZES.indexOf(floor.size);
  let jevIndex = usable ? Math.min(SIZES.length - 1, Math.max(0, SIZES.indexOf(candidate) + (Number(s.jev_shift) || 0))) : -1;
  const difficulty = classification?.difficulty;
  if (usable && s.xs_difficulty !== null && s.xs_difficulty !== undefined && jevIndex <= 1 && typeof difficulty === "number" && difficulty <= s.xs_difficulty) jevIndex = 0;
  const index = usable ? Math.max(jevIndex, floorIndex) : SIZES.indexOf(floor.size);
  return { size: SIZES[index], source: usable ? "jev-with-structural-floor" : "heuristic", floor: floor.size, reasons: floor.reasons, sizer: s.version ?? null };
}

const LIST_ITEM = /^\s*(?:[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+)\S/;
/** Acceptance/list items in a description: bullet, checkbox and numbered lines. */
export function acceptanceCount(text) {
  return String(text ?? "").split(/\r?\n/).filter((l) => LIST_ITEM.test(l)).length;
}

const SPEC_LINK = /(?:_bmad-output\/planning-artifacts\/|architecture[\w-]*\.md|\bspec[\w-]*\.md|\bprd[\w-]*\.md|\bADR[- ]?\d+|docs\/adr\/|tech-spec)/i;

/**
 * The bounded brief the sizer reads, from a `px show --json` ticket. Only ticket data:
 * never repo paths or personal context. The description is cut at 3,000 characters.
 */
export function briefFromTicket(t = {}) {
  const text = String(t.description_text ?? "");
  const labels = (t.label_names ?? []).map((l) => String(l));
  const lower = labels.map((l) => l.toLowerCase());
  const epicByLabel = lower.some((l) => l === "epic" || l === "type:epic" || l.startsWith("epic:"));
  const epicByName = /^\s*(?:\[?epic\]?[:\s-])/i.test(String(t.name ?? ""));
  return {
    title: String(t.name ?? "").slice(0, 300),
    description: text.slice(0, 3000),
    descriptionLength: text.length,
    acceptanceCount: acceptanceCount(text),
    labels: labels.filter((l) => !/^(?:repo:|agent:|lifecycle:)/i.test(l)).slice(0, 20),
    type: epicByLabel || epicByName ? "epic" : "ticket",
    epicContainer: Array.isArray(t.relations) ? t.relations.some((r) => r?.kind === "epic_member" && r?.direction === "contains") : false,
    childCount: Array.isArray(t.sub_issues) ? t.sub_issues.length : 0,
    hasParent: Boolean(t.parent_ref || t.parent),
    linkedArchitecturalSpec: SPEC_LINK.test(text),
    priority: t.priority ?? null,
  };
}

const SIZE_CRITERIA = {
  XS: "a one-line tweak: copy, a label, a config value, a single small UI element; obvious, no design",
  S: "a small, well-understood change in one place: a bug fix, a flag, one endpoint or screen state",
  M: "a feature slice touching a few files or two components; needs test strategy and scope boundaries",
  L: "a multi-part change across components, or one needing a mini-spec; would often be split into 2-6 tickets",
  XL: "an epic or initiative: several deliverables, a planning document, a story breakdown",
};

/** Resolve the Jev key at the point of use (JEV_API_KEY, else op read JEV_API_KEY_REF). Never written anywhere. */
let cachedKey = null;
export function jevKey(env = process.env, exec = execFileSync) {
  if (env.JEV_API_KEY) return env.JEV_API_KEY;
  if (cachedKey) return cachedKey;
  let ref = env.JEV_API_KEY_REF;
  if (!ref) {
    try {
      const host = readFileSync(join(homedir(), ".config/33god/host.env"), "utf8");
      ref = host.match(/^JEV_API_KEY_REF=(\S+)/m)?.[1];
    } catch {
      ref = null;
    }
  }
  if (!ref) return null;
  try {
    cachedKey = exec("op", ["read", ref], { encoding: "utf8", timeout: 10_000, stdio: ["ignore", "pipe", "ignore"] }).trim() || null;
  } catch {
    cachedKey = null;
  }
  return cachedKey;
}

function logJevCall(entry) {
  try {
    const file = join(homedir(), ".local/state/jev-clairic/calls.jsonl");
    mkdirSync(dirname(file), { recursive: true });
    appendFileSync(file, JSON.stringify({ ts: Date.now() / 1000, consumer: "krebs-triage-size", tool: "systemone", vendor: "jev", ...entry }) + "\n");
  } catch {
    // the call log is best effort
  }
}

/**
 * One Jev systemone call: {size, confidence, difficulty, model, latency_ms} or {error}.
 * 1.5 s timeout, no retry. The body carries only the brief.
 */
export async function jevClassify(brief, { fetchImpl = globalThis.fetch, key = undefined, timeoutMs = JEV_TIMEOUT_MS, log = logJevCall } = {}) {
  const apiKey = key === undefined ? jevKey() : key;
  if (!apiKey) return { error: "no_key" };
  const body = {
    model: "jev-latest",
    state: {
      ticket_title: brief.title,
      ticket_description: brief.description,
      labels: brief.labels,
      type: brief.type,
      child_count: brief.childCount,
      acceptance_items: brief.acceptanceCount,
      has_parent: brief.hasParent,
      links_spec: brief.linkedArchitecturalSpec,
    },
    questions: {
      size: {
        type: "choice",
        instructions: "How much triage and implementation work is this software ticket? Pick the t-shirt size.",
        criteria: SIZE_CRITERIA,
      },
      difficulty: {
        type: "score",
        instructions: "How technically difficult is this ticket?",
        criteria: ["trivial, mechanical", "routine for the codebase", "needs design or investigation", "hard: unknowns, cross-system risk"],
      },
    },
  };
  const started = Date.now();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(JEV_URL, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    const latency = Date.now() - started;
    if (!res.ok) {
      log({ latency_ms: latency, ok: false, error: `http_${res.status}`, cost: null });
      return { error: `http_${res.status}`, latency_ms: latency };
    }
    const data = await res.json();
    const ans = data?.answers?.size ?? {};
    const choice = typeof ans.choice === "string" ? ans.choice.toUpperCase() : null;
    const probs = ans.probabilities && typeof ans.probabilities === "object" ? ans.probabilities : null;
    const confidence = typeof ans.confidence === "number" ? ans.confidence : probs && choice ? Number(probs[choice] ?? probs[choice.toLowerCase()]) : null;
    log({ latency_ms: latency, ok: Boolean(choice), error: choice ? null : "malformed", cost: data?.usage?.cost ?? null, model: data?.model ?? null });
    if (!choice || !SIZES.includes(choice)) return { error: "malformed", latency_ms: latency };
    return {
      size: choice,
      confidence: Number.isFinite(confidence) ? confidence : null,
      difficulty: typeof data?.answers?.difficulty?.score === "number" ? data.answers.difficulty.score : null,
      model: data?.model ?? data?.version ?? "jev-latest",
      latency_ms: latency,
      usage: data?.usage ?? null,
    };
  } catch (err) {
    const latency = Date.now() - started;
    const error = err?.name === "AbortError" ? "timeout" : "unreachable";
    log({ latency_ms: latency, ok: false, error, cost: null });
    return { error, latency_ms: latency };
  } finally {
    clearTimeout(timer);
  }
}

/** The one-line basis, e.g. `S: Jev S 0.81, difficulty 0.3; no children; 381 chars, 4 items`. */
export function basisLine(choice, brief, jev) {
  const parts = [];
  if (jev?.size) parts.push(`Jev ${jev.size}${jev.confidence != null ? ` ${jev.confidence.toFixed(2)}` : ""}${jev.difficulty != null ? `, difficulty ${Number(jev.difficulty).toFixed(2)}` : ""}`);
  else parts.push(`heuristic (Jev ${jev?.error ?? "not asked"})`);
  if (choice.floor !== "S" || choice.reasons[0] !== "baseline") parts.push(`floor ${choice.floor} (${choice.reasons.join(", ")})`);
  parts.push(brief.childCount ? `${brief.childCount} children` : "no children");
  parts.push(`${brief.descriptionLength} chars, ${brief.acceptanceCount} items`);
  return `${choice.size}: ${parts.join("; ")}`;
}

/** Size one ticket (a `px show --json` ticket): {size, source, basis, brief, jev}. No writes. */
export async function sizeTicket(ticket, opts = {}) {
  const brief = briefFromTicket(ticket);
  const jev = opts.jev === false ? { error: "disabled" } : await jevClassify(brief, opts);
  const choice = chooseTriageSize(brief, jev.error ? null : jev, opts.sizer ?? DEFAULT_SIZER);
  return { ...choice, basis: basisLine(choice, brief, jev), brief, jev, version: SIZER_VERSION };
}
