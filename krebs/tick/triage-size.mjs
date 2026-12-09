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
export const SIZER_VERSION = "triage-size:v1";
export const JEV_URL = process.env.JEV_SYSTEMONE_URL ?? "https://jev.delo.sh/typesafe/v1/systemone";
export const JEV_TIMEOUT_MS = 1500;
export const JEV_MIN_CONFIDENCE = 0.5;

/** Return the structural floor and its non-sensitive reasons. */
export function structuralFloor(brief = {}) {
  const type = String(brief.type ?? "").toLowerCase();
  const children = Math.max(0, Number(brief.childCount) || 0);
  const chars = Math.max(0, Number(brief.descriptionLength) || 0);
  const items = Math.max(0, Number(brief.acceptanceCount) || 0);
  if (type === "epic" || brief.epicContainer === true || children >= 5) {
    return { size: "XL", reasons: [type === "epic" || brief.epicContainer === true ? "epic" : "five-or-more-children"] };
  }
  if (children >= 2 || brief.linkedArchitecturalSpec === true) {
    return { size: "L", reasons: [children >= 2 ? "multiple-children" : "architectural-spec"] };
  }
  if (chars > 4000 && items >= 8) return { size: "L", reasons: ["long-description-and-acceptance"] };
  if (chars > 1500 || items > 5) return { size: "M", reasons: [chars > 1500 ? "long-description" : "many-acceptance-items"] };
  return { size: "S", reasons: ["baseline"] };
}

/**
 * Accept only an explicit, confident Jev size; otherwise use the floor. A structural
 * floor above the baseline raises Jev's answer; the baseline itself never does (so Jev
 * can say XS).
 */
export function chooseTriageSize(brief, classification) {
  const floor = structuralFloor(brief);
  const candidate = typeof classification?.size === "string" ? classification.size.toUpperCase() : "";
  const confidence = classification?.confidence;
  const usable = SIZES.includes(candidate) && typeof confidence === "number" &&
    Number.isFinite(confidence) && confidence >= JEV_MIN_CONFIDENCE && confidence <= 1;
  const floorIndex = floor.reasons[0] === "baseline" && usable ? 0 : SIZES.indexOf(floor.size);
  const index = usable ? Math.max(SIZES.indexOf(candidate), floorIndex) : SIZES.indexOf(floor.size);
  return { size: SIZES[index], source: usable ? "jev-with-structural-floor" : "heuristic", floor: floor.size, reasons: floor.reasons };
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
  const choice = chooseTriageSize(brief, jev.error ? null : jev);
  return { ...choice, basis: basisLine(choice, brief, jev), brief, jev, version: SIZER_VERSION };
}
