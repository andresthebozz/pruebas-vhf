// One repeater of a Mantenimiento de repetidoras visit: equipment photos and data, power tests in
// pairs per point (dummy load / system, with SWR traffic light and losses), what to check (live),
// state of the 3 cable sections, optional photos, observations and template.
import { h, fill, setTitle, field, toast, confirmDialog, confirmarPendientes, verImagen } from './components.js';
import { get, put } from '../db.js';
import {
  FOTOS_REP, ETIQUETAS_REP, EJEMPLOS, NUMERICOS, DATOS_TECNICOS, PUNTOS, TRAMOS, ESTADO, ACCION, AYUDA_SELECTOR,
  ponerFotoRep, MAX_OBS, MAX_NOTA, faltantesRep, faltanLecturas, faltaTramos, faltaCarga, lectura, medida, limpiarLectura,
  calcPunto, semaforoRoe, perdidaElemento, diagnostico, textoRoe,
} from '../repetidoras/modelo.js';
import { MARCA } from '../radios/modelo.js';
import { addFotoRep, addPlantillaRep, saveRepetidora, quitarFotoAnterior } from '../store.js';
import { capturePhoto, pickFromGallery, pickAnyFile } from '../camera.js';
import { datosDeFoto, avisoOriginal } from '../exif.js';
import { procesarPendientes, onFotoLista } from '../marcador.js';
import { ubicacionBreve } from '../gps.js';
import { syncSoon } from '../sync.js';
import { markPending } from './pointForm.js';

const GPS_FRESCO_MS = 30 * 60000; // same site: a fix from the last half hour is good for the stamp
const p2 = (n) => String(n).padStart(2, '0');
const COLOR_SEMAFORO = { Bueno: 'verde', Regular: 'amarillo', Malo: 'rojo' };
const num = (x, d = 1) => x.toLocaleString('es-CO', { minimumFractionDigits: d, maximumFractionDigits: d });

function miniatura(rec) {
  if (!rec) return h('div.falta-foto', {}, 'Falta la foto');
  if (!rec.blob) return h('a.muted', { href: rec.url, target: '_blank', rel: 'noopener' }, 'En Drive ✓ (ver)');
  const url = URL.createObjectURL(rec.blob);
  return h('figure', {},
    h('img', { src: url, alt: rec.name, onclick: () => verImagen(rec.blob, rec.name), onload: () => setTimeout(() => URL.revokeObjectURL(url), 1000) }),
    h('figcaption', {}, rec.marcar ? 'Poniendo marca…' : rec.uploaded ? 'En Drive ✓' : 'Por subir'));
}

/** Puts what was read from a photo into the empty fields (in yellow, with one "✓ Datos correctos" button). Returns how many were filled. */
export function aplicarLecturaRep(datos, { inputs, rep, desconfirmar, caja }) {
  const llenos = [];
  for (const [c, val] of Object.entries(datos)) {
    if (!inputs[c] || inputs[c].value.trim()) continue;
    markPending(inputs[c], val, { boton: false });
    rep.datos[c] = val;
    llenos.push(inputs[c]);
  }
  if (llenos.length) desconfirmar();
  if (llenos.length && caja) {
    caja.querySelector(':scope > button.confirmar')?.remove();
    const btn = h('button.btn.confirmar', { type: 'button', onclick: () => { llenos.forEach((i) => i.classList.remove('pendiente')); btn.remove(); } }, '✓ Datos correctos');
    caja.append(btn);
  }
  return llenos.length;
}

/** One-tap option buttons with coloured marks (same look as the radio check). */
function opciones(valores, actual, alElegir, attrs = {}) {
  const grupo = h('div.opciones', { role: 'group', ...attrs });
  const pintar = (v) => grupo.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.valor === v)));
  for (const op of valores) {
    const [color, marca] = MARCA[op];
    grupo.append(h('button.btn', { type: 'button', 'data-valor': op, 'data-color': color, onclick: () => { pintar(op); alElegir(op); } },
      h('span.marca', { 'aria-hidden': 'true' }, marca), h('span', {}, op)));
  }
  pintar(actual);
  return grupo;
}

