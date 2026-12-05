// Importar GPX del Garmin: fills Garmin coordinates of the test's points.
import { h, toast, confirmDialog } from './components.js';
import { byTest } from '../db.js';
import { parseGPX, matchWaypoints } from '../gpx.js';
import { formatDMS } from '../coords.js';
import { savePoint } from '../store.js';

function pickGpx() {
  return new Promise((resolve) => {
    const input = h('input', { type: 'file', accept: '.gpx,application/gpx+xml,application/xml,text/xml', style: { display: 'none' } });
    input.addEventListener('change', () => { resolve(input.files[0] || null); input.remove(); }, { once: true });
    document.body.append(input);
    input.click();
  });
}

export async function applyGpx(testId, xmlText) {
  const { waypoints } = parseGPX(xmlText);
  const points = await byTest('points', testId);
  const matches = matchWaypoints(points, waypoints, 10);
  return { matches, points, total: waypoints.length };
}

export async function importGpx(testId, onDone) {
  const file = await pickGpx();
  if (!file) return;
  try {
    const { matches, points, total } = await applyGpx(testId, await file.text());
    if (!matches.length) return toast(`No se encontró relación entre los ${total} puntos del GPX y los de la prueba.`, 'rojo');
    const byId = Object.fromEntries(points.map((p) => [p.id, p]));
    const lines = matches.map(({ pointId, waypoint: w }) =>
      `Punto ${byId[pointId].numero} ← ${w.name}: ${formatDMS(w.lat, 'lat')} ${formatDMS(w.lon, 'lon')}${w.ele !== null ? `, ${Math.round(w.ele)} m` : ''}${byId[pointId].garmin ? ' (reemplaza)' : ''}`);
    if (!(await confirmDialog(`Se llenarán ${matches.length} puntos con datos del Garmin:\n\n${lines.join('\n')}`, { ok: 'Aplicar' }))) return;
    for (const { pointId, waypoint: w } of matches) {
      const p = byId[pointId];
      p.garmin = { lat: w.lat, lon: w.lon, alt: w.ele };
      p.hemi = { lat: w.lat < 0 ? 'S' : 'N', lon: w.lon < 0 ? 'W' : 'E' };
      await savePoint(p);
    }
    toast(`${matches.length} puntos actualizados con el Garmin`, 'verde');
    onDone?.();
  } catch (e) {
    toast(e.message, 'rojo');
  }
}
