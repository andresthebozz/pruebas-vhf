// Stamps Cámara SDT photos in the background, one after another, so the user can keep
// taking photos without waiting. A photo is queued for upload only once it is stamped.
import { all, put } from './db.js';
import { enqueue } from './store.js';
import { guardarEnGaleria } from './galeria.js';

const listos = new Set();
/** Called with the media record each time a photo is stamped. Returns unsubscribe. */
export function onFotoLista(cb) { listos.add(cb); return () => listos.delete(cb); }

/** Resizes and stamps one raw photo with the data saved when it was taken. */
export async function marcarFoto(rec) {
  const { resizeImage, stampSDT, sdtLines, loadLogo, reverseGeocode } = await import('./camera.js');
  const { fecha, loc, lugar, nota, extra } = rec.marcar;
  const sitio = loc ? await reverseGeocode(loc.lat, loc.lon) : null;
  const blob = await resizeImage(rec.blob, 1600, 0.85);
  return stampSDT(blob, sdtLines({ fecha: fecha ? new Date(fecha) : null, loc, lugar, extra: [...(extra || [nota]), sitio] }), { logo: await loadLogo() });
}

let running = null;

/** Stamps every pending photo (also those added meanwhile). Returns how many were stamped. */
export function procesarPendientes({ marcar = marcarFoto, galeria = guardarEnGaleria } = {}) {
  if (running) return running;
  running = (async () => {
    const intentadas = new Set();
    let hechas = 0;
    for (;;) {
      const rec = (await all('media'))
        .filter((m) => m.marcar && !intentadas.has(m.id))
        .sort((a, b) => a.creado - b.creado)[0];
      if (!rec) return hechas;
      intentadas.add(rec.id);
      try {
        const blob = await marcar(rec);
        delete rec.marcar;
        delete rec.errorMarca;
        rec.blob = blob;
        rec.mime = 'image/jpeg';
        await put('media', rec);
        await enqueue('media', rec.id);
        hechas++;
        galeria(blob, rec.name).catch(() => {});
        listos.forEach((cb) => { try { cb(rec); } catch { /* ignore */ } });
      } catch (e) {
        console.warn('Marca', e);
        rec.errorMarca = String(e.message || e);
        await put('media', rec);
      }
    }
  })().finally(() => { running = null; });
  return running;
}
