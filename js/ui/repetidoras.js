// Mantenimiento de repetidoras: list of visits, new visit, and one visit with its repeaters.
import { h, fill, setTitle, field, toast } from './components.js';
import { all, get, put, byIndex } from '../db.js';
import { nuevaVisitaRep, nuevaRepetidora, estadoRep } from '../repetidoras/modelo.js';
import { saveVisitaRep } from '../store.js';
import { api, syncSoon } from '../sync.js';
import { perfil } from '../perfil.js';

const BASE = '#/sdt/repetidoras';
const hoy = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const p2 = (n) => String(n).padStart(2, '0');

/** Brings a visit saved in Drive to this device (visit, repeaters, and its files as already uploaded). */
export async function traerVisitaRep(id, apiFn = api) {
  const r = await apiFn('getVisitaRep', { id });
  // A local edit still waiting to upload is newer than Drive's copy: keep it.
  if (await get('queue', `visitaRep:${id}`)) r.visita = await get('visitasRep', id) || r.visita;
  else await put('visitasRep', r.visita);
  for (const rep of r.repetidoras || []) if (!(await get('repetidoras', rep.id))) await put('repetidoras', rep);
  // A template uploaded from another device (e.g. the computer) is added to the repeater here.
  for (const a of (r.archivos || []).filter((x) => x.kind === 'plantilla')) {
    const local = await get('repetidoras', a.repetidoraId);
    if (local && local.plantilla?.mediaId !== a.mediaId && !(local.plantilla && !(await get('media', local.plantilla.mediaId))?.uploaded)) {
      local.plantilla = { mediaId: a.mediaId, nombre: a.name, subida: a.fecha || new Date().toISOString() };
      await put('repetidoras', local);
    }
  }
  for (const a of r.archivos || []) {
    if (await get('media', a.mediaId)) continue;
    const rep = (r.repetidoras || []).find((x) => x.id === a.repetidoraId);
    const uso = a.kind === 'plantilla' ? 'plantilla' : Object.keys(rep?.fotos || {}).find((u) => rep.fotos[u] === a.mediaId) || '';
    await put('media', { id: a.mediaId, visitaRepId: id, repetidoraId: a.repetidoraId, repetidoraNumero: rep?.numero, uso, testId: null, pointId: null, kind: a.kind, name: a.name, driveId: a.driveId, url: a.url, uploaded: true, creado: 0 });
  }
  return r.visita;
}

function badge(rep, guardado) {
  const e = estadoRep(rep, guardado);
  return h(`span.badge.${e.color}`, {}, e.texto);
}

/** Header fields of a visit (new or existing). */
async function encabezado(v, alGuardar) {
  const nombreTecnico = (await perfil())?.usuario?.nombre || '';
  const cliente = h('input', { type: 'text', value: v?.cliente || '', placeholder: 'Ej.: HOCOL', autocomplete: 'off' });
  const sitio = h('input', { type: 'text', value: v?.sitio || '', placeholder: 'Ej.: Cerro Purificación', autocomplete: 'off' });
  const fecha = h('input', { type: 'date', value: v?.fecha || hoy() });
  const tecnico = h('input', { type: 'text', value: v?.tecnico ?? nombreTecnico, autocomplete: 'off' });
  const obs = h('textarea', { rows: 3 }, v?.observaciones || '');
  const enviar = async (ev) => {
    ev.preventDefault();
    if (!cliente.value.trim()) { toast('Escriba el cliente', 'rojo'); cliente.focus(); return; }
    if (!sitio.value.trim()) { toast('Escriba el sitio', 'rojo'); sitio.focus(); return; }
    const datos = { cliente: cliente.value.trim(), sitio: sitio.value.trim(), fecha: fecha.value || hoy(), tecnico: tecnico.value.trim(), observaciones: obs.value.trim() };
    const visita = v ? Object.assign(v, datos) : nuevaVisitaRep(datos);
    await saveVisitaRep(visita);
    syncSoon();
    alGuardar(visita);
  };
  return h('form.card', { onsubmit: enviar },
    h('h2', {}, v ? 'Datos de la visita' : 'Nueva visita'),
    h('div.row', {}, field('Cliente *', cliente), field('Sitio *', sitio)),
    h('div.row', {}, field('Fecha', fecha), field('Técnico', tecnico)),
    field('Observaciones', obs),
    h('button.btn.primary', { type: 'submit' }, v ? 'Guardar datos' : 'Crear visita'));
}

