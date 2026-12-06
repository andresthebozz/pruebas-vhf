// SDT workspace: its modules. Those not built yet show as "Próximamente".
import { h, fill, setTitle } from './components.js';

export const MODULOS = [
  { nombre: 'Cámara SDT', icono: '📷', href: '#/sdt/camara', texto: 'Fotos con logo y coordenadas en cada visita' },
  { nombre: 'Jornada laboral', icono: '🕘', texto: 'Entrada y salida con foto, horas extra' },
  { nombre: 'Liquidación', icono: '💵', texto: 'Resumen del mes y liquidación en PDF' },
  { nombre: 'Inventario', icono: '📦', texto: 'Ingresos, egresos e instalaciones' },
  { nombre: 'Pruebas VHF', icono: '📡', href: '#/vhf', texto: 'Pruebas de cobertura, rutas e informes' },
];

export async function mount(el) {
  setTitle('SDT', '#/');
  fill(el,
    h('img.logo-espacio', { src: 'img/sdt-logo-negro.png', alt: 'SDT Ingeniería' }),
    h('div.modulos', {}, MODULOS.map((m) => h(m.href ? 'a.card.modulo' : 'div.card.modulo.off', m.href ? { href: m.href } : {},
      h('span.icono', {}, m.icono),
      h('div', {}, h('b', {}, m.nombre), h('div.muted', {}, m.href ? m.texto : 'Próximamente'))))),
    h('div.row', {}, h('a.btn', { href: '#/ajustes' }, 'Ajustes')),
  );
}
