// Fotos y videos del punto (plugged into pointForm via attach(ctx)).
import { h, toast, confirmDialog, verImagen } from './components.js';
import { put, get, del } from '../db.js';
import { uuid } from '../model.js';
import { capturePhoto, captureVideo, pickFromGallery, resizeImage, sdtLines, stampSDT, loadLogo, mediaName, reverseGeocode } from '../camera.js';
import { guardarEnGaleria } from '../galeria.js';
import { USOS_INFORME, usoDe, cambiarUso, reportPhotos } from '../reports/rows.js';

const AVISO = 'media-punto'; // window event: the point's photos changed
const avisar = () => window.dispatchEvent(new Event(AVISO));
const TITULO = Object.fromEntries([...USOS_INFORME.map((u) => [u.uso, u.titulo]), ['otra', 'Otra (no va al informe)']]);

/** Saves a media blob for the point; the upload is queued when the point is saved. */
export async function addMedia(point, kind, blob, name) {
  const rec = { id: uuid(), testId: point.testId, pointId: point.id, kind, name, mime: blob.type || 'application/octet-stream', blob, uploaded: false, creado: Date.now() };
  await put('media', rec);
  point.media.push(rec.id);
  avisar();
  return rec;
}

/**
 * SDT stamp for any photo of the point (site, GPS screen, radio screen): logo, date and time,
 * coordinates, altitude, test place, point and the place name when there is a location.
 */
export async function marcarFoto(test, point, blob, { fecha = new Date(), geocode = reverseGeocode, stamp = stampSDT, logo } = {}) {
  const loc = point.phone || point.garmin || null;
  const sitio = loc ? await geocode(loc.lat, loc.lon).catch(() => null) : null;
  const punto = `Punto ${point.numero}${point.nombre ? ' ' + point.nombre : ''}`;
  return stamp(blob, sdtLines({ fecha, loc, lugar: test.lugar, extra: [punto, sitio] }), { logo: logo === undefined ? await loadLogo() : logo });
}

/** Removes a media record from the point. */
export async function quitarMedia(point, id) {
  await del('media', id);
  point.media = point.media.filter((m) => m !== id);
  avisar();
}

/** The point's media records, in the order they were added. */
export async function mediaDelPunto(point) {
  return (await Promise.all(point.media.map((id) => get('media', id)))).filter(Boolean);
}

/** Gives a photo another use; the photo that had that use becomes "otra". Only for photos not uploaded yet. */
export async function asignarUso(point, rec, uso) {
  if (uso !== 'otra') {
    for (const m of await mediaDelPunto(point)) {
      if (m.id !== rec.id && !m.uploaded && usoDe(m) === uso) await put('media', { ...m, ...cambiarUso(m, 'otra') });
    }
  }
  await put('media', { ...rec, ...cambiarUso(rec, uso) });
  avisar();
}

export function attach({ test, point, mediaBox }) {
  const thumbs = h('div.thumbs', {});
  const busy = h('div.muted', { hidden: true }, 'Procesando…');

  const renderThumbs = async () => {
    const recs = await mediaDelPunto(point);
    thumbs.replaceChildren(...recs.map((rec) => {
      const url = URL.createObjectURL(rec.blob);
      const esVideo = rec.mime.startsWith('video');
      const media = esVideo ? h('video', { src: url, muted: true, playsinline: true }) : h('img', { src: url, alt: rec.name, onclick: () => verImagen(rec.blob, TITULO[usoDe(rec)] || 'Foto') });
      const uso = usoDe(rec);
      let pie = h('figcaption', {}, esVideo ? 'Video' : TITULO[uso] || 'Foto');
      if (!esVideo && uso && !rec.uploaded) {
        const sel = h('select', { 'aria-label': 'Para qué es esta foto', onchange: () => asignarUso(point, rec, sel.value) },
          ...Object.entries(TITULO).map(([v, t]) => h('option', { value: v, selected: v === uso }, t)));
        pie = h('figcaption', {}, sel);
      }
      const fig = h('figure', {}, media, pie);
      if (!rec.uploaded) {
        fig.append(h('button', {
          type: 'button', 'aria-label': 'Quitar', onclick: async () => {
            if (!(await confirmDialog('¿Quitar este archivo del punto?'))) return;
            await quitarMedia(point, rec.id);
          },
        }, '✕'));
      }
      return fig;
    }));
  };

  // The three photos the report will use, right above "Guardar punto".
  const informe = h('div.fotos-informe', {});
  const renderInforme = async () => {
    const elegidas = reportPhotos([point], await mediaDelPunto(point));
    informe.replaceChildren(
      h('h3', {}, 'Fotos que van en el informe'),
      h('div.thumbs', {}, ...USOS_INFORME.map(({ uso, titulo }) => {
        const f = elegidas.find((x) => x.uso === uso);
        return f
          ? h('figure', {}, h('img', { src: URL.createObjectURL(f.m.blob || new Blob()), alt: titulo, onclick: () => f.m.blob && verImagen(f.m.blob, titulo) }), h('figcaption', {}, titulo))
          : h('figure.falta', {}, h('div.falta-foto', {}, 'Falta'), h('figcaption', {}, titulo));
      })),
      h('div.muted', {}, 'Toque una foto para ampliarla. Si una quedó en el lugar equivocado, cámbiela con la lista debajo de cada foto.'));
  };
  const refrescar = () => { renderThumbs(); renderInforme(); };
  window.addEventListener(AVISO, refrescar);
  const quitarAviso = new MutationObserver(() => { if (!mediaBox.isConnected) { window.removeEventListener(AVISO, refrescar); quitarAviso.disconnect(); } });
  quitarAviso.observe(document.body, { childList: true, subtree: true });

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
    const blob = await marcarFoto(test, point, await resizeImage(file, 1600, 0.85), { fecha });
    if (!loc) toast('Foto guardada sin coordenadas (aún no hay ubicación).');
    const nombre = mediaName(point, 'foto', fecha, loc, 'image/jpeg');
    guardarEnGaleria(blob, nombre);
    await addMedia(point, 'foto', blob, nombre);
  });

  const video = () => work(async () => {
    const file = await captureVideo();
    if (!file) return;
    const loc = point.phone || point.garmin;
    if (file.size > 300 * 1048576) toast('Video muy pesado (más de 300 MB): tardará en subir.', 'rojo');
    await addMedia(point, 'video', file, mediaName(point, 'video', new Date(), loc, file.type));
  });

  const galeria = () => work(async () => {
    for (const file of await pickFromGallery()) {
      const kind = file.type.startsWith('video') ? 'video' : 'foto';
      const loc = point.phone || point.garmin;
      await addMedia(point, kind, file, mediaName(point, kind, new Date(file.lastModified || Date.now()), loc, file.type));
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
    informe,
  );
  refrescar();
}
