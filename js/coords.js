// Coordinate parsing/formatting and Garmin-vs-phone comparison. Pure functions.

const R_EARTH = 6371008.8;

const HEMI = { N: 1, S: -1, E: 1, W: -1, O: -1 };

/**
 * Parses a coordinate typed as degrees-minutes-seconds (or decimal degrees)
 * into signed decimal degrees. Accepts comma decimals, typographic symbols and
 * hemisphere letters N S E W O (O = oeste). Throws a Spanish error otherwise.
 */
export function parseDMS(text, defaultHemi) {
  const original = String(text ?? '');
  let s = original.trim().toUpperCase()
    .replace(/,/g, '.')
    .replace(/[º˚]/g, '°')
    .replace(/[’‘´`]/g, "'")
    .replace(/[”“]/g, '"')
    .replace(/''/g, '"');
  if (!s) throw new Error(`Coordenada no válida: "${original}"`);

  let hemi = null;
  const lead = s.match(/^([NSEWO])\s*/);
  if (lead) { hemi = lead[1]; s = s.slice(lead[0].length); }
  const trail = s.match(/\s*([NSEWO])$/);
  if (trail) {
    if (hemi) throw new Error(`Coordenada no válida: "${original}"`);
    hemi = trail[1]; s = s.slice(0, -trail[0].length);
  }
  s = s.trim();
  // "2 25 30.8" or "2 25.5": degrees, minutes[, seconds] separated by spaces.
  const sp = s.match(/^(\d+)\s+(\d+(?:\.\d+)?)(?:\s+(\d+(?:\.\d+)?))?$/);
  if (sp) s = `${sp[1]}°${sp[2]}'${sp[3] !== undefined ? sp[3] + '"' : ''}`;

  let value;
  const dec = s.match(/^(-?\d+(?:\.\d+)?)°?$/);
  if (dec && !s.includes("'")) {
    value = parseFloat(dec[1]);
    if (value < 0) return value; // explicit sign wins over hemisphere
  } else {
    const m = s.match(/^(\d+)\s*°\s*(?:(\d+(?:\.\d+)?)\s*'\s*)?(?:(\d+(?:\.\d+)?)\s*"?)?$/);
    if (!m) throw new Error(`Coordenada no válida: "${original}"`);
    const deg = parseInt(m[1], 10);
    const min = m[2] !== undefined ? parseFloat(m[2]) : 0;
    const sec = m[3] !== undefined ? parseFloat(m[3]) : 0;
    if (m[3] !== undefined && m[2] === undefined) throw new Error(`Coordenada no válida: "${original}"`);
    if (min >= 60 || sec >= 60) throw new Error(`Minutos o segundos fuera de rango: "${original}"`);
    value = deg + min / 60 + sec / 3600;
  }
  const sign = HEMI[hemi || defaultHemi] ?? 1;
  return sign * value;
}

/** Formats signed decimal degrees as D°M'S.ss" H. */
export function formatDMS(dec, axis) {
  const hemi = axis === 'lat' ? (dec < 0 ? 'S' : 'N') : (dec < 0 ? 'W' : 'E');
  let abs = Math.abs(dec);
  let d = Math.floor(abs);
  let m = Math.floor((abs - d) * 60);
  let s = Math.round(((abs - d) * 3600 - m * 60) * 100) / 100;
  if (s >= 60) { s = 0; m += 1; }
  if (m >= 60) { m = 0; d += 1; }
  return `${d}°${m}'${s.toFixed(2)}" ${hemi}`;
}

const SALTO_M = 300;          // a jump shorter than this is never a gap (stops, GPS noise)
const SALTO_MS = 2 * 60000;   // no fixes for this long while moving = GPS stopped

/** True when the GPS stopped between fixes a and b (they must not be joined on the map). */
export function isBreak(a, b) {
  const m = distanceMeters(a, b);
  if (m <= SALTO_M) return false;
  if (!Number.isFinite(a.t) || !Number.isFinite(b.t)) return false;
  return b.t - a.t > SALTO_MS;
}

/**
 * Splits the recorded route where the GPS stopped. Skips fixes worse than maxAcc meters.
 * Returns {tramos: [[fix…]], saltos: [[lastFixBefore, firstFixAfter]]}.
 */
export function splitTrack(track, maxAcc = 50) {
  const tramos = [], saltos = [];
  let cur = null, prev = null;
  for (const f of track) {
    if (Number.isFinite(f.acc) && f.acc > maxAcc) continue;
    if (!prev || isBreak(prev, f)) {
      if (prev) saltos.push([prev, f]);
      cur = [];
      tramos.push(cur);
    }
    cur.push(f);
    prev = f;
  }
  return { tramos, saltos };
}

/** Route length in km; skips imprecise fixes and the stretches where the GPS stopped. */
export function routeKm(track, maxAcc = 50) {
  let m = 0;
  for (const tramo of splitTrack(track, maxAcc).tramos) {
    for (let i = 1; i < tramo.length; i++) m += distanceMeters(tramo[i - 1], tramo[i]);
  }
  return m / 1000;
}

/**
 * The route the report shows: from the first point to the last one. test.rutaDesde / rutaHasta (ms)
 * override it; null means "keep everything on that side" (the user unticked the trim).
 */
export function trimTrack(track, test, points = []) {
  const auto = trimBounds(points);
  const lim = (v, def) => (v === null ? null : Number.isFinite(v) ? v : def ?? null);
  const desde = lim(test?.rutaDesde, auto?.desde) ?? -Infinity;
  const hasta = lim(test?.rutaHasta, auto?.hasta) ?? Infinity;
  return track.filter((f) => !Number.isFinite(f.t) || (f.t >= desde && f.t <= hasta));
}

/** {desde, hasta}: from the first point's time to the last one's (plus margin); null without points. */
export function trimBounds(points, margenMs = 0) {
  const horas = points.map((p) => Date.parse(p.hora)).filter(Number.isFinite);
  if (!horas.length) return null;
  return { desde: Math.min(...horas) - margenMs, hasta: Math.max(...horas) + margenMs };
}

/** True when the phone is far (> km) from every point and no point was added for a while. */
export function lejosDeLaPrueba(fix, points, ahora = Date.now(), { km = 3, minutos = 20 } = {}) {
  const locs = points.map((p) => p.garmin || p.phone).filter(Boolean);
  if (!locs.length) return false;
  const ultima = Math.max(...points.map((p) => Date.parse(p.hora)).filter(Number.isFinite));
  if (ahora - ultima < minutos * 60000) return false;
  return locs.every((l) => distanceMeters(l, fix) > km * 1000);
}

/** Great-circle distance in meters (haversine). */
export function distanceMeters(a, b) {
  const toRad = (x) => (x * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R_EARTH * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Compares Garmin and phone fixes. thresholds: {amarillo, rojo, altura} in meters.
 * Returns {meters, altDiff|null, level:'ok'|'amarillo'|'rojo', altWarn}.
 */
export function compareFixes(garmin, phone, thresholds) {
  const meters = distanceMeters(garmin, phone);
  const level = meters > thresholds.rojo ? 'rojo' : meters > thresholds.amarillo ? 'amarillo' : 'ok';
  const hasAlt = Number.isFinite(garmin.alt) && Number.isFinite(phone.alt);
  const altDiff = hasAlt ? Math.round(Math.abs(garmin.alt - phone.alt) * 10) / 10 : null;
  return { meters, altDiff, level, altWarn: hasAlt && altDiff > thresholds.altura };
}

/** Another point of the test whose Garmin coordinates are within `metros` of this one's, or null. */
export function puntoConMismasCoords(point, otros, metros = 20) {
  if (!point?.garmin) return null;
  return (otros || []).find((o) => o.id !== point.id && o.garmin && distanceMeters(point.garmin, o.garmin) <= metros) || null;
}
