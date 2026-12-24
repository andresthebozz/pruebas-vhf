// One radio of a Mantenimiento de radios visit: its 7 photos (each fills its data),
// confirmation of the data, and the cloned template (can be uploaded later, also from a computer).
import { h, fill, setTitle, field, toast, confirmDialog, verImagen } from './components.js';
import { get, put, del } from '../db.js';
import { FOTOS_RADIO, ETIQUETAS, VERIFICACION, valorVerif, MARCA, ponerFoto, faltantesRadio, faltaVerificacion, camposVacios, avisoBateria } from '../radios/modelo.js';
import { addFotoRadio, addPlantilla, saveRadio, quitarFotoAnterior } from '../store.js';
import { capturePhoto, pickFromGallery, pickAnyFile } from '../camera.js';
import { datosDeFoto, avisoOriginal } from '../exif.js';
import { procesarPendientes, onFotoLista } from '../marcador.js';
import { ubicacionBreve } from '../gps.js';
import { syncSoon } from '../sync.js';
import { markPending } from './pointForm.js';

const GPS_FRESCO_MS = 30 * 60000; // same site: a fix from the last half hour is good for the stamp
const p2 = (n) => String(n).padStart(2, '0');

function miniatura(rec) {
  if (!rec) return h('div.falta-foto', {}, 'Falta la foto');
  if (!rec.blob) return h('a.muted', { href: rec.url, target: '_blank', rel: 'noopener' }, 'En Drive ✓ (ver)');
  const url = URL.createObjectURL(rec.blob);
  return h('figure', {},
    h('img', { src: url, alt: rec.name, onclick: () => verImagen(rec.blob, rec.name), onload: () => setTimeout(() => URL.revokeObjectURL(url), 1000) }),
    h('figcaption', {}, rec.marcar ? 'Poniendo marca…' : rec.uploaded ? 'En Drive ✓' : 'Por subir'));
}

/** Puts what was read from a photo into the empty fields; anything filled needs a new confirmation. Returns how many fields were filled. */
export function aplicarLectura(datos, { inputs, radio, desconfirmar, caja }) {
  const llenos = [];
  for (const [c, val] of Object.entries(datos)) {
    if (inputs[c] && !inputs[c].value.trim()) { markPending(inputs[c], val, { boton: false }); llenos.push(inputs[c]); }
    else if (!inputs[c]) radio.datos[c] = val; // e.g. the radio S/N in the battery's QR
  }
  if (llenos.length) desconfirmar();
  if (llenos.length && caja) { // one tap confirms what this photo filled
    caja.querySelector(':scope > button.confirmar')?.remove();
    const btn = h('button.btn.confirmar', { type: 'button', onclick: () => { llenos.forEach((i) => i.classList.remove('pendiente')); btn.remove(); } }, '✓ Datos correctos');
    caja.append(btn);
  }
  return llenos.length;
}

