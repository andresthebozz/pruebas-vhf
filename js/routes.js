// Route table: SHEKINAAP home (#/), SDT space (#/sdt…) and the Pruebas VHF module (#/vhf…).
const ROUTES = [
  [/^#?\/?$/, () => import('./ui/espacios.js')],
  [/^#\/sdt$/, () => import('./ui/sdt.js')],
  [/^#\/sdt\/camara$/, () => import('./ui/camara.js')],
  [/^#\/sdt\/camara\/([\w-]+)$/, () => import('./ui/camara.js'), (m) => ({ id: m[1] })],
  [/^#\/sdt\/jornada$/, () => import('./ui/jornada.js')],
  [/^#\/sdt\/jornada\/([\w-]+)$/, () => import('./ui/jornada.js'), (m) => ({ id: m[1] })],
  [/^#\/sdt\/liquidacion$/, () => import('./ui/liquidacion.js')],
  [/^#\/sdt\/inventario$/, () => import('./ui/inventario.js')],
  [/^#\/sdt\/inventario\/(\w+)(?:\/([\w-]+))?(?:\?\w*)?$/, () => import('./ui/inventario.js'), (m) => ({ vista: m[1], id: m[2] })],
  [/^#\/sdt\/radios$/, () => import('./ui/radios.js')],
  [/^#\/sdt\/radios\/nueva$/, () => import('./ui/radios.js'), () => ({ vista: 'nueva' })],
  [/^#\/sdt\/radios\/([\w-]+)\/radio\/([\w-]+)$/, () => import('./ui/radioForm.js'), (m) => ({ id: m[1], rid: m[2] })],
  [/^#\/sdt\/radios\/([\w-]+)$/, () => import('./ui/radios.js'), (m) => ({ id: m[1] })],
  [/^#\/sdt\/repetidoras$/, () => import('./ui/repetidoras.js')],
  [/^#\/sdt\/repetidoras\/nueva$/, () => import('./ui/repetidoras.js'), () => ({ vista: 'nueva' })],
  [/^#\/sdt\/repetidoras\/([\w-]+)\/rep\/([\w-]+)$/, () => import('./ui/repetidoraForm.js'), (m) => ({ id: m[1], rid: m[2] })],
  [/^#\/sdt\/repetidoras\/([\w-]+)$/, () => import('./ui/repetidoras.js'), (m) => ({ id: m[1] })],
  [/^#\/ajustes$/, () => import('./ui/settings.js')],
  [/^#\/vhf$/, () => import('./ui/home.js')],
  [/^#\/vhf\/prueba\/nueva$/, () => import('./ui/testForm.js')],
  [/^#\/vhf\/prueba\/([\w-]+)\/editar$/, () => import('./ui/testForm.js'), (m) => ({ id: m[1] })],
  [/^#\/vhf\/prueba\/([\w-]+)\/punto\/([\w-]+)$/, () => import('./ui/pointForm.js'), (m) => ({ id: m[1], pid: m[2] })],
  [/^#\/vhf\/prueba\/([\w-]+)\/finalizar$/, () => import('./ui/finish.js'), (m) => ({ id: m[1] })],
  [/^#\/vhf\/prueba\/([\w-]+)$/, () => import('./ui/run.js'), (m) => ({ id: m[1] })],
  [/^#\/vhf\/informes$/, () => import('./ui/reports.js')],
  [/^#\/vhf\/informes\/([\w-]+)(?:\?drive)?$/, () => import('./ui/reports.js'), (m) => ({ id: m[1] })],
];

/** Old Pruebas VHF links (#/prueba/…, #/informes…) → their new place under #/vhf. */
export function legacyRedirect(hash) {
  return /^#\/(prueba|informes)(\/|\?|$)/.test(hash) ? hash.replace(/^#\//, '#/vhf/') : null;
}

/** {load, params} for a screen, {redirect} for an old link, or null. */
export function matchRoute(hash) {
  const to = legacyRedirect(hash);
  if (to) return { redirect: to };
  for (const [re, load, params] of ROUTES) {
    const m = hash.match(re);
    if (m) return { load, params: params ? params(m) : {} };
  }
  return null;
}

/** Lets later modules add their screens. */
export function addRoutes(list) { ROUTES.push(...list); }
