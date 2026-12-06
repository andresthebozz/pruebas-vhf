// Jornada laboral: the entry photo opens the jornada and the exit photo closes it; the times come
// from the photos. Ticket and activities are optional. Photos get the SDT stamp and go to the gallery.
import { h, fill, setTitle, field, toast } from './components.js';
import { get } from '../db.js';
import { saveRegistro, addFotoRegistro } from '../store.js';
import { startTrack } from '../gps.js';
import { capturePhoto } from '../camera.js';
import { procesarPendientes, onFotoLista } from '../marcador.js';
import { syncSoon } from '../sync.js';
import { perfil, puede, festivosDe } from '../perfil.js';
import { traerRegistros } from '../registros.js';
import { abrirJornada, cerrarJornada, conMinutos, jornadaAbierta, nombreFoto, textoFoto, isoFecha } from '../jornadas.js';
import { hm, TIPOS } from '../horas.js';
import { fotosDe, miniatura } from './fotos.js';

const GPS_FRESCO_MS = 2 * 60000;
const TABLA = 'Jornadas';
const extrasMin = (j) => TIPOS.reduce((s, t) => s + (j.min?.[t] || 0), 0);

/** Position of the jornada among the técnico's jornadas that day (1 = first), for "(2)" in photo names. */
function numeroDelDia(lista, j) {
  const mismas = lista.filter((x) => x.tecnicoId === j.tecnicoId && x.fecha === j.fecha && x.id !== j.id);
  return mismas.filter((x) => x.inicio <= j.inicio).length + 1;
}

async function guardar(j, festivos) {
  const c = conMinutos(j, festivos);
  return saveRegistro(TABLA, c);
}

function gpsVivo(etiqueta) {
  let ultimo = null;
  const stop = startTrack((fix) => { ultimo = fix; etiqueta.textContent = `📍 Ubicación lista (±${Math.round(fix.acc)} m)`; },
    { minMeters: 0, minMs: 0, onError: (msg) => { etiqueta.textContent = `📍 ${msg} La foto saldrá "sin ubicación".`; } });
  return { stop, loc: (fecha) => (ultimo && fecha - ultimo.t < GPS_FRESCO_MS ? { lat: ultimo.lat, lon: ultimo.lon, alt: ultimo.alt } : null) };
}

async function fotoJornada(j, tipo, file, fecha, loc, n) {
  const rec = await addFotoRegistro({ tabla: TABLA, id: j.id }, file, nombreFoto(j.fecha, tipo, n),
    { fecha: fecha.toISOString(), loc, lugar: '', extra: [textoFoto(j.fecha, tipo), j.tecnico, j.ticket ? `Ticket ${j.ticket}` : ''] });
  procesarPendientes();
  return rec;
}

async function principal(el, p) {
  setTitle('Jornada laboral', '#/sdt');
  const yo = p.usuario;
  const festivos = festivosDe(p);
  const mes = isoFecha(new Date()).slice(0, 7);
  const local = (await traerRegistros(TABLA, { periodo: mes })).filter((j) => j.tecnicoId === yo.id);
  const todas = local; // every jornada on this phone: an open one may be from an earlier month
  const abierta = jornadaAbierta(todas, yo.id);
  const gpsTxt = h('div.muted', {}, '📍 Buscando ubicación…');
  const gps = gpsVivo(gpsTxt);

  const ticket = h('input', { type: 'text', placeholder: 'Opcional', autocomplete: 'off', value: abierta?.ticket || '' });
  const actividades = h('textarea', { rows: 3, placeholder: 'Opcional: qué se hizo en el día' }, abierta?.actividades || '');
  const boton = h('button.btn.primary.big', { type: 'button' }, abierta ? '📷 Cerrar jornada (foto de salida)' : '📷 Iniciar jornada (foto de entrada)');

  boton.onclick = async () => {
    boton.disabled = true;
    try {
      const file = await capturePhoto();
      if (!file) return;
      const ahora = new Date();
      const loc = gps.loc(ahora);
      if (!abierta) {
        const j = { ...abrirJornada(yo, ahora, todas), ticket: ticket.value.trim(), locEntrada: loc };
        const foto = await fotoJornada(j, 'Entrada', file, ahora, loc, numeroDelDia(todas, j));
        j.fotoEntrada = foto.id;
        await guardar(j, festivos);
        toast(`Jornada iniciada a las ${j.inicio} ✓`, 'verde');
      } else {
        const [c, nueva] = cerrarJornada(abierta, ahora, { ticket: ticket.value.trim(), actividades: actividades.value.trim() });
        const conFoto = nueva || c;
        const foto = await fotoJornada(conFoto, 'Salida', file, ahora, loc, numeroDelDia(todas, conFoto));
        conFoto.fotoSalida = foto.id;
        conFoto.locSalida = loc;
        await guardar(c, festivos);
        if (nueva) await guardar(nueva, festivos);
        toast(nueva ? 'Jornada cerrada. Pasó de medianoche: quedó partida en dos días ✓'
          : c.revisar ? 'Jornada cerrada a las 00:00 del día de entrada. Revise la hora de salida.' : `Jornada cerrada a las ${c.fin} ✓`, c.revisar ? 'amarillo' : 'verde');
      }
      syncSoon();
      window.dispatchEvent(new HashChangeEvent('hashchange')); // re-render (stops this GPS watch)
    } catch (e) {
      console.error(e);
      toast(e.message, 'rojo');
    } finally {
      boton.disabled = false;
    }
  };

  const delMes = todas.filter((j) => j.fecha.startsWith(mes)).sort((a, b) => (b.fecha + b.inicio).localeCompare(a.fecha + a.inicio));
  const totalMes = delMes.reduce((s, j) => s + extrasMin(j), 0);
  const fotosAbierta = abierta ? await fotosDe(TABLA, abierta) : [];
  const offListo = onFotoLista(() => syncSoon());

  fill(el,
    h('section.card', {},
      h('div', {}, h('b', {}, yo.nombre)),
      abierta
        ? h('div', {}, h('span.badge.amarillo', {}, 'Jornada abierta'), ` desde ${abierta.fecha} ${abierta.inicio}`)
        : h('div.muted', {}, 'No tiene jornada abierta.'),
      gpsTxt,
      fotosAbierta.length ? h('div.thumbs', {}, fotosAbierta.map((f) => miniatura(f, 'Entrada'))) : null),
    h('section.card', {},
      field('Ticket', ticket),
      abierta ? field('Actividades del día', actividades) : null,
      h('p.muted', {}, abierta
        ? 'La hora de salida la pone la foto. Ticket y actividades son opcionales.'
        : 'La hora de entrada la pone la foto. Al tomarla queda guardada con la marca SDT y en la galería.'),
      boton),
    h('section.card', {},
      h('h2', {}, `Este mes · extras ${hm(totalMes)}`),
      delMes.length
        ? h('ul.list', {}, delMes.map((j) => h('li', { onclick: () => { location.hash = `#/sdt/jornada/${j.id}`; } },
          h('div.grow', {}, h('b', {}, `${j.fecha} · ${j.inicio}–${j.fin || '…'}`),
            h('div.muted', {}, [j.ticket && `Ticket ${j.ticket}`, j.actividades].filter(Boolean).join(' · ') || 'Sin ticket ni actividades')),
          h(`span.badge.${j.estado === 'ABIERTA' ? 'amarillo' : extrasMin(j) ? 'verde' : ''}`, {}, j.estado === 'ABIERTA' ? 'Abierta' : `+${hm(extrasMin(j))}`))))
        : h('p.muted', {}, 'Todavía no hay jornadas este mes.')),
    puede(p, 'liquidacion') ? h('a.btn', { href: '#/sdt/liquidacion' }, '💵 Resumen y fotos del mes') : null,
  );
  return () => { gps.stop(); offListo(); };
}

