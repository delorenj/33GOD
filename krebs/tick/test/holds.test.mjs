// spec holds.wake: a lifecycle:blocked ticket whose blocked_by tickets are all finished is waiting on
// nothing. Krebs removes the label once, says why, and the ticket re-enters the flow. A hold that names no
// blocker is reported, never touched.

import { test } from "node:test";
import assert from "node:assert/strict";

import { loadBloodbank } from "../deps.mjs";
import { scopesFromRegistry } from "../registry.mjs";
import { HOLD_CHECK_SCOPE_CAP, runTick } from "../run.mjs";
import { MemoryJournal } from "../journal.mjs";
import { laneModel } from "../lifecycle.mjs";
import { blockedHoldsOf, holdWindow, normalizeTicket } from "../select.mjs";
import { QUIET_MS } from "../liveness.mjs";
import { formatReport } from "../format.mjs";
import { FakePlane, LABEL_NAMES, NOW, OTHER, STATES, fakePublisher, issue, labelId, registryFixture } from "./helpers.mjs";

const { fleet, nats, registry: bbRegistry } = loadBloodbank();
const NOW_MS = NOW.getTime();
const minsAgo = (m) => new Date(NOW_MS - m * 60000).toISOString();
const OLD = minsAgo(120);
const THIRD = "b-third";

// other-pm owns OTHER (wip 2, no review).
function setup({ boards, journal = new MemoryJournal() }) {
  const plane = new FakePlane(boards);
  const registry = registryFixture();
  const { scopes, skipped } = scopesFromRegistry(registry, { activation: bbRegistry.bloodbankActivation, executionMode: () => "legacy", board: "OTH" });
  const publish = fakePublisher();
  const idle = async () => ({ live: false, why: "last turn completed 2.0 h ago; nothing since", lastEnd: null });
  const run = (over = {}) =>
    runTick({ registry, scopes, skipped, plane, fleet, nats, publish, journal, now: () => NOW, timeZone: "America/New_York", liveness: idle, ...over });
  return { plane, publish, journal, run };
}

const scopeOf = (report) => report.scopes.find((s) => s.agentId === "other-pm");
const labelsOf = (plane, id) => plane.boards[OTHER].issues.get(id).labels;
const lanes = laneModel(STATES);
const labelNameOf = new Map(LABEL_NAMES.map((n) => [labelId(n), n]));
const t = (spec) => normalizeTicket(issue({ updated: OLD, ...spec }), { lanes, labelNameOf, identifier: "T" });

/** The POOL-258 shape: In Progress, triaged, blocked; plus every other kind of held ticket beside it. */
function board() {
  return {
    [OTHER]: {
      issues: [
        issue({ seq: 1, state: "ip", labels: ["lifecycle:triaged", "lifecycle:blocked"], updated: OLD }), // all blockers finished
        issue({ seq: 2, state: "ip", labels: ["lifecycle:triaged", "lifecycle:blocked"], updated: OLD }), // one blocker open
        issue({ seq: 3, state: "ip", labels: ["lifecycle:triaged", "lifecycle:blocked"], updated: OLD }), // no relation at all
        issue({ seq: 4, state: "ip", labels: ["lifecycle:blocked", "lifecycle:needs-input"], updated: OLD }), // also waits on a person
        issue({ seq: 5, state: "ip", labels: ["lifecycle:blocked"], updated: minsAgo(5) }), // a turn just wrote it
        issue({ seq: 8, state: "done" }),
        issue({ seq: 9, state: "cancel" }),
        issue({ seq: 10, state: "ip", labels: ["lifecycle:triaged"], updated: minsAgo(5) }),
      ],
      relations: {
        "i-1": { blocked_by: [{ project_id: OTHER, issue_id: "i-8" }, { project_id: OTHER, issue_id: "i-9" }, { project_id: THIRD, issue_id: "x-1" }] },
        "i-2": { blocked_by: [{ project_id: OTHER, issue_id: "i-8" }, { project_id: OTHER, issue_id: "i-10" }] },
        "i-4": { blocked_by: [{ project_id: OTHER, issue_id: "i-8" }] },
        "i-5": { blocked_by: [{ project_id: OTHER, issue_id: "i-8" }] },
      },
    },
    [THIRD]: { issues: [{ ...issue({ seq: 77, state: "done" }), id: "x-1" }] },
  };
}

