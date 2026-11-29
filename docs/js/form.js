// The parameter form of the playground: one control per input parameter, built from the metadata in data.js.
//   const form = createForm(host, params, onChange);     onChange(name, value) for every valid edit
//   form.set(base, values)      base: the values of the opened model, values: the current ones
//   form.setModelError(error)   error: {message, parameterHint} from the model, or null
//   form.setChangedOnly(on)     show only parameters that differ from the opened model
const { el } = window.SH;

const OPEN_GROUPS = ['Habitat', 'Geometry'];
// Where the comment in the source does not fit a form for one habitat
const DESCRIPTIONS = { population: 'number of people, which sets the size of the habitat' };
const NUMBER = /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i;

// Numbers as they are typed: 1e6 rather than 1000000, and no rounding noise.
export function formatNumber(v) {
  if (typeof v !== 'number') return String(v);
  if (v === 0) return '0';
  const a = Math.abs(v);
  const n = Number(v.toPrecision(12));
  if (a >= 1e6 || a < 1e-4) return n.toExponential().replace('e+', 'e');
  return String(n);
}
export function formatValue(param, v) {
  if (param.type === 'bool') return v ? 'true' : 'false';
  return param.type === 'number' ? formatNumber(v) : String(v);
}

// Returns {value} or {error}.
export function parseValue(param, text) {
  if (param.type === 'bool') return text === 'true' || text === true ? { value: true } : text === 'false' || text === false ? { value: false } : { error: 'must be true or false' };
  if (param.type === 'enum') return param.choices.includes(text) ? { value: text } : { error: 'must be one of ' + param.choices.join(', ') };
  const t = String(text).trim().replace(/\s+/g, '');
  if (!NUMBER.test(t)) return { error: t === '' ? 'needs a number' : 'is not a number. Write 1e6 for a million' };
  const value = Number(t);
  if (!isFinite(value)) return { error: 'is too large' };
  if (param.min !== null && param.min !== undefined) {
    if (param.exclusiveMin && value <= param.min) return { error: 'must be greater than ' + formatNumber(param.min) };
    if (value < param.min) return { error: 'must be at least ' + formatNumber(param.min) };
  }
  if (param.max !== null && param.max !== undefined && value > param.max) return { error: 'must be at most ' + formatNumber(param.max) };
  return { value };
}

