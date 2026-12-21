// Iz izluščenih lidarskih rastrov in OSM sestavi podatke za 3D model v public/city/.
//   node scripts/city/extract.mjs     (enkrat, ~10 min: prehod čez LAZ)
//   node scripts/city/build-city.mjs  (hitro, poljubnokrat)

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { AREA, DERIVED, GRID, ORIGIN, OUT, gridSize } from './config.mjs';
import { fillHoles, gaussian, sampleBilinear } from './raster.mjs';
import { loadOsm } from './osm.mjs';
import { buildingMeta, osmFeatures } from './osm-features.mjs';
import { fitRoof } from './roofs.mjs';
import { toD96TM } from '../../src/map/geohub.js';

const TERRAIN_RES = 6;   // m, mreža za izris terena
const COVER_RES = 4;     // m, maska krošenj za talno teksturo
const [W, H] = gridSize();
const t0 = Date.now();
const log = msg => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)} s] ${msg}`);

const readF32 = name => new Float32Array(readFileSync(new URL(name, DERIVED)).buffer.slice(0));
const ground = fillHoles(readF32('ground.f32'), W, H);
const canopyRaw = readF32('canopy.f32');
log('tla zapolnjena');

// --- teren ---------------------------------------------------------------------------------------
const groundSmooth = gaussian(ground, W, H, 1.2);
// lokalne koordinate: x proti vzhodu, y proti severu, izhodišče ORIGIN; mreža od SZ kota
const lx0 = AREA[0] - ORIGIN[0], ly1 = AREA[3] - ORIGIN[1];
const tw = Math.floor((AREA[2] - AREA[0]) / TERRAIN_RES) + 1, th = Math.floor((AREA[3] - AREA[1]) / TERRAIN_RES) + 1;
let zmin = Infinity, zmax = -Infinity;
const terrainF = new Float32Array(tw * th);
for (let j = 0; j < th; j++) for (let i = 0; i < tw; i++) {
  const z = sampleBilinear(groundSmooth, W, H, (i * TERRAIN_RES) / GRID - 0.5, (j * TERRAIN_RES) / GRID - 0.5);
  terrainF[j * tw + i] = z;
  zmin = Math.min(zmin, z); zmax = Math.max(zmax, z);
}
const zscale = 0.05;
const terrain = new Uint16Array(tw * th);
for (let k = 0; k < terrain.length; k++) terrain[k] = Math.round((terrainF[k] - zmin) / zscale);
log(`teren ${tw}×${th}, ${zmin.toFixed(0)}–${zmax.toFixed(0)} m`);

// --- drevesa iz modela krošenj -------------------------------------------------------------------
const chm = new Float32Array(W * H);
for (let k = 0; k < chm.length; k++) { const v = canopyRaw[k] - ground[k]; chm[k] = v > 0 && v < 60 ? v : 0; }
const chmS = gaussian(chm, W, H, 0.7);
const trees = [];
const MIN_H = 3;
for (let y = 1; y < H - 1; y++) {
  for (let x = 1; x < W - 1; x++) {
    const k = y * W + x;
    const v = chmS[k];
    if (v < MIN_H) continue;
    const r = Math.max(1, Math.round(Math.min(9, Math.max(3, 3 + 0.15 * v)) / 2 / GRID));
    let isMax = true;
    for (let dy = -r; dy <= r && isMax; dy++) {
      const yy = y + dy; if (yy < 0 || yy >= H) continue;
      for (let dx = -r; dx <= r; dx++) {
        if (!dx && !dy) continue;
        if (dx * dx + dy * dy > r * r + r) continue;
        const xx = x + dx; if (xx < 0 || xx >= W) continue;
        const o = chmS[yy * W + xx];
        // ob enakih vrednostih zmaga prva celica (deterministično)
        if (o > v || (o === v && (dy < 0 || (dy === 0 && dx < 0)))) { isMax = false; break; }
      }
    }
    if (!isMax) continue;
    let top = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) top = Math.max(top, chm[(y + dy) * W + x + dx]);
    // polmer krošnje: v 8 smereh do padca pod 55 % vrha ali do sedla
    let sum = 0;
    for (let a = 0; a < 8; a++) {
      const ddx = Math.round(Math.cos(a * Math.PI / 4) * 100) / 100, ddy = Math.round(Math.sin(a * Math.PI / 4) * 100) / 100;
      let d = 1, prev = v;
      for (; d <= 8; d++) {
        const xx = Math.round(x + ddx * d), yy = Math.round(y + ddy * d);
        if (xx < 0 || yy < 0 || xx >= W || yy >= H) break;
        const o = chmS[yy * W + xx];
        if (o < 0.55 * v || o > prev + 0.3) break;
        prev = o;
      }
      sum += d * GRID;
    }
    const radius = Math.min(7, Math.max(1, sum / 8));
    const conifer = top / (2 * radius) > 1.5 ? 1 : 0;
    const lx = AREA[0] + (x + 0.5) * GRID - ORIGIN[0], ly = AREA[3] - (y + 0.5) * GRID - ORIGIN[1];
    trees.push([lx, ly, ground[k], top, radius, conifer]);
  }
}
log(`dreves: ${trees.length} (iglavcev ${trees.filter(t => t[5]).length})`);

// maska krošenj (višina v m) za talno teksturo
const cw = Math.floor(W * GRID / COVER_RES), ch = Math.floor(H * GRID / COVER_RES);
const cover = new Uint8Array(cw * ch);
const f = COVER_RES / GRID;
for (let j = 0; j < ch; j++) for (let i = 0; i < cw; i++) {
  let m = 0;
  for (let dy = 0; dy < f; dy++) for (let dx = 0; dx < f; dx++) m = Math.max(m, chm[(j * f + dy) * W + i * f + dx]);
  cover[j * cw + i] = Math.min(255, Math.round(m));
}

// --- stavbe ----------------------------------------------------------------------------------------
const osm = await loadOsm();
const ways = new Map(osm.elements.filter(e => e.type === 'way' && e.tags?.building).map(e => [e.id, e]));
const bMeta = JSON.parse(readFileSync(new URL('buildings.json', DERIVED), 'utf8'));
const bPts = new Float32Array(readFileSync(new URL('buildings.bin', DERIVED)).buffer.slice(0));
const r1 = v => Math.round(v * 100) / 100;
const groundAt = (x, y) => sampleBilinear(ground, W, H, (x - AREA[0]) / GRID - 0.5, (AREA[3] - y) / GRID - 0.5);
const buildings = [];
const stats = { lidar: 0, fallback: 0, parts: 0 };
const types = {};
for (const m of bMeta.buildings) {
  const e = ways.get(m.id);
  if (!e) continue;
  const tm = e.geometry.map(p => toD96TM(p.lon, p.lat));
  const anchor = [tm[0][0] - ORIGIN[0], tm[0][1] - ORIGIN[1]];
  const ring = tm.map(([x, y]) => [x - ORIGIN[0] - anchor[0], y - ORIGIN[1] - anchor[1]]);
  if (ring.length > 3 && ring[0][0] === ring.at(-1)[0] && ring[0][1] === ring.at(-1)[1]) ring.pop();
  // tla: najnižja točka modela tal ob obrisu
  const g = Math.min(...tm.map(([x, y]) => groundAt(x, y)));
  const pts = new Float32Array(m.count * 4);
  for (let i = 0; i < m.count; i++) {
    const o = (m.offset + i) * 4;
    pts[i * 4] = bPts[o] + AREA[0] - ORIGIN[0] - anchor[0];
    pts[i * 4 + 1] = bPts[o + 1] + AREA[1] - ORIGIN[1] - anchor[1];
    pts[i * 4 + 2] = bPts[o + 2];
    pts[i * 4 + 3] = bPts[o + 3];
  }
  const meta = buildingMeta(e);
  const towerLike = /church|chapel|cathedral|tower|bell_tower/.test(`${e.tags.building} ${e.tags.man_made} ${e.tags.amenity}`);
  const fit = fitRoof(ring, pts, g, { towerLike });
  let roof, eave;
  if (fit) {
    roof = { t: fit.t, p: fit.planes.map(p => p.map(v => Math.round(v * 1e4) / 1e4)) };
    eave = r1(fit.eave);
    stats.lidar++;
    types[fit.t] = (types[fit.t] || 0) + 1;
    if (process.env.ROOF_DEBUG && fit.t === 'flat') console.log(m.id, meta.type, fit.dbg.n, fit.dbg.useAll, fit.dbg.all.join(' '));
  } else {
    const levels = meta.levels || (/garage|shed|hut|roof|carport/.test(meta.type) ? 1 : 2);
    eave = levels * 2.9 + 0.3;
    roof = { t: 'flat', p: [[0, 0, r1(eave)]], src: 'osm' };
    stats.fallback++;
  }
  const fp = ring.flatMap(([x, y]) => [r1(x + anchor[0]), r1(y + anchor[1])]);
  buildings.push({ id: m.id, anchor: anchor.map(r1), z0: r1(g), fp: ring.flatMap(([x, y]) => [r1(x), r1(y)]), roof, eave, ...meta });
  for (const part of fit?.parts || []) {
    stats.parts++;
    buildings.push({
      id: m.id * 10 + stats.parts % 10, part: true, anchor: anchor.map(r1), z0: r1(g),
      fp: part.fp.flatMap(([x, y]) => [r1(x), r1(y)]),
      roof: { t: 'pyramid', p: part.planes.map(p => p.map(v => Math.round(v * 1e4) / 1e4)) },
      eave: r1(part.eave), type: 'tower', name: meta.name
    });
  }
  void fp;
}
log(`stavb: ${buildings.length} (lidar ${stats.lidar}, brez lidarja ${stats.fallback}, stolpov ${stats.parts}) ${JSON.stringify(types)}`);

// --- OSM ---------------------------------------------------------------------------------------------
const features = osmFeatures(osm);
log(`OSM: cest ${features.roads.length}, vodotokov ${features.waterways.length}, območij ${features.areas.length}, točk ${features.pois.length}`);

// --- zapis -------------------------------------------------------------------------------------------
mkdirSync(OUT, { recursive: true });
const treeBuf = new Int16Array(trees.length * 6);
trees.forEach(([x, y, z, h, r, t], i) => {
  treeBuf[i * 6] = Math.round(x * 10); treeBuf[i * 6 + 1] = Math.round(y * 10);
  treeBuf[i * 6 + 2] = Math.round((z - zmin) * 10); treeBuf[i * 6 + 3] = Math.round(h * 10);
  treeBuf[i * 6 + 4] = Math.round(r * 10); treeBuf[i * 6 + 5] = t;
});
writeFileSync(new URL('terrain.bin', OUT), Buffer.from(terrain.buffer));
writeFileSync(new URL('trees.bin', OUT), Buffer.from(treeBuf.buffer));
writeFileSync(new URL('cover.bin', OUT), Buffer.from(cover.buffer));
const city = {
  version: 1,
  built: new Date().toISOString().slice(0, 10),
  origin: ORIGIN,
  local: [AREA[0] - ORIGIN[0], AREA[1] - ORIGIN[1], AREA[2] - ORIGIN[0], AREA[3] - ORIGIN[1]],
  terrain: { file: 'terrain.bin', w: tw, h: th, res: TERRAIN_RES, x0: lx0, y0: ly1, zmin: r1(zmin), zscale },
  cover: { file: 'cover.bin', w: cw, h: ch, res: COVER_RES, x0: lx0, y0: ly1 },
  trees: { file: 'trees.bin', count: trees.length, zmin: r1(zmin) },
  buildings,
  osm: features,
  sources: { lidar: 'ARSO/GURS 2014–15', osm: osm.osm3s?.timestamp_osm_base }
};
writeFileSync(new URL('city.json', OUT), JSON.stringify(city));
log(`zapisano: city.json ${(JSON.stringify(city).length / 1e6).toFixed(1)} MB, trees.bin ${(treeBuf.byteLength / 1e6).toFixed(1)} MB, terrain.bin ${(terrain.byteLength / 1e6).toFixed(1)} MB`);
