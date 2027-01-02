// One call to Jev (TypeSafe SystemOne behind jev.delo.sh): bounded questions about a small state, answered with a
// choice or a score. 1.5 s, no retry; every failure is an answer {error}, so a caller always has a way on without it.
// Sizing a ticket (triage-size.mjs) and matching a session to one (binding/evidence.mjs) ask through here.

import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export const JEV_URL = process.env.JEV_SYSTEMONE_URL ?? "https://jev.delo.sh/typesafe/v1/systemone";
export const JEV_TIMEOUT_MS = 1500;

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
    appendFileSync(file, JSON.stringify({ ts: Date.now() / 1000, tool: "systemone", vendor: "jev", ...entry }) + "\n");
  } catch {
    // the call log is best effort
  }
}

/** A choice question's answer: {choice, confidence}, both null when there is none. */
export function choiceOf(answer) {
  const choice = typeof answer?.choice === "string" ? answer.choice : null;
  const probs = answer?.probabilities && typeof answer.probabilities === "object" ? answer.probabilities : null;
  const confidence = typeof answer?.confidence === "number" ? answer.confidence : probs && choice ? Number(probs[choice]) : null;
  return { choice, confidence: Number.isFinite(confidence) ? confidence : null };
}

/**
 * {answers, model, usage, latency_ms} or {error, latency_ms?}. `primary` names the question without which the
 * reply is useless; `consumer` is who asks, for the call log.
 */
export async function askJev({ state, questions, primary, consumer }, { fetchImpl = globalThis.fetch, key = undefined, timeoutMs = JEV_TIMEOUT_MS, log = logJevCall } = {}) {
  const apiKey = key === undefined ? jevKey() : key;
  if (!apiKey) return { error: "no_key" };
  const started = Date.now();
  const failed = (error) => {
    const latency_ms = Date.now() - started;
    log({ consumer, latency_ms, ok: false, error, cost: null });
    return { error, latency_ms };
  };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(JEV_URL, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ model: "jev-latest", state, questions }),
      signal: ctrl.signal,
    });
    if (!res.ok) return failed(`http_${res.status}`);
    const data = await res.json();
    if (!choiceOf(data?.answers?.[primary]).choice) return failed("malformed");
    const latency_ms = Date.now() - started;
    log({ consumer, latency_ms, ok: true, error: null, cost: data?.usage?.cost ?? null, model: data?.model ?? null });
    return { answers: data.answers, model: data?.model ?? data?.version ?? "jev-latest", usage: data?.usage ?? null, latency_ms };
  } catch (err) {
    return failed(err?.name === "AbortError" ? "timeout" : "unreachable");
  } finally {
    clearTimeout(timer);
  }
}
