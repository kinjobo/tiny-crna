// Izračun 3D oblike stavb v Črni na Koroškem iz lidarskih točk.
//
//   node scripts/lidar-buildings.mjs            obdela LAZ datoteke v .lidar-cache/
//   node scripts/lidar-buildings.mjs --download prej prenese manjkajoče ARSO LAZ ploščice (lidar 2014–15)
//
// Vhod:
//  - obrisi stavb iz OpenStreetMap (Overpass, shranjeni v .lidar-cache/osm-buildings.json)
//  - klasificirani lidarski oblaki točk (LAZ, D96/TM) v .lidar-cache/*.laz; razred 2 = tla, 6 = stavbe.
//    Namesto ARSO ploščic lahko v mapo odložiš tudi GKOT ploščice CLSS 2023–25 (clss.si),
//    vendar ne obojih za isto območje.
// Izhod: public/data/buildings-lidar.geojson
//  - k = 'w': stena (obris stavbe), h = višina kapi nad tlemi
//  - k = 'r': trak strehe (celice 1,5 m), b = višina kapi, h = višina strehe nad tlemi

import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { createWriteStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { createLazPerf } from 'laz-perf';
import { toD96TM } from '../src/map/geohub.js';

const CACHE = new URL('../.lidar-cache/', import.meta.url);
const OUT = new URL('../public/data/buildings-lidar.geojson', import.meta.url);
const BBOX = [46.458, 14.828, 46.486, 14.878]; // S, W, N, E
const OVERPASS = 'https://maps.mail.ru/osm/tools/overpass/api/interpreter';
const ARSO = 'https://gis.arso.gov.si/lidar/gkot/laz';
const ARSO_BLOCKS = [31, 21, 22, 23, 24, 25, 26, 27, 32, 33, 34, 35, 36, 37, 11, 12, 13, 14, 15, 16, 17];

const CELL = 1.5;          // velikost celice strehe (m)
const GROUND_BUFFER = 4;   // pas okoli stavbe, v katerem iščemo tla (m)
const HEIGHT_STEP = 0.4;   // zaokroževanje višin strehe za združevanje celic (m)
const MIN_EAVE = 2.5;
const INDEX_CELL = 20;

const cachePath = name => new URL(name, CACHE);
const round = (v, d) => Math.round(v * 10 ** d) / 10 ** d;
const percentile = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(p * (sorted.length - 1))))];

// --- OSM obrisi --------------------------------------------------------------------------------

async function loadOsm() {
  const file = cachePath('osm-buildings.json');
  if (!existsSync(file)) {
    const query = `[out:json][timeout:90];way["building"](${BBOX.join(',')});out geom tags;`;
    const response = await fetch(OVERPASS, { method: 'POST', body: new URLSearchParams({ data: query }) });
    if (!response.ok) throw new Error(`Overpass ${response.status}`);
    writeFileSync(file, await response.text());
  }
  return JSON.parse(readFileSync(file, 'utf8'));
}

function osmHeight(tags) {
  const h = parseFloat(tags.height);
  if (Number.isFinite(h)) return h;
  const levels = parseFloat(tags['building:levels']);
  return Number.isFinite(levels) ? levels * 3 + 1 : 7;
}

function pointInRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function prepareBuildings(osm) {
  return osm.elements
    .filter(e => e.type === 'way' && e.geometry?.length >= 4)
    .map((e, id) => {
      const lngLat = e.geometry.map(p => [p.lon, p.lat]);
      const ring = lngLat.map(([lng, lat]) => toD96TM(lng, lat));
      const xs = ring.map(p => p[0]), ys = ring.map(p => p[1]);
      return {
        id, osmId: e.id, tags: e.tags || {}, lngLat, ring,
        bbox: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
        cells: new Map(), ground: []
      };
    });
}

function buildIndex(buildings) {
  const index = new Map();
  for (const b of buildings) {
    const [x0, y0, x1, y1] = b.bbox;
    for (let i = Math.floor((x0 - GROUND_BUFFER) / INDEX_CELL); i <= Math.floor((x1 + GROUND_BUFFER) / INDEX_CELL); i++) {
      for (let j = Math.floor((y0 - GROUND_BUFFER) / INDEX_CELL); j <= Math.floor((y1 + GROUND_BUFFER) / INDEX_CELL); j++) {
        const key = i * 100000 + j;
        if (!index.has(key)) index.set(key, []);
        index.get(key).push(b);
      }
    }
  }
  return index;
}

