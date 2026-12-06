// Overtime and payroll math, copied from the AppSheet SHEKINAPP formulas
// (docs/appsheet/columnas.txt: HORAS_EXTRA and LIQUIDACIONES). Pure functions.

/** PARAMETROS of AppSheet (percentages as numbers, e.g. 25 = 25 %). */
export const PARAMS_DEFECTO = {
  divisor: 210, // PAR-001 horas mensuales
  pctHED: 25, // PAR-002
  pctHEN: 75, // PAR-003
  pctHEDF: 115, // PAR-004
  pctHENF: 165, // PAR-005
  auxilio: 249095, // PAR-006
  pctSalud: 4, // PAR-007
  pctPension: 4, // PAR-008
};

/** 'HH:MM' → minutes rounded to 5. As an exit time, 00:00 means 24:00 (1440). */
export function aMin(hhmm, salida = false) {
  const [h, m] = String(hhmm).split(':').map(Number);
  const r = Math.round((h * 60 + m) / 5) * 5;
  return salida && (r === 0 || r === 1440) ? 1440 : r;
}

/** minutes → 'H:MM' */
export function hm(min) {
  const m = Math.round(min || 0);
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
}

const diaSemana = (fecha) => new Date(`${fecha}T12:00:00`).getDay(); // 0 = domingo, 6 = sábado

/** Minutes of a jornada {fecha:'AAAA-MM-DD', inicio:'HH:MM', fin:'HH:MM'|''}; festivo = holiday flag. */
export function minutosJornada({ fecha, inicio, fin }, festivo) {
  const ini = aMin(inicio);
  const f = fin ? aMin(fin, true) : ini;
  const dow = diaSemana(fecha);
  const fest = festivo || dow === 0;
  const ordinarias = fest ? 0 : Math.max(0, Math.min(f, dow === 6 ? 600 : 1020) - Math.max(ini, 480));
  const diurnos = Math.max(0, Math.min(f, 1140) - Math.max(ini, 360));
  const nocturnos = Math.max(0, Math.min(f, 360) - ini) + Math.max(0, f - Math.max(ini, 1140));
  return {
    ordinarias, diurnos, nocturnos, festivo: fest,
    HED: fest ? 0 : diurnos - ordinarias,
    HEN: fest ? 0 : nocturnos,
    HEDF: fest ? diurnos : 0,
    HENF: fest ? nocturnos : 0,
  };
}

/** Hourly values: ordinary and each overtime type. */
export function valoresHora(salario, p = PARAMS_DEFECTO) {
  const ord = salario > 0 ? salario / p.divisor : 0;
  return {
    ord,
    HED: ord * (1 + p.pctHED / 100),
    HEN: ord * (1 + p.pctHEN / 100),
    HEDF: ord * (1 + p.pctHEDF / 100),
    HENF: ord * (1 + p.pctHENF / 100),
  };
}

export const TIPOS = ['HED', 'HEN', 'HEDF', 'HENF'];

/** Value of one day (Valor_Total_Jornada, not rounded). */
export function valorDia(min, vh) {
  return TIPOS.reduce((s, t) => s + (min[t] || 0) * vh[t], 0) / 60;
}

/** Monthly settlement like LIQUIDACIONES. minutos = month totals {HED, HEN, HEDF, HENF}. */
export function liquidar({ salario, params = PARAMS_DEFECTO, minutos, dias = 30, otrosDevengos = 0, otrosDescuentos = 0 }) {
  const vh = valoresHora(salario, params);
  const out = { horas: {}, minutos: {} };
  let totalExtras = 0;
  for (const t of TIPOS) {
    const m = minutos[t] || 0;
    out.minutos[t] = m;
    out.horas[t] = hm(m);
    out[`valor${t}`] = Math.round((Math.round((m * 100) / 60) / 100) * vh[t]);
    totalExtras += out[`valor${t}`];
  }
  const sueldo = Math.round((salario * dias) / 30); // multiply first: exact .5 like AppSheet
  const auxilio = Math.round((params.auxilio * dias) / 30);
  const base = sueldo + totalExtras;
  const salud = Math.round((base * params.pctSalud) / 100);
  const pension = Math.round((base * params.pctPension) / 100);
  const devengos = sueldo + auxilio + totalExtras + Number(otrosDevengos || 0);
  const deducciones = salud + pension + Number(otrosDescuentos || 0);
  const totalMin = TIPOS.reduce((s, t) => s + (minutos[t] || 0), 0);
  return Object.assign(out, {
    valorHora: vh, totalExtras, sueldo, auxilio, base, salud, pension, devengos, deducciones,
    neto: devengos - deducciones, horasTotal: hm(totalMin), dias,
    otrosDevengos: Number(otrosDevengos || 0), otrosDescuentos: Number(otrosDescuentos || 0),
  });
}

// ---- Festivos de Colombia (Ley 51 de 1983 "Emiliani" + Semana Santa) ----

function pascua(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(y, mes - 1, dia));
}
const iso = (d) => d.toISOString().slice(0, 10);
const masDias = (d, n) => new Date(d.getTime() + n * 86400000);
const lunesSiguiente = (d) => masDias(d, (8 - d.getUTCDay()) % 7);

const cache = new Map();
/** Set of 'AAAA-MM-DD' holidays for the year. */
export function festivosColombia(y) {
  if (cache.has(y)) return cache.get(y);
  const U = (m, d) => new Date(Date.UTC(y, m - 1, d));
  const p = pascua(y);
  const s = new Set([
    U(1, 1), U(5, 1), U(7, 20), U(8, 7), U(12, 8), U(12, 25),
    ...[[1, 6], [3, 19], [6, 29], [8, 15], [10, 12], [11, 1], [11, 11]].map(([m, d]) => lunesSiguiente(U(m, d))),
    masDias(p, -3), masDias(p, -2), masDias(p, 43), masDias(p, 64), masDias(p, 71),
  ].map(iso));
  cache.set(y, s);
  return s;
}

/** True when the date is a Colombian holiday or in the extra list (sheet Festivos). */
export function esFestivo(fecha, extra = []) {
  return festivosColombia(Number(fecha.slice(0, 4))).has(fecha) || extra.includes(fecha);
}
