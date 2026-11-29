// The flight overlay of the playground: a ship flies to the habitat that
// the 3D view shows. The physics is flightcore.js, the picture is drawn by viewer.flight, the instruments by hud.js.
// This module holds the overlay, the input of keyboard, mouse and touch, the initial conditions, the panel of the
// ship's state, the assists, the cable to the axis, the contact with surfaces, the direction of view and the loop.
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
import { createHud, formatLength, formatSpeed, formatAcceleration, formatG } from './hud.js';
import { createSphere } from './sphere.js';

const MOUSE_TURN = 0.0022;     // radians per pixel of mouse movement
const KEY_TURN = 0.9;          // radians per second with the arrow keys
const ROLL_RATE = 1.0;         // radians per second with Q and E
const FREE_LOOK_LIMIT = 1.45;  // radians up and down while Alt is held
const MAX_FRAME_SECONDS = 0.25;   // a longer pause between pictures, e.g. a hidden tab, counts as this
const NOTICE_MS = 3500;
const IMPACT_SECONDS = 30;     // the warning before an impact looks this far ahead
const IMPACT_MIN_SPEED = 0.5;  // m/s against the surface: slower is a landing, not an impact
const IMPACT_TURN_STEP = 0.15; // rad the hull may turn within one piece of the search ahead
const RIDE_ANGLES = 24;        // a way in to a lower radius is clear if it is clear at this many angles around the axis
const RIDE_HEIGHTS = 30;       // heights tried on each side for a way in, in steps of RIDE_HEIGHT_STEP bounding radii
const RIDE_HEIGHT_STEP = 0.04;
const RIDE_SECONDS = 600;     // a way in that takes longer is not offered
const NARROW = { width: 1000, height: 640 };   // smaller windows open the flight with the panels folded
const STATE_INTERVAL_MS = 100;   // the panel of the ship's state is written ten times a second

