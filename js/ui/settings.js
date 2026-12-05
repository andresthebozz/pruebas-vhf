// Ajustes: server connection and Garmin-vs-phone thresholds.
import { h, fill, field, toast, setTitle } from './components.js';
import { loadSettings, saveSettings } from '../settings.js';
import { parseConfig } from '../config.js';

export async function mount(el) {
  setTitle('Ajustes', '#/');
  const s = await loadSettings();
  const url = h('input', { type: 'url', value: s.serverUrl, placeholder: 'https://script.google.com/macros/s/…/exec' });
  const clave = h('input', { type: 'password', value: s.clave, autocomplete: 'off' });
  const pegar = h('textarea', { placeholder: 'vhf1:…', rows: 3, style: { minHeight: '70px' } });
  const amarillo = h('input', { type: 'number', inputmode: 'numeric', value: s.umbralAmarillo, min: 1 });
  const rojo = h('input', { type: 'number', inputmode: 'numeric', value: s.umbralRojo, min: 1 });
  const altura = h('input', { type: 'number', inputmode: 'numeric', value: s.umbralAltura, min: 1 });

  const aplicarCodigo = () => {
    try {
      const c = parseConfig(pegar.value);
      url.value = c.serverUrl;
      clave.value = c.clave;
      pegar.value = '';
      toast('Configuración cargada. Toque Guardar.', 'verde');
    } catch (e) {
      toast(e.message, 'rojo');
    }
  };

  const guardar = async () => {
    const a = Number(amarillo.value), r = Number(rojo.value), al = Number(altura.value);
    if (!(a > 0 && r > a && al > 0)) {
      toast('Revise los umbrales: el rojo debe ser mayor que el amarillo.', 'rojo');
      return;
    }
    await saveSettings({ serverUrl: url.value.trim(), clave: clave.value, umbralAmarillo: a, umbralRojo: r, umbralAltura: al });
    toast('Ajustes guardados', 'verde');
  };

  fill(el, 
    h('section.card', {},
      h('h2', {}, 'Conexión con Google Drive'),
      field('Código de configuración', pegar, 'Pegue el texto que muestra la página de configuración del servidor.'),
      h('button.btn', { type: 'button', onclick: aplicarCodigo }, 'Usar código'),
      field('Dirección del servidor', url),
      field('Clave', clave)),
    h('section.card', {},
      h('h2', {}, 'Comparación Garmin vs. celular'),
      h('div.row', {},
        field('Amarillo desde (m)', amarillo),
        field('Rojo desde (m)', rojo),
        field('Aviso de altura (m)', altura))),
    h('button.btn.primary.big', { type: 'button', onclick: guardar }, 'Guardar'),
  );
}
