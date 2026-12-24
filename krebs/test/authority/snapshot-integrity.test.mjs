// Fail closed when retained authority structure is incomplete; no Redis or provider access.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeAuthority, T, withDb } from "./helpers.mjs";

test("snapshot does not omit a ticket with a missing edge", () => {
  const a = makeAuthority();
  a.create("R");
  a.create("C", "R");
  withDb(a.dbPath, (db) => db.prepare("DELETE FROM edge WHERE ticket_key = ?").run(T("C")));
  const read = a.snap();
  assert.equal(read.status, "unknown");
  assert.equal(read.reason, "missing_or_ambiguous_edge");
  assert.equal(read.roots, undefined);
});

test("snapshot refuses a broken sibling even when selecting the root", () => {
  const a = makeAuthority();
  a.create("R");
  a.create("C", "R");
  withDb(a.dbPath, (db) => {
    db.exec("PRAGMA foreign_keys=OFF");
    db.prepare("UPDATE edge SET parent_key = ? WHERE ticket_key = ?").run(T("missing"), T("C"));
  });
  const read = a.snap("latest", { roots: [T("R")] });
  assert.equal(read.status, "unknown");
  assert.equal(read.reason, "orphan_or_malformed_edge");
});

test("snapshot refuses cycles, invalid roots, unknown tickets and malformed evidence", () => {
  const a = makeAuthority();
  a.create("R");
  a.create("A", "R");
  a.create("B", "A");
  assert.equal(a.snap("latest", { ticket_key: T("missing") }).reason, "unknown_ticket");
  assert.equal(a.snap("latest", { roots: [T("missing")] }).reason, "unknown_root");
  withDb(a.dbPath, (db) => db.prepare("UPDATE edge SET parent_key = ? WHERE ticket_key = ?").run(T("B"), T("A")));
  assert.equal(a.snap().reason, "cycle");
  withDb(a.dbPath, (db) => db.prepare("UPDATE edge SET parent_key = ? WHERE ticket_key = ?").run(T("R"), T("A")));
  withDb(a.dbPath, (db) => db.prepare("UPDATE edge SET root_key = ? WHERE ticket_key = ?").run(T("A"), T("B")));
  assert.equal(a.snap().reason, "invalid_root");
  withDb(a.dbPath, (db) => db.prepare("UPDATE edge SET root_key = ? WHERE ticket_key = ?").run(T("R"), T("B")));
  withDb(a.dbPath, (db) => db.prepare("UPDATE ticket SET origin_evidence = ? WHERE ticket_key = ?").run("{", T("B")));
  assert.equal(a.snap().reason, "malformed_evidence");
});