// keys that are found by their character, wherever the keyboard layout puts them
const KEY_CODES = { ',': 'Comma', '.': 'Period', ' ': 'Space' };
const HOLD_KEYS = new Set(['KeyW', 'KeyS', 'KeyA', 'KeyD', 'KeyR', 'KeyF', 'KeyQ', 'KeyE', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']);
const ASSIST_KEYS = { KeyX: 'stop', KeyC: 'hold', KeyV: 'dock' };
const CONTACT_KEY = 'KeyT';
const ASSISTS = [
  ['stop', 'Brake', 'X', 'Brake: thrust against the motion until the ship stands still relative to the habitat (X)'],
  ['hold', 'Ride along', 'C', 'Ride along: thrust until the ship stands still against the turning hull, then keep the place. Thrust moves the ship as if the habitat stood still (C)'],
  ['dock', 'Dock', 'V', 'Dock: fly over the hull to where it meets the axis and stop there, or to the centre if no hull is on the axis (V)'],
];
const FACE_KEYS = { KeyN: 'prograde', KeyB: 'retrograde', KeyM: 'centre' };
const FACES = [
  ['prograde', 'Forward', 'N', 'Keep the nose along the motion relative to the habitat, until you turn the ship yourself. Again switches it off (N)'],
  ['retrograde', 'Backward', 'B', 'Keep the nose against the motion, so that thrust forward brakes, until you turn the ship yourself. Again switches it off (B)'],
  ['centre', 'Centre', 'M', 'Keep the nose on the centre of the habitat, until you turn the ship yourself. Again switches it off (M)'],
];
const KEY_REFERENCE = [
  ['Mouse', 'Turn the ship. Click into the view first.'],
  ['Arrow keys', 'Turn the ship'],
  ['Q E', 'Roll'],
  ['W S', 'Thrust forward, backward'],
  ['A D', 'Thrust left, right'],
  ['R F', 'Thrust up, down'],
  ['1 to 9, wheel', 'Throttle level. Or write the value in the panel Acceleration.'],
  ['Ctrl + wheel, pinch', 'Field of view: zoom in or out'],
  ['X', 'Assist: brake against the habitat'],
  ['C', 'Assist: ride along with the hull'],
  ['V', 'Assist: dock at the hub'],
  ['T', 'Contact or fly through the surfaces'],
  ['N B', 'Keep the nose along the motion, against it, until you turn the ship'],
  ['M', 'Keep the nose on the centre, until you turn the ship'],
  ['Alt', 'Hold to look around without turning the ship'],
  [', .', 'Time warp down, up'],
  ['Space', 'Pause'],
  ['Backspace', 'Back to the start'],
  ['Esc', 'Release the mouse. Again: close the flight.'],
];
const TOUCH_HOLD = [['KeyQ', 'Roll left', '⟲'], ['KeyW', 'Thrust forward', 'Fwd'], ['KeyE', 'Roll right', '⟳'], ['KeyR', 'Thrust up', 'Up'],
                    ['KeyA', 'Thrust left', 'Left'], ['KeyS', 'Thrust backward', 'Back'], ['KeyD', 'Thrust right', 'Right'], ['KeyF', 'Thrust down', 'Down']];
// the turning buttons of the controls panel, held like the arrow keys
const TURN_HOLD = [['ArrowUp', 'Turn up', '↑'], ['ArrowLeft', 'Turn left', '←'], ['ArrowDown', 'Turn down', '↓'], ['ArrowRight', 'Turn right', '→']];
// the field of view: the height of the picture in degrees, its limits and presets
const VIEW_PRESETS = [['Tele', 20, 'Three times closer than the eye'], ['Eye', 60, 'About as the eye sees a screen'], ['Wide', 90, 'More around, smaller']];
const VIEW_LIMITS = [1, 150];   // degrees of height: from far closer than the eye to very wide
const WIDTH_LIMIT = 170;   // degrees: the widest picture that can be asked for
const EYE_VIEW = 60;       // the zoom factor is against this height
const GROUNDS = [['plotHull', 'Hull'], ['plotFlatGround', 'Flat floors'], ['plotSpiralingGround', 'Spiral floors']];
const SURFACE_NAMES = { hull: 'hull', floors: 'floor', mirror: 'mirror', pv: 'photovoltaics', radiator: 'radiator' };
// the coordinates and frames of the panels, and how they name the numbers of position, velocity and acceleration
const COORDS = [['cartesian', 'Cartesian', 'x, y, z: z points to the Sun, x and y lie in the rotation plane'],
                ['cylindrical', 'Cylindrical', 'Radius, angle and height about the rotation axis; velocity and acceleration as radial (outward), tangential (along the rotation) and axial (to the Sun) at the place of the ship']];
const ROTATIONS = [['inertial', 'Inertial', 'The frame that does not rotate. The centre of the habitat is at rest in it.'],
                   ['corotating', 'Co-rotating', 'The frame that turns with the hull: x and the angle are counted from the hull, the velocity is the one against the hull. A ship at rest in it needs Ride along, or it flies off along the tangent. The acceleration is the one the crew feels in either frame.']];
const FIELD_NAMES = {
  cartesian: { position: ['x', 'y', 'z'], velocity: ['vx', 'vy', 'vz'], acceleration: ['ax', 'ay', 'az'] },
  cylindrical: { position: ['radius', 'angle', 'height'], velocity: ['radial', 'tangential', 'axial'], acceleration: ['radial', 'tangential', 'axial'] },
};
// the fourth field of each panel: the length of the vector
const TOTAL_NAMES = { position: 'distance', velocity: 'speed', acceleration: 'total' };
const TOTAL_TITLES = {
  position: 'Distance to the centre. A new value moves the ship along the same direction from the centre.',
  velocity: 'Speed in the frame of the panels. A new value keeps the direction of the motion, or takes that of the nose if the ship is at rest.',
  acceleration: 'The acceleration the thrusters give. A new value keeps its direction, or takes that of the nose; the thrust then stays set.',
};
const KEYS = ['position', 'velocity', 'acceleration'];
const UNITS = { position: { cartesian: 'm', cylindrical: 'm, °, m' }, velocity: 'm/s', acceleration: 'm/s²' };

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
// what an input field holds: a number with a decimal point or comma, or NaN
const parseField = text => (text.trim() === '' ? NaN : Number(text.trim().replace(',', '.')));

/** Two or more buttons of which one is pressed: [[value, text, title]]. onChange(value) when the pilot picks one. */
function toggle(choices, label, onChange) {
  const el = node('div', { class: 'ftoggle', role: 'group', 'aria-label': label });
  const buttons = choices.map(([value, text, title]) => {
    const b = button(text, title);
    b.setAttribute('aria-pressed', 'false');
    b.addEventListener('click', () => { if (current !== value) { set(value); onChange(value); } });
    el.append(b);
    return [value, b];
  });
  let current = null;
  function set(value) {
    current = value;
    for (const [v, b] of buttons) b.setAttribute('aria-pressed', String(v === value));
  }
  return { el, set, get value() { return current; } };
}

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
  const keysButton = button('Controls', 'Show or hide the controls: buttons to fly the ship with mouse or touch, or the list of keys');
  const panelsButton = button('Panels', 'Show or hide the panels on the left: the start, and the place, motion and acceleration of the ship');
  const viewReadout = button('', 'Field of view: the angles of the height and the width of the picture. Click to change them; Ctrl + wheel or a pinch zooms.', 'flight-fov');
  const groundSelect = node('select', { class: 'fselect', 'aria-label': 'What the view shows of the habitat', title: 'Hull, or the floors inside it for a flight inside' },
    GROUNDS.map(([value, text]) => node('option', { value, text })));
  const spinBox = node('input', { type: 'checkbox' });
  const contactToggle = toggle([['on', 'Contact', 'The ship holds on to the surfaces it touches'], ['off', 'Fly through', 'The ship flies through the surfaces']],
    'Surfaces', value => setContact(value === 'on'));
  const helperBox = node('input', { type: 'checkbox' });
  const fullButton = button('Full screen');
  const closeButton = button('Close', 'Back to the workbench (Esc)', 'strong');
  const bar = node('div', { class: 'flight-bar' }, [title, viewReadout, panelsButton, keysButton, groundSelect,
    node('label', { class: 'fcheck', title: 'Whether the habitat rotates' }, [spinBox, 'Rotation']),
    contactToggle.el,
    node('label', { class: 'fcheck', title: 'Rotation axis and co-rotation limit' }, [helperBox, 'Axis lines']),
    fullButton, closeButton]);

  // The panels on the left: the start and the frame of the panels, then place, motion and acceleration, each with
  // a globe beside the three numbers of its vector in that frame.
  const startSelect = node('select', { class: 'fselect', 'aria-label': 'Start', title: 'Where the flight starts, and how fast' });
  const restartButton = button('Restart', 'Back to the start (Backspace)');
  const keepButton = button('Set start', 'Make the place and motion of now the start, with the assist that is on');
  const linkButton = button('Copy link', 'A link that opens this model in this flight, at its start');
  const coordsToggle = toggle(COORDS, 'Coordinates of the panels', value => { coords = value; showFrame(); });
  const rotationToggle = toggle(ROTATIONS, 'Frame of the panels', value => { corotating = value === 'corotating'; showFrame(); });
  const framePanel = node('div', { class: 'hud-panel flight-frame' }, [
    node('div', { class: 'flight-state-start' }, [startSelect, restartButton, keepButton, linkButton]),
    node('div', { class: 'flight-frame-row' }, [coordsToggle.el, rotationToggle.el]),
  ]);
  const fields = {}, fieldNames = {}, units = {};
  // a globe beside four fields the pilot can change: three components and the length of the vector. The unit
  // stands in the title of the panel.
  function vectorHead(key, globe, panel) {
    fields[key] = [];
    fieldNames[key] = [];
    units[key] = node('span', { class: 'unit' });
    panel.querySelector('h3').append(units[key]);
    const rows = [0, 1, 2, 3].map(i => {
      const cell = node('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', spellcheck: 'false' });
      const name = node('span');
      fields[key].push(cell);
      fieldNames[key].push(name);
      return node('label', i === 3 ? { class: 'total', title: TOTAL_TITLES[key] } : {}, [name, cell]);
    });
    return node('div', { class: 'flight-head' }, [globe.el, node('div', { class: 'flight-fields' }, rows)]);
  }
  const placeGlobe = createSphere({ title: 'Ship: where the ship is, seen from the centre of the habitat. View: where the eye looks. Hollow: on the far side of the globe.' });
  const motionGlobe = createSphere({ title: 'Motion: where the ship moves, in the frame chosen. Nose: where the nose points. Hollow: on the far side of the globe.' });
  const accelerationGlobe = createSphere({ title: 'Thrust: the acceleration the thrusters give (the cable pull is extra). Nose: where the nose points. Hollow: on the far side of the globe.' });
  const throttleLevel = node('span', { class: 'flight-throttle-level' });
  const throttleInput = node('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Throttle in metres per second squared' });
  const throttleG = node('span', { class: 'flight-throttle-g' });
  const cableBox = node('input', { type: 'checkbox' });
  const cableInput = node('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Length of the cable in metres' });
  const setOffButton = button('Set thrust off', 'Stop the thrust set in this panel', 'flight-set-off');
  setOffButton.hidden = true;
  const { place: placePanel, motion: motionPanel, acceleration: accelerationPanel } = hud.panels;
  placePanel.insertBefore(vectorHead('position', placeGlobe, placePanel), placePanel.rows);
  motionPanel.insertBefore(vectorHead('velocity', motionGlobe, motionPanel), motionPanel.rows);
  accelerationPanel.insertBefore(vectorHead('acceleration', accelerationGlobe, accelerationPanel), accelerationPanel.rows);
  accelerationPanel.querySelector('h3').insertBefore(setOffButton, units.acceleration);
  accelerationPanel.insertBefore(node('div', { class: 'flight-state-line', title: 'The acceleration the thrusters give, by hand and for the assists. Keys 1 to 9 and the wheel pick a level; a value written here is used until a level is picked again. More than 3 g is beyond crew comfort.' },
    [node('span', { text: 'Throttle' }), node('span', { class: 'flight-throttle' }, [throttleLevel, throttleInput, node('span', { class: 'unit', text: 'm/s²' }), throttleG])]), accelerationPanel.rows);
  const cableStatus = node('output', { class: 'flight-cable-status' });
  accelerationPanel.append(node('div', { class: 'flight-state-line', title: 'A cable from the ship to a ring that slides freely along the rotation axis. It keeps the ship within its length of the axis; its pull towards the axis is part of the acceleration the crew feels.' },
    [node('label', { class: 'fcheck' }, [cableBox, 'Cable to axis']), node('span', { class: 'flight-cable-length' }, [cableInput, ' m', cableStatus])]));
  for (const panel of [placePanel, motionPanel, accelerationPanel]) panel.classList.add('flight-state');
  // under each globe, on a line of its own: the angle between its two directions
  const angleLine = (panel, name, title) => {
    const value = node('output');
    panel.insertBefore(node('div', { class: 'flight-state-line flight-angle', title }, [node('span', { text: name }), value]), panel.querySelector('.flight-head').nextSibling);
    return value;
  };
  const angles = {
    place: angleLine(placePanel, 'View to centre', 'The angle between where the eye looks and the centre of the habitat'),
    motion: angleLine(motionPanel, 'Nose to motion', 'The angle between the nose and the motion, in the frame of the panels: 0° flying nose first, 180° tail first'),
    acceleration: angleLine(accelerationPanel, 'Nose to thrust', 'The angle between the nose and the thrust: 0° thrusting forward, 180° backward'),
  };

  // The controls on the right: buttons for everything the keys do that is not elsewhere on the screen, or the list
  // of keys. Each button shows its key, so the buttons also teach the keyboard.
  const keyList = node('dl', { class: 'flight-keylist' });
  for (const [keys, what] of KEY_REFERENCE) keyList.append(node('dt', { text: keys }), node('dd', { text: what }));
  const holdButton = ([code, label, text], key) => {
    const b = button(text, label + (key ? ' (' + key + ')' : ''));
    if (key) b.append(node('kbd', { text: key }));
    b.setAttribute('aria-label', label);
    b.dataset.hold = code;
    return b;
  };
  const tapButton = (text, title, key, action) => {
    const b = button(text, title + (key ? ' (' + key + ')' : ''));
    if (key) b.append(node('kbd', { text: key }));
    b.addEventListener('click', action);
    return b;
  };
  const section = (name, note, ...content) => node('div', { class: 'flight-controls-section' },
    [node('div', { class: 'flight-controls-name' }, [node('span', { text: name }), note ? node('small', { text: note }) : '']), ...content]);
  // thrust and roll as the keys lie: Q W E R over A S D F
  const thrustPad = node('div', { class: 'flight-pad' }, TOUCH_HOLD.map(entry => holdButton(entry, entry[0].replace('Key', ''))));
  const turnPad = node('div', { class: 'flight-turn' }, TURN_HOLD.map(entry => holdButton(entry, null)));
  const throttleSlider = node('input', { type: 'range', min: '0', max: '8', step: '1', 'aria-label': 'Throttle level' });
  const throttleSliderText = node('output', { class: 'flight-slider-text' });
  const fovHeight = node('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Field of view, height in degrees' });
  const fovWidth = node('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Field of view, width in degrees' });
  const fovZoom = node('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Zoom factor',
    title: 'How much closer things look than with a height of 60°: 0.15 (150°) to 66 (1°)' });
  const presetButtons = VIEW_PRESETS.map(([text, degrees, what]) => {
    const b = tapButton(text + ' ' + degrees + '°', what, null, () => setFieldOfView(degrees));
    b.setAttribute('aria-pressed', 'false');
    b.dataset.degrees = degrees;
    return b;
  });
  const pauseButton = tapButton('Pause', 'Pause or go on', 'Space', () => togglePause());
  const buttonsView = node('div', { class: 'flight-controls' }, [
    section('Thrust', 'hold', thrustPad),
    section('Turn', 'hold, or drag the view; tap a marker to face it', turnPad),
    section('Throttle', null, node('div', { class: 'flight-controls-row' }, [throttleSlider, throttleSliderText])),
    section('View', 'height × width', node('div', { class: 'flight-controls-row flight-fov-row' }, [fovHeight, '° ×', fovWidth, '°', node('span', { class: 'flight-fov-zoom' }, ['zoom ×', fovZoom])]),
      node('div', { class: 'flight-controls-row' }, presetButtons)),
    section('Time', null, node('div', { class: 'flight-controls-row' }, [
      tapButton('Warp −', 'Time warp down', ',', () => warpStep(-1)), tapButton('Warp +', 'Time warp up', '.', () => warpStep(1)), pauseButton,
      tapButton('Restart', 'Back to the start', '⌫', () => restart())])),
  ]);
  const controlsMode = toggle([['buttons', 'Buttons', 'Buttons to fly the ship with mouse or touch'], ['keys', 'Keys', 'The keys of the keyboard']], 'Controls', value => setControlsMode(value, true));
  const keysPanel = node('div', { class: 'flight-panel flight-keys' }, [node('div', { class: 'flight-controls-head' }, [node('h3', { text: 'Controls' }), controlsMode.el]), buttonsView, keyList]);
  const side = node('div', { class: 'flight-side' }, [keysPanel]);
  function setControlsMode(mode, save) {
    controlsMode.set(mode);
    buttonsView.hidden = mode !== 'buttons';
    keyList.hidden = mode !== 'keys';
    if (save) try { localStorage.setItem('sh-flight-controls', mode); } catch (e) { /* storage is optional */ }
  }
  throttleSlider.addEventListener('input', () => setLevel(Number(throttleSlider.value)));

  const notice = node('div', { class: 'flight-notice', role: 'status', hidden: '' });
  // while the ship holds on to a surface: what it touches, and the way to fly on through it
  const flyThroughButton = button('Fly through ', 'Let go of the surface and fly on through it, with the velocity the ship had when it touched (T)', 'strong');
  flyThroughButton.append(node('kbd', { text: 'T' }));
  flyThroughButton.addEventListener('click', () => setContact(false));
  const contactText = node('span');
  const contactPrompt = node('div', { class: 'flight-contact', hidden: '' }, [contactText, flyThroughButton]);
  const hint = node('div', { class: 'flight-hint' });
  // the warning before the ship strikes a surface while it coasts
  const impactText = node('span');
  const impactBrake = button('Brake ', 'Thrust against the motion until the ship stands still relative to the habitat (X)', 'strong');
  impactBrake.append(node('kbd', { text: 'X' }));
  impactBrake.addEventListener('click', () => chooseAssist('stop'));
  const impactWarning = node('div', { class: 'flight-impact', hidden: '', role: 'alert' }, [impactText, impactBrake]);
  // the card of the first flight: what to press, shown once
  const introButton = button('Fly', 'Close this card and fly', 'strong');
  const introList = node('dl', { class: 'flight-intro-keys' });
  for (const [keys, what] of [['Mouse, arrow keys', 'Turn the ship. Click into the view first to steer with the mouse.'], ['W  S', 'Thrust forward, backward'],
    ['X', 'Brake: stand still relative to the habitat'], ['M', 'Keep the nose on the habitat'], ['V', 'Dock: let the ship fly in by itself'], ['Esc', 'Release the mouse, then close the flight']]) {
    introList.append(node('dt', { text: keys }), node('dd', { text: what }));
  }
  const intro = node('div', { class: 'flight-intro', hidden: '', role: 'dialog', 'aria-label': 'Your first flight' }, [
    node('strong', { text: 'Your first flight' }),
    node('p', { text: 'The ship coasts towards the habitat. Nothing happens until you thrust or pick an assist; the Controls list all keys.' }),
    introList, introButton]);
  // While the mouse steers the ship (pointer lock) the pointer is gone: a large notice says how to get it back, then
  // it shrinks to a small one that stays as long as the mouse steers.
  const lockNotice = node('div', { class: 'flight-lock', hidden: '', role: 'status' },
    [node('strong', { text: 'The mouse steers the ship' }), node('span', {}, ['Press ', node('kbd', { text: 'Esc' }), ' to get the pointer back'])]);
  let lockTimer = 0;
  // Ride along, when the throttle cannot hold the ship against the spin: set the throttle to what is needed, hold
  // the ship with a cable to the axis, or try anyway (the ship drifts outward)
  const rideText = node('span');
  const rideThrottleButton = button('', 'Set the throttle to what riding along needs here, and a little more for the braking', 'strong');
  const rideCableButton = button('', 'Attach a cable to the axis, as long as the ship is far from it: it holds the ship, the thrusters only brake');
  const rideLowerButton = button('', 'Fly in to where the throttle can hold the ship, by a way clear of the habitat, and ride along there');
  const rideAnywayButton = button('Try anyway', 'Ride along with this throttle: the ship cannot keep its place and drifts outward');
  const rideCancelButton = button('Cancel', 'Leave Ride along off');
  const ridePrompt = node('div', { class: 'flight-contact flight-ride', hidden: '', role: 'alertdialog', 'aria-label': 'Ride along needs more thrust' },
    [rideText, node('span', { class: 'flight-ride-choices' }, [rideThrottleButton, rideLowerButton, rideCableButton, rideAnywayButton, rideCancelButton])]);

  // the assists: one may be on at a time
  const assistButtons = {};
  const assistBar = node('div', { class: 'flight-assists', role: 'group', 'aria-label': 'Assists' }, [node('span', { text: 'Assist' }),
    ...ASSISTS.map(([id, text, key, what]) => {
      const b = button(text + ' ', what);
      b.append(node('kbd', { text: key }));
      b.setAttribute('aria-pressed', 'false');
      b.addEventListener('click', () => chooseAssist(id));
      assistButtons[id] = b;
      return b;
    })]);
  const faceButtons = {};
  const viewBar = node('div', { class: 'flight-assists flight-views', role: 'group', 'aria-label': 'Turn the nose' }, [node('span', { text: 'Face' }),
    ...FACES.map(([id, text, key, what]) => {
      const b = button(text + ' ', what);
      b.append(node('kbd', { text: key }));
      faceButtons[id] = b;
      b.setAttribute('aria-pressed', 'false');
      b.addEventListener('click', () => face(id));
      return b;
    })]);
  const lower = node('div', { class: 'flight-lower' }, [assistBar, viewBar]);

  overlay.replaceChildren(viewEl, hudEl, bar, side, notice, contactPrompt, ridePrompt, impactWarning, lower, hint, lockNotice, intro);
  // a tap on a marker in the picture turns the nose to it
  hud.onMarker = id => face(id);
  hud.left.prepend(framePanel);

  // ---------- the flight ----------
  let scene = null, size = null, levels = [], level = fc.DEFAULT_THROTTLE_LEVEL, margin = 0.5;
  let start = null;          // {id, name, frame, position, velocity, assist, look}
  let state = null, hullAngle = 0, paused = false, spinning = true;
  let assist = null;         // 'stop', 'hold', 'dock' or none
  let dock = null;           // the plan of the dock assist, renewed every picture while it is on
  let docked = false;        // the dock assist has arrived, for the notice
  let facing = null;         // 'prograde', 'retrograde' or 'centre': the nose is kept there until the pilot turns the ship
  let impactChecked = -Infinity;   // when the way ahead was last searched for a surface
  let cable = null;          // {length} of the cable to the axis, or none
  let contactOn = true;      // whether the ship holds on to surfaces or flies through them
  let touched = null;        // {v, hullAngle, corotating}: the velocity of the ship when it touched the surface it holds on to
  let coords = 'cartesian', corotating = false;   // the frame of the panels, of the heading markers and of Face
  const limit = 'throttle';  // Ride along and Dock thrust within the throttle; what more they need is asked for
  let rideAsk = null;        // {needs}: Ride along waits for the pilot to choose, the throttle being too low
  let rideIn = null;         // {radius, waypoints}: Ride along on its way in to a radius where the throttle holds the ship
  let customThrottle = null; // a throttle written in the panel, in m/s2, or none: the level
  let lastReadouts = null;
  let viewQ = [0, 0, 0, 1];  // the orientation of the eye in the last picture
  let stateDrawn = -Infinity;
  let surface = null;        // the nearest surface, from the viewer
  let contact = false;       // the ship holds on to it
  let settle = false;        // the start inside the hull still has to be let down to the floor below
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
    contactPrompt.hidden = !contact;
    if (contact) contactText.textContent = 'Holding on to the ' + ((surface && SURFACE_NAMES[surface.group]) || 'surface') + '. Thrust away to leave it, or';
    hint.textContent = paused ? 'Paused. Space goes on.'
      : locked ? 'Esc releases the mouse.'
      : touching ? 'Drag the view to look around.'
      : 'Click into the view to steer with the mouse, or drag it. Esc closes the flight.';
  }
  // An assist the pilot picks: again the one that is on switches it off. Ride along first checks whether the
  // throttle can hold the ship against the spin, and asks if not.
  function chooseAssist(id) {
    askRide(null);
    if (assist === id) { setAssist(null); return; }
    if (id === 'hold' && rideNeeds() !== null) { setAssist(null); askRide({ needs: rideNeeds() }); return; }
    setAssist(id);
  }
  // what riding along needs here, if the throttle does not give it; else null
  function rideNeeds() {
    const needs = fc.rideAlongNeeds(state, omegaNow(), cable);
    return needs > throttleNow() * (1 + 1e-9) ? needs : null;
  }
  // a throttle a little above what is needed, rounded up to three digits
  const throttleFor = needs => { const x = needs * 1.1, unit = Math.pow(10, Math.floor(Math.log10(x)) - 2); return Number((Math.ceil(x / unit) * unit).toPrecision(3)); };
  // While it asks, the flight is paused.
  let pausedBeforeAsk = false;
  function askRide(ask) {
    if (ask && !rideAsk) { pausedBeforeAsk = paused; paused = true; }
    else if (!ask && rideAsk) paused = pausedBeforeAsk;
    rideAsk = ask;
    ridePrompt.hidden = !ask;
    updateHint();
    hud.refresh();
    if (!ask) return;
    const radius = Math.hypot(state.r[0], state.r[1]);
    rideText.textContent = 'Riding along ' + formatLength(radius) + ' from the axis needs ' + formatAcceleration(ask.needs) + ' (' + formatG(ask.needs / fc.STANDARD_GRAVITY)
      + '); the throttle gives ' + formatAcceleration(throttleNow()) + '.';
    rideThrottleButton.textContent = 'Throttle ' + fieldText(throttleFor(ask.needs)) + ' m/s²';
    // the largest radius the throttle can hold, and a way in to it that the habitat leaves free
    const lower = fc.rideRadius(throttleNow(), omegaNow());
    ask.lower = lower < radius ? planRideIn(lower) : null;
    rideLowerButton.hidden = !ask.lower;
    if (ask.lower) {
      rideLowerButton.textContent = 'Ride at ' + formatLength(lower) + ' from the axis';
      rideText.textContent += ' Within it the ship can ride at most ' + formatLength(lower) + ' from the axis.';
    }
    rideCableButton.textContent = (cable ? 'Shorten cable to ' : 'Cable to axis, ') + formatLength(radius);
  }
  rideThrottleButton.addEventListener('click', () => {
    if (!rideAsk) return;
    customThrottle = throttleFor(rideAsk.needs);
    throttleInput.classList.remove('invalid');
    askRide(null);
    setAssist('hold');
    notify('Throttle ' + formatAcceleration(customThrottle) + ': Ride along holds the ship.');
  });
  rideCableButton.addEventListener('click', () => {
    if (!rideAsk) return;
    const radius = Math.hypot(state.r[0], state.r[1]);
    cable = { length: radius };
    cableBox.checked = true;
    cableInput.disabled = false;
    cableInput.classList.remove('invalid');
    cableInput.value = fieldText(radius);
    askRide(null);
    setAssist('hold');
    notify('Cable of ' + formatLength(radius) + ' to the axis: it holds the ship, the thrusters brake.');
  });
  rideLowerButton.addEventListener('click', () => {
    if (!rideAsk || !rideAsk.lower) return;
    const plan = rideAsk.lower;
    askRide(null);
    setAssist('hold');
    rideIn = plan;
    notify('Ride along: the ship flies in to ' + formatLength(plan.radius) + ' from the axis, then rides along there.');
  });
  rideAnywayButton.addEventListener('click', () => { askRide(null); setAssist('hold'); notify('Ride along within the throttle: the ship drifts outward.'); });
  // A way in to the radius `to`: straight in at the height of the ship if that is clear, else first along the axis
  // to the nearest height from which it is. On the way the ship does not turn with the hull, so the parts that turn
  // sweep round it: a piece of the way is clear when the whole circle around the axis is free at every point of it
  // (tested as RIDE_ANGLES chords, at points RIDE_HEIGHT_STEP bounding radii apart), and the piece itself is free
  // at RIDE_ANGLES angles. A plate that holds the axis, like the radiator, is only found by the circles. Null if no
  // height is clear.
  function planRideIn(to) {
    const from = Math.hypot(state.r[0], state.r[1]), height = state.r[2];
    const tolerance = fc.DOCK_TOLERANCE * size.rotationalRadius + margin;
    const at = (r, k, z) => [r * Math.cos(2 * Math.PI * k / RIDE_ANGLES), r * Math.sin(2 * Math.PI * k / RIDE_ANGLES), z];
    const rings = new Map();
    const ring = (r, z) => {
      const key = r.toFixed(3) + '/' + z.toFixed(3);
      if (!rings.has(key)) {
        let free = true;
        for (let k = 0; k < RIDE_ANGLES && free; k++) free = !viewer.flight.hit(at(r, k, z), at(r, k + 1, z), hullAngle, hullAngle);
        rings.set(key, free);
      }
      return rings.get(key);
    };
    const clear = (r1, z1, r2, z2) => {
      const n = Math.max(2, Math.ceil(Math.hypot(r2 - r1, z2 - z1) / (RIDE_HEIGHT_STEP * size.boundingRadius)));
      for (let i = 0; i <= n; i++) if (!ring(r1 + (r2 - r1) * i / n, z1 + (z2 - z1) * i / n)) return false;
      for (let k = 0; k < RIDE_ANGLES; k++) if (viewer.flight.hit(at(r1, k, z1), at(r2, k, z2), hullAngle, hullAngle)) return false;
      return true;
    };
    const first = height >= 0 ? 1 : -1;
    for (let n = 0; n <= RIDE_HEIGHTS; n++) {
      for (const side of n === 0 ? [0] : [first, -first]) {
        const z = height + side * n * RIDE_HEIGHT_STEP * size.boundingRadius;
        if (n > 0 && !clear(from, height, from, z)) continue;
        if (!clear(from, z, to, z)) continue;
        const waypoints = n === 0 ? [{ radius: to, height }] : [{ radius: from, height: z }, { radius: to, height: z }];
        const plan = { radius: to, waypoints, tolerance };
        if (fliesClear(plan)) return plan;
      }
    }
    return null;
  }
  // The way in flown ahead with the physics of the flight, picture by picture: braking the speed around the axis
  // carries the ship wide of the planned way, so that part is tested too, against the parts as they turn. False if
  // the ship would meet a surface, or not arrive within RIDE_SECONDS.
  function fliesClear(plan) {
    const omega = omegaNow(), frameSeconds = 1 / 60, testEvery = 10;
    const waypoints = plan.waypoints.map(w => Object.assign({}, w));
    let s = Object.assign({}, state, { thrust: [0, 0, 0], warp: 1 }), angle = hullAngle, from = s.r, fromAngle = angle;
    for (let i = 1; s.t - state.t < RIDE_SECONDS; i++) {
      const before = s.t;
      s = fc.advance(s, frameSeconds, { scene, assist: 'hold', rotationRate: omega, dock: { ride: waypoints[0] }, limit, cable });
      angle += omega * (s.t - before);
      const radius = Math.hypot(s.r[0], s.r[1]);
      const arrived = Math.hypot(radius - waypoints[0].radius, s.r[2] - waypoints[0].height) <= plan.tolerance;
      if (i % testEvery === 0 || arrived) {
        if (contactOn && viewer.flight.hit(from, s.r, fromAngle, angle)) return false;
        from = s.r;
        fromAngle = angle;
      }
      if (arrived) { waypoints.shift(); if (!waypoints.length) return true; }
    }
    return false;
  }
  // On the way in: the next waypoint once the ship is there; at the last, the ordinary Ride along takes over
  function followRideIn() {
    const radius = Math.hypot(state.r[0], state.r[1]);
    const next = rideIn.waypoints[0];
    if (Math.hypot(radius - next.radius, state.r[2] - next.height) > rideIn.tolerance) return;
    rideIn.waypoints.shift();
    if (rideIn.waypoints.length) return;
    notify('Riding along ' + formatLength(rideIn.radius) + ' from the axis.');
    rideIn = null;
  }
  const ridePlan = () => (assist === 'hold' && rideIn ? { ride: rideIn.waypoints[0] } : dock);
  rideCancelButton.addEventListener('click', () => askRide(null));
  function setAssist(next) {
    assist = fc.ASSISTS.includes(next) ? next : null;
    rideIn = null;
    if (assist) setThrustTo(null);
    for (const [id, b] of Object.entries(assistButtons)) b.setAttribute('aria-pressed', String(id === assist));
    docked = false;
    if (assist === 'dock') planDock();
    hud.refresh();
  }
  // the velocity that the heading markers, the motion globe and Face use: the inertial one, or against the hull
  const omegaNow = () => (spinning ? size.rotationRate : 0);
  const shownVelocity = () => {
    const w = corotating ? omegaNow() : 0;
    return [state.v[0] + w * state.r[1], state.v[1] - w * state.r[0], state.v[2]];
  };
  // Where the nose is kept for Forward, Backward and Centre: along the motion (in the frame of the panels), against
  // it, or to the centre. Null where there is no direction: the ship stands still, or is at the centre.
  function faceDirection(id) {
    const v = shownVelocity();
    const direction = id === 'centre' ? state.r.map(x => -x) : id === 'retrograde' ? v.map(x => -x) : v;
    return Math.hypot(...direction) > (id === 'centre' ? margin : 1e-6) ? direction : null;
  }
  const noseTo = direction => fc.lookAt(state.r, state.r.map((x, i) => x + direction[i]), fc.rotate(state.q, [0, 1, 0]));
  // Turns the nose along the motion, against it or to the centre, keeping the ship's up as far as it can, and keeps it
  // there: every picture turns the nose again, until the pilot turns the ship by mouse, keys or buttons, or picks the
  // same button again.
  function face(id) {
    if (facing === id) { setFacing(null); return; }
    setFacing(null);
    const direction = faceDirection(id);
    if (!direction) {
      notify(id === 'centre' ? 'The ship is at the centre.' : corotating ? 'The ship does not move against the hull.' : 'The ship does not move relative to the habitat.');
      return;
    }
    state = Object.assign({}, state, { q: noseTo(direction) });
    free.yaw = free.pitch = look.yaw = look.pitch = 0;
    stateDrawn = -Infinity;
    setFacing(id);
  }
  function setFacing(next) {
    facing = next;
    for (const [id, b] of Object.entries(faceButtons)) b.setAttribute('aria-pressed', String(id === facing));
  }
  // Keeps the nose where Face set it. Forward and Backward end when the motion turns round in one picture, as when
  // braking stops the ship: following it would flip the nose and thrust on.
  function keepFacing() {
    if (!facing) return;
    const direction = faceDirection(facing);
    if (!direction) return;
    const nose = fc.rotate(state.q, [0, 0, -1]);
    if (facing !== 'centre' && direction[0] * nose[0] + direction[1] * nose[1] + direction[2] * nose[2] < 0) {
      notify((facing === 'prograde' ? 'Forward' : 'Backward') + ' is off: the motion turned round.');
      setFacing(null);
      return;
    }
    state = Object.assign({}, state, { q: noseTo(direction) });
  }
  // Where the hull meets the axis, on the side of the Sun and on the other: the first hull or floor that a ray
  // along the axis from outside meets. Without one the dock assist flies to the centre.
  function planDock() {
    const far = 3 * size.boundingRadius;
    const groups = ['hull', 'floors'];
    const top = viewer.flight.hit([0, 0, far], [0, 0, 0], hullAngle, hullAngle, groups);
    const bottom = viewer.flight.hit([0, 0, -far], [0, 0, 0], hullAngle, hullAngle, groups);
    dock = fc.dockPlan(scene, { top: top ? top.point[2] : null, bottom: bottom ? bottom.point[2] : null }, margin);
  }

  // the start to use for what a link or the caller asks for
  function resolveStart(wanted) {
    const named = fc.namedStarts(scene);
    const numbers = a => Array.isArray(a) && a.length === 3 && a.every(x => typeof x === 'number' && isFinite(x));
    if (wanted && wanted.id === 'custom' && numbers(wanted.position) && numbers(wanted.velocity)) {
      if (wanted.assist === 'match') wanted = Object.assign({}, wanted, { assist: 'hold' });   // links of before the two were one
      return { id: 'custom', name: 'Custom', frame: wanted.frame === 'rotating' ? 'rotating' : 'inertial', position: wanted.position.slice(),
               velocity: wanted.velocity.slice(), assist: fc.ASSISTS.includes(wanted.assist) ? wanted.assist : null, look: wanted.look === 'along' ? 'along' : 'centre' };
    }
    return named.find(s => wanted && s.id === wanted.id) || named[0];
  }
  function showStart() {
    startSelect.value = start.id;
  }
  function restart() {
    askRide(null);
    rideIn = null;
    state = fc.initialState(start, scene);
    level = fc.DEFAULT_THROTTLE_LEVEL;
    customThrottle = null;
    hullAngle = 0;
    paused = false;
    contact = false;
    touched = null;
    surface = null;
    free.yaw = free.pitch = look.yaw = look.pitch = 0;
    // riding along beside the rim or above a floor gets the throttle it needs, a little more, so the ship keeps its place
    setFacing(null);
    if (start.assist === 'hold' && rideNeeds() !== null) {
      customThrottle = throttleFor(rideNeeds());
      notify('Throttle ' + formatAcceleration(customThrottle) + ': enough for Ride along to hold the ship here.');
    }
    setAssist(start.assist);
    settle = start.look === 'along';
    stateDrawn = -Infinity;
    updateHint();
    reportStart();
  }
  function reportStart() {
    if (!hooks.onStart) return;
    hooks.onStart(start.id === 'custom'
      ? { id: 'custom', frame: start.frame, position: start.position.slice(), velocity: start.velocity.slice(), assist: start.assist, look: start.look }
      : { id: start.id });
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
  restartButton.addEventListener('click', () => restart());
  // the place and motion of now become the start, written in the coordinates of the panel; the flight goes on
  keepButton.addEventListener('click', () => {
    const frame = corotating ? 'rotating' : 'inertial';   // the frames a start knows
    const written = fc.describeState(state, frame, omegaNow(), hullAngle);
    const rounded = v => v.map(x => (Math.abs(x) < 1e-6 ? 0 : Number(x.toPrecision(9))));
    start = custom({ frame, position: rounded(written.position), velocity: rounded(written.velocity), assist, look: 'centre' });
    showStart();
    reportStart();
    notify('This place and motion are the start now' + (assist ? ', with the assist on.' : '.'));
  });
  linkButton.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(hooks.link ? hooks.link() : location.href);
      notify('Link to this flight copied.');
    } catch (error) {
      notify('Copying is not allowed here. The address bar holds the link.');
    }
  });

  // ---------- the panels of place, motion and acceleration ----------
  function showFrame() {
    coordsToggle.set(coords);
    rotationToggle.set(corotating ? 'corotating' : 'inertial');
    for (const key of KEYS) {
      fields[key].forEach((cell, i) => {
        const name = i === 3 ? TOTAL_NAMES[key] : FIELD_NAMES[coords][key][i];
        cell.setAttribute('aria-label', name);
        cell.classList.remove('invalid');
        fieldNames[key][i].textContent = name;
      });
      units[key].textContent = typeof UNITS[key] === 'string' ? UNITS[key] : UNITS[key][coords];
    }
    units.velocity.textContent += corotating ? ', against the hull' : ', inertial';
    const cartesian = corotating ? ['x′', 'y′', 'z'] : ['x', 'y', 'z'];
    placeGlobe.setAxes(coords === 'cylindrical' ? ['0°', '90°', 'Sun'] : cartesian);
    for (const globe of [motionGlobe, accelerationGlobe]) globe.setAxes(coords === 'cylindrical' ? ['out', 'along', 'Sun'] : cartesian);
    stateDrawn = -Infinity;
    hud.refresh();
  }
  // a number of the panels, with rounding leftovers written as zero
  const liveText = x => fieldText(Math.abs(x) < 1e-6 ? 0 : x);
  const throttleNow = () => (customThrottle !== null ? customThrottle : levels[level]);
  function drawState(force) {
    const now = performance.now();
    if (!force && now - stateDrawn < STATE_INTERVAL_MS) return;
    stateDrawn = now;
    const written = fc.describeIn(state, coords, corotating, omegaNow(), hullAngle);
    const thrust = thrustInPanel();
    const values = { position: written.position, velocity: written.velocity, acceleration: thrust };
    const totals = { position: Math.hypot(...state.r), velocity: Math.hypot(...written.velocity), acceleration: Math.hypot(...thrust) };
    for (const key of KEYS) {
      fields[key].forEach((cell, i) => {
        if (document.activeElement === cell) return;   // the pilot is writing in it
        const value = i === 3 ? totals[key] : values[key][i];
        const text = key === 'acceleration' ? (Math.abs(value) < 1e-9 ? '0' : String(Number(value.toPrecision(4)))) : liveText(value);
        if (cell.value !== text) cell.value = text;
        cell.classList.remove('invalid');
      });
    }
    setOffButton.hidden = !state.setThrust;
    // the throttle: its level or "own", the value, and in g
    const throttle = throttleNow();
    const levelText = customThrottle !== null ? 'own' : (level + 1) + '/' + levels.length;
    if (throttleLevel.textContent !== levelText) throttleLevel.textContent = levelText;
    if (document.activeElement !== throttleInput) { const text = fieldText(throttle); if (throttleInput.value !== text) throttleInput.value = text; }
    const gText = formatG(throttle / fc.STANDARD_GRAVITY);
    if (throttleG.textContent !== gText) throttleG.textContent = gText;
    throttleG.classList.toggle('warn', throttle > fc.COMFORT_LIMIT_G * fc.STANDARD_GRAVITY);
    if (document.activeElement !== throttleSlider && throttleSlider.value !== String(level)) throttleSlider.value = String(level);
    const sliderText = levelText + ' · ' + formatAcceleration(throttle);
    if (throttleSliderText.textContent !== sliderText) throttleSliderText.textContent = sliderText;
    if (pauseButton.firstChild.textContent !== (paused ? 'Go on' : 'Pause')) pauseButton.firstChild.textContent = paused ? 'Go on' : 'Pause';
    showFieldOfView();
    drawGlobes(written, thrust);
  }
  // what the thrusters give now, in the axes of the panels
  function thrustInPanel() {
    const vector = lastReadouts && !contact ? lastReadouts.thrustVector : state.setThrust && !contact ? fc.acceleration(state) : [0, 0, 0];
    return fc.vectorIn(vector, state.r, coords, corotating, hullAngle);
  }
  // the nose in the axes of the panels, for a vector that has no direction yet
  const noseInPanel = cartesian => fc.vectorIn(fc.rotate(state.q, [0, 0, -1]), state.r, cartesian ? 'cartesian' : coords, corotating, hullAngle);
  // A thrust that stays set, in the axes of the panels (or none): it replaces an assist, the thrust keys override it.
  function setThrustTo(a) {
    if (!state) return;
    const on = a && a.some(x => x !== 0);
    state = Object.assign({}, state, { setThrust: on ? fc.setThrust(coords, corotating, a, omegaNow(), hullAngle, state.t) : null });
    if (on && assist) setAssist(null);
    if (on) { contact = contact && fc.touching(state, surface, omegaNow(), margin); updateHint(); }
    lastReadouts = null;
    setOffButton.hidden = !on;
    stateDrawn = -Infinity;
    hud.refresh();
  }
  setOffButton.addEventListener('click', () => setThrustTo(null));
  // The globes, in the frame of the panels: where the ship is seen from the centre; where it moves and its nose
  // points; the acceleration the crew feels and the nose. In cylindrical coordinates the place is drawn about the
  // axis and the vectors in radial, tangential and axial at the place of the ship.
  function drawGlobes(written, thrust) {
    const cylinder = coords === 'cylindrical';
    const place = cylinder ? fc.fromCylindrical(written.position, [0, 0, 0]).r : written.position;
    const distance = Math.hypot(...place);
    const view = fc.vectorIn(fc.rotate(viewQ, [0, 0, -1]), state.r, 'cartesian', corotating, hullAngle);
    const motion = written.velocity;
    const nose = noseInPanel(false);
    const speed = Math.hypot(...motion);
    const moving = speed > 1e-6;
    const against = corotating ? ' against the hull' : '';
    placeGlobe.update([
      { direction: view, className: 'view', label: 'view', title: 'Where the eye looks' },
      { direction: place, className: 'ship', label: 'ship', title: 'The ship, ' + formatLength(distance) + ' from the centre' },
    ]);
    motionGlobe.update([
      { direction: nose, className: 'nose', label: 'nose', title: 'The nose' },
      { direction: moving ? motion : [0, 0, 0], className: 'motion', label: 'motion', title: 'The motion' + against + ', ' + formatSpeed(speed) },
    ]);
    const total = Math.hypot(...thrust);
    accelerationGlobe.update([
      { direction: nose, className: 'nose', label: 'nose', title: 'The nose' },
      { direction: total > 1e-9 ? thrust : [0, 0, 0], className: 'acceleration', label: 'thrust', title: 'The acceleration the thrusters give, ' + formatAcceleration(total) },
    ]);
    const degrees = (a, b) => fc.angleBetween(a, b).toFixed(0) + '°';
    const write = (out, text) => { if (out.textContent !== text) out.textContent = text; };
    write(angles.place, distance > 0 ? degrees(view, place.map(x => -x)) : 'at the centre');
    write(angles.motion, moving ? degrees(motion, nose) : 'at rest' + against);
    write(angles.acceleration, total > 1e-9 ? degrees(thrust, nose) : 'coasting');
    // the cable: its pull while taut
    const c = lastReadouts && lastReadouts.cable;
    write(cableStatus, !c ? '' : c.taut ? 'pull ' + formatAcceleration(c.tension) : 'slack');
    cableStatus.classList.toggle('on', !!(c && c.taut));
  }
  // A field of place or motion that the pilot changed: the ship is put there, the other fields as they are now.
  // ---------- the field of view ----------
  // The viewer keeps the height of the picture in degrees; the width follows from the shape of the window.
  const aspect = () => Math.max(1, viewEl.clientWidth) / Math.max(1, viewEl.clientHeight);
  const toRadians = Math.PI / 180;
  const widthOf = height => 2 * Math.atan(Math.tan(height * toRadians / 2) * aspect()) / toRadians;
  const heightOf = width => 2 * Math.atan(Math.tan(Math.min(width, WIDTH_LIMIT) * toRadians / 2) / aspect()) / toRadians;
  function setFieldOfView(height) {
    if (!(height > 0)) return;
    viewer.flight.fieldOfView = Math.min(VIEW_LIMITS[1], Math.max(VIEW_LIMITS[0], height));
    fovHeight.classList.remove('invalid');
    fovWidth.classList.remove('invalid');
    fovZoom.classList.remove('invalid');
    showFieldOfView();
  }
  function showFieldOfView() {
    const height = viewer.flight.fieldOfView, width = widthOf(height);
    const text = Math.round(height) + '° × ' + Math.round(width) + '°';
    if (viewReadout.textContent !== text) viewReadout.textContent = text;
    const round = x => String(Number(x.toPrecision(3)));
    if (document.activeElement !== fovHeight && fovHeight.value !== round(height)) fovHeight.value = round(height);
    if (document.activeElement !== fovWidth && fovWidth.value !== round(width)) fovWidth.value = round(width);
    const zoom = Math.tan(EYE_VIEW * toRadians / 2) / Math.tan(height * toRadians / 2);
    const zoomText = String(Number(zoom.toPrecision(2)));
    if (document.activeElement !== fovZoom && fovZoom.value !== zoomText) fovZoom.value = zoomText;
    for (const b of presetButtons) b.setAttribute('aria-pressed', String(Math.abs(Number(b.dataset.degrees) - height) < 0.05));
  }
  const heightOfZoom = zoom => 2 * Math.atan(Math.tan(EYE_VIEW * toRadians / 2) / zoom) / toRadians;
  for (const [input, toHeight] of [[fovHeight, x => x], [fovWidth, heightOf], [fovZoom, heightOfZoom]]) {
    input.addEventListener('change', () => {
      const value = parseField(input.value);
      const valid = value > 0 && (input === fovZoom || value < (input === fovWidth ? WIDTH_LIMIT : 180));
      input.classList.toggle('invalid', !valid);
      if (valid) setFieldOfView(toHeight(value));
    });
    input.addEventListener('keydown', event => { if (event.key === 'Enter') input.blur(); });
  }
  viewReadout.addEventListener('click', () => {
    setPanel(keysPanel, keysButton, true);
    setControlsMode('buttons', false);
    fovHeight.focus();
    fovHeight.select();
  });

  // A length: the vector keeps its direction, or takes `otherwise` if it has none.
  const withLength = (vector, size, otherwise) => {
    const now = Math.hypot(...vector);
    const direction = now > 1e-9 ? vector : otherwise;
    const n = Math.hypot(...direction);
    return n > 0 ? direction.map(x => x * size / n) : direction.slice();
  };
  function placeShip(coordsUsed, written) {
    const motion = fc.motionFrom(coordsUsed, corotating, written.position, written.velocity, omegaNow(), hullAngle);
    state = Object.assign({}, state, { r: motion.r, v: motion.v, warp: 1 });
    contact = false;
    touched = null;
    surface = null;
    updateHint();
    drawState(true);
    hud.refresh();
  }
  for (const key of KEYS) {
    fields[key].forEach((input, i) => {
      input.addEventListener('change', () => {
        const value = parseField(input.value);
        const valid = isFinite(value) && !(i === 3 && value < 0) && !(coords === 'cylindrical' && key === 'position' && i === 0 && value < 0);
        input.classList.toggle('invalid', !valid);
        if (!valid) return;
        if (key === 'acceleration') {
          const thrust = thrustInPanel();
          if (i < 3) thrust[i] = value;
          setThrustTo(i < 3 ? thrust : withLength(thrust, value, noseInPanel(false)));
          return;
        }
        if (i < 3) {
          const written = fc.describeIn(state, coords, corotating, omegaNow(), hullAngle);
          written[key][i] = value;
          placeShip(coords, written);
          return;
        }
        // a length: in Cartesian coordinates of the frame of the panels, where it is the plain length
        const written = fc.describeIn(state, 'cartesian', corotating, omegaNow(), hullAngle);
        written[key] = withLength(written[key], value, key === 'position' ? [1, 0, 0] : noseInPanel(true));
        placeShip('cartesian', written);
      });
      input.addEventListener('keydown', event => { if (event.key === 'Enter') input.blur(); });
    });
  }
  throttleInput.addEventListener('change', () => {
    const value = parseField(throttleInput.value);
    const valid = value > 0 && isFinite(value);
    throttleInput.classList.toggle('invalid', !valid);
    if (!valid) return;
    customThrottle = value;
    stateDrawn = -Infinity;
    hud.refresh();
  });
  throttleInput.addEventListener('keydown', event => { if (event.key === 'Enter') throttleInput.blur(); });
  function setCable(on) {
    cableBox.checked = on;
    if (!on) { cable = null; cableInput.disabled = true; hud.refresh(); return; }
    let length = parseField(cableInput.value);
    if (!(length > 0)) {
      // a little longer than the ship is far from the axis now, so that the cable is not taut at once
      const radius = Math.hypot(state.r[0], state.r[1]);
      const wanted = Math.max(1.01 * radius, 0.01 * size.rotationalRadius);
      const digits = Math.pow(10, Math.floor(Math.log10(wanted)) - 2);
      length = Math.ceil(wanted / digits) * digits;
      length = Number(length.toPrecision(3));
      cableInput.value = fieldText(length);
    }
    cable = { length };
    cableInput.disabled = false;
    hud.refresh();
  }
  cableBox.addEventListener('change', () => setCable(cableBox.checked));
  cableInput.addEventListener('change', () => {
    const length = parseField(cableInput.value);
    cableInput.classList.toggle('invalid', !(length > 0));
    if (length > 0 && cable) { cable = { length }; hud.refresh(); }
  });
  cableInput.addEventListener('keydown', event => { if (event.key === 'Enter') cableInput.blur(); });

  // ---------- controls ----------
  function setLevel(index) {
    level = Math.min(levels.length - 1, Math.max(0, index));
    customThrottle = null;
    throttleInput.classList.remove('invalid');
    stateDrawn = -Infinity;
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
  panelsButton.addEventListener('click', () => {
    setPanel(hud.left, panelsButton, hud.left.hidden);
    try { localStorage.setItem('sh-flight-panels', hud.left.hidden ? '0' : '1'); } catch (e) { /* storage is optional */ }
  });
  // The card of the first flight pauses the flight until it is closed, and is not shown again.
  let pausedBeforeIntro = false;
  function showIntro() {
    pausedBeforeIntro = paused;
    paused = true;
    intro.hidden = false;
    introButton.focus({ preventScroll: true });
  }
  function closeIntro() {
    if (intro.hidden) return;
    intro.hidden = true;
    paused = pausedBeforeIntro;
    try { localStorage.setItem('sh-flight-intro', 'seen'); } catch (e) { /* storage is optional */ }
    overlay.focus({ preventScroll: true });
    updateHint();
  }
  introButton.addEventListener('click', closeIntro);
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
  // Contact or fly through. A ship that holds on to a surface and is let go flies on with the velocity it had when
  // it touched, turned with the hull as far as the hull has turned since, if the surface turns with it.
  function setContact(on) {
    contactOn = on;
    contactToggle.set(on ? 'on' : 'off');
    let text = on ? 'Contact: the ship holds on to what it touches.' : 'Fly through: the ship passes through the surfaces.';
    if (!on && contact) {
      if (touched) {
        const turned = touched.corotating ? hullAngle - touched.hullAngle : 0;
        const c = Math.cos(turned), sn = Math.sin(turned), u = touched.v;
        const v = [c * u[0] - sn * u[1], sn * u[0] + c * u[1], u[2]];
        state = Object.assign({}, state, { v });
        text = 'Fly through: the ship flies on at ' + formatSpeed(Math.hypot(...v)) + ', as when it touched.';
      }
      contact = false;
      touched = null;
    }
    notify(text);
    updateHint();
    hud.refresh();
  }
  helperBox.addEventListener('change', () => viewer.setVisible('helper', helperBox.checked));
  fullButton.addEventListener('click', () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else if (overlay.requestFullscreen) overlay.requestFullscreen().catch(() => notify('Full screen is not allowed here.'));
  });
  closeButton.addEventListener('click', () => close());
  // a button that was clicked gives the keyboard back to the flight, so that Space pauses and does not click again;
  // so does a choice in a list, so that the arrow keys then turn the ship and do not pick the next entry
  overlay.addEventListener('click', event => { if (event.target.closest('button')) overlay.focus({ preventScroll: true }); });
  overlay.addEventListener('change', event => { if (event.target.matches('select')) { event.target.blur(); overlay.focus({ preventScroll: true }); } });

  function onKeyDown(event) {
    if (!intro.hidden) {
      if (event.key === 'Enter' || event.key === 'Escape' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); closeIntro(); }
      return;
    }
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
    else if (event.repeat) known = digit || ['Comma', 'Period', 'Space', 'Backspace', CONTACT_KEY].includes(code) || !!ASSIST_KEYS[code] || !!FACE_KEYS[code];
    else if (digit) setLevel(Number(digit[1]) - 1);
    else if (ASSIST_KEYS[code]) chooseAssist(ASSIST_KEYS[code]);
    else if (FACE_KEYS[code]) face(FACE_KEYS[code]);
    else if (code === CONTACT_KEY) setContact(!contactOn);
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
    clearTimeout(lockTimer);
    lockNotice.hidden = !locked;
    lockNotice.classList.remove('small');
    if (locked) lockTimer = setTimeout(() => lockNotice.classList.add('small'), 4000);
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
      // zoomed in, the mouse turns the ship more finely
      const fine = viewer.flight.fieldOfView / EYE_VIEW;
      look.yaw -= event.movementX * MOUSE_TURN * fine;
      look.pitch -= event.movementY * MOUSE_TURN * fine;
      return;
    }
    const drag = drags.get(event.pointerId);
    if (!drag) return;
    if (drags.size >= 2) {
      // two fingers: the field of view follows their distance; they do not turn the ship
      const other = [...drags.entries()].find(([id]) => id !== event.pointerId)[1];
      const before = Math.hypot(drag.x - other.x, drag.y - other.y);
      const after = Math.hypot(event.clientX - other.x, event.clientY - other.y);
      if (before > 10 && after > 10) setFieldOfView(2 * Math.atan(Math.tan(viewer.flight.fieldOfView * toRadians / 2) * before / after) / toRadians);
      drag.x = event.clientX;
      drag.y = event.clientY;
      return;
    }
    // dragging moves the picture with the pointer: what was grabbed stays under it
    const perPixel = viewer.flight.fieldOfView * Math.PI / 180 / Math.max(1, viewEl.clientHeight);
    look.yaw += (event.clientX - drag.x) * perPixel;
    look.pitch += (event.clientY - drag.y) * perPixel;
    drag.x = event.clientX;
    drag.y = event.clientY;
  });
  for (const type of ['pointerup', 'pointercancel']) viewEl.addEventListener(type, event => drags.delete(event.pointerId));
  viewEl.addEventListener('wheel', event => {
    if (event.ctrlKey) return;   // the overlay zooms the view
    event.preventDefault();
    wheel += event.deltaY;
    while (Math.abs(wheel) >= 60) { setLevel(level + (wheel < 0 ? 1 : -1)); wheel -= Math.sign(wheel) * 60; if (Math.abs(event.deltaY) >= 60) wheel = 0; }
  }, { passive: false });
  viewEl.addEventListener('contextmenu', event => event.preventDefault());
  // Ctrl + wheel, which is also what the pinch of a touchpad sends, zooms the view wherever the pointer is in the
  // flight, panels included, and never the page. (Ctrl+0 resets a page zoom made before.)
  overlay.addEventListener('wheel', event => {
    if (!event.ctrlKey) return;
    event.preventDefault();
    setFieldOfView(2 * Math.atan(Math.tan(viewer.flight.fieldOfView * toRadians / 2) * Math.exp(event.deltaY * 0.002)) / toRadians);
  }, { passive: false });
  for (const b of buttonsView.querySelectorAll('[data-hold]')) {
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
    // zoomed in, the arrow keys and buttons turn more slowly, so that the picture does not race by
    const keyTurn = KEY_TURN * Math.min(1, viewer.flight.fieldOfView / EYE_VIEW);
    yaw += keyTurn * dt * ((held.has('ArrowLeft') ? 1 : 0) - (held.has('ArrowRight') ? 1 : 0));
    pitch += keyTurn * dt * ((held.has('ArrowUp') ? 1 : 0) - (held.has('ArrowDown') ? 1 : 0));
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
    if (turning && facing) { notify(FACES.find(f => f[0] === facing)[1] + ' is off: you turned the ship.'); setFacing(null); }
    state = Object.assign({}, state, { q: turning ? fc.turn(state.q, yaw, pitch, roll) : state.q, thrust, throttle: throttleNow() });
    keepFacing();

    const omega = spinning ? size.rotationRate : 0;
    if (settle && viewer.flight.surfacesReady) settleOnFloor(omega);
    surface = viewer.flight.nearest(state.r, hullAngle);
    if (assist === 'dock') planDock();
    if (rideIn && fc.isThrusting(state)) { rideIn = null; notify('The way in ends: you thrust yourself. Ride along holds the ship where it is, as far as the throttle can.'); }
    if (rideIn && !paused) followRideIn();
    if (!paused) {
      const before = state.t, warp = state.warp, from = state.r;
      const was = contact;
      contact = contactOn && fc.touching(state, surface, omega, margin);
      if (contact && !was) touched = { v: state.v.slice(), hullAngle, corotating: !!surface.corotating };
      if (contact) {
        // the ship holds on: it is carried along by the surface
        state = fc.carry(state, dt * state.warp, surface.corotating ? omega : 0);
      } else {
        let next = fc.advance(state, dt, { turning, scene, assist, rotationRate: omega, dock: ridePlan(), cable, limit });
        // a surface on the way stops the ship
        const struck = contactOn && viewer.flight.hit(from, next.r, hullAngle, hullAngle + omega * (next.t - before));
        if (struck) {
          touched = { v: next.v.slice(), hullAngle: hullAngle + omega * (next.t - before), corotating: !!struck.corotating };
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
    if (now - impactChecked > STATE_INTERVAL_MS) { impactChecked = now; checkImpact(omega); }
    draw();
  }
  // Coasting towards a surface: where the straight way of the next 30 s first meets one, turned with the hull for
  // the parts that turn. Not with an assist on (they steer), while holding on, paused, or slower than a landing.
  function checkImpact(omega) {
    let ahead = null;
    const speed = Math.hypot(...state.v);
    if (!assist && !contact && !paused && !cable && speed > IMPACT_MIN_SPEED && !fc.isThrusting(state)) {
      // in pieces short enough that the turning parts move little in each: hit() takes their way as straight
      const pieces = Math.max(10, Math.ceil(omega * IMPACT_SECONDS / IMPACT_TURN_STEP));
      const seconds = IMPACT_SECONDS / pieces;
      for (let k = 0; k < pieces && !ahead; k++) {
        const at = s => state.r.map((x, i) => x + state.v[i] * s);
        const struck = viewer.flight.hit(at(k * seconds), at((k + 1) * seconds), hullAngle + omega * k * seconds, hullAngle + omega * (k + 1) * seconds);
        if (!struck) continue;
        // against a surface that turns, what counts is the speed against it there
        const p = struck.point, w = struck.corotating ? omega : 0;
        const against = Math.hypot(state.v[0] + w * p[1], state.v[1] - w * p[0], state.v[2]);
        if (against > IMPACT_MIN_SPEED) ahead = { seconds: (k + struck.fraction) * seconds, group: struck.group };
        else break;   // a gentle touch ahead: no warning, and nothing behind it counts
      }
    }
    impactWarning.hidden = !ahead;
    if (ahead) impactText.textContent = 'Impact with the ' + (SURFACE_NAMES[ahead.group] || 'surface') + ' in ' + Math.max(1, Math.round(ahead.seconds)) + ' s.';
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
  // the orientation of the eye: the ship's, turned by free look while Alt is held
  const eye = () => (free.yaw || free.pitch ? fc.turn(state.q, free.yaw, free.pitch, 0) : state.q);
  function draw() {
    viewQ = eye();
    const range = Math.hypot(state.r[0], state.r[1], state.r[2]);
    // The picture reaches from just before the nearest part to behind the whole scene, wherever the ship is.
    // Without a known surface, nothing is nearer than the bounding sphere.
    const nearest = surface ? surface.distance : Math.max(0, range - size.boundingRadius);
    const near = Math.max(Math.min(0.02, size.rotationalRadius * 1e-4), 0.3 * nearest);
    const far = 4 * (range + size.boundingRadius);
    const omega = spinning ? size.rotationRate : 0;
    const readouts = fc.readouts(state, Object.assign({}, scene, { rotationRate: omega }), { hullAngle, assist, surface, contact, dock: ridePlan(), cable, limit });
    if (rideIn) readouts.rideIn = rideIn.radius;
    lastReadouts = readouts;
    readouts.habitat = fc.habitatData(scene);
    viewer.flight.draw({ r: state.r, q: viewQ, hullAngle, near, far, cable: cable ? { taut: readouts.cable.taut } : null });
    const forward = free.yaw || free.pitch ? fc.rotate(state.q, [0, 0, -1]) : null;   // the nose, while the eye looks elsewhere
    hud.update({ readouts, viewQ, fieldOfView: viewer.flight.fieldOfView, r: state.r, v: shownVelocity(), forward, paused, spinning, corotating });
    drawState(false);
    if (readouts.dock && readouts.dock.docked !== docked) {
      docked = readouts.dock.docked;
      if (docked) notify((state.r[2] >= 0 ? dock.top : dock.bottom) !== null ? 'Docked at the hub.' : 'Arrived at the centre.');
    }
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
    contactOn = true;
    contactToggle.set('on');
    cableInput.value = '';
    helperBox.checked = options.helper !== false;
    groundSelect.value = options.ground || 'plotHull';
    groundSelect.disabled = !hooks.setGround;
    title.textContent = 'Flight · ' + (options.name || 'habitat');
    hud.setName(options.name);
    startSelect.replaceChildren(...fc.namedStarts(scene).map(s => node('option', { value: s.id, text: s.name })), node('option', { value: 'custom', text: 'Custom' }));
    // in a small window both panels start folded, so the habitat can be seen; the buttons Panels and Controls open them
    const narrow = window.innerWidth < NARROW.width || window.innerHeight < NARROW.height;
    let keysShown = !narrow, panelsShown = !narrow;
    try {
      const keys = localStorage.getItem('sh-flight-keys'), panels = localStorage.getItem('sh-flight-panels');
      if (keys && !narrow) keysShown = keys === '1';
      if (panels && !narrow) panelsShown = panels === '1';
    } catch (e) { /* storage is optional */ }
    const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    if (coarse) overlay.classList.add('touch');
    setPanel(keysPanel, keysButton, keysShown || coarse);   // a touch screen flies with the buttons
    setPanel(hud.left, panelsButton, panelsShown);
    let mode = coarse ? 'buttons' : 'keys';
    try { const saved = localStorage.getItem('sh-flight-controls'); if (saved === 'buttons' || saved === 'keys') mode = saved; } catch (e) { /* storage is optional */ }
    setControlsMode(mode, false);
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
    setCable(false);
    customThrottle = null;
    showFrame();

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('blur', onBlur);
    document.addEventListener('pointerlockchange', onLockChange);
    document.addEventListener('fullscreenchange', onFullscreenChange);
    overlay.focus({ preventScroll: true });
    impactWarning.hidden = true;
    intro.hidden = true;
    let introSeen = false;
    try { introSeen = localStorage.getItem('sh-flight-intro') === 'seen'; } catch (e) { introSeen = true; }
    if (!introSeen) showIntro();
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
    get cable() { return cable; },
    set cable(next) { if (next && next.length > 0) { cableInput.value = fieldText(next.length); setCable(true); } else setCable(false); },
    get contactOn() { return contactOn; },
    set contactOn(on) { setContact(!!on); },
    get rideAsk() { return rideAsk; },
    get frame() { return { coords, corotating }; },
    set frame(next) { coords = next.coords === 'cylindrical' ? 'cylindrical' : 'cartesian'; corotating = !!next.corotating; showFrame(); },
    get throttle() { return throttleNow(); },
    face,
    get viewQ() { return viewQ; },
    get dock() { return dock; },
    get rideIn() { return rideIn; },
  };
}
