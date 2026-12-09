import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseTriageSize, structuralFloor } from '../triage-size.mjs';

test('fallback is S, not expensive, for absent or invalid classifier results', () => {
  for (const result of [undefined, null, {}, { size: 'XL', confidence: 0.49 }, { size: 'XL', confidence: Infinity }, { size: 'XL', confidence: 2 }, { size: 'bogus', confidence: 1 }]) {
    assert.equal(chooseTriageSize({}, result).size, 'S');
    assert.equal(chooseTriageSize({}, result).source, 'heuristic');
  }
});

test('confident classifier selects XS and structural signals only raise size', () => {
  assert.equal(chooseTriageSize({}, { size: 'XS', confidence: 0.5 }).size, 'XS');
  assert.equal(chooseTriageSize({ childCount: 2 }, { size: 'S', confidence: 0.9 }).size, 'L');
  assert.equal(chooseTriageSize({ linkedArchitecturalSpec: true }, { size: 'XL', confidence: 1 }).size, 'XL');
  assert.equal(chooseTriageSize({ type: 'epic' }, { size: 'S', confidence: 0.9 }).size, 'XL');
  assert.equal(chooseTriageSize({ childCount: 5 }, { size: 'M', confidence: 0.9 }).size, 'XL');
});

test('thresholds and parent are interpreted exactly', () => {
  assert.equal(structuralFloor({ descriptionLength: 1500, acceptanceCount: 5, parent: 'P-1' }).size, 'S');
  assert.equal(structuralFloor({ descriptionLength: 1501 }).size, 'M');
  assert.equal(structuralFloor({ acceptanceCount: 6 }).size, 'M');
  assert.equal(structuralFloor({ descriptionLength: 4000, acceptanceCount: 8 }).size, 'M');
  assert.equal(structuralFloor({ descriptionLength: 4001, acceptanceCount: 8 }).size, 'L');
});