test("blockedHoldsOf: only a quiet ticket whose one hold is lifecycle:blocked, in Todo or In Progress", () => {
  const keys = (specs) => blockedHoldsOf(specs.map(t), NOW_MS, QUIET_MS).map((x) => x.key);
  assert.deepEqual(
    keys([
      { seq: 1, state: "ip", labels: ["lifecycle:blocked"] },
      { seq: 2, state: "todo", labels: ["lifecycle:blocked", "lifecycle:triaged"] },
      { seq: 3, state: "backlog", labels: ["lifecycle:blocked"] },
      { seq: 4, state: "ip", labels: ["lifecycle:blocked", "lifecycle:needs-input"] },
      { seq: 5, state: "ip", labels: ["lifecycle:blocked", "lifecycle:human"] },
      { seq: 6, state: "ip", labels: ["lifecycle:blocked", "agent:working"] },
      { seq: 7, state: "ip", labels: ["lifecycle:blocked", "epic"] },
      { seq: 8, state: "ip", labels: ["lifecycle:blocked"], updated: minsAgo(10) },
      { seq: 9, state: "done", labels: ["lifecycle:blocked"] },
    ]),
    ["T-1", "T-2"],
  );
});

test("holdWindow: a capped read moves every ten minutes and covers every held ticket", () => {
  const held = Array.from({ length: 14 }, (_, i) => t({ seq: i + 1, state: "ip", labels: ["lifecycle:blocked"] }));
  assert.equal(holdWindow(held.slice(0, 3), NOW_MS, 6).length, 3, "under the cap: all of them");
  const seen = new Set();
  for (let tick = 0; tick < Math.ceil(14 / 6); tick++) {
    const window = holdWindow(held, NOW_MS + tick * 600000, 6);
    assert.equal(window.length, 6);
    for (const x of window) seen.add(x.key);
  }
  assert.equal(seen.size, 14);
});

