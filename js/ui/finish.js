// Finalizar prueba: observaciones generales, cierre, KML a Drive y sincronización.
import { h, fill, field, toast, setTitle, confirmDialog } from './components.js';
import { get, put, byTest } from '../db.js';
import { saveTest, enqueue } from '../store.js';
import { syncAll } from '../sync.js';
import { keepAwake } from '../gps.js';
import { recorder } from '../tracker.js';
import { buildKML } from '../reports/kml.js';
import { reportFileName } from '../reports/libs.js';
import { DEFAULT_OBSERVACIONES } from '../model.js';
import { trimTrack, trimBounds, routeKm } from '../coords.js';

/** Stores (or replaces) the test's KML as a media file queued for Drive. */
export async function queueKML(test) {
  const points = await byTest('points', test.id);
  const track = (await byTest('track', test.id)).sort((a, b) => a.t - b.t);
  const media = await byTest('media', test.id);
  const links = Object.fromEntries(media.filter((m) => m.url).map((m) => [m.id, m.url]));
  const blob = new Blob([buildKML(test, points, trimTrack(track, test, points), links)], { type: 'application/vnd.google-earth.kml+xml' });
  const id = `kml-${test.id}`;
  const prev = await get('media', id);
  if (prev?.uploaded) return; // keep the first KML in Drive; reports screen regenerates fresh ones
  await put('media', { id, testId: test.id, pointId: null, kind: 'kml', name: reportFileName(test, 'kml'), mime: blob.type, blob, uploaded: false, creado: Date.now() });
  await enqueue('media', id);
}

const enCurso = new Set();

/**
 * Sube la prueba en segundo plano: primero datos, fotos y videos; después el KML con
 * los enlaces de Drive. Si se interrumpe, `kmlPendiente` hace que se retome al abrir la app.
 */
export async function subirPrueba(testId, { avisar = true } = {}) {
  if (enCurso.has(testId)) return;
  enCurso.add(testId);
  const stop = keepAwake();
  try {
    let r = await syncAll();
    const test = await get('tests', testId);
    if (!test) return;
    if (!r.error && !r.errores && test.kmlPendiente) {
      await queueKML(test);
      r = await syncAll();
      if (!r.error && !r.errores) await put('tests', { ...test, kmlPendiente: false });
    }
    if (!avisar) return;
    if (r.error) toast(`${r.error}. Los datos quedan guardados en el celular.`, 'rojo');
    else if (r.pendientes) toast(`Quedan ${r.pendientes} elementos por subir; se subirán cuando haya señal.`);
    else toast(`Prueba ${test.lugar} subida a Drive ✓`, 'verde');
  } finally {
    stop();
    enCurso.delete(testId);
  }
}

export async function mount(el, { id }) {
  const test = await get('tests', id);
  if (!test) { location.hash = '#/vhf'; return; }
  setTitle('Finalizar prueba', `#/vhf/prueba/${id}`);
  const points = await byTest('points', id);
  const obs = h('textarea', { rows: 8 }, test.observaciones || DEFAULT_OBSERVACIONES);
  const estado = h('div.muted', {});

  // The report's route runs from the first point to the last one (reversible, the fixes are kept).
  const track = (await byTest('track', id)).sort((a, b) => a.t - b.t);
  const b = trimBounds(points);
  const km = (desde, hasta) => routeKm(trimTrack(track, { rutaDesde: desde, rutaHasta: hasta }));
  const total = routeKm(track);
  const kmTxt = (x) => `${x.toFixed(1).replace('.', ',')} km`;
  const hhmm = (t) => new Date(t).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' });
  const antes = h('input', { type: 'checkbox', checked: test.rutaDesde !== null });
  const despues = h('input', { type: 'checkbox', checked: test.rutaHasta !== null });
  const recorte = b && track.length > 1 ? h('section.card', {},
    h('h2', {}, 'Recorrido del informe'),
    h('p.muted', {}, `Grabado: ${kmTxt(total)}. El informe muestra la ruta del primer al último punto. Desmarque si quiere incluir el viaje de ida o el regreso; lo grabado no se borra.`),
    h('label.check', {}, antes, ` Empezar la ruta en el primer punto (${hhmm(b.desde)})`),
    h('label.check', {}, despues, ` Terminar la ruta en el último punto (${hhmm(b.hasta)})`),
    h('p.muted', { id: 'km-informe' })) : null;
  const pintarKm = () => {
    const el = recorte?.querySelector('#km-informe');
    if (el) el.textContent = `Recorrido en el informe: ${kmTxt(km(antes.checked ? b.desde : null, despues.checked ? b.hasta : null))}`;
  };
  antes.onchange = despues.onchange = pintarKm;

  const finalizar = async () => {
    if (!points.length && !(await confirmDialog('La prueba no tiene puntos. ¿Finalizar de todas formas?'))) return;
    test.observaciones = obs.value.trim();
    test.rutaDesde = recorte && antes.checked ? b.desde : null;
    test.rutaHasta = recorte && despues.checked ? b.hasta : null;
    test.estado = 'finalizada';
    test.rutaPausada = true;
    if (recorder.active() === id) recorder.stop();
    test.kmlPendiente = true;
    await saveTest(test);
    subirPrueba(id);
    toast('Prueba finalizada. Se está subiendo a Drive en segundo plano; puede seguir usando la app (el avance se ve arriba).', 'verde');
    location.hash = `#/vhf/informes/${id}`;
  };

  fill(el,
    h('section.card', {},
      h('h2', {}, test.lugar),
      h('p.muted', {}, `${points.length} puntos registrados.`),
      field('Observaciones generales', obs)),
    recorte,
    estado,
    h('button.btn.primary.big', { type: 'button', onclick: finalizar }, 'Finalizar y subir'),
  );
  pintarKm();
}
