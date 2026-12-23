// Iz izluščenih lidarskih rastrov in OSM sestavi podatke za 3D model v public/city/.
//   node scripts/city/extract.mjs     (enkrat, ~10 min: prehod čez LAZ)
//   node scripts/city/build-city.mjs  (hitro, poljubnokrat)

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { AREA, DERIVED, GRID, ORIGIN, OUT, gridSize } from './config.mjs';
import { fillHoles, gaussian, sampleBilinear } from './raster.mjs';
import { loadOsm, loadRoutes } from './osm.mjs';
import { buildingMeta, osmFeatures, trailFeatures } from './osm-features.mjs';
import { gpxTrails } from './gpx-trails.mjs';
import { loadCounts, trafficLinks } from './traffic-counts.mjs';
import { localTraffic } from './local-traffic.mjs';
import { cadastreRoof, fitRoof, steppedRoof } from './roofs.mjs';
import { loadGurs } from './gurs.mjs';
import { footprints, matchOsm, pointInRing } from './footprints.mjs';
import { PLACES } from './places.mjs';
import { loadOrtho, seen } from './ortho-data.mjs';
import { driveways } from './driveways.mjs';
import { DEMOLISHED, DETAIL, STADIUMS, STRUCTURES } from './corrections.mjs';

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
// podrobni teren (DETAIL): celice mreže [i0, i1) × [j0, j1) nadomesti mreža 1 m iz nezglajenih tal;
// v pasu 4 m ob robu se višina zvezno približa grobi mreži, da se ploskvi stakneta brez razpok
const coarseAt = (x, y) => {
  const fx = (x - lx0) / TERRAIN_RES, fy = (ly1 - y) / TERRAIN_RES;
  const i = Math.max(0, Math.min(tw - 2, Math.floor(fx))), j = Math.max(0, Math.min(th - 2, Math.floor(fy)));
  const tx = fx - i, ty = fy - j, T = terrainF;
  const a = T[j * tw + i], b = T[j * tw + i + 1], c = T[(j + 1) * tw + i], d = T[(j + 1) * tw + i + 1];
  return tx + ty <= 1 ? a + (b - a) * tx + (c - a) * ty : d + (c - d) * (1 - tx) + (b - d) * (1 - ty);
};
const detail = DETAIL.map(r => {
  const i0 = Math.floor((r.x0 - ORIGIN[0] - lx0) / TERRAIN_RES), i1 = Math.ceil((r.x1 - ORIGIN[0] - lx0) / TERRAIN_RES);
  const j0 = Math.floor((ly1 - (r.y1 - ORIGIN[1])) / TERRAIN_RES), j1 = Math.ceil((ly1 - (r.y0 - ORIGIN[1])) / TERRAIN_RES);
  const res = 1, n = (i1 - i0) * TERRAIN_RES / res + 1, m = (j1 - j0) * TERRAIN_RES / res + 1;
  const x0 = lx0 + i0 * TERRAIN_RES, y0 = ly1 - j0 * TERRAIN_RES, z = [];
  for (let b = 0; b < m; b++) for (let a = 0; a < n; a++) {
    const x = x0 + a * res, y = y0 - b * res;
    const fine = sampleBilinear(ground, W, H, (x + ORIGIN[0] - AREA[0]) / GRID - 0.5, (AREA[3] - y - ORIGIN[1]) / GRID - 0.5);
    const edge = Math.min(a, n - 1 - a, b, m - 1 - b) * res, w = Math.min(1, edge / 4);
    const v = w * fine + (1 - w) * coarseAt(x, y);
    z.push(Math.round(v * 20) / 20);
    if (v < zmin) throw new Error("podrobni teren pod najnižjo točko mreže");
  }
  return { i0, i1, j0, j1, x0, y0, res, w: n, h: m, z };
});
if (detail.length) log(`podrobni teren: ${detail.map(d => `${d.w}×${d.h} po ${d.res} m`).join(', ')}`);

// --- drevesa iz modela krošenj -------------------------------------------------------------------
const chm = new Float32Array(W * H);
for (let k = 0; k < chm.length; k++) { const v = canopyRaw[k] - ground[k]; chm[k] = v > 0 && v < 60 ? v : 0; }
const chmS = gaussian(chm, W, H, 0.7);
let trees = [];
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

