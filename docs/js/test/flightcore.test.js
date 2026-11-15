// Tests of the flight physics. Run with:   node --test "docs/js/test/*.test.js"
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fc from '../flightcore.js';

// a habitat like the medium torus: 1 g at 500 m, with mirrors out to 2 km
const SCENE = { rotationRate: Math.sqrt(9.81 / 500), rotationalRadius: 500, boundingRadius: 2000, hullHalfHeight: 80 };
const FRAME = 1 / 60;

const add = (a, b) => a.map((x, i) => x + b[i]);
const sub = (a, b) => a.map((x, i) => x - b[i]);
const scale = (a, s) => a.map(x => x * s);
const dot = (a, b) => a.reduce((sum, x, i) => sum + x * b[i], 0);
const norm = a => Math.sqrt(dot(a, a));

function close(actual, expected, tolerance = 1e-9, message = '') {
  const size = Math.max(1, Math.abs(expected));
  assert.ok(Math.abs(actual - expected) <= tolerance * size, `${message} ${actual} is not ${expected} within ${tolerance}`);
}
function closeVector(actual, expected, tolerance = 1e-9, message = '') {
  assert.equal(actual.length, expected.length);
  const size = Math.max(1, norm(expected));
  assert.ok(norm(sub(actual, expected)) <= tolerance * size, `${message} [${actual}] is not [${expected}] within ${tolerance}`);
}
// a ship that looks along +x and thrusts forward
function thrustingShip(values) {
  return fc.createState(Object.assign({ q: fc.lookAt([0, 0, 0], [1, 0, 0]), thrust: [0, 0, -1] }, values));
}
function fly(state, frames, options) {
  for (let i = 0; i < frames; i++) state = fc.advance(state, FRAME, options);
  return state;
}

// ---- state and integrator ----

test('a new state has every field of the specification', () => {
  assert.deepEqual(fc.createState(), { r: [0, 0, 0], v: [0, 0, 0], q: [0, 0, 0, 1], throttle: 0, thrust: [0, 0, 0], t: 0, warp: 1 });
  closeVector(fc.createState({ thrust: [0, 3, -4] }).thrust, [0, 0.6, -0.8]);
});

test('coasting is a straight line at constant velocity', () => {
  const start = fc.createState({ r: [1000, -200, 30], v: [-12, 3, 0.5] });
  let s = start;
  for (let i = 0; i < 600; i++) s = fc.advance(s, FRAME);
  close(s.t, 10);
  assert.deepEqual(s.v, start.v);
  closeVector(s.r, add(start.r, scale(start.v, 10)), 1e-12);
  // one long step gives the same, because coasting is exact
  closeVector(fc.step(start, 1e6).r, add(start.r, scale(start.v, 1e6)), 1e-15);
  // a throttle without a thruster firing is still coasting
  closeVector(fc.step(Object.assign({}, start, { throttle: 5 }), 10).r, s.r, 1e-12);
});

test('a step does not change the state it starts from', () => {
  const start = thrustingShip({ r: [1, 2, 3], v: [4, 5, 6], throttle: 2 });
  const copy = JSON.parse(JSON.stringify(start));
  fc.step(start, 3);
  fc.advance(start, FRAME, { scene: SCENE });
  assert.deepEqual(start, copy);
});

test('constant thrust follows the closed-form solution', () => {
  const a = 2.5, r0 = [100, 50, -20], v0 = [-3, 1, 4];
  const start = thrustingShip({ r: r0, v: v0, throttle: a });
  closeVector(fc.acceleration(start), [a, 0, 0], 1e-12);
  for (const seconds of [1, 20, 300]) {
    const expectedR = add(add(r0, scale(v0, seconds)), [0.5 * a * seconds * seconds, 0, 0]);
    const expectedV = add(v0, [a * seconds, 0, 0]);
    const once = fc.step(start, seconds);
    closeVector(once.r, expectedR, 1e-12, 'one step');
    closeVector(once.v, expectedV, 1e-12, 'one step');
    const frames = fly(start, seconds * 60);
    close(frames.t, seconds, 1e-9);
    closeVector(frames.r, expectedR, 1e-9, 'in frames');
    closeVector(frames.v, expectedV, 1e-9, 'in frames');
  }
});

