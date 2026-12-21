// SDT workspace: its modules. Those not built yet show as "Próximamente".
import { h, fill, setTitle } from './components.js';
import { perfil, puede } from '../perfil.js';

export const MODULOS = [
  { nombre: 'Cámara SDT', icono: '📷', href: '#/sdt/camara', texto: 'Fotos con logo y coordenadas en cada visita' },
  { nombre: 'Jornada laboral', icono: '🕘', href: '#/sdt/jornada', permiso: 'jornada', texto: 'Entrada y salida con foto, horas extra' },
  { nombre: 'Liquidación', icono: '💵', href: '#/sdt/liquidacion', permiso: 'liquidacion', texto: 'Resumen del mes, fotos y liquidación en PDF' },
  { nombre: 'Inventario', icono: '📦', href: '#/sdt/inventario', permiso: 'inventario', texto: 'Ingresos, egresos e instalaciones' },
  { nombre: 'Mantenimiento de radios', icono: '📻', href: '#/sdt/radios', texto: 'Datos y fotos de cada radio, plantilla e informe' },
  { nombre: 'Mantenimiento de repetidoras', icono: '🗼', href: '#/sdt/repetidoras', texto: 'Potencia por punto, ROE, tramos e informe' },
  { nombre: 'Pruebas VHF', icono: '📡', href: '#/vhf', texto: 'Pruebas de cobertura, rutas e informes' },
];

export async function mount(el) {
  setTitle('SDT', '#/');
  const p = await perfil();
  const tarjeta = (m) => {
    if (m.permiso && !p) return h('a.card.modulo.off', { href: '#/ajustes' }, h('span.icono', {}, m.icono), h('div', {}, h('b', {}, m.nombre), h('div.muted', {}, 'Pegue su código personal en Ajustes')));
    if (m.permiso && !puede(p, m.permiso)) return h('div.card.modulo.off', {}, h('span.icono', {}, m.icono), h('div', {}, h('b', {}, m.nombre), h('div.muted', {}, 'Su usuario no tiene este módulo')));
    return h('a.card.modulo', { href: m.href }, h('span.icono', {}, m.icono), h('div', {}, h('b', {}, m.nombre), h('div.muted', {}, m.texto)));
  };
  fill(el,
    h('img.logo-espacio', { src: 'img/sdt-logo-negro.png', alt: 'SDT Ingeniería' }),
    p?.usuario ? h('p.muted', { style: { textAlign: 'center' } }, `Usuario: ${p.usuario.nombre}`) : null,
    h('div.modulos', {}, MODULOS.map(tarjeta)),
    h('div.row', {}, h('a.btn', { href: '#/ajustes' }, 'Ajustes')),
  );
}
