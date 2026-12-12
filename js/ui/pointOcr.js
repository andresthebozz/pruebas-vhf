// Foto de pantalla → valores precargados (dBm del radio, coordenadas del Garmin).
// The photo is kept as evidence for the report even when it cannot be read
// (one per field; a retake replaces it). Values stay highlighted until the user confirms.
import { h, toast } from './components.js';
import { capturePhoto, resizeImage, mediaName } from '../camera.js';
import { readScreen, extractDbm, extractGarmin } from '../ocr.js';
import { formatDMS } from '../coords.js';
import { addMedia, quitarMedia, marcarFoto } from './pointMedia.js';
import { guardarEnGaleria } from '../galeria.js';

const kept = new Map(); // field → media id of the photo used for it

/** Photo → first successful extraction (tries a second, larger pass). Returns {blob, value} or null. */
async function shoot(label, extract) {
  const file = await capturePhoto();
  if (!file) return null;
  const blob = await resizeImage(file, 1600, 0.9);
  toast(`Leyendo ${label}…`);
  for (const px of [2000, 2400]) {
    const value = extract((await readScreen(blob, px)).text);
    if (value !== null) return { blob, value };
  }
  return { blob, value: null };
}

/** Saves the screen photo (already read) with the SDT stamp, also in the phone's gallery. */
async function keep(test, point, field, blob, tipo) {
  const prev = kept.get(field);
  if (prev && point.media.includes(prev)) await quitarMedia(point, prev);
  const fecha = new Date();
  const marcada = await marcarFoto(test, point, blob, { fecha }).catch(() => blob);
  const nombre = mediaName(point, tipo, fecha, point.phone || point.garmin, 'image/jpeg');
  guardarEnGaleria(marcada, nombre);
  const rec = await addMedia(point, 'pantalla', marcada, nombre);
  kept.set(field, rec.id);
}

function confirmButton(inputs, done) {
  const btn = h('button.btn.primary.confirmar', { type: 'button' }, '✓ Confirmar coordenadas');
  btn.onclick = () => { inputs.forEach((i) => i.classList.remove('pendiente')); btn.remove(); done?.(); };
  return btn;
}

export function attach({ el, test, point, gLat, gLon, gAlt, readGarmin, markPending }) {
  el.querySelectorAll('[data-ocr-dbm]').forEach((slot) => {
    const i = Number(slot.dataset.ocrDbm);
    const input = el.querySelector(`input[data-meas="${i}"]`);
    slot.append(h('button.icon-btn', {
      type: 'button', 'aria-label': 'Leer dBm de una foto',
      onclick: async () => {
        try {
          const r = await shoot('el nivel de señal', extractDbm);
          if (!r) return;
          const v = r.value;
          await keep(test, point, `dbm${i}`, r.blob, 'radio');
          if (v === null) return toast('No se pudo leer el dBm. La foto quedó guardada para el informe; escriba el valor a mano.', 'rojo');
          markPending(input, String(Math.abs(v)));
          toast('Leído de la foto — confirme el valor (toque el campo y Enter, o corríjalo)');
        } catch (e) { toast(e.message, 'rojo'); }
      },
    }, '📷'));
  });

  const gSlot = el.querySelector('[data-ocr-garmin]');
  if (gSlot) {
    const box = h('div', {});
    const confirmBox = h('div', {});
    (gAlt.closest('label') || gAlt).after(confirmBox);
    gSlot.append(h('button.btn', {
      type: 'button',
      onclick: async () => {
        try {
          const r = await shoot('la pantalla del Garmin', (t) => extractGarmin(t, point.phone));
          if (!r) return;
          const g = r.value;
          await keep(test, point, 'garmin', r.blob, 'gps');
          if (!g) {
            box.replaceChildren(h('div.banner.amarillo', {}, 'No se pudieron leer las coordenadas. La foto quedó guardada para el informe: escríbalas a mano (ej.: 2 25 30.8).'));
            return;
          }
          point.hemi.lat = g.lat < 0 ? 'S' : 'N';
          point.hemi.lon = g.lon < 0 ? 'W' : 'E';
          markPending(gLat, formatDMS(g.lat, 'lat').replace(/ [NS]$/, ''), { boton: false });
          markPending(gLon, formatDMS(g.lon, 'lon').replace(/ [EW]$/, ''), { boton: false });
          const pend = [gLat, gLon];
          if (g.alt !== null) { markPending(gAlt, String(g.alt), { boton: false }); pend.push(gAlt); }
          readGarmin();
          box.replaceChildren(h('div.banner.amarillo', {}, 'Leído de la foto — revise las coordenadas y toque “✓ Confirmar coordenadas” (abajo).'));
          confirmBox.replaceChildren(confirmButton(pend, () => box.replaceChildren()));
        } catch (e) { toast(e.message, 'rojo'); }
      },
    }, '📷 Leer pantalla del Garmin'), h('div.muted', {}, 'Tome la foto de cerca y de frente: que la pantalla llene casi toda la foto.'), box);
  }

  // Editing a highlighted field by hand counts as confirming it.
  el.addEventListener('keydown', (e) => { if (e.target.classList?.contains('pendiente') && e.key === 'Enter') e.target.classList.remove('pendiente'); });
  el.addEventListener('input', (e) => { if (e.isTrusted) e.target.classList?.remove('pendiente'); });
}
