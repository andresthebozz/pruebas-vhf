// Cámara SDT: site visits where only photos are taken. Each photo gets the SDT stamp,
// a copy in the gallery (Android app) and is uploaded to Drive when there is signal.
import { h, fill, setTitle, field, toast, downloadBlob } from './components.js';
import { all, get, byIndex } from '../db.js';
import { uuid } from '../model.js';
import { saveVisita, addFotoCruda, visitaFotoName } from '../store.js';
import { ubicacionBreve } from '../gps.js';
import { capturePhoto } from '../camera.js';
import { procesarPendientes, onFotoLista } from '../marcador.js';
import { syncSoon } from '../sync.js';

const GPS_FRESCO_MS = 30 * 60000; // same site: a fix from the last half hour is good for the stamp

const hoy = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

async function fotosDe(visitaId) {
  return (await byIndex('media', 'visitaId', visitaId)).sort((a, b) => a.creado - b.creado);
}

function verFoto(rec) {
  const url = URL.createObjectURL(rec.blob);
  const dlg = h('dialog.foto', {},
    h('img', { src: url, alt: rec.name, style: { width: '100%', borderRadius: '8px' } }),
    h('div.muted', {}, rec.name, rec.marcar ? ' · poniendo la marca…' : rec.uploaded ? ' · en Drive ✓' : ' · pendiente por subir'),
    h('div.row', {},
      rec.marcar ? null : h('button.btn.primary', { type: 'button', onclick: () => downloadBlob(rec.blob, rec.name) }, 'Descargar'),
      h('button.btn', { type: 'button', onclick: () => dlg.close() }, 'Cerrar')));
  dlg.addEventListener('close', () => { URL.revokeObjectURL(url); dlg.remove(); });
  document.body.append(dlg);
  dlg.showModal();
}

function thumb(rec) {
  const url = URL.createObjectURL(rec.blob);
  return h('figure', { onclick: () => verFoto(rec) },
    h('img', { src: url, alt: rec.name, onload: () => setTimeout(() => URL.revokeObjectURL(url), 1000) }),
    h('figcaption', {}, rec.marcar ? 'Poniendo marca…' : rec.uploaded ? 'En Drive ✓' : 'Por subir'));
}

/** List of visits + new visit form. */
async function lista(el) {
  setTitle('Cámara SDT', '#/sdt');
  const [visitas, media] = await Promise.all([all('visitas'), byIndex('media', 'visitaId')]);
  visitas.sort((a, b) => b.creado - a.creado);
  const sitio = h('input', { type: 'text', placeholder: 'Ej.: Torre Cerro Neiva', autocomplete: 'off' });
  const nota = h('input', { type: 'text', placeholder: 'Ticket u observación (opcional)', autocomplete: 'off' });
  const crear = async (ev) => {
    ev.preventDefault();
    if (!sitio.value.trim()) { toast('Escriba el sitio', 'rojo'); sitio.focus(); return; }
    const v = await saveVisita({ id: uuid(), sitio: sitio.value.trim(), nota: nota.value.trim(), fecha: hoy(), creado: Date.now() });
    syncSoon();
    location.hash = `#/sdt/camara/${v.id}`;
  };
  fill(el,
    h('form.card', { onsubmit: crear },
      h('h2', {}, 'Nueva visita'),
      field('Sitio *', sitio),
      field('Nota o ticket', nota),
      h('button.btn.primary.big', { type: 'submit' }, '📷 Empezar a tomar fotos')),
    h('section.card', {},
      h('h2', {}, 'Visitas en este celular'),
      visitas.length
        ? h('ul.list', {}, visitas.map((v) => {
          const fs = media.filter((m) => m.visitaId === v.id);
          const pend = fs.filter((m) => !m.uploaded).length;
          return h('li', { onclick: () => { location.hash = `#/sdt/camara/${v.id}`; } },
            h('div.grow', {}, h('b', {}, v.sitio), h('div.muted', {}, `${v.fecha} · ${fs.length} fotos${v.nota ? ' · ' + v.nota : ''}`)),
            h(`span.badge.${pend ? 'amarillo' : 'verde'}`, {}, pend ? `${pend} por subir` : 'En Drive'));
        }))
        : h('p.muted', {}, 'Todavía no hay visitas.')),
  );
}

/** One visit: take photos one after another; the stamp is added in the background. */
async function visita(el, id) {
  const v = await get('visitas', id);
  if (!v) { location.hash = '#/sdt/camara'; return; }
  setTitle(v.sitio, '#/sdt/camara');
  const figs = new Map();
  const thumbs = h('div.thumbs', {});
  const add = (rec) => { const f = thumb(rec); figs.set(rec.id, f); thumbs.append(f); };
  (await fotosDe(id)).forEach(add);

  // GPS only until a good fix, and again before each photo: always on, it heats the phone.
  let ultimo = null;
  const gps = h('div.muted', {}, '📍 Buscando ubicación…');
  const gpsBreve = ubicacionBreve((fix) => { ultimo = fix; gps.textContent = `📍 Ubicación lista (±${Math.round(fix.acc)} m)`; },
    { onError: (msg) => { if (!ultimo) gps.textContent = `📍 ${msg} Las fotos saldrán "sin ubicación".`; } });
  const stopGps = gpsBreve.stop;
  const offListo = onFotoLista((rec) => {
    const f = figs.get(rec.id);
    if (f) { const nf = thumb(rec); f.replaceWith(nf); figs.set(rec.id, nf); }
    syncSoon();
  });

  const boton = h('button.btn.primary.big', { type: 'button' }, '📷 Tomar foto');
  boton.onclick = async () => {
    boton.disabled = true;
    try {
      gpsBreve.refrescar();
      const file = await capturePhoto();
      if (!file) return;
      const fecha = new Date();
      const loc = ultimo && fecha - ultimo.t < GPS_FRESCO_MS ? { lat: ultimo.lat, lon: ultimo.lon, alt: ultimo.alt } : null;
      const rec = await addFotoCruda(v, file, visitaFotoName(v.sitio, fecha, figs.size + 1), { fecha: fecha.toISOString(), loc, lugar: v.sitio, nota: v.nota });
      add(rec);
      procesarPendientes();
    } catch (e) {
      console.error(e);
      toast(`No se pudo guardar la foto: ${e.message}`, 'rojo');
    } finally {
      boton.disabled = false;
    }
  };
  fill(el,
    h('section.card', {},
      h('div', {}, h('b', {}, v.sitio)),
      h('div.muted', {}, `${v.fecha}${v.nota ? ' · ' + v.nota : ''}`),
      gps),
    boton,
    h('section.card', {}, h('h2', {}, 'Fotos'),
      h('p.muted', {}, 'Puede tomar varias fotos seguidas: la marca (logo SDT, fecha, hora y coordenadas) se pone sola por detrás. Toque una foto para verla o descargarla.'),
      thumbs),
    h('a.btn', { href: '#/sdt/camara' }, 'Terminar visita'),
  );
  procesarPendientes();
  return () => { stopGps(); offListo(); };
}

export async function mount(el, { id } = {}) {
  return id ? visita(el, id) : lista(el);
}
