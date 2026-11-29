// A small globe of directions for the panel of the ship's state (flight.js): a direction is a point on the sphere,
// seen obliquely from above, so that front and back can be told apart (the back is drawn hollow). The pole is the
// third axis (z, towards the Sun), the equator the plane of the first two.
//   const globe = createSphere({ title, axes: [label1, label2, label3] })
//   globe.el                    the element: the picture and a caption below it
//   globe.setAxes(labels)       the names written at the tips of the three axes
//   globe.update(points, caption)
//                               points: [{direction: [a, b, c], className, title, label}], directions in the axes of the
//                               globe, of any length (zero: the point is not drawn); label: a short name written
//                               beside the point. caption: the text below, if any.
//   projectSphere(direction)    {x, y, front}: where a direction is drawn, x to the right and y up, on a sphere of radius 1

const SVG = 'http://www.w3.org/2000/svg';
const ELEVATION = 22 * Math.PI / 180;   // the eye looks from this far above the equator
const AZIMUTH = 35 * Math.PI / 180;     // and from between the first and the second axis, nearer the first
const R = 44;                           // radius of the drawing, in units of the viewBox
const TIP = 1.2;                        // the axis names stand this far out

const eye = [Math.cos(ELEVATION) * Math.cos(AZIMUTH), Math.cos(ELEVATION) * Math.sin(AZIMUTH), Math.sin(ELEVATION)];
const right = [-Math.sin(AZIMUTH), Math.cos(AZIMUTH), 0];
const up = [-Math.sin(ELEVATION) * Math.cos(AZIMUTH), -Math.sin(ELEVATION) * Math.sin(AZIMUTH), Math.cos(ELEVATION)];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Where a direction is drawn: x to the right, y up, on a sphere of radius 1; front: on the half towards the eye. */
export function projectSphere(direction) {
  const length = Math.hypot(...direction);
  const d = length > 0 ? direction.map(x => x / length) : [0, 0, 0];
  return { x: dot(d, right), y: dot(d, up), front: dot(d, eye) >= 0 };
}

function el(tag, attrs) {
  const n = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs || {})) n.setAttribute(k, v);
  return n;
}
const at = d => { const p = projectSphere(d); return [R * p.x, -R * p.y, p.front]; };
// a great circle as a path, the front part solid and the back part dashed: points of angle t from a and b
function circle(a, b) {
  const paths = { true: '', false: '' };
  let previous = null;
  for (let i = 0; i <= 96; i++) {
    const t = i / 96 * 2 * Math.PI;
    const [x, y, front] = at([0, 1, 2].map(k => Math.cos(t) * a[k] + Math.sin(t) * b[k]));
    paths[front] += (front === previous ? 'L' : 'M') + x.toFixed(2) + ' ' + y.toFixed(2);
    previous = front;
  }
  return [paths.true, paths.false];
}

export function createSphere(options = {}) {
  const svg = el('svg', { viewBox: '-62 -58 124 116', class: 'sphere', role: 'img', 'aria-label': options.title || 'Directions' });
  svg.append(el('circle', { r: R, class: 'sphere-outline' }));
  for (const [a, b, cls] of [[[1, 0, 0], [0, 1, 0], 'sphere-equator'], [[1, 0, 0], [0, 0, 1], 'sphere-meridian'], [[0, 1, 0], [0, 0, 1], 'sphere-meridian']]) {
    const [front, back] = circle(a, b);
    svg.append(el('path', { d: back, class: cls + ' back' }), el('path', { d: front, class: cls }));
  }
  const labels = [];
  for (const axis of [[1, 0, 0], [0, 1, 0], [0, 0, 1]]) {
    const [x, y, front] = at(axis);
    svg.append(el('line', { x1: 0, y1: 0, x2: x.toFixed(2), y2: y.toFixed(2), class: 'sphere-axis' + (front ? '' : ' back') }));
    const text = el('text', { x: (x * TIP).toFixed(1), y: (y * TIP + 3).toFixed(1), class: 'sphere-label', 'text-anchor': 'middle' });
    labels.push(text);
    svg.append(text);
  }
  const marks = el('g');
  svg.append(marks);
  const caption = document.createElement('div');
  caption.className = 'sphere-caption';
  const root = document.createElement('figure');
  root.className = 'sphere-box';
  if (options.title) root.title = options.title;
  root.append(svg, caption);

  function setAxes(names) { labels.forEach((t, i) => { t.textContent = names[i] || ''; }); }
  setAxes(options.axes || ['x', 'y', 'z']);

  function update(points, text) {
    marks.replaceChildren();
    for (const point of points) {
      if (!(Math.hypot(...point.direction) > 0)) continue;
      const [x, y, front] = at(point.direction);
      const g = el('g', { class: 'sphere-point ' + (point.className || '') + (front ? '' : ' back') });
      g.append(el('line', { x1: 0, y1: 0, x2: x.toFixed(2), y2: y.toFixed(2) }), el('circle', { cx: x.toFixed(2), cy: y.toFixed(2), r: 4.2 }));
      if (point.label) {
        // beside the point, away from the centre; near the centre to the right
        const away = Math.hypot(x, y);
        const [dx, dy] = away > 8 ? [x / away, y / away] : [1, 0];
        const text = el('text', { x: (x + dx * 8).toFixed(1), y: (y + dy * 8 + 3).toFixed(1), class: 'sphere-point-label',
                                  'text-anchor': dx > 0.35 ? 'start' : dx < -0.35 ? 'end' : 'middle' });
        text.textContent = point.label;
        g.append(text);
      }
      if (point.title) { const t = el('title'); t.textContent = point.title; g.append(t); }
      // points on the front are drawn last, over those behind
      if (front) marks.append(g); else marks.prepend(g);
    }
    if (caption.textContent !== (text || '')) caption.textContent = text || '';
    caption.hidden = !text;
  }
  return { el: root, setAxes, update };
}
