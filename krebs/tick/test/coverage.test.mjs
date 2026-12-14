import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { boardCoverage, formatCoverage, registryCoverage, repoBinding, repoCoverage, withPlaneState } from "../coverage.mjs";
import { loadBloodbank } from "../deps.mjs";
import { registryFixture, tempDir, SOLO, TOLT } from "./helpers.mjs";

const { registry: bbRegistry } = loadBloodbank();
const activation = bbRegistry.bloodbankActivation;
const legacy = () => "legacy";
const opts = { activation, executionMode: legacy };

function row(id, plane, extra = {}) {
  return {
    repo: id.replace(/-pm$/, ""), role: "pm", type: "hermes", profile_name: id, project_path: `/nonexistent/${id}`,
    bloodbank: { enabled: true, gateway_scope: "fleet", target_agent_id: id }, plane, ...extra,
  };
}

function registryWith(rows) {
  return { schema_version: 1, agents: Object.fromEntries(Object.entries(rows).map(([id, r]) => [id, r])) };
}

function repoWith(manifest) {
  const dir = tempDir();
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, ".project.json"), JSON.stringify(manifest));
  return dir;
}

const linked = (extra = {}) => ({ type: "plane", workspace: "33god", identifier: "NEW", board_id: "b-new", state: "linked", ...extra });

test("coverage: a board with a scope is covered and names its agents (identifier or id, any case)", () => {
  const reg = registryFixture();
  for (const board of ["solo", "SOLO", SOLO]) {
    const e = boardCoverage(reg, { ...opts, board });
    assert.equal(e.status, "covered", board);
    assert.equal(e.agent, "solo-pm");
    assert.equal(e.board, "SOLO");
  }
  const shared = boardCoverage(reg, { ...opts, board: TOLT });
  assert.deepEqual(shared.agents, ["lost-things-forge-pm", "tolt-director", "tolt-pm"]);
  assert.match(shared.reason, /owned by lost-things-forge-pm, tolt-director, tolt-pm/);
});

test("coverage: a workspace filter ignores a scope in another workspace", () => {
  const reg = registryWith({ "x-pm": row("x-pm", { workspace: "33god", project_id: "b-x", identifier: "X" }) });
  assert.equal(boardCoverage(reg, { ...opts, board: "X", workspace: "33god" }).status, "covered");
  assert.equal(boardCoverage(reg, { ...opts, board: "X", workspace: "elsewhere" }).status, "uncovered");
});

test("coverage: exempt for the owner's reasons, with the reason (client workspace, exempt board, plane.krebs false, fenced)", () => {
  const reg = registryWith({
    "client-pm": row("client-pm", { workspace: "automaticai", project_id: "b-client", identifier: "CLI" }),
    "tikt-pm": row("tikt-pm", { workspace: "33god", project_id: "b-tikt", identifier: "TIKT" }),
    "optout-pm": row("optout-pm", { workspace: "33god", project_id: "b-opt", identifier: "OPT", krebs: false }),
    "fenced-pm": row("fenced-pm", { workspace: "33god", project_id: "b-fenced", identifier: "FEN" }),
  });
  const fence = (path) => (path.endsWith("/fenced-pm") ? "managed" : "legacy");
  const e = (board, extra = {}) => boardCoverage(reg, { ...opts, executionMode: fence, board, ...extra });

  const client = e("b-client", { workspace: "automaticai", identifier: "CLI" });
  assert.equal(client.status, "exempt");
  assert.match(client.reason, /client workspace automaticai/);
  // A client board with no workspace given is still exempt: the registry row says so.
  assert.equal(e("CLI").status, "exempt");
  assert.match(e("TIKT").reason, /out of scope/);
  assert.match(e("OPT").reason, /optout-pm: plane\.krebs is false/);
  assert.match(e("FEN").reason, /fenced-pm: fenced: /);
  // No row at all for a client board: still exempt, from the workspace alone.
  assert.equal(boardCoverage(registryWith({}), { ...opts, board: "b-z", workspace: "automaticai" }).status, "exempt");
});

test("coverage: uncovered when eligible and unowned; advisory rows are not owners", () => {
  const none = boardCoverage(registryFixture(), { ...opts, board: "NEW" });
  assert.equal(none.status, "uncovered");
  assert.match(none.reason, /no agents-registry row names board NEW/);

  const reg = registryWith({
    "adv": row("adv", { workspace: "33god", identifier: "ADV" }, { board_scope: "advisory" }),
    "off-pm": row("off-pm", { workspace: "33god", project_id: "b-off", identifier: "OFF" }, { bloodbank: { enabled: false, gateway_scope: "fleet", target_agent_id: "off-pm" } }),
  });
  const advisory = boardCoverage(reg, { ...opts, board: "ADV" });
  assert.equal(advisory.status, "uncovered");
  assert.match(advisory.reason, /adv: plane block names no board/);
  const off = boardCoverage(reg, { ...opts, board: "OFF" });
  assert.equal(off.status, "uncovered");
  assert.deepEqual(off.rows, ["off-pm: not fleet-addressable: bloodbank.enabled is false"]);
});

