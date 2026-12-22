// Mantenimiento de repetidoras: one visit with one or more repeaters. Per repeater: equipment
// data; at 3 points (after the repeater, the duplexer and the polyphaser) forward/reflected power
// with the dummy load and with the system connected; the state of the 3 cable sections; what to
// check (live diagnosis); observations and template.
import { uuid } from '../model.js';

/** The 3 test points, each measured with the dummy load (optional) and with the system connected. */
export const PUNTOS = [
  { n: 1, nombre: 'Repetidora', carga: 'Repetidora → Carga fantasma', sistema: 'Repetidora → Duplexor' },
  { n: 2, nombre: 'Duplexor', carga: 'Duplexor → Carga fantasma', sistema: 'Duplexor → Polyphaser' },
  { n: 3, nombre: 'Polyphaser', carga: 'Polyphaser → Carga fantasma', sistema: 'Polyphaser → Antena' },
];
/** Measurement name: m = 'c' (dummy load) or 's' (system). */
export const medida = (p, m) => (m === 'c' ? p.carga : p.sistema);
/** Where the wattmeter selectors go for each reading. */
export const AYUDA_SELECTOR = { pd: 'FWD · escala 50 W', pr: 'REV · escala 5 W' };

/** The 19 photos, in order. 8 are required: frontal, etiqueta and the 6 with the system connected. */
export const FOTOS_REP = [
  { uso: 'frontal', titulo: 'Frontal', obligatoria: true, grupo: 'equipo', campos: [] },
  { uso: 'etiqueta', titulo: 'Etiqueta', obligatoria: true, grupo: 'equipo', campos: ['modelo', 'serie'] },
  { uso: 'versiones', titulo: 'Versiones (pantalla del CPS)', obligatoria: false, grupo: 'equipo', campos: ['firmware', 'codeplug'] },
  { uso: 'fuente', titulo: 'Fuente con multímetro', obligatoria: false, grupo: 'equipo', campos: ['voltajeFuente'] },
  ...PUNTOS.flatMap((p) => ['c', 's'].flatMap((m) => [
    { uso: `p${p.n}${m}d`, titulo: `${medida(p, m)} · directa`, obligatoria: m === 's', grupo: 'prueba', punto: p.n, medida: m, tipo: 'pd', campos: [] },
    { uso: `p${p.n}${m}r`, titulo: `${medida(p, m)} · reflejada`, obligatoria: m === 's', grupo: 'prueba', punto: p.n, medida: m, tipo: 'pr', campos: [] },
  ])),
  { uso: 'duplexor', titulo: 'Duplexor', obligatoria: false, grupo: 'opcional', campos: [] },
  { uso: 'polyphaser', titulo: 'Polyphaser', obligatoria: false, grupo: 'opcional', campos: [] },
  { uso: 'antena', titulo: 'Antena', obligatoria: false, grupo: 'opcional', campos: [] },
];

export const ETIQUETAS_REP = {
  modelo: 'Modelo',
  serie: 'S/N',
  firmware: 'Versión de firmware',
  codeplug: 'Versión de codeplug',
  frecTx: 'Frecuencia TX (MHz)',
  frecRx: 'Frecuencia RX (MHz)',
  potenciaProg: 'Potencia programada (W)',
  voltajeFuente: 'Voltaje de la fuente (V)',
};
/** Example shown in each empty field. */
export const EJEMPLOS = {
  modelo: 'Ej.: SLR 5100', serie: 'Ej.: 478IBL0219', firmware: 'Ej.: R02.21.01', codeplug: 'Ej.: 25.21.06',
  frecTx: 'Ej.: 150,1250', frecRx: 'Ej.: 155,3250', potenciaProg: 'Ej.: 40', voltajeFuente: 'Ej.: 13,8',
};
/** Data typed by hand (not tied to a photo). */
export const DATOS_TECNICOS = ['frecTx', 'frecRx', 'potenciaProg'];
/** Fields that only take a number. */
export const NUMERICOS = ['frecTx', 'frecRx', 'potenciaProg', 'voltajeFuente'];

