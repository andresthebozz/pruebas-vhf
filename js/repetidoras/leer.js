// Reading the repeater data from its photos: the label (S/N from the barcode, model from the text)
// and the versions (firmware and codeplug, e.g. a CPS screenshot). Returns only the fields found.
import { readScreen } from '../ocr.js';
import { rotar, piezas } from '../radios/leerFoto.js';

const quitarVacios = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v));
// Motorola serials are 3 digits, 3 letters, 4 digits (478IBL0219); OCR mixes letters and digits.
const A_DIGITO = { O: '0', D: '0', Q: '0', I: '1', L: '1', B: '8', S: '5', Z: '2', G: '6', A: '4' };
const A_LETRA = { 0: 'O', 1: 'I', 8: 'B', 5: 'S', 2: 'Z', 6: 'G', 4: 'A' };
const SERIE = /^\d{3}[A-Z]{3}\d{4}$/;

function normalizarSerie(s) {
  const t = String(s || '').toUpperCase();
  if (t.length !== 10) return null;
  const d = (x) => x.replace(/[A-Z]/g, (c) => A_DIGITO[c] || c);
  const l = (x) => x.replace(/\d/g, (c) => A_LETRA[c] || c);
  const out = d(t.slice(0, 3)) + l(t.slice(3, 6)) + d(t.slice(6));
  return SERIE.test(out) ? out : null;
}

/** Label of the repeater: model (SLR 5100…) and S/N. */
export function leerEtiquetaRep(texto, codigos = []) {
  const t = String(texto || '');
  const serie = (codigos || []).map((c) => String(c).trim().toUpperCase()).find((c) => SERIE.test(c))
    || normalizarSerie(t.match(/Serial\s*No\.?\s*[:;.]?\s*([A-Z0-9]{10})\b/i)?.[1]);
  const m = t.match(/\b(SLR|XPR|MTR|DR)\s?-?(\d{4})\b/i);
  return quitarVacios({ modelo: m && `${m[1].toUpperCase()} ${m[2]}`, serie });
}

/** Versions: firmware (R02.21.01 or R02.21.01.1001) and codeplug (25.21.06). */
export function leerVersionesRep(texto) {
  const t = String(texto || '');
  const fw = t.match(/R\s?(\d{2})\.\s?(\d{2})\.\s?(\d{2})(?:\.\s?(\d{4}))?/);
  const cp = t.match(/(?:Codeplug|CP)\b[^0-9\n]{0,25}(\d{2})\.(\d{2})\.(\d{2})\b/i);
  return quitarVacios({ firmware: fw && `R${fw[1]}.${fw[2]}.${fw[3]}${fw[4] ? '.' + fw[4] : ''}`, codeplug: cp && `${cp[1]}.${cp[2]}.${cp[3]}` });
}

const LECTORES = { etiqueta: leerEtiquetaRep, versiones: (t) => leerVersionesRep(t) };

async function codigos(blob, Detector) {
  if (!Detector) return [];
  try { return (await new Detector().detect(await createImageBitmap(blob))).map((c) => c.rawValue).filter(Boolean); } catch { return []; }
}

/**
 * Data read from a repeater photo ({} when it has no reader or nothing is legible).
 * opts.detector: BarcodeDetector class (default: the browser's). opts.ocr: (blob) → {text} (default: readScreen).
 */
export async function leerFotoRep(uso, blob, opts = {}) {
  const leer = LECTORES[uso];
  if (!leer || !blob) return {};
  const Detector = 'detector' in opts ? opts.detector : globalThis.BarcodeDetector;
  const ocr = opts.ocr || ((b) => readScreen(b, 2000));
  const texto = async (b) => { try { return (await ocr(b)).text || ''; } catch { return ''; } };
  const cods = uso === 'etiqueta' ? await codigos(blob, Detector) : [];
  let datos = leer(await texto(blob), cods);
  if (Object.keys(datos).length < 2) {
    try {
      const girado = leer(await texto(await rotar(blob, 90)), cods);
      for (const [k, v] of Object.entries(girado)) if (!datos[k]) datos[k] = v;
    } catch { /* keep the first reading */ }
  }
  // The label is small in the photo: if the S/N is missing, look piece by piece (barcode first, then text).
  if (uso === 'etiqueta' && !datos.serie) {
    try {
      for (const p of await piezas(blob)) {
        const d = leer('', await codigos(p, Detector));
        const d2 = d.serie ? d : leer(await texto(p), []);
        for (const [k, v] of Object.entries(d2)) if (!datos[k]) datos[k] = v;
        if (datos.serie) break;
      }
    } catch { /* keep what was read */ }
  }
  return datos;
}
