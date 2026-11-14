// Promise interface to the model in the web worker (worker.js).
//   const model = createModel(onStatus);
//   model.ready                  resolves with {startMs, modelHash, pyodide} when Python and the model are loaded
//   await model.compute(params)  resolves with the result of webapi.compute, or {superseded: true}
// Latest wins: when a newer compute() was called in the meantime, the older call resolves as superseded and
// its request is not even sent if it had not left yet. A request without an answer within TIMEOUT_MS means the
// model hangs on its input: the worker is then replaced, because a running Python call cannot be interrupted.
const TIMEOUT_MS = 20000;

export function createModel(onStatus) {
  let worker, ready, nextId = 1, latest = 0;
  const pending = new Map();
  const status = (state, detail) => { if (onStatus) onStatus(state, detail); };

  function failAll(error) {
    for (const p of pending.values()) p.reject(error);
    pending.clear();
  }

  function request(type, payload) {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      worker.postMessage(Object.assign({ id, type }, payload));
    });
  }

  function start() {
    status('loading');
    worker = new Worker(new URL('worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = event => {
      const p = pending.get(event.data.id);
      if (!p) return;
      pending.delete(event.data.id);
      if (event.data.ok) p.resolve(event.data.result); else p.reject(new Error(event.data.error.message));
    };
    worker.onerror = event => {
      event.preventDefault();
      failAll(new Error('The model could not be started' + (event.message ? ': ' + event.message : '. Is the network reachable?')));
    };
    ready = request('init');
    ready.then(info => status('ready', info), error => status('failed', error));
    return ready;
  }

  function restart() {
    worker.terminate();
    failAll(new Error('The model did not finish within ' + TIMEOUT_MS / 1000 + ' s with these parameters. It was restarted.'));
    start();
  }

  async function compute(params) {
    const ticket = ++latest;
    await ready;
    if (ticket !== latest) return { superseded: true };
    const timer = setTimeout(restart, TIMEOUT_MS);
    try {
      const result = await request('compute', { params });
      return ticket === latest ? result : { superseded: true };
    } finally {
      clearTimeout(timer);
    }
  }

  start();
  return { compute, get ready() { return ready; } };
}
