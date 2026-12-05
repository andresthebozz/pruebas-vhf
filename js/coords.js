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
