// Upload queue → Google Apps Script (data) and Drive resumable sessions (files).
// Nothing is marked uploaded until the server confirms it.
import { get, put, del, all, byTest, getSetting, setSetting } from './db.js';

export const CHUNK = 5 * 1024 * 1024; // multiple of 256 KiB, as Drive requires
const ORDER = { visita: 0, reg: 0, test: 0, revision: 0, visitaRep: 0, point: 1, radio: 1, repetidora: 1, track: 2, media: 3, trash: 4 };

export async function pendingCount() {
  return (await all('queue')).length;
}

/** Calls the Apps Script web app. text/plain avoids a CORS preflight. */
export async function api(action, payload = {}, fetchImpl = fetch) {
  const serverUrl = await getSetting('serverUrl', '');
  const clave = await getSetting('clave', '');
  const token = await getSetting('token', '');
  if (!serverUrl) throw new Error('Configure la conexión con Google Drive en Ajustes');
  let r;
  try {
    r = await fetchImpl(serverUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ clave, ...(token ? { token } : {}), action, ...payload }),
    });
  } catch {
    throw new Error('Sin conexión con el servidor. Se reintentará cuando haya señal.');
  }
  if (!r.ok) throw new Error(`Servidor respondió ${r.status}`);
  const j = await r.json();
  if (!j.ok) throw new Error(j.error || 'Error del servidor');
  return j;
}

function rangeEnd(resp) {
  const h = resp.headers.get('Range');
  const m = h && h.match(/bytes=0-(\d+)/);
  return m ? Number(m[1]) + 1 : null;
}

async function uploadMedia(rec, fetchImpl, onProgress) {
  const size = rec.blob.size;
  if (!rec.driveId) {
    if (!rec.uploadUrl) {
      const start = await api('startUpload', {
        testId: rec.testId, pointId: rec.pointId, visitaId: rec.visitaId, owner: rec.owner, mediaId: rec.id, name: rec.name, mime: rec.mime, size,
        revisionId: rec.revisionId, radioId: rec.radioId, radioNumero: rec.radioNumero,
        visitaRepId: rec.visitaRepId, repetidoraId: rec.repetidoraId, repetidoraNumero: rec.repetidoraNumero,
        subfolder: rec.visitaId || rec.owner || rec.revisionId || rec.visitaRepId || rec.kind === 'kml' ? '' : rec.kind === 'video' ? 'videos' : 'fotos',
      }, fetchImpl);
      if (start.done) { rec.driveId = start.driveId; rec.url = start.url; } else { rec.uploadUrl = start.uploadUrl; rec.uploadedBytes = 0; }
      await put('media', rec);
    } else {
      // Ask Drive how much it already has.
      const st = await fetchImpl(rec.uploadUrl, { method: 'PUT', headers: { 'Content-Range': `bytes */${size}` } });
      if (st.status === 200 || st.status === 201) rec.driveId = (await st.json()).id;
      else if (st.status === 308) rec.uploadedBytes = rangeEnd(st) ?? 0;
      else if (st.status === 404 || st.status === 410) { rec.uploadUrl = null; rec.uploadedBytes = 0; await put('media', rec); return uploadMedia(rec, fetchImpl, onProgress); }
      await put('media', rec);
    }
    let offset = rec.uploadedBytes || 0;
    while (!rec.driveId) {
      const end = Math.min(offset + CHUNK, size) - 1;
      const resp = await fetchImpl(rec.uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Range': `bytes ${offset}-${end}/${size}` },
        body: rec.blob.slice(offset, end + 1),
      });
      if (resp.status === 200 || resp.status === 201) {
        rec.driveId = (await resp.json()).id;
      } else if (resp.status === 308) {
        offset = rangeEnd(resp) ?? end + 1;
        rec.uploadedBytes = offset;
        onProgress?.({ archivo: rec.name, enviados: offset, total: size });
      } else {
        throw new Error(`Drive respondió ${resp.status}`);
      }
      await put('media', rec);
    }
  }
  const fin = await api('finishUpload', { testId: rec.testId, pointId: rec.pointId, visitaId: rec.visitaId, owner: rec.owner, revisionId: rec.revisionId, radioId: rec.radioId, radioNumero: rec.radioNumero, visitaRepId: rec.visitaRepId, repetidoraId: rec.repetidoraId, repetidoraNumero: rec.repetidoraNumero, mediaId: rec.id, driveId: rec.driveId, name: rec.name, kind: rec.kind }, fetchImpl);
  rec.url = fin.url || rec.url || `https://drive.google.com/file/d/${rec.driveId}/view`;
  rec.uploaded = true;
  rec.uploadUrl = null;
  await put('media', rec);
}

