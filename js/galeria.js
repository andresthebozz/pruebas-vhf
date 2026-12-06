// Copy of each photo in the phone's gallery (album "SHEKINAAP"). Only in the Android app;
// on the web it does nothing. Never throws: the photo is already saved in the app.
import { nativeCap } from './gps.js';

function toBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1]);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

/** Saves the blob in the gallery. Returns true when the phone confirms it. */
export async function guardarEnGaleria(blob, nombre, { cap = nativeCap('SdtGaleria') } = {}) {
  if (!cap) return false;
  try {
    await cap.nativePromise('SdtGaleria', 'guardar', { data: await toBase64(blob), nombre, album: 'SHEKINAAP', mime: blob.type || 'image/jpeg' });
    return true;
  } catch (e) {
    console.warn('Galería', e);
    return false;
  }
}
