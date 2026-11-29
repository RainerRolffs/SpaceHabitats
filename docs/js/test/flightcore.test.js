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

test('the default throttle stops the sunward approach in 20 s', () => {
  let s = fc.initialState(fc.namedStarts(SCENE).find(x => x.id === 'sunward'), SCENE);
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
  assert.deepEqual(starts.map(s => s.id), ['oblique', 'flyby', 'sunward', 'shadow', 'plane', 'hub', 'rim', 'floor', 'far']);
  const state = id => fc.initialState(starts.find(s => s.id === id), SCENE);
  for (const [id, position] of [['sunward', [0, 0, 6 * D]], ['shadow', [0, 0, -6 * D]], ['plane', [6 * D, 0, 0]]]) {
    const s = state(id);
    closeVector(s.r, position, 1e-12, id);
    closeVector(fc.step(s, 60).r, [0, 0, 0], 1e-9, id + ' arrives after 60 s');
  }
  // the default: 3 bounding radii out, 38 degrees above the rotation plane, at the centre after 60 s
  const oblique = state('oblique');
  close(norm(oblique.r), 3 * D);
  close(Math.asin(oblique.r[2] / norm(oblique.r)), 38 * Math.PI / 180);
  closeVector(fc.step(oblique, 60).r, [0, 0, 0], 1e-9, 'oblique arrives after 60 s');
  // the fly-by misses: closest after 60 s, 1.3 bounding radii from the centre, outside everything
  const flyby = fc.readouts(state('flyby'), SCENE).closestApproach;
  close(flyby.time, 60);
  close(flyby.distance, 1.3 * D);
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
  // riding along needs the assist that holds the place. The other starts have none.
  assert.deepEqual(starts.filter(s => s.assist).map(s => s.id + ':' + s.assist), ['rim:hold', 'floor:hold']);
  // inside, the ship is a little inside the rim, looks along the rotation and has the axis overhead
  const floor = state('floor');
  close(fc.insideDepth(SCENE), 24);   // three tenths of the hull's half height, which is less than a twentieth of the radius
  assert.equal(fc.insideDepth({ rotationalRadius: 100, hullHalfHeight: 400 }), 5);
  close(floor.r[0], R - 24);
  assert.ok(floor.r[1] === 0 && floor.r[2] === 0);
  // from there the overlay lets it down to a floor: the same angle and height, riding along at another radius
  const down = fc.atRadius(fc.step(floor, 3), R - 1.7, omega);
  close(Math.hypot(down.r[0], down.r[1]), R - 1.7);
  close(Math.atan2(down.r[1], down.r[0]), Math.atan2(fc.step(floor, 3).r[1], fc.step(floor, 3).r[0]));
  closeVector(down.v, fc.surfaceVelocity(down.r, true, omega), 1e-12);
  closeVector(floor.v, [0, floor.r[0] * omega, 0], 1e-12);
  closeVector(fc.rotate(floor.q, [0, 0, -1]), [0, 1, 0], 1e-12);
  closeVector(fc.rotate(floor.q, [0, 1, 0]), [-1, 0, 0], 1e-12);
  // every other start looks at the centre. All have the default throttle and no thruster firing.
  for (const start of starts) {
    const s = fc.initialState(start, SCENE);
    if (start.look === 'centre') closeVector(fc.rotate(s.q, [0, 0, -1]), scale(s.r, -1 / norm(s.r)), 1e-12, start.id);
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
  // the rotating frame is given in cylindrical coordinates: radius, angle in degrees, height, and the
  // velocity against the hull as radial, tangential and axial part
  const rotating = fc.initialState({ frame: 'rotating', position: [100, 90, 300], velocity: [1, 2, 3] }, SCENE);
  closeVector(rotating.r, [0, 100, 300], 1e-12);
  closeVector(rotating.v, [-(2 + omega * 100), 1, 3], 1e-12);
  // a start written in the other frame is the same start
  for (const start of fc.namedStarts(SCENE)) {
    const motion = fc.startMotion(start, SCENE);
    for (const frame of ['inertial', 'rotating']) {
      const written = fc.describeMotion(motion, frame, SCENE);
      const again = fc.startMotion(Object.assign({ frame }, written), SCENE);
      closeVector(again.r, motion.r, 1e-12, start.id + ' ' + frame);
      closeVector(again.v, motion.v, 1e-12, start.id + ' ' + frame);
    }
  }
  const rim = fc.describeMotion(fc.startMotion(fc.namedStarts(SCENE).find(x => x.id === 'rim'), SCENE), 'rotating', SCENE);
  closeVector(rim.position, [1.2 * SCENE.rotationalRadius, 0, 0], 1e-12);
  closeVector(rim.velocity, [0, 0, 0], 1e-9);
});

test('cylindrical coordinates', () => {
  const c = fc.toCylindrical({ r: [-3, 3, 7], v: [1, 1, 2] });
  close(c.position[0], Math.sqrt(18));
  close(c.position[1], 135);
  close(c.position[2], 7);
  closeVector(c.velocity, [0, -Math.SQRT2, 2], 1e-12);   // moving against the angle, not outward
  const back = fc.fromCylindrical(c.position, c.velocity);
  closeVector(back.r, [-3, 3, 7], 1e-12);
  closeVector(back.v, [1, 1, 2], 1e-12);
  assert.deepEqual(fc.toCylindrical({ r: [0, 0, 5], v: [2, 3, 4] }), { position: [0, 0, 5], velocity: [2, 3, 4] });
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

// ---- assists ----

test('the brake assist stops the ship against the centre', () => {
  const start = fc.initialState(fc.namedStarts(SCENE).find(x => x.id === 'sunward'), SCENE);
  const speed = norm(start.v), a = start.throttle;
  let s = start, frames = 0;
  while (norm(s.v) > 0 && frames < 1e5) { s = fc.advance(s, FRAME, { scene: SCENE, assist: 'stop' }); frames++; }
  // it brakes with the throttle and then stands exactly still, where the closed form says
  close(frames * FRAME, speed / a, 1e-3);
  assert.deepEqual(s.v, [0, 0, 0]);
  close(s.r[2], start.r[2] - speed * speed / (2 * a), 1e-9);
  assert.deepEqual(fc.advance(s, FRAME, { scene: SCENE, assist: 'stop' }).r, s.r);
  close(fc.thrustAcceleration(start, 'stop', SCENE.rotationRate), a);
  assert.equal(fc.thrustAcceleration(s, 'stop', SCENE.rotationRate), 0);
  // a thruster fired by hand has the word
  const manual = Object.assign({}, s, { thrust: [0, 0, -1] });
  closeVector(fc.advance(manual, FRAME, { scene: SCENE, assist: 'stop' }).v, scale(fc.rotate(s.q, [0, 0, -1]), a * FRAME), 1e-12);
});

test('riding the rim holds its place with the hold assist, and flies off without', () => {
  const omega = SCENE.rotationRate, R = SCENE.rotationalRadius;
  const rim = fc.namedStarts(SCENE).find(x => x.id === 'rim');
  const start = fc.initialState(rim, SCENE);
  const place = s => fc.toCylindrical(fc.toRotating(s, omega, s.t));
  // ten minutes at sixty pictures per second
  let s = start;
  for (let i = 0; i < 36000; i++) s = fc.advance(s, FRAME, { scene: SCENE, assist: 'hold' });
  close(s.t, 600, 1e-9);
  const held = place(s);
  close(held.position[0], 1.2 * R, 1e-10, 'radius');
  assert.ok(Math.abs(held.position[1]) < 1e-7 || Math.abs(Math.abs(held.position[1]) - 360) < 1e-7, 'angle ' + held.position[1]);
  close(held.position[2], 0, 1e-9);
  close(norm(held.velocity), 0, 1e-9);
  // the ship has turned with the hull: it still looks at the centre
  closeVector(fc.rotate(s.q, [0, 0, -1]), scale(s.r, -1 / norm(s.r)), 1e-9);
  // what this costs: the centripetal acceleration, 1.2 times the gravity at the rim
  close(fc.thrustAcceleration(s, 'hold', omega), 1.2 * 9.81, 1e-9);
  const out = fc.readouts(s, SCENE, { assist: 'hold' });
  close(out.acceleration, 1.2 * 9.81, 1e-9);
  assert.equal(out.closestApproach, null);
  close(out.speedRotating, 0, 1e-9);
  // without the assist the ship leaves along the tangent
  let free = start;
  for (let i = 0; i < 600; i++) free = fc.advance(free, FRAME, { scene: SCENE });
  close(Math.hypot(free.r[0], free.r[1]), Math.hypot(1.2 * R, 1.2 * R * omega * 10), 1e-9);
  // the same at time warp, far out, where a step is many turns of the hull
  let far = fc.initialState({ frame: 'rotating', position: [50 * SCENE.boundingRadius, 30, 500], velocity: [0, 0, 0] }, SCENE);
  far = Object.assign({}, far, { warp: 1000 });
  for (let i = 0; i < 600; i++) far = fc.advance(far, FRAME, { scene: SCENE, assist: 'hold' });
  close(far.t, 10000, 1e-9);
  const farPlace = place(far);
  close(farPlace.position[0], 50 * SCENE.boundingRadius, 1e-9);
  close(farPlace.position[1], 30, 1e-6);
  close(farPlace.position[2], 500, 1e-9);
  assert.equal(far.warp, 1000, 'a ship that holds its place does not coast to a closest approach, so the warp stays');
  // inside the bounding radius the warp still drops
  const near = Object.assign(fc.initialState(rim, SCENE), { warp: 30 });
  assert.equal(fc.advance(near, FRAME, { scene: SCENE, assist: 'hold' }).warp, 1);
});

test('the hold assist spins the ship up where it is', () => {
  const omega = SCENE.rotationRate;
  // at rest in the frame that does not rotate, 400 m from the axis: 56 m/s against the hull
  const start = fc.createState({ r: [400, 0, 30], q: fc.lookAt([400, 0, 30], [0, 0, 30]), throttle: 4 });
  const against = omega * 400;
  let s = start, frames = 0, most = 0;
  while (fc.readouts(s, SCENE).speedRotating > 1e-9 && frames < 1e5) {
    most = Math.max(most, fc.thrustAcceleration(s, 'hold', omega));
    s = fc.advance(s, FRAME, { scene: SCENE, assist: 'hold' });
    frames++;
    close(Math.hypot(s.r[0], s.r[1]), 400, 1e-12, 'the distance from the axis stays');
  }
  close(frames * FRAME, against / 4, 2e-3);
  close(s.r[2], 30, 1e-12);
  // the thrust is the throttle around the axis and, growing with the speed, the centripetal part towards it
  close(fc.thrustAcceleration(start, 'hold', omega), 4, 1e-9);
  assert.ok(most <= Math.hypot(4, omega * omega * 400) * (1 + 1e-9) && most > omega * omega * 400);
  close(fc.thrustAcceleration(s, 'hold', omega), omega * omega * 400, 1e-9);
  // the ship turned with its way around the axis: it still looks at it
  closeVector(fc.rotate(s.q, [0, 0, -1]), [-s.r[0] / 400, -s.r[1] / 400, 0], 1e-9);
  // then it stays where it is against the hull
  const place = x => fc.toCylindrical(fc.toRotating(x, omega, x.t));
  const there = place(s);
  let later = s;
  for (let i = 0; i < 6000; i++) later = fc.advance(later, FRAME, { scene: SCENE, assist: 'hold' });
  closeVector(place(later).position.map((x, i) => (i === 1 ? ((x - there.position[1] + 540) % 360) - 180 : x - there.position[i])), [0, 0, 0], 1e-7);
  // a ship that also moves outward and upward is stopped in these directions too
  let moving = fc.createState({ r: [0, -300, 0], v: [20, -6, 9], throttle: 4 });
  for (let i = 0; i < 3000; i++) moving = fc.advance(moving, FRAME, { scene: SCENE, assist: 'hold' });
  close(fc.readouts(moving, SCENE).speedRotating, 0, 1e-9);
  // on the axis there is nothing to go around: the ship is stopped
  let axis = fc.createState({ r: [0, 0, 50], v: [0, 0, -7], throttle: 4 });
  for (let i = 0; i < 300; i++) axis = fc.advance(axis, FRAME, { scene: SCENE, assist: 'hold' });
  assert.deepEqual(axis.v, [0, 0, 0]);
  close(axis.r[2], 50 - 49 / 8, 1e-9);
});

test('with the hold assist the ship flies in the hull frame as if the habitat stood still', () => {
  const omega = SCENE.rotationRate, R = SCENE.rotationalRadius;
  const rim = fc.namedStarts(SCENE).find(x => x.id === 'rim');
  let s = fc.initialState(rim, SCENE);
  const a = s.throttle;
  // the ship looks at the centre: two seconds of thrust backward, away from the hull, then hands off
  s = Object.assign({}, s, { thrust: fc.thrustDirection({ back: true }) });
  for (let i = 0; i < 120; i++) s = fc.advance(s, FRAME, { scene: SCENE, assist: 'hold' });
  s = Object.assign({}, s, { thrust: [0, 0, 0] });
  for (let i = 0; i < 600; i++) s = fc.advance(s, FRAME, { scene: SCENE, assist: 'hold' });
  const place = fc.toCylindrical(fc.toRotating(s, omega, s.t));
  // it moved straight out, by the way of the burn and the same again for braking, and stopped: no sideways drift
  close(place.position[0], 1.2 * R + a * 4, 1e-6);
  assert.ok(Math.abs(place.position[1]) < 1e-7 || Math.abs(Math.abs(place.position[1]) - 360) < 1e-7, 'angle ' + place.position[1]);
  close(norm(place.velocity), 0, 1e-9);
  // with the rotation switched off, holding is standing still
  let still = fc.createState({ r: [100, 0, 0], v: [0, 3, 0], throttle: 1 });
  for (let i = 0; i < 600; i++) still = fc.advance(still, FRAME, { scene: SCENE, assist: 'hold', rotationRate: 0 });
  assert.deepEqual(still.v, [0, 0, 0]);
  close(still.r[1], 4.5, 1e-9);
});

// ---- contact ----

test('a ship within the margin of a surface holds on to it', () => {
  const omega = SCENE.rotationRate, R = SCENE.rotationalRadius;
  const margin = fc.contactMargin(SCENE);
  assert.equal(margin, 0.5);
  assert.equal(fc.contactMargin({ rotationalRadius: 20 }), 0.2);
  assert.equal(fc.contactMargin({ rotationalRadius: 1e6 }), 1);
  assert.ok(fc.contactMargin({ rotationalRadius: 1e6 }) < fc.EYE_HEIGHT);
  const r = [R + 0.3, 0, 0];
  const hull = { distance: 0.3, point: [R, 0, 0], corotating: true };
  const riding = fc.createState({ r, v: fc.surfaceVelocity(r, true, omega), q: fc.lookAt(r, [0, 0, 0]), throttle: 5 });
  assert.equal(fc.touching(riding, hull, omega, margin), true);
  assert.equal(fc.touching(riding, Object.assign({}, hull, { distance: 0.6 }), omega, margin), false, 'too far');
  assert.equal(fc.touching(riding, null, omega, margin), false, 'no surface known');
  // at rest against the stars it slides over the turning hull, which catches it
  assert.equal(fc.touching(Object.assign({}, riding, { v: [0, 0, 0] }), hull, omega, margin), true);
  // moving away it is free, coming nearer it is caught
  assert.equal(fc.touching(Object.assign({}, riding, { v: add(riding.v, [0.1, 0, 0]) }), hull, omega, margin), false);
  assert.equal(fc.touching(Object.assign({}, riding, { v: add(riding.v, [-0.1, 0, 0]) }), hull, omega, margin), true);
  // thrusting away lets go, thrusting towards it or along it does not
  const thrust = keys => Object.assign({}, riding, { thrust: fc.thrustDirection(keys) });
  assert.equal(fc.touching(thrust({ back: true }), hull, omega, margin), false);
  assert.equal(fc.touching(thrust({ forward: true }), hull, omega, margin), true);
  assert.equal(fc.touching(thrust({ left: true }), hull, omega, margin), true);
  // a surface that does not rotate holds a ship that is at rest
  const mirror = { distance: 0.3, point: [R, 0, 0], corotating: false };
  assert.equal(fc.touching(Object.assign({}, riding, { v: [0, 0, 0] }), mirror, omega, margin), true);
});

test('a ship in contact is carried along', () => {
  const omega = SCENE.rotationRate, R = SCENE.rotationalRadius;
  const r = [R + 0.3, 0, 12];
  let s = fc.createState({ r, v: [3, -2, 1], q: fc.lookAt(r, [0, 0, 12]) });
  for (let i = 0; i < 6000; i++) s = fc.carry(s, FRAME, omega);
  const place = fc.toCylindrical(fc.toRotating(s, omega, s.t));
  close(place.position[0], R + 0.3, 1e-10);
  close(place.position[2], 12, 1e-12);
  close(norm(place.velocity), 0, 1e-9);
  closeVector(s.v, fc.surfaceVelocity(s.r, true, omega), 1e-12);
  // on a surface that does not rotate it rests
  const rest = fc.carry(fc.createState({ r, v: [3, -2, 1] }), 5, 0);
  assert.deepEqual(rest.r, r);
  assert.deepEqual(rest.v, [0, 0, 0]);
  assert.equal(rest.t, 5);
});

test('a ship that flies into a surface stops just before it', () => {
  const omega = SCENE.rotationRate, margin = 0.5;
  const before = fc.createState({ r: [300, 0, 0], v: [-80, 0, 0] });
  const after = fc.step(before, 0.1);   // eight metres further, behind the hull at x = 296
  const landed = fc.land(after, before.r, { point: [296, 0, 0], corotating: true }, omega, margin);
  closeVector(landed.r, [296.25, 0, 0], 1e-12);
  closeVector(landed.v, [0, omega * 296.25, 0], 1e-12);
  assert.equal(landed.t, after.t);
  // then it holds on
  assert.equal(fc.touching(landed, { distance: 0.25, point: [296, 0, 0], corotating: true }, omega, margin), true);
  // a hit nearer than half a margin leaves the ship where it was
  assert.deepEqual(fc.land(after, [296.1, 0, 0], { point: [296, 0, 0], corotating: false }, omega, margin).r, [296.1, 0, 0]);
});

// ---- more readouts ----

test('position in cylindrical coordinates and spin gravity', () => {
  const omega = SCENE.rotationRate, R = SCENE.rotationalRadius;
  const s = fc.createState({ r: [0, R / 2, -40], t: 10 });
  const out = fc.readouts(s, SCENE);
  close(out.position.radius, R / 2);
  close(out.position.height, -40);
  close(out.position.angleInertial, 90);
  // the hull has turned by omega times the time, unless the caller says how far it turned
  const turned = omega * 10 * 180 / Math.PI;
  close(out.position.angle, ((90 - turned + 540) % 360) - 180, 1e-9);
  close(fc.readouts(s, SCENE, { hullAngle: Math.PI / 2 }).position.angle, 0, 1e-9);
  close(fc.readouts(s, SCENE, { hullAngle: -Math.PI }).position.angle, -90, 1e-9);
  // half the radius, half the gravity
  close(out.spinGravity, 9.81 / 2);
  close(out.spinGravityG, 9.81 / 2 / fc.STANDARD_GRAVITY);
  assert.equal(fc.readouts(fc.createState({ r: [0, 0, 5] }), SCENE).position.angle, 0);
  // the surface and the contact are passed on, and a ship in contact needs no thrust
  const touching = fc.readouts(s, SCENE, { surface: { distance: 0.2, group: 'hull' }, contact: true, assist: 'hold' });
  assert.equal(touching.contact, true);
  assert.equal(touching.surface.distance, 0.2);
  assert.equal(touching.acceleration, 0);
  assert.equal(out.surface, null);
});

// ---- the panels: frames at any hull angle ----

test('the state is written in either frame and read back', () => {
  const omega = SCENE.rotationRate;
  const s = fc.createState({ r: [120, -340, 25], v: [3, 40, -2] });
  for (const hullAngle of [0, 1.3, -2.9]) {
    const cyl = fc.describeState(s, 'rotating', omega, hullAngle);
    assert.ok(cyl.position[1] >= -180 && cyl.position[1] <= 180);
    const back = fc.motionFromFrame('rotating', cyl.position, cyl.velocity, omega, hullAngle);
    closeVector(back.r, s.r, 1e-12);
    closeVector(back.v, s.v, 1e-12);
  }
  // a ship that rides along: zero against the hull, its angle counted from the turned hull
  const riding = fc.createState({ r: [0, 600, 0], v: [-omega * 600, 0, 0] });
  const out = fc.describeState(riding, 'rotating', omega, Math.PI / 2);
  closeVector(out.position, [600, 0, 0], 1e-12);
  closeVector(out.velocity, [0, 0, 0], 1e-12);
  // at hull angle zero it is the writing of the starts
  const start = fc.describeMotion(s, 'rotating', SCENE);
  closeVector(fc.describeState(s, 'rotating', omega, 0).velocity, start.velocity, 1e-12);
  assert.deepEqual(fc.describeState(s, 'inertial', omega, 1).position, s.r);
  // directions: radial, tangential, axial at the place of the ship
  closeVector(fc.directionIn([0, 1, 0], [0, 5, 0], 'rotating'), [1, 0, 0], 1e-12);
  closeVector(fc.directionIn([-1, 0, 0], [0, 5, 0], 'rotating'), [0, 1, 0], 1e-12);
  close(fc.angleBetween([1, 0, 0], [0, 0, -1]), 90, 1e-12);
  close(fc.angleBetween([1, 0, 0], [-1, 1e-9, 0]), 180, 1e-6);
});

// ---- cable ----

test('the cable holds the ship within its length of the axis', () => {
  const cable = { length: 300 };
  // coasting outward from 200 m: caught at 300 m, the outward speed is gone, the speed around stays
  let s = fc.createState({ r: [200, 0, 10], v: [5, 2, 1] });
  for (let i = 0; i < 6000; i++) s = fc.advance(s, FRAME, { scene: SCENE, cable });
  close(Math.hypot(s.r[0], s.r[1]), 300, 1e-12);
  // the catch keeps the angular momentum about the axis (to the step in which it happens), then the taut cable does no work
  const around = 200 * 2 / 300;
  close(Math.hypot(s.v[0], s.v[1]), around, 1e-3);
  close(s.v[2], 1, 1e-12);
  close(s.cableTension, (s.v[0] ** 2 + s.v[1] ** 2) / 300, 1e-9);
  const caught = norm(s.v);
  for (let i = 0; i < 6000; i++) s = fc.advance(s, FRAME, { scene: SCENE, cable });
  close(norm(s.v), caught, 1e-12);
  close(s.r[2], 10 + 200, 1e-9, 'along the axis the ring slides');
  // a slack cable does nothing
  const free = fc.createState({ r: [100, 0, 0], v: [0, 3, 0] });
  closeVector(fc.advance(free, FRAME, { scene: SCENE, cable }).r, fc.advance(free, FRAME, { scene: SCENE }).r, 1e-12);
  assert.equal(fc.advance(free, FRAME, { scene: SCENE, cable }).cableTension, 0);
  // on a circle at its length: one turn takes 2 pi L / v, with the tension v2/L
  let circle = fc.createState({ r: [300, 0, 0], v: [0, 6, 0] });
  const turn = 2 * Math.PI * 300 / 6;
  const frames = Math.round(turn / FRAME);
  for (let i = 0; i < frames; i++) circle = fc.advance(circle, FRAME, { scene: SCENE, cable });
  closeVector(circle.r, fc.createState({ r: [300 * Math.cos(6 * frames * FRAME / 300), 300 * Math.sin(6 * frames * FRAME / 300), 0] }).r, 1e-9);
  close(circle.cableTension, 36 / 300, 1e-9);
  // thrust outward pulls on the cable, thrust inward lets it go slack
  const pulling = fc.createState({ r: [300, 0, 0], q: fc.lookAt([300, 0, 0], [400, 0, 0]), thrust: [0, 0, -1], throttle: 2 });
  const pulled = fc.advance(pulling, FRAME, { scene: SCENE, cable });
  close(pulled.cableTension, 2, 1e-9);
  closeVector(pulled.r, [300, 0, 0], 1e-12);
  const inward = Object.assign({}, pulling, { q: fc.lookAt([300, 0, 0], [0, 0, 0]) });
  assert.ok(Math.hypot(...fc.advance(inward, FRAME, { scene: SCENE, cable }).r) < 300);
  const out = fc.readouts(pulled, SCENE, { cable });
  assert.equal(out.cable.taut, true);
  close(out.cable.tension, 2, 1e-9);
  assert.equal(fc.readouts(pulled, SCENE).cable, null);
});

// ---- docking ----

test('the dock assist flies over the hull to the docking point on the axis', () => {
  const plan = fc.dockPlan(SCENE, { top: 80, bottom: -80 }, 0.5);
  close(plan.top, 80.25);
  close(plan.bottom, -80.25);
  close(plan.level, 80.25 + 0.1 * 500);
  // beside the rim, in the rotation plane: first up, then over to the axis, then down
  assert.equal(fc.dockWaypoint([600, 0, 0], plan).phase, 'rise');
  assert.equal(fc.dockWaypoint([600, 0, 200], plan).phase, 'over');
  assert.equal(fc.dockWaypoint([0, 0, 200], plan).phase, 'down');
  closeVector(fc.dockWaypoint([0, 0, -200], plan).target, [0, 0, -80.25]);
  let s = fc.createState({ r: [600, 0, 0], v: [0, 20, 0], throttle: 4 });
  let lowest = Infinity, frames = 0;
  while (!fc.readouts(s, SCENE, { assist: 'dock', dock: plan }).dock.docked && frames < 60 * 600) {
    s = fc.advance(s, FRAME, { scene: SCENE, assist: 'dock', dock: plan });
    // never inside the hull: where the ship is within the rim radius, it is above the hull
    if (Math.hypot(s.r[0], s.r[1]) < 560) lowest = Math.min(lowest, s.r[2]);
    frames++;
    // the throttle, and within reach of the habitat on top the centripetal and Coriolis part of the hull frame
    const w = SCENE.rotationRate, u = norm(sub(s.v, [-w * s.r[1], w * s.r[0], 0])), rr = Math.hypot(s.r[0], s.r[1]);
    if (rr > 1) assert.ok(fc.thrustAcceleration(s, 'dock', w, FRAME, plan) <= 4 + (w * rr + u) ** 2 / rr + 2 * u * (w + u / rr) + 1e-9);
  }
  assert.ok(frames < 60 * 600, 'docked within ten minutes');
  assert.ok(lowest > 80, 'lowest ' + lowest);
  assert.ok(norm(sub(s.r, [0, 0, 80.25])) <= plan.tolerance);
  // a ship that rides along beside the rim stays with the hull when it switches to docking: it does not fly off
  const w = SCENE.rotationRate;
  let riding = fc.createState({ r: [600, 0, 0], v: [0, w * 600, 0], throttle: 4 });
  let widest = 0, steps = 0;
  while (!fc.readouts(riding, SCENE, { assist: 'dock', dock: plan }).dock.docked && steps < 60 * 600) {
    riding = fc.advance(riding, FRAME, { scene: SCENE, assist: 'dock', dock: plan });
    widest = Math.max(widest, Math.hypot(riding.r[0], riding.r[1]));
    steps++;
  }
  assert.ok(widest < 600 + 1e-6, 'widest ' + widest);
  assert.ok(steps < 60 * 600, 'docked within ten minutes');
  // docked: at rest against the hub, which turns
  closeVector(riding.r, [0, 0, 80.25], plan.tolerance);
  // a habitat without hull on the axis: the docking point is the centre
  // a radiator holds the axis from the hull to its end: the ship docks there, and goes over above it
  const withRadiator = Object.assign({}, SCENE, { emissionRadius: 300, emissionLength: 700 });
  const atEnd = fc.dockPlan(withRadiator, { top: 80, bottom: -80 }, 0.5);
  close(atEnd.top, 780.25);
  close(atEnd.bottom, -780.25);
  assert.ok(atEnd.level > 780);
  assert.equal(fc.dockWaypoint([600, 0, 500], atEnd).phase, 'rise');
  const ring = fc.dockPlan(SCENE, {}, 0.5);
  closeVector(fc.dockWaypoint([0, 0, 900], ring).target, [0, 0, 0]);
  let t = fc.createState({ r: [0, 0, 900], throttle: 4 });
  for (let i = 0; i < 60 * 300; i++) t = fc.advance(t, FRAME, { scene: SCENE, assist: 'dock', dock: ring });
  assert.ok(norm(t.r) < ring.tolerance && norm(t.v) < 0.01, 'at the centre: ' + t.r);
  // the pilot's own thrust comes first
  const manual = fc.createState({ r: [0, 0, 900], q: fc.lookAt([0, 0, 900], [0, 0, 0]), thrust: [1, 0, 0], throttle: 4 });
  closeVector(fc.advance(manual, FRAME, { scene: SCENE, assist: 'dock', dock: ring }).r, fc.advance(manual, FRAME, { scene: SCENE }).r, 1e-12);
});

// ---- frames of the panels, the limit of the assists ----

test('the panels write the state in any of four frames and read it back', () => {
  const omega = SCENE.rotationRate;
  const s = fc.createState({ r: [120, -340, 25], v: [3, 40, -2] });
  for (const coords of ['cartesian', 'cylindrical']) {
    for (const corotating of [false, true]) {
      const out = fc.describeIn(s, coords, corotating, omega, 0.7);
      const back = fc.motionFrom(coords, corotating, out.position, out.velocity, omega, 0.7);
      closeVector(back.r, s.r, 1e-12);
      closeVector(back.v, s.v, 1e-12);
    }
  }
  // a ship that rides along stands still in the co-rotating frame, in both coordinates
  const riding = fc.createState({ r: [0, 600, 0], v: [-omega * 600, 0, 0] });
  closeVector(fc.describeIn(riding, 'cartesian', true, omega, Math.PI / 2).position, [600, 0, 0], 1e-12);
  closeVector(fc.describeIn(riding, 'cartesian', true, omega, 1).velocity, [0, 0, 0], 1e-12);
  // in the inertial frame the cylinder gives the speed around the axis
  closeVector(fc.describeIn(riding, 'cylindrical', false, omega, 1).velocity, [0, omega * 600, 0], 1e-12);
  // vectors: only the axes turn
  closeVector(fc.vectorIn([0, 1, 0], [0, 5, 0], 'cylindrical', true, 2), [1, 0, 0], 1e-12);
  closeVector(fc.vectorIn([0, 1, 0], [0, 5, 0], 'cartesian', true, Math.PI / 2), [1, 0, 0], 1e-12);
});

test('within the throttle the assists never thrust more than the throttle', () => {
  const w = SCENE.rotationRate;
  // beside the rim the hull frame needs w2 r = 11.8 m/s2: with 4 the ship cannot ride along and drifts out
  let s = fc.createState({ r: [600, 0, 0], v: [0, w * 600, 0], throttle: 4 });
  for (let i = 0; i < 600; i++) {
    assert.ok(fc.thrustAcceleration(s, 'hold', w, FRAME, null, 'throttle') <= 4 * (1 + 1e-9));
    s = fc.advance(s, FRAME, { scene: SCENE, assist: 'hold', limit: 'throttle' });
  }
  assert.ok(Math.hypot(s.r[0], s.r[1]) > 601, 'drifts out');
  // with enough throttle it rides along as without the limit
  const strong = fc.createState({ r: [600, 0, 0], v: [0, w * 600, 0], throttle: 20 });
  let a = strong, b = strong;
  for (let i = 0; i < 600; i++) {
    a = fc.advance(a, FRAME, { scene: SCENE, assist: 'hold', limit: 'throttle' });
    b = fc.advance(b, FRAME, { scene: SCENE, assist: 'hold' });
  }
  closeVector(a.r, b.r, 1e-9);
  // the readouts tell the free part: without the limit the thrust is 11.8 m/s2 for a throttle of 4
  const out = fc.readouts(fc.createState({ r: [600, 0, 0], v: [0, w * 600, 0], throttle: 4 }), SCENE, { assist: 'hold' });
  close(out.acceleration, w * w * 600, 1e-9);
  close(out.beyondThrottle, w * w * 600 - 4, 1e-6);
  closeVector(out.thrustVector, [-w * w * 600, 0, 0], 1e-9);
  closeVector(out.felt, out.thrustVector, 0);
  // docking within the throttle: in the inertial frame, never above the throttle, and it arrives
  const plan = fc.dockPlan(SCENE, { top: 80, bottom: -80 }, 0.5);
  let d = fc.createState({ r: [600, 0, 0], v: [0, w * 600, 0], throttle: 4 });
  let steps = 0;
  while (!fc.readouts(d, SCENE, { assist: 'dock', dock: plan, limit: 'throttle' }).dock.docked && steps < 60 * 900) {
    assert.ok(fc.thrustAcceleration(d, 'dock', w, FRAME, plan, 'throttle') <= 4 * (1 + 1e-9));
    d = fc.advance(d, FRAME, { scene: SCENE, assist: 'dock', dock: plan, limit: 'throttle' });
    steps++;
  }
  assert.ok(steps < 60 * 900, 'docked within 15 minutes');
  assert.ok(norm(sub(d.r, [0, 0, 80.25])) <= plan.tolerance);
});

test('a set thrust stays in the axes of the panels, the keys override it', () => {
  const close = (a, b, tol = 1e-9) => a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) <= tol, a + ' vs ' + b));
  const w = 0.1;
  // cylindrical: radial and tangential at the place of the ship
  let s = fc.createState({ r: [0, 100, 0] });
  s.setThrust = fc.setThrust('cylindrical', false, [2, 1, 0.5], w, 0, 0);
  close(fc.acceleration(s), [-1, 2, 0.5]);
  // Cartesian in the hull frame: turned with the hull since it was set
  s = fc.createState({ r: [100, 0, 0], t: 10 });
  s.setThrust = fc.setThrust('cartesian', true, [1, 0, 0], w, 0.3, 10);
  close(fc.acceleration(s), [Math.cos(0.3), Math.sin(0.3), 0]);
  close(fc.acceleration(Object.assign({}, s, { t: 15 })), [Math.cos(0.8), Math.sin(0.8), 0]);
  // what the readouts show, and a flight with it
  const out = fc.readouts(s, { rotationalRadius: 100 }, {});
  assert.equal(out.setThrust, true);
  close(out.thrustVector, fc.acceleration(s));
  const inertial = fc.createState({ r: [0, 0, 0] });
  inertial.setThrust = fc.setThrust('cartesian', false, [0, 0, 2], w, 0, 0);
  const later = fc.advance(inertial, 1 / 60, {});
  close(later.v, [0, 0, 2 / 60], 1e-12);
  // the thrust keys override it
  const keyed = Object.assign({}, inertial, { thrust: [0, 0, -1], throttle: 3 });
  close(fc.acceleration(keyed), [0, 0, -3]);
});

