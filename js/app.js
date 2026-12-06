// Hash router: mounts one screen at a time into <main id="app">.
import { openDB } from './db.js';
import { h, toast } from './ui/components.js';
import { autoSync, onSyncChange } from './sync.js';
import { all } from './db.js';

const routes = [
  [/^#?\/?$/, () => import('./ui/home.js')],
  [/^#\/ajustes$/, () => import('./ui/settings.js')],
  [/^#\/prueba\/nueva$/, () => import('./ui/testForm.js')],
  [/^#\/prueba\/([\w-]+)\/editar$/, () => import('./ui/testForm.js'), (m) => ({ id: m[1] })],
  [/^#\/prueba\/([\w-]+)\/punto\/([\w-]+)$/, () => import('./ui/pointForm.js'), (m) => ({ id: m[1], pid: m[2] })],
  [/^#\/prueba\/([\w-]+)\/finalizar$/, () => import('./ui/finish.js'), (m) => ({ id: m[1] })],
  [/^#\/prueba\/([\w-]+)$/, () => import('./ui/run.js'), (m) => ({ id: m[1] })],
  [/^#\/informes$/, () => import('./ui/reports.js')],
  [/^#\/informes\/([\w-]+)(?:\?drive)?$/, () => import('./ui/reports.js'), (m) => ({ id: m[1] })],
];

let cleanup = null;

async function render() {
  const el = document.getElementById('app');
  if (typeof cleanup === 'function') { try { cleanup(); } catch { /* ignore */ } }
  cleanup = null;
  const hash = location.hash || '#/';
  for (const [re, load, params] of routes) {
    const m = hash.match(re);
    if (!m) continue;
    try {
      const mod = await load();
      cleanup = await mod.mount(el, params ? params(m) : {});
    } catch (e) {
      console.error(e);
      el.replaceChildren(h('div.banner.rojo', {}, `Error: ${e.message}`), h('a.btn', { href: '#/' }, 'Volver al inicio'));
    }
    window.scrollTo(0, 0);
    return;
  }
  location.hash = '#/';
}

await openDB();
window.addEventListener('hashchange', render);
render();
// Upload indicator in the header, visible on every screen.
const badge = document.getElementById('subida');
onSyncChange((st) => {
  badge.hidden = !st.activo;
  if (!st.activo) return;
  badge.textContent = st.total
    ? `⬆ ${st.actual} de ${st.total}${st.pct !== null && st.pct !== undefined ? ` · ${st.pct}%` : ''}`
    : '⬆ Subiendo…';
  badge.title = st.nombre || '';
});

// Route recording survives screen changes; resume it if the app was closed mid-route.
const { recorder } = await import('./tracker.js');
recorder.onGap((min) => toast(`La ruta no se grabó durante ${min} min (pantalla apagada o app cerrada). Deje la app abierta en pantalla mientras recorre.`, 'rojo'));
{
  const pid = recorder.pendiente();
  const t = pid && (await all('tests')).find((x) => x.id === pid);
  if (t && t.estado !== 'finalizada' && !t.rutaPausada) {
    recorder.start(pid);
    toast(`Ruta de ${t.lugar} grabando de nuevo.`);
  } else if (pid) recorder.stop();
}

autoSync(async (r) => {
  if ((location.hash || '#/') === '#/') render();
  if (!r || r.error || r.errores) return;
  // Finished tests whose KML was not uploaded yet (app closed mid-upload).
  const pendientes = (await all('tests')).filter((t) => t.kmlPendiente);
  if (pendientes.length) {
    const { subirPrueba } = await import('./ui/finish.js');
    for (const t of pendientes) await subirPrueba(t.id);
  }
});

// On localhost the service worker is skipped (fresh files while developing) unless ?sw=1.
const devHost = ['localhost', '127.0.0.1'].includes(location.hostname) && !location.search.includes('sw=1');
if ('serviceWorker' in navigator && location.protocol !== 'file:' && !devHost) {
  navigator.serviceWorker.register('sw.js').catch((e) => console.warn('SW', e));
}
