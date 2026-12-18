// Reading the radio data from the OCR text of each photo and from its QR/barcodes.
// Every reader returns only the fields it found, written as on the radio (with dots).

const limpio = (t) => String(t || '').replace(/[®•©¢]/g, ' ');
const quitarVacios = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v));

/** "Mi ID" screen: user name and radio ID. */
export function leerMiId(texto) {
  const t = limpio(texto);
  const u = t.match(/Nombre[\s:;.\-]*([A-Za-zÁÉÍÓÚÑáéíóúñ0-9][^\n]*?)\s*(?=\n|N[uú]m\b|N[uú]m\.|$)/i);
  const id = t.match(/N[uú]m[^0-9\n]{0,12}(\d{8})/i) || t.match(/\b(\d{8})\b/);
  return quitarVacios({ usuario: u?.[1].replace(/\s+/g, ' ').trim(), idRadio: id?.[1] });
}

/** "Versiones" screen: firmware (R02.25.01.1002) and codeplug (25.21.06), dots put back. */
export function leerVersiones(texto) {
  const t = limpio(texto);
  const fw = t.match(/R\s?(\d{2})\.?\s?(\d{2})\.?\s?(\d{2})\.?\s?(\d{4})/);
  const cp = t.match(/(?:Versi[oó]n\s*)?CP\b[^0-9]{0,25}(\d{2})\.?(\d{2})\.?(\d{2})\b/i);
  return quitarVacios({ firmware: fw && `R${fw[1]}.${fw[2]}.${fw[3]}.${fw[4]}`, codeplug: cp && `${cp[1]}.${cp[2]}.${cp[3]}` });
}

/** "Actualiz. SW" screen: date and time of the last software update. */
export function leerActualizacion(texto) {
  const t = limpio(texto);
  return quitarVacios({ fechaSW: t.match(/(\d{2}\/\d{2}\/\d{4})/)?.[1], horaSW: t.match(/\b(\d{1,2}:\d{2})\b/)?.[1] });
}

/** "Info. batería" screen: first use and service life (remaining capacity is not kept). */
export function leerBateria(texto) {
  const t = limpio(texto);
  const pu = t.match(/Primer\s*uso[^0-9\n]{0,15}(\d{2}\/\d{2}\/\d{4})/i) || t.match(/(\d{2}\/\d{2}\/\d{4})/);
  const vu = t.match(/Vida[^%]{0,30}?(\d{1,3})\s*%/i);
  return quitarVacios({ primerUso: pu?.[1], vidaUtil: vu && `${vu[1]}%` });
}

/** The client's asset QR: "Activo Fijo:X;Modelo: Y …;Serie:Z". */
function qrCliente(codigos) {
  for (const c of codigos || []) {
    const m = String(c).match(/Activo\s*Fijo\s*:\s*([^;]+);\s*Modelo\s*:\s*(\S+)[^;]*;\s*Serie\s*:\s*(\S+)/i);
    if (m) return { activoFijo: m[1].trim(), modelo: m[2].trim(), serie: m[3].trim() };
  }
  return null;
}

/** Back label of the radio: model, S/N and the client's asset number. */
export function leerTrasera(texto, codigos = []) {
  const t = limpio(texto);
  const qr = qrCliente(codigos);
  const sn = (codigos || []).map((c) => String(c).match(/[?&]sn=([A-Z0-9]+)/i)?.[1]).find(Boolean)
    || t.match(/\bS\s*[\/I1l|]?\s*N\s*:\s*([A-Z0-9]{6,})/)?.[1];
  const modelo = t.match(/MODEL\s*:\s*([A-Z0-9]{6,})/i)?.[1];
  return quitarVacios({ modelo: qr?.modelo || modelo, serie: qr?.serie || sn, activoFijo: qr?.activoFijo });
}

/** Battery label: part number (PMNN…), battery S/N and, from the client's QR, the radio it belongs to. */
export function leerEtiquetaBateria(texto, codigos = []) {
  const t = limpio(texto);
  const cods = (codigos || []).map(String);
  // Motorola part numbers are PMNN + 4 digits + letter(s); OCR mixes up 4/A, 8/B, 0/O, 1/I, 5/S in the digits.
  const DIG = { A: '4', B: '8', O: '0', D: '0', Q: '0', I: '1', L: '1', S: '5', Z: '2', G: '6' };
  const parteTxt = t.match(/\bPMNN(\w{4})([A-Z]{1,2})\b/i);
  const parte = cods.find((c) => /^PMNN\w+$/i.test(c))
    || (parteTxt && `PMNN${parteTxt[1].toUpperCase().replace(/[ABODQILSZG]/g, (ch) => DIG[ch])}${parteTxt[2].toUpperCase()}`);
  // After the "SN:" label (OCR often reads it "8N" or "5N", and 0 as O) or any 12-character hex code.
  const trasSN = t.match(/\b[S58]\s?\/?\s?N\s*[:.]?\s*([0-9A-FO]{12})\b/i)?.[1]?.toUpperCase().replace(/O/g, '0');
  const serie = cods.find((c) => /^[0-9A-F]{12}$/i.test(c)) || (trasSN && /^[0-9A-F]{12}$/.test(trasSN) ? trasSN : null) || t.match(/\b([0-9A-F]{12})\b/)?.[1];
  return quitarVacios({ parteBateria: parte, serieBateria: serie, serieRadioQR: qrCliente(cods)?.serie });
}

/** Reader for each photo that carries data (the front photo has none). */
export const LECTORES = {
  miId: (t) => leerMiId(t),
  versiones: (t) => leerVersiones(t),
  actualizacion: (t) => leerActualizacion(t),
  bateriaInfo: (t) => leerBateria(t),
  trasera: (t, c) => leerTrasera(t, c),
  bateria: (t, c) => leerEtiquetaBateria(t, c),
};
