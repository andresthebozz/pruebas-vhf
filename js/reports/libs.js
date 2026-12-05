// Loads the bundled report libraries (classic scripts) on demand.
const loaded = {};

export function loadScript(relPath) {
  const src = new URL(`../../vendor/${relPath}`, import.meta.url).href;
  if (!loaded[src]) {
    loaded[src] = new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = res;
      s.onerror = () => { delete loaded[src]; rej(new Error(`No se pudo cargar ${relPath}`)); };
      document.head.append(s);
    });
  }
  return loaded[src];
}

export async function loadExcelJS() {
  if (!globalThis.ExcelJS) await loadScript('exceljs.min.js');
  return globalThis.ExcelJS;
}

export async function loadJsPDF() {
  if (!globalThis.jspdf) await loadScript('jspdf.umd.min.js');
  await loadScript('jspdf.plugin.autotable.min.js');
  return globalThis.jspdf.jsPDF;
}

export async function blobToDataURL(blob) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = () => rej(r.error);
    r.readAsDataURL(blob);
  });
}

export async function imageSize(blob) {
  const bmp = await createImageBitmap(blob);
  return { width: bmp.width, height: bmp.height };
}

/** Safe file name: "Cobertura VHF – <lugar> – <fecha>.<ext>" */
export function reportFileName(test, ext) {
  const tipo = test.tipo === 'ruta' ? 'Ruta VHF' : 'Cobertura VHF';
  const lugar = String(test.lugar || 'Prueba').replace(/[\\/:*?"<>|]/g, '-').slice(0, 80);
  return `${tipo} – ${lugar} – ${test.fecha}.${ext}`;
}

/** Re-encodes an image as JPEG (much smaller than PNG inside PDFs). */
export async function toJpeg(blob, quality = 0.85) {
  const bmp = await createImageBitmap(blob);
  const c = document.createElement('canvas');
  c.width = bmp.width; c.height = bmp.height;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(bmp, 0, 0);
  return new Promise((res) => c.toBlob(res, 'image/jpeg', quality));
}
