// Static map image (PNG) of the route and colored points for Excel and PDF.
// Uses OpenStreetMap tiles when online; a plain grid background otherwise.
import { splitTrack } from '../coords.js';
import { pointQuality, qualityColor, COLORS } from '../quality.js';
import { reportLocation } from './rows.js';

const TILE = 256;

function project(lat, lon, z) {
  const n = TILE * 2 ** z;
  const x = ((lon + 180) / 360) * n;
  const s = Math.sin((lat * Math.PI) / 180);
  const y = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n;
  return { x, y };
}

/** Largest zoom (≤ 17) at which the bounds fit in width×height with a margin. */
export function fitZoom(b, width, height) {
  for (let z = 17; z >= 1; z--) {
    const a = project(b.maxLat, b.minLon, z), c = project(b.minLat, b.maxLon, z);
    if (c.x - a.x <= width * 0.85 && c.y - a.y <= height * 0.8) return z;
  }
  return 1;
}

function loadTile(z, x, y) {
  return new Promise((res) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => res(img);
    img.onerror = () => res(null);
    img.src = `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;
    setTimeout(() => res(null), 8000);
  });
}

export async function renderRouteImage(test, points, track, { width = 1600, height = 1000, tiles = navigator.onLine } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#eef1f4';
  ctx.fillRect(0, 0, width, height);

  const located = points.map((p) => ({ p, loc: reportLocation(p) })).filter((x) => x.loc);
  const all = [...track.map((f) => [f.lat, f.lon]), ...located.map((x) => [x.loc.lat, x.loc.lon])];
  if (!all.length) {
    ctx.fillStyle = '#5b6570';
    ctx.font = '600 32px system-ui';
    ctx.fillText('Sin ubicaciones registradas', 40, 60);
    return new Promise((r) => canvas.toBlob(r, 'image/png'));
  }
  const pad = 0.002;
  const b = {
    minLat: Math.min(...all.map((a) => a[0])) - pad, maxLat: Math.max(...all.map((a) => a[0])) + pad,
    minLon: Math.min(...all.map((a) => a[1])) - pad, maxLon: Math.max(...all.map((a) => a[1])) + pad,
  };
  const z = fitZoom(b, width, height);
  const c = project((b.minLat + b.maxLat) / 2, (b.minLon + b.maxLon) / 2, z);
  const ox = c.x - width / 2, oy = c.y - height / 2;
  const toPx = (lat, lon) => { const q = project(lat, lon, z); return [q.x - ox, q.y - oy]; };

  let drewTiles = false;
  if (tiles) {
    const jobs = [];
    for (let tx = Math.floor(ox / TILE); tx <= Math.floor((ox + width) / TILE); tx++) {
      for (let ty = Math.floor(oy / TILE); ty <= Math.floor((oy + height) / TILE); ty++) {
        jobs.push(loadTile(z, tx, ty).then((img) => { if (img) { ctx.drawImage(img, tx * TILE - ox, ty * TILE - oy); drewTiles = true; } }));
      }
    }
    await Promise.all(jobs);
  }
  if (!drewTiles) {
    ctx.strokeStyle = '#d5dbe1';
    ctx.lineWidth = 1;
    for (let x = -(ox % TILE); x < width; x += TILE / 2) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, height); ctx.stroke(); }
    for (let y = -(oy % TILE); y < height; y += TILE / 2) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(width, y); ctx.stroke(); }
  }

  if (track.length > 1) {
    const { tramos, saltos } = splitTrack(track);
    const trazo = (fixes) => { ctx.beginPath(); fixes.forEach((f, i) => { const [x, y] = toPx(f.lat, f.lon); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }); ctx.stroke(); };
    ctx.lineJoin = ctx.lineCap = 'round';
    ctx.strokeStyle = '#8a9099';
    ctx.lineWidth = 3;
    ctx.setLineDash([14, 12]);
    saltos.forEach(trazo);
    ctx.setLineDash([]);
    ctx.strokeStyle = '#1a8ad2';
    ctx.lineWidth = 6;
    tramos.filter((t) => t.length > 1).forEach(trazo);
  }

  const r = Math.max(16, Math.round(width / 70));
  ctx.font = `800 ${Math.round(r * 0.85)}px system-ui`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const { p, loc } of located) {
    const [x, y] = toPx(loc.lat, loc.lon);
    ctx.fillStyle = COLORS[qualityColor(pointQuality(p))];
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#111';
    ctx.fillText(String(p.numero), x, y - r - 14);
  }

  // Legend + attribution
  const lg = [['verde', '5 Muy bueno'], ['amarillo', '3–4 Bueno / Regular'], ['rojo', '0–2 Deficiente / Sin comunicación']];
  ctx.textAlign = 'left';
  ctx.font = '600 24px system-ui';
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.fillRect(16, height - 140, 470, 124);
  lg.forEach(([k, label], i) => {
    ctx.fillStyle = COLORS[k];
    ctx.beginPath(); ctx.arc(42, height - 112 + i * 38, 12, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#111';
    ctx.fillText(label, 64, height - 112 + i * 38);
  });
  if (drewTiles) {
    ctx.font = '16px system-ui';
    ctx.textAlign = 'right';
    ctx.fillStyle = '#333';
    ctx.fillText('© OpenStreetMap', width - 10, height - 14);
  }
  return new Promise((res) => canvas.toBlob(res, 'image/png'));
}
