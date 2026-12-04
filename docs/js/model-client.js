// Promise interface to the model in the web worker (worker.js).
//   const model = createModel(onStatus);
//   model.ready                   resolves with {startMs, modelHash, pyodide} when Python and the model are loaded
//   await model.compute(params)   resolves with the result of webapi.compute, or {superseded: true}
//   await model.geometry(params, {resolution, ground})
//                                 resolves with the result of webapi.geometry, its arrays as typed arrays, or {superseded: true}
//   await model.scan(params, populations, onProgress, chunk)
//                                 a size scan in pieces: the first of `chunk` sizes (10 if not given), the later
//                                 ones of about 150 ms each. onProgress gets the info of the scan first, then every
//                                 piece but the last (see webapi.Scan). Resolves with the last piece, or {superseded: true}
//   model.cancelScan()            the running scan resolves as superseded within one piece
// The first geometry also waits for numpy, which the worker loads after the model.
// Latest wins, for each of the three kinds on its own: when a newer call of the same kind was made in the meantime,
// the older call resolves as superseded, and its request is not even sent if it had not left yet. A request without
// an answer or a piece of a scan within TIMEOUT_MS from when the worker began with it means the model hangs on its input: the worker is then replaced, because a running
// Python call cannot be interrupted.
const TIMEOUT_MS = 20000;

export function createModel(onStatus) {
  let worker, ready, numpyReady, nextId = 1;
  const latest = { compute: 0, geometry: 0, scan: 0 };
  const pending = new Map();
  const status = (state, detail) => { if (onStatus) onStatus(state, detail); };

  function failAll(error) {
    for (const p of pending.values()) p.reject(error);
    pending.clear();
  }

  function request(type, payload, progress, begun) {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject, progress, begun });
      worker.postMessage(Object.assign({ id, type }, payload));
    });
  }

  function start() {
    status('loading');
    worker = new Worker(new URL('worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = event => {
      const p = pending.get(event.data.id);
      if (!p) return;
      if (event.data.begun) { if (p.begun) p.begun(); return; }
      if (event.data.progress) { if (p.progress) p.progress(event.data.partial); return; }
      pending.delete(event.data.id);
      if (event.data.ok) p.resolve(event.data.result); else p.reject(new Error(event.data.error.message));
    };
    worker.onerror = event => {
      event.preventDefault();
      failAll(new Error('The model could not be started' + (event.message ? ': ' + event.message : '. Is the network reachable?')));
    };
    ready = request('init');
    numpyReady = null;
    ready.then(info => status('ready', info), error => status('failed', error));
    return ready;
  }

  function restart() {
    worker.terminate();
    failAll(new Error('The model did not finish within ' + TIMEOUT_MS / 1000 + ' s with these parameters. It was restarted.'));
    start();
  }

  // numpy is loaded once per worker. This may take long on a slow connection, so the watchdog does not cover it.
  function numpy() {
    if (!numpyReady) numpyReady = request('numpy');
    return numpyReady;
  }

  async function latestOnly(type, payload, onProgress) {
    const ticket = ++latest[type];
    await ready;
    if (type === 'geometry') await numpy();
    if (ticket !== latest[type]) return { superseded: true };
    let timer = setTimeout(restart, TIMEOUT_MS);
    const alive = () => { clearTimeout(timer); timer = setTimeout(restart, TIMEOUT_MS); };
    const progress = partial => {   // every piece shows that the model is alive
      alive();
      if (onProgress && ticket === latest[type]) onProgress(partial);
    };
    try {
      // the worker answers one request after the other: the time counts from when it begins with this one
      const result = await request(type, payload, progress, alive);
      return ticket === latest[type] && !result.cancelled ? result : { superseded: true };
    } finally {
      clearTimeout(timer);
    }
  }

  start();
  return {
    compute: params => latestOnly('compute', { params }),
    geometry: (params, options) => latestOnly('geometry', Object.assign({ params }, options)),
    scan: (params, populations, onProgress, chunk) => latestOnly('scan', { params, populations, chunk }, onProgress),
    cancelScan() { latest.scan++; if (worker) worker.postMessage({ type: 'cancel-scan' }); },
    get ready() { return ready; }
  };
}