const CABLE = { campo: 'cable', etiqueta: 'Cable' };
const CONECTORES = { campo: 'conectores', etiqueta: 'Conectores' };
export const TRAMOS = [
  { n: 1, nombre: 'Repetidora → Duplexor', items: [CABLE, CONECTORES] },
  { n: 2, nombre: 'Duplexor → Polyphaser', items: [CABLE, CONECTORES] },
  { n: 3, nombre: 'Polyphaser → Antena', items: [CABLE, CONECTORES, { campo: 'impermeabilizado', etiqueta: 'Impermeabilizado' }] },
];
export const ESTADO = ['Bueno', 'Regular', 'Malo'];
export const ACCION = ['OK', 'Cambiar'];

/** SWR limits of the traffic light [CONFIRMAR CON HOCOL/INGENIERÍA]: ≤ bueno green, ≤ regular yellow, above red. */
export const LIMITES_ROE = { bueno: 1.3, regular: 1.5 };
/**
 * Limits of the live diagnosis [CONFIRMAR CON HOCOL/INGENIERÍA]: SWR with the dummy load, share of the
 * programmed power the repeater must deliver, insertion loss of duplexer and polyphaser (dB), and how
 * much the forward power may drop when the system is connected instead of the dummy load.
 */
export const LIMITES = { roeCarga: 1.2, potenciaMin: 0.8, perdidaDuplexor: 1.5, perdidaPolyphaser: 0.3, caidaConectar: 0.1 };

/** What a reading field keeps from what was typed: digits and one decimal comma or point. */
export function limpiarLectura(s) {
  let sep = false;
  return [...String(s ?? '')].filter((ch) => {
    if (/\d/.test(ch)) return true;
    if ((ch === ',' || ch === '.') && !sep) { sep = true; return true; }
    return false;
  }).join('');
}

