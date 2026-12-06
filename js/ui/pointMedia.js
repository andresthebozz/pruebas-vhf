// Fotos y videos del punto (plugged into pointForm via attach(ctx)).
import { h, toast, confirmDialog } from './components.js';
import { put, get, del } from '../db.js';
import { uuid } from '../model.js';
import { capturePhoto, captureVideo, pickFromGallery, resizeImage, sdtLines, stampSDT, loadLogo, mediaName, reverseGeocode } from '../camera.js';
import { guardarEnGaleria } from '../galeria.js';

/** Saves a media blob for the point; the upload is queued when the point is saved. */
export async function addMedia(point, kind, blob, name) {
  const rec = { id: uuid(), testId: point.testId, pointId: point.id, kind, name, mime: blob.type || 'application/octet-stream', blob, uploaded: false, creado: Date.now() };
  await put('media', rec);
  point.media.push(rec.id);
  return rec;
}

export function attach({ test, point, mediaBox }) {
  const thumbs = h('div.thumbs', {});
  const busy = h('div.muted', { hidden: true }, 'Procesando…');

  const renderThumb = (rec) => {
    const url = URL.createObjectURL(rec.blob);
    const media = rec.mime.startsWith('video') ? h('video', { src: url, muted: true, playsinline: true }) : h('img', { src: url, alt: rec.name });
    const fig = h('figure', {}, media, h('figcaption', {}, rec.kind === 'pantalla' ? 'Pantalla' : rec.kind === 'video' ? 'Video' : 'Foto'));
    if (!rec.uploaded) {
      fig.append(h('button', {
        type: 'button', 'aria-label': 'Quitar', onclick: async () => {
          if (!(await confirmDialog('¿Quitar este archivo del punto?'))) return;
          await del('media', rec.id);
          point.media = point.media.filter((m) => m !== rec.id);
          fig.remove();
        },
      }, '✕'));
    }
    thumbs.append(fig);
  };

  const work = async (fn) => {
    busy.hidden = false;
    try { await fn(); } catch (e) { console.error(e); toast(`No se pudo guardar el archivo: ${e.message}`, 'rojo'); }
    busy.hidden = true;
  };

  const foto = () => work(async () => {
    const file = await capturePhoto();
    if (!file) return;
    const loc = point.phone || point.garmin;
    const fecha = new Date();
    let blob = await resizeImage(file, 1600, 0.85);
    const sitio = loc ? await reverseGeocode(loc.lat, loc.lon) : null;
    const punto = `Punto ${point.numero}${point.nombre ? ' ' + point.nombre : ''}`;
    blob = await stampSDT(blob, sdtLines({ fecha, loc, lugar: test.lugar, extra: [punto, sitio] }), { logo: await loadLogo() });
    if (!loc) toast('Foto guardada sin coordenadas (aún no hay ubicación).');
    const nombre = mediaName(point, 'foto', fecha, loc, 'image/jpeg');
    guardarEnGaleria(blob, nombre);
    renderThumb(await addMedia(point, 'foto', blob, nombre));
  });

  const video = () => work(async () => {
    const file = await captureVideo();
    if (!file) return;
    const loc = point.phone || point.garmin;
    if (file.size > 300 * 1048576) toast('Video muy pesado (más de 300 MB): tardará en subir.', 'rojo');
    renderThumb(await addMedia(point, 'video', file, mediaName(point, 'video', new Date(), loc, file.type)));
  });

  const galeria = () => work(async () => {
    for (const file of await pickFromGallery()) {
      const kind = file.type.startsWith('video') ? 'video' : 'foto';
      const loc = point.phone || point.garmin;
      renderThumb(await addMedia(point, kind, file, mediaName(point, kind, new Date(file.lastModified || Date.now()), loc, file.type)));
    }
  });

  mediaBox.append(
    h('div.row', {},
      h('button.btn', { type: 'button', onclick: foto }, '📷 Foto'),
      h('button.btn', { type: 'button', onclick: video }, '🎥 Video'),
      h('button.btn', { type: 'button', onclick: galeria }, '🖼 Galería')),
    h('div.muted', {}, 'Las fotos de la app llevan el logo SDT, fecha, coordenadas y altitud. Desde la galería puede subir fotos de TimeStamp Camera.'),
    busy,
    thumbs,
  );
  Promise.all(point.media.map((id) => get('media', id))).then((recs) => recs.filter(Boolean).forEach(renderThumb));
}