test('the default throttle stops the default approach in 20 s', () => {
  let s = fc.initialState(null, SCENE);
  const speed = norm(s.v);
  close(speed, 6 * SCENE.boundingRadius / 60);
  s = Object.assign({}, s, { thrust: fc.thrustDirection({ back: true }) });   // the ship looks at the centre and flies towards it
  s = fly(s, 20 * 60);
  assert.ok(norm(s.v) < 1e-6 * speed, 'the ship stands still, speed ' + norm(s.v));
  close(s.r[2], 6 * SCENE.boundingRadius - speed * 20 / 2, 1e-9);
});

test('thrust acts in the ship frame', () => {
  const q = fc.lookAt([0, 0, 0], [1, 0, 0]);   // forward +x, up +z, so right is -y
  closeVector(fc.rotate(q, [0, 0, -1]), [1, 0, 0], 1e-12);
  closeVector(fc.rotate(q, [0, 1, 0]), [0, 0, 1], 1e-12);
  closeVector(fc.rotate(q, [1, 0, 0]), [0, -1, 0], 1e-12);
  const directions = { forward: [1, 0, 0], back: [-1, 0, 0], left: [0, 1, 0], right: [0, -1, 0], up: [0, 0, 1], down: [0, 0, -1] };
  for (const [key, expected] of Object.entries(directions)) {
    const s = fc.createState({ q, throttle: 3, thrust: fc.thrustDirection({ [key]: true }) });
    closeVector(fc.acceleration(s), scale(expected, 3), 1e-12, key);
  }
  // two keys give the same acceleration as one, in between. Opposite keys cancel.
  const both = fc.thrustDirection({ forward: true, left: true });
  close(norm(both), 1);
  closeVector(fc.acceleration(fc.createState({ q, throttle: 3, thrust: both })), scale([1, 1, 0], 3 / Math.SQRT2), 1e-12);
  assert.deepEqual(fc.thrustDirection({ forward: true, back: true }), [0, 0, 0]);
  assert.equal(fc.isThrusting(fc.createState({ throttle: 3 })), false);
  assert.equal(fc.isThrusting(fc.createState({ thrust: [1, 0, 0] })), false);
});

test('turning is about the ship\'s own axes', () => {
  const q = fc.lookAt([0, 0, 0], [1, 0, 0]);
  const forward = p => fc.rotate(p, [0, 0, -1]), up = p => fc.rotate(p, [0, 1, 0]);
  closeVector(forward(fc.turn(q, Math.PI / 2)), [0, 1, 0], 1e-12, 'yaw turns to the left');
  closeVector(forward(fc.turn(q, 0, Math.PI / 2)), [0, 0, 1], 1e-12, 'pitch turns up');
  closeVector(forward(fc.turn(q, 0, 0, Math.PI / 2)), [1, 0, 0], 1e-12, 'roll keeps the direction');
  closeVector(up(fc.turn(q, 0, 0, Math.PI / 2)), [0, -1, 0], 1e-12, 'roll turns the top to the right');
  let p = q;
  for (let i = 0; i < 10000; i++) p = fc.turn(p, 0.01, -0.007, 0.003);
  close(Math.hypot(...p), 1, 1e-12, 'the quaternion stays a unit quaternion');
});

test('lookAt looks at the target, also along the axis', () => {
  for (const from of [[5, 0, 0], [0, -3, 0], [0, 0, 7], [0, 0, -7], [1, 2, 3], [-4, 1, -2]]) {
    const q = fc.lookAt(from, [0, 0, 0]);
    close(Math.hypot(...q), 1, 1e-12);
    closeVector(fc.rotate(q, [0, 0, -1]), scale(from, -1 / norm(from)), 1e-12, 'from ' + from);
    const up = fc.rotate(q, [0, 1, 0]);
    close(dot(up, from), 0, 1e-12, 'up is at a right angle to the view');
    if (from[0] || from[1]) assert.ok(up[2] > 0, 'the rotation axis is up');
  }
});

