// Reads the data of one radio photo: QR/barcodes (when the phone can) + OCR of the text,
// and one more try with the photo turned 90° when it was taken sideways.
import { readScreen } from '../ocr.js';
import { LECTORES } from './leer.js';

const CON_CODIGOS = ['trasera', 'bateria'];

/** Photo turned by `grados` (90, 180, 270) as a JPEG blob. */
export async function rotar(blob, grados) {
  const b = await createImageBitmap(blob);
  const c = document.createElement('canvas');
  const de_lado = grados % 180 !== 0;
  c.width = de_lado ? b.height : b.width;
  c.height = de_lado ? b.width : b.height;
  const x = c.getContext('2d');
  x.translate(c.width / 2, c.height / 2);
  x.rotate((grados * Math.PI) / 180);
  x.drawImage(b, -b.width / 2, -b.height / 2);
  return new Promise((r) => c.toBlob(r, 'image/jpeg', 0.92));
}

async function codigos(blob, Detector) {
  if (!Detector) return [];
  try {
    const found = await new Detector().detect(await createImageBitmap(blob));
    return found.map((c) => c.rawValue).filter(Boolean);
  } catch {
    return [];
  }
}

/**
 * Data read from a photo of the given use ({} for the front photo or when nothing is legible).
 * opts.detector: BarcodeDetector class (default: the browser's; pass undefined to skip codes).
 */
export async function leerFoto(uso, blob, opts = {}) {
  const leer = LECTORES[uso];
  if (!leer || !blob) return {};
  const Detector = 'detector' in opts ? opts.detector : globalThis.BarcodeDetector;
  const cods = CON_CODIGOS.includes(uso) ? await codigos(blob, Detector) : [];
  const intento = async (b) => {
    try { return leer((await readScreen(b, 2000)).text, cods); } catch { return leer('', cods); }
  };
  let datos = await intento(blob);
  if (Object.keys(datos).length < 2) {
    try {
      const girado = await intento(await rotar(blob, 90));
      if (Object.keys(girado).length > Object.keys(datos).length) datos = girado;
    } catch { /* keep the first reading */ }
  }
  // The battery's S/N is small print: if it is missing, zoom into the label piece by piece.
  if (uso === 'bateria' && !datos.serieBateria) {
    try {
      for (const pieza of await piezas(blob)) {
        const c = await codigos(pieza, Detector);
        let d;
        try { d = leer((await readScreen(pieza, 2000)).text, [...cods, ...c]); } catch { d = leer('', [...cods, ...c]); }
        for (const [k, v] of Object.entries(d)) if (!datos[k]) datos[k] = v;
        if (datos.serieBateria) break;
      }
    } catch { /* keep what was read */ }
  }
  return datos;
}

/**
 * Overlapping pieces of the photo (half its size each, zoomed ×2), lower half first: that is where the label's S/N usually is.
 * max limits how many: each piece is a full OCR pass, and many in a row heat the phone.
 */
export const MAX_PIEZAS = 3;
export async function piezas(blob, max = MAX_PIEZAS) {
  const b = await createImageBitmap(blob);
  const w = b.width / 2, h = b.height / 2;
  const orden = [[0, 2], [1, 2], [2, 2], [0, 1], [1, 1], [2, 1], [0, 0], [1, 0], [2, 0]].slice(0, max);
  const out = [];
  for (const [i, j] of orden) {
    const c = document.createElement('canvas');
    const z = Math.min(2, 2000 / Math.max(w, h)) || 1;
    c.width = Math.round(w * z); c.height = Math.round(h * z);
    c.getContext('2d').drawImage(b, (i * w) / 2, (j * h) / 2, w, h, 0, 0, c.width, c.height);
    out.push(await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.92)));
  }
  return out;
}