test('a taut cable holds a ship that rides along, so the thrusters need not', () => {
  const w = SCENE.rotationRate;
  const cable = { length: 600 };
  assert.equal(fc.rideAlongNeeds(fc.createState({ r: [600, 0, 0] }), w), w * w * 600);
  assert.equal(fc.rideAlongNeeds(fc.createState({ r: [600, 0, 0] }), w, cable), 0);
  assert.equal(fc.rideAlongNeeds(fc.createState({ r: [600, 0, 0] }), w, { length: 700 }), w * w * 600);
  // standing still beside the rim, a throttle of 1 brakes it to the hull and the cable keeps it at 600 m
  let s = fc.createState({ r: [600, 0, 0], v: [0, 0, 0], throttle: 1 });
  for (let i = 0; i < 60 * 120; i++) {
    assert.ok(fc.thrustAcceleration(s, 'hold', w, FRAME, null, 'throttle', cable) <= 1 + 1e-9);
    s = fc.advance(s, FRAME, { scene: SCENE, assist: 'hold', limit: 'throttle', cable });
  }
  close(Math.hypot(s.r[0], s.r[1]), 600, 1e-6);
  const out = fc.readouts(s, SCENE, { assist: 'hold', limit: 'throttle', cable });
  assert.ok(out.acceleration < 1e-6, 'riding along, the thrusters rest: ' + out.acceleration);
  close(out.cable.tension, w * w * 600, 1e-3);
  close(Math.hypot(...out.felt), w * w * 600, 1e-3);
});

