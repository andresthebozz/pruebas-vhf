// Small UI helpers shared by all screens.
import { nativeCap } from '../gps.js';
import { qualityColor } from '../quality.js';

/** Creates an element: h('div.card', {onclick}, child, ...). */
export function h(tag, attrs = {}, ...children) {
  const [name, ...classes] = tag.split('.');
  const el = document.createElement(name);
  if (classes.length) el.className = classes.join(' ');
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k in el && k !== 'list' && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export function field(label, input, hint) {
  return h('label.field', {}, h('span', {}, label), input, hint ? h('div.muted', {}, hint) : null);
}

/**
 * Six big buttons 0–5 colored by quality. Returns the element; value read via onChange.
 */
export function qualityPicker(value, onChange) {
  const wrap = h('div.quality', { role: 'group' });
  const render = (v) => {
    wrap.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.q) === v)));
  };
  for (let q = 0; q <= 5; q++) {
    wrap.append(h(`button.${qualityColor(q)}`, {
      type: 'button',
      'data-q': String(q),
      'aria-label': `Calidad ${q}`,
      onclick: () => { render(q); onChange(q); },
    }, String(q)));
  }
  render(value);
  return wrap;
}

let toastTimer = null;
export function toast(msg, level = '') {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.className = `show ${level}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = ''; }, 3500);
}

export function confirmDialog(msg, { ok = 'Sí', cancel = 'Cancelar' } = {}) {
  return new Promise((resolve) => {
    const dlg = h('dialog', {},
      h('div', { style: { whiteSpace: 'pre-line' } }, msg),
      h('div.row', {},
        h('button.btn', { type: 'button', onclick: () => close(false) }, cancel),
        h('button.btn.primary', { type: 'button', onclick: () => close(true) }, ok)));
    function close(v) { dlg.close(); dlg.remove(); resolve(v); }
    document.body.append(dlg);
    dlg.showModal();
  });
}

/**
 * Values read from a photo still in yellow: asks once "¿Están bien?" and, if yes, confirms them all.
 * Returns true to go on saving (nothing pending, or the user said yes); false to go back and check them.
 */
export async function confirmarPendientes(el) {
  const pend = [...el.querySelectorAll('input.pendiente')];
  if (!pend.length) return true;
  const nombres = [...new Set(pend.map((i) => i.closest('label')?.querySelector('span')?.textContent?.replace(/\s*\*$/, '').trim()).filter(Boolean))];
  const ok = await confirmDialog(`Estos datos se leyeron de la foto:\n${nombres.length ? nombres.join(', ') : `${pend.length} campo(s)`}\n\n¿Están bien, igual que en la foto?`, { ok: 'Sí, están bien', cancel: 'Revisar' });
  if (!ok) { pend[0].scrollIntoView?.({ behavior: 'smooth', block: 'center' }); return false; }
  pend.forEach((i) => i.classList.remove('pendiente'));
  el.querySelectorAll('button.confirmar').forEach((b) => b.remove());
  return true;
}

/**
 * Opens a photo full screen, to read what it shows. A tap zooms in on that spot (and out again);
 * the zoomed photo moves with the finger, and − / + change the size.
 */
export function verImagen(blob, titulo = 'Foto') {
  const url = URL.createObjectURL(blob);
  let nivel = 1;
  const img = h('img', { src: url, alt: titulo });
  const caja = h('div.visor-caja', {}, img);
  const ajustar = (n, fx = 0.5, fy = 0.5) => { // fx, fy: spot of the photo (0–1) to leave in the centre
    nivel = Math.min(6, Math.max(1, n));
    const base = Math.min(caja.clientWidth, caja.clientHeight * ((img.naturalWidth / img.naturalHeight) || 1));
    img.style.width = `${Math.round(base * nivel)}px`;
    caja.scrollLeft = img.offsetWidth * fx - caja.clientWidth / 2;
    caja.scrollTop = img.offsetHeight * fy - caja.clientHeight / 2;
  };
  const centro = () => [(caja.scrollLeft + caja.clientWidth / 2) / img.offsetWidth, (caja.scrollTop + caja.clientHeight / 2) / img.offsetHeight].map((x) => Math.min(1, Math.max(0, x || 0)));
  img.onload = () => ajustar(1);
  img.onclick = (e) => {
    const r = img.getBoundingClientRect();
    ajustar(nivel > 1 ? 1 : 3, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
  };
  const cerrar = () => dlg.close();
  const girar = () => ajustar(nivel, ...centro());
  const dlg = h('dialog.visor', { 'aria-label': titulo },
    caja,
    h('div.visor-barra', {},
      h('button.btn', { type: 'button', 'aria-label': 'Alejar', onclick: () => ajustar(nivel / 1.5, ...centro()) }, '−'),
      h('button.btn', { type: 'button', 'aria-label': 'Acercar', onclick: () => ajustar(nivel * 1.5, ...centro()) }, '+'),
      h('button.btn.primary', { type: 'button', onclick: cerrar }, 'Cerrar')));
  dlg.addEventListener('close', () => {
    window.removeEventListener('hashchange', cerrar); window.removeEventListener('resize', girar);
    URL.revokeObjectURL(url); dlg.remove();
  });
  window.addEventListener('hashchange', cerrar);
  window.addEventListener('resize', girar);
  document.body.append(dlg);
  dlg.showModal();
  return dlg;
}

export function dot(color) {
  return h('span.dot', { style: { background: `var(--${color})` } });
}

export function setTitle(text, back) {
  document.getElementById('titulo').textContent = text;
  const b = document.getElementById('atras');
  b.hidden = !back;
  b.onclick = back ? () => { location.hash = back; } : null;
}

/** Saves a file. In the Android app (no browser downloads) it opens the Share sheet instead. */
export async function downloadBlob(blob, name, { cap = nativeCap('Share') && nativeCap('Filesystem') } = {}) {
  if (cap) {
    const data = await new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result).split(',')[1]);
      r.onerror = () => reject(r.error);
      r.readAsDataURL(blob);
    });
    const { uri } = await cap.nativePromise('Filesystem', 'writeFile', { path: name, data, directory: 'CACHE' });
    await cap.nativePromise('Share', 'share', { title: name, files: [uri] });
    return;
  }
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/** Replaces el's children, skipping null/false entries. */
export function fill(el, ...kids) {
  el.replaceChildren(...kids.flat().filter((k) => k !== null && k !== undefined && k !== false));
}
