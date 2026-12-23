// Ocena prometa po občinskih ulicah in parkirani avtomobili. Števcev tu ni: promet ulice je ocenjen iz
// števila stanovanj ob njej (stavbe iz katastra/OSM), parkirna mesta so ob hišah in na parkiriščih iz OSM.
// Vse je OCENA, v modelu tudi tako označena.

const LOCAL_KINDS = new Set(['residential', 'unclassified', 'living_street']);
const MAIN_KINDS = new Set(['primary', 'secondary', 'tertiary']);
const NOT_HOME = /industrial|church|chapel|shed|garage|tower|cabin|cowshed|farm_auxiliary|retail|public|barn|hut|kiosk|service|roof|transformer/;
const TRIPS_PER_UNIT = 4.5; // voženj z osebnim vozilom na gospodinjstvo na dan (odhod + prihod)
// občina Črna na Koroškem: ~3250 prebivalcev, ~1250 gospodinjstev (SURS); v modelu je večina naselij,
// zato vsoto ocenjenih stanovanj (med stavbami so tudi gospodarska poslopja) umerimo na ~1100
const HOUSEHOLDS = 1100;
export const LOCAL_MIX = { car: 0.9, van: 0.06, medium: 0.015, moto: 0.025 };

const r1 = v => Math.round(v * 10) / 10;
const dist2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;
const lengthOf = pts => pts.reduce((s, p, i) => (i ? s + Math.sqrt(dist2(p, pts[i - 1])) : 0), 0);

// najbližja točka na lomljenki: { d, s (razdalja vzdolž), p, t (smerni vektor odseka) }
function project(pts, [x, y]) {
  let best = { d: Infinity }, acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1], [bx, by] = pts[i];
    const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy, L = Math.sqrt(L2);
    const u = L2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2)) : 0;
    const px = ax + u * dx, py = ay + u * dy, d = Math.hypot(x - px, y - py);
    if (d < best.d) best = { d, s: acc + u * L, p: [px, py], t: L ? [dx / L, dy / L] : [1, 0] };
    acc += L;
  }
  return best;
}

// odseke ulic z istim imenom spnemo v čim daljše lomljenke (stikajoča krajišča). Enosmerne odseke
// (OSM oneway; o = -1 pomeni proti smeri risanja) spenjamo le med sabo in le v smeri vožnje.
function chains(roads) {
  const groups = new Map();
  for (const r of roads) {
    if (!LOCAL_KINDS.has(r.k) || r.pts.length < 2) continue;
    const k = `${r.o ? '>' : ''}${r.n || `#${groups.size}`}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r.o === -1 ? r.pts.slice().reverse() : r.pts.slice());
  }
  const out = [];
  for (const [key, parts] of groups) {
    const oneway = key.startsWith('>'), name = oneway ? key.slice(1) : key;
    const left = parts.slice();
    while (left.length) {
      let line = left.shift(), grown = true;
      while (grown) {
        grown = false;
        for (let i = 0; i < left.length; i++) {
          const p = left[i], a = line[0], b = line.at(-1);
          if (dist2(b, p[0]) < 1) line = line.concat(p.slice(1));
          else if (!oneway && dist2(b, p.at(-1)) < 1) line = line.concat(p.slice(0, -1).reverse());
          else if (dist2(a, p.at(-1)) < 1) line = p.slice(0, -1).concat(line);
          else if (!oneway && dist2(a, p[0]) < 1) line = p.slice(1).reverse().concat(line);
          else continue;
          left.splice(i, 1); grown = true; break;
        }
      }
      out.push({ name: name.startsWith('#') ? null : name, pts: line, oneway });
    }
  }
  return out;
}

const centroid = b => {
  let cx = 0, cy = 0;
  const n = b.fp.length / 2;
  for (let i = 0; i < b.fp.length; i += 2) { cx += b.fp[i]; cy += b.fp[i + 1]; }
  return [b.anchor[0] + cx / n, b.anchor[1] + cy / n];
};
const areaOf = b => {
  let a = 0;
  const f = b.fp, n = f.length / 2;
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; a += f[i * 2] * f[j * 2 + 1] - f[j * 2] * f[i * 2 + 1]; }
  return Math.abs(a) / 2;
};
const inPoly = (x, y, ring) => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};

