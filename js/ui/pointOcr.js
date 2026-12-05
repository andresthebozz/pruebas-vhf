// Foto de pantalla → valores precargados (dBm del radio, coordenadas del Garmin).
// The photo is kept as evidence; values stay highlighted until the user confirms.
import { h, toast } from './components.js';
import { capturePhoto, resizeImage, mediaName } from '../camera.js';
import { readScreen, extractDbm, extractGarmin } from '../ocr.js';
import { formatDMS } from '../coords.js';
import { addMedia } from './pointMedia.js';

async function shoot(point, label) {
  const file = await capturePhoto();
  if (!file) return null;
  const blob = await resizeImage(file, 1600, 0.9);
  await addMedia(point, 'pantalla', blob, mediaName(point, 'pantalla', new Date(), point.phone || point.garmin, 'image/jpeg'));
  toast(`Leyendo ${label}…`);
  return readScreen(blob);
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
          const r = await shoot(point, 'el nivel de señal');
          if (!r) return;
          const v = extractDbm(r.text);
          if (v === null) return toast('No se pudo leer el dBm. Escríbalo a mano.', 'rojo');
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
          const r = await shoot(point, 'la pantalla del Garmin');
          if (!r) return;
          const g = extractGarmin(r.text);
          if (!g) return toast('No se pudieron leer las coordenadas. Escríbalas a mano.', 'rojo');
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
    }, '📷 Leer pantalla del Garmin'), box);
  }

  // Editing a highlighted field by hand counts as confirming it.
  el.addEventListener('keydown', (e) => { if (e.target.classList?.contains('pendiente') && e.key === 'Enter') e.target.classList.remove('pendiente'); });
  el.addEventListener('input', (e) => { if (e.isTrusted) e.target.classList?.remove('pendiente'); });
}
