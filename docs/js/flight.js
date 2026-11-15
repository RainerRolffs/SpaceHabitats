// The flight overlay of the playground (PLAYGROUND_PLAN.md, 3.5 and section 7): a ship flies to the habitat that
// the 3D view shows. The physics is flightcore.js, the picture is drawn by viewer.flight, the instruments by hud.js.
// This module holds the overlay, the input of keyboard, mouse and touch, the initial conditions, the assists, the
// contact with surfaces, the guided approach and the loop.
//   const flight = createFlight(overlay, viewer, hooks);
//   flight.open({name, scene, solarDistance, start, helper, ground})
//                              name           of the habitat, for the title
//                              scene          the `scene` of webapi.compute for the habitat shown
//                              solarDistance  in AU, for the size of the Sun
//                              start          {id} of a named start, or {id: 'custom', frame, position, velocity,
//                                             assist} as flightcore describes a start. Without it the default approach.
//                              helper         whether axis and co-rotation limit are shown
//                              ground         what the view shows: plotHull, plotFlatGround or plotSpiralingGround
//   flight.close()
//   flight.isOpen
//   hooks.onStart(start)       the initial conditions changed (also called when the overlay opens)
//   hooks.onClose()            the overlay closed, the canvas is back in the workbench
//   hooks.link()               the address of this flight, for "Copy link"
//   hooks.setGround(value)     the pilot chose hull or floors. The caller gives the viewer the new scene.
// Keys act only while the overlay is open: the listeners are added on open and removed on close.
import * as fc from './flightcore.js';
import { createHud, formatLength, formatSpeed } from './hud.js';

const MOUSE_TURN = 0.0022;     // radians per pixel of mouse movement
const KEY_TURN = 0.9;          // radians per second with the arrow keys
const ROLL_RATE = 1.0;         // radians per second with Q and E
const FREE_LOOK_LIMIT = 1.45;  // radians up and down while Alt is held
const MAX_FRAME_SECONDS = 0.25;   // a longer pause between pictures, e.g. a hidden tab, counts as this
const NOTICE_MS = 3500;
const GUIDE_INTERVAL_MS = 150;

// keys that are found by their character, wherever the keyboard layout puts them
const KEY_CODES = { ',': 'Comma', '.': 'Period', ' ': 'Space' };
const HOLD_KEYS = new Set(['KeyW', 'KeyS', 'KeyA', 'KeyD', 'KeyR', 'KeyF', 'KeyQ', 'KeyE', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']);
const ASSIST_KEYS = { KeyX: 'stop', KeyC: 'match', KeyV: 'hold' };
const ASSISTS = [
  ['stop', 'Brake', 'X', 'Brake: thrust against the motion until the ship stands still relative to the habitat (X)'],
  ['match', 'Match', 'C', 'Match rotation: thrust until the ship stands still against the turning hull, and ride along (C)'],
  ['hold', 'Hold', 'V', 'Hold place: ride along with the hull. Thrust moves the ship as if the habitat stood still (V)'],
];
const KEY_REFERENCE = [
  ['Mouse', 'Turn the ship. Click into the view first.'],
  ['Arrow keys', 'Turn the ship'],
  ['Q E', 'Roll'],
  ['W S', 'Thrust forward, backward'],
  ['A D', 'Thrust left, right'],
  ['R F', 'Thrust up, down'],
  ['1 to 9, wheel', 'Throttle level'],
  ['X', 'Assist: brake against the habitat'],
  ['C', 'Assist: match the rotation of the hull'],
  ['V', 'Assist: hold the place in the hull frame'],
  ['Alt', 'Hold to look around without turning the ship'],
  [', .', 'Time warp down, up'],
  ['Space', 'Pause'],
  ['Backspace', 'Back to the start'],
  ['Esc', 'Release the mouse. Again: close the flight.'],
];
const TOUCH_HOLD = [['KeyQ', 'Roll left', '⟲'], ['KeyW', 'Thrust forward', 'Fwd'], ['KeyE', 'Roll right', '⟳'], ['KeyR', 'Thrust up', 'Up'],
                    ['KeyA', 'Thrust left', 'Left'], ['KeyS', 'Thrust backward', 'Back'], ['KeyD', 'Thrust right', 'Right'], ['KeyF', 'Thrust down', 'Down']];
const GROUNDS = [['plotHull', 'Hull'], ['plotFlatGround', 'Flat floors'], ['plotSpiralingGround', 'Spiral floors']];
const SURFACE_NAMES = { hull: 'hull', floors: 'floor', mirror: 'mirror', pv: 'photovoltaics', radiator: 'radiator' };
// how a start writes position and velocity in each frame
const FRAME_FIELDS = {
  inertial: { position: ['x', 'y', 'z'], velocity: ['vx', 'vy', 'vz'], positionUnit: 'm',
              note: 'z points to the Sun, x and y lie in the rotation plane. The centre of the habitat is at zero and at rest.' },
  rotating: { position: ['radius', 'angle', 'height'], velocity: ['radial', 'tangential', 'axial'], positionUnit: 'm, °, m',
              note: 'Cylindrical coordinates that turn with the hull: distance from the axis, angle about it in degrees, height towards the Sun. The velocity is measured against the hull. A ship at rest there needs the assist "Hold place", or it flies off along the tangent.' },
};

function node(tag, attrs, children) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === 'class') n.className = v; else if (k === 'text') n.textContent = v; else n.setAttribute(k, v);
  }
  for (const c of children || []) n.append(c);
  return n;
}
const button = (text, title, className) => node('button', { class: 'fbtn' + (className ? ' ' + className : ''), type: 'button', text, title: title || '' });
// a number for an input field: six digits, without trailing zeros
const fieldText = x => String(Number(Number(x).toPrecision(6)));

