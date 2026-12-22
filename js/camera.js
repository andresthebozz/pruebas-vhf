// Photos and videos: capture through the phone camera, resize, and stamp
// date / coordinates / altitude / place onto photos.
import { formatDMS } from './coords.js';

const p2 = (n) => String(n).padStart(2, '0');

/** Text lines printed on a photo. */
export function stampLines({ fecha, lat, lon, alt, lugar, numero, nombre, sitio }) {
  const d = fecha;
  const lines = [
    `${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()} ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`,
    `${formatDMS(lat, 'lat')}  ${formatDMS(lon, 'lon')}`,
    `Alt: ${Number.isFinite(alt) ? Math.round(alt) + ' m' : '—'}`,
    `${lugar} — Punto ${numero}${nombre ? ' ' + nombre : ''}`,
  ];
  if (sitio) lines.push(sitio);
  return lines;
}

const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm', 'video/3gpp': '3gp' };

/** File name: P<numero>_<tipo>_<AAAAMMDD-HHMMSS>[_<lat>_<lon>].<ext> */
export function mediaName(point, tipo, fecha, loc, mime) {
  const d = fecha;
  const stamp = `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`;
  const coords = loc ? `_${loc.lat.toFixed(5)}_${loc.lon.toFixed(5)}` : '';
  const ext = EXT[mime] || (mime || '').split('/')[1] || 'bin';
  return `P${point.numero}_${tipo}_${stamp}${coords}.${ext}`;
}

function pickFile({ accept, capture, multiple = false }) {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    if (capture) input.setAttribute('capture', capture);
    input.multiple = multiple;
    input.style.display = 'none';
    input.addEventListener('change', () => { resolve([...input.files]); input.remove(); }, { once: true });
    document.body.append(input);
    input.click();
  });
}

export async function capturePhoto() { return (await pickFile({ accept: 'image/*', capture: 'environment' }))[0] || null; }
export async function captureVideo() { return (await pickFile({ accept: 'video/*', capture: 'environment' }))[0] || null; }
/** Any file (for the cloned template). */
export async function pickAnyFile() { return (await pickFile({ accept: '' }))[0] || null; }
export function pickFromGallery() { return pickFile({ accept: 'image/*,video/*', multiple: true }); }

async function loadBitmap(blob) {
  return createImageBitmap(blob, { imageOrientation: 'from-image' });
}

function canvasToBlob(canvas, quality) {
  if (canvas.convertToBlob) return canvas.convertToBlob({ type: 'image/jpeg', quality });
  return new Promise((res) => canvas.toBlob(res, 'image/jpeg', quality));
}

function makeCanvas(w, h) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

/** Downscales so the longest side is at most maxPx; always returns JPEG. */
export async function resizeImage(blob, maxPx = 1600, quality = 0.8) {
  const bmp = await loadBitmap(blob);
  const scale = Math.min(1, maxPx / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * scale), hgt = Math.round(bmp.height * scale);
  const c = makeCanvas(w, hgt);
  c.getContext('2d').drawImage(bmp, 0, 0, w, hgt);
  return canvasToBlob(c, quality);
}

/** Draws the lines on a semi-opaque band at the bottom of the photo. */
export async function stampPhoto(blob, lines, quality = 0.85) {
  const bmp = await loadBitmap(blob);
  const c = makeCanvas(bmp.width, bmp.height);
  const ctx = c.getContext('2d');
  ctx.drawImage(bmp, 0, 0);
  const size = Math.max(14, Math.round(Math.max(bmp.width, bmp.height) / 36));
  const pad = Math.round(size * 0.6);
  const bandH = lines.length * size * 1.3 + pad * 2;
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fillRect(0, bmp.height - bandH, bmp.width, bandH);
  ctx.fillStyle = '#fff';
  ctx.font = `600 ${size}px system-ui, sans-serif`;
  ctx.textBaseline = 'top';
  lines.forEach((t, i) => ctx.fillText(t, pad, bmp.height - bandH + pad + i * size * 1.3));
  return canvasToBlob(c, quality);
}

/** Lines for the SDT stamp: date (null: gallery photo without it), coordinates (or "sin ubicación"), altitude, place and extras. */
export function sdtLines({ fecha, loc, lugar, extra = [] }) {
  const d = fecha;
  const lines = [d ? `${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()} ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}` : 'fecha original no disponible'];
  if (loc && Number.isFinite(loc.lat) && Number.isFinite(loc.lon)) {
    lines.push(`${formatDMS(loc.lat, 'lat')}  ${formatDMS(loc.lon, 'lon')}`);
    lines.push(`Alt: ${Number.isFinite(loc.alt) ? Math.round(loc.alt) + ' m' : '—'}`);
  } else {
    lines.push('sin ubicación');
  }
  if (lugar) lines.push(lugar);
  for (const e of extra) if (e) lines.push(String(e));
  return lines;
}

const logos = new Map();
/** SDT logo as an ImageBitmap (cached per URL); null when it can't be loaded. */
export function loadLogo(url = 'img/sdt-logo.png') {
  if (!logos.has(url)) {
    logos.set(url, fetch(url)
      .then((r) => (r.ok ? r.blob() : null))
      .then((b) => (b ? createImageBitmap(b) : null))
      .catch(() => null)
      .then((bmp) => { if (!bmp) logos.delete(url); return bmp; }));
  }
  return logos.get(url);
}

/** SDT stamp: semi-opaque band at the bottom with the text on the left and the logo on the right. */
export async function stampSDT(blob, lines, { logo = null, quality = 0.85 } = {}) {
  const bmp = await loadBitmap(blob);
  const W = bmp.width, H = bmp.height;
  const c = makeCanvas(W, H);
  const ctx = c.getContext('2d');
  ctx.drawImage(bmp, 0, 0);
  const size = Math.max(14, Math.round(Math.max(W, H) / 40));
  const pad = Math.round(size * 0.6);
  const textH = lines.length * size * 1.3;
  const bandH = Math.round(Math.max(textH, size * 3.2) + pad * 2);
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fillRect(0, H - bandH, W, bandH);
  let logoW = 0;
  if (logo) {
    const lh = bandH - pad * 2;
    logoW = Math.min(Math.round((logo.width / logo.height) * lh), Math.round(W * 0.4));
    const realH = Math.round((logo.height / logo.width) * logoW);
    ctx.drawImage(logo, W - pad - logoW, H - bandH + Math.round((bandH - realH) / 2), logoW, realH);
  }
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, H - bandH, W - (logoW ? logoW + pad * 2 : 0), bandH);
  ctx.clip();
  ctx.fillStyle = '#fff';
  ctx.font = `600 ${size}px system-ui, sans-serif`;
  ctx.textBaseline = 'top';
  const top = H - bandH + Math.round((bandH - textH) / 2);
  lines.forEach((t, i) => ctx.fillText(t, pad, top + i * size * 1.3));
  ctx.restore();
  return canvasToBlob(c, quality);
}

/** Municipality/village name from OpenStreetMap; null when offline or on failure. */
export async function reverseGeocode(lat, lon) {
  if (!navigator.onLine) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 4000);
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=14&accept-language=es&lat=${lat}&lon=${lon}`, { signal: ctrl.signal });
    if (!r.ok) return null;
    const j = await r.json();
    const a = j.address || {};
    const parts = [a.village || a.hamlet || a.suburb, a.town || a.city || a.municipality, a.state].filter(Boolean);
    return parts.length ? [...new Set(parts)].join(', ') : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