test("coverage --repo: the board comes from .project.json", () => {
  const reg = registryFixture();
  const covered = repoCoverage(reg, repoWith({ project_id: "solo", ticket_provider: linked({ identifier: "SOLO", board_id: SOLO }) }), opts);
  assert.equal(covered.status, "covered");
  assert.equal(covered.agent, "solo-pm");
  assert.equal(covered.projectId, "solo");

  const dir = repoWith({ project_id: "fresh", ticket_provider: linked() });
  const open = repoCoverage(reg, dir, opts);
  assert.equal(open.status, "uncovered", "a status-free project is evaluated normally");
  for (const status of ["planned", "archived", "retired"]) {
    const legacy = repoCoverage(reg, repoWith({ project_id: "fresh", status, ticket_provider: linked() }), opts);
    assert.equal(legacy.status, "uncovered", `legacy ${status} must not exempt a project`);
  }
  assert.equal(open.board, "NEW");
  assert.equal(open.repo, resolve(dir));
});

test("coverage --repo: client workspace, exempt board, non-Plane, unlinked and unreadable repos are exempt with a reason", () => {
  const reg = registryFixture();
  const cases = [
    [{ ticket_provider: linked({ workspace: "automaticai" }) }, /client workspace automaticai/],
    [{ ticket_provider: linked({ identifier: "TIKT", board_id: "b-tikt" }) }, /TIKT is out of scope/],
    [{ ticket_provider: { type: "trello", board_id: "t1", state: "linked" } }, /provider is trello; Krebs reads Plane boards only/],
    [{ ticket_provider: { type: "none", state: "skipped" } }, /provider is none/],
    [{ ticket_provider: { workspace: "33god", board_id: "b", state: "linked" } }, /provider type is missing/],
    [{ ticket_provider: linked({ state: "planned" }) }, /board binding is "planned", not linked/],
    [{ ticket_provider: linked({ board_id: "" }) }, /no board is linked/],
    [{}, /no ticket_provider binding/],
  ];
  for (const [manifest, reason] of cases) {
    const e = repoCoverage(reg, repoWith({ project_id: "p", ...manifest }), opts);
    assert.equal(e.status, "exempt", JSON.stringify(manifest));
    assert.match(e.reason, reason, JSON.stringify(manifest));
  }
  const missing = repoCoverage(reg, join(tempDir(), "nothing"), opts);
  assert.equal(missing.status, "exempt");
  assert.match(missing.reason, /no readable \.project\.json/);
  assert.match(repoBinding(repoWith({ project_id: "p", plane_only: true })).exempt, /no ticket_provider/);
});

test("coverage --repo: plane.krebs false and a fenced repo are exempt through the registry row", () => {
  const reg = registryWith({ "opt-pm": row("opt-pm", { workspace: "33god", project_id: "b-opt", identifier: "OPT", krebs: false }) });
  const e = repoCoverage(reg, repoWith({ project_id: "opt", ticket_provider: linked({ identifier: "OPT", board_id: "b-opt" }) }), opts);
  assert.equal(e.status, "exempt");
  assert.match(e.reason, /plane\.krebs is false/);
});

test("coverage: the registry listing has one entry per board, sorted, workspace-filterable", () => {
  const reg = registryWith({
    "a-pm": row("a-pm", { workspace: "33god", project_id: "b-a", identifier: "AAA" }),
    "c-pm": row("c-pm", { workspace: "automaticai", project_id: "b-c", identifier: "CCC" }),
    "c2-pm": row("c2-pm", { workspace: "automaticai", project_id: "b-c", identifier: "CCC" }),
    "plain": row("plain", null),
  });
  const all = registryCoverage(reg, opts);
  assert.deepEqual(all.map((e) => [e.board, e.status]), [["AAA", "covered"], ["CCC", "exempt"]]);
  assert.deepEqual(registryCoverage(reg, { ...opts, workspace: "33god" }).map((e) => e.board), ["AAA"]);
  assert.match(formatCoverage(all), /1 covered, 1 exempt, 0 uncovered/);
});

// ---- the CLI: a real registry file, no Plane, no NATS ----

const BIN = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "bin", "krebs.mjs");
const run = (args, env = {}) => spawnSync(process.execPath, [BIN, ...args], { encoding: "utf8", env: { ...process.env, ...env }, timeout: 30_000 });

