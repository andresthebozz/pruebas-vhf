// Report buttons of a Mantenimiento de repetidoras visit (PDF and Excel).
import { h, toast, downloadBlob } from './components.js';
import { get } from '../db.js';
import { api } from '../sync.js';
import { pdfVisitaRep, excelVisitaRep, nombreInformeRep, fotosDeVisitaRep, enlacesDeVisitaRep } from '../repetidoras/informe.js';
import { listoRep } from '../repetidoras/modelo.js';

export function attach({ el, visita, repetidoras }) {
  const estado = h('div.muted', {});
  const hacer = (tipo) => async (ev) => {
    const btn = ev.currentTarget;
    const listos = await enlacesDeVisitaRep(repetidoras.filter(listoRep), (id) => get('media', id));
    if (!listos.length) { toast('Todavía no hay repetidoras completas y confirmadas', 'rojo'); return; }
    btn.disabled = true;
    try {
      const { fotos, faltan } = await fotosDeVisitaRep(listos, (id) => get('media', id), (driveId) => api('getMedia', { driveId }), { onProgress: (t) => { estado.textContent = t; } });
      estado.textContent = tipo === 'pdf' ? 'Armando el PDF…' : 'Armando el Excel…';
      const blob = tipo === 'pdf' ? await pdfVisitaRep({ visita, repetidoras: listos, fotos }) : await excelVisitaRep({ visita, repetidoras: listos, fotos });
      await downloadBlob(blob, nombreInformeRep(visita, tipo === 'pdf' ? 'pdf' : 'xlsx'));
      const sinTerminar = repetidoras.length - listos.length;
      estado.textContent = [faltan.length ? `No se pudieron bajar: ${faltan.join(', ')}.` : '', sinTerminar ? `${sinTerminar} repetidora(s) incompleta(s) o sin confirmar no se incluyeron.` : ''].filter(Boolean).join(' ');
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
