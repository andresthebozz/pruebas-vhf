// Hash router: mounts one screen at a time into <main id="app">.
import { openDB } from './db.js';
import { h, toast } from './ui/components.js';
import { autoSync, onSyncChange } from './sync.js';
import { all } from './db.js';
import { matchRoute } from './routes.js';
import { canLeave, setLeaveGuard } from './ui/guard.js';

import { vigilarActualizaciones } from './actualizar.js';

// First thing: catch a new version installed while the app is starting.
if ('serviceWorker' in navigator) {
  vigilarActualizaciones({ sw: navigator.serviceWorker, win: window, loc: location, doc: document });
}

let cleanup = null;
let hashActual = location.hash || '#/';

async function render() {
  const hash0 = location.hash || '#/';
  if (hash0 !== hashActual && !(await canLeave())) {
    history.pushState(null, '', hashActual); // stays on the form
    return;
  }
  hashActual = hash0;
  setLeaveGuard(null);
  const el = document.getElementById('app');
  if (typeof cleanup === 'function') { try { cleanup(); } catch { /* ignore */ } }
  cleanup = null;
  const hash = location.hash || '#/';
  const r = matchRoute(hash);
  if (!r) { location.hash = '#/'; return; }
  if (r.redirect) { location.replace(r.redirect); return; }
  try {
    const mod = await r.load();
    cleanup = await mod.mount(el, r.params);
  } catch (e) {
    console.error(e);
    el.replaceChildren(h('div.banner.rojo', {}, `Error: ${e.message}`), h('a.btn', { href: '#/' }, 'Volver al inicio'));
  }
  window.scrollTo(0, 0);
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
recorder.onGap((min) => toast(`La ruta no se grabó durante ${min} min: el celular detuvo el GPS. En Ajustes del celular deje la ubicación de la app en «Permitir siempre» y la batería «Sin restricciones», y no cierre la app durante el recorrido.`, 'rojo'));
{
  const pid = recorder.pendiente();
  const t = pid && (await all('tests')).find((x) => x.id === pid);
  if (t && t.estado !== 'finalizada' && !t.rutaPausada) {
    recorder.start(pid);
    toast(`Ruta de ${t.lugar} grabando de nuevo.`);
  } else if (pid) recorder.stop();
}

// Cámara SDT photos whose stamp was not finished (app closed meanwhile).
import('./marcador.js').then(({ procesarPendientes }) => procesarPendientes().then((n) => { if (n) import('./sync.js').then((m) => m.syncSoon()); }));

autoSync(async (r) => {
  if (location.hash === '#/vhf') render();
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
