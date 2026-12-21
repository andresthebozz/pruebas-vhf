// Photos of a SHEKINAAP record: those on this phone plus those only in Drive (other phone, migration).
import { h, toast, downloadBlob } from './components.js';
import { all } from '../db.js';
import { ubicacionBreve } from '../gps.js';

const GPS_FRESCO_MS = 30 * 60000; // a fix from the last half hour is good for the stamp

/**
 * GPS for a photo screen: on until a good fix, then off (always on, it heats the phone).
 * refrescar() turns it on again before a photo; loc(fecha) gives the last fix if it is fresh, else null.
 */
export function gpsVivo(etiqueta) {
  let ultimo = null;
  const g = ubicacionBreve((fix) => { ultimo = fix; etiqueta.textContent = `📍 Ubicación lista (±${Math.round(fix.acc)} m)`; },
    { onError: (msg) => { if (!ultimo) etiqueta.textContent = `📍 ${msg} La foto saldrá "sin ubicación".`; } });
  return { stop: g.stop, refrescar: g.refrescar, loc: (fecha) => (ultimo && fecha - ultimo.t < GPS_FRESCO_MS ? { lat: ultimo.lat, lon: ultimo.lon, alt: ultimo.alt } : null) };
}

/** [{id, name, blob|null, driveId, marcar, uploaded, creado}] for record {tabla, id, _archivos}. */
export async function fotosDe(tabla, reg) {
  const locales = (await all('media')).filter((m) => m.owner && m.owner.tabla === tabla && m.owner.id === reg.id);
  const ids = new Set(locales.map((m) => m.id));
  const remotas = (reg._archivos || []).filter((a) => !ids.has(a.mediaId))
    .map((a) => ({ id: a.mediaId, name: a.name, blob: null, driveId: a.driveId, url: a.url, uploaded: true, creado: 0 }));
  return [...locales, ...remotas].sort((a, b) => a.creado - b.creado || String(a.name).localeCompare(b.name));
}

/** The photo's file; downloads it from Drive when it is not on this phone. */
export async function blobDe(f) {
  if (f.blob) return f.blob;
  const { api } = await import('../sync.js');
  const r = await api('getMedia', { driveId: f.driveId });
  const bin = atob(r.base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  f.blob = new Blob([bytes], { type: r.mime });
  return f.blob;
}

export async function descargarFoto(f) {
  try { await downloadBlob(await blobDe(f), f.name); } catch (e) { toast(`No se pudo descargar ${f.name}: ${e.message}`, 'rojo'); }
}

const estado = (f) => (f.marcar ? 'Poniendo marca…' : f.uploaded ? 'En Drive ✓' : 'Por subir');

export function verFoto(f) {
  const img = h('img', { alt: f.name, style: { width: '100%', borderRadius: '8px' } });
  const dlg = h('dialog.foto', {}, img,
    h('div.muted', {}, `${f.name} · ${estado(f)}`),
    h('div.row', {},
      f.marcar ? null : h('button.btn.primary', { type: 'button', onclick: () => descargarFoto(f) }, 'Descargar'),
      h('button.btn', { type: 'button', onclick: () => dlg.close() }, 'Cerrar')));
  let url = null;
  blobDe(f).then((b) => { url = URL.createObjectURL(b); img.src = url; }).catch((e) => toast(e.message, 'rojo'));
  dlg.addEventListener('close', () => { if (url) URL.revokeObjectURL(url); dlg.remove(); });
  document.body.append(dlg);
  dlg.showModal();
}

/** Small thumbnail; photos only in Drive show a placeholder until opened. */
export function miniatura(f, titulo) {
  const url = f.blob ? URL.createObjectURL(f.blob) : null;
  const img = url
    ? h('img', { alt: f.name, src: url, onload: () => setTimeout(() => URL.revokeObjectURL(url), 1000) })
    : h('div', { style: { width: '96px', height: '96px', display: 'grid', placeItems: 'center', border: '1px solid var(--line)', borderRadius: '8px' } }, '☁️');
  return h('figure', { onclick: () => verFoto(f) }, img, h('figcaption', {}, titulo || f.name), h('figcaption', {}, estado(f)));
}
