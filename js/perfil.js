// Who uses this phone (personal code), their roles, PARAMETROS and extra holidays (cached for offline use).
import { getSetting, setSetting } from './db.js';
import { PARAMS_DEFECTO } from './horas.js';

const MAPA = { 'PAR-001': 'divisor', 'PAR-002': 'pctHED', 'PAR-003': 'pctHEN', 'PAR-004': 'pctHEDF', 'PAR-005': 'pctHENF', 'PAR-006': 'auxilio', 'PAR-007': 'pctSalud', 'PAR-008': 'pctPension' };

export function perfil() { return getSetting('perfil', null); }

/** Asks the server who we are (needs the personal code) and saves it. */
export async function actualizarPerfil() {
  const { api } = await import('./sync.js');
  const r = await api('whoami');
  const p = { usuario: r.usuario, usuarios: r.usuarios, parametros: r.parametros, festivos: r.festivos, t: Date.now() };
  await setSetting('perfil', p);
  return p;
}

export async function borrarPerfil() { await setSetting('perfil', null); }

const roles = (p) => p?.usuario?.roles || [];
const es = (p, rol) => roles(p).includes('ADMINISTRADOR') || roles(p).includes(rol);

/** Module permissions, same as AppSheet's Ve_Horas_Extra / Ve_Inventario / Gestiona_Inventario. */
export function puede(p, modulo) {
  if (!p?.usuario) return false;
  switch (modulo) {
    case 'jornada': case 'liquidacion': return es(p, 'TECNICO');
    case 'inventario': return es(p, 'JEFE_DE_BODEGA') || es(p, 'COORDINADOR');
    case 'inventarioEditar': return es(p, 'JEFE_DE_BODEGA');
    case 'admin': return roles(p).includes('ADMINISTRADOR');
    default: return false;
  }
}

export function paramsDe(p) {
  const out = { ...PARAMS_DEFECTO };
  for (const x of p?.parametros || []) if (x.activo !== false && MAPA[x.id] && Number.isFinite(Number(x.valor))) out[MAPA[x.id]] = Number(x.valor);
  return out;
}

export function festivosDe(p) { return (p?.festivos || []).map((f) => f.fecha).filter(Boolean); }
