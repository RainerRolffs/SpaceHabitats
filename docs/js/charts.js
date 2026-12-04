// Formatting and Plotly charts shared by the results page and the playground.
// A plain script, so the results page also works when opened from disk. Everything hangs on window.SH.
// Needs Plotly for the draw functions, and the design tokens of site.css.
window.SH = (function () {
  'use strict';

  // ---------- DOM ----------
  const $ = (s, root) => (root || document).querySelector(s);
  const el = (tag, attrs, children) => {
    const n = document.createElement(tag);
    if (attrs) for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') n.className = v; else if (k === 'html') n.innerHTML = v; else if (k === 'text') n.textContent = v; else n.setAttribute(k, v);
    }
    (children || []).forEach(c => n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c));
    return n;
  };

  // ---------- formatting ----------
  // Numbers as HTML: plain below 1e5, otherwise mantissa × 10^exponent
  function fmt(v, digits) {
    digits = digits || 3;
    if (v === null || v === undefined) return '–';
    if (typeof v === 'boolean') return v ? 'yes' : 'no';
    if (v === 0) return '0';
    const a = Math.abs(v);
    if (a >= 1e5 || a < 1e-2) {
      let e = Math.floor(Math.log10(a));
      let m = v / Math.pow(10, e);
      let ms = m.toPrecision(digits);
      if (Math.abs(parseFloat(ms)) >= 10) { e += 1; ms = (m / 10).toPrecision(digits); }
      ms = String(parseFloat(ms));
      return ms + '<span class="x">×</span>10<sup>' + e + '</sup>';
    }
    return String(parseFloat(v.toPrecision(digits)));
  }
  function fmtPop(v) {
    if (v >= 1e6) return fmt(v, 2);
    if (v >= 1000) return Math.round(v).toLocaleString('en-US');
    return String(parseFloat(v.toPrecision(2)));
  }
  function shapeName(s) {
    return { Cylinder: 'Cylinder', Tube: 'Tube', Oblate: 'Oblate spheroid', Torus: 'Torus', Dumbbell: 'Dumbbell',
             DumbbellTube: 'Dumbbell with tube', HalfTubeHalfDumbbell: 'Half tube, half dumbbell' }[s] || s;
  }

  // ---------- one habitat: status flags and key numbers ----------
  // [flag, label if true, label if false]. naturalCooling is neither good nor bad.
  const FLAG_LABELS = [
    ['naturalCooling', 'Natural cooling', 'Active cooling needed'],
    ['coolingPossible', 'Cooling possible', 'Cooling not possible'],
    ['completeLighting', 'Complete lighting', 'Lighting reduced'],
    ['fullMirrorCoRotation', 'Mirrors co-rotate', 'Mirrors partly stationary'],
    ['fullPVCoRotation', 'PV co-rotates', 'PV partly stationary'],
    ['belowCoRotationalRadius', 'Within co-rotational radius', 'Beyond co-rotational radius'],
    ['rotationBelow3rpm', 'Rotation ≤ 3 rpm', 'Rotation > 3 rpm']
  ];
  function pills(flags) {
    return el('div', { class: 'status' }, FLAG_LABELS.map(([k, yes, no]) => {
      const ok = flags[k];
      const neutral = (k === 'naturalCooling');
      return el('span', { class: 'pill ' + (ok ? (neutral ? '' : 'good') : (neutral ? '' : 'warn')), text: ok ? yes : no });
    }));
  }
  // The eight numbers shown first for a habitat, as a definition list. r: its results by quantity key.
  function keyNumbers(r) {
    return el('dl', { class: 'kv' }, [
      ['Population', fmtPop(r.population), ''],
      ['Total mass', fmt(r.totalMass, 3), 'kg'],
      ['Rotational radius', fmt(r.rotationalRadius, 3), 'm'],
      ['Rotation rate', fmt(r.rotationRate_rpm, 2), 'rpm'],
      ['Floors', String(r.numberFloors), ''],
      ['Mean ground gravity', fmt(r.averageGroundGravity, 3), 'm/s²'],
      ['Mass per person', fmt(r.massPerPerson, 3), 'kg'],
      ['Hull mass', fmt(r.hullMass, 3), 'kg']
    ].map(([k, v, u]) => el('div', {}, [el('dt', { text: k }), el('dd', { html: v + (u ? '<small>' + u + '</small>' : '') })])));
  }

  // ---------- theme ----------
  function tokens() {
    const cs = getComputedStyle(document.documentElement);
    const g = n => cs.getPropertyValue(n).trim();
    const dark = matchMedia('(prefers-color-scheme: dark)').matches;
    const stamp = document.documentElement.getAttribute('data-theme');
    const isDark = stamp === 'dark' || (stamp !== 'light' && dark);
    return { ink: g('--ink'), ink2: g('--ink-2'), ink3: g('--ink-3'), line: g('--line'), surface: g('--surface'),
             accent: g('--accent'), font: g('--font-ui'), isDark };
  }
  const PALETTE = {
    light: ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#4a3aa7', '#e34948'],
    dark:  ['#3987e5', '#d95926', '#199e70', '#c98500', '#d55181', '#008300', '#9085e9', '#e66767']
  };
  const color = (slot, t) => PALETTE[t.isDark ? 'dark' : 'light'][slot % 8];
  // Calls fn when the colour scheme changes, so charts can be redrawn with the new tokens
  function onThemeChange(fn) {
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', fn);
    new MutationObserver(fn).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  }

  // ---------- Plotly layout ----------
  function axis(t, title, type) {
    return { title: { text: title, font: { size: 12, color: t.ink2 } }, type: type || 'log', exponentformat: 'power', showexponent: 'all',
             gridcolor: t.line, zeroline: false, linecolor: t.line, ticks: 'outside', tickcolor: t.line, tickfont: { size: 11 },
             showspikes: false, automargin: true };
  }
  function layout(t, xTitle, yTitle, opts) {
    opts = opts || {};
    return Object.assign({
      margin: { l: 56, r: 12, t: 8, b: 40 },
      paper_bgcolor: 'rgba(0,0,0,0)', plot_bgcolor: 'rgba(0,0,0,0)',
      font: { family: t.font, color: t.ink2, size: 12 },
      xaxis: axis(t, xTitle, opts.xType), yaxis: axis(t, yTitle, opts.yType),
      hovermode: opts.hover || 'x unified',
      hoverlabel: { bgcolor: t.surface, bordercolor: t.line, font: { color: t.ink, family: t.font, size: 12 } },
      legend: { orientation: 'h', y: -0.18, yanchor: 'top', x: 0, font: { size: 11.5, color: t.ink2 }, itemwidth: 30 },
      showlegend: true
    }, opts.layout || {});
  }
  const CONFIG = { responsive: true, displaylogo: false, modeBarButtonsToRemove: ['lasso2d', 'select2d', 'autoScale2d', 'toggleSpikelines'] };

  // ---------- size scan ----------
  const X_TITLES = { habPower: 'Habitat power [W]', habVolume: 'Interior volume [m³]', population: 'Population' };
  // Each series: [quantity key, label, palette slot, dash, sign]. Every curve is divided by the quantity named in "per".
  // The axes are logarithmic: a quantity that can be negative gets a second series with sign -1, which shows its negative part.
  const SCAN_CHARTS = [
    { id: 'mass', title: 'Mass per habitat power', y: 'Mass per power [kg/W]', per: 'habPower',
      caption: 'Each component mass divided by the habitat power. Where a curve is flat, the component scales linearly with size.',
      groups: {
        'Main components': [['hullMass', 'Hull', 0], ['interiorMass', 'Habitat interior', 1], ['electricMass', 'Electricity generation', 2], ['lightMass', 'Light collection', 3], ['totalCoolingMass', 'Total cooling', 4], ['totalStructuralMass', 'Structure', 5], ['totalMass', 'Total', 6, 'dot']],
        'Cooling breakdown': [['totalCoolingMass', 'Total cooling', 4], ['absorptionSurfaceMass', 'Absorption surface', 0, 'dash'], ['emissionSurfaceMass', 'Emission surface', 1, 'dash'], ['connectionSurfaceMass', 'Connection surface', 2, 'dash'], ['absorptionCoolantMass', 'Absorption coolant', 0, 'dot'], ['connectionCoolantMass', 'Connection coolant', 2, 'dot'], ['emissionCoolantMass', 'Emission coolant', 1, 'dot'], ['electricCoolingMass', 'Additional electricity', 5, 'dash']],
        'Structure breakdown': [['totalStructuralMass', 'Total structural', 5], ['pressureStructuralMass', 'Pressure containment', 0], ['interiorStructuralMass', 'Interior support', 1], ['hullStructuralMass', 'Hull support', 2], ['radiatorStructuralMass', 'Radiator support', 3], ['lightStructuralMass', 'Mirror support', 4], ['electricStructuralMass', 'PV support', 6]]
      } },
    { id: 'area', title: 'Area per habitat power', y: 'Area per power [m²/W]', per: 'habPower',
      caption: 'Surfaces of the energy system compared with the hull. Cross sections are the flow areas of the coolant.',
      groups: {
        'Surfaces': [['hullSurface', 'Hull surface', 0], ['lightCollectionArea', 'Light collection', 3, 'dash'], ['lightChannelSurface', 'Light channels', 3], ['windowArea', 'Windows', 6], ['electricArea', 'Electricity generation', 2, 'dash'], ['absorptionSurface', 'Absorption surface', 1], ['emissionSurface', 'Emission surface', 7], ['connectionSurface', 'Connection surface', 4]],
        'Cross sections': [['absorptionCrossSection', 'Absorption cross section', 1, 'dash'], ['connectionCrossSection', 'Connection cross section', 4, 'dash'], ['emissionCrossSection', 'Emission cross section', 7, 'dash']]
      } },
    { id: 'length', title: 'Length per habitat power', y: 'Length per power [m/W]', per: 'habPower',
      caption: 'The rotational radius grows with the cube root of volume, so its ratio to power falls. The critical co-rotational radius grows only with its square root.',
      groups: {
        'Lengths': [['rotationalRadius', 'Rotational radius', 0], ['coRotationalRadius', 'Critical co-rotational radius', 7, 'dash'], ['effectiveHabRadius', 'Effective habitat radius', 2], ['collectionRadius', 'Energy collection radius', 3], ['emissionRadius', 'Emission radius', 4], ['emissionLength', 'Emission length', 5], ['totalLength', 'Total connection length', 6]]
      } },
    { id: 'power', title: 'Power flows as a fraction of habitat power', y: 'Fraction of habitat power', per: 'habPower',
      caption: 'Small habitats lose their heat through the hull; large ones radiate almost everything through the radiator. In the default input, friction is fixed at 1 % of the cooling power per stage.',
      groups: {
        'Power flows': [['hullPower', 'Hull transmission', 0], ['radiatorPower', 'Radiator emission', 7], ['lightPower', 'Lighting', 3, 'dash'], ['electricHabPower', 'Electricity', 2, 'dot'], ['lightAbsPower', 'Light absorption in channels', 4, 'dash'], ['windowCoolingPower', 'Window cooling', 6, 'dash'], ['windowToHabPower', 'Heating by windows', 1, 'dash'], ['windowToHabPower', 'Heat from the habitat into the windows', 1, 'dot', -1]],
        'Friction': [['absorptionFrictionPower', 'Absorption friction', 1, 'dot'], ['connectionFrictionPower', 'Connection friction', 4, 'dot'], ['emissionFrictionPower', 'Emission friction', 7, 'dot'], ['electricCoolingPower', 'Electricity for cooling pumps', 2]]
      } },
    { id: 'structure', title: 'Structural mass per interior volume', y: 'Mass per volume [kg/m³]', per: 'habVolume',
      caption: 'Solid: the structural mass needed to support a component. Dashed: the mass of that component. Support grows steeply once radii approach the co-rotational radius.',
      groups: {
        'Structure vs. supported mass': [['pressureStructuralMass', 'Pressure containment', 4], ['pressureReferenceMass', 'Air & coolant', 4, 'dash'], ['interiorStructuralMass', 'Interior support', 5], ['interiorReferenceMass', 'Interior & absorption cooling', 5, 'dash'], ['hullStructuralMass', 'Hull support', 7], ['hullReferenceMass', 'Hull', 7, 'dash'], ['radiatorStructuralMass', 'Radiator support', 0], ['radiatorReferenceMass', 'Radiator', 0, 'dash'], ['lightStructuralMass', 'Mirror support', 3], ['lightReferenceMass', 'Co-rotating mirrors', 3, 'dash'], ['electricStructuralMass', 'PV support', 6], ['electricReferenceMass', 'Co-rotating PV', 6, 'dash']]
      } },
    { id: 'density', title: 'Main mass components per interior volume', y: 'Mass per volume [kg/m³]', per: 'habVolume',
      caption: 'The total habitat mass per cubic metre has a minimum where hull and structure are both small compared with the interior.',
      groups: {
        'Main components': [['interiorMass', 'Interior', 5], ['hullMass', 'Hull', 7], ['totalCoolingMass', 'Cooling', 0], ['totalStructuralMass', 'Structural', 1], ['totalMass', 'Total habitat', 6, 'dot']]
      } }
  ];
  // A series may hold fewer sizes than the scan will have, or none yet: a scan in the playground arrives in pieces.
  function scanTraces(series, chart, groupName, xKey, t) {
    const xs = series[xKey] || [], per = series[chart.per] || [];
    return chart.groups[groupName].map(([key, label, slot, dash, sign]) => {
      const y = (series[key] || []).map((v, i) => (v === null || per[i] === null || per[i] === undefined || v * (sign || 1) <= 0) ? null : v * (sign || 1) / per[i]);
      return {
        x: xs, y, showlegend: y.some(v => v !== null),   // e.g. no negative part: no entry in the legend
        name: label, mode: 'lines', line: { width: 2, dash: dash || 'solid', color: color(slot, t) },
        hovertemplate: '%{y:.3~e}', connectgaps: false
      };
    });
  }
  // Builds the six scaling charts inside host, each with chips for its series groups.
  // series: {quantity key: [values per size]}. Options: xKey (size axis), idPrefix (ids of the plot elements).
  // Returns {setX(xKey), setSeries(series), redraw(), and for the playground:
  //   setMarker(point)      a vertical line at one habitat: {habPower, habVolume, population}, or null
  //   setReference(series)  the curves of another scan as faint lines behind, or null
  //   setRange(range)       fixes the size axis: {habPower: [min, max], habVolume: ..., population: ...}, or null
  //   set({series, range})  both at once, with one drawing}
  function scanCharts(host, series, opts) {
    opts = opts || {};
    const prefix = opts.idPrefix || 'plot-';
    const group = {};
    let xKey = opts.xKey || 'habPower';
    let marker = null, reference = null, range = null;
    function draw(chart) {
      const t = tokens();
      let traces = scanTraces(series, chart, group[chart.id], xKey, t);
      if (reference) {
        const faint = scanTraces(reference, chart, group[chart.id], xKey, t);
        for (const trace of faint) Object.assign(trace, { opacity: 0.35, showlegend: false, hoverinfo: 'skip', hovertemplate: undefined });
        traces = faint.concat(traces);
      }
      const lay = layout(t, X_TITLES[xKey], chart.y);
      if (range && range[xKey]) lay.xaxis.range = range[xKey].map(Math.log10);
      if (marker && marker[xKey] > 0) {
        lay.shapes = [{ type: 'line', xref: 'x', yref: 'paper', x0: marker[xKey], x1: marker[xKey], y0: 0, y1: 1,
                        line: { color: t.ink3, width: 1.5, dash: 'dash' } }];
      }
      Plotly.react(prefix + chart.id, traces, lay, CONFIG);
    }
    for (const chart of SCAN_CHARTS) {
      const names = Object.keys(chart.groups);
      group[chart.id] = names[0];
      const chips = el('div', { class: 'chips', role: 'group', 'aria-label': 'Series group' });
      if (names.length > 1) {
        for (const n of names) {
          const b = el('button', { class: 'chip', type: 'button', 'aria-pressed': String(n === names[0]), text: n });
          b.addEventListener('click', () => {
            group[chart.id] = n;
            chips.querySelectorAll('.chip').forEach(c => c.setAttribute('aria-pressed', String(c === b)));
            draw(chart);
          });
          chips.appendChild(b);
        }
      }
      host.appendChild(el('div', { class: 'figure' }, [
        el('div', { class: 'figure-head' }, [el('h3', { text: chart.title }), chips]),
        el('div', { class: 'plot', id: prefix + chart.id }),
        el('p', { class: 'caption', text: chart.caption })
      ]));
    }
    const redraw = () => SCAN_CHARTS.forEach(draw);
    redraw();
    return {
      redraw,
      setX(key) { xKey = key; redraw(); },
      setSeries(s) { series = s; redraw(); },
      setMarker(point) { marker = point; redraw(); },
      setReference(s) { reference = s; redraw(); },
      setRange(r) { range = r; redraw(); },
      set(values) { series = values.series; range = values.range; redraw(); }
    };
  }

  // The limits of a size scan (webapi.scanLimits) as list items for a <ul class="limits">.
  const LIMIT_KIND = { above: 'from this size up', below: 'below this size', at: 'at this size' };
  function limitItems(limits) {
    return limits.map(l => el('li', {}, [
      el('div', { class: 'what' }, [el('span', { text: l.label }), l.report ? el('small', { text: l.report }) : el('small', { class: 'kind', text: LIMIT_KIND[l.kind] })]),
      el('div', { class: 'where' }, [
        el('b', { html: fmtPop(l.population) + ' people' }),
        el('span', { html: fmt(l.volume, 2) + ' m³ · ' + fmt(l.power, 2) + ' W' })
      ])
    ]));
  }

  // ---------- gravity distribution ----------
  // runs: [{label, gravity: {gravity: [...], groundFraction: [...]}}]
  function gravityTraces(runs, t) {
    return runs.map((run, i) => ({
      x: run.gravity.gravity, y: run.gravity.groundFraction, name: run.label, mode: 'lines+markers',
      line: { width: 2, color: color(i, t) }, marker: { size: 6, color: color(i, t) },
      hovertemplate: '%{y:.1%} at %{x:.2f} m/s²'
    }));
  }
  function drawGravity(id, runs) {
    const t = tokens();
    const lay = layout(t, 'Gravity [m/s²]', 'Share of ground area', { xType: 'linear', yType: 'linear', hover: 'closest' });
    lay.yaxis.tickformat = '.0%';
    lay.yaxis.rangemode = 'tozero';
    lay.xaxis.rangemode = 'tozero';
    Plotly.react(id, gravityTraces(runs, t), lay, CONFIG);
  }

  // ---------- hull and structural mass of several shapes over size ----------
  // shapeScan: {habVolume: [...], runs: [{label, hullMassPerVolume: [...], structuralMassPerVolume: [...]}]}
  function drawShapeScan(id, shapeScan) {
    const t = tokens();
    const traces = [];
    shapeScan.runs.forEach((run, i) => {
      traces.push({ x: shapeScan.habVolume, y: run.hullMassPerVolume, name: run.label, legendgroup: run.label, mode: 'lines', line: { width: 2, color: color(i, t) }, hovertemplate: 'hull %{y:.3~e}', connectgaps: false });
      traces.push({ x: shapeScan.habVolume, y: run.structuralMassPerVolume, name: run.label + ' structure', legendgroup: run.label, showlegend: false, mode: 'lines', line: { width: 2, dash: 'dot', color: color(i, t) }, hovertemplate: 'structure %{y:.3~e}', connectgaps: false });
    });
    Plotly.react(id, traces, layout(t, 'Interior volume [m³]', 'Mass per volume [kg/m³]'), CONFIG);
  }

  return { $, el, fmt, fmtPop, shapeName, FLAG_LABELS, pills, keyNumbers, tokens, color, onThemeChange, axis, layout, CONFIG,
           X_TITLES, SCAN_CHARTS, scanTraces, scanCharts, limitItems, drawGravity, drawShapeScan };
})();
