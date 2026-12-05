// Garmin GPX import: parse waypoints/track and match waypoints to points. Pure.

function num(v) {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : null;
}

function text(el, tag) {
  return el.getElementsByTagName(tag)[0]?.textContent?.trim() ?? null;
}

/** {waypoints:[{name, lat, lon, ele, time}], track:[{lat, lon, ele, time}]} */
export function parseGPX(xmlText) {
  const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length || doc.documentElement.nodeName.toLowerCase() !== 'gpx') {
    throw new Error('El archivo no es un GPX válido');
  }
  const pt = (el) => {
    const t = text(el, 'time');
    return { lat: num(el.getAttribute('lat')), lon: num(el.getAttribute('lon')), ele: num(text(el, 'ele')), time: t ? new Date(t) : null };
  };
  const waypoints = [...doc.getElementsByTagName('wpt')].map((el) => ({ name: text(el, 'name') || '', ...pt(el) }));
  const track = [...doc.getElementsByTagName('trkpt')].map(pt);
  return { waypoints, track };
}

/**
 * Assigns waypoints to points: first by waypoint name equal to the point number,
 * then by nearest time within maxMinutes. Each waypoint is used at most once.
 */
export function matchWaypoints(points, waypoints, maxMinutes = 10) {
  const used = new Set();
  const out = [];
  const pending = [];
  for (const p of points) {
    const i = waypoints.findIndex((w, idx) => !used.has(idx) && w.name.trim() === String(p.numero));
    if (i >= 0) { used.add(i); out.push({ pointId: p.id, waypoint: waypoints[i] }); } else pending.push(p);
  }
  for (const p of pending) {
    const t = new Date(p.hora).getTime();
    let best = -1, bestDiff = Infinity;
    waypoints.forEach((w, idx) => {
      if (used.has(idx) || !w.time) return;
      const diff = Math.abs(w.time.getTime() - t);
      if (diff < bestDiff) { best = idx; bestDiff = diff; }
    });
    if (best >= 0 && bestDiff <= maxMinutes * 60000) { used.add(best); out.push({ pointId: p.id, waypoint: waypoints[best] }); }
  }
  return out;
}
