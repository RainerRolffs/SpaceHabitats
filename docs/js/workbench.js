// The playground: opens a predefined model, lets every parameter be changed and shows the habitat in 3D and the
// results of the model, which runs in a web worker. This module holds the state and connects form, picker, results,
// 3D view, flight overlay and the model.
import { createModel } from './model-client.js';
import { createForm, formatValue, parseValue } from './form.js';
import { createPicker } from './picker.js';
import { createResults } from './results.js';
import { createScan } from './scan.js';

const D = window.SH_DATA;
const { $, el } = window.SH;
const START_PRESET = 'M.3';   // the medium torus
const RECOMPUTE_DELAY_MS = 150;
const RESOLUTION = 96, FINE_RESOLUTION = 192;   // segments around a full circle in the 3D view

// ---------- predefined models ----------
const PARAMS = Object.fromEntries(D.params.map(p => [p.name, p]));
const DEFAULTS = Object.fromEntries(D.params.map(p => [p.name, p.default]));
const GROUPS = { default: 'Default', examples: 'Examples', S: 'Small', M: 'Medium', L: 'Large', proposal: 'Proposal' };
const presets = [];
for (const set of [D.default].concat(D.sets)) {
  set.runs.forEach((run, i) => {
    if (!run.results) return;   // a run the model could not compute
    const sized = ['S', 'M', 'L'].includes(set.id);
    presets.push({
      id: set.runs.length > 1 ? set.id + '.' + i : set.id,
      group: GROUPS[set.id] || set.title,
      label: run.label,
      name: sized ? GROUPS[set.id] + ', ' + run.label : run.label,
      shape: run.shape, population: run.results.population, sketch: run.sketch || null,
      base: Object.assign({}, DEFAULTS, run.values),
      stored: run
    });
  });
}
const presetById = id => presets.find(p => p.id === id);

// ---------- state ----------
// computed: the parameter values of the latest valid results, the key of their geometry and their scene sizes
// fly: whether the flight overlay is open, and its initial conditions (null: the default approach)
const state = { preset: null, values: {}, tab: 'summary', shown: null, shownName: '', modelReady: false, computed: null,
                fly: { open: false, start: null } };
const changedNames = () => D.params.map(p => p.name).filter(n => state.values[n] !== state.preset.base[n]);

// ---------- parts ----------
const statusEl = $('#status');
const form = createForm($('#formHost'), D.params, (name, value) => { state.values[name] = value; changed(); });
form.onChangedOnly = () => writeUrl();
const results = createResults($('#resultHost'), D.quantities, tab => { state.tab = tab; writeUrl(); scan.setActive(tab === 'scan'); });
const picker = createPicker($('#picker'), presets, preset => openPreset(preset, null, true));
const model = createModel((s, detail) => {
  if (s === 'loading') setStatus('loading', 'Loading the model…', 'Python and the model are loaded into your browser, about 12 MB the first time.');
  if (s === 'ready') {
    state.modelReady = true;
    state.info = detail;
    compute();
  }
  if (s === 'failed') { state.modelReady = false; setStatus('failed', detail.message); showStale('The model is not available, so these results are not updated.'); }
});

// the size scan starts with the sizes of the scan on the results page, but fewer of them
const SCAN_SIZES = D.scan.series.population;
const scan = createScan(results.panel('scan'), model, { min: SCAN_SIZES[0], max: SCAN_SIZES[SCAN_SIZES.length - 1], count: 100 });

function setStatus(kind, text, title) {
  statusEl.className = 'state-status ' + kind;
  statusEl.textContent = text;
  const about = state.info ? 'Model ' + state.info.modelHash + ', results of the predefined models from ' + D.generated + ', Pyodide ' + state.info.pyodide + ', started in ' + (state.info.startMs / 1000).toFixed(1) + ' s.' : '';
  statusEl.title = title || about;
}

// ---------- results ----------
function show(result, name, options) {
  state.shown = result;
  state.shownName = name;
  results.show(result, Object.assign({ name }, options));
  scan.setMarker(result.results);
}
function showStale(note) {
  if (state.shown) results.show(state.shown, { name: state.shownName, stale: true, note });
}

