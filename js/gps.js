// Phone GPS: one-shot fix, route tracking and keeping the screen awake.
import { distanceMeters } from './coords.js';

function toFix(pos) {
  const c = pos.coords;
  return {
    lat: c.latitude,
    lon: c.longitude,
    alt: Number.isFinite(c.altitude) ? c.altitude : null,
    acc: c.accuracy,
    t: pos.timestamp,
  };
}

function errorMessage(err) {
  if (err.code === 1) return 'No hay permiso para usar la ubicación. Actívelo en el navegador.';
  if (err.code === 3) return 'El GPS tardó demasiado. Intente de nuevo en un lugar despejado.';
  return 'No se pudo obtener la ubicación del celular.';
}

/** One high-accuracy fix: {lat, lon, alt|null, acc, t}. */
export function getFix({ timeoutMs = 15000, geolocation = navigator.geolocation } = {}) {
  return new Promise((resolve, reject) => {
    if (!geolocation) return reject(new Error('Este dispositivo no tiene GPS disponible.'));
    geolocation.getCurrentPosition(
      (pos) => resolve(toFix(pos)),
      (err) => reject(new Error(errorMessage(err))),
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 0 },
    );
  });
}

/** Drops fixes closer than minMeters AND sooner than minMs after the last kept one. */
function thinner(onFix, minMeters, minMs) {
  let last = null;
  return (fix) => {
    if (last && distanceMeters(last, fix) < minMeters && fix.t - last.t < minMs) return;
    last = fix;
    onFix(fix);
  };
}

/**
 * Starts route tracking. Calls onFix for fixes at least minMeters or minMs apart,
 * and onError with a Spanish message. Returns stop().
 */
export function startTrack(onFix, { minMeters = 10, minMs = 5000, onError = () => {}, geolocation = navigator.geolocation } = {}) {
  const keep = thinner(onFix, minMeters, minMs);
  const id = geolocation.watchPosition(
    (pos) => keep(toFix(pos)),
    (err) => onError(errorMessage(err)),
    { enableHighAccuracy: true, maximumAge: 0 },
  );
  return () => geolocation.clearWatch(id);
}

/**
 * Short GPS use for photo stamps: watches only until a fix within buenaM meters or maxMs,
 * then turns the GPS off (a GPS searching indoors all the time heats the phone).
 * refrescar() turns it on again (e.g. when a photo is about to be taken). Returns {refrescar, stop}.
 */
export function ubicacionBreve(onFix, { maxMs = 60000, buenaM = 30, onError = () => {}, geolocation = navigator.geolocation } = {}) {
  let id = null, timer = null;
  const apagar = () => {
    if (id !== null) geolocation.clearWatch(id);
    clearTimeout(timer);
    id = null; timer = null;
  };
  const refrescar = () => {
    if (id !== null || !geolocation) return;
    id = geolocation.watchPosition(
      (p) => { const f = toFix(p); onFix(f); if (f.acc <= buenaM) apagar(); },
      (err) => { apagar(); onError(errorMessage(err)); },
      { enableHighAccuracy: true, maximumAge: 30000 },
    );
    timer = setTimeout(apagar, maxMs);
  };
  refrescar();
  return { refrescar, stop: apagar };
}

/** The Capacitor bridge when running inside the Android app and `plugin` is installed, else null. */
export function nativeCap(plugin, win = globalThis) {
  const c = win.Capacitor;
  return c?.isNativePlatform?.() && c.isPluginAvailable?.(plugin) ? c : null;
}

/**
 * Route tracking in the Android app: a foreground service with a fixed notification keeps
 * the GPS running with the screen off or while WhatsApp / calls are in use. Returns stop().
 */
export function startNativeTrack(onFix, { minMeters = 10, minMs = 5000, onError = () => {}, cap = nativeCap('BackgroundGeolocation') } = {}) {
  const keep = thinner(onFix, minMeters, minMs);
  const id = cap.nativeCallback('BackgroundGeolocation', 'addWatcher', {
    backgroundTitle: 'Pruebas VHF',
    backgroundMessage: 'Grabando la ruta de la prueba',
    requestPermissions: true,
    stale: false,
    distanceFilter: 5,
  }, (loc, err) => {
    if (err) {
      onError(err.code === 'NOT_AUTHORIZED'
        ? 'No hay permiso para usar la ubicación. Actívelo en Ajustes del celular → Aplicaciones → Pruebas VHF → Permisos.'
        : 'No se pudo usar el GPS del celular.');
      return;
    }
    if (!loc) return;
    keep({ lat: loc.latitude, lon: loc.longitude, alt: Number.isFinite(loc.altitude) ? loc.altitude : null, acc: loc.accuracy, t: loc.time ?? Date.now() });
  });
  return () => { cap.nativePromise('BackgroundGeolocation', 'removeWatcher', { id }).catch(() => {}); };
}

/** Keeps the screen on while tracking; re-acquires when the app becomes visible. Returns release(). */
export function keepAwake() {
  let lock = null;
  let active = true;
  const acquire = async () => {
    try { if (active && document.visibilityState === 'visible') lock = await navigator.wakeLock?.request('screen'); } catch { /* unsupported */ }
  };
  const onVis = () => acquire();
  document.addEventListener('visibilitychange', onVis);
  acquire();
  return () => {
    active = false;
    document.removeEventListener('visibilitychange', onVis);
    lock?.release?.().catch(() => {});
  };
}

export function accuracyWarning(acc) {
  return acc > 50 ? `Precisión GPS baja (±${Math.round(acc)} m)` : null;
}
