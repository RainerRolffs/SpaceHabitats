// The physics of the flight mode: a ship near a rotating habitat. Pure functions, no three.js and no page, so
// they run under `node --test "docs/js/test/*.test.js"`. Specification: PLAYGROUND_PLAN.md, section 7.
//
// Units are metres, seconds and radians. Vectors are arrays [x, y, z], quaternions arrays [x, y, z, w] as in
// three.js. No function changes its arguments.
//
// Frames (7.1): the inertial frame I has its origin at the centre of the habitat, z points to the Sun, and it
// does not rotate. The co-rotating frame R turns with the hull about z, by the angle omega * t at time t.
// The ship's body frame is that of a three.js camera: -z is forward, +x right, +y up.
//
//   state (7.2)   {r, v, q, throttle, thrust, t, warp}: position and velocity in I, orientation body to I,
//                 commanded acceleration in m/s2, thrust direction in the body frame (unit vector or zero),
//                 time, simulated seconds per real second
//   scene         the `scene` of webapi.compute: rotationRate, rotationalRadius, boundingRadius, hullHalfHeight
//
//   createState(values)                      a state, missing fields filled in
//   step(state, dt)                          the state dt simulated seconds later, exact for constant thrust
//   advance(state, frameSeconds, options)    one picture later: warp, step cap and automatic warp drop of 7.3 and 7.4
//   acceleration(state)                      the commanded acceleration in I
//   isThrusting(state)
//   thrustDirection(keys)                    body-frame thrust from {forward, back, left, right, up, down}
//   turn(q, yaw, pitch, roll)                the orientation after turning about the ship's own axes
//   lookAt(from, to, upHint)                 the orientation that looks from one point to another
//   rotate(q, vector)                        a body-frame vector in I
//   toRotating({r, v}, omega, t)             position and velocity in R, from those in I
//   toInertial({r, v}, omega, t)             and back
//   readouts(state, scene)                   what the HUD shows (7.6)
//   closestApproach(r, v)                    {distance, time} of the closest approach to the centre if coasting
//   habitatData(scene)                       rotation rate in rpm, rim speed, rotational radius
//   sceneSize(scene)                         the lengths and rates everything below is derived from
//   throttleLevels(scene)                    the nine accelerations of the keys 1 to 9
//   warpAllowed(state, scene, warp)          whether this warp may be used here
//   namedStarts(scene)                       the named initial conditions of 7.5
//   initialState(start, scene)               the state a flight starts with

export const STANDARD_GRAVITY = 9.80665;   // m/s2, one g of the HUD
export const COMFORT_LIMIT_G = 3;          // the HUD marks commanded accelerations above this
export const WARP_LEVELS = [1, 3, 10, 30, 100, 300, 1000];
export const THROTTLE_FACTORS = [0.01, 0.03, 0.1, 0.3, 1, 3, 10, 30, 100];   // keys 1 to 9, relative to the default
export const DEFAULT_THROTTLE_LEVEL = 4;   // index into the throttle levels: key 5
export const ACTIVE_FRAME_CAP = 1 / 60;    // s of real time per picture while turning or thrusting
export const MAX_SUBSTEP = 0.1;            // s of simulated time while thrusting
export const WARP_DROP_SECONDS = 10;       // real seconds before the closest approach at which warp drops to 1
export const APPROACH_DISTANCE = 6;        // bounding radii, where the approaches start
export const APPROACH_SECONDS = 60;        // an approach arrives after this time
export const BRAKING_SECONDS = 20;         // the default throttle stops the approach speed in this time
export const FAR_DISTANCE = 30;            // bounding radii, for the far view
export const FAR_ELEVATION = Math.PI / 6;  // above the rotation plane
export const RIM_DISTANCE = 1.2;           // rotational radii, for riding the rim
export const HUB_MARGIN = 0.1;             // rotational radii above the hull, for parking at the hub

// ---- vectors and quaternions ----

const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const length = a => Math.hypot(a[0], a[1], a[2]);
const normalize = a => { const l = length(a); return l > 0 ? scale(a, 1 / l) : [0, 0, 0]; };
const rotateZ = (a, angle) => {
  const c = Math.cos(angle), s = Math.sin(angle);
  return [c * a[0] - s * a[1], s * a[0] + c * a[1], a[2]];
};
// omega is the rate about z, so omega cross r lies in the rotation plane
const omegaCross = (omega, r) => [-omega * r[1], omega * r[0], 0];

function quatMultiply(a, b) {
  return [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
          a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
          a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
          a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
}
function quatNormalize(q) {
  const l = Math.hypot(q[0], q[1], q[2], q[3]);
  return l > 0 ? [q[0] / l, q[1] / l, q[2] / l, q[3] / l] : [0, 0, 0, 1];
}
function quatAxisAngle(axis, angle) {
  const s = Math.sin(angle / 2);
  return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(angle / 2)];
}