// --- LAZ ---------------------------------------------------------------------------------------

function neededTiles(buildings) {
  const tiles = new Set();
  for (const { bbox: [x0, y0, x1, y1] } of buildings) {
    for (let x = Math.floor((x0 - GROUND_BUFFER) / 1000); x <= Math.floor((x1 + GROUND_BUFFER) / 1000); x++) {
      for (let y = Math.floor((y0 - GROUND_BUFFER) / 1000); y <= Math.floor((y1 + GROUND_BUFFER) / 1000); y++) tiles.add(`${x}_${y}`);
    }
  }
  return [...tiles];
}

async function downloadArsoTiles(tiles) {
  for (const tile of tiles) {
    const file = cachePath(`TM_${tile}.laz`);
    if (existsSync(file)) continue;
    let done = false;
    for (const block of ARSO_BLOCKS) {
      const url = `${ARSO}/b_${block}/D96TM/TM_${tile}.laz`;
      const head = await fetch(url, { method: 'HEAD' });
      if (!head.ok) continue;
      console.log(`prenašam ${url}`);
      const response = await fetch(url);
      const part = cachePath(`TM_${tile}.laz.part`);
      await pipeline(Readable.fromWeb(response.body), createWriteStream(part));
      renameSync(part, file);
      done = true;
      break;
    }
    if (!done) console.warn(`ploščica TM_${tile} ni na voljo`);
  }
}

function readHeader(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const f = o => dv.getFloat64(o, true);
  return {
    scale: [f(131), f(139), f(147)],
    offset: [f(155), f(163), f(171)],
    min: [f(187), f(203)],
    max: [f(179), f(195)]
  };
}

async function processLaz(lazPerf, file, index, extent) {
  const buf = readFileSync(file);
  const header = readHeader(buf);
  if (header.max[0] < extent[0] || header.min[0] > extent[2] || header.max[1] < extent[1] || header.min[1] > extent[3]) return 0;

  const filePtr = lazPerf._malloc(buf.length);
  lazPerf.HEAPU8.set(buf, filePtr);
  const laszip = new lazPerf.LASZip();
  laszip.open(filePtr, buf.length);
  const count = laszip.getCount();
  const length = laszip.getPointLength();
  const format = laszip.getPointFormat();
  const classOffset = format >= 6 ? 16 : 15;
  const classMask = format >= 6 ? 0xff : 0x1f;
  const pointPtr = lazPerf._malloc(length);
  const [sx, sy, sz] = header.scale;
  const [ox, oy, oz] = header.offset;
  let view = new DataView(lazPerf.HEAPU8.buffer);
  let used = 0;

  try {
    for (let n = 0; n < count; n++) {
      laszip.getPoint(pointPtr);
      if (view.buffer !== lazPerf.HEAPU8.buffer) view = new DataView(lazPerf.HEAPU8.buffer);
      const cls = view.getUint8(pointPtr + classOffset) & classMask;
      // 2 = tla; 6 = stavbe; 0/1 = neklasificirano (npr. zvoniki); 5 = visoko rastje (le kot rezerva)
      if (cls !== 2 && cls !== 6 && cls > 1 && cls !== 5) continue;
      const x = view.getInt32(pointPtr, true) * sx + ox;
      const y = view.getInt32(pointPtr + 4, true) * sy + oy;
      if (x < extent[0] || x > extent[2] || y < extent[1] || y > extent[3]) continue;
      const candidates = index.get(Math.floor(x / INDEX_CELL) * 100000 + Math.floor(y / INDEX_CELL));
      if (!candidates) continue;
      const z = view.getInt32(pointPtr + 8, true) * sz + oz;
      for (const b of candidates) {
        const [x0, y0, x1, y1] = b.bbox;
        if (cls === 2) {
          if (x >= x0 - GROUND_BUFFER && x <= x1 + GROUND_BUFFER && y >= y0 - GROUND_BUFFER && y <= y1 + GROUND_BUFFER) {
            b.ground.push(z);
            used++;
          }
        } else if (x >= x0 && x <= x1 && y >= y0 && y <= y1 && pointInRing(x, y, b.ring)) {
          const key = Math.floor((x - x0) / CELL) * 10000 + Math.floor((y - y0) / CELL);
          let cell = b.cells.get(key);
          if (!cell) b.cells.set(key, cell = { bld: [], other: [], veg: [] });
          (cls === 6 ? cell.bld : cls === 5 ? cell.veg : cell.other).push(z);
          used++;
        }
      }
    }
  } finally {
    laszip.delete();
    lazPerf._free(pointPtr);
    lazPerf._free(filePtr);
  }
  return used;
}