// ---- frames ----

test('frame conversions are inverse to each other', () => {
  const omega = SCENE.rotationRate;
  for (const t of [0, 1.7, 250, 1e5]) {
    const inertial = { r: [320, -110, 45], v: [-7, 12, 3] };
    const back = fc.toInertial(fc.toRotating(inertial, omega, t), omega, t);
    closeVector(back.r, inertial.r, 1e-12, 't = ' + t);
    closeVector(back.v, inertial.v, 1e-12, 't = ' + t);
    const rotating = { r: [-50, 600, -20], v: [1, -2, 0.5] };
    const again = fc.toRotating(fc.toInertial(rotating, omega, t), omega, t);
    closeVector(again.r, rotating.r, 1e-12, 't = ' + t);
    closeVector(again.v, rotating.v, 1e-12, 't = ' + t);
  }
});

test('a point of the hull is at rest in the co-rotating frame', () => {
  const omega = SCENE.rotationRate, R = SCENE.rotationalRadius;
  for (const t of [0, 3, 1000]) {
    const angle = omega * t;
    // a point of the rim that was on the x axis at time zero
    const inertial = { r: [R * Math.cos(angle), R * Math.sin(angle), 10], v: [-omega * R * Math.sin(angle), omega * R * Math.cos(angle), 0] };
    const rotating = fc.toRotating(inertial, omega, t);
    closeVector(rotating.r, [R, 0, 10], 1e-9);
    closeVector(rotating.v, [0, 0, 0], 1e-9);
  }
  // a ship at rest in the inertial frame moves backwards against the hull, with the rim speed at the rim
  const still = fc.toRotating({ r: [R, 0, 0], v: [0, 0, 0] }, omega, 0);
  closeVector(still.v, [0, -omega * R, 0], 1e-12);
  // on the axis both frames see the same velocity along it
  closeVector(fc.toRotating({ r: [0, 0, 300], v: [0, 0, -5] }, omega, 12).v, [0, 0, -5], 1e-12);
});

// ---- readouts ----

test('range, range rate and speeds', () => {
  const omega = SCENE.rotationRate;
  const s = fc.createState({ r: [3000, 4000, 0], v: [-6, -8, 2] });
  const out = fc.readouts(s, SCENE);
  close(out.range, 5000);
  close(out.rangeRate, -10);
  close(out.speed, Math.hypot(6, 8, 2));
  close(out.speedRotating, norm(fc.toRotating(s, omega, 0).v));
  assert.equal(out.coasting, true);
  // the range rate is the change of the range
  const h = 1e-3;
  close((fc.readouts(fc.step(s, h), SCENE).range - out.range) / h, out.rangeRate, 1e-5);
  // riding the rim: fast in the inertial frame, at rest in the co-rotating frame, at constant range
  const rim = fc.readouts(fc.initialState(fc.namedStarts(SCENE).find(x => x.id === 'rim'), SCENE), SCENE);
  close(rim.speed, 1.2 * omega * SCENE.rotationalRadius);
  close(rim.speedRotating, 0, 1e-9);
  close(rim.rangeRate, 0, 1e-9);
});