/** A vector of the ship's body frame in the inertial frame, for the orientation q. */
export function rotate(q, a) {
  const u = [q[0], q[1], q[2]];
  const t = scale(cross(u, a), 2);
  return add(add(a, scale(t, q[3])), cross(u, t));
}

/** The orientation after turning about the ship's own axes: yaw to the left, pitch up, roll clockwise as seen
 *  by the pilot. Angles in radians, applied in this order. */
export function turn(q, yaw = 0, pitch = 0, roll = 0) {
  let out = q;
  if (yaw) out = quatMultiply(out, quatAxisAngle([0, 1, 0], yaw));
  if (pitch) out = quatMultiply(out, quatAxisAngle([1, 0, 0], pitch));
  if (roll) out = quatMultiply(out, quatAxisAngle([0, 0, -1], roll));
  return quatNormalize(out);
}

/** The orientation of a ship at `from` that looks at `to`, with `upHint` as far up as possible. The default up
 *  is the rotation axis. If the view runs along it, the y axis is up. */
export function lookAt(from, to, upHint = [0, 0, 1]) {
  let forward = normalize(sub(to, from));
  if (length(forward) === 0) forward = [0, 0, -1];
  let right = cross(forward, upHint);
  if (length(right) < 1e-9) right = cross(forward, [0, 1, 0]);
  if (length(right) < 1e-9) right = cross(forward, [1, 0, 0]);
  right = normalize(right);
  const up = cross(right, forward);
  // the rotation matrix with the columns right, up, -forward, as a quaternion
  const m00 = right[0], m10 = right[1], m20 = right[2];
  const m01 = up[0], m11 = up[1], m21 = up[2];
  const m02 = -forward[0], m12 = -forward[1], m22 = -forward[2];
  const trace = m00 + m11 + m22;
  let q;
  if (trace > 0) {
    const s = 2 * Math.sqrt(trace + 1);
    q = [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, s / 4];
  } else if (m00 > m11 && m00 > m22) {
    const s = 2 * Math.sqrt(1 + m00 - m11 - m22);
    q = [s / 4, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s];
  } else if (m11 > m22) {
    const s = 2 * Math.sqrt(1 + m11 - m00 - m22);
    q = [(m01 + m10) / s, s / 4, (m12 + m21) / s, (m02 - m20) / s];
  } else {
    const s = 2 * Math.sqrt(1 + m22 - m00 - m11);
    q = [(m02 + m20) / s, (m12 + m21) / s, s / 4, (m10 - m01) / s];
  }
  return quatNormalize(q);
}

// ---- state and integration (7.2, 7.3) ----

export function createState(values = {}) {
  return {
    r: (values.r || [0, 0, 0]).slice(),
    v: (values.v || [0, 0, 0]).slice(),
    q: quatNormalize(values.q || [0, 0, 0, 1]),
    throttle: values.throttle || 0,
    thrust: normalize(values.thrust || [0, 0, 0]),
    t: values.t || 0,
    warp: values.warp || 1,
  };
}

/** The thrust direction in the body frame for the thrust keys that are held: a unit vector, or zero if none
 *  is held or they cancel. */
export function thrustDirection(keys = {}) {
  return normalize([(keys.right ? 1 : 0) - (keys.left ? 1 : 0),
                    (keys.up ? 1 : 0) - (keys.down ? 1 : 0),
                    (keys.back ? 1 : 0) - (keys.forward ? 1 : 0)]);
}

export function isThrusting(state) {
  return state.throttle > 0 && length(state.thrust) > 0;
}

/** The commanded acceleration in the inertial frame, in m/s2. */
export function acceleration(state) {
  return isThrusting(state) ? scale(rotate(state.q, normalize(state.thrust)), state.throttle) : [0, 0, 0];
}

/** The state dt simulated seconds later. The thrust keeps its direction in the inertial frame during the step,
 *  so position and velocity are exact, however long the step is. */
export function step(state, dt) {
  const a = acceleration(state);
  return Object.assign({}, state, {
    r: add(state.r, add(scale(state.v, dt), scale(a, 0.5 * dt * dt))),
    v: add(state.v, scale(a, dt)),
    t: state.t + dt,
  });
}

/** The state one picture later, `frameSeconds` of real time after the last one.
 *  options.turning   the pilot is turning the ship
 *  options.scene     the scene, for the automatic drop of the warp. Without it the warp stays.
 *  While the pilot turns or thrusts, a picture counts as 1/60 s at most, and with thrust the simulated time is
 *  taken in steps of at most 0.1 s, with the warp checked after each. While coasting the whole time is one
 *  step, cut exactly where the warp has to drop. After a drop the rest of the picture runs at warp 1. */
