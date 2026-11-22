// Tests of the pure functions of the flight instruments. Run with:   node --test "docs/js/test/*.test.js"
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as hud from '../hud.js';
import * as fc from '../flightcore.js';

const plain = text => text.replace(/ /g, ' ').replace(/−/g, '-');

test('lengths, speeds and accelerations get three digits and a prefix', () => {
  const cases = [[0, '0 m'], [0.5, '500 mm'], [1, '1.00 m'], [12.34, '12.3 m'], [999.4, '999 m'], [999.6, '1.00 km'], [1234, '1.23 km'],
    [56789, '56.8 km'], [1.2e6, '1.20 Mm'], [4.56e10, '45.6 Gm'], [-250, '-250 m'], [2e-5, '0.020 mm'], [3e16, '30,000 Tm']];
  for (const [value, text] of cases) assert.equal(plain(hud.formatLength(value)), text, String(value));
  assert.equal(plain(hud.formatSpeed(-200)), '-200 m/s');
  assert.equal(plain(hud.formatSpeed(7654)), '7.65 km/s');
  assert.equal(plain(hud.formatSpeed(0.0042)), '4.20 mm/s');
  assert.equal(plain(hud.formatSpeed(-0.0000001)), '0 m/s');
  assert.equal(plain(hud.formatLength(4.5e-13)), '0 m');
  assert.equal(plain(hud.formatAcceleration(5)), '5.00 m/s²');
  assert.equal(plain(hud.formatAcceleration(0.05)), '50.0 mm/s²');
  assert.equal(hud.formatLength(NaN), '–');
  assert.equal(hud.formatLength(null), '–');
});

test('g and durations', () => {
  assert.equal(plain(hud.formatG(0.5098)), '0.51 g');
  assert.equal(plain(hud.formatG(3.5)), '3.5 g');
  assert.equal(plain(hud.formatG(5098)), '5,100 g');
  assert.equal(plain(hud.formatG(0.0005)), '0.00050 g');
  assert.equal(plain(hud.formatDuration(0)), '0.0 s');
  assert.equal(plain(hud.formatDuration(59.96)), '60.0 s');
  assert.equal(plain(hud.formatDuration(125)), '2 min 05 s');
  assert.equal(plain(hud.formatDuration(3725)), '1 h 02 min');
  assert.equal(plain(hud.formatDuration(90000)), '1 d 01 h');
  assert.equal(plain(hud.formatDuration(-12.34)), '-12.3 s');
  assert.equal(plain(hud.formatDuration(4e10)), '1,270 years');
});

test('thruster names', () => {
  assert.equal(hud.thrusterNames(fc.thrustDirection({ forward: true })), 'forward');
  assert.equal(hud.thrusterNames(fc.thrustDirection({ back: true, right: true, down: true })), 'back, right, down');
  assert.equal(hud.thrusterNames([0, 0, 0]), '');
});

test('markers are placed where the direction is seen', () => {
  const W = 800, H = 600, FOV = 60;
  const q = fc.lookAt([0, 0, 0], [1, 0, 0]);   // looking along +x, with +z up
  const ahead = hud.projectDirection([1, 0, 0], q, FOV, W, H);
  assert.deepEqual([ahead.visible, Math.round(ahead.x), Math.round(ahead.y)], [true, 400, 300]);
  // 30 degrees up is the upper border of a field of view of 60 degrees
  const up = hud.projectDirection([Math.cos(Math.PI / 6), 0, Math.sin(Math.PI / 6)], q, FOV, W, H);
  assert.ok(up.visible && Math.abs(up.x - 400) < 1e-6 && Math.abs(up.y) < 1e-6);
  // +y is to the left of a ship that looks along +x with +z up
  const left = hud.projectDirection([1, 0.2, 0], q, FOV, W, H);
  assert.ok(left.visible && left.x < 400 && Math.abs(left.y - 300) < 1e-6);
  // the length of the direction does not matter
  const far = hud.projectDirection([5e9, 1e9, 0], q, FOV, W, H);
  assert.ok(Math.abs(far.x - left.x) < 1e-6);
});

test('a direction off the picture gets a place on the border', () => {
  const W = 800, H = 600, FOV = 60, MARGIN = 20;
  const q = fc.lookAt([0, 0, 0], [1, 0, 0]);
  // to the right and behind: on the right border, arrow to the right
  const right = hud.projectDirection([-1, -3, 0], q, FOV, W, H, MARGIN);
  assert.equal(right.visible, false);
  assert.ok(Math.abs(right.x - (W - MARGIN)) < 1e-6 && Math.abs(right.y - H / 2) < 1e-6);
  assert.ok(Math.abs(right.angle) < 1e-9);
  // above, outside the field of view: on the upper border, arrow up
  const above = hud.projectDirection([1, 0, 3], q, FOV, W, H, MARGIN);
  assert.equal(above.visible, false);
  assert.ok(Math.abs(above.y - MARGIN) < 1e-6 && Math.abs(above.x - W / 2) < 1e-6);
  assert.ok(Math.abs(above.angle + Math.PI / 2) < 1e-9);
  // straight behind still gets a place
  const behind = hud.projectDirection([-1, 0, 0], q, FOV, W, H, MARGIN);
  assert.equal(behind.visible, false);
  assert.ok(Number.isFinite(behind.x) && Number.isFinite(behind.y));
  // inside the picture but within the margin counts as off
  const edge = hud.projectDirection([Math.cos(0.52), 0, Math.sin(0.52)], q, FOV, W, H, MARGIN);
  assert.equal(edge.visible, false);
});

test('the range rate says closing only while it shows a number below zero', () => {
  assert.equal(plain(hud.rangeRateText(-3)), '-3.00 m/s closing');
  assert.equal(plain(hud.rangeRateText(2)), '2.00 m/s');
  // the rounding leftovers of a ship at rest flicker in sign, not in what is shown
  assert.equal(plain(hud.rangeRateText(-1e-13)), '0 m/s');
  assert.equal(plain(hud.rangeRateText(1e-13)), '0 m/s');
});
