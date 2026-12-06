// Brings SHEKINAAP records from the server and keeps a copy on the phone (works offline).
// A record still waiting to upload is never replaced by the server's older copy.
import { get, put } from './db.js';
import { getRegistros } from './store.js';

/** Server records of the table merged with the phone's. Returns the phone's list after merging. */
export async function traerRegistros(tabla, filtro = {}, { api } = {}) {
  try {
    const call = api || (await import('./sync.js')).api;
    const { registros = [] } = await call('listRegistros', { tabla, filtro });
    for (const o of registros) {
      const key = `${tabla}:${o.id}`;
      if (await get('queue', `reg:${key}`)) continue;
      await put('registros', { ...o, tabla, key });
    }
  } catch (e) {
    console.warn('listRegistros', tabla, e.message);
  }
  return getRegistros(tabla);
}
