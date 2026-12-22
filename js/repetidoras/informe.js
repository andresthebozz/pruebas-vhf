// Mantenimiento de repetidoras report: PDF (cover + 2 pages per repeater: data, results and
// recommendations, then the wattmeter photos of each point) and Excel (one row per repeater + photos).
import { loadJsPDF, loadExcelJS, blobToDataURL, imageSize } from '../reports/libs.js';
import { resizeImage } from '../camera.js';
import { textoPlantilla } from '../radios/informe.js';
import { MARCA } from '../radios/modelo.js';
import { FOTOS_REP, ETIQUETAS_REP, PUNTOS, TRAMOS, lectura, medida, calcPunto, semaforoRoe, perdidaElemento, textoRoe, sinMedir, avisoSinMedir } from './modelo.js';

const BLUE = [11, 87, 208];
const SUAVE = [238, 243, 252];
const COLOR = { verde: [30, 142, 62], amarillo: [224, 168, 0], rojo: [217, 48, 37] };
const COLOR_EST = { Bueno: COLOR.verde, Regular: COLOR.amarillo, Malo: COLOR.rojo };
const DATOS = ['modelo', 'serie', 'firmware', 'codeplug', 'frecTx', 'frecRx', 'potenciaProg', 'voltajeFuente'];
const COL_DATOS = { modelo: 'Modelo', serie: 'S/N', firmware: 'Firmware', codeplug: 'Codeplug', frecTx: 'Frec. TX', frecRx: 'Frec. RX', potenciaProg: 'Potencia programada', voltajeFuente: 'Voltaje fuente' };
const p2 = (n) => String(n).padStart(2, '0');
const limpiarNombre = (s) => String(s || '').replace(/[\\/:*?"<>|]/g, '-').trim().slice(0, 60);
const ordenar = (reps) => [...reps].sort((a, b) => (a.numero || 0) - (b.numero || 0));
/**
 * Text that jsPDF's Helvetica can write. One character it lacks (an arrow, an emoji) makes the whole
 * line come out spaced and past its box: "A → B" is written "A - B" and unknown characters are dropped.
 */
const sinFlecha = (s) => String(s).replace(/[ \t]*\u2192[ \t]*/g, ' - ').replace(/∞/g, 'infinita').replace(/≥/g, '>=').replace(/≤/g, '<=')
  .normalize('NFC').replace(/ ?[^\n\x20-\x7E\xA0-\xFF–—•…‘’“”€]/g, '');
/** The same for every text inside a record. */
const limpio = (o) => (typeof o === 'string' ? sinFlecha(o) : Array.isArray(o) ? o.map(limpio)
  : o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).map(([k, x]) => [k, limpio(x)])) : o);
const coma = (x, d) => x.toFixed(d).replace('.', ',');
const roeHoja = (roe) => (roe == null ? '' : roe === Infinity ? '∞' : roe.toFixed(2)); // same text as the server's sheet
const hayCarga = (rep, n) => !sinMedir(rep, n, 'c');
/** Saved recommendations, without those about measurements not made; those say only that they are missing. */
function recomendacionesDe(r) {
  const no = PUNTOS.flatMap((p) => ['c', 's'].filter((m) => sinMedir(r, p.n, m)).map((m) => `${medida(p, m)}:`));
  return [...(r.recomendaciones || []).filter((t) => !no.some((x) => t.startsWith(x))),
    ...PUNTOS.filter((p) => sinMedir(r, p.n, 's')).map(avisoSinMedir)];
}
/** For the cover: SWR of every point with the system connected, and the worst state among those measured. */
export function roeMedidas(r) {
  const roes = PUNTOS.map((p) => { const { pd, pr } = lectura(r, p.n, 's'); return calcPunto(pd, pr).roe; });
  const medidos = roes.filter((x) => x != null);
  return {
    texto: PUNTOS.map((p, k) => `${sinFlecha(p.sistema)}: ${roes[k] == null ? (sinMedir(r, p.n, 's') ? 'no se midió' : '—') : sinFlecha(textoRoe(roes[k]))}`).join('\n'),
    estado: medidos.length ? semaforoRoe(Math.max(...medidos)) : '—',
  };
}
const txtW = (x) => (x == null ? '—' : coma(x, x % 1 ? (Math.round(x * 10) === x * 10 ? 1 : 2) : 0));

