// Web worker of the playground: runs the Python model with Pyodide, off the main thread.
// A module worker. Requests are {id, type, ...}, answers {id, ok: true, result} or {id, ok: false, error: {type, message}}.
//   init                -> {startMs, modelHash, pyodide}
//   compute, params     -> the result of webapi.compute(params), plus ms: the time the model took
// The model files are the copies in docs/py/, listed in manifest.json, which docs/build.py writes.
import { loadPyodide } from 'https://cdn.jsdelivr.net/pyodide/v314.0.7/full/pyodide.mjs';

const PYODIDE_URL = 'https://cdn.jsdelivr.net/pyodide/v314.0.7/full/';
const PY_DIR = new URL('../py/', import.meta.url);

async function fetchText(url, options) {
  const response = await fetch(url, options);
  if (!response.ok) throw new Error('Could not load ' + url + ' (' + response.status + ')');
  return response.text();
}

let compute = null;

async function start() {
  const t0 = performance.now();
  const manifest = JSON.parse(await fetchText(new URL('manifest.json', PY_DIR), { cache: 'no-cache' }));
  const [pyodide, sources] = await Promise.all([
    loadPyodide({ indexURL: PYODIDE_URL }),
    // the hash in the address makes the browser fetch the files again after a rebuild
    Promise.all(manifest.files.map(async name => [name, await fetchText(new URL(name + '?v=' + manifest.hash, PY_DIR))]))
  ]);
  pyodide.FS.mkdirTree('/model');
  for (const [name, source] of sources) pyodide.FS.writeFile('/model/' + name, source);
  // parameters and results cross the border as JSON text, so no Python objects are left behind in JavaScript
  pyodide.runPython(`
import sys, json
sys.path.insert(0, '/model')
import webapi

def _compute(text):
    return json.dumps(webapi.compute(json.loads(text)))
`);
  compute = pyodide.globals.get('_compute');
  return { startMs: Math.round(performance.now() - t0), modelHash: manifest.hash, pyodide: pyodide.version };
}

const started = start();
started.catch(() => {});  // reported with the answer to the next request

self.onmessage = async event => {
  const { id, type, params } = event.data;
  try {
    const info = await started;
    if (type === 'init') {
      self.postMessage({ id, ok: true, result: info });
    } else if (type === 'compute') {
      const t0 = performance.now();
      const result = JSON.parse(compute(JSON.stringify(params)));
      result.ms = performance.now() - t0;
      self.postMessage({ id, ok: true, result });
    } else {
      throw new Error('Unknown request: ' + type);
    }
  } catch (error) {
    self.postMessage({ id, ok: false, error: { type: 'WorkerError', message: String(error && error.message || error) } });
  }
};
