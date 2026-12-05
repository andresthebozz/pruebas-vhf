// Call-quality colors and summaries. Pure.

export const COLORS = { verde: '#1e8e3e', amarillo: '#f9ab00', rojo: '#d93025' };

export function qualityColor(q) {
  if (q >= 5) return 'verde';
  if (q >= 3) return 'amarillo';
  return 'rojo';
}

/** Quality of one repeater (measurement slot): the worst of its groups. */
export function repeaterQuality(point, repIdx) {
  const qs = point.calidad[repIdx] || [0];
  return Math.min(...qs);
}

/** Overall point quality: the best repeater. */
export function pointQuality(point) {
  return Math.max(...point.calidad.map((_, i) => repeaterQuality(point, i)));
}

export function summary(points, repIdx) {
  const s = { verde: 0, amarillo: 0, rojo: 0, total: points.length };
  for (const p of points) s[qualityColor(repeaterQuality(p, repIdx))]++;
  const pct = (n) => (s.total ? Math.round((n / s.total) * 1000) / 10 : 0);
  s.pct = { verde: pct(s.verde), amarillo: pct(s.amarillo), rojo: pct(s.rojo) };
  return s;
}
