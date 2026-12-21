// Inventario: equipos (ACTIVOS de AppSheet) con buscador, ingreso, productos, bodegas,
// egreso / instalación / retiro con fotos marcadas y GPS, historial y mapa de instalados.
// ADMINISTRADOR y JEFE_DE_BODEGA escriben; COORDINADOR solo ve.
import { h, fill, setTitle, field, toast } from './components.js';
import { uuid } from '../model.js';
import { saveRegistro, addFotoRegistro } from '../store.js';
import { capturePhoto } from '../camera.js';
import { procesarPendientes } from '../marcador.js';
import { syncSoon } from '../sync.js';
import { perfil, puede } from '../perfil.js';
import { traerRegistros } from '../registros.js';
import { isoFecha, textoFoto } from '../jornadas.js';
import {
  CATEGORIAS, TIPOS_CONTROL, UNIDADES, CONDICIONES, ESTADOS, UBICACION, MOVIMIENTOS,
  nombreProducto, validarProducto, validarActivo, nombreEquipo, aplicarMovimiento,
} from '../inventario.js';
import { fotosDe, miniatura, gpsVivo } from './fotos.js';

const limpio = (s) => String(s || '').replace(/[\\/:*?"<>|]/g, '-').trim();
const sinId = (o) => { const c = { ...o }; delete c.key; delete c.tabla; delete c._archivos; delete c.actualizado; return c; };
const select = (opciones, valor, attrs = {}) => {
  const s = h('select', attrs, opciones.map((o) => (Array.isArray(o) ? h('option', { value: o[0] }, o[1]) : h('option', { value: o }, o))));
  if (valor != null) s.value = valor;
  return s;
};
const colorUbic = (u) => (u === UBICACION.INSTALADO ? 'verde' : u === UBICACION.FUERA ? 'amarillo' : '');
const volver = (hash) => { location.hash = hash; };

/** Photos taken in a form, kept in memory until the record is saved. */
function capturador(titulo, gps) {
  const fotos = [];
  const thumbs = h('div.thumbs', {});
  const boton = h('button.btn', { type: 'button' }, `📷 ${titulo}`);
  boton.onclick = async () => {
    gps?.refrescar?.();
    const file = await capturePhoto();
    if (!file) return;
    const fecha = new Date();
    fotos.push({ file, fecha, loc: gps ? gps.loc(fecha) : null });
    const url = URL.createObjectURL(file);
    thumbs.append(h('figure', {}, h('img', { src: url, alt: titulo }), h('figcaption', {}, titulo)));
  };
  return { el: h('div', {}, boton, thumbs), fotos };
}

async function guardarFotos(owner, cap, nombre, extra) {
  let n = 0;
  for (const f of cap.fotos) {
    n++;
    await addFotoRegistro(owner, f.file, `${nombre}${cap.fotos.length > 1 ? ` (${n})` : ''}.jpg`, { fecha: f.fecha.toISOString(), loc: f.loc, lugar: '', extra });
  }
  if (n) procesarPendientes();
}

async function cargar() {
  const [productos, activos, bodegas, movimientos] = await Promise.all(['Productos', 'Activos', 'Bodegas', 'Movimientos'].map((t) => traerRegistros(t)));
  productos.sort((a, b) => String(a.nombre).localeCompare(b.nombre));
  bodegas.sort((a, b) => String(a.nombre).localeCompare(b.nombre));
  return { productos, activos, bodegas, movimientos };
}

// ---------- Lista de equipos ----------
function lista(el, d, editar) {
  setTitle('Inventario', '#/sdt');
  const buscar = h('input', { type: 'search', placeholder: 'Buscar por serial, MAC, producto o sitio', autocomplete: 'off' });
  const filtro = select([['', 'Todos'], ...Object.values(UBICACION)], '');
  const ul = h('ul.list', {});
  const pinta = () => {
    const q = buscar.value.trim().toLowerCase();
    const rows = d.activos
      .map((a) => ({ a, nombre: nombreEquipo(a, d.productos) }))
      .filter(({ a, nombre }) => (!filtro.value || a.ubicacion === filtro.value)
        && (!q || [nombre, a.serial, a.mac, a.sitio, a.observaciones].some((x) => String(x || '').toLowerCase().includes(q))))
      .sort((x, y) => x.nombre.localeCompare(y.nombre));
    fill(ul, rows.length ? rows.map(({ a, nombre }) => h('li', { onclick: () => volver(`#/sdt/inventario/equipo/${a.id}`) },
      h('div.grow', {}, h('b', {}, nombre), h('div.muted', {}, [a.mac && `MAC ${a.mac}`, a.estado, a.sitio].filter(Boolean).join(' · '))),
      h(`span.badge.${colorUbic(a.ubicacion)}`, {}, a.ubicacion || UBICACION.BODEGA))) : h('li.muted', {}, 'No hay equipos con ese filtro.'));
  };
  buscar.oninput = pinta;
  filtro.onchange = pinta;
  pinta();
  const cuenta = (u) => d.activos.filter((a) => (a.ubicacion || UBICACION.BODEGA) === u).length;
  fill(el,
    h('section.card', {}, h('div.row', {},
      ...Object.values(UBICACION).map((u) => h('div', {}, h('div.muted', {}, u), h('b', {}, String(cuenta(u))))))),
    editar ? h('a.btn.primary.big', { href: '#/sdt/inventario/ingreso' }, '➕ Ingreso de equipo') : null,
    h('section.card', {}, h('h2', {}, `Equipos · ${d.activos.length}`), h('div.row', {}, field('Buscar', buscar), field('Ubicación', filtro)), ul),
    h('div.row', {},
      h('a.btn', { href: '#/sdt/inventario/productos' }, '🏷️ Productos'),
      h('a.btn', { href: '#/sdt/inventario/bodegas' }, '🏬 Bodegas'),
      h('a.btn', { href: '#/sdt/inventario/mapa' }, '🗺️ Mapa de instalados')),
  );
}

// ---------- Detalle de un equipo ----------
async function equipo(el, d, id, editar) {
  const a = d.activos.find((x) => x.id === id);
  if (!a) { volver('#/sdt/inventario'); return; }
  const nombre = nombreEquipo(a, d.productos);
  setTitle(a.serial || 'Equipo', '#/sdt/inventario');
  const bodega = d.bodegas.find((b) => b.id === a.bodega);
  const movs = d.movimientos.filter((m) => m.activoId === a.id).sort((x, y) => String(y.fecha + y.creado).localeCompare(x.fecha + x.creado));
  const fotos = await fotosDe('Activos', a);
  const fotosMov = [];
  for (const m of movs) fotosMov.push(...(await fotosDe('Movimientos', m)).map((f) => ({ f, m })));
  const dato = (k, v) => (v ? h('li', {}, h('div.grow.muted', {}, k), h('b', {}, String(v))) : null);
  const accion = (tipo, txt) => h('a.btn', { href: `#/sdt/inventario/mov/${a.id}?${tipo}` }, txt);
  const ubic = a.ubicacion || UBICACION.BODEGA;
  fill(el,
    h('section.card', {},
      h('h2', {}, nombre), h(`span.badge.${colorUbic(ubic)}`, {}, ubic),
      h('ul.list', {}, dato('Serial', a.serial), dato('MAC', a.mac), dato('Condición', a.condicion), dato('Estado', a.estado),
        dato('Bodega', bodega?.nombre || a.bodegaNombre), dato('Sitio', a.sitio), dato('Fecha de ingreso', a.fechaIngreso),
        dato('Registrado por', a.registradoPorNombre), dato('Observaciones', a.observaciones),
        a.lat != null ? dato('Coordenadas', `${Number(a.lat).toFixed(6)}, ${Number(a.lon).toFixed(6)}`) : null),
      fotos.length ? h('div.thumbs', {}, fotos.map((f) => miniatura(f, f.name.replace(/\.jpg$/, '')))) : h('p.muted', {}, 'Sin fotos.')),
    editar ? h('div.row', {},
      ubic !== UBICACION.INSTALADO ? accion('EGRESO', '📤 Egreso') : null,
      ubic !== UBICACION.INSTALADO ? accion('INSTALACION', '📍 Instalación') : null,
      ubic !== UBICACION.BODEGA ? accion('RETIRO', '↩️ Retiro / devolución') : null,
      h('a.btn', { href: `#/sdt/inventario/ingreso/${a.id}` }, '✏️ Editar')) : null,
    h('section.card', {}, h('h2', {}, 'Historial'),
      movs.length ? h('ul.list', {}, movs.map((m) => h('li', {},
        h('div.grow', {}, h('b', {}, `${m.fecha} · ${MOVIMIENTOS[m.tipo] || m.tipo}`),
          h('div.muted', {}, [m.destino, m.recibe && `Recibe ${m.recibe}`, m.ticket && `Ticket ${m.ticket}`, m.motivo, m.observaciones, m.usuario].filter(Boolean).join(' · ')))))) : h('p.muted', {}, 'Sin movimientos.'),
      fotosMov.length ? h('div.thumbs', {}, fotosMov.map(({ f, m }) => miniatura(f, `${m.fecha} ${MOVIMIENTOS[m.tipo] || ''}`))) : null),
  );
}

// ---------- Ingreso / edición de un equipo ----------
function ingreso(el, d, id, p) {
  const prev = id ? d.activos.find((x) => x.id === id) : null;
  setTitle(prev ? 'Editar equipo' : 'Ingreso de equipo', prev ? `#/sdt/inventario/equipo/${id}` : '#/sdt/inventario');
  if (!d.productos.length) {
    fill(el, h('div.banner.amarillo', {}, 'Primero cree el producto (marca y modelo) en el catálogo.'), h('a.btn.primary', { href: '#/sdt/inventario/productos' }, 'Ir a Productos'));
    return;
  }
  const admin = puede(p, 'admin');
  const misBodegas = admin ? d.bodegas : d.bodegas.filter((b) => b.jefe === p.usuario.id);
  const bodegasOk = misBodegas.length ? misBodegas : d.bodegas;
  const producto = select([['', 'Elija…'], ...d.productos.filter((x) => x.activo !== false || x.id === prev?.producto).map((x) => [x.id, x.nombre])], prev?.producto || '');
  const serial = h('input', { type: 'text', value: prev?.serial || '', autocomplete: 'off', autocapitalize: 'characters' });
  const mac = h('input', { type: 'text', value: prev?.mac || '', autocomplete: 'off', autocapitalize: 'characters' });
  const condicion = select(CONDICIONES, prev?.condicion || 'NUEVO');
  const estado = select(ESTADOS, prev?.estado || 'Bueno');
  const bodega = select(bodegasOk.length ? bodegasOk.map((b) => [b.id, b.nombre]) : [['', 'Sin bodegas']], prev?.bodega || bodegasOk[0]?.id || '');
  const obs = h('textarea', { rows: 3 }, prev?.observaciones || '');
  const gpsTxt = h('div.muted', {}, '📍 Buscando ubicación…');
  const gps = gpsVivo(gpsTxt);
  const fotoEq = capturador('Foto del equipo', gps);
  const fotoEt = capturador('Foto de la etiqueta / serial', gps);
  const guardar = async (ev) => {
    ev.preventDefault();
    const btn = ev.submitter;
    if (btn) btn.disabled = true;
    try {
      const prod = d.productos.find((x) => x.id === producto.value);
      const b = d.bodegas.find((x) => x.id === bodega.value);
      const a = {
        ...(prev ? sinId(prev) : { id: `ACT-${uuid()}`, ubicacion: UBICACION.BODEGA, fechaIngreso: isoFecha(new Date()), registradoPor: p.usuario.id, registradoPorNombre: p.usuario.nombre }),
        producto: producto.value, productoNombre: prod?.nombre || '', serial: serial.value.trim().toUpperCase(), mac: mac.value.trim().toUpperCase(),
        condicion: condicion.value, estado: estado.value, bodega: bodega.value, bodegaNombre: b?.nombre || '', observaciones: obs.value.trim(),
      };
      validarActivo(a, d.activos);
      a.equipo = nombreEquipo(a, d.productos);
      await saveRegistro('Activos', a);
      if (!prev) {
        await saveRegistro('Movimientos', { id: `MOV-${uuid()}`, tipo: 'INGRESO', fecha: a.fechaIngreso, activoId: a.id, equipo: a.equipo, destino: a.bodegaNombre, usuario: p.usuario.nombre, creado: Date.now() });
      }
      const base = limpio(a.serial || a.id);
      await guardarFotos({ tabla: 'Activos', id: a.id }, fotoEq, `${base} Equipo`, [a.equipo]);
      await guardarFotos({ tabla: 'Activos', id: a.id }, fotoEt, `${base} Etiqueta`, [a.equipo]);
      syncSoon();
      toast(prev ? 'Equipo actualizado ✓' : 'Equipo ingresado ✓', 'verde');
      volver(`#/sdt/inventario/equipo/${a.id}`);
    } catch (e) {
      toast(e.message, 'rojo');
    } finally {
      if (btn) btn.disabled = false;
    }
  };
  fill(el, h('form.card', { onsubmit: guardar },
    field('Producto *', producto, h('a', { href: '#/sdt/inventario/productos' }, '¿No está? Créelo en Productos')),
    field('Serial', serial, 'No se puede repetir'),
    field('MAC', mac),
    h('div.row', {}, field('Condición', condicion), field('Estado', estado)),
    field('Bodega', bodega),
    field('Observaciones', obs),
    gpsTxt, fotoEq.el, fotoEt.el,
    h('button.btn.primary.big', { type: 'submit' }, 'Guardar')));
  return () => gps.stop();
}

// ---------- Egreso / instalación / retiro ----------
function movimiento(el, d, activoId, tipo, p) {
  const a = d.activos.find((x) => x.id === activoId);
  if (!a || !MOVIMIENTOS[tipo]) { volver('#/sdt/inventario'); return; }
  const nombre = nombreEquipo(a, d.productos);
  setTitle(MOVIMIENTOS[tipo], `#/sdt/inventario/equipo/${a.id}`);
  const fecha = h('input', { type: 'date', value: isoFecha(new Date()) });
  const ticket = h('input', { type: 'text', autocomplete: 'off' });
  const destino = h('input', { type: 'text', autocomplete: 'off', value: tipo === 'RETIRO' ? a.sitio || '' : '' });
  const recibe = h('input', { type: 'text', autocomplete: 'off' });
  const motivo = h('input', { type: 'text', autocomplete: 'off' });
  const obs = h('textarea', { rows: 3 });
  const gpsTxt = h('div.muted', {}, '📍 Buscando ubicación…');
  const gps = gpsVivo(gpsTxt);
  const fotos = capturador('Tomar foto', gps);
  const guardar = async (ev) => {
    ev.preventDefault();
    const btn = ev.submitter;
    if (btn) btn.disabled = true;
    try {
      if (tipo !== 'RETIRO' && !destino.value.trim()) throw new Error(tipo === 'INSTALACION' ? 'Escriba el sitio o cliente.' : 'Escriba el destino.');
      const loc = gps.loc(new Date()) || fotos.fotos.find((f) => f.loc)?.loc || null;
      if (tipo === 'INSTALACION' && !loc && !confirm('No hay ubicación GPS. ¿Guardar la instalación sin coordenadas?')) return;
      const m = {
        id: `MOV-${uuid()}`, tipo, fecha: fecha.value, activoId: a.id, equipo: nombre, ticket: ticket.value.trim(), destino: destino.value.trim(),
        recibe: recibe.value.trim(), motivo: motivo.value.trim(), observaciones: obs.value.trim(), usuario: p.usuario.nombre,
        lat: tipo === 'INSTALACION' && loc ? loc.lat : null, lon: tipo === 'INSTALACION' && loc ? loc.lon : null, creado: Date.now(),
      };
      const nuevo = aplicarMovimiento(sinId(a), m);
      await saveRegistro('Movimientos', m);
      await saveRegistro('Activos', nuevo);
      await guardarFotos({ tabla: 'Movimientos', id: m.id }, fotos, `${textoFoto(m.fecha, MOVIMIENTOS[tipo]).replace(/\//g, '-')} ${limpio(a.serial || a.id)}`,
        [nombre, `${MOVIMIENTOS[tipo]}${m.destino ? ': ' + m.destino : ''}`, m.ticket && `Ticket ${m.ticket}`]);
      syncSoon();
      toast(`${MOVIMIENTOS[tipo]} registrado ✓`, 'verde');
      volver(`#/sdt/inventario/equipo/${a.id}`);
    } catch (e) {
      toast(e.message, 'rojo');
    } finally {
      if (btn) btn.disabled = false;
    }
  };
  fill(el,
    h('section.card', {}, h('b', {}, nombre), h('div.muted', {}, `${a.ubicacion || UBICACION.BODEGA}${a.sitio ? ' · ' + a.sitio : ''}`)),
    h('form.card', { onsubmit: guardar },
      field('Fecha', fecha),
      field('Ticket', ticket),
      tipo !== 'RETIRO' ? field(tipo === 'INSTALACION' ? 'Sitio o cliente *' : 'Destino *', destino) : field('Retirado de', destino),
      tipo === 'EGRESO' ? field('Quién lo recibe', recibe) : null,
      tipo !== 'INSTALACION' ? field('Motivo', motivo) : null,
      field('Observaciones', obs),
      gpsTxt, fotos.el,
      h('button.btn.primary.big', { type: 'submit' }, `Guardar ${MOVIMIENTOS[tipo].toLowerCase()}`)));
  return () => gps.stop();
}

// ---------- Productos ----------
function productos(el, d, id, editar) {
  setTitle('Productos', '#/sdt/inventario');
  const prev = id ? d.productos.find((x) => x.id === id) : null;
  const cuenta = (pid) => d.activos.filter((a) => a.producto === pid).length;
  const listaEl = h('section.card', {}, h('h2', {}, `Catálogo · ${d.productos.length}`),
    d.productos.length ? h('ul.list', {}, d.productos.map((x) => h('li', { onclick: () => editar && volver(`#/sdt/inventario/productos/${x.id}`) },
      h('div.grow', {}, h('b', {}, x.nombre), h('div.muted', {}, [x.tipoControl, x.unidad, x.activo === false && 'Inactivo'].filter(Boolean).join(' · '))),
      h('span.badge', {}, `${cuenta(x.id)} equipos`)))) : h('p.muted', {}, 'Todavía no hay productos.'));
  if (!editar) { fill(el, listaEl); return; }
  const categoria = select([['', 'Elija…'], ...CATEGORIAS], prev?.categoria || '');
  const marca = h('input', { type: 'text', value: prev?.marca || '', autocomplete: 'off' });
  const modelo = h('input', { type: 'text', value: prev?.modelo || '', autocomplete: 'off' });
  const tipoControl = select(TIPOS_CONTROL, prev?.tipoControl || 'INDIVIDUAL');
  const unidad = select(UNIDADES, prev?.unidad || 'UNIDAD');
  const descripcion = h('textarea', { rows: 2 }, prev?.descripcion || '');
  const activo = h('input', { type: 'checkbox', checked: prev ? prev.activo !== false : true });
  const foto = capturador('Foto del modelo', null);
  const guardar = async (ev) => {
    ev.preventDefault();
    try {
      const x = {
        ...(prev ? sinId(prev) : { id: `PRO-${uuid()}` }),
        categoria: categoria.value, marca: marca.value.trim(), modelo: modelo.value.trim(), tipoControl: tipoControl.value, unidad: unidad.value,
        descripcion: descripcion.value.trim(), activo: activo.checked,
      };
      x.nombre = nombreProducto(x);
      validarProducto(x, d.productos);
      await saveRegistro('Productos', x);
      await guardarFotos({ tabla: 'Productos', id: x.id }, foto, limpio(x.nombre), [x.nombre]);
      syncSoon();
      toast('Producto guardado ✓', 'verde');
      volver('#/sdt/inventario/productos');
      if (prev) return;
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    } catch (e) { toast(e.message, 'rojo'); }
  };
  fill(el,
    h('form.card', { onsubmit: guardar },
      h('h2', {}, prev ? 'Editar producto' : 'Nuevo producto'),
      field('Categoría *', categoria),
      h('div.row', {}, field('Marca *', marca), field('Modelo / referencia *', modelo)),
      h('div.row', {}, field('Tipo de control', tipoControl), field('Unidad', unidad)),
      field('Descripción', descripcion),
      h('label.field', {}, activo, ' Activo'),
      foto.el,
      h('div.row', {}, h('button.btn.primary', { type: 'submit' }, 'Guardar producto'), prev ? h('a.btn', { href: '#/sdt/inventario/productos' }, 'Nuevo') : null)),
    listaEl);
}

// ---------- Bodegas ----------
function bodegas(el, d, id, p, editar) {
  setTitle('Bodegas', '#/sdt/inventario');
  const prev = id ? d.bodegas.find((x) => x.id === id) : null;
  const jefes = (p.usuarios || []).filter((u) => (u.roles || []).some((r) => r === 'JEFE_DE_BODEGA' || r === 'ADMINISTRADOR'));
  const nombreJefe = (jid) => (p.usuarios || []).find((u) => u.id === jid)?.nombre || '';
  const listaEl = h('section.card', {}, h('h2', {}, 'Bodegas'),
    d.bodegas.length ? h('ul.list', {}, d.bodegas.map((b) => h('li', { onclick: () => editar && volver(`#/sdt/inventario/bodegas/${b.id}`) },
      h('div.grow', {}, h('b', {}, b.nombre), h('div.muted', {}, [b.ubicacion, nombreJefe(b.jefe) && `Jefe: ${nombreJefe(b.jefe)}`].filter(Boolean).join(' · '))),
      h('span.badge', {}, `${d.activos.filter((a) => a.bodega === b.id && (a.ubicacion || UBICACION.BODEGA) === UBICACION.BODEGA).length} en bodega`)))) : h('p.muted', {}, 'Sin bodegas.'));
  if (!editar) { fill(el, listaEl); return; }
  const nombre = h('input', { type: 'text', value: prev?.nombre || '', autocomplete: 'off' });
  const ubicacion = h('input', { type: 'text', value: prev?.ubicacion || '', autocomplete: 'off' });
  const jefe = select([['', '—'], ...jefes.map((u) => [u.id, u.nombre])], prev?.jefe || '');
  const guardar = async (ev) => {
    ev.preventDefault();
    if (!nombre.value.trim()) { toast('Escriba el nombre', 'rojo'); return; }
    await saveRegistro('Bodegas', { ...(prev ? sinId(prev) : { id: `BOD-${uuid()}` }), nombre: nombre.value.trim(), ubicacion: ubicacion.value.trim(), jefe: jefe.value, jefeNombre: nombreJefe(jefe.value), activo: true });
    syncSoon();
    toast('Bodega guardada ✓', 'verde');
    if (prev) volver('#/sdt/inventario/bodegas'); else window.dispatchEvent(new HashChangeEvent('hashchange'));
  };
  fill(el,
    h('form.card', { onsubmit: guardar }, h('h2', {}, prev ? 'Editar bodega' : 'Nueva bodega'),
      field('Nombre *', nombre), field('Ubicación', ubicacion), field('Jefe de bodega', jefe),
      h('button.btn.primary', { type: 'submit' }, 'Guardar bodega')),
    listaEl);
}

// ---------- Mapa de equipos instalados ----------
function mapa(el, d) {
  setTitle('Equipos instalados', '#/sdt/inventario');
  const inst = d.activos.filter((a) => a.ubicacion === UBICACION.INSTALADO && Number.isFinite(Number(a.lat)) && a.lat !== null);
  const mapEl = h('div', { style: { height: '65vh', borderRadius: '12px' } });
  fill(el, mapEl, h('p.muted', {}, `${inst.length} equipos instalados con coordenadas. Toque uno para ver su historial.`));
  if (typeof L === 'undefined') { fill(mapEl, h('p.muted', {}, 'El mapa no está disponible.')); return; }
  const map = L.map(mapEl);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map);
  const ms = inst.map((a) => L.marker([Number(a.lat), Number(a.lon)]).addTo(map)
    .bindTooltip(`${nombreEquipo(a, d.productos)}${a.sitio ? ' · ' + a.sitio : ''}`)
    .on('click', () => volver(`#/sdt/inventario/equipo/${a.id}`)));
  if (ms.length) map.fitBounds(L.featureGroup(ms).getBounds(), { padding: [30, 30], maxZoom: 15 });
  else map.setView([2.93, -75.28], 8);
  setTimeout(() => map.invalidateSize(), 100);
  return () => map.remove();
}

export async function mount(el, { vista, id } = {}) {
  const p = await perfil();
  if (!puede(p, 'inventario')) { volver('#/sdt'); return; }
  const editar = puede(p, 'inventarioEditar');
  fill(el, h('p.muted', {}, 'Cargando inventario…'));
  const d = await cargar();
  const q = location.hash.split('?')[1] || '';
  switch (vista) {
    case undefined: return lista(el, d, editar);
    case 'equipo': return equipo(el, d, id, editar);
    case 'ingreso': return editar ? ingreso(el, d, id, p) : volver('#/sdt/inventario');
    case 'mov': return editar ? movimiento(el, d, id, q, p) : volver('#/sdt/inventario');
    case 'productos': return productos(el, d, id, editar);
    case 'bodegas': return bodegas(el, d, id, p, editar);
    case 'mapa': return mapa(el, d);
    default: return volver('#/sdt/inventario');
  }
}
