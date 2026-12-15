// Route recording for the whole app: keeps running while the user fills a point,
// takes photos or opens other screens. Only Pause, Finalizar or closing the app stop it.
import { startTrack, startNativeTrack, nativeCap, keepAwake } from './gps.js';
import { isBreak } from './coords.js';

const KEY = 'rutaActiva';

export function createRecorder({ startTrack: st = startTrack, keepAwake: ka = keepAwake, save, storage = globalThis.localStorage }) {
  let cur = null; // {testId, stop, release}
  let last = null;
  const fixL = new Set(), gapL = new Set(), errL = new Set();
  const sub = (set) => (cb) => { set.add(cb); return () => set.delete(cb); };
  const store = {
    get: () => (storage?.get ? storage.get(KEY) : storage?.getItem(KEY)) ?? null,
    set: (v) => (storage?.set ? storage.set(KEY, v) : storage?.setItem(KEY, v)),
    del: () => (storage?.delete ? storage.delete(KEY) : storage?.removeItem(KEY)),
  };

  return {
    start(testId) {
      if (cur?.testId === testId) return;
      this.stop();
      last = null;
      const stop = st(async (fix) => {
        // Only a real hole in the route: the phone moved while no fixes arrived (not a stop).
        if (last && isBreak(last, fix)) gapL.forEach((cb) => cb(Math.round((fix.t - last.t) / 60000)));
        last = fix;
        await save(testId, fix);
        fixL.forEach((cb) => cb(fix));
      }, { onError: (msg) => errL.forEach((cb) => cb(msg)) });
      cur = { testId, stop, release: ka() };
      store.set(testId);
    },
    stop() {
      if (cur) { cur.stop(); cur.release(); cur = null; }
      store.del();
    },
    active: () => cur?.testId ?? null,
    /** Test that was recording when the app was last closed. */
    pendiente: () => store.get(),
    onFix: sub(fixL),
    onGap: sub(gapL),
    onError: sub(errL),
  };
}

async function saveFix(testId, fix) {
  const { put } = await import('./db.js');
  const { enqueue } = await import('./store.js');
  await put('track', { testId, t: fix.t, lat: fix.lat, lon: fix.lon, alt: fix.alt, acc: fix.acc });
  await enqueue('track', testId);
}

// In the Android app the GPS runs in a foreground service: no need to keep the screen on.
const native = () => !!nativeCap('BackgroundGeolocation');
export const recorder = createRecorder({
  save: saveFix,
  startTrack: (onFix, opts) => (native() ? startNativeTrack : startTrack)(onFix, opts),
  keepAwake: () => (native() ? () => {} : keepAwake()),
});
