// Service worker: app shell cache-first (works offline), map tiles
// stale-while-revalidate, everything else (Apps Script, geocoding) network-only.
const VERSION = 'vhf-v29';
const SHELL = [
  './', 'index.html', 'styles.css', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/icon-512.png', 'img/sdt-logo.png', 'img/sdt-logo-negro.png',
  'js/app.js', 'js/db.js', 'js/model.js', 'js/quality.js', 'js/coords.js', 'js/config.js', 'js/settings.js',
  'js/routes.js', 'js/actualizar.js', 'js/horas.js', 'js/jornadas.js', 'js/perfil.js', 'js/registros.js', 'js/galeria.js', 'js/marcador.js', 'js/gps.js', 'js/tracker.js', 'js/camera.js', 'js/exif.js', 'js/ocr.js', 'js/gpx.js', 'js/sync.js', 'js/store.js', 'js/inventario.js', 'js/resumen.js',
  'js/reports/kml.js', 'js/reports/excel.js', 'js/reports/pdf.js', 'js/reports/routeImage.js', 'js/reports/data.js', 'js/reports/rows.js', 'js/reports/libs.js',
  'js/ui/components.js', 'js/ui/espacios.js', 'js/ui/sdt.js', 'js/ui/camara.js', 'js/ui/fotos.js', 'js/ui/jornada.js', 'js/ui/liquidacion.js', 'js/ui/inventario.js', 'js/ui/home.js', 'js/ui/settings.js', 'js/ui/testForm.js', 'js/ui/run.js',
  'js/ui/pointForm.js', 'js/ui/guard.js', 'js/ui/radios.js', 'js/ui/radioForm.js', 'js/ui/radiosInforme.js',
  'js/radios/modelo.js', 'js/radios/leer.js', 'js/radios/leerFoto.js', 'js/radios/informe.js',
  'js/ui/repetidoras.js', 'js/ui/repetidoraForm.js', 'js/ui/repetidorasInforme.js', 'js/repetidoras/modelo.js', 'js/repetidoras/informe.js', 'js/repetidoras/leer.js',
  'js/ui/finish.js', 'js/ui/reports.js', 'js/ui/pointMedia.js', 'js/ui/pointOcr.js', 'js/ui/gpxImport.js',
  'vendor/leaflet/leaflet.js', 'vendor/leaflet/leaflet.css',
  'vendor/leaflet/images/layers.png', 'vendor/leaflet/images/layers-2x.png',
  'vendor/leaflet/images/marker-icon.png', 'vendor/leaflet/images/marker-icon-2x.png', 'vendor/leaflet/images/marker-shadow.png',
  'vendor/exceljs.min.js', 'vendor/jspdf.umd.min.js', 'vendor/jspdf.plugin.autotable.min.js',
  'vendor/tesseract/tesseract.min.js', 'vendor/tesseract/worker.min.js',
  'vendor/tesseract/tesseract-core-simd-lstm.wasm.js', 'vendor/tesseract/tesseract-core-lstm.wasm.js',
  'vendor/tesseract/eng.traineddata.gz',
];
const TILES = 'tiles-v1';
const MAX_TILES = 500;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => Promise.all(SHELL.map((u) => c.add(new Request(u, { cache: 'reload' })).catch(() => null)))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION && k !== TILES).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

async function trimTiles() {
  const c = await caches.open(TILES);
  const keys = await c.keys();
  for (let i = 0; i < keys.length - MAX_TILES; i++) await c.delete(keys[i]);
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.hostname.endsWith('tile.openstreetmap.org')) {
    e.respondWith(caches.open(TILES).then(async (c) => {
      const hit = await c.match(req);
      const net = fetch(req).then((r) => { if (r.ok) { c.put(req, r.clone()); trimTiles(); } return r; }).catch(() => hit);
      return hit || net;
    }));
    return;
  }
  if (url.origin !== self.location.origin) return; // network-only
  if (url.pathname.includes('/descargas/')) return; // APK: always the latest, never cached
  e.respondWith(caches.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(req).then((r) => {
    if (r.ok) { const copy = r.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
    return r;
  })));
});