test('closest approach if coasting', () => {
  // flying past the centre at a distance of 300 m, which is reached after 40 s
  const s = fc.createState({ r: [-400, 300, 0], v: [10, 0, 0] });
  const ca = fc.readouts(s, SCENE).closestApproach;
  close(ca.distance, 300);
  close(ca.time, 40);
  // it is what the flight then does
  close(fc.readouts(fc.step(s, ca.time), SCENE).range, ca.distance);
  assert.ok(fc.readouts(fc.step(s, ca.time - 1), SCENE).range > ca.distance);
  assert.ok(fc.readouts(fc.step(s, ca.time + 1), SCENE).range > ca.distance);
  // the default approach arrives at the centre after 60 s
  const approach = fc.readouts(fc.initialState(null, SCENE), SCENE).closestApproach;
  close(approach.time, 60);
  close(approach.distance, 0, 1e-9);
  // flying away or standing still: the ship is closest now
  assert.deepEqual(fc.closestApproach([100, 0, 0], [5, 1, 0]), { distance: 100, time: 0 });
  assert.deepEqual(fc.closestApproach([0, 100, 0], [0, 0, 0]), { distance: 100, time: 0 });
  // while thrusting there is no coasting
  assert.equal(fc.readouts(thrustingShip({ r: [1, 0, 0], throttle: 1 }), SCENE).closestApproach, null);
});

test('acceleration in g and habitat data', () => {
  const g = fc.STANDARD_GRAVITY;
  const firing = fc.readouts(thrustingShip({ throttle: 2 * g }), SCENE);
  close(firing.accelerationG, 2);
  assert.equal(firing.beyondComfort, false);
  assert.equal(firing.thrusting, true);
  assert.equal(fc.readouts(thrustingShip({ throttle: 3.5 * g }), SCENE).beyondComfort, true);
  const idle = fc.readouts(fc.createState({ throttle: 2 * g }), SCENE);
  assert.equal(idle.acceleration, 0);
  close(idle.throttleG, 2);
  const habitat = fc.habitatData(SCENE);
  close(habitat.rotationsPerMinute, SCENE.rotationRate * 60 / (2 * Math.PI));
  close(habitat.rimSpeed, Math.sqrt(9.81 * 500));
  assert.equal(habitat.rotationalRadius, 500);
  close(fc.readouts(fc.createState({ t: 100 }), SCENE).hullAngle, SCENE.rotationRate * 100);
});

// ---- defaults from the size of the scene ----

test('named starts follow the specification', () => {
  const D = SCENE.boundingRadius, R = SCENE.rotationalRadius, omega = SCENE.rotationRate;
  const starts = fc.namedStarts(SCENE);
  assert.deepEqual(starts.map(s => s.id), ['sunward', 'shadow', 'plane', 'hub', 'rim', 'far']);
  const state = id => fc.initialState(starts.find(s => s.id === id), SCENE);
  for (const [id, position] of [['sunward', [0, 0, 6 * D]], ['shadow', [0, 0, -6 * D]], ['plane', [6 * D, 0, 0]]]) {
    const s = state(id);
    closeVector(s.r, position, 1e-12, id);
    closeVector(fc.step(s, 60).r, [0, 0, 0], 1e-9, id + ' arrives after 60 s');
  }
  const hub = state('hub');
  assert.ok(hub.r[0] === 0 && hub.r[1] === 0 && hub.r[2] > SCENE.hullHalfHeight && hub.r[2] < SCENE.hullHalfHeight + R);
  assert.deepEqual(hub.v, [0, 0, 0]);
  const rim = state('rim');
  closeVector(rim.r, [1.2 * R, 0, 0], 1e-12);
  closeVector(rim.v, [0, 1.2 * R * omega, 0], 1e-12);
  const far = state('far');
  close(norm(far.r), 30 * D);
  close(Math.asin(far.r[2] / norm(far.r)), Math.PI / 6);
  assert.deepEqual(far.v, [0, 0, 0]);
  // every start looks at the centre, with the default throttle and no thruster firing
  for (const start of starts) {
    const s = fc.initialState(start, SCENE);
    closeVector(fc.rotate(s.q, [0, 0, -1]), scale(s.r, -1 / norm(s.r)), 1e-12, start.id);
    assert.equal(s.throttle, fc.throttleLevels(SCENE)[fc.DEFAULT_THROTTLE_LEVEL]);
    assert.equal(fc.isThrusting(s), false);
    assert.equal(s.warp, 1);
    assert.equal(s.t, 0);
  }
});

