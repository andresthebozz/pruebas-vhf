// Small UI helpers shared by all screens.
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

export function dot(color) {
  return h('span.dot', { style: { background: `var(--${color})` } });
}

export function setTitle(text, back) {
  document.getElementById('titulo').textContent = text;
  const b = document.getElementById('atras');
  b.hidden = !back;
  b.onclick = back ? () => { location.hash = back; } : null;
}

export function downloadBlob(blob, name) {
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