async function lista(el) {
  setTitle('Mantenimiento de repetidoras', '#/sdt');
  const [visitas, reps] = await Promise.all([all('visitasRep'), all('repetidoras')]);
  visitas.sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)) || (b.creado || 0) - (a.creado || 0));
  const enDrive = h('section.card', {}, h('h2', {}, 'En Google Drive'), h('p.muted', {}, 'Cargando…'));
  const plural = (n) => `${n} repetidora${n === 1 ? '' : 's'}`;
  fill(el,
    h('a.btn.primary.big', { href: `${BASE}/nueva` }, '🗼 Nueva visita'),
    h('section.card', {}, h('h2', {}, 'Visitas en este equipo'),
      visitas.length
        ? h('ul.list', {}, visitas.map((v) => {
          const n = reps.filter((r) => r.visitaRepId === v.id).length;
          return h('li', { onclick: () => { location.hash = `${BASE}/${v.id}`; } },
            h('div.grow', {}, h('b', {}, `${v.cliente} – ${v.sitio}`), h('div.muted', {}, `${v.fecha} · ${plural(n)}${v.tecnico ? ' · ' + v.tecnico : ''}`)));
        }))
        : h('p.muted', {}, 'Todavía no hay visitas en este equipo.')),
    enDrive);
  try {
    const r = await api('getVisitasRep');
    const locales = new Set(visitas.map((v) => v.id));
    const otras = (r.visitas || []).filter((v) => !locales.has(v.id));
    enDrive.replaceChildren(h('h2', {}, 'En Google Drive'), otras.length
      ? h('ul.list', {}, otras.map((v) => h('li', { onclick: async () => {
        try { await traerVisitaRep(v.id); location.hash = `${BASE}/${v.id}`; } catch (e) { toast(e.message, 'rojo'); }
      } }, h('div.grow', {}, h('b', {}, `${v.cliente} – ${v.sitio}`), h('div.muted', {}, `${v.fecha} · ${plural(Number(v.repetidoras) || 0)}${v.tecnico ? ' · ' + v.tecnico : ''}`)))))
      : h('p.muted', {}, 'No hay otras visitas en Drive.'));
  } catch (e) {
    enDrive.replaceChildren(h('h2', {}, 'En Google Drive'), h('p.muted', {}, e.message));
  }
}

async function visita(el, id) {
  let v = await get('visitasRep', id);
  if (!v) {
    try { v = await traerVisitaRep(id); } catch { location.hash = BASE; return; }
  } else if (navigator.onLine) {
    // Bring templates uploaded from another device, without delaying the screen much.
    try { v = await Promise.race([traerVisitaRep(id), new Promise((_, no) => setTimeout(() => no(new Error('lento')), 4000))]); } catch { /* offline or slow */ }
  }
  setTitle(`${v.cliente} – ${v.sitio}`, BASE);
  const reps = (await byIndex('repetidoras', 'visitaRepId', id)).sort((a, b) => a.numero - b.numero);
  const enCola = new Set((await all('queue')).map((q) => q.id));
  const agregar = async () => {
    const r = nuevaRepetidora(id, Math.max(0, ...reps.map((x) => x.numero || 0)) + 1);
    await put('repetidoras', r); // draft on this device until it is saved complete
    location.hash = `${BASE}/${id}/rep/${r.id}`;
  };
  const informes = h('div.row', { id: 'informes-repetidoras' });
  fill(el,
    await encabezado(v, () => toast('Datos de la visita guardados', 'verde')),
    h('section.card', {}, h('h2', {}, `Repetidoras (${reps.length})`),
      reps.length
        ? h('ul.list', {}, reps.map((r) => h('li', { onclick: () => { location.hash = `${BASE}/${id}/rep/${r.id}`; } },
          h('div.grow', {}, h('b', {}, `Repetidora ${p2(r.numero)}`), h('div.muted', {}, [r.datos?.modelo, r.datos?.serie && `S/N ${r.datos.serie}`].filter(Boolean).join(' · ') || 'Sin datos todavía')),
          badge(r, r.actualizado || enCola.has(`repetidora:${r.id}`)))))
        : h('p.muted', {}, 'Agregue la repetidora.'),
      h('button.btn.primary', { type: 'button', onclick: agregar, style: { marginTop: '8px' } }, '+ Agregar repetidora')),
    informes);
  import('./repetidorasInforme.js').then((m) => m.attach?.({ el: informes, visita: v, repetidoras: reps })).catch(() => {});
}

export async function mount(el, { id, vista } = {}) {
  if (vista === 'nueva') {
    setTitle('Nueva visita', BASE);
    fill(el, await encabezado(null, (v) => { location.hash = `${BASE}/${v.id}`; }));
    return;
  }
  return id ? visita(el, id) : lista(el);
}
