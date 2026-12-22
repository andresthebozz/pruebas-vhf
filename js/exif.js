// Date and position a photo file brings from the phone that took it (EXIF, in JPEG or HEIC), so that
// photos picked from the gallery are stamped with their own data and not with those of the upload.

const NADA = { fecha: null, loc: null };
const TAM = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8 };

/** Offset of the TIFF header inside the file, or -1. */
function buscarTiff(b) {
  for (let i = 0; i + 14 <= b.length; i++) {
    if (b[i] !== 0x45 || b[i + 1] !== 0x78 || b[i + 2] !== 0x69 || b[i + 3] !== 0x66 || b[i + 4] || b[i + 5]) continue; // "Exif\0\0"
    const s = String.fromCharCode(b[i + 6], b[i + 7]);
    if (s === 'II' || s === 'MM') return i + 6;
  }
  return -1;
}

/** {fecha: Date|null, loc: {lat, lon, alt}|null} of the file; null for what it does not bring. */
export async function leerExif(blob) {
  try {
    const b = new Uint8Array(await blob.slice(0, 1024 * 1024).arrayBuffer());
    const t = buscarTiff(b);
    if (t < 0) return { ...NADA };
    const v = new DataView(b.buffer, t);
    const le = b[t] === 0x49;
    const dir = (o) => {
      const tags = {};
      const n = v.getUint16(o, le);
      for (let i = 0; i < n; i++) {
        const e = o + 2 + i * 12;
        const tipo = v.getUint16(e + 2, le), cuantos = v.getUint32(e + 4, le);
        tags[v.getUint16(e, le)] = { cuantos, en: (TAM[tipo] || 1) * cuantos > 4 ? v.getUint32(e + 8, le) : e + 8 };
      }
      return tags;
    };
    const texto = (x) => { let s = ''; for (let i = 0; x && i < x.cuantos; i++) { const c = v.getUint8(x.en + i); if (!c) break; s += String.fromCharCode(c); } return s; };
    const racional = (x, i = 0) => v.getUint32(x.en + i * 8, le) / v.getUint32(x.en + i * 8 + 4, le);
    const raiz = dir(v.getUint32(4, le));
    return {
      fecha: intentar(() => {
        const ex = dir(v.getUint32(raiz[0x8769].en, le));
        const m = texto(ex[0x9003] || ex[0x9004]).match(/^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)/);
        return m && +m[1] > 1990 && +m[2] && +m[3] ? new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : null;
      }),
      loc: intentar(() => {
        const g = dir(v.getUint32(raiz[0x8825].en, le));
        const grados = (x, ref) => (racional(x) + racional(x, 1) / 60 + racional(x, 2) / 3600) * (/[SW]/.test(texto(ref)) ? -1 : 1);
        const lat = grados(g[2], g[1]), lon = grados(g[4], g[3]);
        if (!Number.isFinite(lat) || !Number.isFinite(lon) || (!lat && !lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null; // Android blanks it with zeros
        const alt = intentar(() => racional(g[6]) * (g[5] && v.getUint8(g[5].en) === 1 ? -1 : 1));
        return { lat, lon, alt: Number.isFinite(alt) ? alt : null };
      }),
    };
  } catch { return { ...NADA }; }
}
function intentar(f) { try { return f(); } catch { return null; } }

/**
 * What to stamp on a photo: {fecha: ISO|null, loc|null}. From the camera, now and the last fix (if
 * fresher than frescoMs); from the gallery, only what the file itself brings.
 */
export async function datosDeFoto(file, { desdeGaleria = false, ultimo = null, frescoMs, ahora = new Date() } = {}) {
  if (desdeGaleria) {
    const { fecha, loc } = await leerExif(file);
    return { fecha: fecha ? fecha.toISOString() : null, loc };
  }
  return { fecha: ahora.toISOString(), loc: ultimo && ahora - ultimo.t < frescoMs ? { lat: ultimo.lat, lon: ultimo.lon, alt: ultimo.alt } : null };
}

/** What to tell the user when a gallery photo does not bring its data ('' when it brings both). */
export function avisoOriginal({ fecha, loc }) {
  if (fecha && loc) return '';
  return `La foto no trae su ${!fecha && !loc ? 'fecha ni ubicación' : fecha ? 'ubicación' : 'fecha'} original: la marca lo dirá así.`;
}