test('Ride along at a lower radius: within the throttle in to where the throttle holds the ship, then it rides there', () => {
  const omega = SCENE.rotationRate, R = SCENE.rotationalRadius;
  // riding beside the rim needs more than this throttle
  const throttle = 3;
  let s = Object.assign(fc.initialState(fc.namedStarts(SCENE).find(x => x.id === 'rim'), SCENE), { throttle });
  assert.ok(fc.rideAlongNeeds(s, omega) > throttle);
  const radius = fc.rideRadius(throttle, omega);
  close(radius * omega * omega * 1.1, throttle);
  // the way in: up to a height clear of the hull, then in
  const height = 2 * SCENE.hullHalfHeight;
  const tolerance = 0.5;
  const options = target => ({ scene: SCENE, assist: 'hold', limit: 'throttle', dock: target ? { ride: target } : null });
  let frames = 0, maxThrust = 0;
  for (const target of [{ radius: 1.2 * R, height }, { radius, height }]) {
    while (Math.hypot(Math.hypot(s.r[0], s.r[1]) - target.radius, s.r[2] - target.height) > tolerance && frames < 1e5) {
      maxThrust = Math.max(maxThrust, fc.thrustAcceleration(s, 'hold', omega, FRAME, { ride: target }, 'throttle'));
      s = fc.advance(s, FRAME, options(target));
      frames++;
    }
  }
  assert.ok(frames < 1e5, 'arrives');
  assert.ok(maxThrust <= throttle * (1 + 1e-9), 'within the throttle: ' + maxThrust);
  // then the ordinary Ride along spins the ship up and holds it, within the throttle
  s = fly(s, 60 * 120, options(null));
  const place = fc.toCylindrical(fc.toRotating(s, omega, s.t));
  assert.ok(Math.abs(place.position[0] - radius) < 2, 'radius ' + place.position[0]);
  assert.ok(fc.readouts(s, SCENE, { assist: 'hold', limit: 'throttle' }).speedRotating < 0.05, 'stands still against the hull');
  assert.ok(fc.thrustAcceleration(s, 'hold', omega, FRAME, null, 'throttle') <= throttle * (1 + 1e-9));
});
