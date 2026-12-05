// Web worker of the playground: runs the Python model with Pyodide, off the main thread.
// A module worker. Requests are {id, type, ...}, answers {id, ok: true, result} or {id, ok: false, error: {type, message}}.
//   init                                -> {startMs, modelHash, pyodide}
//   compute, params                     -> the result of webapi.compute(params), plus ms: the time the model took
//   numpy                               -> {} when numpy is loaded
//   geometry, params, resolution, ground -> the result of webapi.geometry(...), plus ms. The positions and indices of
//                                          its parts are a Float32Array and a Uint32Array (null for a line), whose
//                                          buffers are transferred to the page, not copied.
//   scan, params, populations, chunk    -> a size scan in pieces (webapi.Scan). The first piece has `chunk` sizes, the
//                                          later ones as many as take about PIECE_MS, because large habitats take
//                                          a hundred times longer than small ones. Before the answer come events
//                                          {id, progress: true, partial}: first the info of the scan, then one
//                                          piece each. The answer is the last piece, plus ms, or {cancelled: true}.
//   cancel-scan                         -> no answer. The running scan ends as cancelled.
// Just before compute, geometry and scan run, the event {id, begun: true} tells the page that the model works on them now.
// A running Python call cannot be interrupted. So a scan gives way between two pieces: other requests are answered
// then, and a scan that was cancelled or replaced by a newer one stops.
// The model files are served under py/ and listed in py/manifest.json: by docs/serve.py from the repository root, and on
// GitHub Pages from the site the workflow assembled (docs/pages.py). They are not kept in docs.
// numpy, which only the geometry needs, is loaded after the model is ready, so the first results do not wait for it.
import { loadPyodide } from 'https://cdn.jsdelivr.net/pyodide/v314.0.7/full/pyodide.mjs';

const PYODIDE_URL = 'https://cdn.jsdelivr.net/pyodide/v314.0.7/full/';
const PY_DIR = new URL('../py/', import.meta.url);

async function fetchText(url, options) {
  const response = await fetch(url, options);
  if (!response.ok) throw new Error('Could not load ' + url + ' (' + response.status + ')');
  return response.text();
}

let pyodide = null, compute = null, geometry = null, scanStart = null, scanStep = null;

async function start() {
  const t0 = performance.now();
  const manifest = JSON.parse(await fetchText(new URL('manifest.json', PY_DIR), { cache: 'no-cache' }));
  const [py, sources] = await Promise.all([
    loadPyodide({ indexURL: PYODIDE_URL }),
    // the hash in the address makes the browser fetch the files again after a rebuild
    Promise.all(manifest.files.map(async name => [name, await fetchText(new URL(name + '?v=' + manifest.hash, PY_DIR))]))
  ]);
  pyodide = py;
  pyodide.FS.mkdirTree('/model');
  for (const [name, source] of sources) pyodide.FS.writeFile('/model/' + name, source);
  // parameters and results cross the border as JSON text, so no Python objects are left behind in JavaScript
  pyodide.runPython(`
import sys, json
sys.path.insert(0, '/model')
import webapi

def _compute(text):
    return json.dumps(webapi.compute(json.loads(text)))

def _geometry(text, resolution, ground):
    # the description of the scene as JSON text, and the arrays of its parts in the same order: positions, indices, ...
    scene = webapi.geometry(json.loads(text), resolution, ground)
    arrays = []
    for part in scene.get("parts", []):
        arrays.append(part.pop("positions"))
        arrays.append(part.pop("indices"))
    return json.dumps(scene), arrays

_scan = None

def _scan_start(text, populations):
    global _scan
    _scan = None
    try:
        _scan = webapi.Scan(json.loads(text), json.loads(populations))
        return json.dumps(_scan.info())
    except Exception as e:
        return json.dumps({"ok": False, "error": webapi.errorInfo(e)})

def _scan_step(count):
    return json.dumps(_scan.step(count))
`);
  compute = pyodide.globals.get('_compute');
  geometry = pyodide.globals.get('_geometry');
  scanStart = pyodide.globals.get('_scan_start');
  scanStep = pyodide.globals.get('_scan_step');
  return { startMs: Math.round(performance.now() - t0), modelHash: manifest.hash, pyodide: pyodide.version };
}

