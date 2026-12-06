// Jornada laboral rules (like AppSheet HORAS_EXTRA): one open jornada per técnico,
// a jornada past midnight closes at 00:00 and a new one starts at 00:00. Pure.
import { uuid } from './model.js';
import { minutosJornada, esFestivo, TIPOS } from './horas.js';

const p2 = (n) => String(n).padStart(2, '0');
export const isoFecha = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
export const hhmm = (d) => `${p2(d.getHours())}:${p2(d.getMinutes())}`;
const corta = (fecha) => { const [y, m, d] = fecha.split('-'); return [d, m, y.slice(2)]; };

/** '11-11-26 Entrada.jpg' (n ≥ 2 adds ' (n)' for a second jornada the same day). */
export function nombreFoto(fecha, tipo, n = 1) { return `${corta(fecha).join('-')} ${tipo}${n > 1 ? ` (${n})` : ''}.jpg`; }
/** Text printed on the photo: '11/11/26 Entrada'. */
export function textoFoto(fecha, tipo) { return `${corta(fecha).join('/')} ${tipo}`; }

export function jornadaAbierta(lista, tecnicoId) {
  return lista.find((j) => j.tecnicoId === tecnicoId && j.estado === 'ABIERTA') || null;
}

export function abrirJornada(usuario, ahora, lista) {
  if (jornadaAbierta(lista, usuario.id)) throw new Error('Tiene una jornada sin cerrar. Ciérrela antes de abrir una nueva.');
  return { id: `JOR-${uuid()}`, tecnicoId: usuario.id, tecnico: usuario.nombre, fecha: isoFecha(ahora), inicio: hhmm(ahora), fin: '', ticket: '', actividades: '', estado: 'ABIERTA', creado: ahora.toISOString() };
}

/** Returns [closed jornada, new jornada from 00:00 or null]. */
export function cerrarJornada(j, ahora, { ticket = '', actividades = '' } = {}) {
  const hoy = isoFecha(ahora);
  const base = { ...j, ticket: ticket || j.ticket || '', actividades: actividades || j.actividades || '', estado: 'CERRADA' };
  if (hoy === j.fecha) {
    if (hhmm(ahora) < j.inicio) throw new Error('La salida debe ser después de la entrada.');
    return [{ ...base, fin: hhmm(ahora) }, null];
  }
  const manana = new Date(`${j.fecha}T12:00:00`);
  manana.setDate(manana.getDate() + 1);
  const cerrada = { ...base, fin: '00:00' };
  if (isoFecha(manana) !== hoy) return [{ ...cerrada, revisar: true }, null];
  return [cerrada, { ...base, id: `JOR-${uuid()}`, fecha: hoy, inicio: '00:00', fin: hhmm(ahora), creado: ahora.toISOString(), fotoEntrada: null, partida: j.id }];
}

/** Adds min {HED, HEN, HEDF, HENF} (zero while open). */
export function conMinutos(j, festivosExtra = []) {
  const m = j.estado === 'CERRADA' && j.fin ? minutosJornada(j, esFestivo(j.fecha, festivosExtra)) : {};
  return { ...j, min: Object.fromEntries(TIPOS.map((t) => [t, m[t] || 0])) };
}