let timer = null;
function changed() {
  updateStateBar();
  writeUrl();
  clearTimeout(timer);
  if (!state.modelReady) return;
  setStatus('computing', 'Computing…');
  timer = setTimeout(compute, RECOMPUTE_DELAY_MS);
}
async function compute() {
  clearTimeout(timer);
  const name = state.preset.name;
  const values = Object.assign({}, state.values);
  try {
    const result = await model.compute(values);
    if (result.superseded) return;
    if (result.ok) {
      form.setModelError(null);
      show(result, name);
      setStatus('ready', 'Model ready · ' + (result.ms < 10 ? result.ms.toFixed(1) : Math.round(result.ms)) + ' ms');
      state.computed = { values, key: result.scene.geometryKey, scene: result.scene };
      scan.setParams(values);
      view.stale = false;
      updateView();
    } else {
      form.setModelError(result.error);
      showStale('These are the last valid results. The current parameters have no solution.');
      setStatus('error', 'No solution for these parameters');
      view.stale = true;
      updateViewNote();
    }
  } catch (error) {
    setStatus('failed', error.message);
    showStale('These are the last valid results. ' + error.message);
  }
}

// ---------- 3D view ----------
// The view is drawn by viewer.js from the meshes of the model in the worker. It loads after the page, and until its
// first picture, or if the browser cannot show it, the stored sketch of the opened model stands in.
// New meshes are asked for only when the geometry key of the latest results differs from that of the scene shown,
// or when the fineness changes. The scene shown stays until the new one is there.
//   shown, asked: key and resolution of the scene on screen and of the one under way
//   reset: the next scene is framed from the standard direction     stale: the parameters have no solution
//   info: scene sizes and solar distance of the scene on screen, which a flight needs
//   flight: the overlay (flight.js)     flying: it is open     flyPending: a link asked to open it
const view = { viewer: null, shown: null, asked: null, reset: true, stale: false, error: null,
               info: null, flight: null, flying: false, flyPending: false };
const viewOptions = { mirror: true, pv: true, radiator: true, helper: true, fine: false };
try { Object.assign(viewOptions, JSON.parse(localStorage.getItem('sh-view') || '{}')); } catch (e) { /* storage is optional */ }
const VIEW_GROUPS = ['mirror', 'pv', 'radiator', 'helper'];

function updateViewNote() {
  const n = changedNames().length;
  const notes = [];
  if (view.shown) {
    if (view.error) notes.push('The view could not be updated: ' + view.error);
    else if (view.stale) notes.push('The view shows the last valid parameters.');
  } else {
    if (view.error) notes.push('The 3D view is not available: ' + view.error);
    if (state.preset.sketch) notes.push('Sketch of the opened model.' + (n === 0 ? '' : ' It does not show your ' + (n === 1 ? 'change' : n + ' changes') + '.'));
  }
  $('#viewNote').textContent = notes.join(' ');
}
function showSketch() {
  const p = state.preset;
  const img = $('#sketch');
  img.hidden = !!view.shown || !p.sketch;
  $('#noSketch').hidden = !!view.shown || !!p.sketch;
  if (p.sketch) { img.src = p.sketch; img.alt = 'Sketch of ' + p.name; }
}
async function updateView() {
  if (!view.viewer || !state.computed) return;
  const resolution = viewOptions.fine ? FINE_RESOLUTION : RESOLUTION;
  const computed = state.computed;
  const want = computed.key + '/' + resolution;
  if (want === view.shown) {
    if (view.reset) view.viewer.setScene(null, { reset: true });
    view.reset = false;
    flightReady();   // a link that asks for a flight to the model already shown, e.g. the Fly of the header
    return;
  }
  if (want === view.asked) return;
  view.asked = want;
  try {
    const scene = await model.geometry(computed.values, { resolution });
    if (scene.superseded) return;
    if (!scene.ok) throw new Error(scene.error.message);
    view.viewer.setScene(scene, { reset: view.reset });
    // the legend names only the parts this habitat has
    $('#viewPart').classList.toggle('no-cable', !scene.parts.some(part => part.group === 'cable'));
    $('#viewPart').classList.toggle('no-lit', !scene.parts.some(part => /_lit$/.test(part.name)));
    view.reset = false;
    view.error = null;
    view.shown = want;
    view.info = { scene: computed.scene, solarDistance: computed.values.solarDistance };
    flightReady();
    $('#viewTools').hidden = false;
    $('#viewPart').classList.add('has-3d');
    $('#view3d').title = scene.triangles.toLocaleString('en-US') + ' triangles, computed in ' + Math.round(scene.ms) + ' ms';
    showSketch();
  } catch (error) {
    view.error = error.message;
  } finally {
    if (view.asked === want) view.asked = null;
    updateViewNote();
  }
}
import('./viewer.js').then(module => {
  view.viewer = module.createViewer($('#view3d'));
  for (const group of VIEW_GROUPS) view.viewer.setVisible(group, viewOptions[group]);
  window.SH_VIEWER = view.viewer;   // for the browser console
  updateView();
  loadFlight();
}).catch(error => {
  view.error = error.message;
  updateViewNote();
});