// --- novejše stanje iz ortofota DOF 2023 in ročnih popravkov ----------------------------------------
// točka (D96) na stezi ali igrišču stadiona ali na tribuni, z robom m
function inStadium(s, X, Y, m) {
  const a = s.ang * Math.PI / 180, dx = X - s.c[0], dy = Y - s.c[1];
  const u = dx * Math.cos(a) + dy * Math.sin(a), v = -dx * Math.sin(a) + dy * Math.cos(a);
  const t = s.track;
  if (t ? Math.hypot(Math.max(0, Math.abs(u) - t.half), v) <= t.r + m
    : Math.hypot(Math.max(0, Math.abs(u) - s.grass[0] / 2), Math.max(0, Math.abs(v) - s.grass[1] / 2)) <= m) return true;
  return s.stands.some(st => u >= st.u0 - m && u <= st.u1 + m && v >= Math.min(st.v0, st.v1) - m && v <= Math.max(st.v0, st.v1) + m);
}
// Drevo iz lidarja odstranimo, če ga ortofoto 2023 ne kaže več (posek, nova gradnja): v krogu
// krošnje, povečanem za radialni zamik visokih krošenj na ortofotu (0,3 h), je drevja manj kot 20 %
// prepoznanih slikovnih točk, prepoznanih (ne v senci) pa je vsaj 30 %. Odstranimo tudi drevesa na mestu
// ročno dodanih objektov in stadionov (corrections.mjs).
const ortho = loadOrtho();
if (!ortho) log('ortofota DOF 2023 ni (npm run city:ortho): drevesa ostanejo po lidarju');
const nearRect = (X, Y, s, pad) => Math.hypot(Math.max(s.x0 - X, 0, X - s.x1), Math.max(s.y0 - Y, 0, Y - s.y1)) <= pad;
const removed = [];
{
  const kept = [];
  let gone = 0, struct = 0;
  for (const t of trees) {
    const [lx, ly, , h, r] = t, X = lx + ORIGIN[0], Y = ly + ORIGIN[1];
    let out = false;
    if (STRUCTURES.some(s => nearRect(X, Y, s, 1 + 0.5 * r)) || STADIUMS.some(s => inStadium(s, X, Y, 1 + 0.5 * r))) { out = true; struct++; }
    else if (ortho) {
      const d = ortho.disk(X, Y, Math.max(2, r) + 0.3 * h), n = seen(d);
      if (n >= 0.3 * d.cap && d.tree < 0.2 * n) { out = true; gone++; }
    }
    (out ? removed : kept).push(t);
  }
  trees = kept;
  log(`odstranjenih dreves: ${gone} (ortofoto 2023 jih ne kaže več), ${struct} (na mestu ročno dodanih objektov); ostane ${trees.length}`);
}

// maska krošenj (višina v m) za talno teksturo
const cw = Math.floor(W * GRID / COVER_RES), ch = Math.floor(H * GRID / COVER_RES);
const cover = new Uint8Array(cw * ch);
const f = COVER_RES / GRID;
for (let j = 0; j < ch; j++) for (let i = 0; i < cw; i++) {
  let m = 0;
  for (let dy = 0; dy < f; dy++) for (let dx = 0; dx < f; dx++) m = Math.max(m, chm[(j * f + dy) * W + i * f + dx]);
  cover[j * cw + i] = Math.min(255, Math.round(m));
}
// ortofoto po celici maske (4 m)
const orthoCell = (i, j) => {
  const X = AREA[0] + i * COVER_RES, Y = AREA[3] - j * COVER_RES;
  return ortho.rect(X, Y - COVER_RES, X + COVER_RES, Y);
};
// Pod odstranjenimi drevesi ni več krošnje; tla dobijo barvo trave ali prsti po ortofotu (poseke).
// clear: 0 = brez spremembe, sicer 1 + 254 · delež prsti
const clear = new Uint8Array(cw * ch);
let clearN = 0;
for (const [lx, ly, , , r] of removed) {
  const gx = (lx - lx0) / COVER_RES, gy = (ly1 - ly) / COVER_RES, rr = (r + 1) / COVER_RES;
  for (let j = Math.max(0, Math.floor(gy - rr)); j <= Math.min(ch - 1, Math.floor(gy + rr)); j++) {
    for (let i = Math.max(0, Math.floor(gx - rr)); i <= Math.min(cw - 1, Math.floor(gx + rr)); i++) {
      const k = j * cw + i;
      if (clear[k] || Math.hypot(i + 0.5 - gx, j + 0.5 - gy) > rr) continue;
      let soil = 0;
      if (ortho) {
        const d = orthoCell(i, j), n = seen(d);
        if (n && d.tree >= 0.5 * n) continue; // tu drevje še je (krošnja sosednjega drevesa)
        soil = (d.soil + 0.5 * d.grey) / Math.max(1, d.grass + d.soil + d.grey);
      }
      cover[k] = 0;
      clear[k] = 1 + Math.round(254 * Math.min(1, soil));
      clearN++;
    }
  }
}
log(`tla brez dreves (posek): ${(clearN * COVER_RES * COVER_RES / 1e4).toFixed(1)} ha`);

