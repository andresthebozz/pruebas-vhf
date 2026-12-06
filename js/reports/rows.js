// Values shared by every report (KML, Excel, PDF), one object per point. Pure.
import { formatDMS, distanceMeters, routeKm } from '../coords.js';
import { measurementLabels, siNo } from '../model.js';

/** "12.3 km" for the recorded route. */
export function kmText(track) {
  return `${routeKm(track).toFixed(1).replace('.', ',')} km`;
}

/** Location used in reports: Garmin when present, else phone (flagged). */
export function reportLocation(point) {
  if (point.garmin) {
    const alt = Number.isFinite(point.garmin.alt) ? point.garmin.alt : point.phone?.alt ?? null;
    return { ...point.garmin, alt, fuente: 'Garmin' };
  }
  if (point.phone) return { ...point.phone, fuente: 'celular' };
  return null;
}

/** Column headers for dBm and quality: [{label, idx, grupo|null, grupoIdx}] */
export function qualityColumns(test) {
  const labels = measurementLabels(test);
  const grupos = test.grupos.length ? test.grupos : [null];
  return labels.flatMap((label, idx) => grupos.map((grupo, grupoIdx) => ({ label, idx, grupo, grupoIdx })));
}

export function formatDbm(v) {
  return v === 0 ? '0' : `${v}`;
}

export function pointRow(test, point) {
  const loc = reportLocation(point);
  const dif = point.garmin && point.phone ? Math.round(distanceMeters(point.garmin, point.phone)) : null;
  const d = new Date(point.hora);
  return {
    numero: point.numero,
    nombre: point.nombre || '',
    sitio: `${point.numero}${point.nombre ? ' ' + point.nombre : ''}`,
    hora: Number.isNaN(d.getTime()) ? '' : d.toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' }),
    lat: loc?.lat ?? null,
    lon: loc?.lon ?? null,
    alt: Number.isFinite(loc?.alt) ? Math.round(loc.alt) : null,
    fuente: loc?.fuente || '',
    latTxt: loc ? formatDMS(loc.lat, 'lat') + (loc.fuente === 'celular' ? ' (celular)' : '') : '',
    lonTxt: loc ? formatDMS(loc.lon, 'lon') : '',
    celTxt: point.phone ? `${formatDMS(point.phone.lat, 'lat')} ${formatDMS(point.phone.lon, 'lon')}` : '',
    garminTxt: point.garmin ? `${formatDMS(point.garmin.lat, 'lat')} ${formatDMS(point.garmin.lon, 'lon')}` : '',
    difM: dif,
    dbm: point.dbm.map(formatDbm),
    calidad: point.calidad,
    panico: siNo(point.panico),
    gps: siNo(point.gpsRadio),
    observacion: point.observacion || '',
  };
}

const USOS = [
  ['sitio', (m) => m.kind === 'foto'],
  ['gps', (m) => /_gps_/.test(m.name || '')],
  ['radio', (m) => /_radio_/.test(m.name || '')],
];

/** Photos for the report: per point at most one of each — site, GPS (Garmin) screen, radio (dBm) screen. */
export function reportPhotos(points, media) {
  const out = [];
  for (const p of points) {
    const mine = media.filter((m) => m.pointId === p.id && (m.mime || 'image/').startsWith('image/'));
    for (const [uso, match] of USOS) {
      const m = mine.find(match);
      if (m) out.push({ pointId: p.id, uso, m });
    }
  }
  return out;
}
