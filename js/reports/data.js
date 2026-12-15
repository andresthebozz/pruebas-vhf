// Gathers everything a report needs, from this phone or from Google Drive.
import { trimTrack } from '../coords.js';
import { get, byTest } from '../db.js';
import { api } from '../sync.js';
import { renderRouteImage } from './routeImage.js';
import { reportPhotos, USOS_INFORME } from './rows.js';

function b64ToBlob(b64, mime) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

/**
 * Downloads the report photos from Drive, retrying each one (Google sometimes fails for a moment).
 * Returns {photos:[{pointId, uso, name, blob}], fallidas:[{pointId, uso}]}.
 */
export async function bajarFotos(wanted, getMedia, { intentos = 3, espera = 1500, onProgress } = {}) {
  const photos = [];
  const fallidas = [];
  let i = 0;
  for (const { pointId, uso, m } of wanted) {
    onProgress?.(`Descargando fotos ${++i} de ${wanted.length}…`);
    let f = null;
    for (let n = 0; n < intentos && !f; n++) {
      try { f = await getMedia(m.driveId); } catch { if (n < intentos - 1) await new Promise((r) => setTimeout(r, espera)); }
    }
    if (f) photos.push({ pointId, uso, name: m.name, blob: b64ToBlob(f.base64, f.mime) });
    else fallidas.push({ pointId, uso });
  }
  return { photos, fallidas };
}

/** {test, points, track, photos:[{pointId, uso, name, blob}] (uso: sitio|gps|radio), mediaLinks:{id:url}, routeImage, folderUrl?, faltan:[text of photos that could not be downloaded]} */
export async function loadReportData(testId, source, { onProgress } = {}) {
  let test, points, track, photos = [], mediaLinks = {}, folderUrl = null, faltan = [];
  if (source === 'local') {
    test = await get('tests', testId);
    if (!test) throw new Error('La prueba no está en este celular');
    points = await byTest('points', testId);
    track = (await byTest('track', testId)).sort((a, b) => a.t - b.t);
    const media = await byTest('media', testId);
    for (const m of media) if (m.url) mediaLinks[m.id] = m.url;
    photos = reportPhotos(points, media).map(({ pointId, uso, m }) => ({ pointId, uso, name: m.name, blob: m.blob }));
  } else {
    onProgress?.('Descargando datos de Drive…');
    const r = await api('getTest', { id: testId });
    ({ test, points, track } = r);
    folderUrl = r.folderUrl;
    for (const m of r.media) mediaLinks[m.id] = m.url;
    const wanted = reportPhotos(points, r.media.map((m) => ({ ...m, mime: /\.(mp4|mov|webm|3gp|kml)$/i.test(m.name) ? 'video/x' : 'image/jpeg' })));
    const r2 = await bajarFotos(wanted, (driveId) => api('getMedia', { driveId }), { onProgress });
    photos = r2.photos;
    faltan = r2.fallidas.map(({ pointId, uso }) => {
      const p = points.find((x) => x.id === pointId);
      return `punto ${p ? p.numero : '?'} (${USOS_INFORME.find((u) => u.uso === uso).titulo})`;
    });
  }
  track = trimTrack(track, test, points);
  onProgress?.('Dibujando el mapa…');
  const routeImage = await renderRouteImage(test, points, track);
  return { test, points, track, photos, mediaLinks, routeImage, folderUrl, faltan };
}
