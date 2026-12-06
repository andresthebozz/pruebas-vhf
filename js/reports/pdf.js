// PDF report (A4): header, route map, summary per repeater, colored table,
// photo record, observations and signatures.
import { loadJsPDF, blobToDataURL, imageSize, toJpeg } from './libs.js';
import { pointRow, qualityColumns, kmText } from './rows.js';
import { measurementLabels, reportTitle } from '../model.js';
import { qualityColor, summary } from '../quality.js';

const RGB = { verde: [30, 142, 62], amarillo: [249, 171, 0], rojo: [217, 48, 37] };
const BLUE = [11, 87, 208];

export async function buildPDF({ test, points, track = [], photos = [], routeImage = null }) {
  const JsPDF = await loadJsPDF();
  const doc = new JsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 12;
  const labels = measurementLabels(test);
  const qcols = qualityColumns(test);
  const sorted = [...points].sort((a, b) => a.numero - b.numero);

  // Header
  doc.setFillColor(...BLUE);
  doc.rect(0, 0, W, 22, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text(reportTitle(test.tipo), M, 14);
  doc.setFontSize(10);
  doc.text(test.fecha, W - M, 14, { align: 'right' });
  doc.setTextColor(20, 20, 20);

  doc.autoTable({
    startY: 27,
    theme: 'plain',
    styles: { fontSize: 9, cellPadding: 1.2 },
    columnStyles: { 0: { fontStyle: 'bold', cellWidth: 34 }, 2: { fontStyle: 'bold', cellWidth: 42 } },
    body: [
      ['Lugar / recorrido', test.lugar, 'Tipo de prueba', test.tipo === 'ruta' ? 'Prueba de ruta' : 'Prueba de cubrimiento'],
      ['Cliente', test.cliente, 'Tipo de sistema', test.tipoSistema],
      ['Campo / Sector', test.campo, 'Marca y modelo repetidor', test.repetidorModelo],
      ['Zona', test.zona, 'Banda', test.banda],
      ['Repetidores', test.repetidores.map((r) => r.nombre).join(', '), 'Puntos evaluados', String(sorted.length)],
      ['Recorrido', track.length > 1 ? kmText(track) : 'Sin ruta grabada', '', ''],
    ],
    margin: { left: M, right: M },
  });
  let y = doc.lastAutoTable.finalY + 4;

  // Route map
  if (routeImage) {
    const { width, height } = await imageSize(routeImage);
    const w = W - 2 * M, h = Math.min(110, (w * height) / width);
    doc.addImage(await blobToDataURL(await toJpeg(routeImage)), 'JPEG', M, y, (h * width) / height, h);
    y += h + 5;
  }

  // Summary bars
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('Resumen de calidad', M, y);
  y += 4;
  doc.setFontSize(9);
  for (let i = 0; i < labels.length; i++) {
    const s = summary(sorted, i);
    if (y > H - 20) { doc.addPage(); y = M; }
    doc.setFont('helvetica', 'bold');
    doc.text(labels[i], M, y + 3.5);
    let x = M + 40;
    const bw = W - M - x - 2;
    for (const k of ['verde', 'amarillo', 'rojo']) {
      const w = (bw * s.pct[k]) / 100;
      if (w > 0) { doc.setFillColor(...RGB[k]); doc.rect(x, y, w, 5, 'F'); }
      x += w;
    }
    doc.setFont('helvetica', 'normal');
    doc.text(`${s.pct.verde}% verde · ${s.pct.amarillo}% amarillo · ${s.pct.rojo}% rojo`, M + 40, y + 9);
    y += 13;
  }

  // Points table
  const head = [['Sitio', 'Latitud', 'Longitud', 'Alt. (m)', ...labels.map((l) => `dBm ${l}`),
    ...qcols.map((q) => `Cal. ${q.label}${q.grupo ? ' ' + q.grupo : ''}`), 'Pánico', 'GPS', 'Dif. (m)']];
  const body = sorted.map((p) => {
    const r = pointRow(test, p);
    return [r.sitio, r.latTxt, r.lonTxt, r.alt ?? '', ...r.dbm, ...qcols.map((q) => String(p.calidad[q.idx][q.grupoIdx])), r.panico, r.gps, r.difM ?? ''];
  });
  const calStart = 4 + labels.length, calEnd = calStart + qcols.length;
  doc.autoTable({
    startY: y + 2,
    head, body,
    theme: 'grid',
    styles: { fontSize: labels.length > 3 ? 6.5 : 7.5, cellPadding: 1.2, halign: 'center', valign: 'middle' },
    headStyles: { fillColor: BLUE, textColor: 255, fontStyle: 'bold' },
    columnStyles: { 0: { halign: 'left', cellWidth: 30 } },
    margin: { left: M, right: M },
    didParseCell: (d) => {
      if (d.section !== 'body') return;
      const c = d.column.index;
      if (c >= calStart && c < calEnd) {
        const k = qualityColor(Number(d.cell.raw));
        d.cell.styles.fillColor = RGB[k];
        d.cell.styles.textColor = k === 'amarillo' ? 20 : 255;
        d.cell.styles.fontStyle = 'bold';
      }
      if (c === calEnd || c === calEnd + 1) d.cell.styles.textColor = d.cell.raw === 'Sí' ? RGB.verde : RGB.rojo;
    },
  });
  y = doc.lastAutoTable.finalY + 6;

  const obsPts = sorted.filter((p) => p.observacion);
  if (obsPts.length) {
    doc.autoTable({
      startY: y, head: [['Punto', 'Observación']], body: obsPts.map((p) => [String(p.numero), p.observacion]),
      theme: 'grid', styles: { fontSize: 8 }, headStyles: { fillColor: BLUE }, margin: { left: M, right: M },
      columnStyles: { 0: { cellWidth: 20 } },
    });
    y = doc.lastAutoTable.finalY + 6;
  }

  // Observations + signatures
  if (y > H - 60) { doc.addPage(); y = M; }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('Observaciones', M, y);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  const lines = doc.splitTextToSize(test.observaciones || '', W - 2 * M);
  doc.text(lines, M, y + 5);
  y += 8 + lines.length * 4;
  if (y > H - 30) { doc.addPage(); y = M; }
  y += 14;
  doc.line(M, y, M + 75, y);
  doc.line(W - M - 75, y, W - M, y);
  doc.text(`Elaborado por: ${test.elaboradoPor || ''}`, M, y + 5);
  doc.text(`Contacto: ${test.contacto || ''}`, M, y + 10);
  doc.text('Revisado por', W - M - 75, y + 5);

  // Photo record: one row per point — site, GPS (Garmin), radio (dBm)
  const USOS = [['sitio', 'Foto del sitio'], ['gps', 'GPS (Garmin)'], ['radio', 'Radio (dBm)']];
  const conFotos = sorted.filter((p) => photos.some((x) => x.pointId === p.id));
  if (conFotos.length) {
    const labelW = 28, gap = 4;
    const cellW = (W - 2 * M - labelW - 2 * gap) / 3;
    const rowH = 62;
    let yy = H;
    for (const p of conFotos) {
      if (yy + rowH > H - M - 6) {
        doc.addPage();
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(12);
        doc.text('Registro fotográfico', M, M + 4);
        doc.setFontSize(9);
        USOS.forEach(([, t], j) => doc.text(t, M + labelW + j * (cellW + gap) + cellW / 2, M + 11, { align: 'center' }));
        yy = M + 14;
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.text(doc.splitTextToSize(`${p.numero}${p.nombre ? ' ' + p.nombre : ''}`, labelW - 2), M, yy + 5);
      for (const [j, [uso]] of USOS.entries()) {
        const ph = photos.find((x) => x.pointId === p.id && x.uso === uso);
        if (!ph) continue;
        const { width, height } = await imageSize(ph.blob);
        const scale = Math.min(cellW / width, (rowH - 4) / height);
        const jpg = ph.blob.type === 'image/jpeg' ? ph.blob : await toJpeg(ph.blob);
        const x = M + labelW + j * (cellW + gap) + (cellW - width * scale) / 2;
        doc.addImage(await blobToDataURL(jpg), 'JPEG', x, yy, width * scale, height * scale);
      }
      doc.setDrawColor(200);
      doc.line(M, yy + rowH - 1, W - M, yy + rowH - 1);
      yy += rowH;
    }
  }

  // Page numbers
  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(120);
    doc.text(`${test.lugar} · Página ${i} de ${n}`, W / 2, H - 6, { align: 'center' });
  }
  return doc.output('blob');
}