async function process(item, fetchImpl, onProgress) {
  if (item.kind === 'reg') {
    const rec = await get('registros', item.refId);
    if (rec) {
      const { key, tabla, ...obj } = rec;
      await api('upsertRegistro', { tabla, obj }, fetchImpl);
    }
  } else if (item.kind === 'revision') {
    const revision = await get('revisiones', item.refId);
    if (revision) await api('upsertRevision', { revision }, fetchImpl);
  } else if (item.kind === 'radio') {
    const radio = await get('radios', item.refId);
    if (radio) await api('upsertRadio', { radio }, fetchImpl);
  } else if (item.kind === 'visitaRep') {
    const visita = await get('visitasRep', item.refId);
    if (visita) await api('upsertVisitaRep', { visita }, fetchImpl);
  } else if (item.kind === 'repetidora') {
    const repetidora = await get('repetidoras', item.refId);
    if (repetidora) await api('upsertRepetidora', { repetidora }, fetchImpl);
  } else if (item.kind === 'visita') {
    const visita = await get('visitas', item.refId);
    if (visita) await api('upsertVisita', { visita }, fetchImpl);
  } else if (item.kind === 'test') {
    const test = await get('tests', item.refId);
    if (test) await api('upsertTest', { test }, fetchImpl);
  } else if (item.kind === 'point') {
    const point = await get('points', item.refId);
    if (point) await api('upsertPoints', { testId: point.testId, points: [point] }, fetchImpl);
  } else if (item.kind === 'track') {
    const sent = await getSetting(`trackSent:${item.refId}`, 0);
    const fixes = (await byTest('track', item.refId)).filter((f) => f.seq > sent);
    await api('appendTrack', { testId: item.refId, fixes }, fetchImpl);
    if (fixes.length) await setSetting(`trackSent:${item.refId}`, Math.max(...fixes.map((f) => f.seq)));
  } else if (item.kind === 'media') {
    const rec = await get('media', item.refId);
    if (rec && !rec.uploaded) await uploadMedia(rec, fetchImpl, onProgress);
  } else if (item.kind === 'trash') { // a replaced photo: finish it if it was half-way, then send it to Drive's trash
    const rec = await get('media', item.refId);
    if (rec) {
      if (!rec.uploaded && rec.driveId) await uploadMedia(rec, fetchImpl, onProgress);
      if (rec.uploaded) await api('trashMedia', { mediaId: rec.id }, fetchImpl);
      await del('queue', `media:${rec.id}`);
      await del('media', rec.id);
    }
  }
}

const LABEL = { test: 'Datos de la prueba', point: 'Punto', track: 'Recorrido', visita: 'Visita', reg: 'Registro', revision: 'Mantenimiento de radios', radio: 'Radio', visitaRep: 'Mantenimiento de repetidoras', repetidora: 'Repetidora', trash: 'Foto reemplazada' };

async function itemName(item) {
  if (item.kind === 'media') return (await get('media', item.refId))?.name || 'Archivo';
  if (item.kind === 'point') { const p = await get('points', item.refId); return p ? `Punto ${p.numero ?? ''}`.trim() : LABEL.point; }
  return LABEL[item.kind];
}

// ---- estado global de la subida (para mostrarlo en cualquier pantalla) ----
const listeners = new Set();
let state = { activo: false };
function emit(patch) {
  state = { ...state, ...patch };
  listeners.forEach((cb) => { try { cb(state); } catch { /* ignore */ } });
}
/** Subscribes to upload state {activo, actual, total, nombre, pct}. Returns unsubscribe. */
export function onSyncChange(cb) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

let running = null;

/** Uploads everything pending. Returns {subidos, pendientes, errores, error?}. */
export function runSync({ onProgress, fetch: fetchImpl = globalThis.fetch.bind(globalThis) } = {}) {
  if (running) return running;
  running = (async () => {
    const serverUrl = await getSetting('serverUrl', '');
    if (!serverUrl) return { subidos: 0, pendientes: await pendingCount(), errores: 0, error: 'Configure la conexión con Google Drive en Ajustes' };
    const now = Date.now();
    const items = (await all('queue'))
      .filter((q) => !q.nextTry || q.nextTry <= now)
      .sort((a, b) => ORDER[a.kind] - ORDER[b.kind] || (a.creado || 0) - (b.creado || 0));
    let subidos = 0, errores = 0;
    for (const [i, item] of items.entries()) {
      const nombre = await itemName(item);
      onProgress?.({ actual: i + 1, total: items.length, nombre });
      try {
        await process(item, fetchImpl, onProgress);
        const latest = await get('queue', item.id);
        // Re-enqueued while uploading (e.g. point edited)? keep it for the next round.
        if (latest && latest.ver === item.ver) await del('queue', item.id);
        subidos++;
      } catch (e) {
        errores++;
        const attempts = (item.attempts || 0) + 1;
        const latest = (await get('queue', item.id)) || item;
        await put('queue', { ...latest, attempts, lastError: e.message, nextTry: Date.now() + Math.min(600000, 5000 * 2 ** attempts) });
      }
      onProgress?.({ subidos, errores, total: items.length });
    }
    return { subidos, pendientes: await pendingCount(), errores };
  })().finally(() => { running = null; });
  return running;
}

let all_ = null;

/** Runs sync rounds until nothing due is left (items added meanwhile are included). Shares one run. */
export function syncAll({ fetch: fetchImpl, onProgress } = {}) {
  if (all_) return all_;
  all_ = (async () => {
    let subidos = 0, errores = 0, r;
    emit({ activo: true, actual: 0, total: 0, nombre: '', pct: null });
    const progress = (p) => {
      if (p.actual) emit({ actual: p.actual, total: p.total, nombre: p.nombre, pct: null });
      else if (p.archivo) emit({ pct: Math.round((p.enviados / p.total) * 100) });
      onProgress?.(p);
    };
    for (let round = 0; round < 10; round++) {
      r = await runSync({ onProgress: progress, ...(fetchImpl ? { fetch: fetchImpl } : {}) });
      subidos += r.subidos; errores += r.errores;
      if (r.error || r.errores || !r.subidos) break;
      const now = Date.now();
      if (!(await all('queue')).some((q) => !q.nextTry || q.nextTry <= now)) break;
    }
    return { ...r, subidos, errores };
  })().finally(() => { all_ = null; emit({ activo: false }); });
  return all_;
}

/** Uploads in the background now (if online). Never throws. */
export function syncSoon() {
  if (globalThis.navigator?.onLine === false) return Promise.resolve(null);
  return syncAll().catch(() => null);
}

/** Starts automatic sync when the app opens and whenever the connection returns. */
export function autoSync(onDone) {
  const go = () => { if (navigator.onLine) syncAll().then(onDone).catch(() => {}); };
  window.addEventListener('online', go);
  setTimeout(go, 1500);
}