export function advance(state, frameSeconds, options = {}) {
  const scene = options.scene;
  const thrusting = isThrusting(state);
  let real = Math.max(0, frameSeconds);
  if (thrusting || options.turning) real = Math.min(real, ACTIVE_FRAME_CAP);
  let s = state;
  if (scene && s.warp > 1 && !warpAllowed(s, scene, s.warp)) s = Object.assign({}, s, { warp: 1 });
  if (!(real > 0)) return s;
  if (!scene || s.warp <= 1) return thrusting ? substeps(s, real * s.warp, null).state : step(s, real * s.warp);

  const warp = s.warp;
  let simulated = real * warp, done;
  if (thrusting) {
    const result = substeps(s, simulated, scene);
    s = result.state;
    done = result.done;
  } else {
    done = Math.min(simulated, coastUntilWarpDrop(s, scene, warp));
    s = step(s, done);
  }
  if (done < simulated) {
    s = Object.assign({}, s, { warp: 1 });
    s = step(s, (simulated - done) / warp);
  }
  return s;
}

// steps of at most MAX_SUBSTEP. With a scene it stops when the warp of the state is no longer allowed.
function substeps(state, simulated, scene) {
  const count = Math.max(1, Math.ceil(simulated / MAX_SUBSTEP - 1e-9));
  const dt = simulated / count;
  let s = state;
  for (let i = 1; i <= count; i++) {
    s = step(s, dt);
    if (scene && i < count && !warpAllowed(s, scene, s.warp)) return { state: s, done: i * dt };
  }
  return { state: s, done: simulated };
}

// the simulated time a coasting ship may fly on at this warp, Infinity if the warp never has to drop
function coastUntilWarpDrop(state, scene, warp) {
  const { boundingRadius } = sceneSize(scene);
  const speed2 = dot(state.v, state.v);
  if (speed2 === 0) return Infinity;
  const toClosest = -dot(state.r, state.v) / speed2;
  if (toClosest <= 0) return Infinity;   // flying away
  let until = Math.max(0, toClosest - WARP_DROP_SECONDS * warp);
  // where the path enters the sphere of the bounding radius
  const miss2 = Math.max(0, dot(state.r, state.r) - toClosest * toClosest * speed2);
  if (miss2 < boundingRadius * boundingRadius) {
    until = Math.min(until, Math.max(0, toClosest - Math.sqrt((boundingRadius * boundingRadius - miss2) / speed2)));
  }
  return until;
}

// ---- frames (7.1) ----

/** Position and velocity in the co-rotating frame, from those in the inertial frame, at the time t for a hull
 *  that turns at omega about z. */
export function toRotating(inertial, omega, t = 0) {
  const angle = omega * t;
  return {
    r: rotateZ(inertial.r, -angle),
    v: rotateZ(sub(inertial.v, omegaCross(omega, inertial.r)), -angle),
  };
}

/** Position and velocity in the inertial frame, from those in the co-rotating frame. */
export function toInertial(rotating, omega, t = 0) {
  const angle = omega * t;
  return {
    r: rotateZ(rotating.r, angle),
    v: rotateZ(add(rotating.v, omegaCross(omega, rotating.r)), angle),
  };
}

// ---- readouts (7.6) ----

/** Distance and time of the closest approach to the centre, if the ship coasts from here. A ship that flies
 *  away or stands still is closest now. */
export function closestApproach(r, v) {
  const speed2 = dot(v, v);
  const time = speed2 > 0 ? Math.max(0, -dot(r, v) / speed2) : 0;
  return { distance: length(add(r, scale(v, time))), time };
}

/** Lengths and rates of a scene, with a replacement for whatever the model could not give. */
export function sceneSize(scene = {}) {
  const positive = x => (typeof x === 'number' && isFinite(x) && x > 0 ? x : 0);
  const rotationalRadius = positive(scene.rotationalRadius) || positive(scene.boundingRadius) || 1;
  const boundingRadius = Math.max(positive(scene.boundingRadius), rotationalRadius);
  return {
    rotationRate: positive(scene.rotationRate),   // rad/s
    rotationalRadius,
    boundingRadius,
    hullHalfHeight: positive(scene.hullHalfHeight) || rotationalRadius,
    approachSpeed: APPROACH_DISTANCE * boundingRadius / APPROACH_SECONDS,
  };
}

