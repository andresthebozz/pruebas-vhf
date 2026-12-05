// Settings defaults and the shareable server configuration string. Pure.

export const DEFAULT_SETTINGS = {
  serverUrl: '',
  clave: '',
  umbralAmarillo: 20,
  umbralRojo: 100,
  umbralAltura: 30,
};

const PREFIX = 'vhf1:';

function b64encodeUtf8(str) {
  return btoa(String.fromCharCode(...new TextEncoder().encode(str)));
}

function b64decodeUtf8(b64) {
  return new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
}

/** {serverUrl, clave} → "vhf1:<base64 json>" (also what the server's QR page shows). */
export function encodeConfig({ serverUrl, clave }) {
  return PREFIX + b64encodeUtf8(JSON.stringify({ serverUrl, clave }));
}

export function parseConfig(text) {
  const s = String(text || '').trim();
  try {
    if (!s.startsWith(PREFIX)) throw new Error();
    const obj = JSON.parse(b64decodeUtf8(s.slice(PREFIX.length)));
    if (typeof obj.serverUrl !== 'string' || typeof obj.clave !== 'string') throw new Error();
    return { serverUrl: obj.serverUrl, clave: obj.clave };
  } catch {
    throw new Error('Configuración no válida. Copie de nuevo el texto que empieza con vhf1:');
  }
}
