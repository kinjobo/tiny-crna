// Pretvorba OSM elementov v lokalne koordinate modela (m, x proti vzhodu, y proti severu, izhodišče ORIGIN).
import { AREA, ORIGIN } from './config.mjs';
import { OSM_CLOSED } from './corrections.mjs';
const closed = t => OSM_CLOSED.includes(t.name);
import { toD96TM } from '../../src/map/geohub.js';

const r1 = v => Math.round(v * 10) / 10;
const toLocal = (lon, lat) => { const [x, y] = toD96TM(lon, lat); return [r1(x - ORIGIN[0]), r1(y - ORIGIN[1])]; };
const inArea = ([x, y]) => x + ORIGIN[0] >= AREA[0] - 50 && x + ORIGIN[0] <= AREA[2] + 50 && y + ORIGIN[1] >= AREA[1] - 50 && y + ORIGIN[1] <= AREA[3] + 50;

const ROAD_WIDTH = {
  motorway: 10, trunk: 8, primary: 7.5, secondary: 7, tertiary: 6.5, unclassified: 5, residential: 5,
  living_street: 4.5, service: 3.5, track: 3, pedestrian: 4, footway: 1.6, path: 1.4, cycleway: 2, steps: 1.6, bridleway: 1.6
};
const LANDUSE = {
  forest: 'forest', wood: 'forest', meadow: 'meadow', grass: 'meadow', grassland: 'meadow', farmland: 'farmland',
  orchard: 'orchard', residential: 'residential', industrial: 'industrial', commercial: 'commercial', retail: 'commercial',
  cemetery: 'cemetery', grave_yard: 'cemetery', scrub: 'scrub', heath: 'scrub', scree: 'rock', bare_rock: 'rock', cliff: 'rock',
  quarry: 'rock', brownfield: 'brownfield', construction: 'brownfield', allotments: 'farmland', village_green: 'meadow',
  park: 'park', garden: 'park', playground: 'park', pitch: 'pitch', sports_centre: 'pitch', parking: 'parking', water: 'water',
  railway: 'brownfield', landfill: 'brownfield'
};

// Zlepi odseke (seznami točk) v zaprte obroče (za multipoligone)
function joinRings(parts) {
  const rings = [];
  const pool = parts.map(p => p.slice());
  while (pool.length) {
    let ring = pool.shift();
    let changed = true;
    while (changed && (ring[0][0] !== ring.at(-1)[0] || ring[0][1] !== ring.at(-1)[1])) {
      changed = false;
      for (let i = 0; i < pool.length; i++) {
        const p = pool[i];
        const end = ring.at(-1);
        if (p[0][0] === end[0] && p[0][1] === end[1]) ring = ring.concat(p.slice(1));
        else if (p.at(-1)[0] === end[0] && p.at(-1)[1] === end[1]) ring = ring.concat(p.slice(0, -1).reverse());
        else continue;
        pool.splice(i, 1);
        changed = true;
        break;
      }
    }
    if (ring.length >= 4) rings.push(ring);
  }
  return rings;
}

const lineOf = e => (e.geometry || []).filter(p => p).map(p => toLocal(p.lon, p.lat));

function polygonsOf(e) {
  if (e.type === 'way') {
    const ring = lineOf(e);
    return ring.length >= 4 ? [{ outer: ring, holes: [] }] : [];
  }
  if (e.type === 'relation' && e.members) {
    const outers = joinRings(e.members.filter(m => m.type === 'way' && m.role !== 'inner' && m.geometry).map(m => m.geometry.map(p => toLocal(p.lon, p.lat))));
    const inners = joinRings(e.members.filter(m => m.type === 'way' && m.role === 'inner' && m.geometry).map(m => m.geometry.map(p => toLocal(p.lon, p.lat))));
    return outers.map(outer => ({ outer, holes: inners }));
  }
  return [];
}

export function osmFeatures(osm) {
  const roads = [], waterways = [], areas = [], pois = [], aerialways = [];
  for (const e of osm.elements) {
    const t = e.tags || {};
    if (t.building) continue;
    if (e.type === 'way' && t.highway && ROAD_WIDTH[t.highway] && t.tunnel !== 'yes' && t.area !== 'yes') {
      const pts = lineOf(e);
      // enosmernost: krožišča so enosmerna; oneway=-1 pomeni obratno smer risanja
      const oneway = t.oneway === 'yes' || t.oneway === '1' || t.oneway === '-1' || ((t.junction === 'roundabout' || t.junction === 'circular') && t.oneway !== 'no');
      if (t.oneway === '-1') pts.reverse();
      if (pts.some(inArea)) roads.push({ k: t.highway, w: ROAD_WIDTH[t.highway], b: t.bridge === 'yes' ? 1 : 0, o: oneway ? 1 : undefined, n: t.name || undefined, r: t.ref || undefined, pts });
      continue;
    }
    if (e.type === 'way' && t.waterway && t.tunnel !== 'culvert' && t.tunnel !== 'yes') {
      const w = t.waterway === 'river' ? 9 : t.waterway === 'stream' ? 2.5 : t.waterway === 'canal' ? 4 : 1.2;
      const pts = lineOf(e);
      if (pts.some(inArea)) waterways.push({ k: t.waterway, w, n: t.name || undefined, pts });
      continue;
    }
    if (e.type === 'way' && t.aerialway) { aerialways.push({ k: t.aerialway, n: t.name || undefined, pts: lineOf(e) }); continue; }
    const cls = LANDUSE[t.landuse] || LANDUSE[t.natural] || LANDUSE[t.leisure] || (t.amenity === 'parking' ? 'parking' : null) || (t.amenity === 'grave_yard' ? 'cemetery' : null);
    if (cls && e.type !== 'node') {
      for (const poly of polygonsOf(e)) if (poly.outer.some(inArea)) areas.push({ k: cls, ...poly });
      continue;
    }
    if (e.type === 'node') {
      const p = toLocal(e.lon, e.lat);
      if (!inArea(p)) continue;
      const kind = t.highway === 'street_lamp' ? 'lamp' : t.highway === 'bus_stop' ? 'bus_stop' : t.natural === 'peak' ? 'peak'
        : t.place ? 'place' : t.amenity || t.tourism || t.leisure || t.historic || t.man_made || null;
      if (kind && !closed(t)) pois.push({ k: kind, n: t.name || undefined, ele: t.ele ? Number(t.ele) : undefined, p });
    }
  }
  // večja območja najprej, da manjša (npr. igrišče v parku) prekrijejo večja
  const area = ring => Math.abs(ring.reduce((s, [x, y], i) => { const [x2, y2] = ring[(i + 1) % ring.length]; return s + x * y2 - x2 * y; }, 0) / 2);
  areas.sort((a, b) => area(b.outer) - area(a.outer));
  return { roads, waterways, areas, pois, aerialways };
}

