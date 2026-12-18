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

export function nuevaRevision({ cliente = '', sitio = '', fecha = '', tecnico = '', observaciones = '' } = {}) {
  return { id: uuid(), cliente, sitio, fecha, tecnico, observaciones, creado: Date.now() };
}

export function nuevoRadio(revisionId, numero) {
  return { id: uuid(), revisionId, numero, datos: {}, fotos: {}, confirmado: false, plantilla: null, creado: Date.now() };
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
  return !faltantesRadio(radio).length && !!radio.confirmado;
}

/** Status shown in the visit's list: {texto, color}. */
export function estadoRadio(radio, guardado) {
  const faltan = faltantesRadio(radio).length;
  if (faltan) return { texto: `Faltan ${faltan} foto${faltan > 1 ? 's' : ''}`, color: 'amarillo' };
  if (!radio.confirmado) return { texto: 'Sin confirmar', color: 'amarillo' };
  if (!guardado) return { texto: 'Sin guardar', color: 'amarillo' };
  if (!radio.plantilla) return { texto: 'Sin plantilla', color: 'amarillo' };
  return { texto: 'Completo', color: 'verde' };
}