// ---------- flight ----------
// The overlay flies to the habitat that the view shows. It loads after the viewer. While it is open the parameters
// stay as they are, with one exception: the pilot may choose hull or floors, which is the parameter plotHullGround.
// The link holds the flag `fly` and the initial conditions.
function flightReady() {
  const ready = !!(view.flight && view.info);
  $('#flyButton').disabled = !ready;
  if (ready && view.flyPending) { view.flyPending = false; openFlight(); }
}
function openFlight() {
  if (!view.flight || !view.info || view.flying) return;
  view.flying = true;
  state.fly.open = true;
  drawer(false);
  view.flight.open({
    name: state.preset.name + (changedNames().length ? ', changed' : ''),
    scene: view.info.scene, solarDistance: view.info.solarDistance, start: state.fly.start, helper: viewOptions.helper,
    ground: state.values.plotHullGround
  });
  writeUrl();
}
function loadFlight() {
  import('./flight.js').then(module => {
    view.flight = module.createFlight($('#flight'), view.viewer, {
      onStart(start) { state.fly.start = start.id === 'oblique' ? null : start; writeUrl(); },
      onClose() {
        view.flying = false;
        state.fly.open = false;
        view.viewer.setVisible('helper', viewOptions.helper);
        writeUrl();
        $('#flyButton').focus();
      },
      link() { writeUrl(); return location.href; },
      setGround(value) { form.setValue('plotHullGround', value); }
    });
    window.SH_FLIGHT = view.flight;   // for the browser console
    flightReady();
  }).catch(error => { $('#flyButton').title = 'The flight mode could not load: ' + error.message; });
}
$('#flyButton').addEventListener('click', openFlight);

// the tools in the corner of the view
function saveViewOptions() {
  try { localStorage.setItem('sh-view', JSON.stringify(viewOptions)); } catch (e) { /* storage is optional */ }
}
// what the view shows of the habitat is the parameter plotHullGround, so it is part of the link like every parameter
$('#viewGround').addEventListener('change', event => form.setValue('plotHullGround', event.target.value));
for (const box of document.querySelectorAll('#viewShow input[data-group]')) {
  box.checked = viewOptions[box.dataset.group];
  $('#viewPart').classList.toggle('hide-' + box.dataset.group, !box.checked);   // the legend leaves out what is hidden
  box.addEventListener('change', () => {
    viewOptions[box.dataset.group] = box.checked;
    $('#viewPart').classList.toggle('hide-' + box.dataset.group, !box.checked);
    if (view.viewer) view.viewer.setVisible(box.dataset.group, box.checked);
    saveViewOptions();
  });
}
$('#viewFine').checked = viewOptions.fine;
$('#viewFine').addEventListener('change', event => { viewOptions.fine = event.target.checked; saveViewOptions(); updateView(); });
$('#frameView').addEventListener('click', () => { if (view.viewer) view.viewer.frame(); });
document.addEventListener('pointerdown', event => { if (!$('#viewShow').contains(event.target)) $('#viewShow').open = false; });

