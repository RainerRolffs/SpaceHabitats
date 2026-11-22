import test from 'node:test';
import assert from 'node:assert/strict';
import { projectSphere } from '../sphere.js';

test('the globe draws the pole up and tells front from back', () => {
  const pole = projectSphere([0, 0, 1]);
  assert.ok(Math.abs(pole.x) < 1e-12 && pole.y > 0.9 && pole.front);
  assert.equal(projectSphere([0, 0, -1]).front, false);
  // the first axis to the lower left in front, the second to the right, their opposites behind
  const first = projectSphere([1, 0, 0]), second = projectSphere([0, 1, 0]);
  assert.ok(first.x < 0 && first.y < 0 && first.front);
  assert.ok(second.x > 0 && second.front);
  assert.equal(projectSphere([-1, 0, 0]).front, false);
  assert.equal(projectSphere([0, -1, 0]).front, false);
  // the length does not matter, every direction lies within the outline
  const big = projectSphere([3, 4, 5]), small = projectSphere([0.3, 0.4, 0.5]);
  assert.ok(Math.abs(big.x - small.x) < 1e-12 && Math.abs(big.y - small.y) < 1e-12 && big.front === small.front);
  for (const d of [[1, 2, 3], [-4, 0.5, -1], [0, -2, 7]]) { const p = projectSphere(d); assert.ok(Math.hypot(p.x, p.y) <= 1 + 1e-12); }
});
