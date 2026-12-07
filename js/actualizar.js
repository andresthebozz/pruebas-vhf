// Automatic app update. When a new version is published, the service worker
// takes over (skipWaiting + clients.claim) and the page reloads itself, but
// only on screens without a form in progress, so a jornada or a photo is
// never lost. Elsewhere it waits until the user goes back to the start.

const SEGURAS = new Set(['', '#', '#/', '#/sdt']);

/** True when reloading this screen cannot lose anything typed or captured. */
export function puedeRecargar(hash) {
  return SEGURAS.has(String(hash || ''));
}

/**
 * Watches for a new version. sw = navigator.serviceWorker, win = window,
 * loc = location, doc = document. Call it as early as possible: on opening,
 * the browser may install a new version within the first seconds.
 */
export function vigilarActualizaciones({ sw, win, loc, doc }) {
  const habiaVersion = !!sw.controller; // first install: nothing to refresh
  let pendiente = false;
  let hecho = false;
  const recargar = () => {
    if (hecho || !pendiente || !puedeRecargar(loc.hash)) return;
    hecho = true;
    loc.reload();
  };
  sw.addEventListener('controllerchange', () => {
    if (!habiaVersion) return;
    pendiente = true;
    recargar();
  });
  win.addEventListener('hashchange', recargar);
  doc.addEventListener('visibilitychange', () => {
    if (doc.visibilityState !== 'visible' || !sw.getRegistration) return;
    sw.getRegistration().then((reg) => reg && reg.update()).catch(() => null);
  });
}
