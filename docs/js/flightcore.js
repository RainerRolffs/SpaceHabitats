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
//   start         initial conditions {frame, position, velocity, assist, look}. frame 'inertial': x, y, z and
//                 vx, vy, vz. frame 'rotating': cylindrical coordinates that turn with the hull, position
//                 [radius m, angle degrees, height m], velocity against the hull [radial, tangential, axial] m/s
//   assist        null, 'stop' (brake against the centre), 'hold' (ride along with the hull: brake against it and
//                 keep the place in the hull frame) or 'dock' (fly to the docking point and stop there)
//   dock          where the dock assist flies to, of dockPlan: {point, level, side, tolerance}
//   cable         {length}: a cable from the ship to a ring that slides freely along the rotation axis. It keeps
//                 the ship within `length` of the axis.
//   surface       the nearest surface {distance, point, corotating}, found by the viewer
//
//   createState(values)                      a state, missing fields filled in
//   step(state, dt)                          the state dt simulated seconds later, exact for constant thrust
//   stepAssisted(state, dt, assist, omega, dock)   the same with an assist, exact except for docking
//   onCable(before, after, dt, cable)        the state `after` a step from `before`, with the cable holding the ship
//   advance(state, frameSeconds, options)    one picture later: warp, step cap and automatic warp drop of 7.3 and 7.4
//   acceleration(state)                      the acceleration the pilot commands, in I: by hand, else the set thrust
//   setThrust(coords, corotating, a, omega, hullAngle, t)   a thrust held in the axes of the panels, for state.setThrust
//   thrustAcceleration(state, assist, omega, dt, dock)   what the thrusters deliver for pilot and assist, in m/s2
//   isThrusting(state)
//   thrustDirection(keys)                    body-frame thrust from {forward, back, left, right, up, down}
//   turn(q, yaw, pitch, roll)                the orientation after turning about the ship's own axes
//   lookAt(from, to, upHint)                 the orientation that looks from one point to another
//   rotate(q, vector)                        a body-frame vector in I
//   toRotating({r, v}, omega, t)             position and velocity in R, from those in I
//   toInertial({r, v}, omega, t)             and back
//   toCylindrical({r, v})                    {position, velocity} in cylindrical coordinates about z
//   fromCylindrical(position, velocity)      and back
//   describeState(state, frame, omega, hullAngle)        {position, velocity} as the panels write them: 'inertial'
//                                            x, y, z, or 'rotating' cylindrical in the hull frame
//   motionFromFrame(frame, position, velocity, omega, hullAngle)   {r, v} in I, the inverse
//   directionIn(direction, r, frame, hullAngle)          a direction of I in the axes of the frame at the place r
//   readouts(state, scene, options)          what the HUD shows (7.6)
//   closestApproach(r, v)                    {distance, time} of the closest approach to the centre if coasting
//   habitatData(scene)                       rotation rate in rpm, rim speed, rotational radius
//   sceneSize(scene)                         the lengths and rates everything below is derived from
//   throttleLevels(scene)                    the nine accelerations of the keys 1 to 9
//   warpAllowed(state, scene, warp, assist)  whether this warp may be used here
//   namedStarts(scene)                       the named initial conditions of 7.5
//   startMotion(start, scene)                {r, v} in I at time zero for a start
//   describeMotion({r, v}, frame, scene)     {position, velocity} of a start in the given frame
//   initialState(start, scene)               the state a flight starts with
//   insideDepth(scene), atRadius(state, radius, omega)   for the start inside the hull
//   contactMargin(scene)                     how near a surface counts as contact
//   touching(state, surface, omega, margin)  whether the ship holds on to the surface
//   carry(state, dt, omega)                  the state of a ship that is carried along by a surface
//   land(state, from, hit, omega, margin)    the state of a ship that flew into a surface: stopped just before it
//   dockPlan(scene, hub, margin)             the docking point: at the hull on the axis, else at the centre
//   dockWaypoint(r, dock)                    where the dock assist flies to now: {point, phase}
//   rideRadius(throttle, omega)              the largest distance from the axis at which Ride along fits the throttle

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
export const OBLIQUE_DISTANCE = 3;         // bounding radii, where the default approach starts
export const OBLIQUE_AZIMUTH = 25 * Math.PI / 180;     // of the default approach, around the axis from x
export const OBLIQUE_ELEVATION = 38 * Math.PI / 180;   // of the default approach, above the rotation plane
export const FLYBY_DISTANCE = 1.3;         // bounding radii from the centre at the closest point of the fly-by
export const FLYBY_ELEVATION = 35 * Math.PI / 180;     // of that point, above the rotation plane
export const RIM_DISTANCE = 1.2;           // rotational radii, for riding the rim
export const HUB_MARGIN = 0.1;             // rotational radii above the hull, for parking at the hub
export const EYE_HEIGHT = 1.7;             // m above the floor at which the start inside puts the ship
export const INSIDE_DEPTH = [0.3, 0.05];   // the start inside lies this far inside the rim: of the hull's half height, at most of the rotational radius
export const ASSISTS = ['stop', 'hold', 'dock'];
export const ASSIST_LIMITS = ['free', 'throttle'];   // how 'hold' and 'dock' treat the forces of the hull frame
export const ASSIST_FRAME_SECONDS = 1 / 60;   // the step for which the thrust of an assist is quoted in the HUD
export const RIDE_SPARE = 1.1;             // riding along at a lower radius leaves a tenth of the throttle to spare
export const DOCK_TIME = 2;                // s: near the docking point the dock assist closes in with this time constant
export const DOCK_TOLERANCE = 0.002;       // rotational radii, plus the contact margin: what counts as arrived at a waypoint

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

/** The commanded acceleration in the inertial frame, in m/s2: the thrust keys, else the set thrust. */
export function acceleration(state) {
  if (isThrusting(state)) return scale(rotate(state.q, normalize(state.thrust)), state.throttle);
  return state.setThrust ? setThrustVector(state) : [0, 0, 0];
}

