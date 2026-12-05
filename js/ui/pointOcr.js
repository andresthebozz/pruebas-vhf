// Foto de pantalla → valores precargados (dBm del radio, coordenadas del Garmin).
// Only the photo whose reading was used is kept as evidence (one per field; a retake
// replaces it). Values stay highlighted until the user confirms.
import { h, toast } from './components.js';
import { capturePhoto, resizeImage, mediaName } from '../camera.js';
import { readScreen, extractDbm, extractGarmin } from '../ocr.js';
import { formatDMS } from '../coords.js';
import { addMedia } from './pointMedia.js';
import { del } from '../db.js';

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

async function keep(point, field, blob) {
  const prev = kept.get(field);
  if (prev && point.media.includes(prev)) {
    await del('media', prev);
    point.media = point.media.filter((m) => m !== prev);
  }
  const rec = await addMedia(point, 'pantalla', blob, mediaName(point, 'pantalla', new Date(), point.phone || point.garmin, 'image/jpeg'));
  kept.set(field, rec.id);
}

function confirmButton(inputs) {
  const btn = h('button.btn', { type: 'button' }, '✓ Confirmar valores leídos');
  btn.onclick = () => { inputs.forEach((i) => i.classList.remove('pendiente')); btn.remove(); };
  return btn;
}

export function attach({ el, point, gLat, gLon, gAlt, readGarmin, markPending }) {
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
          if (v === null) return toast('No se pudo leer el dBm. Acerque más el celular a la pantalla o escríbalo a mano.', 'rojo');
          await keep(point, `dbm${i}`, r.blob);
          markPending(input, String(Math.abs(v)));
          toast('Leído de la foto — confirme el valor (toque el campo y Enter, o corríjalo)');
        } catch (e) { toast(e.message, 'rojo'); }
      },
    }, '📷'));
  });

  const gSlot = el.querySelector('[data-ocr-garmin]');
  if (gSlot) {
    const box = h('div', {});
    gSlot.append(h('button.btn', {
      type: 'button',
      onclick: async () => {
        try {
          const r = await shoot('la pantalla del Garmin', (t) => extractGarmin(t, point.phone));
          if (!r) return;
          const g = r.value;
          if (!g) return toast('No se pudieron leer las coordenadas. Tome la foto más de cerca, que la pantalla del Garmin llene casi toda la foto, o escríbalas a mano.', 'rojo');
          await keep(point, 'garmin', r.blob);
          point.hemi.lat = g.lat < 0 ? 'S' : 'N';
          point.hemi.lon = g.lon < 0 ? 'W' : 'E';
          markPending(gLat, formatDMS(g.lat, 'lat').replace(/ [NS]$/, ''));
          markPending(gLon, formatDMS(g.lon, 'lon').replace(/ [EW]$/, ''));
          const pend = [gLat, gLon];
          if (g.alt !== null) { markPending(gAlt, String(g.alt)); pend.push(gAlt); }
          readGarmin();
          box.replaceChildren(h('div.banner.amarillo', {}, 'Leído de la foto — revise y confirme.'), confirmButton(pend));
        } catch (e) { toast(e.message, 'rojo'); }
      },
    }, '📷 Leer pantalla del Garmin'), h('div.muted', {}, 'Tome la foto de cerca y de frente: que la pantalla llene casi toda la foto.'), box);
  }

  // Editing a highlighted field by hand counts as confirming it.
  el.addEventListener('keydown', (e) => { if (e.target.classList?.contains('pendiente') && e.key === 'Enter') e.target.classList.remove('pendiente'); });
  el.addEventListener('input', (e) => { if (e.isTrusted) e.target.classList?.remove('pendiente'); });
}