test("a ticket blocked only on finished tickets is woken once, with a comment; the rest are left alone", async () => {
  const { plane, journal, run } = setup({ boards: board() });
  const report = await run();
  const s = scopeOf(report);
  assert.deepEqual(s.wakes.map((w) => [w.key, w.result]), [["OTH-1", "woken"]]);
  assert.deepEqual(s.wakes[0].blockers, ["OTH-8 Done", "OTH-9 Cancelled", "#77 Done"], "cross-board blockers are looked up");
  assert.deepEqual(s.holdsUnnamed.map((h) => h.key), ["OTH-3"]);
  assert.ok(!labelsOf(plane, "i-1").includes(labelId("lifecycle:blocked")));
  assert.ok(labelsOf(plane, "i-1").includes(labelId("lifecycle:triaged")), "other labels stay");
  for (const id of ["i-2", "i-3", "i-4", "i-5"]) assert.ok(labelsOf(plane, id).includes(labelId("lifecycle:blocked")), id);
  const relationReads = plane.calls.filter((c) => c.method === "relations").map((c) => c.id);
  assert.deepEqual(relationReads.sort(), ["i-1", "i-2", "i-3"], "a ticket also held for a person, or still being written, is not read");
  const comments = plane.calls.filter((c) => c.method === "comment");
  assert.equal(comments.length, 1);
  assert.match(comments[0].html, /OTH-8 \(Done\), OTH-9 \(Cancelled\), #77 \(Done\)/);
  const wakes = journal.read().filter((e) => e.action === "hold.wake");
  assert.deepEqual(wakes.map((e) => [e.key, e.ok]), [["OTH-1", true]]);
  assert.match(formatReport(report), /woken \(every blocker finished\): OTH-1 woken/);
  assert.match(formatReport(report), /blocked on nothing named \(no blocked_by relation\): OTH-3/);
  // The woken ticket is In Progress with nobody on it: it now holds a slot until the orphan sweep releases it.
  assert.ok(s.occupied.includes("OTH-1"));
});

test("a Todo ticket woken this tick is dispatched on the same tick", async () => {
  const boards = {
    [OTHER]: {
      issues: [issue({ seq: 1, state: "todo", labels: ["lifecycle:triaged", "lifecycle:blocked"], updated: OLD }), issue({ seq: 8, state: "done" })],
      relations: { "i-1": { blocked_by: [{ project_id: OTHER, issue_id: "i-8" }] } },
    },
  };
  const { run } = setup({ boards });
  const s = scopeOf(await run());
  assert.deepEqual(s.wakes.map((w) => w.result), ["woken"]);
  assert.deepEqual(s.dispatches.map((d) => [d.key, d.result]), [["OTH-1", "dispatched"]]);
});

test("re-blocked on the same finished blockers after a wake: reported, not woken again", async () => {
  const journal = new MemoryJournal([{ ts: minsAgo(60 * 24), action: "hold.wake", ok: true, key: "OTH-1", ticket_id: "i-1", blockers: ["OTH-8 Done", "OTH-9 Cancelled", "#77 Done"] }]);
  const { plane, run } = setup({ boards: board(), journal });
  const s = scopeOf(await run());
  assert.deepEqual(s.wakes.map((w) => [w.key, w.result]), [["OTH-1", "re-blocked"]]);
  assert.ok(labelsOf(plane, "i-1").includes(labelId("lifecycle:blocked")));
  assert.ok(s.warnings.some((w) => /OTH-1: blocked again on finished blockers .* name what it waits on/.test(w)), s.warnings.join("\n"));
  assert.equal(plane.calls.filter((c) => c.method === "comment").length, 0);
});

test("dry run plans the wake and writes nothing", async () => {
  const { plane, journal, run } = setup({ boards: board() });
  const s = scopeOf(await run({ dryRun: true }));
  assert.deepEqual(s.wakes.map((w) => [w.key, w.result]), [["OTH-1", "planned"]]);
  assert.deepEqual(plane.writes(), []);
  assert.equal(journal.read().length, 0);
});

test("unreadable relations leave the hold alone; a scope never reads more than the cap", async () => {
  const issues = Array.from({ length: HOLD_CHECK_SCOPE_CAP + 4 }, (_, i) => issue({ seq: i + 1, state: "ip", labels: ["lifecycle:blocked"], updated: OLD }));
  const { plane, run } = setup({ boards: { [OTHER]: { issues } } });
  plane.relations = async (id) => {
    plane.calls.push({ method: "relations", id });
    throw Object.assign(new Error("GET relations -> HTTP 502"), { status: 502 });
  };
  const s = scopeOf(await run());
  assert.equal(plane.calls.filter((c) => c.method === "relations").length, HOLD_CHECK_SCOPE_CAP);
  assert.equal(s.wakes.length, 0);
  assert.ok(s.warnings.some((w) => /relations unreadable/.test(w)));
  assert.deepEqual(plane.writes(), []);
});

test("a hold that names no blocker lapses after 3 quiet days: label off, one comment, journal reason unnamed", async () => {
  const boards = {
    [OTHER]: {
      issues: [
        issue({ seq: 1, state: "ip", labels: ["lifecycle:triaged", "lifecycle:blocked"], updated: minsAgo(60 * 24 * 3 + 30) }), // quiet 3 days: lapses
        issue({ seq: 2, state: "ip", labels: ["lifecycle:triaged", "lifecycle:blocked"], updated: minsAgo(60 * 24 * 2) }), // quiet 2 days: reported only
      ],
    },
  };
  const { plane, journal, run } = setup({ boards });
  const report = await run();
  const s = scopeOf(report);
  assert.deepEqual(s.wakes.map((w) => [w.key, w.result, w.unnamed]), [["OTH-1", "woken", true]]);
  assert.deepEqual(s.holdsUnnamed.map((h) => h.key).sort(), ["OTH-1", "OTH-2"]);
  assert.ok(!labelsOf(plane, "i-1").includes(labelId("lifecycle:blocked")));
  assert.ok(labelsOf(plane, "i-2").includes(labelId("lifecycle:blocked")));
  const comments = plane.calls.filter((c) => c.method === "comment");
  assert.equal(comments.length, 1);
  assert.match(comments[0].html, /named no blocker .* for 3 days/);
  assert.deepEqual(journal.read().filter((e) => e.action === "hold.wake").map((e) => [e.key, e.reason, e.ok]), [["OTH-1", "unnamed", true]]);
  assert.match(formatReport(report), /lapsed \(blocked on nothing named, 3\+ quiet days\): OTH-1 woken/);
  assert.doesNotMatch(formatReport(report), /woken \(every blocker finished\)/);
});

test("a lapsed hold blocked again on nothing named inside 7 days is reported, not lifted again", async () => {
  const journal = new MemoryJournal([{ ts: minsAgo(60 * 24 * 4), action: "hold.wake", ok: true, reason: "unnamed", key: "OTH-1", ticket_id: "i-1" }]);
  const boards = { [OTHER]: { issues: [issue({ seq: 1, state: "ip", labels: ["lifecycle:blocked"], updated: minsAgo(60 * 24 * 3 + 30) })] } };
  const { plane, run } = setup({ boards, journal });
  const s = scopeOf(await run());
  assert.deepEqual(s.wakes.map((w) => [w.key, w.result]), [["OTH-1", "re-blocked"]]);
  assert.ok(s.warnings.some((w) => /OTH-1: blocked again on nothing named .* name what it waits on/.test(w)), s.warnings.join("\n"));
  assert.deepEqual(plane.writes(), []);
});

test("a lapse answered with a relation is woken when that blocker closes, inside the 7-day window", async () => {
  const journal = new MemoryJournal([{ ts: minsAgo(60 * 24 * 2), action: "hold.wake", ok: true, reason: "unnamed", blockers: [], key: "OTH-1", ticket_id: "i-1" }]);
  const boards = {
    [OTHER]: {
      issues: [issue({ seq: 1, state: "ip", labels: ["lifecycle:blocked"], updated: OLD }), issue({ seq: 8, state: "done" })],
      relations: { "i-1": { blocked_by: [{ project_id: OTHER, issue_id: "i-8" }] } },
    },
  };
  const { plane, run } = setup({ boards, journal });
  const s = scopeOf(await run());
  assert.deepEqual(s.wakes.map((w) => [w.key, w.result]), [["OTH-1", "woken"]]);
  assert.ok(!labelsOf(plane, "i-1").includes(labelId("lifecycle:blocked")));
});

test("a wake followed by a new blocker that has since closed is woken again", async () => {
  const journal = new MemoryJournal([{ ts: minsAgo(60 * 24), action: "hold.wake", ok: true, blockers: ["OTH-8 Done"], key: "OTH-1", ticket_id: "i-1" }]);
  const boards = {
    [OTHER]: {
      issues: [issue({ seq: 1, state: "ip", labels: ["lifecycle:blocked"], updated: OLD }), issue({ seq: 8, state: "done" }), issue({ seq: 9, state: "done" })],
      relations: { "i-1": { blocked_by: [{ project_id: OTHER, issue_id: "i-8" }, { project_id: OTHER, issue_id: "i-9" }] } },
    },
  };
  const { run } = setup({ boards, journal });
  const s = scopeOf(await run());
  assert.deepEqual(s.wakes.map((w) => [w.key, w.result]), [["OTH-1", "woken"]]);
});
