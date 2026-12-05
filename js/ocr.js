// Reading numbers from photos of the radio and Garmin screens (on the phone,
// offline, with Tesseract). Extractors are pure; readScreen runs the OCR.

/** dBm from OCR text: prefers a number next to "dBm" or "RSSI"; returns a negative number or null. */
export function extractDbm(text) {
  const s = String(text || '').replace(/,/g, '.').replace(/(\d)\.\s+(\d)/g, '$1.$2');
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

function normalize(text) {
  return String(text || '').replace(/,/g, '.').replace(/[º˚]/g, '°').replace(/[’‘´`]/g, "'").replace(/[”“]/g, '"');
}

/** Strict reading of "hddd°mm.mmm'" or "hddd°mm'ss.s"" (used when there is no phone position). */
function strictGarmin(text) {
  // Common LCD misreads: "N _02", "WO75" (letter O for zero), ° read in place of the minute mark.
  const s = text.replace(/([NSEWO])[\s_]*O(?=\d)/gi, '$1 0').replace(/([NSEWO])[\s_]+(?=\d)/gi, '$1 ')
    .replace(/(°\s*\d{1,2})\s*°'?/g, "$1'");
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
  return lat && lon ? { lat: lat.value, lon: lon.value } : null;
}

// Digits the OCR mixes up on the Garmin LCD font.
const CONFUSABLE = { 0: '8', 1: '7', 3: '8', 5: '6', 6: '58', 7: '1', 8: '036' };

/** Every way to read a digit string as degrees + minutes (+ seconds): [{value, dms}] */
function interpretations(d, decPos) {
  const out = [];
  for (let k = 1; k <= 3; k++) {
    const deg = +d.slice(0, k), rest = d.slice(k);
    if (rest.length >= 4) { // ddd mm ss[.s]
      const min = +rest.slice(0, 2), sec = +(rest.slice(2, 4) + '.' + (rest.slice(4) || '0'));
      if (min < 60 && sec < 60) out.push({ value: deg + min / 60 + sec / 3600, dms: true, k });
    }
    if (rest.length >= 3) { // ddd mm.mmm
      const min = +(rest.slice(0, 2) + '.' + rest.slice(2));
      if (min < 60) out.push({ value: deg + min / 60, dms: false, k });
    }
  }
  // A decimal point right after the minutes means mm.mmm; otherwise the seconds format (the usual one).
  return out.map((o) => ({ ...o, penalty: decPos === o.k + 2 ? (o.dms ? 1 : 0) : (o.dms ? 0 : 1) }));
}

function variants(d) {
  const out = [{ d, subs: 0 }];
  for (let i = 0; i < d.length; i++) for (const c of CONFUSABLE[d[i]] || '') out.push({ d: d.slice(0, i) + c + d.slice(i + 1), subs: 1 });
  return out;
}

/** Best reading of one axis near the phone value, or null. */
function nearest(lines, ref, axisMeters, skip) {
  let best = null;
  lines.forEach((line, idx) => {
    if (idx === skip) return;
    for (const v of variants(line.digits)) for (const it of interpretations(v.d, line.decPos)) {
      const value = Math.sign(ref) * it.value;
      const dist = Math.abs(value - ref) * axisMeters;
      if (dist > 5000) continue;
      const rank = [v.subs, it.penalty, dist];
      if (!best || cmp(rank, best.rank) < 0) best = { value, rank, idx };
    }
  });
  return best;
}

function cmp(a, b) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

function altitude(s) {
  const lines = s.split('\n').map((l) => l.trim()).filter(Boolean);
  const i = lines.findIndex((l) => /a?l?t?ura|^alt/i.test(l));
  if (i >= 0) {
    for (const l of lines.slice(i + 1, i + 6)) {
      const m = l.match(/^([\dBOSIl|]{2,5})\s*m?$/);
      if (m) {
        const n = Number(m[1].replace(/B/g, '8').replace(/O/g, '0').replace(/S/g, '5').replace(/[Il|]/g, '1'));
        if (Number.isFinite(n)) return n;
      }
    }
  }
  const altM = s.match(/(?:^|\s)(\d{2,4}(?:\.\d+)?)\s*m\b/i);
  return altM ? Math.round(parseFloat(altM[1])) : null;
}

/**
 * Garmin screen text → {lat, lon, alt|null} or null. Handles hddd°mm.mmm' and hddd°mm'ss.s".
 * With the phone position (`near`), digits misread by the OCR (7↔1, 8↔0…) are corrected by
 * choosing the reading closest to the phone; a reading more than 5 km away is rejected.
 */
export function extractGarmin(text, near = null) {
  const s = normalize(text);
  let pos = null;
  if (near && Number.isFinite(near.lat) && Number.isFinite(near.lon)) {
    const lines = s.split('\n').map((l) => {
      const from = l.search(/\d/);
      const tail = from < 0 ? '' : l.slice(from);
      const digits = tail.replace(/\D/g, '');
      const dot = tail.indexOf('.');
      return { digits, decPos: dot < 0 ? -1 : tail.slice(0, dot).replace(/\D/g, '').length, marks: /[°'"]/.test(l) };
    }).filter((l) => l.marks && l.digits.length >= 5 && l.digits.length <= 10);
    const mLat = 111320, mLon = 111320 * Math.cos((near.lat * Math.PI) / 180);
    const lat = nearest(lines, near.lat, mLat, -1);
    const lon = lat && nearest(lines, near.lon, mLon, lat.idx);
    if (!lat || !lon) return null;
    pos = { lat: lat.value, lon: lon.value };
  } else {
    pos = strictGarmin(s);
    if (!pos) return null;
  }
  return { ...pos, alt: altitude(s) };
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
      // Sparse text: a photo of a screen has scattered labels, not paragraphs (tuned on real photos).
      await w.setParameters({ tessedit_pageseg_mode: '11' });
      return w;
    })().catch((e) => { workerPromise = null; throw e; });
  }
  return workerPromise;
}

async function scaled(blob, maxPx) {
  const bmp = await createImageBitmap(blob);
  const scale = Math.min(3, maxPx / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale);
  c.height = Math.round(bmp.height * scale);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise((res) => c.toBlob(res, 'image/png'));
}

/** OCR of a photo of a screen, enlarged to maxPx on its long side: {text, confidence}. */
export async function readScreen(blob, maxPx = 2000) {
  const w = await worker();
  const { data } = await w.recognize(await scaled(blob, maxPx));
  return { text: data.text, confidence: data.confidence };
}
