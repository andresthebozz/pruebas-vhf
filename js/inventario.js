// Inventory rules from AppSheet (PRODUCTOS, ACTIVOS) plus movements: egreso, instalación, retiro. Pure.
export const CATEGORIAS = ['ACCESORIO', 'ANTENA', 'BATERIA', 'CABLE', 'CARGADOR', 'CONECTOR', 'FUENTE / POE', 'HERRAMIENTA', 'RADIO ENLACE', 'RADIO VHF', 'REPETIDOR', 'ROUTER', 'SOLAR', 'STARLINK', 'SWITCH', 'UPS / INVERSOR'];
export const TIPOS_CONTROL = ['INDIVIDUAL', 'CANTIDAD', 'EXISTENCIA_FISICA'];
export const UNIDADES = ['UNIDAD', 'ROLLO', 'PAQUETE', 'OTRO', 'METRO', 'JUEGO', 'CAJA'];
export const CONDICIONES = ['NUEVO', 'USADO', 'REACONDICIONADO'];
export const ESTADOS = ['Bueno', 'Malo', 'Incompleto'];
export const UBICACION = { BODEGA: 'En bodega', FUERA: 'Fuera de bodega', INSTALADO: 'Instalado' };
export const MOVIMIENTOS = { INGRESO: 'Ingreso', EGRESO: 'Egreso', INSTALACION: 'Instalación', RETIRO: 'Retiro' };

const norm = (s) => String(s || '').trim().toUpperCase();

export function nombreProducto({ categoria, modelo, marca }) {
  return [categoria, modelo, marca].map((x) => String(x || '').trim()).filter(Boolean).join(' ');
}

export function validarProducto(p, lista) {
  if (!p.categoria) throw new Error('Elija la categoría.');
  if (!String(p.modelo || '').trim() || !String(p.marca || '').trim()) throw new Error('Escriba la marca y el modelo / referencia.');
  if (lista.some((x) => x.id !== p.id && norm(x.marca) === norm(p.marca) && norm(x.modelo) === norm(p.modelo))) {
    throw new Error('Ese producto ya existe. Búsquelo en la lista en vez de crearlo.');
  }
}

export function validarActivo(a, lista) {
  if (!a.producto) throw new Error('Elija el producto.');
  if (norm(a.serial) && lista.some((x) => x.id !== a.id && norm(x.serial) === norm(a.serial))) throw new Error('Ese serial ya está registrado.');
}

export function nombreEquipo(a, productos) {
  const p = productos.find((x) => x.id === a.producto);
  const base = p ? p.nombre || nombreProducto(p) : 'Equipo';
  return a.serial ? `${base} · ${a.serial}` : base;
}

/** The asset after a movement {tipo, destino, lat, lon, fecha}. */
export function aplicarMovimiento(a, m) {
  switch (m.tipo) {
    case 'INGRESO': return { ...a, ubicacion: UBICACION.BODEGA };
    case 'EGRESO':
      if (a.ubicacion === UBICACION.INSTALADO) throw new Error('El equipo está instalado: primero regístrele el retiro.');
      return { ...a, ubicacion: UBICACION.FUERA, sitio: m.destino || '' };
    case 'INSTALACION':
      if (a.ubicacion === UBICACION.INSTALADO) throw new Error('El equipo ya está instalado.');
      return { ...a, ubicacion: UBICACION.INSTALADO, sitio: m.destino || '', lat: m.lat ?? null, lon: m.lon ?? null, fechaInstalacion: m.fecha || '' };
    case 'RETIRO':
      if (a.ubicacion === UBICACION.BODEGA) throw new Error('El equipo ya está en bodega.');
      return { ...a, ubicacion: UBICACION.BODEGA, sitio: '', lat: null, lon: null };
    default: throw new Error(`Movimiento desconocido: ${m.tipo}`);
  }
}
