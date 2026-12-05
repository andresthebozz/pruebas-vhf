// Gathers everything a report needs, from this phone or from Google Drive.
import { get, byTest } from '../db.js';
import { api } from '../sync.js';
import { renderRouteImage } from './routeImage.js';
import { reportPhotos } from './rows.js';

function b64ToBlob(b64, mime) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

/** {test, points, track, photos:[{pointId, uso, name, blob}] (uso: sitio|gps|radio), mediaLinks:{id:url}, routeImage, folderUrl?} */
export async function loadReportData(testId, source, { onProgress } = {}) {
  let test, points, track, photos = [], mediaLinks = {}, folderUrl = null;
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
    let i = 0;
    for (const { pointId, uso, m } of wanted) {
      onProgress?.(`Descargando fotos ${++i} de ${wanted.length}…`);
      try {
        const f = await api('getMedia', { driveId: m.driveId });
        photos.push({ pointId, uso, name: m.name, blob: b64ToBlob(f.base64, f.mime) });
      } catch { /* skip a photo that cannot be read */ }
    }
  }
  onProgress?.('Dibujando el mapa…');
  const routeImage = await renderRouteImage(test, points, track);
  return { test, points, track, photos, mediaLinks, routeImage, folderUrl };
}
