// Inicio: list of tests on this phone and main actions.
import { h, fill, setTitle, dot } from './components.js';
import { all, storageStatus } from '../db.js';
import { pointQuality, qualityColor } from '../quality.js';
import { syncAll } from '../sync.js';
import { toast } from './components.js';

const ESTADO = { borrador: 'Borrador', en_curso: 'En curso', finalizada: 'Finalizada' };
const TIPO = { cubrimiento: 'Cubrimiento', ruta: 'Ruta' };

export async function mount(el) {
  setTitle('Pruebas VHF', '#/sdt');
  const [tests, points, queue, storage] = await Promise.all([all('tests'), all('points'), all('queue'), storageStatus()]);
  tests.sort((a, b) => (b.creado || '').localeCompare(a.creado || ''));

  const pend = queue.length;
  const fallo = queue.filter((q) => q.lastError).sort((a, b) => (b.nextTry || 0) - (a.nextTry || 0))[0];
  const avance = h('div.muted', {}, fallo ? `Último aviso: ${fallo.lastError}` : '');
  const items = tests.map((t) => {
    const pts = points.filter((p) => p.testId === t.id);
    const colors = { verde: 0, amarillo: 0, rojo: 0 };
    pts.forEach((p) => colors[qualityColor(pointQuality(p))]++);
    const href = t.estado === 'finalizada' ? `#/vhf/informes/${t.id}` : `#/vhf/prueba/${t.id}`;
    return h('li', { onclick: () => { location.hash = href; } },
      h('div.grow', {},
        h('div', {}, h('b', {}, t.lugar || '(sin nombre)')),
        h('div.muted', {}, `${t.fecha} · ${TIPO[t.tipo] || ''} · ${ESTADO[t.estado] || t.estado} · ${pts.length} puntos`)),
      h('div', {}, dot('verde'), ` ${colors.verde} `, dot('amarillo'), ` ${colors.amarillo} `, dot('rojo'), ` ${colors.rojo}`));
  });

  fill(el, 
    storage.low ? h('div.banner.rojo', {}, `Queda poco espacio en el celular (${storage.freeMB} MB). Sincronice y libere espacio.`) : null,
    pend ? h('div.banner.amarillo', {}, `Pendiente por subir: ${pend} `,
      h('button.btn', { type: 'button', style: { marginLeft: '8px', minHeight: '40px' }, onclick: async () => {
        toast('Sincronizando…');
        avance.textContent = 'Subiendo… deje la app abierta y la pantalla encendida.';
        const r = await syncAll({ todo: true });
        toast(r.error || (r.pendientes ? `Quedan ${r.pendientes} por subir` : 'Todo está en Drive'), r.error || r.pendientes ? 'rojo' : 'verde');
        if (el.contains(avance)) mount(el);
      } }, 'Subir ahora'), avance) : null,
    h('a.btn.primary.big', { href: '#/vhf/prueba/nueva' }, '+ Nueva prueba'),
    h('section.card', {},
      h('h2', {}, 'Pruebas en este celular'),
      items.length ? h('ul.list', {}, items) : h('p.muted', {}, 'Todavía no hay pruebas. Toque "Nueva prueba" para empezar.')),
    h('div.row', {},
      h('a.btn', { href: '#/vhf/informes' }, 'Informes'),
      h('a.btn', { href: '#/ajustes' }, 'Ajustes')),
  );
}
