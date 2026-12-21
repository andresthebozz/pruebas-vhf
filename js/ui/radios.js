// Mantenimiento de radios: list of visits, new visit, and one visit with its radios.
import { h, fill, setTitle, field, toast } from './components.js';
import { all, get, put, byIndex } from '../db.js';
import { nuevaRevision, nuevoRadio, estadoRadio as estado } from '../radios/modelo.js';
import { saveRevision } from '../store.js';
import { api, syncSoon } from '../sync.js';
import { perfil } from '../perfil.js';

const hoy = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const p2 = (n) => String(n).padStart(2, '0');

/** Brings a visit saved in Drive to this device (visit, radios, and its files as already uploaded). */
export async function traerRevision(id, apiFn = api) {
  const r = await apiFn('getRevision', { id });
  // A local edit still waiting to upload is newer than Drive's copy: keep it.
  if (await get('queue', `revision:${id}`)) r.revision = await get('revisiones', id) || r.revision;
  else await put('revisiones', r.revision);
  for (const radio of r.radios || []) if (!(await get('radios', radio.id))) await put('radios', radio);
  // A template uploaded from another device (e.g. the computer) is added to the radio here.
  for (const a of (r.archivos || []).filter((x) => x.kind === 'plantilla')) {
    const local = await get('radios', a.radioId);
    if (local && local.plantilla?.mediaId !== a.mediaId && !(local.plantilla && !(await get('media', local.plantilla.mediaId))?.uploaded)) {
      local.plantilla = { mediaId: a.mediaId, nombre: a.name, subida: a.fecha || new Date().toISOString() };
      await put('radios', local);
    }
  }
  for (const a of r.archivos || []) {
    if (await get('media', a.mediaId)) continue;
    const radio = (r.radios || []).find((x) => x.id === a.radioId);
    await put('media', { id: a.mediaId, revisionId: id, radioId: a.radioId, radioNumero: radio?.numero, uso: a.kind === 'plantilla' ? 'plantilla' : Object.keys(radio?.fotos || {}).find((u) => radio.fotos[u] === a.mediaId) || '', testId: null, pointId: null, kind: a.kind, name: a.name, driveId: a.driveId, url: a.url, uploaded: true, creado: 0 });
  }
  return r.revision;
}

function estadoRadio(radio, guardado) {
  const e = estado(radio, guardado);
  return h(`span.badge.${e.color}`, {}, e.texto);
}

/** Header fields of a visit (new or existing). */
async function encabezado(v, alGuardar) {
  const nombreTecnico = (await perfil())?.usuario?.nombre || '';
  const cliente = h('input', { type: 'text', value: v?.cliente || '', placeholder: 'Ej.: HOCOL', autocomplete: 'off' });
  const sitio = h('input', { type: 'text', value: v?.sitio || '', placeholder: 'Ej.: Bodega Saldaña', autocomplete: 'off' });
  const fecha = h('input', { type: 'date', value: v?.fecha || hoy() });
  const tecnico = h('input', { type: 'text', value: v?.tecnico ?? nombreTecnico, autocomplete: 'off' });
  const obs = h('textarea', { rows: 3 }, v?.observaciones || '');
  const enviar = async (ev) => {
    ev.preventDefault();
    if (!cliente.value.trim()) { toast('Escriba el cliente', 'rojo'); cliente.focus(); return; }
    if (!sitio.value.trim()) { toast('Escriba el sitio', 'rojo'); sitio.focus(); return; }
    const datos = { cliente: cliente.value.trim(), sitio: sitio.value.trim(), fecha: fecha.value || hoy(), tecnico: tecnico.value.trim(), observaciones: obs.value.trim() };
    const rev = v ? Object.assign(v, datos) : nuevaRevision(datos);
    await saveRevision(rev);
    syncSoon();
    alGuardar(rev);
  };
  return h('form.card', { onsubmit: enviar },
    h('h2', {}, v ? 'Datos de la visita' : 'Nueva visita'),
    h('div.row', {}, field('Cliente *', cliente), field('Sitio *', sitio)),
    h('div.row', {}, field('Fecha', fecha), field('Técnico', tecnico)),
    field('Observaciones', obs),
    h('button.btn.primary', { type: 'submit' }, v ? 'Guardar datos' : 'Crear visita'));
}

