// En prehod čez LAZ ploščice: za vsak km kvadrat CLSS 2023 (.lidar-cache/clss/GKOT_x_y.laz), če je prenesen,
// sicer ARSO/GURS 2014–15 (.lidar-cache/TM_x_y.laz):
//  - ground.f32: povprečna višina točk razreda 2 (tla) na celico 1 m, NaN kjer jih ni
//  - canopy.f32: najvišja točka rastja (razredi 3–5) na celico 1 m, NaN kjer je ni
//  - buildings.bin + buildings.json: točke znotraj obrisa vsake stavbe iz katastra GURS in OSM (x, y, z, razred), lokalno v m
// Rezultat je v .lidar-cache/derived/ in je vhod za build-city.mjs (ki ga lahko poganjamo hitro in večkrat).

import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { AREA, CACHE, DERIVED, GRID, gridSize } from './config.mjs';
import { forEachPoint, headerOf } from './lidar-io.mjs';
import { loadOsm } from './osm.mjs';
import { loadGurs } from './gurs.mjs';
import { footprints, gridIndex, pointInRing } from './footprints.mjs';

const [W, H] = gridSize();
const INDEX_CELL = 20;

// obrisi iz katastra in OSM; ali OSM stavba ostane v modelu, odloči build-city.mjs (po lidarju)
const buildings = footprints(await loadOsm(), loadGurs()).map(f => ({ id: f.id, kn: f.src === 'kn', ring: f.ring, bbox: f.bbox, pts: [] }));
const index = gridIndex(buildings, INDEX_CELL);

const groundSum = new Float32Array(W * H);
const groundCount = new Uint16Array(W * H);
const canopy = new Float32Array(W * H).fill(NaN);

const CLSS = new URL('clss/', CACHE);
const clss = new Map();
try { for (const n of readdirSync(CLSS)) { const m = n.match(/^GKOT_(\d{3}_\d{3})\.laz$/i); if (m) clss.set(m[1], n); } } catch {}
const files = [];
for (const n of readdirSync(CACHE)) {
  const m = n.match(/^TM_(\d{3}_\d{3})\.laz$/i);
  if (m && clss.has(m[1])) continue; // ta kvadrat pokriva novejši CLSS
  if (n.toLowerCase().endsWith('.laz')) files.push({ name: n, file: new URL(n, CACHE) });
}
for (const n of clss.values()) files.push({ name: n, file: new URL(n, CLSS) });
const sources = { clss: 0, arso: 0 };
for (const { name, file } of files) {
  const h = headerOf(file);
  if (h.max[0] < AREA[0] || h.min[0] > AREA[2] || h.max[1] < AREA[1] || h.min[1] > AREA[3]) continue;
  sources[name.startsWith('GKOT') ? 'clss' : 'arso']++;
  const t0 = Date.now();
  let kept = 0, seq = 0;
  // točke stavb redčimo na okoli 30 na m² (CLSS jih ima ~110): za strehe dovolj, pomnilnik pa ne poči
  const density = h.count / Math.max(1, (h.max[0] - h.min[0]) * (h.max[1] - h.min[1]));
  const thin = Math.max(1, Math.round(density / 30));
  const count = await forEachPoint(file, (x, y, z, cls) => {
    if (x < AREA[0] || x >= AREA[2] || y < AREA[1] || y >= AREA[3]) return;
    const cell = Math.floor((AREA[3] - y) / GRID) * W + Math.floor((x - AREA[0]) / GRID);
    if (cls === 2) { groundSum[cell] += z; groundCount[cell]++; kept++; return; }
    if (cls === 7 || cls === 18) return; // šum
    // obrisa iz katastra in OSM se lahko prekrivata: točko dobi vsak obris, ki jo vsebuje;
    // rastje izločijo le stavbe iz katastra (OSM obris je lahko zamaknjen ali stavbe ni več)
    let inBuilding = false, used = false;
    if (cls !== 3 && cls !== 4 && seq++ % thin === 0) {
      for (const b of index.at(x, y)) {
        const [x0, y0, x1, y1] = b.bbox;
        if (x >= x0 && x <= x1 && y >= y0 && y <= y1 && pointInRing(x, y, b.ring)) {
          b.pts.push(x, y, z, cls);
          used = true;
          if (b.kn) inBuilding = true;
        }
      }
      if (used) kept++;
    }
    if (!inBuilding && (cls === 3 || cls === 4 || cls === 5)) {
      if (!(canopy[cell] >= z)) canopy[cell] = z;
      kept++;
    }
  });
  console.log(`${name}: ${count} točk, ${kept} uporabljenih${thin > 1 ? `, stavbe vsaka ${thin}.` : ''} (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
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
writeFileSync(new URL('buildings.json', DERIVED), JSON.stringify({ area: AREA, grid: GRID, size: [W, H], sources, buildings: meta }));
console.log(`stavb: ${buildings.length}, točk v stavbah: ${total / 4}`);
