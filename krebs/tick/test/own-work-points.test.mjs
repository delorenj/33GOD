import { test } from "node:test";
import assert from "node:assert/strict";
import { OWN_WORK_POINTS, ownWorkPoints, rollupOwnWork } from "../triage-size.mjs";

test("only the seven numeric own-work values are set, with warning at 21", () => {
  for (const points of OWN_WORK_POINTS) {
    const result = ownWorkPoints(points);
    assert.equal(result.status, "set");
    assert.equal(result.points, points);
    assert.equal(Boolean(result.warning), points === 21);
  }
  for (const input of [0, -1, 4, 6, 22, 1.5, NaN, Infinity, "1", "", true, {}, "toString"]) {
    assert.equal(ownWorkPoints(input).status, "invalid", String(input));
  }
  for (const value of [null, undefined]) assert.equal(ownWorkPoints(value).status, "unset");
});

test("legacy guidance rejects rather than converts", () => {
  for (const size of ["XS", "S", "M", "L", "XL", "XXL"]) {
    const result = ownWorkPoints(size);
    assert.equal(result.status, "invalid");
    assert.equal(result.points, null);
    assert.match(result.error, /XS=1, S=2, M=3, L=5, XL=8, XXL=13/);
  }
});

test("rollups distinguish unset and invalid estimates from a complete sum", () => {
  assert.deepEqual(rollupOwnWork([1, 2, 3]), { status: "complete", total: 6, known_points: 6, missing: 0 });
  assert.deepEqual(rollupOwnWork([1, null, "S", undefined]), { status: "incomplete", total: null, known_points: 1, missing: 3 });
  assert.deepEqual(rollupOwnWork([1, , 3]), { status: "incomplete", total: null, known_points: 4, missing: 1 });
  assert.deepEqual(rollupOwnWork(Array(3)), { status: "incomplete", total: null, known_points: 0, missing: 3 });
  assert.throws(() => rollupOwnWork(null), TypeError);
});