// Skalovje: strma pobočja (pečine, skalnat gozd), delež skale narašča od naklona 40° do 55°; poleg tega
// skala, ki jo kaže ortofoto (sive slikovne točke) na pobočjih nad 25–35° (skalni izdanki, melišča)
const smooth = (lo, hi, v) => { const t = Math.min(1, Math.max(0, (v - lo) / (hi - lo))); return t * t * (3 - 2 * t); };
const rock = new Uint8Array(cw * ch);
let rockSum = 0, rockOrtho = 0;
for (let j = 0; j < ch; j++) for (let i = 0; i < cw; i++) {
  let steep = 0, slope = 0, n = 0;
  for (let dy = 0; dy < f; dy++) for (let dx = 0; dx < f; dx++) {
    const y = j * f + dy, x = i * f + dx;
    if (x < 1 || y < 1 || x >= W - 1 || y >= H - 1) continue;
    const k = y * W + x;
    const grad = Math.hypot(groundSmooth[k + 1] - groundSmooth[k - 1], groundSmooth[k + W] - groundSmooth[k - W]) / (2 * GRID);
    const deg = Math.atan(grad) * 180 / Math.PI;
    steep += smooth(40, 55, deg); slope += smooth(25, 35, deg); n++;
  }
  if (!n) continue;
  let v = steep / n;
  if (ortho) {
    const d = orthoCell(i, j);
    const o = Math.min(1, 1.2 * d.grey / Math.max(seen(d), 0.5 * d.cap)) * slope / n;
    if (o > v) { rockOrtho += o - v; v = o; }
  }
  rock[j * cw + i] = Math.round(255 * v);
  rockSum += rock[j * cw + i] / 255;
}
log(`skalovje: ${(rockSum * COVER_RES * COVER_RES / 1e4).toFixed(1)} ha (od tega po ortofotu ${(rockOrtho * COVER_RES * COVER_RES / 1e4).toFixed(1)} ha)`);

// --- stavbe ----------------------------------------------------------------------------------------
// Glavni vir je kataster stavb GURS (popoln in ažuren); OSM da imena in namembnost, kjer se obrisa ujemata.
// Stavba samo iz OSM ostane, če jo potrdi lidar (sicer je porušena ali napačno narisana).
const osm = await loadOsm();
const gurs = loadGurs();
const { kn: knList, osm: osmList } = matchOsm(footprints(osm, gurs));
const byId = new Map([...knList, ...osmList].map(f => [f.id, f]));
const bMeta = JSON.parse(readFileSync(new URL('buildings.json', DERIVED), 'utf8'));
const bPts = new Float32Array(readFileSync(new URL('buildings.bin', DERIVED)).buffer.slice(0));
const r1 = v => Math.round(v * 100) / 100;
const r4 = p => p.map(v => Math.round(v * 1e4) / 1e4);
const groundAt = (x, y) => sampleBilinear(ground, W, H, (x - AREA[0]) / GRID - 0.5, (AREA[3] - y) / GRID - 0.5);
// CLSS je sneman avg.–okt. 2023 (po poplavah), ARSO 2014–15; če je kaj kvadratov še iz ARSO, velja starejše leto
const lidarSrc = bMeta.sources || { arso: 1 };
const LIDAR_YEAR = lidarSrc.arso ? 2014 : 2023; // novejših stavb lidar ne pozna
const metaById = new Map(bMeta.buildings.map(m => [m.id, m]));
const buildings = [];
const stats = { lidar: 0, kn: 0, osm: 0, osmDropped: 0, parts: 0, split: 0, stepped: 0, gone: 0, manual: 0 };
const types = {};

