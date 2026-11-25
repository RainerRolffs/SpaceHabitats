// The instruments of the flight overlay (PLAYGROUND_PLAN.md, 7.6): readouts as text, and markers drawn over the view.
//   const hud = createHud(host);
//   hud.update(frame)          frame: {readouts, viewQ, fieldOfView, r, v, forward, paused, spinning, corotating}
//                                readouts     of flightcore.readouts, with position, surface, contact, assist,
//                                             cable and dock
//                                viewQ        orientation of the eye, [x, y, z, w], body to inertial frame
//                                forward      where the nose of the ship points, in the inertial frame. Given while
//                                             free look turns the eye elsewhere, then a marker shows it.
//                                fieldOfView  vertical, in degrees
//                                r            position of the ship in the inertial frame
//                                v            the velocity the heading markers show, in the axes of the inertial
//                                             frame: the inertial one, or the one against the hull (corotating)
//   hud.setName(text)          the name of the habitat
//   hud.left                   the column of panels on the left
//   hud.panels                 {place, motion, acceleration}: the three panels in it. flight.js puts its globes,
//                              fields and controls into them, before their rows (hud.panels.place.rows).
//   hud.onMarker               f(id): called when the centre ('centre') or a heading marker ('prograde',
//                              'retrograde') in the picture is tapped or clicked
//   rangeRateText(rate)        the range rate, with "closing" while the ship comes nearer
// The functions that format numbers and place markers are pure, so they are tested with node (test/hud.test.js).
// Texts are renewed ten times a second, so that digits can be read, the markers with every picture.
// The markers of the heading and of its opposite carry the speed, the marker of the centre the range.

const MINUS = '−';
const TEXT_INTERVAL_MS = 100;
const TINY = 1e-6;   // in metres, m/s or m/s2: what is smaller is written as zero

/** A number with three significant digits and a unit prefix, e.g. 12.3 km. `prefixes` are [factor, unit] pairs
 *  from large to small. Below the smallest the number is written in it. */
function withPrefix(value, prefixes) {
  if (value === null || value === undefined || !isFinite(value)) return '–';
  const a = Math.abs(value) < TINY ? 0 : Math.abs(value);   // rounding leftovers are zero
  let [factor, unit] = a === 0 ? prefixes.find(([f]) => f === 1) : prefixes[prefixes.length - 1];
  for (const [f, u] of prefixes) if (a >= f * 0.9995) { factor = f; unit = u; break; }
  let scaled = a / factor;
  let text = scaled >= 99.95 ? scaled.toFixed(0) : scaled >= 9.995 ? scaled.toFixed(1) : scaled >= 0.9995 ? scaled.toFixed(2) : scaled === 0 ? '0' : scaled.toPrecision(2);
  if (scaled >= 9999.5) text = Number(scaled.toPrecision(3)).toLocaleString('en-US');
  return (value < 0 && a > 0 && Number(text.replace(/,/g, '')) !== 0 ? MINUS : '') + text + ' ' + unit;
}
const LENGTHS = [[1e12, 'Tm'], [1e9, 'Gm'], [1e6, 'Mm'], [1e3, 'km'], [1, 'm'], [1e-3, 'mm']];
const SPEEDS = [[1e6, 'Mm/s'], [1e3, 'km/s'], [1, 'm/s'], [1e-3, 'mm/s']];
const ACCELERATIONS = [[1e3, 'km/s²'], [1, 'm/s²'], [1e-3, 'mm/s²']];

export const formatLength = metres => withPrefix(metres, LENGTHS);
export const formatSpeed = metresPerSecond => withPrefix(metresPerSecond, SPEEDS);
export const formatAcceleration = a => withPrefix(a, ACCELERATIONS);

/** An acceleration in g with two or three digits. */
export function formatG(g) {
  if (!isFinite(g)) return '–';
  const a = Math.abs(g);
  return (a >= 100 ? Number(a.toPrecision(3)).toLocaleString('en-US') : a >= 0.01 ? String(Number(a.toPrecision(3))) : a === 0 ? '0' : a.toPrecision(2)) + ' g';
}

/** A time span: seconds with a decimal up to 100 s, then minutes, hours, days. */
export function formatDuration(seconds) {
  if (!isFinite(seconds)) return '–';
  const sign = seconds < 0 ? MINUS : '';
  const s = Math.abs(seconds);
  if (s < 99.95) return sign + s.toFixed(1) + ' s';
  const two = n => String(n).padStart(2, '0');
  const whole = Math.round(s);
  if (whole < 3600) return sign + Math.floor(whole / 60) + ' min ' + two(whole % 60) + ' s';
  if (whole < 86400) return sign + Math.floor(whole / 3600) + ' h ' + two(Math.floor(whole % 3600 / 60)) + ' min';
  const days = whole / 86400;
  if (days < 1000) return sign + Math.floor(days) + ' d ' + two(Math.floor(whole % 86400 / 3600)) + ' h';
  return sign + Number((days / 365.25).toPrecision(3)).toLocaleString('en-US') + ' years';
}

