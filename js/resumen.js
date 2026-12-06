// Month summary of a técnico: only the jornadas with overtime, their value and the settlement. Pure.
import { conMinutos } from './jornadas.js';
import { TIPOS, hm, valoresHora, valorDia, liquidar } from './horas.js';

export function resumenMes(jornadas, { tecnicoId, periodo, festivos = [], salario = 0, params, dias = 30, otrosDevengos = 0, otrosDescuentos = 0 }) {
  const delMes = jornadas.filter((j) => j.tecnicoId === tecnicoId && String(j.fecha).startsWith(periodo));
  const vh = valoresHora(salario, params);
  const cerradas = delMes.filter((j) => j.estado === 'CERRADA' && j.fin).map((j) => conMinutos(j, festivos));
  const conExtras = cerradas.filter((j) => TIPOS.some((t) => j.min[t] > 0))
    .sort((a, b) => (a.fecha + a.inicio).localeCompare(b.fecha + b.inicio))
    .map((j) => ({ ...j, valor: Math.round(valorDia(j.min, vh)) }));
  const total = Object.fromEntries(TIPOS.map((t) => [t, conExtras.reduce((s, j) => s + j.min[t], 0)]));
  return {
    dias: conExtras, total, abiertas: delMes.filter((j) => j.estado === 'ABIERTA').length,
    liq: liquidar({ salario, params, minutos: total, dias, otrosDevengos, otrosDescuentos }),
  };
}

const fechaCol = (f) => f.split('-').reverse().join('/');
const limpio = (s) => String(s || '').replace(/[\t\r\n]+/g, ' ').replace(/ +/g, ' ').trim();

/** Tab-separated text, ready to paste into Excel or the company format. */
export function tsvResumen(r) {
  const filas = [['Fecha', 'Ticket', 'Entrada', 'Salida', 'Actividades', ...TIPOS, 'Valor']];
  for (const j of r.dias) filas.push([fechaCol(j.fecha), limpio(j.ticket), j.inicio, j.fin, limpio(j.actividades), ...TIPOS.map((t) => hm(j.min[t])), j.valor]);
  filas.push(['Total', '', '', '', '', ...TIPOS.map((t) => hm(r.total[t])), r.dias.reduce((s, j) => s + j.valor, 0)]);
  return filas.map((f) => f.join('\t')).join('\n');
}
