// Excel report in the team's existing layout, improved: colored quality cells,
// Garmin-vs-phone difference, route map, photo sheet and a flat data sheet.
import { loadExcelJS, blobToDataURL, imageSize } from './libs.js';
import { pointRow, qualityColumns, kmText } from './rows.js';
import { measurementLabels, reportTitle } from '../model.js';
import { qualityColor, summary } from '../quality.js';

const FILL = { verde: 'FF1E8E3E', amarillo: 'FFF9AB00', rojo: 'FFD93025' };
const BLUE = 'FF0B57D0';
const thin = { style: 'thin', color: { argb: 'FF9AA4AE' } };
const BORDER = { top: thin, left: thin, bottom: thin, right: thin };

function solid(argb) {
  return { type: 'pattern', pattern: 'solid', fgColor: { argb } };
}

function headerStyle(cell) {
  cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  cell.fill = solid(BLUE);
  cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  cell.border = BORDER;
}

async function addPicture(wb, ws, blob, tl, widthPx) {
  const ext = blob.type === 'image/png' ? 'png' : 'jpeg';
  const id = wb.addImage({ base64: await blobToDataURL(blob), extension: ext });
  const { width, height } = await imageSize(blob);
  ws.addImage(id, { tl, ext: { width: widthPx, height: Math.round((widthPx * height) / width) } });
  return Math.round((widthPx * height) / width);
}