// obris relativno na sidro, tla (najnižja točka modela tal ob obrisu), razpon tal in lidarske točke obrisa
function prepare(f) {
  const m = metaById.get(f.id) || { offset: 0, count: 0 };
  const anchor = [f.ring[0][0] - ORIGIN[0], f.ring[0][1] - ORIGIN[1]];
  const ring = f.ring.map(([x, y]) => [x - ORIGIN[0] - anchor[0], y - ORIGIN[1] - anchor[1]]);
  const gs = f.ring.map(([x, y]) => groundAt(x, y));
  const g = Math.min(...gs), span = Math.max(...gs) - g;
  const pts = new Float32Array(m.count * 4);
  for (let i = 0; i < m.count; i++) {
    const o = (m.offset + i) * 4;
    pts[i * 4] = bPts[o] + AREA[0] - ORIGIN[0] - anchor[0];
    pts[i * 4 + 1] = bPts[o + 1] + AREA[1] - ORIGIN[1] - anchor[1];
    pts[i * 4 + 2] = bPts[o + 2];
    pts[i * 4 + 3] = bPts[o + 3];
  }
  const osmEl = f.src === 'osm' ? f.osm : f.match?.osm;
  const tags = osmEl?.tags || {};
  const towerLike = /church|chapel|cathedral|tower|bell_tower/.test(`${tags.building} ${tags.man_made} ${tags.amenity}`);
  return { anchor, ring, g, span, pts, osmEl, towerLike };
}
const fitOf = p => fitRoof(p.ring, p.pts, p.g, { towerLike: p.towerLike, span: p.span });

// streha (iz lidarja ali ocena iz katastra kn) in zapis stavbe s stolpi
function emit(f, p, fit, kn, meta) {
  let roof, eave;
  if (fit) {
    roof = { t: fit.t, p: fit.planes.map(r4) };
    eave = r1(fit.eave);
    stats.lidar++;
    types[fit.t] = (types[fit.t] || 0) + 1;
    if (process.env.ROOF_DEBUG && fit.t === 'flat' && fit.dbg) console.log(f.id, p.osmEl?.tags?.building, fit.dbg.n, fit.dbg.useAll, fit.dbg.all.join(' '));
  } else {
    const est = cadastreRoof(p.ring, kn, p.g, p.span);
    roof = { t: est.t, p: est.planes.map(r4), src: 'kn' };
    eave = r1(est.eave);
    stats.kn++;
  }
  if (!kn) stats.osm++;
  if (kn) Object.assign(meta, { levels: kn.floors || undefined, year: kn.year || undefined });
  const anchor = p.anchor.map(r1), z0 = r1(p.g);
  buildings.push({ id: f.id, anchor, z0, fp: p.ring.flatMap(([x, y]) => [r1(x), r1(y)]), roof, eave, ...meta, src: kn ? 'kn' : 'osm' });
  for (const part of fit?.parts || []) {
    stats.parts++;
    buildings.push({
      id: f.id * 10 + (f.id < 0 ? -1 : 1) * (stats.parts % 10), part: true, parent: f.id, anchor, z0,
      fp: part.fp.flatMap(([x, y]) => [r1(x), r1(y)]),
      roof: { t: 'pyramid', p: part.planes.map(r4) },
      eave: r1(part.eave), type: 'tower', name: meta.name
    });
  }
}

