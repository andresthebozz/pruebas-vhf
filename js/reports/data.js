// Gathers everything a report needs, from this phone or from Google Drive.
import { get, byTest } from '../db.js';
import { api } from '../sync.js';
import { renderRouteImage } from './routeImage.js';

const MAX_PHOTOS_PER_POINT = 4;

function b64ToBlob(b64, mime) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

/** {test, points, track, photos:[{pointId, name, blob}], mediaLinks:{id:url}, routeImage, folderUrl?} */
export async function loadReportData(testId, source, { onProgress } = {}) {
  let test, points, track, photos = [], mediaLinks = {}, folderUrl = null;
  if (source === 'local') {
    test = await get('tests', testId);
    if (!test) throw new Error('La prueba no está en este celular');
    points = await byTest('points', testId);
    track = (await byTest('track', testId)).sort((a, b) => a.t - b.t);
    const media = await byTest('media', testId);
    for (const m of media) if (m.url) mediaLinks[m.id] = m.url;
    for (const p of points) {
      media.filter((m) => m.pointId === p.id && m.mime.startsWith('image/')).slice(0, MAX_PHOTOS_PER_POINT)
        .forEach((m) => photos.push({ pointId: p.id, name: m.name, blob: m.blob }));
    }
  } else {
    onProgress?.('Descargando datos de Drive…');
    const r = await api('getTest', { id: testId });
    ({ test, points, track } = r);
    folderUrl = r.folderUrl;
    for (const m of r.media) mediaLinks[m.id] = m.url;
    const wanted = [];
    for (const p of points) {
      r.media.filter((m) => m.pointId === p.id && m.kind !== 'video' && m.kind !== 'kml').slice(0, MAX_PHOTOS_PER_POINT).forEach((m) => wanted.push({ p, m }));
    }
    let i = 0;
    for (const { p, m } of wanted) {
      onProgress?.(`Descargando fotos ${++i} de ${wanted.length}…`);
      try {
        const f = await api('getMedia', { driveId: m.driveId });
        photos.push({ pointId: p.id, name: m.name, blob: b64ToBlob(f.base64, f.mime) });
      } catch { /* skip a photo that cannot be read */ }
    }
  }
  onProgress?.('Dibujando el mapa…');
  const routeImage = await renderRouteImage(test, points, track);
  return { test, points, track, photos, mediaLinks, routeImage, folderUrl };
}