function cliFixture() {
  const dir = tempDir();
  const registry = join(dir, "agents-registry.yaml");
  writeFileSync(registry, JSON.stringify(registryWith({
    "solo-pm": row("solo-pm", { workspace: "33god", project_id: SOLO, identifier: "SOLO" }),
    "tikt-pm": row("tikt-pm", { workspace: "33god", project_id: "b-tikt", identifier: "TIKT" }),
  })));
  return { dir, registry };
}

test("cli coverage: --board and --repo answer in JSON without Plane or NATS (unresolvable credentials prove it)", () => {
  const { dir, registry } = cliFixture();
  const env = { KREBS_STATE_DIR: dir, PLANE_API_KEY: "env:KREBS_TEST_UNSET_VAR", NATS_URL: "nats://127.0.0.1:1" };
  const board = run(["coverage", "--board", "solo", "--json", "--registry", registry], env);
  assert.equal(board.status, 0, board.stderr);
  const answer = JSON.parse(board.stdout);
  assert.equal(answer.ok, true);
  assert.deepEqual(answer.entries.map((e) => [e.board, e.status, e.agent]), [["SOLO", "covered", "solo-pm"]]);

  const repo = repoWith({ project_id: "fresh", ticket_provider: linked() });
  const open = run(["coverage", "--repo", repo, "--json", "--registry", registry], env);
  assert.equal(open.status, 0, "uncovered is an answer, not a failure");
  const [entry] = JSON.parse(open.stdout).entries;
  assert.equal(entry.status, "uncovered");
  assert.equal(entry.board, "NEW");
  assert.match(entry.reason, /no agents-registry row names board NEW/);

  const tikt = run(["coverage", "--repo", repoWith({ project_id: "t", ticket_provider: linked({ identifier: "TIKT", board_id: "b-tikt" }) }), "--json", "--registry", registry], env);
  assert.equal(JSON.parse(tikt.stdout).entries[0].status, "exempt");

  const text = run(["coverage", "--registry", registry], env);
  assert.equal(text.status, 0);
  assert.match(text.stdout, /SOLO +covered/);
  assert.match(text.stdout, /TIKT +exempt/);
});

test("cli coverage: usage errors exit 2; an unreadable registry exits 1 with JSON naming why", () => {
  const { registry } = cliFixture();
  assert.equal(run(["coverage", "--repo", ".", "--board", "X", "--registry", registry]).status, 2);
  assert.equal(run(["coverage", "--repo", ".", "--workspace", "33god", "--registry", registry]).status, 2);
  assert.equal(run(["coverage", "--dry-run", "--registry", registry]).status, 2);
  assert.equal(run(["tick", "--repo", "."]).status, 2, "--repo belongs to coverage");
  const bad = run(["coverage", "--board", "X", "--json", "--registry", join(tempDir(), "missing.yaml")]);
  assert.equal(bad.status, 1);
  assert.equal(JSON.parse(bad.stdout).ok, false);
});

test("cli coverage: help and the usage spec list it", () => {
  assert.match(run(["--help"]).stdout, /krebs coverage \[--board KEY\] \[--workspace W\] \[--repo PATH\]/);
  assert.match(run(["--usage-spec"]).stdout, /cmd coverage /);
});

test("coverage: an archived or deleted Plane board is exempt, a live one stays uncovered, a failed read is flagged", async () => {
  const base = { status: "uncovered", board: "X", boardId: "b-x", workspace: "33god", reason: "no agents-registry row names board X" };
  const archived = await withPlaneState([base], async () => ({ archived_at: "2026-11-20T05:42:51Z" }));
  assert.equal(archived[0].status, "exempt");
  assert.match(archived[0].reason, /archived on Plane \(2026-11-20\)/);
  const gone = await withPlaneState([base], async () => { const e = new Error("404 Not Found"); e.status = 404; throw e; });
  assert.equal(gone[0].status, "exempt");
  assert.match(gone[0].reason, /no longer exists/);
  const live = await withPlaneState([base], async () => ({ archived_at: null }));
  assert.equal(live[0].status, "uncovered");
  const down = await withPlaneState([base], async () => { throw new Error("ECONNREFUSED"); });
  assert.equal(down[0].status, "uncovered");
  assert.equal(down[0].plane, "unchecked");
  const covered = { ...base, status: "covered" };
  assert.equal((await withPlaneState([covered], async () => { throw new Error("must not be called"); }))[0].status, "covered");
});

test("coverage: a board whose only owner is retired is exempt and points at flume rehire", () => {
  const reg = registryWith({ "old-pm": row("old-pm", { workspace: "33god", identifier: "OLD", project_id: "b-old" }, { status: "retired" }) });
  const e = boardCoverage(reg, { ...opts, board: "OLD", workspace: "33god" });
  assert.equal(e.status, "exempt");
  assert.match(e.reason, /flume rehire old-pm/);
});