export function createForm(host, params, onChange) {
  let base = {}, values = {}, changedOnly = false, search = '', modelError = null;
  const fields = new Map();   // name -> {param, row, control, was, error, invalid}
  const groups = [];          // {details, count, names, userOpen}

  // ---------- tools ----------
  const searchBox = el('input', { type: 'search', placeholder: 'Search parameters', 'aria-label': 'Search parameters' });
  const changedBox = el('input', { type: 'checkbox', id: 'changedOnly' });
  const errorBox = el('div', { class: 'form-error', role: 'alert', hidden: '' });
  const empty = el('p', { class: 'form-empty', hidden: '' });
  host.append(el('div', { class: 'form-tools' }, [searchBox, el('label', { class: 'check', for: 'changedOnly' }, [changedBox, 'changed only']), errorBox]));
  searchBox.addEventListener('input', () => { search = searchBox.value.trim().toLowerCase(); filter(); });
  changedBox.addEventListener('change', () => { changedOnly = changedBox.checked; filter(); if (api.onChangedOnly) api.onChangedOnly(changedOnly); });

  // ---------- fields ----------
  function control(param) {
    if (param.type === 'enum') return el('select', { id: 'p-' + param.name }, param.choices.map(c => el('option', { value: c, text: c })));
    if (param.type === 'bool') return el('input', { type: 'checkbox', id: 'p-' + param.name });
    return el('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', spellcheck: 'false', id: 'p-' + param.name });
  }
  function read(f) {
    if (f.param.type === 'bool') return { value: f.control.checked };
    return parseValue(f.param, f.control.value);
  }
  function write(f, v) {
    if (f.param.type === 'bool') f.control.checked = !!v; else f.control.value = formatValue(f.param, v);
  }
  function edited(f) {
    const r = read(f);
    f.invalid = r.error ? f.param.name + ' ' + r.error : null;
    if (!r.error) {
      values[f.param.name] = r.value;
      onChange(f.param.name, r.value);
    }
    mark(f);
    if (f.param.name === 'shapeType') fields.forEach(mark);
    counts();
    if (changedOnly) filter(f);
  }

  let group = null;
  for (const param of params) {
    if (!group || group.title !== param.group) {
      const count = el('span', { class: 'count' });
      const body = el('div', { class: 'pgroup-body' });
      const details = el('details', { class: 'pgroup' }, [el('summary', {}, [el('span', { text: param.group }), count]), body]);
      details.open = OPEN_GROUPS.includes(param.group);
      group = { title: param.group, details, body, count, names: [], userOpen: details.open };
      details.addEventListener('toggle', () => { if (!filtering()) group_(details).userOpen = details.open; });
      groups.push(group);
      host.append(details);
    }
    const f = { param, control: control(param), invalid: null };
    const reset = el('button', { class: 'reset', type: 'button', title: 'Back to the value of the opened model', text: 'reset' });
    f.was = el('div', { class: 'field-was', hidden: '' }, [el('span', {}), reset]);
    f.error = el('div', { class: 'field-error', hidden: '' });
    const name = el('label', { class: 'field-name', for: 'p-' + param.name }, [el('code', { text: param.name })]);
    if (param.unit) name.append(el('span', { class: 'unit', text: param.unit.split('=')[0].replace('^2', '²').replace('^3', '³') }));
    f.row = el('div', { class: 'field', 'data-name': param.name }, [name, f.control]);
    const description = DESCRIPTIONS[param.name] || param.comment;
    if (description) f.row.append(el('div', { class: 'field-desc', text: description }));
    f.row.append(f.was, f.error);
    f.haystack = (param.name + ' ' + description + ' ' + param.unit + ' ' + param.group).toLowerCase();
    f.control.addEventListener(param.type === 'number' ? 'input' : 'change', () => edited(f));
    if (param.type === 'number') f.control.addEventListener('blur', () => { if (!f.invalid) write(f, values[param.name]); });
    reset.addEventListener('click', () => { write(f, base[param.name]); edited(f); });
    fields.set(param.name, f);
    group.names.push(param.name);
    group.body.append(f.row);
  }
  host.append(empty);
  const group_ = details => groups.find(g => g.details === details);

  // ---------- marks ----------
  const isChanged = name => values[name] !== base[name];
  function mark(f) {
    const p = f.param;
    const changed = isChanged(p.name);
    f.row.classList.toggle('changed', changed);
    f.was.hidden = !changed;
    if (changed) f.was.firstChild.textContent = 'opened model: ' + formatValue(p, base[p.name]);
    f.row.classList.toggle('dim', !!p.appliesTo && !p.appliesTo.includes(values.shapeType));
    f.row.title = f.row.classList.contains('dim') ? 'Not used by the shape ' + values.shapeType : '';
    const hinted = modelError && modelError.parameterHint === p.name ? modelError.message : null;
    const message = f.invalid || hinted;
    f.row.classList.toggle('invalid', !!message);
    f.error.hidden = !message;
    f.error.textContent = message || '';
  }
  function counts() {
    for (const g of groups) {
      const n = g.names.filter(isChanged).length;
      g.count.textContent = n ? n + ' changed' : '';
    }
  }
  const filtering = () => changedOnly || search !== '';
  // keep: a field that stays visible although it no longer matches, so it does not vanish while it is edited
  function filter(keep) {
    let shown = 0;
    for (const g of groups) {
      let visible = 0;
      for (const name of g.names) {
        const f = fields.get(name);
        const show = f === keep || ((!changedOnly || isChanged(name) || !!f.invalid) && (!search || f.haystack.includes(search)));
        f.row.hidden = !show;
        if (show) visible++;
      }
      g.details.hidden = visible === 0;
      g.details.open = filtering() ? true : g.userOpen;
      shown += visible;
    }
    empty.hidden = shown > 0;
    empty.textContent = shown > 0 ? '' : search ? 'No parameter matches "' + searchBox.value.trim() + '".' : 'No parameter differs from the opened model.';
  }
  function showError() {
    errorBox.hidden = !modelError;
    errorBox.textContent = modelError ? modelError.message : '';
  }

  const api = {
    set(newBase, newValues) {
      base = newBase;
      values = Object.assign({}, newValues);
      fields.forEach(f => { f.invalid = null; write(f, values[f.param.name]); mark(f); });
      counts();
      filter();
    },
    setModelError(error) {
      modelError = error;
      showError();
      fields.forEach(mark);
      if (error && error.parameterHint && fields.has(error.parameterHint)) {   // make the field concerned visible
        const f = fields.get(error.parameterHint);
        const g = groups.find(x => x.names.includes(error.parameterHint));
        if (!filtering() && !g.details.open) { g.details.open = true; g.userOpen = true; }
        if (f.row.hidden) filter(f);
      }
    },
    // sets one value from outside the form, as if it had been typed
    setValue(name, value) { const f = fields.get(name); write(f, value); edited(f); },
    setChangedOnly(on) { changedOnly = !!on; changedBox.checked = changedOnly; filter(); },
    get changedOnly() { return changedOnly; },
    get invalidCount() { let n = 0; fields.forEach(f => { if (f.invalid) n++; }); return n; },
    onChangedOnly: null
  };
  return api;
}
