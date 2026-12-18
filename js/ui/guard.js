// "Leave without saving?" guard for forms: the router asks it before changing screen.
let guardia = null;

/** Sets (or clears with null) the function that decides whether the screen may be left. */
export function setLeaveGuard(fn) { guardia = fn; }

/** True when there is no guard or the guard lets the user leave. */
export async function canLeave() {
  if (!guardia) return true;
  try { return !!(await guardia()); } catch { return true; }
}

/** Text with every value typed in the form (to tell whether something changed). */
export function formSnapshot(el) {
  return [...el.querySelectorAll('input, textarea, select')]
    .map((i) => (i.type === 'checkbox' || i.type === 'radio' ? (i.checked ? '1' : '0') : i.value)).join('\u0001');
}

/**
 * Guard for a form: lets the user leave if nothing was typed and no photo was added;
 * otherwise asks. Typing is seen through the input/change events that bubble up to el
 * (values the app fills by itself fire none, so they do not count). contar() = photos now.
 */
export function guardiaFormulario(el, contar = () => 0, confirmar = null) {
  let escrito = false;
  const marcar = () => { escrito = true; };
  el.addEventListener('input', marcar);
  el.addEventListener('change', marcar);
  const n0 = contar();
  return async () => {
    if (!escrito && contar() === n0) return true;
    const ask = confirmar || (async (msg, o) => (await import('./components.js')).confirmDialog(msg, o));
    return ask('¿Salir sin guardar? Se perderá lo que llenó.', { ok: 'Salir sin guardar', cancel: 'Seguir llenando' });
  };
}
