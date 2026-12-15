// KML for Google Earth / Google My Maps: route line + points colored by quality,
// one folder (layer) per repeater. Pure.
import { pointQuality, repeaterQuality, qualityColor } from '../quality.js';
import { measurementLabels } from '../model.js';
import { pointRow, reportLocation, kmText } from './rows.js';
import { splitTrack } from '../coords.js';

// KML colors are aabbggrr.
const KML_COLORS = { verde: 'ff3e8e1e', amarillo: 'ff00abf9', rojo: 'ff2530d9' };

export function xmlEscape(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function cdata(html) {
  return `<![CDATA[${String(html).replace(/]]>/g, ']]]]><![CDATA[>')}]]>`;
}

function descriptionHtml(test, point, mediaLinks) {
  const r = pointRow(test, point);
  const labels = measurementLabels(test);
  const rows = [
    ['Hora', r.hora],
    ['Coordenadas Garmin', r.garminTxt || '—'],
    ['Coordenadas celular', r.celTxt || '—'],
    ['Diferencia Garmin-celular', r.difM === null ? '—' : `${r.difM} m`],
    ['Altura', r.alt === null ? '—' : `${r.alt} m`],
    ...labels.map((label, i) => [label, `${r.dbm[i]} dBm · Calidad ${point.calidad[i].map((q, g) => (test.grupos[g] ? `${test.grupos[g]} ${q}` : q)).join(' / ')}`]),
    ['Pánico', r.panico],
    ['GPS radio', r.gps],
    ['Observación', r.observacion || '—'],
  ];
  const links = point.media.map((id) => mediaLinks[id]).filter(Boolean)
    .map((u, i) => `<a href="${xmlEscape(u)}">Foto/video ${i + 1}</a>`).join(' · ');
  return `<table>${rows.map(([k, v]) => `<tr><td><b>${xmlEscape(k)}</b></td><td>${xmlEscape(v)}</td></tr>`).join('')}</table>${links ? `<p>${links}</p>` : ''}`;
}

function extendedData(test, point) {
  const r = pointRow(test, point);
  const labels = measurementLabels(test);
  const data = { Numero: r.numero, Nombre: r.nombre, Hora: r.hora, Altura: r.alt ?? '', Diferencia_m: r.difM ?? '', Panico: r.panico, GPS_radio: r.gps, Observacion: r.observacion };
  labels.forEach((l, i) => { data[`dBm ${l}`] = r.dbm[i]; data[`Calidad ${l}`] = point.calidad[i].join('/'); });
  return `<ExtendedData>${Object.entries(data).map(([k, v]) => `<Data name="${xmlEscape(k)}"><value>${xmlEscape(v)}</value></Data>`).join('')}</ExtendedData>`;
}

function placemark(test, point, style, mediaLinks) {
  const loc = reportLocation(point);
  const alt = Number.isFinite(loc.alt) ? Math.round(loc.alt) : 0;
  return `<Placemark><name>${xmlEscape(`${point.numero}${point.nombre ? ' ' + point.nombre : ''}`)}</name>` +
    `<styleUrl>#${style}</styleUrl><description>${cdata(descriptionHtml(test, point, mediaLinks))}</description>` +
    `${extendedData(test, point)}<Point><coordinates>${loc.lon},${loc.lat},${alt}</coordinates></Point></Placemark>`;
}

export function buildKML(test, points, track, mediaLinks = {}) {
  const located = points.filter((p) => reportLocation(p)).sort((a, b) => a.numero - b.numero);
  const styles = Object.entries(KML_COLORS).map(([id, c]) =>
    `<Style id="${id}"><IconStyle><color>${c}</color><scale>1.1</scale><Icon><href>http://maps.google.com/mapfiles/kml/paddle/wht-blank.png</href></Icon></IconStyle><LabelStyle><scale>0.8</scale></LabelStyle></Style>`).join('');
  const lineStyle = '<Style id="ruta"><LineStyle><color>ffd28a1a</color><width>4</width></LineStyle></Style>' +
    '<Style id="sinGps"><LineStyle><color>b4808080</color><width>2</width></LineStyle></Style>';
  const coord = (f) => `${f.lon},${f.lat},${Number.isFinite(f.alt) ? Math.round(f.alt) : 0}`;
  const line = (fixes) => `<LineString><tessellate>1</tessellate><coordinates>${fixes.map(coord).join(' ')}</coordinates></LineString>`;
  const geom = (lines) => (lines.length === 1 ? lines[0] : `<MultiGeometry>${lines.join('')}</MultiGeometry>`);
  const { tramos, saltos } = splitTrack(track);
  const lineas = tramos.filter((t) => t.length > 1).map(line);
  const folders = [
    `<Folder><name>Ruta</name>${lineas.length ? `<Placemark><name>Recorrido (${kmText(track)})</name><styleUrl>#ruta</styleUrl>${geom(lineas)}</Placemark>` : ''}</Folder>`,
    `<Folder><name>General</name>${located.map((p) => placemark(test, p, qualityColor(pointQuality(p)), mediaLinks)).join('')}</Folder>`,
  ];
  if (saltos.length) {
    folders.push(`<Folder><name>Tramos sin GPS</name><Placemark><name>Sin GPS (no se suma al recorrido)</name><styleUrl>#sinGps</styleUrl>${geom(saltos.map(line))}</Placemark></Folder>`);
  }
  if (test.tipo !== 'ruta') {
    test.repetidores.forEach((r, i) => {
      folders.push(`<Folder><name>${xmlEscape(r.nombre)}</name><visibility>0</visibility>${located.map((p) => placemark(test, p, qualityColor(repeaterQuality(p, i)), mediaLinks)).join('')}</Folder>`);
    });
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document>` +
    `<name>${xmlEscape(`${test.lugar} – ${test.fecha}`)}</name>${styles}${lineStyle}${folders.join('')}</Document></kml>`;
}