// --- Geometrija izhoda -------------------------------------------------------------------------

// Lokalna inverzna preslikava D96/TM -> lon/lat (afina okoli stavbe; napaka < 1 mm na 100 m).
function localInverse([lng0, lat0]) {
  const d = 1e-4;
  const [e0, n0] = toD96TM(lng0, lat0);
  const [e1, n1] = toD96TM(lng0 + d, lat0);
  const [e2, n2] = toD96TM(lng0, lat0 + d);
  const a = (e1 - e0) / d, b = (e2 - e0) / d, c = (n1 - n0) / d, dd = (n2 - n0) / d;
  const det = a * dd - b * c;
  return (e, n) => {
    const de = e - e0, dn = n - n0;
    return [round(lng0 + (dd * de - b * dn) / det, 6), round(lat0 + (-c * de + a * dn) / det, 6)];
  };
}

function buildingFeatures(b) {
  const footprint = { type: 'Polygon', coordinates: [b.lngLat.map(([x, y]) => [round(x, 6), round(y, 6)])] };
  const fallback = () => [{ type: 'Feature', properties: { k: 'w', h: round(osmHeight(b.tags), 1), src: 'osm' }, geometry: footprint }];

  if (b.ground.length < 5 || b.cells.size < 4) return { features: fallback(), lidar: false };
  const ground = Float64Array.from(b.ground).sort();
  const g = percentile(ground, 0.1);
  // Katere točke štejejo: če ima stavba dovolj točk razreda 6, samo te (drevesa ostanejo zunaj).
  // Neklasificirane točke in rastje le pri stavbah brez razreda 6 ter pri cerkvah/stolpih,
  // kjer je zvonik pogosto napačno klasificiran.
  const [bx0, by0, bx1, by1] = b.bbox;
  const bldArea = [...b.cells.values()].filter(c => c.bld.length >= 2).length * CELL * CELL;
  const towerLike = /church|chapel|cathedral|tower|bell_tower/.test(`${b.tags.building} ${b.tags.man_made} ${b.tags['tower:type']}`);
  const onlyBuilding = !towerLike && bldArea >= 0.3 * (bx1 - bx0) * (by1 - by0);
  // Višina celice: 80. percentil izbranih točk; rastje le, če drugega ni.
  let cells = [];
  for (const [key, { bld, other, veg }] of b.cells) {
    const main = onlyBuilding ? bld : bld.concat(other);
    const zs = main.length >= 2 ? main : (onlyBuilding ? [] : veg);
    if (zs.length < 2) continue;
    zs.sort((p, q) => p - q);
    const h = percentile(zs, 0.8) - g;
    if (h > 0.5 && h < 80) cells.push({ i: Math.floor(key / 10000), j: key % 10000, h, veg: zs === veg });
  }
  // Rastje brez sosednje stavbne celice je verjetno drevo nad obrisom, ne del stavbe.
  const byKey = new Map(cells.map(c => [c.i * 10000 + c.j, c]));
  const neighbours = c => [-1, 0, 1].flatMap(di => [-1, 0, 1].map(dj => (di || dj) ? byKey.get((c.i + di) * 10000 + c.j + dj) : null)).filter(Boolean);
  cells = cells.filter(c => !c.veg || neighbours(c).some(n => !n.veg));
  byKey.clear();
  for (const c of cells) byKey.set(c.i * 10000 + c.j, c);
  // Glajenje, ki ohranja robove: povprečimo le s sosedi podobne višine (±1,2 m).
  cells = cells.map(c => {
    const similar = neighbours(c).filter(n => Math.abs(n.h - c.h) <= 1.2);
    return similar.length ? { ...c, h: (c.h + similar.reduce((sum, n) => sum + n.h, 0) / similar.length) / 2 } : c;
  });
  const [x0, y0, x1, y1] = b.bbox;
  const area = (x1 - x0) * (y1 - y0);
  if (cells.length < 4 || cells.length * CELL * CELL < 0.2 * area) return { features: fallback(), lidar: false };

  const heights = Float64Array.from(cells, c => c.h).sort();
  const eave = Math.max(MIN_EAVE, percentile(heights, 0.15));
  const features = [{ type: 'Feature', properties: { k: 'w', h: round(eave, 1) }, geometry: footprint }];

  // Celice nad kapjo združimo po vrsticah v trakove enake (zaokrožene) višine.
  const toLngLat = localInverse(b.lngLat[0]);
  const rows = new Map();
  for (const c of cells) {
    if (c.h <= eave + 0.3) continue;
    const hq = round(Math.round(c.h / HEIGHT_STEP) * HEIGHT_STEP, 1);
    if (!rows.has(c.j)) rows.set(c.j, []);
    rows.get(c.j).push({ i: c.i, hq });
  }
  // 1) trakovi v vrstici, 2) enake trakove v zaporednih vrsticah združimo v pravokotnike
  const open = new Map(); // "i0:i1:hq" -> pravokotnik, ki se še lahko podaljša
  const rects = [];
  for (const j of [...rows.keys()].sort((p, q) => p - q)) {
    const row = rows.get(j).sort((p, q) => p.i - q.i);
    const seen = new Set();
    let start = 0;
    for (let k = 1; k <= row.length; k++) {
      if (k < row.length && row[k].i === row[k - 1].i + 1 && row[k].hq === row[start].hq) continue;
      const key = `${row[start].i}:${row[k - 1].i}:${row[start].hq}`;
      const rect = open.get(key);
      if (rect && rect.j1 === j - 1) rect.j1 = j;
      else {
        const created = { i0: row[start].i, i1: row[k - 1].i, j0: j, j1: j, hq: row[start].hq };
        rects.push(created);
        open.set(key, created);
      }
      seen.add(key);
      start = k;
    }
    for (const key of open.keys()) if (!seen.has(key)) open.delete(key);
  }
  for (const r of rects) {
    const ex0 = x0 + r.i0 * CELL, ex1 = x0 + (r.i1 + 1) * CELL;
    const ny0 = y0 + r.j0 * CELL, ny1 = y0 + (r.j1 + 1) * CELL;
    features.push({
      type: 'Feature',
      properties: { k: 'r', b: round(eave, 1), h: r.hq },
      geometry: { type: 'Polygon', coordinates: [[
        toLngLat(ex0, ny0), toLngLat(ex1, ny0), toLngLat(ex1, ny1), toLngLat(ex0, ny1), toLngLat(ex0, ny0)
      ]] }
    });
  }
  return { features, lidar: true };
}

