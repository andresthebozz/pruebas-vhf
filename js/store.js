// App-level data operations: save + enqueue for upload, saved repeater zones.
import { put, get, del, getSetting, setSetting, byIndex } from './db.js';
import { uuid } from './model.js';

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

// ---- Cámara SDT ----

/** Saves a visit {id, sitio, nota, fecha:'AAAA-MM-DD', creado} and queues it for upload. */
export async function saveVisita(v) {
  v.actualizado = new Date().toISOString();
  await put('visitas', v);
  await enqueue('visita', v.id);
  return v;
}

/** Saves a stamped photo of the visit and queues its upload. */
export async function addFotoVisita(visita, blob, name) {
  const rec = { id: uuid(), visitaId: visita.id, testId: null, pointId: null, kind: 'foto', name, mime: blob.type || 'image/jpeg', blob, uploaded: false, creado: Date.now() };
  await put('media', rec);
  await enqueue('media', rec.id);
  return rec;
}

/** Saves a photo as taken (no stamp yet) with the data for the stamp; marcador.js stamps and queues it. */
let ultimoCreado = 0;
export async function addFotoCruda(visita, blob, name, marcar) {
  ultimoCreado = Math.max(Date.now(), ultimoCreado + 1); // keeps photo order even when taken in the same ms
  const rec = { id: uuid(), visitaId: visita.id, testId: null, pointId: null, kind: 'foto', name, mime: blob.type || 'image/jpeg', blob, uploaded: false, creado: ultimoCreado, marcar };
  await put('media', rec);
  return rec;
}