export function habitatData(scene) {
  const size = sceneSize(scene);
  return {
    rotationRate: size.rotationRate,
    rotationsPerMinute: size.rotationRate * 60 / (2 * Math.PI),
    rimSpeed: size.rotationRate * size.rotationalRadius,
    rotationalRadius: size.rotationalRadius,
  };
}

/** The numbers of the HUD. closestApproach is null while the ship thrusts, because it then does not coast. */
export function readouts(state, scene) {
  const size = sceneSize(scene);
  const range = length(state.r);
  const thrusting = isThrusting(state);
  const commanded = thrusting ? state.throttle : 0;
  return {
    time: state.t,
    warp: state.warp,
    range,
    rangeRate: range > 0 ? dot(state.r, state.v) / range : length(state.v),
    speed: length(state.v),
    speedRotating: length(sub(state.v, omegaCross(size.rotationRate, state.r))),
    throttle: state.throttle,
    throttleG: state.throttle / STANDARD_GRAVITY,
    thrusting,
    thrust: state.thrust.slice(),
    acceleration: commanded,
    accelerationG: commanded / STANDARD_GRAVITY,
    beyondComfort: state.throttle > COMFORT_LIMIT_G * STANDARD_GRAVITY,
    coasting: !thrusting,
    closestApproach: thrusting ? null : closestApproach(state.r, state.v),
    hullAngle: size.rotationRate * state.t,
    habitat: habitatData(scene),
  };
}

// ---- what follows from the size of the scene (7.4, 7.5, 7.7) ----

/** The accelerations of the keys 1 to 9, in m/s2, each about three times the one before. The default, key 5,
 *  stops the speed of the default approach in 20 s. */
export function throttleLevels(scene) {
  const base = sceneSize(scene).approachSpeed / BRAKING_SECONDS;
  return THROTTLE_FACTORS.map(f => f * base);
}

/** Whether the ship may fly at this warp: always at warp 1. Above it not inside the bounding radius, and not
 *  when the closest approach to the centre is less than 10 real seconds away. */
export function warpAllowed(state, scene, warp = state.warp) {
  if (warp <= 1) return true;
  if (length(state.r) < sceneSize(scene).boundingRadius) return false;
  const speed2 = dot(state.v, state.v);
  const toClosest = speed2 > 0 ? -dot(state.r, state.v) / speed2 : 0;
  return !(toClosest > 0 && toClosest < WARP_DROP_SECONDS * warp);
}

/** The named starts of 7.5: {id, name, frame, position, velocity}. frame is 'inertial' or 'rotating' and says
 *  in which frame position and velocity are given, at time zero. The first is the default. */
export function namedStarts(scene) {
  const size = sceneSize(scene);
  const D = size.boundingRadius, R = size.rotationalRadius;
  const far = APPROACH_DISTANCE * D, speed = size.approachSpeed;
  return [
    { id: 'sunward', name: 'Sunward approach', frame: 'inertial', position: [0, 0, far], velocity: [0, 0, -speed] },
    { id: 'shadow', name: 'Shadow-side approach', frame: 'inertial', position: [0, 0, -far], velocity: [0, 0, speed] },
    { id: 'plane', name: 'In the rotation plane', frame: 'inertial', position: [far, 0, 0], velocity: [-speed, 0, 0] },
    { id: 'hub', name: 'Parked at the hub', frame: 'inertial', position: [0, 0, size.hullHalfHeight + HUB_MARGIN * R], velocity: [0, 0, 0] },
    { id: 'rim', name: 'Riding the rim', frame: 'rotating', position: [RIM_DISTANCE * R, 0, 0], velocity: [0, 0, 0] },
    { id: 'far', name: 'Far view', frame: 'inertial',
      position: [FAR_DISTANCE * D * Math.cos(FAR_ELEVATION), 0, FAR_DISTANCE * D * Math.sin(FAR_ELEVATION)], velocity: [0, 0, 0] },
  ];
}

/** The state a flight starts with, at time zero: `start` is a named start or free input {frame, position,
 *  velocity}, without it the default approach. The ship looks at the centre, the throttle is at its default
 *  level with no thruster firing, the warp is 1. */
export function initialState(start, scene) {
  const chosen = start || namedStarts(scene)[0];
  const position = (chosen.position || [0, 0, 0]).slice(), velocity = (chosen.velocity || [0, 0, 0]).slice();
  const inertial = chosen.frame === 'rotating'
    ? toInertial({ r: position, v: velocity }, sceneSize(scene).rotationRate, 0)
    : { r: position, v: velocity };
  return createState({
    r: inertial.r,
    v: inertial.v,
    q: lookAt(inertial.r, [0, 0, 0]),
    throttle: throttleLevels(scene)[DEFAULT_THROTTLE_LEVEL],
  });
}