export async function buildExcel({ test, points, track = [], photos = [], routeImage = null }) {
  const ExcelJS = await loadExcelJS();
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Pruebas VHF';
  const ws = wb.addWorksheet('Informe', { pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });

  const labels = measurementLabels(test);
  const qcols = qualityColumns(test);
  const sorted = [...points].sort((a, b) => a.numero - b.numero);
  // Column layout
  const C = { sitio: 1, lat: 2, lon: 3, alt: 4, dbm: 5 };
  C.cal = C.dbm + labels.length;
  C.panico = C.cal + qcols.length;
  C.gps = C.panico + 1;
  C.dif = C.gps + 1;
  C.obs = C.dif + 1;
  const last = C.obs;
  ws.columns = Array.from({ length: last }, (_, i) => ({ width: i === 0 ? 30 : i === last - 1 ? 34 : i < 3 ? 17 : 12 }));

  // Title
  ws.mergeCells(1, 1, 1, last);
  const title = ws.getCell(1, 1);
  title.value = reportTitle(test.tipo);
  title.font = { bold: true, size: 18, color: { argb: BLUE } };
  title.alignment = { horizontal: 'center' };

  // Información
  ws.getCell(3, 1).value = 'INFORMACIÓN';
  ws.getCell(3, 1).font = { bold: true };
  const info = [
    ['Fecha:', test.fecha, 'Tipo de sistema:', test.tipoSistema],
    ['Cliente:', test.cliente, 'Marca y modelo repetidor:', test.repetidorModelo],
    ['Campo / Sector:', test.campo, 'Banda:', test.banda],
    ['Lugar / recorrido:', test.lugar, 'Tipo de prueba:', test.tipo === 'ruta' ? 'Prueba de ruta' : 'Prueba de cubrimiento'],
    ['Zona:', test.zona, 'Repetidores:', test.repetidores.map((r) => r.nombre).join(', ')],
    ['Recorrido:', track.length > 1 ? kmText(track) : 'Sin ruta grabada', 'Puntos evaluados:', String(points.length)],
  ];
  const half = Math.max(4, Math.floor(last / 2));
  info.forEach(([k1, v1, k2, v2], i) => {
    const r = 4 + i;
    ws.getCell(r, 1).value = k1; ws.getCell(r, 1).font = { bold: true };
    ws.mergeCells(r, 2, r, half - 1); ws.getCell(r, 2).value = v1 || '';
    ws.getCell(r, half).value = k2; ws.getCell(r, half).font = { bold: true };
    ws.mergeCells(r, half + 1, r, last); ws.getCell(r, half + 1).value = v2 || '';
  });

  // Route map
  let row = 11;
  ws.getCell(row, 1).value = 'RECORRIDO DE LAS PRUEBAS';
  ws.getCell(row, 1).font = { bold: true };
  row++;
  if (routeImage) {
    const h = await addPicture(wb, ws, routeImage, { col: 0, row: row - 1 }, 900);
    row += Math.ceil(h / 20) + 1;
  }
  row++;

  // Table header (two rows)
  const h1 = row, h2 = row + 1;
  const group = (c1, c2, text) => { ws.mergeCells(h1, c1, h1, c2); ws.getCell(h1, c1).value = text; };
  ws.mergeCells(h1, C.sitio, h2, C.sitio); ws.getCell(h1, C.sitio).value = 'IDENTIFICACIÓN DEL SITIO';
  group(C.lat, C.lon, 'COORDENADAS');
  ws.getCell(h2, C.lat).value = 'LATITUD';
  ws.getCell(h2, C.lon).value = 'LONGITUD';
  ws.mergeCells(h1, C.alt, h2, C.alt); ws.getCell(h1, C.alt).value = 'ALTURA SNM (m)';
  group(C.dbm, C.cal - 1, 'NIVEL DE SEÑAL RADIO (dBm)');
  labels.forEach((l, i) => { ws.getCell(h2, C.dbm + i).value = l; });
  group(C.cal, C.panico - 1, 'CALIDAD DE LA LLAMADA');
  qcols.forEach((q, i) => { ws.getCell(h2, C.cal + i).value = q.grupo ? `${q.label} ${q.grupo}` : q.label; });
  ws.mergeCells(h1, C.panico, h2, C.panico); ws.getCell(h1, C.panico).value = 'PÁNICO';
  ws.mergeCells(h1, C.gps, h2, C.gps); ws.getCell(h1, C.gps).value = 'GPS';
  ws.mergeCells(h1, C.dif, h2, C.dif); ws.getCell(h1, C.dif).value = 'DIF. GARMIN-CEL (m)';
  ws.mergeCells(h1, C.obs, h2, C.obs); ws.getCell(h1, C.obs).value = 'OBSERVACIÓN';
  for (const r of [h1, h2]) for (let c = 1; c <= last; c++) headerStyle(ws.getCell(r, c));
  ws.getRow(h1).height = 32;
  row = h2 + 1;

  // Data rows
  for (const p of sorted) {
    const r = pointRow(test, p);
    const vals = [r.sitio, r.latTxt, r.lonTxt, r.alt ?? '', ...p.dbm, ...qcols.map((q) => p.calidad[q.idx][q.grupoIdx]), r.panico, r.gps, r.difM ?? '', r.observacion];
    vals.forEach((v, i) => {
      const cell = ws.getCell(row, i + 1);
      cell.value = v;
      cell.border = BORDER;
      cell.alignment = { vertical: 'middle', horizontal: i === 0 || i === last - 1 ? 'left' : 'center', wrapText: true };
    });
    qcols.forEach((q, i) => {
      const cell = ws.getCell(row, C.cal + i);
      const color = qualityColor(cell.value);
      cell.fill = solid(FILL[color]);
      cell.font = { bold: true, color: { argb: color === 'amarillo' ? 'FF111111' : 'FFFFFFFF' } };
    });
    for (const c of [C.panico, C.gps]) {
      const cell = ws.getCell(row, c);
      cell.font = { bold: true, color: { argb: cell.value === 'Sí' ? FILL.verde : FILL.rojo } };
    }
    if (r.difM !== null && r.difM > 20) ws.getCell(row, C.dif).font = { bold: true, color: { argb: r.difM > 100 ? FILL.rojo : 'FFB06000' } };
    row++;
  }

  // Summary
  row++;
  ws.getCell(row, 1).value = 'RESUMEN';
  ws.getCell(row, 1).font = { bold: true };
  row++;
  labels.forEach((l, i) => {
    const s = summary(sorted, i);
    ws.mergeCells(row, 1, row, last);
    ws.getCell(row, 1).value = `${l}: ${s.pct.verde}% verde · ${s.pct.amarillo}% amarillo · ${s.pct.rojo}% rojo`;
    row++;
  });

  // Repetidores, observaciones, firma
  row++;
  if (test.tipo !== 'ruta') {
    ws.getCell(row, 1).value = 'NOMBRE DEL REPETIDOR';
    headerStyle(ws.getCell(row, 1));
    row++;
    test.repetidores.forEach((r, i) => {
      ws.getCell(row, 1).value = `REP # ${i + 1}`;
      ws.mergeCells(row, 2, row, 4);
      ws.getCell(row, 2).value = r.nombre;
      row++;
    });
    row++;
  }
  ws.mergeCells(row, 1, row + 3, last);
  const obs = ws.getCell(row, 1);
  obs.value = `OBSERVACIONES: ${test.observaciones || ''}`;
  obs.alignment = { wrapText: true, vertical: 'top' };
  obs.border = BORDER;
  row += 5;
  ws.getCell(row, 1).value = 'Elaborado por:';
  ws.getCell(row, 1).font = { bold: true };
  ws.mergeCells(row, 2, row, half - 1);
  ws.getCell(row, 2).value = test.elaboradoPor || '';
  ws.getCell(row, half).value = 'Contacto:';
  ws.getCell(row, half).font = { bold: true };
  ws.mergeCells(row, half + 1, row, last);
  ws.getCell(row, half + 1).value = test.contacto || '';

  // Fotos: una fila por punto — sitio, GPS (Garmin) y radio (dBm)
  const wf = wb.addWorksheet('Fotos', { pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  const USOS = [['sitio', 'Foto del sitio'], ['gps', 'GPS (Garmin)'], ['radio', 'Radio (dBm)']];
  wf.columns = [{ width: 22 }, ...USOS.map(() => ({ width: 34 }))];
  wf.addRow(['Punto', ...USOS.map(([, t]) => t)]).eachCell(headerStyle);
  let fr = 2;
  for (const p of sorted) {
    const ph = photos.filter((x) => x.pointId === p.id);
    if (!ph.length) continue;
    const c = wf.getCell(fr, 1);
    c.value = `${p.numero}${p.nombre ? ' ' + p.nombre : ''}`;
    c.alignment = { vertical: 'middle', wrapText: true };
    c.font = { bold: true };
    let maxH = 0;
    for (const [j, [uso]] of USOS.entries()) {
      const x = ph.find((f) => f.uso === uso);
      if (x) maxH = Math.max(maxH, await addPicture(wb, wf, x.blob, { col: j + 1 + 0.05, row: fr - 1 + 0.05 }, 230));
    }
    wf.getRow(fr).height = maxH * 0.75 + 8;
    fr++;
  }

  // Datos (flat)
  const wd = wb.addWorksheet('Datos');
  const head = ['Número', 'Nombre', 'Hora', 'Latitud', 'Longitud', 'Altura', 'Fuente', ...labels.map((l) => `dBm ${l}`),
    ...qcols.map((q) => `Calidad ${q.label}${q.grupo ? ' ' + q.grupo : ''}`), 'Pánico', 'GPS radio', 'Diferencia (m)', 'Observación'];
  wd.addRow(head).eachCell(headerStyle);
  for (const p of sorted) {
    const r = pointRow(test, p);
    wd.addRow([r.numero, r.nombre, r.hora, r.lat, r.lon, r.alt ?? '', r.fuente, ...p.dbm, ...qcols.map((q) => p.calidad[q.idx][q.grupoIdx]), r.panico, r.gps, r.difM ?? '', r.observacion]);
  }
  wd.columns.forEach((c) => { c.width = 16; });
  wd.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: head.length } };

  const buf = await wb.xlsx.writeBuffer();
  return new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