async function lista(el) {
  setTitle('Mantenimiento de radios', '#/sdt');
  const [revisiones, radios] = await Promise.all([all('revisiones'), all('radios')]);
  revisiones.sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)) || (b.creado || 0) - (a.creado || 0));
  const enDrive = h('section.card', {}, h('h2', {}, 'En Google Drive'), h('p.muted', {}, 'Cargando…'));
  fill(el,
    h('a.btn.primary.big', { href: '#/sdt/radios/nueva' }, '📻 Nueva visita'),
    h('section.card', {}, h('h2', {}, 'Visitas en este equipo'),
      revisiones.length
        ? h('ul.list', {}, revisiones.map((v) => {
          const n = radios.filter((r) => r.revisionId === v.id).length;
          return h('li', { onclick: () => { location.hash = `#/sdt/radios/${v.id}`; } },
            h('div.grow', {}, h('b', {}, `${v.cliente} – ${v.sitio}`), h('div.muted', {}, `${v.fecha} · ${n} radio${n === 1 ? '' : 's'}${v.tecnico ? ' · ' + v.tecnico : ''}`)));
        }))
        : h('p.muted', {}, 'Todavía no hay visitas en este equipo.')),
    enDrive);
  try {
    const r = await api('getRevisiones');
    const locales = new Set(revisiones.map((v) => v.id));
    const otras = (r.revisiones || []).filter((v) => !locales.has(v.id));
    enDrive.replaceChildren(h('h2', {}, 'En Google Drive'), otras.length
      ? h('ul.list', {}, otras.map((v) => h('li', { onclick: async () => {
        try { await traerRevision(v.id); location.hash = `#/sdt/radios/${v.id}`; } catch (e) { toast(e.message, 'rojo'); }
      } }, h('div.grow', {}, h('b', {}, `${v.cliente} – ${v.sitio}`), h('div.muted', {}, `${v.fecha} · ${v.radios || 0} radios${v.tecnico ? ' · ' + v.tecnico : ''}`)))))
      : h('p.muted', {}, 'No hay otras visitas en Drive.'));
  } catch (e) {
    enDrive.replaceChildren(h('h2', {}, 'En Google Drive'), h('p.muted', {}, e.message));
  }
}

async function revision(el, id) {
  let v = await get('revisiones', id);
  if (!v) {
    try { v = await traerRevision(id); } catch { location.hash = '#/sdt/radios'; return; }
  } else if (navigator.onLine) {
    // Bring templates uploaded from another device; quietly, without delaying the screen much.
    try { v = await Promise.race([traerRevision(id), new Promise((_, no) => setTimeout(() => no(new Error('lento')), 4000))]); } catch { /* offline or slow: local copy */ }
  }
  setTitle(`${v.cliente} – ${v.sitio}`, '#/sdt/radios');
  const radios = (await byIndex('radios', 'revisionId', id)).sort((a, b) => a.numero - b.numero);
  const enCola = new Set((await all('queue')).map((q) => q.id));
  const agregar = async () => {
    const r = nuevoRadio(id, Math.max(0, ...radios.map((x) => x.numero || 0)) + 1);
    await put('radios', r); // draft on this device until it is saved complete
    location.hash = `#/sdt/radios/${id}/radio/${r.id}`;
  };
  const informes = h('div.row', { id: 'informes-radios' });
  fill(el,
    await encabezado(v, () => toast('Datos de la visita guardados', 'verde')),
    h('section.card', {}, h('h2', {}, `Radios (${radios.length})`),
      radios.length
        ? h('ul.list', {}, radios.map((r) => h('li', { onclick: () => { location.hash = `#/sdt/radios/${id}/radio/${r.id}`; } },
          h('div.grow', {}, h('b', {}, `Radio ${p2(r.numero)}`), h('div.muted', {}, [r.datos?.usuario, r.datos?.serie && `S/N ${r.datos.serie}`].filter(Boolean).join(' · ') || 'Sin datos todavía')),
          estadoRadio(r, r.actualizado || enCola.has(`radio:${r.id}`)))))
        : h('p.muted', {}, 'Agregue el primer radio.'),
      h('button.btn.primary', { type: 'button', onclick: agregar, style: { marginTop: '8px' } }, '+ Agregar radio')),
    informes);
  import('./radiosInforme.js').then((m) => m.attach?.({ el: informes, revision: v, radios })).catch(() => {});
}

export async function mount(el, { id, vista } = {}) {
  if (vista === 'nueva') {
    setTitle('Nueva visita', '#/sdt/radios');
    fill(el, await encabezado(null, (rev) => { location.hash = `#/sdt/radios/${rev.id}`; }));
    return;
  }
  return id ? revision(el, id) : lista(el);
}