/** Watts typed by the technician ("25,5", " 40 ") → number; empty or not a number → null. */
export function parseW(s) {
  const t = String(s ?? '').trim().replace(',', '.');
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** SWR and % reflected from forward/reflected power. Reflected ≥ forward → SWR Infinity. */
export function calcPunto(pd, pr) {
  if (!(pd > 0) || pr == null || !(pr >= 0)) return { roe: null, pct: null };
  const pct = (pr / pd) * 100;
  if (pr >= pd) return { roe: Infinity, pct };
  const g = Math.sqrt(pr / pd);
  return { roe: (1 + g) / (1 - g), pct };
}

export function semaforoRoe(roe) {
  if (roe == null || Number.isNaN(roe)) return '';
  if (roe <= LIMITES_ROE.bueno) return 'Bueno';
  if (roe <= LIMITES_ROE.regular) return 'Regular';
  return 'Malo';
}

/** Loss in dB between two forward powers (before and after an element). */
export function perdidaDb(pdPrev, pdCur) {
  if (!(pdPrev > 0) || !(pdCur > 0)) return null;
  return 10 * Math.log10(pdPrev / pdCur);
}

/** Readings of one measurement (m = 'c' dummy load, 's' system) as numbers. */
export function lectura(rep, n, m) {
  const l = rep.lecturas?.[`p${n}${m}`] || {};
  return { pd: parseW(l.pd), pr: parseW(l.pr) };
}

/**
 * The measurement was not made: no readings, or 0 W / 0 W typed to be able to save, with no photo.
 * With its photo, 0 W is a real reading.
 */
export function sinMedir(rep, n, m) {
  const { pd, pr } = lectura(rep, n, m);
  return !pd && !pr && !rep.fotos?.[`p${n}${m}d`] && !rep.fotos?.[`p${n}${m}r`];
}
/** What the diagnosis and the report say of a point without its system measurement. */
export const avisoSinMedir = (p) => `${p.sistema}: sin medir. Falta esta prueba para saber el estado de ese tramo.`;

/**
 * Insertion loss of the element before point n (2: duplexer, 3: polyphaser): from the dummy-load
 * readings when both exist, else from the system readings. {db, con: 'carga'|'sistema'} or null.
 */
export function perdidaElemento(rep, n) {
  if (n < 2) return null;
  for (const m of ['c', 's']) {
    const db = perdidaDb(lectura(rep, n - 1, m).pd, lectura(rep, n, m).pd);
    if (db != null) return { db, con: m === 'c' ? 'carga' : 'sistema' };
  }
  return null;
}

/** Points without any dummy-load reading. */
export function faltaCarga(rep) {
  return PUNTOS.filter((p) => { const { pd, pr } = lectura(rep, p.n, 'c'); return pd == null && pr == null; }).map((p) => p.n);
}

const w = (x) => `${String(Math.round(x * 100) / 100).replace('.', ',')} W`;
const db2 = (x) => `${x.toFixed(2).replace('.', ',')} dB`;

/**
 * What to check, from the readings typed so far: [{nivel: 'rojo'|'amarillo'|'verde', texto}].
 * Empty while there are no readings; one green line when the 3 system readings are complete and all is fine.
 */
export function diagnostico(rep) {
  const out = [];
  const add = (nivel, texto) => out.push({ nivel, texto });
  // Wattmeter selector: forward on the 50 W scale, reflected on the 5 W scale.
  for (const p of PUNTOS) for (const m of ['c', 's']) {
    const { pd, pr } = lectura(rep, p.n, m);
    const nom = medida(p, m);
    if (sinMedir(rep, p.n, m)) { if (m === 's' && pd === 0) add('amarillo', avisoSinMedir(p)); continue; }
    if (pd != null && pd > 50) add('amarillo', `${nom}: directa de ${w(pd)}. Pase el selector a la escala de 150 W para leerla bien.`);
    else if (pd != null && pd < 5) add('amarillo', `${nom}: directa de ${w(pd)}, muy baja. Verifique el selector en FWD y la escala de 50 W, y que la repetidora esté transmitiendo.`);
    if (pr != null && pr > 5) add('amarillo', `${nom}: reflejada de ${w(pr)}. Pase a la escala de 15 W (o 50 W) para leerla y revise conexiones.`);
    else if (m === 's' && pr === 0) add('amarillo', `${nom}: reflejada en 0. Confirme el selector en REV y la escala de 5 W.`);
  }
  // With the dummy load the reflected power should be almost zero.
  for (const p of PUNTOS) {
    const { pd, pr } = lectura(rep, p.n, 'c');
    const { roe } = calcPunto(pd, pr);
    if (roe != null && roe > LIMITES.roeCarga) add('amarillo', `Con carga fantasma la reflejada debería ser casi 0 (${p.carga}: ${w(pr)}). Revise la carga fantasma y el latiguillo del vatímetro.`);
  }
  // Power the repeater delivers against the programmed power.
  const prog = parseW(rep.datos?.potenciaProg);
  const salida = lectura(rep, 1, 'c').pd ?? lectura(rep, 1, 's').pd;
  if (prog > 0 && salida != null && salida < prog * LIMITES.potenciaMin) add('rojo', `La repetidora entrega ${w(salida)} de ${w(prog)} programados. Revise la potencia programada y el voltaje de la fuente.`);
  // Insertion loss of duplexer and polyphaser.
  for (const [n, nom, lim] of [[2, 'duplexor', LIMITES.perdidaDuplexor], [3, 'polyphaser', LIMITES.perdidaPolyphaser]]) {
    const per = perdidaElemento(rep, n);
    if (per && per.db > lim) add('amarillo', `Pérdida del ${nom}: ${db2(per.db)} (más de ${String(lim).replace('.', ',')} dB). Revise el ${nom} y sus latiguillos.`);
    else if (per && per.db < -0.3) add('amarillo', `La potencia sube después del ${nom} (${db2(per.db)}). Repita la medición y revise la escala del vatímetro.`);
  }
  // Same point: forward power drops when the system is connected instead of the dummy load.
  for (const p of PUNTOS) {
    const c = lectura(rep, p.n, 'c').pd, s = lectura(rep, p.n, 's').pd;
    if (c > 0 && s != null && !sinMedir(rep, p.n, 's') && s < c * (1 - LIMITES.caidaConectar)) add('rojo', `${p.nombre}: la directa baja de ${w(c)} (carga) a ${w(s)} (sistema). Verifique que el conector esté bien apretado; cambie el latiguillo y repita.`);
  }
  // Where the high SWR starts: each system reading includes everything after it.
  const malo = PUNTOS.map((p) => { const { pd, pr } = lectura(rep, p.n, 's'); const { roe } = calcPunto(pd, pr); return roe == null ? null : semaforoRoe(roe) !== 'Bueno'; });
  if (malo[2] === true) add('rojo', 'ROE alta hacia la antena: revise el cable de bajada, los conectores en la torre, la impermeabilización y la antena.');
  else if (malo[1] === true && malo[2] === false) add('rojo', 'La ROE sube entre el duplexor y el polyphaser: revise el polyphaser y su latiguillo.');
  else if (malo[0] === true && malo[1] === false) add('rojo', 'La ROE sube entre la repetidora y el polyphaser: revise el duplexor y el latiguillo repetidora-duplexor.');
  const completo = PUNTOS.every((p) => { const { pd, pr } = lectura(rep, p.n, 's'); return pd != null && pr != null; });
  if (!out.length && completo) add('verde', 'Todas las lecturas están dentro de lo esperado.');
  return out;
}

export function nuevaVisitaRep({ cliente = '', sitio = '', fecha = '', tecnico = '', observaciones = '' } = {}) {
  return { id: uuid(), cliente, sitio, fecha, tecnico, observaciones, creado: Date.now() };
}

export function nuevaRepetidora(visitaRepId, numero) {
  return {
    id: uuid(), visitaRepId, numero, datos: {}, fotos: {},
    lecturas: { p1c: {}, p1s: {}, p2c: {}, p2s: {}, p3c: {}, p3s: {} }, tramos: { 1: {}, 2: {}, 3: {} },
    observaciones: '', confirmado: false, plantilla: null, creado: Date.now(),
  };
}

/** Puts (or replaces) a photo; the data must be confirmed again. */
export function ponerFotoRep(rep, uso, mediaId) {
  rep.fotos = { ...(rep.fotos || {}), [uso]: mediaId };
  rep.confirmado = false;
  return rep;
}

/** Titles of the expected photos still missing (optional: saving asks first). */
export function faltantesRep(rep) {
  return FOTOS_REP.filter((f) => f.obligatoria && !rep.fotos?.[f.uso]).map((f) => f.titulo);
}

/** Readings still missing: the 3 with the system connected, and a dummy-load reading started but not complete. */
export function faltanLecturas(rep) {
  const out = [];
  for (const p of PUNTOS) {
    const s = lectura(rep, p.n, 's');
    if (s.pd == null) out.push(`${p.sistema}: directa`);
    if (s.pr == null) out.push(`${p.sistema}: reflejada`);
    const c = lectura(rep, p.n, 'c');
    if (c.pd != null && c.pr == null) out.push(`${p.carga}: reflejada`);
    if (c.pr != null && c.pd == null) out.push(`${p.carga}: directa`);
  }
  return out;
}

/** Section checks not answered yet, and the note when a section must be changed. */
export function faltaTramos(rep) {
  const out = [];
  for (const t of TRAMOS) {
    const v = rep.tramos?.[t.n] || {};
    for (const it of t.items) if (!v[it.campo]) out.push(`Tramo ${t.n}: ${it.etiqueta}`);
    if (!v.accion) out.push(`Tramo ${t.n}: Acción`);
    else if (v.accion === 'Cambiar' && !String(v.nota || '').trim()) out.push(`Tramo ${t.n}: nota de qué cambiar`);
  }
  return out;
}

/** Ready for the report: readings, sections and data confirmed (photos are optional). */
export function listoRep(rep) {
  return !faltanLecturas(rep).length && !faltaTramos(rep).length && !!rep.confirmado;
}

/** Status shown in the visit's list: {texto, color}. */
export function estadoRep(rep, guardado) {
  const faltan = faltantesRep(rep).length;
  if (faltanLecturas(rep).length) return { texto: 'Faltan lecturas', color: 'amarillo' };
  if (faltaTramos(rep).length) return { texto: 'Falta estado de tramos', color: 'amarillo' };
  if (!rep.confirmado) return { texto: 'Sin confirmar', color: 'amarillo' };
  if (!guardado) return { texto: 'Sin guardar', color: 'amarillo' };
  if (faltan) return { texto: `Guardada sin ${faltan} foto${faltan > 1 ? 's' : ''}`, color: 'amarillo' };
  if (!rep.plantilla) return { texto: 'Sin plantilla', color: 'amarillo' };
  return { texto: 'Completo', color: 'verde' };
}

/** "1,50:1", "∞", or "—". */
export function textoRoe(roe) {
  if (roe == null) return '—';
  if (roe === Infinity) return '∞';
  return `${roe.toFixed(2).replace('.', ',')}:1`;
}

/** Text limits, so that each repeater's report keeps to 2 pages with the observations complete. */
export const MAX_OBS = 800;
export const MAX_NOTA = 150;