async function detalle(el, p, id) {
  const j = await get('registros', `${TABLA}:${id}`);
  if (!j) { location.hash = '#/sdt/jornada'; return; }
  setTitle(`Jornada ${j.fecha}`, '#/sdt/jornada');
  const festivos = festivosDe(p);
  const inicio = h('input', { type: 'time', value: j.inicio });
  const fin = h('input', { type: 'time', value: j.fin || '' });
  const ticket = h('input', { type: 'text', value: j.ticket || '', autocomplete: 'off' });
  const actividades = h('textarea', { rows: 4 }, j.actividades || '');
  const resumen = h('div', {});
  const pinta = () => {
    const c = conMinutos({ ...j, inicio: inicio.value, fin: fin.value, estado: fin.value ? 'CERRADA' : j.estado }, festivos);
    fill(resumen, h('div.row', {}, TIPOS.map((t) => h('div', {}, h('div.muted', {}, t), h('b', {}, hm(c.min[t]))))));
  };
  inicio.oninput = pinta;
  fin.oninput = pinta;
  pinta();
  const fotos = await fotosDe(TABLA, j);
  const guardarCambios = async (ev) => {
    ev.preventDefault();
    if (fin.value && fin.value !== '00:00' && fin.value <= inicio.value) { toast('La salida debe ser después de la entrada', 'rojo'); return; }
    const nuevo = { ...j, inicio: inicio.value, fin: fin.value, ticket: ticket.value.trim(), actividades: actividades.value.trim() };
    if (fin.value && nuevo.estado === 'ABIERTA') nuevo.estado = 'CERRADA';
    delete nuevo.revisar;
    delete nuevo.key; delete nuevo.tabla; delete nuevo._archivos;
    await guardar(nuevo, festivos);
    syncSoon();
    toast('Guardado ✓', 'verde');
    location.hash = '#/sdt/jornada';
  };
  fill(el,
    j.revisar ? h('div.card', {}, h('span.badge.amarillo', {}, 'Revisar'), ' Se cerró días después: corrija la hora de salida.') : null,
    h('form.card', { onsubmit: guardarCambios },
      h('div.muted', {}, `${j.tecnico} · ${j.estado}`),
      h('div.row', {}, field('Entrada', inicio), field('Salida', fin, '00:00 = medianoche')),
      field('Ticket', ticket),
      field('Actividades', actividades),
      h('h2', {}, 'Horas extra'), resumen,
      h('button.btn.primary.big', { type: 'submit' }, 'Guardar')),
    h('section.card', {}, h('h2', {}, 'Fotos'),
      fotos.length ? h('div.thumbs', {}, fotos.map((f) => miniatura(f, /Salida/.test(f.name) ? 'Salida' : 'Entrada'))) : h('p.muted', {}, 'Sin fotos.')),
  );
}

export async function mount(el, { id } = {}) {
  const p = await perfil();
  if (!puede(p, 'jornada')) { location.hash = '#/sdt'; return; }
  return id ? detalle(el, p, id) : principal(el, p);
}
