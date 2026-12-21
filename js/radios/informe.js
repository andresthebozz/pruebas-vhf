// Mantenimiento de radios report: PDF (cover + one page per radio with its 7 photos)
// and Excel (one row per radio + a sheet with the photos).
import { loadJsPDF, loadExcelJS, blobToDataURL, imageSize } from '../reports/libs.js';
import { resizeImage } from '../camera.js';
import { FOTOS_RADIO, ETIQUETAS, VERIFICACION, valorVerif, MARCA } from './modelo.js';

const BLUE = [11, 87, 208];
const CAMPOS = FOTOS_RADIO.flatMap((f) => f.campos);
const p2 = (n) => String(n).padStart(2, '0');
const limpiarNombre = (s) => String(s || '').replace(/[\\/:*?"<>|]/g, '-').trim().slice(0, 60);
const ordenar = (radios) => [...radios].sort((a, b) => (a.numero || 0) - (b.numero || 0));

/** "Mantenimiento de radios – <cliente> – <sitio> – <fecha>.<ext>" */
export function nombreInforme(rev, ext) {
  return `Mantenimiento de radios – ${limpiarNombre(rev.cliente)} – ${limpiarNombre(rev.sitio)} – ${rev.fecha}.${ext}`;
}

const fechaCorta = (iso) => { const d = new Date(iso); return isNaN(d) ? '' : `${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()}`; };
/** "name (dd/mm/yyyy)" of a radio's template, or ''. */
export const textoPlantilla = (p) => (p ? `${p.nombre}${p.subida && fechaCorta(p.subida) ? ` (${fechaCorta(p.subida)})` : ''}` : '');

const COLOR = { verde: [30, 142, 62], amarillo: [224, 168, 0], rojo: [217, 48, 37] };
/** Draws a ✓ or ✗ in the given colour centred at (cx, cy); Helvetica has no such glyphs. */
function dibujarMarca(doc, cx, cy, color, marca) {
  const s = 2.2;
  doc.setDrawColor(...COLOR[color]); doc.setLineWidth(0.8); doc.setLineCap?.('round');
  if (marca === '✗') { doc.line(cx - s, cy - s, cx + s, cy + s); doc.line(cx - s, cy + s, cx + s, cy - s); }
  else { doc.line(cx - s, cy, cx - s * 0.3, cy + s * 0.8); doc.line(cx - s * 0.3, cy + s * 0.8, cx + s * 1.1, cy - s * 0.9); }
  doc.setLineWidth(0.2); doc.setDrawColor(200, 205, 212);
}

/** Table rows: header + one row per radio sorted by number: N.º, 13 data, 7 checks, observations, template, 7 photo links (30 columns). */
export function filasRadios(radios) {
  return [['N.º', ...CAMPOS.map((c) => ETIQUETAS[c]), ...VERIFICACION.map((v) => v.etiqueta), 'Observaciones', 'Plantilla', ...FOTOS_RADIO.map((f) => `Foto ${f.titulo}`)],
    ...ordenar(radios).map((r) => [String(r.numero), ...CAMPOS.map((c) => r.datos?.[c] || ''), ...VERIFICACION.map((v) => valorVerif(r, v.campo)),
      r.observaciones || '', textoPlantilla(r.plantilla), ...FOTOS_RADIO.map((f) => r.enlaces?.[f.uso] || '')])];
}

/** Copies of the radios with the Drive links of their photos (enlaces) and of their template (plantilla.url). */
export async function enlacesDeRevision(radios, getRec) {
  const out = [];
  for (const r of radios) {
    const enlaces = {};
    for (const f of FOTOS_RADIO) { const m = r.fotos?.[f.uso] && (await getRec(r.fotos[f.uso])); if (m?.url) enlaces[f.uso] = m.url; }
    const pm = r.plantilla?.mediaId && (await getRec(r.plantilla.mediaId));
    out.push({ ...r, enlaces, plantilla: r.plantilla ? { ...r.plantilla, url: pm?.url || r.plantilla.url } : null });
  }
  return out;
}

function b64ToBlob(b64, mime) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

/**
 * Photos of every radio: from this device, or downloaded from Drive (3 tries each).
 * getRec(mediaId) → media record; getMedia(driveId) → {mime, base64}. Returns {fotos: Map, faltan: [text]}.
 */
export async function fotosDeRevision(radios, getRec, getMedia, { onProgress } = {}) {
  const fotos = new Map();
  const faltan = [];
  const todas = ordenar(radios).flatMap((r) => FOTOS_RADIO.filter((f) => r.fotos?.[f.uso]).map((f) => ({ r, f, id: r.fotos[f.uso] })));
  let i = 0;
  for (const { r, f, id } of todas) {
    onProgress?.(`Preparando fotos ${++i} de ${todas.length}…`);
    const rec = await getRec(id);
    if (rec?.blob) { fotos.set(id, rec.blob); continue; }
    let got = null;
    for (let n = 0; n < 3 && !got && rec?.driveId; n++) {
      try { got = await getMedia(rec.driveId); } catch { await new Promise((res) => setTimeout(res, 1000)); }
    }
    if (got) fotos.set(id, b64ToBlob(got.base64, got.mime));
    else faltan.push(`Radio ${p2(r.numero)}: ${f.titulo}`);
  }
  return { fotos, faltan };
}

async function logo() {
  try { return await (await fetch(new URL('../../img/sdt-logo.png', import.meta.url))).blob(); } catch { return null; }
}

/** PDF of the visit. fotos: Map(mediaId → Blob). */
export async function pdfRevision({ revision: v, radios, fotos }) {
  const JsPDF = await loadJsPDF();
  const doc = new JsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 12;
  const lista = ordenar(radios);
  const logoBlob = await logo();
  const logoData = logoBlob ? await blobToDataURL(logoBlob) : null;
  const logoSize = logoBlob ? await imageSize(logoBlob) : null;

  const banda = (titulo, derecha) => {
    doc.setFillColor(...BLUE);
    doc.rect(0, 0, W, 22, 'F');
    let x = M;
    if (logoData) { const h = 12, w = (h * logoSize.width) / logoSize.height; doc.addImage(logoData, 'PNG', M, 5, w, h); x += w + 4; }
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    doc.text(titulo, x, 14);
    doc.setFontSize(10);
    doc.text(derecha, W - M, 14, { align: 'right' });
    doc.setTextColor(20, 20, 20);
  };

  // Cover: visit data, observations and summary table.
  banda('Mantenimiento de radios', v.fecha || '');
  doc.autoTable({
    startY: 27, theme: 'plain', styles: { fontSize: 10, cellPadding: 1.4 },
    columnStyles: { 0: { fontStyle: 'bold', cellWidth: 30 }, 2: { fontStyle: 'bold', cellWidth: 30 } },
    body: [['Cliente', v.cliente || '', 'Sitio', v.sitio || ''], ['Fecha', v.fecha || '', 'Técnico', v.tecnico || ''], ['Radios', String(lista.length), '', '']],
    margin: { left: M, right: M },
  });
  let y = doc.lastAutoTable.finalY + 3;
  if (v.observaciones) {
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.text('Observaciones', M, y + 4);
    doc.setFont('helvetica', 'normal');
    const lines = doc.splitTextToSize(v.observaciones, W - 2 * M);
    doc.text(lines, M, y + 9);
    y += 9 + lines.length * 4.5;
  }
  const resumen = ['numero', 'usuario', 'idRadio', 'modelo', 'serie', 'firmware', 'codeplug'];
  doc.autoTable({
    startY: y + 3,
    head: [['N.º', 'Usuario', 'ID', 'Modelo', 'S/N', 'Firmware', 'Codeplug', 'Plantilla']],
    body: lista.map((r) => [...resumen.map((c) => (c === 'numero' ? String(r.numero) : r.datos?.[c] || '')), r.plantilla ? 'Sí' : 'No']),
    styles: { fontSize: 8, cellPadding: 1.5 }, headStyles: { fillColor: BLUE },
    margin: { left: M, right: M },
  });

  // One page per radio.
  for (const r of lista) {
    doc.addPage();
    banda(`Radio ${p2(r.numero)}${r.datos?.usuario ? ' – ' + r.datos.usuario : ''}`, `${v.cliente || ''} – ${v.sitio || ''}`);
    const pares = [...CAMPOS.map((c) => [ETIQUETAS[c], r.datos?.[c] || '']), ['Plantilla clonada', r.plantilla?.url ? `${textoPlantilla(r.plantilla)}\nAbrir en Drive` : textoPlantilla(r.plantilla) || 'Sin plantilla']];
    const body = [];
    const iP = pares.length - 1; // the template cell: its row and value column
    const esPlantilla = (d) => d.section === 'body' && d.row.index === Math.floor(iP / 2) && d.column.index === (iP % 2 ? 3 : 1);
    for (let i = 0; i < pares.length; i += 2) body.push([...pares[i], ...(pares[i + 1] || ['', ''])]);
    doc.autoTable({
      startY: 27, theme: 'grid', body, styles: { fontSize: 9, cellPadding: 1.5 },
      columnStyles: { 0: { fontStyle: 'bold', cellWidth: 40, fillColor: [238, 243, 252] }, 1: { cellWidth: (W - 2 * M - 80) / 2 }, 2: { fontStyle: 'bold', cellWidth: 40, fillColor: [238, 243, 252] }, 3: { cellWidth: (W - 2 * M - 80) / 2 } },
      margin: { left: M, right: M },
      didParseCell: (d) => { // the template's link looks like a link
        if (r.plantilla?.url && esPlantilla(d)) { d.cell.styles.textColor = BLUE; d.cell.styles.fontStyle = 'bold'; }
      },
      didDrawCell: (d) => { // the template's name opens its file in Drive
        if (r.plantilla?.url && esPlantilla(d)) doc.link(d.cell.x, d.cell.y, d.cell.width, d.cell.height, { url: r.plantilla.url });
      },
    });
    // Physical check: accessories (Tiene / No tiene) and state (Bueno / Regular / Malo), side by side, one mark per row.
    const y0 = doc.lastAutoTable.finalY + 2;
    const anchoA = (W - 2 * M - 4) * 0.42;
    const tabla = (titulo, opciones, items, left, width) => {
      doc.autoTable({
        startY: y0, theme: 'grid', tableWidth: width, margin: { left },
        head: [[titulo, ...opciones]], body: items.map((vf) => [vf.etiqueta, ...opciones.map(() => '')]),
        styles: { fontSize: 9, cellPadding: 1.6, minCellHeight: 7, valign: 'middle' }, headStyles: { fillColor: BLUE, halign: 'center' },
        columnStyles: { 0: { fontStyle: 'bold', fillColor: [238, 243, 252], cellWidth: width - opciones.length * 17 }, ...Object.fromEntries(opciones.map((_, i) => [i + 1, { cellWidth: 17 }])) },
        didParseCell: (d) => { if (d.section === 'head' && d.column.index === 0) d.cell.styles.halign = 'left'; },
        didDrawCell: (d) => {
          if (d.section !== 'body' || d.column.index === 0) return;
          const op = opciones[d.column.index - 1];
          if (valorVerif(r, items[d.row.index].campo) === op) dibujarMarca(doc, d.cell.x + d.cell.width / 2, d.cell.y + d.cell.height / 2, ...MARCA[op]);
        },
      });
      return doc.lastAutoTable.finalY;
    };
    const fin = Math.max(
      tabla('Accesorios', ['Tiene', 'No tiene'], VERIFICACION.filter((vf) => vf.opciones.length === 2), M, anchoA),
      tabla('Estado', ['Bueno', 'Regular', 'Malo'], VERIFICACION.filter((vf) => vf.opciones.length === 3), M + anchoA + 4, W - 2 * M - anchoA - 4));
    doc.autoTable({
      startY: fin + 2, theme: 'grid', body: [['Observaciones', r.observaciones || 'Sin observaciones']],
      styles: { fontSize: 9, cellPadding: 1.5 }, columnStyles: { 0: { fontStyle: 'bold', cellWidth: 40, fillColor: [238, 243, 252] } },
      margin: { left: M, right: M },
    });
    // Photos: 4 + 3 grid, each fitted in its cell with its title below.
    const gap = 3, cols = 4;
    const cw = (W - 2 * M - gap * (cols - 1)) / cols;
    const ch = Math.min(72, (H - doc.lastAutoTable.finalY - 26) / 2 - 7);
    let top = doc.lastAutoTable.finalY + 5;
    for (const [k, f] of FOTOS_RADIO.entries()) {
      const col = k < 4 ? k : k - 4;
      const row = k < 4 ? 0 : 1;
      const x = M + col * (cw + gap) + (row === 1 ? (cw + gap) / 2 : 0);
      const yy = top + row * (ch + 8);
      doc.setDrawColor(200, 205, 212);
      doc.rect(x, yy, cw, ch);
      const blob = fotos.get(r.fotos?.[f.uso]);
      if (blob) {
        const jpg = await resizeImage(blob, 800, 0.75);
        const { width, height } = await imageSize(jpg);
        const s = Math.min(cw / width, ch / height);
        const iw = width * s, ih = height * s;
        doc.addImage(await blobToDataURL(jpg), 'JPEG', x + (cw - iw) / 2, yy + (ch - ih) / 2, iw, ih);
      } else {
        doc.setFontSize(8); doc.setTextColor(200, 40, 40); doc.text('Sin foto', x + cw / 2, yy + ch / 2, { align: 'center' }); doc.setTextColor(20, 20, 20);
      }
      doc.setFont('helvetica', 'bold'); doc.setFontSize(8);
      doc.text(f.titulo, x + cw / 2, yy + ch + 4, { align: 'center' });
    }
  }

  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(110, 110, 110);
    doc.text(`Mantenimiento de radios · ${v.cliente || ''} – ${v.sitio || ''} · Página ${i} de ${n}`, W / 2, H - 6, { align: 'center' });
  }
  return doc.output('blob');
}

/** Excel of the visit: "Radios" (one row per radio) and "Fotos" (the 7 photos of each radio). */
export async function excelRevision({ revision: v, radios, fotos }) {
  const ExcelJS = await loadExcelJS();
  const wb = new ExcelJS.Workbook();
  wb.creator = 'SHEKINAAP';
  const lista = ordenar(radios);
  const filas = filasRadios(lista);
  const thin = { style: 'thin', color: { argb: 'FF9AA4AE' } };
  const borde = { top: thin, left: thin, bottom: thin, right: thin };

  const ws = wb.addWorksheet('Radios', { pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  ws.columns = filas[0].map((_, i) => ({ width: i === 0 ? 6 : 18 }));
  ws.mergeCells(1, 1, 1, filas[0].length);
  Object.assign(ws.getCell(1, 1), { value: 'Mantenimiento de radios' });
  ws.getCell(1, 1).font = { bold: true, size: 16, color: { argb: 'FF0B57D0' } };
  const info = [['Cliente', v.cliente], ['Sitio', v.sitio], ['Fecha', v.fecha], ['Técnico', v.tecnico], ['Observaciones', v.observaciones]];
  info.forEach(([k, val], i) => { ws.getCell(3 + i, 1).value = k; ws.getCell(3 + i, 1).font = { bold: true }; ws.mergeCells(3 + i, 2, 3 + i, 6); ws.getCell(3 + i, 2).value = val || ''; });
  const r0 = 3 + info.length + 1;
  filas.forEach((fila, i) => {
    const row = ws.getRow(r0 + i);
    fila.forEach((val, j) => {
      const c = row.getCell(j + 1);
      c.value = i === 0 || j === 0 ? val : String(val);
      c.border = borde;
      c.alignment = { vertical: 'middle', wrapText: true, horizontal: j === 0 ? 'center' : 'left' };
      if (i === 0) { c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B57D0' } }; }
    });
    if (i > 0) {
      row.getCell(1).value = fila[0];
      const r = lista[i - 1];
      const nP = CAMPOS.length + VERIFICACION.length + 3;
      if (r.plantilla?.url) row.getCell(nP).value = { text: textoPlantilla(r.plantilla), hyperlink: r.plantilla.url };
      FOTOS_RADIO.forEach((f, j) => { const u = r.enlaces?.[f.uso]; if (u) { const c = row.getCell(nP + 1 + j); c.value = { text: 'Ver foto', hyperlink: u }; c.font = { color: { argb: 'FF0B57D0' }, underline: true }; } });
    }
  });

  const wf = wb.addWorksheet('Fotos');
  wf.columns = FOTOS_RADIO.map(() => ({ width: 24 }));
  let fila = 1;
  for (const r of lista) {
    wf.mergeCells(fila, 1, fila, FOTOS_RADIO.length);
    wf.getCell(fila, 1).value = `Radio ${p2(r.numero)}${r.datos?.usuario ? ' – ' + r.datos.usuario : ''}${r.datos?.serie ? ' – S/N ' + r.datos.serie : ''}`;
    wf.getCell(fila, 1).font = { bold: true, size: 12 };
    FOTOS_RADIO.forEach((f, j) => { wf.getCell(fila + 1, j + 1).value = f.titulo; wf.getCell(fila + 1, j + 1).font = { bold: true }; });
    for (const [j, f] of FOTOS_RADIO.entries()) {
      const blob = fotos.get(r.fotos?.[f.uso]);
      if (!blob) continue;
      const jpg = await resizeImage(blob, 800, 0.8);
      const { width, height } = await imageSize(jpg);
      const id = wb.addImage({ base64: await blobToDataURL(jpg), extension: 'jpeg' });
      const w = 160, hgt = Math.min(220, Math.round((w * height) / width));
      wf.addImage(id, { tl: { col: j + 0.05, row: fila + 1.1 }, ext: { width: Math.round((hgt * width) / height), height: hgt } });
    }
    fila += 16;
  }
  const buf = await wb.xlsx.writeBuffer();
  return new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