const started = start();
started.catch(() => {});  // reported with the answer to the next request
// importing it right away takes about a second off the first picture
const numpyLoaded = started.then(() => pyodide.loadPackage('numpy')).then(() => pyodide.runPython('import numpy, geometry'));
numpyLoaded.catch(() => {});

// A numpy array as a typed array with a buffer of its own, which can be transferred.
function ownArray(proxy, Type) {
  const buffer = proxy.getBuffer();
  try {
    return new Type(buffer.data);   // copies out of the memory of Python
  } finally {
    buffer.release();
    proxy.destroy();
  }
}

function computeGeometry(params, resolution, ground) {
  // undefined becomes None in Python (null would not)
  const answer = geometry(JSON.stringify(params), resolution || 96, ground || undefined);
  try {
    const result = JSON.parse(answer.get(0));
    const arrays = answer.get(1);
    const transfer = [];
    (result.parts || []).forEach((part, i) => {
      part.positions = ownArray(arrays.get(2 * i), Float32Array);
      const indices = arrays.get(2 * i + 1);
      part.indices = indices ? ownArray(indices, Uint32Array) : null;
      transfer.push(part.positions.buffer);
      if (part.indices) transfer.push(part.indices.buffer);
    });
    arrays.destroy();
    return [result, transfer];
  } finally {
    answer.destroy();
  }
}

// The scan that is running: a newer scan or cancel-scan changes it, and the loop of the older one stops.
const PIECE_MS = 150, MAX_PIECE = 50;
let scanId = null;
async function runScan(id, params, populations, chunk) {
  const t0 = performance.now();
  scanId = id;
  const info = JSON.parse(scanStart(JSON.stringify(params), JSON.stringify(populations)));
  if (!info.ok) return info;
  self.postMessage({ id, progress: true, partial: info });
  let count = chunk || 10;
  for (;;) {
    const t = performance.now();
    const piece = JSON.parse(scanStep(count));
    count = Math.max(1, Math.min(MAX_PIECE, Math.round(count * PIECE_MS / Math.max(1, performance.now() - t))));
    if (piece.done) {
      piece.ms = performance.now() - t0;
      return piece;
    }
    self.postMessage({ id, progress: true, partial: piece });
    await new Promise(resolve => setTimeout(resolve, 0));   // requests that arrived in the meantime run now
    if (scanId !== id) return { cancelled: true };
  }
}

self.onmessage = async event => {
  const { id, type, params } = event.data;
  try {
    const info = await started;
    if (type === 'init') {
      self.postMessage({ id, ok: true, result: info });
    } else if (type === 'compute') {
      self.postMessage({ id, begun: true });
      const t0 = performance.now();
      const result = JSON.parse(compute(JSON.stringify(params)));
      result.ms = performance.now() - t0;
      self.postMessage({ id, ok: true, result });
    } else if (type === 'scan') {
      self.postMessage({ id, begun: true });
      self.postMessage({ id, ok: true, result: await runScan(id, params, event.data.populations, event.data.chunk) });
    } else if (type === 'cancel-scan') {
      scanId = null;
    } else if (type === 'numpy') {
      await numpyLoaded;
      self.postMessage({ id, ok: true, result: {} });
    } else if (type === 'geometry') {
      await numpyLoaded;
      self.postMessage({ id, begun: true });
      const t0 = performance.now();
      const [result, transfer] = computeGeometry(params, event.data.resolution, event.data.ground);
      result.ms = performance.now() - t0;
      self.postMessage({ id, ok: true, result }, transfer);
    } else {
      throw new Error('Unknown request: ' + type);
    }
  } catch (error) {
    self.postMessage({ id, ok: false, error: { type: 'WorkerError', message: String(error && error.message || error) } });
  }
};