for (const m of bMeta.buildings) {
  const f = byId.get(m.id);
  if (!f) continue;
  if (DEMOLISHED.includes(f.id)) { stats.manual++; continue; } // ročno: stavbe ni več
  if (f.src === 'osm' && f.knCover >= 0.3) continue; // isto stavbo že ima kataster (ali je njen del, glej spodaj)
  const p = prepare(f);
  const kn = f.kn;
  // stavba iz katastra, starejša od lidarja, brez ene same točke strehe (razred 6): porušena (lidar CLSS je sneman
  // po poplavah 2023, kataster porušenih stavb ne odstrani sproti)
  if (kn && lidarSrc.clss && !lidarSrc.arso && !(kn.year > LIDAR_YEAR)) {
    let roof = false;
    for (let i = 3; i < p.pts.length && !roof; i += 4) roof = p.pts[i] === 6;
    if (!roof) { stats.gone++; continue; }
  }
  const fit = kn && kn.year > LIDAR_YEAR ? null : fitOf(p);
  if (f.src === 'osm' && !(fit && fit.coverage >= 0.4)) { stats.osmDropped++; continue; }
  // Kompleks, ki ga OSM deli na več stavb (hale, krila): če ena streha lidarja ne pojasni, zgradimo
  // OSM dele s podatki iz katastra, a le, če lidar pozna streho vsakega dela (sicer ostane cel)
  if (kn && !(kn.year > LIDAR_YEAR) && f.parts?.length >= 2 && f.partsArea >= 0.75 * f.area && !(fit?.within >= 0.5)) {
    const parts = f.parts.map(o => { const q = prepare(o); return { o, q, fit: fitOf(q) }; });
    if (parts.every(x => x.fit?.coverage >= 0.4 && x.fit.within >= 0.5)) {
      stats.split++;
      for (const x of parts) emit(x.o, x.q, x.fit, kn, buildingMeta(x.o.osm));
      continue;
    }
  }
  // ime, naslov in namembnost iz OSM le za glavni del iz katastra, ki se z OSM stavbo ujema
  const meta = p.osmEl ? buildingMeta(p.osmEl) : { type: 'yes' };
  if (kn && !f.matchOwner) { delete meta.name; delete meta.amenity; delete meta.addr; }
  // velika stavba z več ravnimi deli različnih višin (hale, terase), ki je ena streha ne opiše
  if (kn && !(kn.year > LIDAR_YEAR) && f.area >= 300 && !(fit?.within >= 0.5)) {
    const st = steppedRoof(p.ring, p.pts, p.g);
    if (st?.parts.length) {
      stats.stepped++;
      emit(f, p, { t: 'flat', planes: [[0, 0, st.base]], eave: st.base }, kn, meta);
      st.parts.forEach((part, n) => {
        stats.parts++;
        buildings.push({
          id: f.id * 10 + (f.id < 0 ? -1 : 1) * (n + 1), part: true, parent: f.id, anchor: p.anchor.map(r1), z0: r1(p.g),
          fp: part.fp.flatMap(([x, y]) => [r1(x), r1(y)]), roof: { t: 'flat', p: [[0, 0, r1(part.h)]] }, eave: r1(part.h),
          ...meta, src: 'kn'
        });
      });
      continue;
    }
  }
  emit(f, p, fit, kn, meta);
}

// --- naslovi in kraji ----------------------------------------------------------------------------------
// naslov stavbe iz registra naslovov GURS: hišne številke, katerih točka leži v obrisu (prednost pred OSM);
// stavba brez točke obdrži naslov iz OSM. Kraj (places.mjs) se pripne na stavbo s svojim naslovom.
const places = [];
{
  const main = buildings.filter(b => !b.part).map(b => {
    const ring = [];
    for (let i = 0; i < b.fp.length; i += 2) ring.push([b.fp[i] + b.anchor[0], b.fp[i + 1] + b.anchor[1]]);
    const xs = ring.map(q => q[0]), ys = ring.map(q => q[1]);
    return { b, ring, bbox: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
  });
  const containing = (x, y) => main.find(({ ring, bbox: [x0, y0, x1, y1] }) => x >= x0 && x <= x1 && y >= y0 && y <= y1 && pointInRing(x, y, ring));
  // točka hišne številke je včasih tik ob obrisu: vzamemo najbližjo stavbo do 12 m
  const ringDist = (x, y, ring) => {
    let d = Infinity;
    for (let i = 0, k = ring.length - 1; i < ring.length; k = i++) {
      const [ax, ay] = ring[k], [bx, by] = ring[i], dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
      const t = L ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L)) : 0;
      d = Math.min(d, Math.hypot(x - ax - t * dx, y - ay - t * dy));
    }
    return d;
  };
  const near = (x, y, lim = 12) => {
    let best, bd = lim;
    for (const m of main) {
      const [x0, y0, x1, y1] = m.bbox;
      if (Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(y0 - y, 0, y - y1)) >= bd) continue;
      const d = ringDist(x, y, m.ring);
      if (d < bd) { bd = d; best = m; }
    }
    return best;
  };
  const byAddr = new Map(), inB = new Map();
  for (const a of gurs.naslovi) {
    const x = a.x - ORIGIN[0], y = a.y - ORIGIN[1];
    const m = containing(x, y);
    byAddr.set(a.a, { x, y, m: m || near(x, y) });
    if (m) (inB.get(m.b) || inB.set(m.b, []).get(m.b)).push(a.a);
  }
  const numOf = s => parseInt(s.match(/(\d+)\D*$/)?.[1] || '0', 10);
  for (const [b, list] of inB) b.addr = list.sort((p, q) => numOf(p) - numOf(q)).join(', ');
  log(`naslovi GURS: ${gurs.naslovi.length}, v obrisih ${[...inB.values()].reduce((s, l) => s + l.length, 0)}, stavb z naslovom ${buildings.filter(b => b.addr).length}`);
  for (const pl of PLACES) {
    const hit = byAddr.get(pl.at || pl.addr);
    if (!hit || hit.x < AREA[0] - ORIGIN[0] || hit.x > AREA[2] - ORIGIN[0] || hit.y < AREA[1] - ORIGIN[1] || hit.y > AREA[3] - ORIGIN[1]) { log(`kraj ${pl.name} (${pl.addr}): ${hit ? 'zunaj makete' : 'naslova ni v registru'}`); continue; }
    const b = hit.m?.b;
    const i = places.length;
    const [x0, y0, x1, y1] = hit.m?.bbox || [hit.x, hit.y, hit.x, hit.y];
    places.push({ ...pl, p: [r1((x0 + x1) / 2), r1((y0 + y1) / 2)], lift: r1((b?.eave || 0) + 4), b: b?.id });
    if (b) (b.places ||= []).push(i);
    else log(`kraj ${pl.name} (${pl.addr}): ni stavbe ob naslovu, stoji na točki naslova`);
  }
  log(`kraji: ${places.length}/${PLACES.length}`);
}
log(`stavb: ${buildings.length} (kataster ${knList.length}, od tega z OSM imenom/vrsto ${knList.filter(k => k.match).length}, razdeljenih na OSM dele ${stats.split}, stopničastih ${stats.stepped}; samo OSM ${stats.osm}, zavrženih OSM ${stats.osmDropped}; strehe iz lidarja ${stats.lidar}, iz katastra ${stats.kn}, porušenih (ni v lidarju) ${stats.gone}, ročno odstranjenih ${stats.manual}, stolpov ${stats.parts}) ${JSON.stringify(types)}`);

