// App-level data operations: save + enqueue for upload, saved repeater zones.
import { put, get, getSetting, setSetting } from './db.js';

/** Adds an item to the upload queue (one entry per kind+ref; re-enqueue resets the error). */
export async function enqueue(kind, refId) {
  const id = `${kind}:${refId}`;
  const prev = await get('queue', id);
  // ver changes on every enqueue so sync can tell an item was re-queued while it was uploading.
  await put('queue', { id, kind, refId, attempts: prev?.attempts ?? 0, lastError: null, creado: prev?.creado || Date.now(), ver: `${Date.now()}-${Math.random()}` });
}

export async function saveTest(test) {
  test.actualizado = new Date().toISOString();
  await put('tests', test);
  await enqueue('test', test.id);
  return test;
}

/** Saves a point and queues it plus its media files for upload (uploaded media are skipped by sync). */
export async function savePoint(point) {
  await put('points', point);
  await enqueue('point', point.id);
  for (const mediaId of point.media || []) await enqueue('media', mediaId);
  return point;
}

export async function getZonas() {
  return getSetting('zonas', []);
}

/** Saves a zona {nombre, repetidores:string[]}, replacing one with the same name (case-insensitive). */
export async function saveZona(zona) {
  const zonas = await getZonas();
  const i = zonas.findIndex((z) => z.nombre.toLowerCase() === zona.nombre.toLowerCase());
  const clean = { nombre: zona.nombre.trim(), repetidores: zona.repetidores.map((r) => r.trim()).filter(Boolean) };
  if (i >= 0) zonas[i] = clean; else zonas.push(clean);
  await setSetting('zonas', zonas);
  return zonas;
}
