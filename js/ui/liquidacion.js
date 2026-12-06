// Month summary (only days with overtime, ready to copy), the entry/exit photos of those days
// for download one by one, and the settlement with PDF. The admin picks the técnico and edits
// días / otros devengos / otros descuentos; a técnico sees only his own.
import { h, fill, setTitle, field, toast, downloadBlob } from './components.js';
import { saveRegistro, addFotoRegistro } from '../store.js';
import { syncSoon } from '../sync.js';
import { perfil, puede, paramsDe, festivosDe } from '../perfil.js';
import { traerRegistros } from '../registros.js';
import { resumenMes, tsvResumen } from '../resumen.js';
import { TIPOS, hm } from '../horas.js';
import { isoFecha } from '../jornadas.js';
import { fotosDe, miniatura, descargarFoto } from './fotos.js';

const pesos = (n) => `$ ${Math.round(n || 0).toLocaleString('es-CO')}`;
const fechaCorta = (f) => f.split('-').reverse().join('/');
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const nombreMes = (periodo) => `${MESES[Number(periodo.slice(5, 7)) - 1]} ${periodo.slice(0, 4)}`;

async function copiar(texto) {
  try { await navigator.clipboard.writeText(texto); toast('Copiado. Péguelo en Excel o en el formato ✓', 'verde'); return; } catch { /* fallback below */ }
  const ta = h('textarea', { style: { position: 'fixed', opacity: '0' } }, texto);
  document.body.append(ta);
  ta.select();
  const ok = document.execCommand('copy');
  ta.remove();
  toast(ok ? 'Copiado ✓' : 'No se pudo copiar', ok ? 'verde' : 'rojo');
}

async function pdfLiquidacion({ r, tecnico, periodo, liqReg }) {
  const { loadJsPDF, blobToDataURL, toJpeg } = await import('../reports/libs.js');
  const jsPDF = await loadJsPDF();
  const doc = new jsPDF({ unit: 'mm', format: 'letter' });
  const M = 14;
  try {
    const logo = await (await fetch('img/sdt-logo-negro.png')).blob();
    doc.addImage(await blobToDataURL(await toJpeg(logo)), 'JPEG', M, 8, 40, 17.2);
  } catch { /* sin logo */ }
  doc.setFont('helvetica', 'bold'); doc.setFontSize(15);
  doc.text('Liquidación de horas extra', 200, 16, { align: 'right' });
  doc.setFont('helvetica', 'normal'); doc.setFontSize(10);
  doc.text(`${tecnico.nombre} · ${nombreMes(periodo)} · ${liqReg?.estado || 'ABIERTA'}`, 200, 22, { align: 'right' });
  const L = r.liq;
  doc.autoTable({
    startY: 30, margin: { left: M, right: M }, theme: 'grid', styles: { fontSize: 9 }, headStyles: { fillColor: [40, 40, 40] },
    head: [['Tipo', 'Horas', 'Valor hora', 'Valor']],
    body: TIPOS.map((t) => [t, L.horas[t], pesos(L.valorHora[t]), pesos(L[`valor${t}`])]).concat([['Total extras', L.horasTotal, '', pesos(L.totalExtras)]]),
  });
  doc.autoTable({
    startY: doc.lastAutoTable.finalY + 6, margin: { left: M, right: M }, theme: 'grid', styles: { fontSize: 9 }, headStyles: { fillColor: [40, 40, 40] },
    head: [['Concepto', 'Valor']],
    body: [
      [`Sueldo (${L.dias} días)`, pesos(L.sueldo)], ['Auxilio de transporte', pesos(L.auxilio)], ['Horas extra', pesos(L.totalExtras)],
      ['Otros devengos', pesos(L.otrosDevengos)], ['Total devengos', pesos(L.devengos)],
      ['Salud', `- ${pesos(L.salud)}`], ['Pensión', `- ${pesos(L.pension)}`], ['Otros descuentos', `- ${pesos(L.otrosDescuentos)}`],
      ['Total deducciones', `- ${pesos(L.deducciones)}`], ['NETO A PAGAR', pesos(L.neto)],
    ],
  });
  doc.autoTable({
    startY: doc.lastAutoTable.finalY + 6, margin: { left: M, right: M }, theme: 'grid', styles: { fontSize: 8 }, headStyles: { fillColor: [40, 40, 40] },
    head: [['Fecha', 'Ticket', 'Entrada', 'Salida', 'Actividades', ...TIPOS, 'Valor']],
    body: r.dias.map((j) => [fechaCorta(j.fecha), j.ticket || '', j.inicio, j.fin, j.actividades || '', ...TIPOS.map((t) => hm(j.min[t])), pesos(j.valor)]),
    columnStyles: { 4: { cellWidth: 55 } },
  });
  if (liqReg?.notas) doc.text(`Notas: ${liqReg.notas}`, M, doc.lastAutoTable.finalY + 8, { maxWidth: 185 });
  doc.setFontSize(8);
  doc.text(`Generado por SHEKINAAP el ${new Date().toLocaleString('es-CO')}`, M, 272);
  return doc.output('blob');
}

