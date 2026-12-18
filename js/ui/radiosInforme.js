// Report buttons of a Mantenimiento de radios visit (PDF and Excel).
import { h, toast, downloadBlob } from './components.js';
import { get } from '../db.js';
import { api } from '../sync.js';
import { pdfRevision, excelRevision, nombreInforme, fotosDeRevision, enlacesDeRevision } from '../radios/informe.js';
import { listoParaInforme } from '../radios/modelo.js';

export function attach({ el, revision, radios }) {
  const estado = h('div.muted', {});
  const hacer = (tipo) => async (ev) => {
    const btn = ev.currentTarget;
    const listos = await enlacesDeRevision(radios.filter(listoParaInforme), (id) => get('media', id));
    if (!listos.length) { toast('Todavía no hay radios con sus 7 fotos y los datos confirmados', 'rojo'); return; }
    btn.disabled = true;
    try {
      const { fotos, faltan } = await fotosDeRevision(listos, (id) => get('media', id), (driveId) => api('getMedia', { driveId }), { onProgress: (t) => { estado.textContent = t; } });
      estado.textContent = tipo === 'pdf' ? 'Armando el PDF…' : 'Armando el Excel…';
      const blob = tipo === 'pdf' ? await pdfRevision({ revision, radios: listos, fotos }) : await excelRevision({ revision, radios: listos, fotos });
      await downloadBlob(blob, nombreInforme(revision, tipo === 'pdf' ? 'pdf' : 'xlsx'));
      const sinTerminar = radios.length - listos.length;
      estado.textContent = [faltan.length ? `No se pudieron bajar: ${faltan.join(', ')}.` : '', sinTerminar ? `${sinTerminar} radio(s) sin sus 7 fotos o sin confirmar no se incluyeron.` : ''].filter(Boolean).join(' ');
    } catch (e) {
      console.error(e);
      estado.textContent = '';
      toast(`No se pudo hacer el informe: ${e.message}`, 'rojo');
    } finally {
      btn.disabled = false;
    }
  };
  el.replaceChildren(h('section.card', { style: { width: '100%' } }, h('h2', {}, 'Informe'),
    h('div.row', {},
      h('button.btn.primary', { type: 'button', onclick: hacer('pdf') }, '📄 Informe PDF'),
      h('button.btn.primary', { type: 'button', onclick: hacer('excel') }, '📊 Informe Excel')),
    estado));
}