/** "Mantenimiento de repetidoras – <cliente> – <sitio> – <fecha>.<ext>" */
export function nombreInformeRep(v, ext) {
  return `Mantenimiento de repetidoras – ${limpiarNombre(v.cliente)} – ${limpiarNombre(v.sitio)} – ${v.fecha}.${ext}`;
}

/** Table rows (header + one row per repeater), same columns as the server's "Repetidoras" sheet plus photo links. */
export function filasRepetidoras(reps) {
  const head = ['N.º', ...DATOS.map((c) => COL_DATOS[c])];
  for (const p of PUNTOS) head.push(`P${p.n} carga directa (W)`, `P${p.n} carga reflejada (W)`, `P${p.n} sistema directa (W)`, `P${p.n} sistema reflejada (W)`, `P${p.n} ROE`, `P${p.n} estado`);
  head.push('Pérdida duplexor (dB)', 'Pérdida polyphaser (dB)');
  for (const t of TRAMOS) head.push(...t.items.map((it) => `T${t.n} ${it.etiqueta.toLowerCase()}`), `T${t.n} acción`, `T${t.n} nota`);
  head.push('Recomendaciones', 'Observaciones', 'Plantilla', ...FOTOS_REP.map((f) => `Foto ${f.titulo}`));
  const filas = ordenar(reps).map((r) => {
    const fila = [String(r.numero), ...DATOS.map((c) => r.datos?.[c] || '')];
    for (const p of PUNTOS) {
      const c = r.lecturas?.[`p${p.n}c`] || {}, s = r.lecturas?.[`p${p.n}s`] || {};
      const { pd, pr } = lectura(r, p.n, 's');
      const { roe } = calcPunto(pd, pr);
      fila.push(String(c.pd || '').trim(), String(c.pr || '').trim(), String(s.pd || '').trim(), String(s.pr || '').trim(), roeHoja(roe), semaforoRoe(roe));
    }
    for (const n of [2, 3]) { const per = perdidaElemento(r, n); fila.push(per ? per.db.toFixed(2) : ''); }
    for (const t of TRAMOS) {
      const e = r.tramos?.[t.n] || {};
      fila.push(...t.items.map((it) => e[it.campo] || ''), e.accion || '', e.accion === 'Cambiar' ? e.nota || '' : '');
    }
    fila.push(recomendacionesDe(r).join('\n'), r.observaciones || '', textoPlantilla(r.plantilla), ...FOTOS_REP.map((f) => r.enlaces?.[f.uso] || ''));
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
export async function pdfVisitaRep({ visita, repetidoras, fotos }) {
  const v = limpio(visita);
  const JsPDF = await loadJsPDF();
  const doc = new JsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 12;
  const lista = ordenar(repetidoras).map((r) => limpio({ ...r, recomendaciones: recomendacionesDe(r) }));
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
    const { texto, estado } = roeMedidas(r);
    const cambios = TRAMOS.filter((t) => r.tramos?.[t.n]?.accion === 'Cambiar').map((t) => `Tramo ${t.n}: ${r.tramos[t.n].nota || ''}`);
    return [String(r.numero), r.datos?.modelo || '', r.datos?.serie || '', texto, estado, cambios.join('\n') || 'Ninguno'];
  });
  doc.autoTable({
    startY: y + 3,
    head: [['N.º', 'Modelo', 'S/N', 'ROE por tramo', 'Estado (el peor)', 'Cambios pendientes']],
    body: resumen,
    styles: { fontSize: 9, cellPadding: 1.6 }, headStyles: { fillColor: BLUE },
    columnStyles: { 0: { cellWidth: 10 }, 3: { cellWidth: 62 } },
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

    // Power tests: per point, the dummy load and the system; losses of duplexer and polyphaser below.
    const filasP = [];
    for (const p of PUNTOS) for (const m of ['c', 's']) {
      if (m === 'c' && !hayCarga(r, p.n)) { filasP.push([sinFlecha(p.carga), { content: 'Sin prueba con carga fantasma', colSpan: 5, styles: { textColor: [130, 130, 130], fontStyle: 'italic' } }]); continue; }
      if (sinMedir(r, p.n, m)) { filasP.push([sinFlecha(medida(p, m)), { content: 'No se midió', colSpan: 5, styles: { textColor: [130, 130, 130], fontStyle: 'italic' } }]); continue; }
      const { pd, pr } = lectura(r, p.n, m);
      const { roe, pct } = calcPunto(pd, pr);
      filasP.push([sinFlecha(medida(p, m)), txtW(pd), txtW(pr), sinFlecha(textoRoe(roe)), pct == null ? '—' : `${coma(pct, 1)} %`, semaforoRoe(roe) || '—']);
    }
    const perTxt = [[2, 'duplexor'], [3, 'polyphaser']].map(([n, nom]) => { const per = perdidaElemento(r, n); return `Pérdida del ${nom}: ${per ? `${coma(per.db, 2)} dB (con ${per.con === 'carga' ? 'carga fantasma' : 'el sistema'})` : '—'}`; }).join('    ·    ');
    filasP.push([{ content: perTxt, colSpan: 6, styles: { fontStyle: 'bold', halign: 'left', fillColor: SUAVE } }]);
    doc.autoTable({
      startY: doc.lastAutoTable.finalY + 3, theme: 'grid',
      head: [['Medida', 'Directa (W)', 'Reflejada (W)', 'ROE', '% refl.', 'Estado']], body: filasP,
      styles: { fontSize: 9, cellPadding: 1.4, halign: 'center', valign: 'middle' }, headStyles: { fillColor: BLUE },
      columnStyles: { 0: { halign: 'left', cellWidth: 66 } },
      didParseCell: (d) => {
        if (d.section === 'body' && d.column.index === 5 && COLOR_EST[d.cell.raw]) {
          d.cell.styles.fillColor = COLOR_EST[d.cell.raw];
          d.cell.styles.textColor = d.cell.raw === 'Regular' ? [32, 33, 36] : [255, 255, 255];
          d.cell.styles.fontStyle = 'bold';
        }
      },
      margin: { left: M, right: M },
    });
    if (r.recomendaciones?.length) {
      doc.autoTable({
        startY: doc.lastAutoTable.finalY + 3, theme: 'grid',
        head: [['Recomendaciones']], body: r.recomendaciones.map((t) => [`• ${t}`]),
        styles: { fontSize: 8.5, cellPadding: 1.3, textColor: [140, 30, 20] }, headStyles: { fillColor: COLOR.rojo, textColor: [255, 255, 255] },
        margin: { left: M, right: M },
      });
    }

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

    // ---- page 2: wattmeter photos, one row per point (dummy load, then system) ----
    doc.addPage();
    banda(`Repetidora ${p2(r.numero)} – Pruebas de potencia`, `${v.cliente || ''} – ${v.sitio || ''}`);
    const top = 27, gap = 3;
    const rh = (H - top - 12) / PUNTOS.length;
    const ph = rh - 13;
    const w = (x) => (x == null ? 'sin lectura' : `${txtW(x)} W`);
    for (const [k, p] of PUNTOS.entries()) {
      const y0 = top + k * rh;
      doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(...BLUE);
      doc.text(`Punto ${p.n} · ${p.nombre}`, M, y0 + 3);
      doc.setTextColor(20, 20, 20);
      const medidas = ['c', 's'].filter((m) => !sinMedir(r, p.n, m));
      if (!medidas.length) {
        doc.setFont('helvetica', 'italic'); doc.setFontSize(9); doc.setTextColor(130, 130, 130);
        doc.text('No se midió este punto.', M, y0 + 9);
        doc.setTextColor(20, 20, 20);
        continue;
      }
      const celdas = medidas.flatMap((m) => [[m, 'pd', 'd'], [m, 'pr', 'r']]);
      const cw = (W - 2 * M - gap * (celdas.length - 1)) / celdas.length;
      for (const [j, [m, tipo, suf]] of celdas.entries()) {
        const l = lectura(r, p.n, m);
        const quien = m === 'c' ? 'Carga' : (p.n === 3 ? 'Antena' : p.n === 2 ? 'Polyphaser' : 'Duplexor');
        await foto(fotos.get(r.fotos?.[`p${p.n}${m}${suf}`]), M + j * (cw + gap), y0 + 5, cw, ph, `${quien} · ${tipo === 'pd' ? 'Directa' : 'Reflejada'}: ${w(l[tipo])}`);
      }
      if (!medidas.includes('c')) { doc.setFont('helvetica', 'italic'); doc.setFontSize(8); doc.setTextColor(130, 130, 130); doc.text('Sin prueba con carga fantasma', W - M, y0 + 3, { align: 'right' }); doc.setTextColor(20, 20, 20); }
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