export function buildingMeta(e) {
  const t = e.tags || {};
  const gone = closed(t);
  return {
    type: t.building,
    name: (!gone && t.name) || undefined,
    amenity: (!gone && t.amenity) || undefined,
    levels: t['building:levels'] ? Number(t['building:levels']) : undefined,
    addr: t['addr:street'] ? `${t['addr:street']} ${t['addr:housenumber'] || ''}`.trim() : undefined
  };
}

export { toLocal };

// Markirane poti: relacije planinskih in gorskokolesarskih poti (osm-routes.json), zavarovane plezalne
// poti (via_ferrata) in steze z oznako mtb:scale. Vsak odsek (OSM pot) je za vsako vrsto zapisan enkrat,
// da se črtkanje prekrivajočih se relacij ne zlije. Geometrija je obrezana na območje: manjkajoče točke
// (null) razdelijo odsek na več delov.
const runsOf = geometry => {
  const runs = [];
  let run = [];
  for (const p of geometry || []) {
    if (p) { run.push(toLocal(p.lon, p.lat)); continue; }
    if (run.length > 1) runs.push(run);
    run = [];
  }
  if (run.length > 1) runs.push(run);
  return runs.filter(pts => pts.some(inArea));
};
const lengthOf = pts => pts.reduce((s, p, i) => i ? s + Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0, 0);
const pointAt = (pts, frac) => {
  let rest = lengthOf(pts) * frac;
  for (let i = 1; i < pts.length; i++) {
    const l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    if (rest <= l) { const t = l ? rest / l : 0; return [r1(pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t), r1(pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t)]; }
    rest -= l;
  }
  return pts.at(-1);
};
// kratko ime za napis: brez številke spredaj, predolga imena skrajšana na oznako (ref)
const shortName = t => {
  const name = (t.name || '').replace(/^\d+\s*~\s*/, '').trim();
  if (name && name.length <= 40) return name;
  return t.ref || (name ? `${name.slice(0, 38)}…` : null);
};

// relacije, ki jih na zemljevidu ne prikažemo (po želji domačinov)
const HIDDEN_ROUTES = [/kurirjev in vezistov/i];

export function trailFeatures(routes, osm) {
  const lines = [], done = new Set(), onRun = new Map(); // odsek (id poti:del) -> { pts, napisi na njem }
  const add = (k, id, geometry) => {
    const key = `${k}:${id}`;
    if (done.has(key)) return;
    done.add(key);
    for (const pts of runsOf(geometry)) lines.push({ k, pts });
  };
  for (const r of routes.elements) {
    if (r.type !== 'relation' || !r.tags || HIDDEN_ROUTES.some(re => re.test(r.tags.name || ''))) continue;
    const k = r.tags.route === 'mtb' ? 'mtb' : /ferat/i.test(r.tags.name || '') ? 'ferrata' : 'hike';
    let best = null, bestKey = null, bestLen = 0;
    for (const m of r.members) {
      if (m.type !== 'way' || !m.geometry) continue;
      add(k, m.ref, m.geometry);
      runsOf(m.geometry).forEach((pts, i) => {
        const len = lengthOf(pts);
        if (len > bestLen) { best = pts; bestKey = `${m.ref}:${i}`; bestLen = len; }
      });
    }
    const n = shortName(r.tags);
    if (!n || !best || bestLen <= 120) continue;
    if (!onRun.has(bestKey)) onRun.set(bestKey, { pts: best, list: [] });
    const { list } = onRun.get(bestKey);
    if (!list.some(l => l.n === n)) list.push({ k, n });
  }
  // več relacij na istem najdaljšem odseku: napise razporedimo vzdolž njega
  const labels = [];
  for (const { pts, list } of onRun.values()) list.forEach((l, i) => labels.push({ ...l, p: pointAt(pts, (i + 1) / (list.length + 1)) }));
  for (const e of osm.elements) {
    const t = e.tags || {};
    if (e.type !== 'way') continue;
    if (t.highway === 'via_ferrata') add('ferrata', e.id, e.geometry);
    else if (t['mtb:scale'] !== undefined && /^(path|track|bridleway)$/.test(t.highway)) add('mtb', e.id, e.geometry);
  }
  return { lines, labels };
}