// --- OSM ---------------------------------------------------------------------------------------------
const features = osmFeatures(osm);
const trails = trailFeatures(await loadRoutes(), osm);
// imenovani singletraili iz GPX (trails/*.gpx), ki jih v OSM ni
const singles = gpxTrails();
trails.lines.push(...singles.lines);
trails.labels.push(...singles.labels);
for (const t of singles.info) log(`singletrail ${t.name}: ${t.d || '?'}, ${t.km.toFixed(2)} km${t.cut ? `, ${t.cut} točk zunaj modela` : ''} (GPX: ${t.author || '?'})`);
// presek skozi gozd: drevesa, katerih krošnja sega čez stezo, odstranimo, da je steza od zgoraj vidna
{
  const segs = [];
  for (const l of singles.lines) for (let i = 1; i < l.pts.length; i++) segs.push([...l.pts[i - 1], ...l.pts[i]]);
  const distSeg = (x, y, [ax, ay, bx, by]) => {
    const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
    const t = L ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L)) : 0;
    return Math.hypot(x - ax - t * dx, y - ay - t * dy);
  };
  const before = trees.length;
  trees = trees.filter(([x, y, , , r]) => {
    const lim = Math.max(2.5, 0.7 * r);
    for (const sg of segs) {
      if (x < Math.min(sg[0], sg[2]) - lim || x > Math.max(sg[0], sg[2]) + lim || y < Math.min(sg[1], sg[3]) - lim || y > Math.max(sg[1], sg[3]) + lim) continue;
      if (distSeg(x, y, sg) < lim) return false;
    }
    return true;
  });
  log(`presek za singletraile: odstranjenih dreves ${before - trees.length}`);
}
{
  const km = k => (trails.lines.filter(l => l.k === k).reduce((s, l) => s + l.pts.reduce((a, p, i) => i ? a + Math.hypot(p[0] - l.pts[i - 1][0], p[1] - l.pts[i - 1][1]) : 0, 0), 0) / 1000).toFixed(1);
  log(`markirane poti: planinske ${km('hike')} km, gorskokolesarske ${km('mtb')} km, ferate ${km('ferrata')} km; napisov ${trails.labels.length}`);
}
log(`OSM: cest ${features.roads.length}, vodotokov ${features.waterways.length}, območij ${features.areas.length}, točk ${features.pois.length}`);
// prometne obremenitve (PLDP) državnih cest v modelu, s potmi od krožišča v Črni do roba modela
const traffic = trafficLinks(await loadCounts(), features.roads);
if (traffic) log(`promet (${traffic.source}): ${traffic.links.map(l => `${l.label} ${l.pldp} vozil/dan, ${l.length} m`).join('; ')}`);
// ocenjen promet po ulicah (stanovanja ob ulici) in parkirani avtomobili
const local = localTraffic(features.roads, buildings, features.areas);
// ocenjeni dovozi do hiš (po parkiranju, da avtomobili lahko stojijo na dovozu)
{
  // delež utrjene površine (sivo, makadam) po ortofotu v krogu 1,5 m; null = senca, undefined = izven ortofota
  const surface = ortho && ((x, y) => {
    const d = ortho.disk(x + ORIGIN[0], y + ORIGIN[1], 1.5), n = seen(d);
    if (!d.cap) return undefined;
    return n < 0.3 * d.cap ? null : (d.grey + d.soil) / n;
  });
  const dw = driveways(features.roads, buildings, (x, y) => groundAt(x + ORIGIN[0], y + ORIGIN[1]), surface || undefined);
  features.roads.push(...dw.roads);
  log(`dovozi (ocena): ${dw.roads.length}; brez dovoza: ob cesti ${dw.skipped.touch}, predaleč ${dw.skipped.far}, čez stavbo ${dw.skipped.cross}, prestrmo ${dw.skipped.steep}, po ortofotu le trata/gozd ${dw.skipped.grass}`);
}
log(`ulični promet (ocena): ${local.links.length} ulic, ${local.units} stanovanj, ${local.links.reduce((s, l) => s + l.pldp, 0)} voženj/dan; parkiranih mest ${local.parked.length} (ob hišah ${local.parked.filter(p => p.k === 'home').length})`);

