// IndexedDB storage. All data lives on the phone until the server confirms it.

const STORES = {
  tests: { keyPath: 'id' },
  points: { keyPath: 'id', index: 'testId' },
  track: { keyPath: 'seq', autoIncrement: true, index: 'testId' },
  media: { keyPath: 'id', index: 'testId', more: ['visitaId', 'radioId', 'repetidoraId'] },
  settings: { keyPath: 'key' },
  queue: { keyPath: 'id' },
  visitas: { keyPath: 'id' }, // v2: Cámara SDT
  registros: { keyPath: 'key', index: 'tabla' }, // v3: SHEKINAAP records '<tabla>:<id>'
  revisiones: { keyPath: 'id' }, // v4: Mantenimiento de radios
  radios: { keyPath: 'id', index: 'revisionId' },
  visitasRep: { keyPath: 'id' }, // v5: Mantenimiento de repetidoras
  repetidoras: { keyPath: 'id', index: 'visitaRepId' },
};
const VERSION = 5;

let dbPromise = null;

export function openDB(name = 'pruebasVHF') {
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(name, VERSION);
    // Only adds stores and indexes: data saved by older versions stays untouched.
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const [store, cfg] of Object.entries(STORES)) {
        const os = db.objectStoreNames.contains(store)
          ? req.transaction.objectStore(store)
          : db.createObjectStore(store, { keyPath: cfg.keyPath, autoIncrement: !!cfg.autoIncrement });
        for (const ix of [cfg.index, ...(cfg.more || [])].filter(Boolean)) {
          if (!os.indexNames.contains(ix)) os.createIndex(ix, ix);
        }
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  navigator.storage?.persist?.().catch(() => {});
  return dbPromise;
}

function db() {
  return dbPromise || openDB();
}

function wrap(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function store(name, mode = 'readonly') {
  return (await db()).transaction(name, mode).objectStore(name);
}

/** Stores an object; returns its key (the generated seq for track). */
export async function put(name, obj) {
  return wrap((await store(name, 'readwrite')).put(obj));
}

export async function get(name, id) {
  return wrap((await store(name)).get(id));
}

export async function all(name) {
  return wrap((await store(name)).getAll());
}

export async function byTest(name, testId) {
  return wrap((await store(name)).index('testId').getAll(testId));
}

/** Records whose index matches value; without value, every record that has the indexed field. */
export async function byIndex(name, index, value) {
  return wrap((await store(name)).index(index).getAll(value));
}

export async function del(name, id) {
  return wrap((await store(name, 'readwrite')).delete(id));
}

export async function getSetting(key, def = undefined) {
  const row = await get('settings', key);
  return row === undefined ? def : row.value;
}

export async function setSetting(key, value) {
  return put('settings', { key, value });
}

/** {persisted, freeMB|null, low} — low when less than 200 MB remain. */
export async function storageStatus() {
  let persisted = false, freeMB = null;
  try { persisted = !!(await navigator.storage?.persisted?.()); } catch { /* not supported */ }
  try {
    const est = await navigator.storage?.estimate?.();
    if (est && est.quota) freeMB = Math.round((est.quota - est.usage) / 1048576);
  } catch { /* not supported */ }
  return { persisted, freeMB, low: freeMB !== null && freeMB < 200 };
}