/** Where a direction is seen on a screen of width by height pixels. direction is in the inertial frame, viewQ the
 *  orientation of the eye, fieldOfView vertical in degrees. Returns {x, y, visible}. A direction outside the
 *  picture or behind the eye is not visible. x and y then lie on the border, `margin` pixels inside, where an
 *  arrow to it belongs, and `angle` is the direction of that arrow in radians, clockwise from "to the right". */
export function projectDirection(direction, viewQ, fieldOfView, width, height, margin = 0) {
  // into the frame of the eye: the rotation by the inverse of viewQ
  const [qx, qy, qz, qw] = [-viewQ[0], -viewQ[1], -viewQ[2], viewQ[3]];
  const [dx, dy, dz] = direction;
  const tx = 2 * (qy * dz - qz * dy), ty = 2 * (qz * dx - qx * dz), tz = 2 * (qx * dy - qy * dx);
  const x = dx + qw * tx + qy * tz - qz * ty;
  const y = dy + qw * ty + qz * tx - qx * tz;
  const z = dz + qw * tz + qx * ty - qy * tx;
  const length = Math.hypot(x, y, z);
  if (!(length > 0) || !(width > 0) || !(height > 0)) return { x: width / 2, y: height / 2, visible: false, angle: 0 };
  const f = height / 2 / Math.tan(fieldOfView * Math.PI / 360);   // pixels per unit of tangent
  if (z < 0) {
    const px = width / 2 + f * x / -z, py = height / 2 - f * y / -z;
    if (px >= margin && px <= width - margin && py >= margin && py <= height - margin) return { x: px, y: py, visible: true, angle: 0 };
  }
  // off the picture: on the border, in the direction in which the eye would have to turn
  let ux = x, uy = -y;
  if (Math.hypot(ux, uy) < 1e-9 * length) { ux = 0; uy = 1; }   // straight behind: down, by convention
  const halfW = Math.max(1, width / 2 - margin), halfH = Math.max(1, height / 2 - margin);
  const k = Math.min(halfW / Math.abs(ux || 1e-12), halfH / Math.abs(uy || 1e-12));
  return { x: width / 2 + ux * k, y: height / 2 + uy * k, visible: false, angle: Math.atan2(uy, ux) };
}

const THRUSTERS = [['forward', 2, -1], ['back', 2, 1], ['left', 0, -1], ['right', 0, 1], ['up', 1, 1], ['down', 1, -1]];
/** The names of the thrust directions of a body-frame thrust vector, e.g. "forward, left". */
export function thrusterNames(thrust) {
  return THRUSTERS.filter(([, axis, sign]) => thrust[axis] * sign > 1e-9).map(([name]) => name).join(', ');
}

// ---------- the instruments on the page ----------
const SVG = 'http://www.w3.org/2000/svg';
function node(tag, className, text) {
  const n = document.createElement(tag);
  if (className) n.className = className;
  if (text !== undefined) n.textContent = text;
  return n;
}
function marker(className, drawing, title) {
  const m = node('div', 'hud-marker ' + className);
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '-16 -16 32 32');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = drawing;
  const label = node('span', 'hud-marker-label');
  m.append(svg, label);
  m.title = title;
  m.hidden = true;
  return { el: m, svg, label };
}

const SURFACE_NAMES = { hull: 'hull', floors: 'floor', mirror: 'mirror', pv: 'photovoltaics', radiator: 'radiator', cable: 'cable' };
const ASSIST_NAMES = { stop: 'Brake', hold: 'Ride along', dock: 'Dock' };
const DOCK_PHASES = { rise: 'to the approach height', over: 'over to the axis', down: 'down the axis' };

/** The range rate as the HUD writes it. "closing" only while the number shown is below zero, so that a ship at
 *  rest does not flicker between closing and not with the rounding leftovers of its motion. */
export function rangeRateText(rate) {
  const text = formatSpeed(rate);
  return text.startsWith(MINUS) ? text + ' closing' : text;
}

/** An angle in degrees with one decimal. */
export function formatAngle(degrees) {
  if (!isFinite(degrees)) return '–';
  const text = Math.abs(degrees).toFixed(1);
  return (degrees < 0 && Number(text) !== 0 ? MINUS : '') + text + '°';
}