export async function mount(el, { id, rid }) {
  const v = await get('revisiones', id);
  const radio = await get('radios', rid);
  if (!v || !radio) { location.hash = v ? `#/sdt/radios/${id}` : '#/sdt/radios'; return; }
  const volver = `#/sdt/radios/${id}`;
  setTitle(`Radio ${p2(radio.numero)}`, volver);

  const inputs = {};
  const confirmar = h('input', { type: 'checkbox', checked: !!radio.confirmado, 'data-confirmar': '' });
  const aviso = h('div.banner.amarillo', { hidden: true });
  const guardarBorrador = () => put('radios', radio);
  const desconfirmar = () => { radio.confirmado = false; confirmar.checked = false; };
  const leerCampos = () => { for (const [c, i] of Object.entries(inputs)) radio.datos[c] = i.value.trim(); };
  const pintarAviso = () => { const a = avisoBateria(radio); aviso.hidden = !a; aviso.textContent = a || ''; };

  // GPS only until a good fix (and again before each photo), for the SDT stamp: always on, it heats the phone.
  let ultimo = null;
  const gps = ubicacionBreve((fix) => { if (!ultimo || fix.acc <= ultimo.acc || fix.t - ultimo.t > 60000) ultimo = fix; });

  const cajas = {};
  const tarjeta = (f) => {
    const caja = h('div.thumbs', {});
    const estado = h('div.muted', {});
    cajas[f.uso] = caja;
    const campos = f.campos.map((c) => {
      const i = h('input', { type: 'text', value: radio.datos[c] || '', 'data-campo': c, autocomplete: 'off', spellcheck: false });
      i.addEventListener('input', (ev) => { if (!ev.bubbles) return; /* filled from the photo (markPending) */ i.classList.remove('pendiente'); leerCampos(); desconfirmar(); pintarAviso(); guardarBorrador(); });
      inputs[c] = i;
      return field(ETIQUETAS[c], i);
    });
    const tomar = async (desdeGaleria) => {
      if (!desdeGaleria) gps.refrescar();
      const file = desdeGaleria ? (await pickFromGallery()).find((x) => x.type.startsWith('image/')) : await capturePhoto();
      if (!file) return;
      const { fecha, loc } = await datosDeFoto(file, { desdeGaleria, ultimo, frescoMs: GPS_FRESCO_MS });
      const sinDatos = desdeGaleria && avisoOriginal({ fecha, loc });
      if (sinDatos) toast(sinDatos);
      const anterior = radio.fotos[f.uso] && (await get('media', radio.fotos[f.uso]));
      const rec = await addFotoRadio(radio, f.uso, file, { fecha, loc, lugar: `${v.cliente} - ${v.sitio}`, extra: [`Radio ${p2(radio.numero)} · ${f.titulo}`] });
      ponerFoto(radio, f.uso, rec.id);
      confirmar.checked = false;
      await quitarFotoAnterior(anterior);
      await guardarBorrador();
      caja.replaceChildren(miniatura(rec));
      procesarPendientes();
      if (!f.campos.length) return;
      estado.textContent = f.uso === 'bateria' ? 'Leyendo la etiqueta (puede tardar unos segundos)…' : 'Leyendo los datos de la foto…';
      confirmar.disabled = true;
      try {
        const { leerFoto } = await import('../radios/leerFoto.js');
        const datos = await leerFoto(f.uso, file);
        const n = aplicarLectura(datos, { inputs, radio, desconfirmar, caja: tarjetaEl });
        leerCampos(); pintarAviso(); await guardarBorrador();
        if (f.uso === 'bateria' && inputs.serieBateria && !inputs.serieBateria.value.trim()) estado.textContent = 'No se pudo leer el S/N: tome otra foto más cerca de la etiqueta (que se vea nítido el cuadrito del código) o escríbalo.';
        else estado.textContent = n ? 'Revise los datos en amarillo y toque “✓ Datos correctos”.' : Object.keys(datos).length ? '' : 'No se pudo leer: escríbalos.';
      } catch {
        estado.textContent = 'No se pudo leer: escríbalos.';
      } finally {
        confirmar.disabled = false;
      }
    };
    const btnTomar = h('button.btn.primary', { type: 'button', onclick: async () => { await tomar(false); btnTomar.textContent = radio.fotos[f.uso] ? '📷 Cambiar foto' : '📷 Tomar foto'; } }, radio.fotos[f.uso] ? '📷 Cambiar foto' : '📷 Tomar foto');
    const tarjetaEl = h('section.card.foto-radio', { 'data-uso': f.uso },
      h('h2', {}, f.titulo),
      caja,
      h('div.row', {},
        btnTomar,
        h('button.btn', { type: 'button', onclick: () => tomar(true) }, 'Elegir de la galería')),
      estado,
      ...campos);
    return tarjetaEl;
  };

  const plantillaInfo = h('div.muted', {});
  const pintarPlantilla = () => {
    const p = radio.plantilla;
    plantillaInfo.textContent = p ? `${p.nombre} · subida el ${new Date(p.subida).toLocaleString('es-CO')}` : 'Sin plantilla todavía. Puede subirla después desde el computador.';
  };
  const subirPlantilla = async () => {
    const file = await pickAnyFile();
    if (!file) return;
    await addPlantilla(radio, file);
    await guardarBorrador();
    pintarPlantilla();
    toast('Plantilla guardada; se sube a Drive', 'verde');
    syncSoon();
  };

  // Physical check: one tap per option; all required.
  radio.verificacion = radio.verificacion || {};
  for (const vf of VERIFICACION) if (radio.verificacion[vf.campo]) radio.verificacion[vf.campo] = valorVerif(radio, vf.campo);
  const verifCard = h('section.card', { id: 'verificacion' }, h('h2', {}, 'Verificación del radio'),
    ...VERIFICACION.map((vf) => {
      const grupo = h('div.opciones', { role: 'group', 'data-verif': vf.campo });
      const pintar = () => grupo.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.valor === radio.verificacion[vf.campo])));
      for (const op of vf.opciones) {
        const [color, marca] = MARCA[op];
        grupo.append(h('button.btn', { type: 'button', 'data-valor': op, 'data-color': color, onclick: () => { radio.verificacion[vf.campo] = op; pintar(); guardarBorrador(); } },
          h('span.marca', { 'aria-hidden': 'true' }, marca), h('span', {}, op)));
      }
      pintar();
      return h('div.verif', {}, h('div.verif-titulo', {}, vf.etiqueta), grupo);
    }));
  const observaciones = h('textarea', { rows: 3, 'data-observaciones': '', placeholder: 'Ej.: antena floja, falta tornillo del clip…' }, radio.observaciones || '');
  observaciones.addEventListener('input', () => { radio.observaciones = observaciones.value; guardarBorrador(); });

  const guardar = async () => {
    leerCampos();
    const sinVerificar = faltaVerificacion(radio);
    if (sinVerificar.length) {
      toast(`Falta la verificación: ${sinVerificar.join(', ')}`, 'rojo');
      verifCard.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
      return;
    }
    const fotos = faltantesRadio(radio);
    if (fotos.length && !(await confirmDialog(`No se tomaron estas fotos:\n${fotos.join('\n')}\n\n¿Guardar sin ellas? Los datos escritos quedan guardados.`, { ok: 'Guardar sin fotos', cancel: 'Tomar fotos' }))) return;
    if (!confirmar.checked) {
      const ok = await confirmDialog('¿Los datos coinciden con las fotos?\n\nRevise que queden igual que en el radio, con sus puntos.', { ok: 'Sí, coinciden', cancel: 'Revisar' });
      if (!ok) { el.querySelector('input.pendiente')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
      confirmar.checked = true;
      el.querySelectorAll('input.pendiente').forEach((i) => i.classList.remove('pendiente'));
      el.querySelectorAll('button.confirmar').forEach((b) => b.remove());
    }
    radio.confirmado = confirmar.checked;
    const vacios = camposVacios(radio);
    try {
      if (radio.confirmado && vacios.length && !(await confirmDialog(`Hay datos vacíos: ${vacios.join(', ')}.\n\n¿Guardar así?`, { ok: 'Guardar así', cancel: 'Volver' }))) return;
      await saveRadio(radio);
    } catch (e) {
      toast(e.message, 'rojo');
      return;
    }
    toast(`Radio ${p2(radio.numero)} guardado`, 'verde');
    syncSoon();
    location.hash = volver;
  };

  confirmar.addEventListener('change', () => {
    radio.confirmado = confirmar.checked;
    if (confirmar.checked) el.querySelectorAll('input.pendiente').forEach((i) => i.classList.remove('pendiente'));
    guardarBorrador();
  });

  fill(el,
    h('p.muted', {}, `${v.cliente} – ${v.sitio} · ${v.fecha}. Tome las 7 fotos (son opcionales): cada una llena sus datos. Revise que queden igual que en el radio, con sus puntos.`),
    aviso,
    ...FOTOS_RADIO.map(tarjeta),
    verifCard,
    h('section.card', {}, h('h2', {}, 'Observaciones'), observaciones),
    h('section.card', {}, h('h2', {}, 'Plantilla clonada'), plantillaInfo,
      h('button.btn', { type: 'button', onclick: subirPlantilla, style: { marginTop: '8px' } }, radio.plantilla ? 'Cambiar plantilla' : 'Subir plantilla')),
    h('section.card', {}, h('label.check', {}, confirmar, 'Confirmo que los datos coinciden con las fotos')),
    h('div.fab-bar', {},
      h('a.btn', { href: volver }, 'Volver'),
      h('button.btn.primary', { type: 'button', onclick: guardar }, 'Guardar radio')),
  );
  for (const f of FOTOS_RADIO) cajas[f.uso].replaceChildren(miniatura(radio.fotos[f.uso] && (await get('media', radio.fotos[f.uso]))));
  pintarPlantilla();
  pintarAviso();

  const offListo = onFotoLista((rec) => {
    if (rec.radioId !== radio.id || radio.fotos[rec.uso] !== rec.id) return;
    cajas[rec.uso]?.replaceChildren(miniatura(rec));
    syncSoon();
  });
  return () => { gps.stop(); offListo(); };
}
