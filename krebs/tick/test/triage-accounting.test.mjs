import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { admission } from "../triage-policy.mjs";
import { recordEnd, runTriage, sessionTokens } from "../triage-runner.mjs";

test("session totals reconcile main and auxiliary usage across descendants", () => {
  const home = mkdtempSync(join(tmpdir(), "triage-accounting-"));
  const dir = join(home, ".hermes/profiles/p");
  mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(join(dir, "state.db"));
  db.exec(`create table sessions (id text, parent_session_id text, model text, model_config text, input_tokens int, cache_read_tokens int, cache_write_tokens int, output_tokens int, api_call_count int, tool_call_count int);
    create table session_model_usage (session_id text, model text, task text, input_tokens int, cache_read_tokens int, cache_write_tokens int, output_tokens int, api_call_count int);`);
  const sess = db.prepare("insert into sessions values (?,?,?,?,?,?,?,?,?,?)");
  sess.run("root", null, "m", null, 100, 30, 20, 10, 1, 0);
  sess.run("child", "root", "m", null, 40, 5, 0, 8, 1, 0);
  sess.run("grandchild", "child", "m", null, 4, 1, 0, 2, 1, 0);
  const usage = db.prepare("insert into session_model_usage values (?,?,?,?,?,?,?,?)");
  usage.run("root", "m", "", 100, 30, 20, 10, 1);
  usage.run("root", "m", "title", 7, 2, 1, 3, 1);
  db.close();
  const t = sessionTokens("p", "root", home);
  assert.deepEqual([t.input, t.cache_read, t.cache_write, t.output, t.total, t.calls], [151, 38, 21, 23, 233, 4]);
});

test("admission uses remaining budget at boundary", () => {
  const policy = { budget: { preamble_tokens: 10, chars_per_token: 1 }, sizes: { S: { token_budget: 100, max_turns: 4, output_reserve: 10 } } };
  assert.equal(admission(policy, "S", 10, 29).ok, false);
  assert.equal(admission(policy, "S", 10, 30).turns, 1);
  assert.equal(admission(policy, "S", 10, 31).turns, 1);
});

function harness(usages, answers) {
  const dir = mkdtempSync(join(tmpdir(), "triage-run-"));
  const caps = { token_budget: 10000, max_turns: 1, output_reserve: 1, route: "automaticai/auto/fast", wall_seconds: 60, pack: {} };
  const policy = { version: "test", digest: "test", toolsets: "todo", escalations: 1, sizes: { S: caps, M: { ...caps, token_budget: 20000 } }, reference: () => "workflow", budget: { preamble_tokens: 1, chars_per_token: 10, poll_seconds: 2 } };
  const ticket = { id: "test", ref: "T-1", name: "task", size: "S", description_text: "x".repeat(300), state_group: "unstarted", label_names: [], comments: [] };
  const budgets = [];
  let n = 0;
  const pxImpl = (a) => a[0] === "show" ? { ok: true, ticket } : a[0] === "schema" ? { ok: true, labels: [] } : a[0] === "task" && a[1] === "list" ? { ok: true, issues: [] } : { ok: true };
  const runHermesImpl = async (_argv, opts) => { budgets.push(opts.budget); const i = n++; return { code: answers[i]?.code ?? 0, stdout: JSON.stringify(answers[i]?.body ?? {}), stderr: "", session: String(i), wall_ms: 1 }; };
  const tokensImpl = (_p, id) => usages[Number(id)];
  return { budgets, run: () => runTriage({ projectPath: dir, ref: "T-1", profile: "fake-accounting-profile", dependencies: { pxImpl, runHermesImpl, tokensImpl, loadPolicyImpl: () => policy } }) };
}
const escalate = { body: { verdict: "escalate", escalate_to: "M" } };
const answer = { body: { verdict: "needs_input", question: "clarify?" } };
const token = (n) => ({ total: n, calls: 1 });

test("escalation shares original run budget and accounts failed attempts", async () => {
  const h = harness([token(3000), token(2500)], [escalate, { ...answer, code: 1 }]);
  const r = await h.run();
  assert.equal(r.error_code, "model_failed");
  assert.deepEqual(h.budgets, [10000, 7000]);
  assert.equal(r.budget.spent, 5500);
  assert.equal(r.runs.length, 2);
});

test("exact and above budget stop later attempts; missing usage fails closed", async () => {
  for (const n of [10000, 10001]) {
    const h = harness([token(n)], [escalate]);
    const r = await h.run();
    assert.equal(r.error_code, "token_budget");
    assert.equal(h.budgets.length, 1);
    assert.equal(r.budget.spent, n);
  }
  const h = harness([null], [escalate]);
  const r = await h.run();
  assert.equal(r.error_code, "accounting_failure");
  assert.equal(h.budgets.length, 1);
  assert.equal(r.budget.spent, null);
  const final = recordEnd({ ...r, dry_run: true });
  assert.equal(final.tokens_total, null);
  assert.equal(final.accounting_complete, false);
});
