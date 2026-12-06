// Recorrido: live map with route and colored points; tracking; actions.
import { h, fill, setTitle, toast, dot } from './components.js';
import { get, byTest } from '../db.js';
import { saveTest } from '../store.js';
import { accuracyWarning } from '../gps.js';
import { kmText } from '../reports/rows.js';
import { recorder } from '../tracker.js';
import { pointQuality, qualityColor, COLORS } from '../quality.js';

export function pointIcon(point) {
  const color = COLORS[qualityColor(pointQuality(point))];
  return L.divIcon({
    className: '',
    html: `<div style="background:${color};color:#fff;border:2px solid #fff;border-radius:16px;padding:2px 7px;font:700 13px system-ui;box-shadow:0 1px 4px rgba(0,0,0,.5);white-space:nowrap">${point.numero}</div>`,
    iconAnchor: [16, 12],
  });
}

export async function mount(el, { id }) {
  const test = await get('tests', id);
  if (!test) { location.hash = '#/vhf'; return; }
  setTitle(test.lugar, '#/vhf');
  const points = (await byTest('points', id)).sort((a, b) => a.numero - b.numero);
  const track = (await byTest('track', id)).sort((a, b) => a.t - b.t);

  const warn = h('div.banner.amarillo', { hidden: true });
  const mapEl = h('div', { id: 'map' });
  const status = h('div.muted', {});
  const pauseBtn = h('button.btn', { type: 'button' });

  fill(el,
    warn,
    mapEl,
    status,
    h('section.card', {},
      h('h2', {}, `Puntos (${points.length})`),
      points.length
        ? h('ul.list', {}, points.map((p) => h('li', { onclick: () => { location.hash = `#/vhf/prueba/${id}/punto/${p.id}`; } },
          dot(qualityColor(pointQuality(p))),
          h('div.grow', {}, h('b', {}, `${p.numero}`), ` ${p.nombre || ''}`),
          h('span.muted', {}, `${p.media.length} 📷`))))
        : h('p.muted', {}, 'Aún no hay puntos. Deténgase en el sitio y toque "Agregar punto".')),
    h('div.row', {},
      pauseBtn,
      h('a.btn', { href: `#/vhf/prueba/${id}/editar` }, 'Editar encabezado'),
      h('a.btn', { href: `#/vhf/prueba/${id}/finalizar` }, 'Finalizar')),
    h('div.row', { style: { marginTop: '10px' } },
      h('button.btn', { type: 'button', id: 'importar-gpx' }, 'Importar GPX del Garmin')),
    h('div.fab-bar', {}, h('a.btn.primary', { href: `#/vhf/prueba/${id}/punto/nuevo` }, '+ Agregar punto')),
  );

  // --- map
  const map = L.map(mapEl, { zoomControl: true });
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map);
  const line = L.polyline(track.map((f) => [f.lat, f.lon]), { color: '#1a8ad2', weight: 4 }).addTo(map);
  const markers = points.filter((p) => p.garmin || p.phone).map((p) => {
    const loc = p.garmin || p.phone;
    return L.marker([loc.lat, loc.lon], { icon: pointIcon(p) }).addTo(map)
      .on('click', () => { location.hash = `#/vhf/prueba/${id}/punto/${p.id}`; });
  });
  const bounds = L.latLngBounds([...line.getLatLngs(), ...markers.map((m) => m.getLatLng())]);
  if (bounds.isValid()) map.fitBounds(bounds, { padding: [30, 30], maxZoom: 16 });
  else map.setView([2.93, -75.28], 9); // Neiva por defecto
  const me = L.circleMarker([0, 0], { radius: 7, color: '#fff', weight: 2, fillColor: '#0b57d0', fillOpacity: 1 });

  // --- tracking: the recorder keeps running when this screen closes (point form, photos…)
  const offs = [];
  const fixes = [...track];
  const resumen = () => `${kmText(fixes)} · ${points.length} puntos`;
  const listen = () => {
    offs.push(recorder.onFix((fix) => {
      warn.hidden = !accuracyWarning(fix.acc);
      warn.className = 'banner amarillo';
      warn.textContent = accuracyWarning(fix.acc) || '';
      line.addLatLng([fix.lat, fix.lon]);
      fixes.push(fix);
      me.setLatLng([fix.lat, fix.lon]).addTo(map);
      status.textContent = `Ruta grabando · ${resumen()}`;
    }));
    offs.push(recorder.onError((msg) => { warn.hidden = false; warn.className = 'banner rojo'; warn.textContent = msg; }));
  };
  const startTracking = () => recorder.start(id);
  const stopTracking = () => recorder.stop();
  const renderPause = () => {
    pauseBtn.textContent = test.rutaPausada ? '▶ Reanudar ruta' : '⏸ Pausar ruta';
    status.textContent = `${test.rutaPausada ? 'Ruta en pausa' : 'Ruta grabando'} · ${resumen()}`;
  };
  pauseBtn.onclick = async () => {
    test.rutaPausada = !test.rutaPausada;
    await saveTest(test);
    if (test.rutaPausada) stopTracking(); else startTracking();
    renderPause();
  };
  listen();
  if (test.estado !== 'finalizada' && !test.rutaPausada) startTracking();
  renderPause();
  if (!navigator.onLine) toast('Sin internet: el mapa puede verse sin fondo. Los datos se guardan en el celular.');

  const gpxBtn = el.querySelector('#importar-gpx');
  gpxBtn.onclick = async () => {
    const mod = await import('./gpxImport.js').catch(() => null);
    if (mod) mod.importGpx(id, () => window.dispatchEvent(new HashChangeEvent('hashchange')));
  };

  setTimeout(() => map.invalidateSize(), 50);
  return () => { offs.forEach((off) => off()); map.remove(); };
}
