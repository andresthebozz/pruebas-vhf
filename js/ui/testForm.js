// Nueva prueba / editar encabezado: tipo, lugar, zona (repetidores), datos fijos.
import { h, fill, field, toast, setTitle } from './components.js';
import { get, getSetting, setSetting, byTest } from '../db.js';
import { newTest } from '../model.js';
import { saveTest, getZonas, saveZona } from '../store.js';

const TEXT_FIELDS = [
  ['cliente', 'Cliente'],
  ['campo', 'Campo / Sector'],
  ['tipoSistema', 'Tipo de sistema'],
  ['repetidorModelo', 'Marca y modelo del repetidor'],
  ['banda', 'Banda'],
  ['elaboradoPor', 'Elaborado por'],
  ['contacto', 'Contacto'],
];
const FIXED_KEYS = ['tipo', 'cliente', 'campo', 'tipoSistema', 'repetidorModelo', 'banda', 'elaboradoPor', 'contacto', 'zona', 'grupos'];

export async function mount(el, { id }) {
  const editing = id ? await get('tests', id) : null;
  const hasPoints = editing ? (await byTest('points', id)).length > 0 : false;
  setTitle(editing ? 'Editar encabezado' : 'Nueva prueba', editing ? `#/vhf/prueba/${id}` : '#/vhf');

  const fijo = (await getSetting('encabezadoFijo', {})) || {};
  const state = editing ? structuredClone(editing) : newTest({ ...fijo, lugar: '' });
  let zonas = await getZonas();
  const locked = hasPoints; // tipo/zona/grupos fixed once points exist (point arrays depend on them)

  // --- tipo de prueba
  const tipoBox = h('div.toggle2', {});
  const renderTipo = () => tipoBox.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === state.tipo)));
  for (const [v, t, s] of [['cubrimiento', 'Prueba de cubrimiento', 'Repetidor por repetidor'], ['ruta', 'Prueba de ruta', 'Un solo dato por punto']]) {
    tipoBox.append(h('button', { type: 'button', 'data-v': v, disabled: locked, onclick: () => { state.tipo = v; renderTipo(); } }, t, h('small', {}, s)));
  }
  renderTipo();

  // --- lugar
  const lugar = h('input', { value: state.lugar, placeholder: 'Ej.: Cobertura Repetidor Cerro Neiva' });
  const lugarErr = h('div.error', { hidden: true });

  // --- zona y repetidores
  const zonaSel = h('select', { disabled: locked });
  const repList = h('div', {});
  const zonaEditor = h('div', { hidden: true });
  const renderZonas = () => {
    zonaSel.replaceChildren(h('option', { value: '' }, '— Elija la zona —'),
      ...zonas.map((z) => h('option', { value: z.nombre, selected: z.nombre === state.zona }, `${z.nombre} (${z.repetidores.length})`)));
    const z = zonas.find((x) => x.nombre === state.zona);
    if (z && !locked) state.repetidores = z.repetidores.map((nombre) => ({ nombre }));
    repList.replaceChildren(state.repetidores.length
      ? h('div.muted', {}, 'Repetidores: ' + state.repetidores.map((r) => r.nombre).join(', '))
      : h('div.muted', {}, 'Elija una zona o cree una nueva.'));
  };
  zonaSel.addEventListener('change', () => { state.zona = zonaSel.value; renderZonas(); });

  const zNombre = h('input', { placeholder: 'Ej.: Huila' });
  const zReps = h('textarea', { placeholder: 'Un repetidor por renglón\nNeiva\nHochas\nNieves\nCañada', rows: 5 });
  const abrirEditor = (z) => {
    zNombre.value = z?.nombre || '';
    zReps.value = (z?.repetidores || []).join('\n');
    zonaEditor.hidden = false;
    zNombre.focus();
  };
  const guardarZona = async () => {
    const nombre = zNombre.value.trim();
    const reps = zReps.value.split('\n').map((s) => s.trim()).filter(Boolean);
    if (!nombre) return toast('Escriba el nombre de la zona', 'rojo');
    if (reps.length < 1 || reps.length > 8) return toast('La zona debe tener entre 1 y 8 repetidores', 'rojo');
    zonas = await saveZona({ nombre, repetidores: reps });
    state.zona = nombre;
    zonaEditor.hidden = true;
    renderZonas();
    toast('Zona guardada', 'verde');
  };
  zonaEditor.append(
    field('Nombre de la zona', zNombre),
    field('Repetidores (uno por renglón, máximo 8)', zReps),
    h('div.row', {},
      h('button.btn', { type: 'button', onclick: () => { zonaEditor.hidden = true; } }, 'Cancelar'),
      h('button.btn.primary', { type: 'button', onclick: guardarZona }, 'Guardar zona')));
  renderZonas();

  // --- grupos SEG / OPS
  const gruposBox = h('div.chips', {});
  const renderGrupos = () => gruposBox.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String((b.dataset.v === 'si') === (state.grupos.length > 0))));
  gruposBox.append(
    h('button', { type: 'button', 'data-v': 'no', disabled: locked, onclick: () => { state.grupos = []; renderGrupos(); } }, 'Una calificación'),
    h('button', { type: 'button', 'data-v': 'si', disabled: locked, onclick: () => { state.grupos = ['SEG', 'OPS']; renderGrupos(); } }, 'Separar SEG / OPS'));
  renderGrupos();

  // --- datos fijos
  const inputs = {};
  for (const [k] of TEXT_FIELDS) inputs[k] = h('input', { value: state[k] || '' });
  const fecha = h('input', { type: 'date', value: state.fecha });

  const guardar = async () => {
    state.lugar = lugar.value.trim();
    lugarErr.hidden = !!state.lugar;
    if (!state.lugar) { lugarErr.textContent = 'Escriba el nombre del lugar'; lugar.focus(); return; }
    if (state.tipo === 'cubrimiento' && !state.repetidores.length) return toast('Elija la zona con sus repetidores', 'rojo');
    for (const [k] of TEXT_FIELDS) state[k] = inputs[k].value.trim();
    state.fecha = fecha.value || state.fecha;
    if (!editing) state.estado = 'en_curso';
    await saveTest(state);
    const keep = {};
    for (const k of FIXED_KEYS) keep[k] = state[k];
    await setSetting('encabezadoFijo', keep);
    location.hash = `#/vhf/prueba/${state.id}`;
  };

  fill(el,
    h('section.card', {}, h('h2', {}, 'Tipo de prueba'), tipoBox,
      locked ? h('div.muted', {}, 'El tipo, la zona y los grupos no se pueden cambiar porque la prueba ya tiene puntos.') : null),
    h('section.card', {},
      field('Nombre del lugar / recorrido *', lugar), lugarErr,
      field('Fecha', fecha)),
    h('section.card', {},
      h('h2', {}, 'Zona y repetidores'),
      field('Zona', zonaSel),
      repList,
      locked ? null : h('div.row', { style: { marginTop: '10px' } },
        h('button.btn', { type: 'button', onclick: () => abrirEditor(null) }, '+ Nueva zona'),
        h('button.btn', { type: 'button', onclick: () => abrirEditor(zonas.find((z) => z.nombre === state.zona)) }, 'Editar zona')),
      zonaEditor,
      h('h2', { style: { marginTop: '14px' } }, 'Calidad de la llamada'),
      gruposBox),
    h('section.card', {}, h('h2', {}, 'Datos del informe'), TEXT_FIELDS.map(([k, label]) => field(label, inputs[k]))),
    h('button.btn.primary.big', { type: 'button', onclick: guardar }, editing ? 'Guardar' : 'Iniciar recorrido'),
  );
}
