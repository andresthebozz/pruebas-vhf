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
    const girado = await intento(await rotar(blob, 90));
    if (Object.keys(girado).length > Object.keys(datos).length) datos = girado;
  }
  return datos;
}
