// Punto: identificación, GPS celular vs. Garmin, dBm y calidad por repetidor,
// pánico / GPS del radio, observación y evidencias (fotos, videos).
import { h, fill, field, toast, setTitle, qualityPicker, confirmDialog, confirmarPendientes } from './components.js';
import { fotosFaltantes, USOS_INFORME } from '../reports/rows.js';
import { get, byTest } from '../db.js';
import { newPoint, normalizeDbm, nextPointNumber, measurementLabels } from '../model.js';
import { parseDMS, formatDMS, compareFixes, puntoConMismasCoords } from '../coords.js';
import { getFix, accuracyWarning } from '../gps.js';
import { savePoint } from '../store.js';
import { thresholds } from '../settings.js';
import { setLeaveGuard, guardiaFormulario } from './guard.js';

const LEVEL_TEXT = { ok: 'Coinciden', amarillo: 'Diferencia de', rojo: 'Diferencia de' };

/**
 * Marks an input as filled from a photo: yellow until the user confirms or edits it.
 * Adds a "✓ Confirmar" button next to it unless `boton` is false (confirmed as a group).
 */
export function markPending(input, value, { boton = true } = {}) {
  input.value = value;
  input.classList.add('pendiente');
  input.dispatchEvent(new Event('input'));
  if (!boton || input.parentNode?.querySelector(':scope > button.confirmar')) return;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btn confirmar';
  btn.textContent = '✓ Confirmar';
  btn.onclick = () => { input.classList.remove('pendiente'); btn.remove(); };
  input.after(btn);
  // Editing the value by hand also confirms it.
  const obs = new MutationObserver(() => { if (!input.classList.contains('pendiente')) { btn.remove(); obs.disconnect(); } });
  obs.observe(input, { attributes: true, attributeFilter: ['class'] });
}

