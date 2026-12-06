// Ajustes: server connection and Garmin-vs-phone thresholds.
import { h, fill, field, toast, setTitle } from './components.js';
import { loadSettings, saveSettings } from '../settings.js';
import { parseConfig, encodeConfig } from '../config.js';
import { api } from '../sync.js';
import { nativeCap } from '../gps.js';
import { perfil, actualizarPerfil, borrarPerfil } from '../perfil.js';

export async function mount(el) {
  setTitle('Ajustes', '#/');
  const s = await loadSettings();
  const url = h('input', { type: 'url', value: s.serverUrl, placeholder: 'https://script.google.com/macros/s/…/exec' });
  const clave = h('input', { type: 'password', value: s.clave, autocomplete: 'off' });
  const pegar = h('textarea', { placeholder: 'shk1:… (código personal) o vhf1:…', rows: 3, style: { minHeight: '70px' } });
  let token = s.token;
  const yo = await perfil();
  const quien = h('div.banner.info', { hidden: !token }, token ? `Código personal de ${yo?.usuario?.nombre || 'este usuario'}` : '');
  const amarillo = h('input', { type: 'number', inputmode: 'numeric', value: s.umbralAmarillo, min: 1 });
  const rojo = h('input', { type: 'number', inputmode: 'numeric', value: s.umbralRojo, min: 1 });
  const altura = h('input', { type: 'number', inputmode: 'numeric', value: s.umbralAltura, min: 1 });

  const aplicarCodigo = () => {
    try {
      const c = parseConfig(pegar.value);
      url.value = c.serverUrl;
      clave.value = c.clave;
      token = c.token || '';
      quien.hidden = !token;
      quien.textContent = token ? `Código personal de ${c.nombre}` : '';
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
    await saveSettings({ serverUrl: url.value.trim(), clave: clave.value, token, umbralAmarillo: a, umbralRojo: r, umbralAltura: al });
    if (!token) await borrarPerfil();
    if (!url.value.trim()) { toast('Ajustes guardados', 'verde'); return; }
    toast('Guardado. Probando conexión…');
    try {
      await api('ping');
      if (token) {
        const p = await actualizarPerfil();
        toast(`Conectado como ${p.usuario.nombre} (${p.usuario.roles.join(', ')}) ✓`, 'verde');
      } else toast('Conectado con Google Drive ✓', 'verde');
    } catch (e) {
      toast(`Guardado, pero no conecta: ${e.message}`, 'rojo');
    }
  };

  const compartir = async () => {
    if (!url.value.trim() || !clave.value) { toast('Primero llene la dirección y la clave.', 'rojo'); return; }
    const codigo = encodeConfig({ serverUrl: url.value.trim(), clave: clave.value });
    try { await navigator.clipboard.writeText(codigo); toast('Código copiado. Envíelo solo a quien use la app.', 'verde'); }
    catch { pegar.value = codigo; pegar.select(); toast('Copie el código del recuadro.', 'verde'); }
  };

  const modo = nativeCap('BackgroundGeolocation')
    ? h('div.banner.verde', {}, 'App Android: la ruta se graba con la pantalla apagada y mientras usa otras apps.')
    : h('div.banner.amarillo', {}, 'Versión web: la ruta solo se graba con la app abierta en pantalla. En Android instale la app: ',
      h('a', { href: 'descargas/pruebas-vhf.apk' }, 'descargar app Android'), '.');
  fill(el,
    modo,
    h('section.card', {},
      h('h2', {}, 'Conexión con Google Drive'),
      quien,
      field('Código de configuración', pegar, 'Pegue su código personal (shk1:, sale en la hoja: SHEKINAAP → Código personal de un usuario). Para Jornada, Liquidación e Inventario hace falta el código personal; el código vhf1: solo sirve para Pruebas VHF y Cámara SDT.'),
      h('button.btn', { type: 'button', onclick: aplicarCodigo }, 'Usar código'),
      field('Dirección del servidor', url),
      field('Clave', clave),
      h('button.btn', { type: 'button', onclick: compartir }, 'Copiar código para otro celular')),
    h('section.card', {},
      h('h2', {}, 'Comparación Garmin vs. celular'),
      h('div.row', {},
        field('Amarillo desde (m)', amarillo),
        field('Rojo desde (m)', rojo),
        field('Aviso de altura (m)', altura))),
    h('button.btn.primary.big', { type: 'button', onclick: guardar }, 'Guardar y probar conexión'),
  );
}
