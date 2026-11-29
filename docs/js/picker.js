// The model picker of the playground: a dialog with all predefined models, grouped.
//   const picker = createPicker(dialog, presets, onPick);   onPick(preset) when one is chosen
//   picker.open(currentId)
// A preset is {id, group, name, shape, population, sketch}.
const { el, fmtPop, shapeName } = window.SH;

export function createPicker(dialog, presets, onPick) {
  const body = el('div', { class: 'dlg-body picker-body' });
  const close = el('button', { class: 'btn', type: 'button', text: 'Close' });
  dialog.append(el('div', { class: 'dlg-head' }, [el('h3', { text: 'Open a predefined model' }), close]), body);
  close.addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });

  const entries = new Map();
  const groups = [];
  for (const p of presets) {
    let g = groups.find(x => x.title === p.group);
    if (!g) {
      g = { title: p.group, list: el('div', { class: 'picks' }) };
      groups.push(g);
      body.append(el('section', { class: 'pick-group' }, [el('h4', { text: p.group }), g.list]));
    }
    const picture = p.sketch
      ? el('span', { class: 'pick-img' }, [el('img', { src: p.sketch, alt: '', loading: 'lazy' })])
      : el('span', { class: 'pick-img none', text: 'no sketch' });
    const button = el('button', { class: 'pick', type: 'button' }, [
      picture,
      el('span', { class: 'pick-text' }, [
        el('b', { text: p.label }),
        el('small', { html: shapeName(p.shape) + ' · ' + fmtPop(p.population) + (p.population === 1 ? ' person' : ' people') })
      ])
    ]);
    button.addEventListener('click', () => { dialog.close(); onPick(p); });
    entries.set(p.id, button);
    g.list.append(button);
  }

  return {
    open(currentId) {
      entries.forEach((b, id) => b.setAttribute('aria-current', String(id === currentId)));
      dialog.showModal();
      const current = entries.get(currentId);
      if (current) current.focus();
    }
  };
}
