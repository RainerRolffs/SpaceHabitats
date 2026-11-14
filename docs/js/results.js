// The result tabs of the playground: Summary, Results and Gravity for one habitat, and the empty panel of the
// Size scan tab, which scan.js fills.
//   const results = createResults(host, quantities, onTab);
//   results.show(result, {name, stale, note})   result: {results, flags, reports, gravity} as webapi.compute returns it
//   results.setTab('summary' | 'results' | 'gravity' | 'scan')
//   results.panel(id)                           the element of a tab panel
//   loadPlotly()                                loads the chart library once; a promise
const { el, fmt } = window.SH;

const PLOTLY_URL = 'https://cdnjs.cloudflare.com/ajax/libs/plotly.js/3.1.0/plotly.min.js';
let plotly = null;
// Plotly is large and only the tabs with charts need it, so it is loaded when one of them is first opened.
export function loadPlotly() {
  if (!plotly) {
    plotly = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = PLOTLY_URL;
      s.onload = resolve;
      s.onerror = () => { plotly = null; reject(new Error('The chart library could not be loaded.')); };
      document.head.append(s);
    });
  }
  return plotly;
}

export function createResults(host, quantities, onTab) {
  const TABS = [['summary', 'Summary'], ['results', 'Results'], ['gravity', 'Gravity'], ['scan', 'Size scan']];
  let tab = 'summary', current = null, currentName = '';

  const tablist = el('div', { class: 'tabs', role: 'tablist' });
  const note = el('p', { class: 'result-note', hidden: '' });
  const panels = {};
  const buttons = {};
  const panelHost = el('div', { class: 'tab-panels' }, [note]);
  for (const [id, title] of TABS) {
    buttons[id] = el('button', { class: 'tab', type: 'button', role: 'tab', id: 'tab-' + id, 'aria-controls': 'panel-' + id, text: title });
    buttons[id].addEventListener('click', () => { api.setTab(id); if (onTab) onTab(id); });
    tablist.append(buttons[id]);
    panels[id] = el('div', { class: 'tab-panel ' + id, role: 'tabpanel', id: 'panel-' + id, 'aria-labelledby': 'tab-' + id });
    panelHost.append(panels[id]);
  }
  host.append(tablist, panelHost);

  // ---------- summary ----------
  const summary = panels.summary;

  // ---------- all results ----------
  const filterBox = el('input', { type: 'search', placeholder: 'Filter quantities', 'aria-label': 'Filter quantities' });
  const tbody = el('tbody');
  const rows = [];   // {tr, group, text, value}
  let groupRow = null;
  for (const q of quantities) {
    if (!groupRow || groupRow.group !== q.group) {
      groupRow = { group: q.group, tr: el('tr', { class: 'group' }, [el('td', { colspan: '3', text: q.group })]), members: [] };
      rows.push(groupRow);
      tbody.append(groupRow.tr);
    }
    const value = el('td', { class: 'num' });
    const tr = el('tr', {}, [el('td', { text: q.label }), value, el('td', { class: 'unit', text: q.unit })]);
    const row = { tr, key: q.key, value, text: (q.label + ' ' + q.group + ' ' + q.key + ' ' + q.unit).toLowerCase() };
    groupRow.members.push(row);
    tbody.append(tr);
  }
  panels.results.append(el('div', { class: 'result-filter' }, [filterBox]),
    el('div', { class: 'table-wrap' }, [el('table', {}, [
      el('thead', {}, [el('tr', {}, [el('th', { text: 'Quantity' }), el('th', { class: 'num', text: 'Value' }), el('th', { text: 'Unit' })])]), tbody])]));
  filterBox.addEventListener('input', () => {
    const s = filterBox.value.trim().toLowerCase();
    for (const g of rows) {
      let visible = 0;
      for (const r of g.members) { r.tr.hidden = !!s && !r.text.includes(s); if (!r.tr.hidden) visible++; }
      g.tr.hidden = visible === 0;
    }
  });

  // ---------- gravity ----------
  const plot = el('div', { class: 'plot', id: 'pgGravity' });
  const plotMessage = el('p', { class: 'result-note', hidden: '' });
  panels.gravity.append(plotMessage, plot,
    el('p', { class: 'caption', text: 'Share of the total ground area on each floor, plotted at the gravity of that floor. The outermost floor sits at the maximum gravity.' }));
  async function drawGravity() {
    if (tab !== 'gravity' || !current) return;
    try {
      await loadPlotly();
      plotMessage.hidden = true;
      if (tab === 'gravity' && current) window.SH.drawGravity('pgGravity', [{ label: currentName, gravity: current.gravity }]);
    } catch (error) {
      plotMessage.hidden = false;
      plotMessage.textContent = error.message;
    }
  }
  if (window.ResizeObserver) new ResizeObserver(() => { if (tab === 'gravity' && window.Plotly && plot.data) window.Plotly.Plots.resize(plot); }).observe(plot);
  window.SH.onThemeChange(drawGravity);

  function render() {
    if (!current) return;
    const r = current.results;
    const warnings = current.reports.map(text => el('p', { class: 'report', text }));
    summary.replaceChildren(window.SH.keyNumbers(r), window.SH.pills(current.flags), ...warnings);
    for (const g of rows) for (const row of g.members) row.value.innerHTML = fmt(r[row.key], 4);
    drawGravity();
  }

  const api = {
    show(result, options) {
      options = options || {};
      current = result;
      currentName = options.name || '';
      host.classList.toggle('stale', !!options.stale);
      note.hidden = !options.note;
      note.textContent = options.note || '';
      render();
    },
    setTab(id) {
      if (!panels[id]) id = 'summary';
      tab = id;
      for (const [t] of TABS) {
        buttons[t].setAttribute('aria-selected', String(t === id));
        panels[t].hidden = t !== id;
      }
      drawGravity();
    },
    panel: id => panels[id],
    get tab() { return tab; }
  };
  api.setTab('summary');
  return api;
}
