// Informes: lists tests (this phone / Google Drive) and downloads Excel, PDF and KML.
import { h, fill, setTitle, toast, downloadBlob } from './components.js';
import { all, get, getSetting } from '../db.js';
import { api, syncAll, pendingCount } from '../sync.js';
import { loadReportData } from '../reports/data.js';
import { buildExcel } from '../reports/excel.js';
import { buildPDF } from '../reports/pdf.js';
import { buildKML } from '../reports/kml.js';
import { reportFileName } from '../reports/libs.js';
import { saveTest } from '../store.js';

const TIPO = { cubrimiento: 'Cubrimiento', ruta: 'Ruta' };

async function listView(el) {
  setTitle('Informes', '#/vhf');
  const local = (await all('tests')).sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));
  const driveBox = h('div', {}, h('p.muted', {}, 'Cargando…'));
  const item = (t, src) => h('li', { onclick: () => { location.hash = `#/vhf/informes/${t.id}${src === 'servidor' ? '?drive' : ''}`; } },
    h('div.grow', {}, h('b', {}, t.lugar || '(sin nombre)'), h('div.muted', {}, `${t.fecha} · ${TIPO[t.tipo] || ''}`)), '›');

  fill(el,
    h('section.card', {}, h('h2', {}, 'En este celular'),
      local.length ? h('ul.list', {}, local.map((t) => item(t, 'local'))) : h('p.muted', {}, 'No hay pruebas en este celular.')),
    h('section.card', {}, h('h2', {}, 'En Google Drive'), driveBox),
  );

  if (!(await getSetting('serverUrl', ''))) {
    driveBox.replaceChildren(h('p.muted', {}, 'Configure la conexión en Ajustes para ver las pruebas de todo el equipo.'));
    return;
  }
  try {
    const { tests } = await api('getTests');
    driveBox.replaceChildren(tests.length ? h('ul.list', {}, tests.map((t) => item(t, 'servidor'))) : h('p.muted', {}, 'Todavía no hay pruebas en Drive.'));
  } catch (e) {
    driveBox.replaceChildren(h('p.muted', {}, `No se pudo consultar Drive: ${e.message}`));
  }
}

async function detailView(el, id, preferDrive) {
  const localTest = await get('tests', id);
  const source = localTest && !preferDrive ? 'local' : 'servidor';
  setTitle('Informe', '#/vhf/informes');
  const status = h('div.muted', {});
  let cache = null;
  const data = async () => {
    if (cache) return cache;
    const d = await loadReportData(id, source, { onProgress: (m) => { status.textContent = m; } });
    if (d.faltan?.length) {
      // Not cached: the next download tries those photos again.
      toast(`No se pudo bajar de Drive: ${d.faltan.join(', ')}. El archivo sale sin esa foto; vuelva a tocar Descargar para intentarlo de nuevo.`, 'rojo');
    } else cache = d;
    return d;
  };
  const run = (fn) => async (ev) => {
    const btn = ev.currentTarget;
    btn.disabled = true;
    try { await fn(await data()); status.textContent = ''; } catch (e) { console.error(e); toast(e.message, 'rojo'); status.textContent = ''; }
    btn.disabled = false;
  };

  const excel = run(async (d) => { status.textContent = 'Generando Excel…'; await downloadBlob(await buildExcel(d), reportFileName(d.test, 'xlsx')); });
  const pdf = run(async (d) => { status.textContent = 'Generando PDF…'; await downloadBlob(await buildPDF(d), reportFileName(d.test, 'pdf')); });
  const kml = run(async (d) => await downloadBlob(new Blob([buildKML(d.test, d.points, d.track, d.mediaLinks)], { type: 'application/vnd.google-earth.kml+xml' }), reportFileName(d.test, 'kml')));

  const pend = source === 'local' ? await pendingCount() : 0;
  const t = localTest || (await api('getTest', { id }).then((r) => r.test).catch(() => ({ lugar: 'Prueba', fecha: '' })));

  const reabrir = async () => {
    localTest.estado = 'en_curso';
    await saveTest(localTest);
    location.hash = `#/vhf/prueba/${id}`;
  };
  const sincronizar = async () => {
    status.textContent = 'Sincronizando…';
    const r = await syncAll({ todo: true });
    status.textContent = r.error || (r.pendientes ? `Quedan ${r.pendientes} por subir. ${r.motivo || ''}` : 'Todo está en Drive');
  };
  const abrirDrive = async () => {
    try {
      const r = cache?.folderUrl ? { folderUrl: cache.folderUrl } : await api('getTest', { id });
      window.open(r.folderUrl, '_blank');
    } catch (e) { toast(e.message, 'rojo'); }
  };

  fill(el,
    h('section.card', {},
      h('h2', {}, t.lugar),
      h('div.muted', {}, `${t.fecha} · ${TIPO[t.tipo] || ''} · ${source === 'local' ? 'datos de este celular' : 'datos de Google Drive'}`),
      pend ? h('div.banner.amarillo', {}, `Pendiente por subir: ${pend}`) : null),
    h('button.btn.primary.big', { type: 'button', onclick: excel }, '⬇ Descargar Excel'),
    h('div', { style: { height: '10px' } }),
    h('button.btn.primary.big', { type: 'button', onclick: pdf }, '⬇ Descargar PDF'),
    h('div', { style: { height: '10px' } }),
    h('button.btn.big', { type: 'button', onclick: kml }, '⬇ Mapa KML (Google Earth / My Maps)'),
    status,
    h('div.row', { style: { marginTop: '14px' } },
      h('button.btn', { type: 'button', onclick: abrirDrive }, 'Abrir carpeta en Drive'),
      source === 'local' ? h('button.btn', { type: 'button', onclick: sincronizar }, 'Sincronizar') : null,
      localTest ? h('button.btn', { type: 'button', onclick: reabrir }, 'Reabrir prueba') : null),
  );
}

export async function mount(el, { id }) {
  if (!id) return listView(el);
  return detailView(el, id, location.hash.endsWith('?drive'));
}