export async function mount(el, { id, pid }) {
  const test = await get('tests', id);
  if (!test) { location.hash = '#/vhf'; return; }
  const isNew = pid === 'nuevo';
  const point = isNew ? newPoint(test, nextPointNumber(await byTest('points', id))) : await get('points', pid);
  if (!point) { location.hash = `#/vhf/prueba/${id}`; return; }
  const th = await thresholds();
  setTitle(isNew ? 'Nuevo punto' : `Punto ${point.numero}`, `#/vhf/prueba/${id}`);

  // --- identificación
  const numero = h('input', { type: 'number', inputmode: 'numeric', value: point.numero });
  const nombre = h('input', { value: point.nombre, placeholder: 'Ej.: Estación Mangos' });
  // Photos carry the number and name in their stamp and file name: keep both up to date while typing.
  numero.addEventListener('input', () => { const n = parseInt(numero.value, 10); if (Number.isFinite(n)) point.numero = n; });
  nombre.addEventListener('input', () => { point.nombre = nombre.value.trim(); });

  // --- GPS celular
  const phoneInfo = h('div.kv', {});
  const phoneWarn = h('div.banner.amarillo', { hidden: true });
  const renderPhone = () => {
    const p = point.phone;
    phoneInfo.replaceChildren(...(p
      ? [h('b', {}, 'Lat'), formatDMS(p.lat, 'lat'), h('b', {}, 'Lon'), formatDMS(p.lon, 'lon'),
        h('b', {}, 'Altura'), p.alt === null ? '—' : `${Math.round(p.alt)} m`, h('b', {}, 'Precisión'), `±${Math.round(p.acc)} m`]
      : [h('span.muted', { style: { gridColumn: '1 / -1' } }, 'Sin ubicación del celular todavía.')]));
    const w = p && accuracyWarning(p.acc);
    phoneWarn.hidden = !w;
    phoneWarn.textContent = w || '';
    renderCompare();
  };
  const actualizar = async () => {
    phoneInfo.replaceChildren(h('span.muted', {}, 'Buscando señal GPS…'));
    try { point.phone = await getFix(); } catch (e) { toast(e.message, 'rojo'); }
    renderPhone();
  };

  // --- Garmin
  const gLat = h('input', { inputmode: 'text', placeholder: '2 37 17.62', value: point.garmin ? formatDMS(point.garmin.lat, 'lat').replace(/ [NS]$/, '') : '' });
  const gLon = h('input', { inputmode: 'text', placeholder: '75 32 0.19', value: point.garmin ? formatDMS(point.garmin.lon, 'lon').replace(/ [EW]$/, '') : '' });
  const gAlt = h('input', { type: 'number', inputmode: 'decimal', placeholder: 'm', value: point.garmin?.alt ?? '' });
  const gErr = h('div.error', { hidden: true });
  const compareBadge = h('div', {});
  const hemiBtn = (axis, a, b) => {
    const btn = h('button.icon-btn', { type: 'button', 'aria-label': 'Cambiar hemisferio' }, point.hemi[axis]);
    btn.onclick = () => { point.hemi[axis] = point.hemi[axis] === a ? b : a; btn.textContent = point.hemi[axis]; readGarmin(); };
    return btn;
  };
  function readGarmin() {
    gErr.hidden = true;
    if (!gLat.value.trim() && !gLon.value.trim()) { point.garmin = null; renderCompare(); return true; }
    try {
      const lat = parseDMS(gLat.value, point.hemi.lat);
      const lon = parseDMS(gLon.value, point.hemi.lon);
      const alt = gAlt.value === '' ? null : Number(String(gAlt.value).replace(',', '.'));
      point.garmin = { lat, lon, alt };
      renderCompare();
      return true;
    } catch (e) {
      gErr.textContent = e.message;
      gErr.hidden = false;
      return false;
    }
  }
  function renderCompare() {
    if (!point.garmin || !point.phone) {
      compareBadge.replaceChildren(h('span.muted', {}, point.garmin ? 'Sin GPS del celular para comparar.' : 'Escriba las coordenadas del Garmin para comparar.'));
      return;
    }
    const c = compareFixes(point.garmin, point.phone, th);
    const cls = c.level === 'ok' ? 'verde' : c.level;
    fill(compareBadge,
      h(`span.badge.${cls}`, {}, `${LEVEL_TEXT[c.level]} ${Math.round(c.meters)} m${c.level === 'ok' ? '' : ' — verifique'}`),
      c.altWarn ? h('div.banner.amarillo', {}, `La altura difiere ${c.altDiff} m entre Garmin y celular.`) : null,
    );
  }
  // Typed with spaces ("2 25 30.8"): show it back as 2°25'30.80" so the user sees how it was read.
  const tidy = (input, axis) => input.addEventListener('change', () => {
    try {
      if (!/\d\s+\d/.test(input.value) || /[°'"]/.test(input.value)) return;
      input.value = formatDMS(parseDMS(input.value, point.hemi[axis]), axis).replace(/ [NSEW]$/, '');
    } catch { /* readGarmin shows the error */ }
  });
  tidy(gLat, 'lat'); tidy(gLon, 'lon');
  for (const i of [gLat, gLon, gAlt]) i.addEventListener('change', readGarmin);

  // --- mediciones
  const labels = measurementLabels(test);
  const dbmErrors = [];
  const measCards = labels.map((label, i) => {
    const input = h('input', { inputmode: 'decimal', value: point.dbm[i] === 0 ? '0' : String(Math.abs(point.dbm[i])), 'data-meas': String(i) });
    const shown = h('span.muted', {});
    const err = h('div.error', { hidden: true });
    dbmErrors[i] = err;
    const update = () => {
      try {
        point.dbm[i] = normalizeDbm(input.value);
        shown.textContent = `${point.dbm[i] === 0 ? '0' : '−' + Math.abs(point.dbm[i])} dBm`;
        err.hidden = true;
      } catch (e) { err.textContent = e.message; err.hidden = false; }
    };
    input.addEventListener('input', update);
    input.addEventListener('focus', () => { if (input.value === '0') input.select(); });
    input.addEventListener('change', () => input.classList.remove('pendiente'));
    update();
    const pickers = point.calidad[i].map((q, g) => [
      test.grupos.length ? h('div.grupo', {}, test.grupos[g]) : null,
      qualityPicker(q, (v) => { point.calidad[i][g] = v; }),
    ]);
    const card = h('section.card.meas-card', {},
      h('h3', {}, label),
      field('Nivel de señal (dBm)', h('div.dbm-line', {}, input, h('span', { 'data-ocr-dbm': String(i) }))),
      shown, err,
      h('div', { style: { fontWeight: 600, fontSize: '15px', margin: '10px 0 4px' } }, 'Calidad de la llamada'),
      h('div', {}, pickers.flat()));
    return card;
  });

  // --- pánico / GPS radio
  const panico = h('input', { type: 'checkbox', checked: point.panico });
  const gpsRadio = h('input', { type: 'checkbox', checked: point.gpsRadio });
  const obs = h('textarea', { rows: 3, style: { minHeight: '80px' } }, point.observacion);
  const mediaBox = h('section.card', { id: 'media' }, h('h2', {}, 'Fotos y videos'));

  const guardar = async () => {
    point.numero = parseInt(numero.value, 10);
    point.nombre = nombre.value.trim();
    if (!Number.isFinite(point.numero)) return toast('Escriba el número del punto', 'rojo');
    if (!readGarmin()) return toast('Revise las coordenadas del Garmin', 'rojo');
    if (!point.garmin && !point.phone) return toast('Falta ubicación: escriba las coordenadas del Garmin o espere el GPS', 'rojo');
    const otro = puntoConMismasCoords(point, await byTest('points', id));
    if (otro && !(await confirmDialog(
      `Estas coordenadas son las mismas del punto ${otro.numero}${otro.nombre ? ` (${otro.nombre})` : ''}. Revise si tomó la foto del GPS correcta.`,
      { ok: 'Guardar así', cancel: 'Corregir' }))) {
      document.getElementById('garmin')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    if (dbmErrors.some((e) => !e.hidden)) return toast('Revise los valores de dBm', 'rojo');
    if (!(await confirmarPendientes(el))) return;
    const media = (await Promise.all(point.media.map((m) => get('media', m)))).filter(Boolean);
    const faltan = fotosFaltantes(point, media).map((u) => USOS_INFORME.find((x) => x.uso === u).titulo);
    if (faltan.length && !(await confirmDialog(
      `Falta${faltan.length > 1 ? 'n' : ''} en el informe: ${faltan.join(', ')}.\n\nTómela${faltan.length > 1 ? 's' : ''} ahora o, si ya la tomó con otro botón, elija para qué es en la lista debajo de esa foto.`,
      { ok: 'Guardar así', cancel: 'Volver al punto' }))) {
      document.querySelector('.fotos-informe')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    point.panico = panico.checked;
    point.gpsRadio = gpsRadio.checked;
    point.observacion = obs.value.trim();
    await savePoint(point);
    setLeaveGuard(null);
    toast(`Punto ${point.numero} guardado`, 'verde');
    import('../sync.js').then((m) => m.syncSoon());
    location.hash = `#/vhf/prueba/${id}`;
  };

  const sameNumber = isNew && (await byTest('points', id)).some((p) => p.numero === point.numero);

  fill(el,
    sameNumber ? h('div.banner.amarillo', {}, `Ya existe un punto ${point.numero} en esta prueba.`) : null,
    h('section.card', {}, h('div.row', {}, field('Número', numero), h('div', { style: { flex: '3 1 200px' } }, field('Nombre del sitio', nombre)))),
    h('section.card', {}, h('h2', {}, 'GPS del celular'), phoneWarn, phoneInfo,
      h('button.btn', { type: 'button', onclick: actualizar, style: { marginTop: '8px' } }, 'Actualizar ubicación')),
    h('section.card', { id: 'garmin' }, h('h2', {}, 'Coordenadas del Garmin'),
      h('div', { 'data-ocr-garmin': '' }),
      h('p.muted', {}, 'Puede escribirlas con espacios: 2 25 30.8 (grados minutos segundos).'),
      field('Latitud', h('div.dbm-line', {}, gLat, hemiBtn('lat', 'N', 'S'))),
      field('Longitud', h('div.dbm-line', {}, gLon, hemiBtn('lon', 'W', 'E'))),
      field('Altura SNM (m)', gAlt), gErr, compareBadge),
    h('div.grid2', {}, measCards),
    h('section.card', {},
      h('label.check', {}, panico, 'Botón de pánico funcionó'),
      h('label.check', {}, gpsRadio, 'GPS del radio funcionó'),
      field('Observación', obs)),
    mediaBox,
    h('div.fab-bar', {},
      h('a.btn', { href: `#/vhf/prueba/${id}` }, 'Cancelar'),
      h('button.btn.primary', { type: 'button', onclick: guardar }, 'Guardar punto')),
  );

  renderPhone();
  if (isNew) actualizar();
  setLeaveGuard(guardiaFormulario(el, () => point.media.length));

  // Optional add-ons wired by later modules (media, OCR); missing modules are skipped.
  const ctx = { el, test, point, mediaBox, gLat, gLon, gAlt, readGarmin, markPending };
  for (const mod of ['./pointMedia.js', './pointOcr.js']) {
    import(mod).then((m) => m.attach(ctx)).catch((e) => { if (!String(e.message).includes('Failed to fetch')) console.error(e); });
  }
}