export async function mount(el, { id, rid }) {
  const v = await get('visitasRep', id);
  const rep = await get('repetidoras', rid);
  const volver = `#/sdt/repetidoras/${id}`;
  if (!v || !rep) { location.hash = v ? volver : '#/sdt/repetidoras'; return; }
  setTitle(`Repetidora ${p2(rep.numero)}`, volver);
  rep.datos = rep.datos || {};
  rep.lecturas = rep.lecturas || {};
  rep.tramos = rep.tramos || { 1: {}, 2: {}, 3: {} };

  const confirmar = h('input', { type: 'checkbox', checked: !!rep.confirmado, 'data-confirmar': '' });
  const guardarBorrador = () => put('repetidoras', rep);
  const desconfirmar = () => { rep.confirmado = false; confirmar.checked = false; };

  // GPS only until a good fix (and again before each photo), for the SDT stamp: always on, it heats the phone.
  let ultimo = null;
  const gps = ubicacionBreve((fix) => { if (!ultimo || fix.acc <= ultimo.acc || fix.t - ultimo.t > 60000) ultimo = fix; });

  // ---- photos ----
  const cajas = {};
  const inputs = {};
  const avisos = {};
  const titulos = Object.fromEntries(FOTOS_REP.map((f) => [f.uso, f]));
  const slotFoto = (uso, etiqueta) => {
    const f = titulos[uso];
    const caja = h('div.thumbs', {});
    cajas[uso] = caja;
    const tomar = async (desdeGaleria) => {
      if (!desdeGaleria) gps.refrescar();
      const file = desdeGaleria ? (await pickFromGallery()).find((x) => x.type.startsWith('image/')) : await capturePhoto();
      if (!file) return;
      const { fecha, loc } = await datosDeFoto(file, { desdeGaleria, ultimo, frescoMs: GPS_FRESCO_MS });
      const sinDatos = desdeGaleria && avisoOriginal({ fecha, loc });
      if (sinDatos) toast(sinDatos);
      const anterior = rep.fotos[uso] && (await get('media', rep.fotos[uso]));
      const rec = await addFotoRep(rep, uso, file, { fecha, loc, lugar: `${v.cliente} - ${v.sitio}`, extra: [`Repetidora ${p2(rep.numero)} · ${f.titulo}`] });
      ponerFotoRep(rep, uso, rec.id);
      confirmar.checked = false;
      await quitarFotoAnterior(anterior);
      await guardarBorrador();
      caja.replaceChildren(miniatura(rec));
      btnTomar.textContent = '📷 Cambiar foto';
      procesarPendientes();
      if (!f.campos?.length) return;
      const aviso = avisos[uso];
      aviso.textContent = 'Leyendo los datos de la foto…';
      try {
        const { leerFotoRep } = await import('../repetidoras/leer.js');
        const datos = await leerFotoRep(uso, file);
        const n = aplicarLecturaRep(datos, { inputs, rep, desconfirmar, caja: aviso.parentElement });
        await guardarBorrador();
        aviso.textContent = n ? 'Revise los datos en amarillo y toque “✓ Datos correctos”.' : Object.keys(datos).length ? '' : 'No se pudo leer: escríbalos.';
      } catch {
        aviso.textContent = 'No se pudo leer: escríbalos.';
      }
    };
    const btnTomar = h('button.btn.primary', { type: 'button', onclick: () => tomar(false) }, rep.fotos[uso] ? '📷 Cambiar foto' : '📷 Tomar foto');
    avisos[uso] = h('div.muted', {});
    return h('div.slot-foto', { 'data-uso': uso },
      h('div.verif-titulo', {}, `${etiqueta || f.titulo}${f.obligatoria || f.grupo === 'prueba' ? '' : ' (opcional)'}`),
      caja, avisos[uso],
      h('div.row', {}, btnTomar, h('button.btn', { type: 'button', onclick: () => tomar(true) }, 'Galería')));
  };

  const campo = (c) => {
    const numerico = NUMERICOS.includes(c);
    const i = h('input', { type: 'text', value: rep.datos[c] || '', 'data-campo': c, autocomplete: 'off', spellcheck: false, inputmode: numerico ? 'decimal' : 'text', placeholder: EJEMPLOS[c] || '' });
    inputs[c] = i;
    i.addEventListener('input', () => {
      if (numerico && limpiarLectura(i.value) !== i.value) i.value = limpiarLectura(i.value);
      rep.datos[c] = i.value.trim(); desconfirmar(); guardarBorrador();
      pintarDiagnostico(); // the programmed power is compared with what the repeater delivers
    });
    return field(ETIQUETAS_REP[c], i);
  };

  const equipo = h('section.card', {}, h('h2', {}, 'Equipo'),
    ...FOTOS_REP.filter((f) => f.grupo === 'equipo').map((f) => h('div.bloque-foto', {}, slotFoto(f.uso), ...f.campos.map(campo))));
  const tecnicos = h('section.card', {}, h('h2', {}, 'Datos técnicos'), ...DATOS_TECNICOS.map(campo));

  // ---- power tests: per point, the dummy load and the system, side by side ----
  const resultados = {};
  const perdidas = {};
  const pintarResultado = (n, m) => {
    const { pd, pr } = lectura(rep, n, m);
    const { roe, pct } = calcPunto(pd, pr);
    const est = semaforoRoe(roe);
    resultados[`p${n}${m}`].replaceChildren(...(roe != null
      ? [h('span', {}, `ROE ${textoRoe(roe)} · ${num(pct)} % reflejada `), h(`span.semaforo.${COLOR_SEMAFORO[est]}`, {}, est)]
      : [h('span.muted', {}, 'Escriba directa y reflejada para calcular la ROE')]));
  };
  const pintarPerdidas = () => {
    for (const [n, nom] of [[2, 'duplexor'], [3, 'polyphaser']]) {
      const per = perdidaElemento(rep, n);
      perdidas[n].textContent = `Pérdida del ${nom}: ${per ? `${num(per.db, 2)} dB (con ${per.con === 'carga' ? 'carga fantasma' : 'el sistema'})` : '—'}`;
    }
  };
  const diag = h('div', {});
  const panelDiag = h('section.card', { 'data-diagnostico': '' }, h('h2', {}, 'Qué revisar'), diag);
  const copiarDiag = () => {
    const textos = diagnostico(rep).filter((d) => d.nivel !== 'verde').map((d) => `• ${d.texto}`);
    const nuevos = textos.filter((t) => !observaciones.value.includes(t));
    if (!nuevos.length) { toast('Ya está en las observaciones', 'verde'); return; }
    observaciones.value = [observaciones.value.trim(), ...nuevos].filter(Boolean).join('\n').slice(0, MAX_OBS);
    observaciones.dispatchEvent(new Event('input'));
    toast('Copiado a las observaciones', 'verde');
  };
  function pintarDiagnostico() {
    const d = diagnostico(rep);
    diag.replaceChildren(...(d.length
      ? [...d.map((x) => h(`div.banner.${x.nivel}`, {}, x.texto)),
        ...(d.some((x) => x.nivel !== 'verde') ? [h('button.btn', { type: 'button', onclick: copiarDiag }, '📋 Copiar a observaciones')] : [])]
      : [h('p.muted', {}, 'Escriba las lecturas: aquí aparece lo que conviene revisar antes de irse del sitio.')]));
  }
  const campoLectura = (n, m, tipo) => {
    const clave = `p${n}${m}`;
    const i = h('input', { type: 'text', inputmode: 'decimal', value: rep.lecturas[clave]?.[tipo] || '', 'data-lectura': `${clave}.${tipo}`, autocomplete: 'off', placeholder: tipo === 'pd' ? 'Ej.: 40' : 'Ej.: 0,5' });
    i.addEventListener('input', () => {
      if (limpiarLectura(i.value) !== i.value) i.value = limpiarLectura(i.value);
      rep.lecturas[clave] = { ...(rep.lecturas[clave] || {}), [tipo]: i.value.trim() };
      pintarResultado(n, m);
      pintarPerdidas();
      pintarDiagnostico();
      desconfirmar();
      guardarBorrador();
    });
    return h('div', {}, field(`${tipo === 'pd' ? 'Directa' : 'Reflejada'} (W)`, i), h('div.muted.ayuda', {}, AYUDA_SELECTOR[tipo]));
  };
  const bloqueMedida = (p, m) => {
    const clave = `p${p.n}${m}`;
    resultados[clave] = h('div.resultado', { 'data-resultado': clave });
    return h(`div.medida.${m === 'c' ? 'carga' : 'sistema'}`, { 'data-medida': clave },
      h('h4', {}, `${medida(p, m)}${m === 'c' ? ' (opcional)' : ''}`),
      h('div.row', {},
        h('div.grow', {}, slotFoto(`${clave}d`, 'Directa'), campoLectura(p.n, m, 'pd')),
        h('div.grow', {}, slotFoto(`${clave}r`, 'Reflejada'), campoLectura(p.n, m, 'pr'))),
      resultados[clave]);
  };
  const pruebas = h('section.card', {}, h('h2', {}, 'Pruebas de potencia'),
    h('p.muted', {}, 'En cada punto mida primero con la carga fantasma y luego con el sistema conectado. Directa: selector FWD en 50 W. Reflejada: selector REV en 5 W. Tome la foto del vatímetro en cada lectura.'),
    ...PUNTOS.map((p) => {
      if (p.n > 1) perdidas[p.n] = h('div.muted.perdida', { 'data-perdida': p.n });
      return h('div.punto', { 'data-punto': p.n },
        h('h3', {}, `Punto ${p.n} · ${p.nombre}`),
        bloqueMedida(p, 'c'), bloqueMedida(p, 's'),
        perdidas[p.n] || '');
    }));

  // ---- cable sections ----
  const tramosCard = h('section.card', { id: 'tramos' }, h('h2', {}, 'Estado de los tramos'),
    ...TRAMOS.map((t) => {
      const estado = rep.tramos[t.n] = rep.tramos[t.n] || {};
      const nota = h('input', { type: 'text', value: estado.nota || '', 'data-nota': t.n, maxlength: MAX_NOTA, autocomplete: 'off', placeholder: 'Ej.: jumper LMR-400 de 1 m, conector N macho' });
      nota.addEventListener('input', () => { estado.nota = nota.value; desconfirmar(); guardarBorrador(); });
      const cajaNota = h('div', { hidden: estado.accion !== 'Cambiar' }, field('¿Qué hay que cambiar? *', nota));
      return h('div.tramo', {},
        h('h3', {}, `Tramo ${t.n} · ${t.nombre}`),
        ...t.items.map((it) => h('div.verif', {}, h('div.verif-titulo', {}, it.etiqueta),
          opciones(ESTADO, estado[it.campo], (op) => { estado[it.campo] = op; desconfirmar(); guardarBorrador(); }, { 'data-tramo': `${t.n}.${it.campo}` }))),
        h('div.verif', {}, h('div.verif-titulo', {}, 'Acción'),
          opciones(ACCION, estado.accion, (op) => { estado.accion = op; cajaNota.hidden = op !== 'Cambiar'; desconfirmar(); guardarBorrador(); if (op === 'Cambiar') nota.focus(); }, { 'data-tramo': `${t.n}.accion` })),
        cajaNota);
    }));

  const opcionales = h('section.card', {}, h('h2', {}, 'Fotos opcionales'), ...FOTOS_REP.filter((f) => f.grupo === 'opcional').map((f) => slotFoto(f.uso)));

  const observaciones = h('textarea', { rows: 3, maxlength: MAX_OBS, 'data-observaciones': '', placeholder: 'Ej.: se reapretó el conector del duplexor…' }, rep.observaciones || '');
  observaciones.addEventListener('input', () => { rep.observaciones = observaciones.value; desconfirmar(); guardarBorrador(); });

  const plantillaInfo = h('div.muted', {});
  const pintarPlantilla = () => {
    const p = rep.plantilla;
    plantillaInfo.textContent = p ? `${p.nombre} · subida el ${new Date(p.subida).toLocaleString('es-CO')}` : 'Sin plantilla todavía. Puede subirla después desde el computador.';
  };
  const subirPlantilla = async (ev) => {
    const file = await pickAnyFile();
    if (!file) return;
    await addPlantillaRep(rep, file);
    await guardarBorrador();
    pintarPlantilla();
    ev.target.textContent = 'Cambiar plantilla';
    toast('Plantilla guardada; se sube a Drive', 'verde');
    syncSoon();
  };

  const guardar = async () => {
    const lect = faltanLecturas(rep);
    if (lect.length) {
      toast(`Faltan lecturas: ${lect.join(', ')}`, 'rojo');
      [...el.querySelectorAll('[data-lectura]')].find((i) => !i.value.trim())?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
      return;
    }
    const tr = faltaTramos(rep);
    if (tr.length) { toast(`Falta el estado de los tramos: ${tr.join(', ')}`, 'rojo'); tramosCard.scrollIntoView?.({ behavior: 'smooth', block: 'start' }); return; }
    if (!(await confirmarPendientes(el))) return;
    const fotos = faltantesRep(rep);
    if (fotos.length && !(await confirmDialog(`No se tomaron estas fotos:\n${fotos.join('\n')}\n\n¿Guardar sin ellas? Los datos escritos quedan guardados.`, { ok: 'Guardar sin fotos', cancel: 'Tomar fotos' }))) return;
    const sinCarga = faltaCarga(rep);
    if (sinCarga.length) {
      const puntos = PUNTOS.filter((p) => sinCarga.includes(p.n)).map((p) => p.carga).join('\n');
      const ok = await confirmDialog(`No hay pruebas con carga fantasma en:\n${puntos}\n\nSin ellas no se puede saber cuánto pierde cada elemento. ¿Guardar sin ellas?`, { ok: 'Guardar sin ellas', cancel: 'Volver a medir' });
      if (!ok) { el.querySelector(`[data-medida="p${sinCarga[0]}c"]`)?.scrollIntoView?.({ behavior: 'smooth', block: 'center' }); return; }
    }
    rep.sinCarga = sinCarga.length > 0;
    rep.recomendaciones = diagnostico(rep).filter((d) => d.nivel !== 'verde').map((d) => d.texto);
    if (!confirmar.checked) {
      const ok = await confirmDialog('¿Los datos coinciden con las fotos?\n\nRevise las lecturas del vatímetro y los datos del equipo.', { ok: 'Sí, coinciden', cancel: 'Revisar' });
      if (!ok) return;
      confirmar.checked = true;
    }
    rep.confirmado = true;
    try {
      await saveRepetidora(rep);
    } catch (e) {
      toast(e.message, 'rojo');
      return;
    }
    toast(`Repetidora ${p2(rep.numero)} guardada`, 'verde');
    syncSoon();
    location.hash = volver;
  };
  confirmar.addEventListener('change', () => { rep.confirmado = confirmar.checked; guardarBorrador(); });

  fill(el,
    h('p.muted', {}, `${v.cliente} – ${v.sitio} · ${v.fecha}. Las fotos son opcionales, pero ayudan: frontal, etiqueta y las del vatímetro con el sistema conectado.`),
    equipo, tecnicos, pruebas, panelDiag, tramosCard, opcionales,
    h('section.card', {}, h('h2', {}, 'Observaciones'), observaciones),
    h('section.card', {}, h('h2', {}, 'Plantilla'), plantillaInfo,
      h('button.btn', { type: 'button', onclick: subirPlantilla, style: { marginTop: '8px' } }, rep.plantilla ? 'Cambiar plantilla' : 'Subir plantilla')),
    h('section.card', {}, h('label.check', {}, confirmar, 'Confirmo que los datos coinciden con las fotos')),
    h('div.fab-bar', {},
      h('a.btn', { href: volver }, 'Volver'),
      h('button.btn.primary', { type: 'button', onclick: guardar }, 'Guardar repetidora')),
  );
  for (const f of FOTOS_REP) cajas[f.uso].replaceChildren(miniatura(rep.fotos[f.uso] && (await get('media', rep.fotos[f.uso]))));
  for (const p of PUNTOS) { pintarResultado(p.n, 'c'); pintarResultado(p.n, 's'); }
  pintarPerdidas();
  pintarDiagnostico();
  pintarPlantilla();

  const offListo = onFotoLista((rec) => {
    if (rec.repetidoraId !== rep.id || rep.fotos[rec.uso] !== rec.id) return;
    cajas[rec.uso]?.replaceChildren(miniatura(rec));
    syncSoon();
  });
  return () => { gps.stop(); offListo(); };
}
