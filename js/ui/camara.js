// Cámara SDT: site visits where only photos are taken. Each photo gets the SDT stamp,
// a copy in the gallery (Android app) and is uploaded to Drive when there is signal.
import { h, fill, setTitle, field, toast, downloadBlob } from './components.js';
import { all, get, byIndex } from '../db.js';
import { uuid } from '../model.js';
import { saveVisita, addFotoVisita, visitaFotoName } from '../store.js';
import { getFix } from '../gps.js';
import { capturePhoto, resizeImage, sdtLines, stampSDT, loadLogo, reverseGeocode } from '../camera.js';
import { guardarEnGaleria } from '../galeria.js';
import { syncSoon } from '../sync.js';

const hoy = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

async function fotosDe(visitaId) {
  return (await byIndex('media', 'visitaId', visitaId)).sort((a, b) => a.creado - b.creado);
}

function verFoto(rec) {
  const url = URL.createObjectURL(rec.blob);
  const dlg = h('dialog.foto', {},
    h('img', { src: url, alt: rec.name, style: { width: '100%', borderRadius: '8px' } }),
    h('div.muted', {}, rec.name, rec.uploaded ? ' · en Drive ✓' : ' · pendiente por subir'),
    h('div.row', {},
      h('button.btn.primary', { type: 'button', onclick: () => downloadBlob(rec.blob, rec.name) }, 'Descargar'),
      h('button.btn', { type: 'button', onclick: () => dlg.close() }, 'Cerrar')));
  dlg.addEventListener('close', () => { URL.revokeObjectURL(url); dlg.remove(); });
  document.body.append(dlg);
  dlg.showModal();
}

function thumb(rec) {
  const url = URL.createObjectURL(rec.blob);
  return h('figure', { onclick: () => verFoto(rec) },
    h('img', { src: url, alt: rec.name, onload: () => setTimeout(() => URL.revokeObjectURL(url), 1000) }),
    h('figcaption', {}, rec.uploaded ? 'En Drive ✓' : 'Por subir'));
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

/** One visit: take photos one after another. */
async function visita(el, id) {
  const v = await get('visitas', id);
  if (!v) { location.hash = '#/sdt/camara'; return; }
  setTitle(v.sitio, '#/sdt/camara');
  const thumbs = h('div.thumbs', {}, (await fotosDe(id)).map(thumb));
  const estado = h('div.muted', { hidden: true });
  const boton = h('button.btn.primary.big', { type: 'button' }, '📷 Tomar foto');
  boton.onclick = async () => {
    boton.disabled = true;
    estado.hidden = false;
    try {
      estado.textContent = 'Buscando ubicación…';
      const fixP = getFix({ timeoutMs: 15000 }).catch(() => null);
      const file = await capturePhoto();
      if (!file) return;
      estado.textContent = 'Procesando foto…';
      const fecha = new Date();
      const loc = await fixP;
      const lugarOSM = loc ? await reverseGeocode(loc.lat, loc.lon) : null;
      const blob = await stampSDT(await resizeImage(file, 1600, 0.85),
        sdtLines({ fecha, loc, lugar: v.sitio, extra: [v.nota, lugarOSM] }), { logo: await loadLogo() });
      const nombre = visitaFotoName(v.sitio, fecha);
      const rec = await addFotoVisita(v, blob, nombre);
      guardarEnGaleria(blob, nombre);
      thumbs.append(thumb(rec));
      if (!loc) toast('Foto guardada sin ubicación (el GPS no respondió).');
      syncSoon();
    } catch (e) {
      console.error(e);
      toast(`No se pudo guardar la foto: ${e.message}`, 'rojo');
    } finally {
      boton.disabled = false;
      estado.hidden = true;
    }
  };
  fill(el,
    h('section.card', {},
      h('div', {}, h('b', {}, v.sitio)),
      h('div.muted', {}, `${v.fecha}${v.nota ? ' · ' + v.nota : ''}`)),
    boton,
    estado,
    h('section.card', {}, h('h2', {}, 'Fotos'), h('p.muted', {}, 'Toque una foto para verla o descargarla. Llevan logo SDT, fecha, hora y coordenadas.'), thumbs),
    h('a.btn', { href: '#/sdt/camara' }, 'Terminar visita'),
  );
}

export async function mount(el, { id } = {}) {
  return id ? visita(el, id) : lista(el);
}
