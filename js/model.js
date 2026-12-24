// Data model: test (prueba) and point (punto) factories and value helpers. Pure.

export const DEFAULT_OBSERVACIONES =
  'Las llamadas se generan deteniéndonos en cada punto demarcado en el recorrido, generando un conteo de uno a cinco; ' +
  'la calidad del mensaje se establece como 5 muy bueno completo el mensaje, 4 bueno, 3 Regular, 2 Deficiente, 1 Malo ' +
  'y cero se considera donde no hay comunicación a través del repetidor evaluado.';

const HEADER_DEFAULTS = {
  tipo: 'cubrimiento',
  lugar: '',
  cliente: 'SDT ingeniería',
  campo: '',
  tipoSistema: 'TRBOnet',
  repetidorModelo: 'Motorola SLR 5100',
  banda: 'VHF',
  zona: '',
  repetidores: [],
  grupos: [],
  elaboradoPor: '',
  contacto: '',
  observaciones: DEFAULT_OBSERVACIONES,
};

export function uuid() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

function today() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Creates a test (prueba) from header values, filling defaults. */
export function newTest(values) {
  const now = new Date().toISOString();
  return {
    ...HEADER_DEFAULTS,
    ...values,
    repetidores: (values.repetidores || []).map((r) => ({ nombre: r.nombre })),
    grupos: [...(values.grupos || [])],
    id: values.id || uuid(),
    fecha: values.fecha || today(),
    estado: values.estado || 'borrador',
    creado: now,
    actualizado: now,
  };
}

/** Number of measurement slots per point: one per repeater, or one for 'ruta'. */
export function measurementCount(test) {
  return test.tipo === 'ruta' ? 1 : Math.max(1, test.repetidores.length);
}

/** Labels for each measurement slot, aligned with point.dbm / point.calidad. */
export function measurementLabels(test) {
  if (test.tipo === 'ruta') return ['Medición'];
  return test.repetidores.length ? test.repetidores.map((r) => r.nombre) : ['Repetidor 1'];
}

/** Creates a point with dBm and quality defaults of 0. */
export function newPoint(test, numero) {
  const n = measurementCount(test);
  const groups = Math.max(1, test.grupos.length);
  return {
    id: uuid(),
    testId: test.id,
    numero,
    nombre: '',
    hora: new Date().toISOString(),
    phone: null,
    garmin: null,
    hemi: { lat: 'N', lon: 'W' },
    dbm: Array(n).fill(0),
    calidad: Array.from({ length: n }, () => Array(groups).fill(0)),
    panico: false,
    gpsRadio: false,
    observacion: '',
    media: [],
  };
}

/** Normalizes a typed dBm value to a negative number; throws if out of 0–150. */
export function normalizeDbm(input) {
  const s = String(input ?? '').trim().replace(',', '.');
  if (s === '') return 0;
  if (!/^-?\d+(\.\d+)?$/.test(s)) throw new Error('Revise el valor (debe estar entre 0 y 150)');
  const mag = Math.abs(parseFloat(s));
  if (mag > 150) throw new Error('Revise el valor (debe estar entre 0 y 150)');
  return mag === 0 ? 0 : -mag;
}

/** Number for a new point: each test counts on its own, from 1. */
export function nextPointNumber(points) {
  return Math.max(0, ...points.map((p) => p.numero).filter(Number.isFinite)) + 1;
}

export function siNo(v) {
  return v ? 'Sí' : 'No';
}

export function reportTitle(tipo) {
  return tipo === 'ruta' ? 'PRUEBA DE RUTA VHF' : 'PRUEBAS DE COBERTURA VHF';
}