// ---------- opening a model ----------
function updateStateBar() {
  const n = changedNames().length;
  $('#modelName').textContent = state.preset.name;
  $('#changeCount').textContent = n === 0 ? 'no changes' : n === 1 ? '1 change' : n + ' changes';
  $('#resetModel').disabled = n === 0;
  $('#viewGround').value = state.values.plotHullGround;
  updateViewNote();
}
// values: the parameter values to start with, or null for those of the preset. undo: offer to undo the replacement.
function openPreset(preset, values, undo) {
  const before = state.preset && { preset: state.preset, values: Object.assign({}, state.values), n: changedNames().length };
  if (!before || before.preset !== preset) view.reset = true;   // another model is looked at from the standard direction
  state.preset = preset;
  state.values = Object.assign({}, preset.base, values);
  form.set(preset.base, state.values);
  form.setModelError(null);
  showSketch();
  updateStateBar();
  writeUrl();
  // the stored results of the model are exact as long as nothing is changed; they show at once
  const n = changedNames().length;
  show(preset.stored, preset.name, n && { stale: true, note: 'These are the results of the opened model. Your changes are being computed.' });
  if (state.modelReady) compute();
  if (undo && before && before.n > 0) {
    toast('Opened ' + preset.name + '. ' + (before.n === 1 ? 'Your change is' : 'Your ' + before.n + ' changes are') + ' gone.', 'Undo',
      () => openPreset(before.preset, before.values, false));
  }
}

// ---------- URL state: #preset=M.3&population=50000&changed=1&tab=scan&fly=1&flyStart=rim ----------
// A flight that does not start with the default approach adds flyStart, the id of a named start, or for free
// initial conditions flyStart=custom&flyFrame=inertial&flyPos=x,y,z&flyVel=vx,vy,vz in metres and m/s. With
// flyFrame=rotating the numbers are cylindrical and turn with the hull: radius, angle in degrees, height, and the
// velocity against the hull as radial, tangential, axial. flyAssist names an assist that is on at the start (stop,
// hold or dock; match, of older links, is hold), flyLook=along lets the ship look along the rotation instead of at the centre.
const URL_FLAGS = ['preset', 'changed', 'tab', 'fly', 'flyStart', 'flyFrame', 'flyPos', 'flyVel', 'flyAssist', 'flyLook'];
const urlNumber = x => String(Number(x.toPrecision(9)));
let written = null;
function writeUrl() {
  const q = new URLSearchParams();
  q.set('preset', state.preset.id);
  for (const name of changedNames()) q.set(name, formatValue(PARAMS[name], state.values[name]));
  if (form.changedOnly) q.set('changed', '1');
  if (state.tab !== 'summary') q.set('tab', state.tab);
  if (state.fly.open || view.flyPending) q.set('fly', '1');
  const start = state.fly.start;
  if (start) {
    q.set('flyStart', start.id);
    if (start.id === 'custom') {
      q.set('flyFrame', start.frame);
      q.set('flyPos', start.position.map(urlNumber).join(','));
      q.set('flyVel', start.velocity.map(urlNumber).join(','));
      if (start.assist) q.set('flyAssist', start.assist);
      if (start.look === 'along') q.set('flyLook', 'along');
    }
  }
  written = '#' + q.toString();
  if (location.hash !== written) history.replaceState(null, '', written);
}
function readUrl() {
  const q = new URLSearchParams(location.hash.slice(1));
  const preset = presetById(q.get('preset')) || presetById(START_PRESET) || presets[0];
  const values = {}, ignored = [];
  for (const [name, text] of q) {
    if (URL_FLAGS.includes(name)) continue;
    const r = PARAMS[name] ? parseValue(PARAMS[name], text) : { error: 'unknown' };
    if (r.error) ignored.push(name); else values[name] = r.value;
  }
  state.tab = q.get('tab') || 'summary';
  results.setTab(state.tab);
  state.tab = results.tab;
  scan.setActive(state.tab === 'scan');
  form.setChangedOnly(q.get('changed') === '1');
  // the flight: its initial conditions, and whether to open it as soon as the 3D view shows the habitat
  const vector = text => (text || '').split(',').map(Number);
  const flyStart = q.get('flyStart');
  state.fly.start = !flyStart ? null
    : flyStart === 'custom' ? { id: 'custom', frame: q.get('flyFrame') === 'rotating' ? 'rotating' : 'inertial', position: vector(q.get('flyPos')), velocity: vector(q.get('flyVel')),
                                assist: q.get('flyAssist'), look: q.get('flyLook') }
    : { id: flyStart };
  view.flyPending = q.get('fly') === '1';
  openPreset(preset, values, false);
  if (q.get('preset') && preset.id !== q.get('preset')) toast('The link names a model that does not exist: ' + q.get('preset') + '. Opened ' + preset.name + ' instead.');
  else if (ignored.length) toast('Ignored from the link: ' + ignored.join(', ') + '.');
}
window.addEventListener('hashchange', () => { if (location.hash !== written && !view.flying) readUrl(); });

