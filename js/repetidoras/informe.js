// Mantenimiento de repetidoras report: PDF (cover + 2 pages per repeater: data and results,
// then the wattmeter photos of each point) and Excel (one row per repeater + a sheet of photos).
import { loadJsPDF, loadExcelJS, blobToDataURL, imageSize } from '../reports/libs.js';
import { resizeImage } from '../camera.js';
import { textoPlantilla } from '../radios/informe.js';
import { MARCA } from '../radios/modelo.js';
import { FOTOS_REP, ETIQUETAS_REP, PUNTOS, TRAMOS, lecturaPunto, calcPunto, semaforoRoe, perdidaDb, textoRoe } from './modelo.js';

const BLUE = [11, 87, 208];
const SUAVE = [238, 243, 252];
const COLOR = { verde: [30, 142, 62], amarillo: [224, 168, 0], rojo: [217, 48, 37] };
const COLOR_EST = { Bueno: COLOR.verde, Regular: COLOR.amarillo, Malo: COLOR.rojo };
const DATOS = ['modelo', 'serie', 'firmware', 'codeplug', 'frecTx', 'frecRx', 'potenciaProg', 'elementoVatimetro', 'voltajeFuente'];
const COL_DATOS = { modelo: 'Modelo', serie: 'S/N', firmware: 'Firmware', codeplug: 'Codeplug', frecTx: 'Frec. TX', frecRx: 'Frec. RX', potenciaProg: 'Potencia programada', elementoVatimetro: 'Elemento vatímetro', voltajeFuente: 'Voltaje fuente' };
const p2 = (n) => String(n).padStart(2, '0');
const limpiarNombre = (s) => String(s || '').replace(/[\\/:*?"<>|]/g, '-').trim().slice(0, 60);
const ordenar = (reps) => [...reps].sort((a, b) => (a.numero || 0) - (b.numero || 0));
/** Helvetica in jsPDF has no arrow glyph: "A → B" is written "A - B". */
const sinFlecha = (s) => String(s).replace(/\s*\u2192\s*/g, ' - ');
const coma = (x, d) => x.toFixed(d).replace('.', ',');
const roeHoja = (roe) => (roe == null ? '' : roe === Infinity ? '∞' : roe.toFixed(2)); // same text as the server's sheet
const tieneLecturas = (rep, n) => { const { pd, pr } = lecturaPunto(rep, n); return pd != null || pr != null; };
const tieneFotos = (rep, n) => !!(rep.fotos?.[`p${n}d`] || rep.fotos?.[`p${n}r`]);
/** Points shown in the report: 1–3 always, 0 only if it has readings (results table) or photos (photo page). */
const puntosConDatos = (rep) => PUNTOS.filter((p) => p.obligatorio || tieneLecturas(rep, p.n));
const puntosConFotos = (rep) => PUNTOS.filter((p) => p.obligatorio || tieneFotos(rep, p.n) || tieneLecturas(rep, p.n));

/** "Mantenimiento de repetidoras – <cliente> – <sitio> – <fecha>.<ext>" */
export function nombreInformeRep(v, ext) {
  return `Mantenimiento de repetidoras – ${limpiarNombre(v.cliente)} – ${limpiarNombre(v.sitio)} – ${v.fecha}.${ext}`;
}

/** Table rows (header + one row per repeater), same columns as the server's "Repetidoras" sheet plus photo links. */
export function filasRepetidoras(reps) {
  const head = ['N.º', ...DATOS.map((c) => COL_DATOS[c])];
  for (const p of PUNTOS) head.push(`P${p.n} directa (W)`, `P${p.n} reflejada (W)`, `P${p.n} ROE`, `P${p.n} estado`);
  head.push('Pérdida 1-2 (dB)', 'Pérdida 2-3 (dB)');
  for (const t of TRAMOS) head.push(...t.items.map((it) => `T${t.n} ${it.etiqueta.toLowerCase()}`), `T${t.n} acción`, `T${t.n} nota`);
  head.push('Observaciones', 'Plantilla', ...FOTOS_REP.map((f) => `Foto ${f.titulo}`));
  const filas = ordenar(reps).map((r) => {
    const fila = [String(r.numero), ...DATOS.map((c) => r.datos?.[c] || '')];
    const pd = [];
    for (const p of PUNTOS) {
      const l = r.lecturas?.[`p${p.n}`] || {};
      const { pd: a, pr: b } = lecturaPunto(r, p.n);
      pd[p.n] = a;
      const { roe } = calcPunto(a, b);
      fila.push(String(l.pd || '').trim(), String(l.pr || '').trim(), roeHoja(roe), semaforoRoe(roe));
    }
    const per = (x, y) => { const d = perdidaDb(x, y); return d == null ? '' : d.toFixed(2); };
    fila.push(per(pd[1], pd[2]), per(pd[2], pd[3]));
    for (const t of TRAMOS) {
      const e = r.tramos?.[t.n] || {};
      fila.push(...t.items.map((it) => e[it.campo] || ''), e.accion || '', e.accion === 'Cambiar' ? e.nota || '' : '');
    }
    fila.push(r.observaciones || '', textoPlantilla(r.plantilla), ...FOTOS_REP.map((f) => r.enlaces?.[f.uso] || ''));
    return fila;
  });
  return [head, ...filas];
}

/** Copies of the repeaters with the Drive links of their photos (enlaces) and template (plantilla.url). */
export async function enlacesDeVisitaRep(reps, getRec) {
  const out = [];
  for (const r of reps) {
    const enlaces = {};
    for (const f of FOTOS_REP) { const m = r.fotos?.[f.uso] && (await getRec(r.fotos[f.uso])); if (m?.url) enlaces[f.uso] = m.url; }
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

/** Photos of every repeater: from this device, or downloaded from Drive (3 tries each). */
export async function fotosDeVisitaRep(reps, getRec, getMedia, { onProgress } = {}) {
  const fotos = new Map();
  const faltan = [];
  const todas = ordenar(reps).flatMap((r) => FOTOS_REP.filter((f) => r.fotos?.[f.uso]).map((f) => ({ r, f, id: r.fotos[f.uso] })));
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
    else faltan.push(`Repetidora ${p2(r.numero)}: ${f.titulo}`);
  }
  return { fotos, faltan };
}

async function logo() {
  try { return await (await fetch(new URL('../../img/sdt-logo.png', import.meta.url))).blob(); } catch { return null; }
}

/** Draws a ✓ or ✗ in the given colour centred at (cx, cy); Helvetica has no such glyphs. */
function dibujarMarca(doc, cx, cy, color, marca) {
  const s = 1.8;
  doc.setDrawColor(...COLOR[color]); doc.setLineWidth(0.7);
  if (marca === '✗') { doc.line(cx - s, cy - s, cx + s, cy + s); doc.line(cx - s, cy + s, cx + s, cy - s); }
  else { doc.line(cx - s, cy, cx - s * 0.3, cy + s * 0.8); doc.line(cx - s * 0.3, cy + s * 0.8, cx + s * 1.1, cy - s * 0.9); }
  doc.setLineWidth(0.2); doc.setDrawColor(200, 205, 212);
}

/** PDF of the visit. fotos: Map(mediaId → Blob). */
export async function pdfVisitaRep({ visita: v, repetidoras, fotos }) {
  const JsPDF = await loadJsPDF();
  const doc = new JsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 12;
  const lista = ordenar(repetidoras);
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
  /** Draws a photo fitted (centred) in the box, with its caption below. */
  const foto = async (blob, x, y, w, h, caption) => {
    doc.setDrawColor(200, 205, 212);
    doc.rect(x, y, w, h);
    if (blob) {
      const jpg = await resizeImage(blob, 900, 0.75);
      const { width, height } = await imageSize(jpg);
      const s = Math.min(w / width, h / height);
      doc.addImage(await blobToDataURL(jpg), 'JPEG', x + (w - width * s) / 2, y + (h - height * s) / 2, width * s, height * s);
    } else {
      doc.setFontSize(8); doc.setTextColor(200, 40, 40); doc.text('Sin foto', x + w / 2, y + h / 2, { align: 'center' }); doc.setTextColor(20, 20, 20);
    }
    doc.setFont('helvetica', 'bold'); doc.setFontSize(8);
    doc.text(caption, x + w / 2, y + h + 4, { align: 'center', maxWidth: w });
  };

  // Cover: visit data, observations and summary.
  banda('Mantenimiento de repetidoras', v.fecha || '');
  doc.autoTable({
    startY: 27, theme: 'plain', styles: { fontSize: 10, cellPadding: 1.4 },
    columnStyles: { 0: { fontStyle: 'bold', cellWidth: 30 }, 2: { fontStyle: 'bold', cellWidth: 30 } },
    body: [['Cliente', v.cliente || '', 'Sitio', v.sitio || ''], ['Fecha', v.fecha || '', 'Técnico', v.tecnico || ''], ['Repetidoras', String(lista.length), '', '']],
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
  const resumen = lista.map((r) => {
    const { pd, pr } = lecturaPunto(r, 3);
    const { roe } = calcPunto(pd, pr);
    const cambios = TRAMOS.filter((t) => r.tramos?.[t.n]?.accion === 'Cambiar').map((t) => `Tramo ${t.n}: ${r.tramos[t.n].nota || ''}`);
    return [String(r.numero), r.datos?.modelo || '', r.datos?.serie || '', textoRoe(roe), semaforoRoe(roe), cambios.join('\n') || 'Ninguno'];
  });
  doc.autoTable({
    startY: y + 3,
    head: [['N.º', 'Modelo', 'S/N', 'ROE punto 3', 'Estado', 'Cambios pendientes']],
    body: resumen,
    styles: { fontSize: 9, cellPadding: 1.6 }, headStyles: { fillColor: BLUE },
    didParseCell: (d) => {
      if (d.section !== 'body') return;
      if (d.column.index === 4 && COLOR_EST[d.cell.raw]) { d.cell.styles.textColor = COLOR_EST[d.cell.raw]; d.cell.styles.fontStyle = 'bold'; }
      if (d.column.index === 5 && d.cell.raw !== 'Ninguno') d.cell.styles.textColor = COLOR.rojo;
    },
    margin: { left: M, right: M },
  });

  for (const r of lista) {
    // ---- page 1: data and results ----
    doc.addPage();
    banda(`Repetidora ${p2(r.numero)}${r.datos?.modelo ? ' – ' + r.datos.modelo : ''}`, `${v.cliente || ''} – ${v.sitio || ''}`);
    const pares = [...DATOS.map((c) => [ETIQUETAS_REP[c], r.datos?.[c] || '']), ['Plantilla', r.plantilla?.url ? `${textoPlantilla(r.plantilla)}\nAbrir en Drive` : textoPlantilla(r.plantilla) || 'Sin plantilla']];
    const body = [];
    for (let i = 0; i < pares.length; i += 2) body.push([...pares[i], ...(pares[i + 1] || ['', ''])]);
    const iP = pares.length - 1;
    const esPlantilla = (d) => d.section === 'body' && d.row.index === Math.floor(iP / 2) && d.column.index === (iP % 2 ? 3 : 1);
    const ancho = (W - 2 * M - 90) / 2;
    doc.autoTable({
      startY: 27, theme: 'grid', body, styles: { fontSize: 9, cellPadding: 1.5 },
      columnStyles: { 0: { fontStyle: 'bold', cellWidth: 45, fillColor: SUAVE }, 1: { cellWidth: ancho }, 2: { fontStyle: 'bold', cellWidth: 45, fillColor: SUAVE }, 3: { cellWidth: ancho } },
      margin: { left: M, right: M },
      didParseCell: (d) => { if (r.plantilla?.url && esPlantilla(d)) { d.cell.styles.textColor = BLUE; d.cell.styles.fontStyle = 'bold'; } },
      didDrawCell: (d) => { if (r.plantilla?.url && esPlantilla(d)) doc.link(d.cell.x, d.cell.y, d.cell.width, d.cell.height, { url: r.plantilla.url }); },
    });

    // Power tests: one row per point.
    const pdPorPunto = {};
    const filasP = puntosConDatos(r).map((p) => {
      const { pd, pr } = lecturaPunto(r, p.n);
      pdPorPunto[p.n] = pd;
      const { roe, pct } = calcPunto(pd, pr);
      const db = p.n >= 2 ? perdidaDb(pdPorPunto[p.n - 1] ?? lecturaPunto(r, p.n - 1).pd, pd) : null;
      return [`${p.n} · ${sinFlecha(p.nombre)}`, pd == null ? '—' : coma(pd, pd % 1 ? 1 : 0), pr == null ? '—' : coma(pr, pr % 1 ? 1 : 0), textoRoe(roe), pct == null ? '—' : `${coma(pct, 1)} %`, db == null ? '—' : coma(db, 2), semaforoRoe(roe) || '—'];
    });
    doc.autoTable({
      startY: doc.lastAutoTable.finalY + 3, theme: 'grid',
      head: [['Punto', 'Directa (W)', 'Reflejada (W)', 'ROE', '% refl.', 'Pérdida (dB)', 'Estado']], body: filasP,
      styles: { fontSize: 9, cellPadding: 1.6, halign: 'center', valign: 'middle' }, headStyles: { fillColor: BLUE },
      columnStyles: { 0: { halign: 'left', cellWidth: 62 } },
      didParseCell: (d) => {
        if (d.section === 'body' && d.column.index === 6 && COLOR_EST[d.cell.raw]) {
          d.cell.styles.fillColor = COLOR_EST[d.cell.raw];
          d.cell.styles.textColor = d.cell.raw === 'Regular' ? [32, 33, 36] : [255, 255, 255];
          d.cell.styles.fontStyle = 'bold';
        }
      },
      margin: { left: M, right: M },
    });

    // Cable sections: drawn marks plus the word; "Cambiar" adds a red note row.
    const filasT = [];
    const marcas = []; // per body row: [col → value]
    for (const t of TRAMOS) {
      const e = r.tramos?.[t.n] || {};
      const imp = t.items.find((it) => it.campo === 'impermeabilizado') ? e.impermeabilizado || '' : 'N/A';
      filasT.push([`${t.n} · ${sinFlecha(t.nombre)}`, e.cable || '', e.conectores || '', imp, e.accion || '']);
      marcas.push({ 1: e.cable, 2: e.conectores, 3: imp === 'N/A' ? null : imp, 4: e.accion });
      if (e.accion === 'Cambiar') { filasT.push([{ content: `Cambiar: ${e.nota || ''}`, colSpan: 5, styles: { textColor: COLOR.rojo, fontStyle: 'bold', halign: 'left' } }]); marcas.push({}); }
    }
    doc.autoTable({
      startY: doc.lastAutoTable.finalY + 3, theme: 'grid',
      head: [['Tramo', 'Cable', 'Conectores', 'Impermeab.', 'Acción']], body: filasT,
      styles: { fontSize: 9, cellPadding: { top: 1.6, bottom: 1.6, left: 8, right: 1.6 }, valign: 'middle' }, headStyles: { fillColor: BLUE, cellPadding: 1.6 },
      columnStyles: { 0: { cellWidth: 62, cellPadding: 1.6 } },
      didParseCell: (d) => { if (d.section === 'body' && d.column.index > 0 && d.cell.raw === 'N/A') d.cell.styles.textColor = [150, 150, 150]; },
      didDrawCell: (d) => {
        if (d.section !== 'body' || d.column.index === 0) return;
        const val = marcas[d.row.index]?.[d.column.index];
        if (val && MARCA[val]) dibujarMarca(doc, d.cell.x + 4, d.cell.y + d.cell.height / 2, ...MARCA[val]);
      },
      margin: { left: M, right: M },
    });
    doc.autoTable({
      startY: doc.lastAutoTable.finalY + 3, theme: 'grid', body: [['Observaciones', r.observaciones || 'Sin observaciones']],
      styles: { fontSize: 9, cellPadding: 1.5 }, columnStyles: { 0: { fontStyle: 'bold', cellWidth: 45, fillColor: SUAVE } },
      margin: { left: M, right: M },
    });

    // Equipment and optional photos present, 4 per row, in the space left.
    const extra = FOTOS_REP.filter((f) => f.grupo !== 'prueba' && r.fotos?.[f.uso]);
    if (extra.length) {
      // Fit the photos in the space left above the footer: more per row when there is little room.
      const gap = 3;
      const top = doc.lastAutoTable.finalY + 4;
      const libre = H - 12 - top;
      let cols = 4, ch = 0;
      for (; cols <= 7; cols++) {
        const filas = Math.ceil(extra.length / cols);
        ch = Math.min(60, libre / filas - 7, (((W - 2 * M - gap * (cols - 1)) / cols) * 4) / 3);
        if (ch >= 24) break;
      }
      cols = Math.min(cols, 7);
      const cw = (W - 2 * M - gap * (cols - 1)) / cols;
      if (ch >= 15) for (const [k, f] of extra.entries()) {
        await foto(fotos.get(r.fotos[f.uso]), M + (k % cols) * (cw + gap), top + Math.floor(k / cols) * (ch + 7), cw, ch, f.titulo);
      }
    }

    // ---- page 2: wattmeter photos, forward left and reflected right ----
    doc.addPage();
    banda(`Repetidora ${p2(r.numero)} – Pruebas de potencia`, `${v.cliente || ''} – ${v.sitio || ''}`);
    const pts = puntosConFotos(r);
    const top = 27, gap = 4;
    const rh = (H - top - 12) / pts.length;
    const cw = (W - 2 * M - gap) / 2;
    const ph = rh - 13;
    for (const [k, p] of pts.entries()) {
      const y0 = top + k * rh;
      doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(...BLUE);
      doc.text(`Punto ${p.n} · ${sinFlecha(p.nombre)}`, M, y0 + 3);
      doc.setTextColor(20, 20, 20);
      const { pd, pr } = lecturaPunto(r, p.n);
      const w = (x) => (x == null ? 'sin lectura' : `${coma(x, x % 1 ? 1 : 0)} W`);
      await foto(fotos.get(r.fotos?.[`p${p.n}d`]), M, y0 + 5, cw, ph, `Directa: ${w(pd)}`);
      await foto(fotos.get(r.fotos?.[`p${p.n}r`]), M + cw + gap, y0 + 5, cw, ph, `Reflejada: ${w(pr)}`);
    }
  }

  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(110, 110, 110);
    doc.text(`Mantenimiento de repetidoras · ${v.cliente || ''} – ${v.sitio || ''} · Página ${i} de ${n}`, W / 2, H - 6, { align: 'center' });
  }
  return doc.output('blob');
}

/** Excel of the visit: "Repetidoras" (one row per repeater) and "Fotos". */
export async function excelVisitaRep({ visita: v, repetidoras, fotos }) {
  const ExcelJS = await loadExcelJS();
  const wb = new ExcelJS.Workbook();
  wb.creator = 'SHEKINAAP';
  const lista = ordenar(repetidoras);
  const filas = filasRepetidoras(lista);
  const thin = { style: 'thin', color: { argb: 'FF9AA4AE' } };
  const borde = { top: thin, left: thin, bottom: thin, right: thin };
  const head = filas[0];

  const ws = wb.addWorksheet('Repetidoras', { pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  ws.columns = head.map((_, i) => ({ width: i === 0 ? 6 : 16 }));
  ws.mergeCells(1, 1, 1, 10);
  ws.getCell(1, 1).value = 'Mantenimiento de repetidoras';
  ws.getCell(1, 1).font = { bold: true, size: 16, color: { argb: 'FF0B57D0' } };
  const info = [['Cliente', v.cliente], ['Sitio', v.sitio], ['Fecha', v.fecha], ['Técnico', v.tecnico], ['Observaciones', v.observaciones]];
  info.forEach(([k, val], i) => { ws.getCell(3 + i, 1).value = k; ws.getCell(3 + i, 1).font = { bold: true }; ws.mergeCells(3 + i, 2, 3 + i, 6); ws.getCell(3 + i, 2).value = val || ''; });
  const r0 = 3 + info.length + 1;
  const iPlantilla = head.indexOf('Plantilla');
  const argb = { Bueno: 'FF1E8E3E', Regular: 'FFE0A800', Malo: 'FFD93025' };
  filas.forEach((fila, i) => {
    const row = ws.getRow(r0 + i);
    fila.forEach((val, j) => {
      const c = row.getCell(j + 1);
      c.value = val;
      c.border = borde;
      c.alignment = { vertical: 'middle', wrapText: true, horizontal: j === 0 ? 'center' : 'left' };
      if (i === 0) { c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B57D0' } }; }
      else if (/ estado$/.test(head[j]) && argb[val]) c.font = { bold: true, color: { argb: argb[val] } };
    });
    if (i > 0) {
      const r = lista[i - 1];
      if (r.plantilla?.url) row.getCell(iPlantilla + 1).value = { text: textoPlantilla(r.plantilla), hyperlink: r.plantilla.url };
      FOTOS_REP.forEach((f, j) => { const u = r.enlaces?.[f.uso]; const c = row.getCell(iPlantilla + 2 + j); if (u) { c.value = { text: 'Ver foto', hyperlink: u }; c.font = { color: { argb: 'FF0B57D0' }, underline: true }; } else c.value = ''; });
    }
  });

  const wf = wb.addWorksheet('Fotos');
  const cols = 5;
  wf.columns = Array.from({ length: cols }, () => ({ width: 26 }));
  let fila = 1;
  for (const r of lista) {
    wf.mergeCells(fila, 1, fila, cols);
    wf.getCell(fila, 1).value = `Repetidora ${p2(r.numero)}${r.datos?.modelo ? ' – ' + r.datos.modelo : ''}${r.datos?.serie ? ' – S/N ' + r.datos.serie : ''}`;
    wf.getCell(fila, 1).font = { bold: true, size: 12 };
    const presentes = FOTOS_REP.filter((f) => fotos.get(r.fotos?.[f.uso]));
    for (const [k, f] of presentes.entries()) {
      const fr = fila + 1 + Math.floor(k / cols) * 13;
      const col = k % cols;
      wf.getCell(fr, col + 1).value = f.titulo;
      wf.getCell(fr, col + 1).font = { bold: true };
      const jpg = await resizeImage(fotos.get(r.fotos[f.uso]), 800, 0.8);
      const { width, height } = await imageSize(jpg);
      const id = wb.addImage({ base64: await blobToDataURL(jpg), extension: 'jpeg' });
      const hgt = 200;
      wf.addImage(id, { tl: { col: col + 0.05, row: fr + 0.1 }, ext: { width: Math.min(180, Math.round((hgt * width) / height)), height: Math.min(hgt, Math.round((180 * height) / width)) } });
    }
    fila += 2 + Math.ceil(presentes.length / cols) * 13;
  }
  const buf = await wb.xlsx.writeBuffer();
  return new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