export function createFlight(overlay, viewer, hooks = {}) {
  // ---------- the overlay ----------
  overlay.classList.add('flight');
  overlay.tabIndex = -1;
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-label', 'Flight to the habitat');

  const viewEl = node('div', { class: 'flight-view' });
  const hudEl = node('div');
  const hud = createHud(hudEl);
  const title = node('b', { class: 'flight-title' });
  const startButton = button('Start', 'Initial conditions: where the flight starts, and how fast');
  const guideButton = button('Guide', 'A guided approach in three steps');
  const keysButton = button('Keys', 'Show or hide the keys');
  const groundSelect = node('select', { class: 'fselect', 'aria-label': 'What the view shows of the habitat', title: 'Hull, or the floors inside it for a flight inside' },
    GROUNDS.map(([value, text]) => node('option', { value, text })));
  const spinBox = node('input', { type: 'checkbox' });
  const helperBox = node('input', { type: 'checkbox' });
  const fullButton = button('Full screen');
  const closeButton = button('Close', 'Back to the workbench (Esc)', 'strong');
  const bar = node('div', { class: 'flight-bar' }, [title, startButton, guideButton, keysButton, groundSelect,
    node('label', { class: 'fcheck', title: 'Whether the habitat rotates' }, [spinBox, 'Rotation']),
    node('label', { class: 'fcheck', title: 'Rotation axis and co-rotation limit' }, [helperBox, 'Axis lines']),
    fullButton, closeButton]);

  // initial conditions
  const startSelect = node('select', { 'aria-label': 'Named start' });
  const frameSelect = node('select', { 'aria-label': 'Frame of position and velocity' }, [
    node('option', { value: 'inertial', text: 'Not rotating: x, y, z' }), node('option', { value: 'rotating', text: 'Rotating with the hull: cylindrical' })]);
  const assistSelect = node('select', { 'aria-label': 'Assist that is on at the start' }, [
    node('option', { value: '', text: 'None' }), ...ASSISTS.map(([id, , , text]) => node('option', { value: id, text: text.split(':')[0] }))]);
  const inputs = { position: [], velocity: [] }, fieldLabels = { position: [], velocity: [] };
  const vectorRow = (label, unit, key) => {
    const cells = [0, 1, 2].map(() => {
      const input = node('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', spellcheck: 'false' });
      const name = node('span');
      inputs[key].push(input);
      fieldLabels[key].push(name);
      return node('label', {}, [name, input]);
    });
    return node('div', { class: 'flight-vector' }, [node('b', { text: label }), ...cells, unit]);
  };
  const positionUnit = node('span', { class: 'unit' }), velocityUnit = node('span', { class: 'unit', text: 'm/s' });
  const startNote = node('p', { class: 'flight-note' });
  const restartButton = button('Restart', 'Back to these initial conditions (Backspace)');
  const linkButton = button('Copy link', 'A link that opens this model in this flight');
  const startPanel = node('div', { class: 'flight-panel flight-start', hidden: '' }, [
    node('h3', { text: 'Initial conditions' }),
    node('div', { class: 'flight-row' }, [node('label', {}, [node('span', { text: 'Start' }), startSelect])]),
    node('div', { class: 'flight-row' }, [node('label', {}, [node('span', { text: 'Frame' }), frameSelect])]),
    vectorRow('Position', positionUnit, 'position'),
    vectorRow('Velocity', velocityUnit, 'velocity'),
    node('div', { class: 'flight-row' }, [node('label', {}, [node('span', { text: 'Assist at the start' }), assistSelect])]),
    startNote,
    node('div', { class: 'flight-row' }, [restartButton, linkButton]),
  ]);

  // guided approach
  const guideList = node('ol', { class: 'flight-guide-steps' });
  const guidePanel = node('div', { class: 'flight-panel flight-guide', hidden: '' }, [node('h3', { text: 'Guided approach' }), guideList]);

  // key reference
  const keyList = node('dl');
  for (const [keys, what] of KEY_REFERENCE) keyList.append(node('dt', { text: keys }), node('dd', { text: what }));
  const keysPanel = node('div', { class: 'flight-panel flight-keys' }, [node('h3', { text: 'Keys' }), keyList]);
  const side = node('div', { class: 'flight-side' }, [startPanel, guidePanel, keysPanel]);

  const notice = node('div', { class: 'flight-notice', role: 'status', hidden: '' });
  const hint = node('div', { class: 'flight-hint' });

  // the assists: one may be on at a time
  const assistButtons = {};
  const assistBar = node('div', { class: 'flight-assists', role: 'group', 'aria-label': 'Assists' }, [node('span', { text: 'Assist' }),
    ...ASSISTS.map(([id, text, key, what]) => {
      const b = button(text + ' ', what);
      b.append(node('kbd', { text: key }));
      b.setAttribute('aria-pressed', 'false');
      b.addEventListener('click', () => setAssist(assist === id ? null : id));
      assistButtons[id] = b;
      return b;
    })]);

  // controls for touch screens: held buttons for thrust and roll, taps for throttle, warp and pause
  const touchHold = node('div', { class: 'flight-pad' }, TOUCH_HOLD.map(([code, label, text]) => {
    const b = button(text, label);
    b.setAttribute('aria-label', label);
    b.dataset.hold = code;
    return b;
  }));
  const tap = (text, label, action) => { const b = button(text, label); b.setAttribute('aria-label', label); b.addEventListener('click', action); return b; };
  const touchTap = node('div', { class: 'flight-taps' }, [
    tap('Throttle −', 'Throttle down', () => setLevel(level - 1)), tap('Throttle +', 'Throttle up', () => setLevel(level + 1)),
    tap('Warp −', 'Time warp down', () => warpStep(-1)), tap('Warp +', 'Time warp up', () => warpStep(1)),
    tap('Pause', 'Pause or go on', () => togglePause()), tap('Restart', 'Back to the start', () => restart()),
  ]);
  const touch = node('div', { class: 'flight-touch' }, [touchHold, touchTap]);

  overlay.replaceChildren(viewEl, hudEl, bar, side, notice, assistBar, hint, touch);

  // ---------- the flight ----------
  let scene = null, size = null, levels = [], level = fc.DEFAULT_THROTTLE_LEVEL, margin = 0.5;
  let start = null;          // {id, name, frame, position, velocity, assist, look}
  let state = null, hullAngle = 0, paused = false, spinning = true;
  let assist = null;         // 'stop', 'match', 'hold' or none
  let surface = null;        // the nearest surface, from the viewer
  let contact = false;       // the ship holds on to it
  let settle = false;        // the start inside the hull still has to be let down to the floor below
  const guide = { on: false, steps: [], index: 0, drawn: -Infinity, shown: '' };
  let open = false, raf = 0, last = 0, inerted = [];
  const held = new Set();                 // key codes and touch buttons that are down
  const look = { yaw: 0, pitch: 0 };      // turning asked for since the last picture, in radians
  const free = { yaw: 0, pitch: 0 };      // where the head looks while Alt is held
  const drags = new Map();                // pointers that drag the view
  let locked = false, lockChanged = -Infinity, wheel = 0, noticeTimer = 0;

  function notify(text) {
    clearTimeout(noticeTimer);
    notice.textContent = text;
    notice.hidden = false;
    noticeTimer = setTimeout(() => { notice.hidden = true; }, NOTICE_MS);
  }
  function updateHint() {
    const touching = overlay.classList.contains('touch');
    hint.textContent = paused ? 'Paused. Space goes on.'
      : contact ? 'In contact. Thrust away from the surface to leave it.'
      : locked ? 'Esc releases the mouse.'
      : touching ? 'Drag the view to look around.'
      : 'Click into the view to steer with the mouse, or drag it. Esc closes the flight.';
  }
  function setAssist(next) {
    assist = fc.ASSISTS.includes(next) ? next : null;
    for (const [id, b] of Object.entries(assistButtons)) b.setAttribute('aria-pressed', String(id === assist));
    hud.refresh();
  }

  // the start to use for what a link or the caller asks for
  function resolveStart(wanted) {
    const named = fc.namedStarts(scene);
    const numbers = a => Array.isArray(a) && a.length === 3 && a.every(x => typeof x === 'number' && isFinite(x));
    if (wanted && wanted.id === 'custom' && numbers(wanted.position) && numbers(wanted.velocity)) {
      return { id: 'custom', name: 'Custom', frame: wanted.frame === 'rotating' ? 'rotating' : 'inertial', position: wanted.position.slice(),
               velocity: wanted.velocity.slice(), assist: fc.ASSISTS.includes(wanted.assist) ? wanted.assist : null, look: wanted.look === 'along' ? 'along' : 'centre' };
    }
    return named.find(s => wanted && s.id === wanted.id) || named[0];
  }
  function showStart() {
    const fields = FRAME_FIELDS[start.frame];
    startSelect.value = start.id;
    frameSelect.value = start.frame;
    assistSelect.value = start.assist || '';
    for (const key of ['position', 'velocity']) {
      inputs[key].forEach((input, i) => {
        input.value = fieldText(start[key][i]);
        input.classList.remove('invalid');
        input.setAttribute('aria-label', fields[key][i]);
        fieldLabels[key][i].textContent = fields[key][i];
      });
    }
    positionUnit.textContent = fields.positionUnit;
    startNote.textContent = fields.note;
  }
  function restart() {
    state = fc.initialState(start, scene);
    level = fc.DEFAULT_THROTTLE_LEVEL;
    hullAngle = 0;
    paused = false;
    contact = false;
    surface = null;
    free.yaw = free.pitch = look.yaw = look.pitch = 0;
    setAssist(start.assist);
    settle = start.look === 'along';
    guide.index = 0;
    guide.drawn = -Infinity;
    updateHint();
    if (hooks.onStart) {
      hooks.onStart(start.id === 'custom'
        ? { id: 'custom', frame: start.frame, position: start.position.slice(), velocity: start.velocity.slice(), assist: start.assist, look: start.look }
        : { id: start.id });
    }
  }
  function setStart(next) {
    start = next;
    showStart();
    restart();
  }
  const custom = values => Object.assign({ id: 'custom', name: 'Custom', frame: start.frame, position: start.position, velocity: start.velocity,
                                           assist: start.assist, look: start.look }, values);

  startSelect.addEventListener('change', () => {
    if (startSelect.value === 'custom') setStart(custom({}));
    else setStart(resolveStart({ id: startSelect.value }));
  });
  frameSelect.addEventListener('change', () => {
    // the same start, written in the other frame
    const written = fc.describeMotion(fc.startMotion(start, scene), frameSelect.value, scene);
    setStart(custom({ frame: frameSelect.value, position: written.position, velocity: written.velocity }));
  });
  assistSelect.addEventListener('change', () => setStart(custom({ assist: assistSelect.value || null })));
  for (const key of ['position', 'velocity']) {
    for (const input of inputs[key]) {
      input.addEventListener('change', () => {
        const read = k => inputs[k].map(field => {
          const value = field.value.trim() === '' ? NaN : Number(field.value.trim().replace(',', '.'));
          field.classList.toggle('invalid', !isFinite(value));
          return value;
        });
        const position = read('position'), velocity = read('velocity');
        if (frameSelect.value === 'rotating' && position[0] < 0) { inputs.position[0].classList.add('invalid'); return; }
        if ([...position, ...velocity].every(isFinite)) setStart(custom({ frame: frameSelect.value, position, velocity }));
      });
      input.addEventListener('keydown', event => { if (event.key === 'Enter') input.blur(); });
    }
  }
  restartButton.addEventListener('click', () => restart());
  linkButton.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(hooks.link ? hooks.link() : location.href);
      notify('Link to this flight copied.');
    } catch (error) {
      notify('Copying is not allowed here. The address bar holds the link.');
    }
  });

  // ---------- controls ----------
  function setLevel(index) {
    level = Math.min(levels.length - 1, Math.max(0, index));
    hud.refresh();
  }
  function warpStep(direction) {
    const at = fc.WARP_LEVELS.indexOf(state.warp);
    const next = fc.WARP_LEVELS[Math.min(fc.WARP_LEVELS.length - 1, Math.max(0, (at < 0 ? 0 : at) + direction))];
    if (next > state.warp && !fc.warpAllowed(state, scene, next, assist)) {
      notify(Math.hypot(...state.r) < size.boundingRadius ? 'No time warp this close to the habitat.' : 'No higher warp: the closest approach is less than 10 s away at that warp.');
      return;
    }
    state = Object.assign({}, state, { warp: next });
    hud.refresh();
  }
  function togglePause() {
    paused = !paused;
    hud.refresh();
    updateHint();
  }
  function setPanel(panel, buttonEl, shown) {
    panel.hidden = !shown;
    buttonEl.setAttribute('aria-expanded', String(shown));
  }
  startButton.addEventListener('click', () => setPanel(startPanel, startButton, startPanel.hidden));
  guideButton.addEventListener('click', () => {
    guide.on = guidePanel.hidden;
    guide.index = 0;
    guide.drawn = -Infinity;
    setPanel(guidePanel, guideButton, guide.on);
  });
  keysButton.addEventListener('click', () => {
    setPanel(keysPanel, keysButton, keysPanel.hidden);
    try { localStorage.setItem('sh-flight-keys', keysPanel.hidden ? '0' : '1'); } catch (e) { /* storage is optional */ }
  });
  groundSelect.addEventListener('change', () => {
    if (!hooks.setGround) return;
    hooks.setGround(groundSelect.value);
    notify('The view changes as soon as the model has drawn it.');
    overlay.focus({ preventScroll: true });
  });
  spinBox.addEventListener('change', () => { spinning = spinBox.checked; hud.refresh(); });
  helperBox.addEventListener('change', () => viewer.setVisible('helper', helperBox.checked));
  fullButton.addEventListener('click', () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else if (overlay.requestFullscreen) overlay.requestFullscreen().catch(() => notify('Full screen is not allowed here.'));
  });
  closeButton.addEventListener('click', () => close());
  // a button that was clicked gives the keyboard back to the flight, so that Space pauses and does not click again
  overlay.addEventListener('click', event => { if (event.target.closest('button')) overlay.focus({ preventScroll: true }); });

  function onKeyDown(event) {
    if (event.target.closest && event.target.closest('input, select, textarea')) {
      if (event.key === 'Escape') { event.target.blur(); overlay.focus({ preventScroll: true }); event.stopPropagation(); }
      return;
    }
    if (event.ctrlKey || event.metaKey) return;
    const code = KEY_CODES[event.key] || event.code;
    if (code === 'Escape') {
      // the Esc that releases the mouse does not also close the flight
      if (document.pointerLockElement || document.fullscreenElement || performance.now() - lockChanged < 400) return;
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    let known = true;
    const digit = /^(?:Digit|Numpad)([1-9])$/.exec(code);
    if (code === 'AltLeft' || code === 'AltRight') held.add('Alt');
    else if (HOLD_KEYS.has(code)) held.add(code);
    else if (event.repeat) known = digit || ['Comma', 'Period', 'Space', 'Backspace'].includes(code) || !!ASSIST_KEYS[code];
    else if (digit) setLevel(Number(digit[1]) - 1);
    else if (ASSIST_KEYS[code]) setAssist(assist === ASSIST_KEYS[code] ? null : ASSIST_KEYS[code]);
    else if (code === 'Comma') warpStep(-1);
    else if (code === 'Period') warpStep(1);
    else if (code === 'Space') togglePause();
    else if (code === 'Backspace') restart();
    else known = false;
    if (known) { event.preventDefault(); event.stopPropagation(); }
  }
  function onKeyUp(event) {
    if (event.code === 'AltLeft' || event.code === 'AltRight') { held.delete('Alt'); event.preventDefault(); }
    else held.delete(event.code);
  }
  function onBlur() { held.clear(); drags.clear(); }
  function onLockChange() {
    locked = document.pointerLockElement === viewEl;
    lockChanged = performance.now();
    overlay.classList.toggle('locked', locked);
    updateHint();
  }
  function onFullscreenChange() {
    fullButton.textContent = document.fullscreenElement === overlay ? 'Leave full screen' : 'Full screen';
    lockChanged = performance.now();   // the Esc that leaves the full screen does not close the flight either
  }

  viewEl.addEventListener('pointerdown', event => {
    overlay.focus({ preventScroll: true });
    if (event.pointerType === 'touch') { overlay.classList.add('touch'); updateHint(); }
    if (event.pointerType === 'mouse' && event.button === 0 && !locked && viewEl.requestPointerLock) {
      try { const asked = viewEl.requestPointerLock(); if (asked && asked.catch) asked.catch(() => {}); } catch (e) { /* dragging still turns the ship */ }
    }
    drags.set(event.pointerId, { x: event.clientX, y: event.clientY });
    try { viewEl.setPointerCapture(event.pointerId); } catch (e) { /* not needed for the lock */ }
  });
  viewEl.addEventListener('pointermove', event => {
    if (locked) {
      look.yaw -= event.movementX * MOUSE_TURN;
      look.pitch -= event.movementY * MOUSE_TURN;
      return;
    }
    const drag = drags.get(event.pointerId);
    if (!drag) return;
    // dragging moves the picture with the pointer: what was grabbed stays under it
    const perPixel = viewer.flight.fieldOfView * Math.PI / 180 / Math.max(1, viewEl.clientHeight);
    look.yaw += (event.clientX - drag.x) * perPixel;
    look.pitch += (event.clientY - drag.y) * perPixel;
    drag.x = event.clientX;
    drag.y = event.clientY;
  });
  for (const type of ['pointerup', 'pointercancel']) viewEl.addEventListener(type, event => drags.delete(event.pointerId));
  viewEl.addEventListener('wheel', event => {
    event.preventDefault();
    wheel += event.deltaY;
    while (Math.abs(wheel) >= 60) { setLevel(level + (wheel < 0 ? 1 : -1)); wheel -= Math.sign(wheel) * 60; if (Math.abs(event.deltaY) >= 60) wheel = 0; }
  }, { passive: false });
  viewEl.addEventListener('contextmenu', event => event.preventDefault());
  for (const b of touchHold.children) {
    b.addEventListener('pointerdown', event => { held.add(b.dataset.hold); b.classList.add('down'); try { b.setPointerCapture(event.pointerId); } catch (e) { /* optional */ } event.preventDefault(); });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(type, () => { held.delete(b.dataset.hold); b.classList.remove('down'); });
    b.addEventListener('contextmenu', event => event.preventDefault());
  }

  // ---------- the loop ----------
  function frame(now) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(MAX_FRAME_SECONDS, Math.max(0, (now - last) / 1000));
    last = now;

    // turning: mouse or dragging, arrow keys, roll keys
    let yaw = look.yaw, pitch = look.pitch, roll = 0;
    look.yaw = look.pitch = 0;
    yaw += KEY_TURN * dt * ((held.has('ArrowLeft') ? 1 : 0) - (held.has('ArrowRight') ? 1 : 0));
    pitch += KEY_TURN * dt * ((held.has('ArrowUp') ? 1 : 0) - (held.has('ArrowDown') ? 1 : 0));
    roll += ROLL_RATE * dt * ((held.has('KeyE') ? 1 : 0) - (held.has('KeyQ') ? 1 : 0));
    if (held.has('Alt')) {
      // free look: the head turns, the ship does not
      free.yaw += yaw;
      free.pitch = Math.min(FREE_LOOK_LIMIT, Math.max(-FREE_LOOK_LIMIT, free.pitch + pitch));
      yaw = pitch = 0;
    } else {
      free.yaw = free.pitch = 0;
    }
    const turning = yaw !== 0 || pitch !== 0 || roll !== 0;
    const thrust = fc.thrustDirection({ forward: held.has('KeyW'), back: held.has('KeyS'), left: held.has('KeyA'), right: held.has('KeyD'), up: held.has('KeyR'), down: held.has('KeyF') });
    state = Object.assign({}, state, { q: turning ? fc.turn(state.q, yaw, pitch, roll) : state.q, thrust, throttle: levels[level] });

    const omega = spinning ? size.rotationRate : 0;
    if (settle && viewer.flight.surfacesReady) settleOnFloor(omega);
    surface = viewer.flight.nearest(state.r, hullAngle);
    if (!paused) {
      const before = state.t, warp = state.warp, from = state.r;
      const was = contact;
      contact = fc.touching(state, surface, omega, margin);
      if (contact) {
        // the ship holds on: it is carried along by the surface
        state = fc.carry(state, dt * state.warp, surface.corotating ? omega : 0);
      } else {
        let next = fc.advance(state, dt, { turning, scene, assist, rotationRate: omega });
        // a surface on the way stops the ship
        const struck = viewer.flight.hit(from, next.r, hullAngle, hullAngle + omega * (next.t - before));
        if (struck) {
          next = fc.land(next, from, struck, omega, margin);
          surface = Object.assign({ distance: margin / 2 }, struck);
          contact = true;
        }
        state = next;
      }
      hullAngle = (hullAngle + omega * (state.t - before)) % (2 * Math.PI);
      if (contact !== was) {
        if (contact) notify('Contact with the ' + (SURFACE_NAMES[surface.group] || 'surface') + '. Thrust away from it to leave.');
        updateHint();
      }
      if (state.warp < warp) {
        notify(Math.hypot(...state.r) < size.boundingRadius * 1.001 ? 'Time warp is back to ×1: the ship is inside the bounding radius of the habitat.'
          : 'Time warp is back to ×1: at ×' + warp + ' the closest approach was 10 s away.');
      }
    }
    draw();
  }
  // The start inside the hull lies a little inside the rim. Where the floor is, only the meshes say: the first
  // surface outward from the ship is the floor below it (or the hull), and the ship is put at standing height above it.
  function settleOnFloor(omega) {
    settle = false;
    const radius = Math.hypot(state.r[0], state.r[1]);
    if (!(radius > 0)) return;
    const outward = [state.r[0] / radius, state.r[1] / radius, 0];
    const reach = fc.insideDepth(scene) + fc.EYE_HEIGHT;
    const below = viewer.flight.hit(state.r, [state.r[0] + reach * outward[0], state.r[1] + reach * outward[1], state.r[2]], hullAngle, hullAngle);
    if (!below) return;
    const floorRadius = Math.hypot(below.point[0], below.point[1]);
    state = fc.atRadius(state, floorRadius - Math.min(fc.EYE_HEIGHT, 0.5 * (floorRadius - radius + fc.EYE_HEIGHT)), omega);
  }
  function draw() {
    const viewQ = free.yaw || free.pitch ? fc.turn(state.q, free.yaw, free.pitch, 0) : state.q;
    const range = Math.hypot(state.r[0], state.r[1], state.r[2]);
    // The picture reaches from just before the nearest part to behind the whole scene, wherever the ship is.
    // Without a known surface, nothing is nearer than the bounding sphere.
    const nearest = surface ? surface.distance : Math.max(0, range - size.boundingRadius);
    const near = Math.max(Math.min(0.02, size.rotationalRadius * 1e-4), 0.3 * nearest);
    const far = 4 * (range + size.boundingRadius);
    viewer.flight.draw({ r: state.r, q: viewQ, hullAngle, near, far });
    const omega = spinning ? size.rotationRate : 0;
    const readouts = fc.readouts(state, Object.assign({}, scene, { rotationRate: omega }), { hullAngle, assist, surface, contact });
    readouts.habitat = fc.habitatData(scene);
    hud.update({ readouts, viewQ, fieldOfView: viewer.flight.fieldOfView, r: state.r, v: state.v, level, levels: levels.length, paused, spinning });
    if (guide.on) drawGuide(readouts);
  }

  // The guided approach: the step in work shows its targets with the present values. A step is done when all its
  // targets are met at once, then the next one is in work.
  function drawGuide(readouts) {
    const now = performance.now();
    if (now - guide.drawn < GUIDE_INTERVAL_MS) return;
    guide.drawn = now;
    const format = { length: formatLength, speed: formatSpeed };
    let check = null;
    if (guide.index < guide.steps.length) {
      check = fc.guideCheck(guide.steps[guide.index], readouts);
      if (check.met) {
        guide.index++;
        notify(guide.index < guide.steps.length ? 'Step ' + guide.index + ' is done.' : 'The approach is done: the ship rides along with the rim.');
        check = guide.index < guide.steps.length ? fc.guideCheck(guide.steps[guide.index], readouts) : null;
      }
    }
    const items = guide.steps.map((step, i) => {
      const done = i < guide.index, current = i === guide.index;
      const lines = [node('b', { text: step.title + (done ? ' ✓' : '') })];
      if (current) {
        lines.push(node('p', { text: step.hint }));
        lines.push(node('ul', {}, check.targets.map(target => {
          const range = target.min > 0 ? format[target.unit](target.min) + ' to ' + format[target.unit](target.max)
            : target.min < 0 ? 'within ±' + format[target.unit](target.max) : 'below ' + format[target.unit](target.max);
          return node('li', { class: target.met ? 'met' : '' }, [node('span', { text: target.label + ': ' + format[target.unit](target.value) }), node('small', { text: range })]);
        })));
      }
      return node('li', { class: done ? 'done' : current ? 'current' : '' }, lines);
    });
    if (guide.index >= guide.steps.length) items.push(node('li', { class: 'current finish' }, [node('b', { text: 'Done. The ship rides along with the rim.' })]));
    const key = items.map(item => item.textContent + item.className).join('|') + (check ? check.targets.map(t => t.met).join('') : '');
    if (key !== guide.shown) { guide.shown = key; guideList.replaceChildren(...items); }
  }

  // ---------- opening and closing ----------
  function openFlight(options) {
    if (open) return;
    open = true;
    scene = options.scene;
    size = fc.sceneSize(scene);
    levels = fc.throttleLevels(scene);
    margin = fc.contactMargin(scene);
    spinning = true;
    spinBox.checked = true;
    helperBox.checked = options.helper !== false;
    groundSelect.value = options.ground || 'plotHull';
    groundSelect.disabled = !hooks.setGround;
    title.textContent = 'Flight · ' + (options.name || 'habitat');
    hud.setName(options.name);
    startSelect.replaceChildren(...fc.namedStarts(scene).map(s => node('option', { value: s.id, text: s.name })), node('option', { value: 'custom', text: 'Custom' }));
    guide.steps = fc.guideSteps(scene);
    guide.on = false;
    guide.shown = '';
    setPanel(guidePanel, guideButton, false);
    let keysShown = window.innerWidth >= 900;
    try { const saved = localStorage.getItem('sh-flight-keys'); if (saved) keysShown = saved === '1'; } catch (e) { /* storage is optional */ }
    setPanel(keysPanel, keysButton, keysShown);
    setPanel(startPanel, startButton, false);
    if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) overlay.classList.add('touch');
    held.clear();
    drags.clear();

    // the rest of the page cannot be reached while the overlay covers it
    inerted = [...overlay.parentElement.children].filter(n => n !== overlay && !n.inert && n.tagName !== 'SCRIPT');
    for (const n of inerted) n.inert = true;
    document.documentElement.classList.add('flying');
    overlay.hidden = false;
    viewer.flight.enter(viewEl, { rotationalRadius: size.rotationalRadius, solarDistance: options.solarDistance });
    viewer.setVisible('helper', helperBox.checked);
    setStart(resolveStart(options.start));

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('blur', onBlur);
    document.addEventListener('pointerlockchange', onLockChange);
    document.addEventListener('fullscreenchange', onFullscreenChange);
    overlay.focus({ preventScroll: true });
    last = performance.now();
    raf = requestAnimationFrame(frame);
    draw();
  }
  function close() {
    if (!open) return;
    open = false;
    cancelAnimationFrame(raf);
    clearTimeout(noticeTimer);
    notice.hidden = true;
    window.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('keyup', onKeyUp, true);
    window.removeEventListener('blur', onBlur);
    document.removeEventListener('pointerlockchange', onLockChange);
    document.removeEventListener('fullscreenchange', onFullscreenChange);
    if (document.pointerLockElement === viewEl) document.exitPointerLock();
    if (document.fullscreenElement === overlay) document.exitFullscreen();
    locked = false;
    overlay.classList.remove('locked');
    held.clear();
    drags.clear();
    viewer.flight.leave();
    overlay.hidden = true;
    document.documentElement.classList.remove('flying');
    for (const n of inerted) n.inert = false;
    inerted = [];
    if (hooks.onClose) hooks.onClose();
  }

  return {
    open: openFlight,
    close,
    get isOpen() { return open; },
    // for the browser console and for tests of the page
    get state() { return state; },
    set state(next) { state = fc.createState(next); contact = false; },
    get start() { return start; },
    get paused() { return paused; },
    get hullAngle() { return hullAngle; },
    get assist() { return assist; },
    set assist(next) { setAssist(next); },
    get surface() { return surface; },
    get contact() { return contact; },
    get guideStep() { return guide.on ? guide.index : null; },
  };
}
