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

/**
 * Starts route tracking. Calls onFix for fixes at least minMeters or minMs apart,
 * and onError with a Spanish message. Returns stop().
 */
export function startTrack(onFix, { minMeters = 10, minMs = 5000, onError = () => {}, geolocation = navigator.geolocation } = {}) {
  let last = null;
  const id = geolocation.watchPosition(
    (pos) => {
      const fix = toFix(pos);
      if (last && distanceMeters(last, fix) < minMeters && fix.t - last.t < minMs) return;
      last = fix;
      onFix(fix);
    },
    (err) => onError(errorMessage(err)),
    { enableHighAccuracy: true, maximumAge: 0 },
  );
  return () => geolocation.clearWatch(id);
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