export function localTraffic(roads, buildings, areas) {
  const mainPts = roads.filter(r => MAIN_KINDS.has(r.k)).flatMap(r => r.pts);
  const nearMain = p => mainPts.reduce((m, q) => Math.min(m, dist2(p, q)), Infinity);
  const streets = chains(roads).map(c => {
    // začetek ulice je krajišče bliže glavni cesti (od tam pripeljejo in tja odpeljejo)
    // enosmerna ulica ostane v smeri vožnje
    const pts = c.oneway || nearMain(c.pts[0]) <= nearMain(c.pts.at(-1)) ? c.pts : c.pts.slice().reverse();
    return { name: c.name, pts, oneway: c.oneway, L: lengthOf(pts), units: 0, stops: [] };
  }).filter(s => s.L >= 40);

  // stanovanja: hiše 1–2, večji bloki po ~90 m² bivalne površine
  const homes = [];
  const rings = buildings.map(b => {
    const ring = [];
    for (let i = 0; i < b.fp.length; i += 2) ring.push([b.anchor[0] + b.fp[i], b.anchor[1] + b.fp[i + 1]]);
    return ring;
  });
  buildings.forEach((b, bi) => {
    if (b.part || NOT_HOME.test(`${b.type} ${b.amenity || ''}`)) return;
    const a = areaOf(b), lv = b.levels || 1;
    if (a < 45 || a > 3000) return;
    const units = a * lv < 400 ? (a * lv > 220 ? 2 : 1) : Math.round((a * lv * 0.8) / 90);
    homes.push({ bi, c: centroid(b), units, area: a });
  });
  for (const h of homes) {
    let best = null;
    for (const s of streets) {
      const pr = project(s.pts, h.c);
      if (pr.d < 45 && (!best || pr.d < best.pr.d)) best = { s, pr };
    }
    if (!best) continue;
    h.street = best;
    best.s.units += h.units;
    for (let i = 0; i < Math.min(h.units, 6); i++) best.s.stops.push(r1(best.pr.s));
  }
  const total = homes.reduce((s, h) => s + (h.street ? h.units : 0), 0);
  const scale = total > HOUSEHOLDS ? HOUSEHOLDS / total : 1;
  const links = streets.filter(s => s.units * scale >= 2).map((s, i) => ({
    id: `local${i}`, label: s.name || 'ulica', far: null, estimated: true, units: Math.round(s.units * scale),
    pldp: Math.round(s.units * scale * TRIPS_PER_UNIT), mix: LOCAL_MIX, town: 0, v: [8.3, 8.3], local: 1,
    lane: s.oneway ? 0 : 1.3, oneway: s.oneway || undefined,
    length: Math.round(s.L), stops: s.stops.sort((a, b) => a - b), pts: s.pts
  }));

  // parkirana mesta ob hišah: med hišo in ulico, vzporedno z ulico, ne na cesti in ne v stavbi
  const parked = [];
  const allRoads = roads.filter(r => r.w).map(r => {
    const xs = r.pts.map(q => q[0]), ys = r.pts.map(q => q[1]);
    return { ...r, bbox: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
  });
  const clearOfRoads = (p, margin = 1.4) => allRoads.every(r => {
    const lim = r.w / 2 + margin, [x0, y0, x1, y1] = r.bbox;
    if (p[0] < x0 - lim || p[0] > x1 + lim || p[1] < y0 - lim || p[1] > y1 + lim) return true;
    return project(r.pts, p).d > lim;
  });
  // avtomobil 4,2 × 1,75 m (+ razmak): dva se ne smeta prekrivati (test ločilne osi za pravokotnika)
  const HL = 2.1 + 0.3, HW = 0.875 + 0.25;
  const cells = new Map(), cellKey = (x, y) => `${Math.floor(x / 10)},${Math.floor(y / 10)}`;
  const overlaps = (p, a, q, b) => {
    const axes = [[Math.cos(a), Math.sin(a)], [-Math.sin(a), Math.cos(a)], [Math.cos(b), Math.sin(b)], [-Math.sin(b), Math.cos(b)]];
    const d = [q[0] - p[0], q[1] - p[1]];
    const ext = (ang, [ax, ay]) => HL * Math.abs(Math.cos(ang) * ax + Math.sin(ang) * ay) + HW * Math.abs(-Math.sin(ang) * ax + Math.cos(ang) * ay);
    return axes.every(ax => Math.abs(d[0] * ax[0] + d[1] * ax[1]) < ext(a, ax) + ext(b, ax));
  };
  const free = (p, a) => {
    const cx = Math.floor(p[0] / 10), cy = Math.floor(p[1] / 10);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const c of cells.get(`${cx + i},${cy + j}`) || []) if (overlaps(p, a, c.p, c.a)) return false;
    return true;
  };
  const place = (p, a, k) => {
    const c = { p: [r1(p[0]), r1(p[1])], a: Math.round(a * 100) / 100, k };
    parked.push(c);
    const key = cellKey(c.p[0], c.p[1]);
    (cells.get(key) || cells.set(key, []).get(key)).push(c);
  };
  const clearOfBuildings = p => rings.every(ring => {
    const [x, y] = p;
    if (!ring.some(q => Math.abs(q[0] - x) < 40 && Math.abs(q[1] - y) < 40)) return true;
    return !inPoly(x, y, ring) && !ring.some(q => dist2(q, p) < 2.2 ** 2);
  });
  for (const h of homes) {
    if (!h.street) continue;
    const { pr } = h.street;
    const n = Math.min(h.units, 4);
    const toward = [pr.p[0] - h.c[0], pr.p[1] - h.c[1]], dl = Math.hypot(...toward) || 1;
    const half = Math.sqrt(h.area) / 2;
    for (let k = 0; k < n; k++) {
      // od hiše proti ulici, več avtomobilov drug ob drugem vzdolž ulice
      const along = (k - (n - 1) / 2) * 5.2;
      for (const extra of [2.6, 4, 1.8]) {
        const dd = Math.min(dl - 4, half + extra);
        if (dd < 1) break;
        const p = [h.c[0] + (toward[0] / dl) * dd + pr.t[0] * along, h.c[1] + (toward[1] / dl) * dd + pr.t[1] * along];
        const a = Math.atan2(pr.t[1], pr.t[0]);
        if (!clearOfRoads(p) || !clearOfBuildings(p) || !free(p, a)) continue;
        place(p, a, 'home');
        break;
      }
    }
  }
  // parkirišča (OSM): vrste mest 2,5 × 5 m vzdolž najdaljše stranice
  for (const ar of areas.filter(a => a.k === 'parking')) {
    const ring = ar.outer;
    let best = 0, dir = [1, 0];
    for (let i = 1; i < ring.length; i++) {
      const d = Math.sqrt(dist2(ring[i], ring[i - 1]));
      if (d > best) { best = d; dir = [(ring[i][0] - ring[i - 1][0]) / d, (ring[i][1] - ring[i - 1][1]) / d]; }
    }
    const nrm = [-dir[1], dir[0]];
    const xs = ring.map(p => p[0] * dir[0] + p[1] * dir[1]), ys = ring.map(p => p[0] * nrm[0] + p[1] * nrm[1]);
    const [u0, u1, v0, v1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    // vrste mest (5 m) z voznimi pasovi (6 m) vmes: vzorec mesto | mesto | pas
    for (let v = v0 + 2.5, row = 0; v < v1 - 2.5; v += row % 2 ? 11 : 5, row++) {
      for (let u = u0 + 1.25; u < u1 - 1.25; u += 2.5) {
        const p = [dir[0] * u + nrm[0] * v, dir[1] * u + nrm[1] * v];
        const corners = [[-1.2, -2.4], [1.2, -2.4], [1.2, 2.4], [-1.2, 2.4]].map(([a, b]) => [p[0] + dir[0] * a + nrm[0] * b, p[1] + dir[1] * a + nrm[1] * b]);
        // mesto ne sme segati na cesto (tudi dovozne poti, narisane čez parkirišče)
        if (!corners.every(q => inPoly(q[0], q[1], ring)) || !clearOfBuildings(p) || !corners.concat([p]).every(q => clearOfRoads(q, 0.2))) continue;
        const a = Math.atan2(nrm[1], nrm[0]);
        if (!free(p, a)) continue;
        place(p, a, 'lot');
      }
    }
  }
  return { links, parked, units: Math.round(total * scale) };
}