export async function mount(el, params = {}) {
  setTitle('Liquidación', '#/sdt');
  const p = await perfil();
  if (!puede(p, 'liquidacion')) { location.hash = '#/sdt'; return; }
  const admin = puede(p, 'admin');
  const yo = p.usuario;
  const tecnicos = admin ? (p.usuarios || []).filter((u) => u.activo !== false && (u.roles || []).some((x) => x === 'TECNICO' || x === 'ADMINISTRADOR')) : [yo];
  if (!tecnicos.some((u) => u.id === yo.id)) tecnicos.unshift(yo);

  const mes = h('input', { type: 'month', value: params.periodo || isoFecha(new Date()).slice(0, 7) });
  const quien = h('select', {}, tecnicos.map((u) => h('option', { value: u.id }, u.nombre)));
  quien.value = params.tecnicoId || yo.id;
  const cuerpo = h('div', {}, h('p.muted', {}, 'Cargando…'));

  const cargar = async () => {
    const periodo = mes.value;
    const tecnico = tecnicos.find((u) => u.id === quien.value) || yo;
    fill(cuerpo, h('p.muted', {}, 'Cargando jornadas…'));
    const filtro = { periodo, tecnicoId: tecnico.id };
    const [jornadas, liqs] = await Promise.all([traerRegistros('Jornadas', filtro), traerRegistros('Liquidaciones', filtro)]);
    const idLiq = `LIQ-${tecnico.id}-${periodo}`;
    const liqReg = liqs.find((x) => x.id === idLiq) || null;
    const salario = Number(tecnico.salario || (tecnico.id === yo.id ? yo.salario : 0) || 0);
    const calc = (extra = {}) => resumenMes(jornadas, {
      tecnicoId: tecnico.id, periodo, festivos: festivosDe(p), salario, params: paramsDe(p),
      dias: liqReg?.dias ?? 30, otrosDevengos: liqReg?.otrosDevengos || 0, otrosDescuentos: liqReg?.otrosDescuentos || 0, ...extra,
    });
    let r = calc();

    // ---- Resumen (solo días con extras) ----
    const tabla = h('div', { style: { overflowX: 'auto' } }, h('table.tabla', {},
      h('thead', {}, h('tr', {}, ['Fecha', 'Ticket', 'Entrada', 'Salida', 'Actividades', ...TIPOS, 'Valor'].map((c) => h('th', {}, c)))),
      h('tbody', {}, r.dias.map((j) => h('tr', { onclick: () => { location.hash = `#/sdt/jornada/${j.id}`; } },
        h('td', {}, fechaCorta(j.fecha)), h('td', {}, j.ticket || ''), h('td', {}, j.inicio), h('td', {}, j.fin),
        h('td', {}, j.actividades || ''), TIPOS.map((t) => h('td', {}, hm(j.min[t]))), h('td', {}, pesos(j.valor))))),
      h('tfoot', {}, h('tr', {}, h('th', { colSpan: 5 }, 'Total'), TIPOS.map((t) => h('th', {}, hm(r.total[t]))), h('th', {}, pesos(r.dias.reduce((s, j) => s + j.valor, 0))))),
    ));

    // ---- Fotos del mes (entrada y salida de los días con extras) ----
    const fotos = [];
    for (const j of r.dias) {
      const fs = await fotosDe('Jornadas', jornadas.find((x) => x.id === j.id) || j);
      fotos.push(...fs.filter((f) => !f.marcar));
    }
    const descargarTodas = async () => {
      for (const f of fotos) { await descargarFoto(f); await new Promise((ok) => setTimeout(ok, 400)); }
    };

    // ---- Liquidación ----
    const dias = h('input', { type: 'number', min: 0, max: 31, value: liqReg?.dias ?? 30, disabled: !admin });
    const otrosDev = h('input', { type: 'number', min: 0, step: 1, value: liqReg?.otrosDevengos || 0, disabled: !admin });
    const otrosDesc = h('input', { type: 'number', min: 0, step: 1, value: liqReg?.otrosDescuentos || 0, disabled: !admin });
    const notas = h('input', { type: 'text', value: liqReg?.notas || '', disabled: !admin, autocomplete: 'off' });
    const estado = h('select', { disabled: !admin }, ['ABIERTA', 'LIQUIDADA'].map((x) => h('option', { value: x }, x)));
    estado.value = liqReg?.estado || 'ABIERTA';
    const detalle = h('div', {});
    const pintaLiq = () => {
      r = calc({ dias: Number(dias.value || 0), otrosDevengos: Number(otrosDev.value || 0), otrosDescuentos: Number(otrosDesc.value || 0) });
      const L = r.liq;
      const fila = (a, b, fuerte) => h('li', {}, h('div.grow', {}, fuerte ? h('b', {}, a) : a), fuerte ? h('b', {}, b) : h('span', {}, b));
      fill(detalle, h('ul.list', {},
        TIPOS.map((t) => fila(`${t} (${L.horas[t]})`, pesos(L[`valor${t}`]))),
        fila(`Sueldo (${L.dias} días)`, pesos(L.sueldo)), fila('Auxilio de transporte', pesos(L.auxilio)), fila('Horas extra', pesos(L.totalExtras)),
        fila('Otros devengos', pesos(L.otrosDevengos)), fila('Salud', `- ${pesos(L.salud)}`), fila('Pensión', `- ${pesos(L.pension)}`),
        fila('Otros descuentos', `- ${pesos(L.otrosDescuentos)}`), fila('Neto a pagar', pesos(L.neto), true)));
    };
    [dias, otrosDev, otrosDesc].forEach((i) => { i.oninput = pintaLiq; });
    pintaLiq();

    const registroLiq = () => ({
      id: idLiq, tecnicoId: tecnico.id, tecnico: tecnico.nombre, periodo, estado: estado.value, dias: Number(dias.value || 0),
      otrosDevengos: Number(otrosDev.value || 0), otrosDescuentos: Number(otrosDesc.value || 0), notas: notas.value.trim(), neto: r.liq.neto,
    });
    const guardarLiq = async () => {
      await saveRegistro('Liquidaciones', registroLiq());
      syncSoon();
      toast('Liquidación guardada ✓', 'verde');
    };
    const hacerPdf = async (ev) => {
      const b = ev.currentTarget;
      b.disabled = true;
      try {
        const reg = registroLiq();
        const blob = await pdfLiquidacion({ r, tecnico, periodo, liqReg: reg });
        const nombre = `Liquidación ${tecnico.nombre} ${periodo}.pdf`.replace(/[\\/:*?"<>|]/g, '-');
        await downloadBlob(blob, nombre);
        if (admin) { // the record must exist on the server before its PDF goes to Drive
          await saveRegistro('Liquidaciones', reg);
          await addFotoRegistro({ tabla: 'Liquidaciones', id: reg.id }, blob, nombre);
          syncSoon();
          toast('PDF listo. También se guarda en Drive ✓', 'verde');
        }
      } catch (e) { console.error(e); toast(`No se pudo hacer el PDF: ${e.message}`, 'rojo'); } finally { b.disabled = false; }
    };

    fill(cuerpo,
      r.abiertas ? h('div.banner.amarillo', {}, `Hay ${r.abiertas} jornada(s) abierta(s) en el mes: no cuentan hasta cerrarlas.`) : null,
      !salario ? h('div.banner.amarillo', {}, 'Este usuario no tiene salario en la hoja Usuarios: los valores salen en $ 0.') : null,
      h('section.card', {},
        h('h2', {}, `Días con horas extra · ${r.dias.length}`),
        r.dias.length ? tabla : h('p.muted', {}, 'No hay horas extra en este mes.'),
        h('div.row', {}, h('button.btn.primary', { type: 'button', onclick: () => copiar(tsvResumen(r)), disabled: !r.dias.length }, '📋 Copiar resumen'))),
      h('section.card', {},
        h('h2', {}, `Fotos de esos días · ${fotos.length}`),
        h('p.muted', {}, 'Toque una foto para verla o descargarla. Se llaman como "11-12-26 Entrada.jpg".'),
        fotos.length ? h('div.thumbs', {}, fotos.map((f) => miniatura(f, f.name.replace(/\.jpg$/, '')))) : h('p.muted', {}, 'Sin fotos.'),
        fotos.length ? h('button.btn', { type: 'button', onclick: descargarTodas }, '⬇️ Descargar todas, una por una') : null),
      h('section.card', {},
        h('h2', {}, `Liquidación · ${nombreMes(periodo)}`),
        h('div.row', {}, field('Días trabajados', dias), field('Estado', estado)),
        h('div.row', {}, field('Otros devengos', otrosDev), field('Otros descuentos', otrosDesc)),
        field('Notas', notas),
        detalle,
        h('div.row', {},
          admin ? h('button.btn.primary', { type: 'button', onclick: guardarLiq }, 'Guardar liquidación') : null,
          h('button.btn', { type: 'button', onclick: hacerPdf }, '📄 PDF'))),
    );
  };
  mes.onchange = cargar;
  quien.onchange = cargar;
  fill(el,
    h('section.card', {}, h('div.row', {}, field('Mes', mes), admin ? field('Técnico', quien) : h('div', {}, h('b', {}, yo.nombre)))),
    cuerpo);
  cargar();
}
