// The Size scan tab of the playground: the habitat of the form computed for many sizes, as the six scaling charts
// of the results page, with the limits the scan finds.
//   const scan = createScan(panel, model, {min, max, count});   the default sizes: populations from min to max
//   scan.setActive(on)        the tab is shown or hidden. A scan runs only while it is shown.
//   scan.setParams(values)    the parameter values of the latest valid results
//   scan.setMarker(results)   the results of the habitat of the form, which the charts mark with a line
// The scan follows the parameters: when they change while the tab is shown, it starts again. It arrives in pieces
// (model.scan), and the charts fill in piece by piece.
import { loadPlotly } from './results.js';

const { el, fmtPop } = window.SH;
const CHUNK = 10;                                      // sizes of the first piece
const MAX_SIZES = 500;
const NOT_SCANNED = ['population', 'plotHullGround'];  // parameters that change nothing in a scan
const X_KEYS = [['habPower', 'Habitat power'], ['habVolume', 'Interior volume'], ['population', 'Population']];
const NUMBER = /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i;

// plain text for the range fields: 0.025, 10000, 2.5e13
function plain(v) {
  return v >= 1e6 || v < 1e-3 ? v.toExponential().replace('e+', 'e') : String(v);
}

export function createScan(panel, model, defaults) {
  let active = false, params = null, marker = null;
  let applied = { min: defaults.min, max: defaults.max, count: defaults.count };
  let shownKey = null, runningKey = null;   // the scan on screen and the one under way: parameters and sizes as text
  let series = {}, charts = null, pinned = null;

  // ---------- controls ----------
  const xChips = el('div', { class: 'chips', role: 'group', 'aria-label': 'Size axis' }, X_KEYS.map(([key, label], i) => {
    const b = el('button', { class: 'chip', type: 'button', 'aria-pressed': String(i === 0), text: label });
    b.addEventListener('click', () => {
      xChips.querySelectorAll('.chip').forEach(c => c.setAttribute('aria-pressed', String(c === b)));
      if (charts) charts.setX(key);
    });
    return b;
  }));
  const field = (id, label, value, cls) => el('input', { type: 'text', id, class: cls || '', value, inputmode: 'decimal', autocomplete: 'off', spellcheck: 'false', 'aria-label': label });
  const minBox = field('scanMin', 'Smallest population', plain(applied.min));
  const maxBox = field('scanMax', 'Largest population', plain(applied.max));
  const countBox = field('scanCount', 'Number of sizes', String(applied.count), 'count');
  const runButton = el('button', { class: 'btn small', type: 'submit', text: 'Run scan' });
  const pinButton = el('button', { class: 'btn small', type: 'button', disabled: '', text: 'Keep for comparison',
                                   title: 'Keeps the curves of this scan as faint lines, to see what a change of parameters does' });
  const rangeForm = el('form', { class: 'scan-range' }, ['From', minBox, 'to', maxBox, 'people in', countBox, 'sizes', runButton]);
  const status = el('p', { class: 'scan-status', role: 'status', text: 'The scan starts when the model is loaded.' });
  const chartHost = el('div', { class: 'scan-charts' });
  const limitsList = el('ul', { class: 'limits' });
  const limitsBlock = el('div', { hidden: '' }, [
    el('h3', { text: 'Where this habitat reaches its limits' }),
    el('p', { class: 'scan-status', text: 'The smallest size in the scan at which each condition first holds.' }),
    limitsList]);
  panel.append(
    el('div', { class: 'scan-tools' }, [el('div', { class: 'control-group' }, [el('span', { text: 'Size axis' }), xChips]), rangeForm, pinButton]),
    status, chartHost, limitsBlock);

  // text, or html for the numbers of fmtPop
  function setStatus(text, isError, html) {
    if (html) status.innerHTML = html; else status.textContent = text;
    status.classList.toggle('error', !!isError);
  }

  // ---------- sizes ----------
  function readRange() {
    const read = box => NUMBER.test(box.value.trim()) ? Number(box.value.trim()) : NaN;
    const min = read(minBox), max = read(maxBox), count = read(countBox);
    const bad = {
      min: !(min > 0 && isFinite(min)),
      max: !(max > min && isFinite(max)),
      count: !(Number.isInteger(count) && count >= 2 && count <= MAX_SIZES)
    };
    minBox.classList.toggle('invalid', bad.min);
    maxBox.classList.toggle('invalid', bad.max);
    countBox.classList.toggle('invalid', bad.count);
    if (bad.min || bad.max || bad.count) {
      setStatus('The sizes need a positive population, a larger one, and a number of sizes from 2 to ' + MAX_SIZES + '.', true);
      return null;
    }
    return { min, max, count };
  }
  // populations at equal steps of the logarithm
  function populations(r) {
    const step = Math.log(r.max / r.min) / (r.count - 1);
    return Array.from({ length: r.count }, (_, i) => r.min * Math.exp(i * step));
  }
  function wantedKey() {
    const scanned = Object.assign({}, params);
    for (const name of NOT_SCANNED) delete scanned[name];
    return JSON.stringify([scanned, applied]);
  }

  // ---------- charts ----------
  async function ensureCharts() {
    if (charts) return;
    await loadPlotly();
    if (charts) return;
    charts = window.SH.scanCharts(chartHost, series, { idPrefix: 'scan-' });
    charts.setMarker(marker);
    window.SH.onThemeChange(() => { if (active) charts.redraw(); });
  }
  // Drawing six charts takes longer than computing a piece. So the pieces that arrive while the charts are drawn
  // are drawn together: a piece only asks for a drawing, which happens once the page is free.
  let drawQueued = false, limits = [], range = null;
  function draw() {
    drawQueued = false;
    charts.set({ series, range });
    limitsList.replaceChildren(...window.SH.limitItems(limits));
    limitsBlock.hidden = limits.length === 0;
  }
  function append(piece) {
    for (const key of Object.keys(piece.series)) (series[key] = series[key] || []).push(...piece.series[key]);
    limits = piece.limits;
    if (!drawQueued) { drawQueued = true; setTimeout(draw, 0); }
  }

  // ---------- running a scan ----------
  async function run() {
    const key = wantedKey();
    const r = applied;
    runningKey = key;
    pinButton.disabled = true;
    setStatus('Computing…');
    try {
      await ensureCharts();
      if (runningKey !== key) return;
      const last = await model.scan(params, populations(r), piece => {
        if (piece.range) {          // the scan has begun: its curves replace those on screen
          series = {};
          limits = [];
          range = piece.range;
        } else {
          append(piece);
          setStatus('Computing: ' + piece.computed + ' of ' + piece.total + ' sizes…');
        }
      }, CHUNK);
      if (last.superseded) return;
      shownKey = key;   // also for a scan that failed: the same parameters are not tried again
      if (!last.ok) {
        setStatus(last.error.message, true);
        return;
      }
      append(last);
      const missing = (series.population || []).filter(v => v === null).length;
      setStatus(null, false, last.total + ' sizes from ' + fmtPop(r.min) + ' to ' + fmtPop(r.max) + ' people, computed in ' + (last.ms / 1000).toFixed(1) + ' s.' +
        (missing ? ' ' + missing + (missing === 1 ? ' size has' : ' sizes have') + ' no solution.' : '') +
        ' The dashed line marks the habitat of the form.' + (pinned ? ' Faint lines: the scan kept for comparison.' : ''));
      pinButton.disabled = false;
    } catch (error) {
      setStatus(error.message, true);
    } finally {
      if (runningKey === key) runningKey = null;
    }
  }
  function refresh() {
    if (!active || !params) return;
    const key = wantedKey();
    if (key !== shownKey && key !== runningKey) run();
  }

  rangeForm.addEventListener('submit', event => {
    event.preventDefault();
    const r = readRange();
    if (!r) return;
    applied = r;
    if (wantedKey() === shownKey) shownKey = null;   // "Run scan" always runs
    refresh();
  });
  pinButton.addEventListener('click', () => {
    pinned = pinned ? null : JSON.parse(JSON.stringify(series));
    pinButton.textContent = pinned ? 'Remove comparison' : 'Keep for comparison';
    if (charts) charts.setReference(pinned);
  });

  return {
    setActive(on) {
      if (on === active) return;
      active = on;
      if (!on) {
        if (runningKey) { model.cancelScan(); runningKey = null; }   // the scan starts again when the tab is shown
        return;
      }
      if (charts) {   // drawn while hidden or in another size
        charts.setMarker(marker);
        chartHost.querySelectorAll('.plot').forEach(plot => window.Plotly.Plots.resize(plot));
      }
      refresh();
    },
    setParams(values) {
      params = Object.assign({}, values);
      refresh();
    },
    setMarker(results) {
      marker = results && { habPower: results.habPower, habVolume: results.habVolume, population: results.population };
      if (charts && active) charts.setMarker(marker);
    }
  };
}
