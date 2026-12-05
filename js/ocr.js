// Reading numbers from photos of the radio and Garmin screens (on the phone,
// offline, with Tesseract). Extractors are pure; readScreen runs the OCR.

/** dBm from OCR text: prefers a number next to "dBm" or "RSSI"; returns a negative number or null. */
export function extractDbm(text) {
  const s = String(text || '').replace(/,/g, '.');
  const patterns = [
    /(-?\d{1,3}(?:\.\d+)?)\s*d\s*B\s*m/i,
    /RSSI\s*[:=]?\s*(-?\d{1,3}(?:\.\d+)?)/i,
    /(-\d{2,3}(?:\.\d+)?)/,
  ];
  for (const re of patterns) {
    const m = s.match(re);
    if (!m) continue;
    const mag = Math.abs(parseFloat(m[1]));
    if (mag > 0 && mag <= 150) return -mag;
    return null;
  }
  return null;
}

function hemiSign(letter) {
  return /[SWO]/i.test(letter) ? -1 : 1;
}

/** Garmin screen text → {lat, lon, alt|null} or null. Handles hddd°mm.mmm' and hddd°mm'ss.s". */
export function extractGarmin(text) {
  const s = String(text || '').replace(/,/g, '.').replace(/[º˚]/g, '°').replace(/[’‘´`]/g, "'").replace(/[”“]/g, '"');
  // OCR often reads the minute mark ' as ", so both are accepted after the minutes;
  // seconds are only read when the minutes are whole numbers.
  const coord = /([NSEWO])\s*(\d{1,3})\s*°\s*(\d{1,2}(?:\.\d+)?)\s*['"]?[ \t]*(?:(\d{1,2}(?:\.\d+)?)\s*["'])?/gi;
  const found = [];
  let m;
  while ((m = coord.exec(s))) {
    const deg = +m[2], min = +m[3];
    const sec = m[4] !== undefined && !m[3].includes('.') ? +m[4] : 0;
    found.push({ hemi: m[1].toUpperCase(), value: hemiSign(m[1]) * (deg + min / 60 + sec / 3600) });
  }
  const lat = found.find((f) => 'NS'.includes(f.hemi));
  const lon = found.find((f) => 'EWO'.includes(f.hemi));
  if (!lat || !lon) return null;
  const altM = s.slice(coord.lastIndex || 0).match(/(\d{1,4}(?:\.\d+)?)\s*m\b/i) || s.match(/(?:^|\s)(\d{2,4}(?:\.\d+)?)\s*m\b/i);
  return { lat: lat.value, lon: lon.value, alt: altM ? Math.round(parseFloat(altM[1])) : null };
}

let workerPromise = null;

function vendorBase() {
  return new URL('../vendor/tesseract/', import.meta.url).href;
}

function loadScript(src) {
  return new Promise((res, rej) => {
    if (globalThis.Tesseract) return res();
    const s = document.createElement('script');
    s.src = src;
    s.onload = res;
    s.onerror = () => rej(new Error('No se pudo cargar el lector de texto'));
    document.head.append(s);
  });
}

async function worker() {
  if (!workerPromise) {
    workerPromise = (async () => {
      const base = vendorBase();
      await loadScript(base + 'tesseract.min.js');
      const w = await Tesseract.createWorker('eng', 1, {
        workerPath: base + 'worker.min.js',
        corePath: base,
        langPath: base,
        gzip: true,
      });
      await w.setParameters({ tessedit_char_whitelist: `0123456789-.,:°'"NSWEOdBmRSIAltura ` });
      return w;
    })().catch((e) => { workerPromise = null; throw e; });
  }
  return workerPromise;
}

/** OCR of a photo of a screen: {text, confidence}. */
export async function readScreen(blob) {
  const w = await worker();
  const { data } = await w.recognize(blob);
  return { text: data.text, confidence: data.confidence };
}
