// Reads/writes app settings (stored in IndexedDB) with defaults.
import { getSetting, setSetting } from './db.js';
import { DEFAULT_SETTINGS } from './config.js';

export async function loadSettings() {
  const out = {};
  for (const [k, def] of Object.entries(DEFAULT_SETTINGS)) out[k] = await getSetting(k, def);
  return out;
}

export async function saveSettings(values) {
  for (const k of Object.keys(DEFAULT_SETTINGS)) {
    if (k in values) await setSetting(k, values[k]);
  }
}

export async function thresholds() {
  const s = await loadSettings();
  return { amarillo: Number(s.umbralAmarillo), rojo: Number(s.umbralRojo), altura: Number(s.umbralAltura) };
}