test('free initial conditions in either frame', () => {
  const omega = SCENE.rotationRate;
  const inertial = fc.initialState({ frame: 'inertial', position: [100, 200, 300], velocity: [1, 2, 3] }, SCENE);
  assert.deepEqual(inertial.r, [100, 200, 300]);
  assert.deepEqual(inertial.v, [1, 2, 3]);
  const rotating = fc.initialState({ frame: 'rotating', position: [100, 200, 300], velocity: [1, 2, 3] }, SCENE);
  assert.deepEqual(rotating.r, [100, 200, 300]);
  closeVector(rotating.v, [1 - omega * 200, 2 + omega * 100, 3], 1e-12);
});

test('everything scales with the scene', () => {
  // the 1-person proposal and a habitat of thousands of kilometres
  for (const D of [15, 2000, 4e7]) {
    const scene = { rotationRate: 0.1, rotationalRadius: D / 4, boundingRadius: D, hullHalfHeight: D / 10 };
    const levels = fc.throttleLevels(scene);
    assert.equal(levels.length, 9);
    close(levels[fc.DEFAULT_THROTTLE_LEVEL], 6 * D / 60 / 20);
    for (let i = 1; i < levels.length; i++) assert.ok(levels[i] / levels[i - 1] > 2.9 && levels[i] / levels[i - 1] < 3.4);
    for (const start of fc.namedStarts(scene)) {
      assert.ok(start.position.every(Number.isFinite) && start.velocity.every(Number.isFinite), start.id);
      assert.ok(norm(start.position) > 0 && norm(start.position) <= 30 * D * (1 + 1e-12), start.id);
    }
  }
  // a scene the model could not size still gives finite numbers
  for (const scene of [undefined, {}, { rotationRate: null, rotationalRadius: null, boundingRadius: null }, { rotationalRadius: 500 }]) {
    for (const start of fc.namedStarts(scene)) {
      const s = fc.initialState(start, scene);
      assert.ok([...s.r, ...s.v, ...s.q, s.throttle].every(Number.isFinite), start.id);
    }
    assert.ok(fc.throttleLevels(scene).every(x => x > 0 && Number.isFinite(x)));
  }
  assert.equal(fc.sceneSize({ rotationalRadius: 500 }).boundingRadius, 500);
});

// ---- time warp ----

test('energy is consistent at warp 1 and at warp 1000', () => {
  // far from the habitat, so that the warp is allowed. The ship thrusts for 600 s and turns every 100 s.
  const start = thrustingShip({ r: [0, 5e9, 0], v: [30, 10, -5], throttle: 0.8 });
  const turns = [[0.4, 0, 0], [0, -0.3, 0], [0.2, 0.5, 0.1], [-1, 0, 0.7], [0, 0, 0], [0.3, 0.3, 0.3]];
  const kinetic = s => dot(s.v, s.v) / 2;
  const results = {};
  for (const warp of [1, 1000]) {
    let s = Object.assign({}, start, { warp }), work = 0;
    const framesPerLeg = Math.round(100 / warp * 60);
    for (const [yaw, pitch, roll] of turns) {
      s = Object.assign({}, s, { q: fc.turn(s.q, yaw, pitch, roll) });
      const a = fc.acceleration(s), before = s;
      for (let i = 0; i < framesPerLeg; i++) s = fc.advance(s, FRAME, { scene: SCENE });
      work += dot(a, sub(s.r, before.r));   // force times distance, per kilogram
    }
    assert.equal(s.warp, warp, 'the warp stays');
    close(s.t, 600, 1e-9, 'warp ' + warp);
    // the gain of kinetic energy is the work of the thrust
    close(kinetic(s) - kinetic(start), work, 1e-9, 'warp ' + warp);
    results[warp] = s;
  }
  // and the flight is the same at both warps
  closeVector(results[1000].r, results[1].r, 1e-9);
  closeVector(results[1000].v, results[1].v, 1e-9);
  // coasting keeps the energy exactly
  let coast = fc.createState({ r: [0, 5e9, 0], v: [30, 10, -5], warp: 1000 });
  coast = fly(coast, 600, { scene: SCENE });
  close(coast.t, 600 * FRAME * 1000);
  assert.equal(kinetic(coast), kinetic(start));
});

