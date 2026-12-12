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

/** The three photos each point needs in the report, in report order. */
export const USOS_INFORME = [
  { uso: 'sitio', titulo: 'Foto del sitio' },
  { uso: 'gps', titulo: 'GPS (Garmin)' },
  { uso: 'radio', titulo: 'Radio (dBm)' },
];

/** What a photo is used for: sitio | gps | radio | otra; null for videos and other files. */
export function usoDe(m) {
  const name = m.name || '';
  if (m.kind === 'video' || /\.(mp4|mov|webm|3gp|kml)$/i.test(name)) return null;
  if (/_gps_/.test(name)) return 'gps';
  if (/_radio_/.test(name)) return 'radio';
  if (m.kind === 'foto' && !/_otra_/.test(name)) return 'sitio';
  return 'otra';
}

const USOS = USOS_INFORME.map(({ uso }) => [uso, (m) => usoDe(m) === uso]);

const TIPO = { sitio: 'foto', gps: 'gps', radio: 'radio', otra: 'otra' };
/** New {kind, name} for a photo given another use (name: P<n>_<tipo>_<rest>). */
export function cambiarUso(m, uso) {
  const name = String(m.name || '').replace(/^(P[^_]*)_[a-z]+_/, `$1_${TIPO[uso]}_`);
  return { kind: uso === 'gps' || uso === 'radio' ? 'pantalla' : 'foto', name };
}

/** Capture time for ordering: the stamp in the name (…_AAAAMMDD-HHMMSS…), else when it was saved. */
function horaFoto(m) {
  const t = /_(\d{8}-\d{6})/.exec(m.name || '');
  return t ? t[1] : String(m.creado || '').padStart(15, '0');
}

/** Uses ('sitio' | 'gps' | 'radio') still missing for the point, in report order. */
export function fotosFaltantes(point, media) {
  const tiene = new Set(reportPhotos([point], media).map((x) => x.uso));
  return USOS_INFORME.map((u) => u.uso).filter((u) => !tiene.has(u));
}

/** Photos for the report: per point at most one of each — site, GPS (Garmin) screen, radio (dBm) screen. */
export function reportPhotos(points, media) {
  const out = [];
  for (const p of points) {
    const mine = media.filter((m) => m.pointId === p.id && (m.mime || 'image/').startsWith('image/'))
      .sort((a, b) => horaFoto(a).localeCompare(horaFoto(b)));
    for (const [uso, match] of USOS) {
      const m = mine.find(match);
      if (m) out.push({ pointId: p.id, uso, m });
    }
  }
  return out;
}
