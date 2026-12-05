// Finalizar prueba: observaciones generales, cierre, KML a Drive y sincronización.
import { h, fill, field, toast, setTitle, confirmDialog } from './components.js';
import { get, put, byTest } from '../db.js';
import { saveTest, enqueue } from '../store.js';
import { runSync } from '../sync.js';
import { buildKML } from '../reports/kml.js';
import { reportFileName } from '../reports/libs.js';
import { DEFAULT_OBSERVACIONES } from '../model.js';

/** Stores (or replaces) the test's KML as a media file queued for Drive. */
export async function queueKML(test) {
  const points = await byTest('points', test.id);
  const track = (await byTest('track', test.id)).sort((a, b) => a.t - b.t);
  const media = await byTest('media', test.id);
  const links = Object.fromEntries(media.filter((m) => m.url).map((m) => [m.id, m.url]));
  const blob = new Blob([buildKML(test, points, track, links)], { type: 'application/vnd.google-earth.kml+xml' });
  const id = `kml-${test.id}`;
  const prev = await get('media', id);
  if (prev?.uploaded) return; // keep the first KML in Drive; reports screen regenerates fresh ones
  await put('media', { id, testId: test.id, pointId: null, kind: 'kml', name: reportFileName(test, 'kml'), mime: blob.type, blob, uploaded: false, creado: Date.now() });
  await enqueue('media', id);
}

export async function mount(el, { id }) {
  const test = await get('tests', id);
  if (!test) { location.hash = '#/'; return; }
  setTitle('Finalizar prueba', `#/prueba/${id}`);
  const points = await byTest('points', id);
  const obs = h('textarea', { rows: 8 }, test.observaciones || DEFAULT_OBSERVACIONES);
  const estado = h('div.muted', {});

  const finalizar = async () => {
    if (!points.length && !(await confirmDialog('La prueba no tiene puntos. ¿Finalizar de todas formas?'))) return;
    test.observaciones = obs.value.trim();
    test.estado = 'finalizada';
    test.rutaPausada = true;
    await saveTest(test);
    estado.textContent = 'Subiendo a Google Drive…';
    let r = await runSync({ onProgress: (p) => { if (p.archivo) estado.textContent = `Subiendo ${p.archivo} (${Math.round((p.enviados / p.total) * 100)}%)`; } });
    await queueKML(test);
    if (!r.error) r = await runSync();
    if (r.error) toast(`${r.error}. Los datos quedan guardados en el celular.`, 'rojo');
    else if (r.pendientes) toast(`Quedan ${r.pendientes} elementos por subir; se subirán cuando haya señal.`);
    else toast('Prueba finalizada y subida a Drive', 'verde');
    location.hash = `#/informes/${id}`;
  };

  fill(el,
    h('section.card', {},
      h('h2', {}, test.lugar),
      h('p.muted', {}, `${points.length} puntos registrados.`),
      field('Observaciones generales', obs)),
    estado,
    h('button.btn.primary.big', { type: 'button', onclick: finalizar }, 'Finalizar y subir'),
  );
}