// --- skalni izdanki ----------------------------------------------------------------------------------
// Na skalnatih celicah (rock) nizkopoligonske skale: na celico največ ena, verjetnost narašča z deležem
// skale. Ne na cestah, poteh, markiranih poteh, vodotokih in ob stavbah. Postavitev je stalna (zgoščevalna
// funkcija celice).
const block = new Uint8Array(cw * ch);
const blockRect = (x0, y0, x1, y1) => {
  for (let j = Math.max(0, Math.floor((ly1 - y1) / COVER_RES)); j <= Math.min(ch - 1, Math.floor((ly1 - y0) / COVER_RES)); j++) {
    for (let i = Math.max(0, Math.floor((x0 - lx0) / COVER_RES)); i <= Math.min(cw - 1, Math.floor((x1 - lx0) / COVER_RES)); i++) block[j * cw + i] = 1;
  }
};
for (const l of [...features.roads, ...features.waterways, ...trails.lines]) {
  const pad = (l.w ?? 1.5) / 2 + 2;
  for (let n = 1; n < l.pts.length; n++) {
    const [ax, ay] = l.pts[n - 1], [bx, by] = l.pts[n], steps = Math.ceil(Math.hypot(bx - ax, by - ay) / 2);
    for (let t = 0; t <= steps; t++) { const x = ax + (bx - ax) * t / steps, y = ay + (by - ay) * t / steps; blockRect(x - pad, y - pad, x + pad, y + pad); }
  }
}
for (const b of buildings) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let n = 0; n < b.fp.length; n += 2) {
    x0 = Math.min(x0, b.fp[n]); x1 = Math.max(x1, b.fp[n]); y0 = Math.min(y0, b.fp[n + 1]); y1 = Math.max(y1, b.fp[n + 1]);
  }
  blockRect(b.anchor[0] + x0 - 3, b.anchor[1] + y0 - 3, b.anchor[0] + x1 + 3, b.anchor[1] + y1 + 3);
}
const hash = (k, salt) => {
  let h = Math.imul(k ^ Math.imul(salt, 0x9e3779b1), 0x85ebca6b);
  h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
};
const rocks = [];
for (let j = 0; j < ch; j++) for (let i = 0; i < cw; i++) {
  const k = j * cw + i, v = rock[k] / 255;
  if (block[k] || hash(k, 1) >= 0.4 * smooth(0.35, 0.9, v)) continue;
  const x = lx0 + (i + 0.15 + 0.7 * hash(k, 2)) * COVER_RES, y = ly1 - (j + 0.15 + 0.7 * hash(k, 3)) * COVER_RES;
  rocks.push([x, y, 2.5 + (1.5 + 4 * v) * hash(k, 4), Math.floor(hash(k, 5) * 32768)]);
}
log(`skalnih izdankov: ${rocks.length}`);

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
writeFileSync(new URL('rock.bin', OUT), Buffer.from(rock.buffer));
writeFileSync(new URL('clear.bin', OUT), Buffer.from(clear.buffer));
// skale: [x, y] lokalno · 10, velikost · 100, seme
const rockBuf = new Int16Array(rocks.length * 4);
rocks.forEach(([x, y, size, seed], i) => {
  rockBuf[i * 4] = Math.round(x * 10); rockBuf[i * 4 + 1] = Math.round(y * 10); rockBuf[i * 4 + 2] = Math.round(size * 100); rockBuf[i * 4 + 3] = seed;
});
writeFileSync(new URL('rocks.bin', OUT), Buffer.from(rockBuf.buffer));
const city = {
  version: 1,
  built: new Date().toISOString().slice(0, 10),
  origin: ORIGIN,
  local: [AREA[0] - ORIGIN[0], AREA[1] - ORIGIN[1], AREA[2] - ORIGIN[0], AREA[3] - ORIGIN[1]],
  terrain: { file: 'terrain.bin', w: tw, h: th, res: TERRAIN_RES, x0: lx0, y0: ly1, zmin: r1(zmin), zscale, detail },
  cover: { file: 'cover.bin', rock: 'rock.bin', clear: 'clear.bin', w: cw, h: ch, res: COVER_RES, x0: lx0, y0: ly1 },
  trees: { file: 'trees.bin', count: trees.length, zmin: r1(zmin) },
  rocks: { file: 'rocks.bin', count: rocks.length },
  buildings,
  // svetila javne razsvetljave iz zbirnega katastra GJI: [x, y, višina droga] lokalno
  lamps: gurs.svetila
    .filter(({ x, y }) => x >= AREA[0] && x <= AREA[2] && y >= AREA[1] && y <= AREA[3])
    .map(({ x, y, h }) => [r1(x - ORIGIN[0]), r1(y - ORIGIN[1]), h]),
  // ročno dodani manjši objekti (corrections.mjs): k, središče in velikost lokalno, višina
  structures: STRUCTURES.map(s => ({
    k: s.k, c: [r1((s.x0 + s.x1) / 2 - ORIGIN[0]), r1((s.y0 + s.y1) / 2 - ORIGIN[1])], size: [r1(s.x1 - s.x0), r1(s.y1 - s.y0)], h: s.h
  })),
  // stadioni (corrections.mjs): c lokalno, ang v radianih, mere v m (glej STADIUMS)
  stadiums: STADIUMS.map(s => ({ name: s.name, c: [r1(s.c[0] - ORIGIN[0]), r1(s.c[1] - ORIGIN[1])], ang: s.ang * Math.PI / 180, grass: s.grass, pitch: s.pitch, track: s.track, stands: s.stands })),
  osm: features,
  // markirane poti iz OSM in singletraili iz GPX: lines [{ k: 'hike' | 'mtb' | 'ferrata', n?, d? (blue|red|black), pts }], labels [{ k, n, d?, p }]
  trails,
  // promet po štetju DRSI: links [{ id, label, counter, pldp, mix, town, v, local, length, pts (od krožišča navzven) }]
  traffic: { ...(traffic || { links: [] }), local: local.links },
  // parkirna mesta (ocena): p lokalno, a smer (rad), k 'home' | 'lot'
  parked: local.parked,
  // kraji z info kartico (places.mjs): p lokalno, lift nad tlemi, b id stavbe
  places,
  sources: { lidar: [lidarSrc.clss && 'CLSS 2023', lidarSrc.arso && 'ARSO/GURS 2014–15'].filter(Boolean).join(' + '), osm: osm.osm3s?.timestamp_osm_base, gurs: 'GURS, kataster stavb, register naslovov in zbirni kataster GJI (CC BY 4.0)', ortho: ortho?.meta.source, traffic: traffic?.source, singletrails: singles.info.length ? `GPX: ${[...new Set(singles.info.map(t => t.author).filter(Boolean))].join(', ')} (Trailguide)` : undefined }
};
writeFileSync(new URL('city.json', OUT), JSON.stringify(city));
log(`zapisano: city.json ${(JSON.stringify(city).length / 1e6).toFixed(1)} MB, trees.bin ${(treeBuf.byteLength / 1e6).toFixed(1)} MB, terrain.bin ${(terrain.byteLength / 1e6).toFixed(1)} MB`);
