// Mantenimiento de repetidoras: one visit with one or more repeaters. Per repeater: equipment
// data, forward/reflected power at 4 points (SWR traffic light, loss between points), the state
// of the 3 cable sections, observations and template.
import { uuid } from '../model.js';

/** The 15 photos, in order. 8 are required: frontal, etiqueta and points 1–3 (forward and reflected). */
export const FOTOS_REP = [
  { uso: 'frontal', titulo: 'Frontal', obligatoria: true, grupo: 'equipo', campos: [] },
  { uso: 'etiqueta', titulo: 'Etiqueta', obligatoria: true, grupo: 'equipo', campos: ['modelo', 'serie'] },
  { uso: 'versiones', titulo: 'Versiones', obligatoria: false, grupo: 'equipo', campos: ['firmware', 'codeplug'] },
  { uso: 'fuente', titulo: 'Fuente', obligatoria: false, grupo: 'equipo', campos: ['voltajeFuente'] },
  ...[0, 1, 2, 3].flatMap((n) => [
    { uso: `p${n}d`, titulo: `Punto ${n} directa`, obligatoria: n > 0, grupo: 'prueba', punto: n, tipo: 'd', campos: [] },
    { uso: `p${n}r`, titulo: `Punto ${n} reflejada`, obligatoria: n > 0, grupo: 'prueba', punto: n, tipo: 'r', campos: [] },
  ]),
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
  elementoVatimetro: 'Elemento del vatímetro (W)',
  voltajeFuente: 'Voltaje fuente (V)',
};
/** Data typed by hand (not tied to a photo). */
export const DATOS_TECNICOS = ['frecTx', 'frecRx', 'potenciaProg', 'elementoVatimetro'];

export const PUNTOS = [
  { n: 0, nombre: 'Repetidora → Carga fantasma', obligatorio: false },
  { n: 1, nombre: 'Repetidora → Duplexor', obligatorio: true },
  { n: 2, nombre: 'Duplexor → Polyphaser', obligatorio: true },
  { n: 3, nombre: 'Polyphaser → Antena', obligatorio: true },
];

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

/** Loss in dB between two consecutive points (forward power before and after). */
export function perdidaDb(pdPrev, pdCur) {
  if (!(pdPrev > 0) || !(pdCur > 0)) return null;
  return 10 * Math.log10(pdPrev / pdCur);
}

/** Readings of one point as numbers. */
export function lecturaPunto(rep, n) {
  const l = rep.lecturas?.[`p${n}`] || {};
  return { pd: parseW(l.pd), pr: parseW(l.pr) };
}

export function nuevaVisitaRep({ cliente = '', sitio = '', fecha = '', tecnico = '', observaciones = '' } = {}) {
  return { id: uuid(), cliente, sitio, fecha, tecnico, observaciones, creado: Date.now() };
}

export function nuevaRepetidora(visitaRepId, numero) {
  return {
    id: uuid(), visitaRepId, numero, datos: {}, fotos: {},
    lecturas: { p0: {}, p1: {}, p2: {}, p3: {} }, tramos: { 1: {}, 2: {}, 3: {} },
    observaciones: '', confirmado: false, plantilla: null, creado: Date.now(),
  };
}

/** Puts (or replaces) a photo; the data must be confirmed again. */
export function ponerFotoRep(rep, uso, mediaId) {
  rep.fotos = { ...(rep.fotos || {}), [uso]: mediaId };
  rep.confirmado = false;
  return rep;
}

/** Titles of the required photos still missing. */
export function faltantesRep(rep) {
  return FOTOS_REP.filter((f) => f.obligatoria && !rep.fotos?.[f.uso]).map((f) => f.titulo);
}

/** Readings still missing in points 1–3 (point 0 is optional). */
export function faltanLecturas(rep) {
  const out = [];
  for (const p of PUNTOS.filter((x) => x.obligatorio)) {
    const { pd, pr } = lecturaPunto(rep, p.n);
    if (pd == null) out.push(`Punto ${p.n} directa`);
    if (pr == null) out.push(`Punto ${p.n} reflejada`);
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

/** Ready for the report: required photos, readings, sections and data confirmed. */
export function listoRep(rep) {
  return !faltantesRep(rep).length && !faltanLecturas(rep).length && !faltaTramos(rep).length && !!rep.confirmado;
}

/** Status shown in the visit's list: {texto, color}. */
export function estadoRep(rep, guardado) {
  const faltan = faltantesRep(rep).length;
  if (faltan) return { texto: `Faltan ${faltan} foto${faltan > 1 ? 's' : ''}`, color: 'amarillo' };
  if (faltanLecturas(rep).length) return { texto: 'Faltan lecturas', color: 'amarillo' };
  if (faltaTramos(rep).length) return { texto: 'Falta estado de tramos', color: 'amarillo' };
  if (!rep.confirmado) return { texto: 'Sin confirmar', color: 'amarillo' };
  if (!guardado) return { texto: 'Sin guardar', color: 'amarillo' };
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
