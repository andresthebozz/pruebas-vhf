// Mantenimiento de radios: one visit (revisión) with several radios; 7 required photos per radio.
import { uuid } from '../model.js';

/** The 7 photos of each radio, in order, with the data each one gives. */
export const FOTOS_RADIO = [
  { uso: 'miId', titulo: 'Mi ID', campos: ['usuario', 'idRadio'] },
  { uso: 'versiones', titulo: 'Versiones', campos: ['firmware', 'codeplug'] },
  { uso: 'actualizacion', titulo: 'Actualización SW', campos: ['fechaSW', 'horaSW'] },
  { uso: 'bateriaInfo', titulo: 'Info. batería', campos: ['primerUso', 'vidaUtil'] },
  { uso: 'frontal', titulo: 'Frontal', campos: [] },
  { uso: 'trasera', titulo: 'Trasera', campos: ['modelo', 'serie', 'activoFijo'] },
  { uso: 'bateria', titulo: 'Batería', campos: ['parteBateria', 'serieBateria'] },
];

export const ETIQUETAS = {
  usuario: 'Usuario',
  idRadio: 'ID',
  firmware: 'Versión de firmware',
  codeplug: 'Versión de codeplug',
  fechaSW: 'Fecha actualización SW',
  horaSW: 'Hora actualización SW',
  primerUso: 'Primer uso',
  vidaUtil: 'Vida útil',
  modelo: 'Modelo',
  serie: 'S/N',
  activoFijo: 'Activo fijo',
  parteBateria: 'N.º de parte batería',
  serieBateria: 'S/N batería',
};

const TIENE = ['Tiene', 'No tiene'];
const ESTADO = ['Bueno', 'Regular', 'Malo'];
/** Physical check of each radio (all required): accessories it has, and the state of each part. */
export const VERIFICACION = [
  { campo: 'tapaConector', etiqueta: 'Tapa del conector de accesorios', corta: 'Tapa conector', opciones: TIENE },
  { campo: 'clipCinturon', etiqueta: 'Clip de cinturón (en la batería)', corta: 'Clip cinturón', opciones: TIENE },
  { campo: 'pantalla', etiqueta: 'Pantalla', corta: 'Pantalla', opciones: ESTADO },
  { campo: 'teclado', etiqueta: 'Teclado', corta: 'Teclado', opciones: ESTADO },
  { campo: 'antena', etiqueta: 'Antena', corta: 'Antena', opciones: ESTADO },
  { campo: 'perillaVolumen', etiqueta: 'Perilla de volumen', corta: 'Perilla volumen', opciones: ESTADO },
  { campo: 'selectorCanales', etiqueta: 'Selector de canales', corta: 'Selector canales', opciones: ESTADO },
];

/** Answer of one check ('' if none). Radios saved before the rename say "Deteriorado": that is "Malo". */
export function valorVerif(radio, campo) {
  const x = radio?.verificacion?.[campo] || '';
  return x === 'Deteriorado' ? 'Malo' : x;
}
/** Colour and mark of each option: ✓ green, ✓ yellow, ✓ red, ✗ red. */
export const MARCA = { Tiene: ['verde', '✓'], 'No tiene': ['rojo', '✗'], Bueno: ['verde', '✓'], Regular: ['amarillo', '✓'], Malo: ['rojo', '✓'], OK: ['verde', '✓'], Cambiar: ['rojo', '✗'] };

/** Labels of the checks not answered yet. */
export function faltaVerificacion(radio) {
  return VERIFICACION.filter((v) => !radio.verificacion?.[v.campo]).map((v) => v.etiqueta);
}

export function nuevaRevision({ cliente = '', sitio = '', fecha = '', tecnico = '', observaciones = '' } = {}) {
  return { id: uuid(), cliente, sitio, fecha, tecnico, observaciones, creado: Date.now() };
}

export function nuevoRadio(revisionId, numero) {
  return { id: uuid(), revisionId, numero, datos: {}, fotos: {}, verificacion: {}, observaciones: '', confirmado: false, plantilla: null, creado: Date.now() };
}

/** Titles of the photos still missing. */
export function faltantesRadio(radio) {
  return FOTOS_RADIO.filter((f) => !radio.fotos?.[f.uso]).map((f) => f.titulo);
}

/** Labels of the empty fields whose photo was already taken. */
export function camposVacios(radio) {
  return FOTOS_RADIO.filter((f) => radio.fotos?.[f.uso])
    .flatMap((f) => f.campos).filter((c) => !String(radio.datos?.[c] ?? '').trim()).map((c) => ETIQUETAS[c]);
}

/** Puts (or replaces) a photo; the data must be confirmed again. */
export function ponerFoto(radio, uso, mediaId) {
  radio.fotos = { ...(radio.fotos || {}), [uso]: mediaId };
  radio.confirmado = false;
  return radio;
}

/** Warning when the battery's asset QR names another radio. */
export function avisoBateria(radio) {
  const { serie, serieRadioQR } = radio.datos || {};
  if (!serie || !serieRadioQR || serie.trim().toUpperCase() === serieRadioQR.trim().toUpperCase()) return null;
  return `La batería está marcada para el radio S/N ${serieRadioQR}, no para este (${serie}).`;
}

/** Ready for the report: its 7 photos and the data confirmed against them. */
export function listoParaInforme(radio) {
  return !faltantesRadio(radio).length && !faltaVerificacion(radio).length && !!radio.confirmado;
}

/** Status shown in the visit's list: {texto, color}. */
export function estadoRadio(radio, guardado) {
  const faltan = faltantesRadio(radio).length;
  if (faltan) return { texto: `Faltan ${faltan} foto${faltan > 1 ? 's' : ''}`, color: 'amarillo' };
  if (faltaVerificacion(radio).length) return { texto: 'Falta verificación', color: 'amarillo' };
  if (!radio.confirmado) return { texto: 'Sin confirmar', color: 'amarillo' };
  if (!guardado) return { texto: 'Sin guardar', color: 'amarillo' };
  if (!radio.plantilla) return { texto: 'Sin plantilla', color: 'amarillo' };
  return { texto: 'Completo', color: 'verde' };
}