const p2 = (n) => String(n).padStart(2, '0');
/** SDT_AAAAMMDD-HHMMSS_<sitio>_<nn>.jpg (nn = photo number in the visit), without characters Android/Windows reject. */
export function visitaFotoName(sitio, d, n) {
  const stamp = `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`;
  const clean = String(sitio || '').replace(/[\\/:*?"<>|]/g, '-').trim().slice(0, 60);
  return `SDT_${stamp}${clean ? '_' + clean : ''}${n ? '_' + p2(n) : ''}.jpg`;
}

// ---- SHEKINAAP records (Jornadas, Liquidaciones, Productos, Activos, Bodegas, Movimientos) ----

/** Saves a record on the phone and queues it for upload. */
export async function saveRegistro(tabla, obj) {
  const rec = { ...obj, tabla, key: `${tabla}:${obj.id}`, actualizado: new Date().toISOString() };
  await put('registros', rec);
  await enqueue('reg', rec.key);
  return rec;
}

export function getRegistros(tabla) {
  return byIndex('registros', 'tabla', tabla);
}

/** File of a record. With marcar it is a raw photo: marcador.js stamps it and then queues it. */
export async function addFotoRegistro(owner, blob, name, marcar) {
  ultimoCreado = Math.max(Date.now(), ultimoCreado + 1);
  const rec = { id: uuid(), owner, testId: null, pointId: null, kind: marcar ? 'foto' : (blob.type === 'application/pdf' ? 'pdf' : 'foto'), name, mime: blob.type || 'image/jpeg', blob, uploaded: false, creado: ultimoCreado };
  if (marcar) rec.marcar = marcar;
  await put('media', rec);
  if (!marcar) await enqueue('media', rec.id);
  return rec;
}

// ---- Mantenimiento de radios ----

export async function saveRevision(rev) {
  rev.actualizado = new Date().toISOString();
  await put('revisiones', rev);
  await enqueue('revision', rev.id);
  return rev;
}

/** Saves a radio: needs its 7 photos and the confirmed data. Queues it and its stamped photos. */
export async function saveRadio(radio) {
  const { faltantesRadio, faltaVerificacion } = await import('./radios/modelo.js');
  const faltan = faltantesRadio(radio);
  if (faltan.length) throw new Error(`Faltan fotos: ${faltan.join(', ')}`);
  const sinVerificar = faltaVerificacion(radio);
  if (sinVerificar.length) throw new Error(`Falta la verificación: ${sinVerificar.join(', ')}`);
  if (!radio.confirmado) throw new Error('Confirme los datos del radio');
  radio.actualizado = new Date().toISOString();
  await put('radios', radio);
  await enqueue('radio', radio.id);
  for (const id of Object.values(radio.fotos)) {
    const m = await get('media', id);
    if (m && !m.marcar && !m.uploaded) await enqueue('media', id); // photos still being stamped are queued by marcador.js
  }
  return radio;
}

const p2r = (n) => String(n).padStart(2, '0');

/** Raw photo of a radio (marcador.js stamps it with the SDT logo and then queues it). */
export async function addFotoRadio(radio, uso, blob, marcar) {
  ultimoCreado = Math.max(Date.now(), ultimoCreado + 1);
  const rec = { id: uuid(), revisionId: radio.revisionId, radioId: radio.id, radioNumero: radio.numero, uso, testId: null, pointId: null, kind: 'foto', name: `RADIO_${p2r(radio.numero)}_${uso}.jpg`, mime: blob.type || 'image/jpeg', blob, uploaded: false, creado: ultimoCreado, marcar };
  await put('media', rec);
  return rec;
}

/** A photo replaced by a new one: if it never reached Drive it is just dropped; otherwise it goes to Drive's trash. */
export async function quitarFotoAnterior(anterior) {
  if (!anterior) return;
  if (!anterior.uploaded && !anterior.driveId) { await del('media', anterior.id); await del('queue', `media:${anterior.id}`); return; }
  await enqueue('trash', anterior.id);
}

/** Cloned template of a radio (any file); it is queued right away and the radio records it. */
export async function addPlantilla(radio, file) {
  const rec = { id: uuid(), revisionId: radio.revisionId, radioId: radio.id, radioNumero: radio.numero, uso: 'plantilla', testId: null, pointId: null, kind: 'plantilla', name: file.name || 'plantilla', mime: file.type || 'application/octet-stream', blob: file, uploaded: false, creado: Date.now() };
  await put('media', rec);
  await enqueue('media', rec.id);
  radio.plantilla = { mediaId: rec.id, nombre: rec.name, subida: new Date().toISOString() };
  // A radio already saved complete goes up again with its template; a draft only keeps it locally.
  if (radio.actualizado && radio.confirmado) { await put('radios', radio); await enqueue('radio', radio.id); }
  return rec;
}

// ---- Mantenimiento de repetidoras ----

export async function saveVisitaRep(v) {
  v.actualizado = new Date().toISOString();
  await put('visitasRep', v);
  await enqueue('visitaRep', v.id);
  return v;
}

/** Saves a repeater: required photos, readings of points 1–3, the 3 sections and the confirmed data. */
export async function saveRepetidora(rep) {
  const { faltantesRep, faltanLecturas, faltaTramos } = await import('./repetidoras/modelo.js');
  const faltan = faltantesRep(rep);
  if (faltan.length) throw new Error(`Faltan fotos: ${faltan.join(', ')}`);
  const lecturas = faltanLecturas(rep);
  if (lecturas.length) throw new Error(`Faltan lecturas: ${lecturas.join(', ')}`);
  const tramos = faltaTramos(rep);
  if (tramos.length) throw new Error(`Falta el estado de los tramos: ${tramos.join(', ')}`);
  if (!rep.confirmado) throw new Error('Confirme los datos de la repetidora');
  rep.actualizado = new Date().toISOString();
  await put('repetidoras', rep);
  await enqueue('repetidora', rep.id);
  for (const id of Object.values(rep.fotos)) {
    const m = await get('media', id);
    if (m && !m.marcar && !m.uploaded) await enqueue('media', id);
  }
  return rep;
}

/** Raw photo of a repeater (marcador.js stamps it and then queues it). */
export async function addFotoRep(rep, uso, blob, marcar) {
  ultimoCreado = Math.max(Date.now(), ultimoCreado + 1);
  const rec = { id: uuid(), visitaRepId: rep.visitaRepId, repetidoraId: rep.id, repetidoraNumero: rep.numero, uso, testId: null, pointId: null, kind: 'foto', name: `REP_${p2r(rep.numero)}_${uso}.jpg`, mime: blob.type || 'image/jpeg', blob, uploaded: false, creado: ultimoCreado, marcar };
  await put('media', rec);
  return rec;
}

/** Template (codeplug) of a repeater; queued right away. */
export async function addPlantillaRep(rep, file) {
  const rec = { id: uuid(), visitaRepId: rep.visitaRepId, repetidoraId: rep.id, repetidoraNumero: rep.numero, uso: 'plantilla', testId: null, pointId: null, kind: 'plantilla', name: file.name || 'plantilla', mime: file.type || 'application/octet-stream', blob: file, uploaded: false, creado: Date.now() };
  await put('media', rec);
  await enqueue('media', rec.id);
  rep.plantilla = { mediaId: rec.id, nombre: rec.name, subida: new Date().toISOString() };
  if (rep.actualizado && rep.confirmado) { await put('repetidoras', rep); await enqueue('repetidora', rep.id); }
  return rec;
}