// --- Glavni program ----------------------------------------------------------------------------

mkdirSync(CACHE, { recursive: true });
const buildings = prepareBuildings(await loadOsm());
console.log(`stavb iz OSM: ${buildings.length}`);
const tiles = neededTiles(buildings);
if (process.argv.includes('--download')) await downloadArsoTiles(tiles);

const index = buildIndex(buildings);
const extent = [
  Math.min(...buildings.map(b => b.bbox[0])) - GROUND_BUFFER,
  Math.min(...buildings.map(b => b.bbox[1])) - GROUND_BUFFER,
  Math.max(...buildings.map(b => b.bbox[2])) + GROUND_BUFFER,
  Math.max(...buildings.map(b => b.bbox[3])) + GROUND_BUFFER
];
// thisProgram: Emscripten sicer vzame pot skripte, ki vsebuje »Č«, in pade na ne-ASCII znakih.
const lazPerf = await createLazPerf({ thisProgram: 'lidar-buildings' });
const files = readdirSync(CACHE).filter(name => name.toLowerCase().endsWith('.laz'));
if (files.length === 0) throw new Error('V .lidar-cache/ ni LAZ datotek (zaženi z --download).');
for (const name of files) {
  const t = Date.now();
  const used = await processLaz(lazPerf, cachePath(name), index, extent);
  console.log(`${name}: ${used} uporabljenih točk (${((Date.now() - t) / 1000).toFixed(1)} s)`);
}

const features = [];
let withLidar = 0;
for (const b of buildings) {
  const result = buildingFeatures(b);
  if (result.lidar) withLidar++;
  features.push(...result.features);
}
mkdirSync(new URL('./', OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify({ type: 'FeatureCollection', features }));
console.log(`stavb z lidarsko obliko: ${withLidar}/${buildings.length}, elementov: ${features.length}`);
