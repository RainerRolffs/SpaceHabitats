// A check of the flight picture for the browser console, not a node test: it needs the page and the graphics card.
// Open the playground with a flight (…#preset=examples.4&fly=1), then run in the console:
//   const check = await import('./js/test/jitter-check.js'); await check.run()
// It freezes the rotation, puts the ship one metre from the hull next to a panel line, moves it sideways in forty
// steps of one millimetre and finds the line in each picture. The line has to move evenly. Result: how far it is
// from the straight line through all its places, in pixels. A fault of single precision would show as jumps of
// many pixels on a large hull.
import * as fc from '../flightcore.js';

export async function run(distance = 1, steps = 40, stepLength = 0.001) {
  const viewer = window.SH_VIEWER, flight = window.SH_FLIGHT;
  if (!flight || !flight.isOpen) throw new Error('Open the flight first.');
  const spin = document.querySelector('#flight .fcheck input');
  if (spin.checked) { spin.checked = false; spin.dispatchEvent(new Event('change')); }

  // a point of the hull on a panel line: as far out as possible, at the angle zero of the hull
  let vertex = null;
  for (const part of viewer.corotating.children) {
    if (!part.isMesh || part.userData.group !== 'hull') continue;
    const p = part.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      if (x <= 0 || Math.abs(y) > 1e-3 * x) continue;
      const score = x - Math.abs(z) * 0.5;
      if (!vertex || score > vertex.score) vertex = { score, x, z };
    }
  }
  if (!vertex) throw new Error('No hull is shown at the angle zero. Choose "Hull" in the view, or another shape.');
  const angle = flight.hullAngle;
  const turned = p => [Math.cos(angle) * p[0] - Math.sin(angle) * p[1], Math.sin(angle) * p[0] + Math.cos(angle) * p[1], p[2]];
  const z = vertex.z * 0.6;
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d', { willReadFrequently: true });
  const columns = [];
  let size = '';
  for (let i = 0; i < steps; i++) {
    const y = distance * 0.25 - i * stepLength;
    const r = turned([vertex.x + distance, y, z]);
    flight.state = Object.assign({}, flight.state, { r, v: [0, 0, 0], warp: 1, q: fc.lookAt(r, turned([0, y, z])) });
    await new Promise(done => setTimeout(done, 60));
    const image = new Image();
    image.src = viewer.snapshot();
    await image.decode();
    canvas.width = image.width;
    canvas.height = image.height;
    context.drawImage(image, 0, 0);
    const data = context.getImageData(0, Math.floor(image.height * 0.35), image.width, 1).data;
    // the line is the column that is darkest against its neighbourhood. Its place is refined to a part of a pixel.
    const green = x => data[4 * Math.min(image.width - 1, Math.max(0, x)) + 1];
    const dark = x => (green(x - 6) + green(x + 6)) / 2 - green(x);
    let at = 0;
    for (let x = 6; x < image.width - 6; x++) if (dark(x) > dark(at)) at = x;
    let sum = 0, weighted = 0;
    for (let x = at - 3; x <= at + 3; x++) { const d = Math.max(0, dark(x)); sum += d; weighted += d * x; }
    columns.push(dark(at) > 8 ? weighted / sum : NaN);
    size = image.width + 'x' + image.height;
  }
  // the line moves evenly with the ship: how far it is from the straight line through all its places
  const found = columns.map((c, i) => [i, c]).filter(([, c]) => !isNaN(c));
  const n = found.length, mi = found.reduce((t, [i]) => t + i, 0) / n, mc = found.reduce((t, [, c]) => t + c, 0) / n;
  const slope = found.reduce((t, [i, c]) => t + (i - mi) * (c - mc), 0) / found.reduce((t, [i]) => t + (i - mi) * (i - mi), 0);
  const residuals = found.map(([i, c]) => c - (mc + slope * (i - mi)));
  return {
    hullRadius: vertex.x, distance, picture: size,
    lineFound: n + ' of ' + steps,
    pixelsPerStep: slope,
    maxResidualPixels: Math.max(...residuals.map(Math.abs)),
    residuals: residuals.map(x => x.toFixed(2)).join(' ')
  };
}