/** A thrust that the pilot writes into the panel: it is held at a = [three numbers] in the axes of the panels,
 *  coords 'cartesian' (x, y, z, turning with the hull if corotating) or 'cylindrical' ([radial, tangential,
 *  axial] at the place of the ship). Only the axes count, no frame force is added: it is the acceleration the
 *  crew feels. omega and hullAngle: the hull now, at the time t of the state. Put it into state.setThrust; the
 *  thrust keys override it while they are held. */
export function setThrust(coords, corotating, a, omega, hullAngle, t) {
  const w = corotating ? omega : 0;
  return { coords: coords === 'cylindrical' ? 'cylindrical' : 'cartesian', corotating: !!corotating, a: a.slice(), omega: w, phase: (corotating ? hullAngle : 0) - w * t };
}

// the set thrust of a state in I. It keeps its direction in I during a step, as the steps are short while it is on.
function setThrustVector(state) {
  const set = state.setThrust;
  const angle = set.phase + set.omega * state.t;   // how far the axes of the panel have turned
  const a = set.a;
  if (set.coords === 'cylindrical') {
    const radius = Math.hypot(state.r[0], state.r[1]);
    const c = radius > 0 ? state.r[0] / radius : Math.cos(angle), sn = radius > 0 ? state.r[1] / radius : Math.sin(angle);
    return [c * a[0] - sn * a[1], sn * a[0] + c * a[1], a[2]];
  }
  return set.corotating ? rotateZ(a, angle) : a.slice();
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

// ---- assists (milestone 7) ----
// 'stop' brakes the velocity against the centre, 'hold' the velocity against the hull, each with the throttle of
// the pilot and only while no thruster is fired by hand. While the pilot thrusts, 'hold' cancels centrifugal and
// Coriolis force, so the ship flies in the hull frame as if the habitat stood still. 'dock' flies to the docking
// point on the axis and stops there, by way of a waypoint above the hull, so that it does not cut through it.
// For 'hold' and 'dock' the limit says how honest they are:
//   'free'       they steer in the hull frame. The throttle limits what they ask for there (braking, approach, the
//                pilot's thrust); the centripetal and Coriolis part that keeps the ship in that frame comes on top
//                without limit: at the rim of a 1 g habitat 1 g, far out more.
//   'throttle'   all the thrust together stays within the throttle. 'hold' asks for the same as with 'free' and gets
//                it while that fits; else it gets the same direction at the throttle, and the ship drifts. 'dock'
//                steers in the inertial frame, where its waypoints on the axis stand still, so a ship that rode
//                along first has to brake the speed of the rim.
// The braking against the hull is done in cylindrical coordinates: the speed around the axis is taken away while
// the distance from the axis stays, so a ship that stands still beside the rim is spun up where it is and not
// carried off. A ship at rest against the hull is turned with it exactly, attitude included: it does not drift.

// What pilot and assist ask for during a step of dt: an acceleration a, meant in one of three ways.
//   'inertial'   in the axes of I
//   'hull'       in the frame that turns with the hull, in the axes of I at the start of the step
//   'cylinder'   [radial, tangential, axial] against the hull
// With a taut cable the pull towards the axis that an assist in the hull frame needs comes from the cable, not
// from the thrusters: the command carries it as pull (m/s2), and only the rest counts against the throttle.
function command(state, assist, omega, dt, dock, limit = 'free', cable = null) {
  const asked = commandFree(state, assist, omega, dt, dock, limit);
  if (asked.frame === 'inertial') return asked;
  const total = thrustVectorOf(state, asked, omega);
  const pull = cablePull(state, total, cable);
  const inward = inwardOf(state, pull);
  const thrust = sub(total, inward);
  const size = length(thrust);
  if (limit !== 'throttle' || size <= state.throttle * (1 + 1e-9)) return Object.assign({}, asked, { pull });
  return { frame: 'inertial', a: add(inward, scale(thrust, state.throttle / size)), pull };
}

// how much of the acceleration `total` (in I) a cable takes: its part towards the axis, while the ship is at the
// length of the cable
function cablePull(state, total, cable) {
  if (!cable || !(cable.length > 0)) return 0;
  const radius = Math.hypot(state.r[0], state.r[1]);
  if (!(radius > 0) || radius < cable.length * (1 - 1e-6)) return 0;
  return Math.max(0, -(state.r[0] * total[0] + state.r[1] * total[1]) / radius);
}
// an acceleration of this size towards the axis, in I
function inwardOf(state, size) {
  const radius = Math.hypot(state.r[0], state.r[1]);
  return size > 0 && radius > 0 ? [-size * state.r[0] / radius, -size * state.r[1] / radius, 0] : [0, 0, 0];
}

function commandFree(state, assist, omega, dt, dock, limit) {
  const manual = acceleration(state);
  const thrusting = isThrusting(state);
  const brake = velocity => {
    const speed = length(velocity);
    return speed > 0 && dt > 0 ? scale(velocity, -Math.min(state.throttle, speed / dt) / speed) : [0, 0, 0];
  };
  if (assist === 'hold' && thrusting) return { frame: 'hull', a: manual };
  if (assist === 'hold' && dock && dock.ride) return rideCommand(state, dock.ride, dt);
  if (assist === 'dock' && !thrusting && dock) return dockCommand(state, dock, dt, limit === 'throttle' ? 0 : omega);
  if (assist === 'hold' && !thrusting && omega !== 0) {
    const radius = Math.hypot(state.r[0], state.r[1]);
    // on the axis there is no direction around it: the brake is a straight one in the hull frame
    if (!(radius > 1e-9)) return { frame: 'hull', a: brake(sub(state.v, omegaCross(omega, state.r))) };
    return { frame: 'cylinder', a: brake(againstHull(state, omega)) };
  }
  if (assist && !thrusting) return { frame: 'inertial', a: brake(state.v) };
  return { frame: 'inertial', a: manual };
}

// the velocity against the hull as [radial, tangential, axial]
function againstHull(state, omega) {
  const radius = Math.hypot(state.r[0], state.r[1]);
  const c = state.r[0] / radius, s = state.r[1] / radius;
  return [c * state.v[0] + s * state.v[1], c * state.v[1] - s * state.v[0] - omega * radius, state.v[2]];
}

// the acceleration in I that gives the acceleration aR in the frame turning with the hull: Coriolis and centripetal part added
function inertialAcceleration(state, aR, omega) {
  const against = sub(state.v, omegaCross(omega, state.r));
  return add(aR, add(scale(omegaCross(omega, against), 2), [-omega * omega * state.r[0], -omega * omega * state.r[1], 0]));
}

// A step in the frame that turns with the hull, with the constant acceleration aR there. Exact. The ship turns with the frame.
function stepRotating(state, dt, aR, omega) {
  const against = sub(state.v, omegaCross(omega, state.r));
  const place = add(state.r, add(scale(against, dt), scale(aR, 0.5 * dt * dt)));
  const speed = add(against, scale(aR, dt));
  const angle = omega * dt;
  return Object.assign({}, state, {
    r: rotateZ(place, angle),
    v: rotateZ(add(speed, omegaCross(omega, place)), angle),
    q: angle ? quatNormalize(quatMultiply(quatAxisAngle([0, 0, 1], angle), state.q)) : state.q,
    t: state.t + dt,
  });
}

// A step in cylindrical coordinates against the hull, with the constant accelerations a = [radial, tangential,
// axial]. Distance from the axis and height move as on a straight line, the speed around the axis changes evenly,
// and the angle follows from it. The ship turns with its angle, so it keeps facing the habitat the same way.
function stepCylinder(state, dt, a, omega) {
  const radius = Math.hypot(state.r[0], state.r[1]);
  const [outward, around, upward] = againstHull(state, omega);
  const radius2 = radius + outward * dt + 0.5 * a[0] * dt * dt;
  if (!(radius2 > 1e-9)) {   // through the axis: a straight step in the hull frame instead
    const c = state.r[0] / radius, sn = state.r[1] / radius;
    return stepRotating(state, dt, [c * a[0] - sn * a[1], sn * a[0] + c * a[1], a[2]], omega);
  }
  const outward2 = outward + a[0] * dt, around2 = around + a[1] * dt;
  const angle = omega * dt + (around + around2) / (radius + radius2) * dt;
  const direction = rotateZ([state.r[0] / radius, state.r[1] / radius, 0], angle);
  const tangential = around2 + omega * radius2;
  return Object.assign({}, state, {
    r: [radius2 * direction[0], radius2 * direction[1], state.r[2] + upward * dt + 0.5 * a[2] * dt * dt],
    v: [outward2 * direction[0] - tangential * direction[1], outward2 * direction[1] + tangential * direction[0], upward + a[2] * dt],
    q: angle ? quatNormalize(quatMultiply(quatAxisAngle([0, 0, 1], angle), state.q)) : state.q,
    t: state.t + dt,
  });
}

/** The state dt simulated seconds later with an assist. omega is the rotation rate of the hull in rad/s, dock
 *  the plan of the dock assist (without it, docking brakes like 'stop'), limit 'free' or 'throttle'. */
export function stepAssisted(state, dt, assist, omega = 0, dock = null, limit = 'free', cable = null) {
  if (!assist) return step(state, dt);
  const asked = command(state, assist, omega, dt, dock, limit, cable);
  if (asked.frame === 'hull') return stepRotating(state, dt, asked.a, omega);
  if (asked.frame === 'cylinder') return stepCylinder(state, dt, asked.a, omega);
  return Object.assign({}, state, {
    r: add(state.r, add(scale(state.v, dt), scale(asked.a, 0.5 * dt * dt))),
    v: add(state.v, scale(asked.a, dt)),
    t: state.t + dt,
  });
}

// the acceleration in I that a command gives the ship, x, y, z
function thrustVectorOf(state, asked, omega) {
  if (asked.frame === 'hull') return inertialAcceleration(state, asked.a, omega);
  if (asked.frame !== 'cylinder') return asked.a.slice();
  // the motion of stepCylinder, differentiated twice: centripetal and Coriolis part added to what is asked for
  const radius = Math.hypot(state.r[0], state.r[1]);
  const [outward, around] = againstHull(state, omega);
  const turning = omega + around / radius;   // the rate at which the ship goes around the axis, in I
  const radial = asked.a[0] - radius * turning * turning, tangential = asked.a[1] + outward * around / radius + 2 * omega * outward;
  const c = state.r[0] / radius, s = state.r[1] / radius;
  return [c * radial - s * tangential, s * radial + c * tangential, asked.a[2]];
}

/** What the thrusters deliver for pilot and assist together, as a vector in the inertial frame, in m/s2: the
 *  acceleration a crew feels (without the cable). For an assist that is braking, it is quoted for a step of dt. */
export function thrustVector(state, assist = null, omega = 0, dt = ASSIST_FRAME_SECONDS, dock = null, limit = 'free', cable = null) {
  return thrustParts(state, assist, omega, dt, dock, limit, cable).thrust;
}

// what the thrusters give, and how much of the pull towards the axis the cable takes (pull, m/s2)
function thrustParts(state, assist, omega, dt, dock, limit, cable) {
  const asked = command(state, assist, omega, dt, dock, limit, cable);
  const pull = asked.pull || 0;
  return { thrust: sub(thrustVectorOf(state, asked, omega), inwardOf(state, pull)), pull };
}

/** The thrust that riding along with the hull needs at the place of the ship, in m/s2, once it stands still
 *  against the hull: the centripetal acceleration of the hull frame there, omega squared times the distance from
 *  the axis. Zero where a cable is attached that is not longer than that distance: the cable holds the ship. */
export function rideAlongNeeds(state, omega, cable = null) {
  const radius = Math.hypot(state.r[0], state.r[1]);
  if (cable && cable.length > 0 && cable.length <= radius * (1 + 1e-6)) return 0;
  return omega * omega * radius;
}

/** The size of thrustVector, in m/s2. */
export function thrustAcceleration(state, assist = null, omega = 0, dt = ASSIST_FRAME_SECONDS, dock = null, limit = 'free') {
  return length(thrustVector(state, assist, omega, dt, dock, limit));
}

// ---- the cable to the axis ----
// The cable runs from the ship to a ring that slides freely along the rotation axis, so it always stands at right
// angles to the axis and only limits the distance from it. While slack it does nothing. A ship that reaches its
// length is caught: the outward speed is taken away. While taut the ship goes around the axis at the length of the
// cable, with what pilot and assist ask for along the axis and around it.

/** The state after a step from `before`, of dt seconds, that without the cable would have ended at `after`.
 *  The state carries cableTension, the acceleration the cable gives the ship towards the axis, in m/s2. */
export function onCable(before, after, dt, cable) {
  const L = cable.length;
  const radiusAfter = Math.hypot(after.r[0], after.r[1]);
  if (!(L > 0) || radiusAfter <= L * (1 + 1e-12)) return Object.assign({}, after, { cableTension: 0 });
  const radius = Math.hypot(before.r[0], before.r[1]);
  if (radius < L * (1 - 1e-9) || !(dt > 0)) {
    // the cable becomes taut during the step: the ship is caught at its length
    const c = after.r[0] / radiusAfter, sn = after.r[1] / radiusAfter;
    const outward = c * after.v[0] + sn * after.v[1];
    const v = outward > 0 ? [after.v[0] - outward * c, after.v[1] - outward * sn, after.v[2]] : after.v.slice();
    const around = -sn * v[0] + c * v[1];
    return Object.assign({}, after, { r: [L * c, L * sn, after.r[2]], v, cableTension: around * around / L });
  }
  // taut: around the axis at the length of the cable. The acceleration of the free step is kept along the axis
  // and around it, the outward part is taken up by the cable.
  const c = before.r[0] / radius, sn = before.r[1] / radius;
  const a = scale(sub(after.v, before.v), 1 / dt);
  const outwardA = c * a[0] + sn * a[1], aroundA = -sn * a[0] + c * a[1];
  const around = -sn * before.v[0] + c * before.v[1], around2 = around + aroundA * dt;
  const angle = Math.atan2(sn, c) + 0.5 * (around + around2) * dt / L;
  const c2 = Math.cos(angle), s2 = Math.sin(angle);
  return Object.assign({}, after, {
    r: [L * c2, L * s2, before.r[2] + before.v[2] * dt + 0.5 * a[2] * dt * dt],
    v: [-s2 * around2, c2 * around2, before.v[2] + a[2] * dt],
    cableTension: Math.max(0, around * around / L + outwardA),
  });
}

// ---- docking ----

/** The docking point and the way to it. hub: {top, bottom}, the height at which the hull meets the axis on the
 *  side towards the Sun and on the other, or null where it does not. A radiator holds the axis from the hull out
 *  to its end on both sides, so there the ship docks at the end of the radiator instead: the hub is out of reach.
 *  margin: how far before the surface the ship stops (the contact margin, so that it holds on). Returns {top,
 *  bottom, level, tolerance}: the docking heights on both sides (null: the centre, as nothing is on the axis), the
 *  height above habitat and radiator at which the ship goes to the axis, and how near counts as arrived. */
export function dockPlan(scene, hub = {}, margin = 0) {
  const size = sceneSize(scene);
  const end = size.radiatorEnd;
  const hubTop = hub && typeof hub.top === 'number' ? hub.top : null, hubBottom = hub && typeof hub.bottom === 'number' ? hub.bottom : null;
  const outer = (height, side) => (end > 0 && (height === null || side * height < end) ? side * end : height);
  const topAt = outer(hubTop, 1), bottomAt = outer(hubBottom, -1);
  const top = topAt === null ? null : topAt + margin / 2;
  const bottom = bottomAt === null ? null : bottomAt - margin / 2;
  const highest = Math.max(size.hullHalfHeight, Math.abs(top || 0), Math.abs(bottom || 0));
  return { top, bottom, level: highest + HUB_MARGIN * size.rotationalRadius, tolerance: DOCK_TOLERANCE * size.rotationalRadius + margin };
}

/** Where the dock assist flies the ship at r: {point, phase, side, target}. target is the docking point on the side
 *  of the ship (+z towards the Sun, -z the other), or the centre. phase 'rise': a ship below the level of the
 *  approach and away from the axis goes up or down to it first; 'over': at that level to the axis; 'down': along
 *  the axis to the docking point. */
export function dockWaypoint(r, dock) {
  const side = r[2] >= 0 ? 1 : -1;
  const height = side > 0 ? dock.top : dock.bottom;
  const target = [0, 0, height === null || height === undefined ? 0 : height];
  const radius = Math.hypot(r[0], r[1]);
  if (radius <= dock.tolerance) return { point: target, phase: 'down', side, target };
  if (side * r[2] < dock.level - dock.tolerance) return { point: [r[0], r[1], side * dock.level], phase: 'rise', side, target };
  return { point: [0, 0, side * dock.level], phase: 'over', side, target };
}

/** The largest distance from the axis at which riding along needs at most the throttle, with a tenth to spare for
 *  the spin-up and small corrections. Infinity without rotation. */
export function rideRadius(throttle, omega) {
  return omega > 0 ? throttle / (RIDE_SPARE * omega * omega) : Infinity;
}

// Ride along on its way to a lower radius, where the throttle can hold the ship: it flies to the place `ride` =
// {radius, height} at the ship's own angle around the axis, in the frame that does not rotate, and stops there.
// The speed around the axis is braked on the way, so the ship needs no pull towards the axis. Within the throttle,
// like the dock assist. The overlay hands over the waypoints of the way one by one and then spins the ship up
// with the hull, with the ordinary Ride along.
function rideCommand(state, ride, dt) {
  const radius = Math.hypot(state.r[0], state.r[1]);
  const c = radius > 1e-9 ? state.r[0] / radius : 1, s = radius > 1e-9 ? state.r[1] / radius : 0;
  const way = sub([ride.radius * c, ride.radius * s, ride.height], state.r);
  const distance = length(way);
  const wanted = distance > 0 ? scale(way, Math.min(Math.sqrt(state.throttle * distance), distance / DOCK_TIME) / distance) : [0, 0, 0];
  const change = sub(wanted, state.v);
  const needed = dt > 0 ? length(change) / dt : 0;
  return { frame: 'inertial', a: needed > 0 ? scale(change, Math.min(state.throttle, needed) / length(change)) : [0, 0, 0] };
}

// The acceleration that brings the ship to the waypoint and stops it there: far away it closes in at the speed
// from which half the throttle can stop it, near it the speed is the distance over DOCK_TIME. With omega the
// velocity is the one against the hull, written as [radial, tangential, axial] like the brake of 'hold': the speed
// around the axis is taken away without carrying the ship outward. On the axis the steering is straight in the
// hull frame. Without omega it steers in the inertial frame. The waypoints stand still in both frames: on the
// axis, or straight above or below the ship.
function dockCommand(state, dock, dt, omega) {
  const inHull = omega !== 0;
  const radius = Math.hypot(state.r[0], state.r[1]);
  const cylinder = inHull && radius > 1e-9;
  let way = sub(dockWaypoint(state.r, dock).point, state.r);
  let velocity = state.v;
  if (cylinder) {
    const c = state.r[0] / radius, s = state.r[1] / radius;
    way = [c * way[0] + s * way[1], c * way[1] - s * way[0], way[2]];
    velocity = againstHull(state, omega);
  } else if (inHull) {
    velocity = sub(state.v, omegaCross(omega, state.r));
  }
  const distance = length(way);
  const wanted = distance > 0 ? scale(way, Math.min(Math.sqrt(state.throttle * distance), distance / DOCK_TIME) / distance) : [0, 0, 0];
  const change = sub(wanted, velocity);
  const needed = dt > 0 ? length(change) / dt : 0;
  return { frame: cylinder ? 'cylinder' : inHull ? 'hull' : 'inertial', a: needed > 0 ? scale(change, Math.min(state.throttle, needed) / length(change)) : [0, 0, 0] };
}

/** The state one picture later, `frameSeconds` of real time after the last one.
 *  options.turning        the pilot is turning the ship
 *  options.scene          the scene, for the automatic drop of the warp. Without it the warp stays.
 *  options.assist         an assist that is switched on
 *  options.rotationRate   of the hull in rad/s, for the assist. Without it that of the scene.
 *  options.dock           the plan of the dock assist
 *  options.limit          'free' or 'throttle', for 'hold' and 'dock'
 *  options.cable          {length} of a cable to the axis, or none
 *  While the pilot turns or thrusts, an assist is on or the cable is attached, a picture counts as 1/60 s at most, and the simulated
 *  time is taken in steps of at most 0.1 s, with the warp checked after each. While coasting the whole time is
 *  one step, cut exactly where the warp has to drop. After a drop the rest of the picture runs at warp 1. */
export function advance(state, frameSeconds, options = {}) {
  const scene = options.scene;
  const assist = options.assist || null;
  const omega = options.rotationRate !== undefined ? options.rotationRate : scene ? sceneSize(scene).rotationRate : 0;
  const cable = options.cable && options.cable.length > 0 ? options.cable : null;
  const free = (from, dt) => (assist ? stepAssisted(from, dt, assist, omega, options.dock || null, options.limit || 'free', cable) : step(from, dt));
  const move = cable ? (from, dt) => onCable(from, free(from, dt), dt, cable) : free;
  const active = isThrusting(state) || !!state.setThrust || !!assist || !!cable;
  let real = Math.max(0, frameSeconds);
  if (active || options.turning) real = Math.min(real, ACTIVE_FRAME_CAP);
  let s = state;
  if (scene && s.warp > 1 && !warpAllowed(s, scene, s.warp, assist)) s = Object.assign({}, s, { warp: 1 });
  if (!(real > 0)) return s;
  if (!scene || s.warp <= 1) return active ? substeps(s, real * s.warp, null, move, assist).state : step(s, real * s.warp);

  const warp = s.warp;
  let simulated = real * warp, done;
  if (active) {
    const result = substeps(s, simulated, scene, move, assist);
    s = result.state;
    done = result.done;
  } else {
    done = Math.min(simulated, coastUntilWarpDrop(s, scene, warp));
    s = step(s, done);
  }
  if (done < simulated) {
    s = Object.assign({}, s, { warp: 1 });
    s = move(s, (simulated - done) / warp);
  }
  return s;
}

// steps of at most MAX_SUBSTEP. With a scene it stops when the warp of the state is no longer allowed.
function substeps(state, simulated, scene, move, assist) {
  const count = Math.max(1, Math.ceil(simulated / MAX_SUBSTEP - 1e-9));
  const dt = simulated / count;
  let s = state;
  for (let i = 1; i <= count; i++) {
    s = move(s, dt);
    if (scene && i < count && !warpAllowed(s, scene, s.warp, assist)) return { state: s, done: i * dt };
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

/** Position [radius, angle in degrees, height] and velocity [radial, tangential, axial] about the z axis, from
 *  Cartesian position and velocity. On the axis the angle is zero. */
export function toCylindrical(cartesian) {
  const [x, y, z] = cartesian.r, v = cartesian.v;
  const radius = Math.hypot(x, y);
  const angle = radius > 0 ? Math.atan2(y, x) : 0;
  const c = Math.cos(angle), s = Math.sin(angle);
  return {
    position: [radius, angle * 180 / Math.PI, z],
    velocity: [c * v[0] + s * v[1], c * v[1] - s * v[0], v[2]],
  };
}

/** Cartesian {r, v} from position [radius, angle in degrees, height] and velocity [radial, tangential, axial]. */
export function fromCylindrical(position, velocity) {
  const angle = position[1] * Math.PI / 180;
  const c = Math.cos(angle), s = Math.sin(angle);
  return {
    r: [position[0] * c, position[0] * s, position[2]],
    v: [c * velocity[0] - s * velocity[1], s * velocity[0] + c * velocity[1], velocity[2]],
  };
}

/** {position, velocity} of a state in the coordinates of the panels. coords 'cartesian': x, y, z and vx, vy, vz;
 *  'cylindrical': [radius, angle in degrees between -180 and 180, height] and [radial, tangential, axial].
 *  corotating: in the frame that turns with the hull, which turns at omega and has turned by hullAngle (the angle
 *  is counted from the hull, the velocity is the one against the hull); else in the inertial frame. */
export function describeIn(state, coords, corotating, omega, hullAngle) {
  let r = state.r, v = state.v;
  if (corotating) {
    v = rotateZ(sub(v, omegaCross(omega, r)), -hullAngle);
    r = rotateZ(r, -hullAngle);
  }
  if (coords !== 'cylindrical') return { position: r.slice(), velocity: v.slice() };
  const out = toCylindrical({ r, v });
  out.position[1] = wrapDegrees(out.position[1]);
  return out;
}

/** {r, v} in the inertial frame from what describeIn writes. */
export function motionFrom(coords, corotating, position, velocity, omega, hullAngle) {
  let { r, v } = coords === 'cylindrical' ? fromCylindrical(position, velocity) : { r: position.slice(), v: velocity.slice() };
  if (corotating) {
    r = rotateZ(r, hullAngle);
    v = add(rotateZ(v, hullAngle), omegaCross(omega, r));
  }
  return { r, v };
}

/** A vector of the inertial frame (a direction or an acceleration) in the axes of the panels at the place r:
 *  'cylindrical' [radial, tangential, axial] (on the axis radial is along x of the frame), 'cartesian' x, y, z,
 *  turned with the hull if corotating. Only the axes change: no frame velocity is taken away. */
export function vectorIn(vector, r, coords, corotating, hullAngle = 0) {
  if (coords === 'cylindrical') {
    const radius = Math.hypot(r[0], r[1]);
    const c = radius > 0 ? r[0] / radius : corotating ? Math.cos(hullAngle) : 1, s = radius > 0 ? r[1] / radius : corotating ? Math.sin(hullAngle) : 0;
    return [c * vector[0] + s * vector[1], c * vector[1] - s * vector[0], vector[2]];
  }
  return corotating ? rotateZ(vector, -hullAngle) : vector.slice();
}

// the frames of the starts: 'inertial' Cartesian, 'rotating' cylindrical in the hull frame
const startCoords = frame => (frame === 'rotating' ? ['cylindrical', true] : ['cartesian', false]);

/** {position, velocity} of a state as a start writes it, for frame 'inertial' or 'rotating'. */
export function describeState(state, frame, omega, hullAngle) {
  return describeIn(state, ...startCoords(frame), omega, hullAngle);
}

/** {r, v} in the inertial frame from what describeState writes. */
export function motionFromFrame(frame, position, velocity, omega, hullAngle) {
  return motionFrom(...startCoords(frame), position, velocity, omega, hullAngle);
}

/** A direction of the inertial frame in the axes of a start frame at the place r. */
export function directionIn(direction, r, frame) {
  return frame === 'rotating' ? vectorIn(direction, r, 'cylindrical', false) : direction.slice();
}

/** The angle between two directions, in degrees. */
export function angleBetween(a, b) {
  if (!(length(a) > 0) || !(length(b) > 0)) return 0;
  return Math.atan2(length(cross(a, b)), dot(a, b)) * 180 / Math.PI;
}

const wrapDegrees = degrees => { const turns = degrees / 360; return (turns - Math.round(turns)) * 360; };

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
    // the radiator is a plate that holds the axis, from the hull out to this distance on both sides; 0 without one
    radiatorEnd: positive(scene.emissionRadius) && positive(scene.emissionLength)
      ? (positive(scene.hullHalfHeight) || rotationalRadius) + positive(scene.emissionLength) : 0,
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

/** The numbers of the HUD.
 *  options.hullAngle   how far the hull has turned, in rad. Without it the rotation rate times the time.
 *  options.assist      an assist that is switched on
 *  options.surface     the nearest surface {distance, ...}, if the viewer found one
 *  options.contact     the ship holds on to that surface
 *  options.dock        the plan of the dock assist
 *  options.limit       'free' or 'throttle', for 'hold' and 'dock'
 *  options.cable       {length} of the cable to the axis, if it is attached
 *  thrustVector is what the thrusters give, felt the felt acceleration with the pull of the cable, both in the
 *  inertial frame; beyondThrottle how much the thrust exceeds the throttle (the free part of 'hold' and 'dock').
 *  closestApproach is null while the thrusters work, because the ship then does not coast. position is given in
 *  cylindrical coordinates: radius from the axis, height towards the Sun, and the angle in degrees between -180
 *  and 180, in the hull frame (angle) and in the frame that does not rotate (angleInertial). */
export function readouts(state, scene, options = {}) {
  const size = sceneSize(scene);
  const omega = size.rotationRate;
  const range = length(state.r);
  const thrusting = isThrusting(state);
  const assist = options.assist || null;
  const limit = options.limit || 'free';
  const parts = options.contact ? { thrust: [0, 0, 0], pull: 0 }
    : thrustParts(state, assist, omega, ASSIST_FRAME_SECONDS, options.dock || null, limit, options.cable && options.cable.length > 0 ? options.cable : null);
  const thrust = parts.thrust;
  const delivered = length(thrust);
  const hullAngle = options.hullAngle !== undefined ? options.hullAngle : omega * state.t;
  const radius = Math.hypot(state.r[0], state.r[1]);
  const angleInertial = radius > 0 ? Math.atan2(state.r[1], state.r[0]) : 0;
  const wrap = angle => { const turns = angle / (2 * Math.PI); return (turns - Math.round(turns)) * 360; };
  const coasting = delivered === 0 && !options.contact;
  const tension = options.cable && !options.contact ? (state.cableTension || 0) + parts.pull : 0;
  const cableVector = radius > 0 ? [-tension * state.r[0] / radius, -tension * state.r[1] / radius, 0] : [0, 0, 0];
  return {
    time: state.t,
    warp: state.warp,
    range,
    rangeRate: range > 0 ? dot(state.r, state.v) / range : length(state.v),
    speed: length(state.v),
    speedRotating: length(sub(state.v, omegaCross(omega, state.r))),
    position: { radius, height: state.r[2], angle: radius > 0 ? wrap(angleInertial - hullAngle) : 0, angleInertial: wrap(angleInertial) },
    spinGravity: omega * omega * radius,
    spinGravityG: omega * omega * radius / STANDARD_GRAVITY,
    throttle: state.throttle,
    throttleG: state.throttle / STANDARD_GRAVITY,
    thrusting,
    thrust: state.thrust.slice(),
    setThrust: !thrusting && !assist && !!state.setThrust,
    assist,
    acceleration: delivered,
    thrustVector: thrust,
    beyondThrottle: Math.max(0, delivered - state.throttle * (1 + 1e-9)),
    limit,
    accelerationG: delivered / STANDARD_GRAVITY,
    beyondComfort: state.throttle > COMFORT_LIMIT_G * STANDARD_GRAVITY,
    accelerationBeyondComfort: delivered > COMFORT_LIMIT_G * STANDARD_GRAVITY,
    coasting,
    closestApproach: coasting ? closestApproach(state.r, state.v) : null,
    surface: options.surface || null,
    contact: !!options.contact,
    hullAngle,
    habitat: habitatData(scene),
    cable: options.cable ? { length: options.cable.length, tension,
                             taut: !options.contact && radius >= options.cable.length * (1 - 1e-9) } : null,
    felt: add(thrust, cableVector),
    dock: assist === 'dock' && options.dock ? dockStatus(state, options.dock, limit === 'throttle' ? 0 : omega) : null,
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
 *  when the closest approach to the centre is less than 10 real seconds away. With an assist the ship does not
 *  coast towards a closest approach, so only the bounding radius counts. */
export function warpAllowed(state, scene, warp = state.warp, assist = null) {
  if (warp <= 1) return true;
  if (length(state.r) < sceneSize(scene).boundingRadius) return false;
  if (assist) return true;
  const speed2 = dot(state.v, state.v);
  const toClosest = speed2 > 0 ? -dot(state.r, state.v) / speed2 : 0;
  return !(toClosest > 0 && toClosest < WARP_DROP_SECONDS * warp);
}

/** The named starts of 7.5: {id, name, frame, position, velocity, assist, look}. frame says how position and
 *  velocity are given at time zero: 'inertial' as x, y, z in the frame that does not rotate, 'rotating' in
 *  cylindrical coordinates that turn with the hull, [radius, angle in degrees, height] and [radial, tangential,
 *  axial], the velocity against the hull. assist is switched on at the start: a ship that rides along needs
 *  'hold', or it flies off along the tangent. look: 'centre' looks at the centre, 'along' in the direction of
 *  the rotation with the axis overhead. The first start is the default. */
export function namedStarts(scene) {
  const size = sceneSize(scene);
  const D = size.boundingRadius, R = size.rotationalRadius;
  const far = APPROACH_DISTANCE * D, speed = size.approachSpeed;
  const start = (id, name, frame, position, velocity, assist = null, look = 'centre') => ({ id, name, frame, position, velocity, assist, look });
  // the default: from above and to the side, where mirrors, habitat and radiator all show, straight at the centre
  // and arriving there in the time of an approach. No assist: the pilot brakes, or picks one.
  const oblique = [Math.cos(OBLIQUE_ELEVATION) * Math.cos(OBLIQUE_AZIMUTH), Math.cos(OBLIQUE_ELEVATION) * Math.sin(OBLIQUE_AZIMUTH), Math.sin(OBLIQUE_ELEVATION)];
  const near = OBLIQUE_DISTANCE * D;
  // the fly-by: it coasts past the habitat on the sunward side and misses everything, closest after 60 s
  const pass = FLYBY_DISTANCE * D, by = [0, pass * Math.cos(FLYBY_ELEVATION), pass * Math.sin(FLYBY_ELEVATION)];
  return [
    start('oblique', 'Approach from above', 'inertial', scale(oblique, near), scale(oblique, -near / APPROACH_SECONDS)),
    start('flyby', 'Fly-by', 'inertial', [far, by[1], by[2]], [-speed, 0, 0]),
    start('sunward', 'Sunward approach', 'inertial', [0, 0, far], [0, 0, -speed]),
    start('shadow', 'Shadow-side approach', 'inertial', [0, 0, -far], [0, 0, speed]),
    start('plane', 'In the rotation plane', 'inertial', [far, 0, 0], [-speed, 0, 0]),
    start('hub', 'Parked at the hub', 'inertial', [0, 0, size.hullHalfHeight + HUB_MARGIN * R], [0, 0, 0]),
    start('rim', 'Riding the rim', 'rotating', [RIM_DISTANCE * R, 0, 0], [0, 0, 0], 'hold'),
    start('floor', 'Inside, standing on a floor', 'rotating', [R - insideDepth(scene), 0, 0], [0, 0, 0], 'hold', 'along'),
    start('far', 'Far view', 'inertial', [FAR_DISTANCE * D * Math.cos(FAR_ELEVATION), 0, FAR_DISTANCE * D * Math.sin(FAR_ELEVATION)], [0, 0, 0]),
  ];
}

/** How far inside the rim the start inside lies, in metres. From there the overlay lets the ship down to
 *  standing height above the floor below it, which only the viewer can find. */
export function insideDepth(scene) {
  const size = sceneSize(scene);
  return Math.min(INSIDE_DEPTH[0] * size.hullHalfHeight, INSIDE_DEPTH[1] * size.rotationalRadius);
}

/** The state of a ship that rides along with the hull at the same angle and height as `state`, but at the given
 *  distance from the axis. */
export function atRadius(state, radius, omega) {
  const now = Math.hypot(state.r[0], state.r[1]);
  if (!(now > 0)) return state;
  const r = [state.r[0] * radius / now, state.r[1] * radius / now, state.r[2]];
  return Object.assign({}, state, { r, v: omegaCross(omega, r) });
}

/** Position and velocity in the inertial frame at time zero, for a start. */
export function startMotion(start, scene) {
  const position = start.position || [0, 0, 0], velocity = start.velocity || [0, 0, 0];
  if (start.frame !== 'rotating') return { r: position.slice(), v: velocity.slice() };
  return toInertial(fromCylindrical(position, velocity), sceneSize(scene).rotationRate, 0);
}

/** {position, velocity} as a start writes them in the given frame, from {r, v} in the inertial frame at time zero. */
export function describeMotion(inertial, frame, scene) {
  if (frame !== 'rotating') return { position: inertial.r.slice(), velocity: inertial.v.slice() };
  return toCylindrical(toRotating(inertial, sceneSize(scene).rotationRate, 0));
}

/** The state a flight starts with, at time zero: `start` is a named start or free input {frame, position,
 *  velocity, look}, without it the default approach. The throttle is at its default level with no thruster
 *  firing, the warp is 1. The assist of the start is not part of the state: the caller switches it on. */
export function initialState(start, scene) {
  const chosen = start || namedStarts(scene)[0];
  const inertial = startMotion(chosen, scene);
  const radius = Math.hypot(inertial.r[0], inertial.r[1]);
  let q;
  if (chosen.look === 'along' && radius > 0) {
    const outward = [inertial.r[0] / radius, inertial.r[1] / radius, 0];
    q = lookAt(inertial.r, add(inertial.r, [-outward[1], outward[0], 0]), scale(outward, -1));
  } else {
    q = lookAt(inertial.r, [0, 0, 0]);
  }
  return createState({ r: inertial.r, v: inertial.v, q, throttle: throttleLevels(scene)[DEFAULT_THROTTLE_LEVEL] });
}

// ---- contact (milestone 7) ----
// A ship that comes within the margin of a surface holds on to it: it takes on the velocity of the surface and is
// carried along, until the pilot thrusts away from it. Nothing breaks.

/** How near a surface counts as contact, in metres: a thousandth of the rotational radius, between 0.2 and 1 m.
 *  This is less than the height at which the start inside stands above its floor. */
export function contactMargin(scene) {
  return Math.min(1, Math.max(0.2, sceneSize(scene).rotationalRadius / 1000));
}

/** The velocity of a surface at the place r: that of the rotation if it turns with the hull, else zero. */
export function surfaceVelocity(r, corotating, omega) {
  return corotating ? omegaCross(omega, r) : [0, 0, 0];
}

/** Whether the ship holds on to the surface {distance, point, corotating}: it is within the margin, does not
 *  move away from it and the pilot does not thrust away from it. */
export function touching(state, surface, omega, margin) {
  if (!surface || !(surface.distance <= margin)) return false;
  const away = normalize(sub(state.r, surface.point));
  if (length(away) === 0) return !isThrusting(state);
  const against = sub(state.v, surfaceVelocity(state.r, surface.corotating, omega));
  if (dot(against, away) > 1e-6) return false;
  return !(dot(acceleration(state), away) > 0);
}

/** The state dt later of a ship that holds on to a surface: turned with the hull at the rate omega, or at rest
 *  for a surface that does not rotate (omega zero). */
export function carry(state, dt, omega = 0) {
  return stepRotating(Object.assign({}, state, { v: omegaCross(omega, state.r) }), dt, [0, 0, 0], omega);
}

/** The state of a ship that flew from the place `from` into a surface at hit = {point, corotating}: half a margin
 *  before the surface on its way, with the velocity of the surface. */
export function land(state, from, hit, omega, margin) {
  const way = sub(hit.point, from);
  const distance = length(way);
  const r = distance > 0 ? add(from, scale(way, Math.max(0, distance - margin / 2) / distance)) : from.slice();
  return Object.assign({}, state, { r, v: surfaceVelocity(r, hit.corotating, omega) });
}

// ---- docking status ----

const DOCK_ARRIVED_SPEED = 0.1;   // per second, of the tolerance: a ship slower than this has arrived

// the distance to the docking point, and whether the ship is there and at rest: against the hull while the
// assist steers in the hull frame (omega given)
function dockStatus(state, dock, omega = 0) {
  const velocity = omega ? sub(state.v, omegaCross(omega, state.r)) : state.v;
  const waypoint = dockWaypoint(state.r, dock);
  const distance = length(sub(waypoint.target, state.r));
  return { phase: waypoint.phase, distance, docked: distance <= dock.tolerance && length(velocity) <= DOCK_ARRIVED_SPEED * dock.tolerance };
}
