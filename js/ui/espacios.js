// SHEKINAAP home: one card per workspace.
import { h, fill, setTitle } from './components.js';

export const ESPACIOS = [
  { id: 'sdt', nombre: 'SDT Ingeniería', href: '#/sdt', logo: 'img/sdt-logo-negro.png' },
];

export async function mount(el) {
  setTitle('SHEKINAAP', null);
  fill(el,
    h('p.muted', {}, 'Elija el espacio de trabajo'),
    ESPACIOS.map((e) => h('a.card.espacio', { href: e.href },
      h('img', { src: e.logo, alt: e.nombre }),
      h('b', {}, e.nombre))),
    h('div.row', {}, h('a.btn', { href: '#/ajustes' }, 'Ajustes')),
  );
}