// ---------- state bar ----------
$('#openModel').addEventListener('click', () => picker.open(state.preset.id));
$('#resetModel').addEventListener('click', () => {
  const before = { preset: state.preset, values: Object.assign({}, state.values), n: changedNames().length };
  openPreset(state.preset, null, false);
  toast((before.n === 1 ? '1 change' : before.n + ' changes') + ' reset.', 'Undo', () => openPreset(before.preset, before.values, false));
});
$('#copyLink').addEventListener('click', async () => {
  writeUrl();
  try {
    await navigator.clipboard.writeText(location.href);
    toast('Link to this model copied.');
  } catch (error) {
    toast('Copying is not allowed here. The address bar holds the link.');
  }
});

// ---------- toast ----------
let toastTimer = null;
function toast(text, actionLabel, action) {
  const box = $('#toast');
  clearTimeout(toastTimer);
  const children = [el('span', { text })];
  if (action) {
    const b = el('button', { class: 'linkbtn', type: 'button', text: actionLabel });
    b.addEventListener('click', () => { box.hidden = true; action(); });
    children.push(b);
  }
  box.replaceChildren(...children);
  box.hidden = false;
  toastTimer = setTimeout(() => { box.hidden = true; }, action ? 9000 : 4000);
}

// ---------- panes: divider, expand, drawer ----------
const right = $('#rightPane');
const divider = $('#divider');
function setSplit(fraction) {
  fraction = Math.min(0.8, Math.max(0.15, fraction));
  right.style.setProperty('--view-h', (fraction * 100).toFixed(1) + '%');
  divider.setAttribute('aria-valuenow', String(Math.round(fraction * 100)));
  try { localStorage.setItem('sh-split', String(fraction)); } catch (e) { /* storage is optional */ }
}
try { const saved = parseFloat(localStorage.getItem('sh-split')); if (saved) setSplit(saved); } catch (e) { /* storage is optional */ }
divider.addEventListener('pointerdown', e => {
  divider.setPointerCapture(e.pointerId);
  const move = ev => { const box = right.getBoundingClientRect(); setSplit((ev.clientY - box.top) / box.height); };
  const up = () => { divider.removeEventListener('pointermove', move); divider.removeEventListener('pointerup', up); };
  divider.addEventListener('pointermove', move);
  divider.addEventListener('pointerup', up);
});
divider.addEventListener('keydown', e => {
  const now = parseFloat(divider.getAttribute('aria-valuenow') || '46') / 100;
  if (e.key === 'ArrowUp') { setSplit(now - 0.05); e.preventDefault(); }
  if (e.key === 'ArrowDown') { setSplit(now + 0.05); e.preventDefault(); }
});
function expand(which) {
  const on = !right.classList.contains('max-' + which);
  right.classList.remove('max-view', 'max-results');
  if (on) right.classList.add('max-' + which);
  $('#expandView').textContent = right.classList.contains('max-view') ? 'Restore' : 'Expand';
  $('#expandResults').textContent = right.classList.contains('max-results') ? 'Restore' : 'Expand';
  window.dispatchEvent(new Event('resize'));
}
$('#expandView').addEventListener('click', () => expand('view'));
$('#expandResults').addEventListener('click', () => expand('results'));

const drawer = on => {
  document.body.classList.toggle('form-open', on);
  $('#toggleForm').setAttribute('aria-expanded', String(on));
};
$('#toggleForm').addEventListener('click', () => drawer(!document.body.classList.contains('form-open')));
$('#closeForm').addEventListener('click', () => drawer(false));
$('#formBackdrop').addEventListener('click', () => drawer(false));
document.addEventListener('keydown', e => { if (e.key === 'Escape') { drawer(false); $('#viewShow').open = false; } });

readUrl();
window.SH_STARTED = true;   // tells the page that this module loaded and ran (see playground.html)