test('a picture counts as 1/60 s at most while turning or thrusting', () => {
  const coasting = fc.createState({ v: [1, 0, 0], warp: 10 });
  close(fc.advance(coasting, 0.5).t, 5);
  close(fc.advance(coasting, 0.5, { turning: true }).t, 10 / 60);
  close(fc.advance(thrustingShip({ throttle: 1, warp: 10 }), 0.5).t, 10 / 60);
  assert.equal(fc.advance(coasting, 0).t, 0);
});

test('warp drops to 1 inside the bounding radius', () => {
  const D = SCENE.boundingRadius;
  assert.equal(fc.warpAllowed(fc.createState({ r: [0.9 * D, 0, 0] }), SCENE, 3), false);
  assert.equal(fc.warpAllowed(fc.createState({ r: [0.9 * D, 0, 0] }), SCENE, 1), true);
  assert.equal(fc.warpAllowed(fc.createState({ r: [1.1 * D, 0, 0] }), SCENE, 1000), true);
  // a slow coasting ship reaches the bounding radius within one picture: it is exactly there when the warp drops
  const speed = 1, warp = 100;
  let s = fc.createState({ r: [D + 1, 0, 1], v: [-speed, 0, 0], warp });
  const closest = fc.closestApproach(s.r, s.v).time;
  assert.ok(closest > 10 * warp, 'the drop is not that of the closest approach');
  s = fc.advance(s, FRAME, { scene: SCENE });
  assert.equal(s.warp, 1);
  const untilSphere = (D + 1) - Math.sqrt(D * D - 1);
  close(s.t, untilSphere + (FRAME - untilSphere / warp), 1e-9);
  assert.ok(norm(s.r) < D && norm(s.r) > D - 0.1);
  // inside, a higher warp is taken back at once
  assert.equal(fc.advance(Object.assign({}, s, { warp: 30 }), FRAME, { scene: SCENE }).warp, 1);
  // without a scene the warp is left alone
  assert.equal(fc.advance(Object.assign({}, s, { warp: 30 }), FRAME).warp, 30);
});

test('warp drops to 1 ten real seconds before the closest approach', () => {
  const D = SCENE.boundingRadius;
  // 100 D out, flying past at 2 D: the closest approach is 5003 s away
  const start = fc.createState({ r: [-100 * D, 2 * D, 0], v: [100 * D / 5003, 0, 0], warp: 100 });
  assert.equal(fc.warpAllowed(start, SCENE, 100), true);
  assert.equal(fc.warpAllowed(start, SCENE, 1000), false);
  let s = start, frames = 0;
  while (s.warp > 1 && frames < 1e5) { s = fc.advance(s, FRAME, { scene: SCENE }); frames++; }
  // the drop came exactly 10 real seconds, 1000 simulated seconds, before the closest approach
  const dropTime = 5003 - 10 * 100;
  assert.equal(frames, Math.ceil(dropTime / (FRAME * 100) - 1e-9));
  const sinceDrop = frames * FRAME - dropTime / 100;   // real seconds flown at warp 1 in the last picture
  close(s.t, dropTime + sinceDrop, 1e-9);
  // the same with thrust, which is checked every 0.1 s of simulated time
  let t = Object.assign(thrustingShip({ r: start.r, v: start.v, throttle: 1e-6, warp: 100 }), { q: fc.lookAt([0, 0, 0], [0, 0, 1]) });
  frames = 0;
  while (t.warp > 1 && frames < 1e5) { t = fc.advance(t, FRAME, { scene: SCENE }); frames++; }
  assert.equal(t.warp, 1);
  assert.ok(Math.abs(t.t - dropTime) < 0.2, 'dropped at ' + t.t);
  // flying away, the warp is free again
  assert.equal(fc.warpAllowed(fc.createState({ r: [1.5 * D, 0, 0], v: [50, 0, 0] }), SCENE, 1000), true);
});