export function createHud(host) {
  host.classList.add('hud');
  host.setAttribute('aria-label', 'Flight instruments');

  // readout panels: sections with a title, each with rows of label and value
  const rows = {};
  // the panels on the left stand in one column: apart when the window is high enough, else one below the other
  const left = node('div', 'hud-left');
  host.append(left);
  function panel(className, sections, parent = host) {
    const box = node('div', 'hud-panel ' + className);
    for (const [title, entries] of sections) {
      box.append(node('h3', '', title));
      const list = node('dl');
      for (const [key, label, hint] of entries) {
        const dt = node('dt', '', label), dd = node('dd');
        if (hint) dt.title = dd.title = hint;
        list.append(dt, dd);
        rows[key] = { dt, dd, text: null };
      }
      box.append(list);
    }
    parent.append(box);
    box.rows = box.querySelector('dl');
    return box;
  }
  const placePanel = panel('hud-place', [['Place', [
    ['surface', 'Nearest surface', 'Distance to the nearest part that is shown. In contact the ship holds on to it.'],
    ['gravity', 'Spin gravity here', 'What a floor at this distance from the axis gives: rotation rate squared times radius'],
  ]]], left);
  const motionPanel = panel('hud-motionpanel', [['Motion', [
    ['otherSpeed', 'Speed, hull frame', 'The speed in the other frame than the one of the panels'],
    ['rangeRate', 'Range rate', 'Negative while the ship comes nearer to the centre'],
    ['time', 'Time, warp', 'Since the start of the flight; simulated seconds per real second (comma and period)'],
  ]]], left);
  const accelerationPanel = panel('hud-acceleration', [['Acceleration', [
    ['thrusters', 'Thrust from', 'Who fires the thrusters now: the keys, an assist (X brakes, C rides along, V docks) or the thrust set in this panel; and how much that is in g'],
  ]]], left);
  const habitat = panel('hud-habitat', [['Habitat', [
    ['rotation', 'Rotation'],
    ['rimSpeed', 'Rim speed', 'At the rotational radius'],
    ['radius', 'Rotational radius'],
  ]]]);
  const habitatTitle = habitat.querySelector('h3');

  function label(key, text) {
    const row = rows[key];
    if (row.dt.textContent !== text) row.dt.textContent = text;
  }
  function set(key, text, className) {
    const row = rows[key];
    if (row.text !== text) { row.text = text; row.dd.textContent = text; }
    const wanted = className || '';
    if (row.dd.className !== wanted) row.dd.className = wanted;
  }

  // markers
  const centre = marker('hud-centre', '<path d="M0-9 9 0 0 9-9 0Z"/><path class="arrow" d="M9 0 1-6V6Z"/>', 'Centre of the habitat, with the range');
  const prograde = marker('hud-prograde', '<g class="sign"><circle r="7"/><path d="M0-7V-13M-7 0H-13M7 0H13"/><circle class="dot" r="1.2"/></g><path class="arrow" d="M9 0 1-6V6Z"/>', 'Where the ship is heading relative to the habitat, with its speed');
  const retrograde = marker('hud-retrograde', '<g class="sign"><circle r="7"/><path d="M-5-5 5 5M5-5-5 5M0-7V-13M-7 0H-13M7 0H13"/></g><path class="arrow" d="M9 0 1-6V6Z"/>', 'Opposite to the heading, with the speed: thrust this way to brake');
  const nose = marker('hud-nose', '<path d="M-8 4 0-6 8 4"/><path class="arrow" d="M9 0 1-6V6Z"/>', 'Where the nose of the ship points');
  nose.label.textContent = 'nose';
  const cross = node('div', 'hud-cross');
  host.append(cross, centre.el, prograde.el, retrograde.el, nose.el);
  // a tap on the centre or a heading marker in the picture: hud.onMarker('centre' | 'prograde' | 'retrograde')
  let onMarker = null;
  for (const [m, id] of [[centre, 'centre'], [prograde, 'prograde'], [retrograde, 'retrograde']]) {
    m.el.classList.add('tappable');
    m.svg.addEventListener('click', () => { if (onMarker) onMarker(id); });
    m.el.title += '. Tap to turn the nose to it.';
  }

  // The label stands on the side towards the middle of the picture, so that it is not cut at the border.
  function place(m, p, showOffScreen, width, height) {
    const show = p.visible || showOffScreen;
    if (m.el.hidden === show) m.el.hidden = !show;
    if (!show) return;
    m.el.style.transform = 'translate(' + p.x.toFixed(1) + 'px,' + p.y.toFixed(1) + 'px)';
    m.el.classList.toggle('off-screen', !p.visible);
    m.el.classList.toggle('label-left', p.visible ? p.x > width - 140 : p.x > width / 2);
    m.el.classList.toggle('label-below', p.visible ? p.y < 60 : p.y < height / 2);
    m.svg.style.transform = p.visible ? '' : 'rotate(' + p.angle.toFixed(3) + 'rad)';
  }

  let lastText = -Infinity;
  function update(frame) {
    const out = frame.readouts;
    const width = host.clientWidth, height = host.clientHeight;

    // markers
    const range = out.range;
    const toCentre = [-frame.r[0], -frame.r[1], -frame.r[2]];
    place(centre, range > 0 ? projectDirection(toCentre, frame.viewQ, frame.fieldOfView, width, height, 48) : { visible: false }, range > 0, width, height);
    const shown = Math.hypot(frame.v[0], frame.v[1], frame.v[2]);
    const moving = shown > 1e-9 * Math.max(1, range);
    const none = { visible: false };
    // the heading also off the picture, as an arrow on the border: where to turn to fly nose first
    // forward and backward, each as an arrow on the border while it is off the picture
    const backward = [-frame.v[0], -frame.v[1], -frame.v[2]];
    for (const [m, direction] of [[prograde, frame.v], [retrograde, backward]]) {
      place(m, moving ? projectDirection(direction, frame.viewQ, frame.fieldOfView, width, height, 16) : none, false, width, height);
      if (moving && m.el.hidden) place(m, projectDirection(direction, frame.viewQ, frame.fieldOfView, width, height, 64), true, width, height);
    }
    place(nose, frame.forward ? projectDirection(frame.forward, frame.viewQ, frame.fieldOfView, width, height, 48) : none, !!frame.forward, width, height);

    const now = performance.now();
    if (now - lastText < TEXT_INTERVAL_MS) return;
    lastText = now;
    centre.label.textContent = formatLength(range);
    prograde.label.textContent = retrograde.label.textContent = formatSpeed(shown);
    set('rangeRate', rangeRateText(out.rangeRate));
    label('otherSpeed', frame.corotating ? 'Speed, inertial' : 'Speed, hull frame');
    if (frame.corotating) set('otherSpeed', formatSpeed(out.speed));
    else set('otherSpeed', frame.spinning ? formatSpeed(out.speedRotating) : 'rotation frozen', frame.spinning ? '' : 'dim');
    const surface = out.surface;
    set('surface', !surface ? '–' : (out.contact ? 'contact' : formatLength(surface.distance)) + ' · ' + (SURFACE_NAMES[surface.group] || surface.group),
      !surface ? 'dim' : out.contact ? 'on' : '');
    set('gravity', formatG(out.spinGravityG));
    const firing = out.acceleration > 1e-9;
    const dock = out.dock;
    const assistText = !out.assist ? '' : (ASSIST_NAMES[out.assist] || out.assist) + (!dock ? '' : dock.docked ? ', docked' : ', ' + DOCK_PHASES[dock.phase] + ' ' + formatLength(dock.distance))
      + (out.rideIn ? ', in to ' + formatLength(out.rideIn) : '');
    const source = out.contact ? 'holding on' : out.thrusting ? thrusterNames(out.thrust) + (out.assist === 'hold' ? ' · ' + assistText : '')
      : out.assist ? assistText : out.setThrust ? 'set here' : firing ? 'thrust' : 'off';
    set('thrusters', source + (firing && !out.contact ? ' · ' + formatG(out.accelerationG) : '') + (out.beyondThrottle > 0 ? ' · above throttle' : ''),
      out.accelerationBeyondComfort || out.beyondThrottle > 0 ? 'warn' : firing || out.assist ? 'on' : 'dim');
    set('time', formatDuration(out.time) + ' · ×' + out.warp + (frame.paused ? ' · paused' : ''), frame.paused ? 'warn' : out.warp > 1 ? 'on' : '');
    set('rotation', out.habitat.rotationsPerMinute >= 0.01 ? Number(out.habitat.rotationsPerMinute.toPrecision(3)) + ' rpm'
      : 'one turn in ' + formatDuration(2 * Math.PI / out.habitat.rotationRate));
    set('rimSpeed', formatSpeed(out.habitat.rimSpeed));
    set('radius', formatLength(out.habitat.rotationalRadius));
  }

  return {
    update,
    setName(text) { habitatTitle.textContent = text || 'Habitat'; },
    left,
    panels: { place: placePanel, motion: motionPanel, acceleration: accelerationPanel },
    get onMarker() { return onMarker; },
    set onMarker(f) { onMarker = f; },
    refresh() { lastText = -Infinity; }
  };
}
