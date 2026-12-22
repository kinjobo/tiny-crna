// Obrisi stavb za model: kataster stavb GURS (glavni vir) in OSM (imena, namembnost, stavbe, ki jih kataster nima).
// Vse v D96/TM. Stavbe iz katastra imajo negativen id -(KO * 100000 + številka stavbe), OSM pa id poti.
import { AREA } from './config.mjs';
import { toD96TM } from '../../src/map/geohub.js';

export const knId = (ko, st) => -(ko * 100000 + st);

const inArea = ring => ring.every(([x, y]) => x >= AREA[0] && x <= AREA[2] && y >= AREA[1] && y <= AREA[3]);
const bboxOf = ring => {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of ring) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return [x0, y0, x1, y1];
};

export function pointInRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function footprints(osm, gurs) {
  const list = [];
  for (const s of gurs.stavbe) {
    if (!inArea(s.ring)) continue;
    list.push({ id: knId(s.ko, s.st), src: 'kn', ring: s.ring, bbox: bboxOf(s.ring), kn: s });
  }
  for (const e of osm.elements) {
    if (e.type !== 'way' || !e.tags?.building || !(e.geometry?.length >= 4)) continue;
    const ring = e.geometry.map(p => toD96TM(p.lon, p.lat));
    if (ring.length > 3 && ring[0][0] === ring.at(-1)[0] && ring[0][1] === ring.at(-1)[1]) ring.pop();
    if (!inArea(ring)) continue;
    list.push({ id: e.id, src: 'osm', ring, bbox: bboxOf(ring), osm: e });
  }
  return list;
}

// Prostorski indeks po mreži za hitro iskanje obrisov okoli točke
export function gridIndex(list, cell = 20) {
  const index = new Map();
  for (const f of list) {
    const [x0, y0, x1, y1] = f.bbox;
    for (let i = Math.floor(x0 / cell); i <= Math.floor(x1 / cell); i++) {
      for (let j = Math.floor(y0 / cell); j <= Math.floor(y1 / cell); j++) {
        const key = i * 100000 + j;
        if (!index.has(key)) index.set(key, []);
        index.get(key).push(f);
      }
    }
  }
  return { cell, at: (x, y) => index.get(Math.floor(x / cell) * 100000 + Math.floor(y / cell)) || [] };
}

// Ujemanje OSM z katastrom (vzorčenje na 0,5 m):
//  - kn.osm: OSM stavba, ki pokriva največji del obrisa iz katastra (vsaj 30 %), in ta delež
//  - osm.knCover: delež OSM obrisa, ki ga pokrivajo stavbe iz katastra
//  - kn.parts / osm.partOf: OSM stavbe, ki ležijo vsaj 60 % v eni stavbi iz katastra, in njihova ploščina kn.partsArea
export function matchOsm(list) {
  const kn = list.filter(f => f.src === 'kn'), osmList = list.filter(f => f.src === 'osm');
  const knIndex = gridIndex(kn), osmIndex = gridIndex(osmList);
  const samples = (f, fn) => {
    const [x0, y0, x1, y1] = f.bbox;
    let n = 0;
    for (let x = x0 + 0.25; x < x1; x += 0.5) for (let y = y0 + 0.25; y < y1; y += 0.5) {
      if (pointInRing(x, y, f.ring)) { n++; fn(x, y); }
    }
    return n;
  };
  for (const k of kn) {
    const hits = new Map();
    const n = samples(k, (x, y) => {
      for (const o of osmIndex.at(x, y)) if (pointInRing(x, y, o.ring)) { hits.set(o, (hits.get(o) || 0) + 1); break; }
    });
    let best = null, bestN = 0;
    for (const [o, c] of hits) if (c > bestN) { best = o; bestN = c; }
    k.area = n * 0.25;
    if (best && bestN / Math.max(1, n) >= 0.3) { k.match = best; k.matchArea = bestN * 0.25; }
  }
  for (const o of osmList) {
    let hit = 0;
    const byKn = new Map();
    const n = samples(o, (x, y) => {
      const k = knIndex.at(x, y).find(k => pointInRing(x, y, k.ring));
      if (k) { hit++; byKn.set(k, (byKn.get(k) || 0) + 1); }
    });
    o.area = n * 0.25;
    o.knCover = n ? hit / n : 0;
    // OSM stavba, ki leži večinoma v eni stavbi iz katastra, je njen del (kompleks, ki ga OSM deli na hale)
    for (const [k, c] of byKn) {
      if (c / n < 0.6) continue;
      (k.parts ||= []).push(o);
      k.partsArea = (k.partsArea || 0) + c * 0.25;
      o.partOf = k;
    }
  }
  // ime in namembnost OSM stavbe dobi le največji del iz katastra, ki se z njo ujema
  const owner = new Map();
  for (const k of kn) if (k.match && !(owner.get(k.match)?.matchArea >= k.matchArea)) owner.set(k.match, k);
  for (const k of kn) k.matchOwner = k.match ? owner.get(k.match) === k : false;
  return { kn, osm: osmList };
}
