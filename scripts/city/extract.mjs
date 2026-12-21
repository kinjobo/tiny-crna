// En prehod čez vse LAZ ploščice v .lidar-cache/:
//  - ground.f32: povprečna višina točk razreda 2 (tla) na celico 1 m, NaN kjer jih ni
//  - canopy.f32: najvišja točka rastja (razredi 3–5) na celico 1 m, NaN kjer je ni
//  - buildings.bin + buildings.json: točke znotraj obrisa vsake OSM stavbe (x, y, z, razred), lokalno v m
// Rezultat je v .lidar-cache/derived/ in je vhod za build-city.mjs (ki ga lahko poganjamo hitro in večkrat).

import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { AREA, CACHE, DERIVED, GRID, gridSize } from './config.mjs';
import { forEachPoint, headerOf } from './lidar-io.mjs';
import { loadOsm } from './osm.mjs';
import { toD96TM } from '../../src/map/geohub.js';

const [W, H] = gridSize();
const INDEX_CELL = 20;

function pointInRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

const osm = await loadOsm();
const buildings = osm.elements
  .filter(e => e.type === 'way' && e.tags?.building && e.geometry?.length >= 4)
  .map(e => {
    const ring = e.geometry.map(p => toD96TM(p.lon, p.lat));
    const xs = ring.map(p => p[0]), ys = ring.map(p => p[1]);
    return { id: e.id, ring, bbox: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], pts: [] };
  })
  .filter(b => b.bbox[0] >= AREA[0] && b.bbox[2] <= AREA[2] && b.bbox[1] >= AREA[1] && b.bbox[3] <= AREA[3]);

const index = new Map();
for (const b of buildings) {
  const [x0, y0, x1, y1] = b.bbox;
  for (let i = Math.floor(x0 / INDEX_CELL); i <= Math.floor(x1 / INDEX_CELL); i++) {
    for (let j = Math.floor(y0 / INDEX_CELL); j <= Math.floor(y1 / INDEX_CELL); j++) {
      const key = i * 100000 + j;
      if (!index.has(key)) index.set(key, []);
      index.get(key).push(b);
    }
  }
}

const groundSum = new Float32Array(W * H);
const groundCount = new Uint16Array(W * H);
const canopy = new Float32Array(W * H).fill(NaN);

const files = readdirSync(CACHE).filter(n => n.toLowerCase().endsWith('.laz'));
for (const name of files) {
  const file = new URL(name, CACHE);
  const h = headerOf(file);
  if (h.max[0] < AREA[0] || h.min[0] > AREA[2] || h.max[1] < AREA[1] || h.min[1] > AREA[3]) continue;
  const t0 = Date.now();
  let kept = 0;
  const count = await forEachPoint(file, (x, y, z, cls) => {
    if (x < AREA[0] || x >= AREA[2] || y < AREA[1] || y >= AREA[3]) return;
    const cell = Math.floor((AREA[3] - y) / GRID) * W + Math.floor((x - AREA[0]) / GRID);
    if (cls === 2) { groundSum[cell] += z; groundCount[cell]++; kept++; return; }
    if (cls === 7 || cls === 18) return; // šum
    let inBuilding = false;
    if (cls !== 3 && cls !== 4) {
      const cands = index.get(Math.floor(x / INDEX_CELL) * 100000 + Math.floor(y / INDEX_CELL));
      if (cands) {
        for (const b of cands) {
          const [x0, y0, x1, y1] = b.bbox;
          if (x >= x0 && x <= x1 && y >= y0 && y <= y1 && pointInRing(x, y, b.ring)) {
            b.pts.push(x, y, z, cls);
            inBuilding = true;
            kept++;
            break;
          }
        }
      }
    }
    if (!inBuilding && (cls === 3 || cls === 4 || cls === 5)) {
      if (!(canopy[cell] >= z)) canopy[cell] = z;
      kept++;
    }
  });
  console.log(`${name}: ${count} točk, ${kept} uporabljenih (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
}

const ground = new Float32Array(W * H);
for (let i = 0; i < ground.length; i++) ground[i] = groundCount[i] ? groundSum[i] / groundCount[i] : NaN;

mkdirSync(DERIVED, { recursive: true });
writeFileSync(new URL('ground.f32', DERIVED), Buffer.from(ground.buffer));
writeFileSync(new URL('canopy.f32', DERIVED), Buffer.from(canopy.buffer));

// Točke stavb: Float32 [x - AREA[0], y - AREA[1], z, razred] zaporedno, odmiki v buildings.json
let total = 0;
for (const b of buildings) total += b.pts.length;
const pts = new Float32Array(total);
const meta = [];
let offset = 0;
for (const b of buildings) {
  for (let i = 0; i < b.pts.length; i += 4) {
    pts[offset + i] = b.pts[i] - AREA[0];
    pts[offset + i + 1] = b.pts[i + 1] - AREA[1];
    pts[offset + i + 2] = b.pts[i + 2];
    pts[offset + i + 3] = b.pts[i + 3];
  }
  meta.push({ id: b.id, offset: offset / 4, count: b.pts.length / 4 });
  offset += b.pts.length;
}
writeFileSync(new URL('buildings.bin', DERIVED), Buffer.from(pts.buffer));
writeFileSync(new URL('buildings.json', DERIVED), JSON.stringify({ area: AREA, grid: GRID, size: [W, H], buildings: meta }));
console.log(`stavb: ${buildings.length}, točk v stavbah: ${total / 4}`);
