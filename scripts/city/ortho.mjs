// Novejši stanje tal iz državnega ortofota DOF 2023 (GURS, posnetki 2021–2023, GeoHub-SI):
// lidar 2014–15 ne pozna posekanih dreves in novih tlakovanih ali pozidanih površin.
//   node scripts/city/ortho.mjs [--refresh]
// Prenese ortofoto za območje modela (0,5 m/px, kosi po 1 km² v .lidar-cache/dof2023/) in za vsako
// 2 m celico prešteje slikovne točke (do 16) po vrstah: drevje (temno zeleno), trava (svetlo zeleno),
// sivo (skala, melišče, beton, svetle strehe) in prst (rjavo: poseka, kolovoz, njiva). Senc ne šteje.
// Izhod: .lidar-cache/derived/ortho.bin + ortho.json
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { AREA, CACHE, DERIVED } from './config.mjs';
import { readPng } from './png.mjs';

const SERVICE = 'https://geohub.gov.si/ags/rest/services/TEMELJNE_KARTE/DOF2023_SI/MapServer/export';
const RES = 0.5, CELL = 2, CHUNK = 1000;
const DIR = new URL('dof2023/', CACHE);
const refresh = process.argv.includes('--refresh');

// vrsta slikovne točke (pragovi izmerjeni na izsekih: trata V~150 S~0,23, krošnje V 90–130,
// skala, nadstreški in ceste V > 170 in S < 0,08, opečne strehe ExG < 0)
const LAYERS = ['tree', 'grass', 'grey', 'soil'];
const TREE = 1, GRASS = 2, GREY = 3, SOIL = 4;
function classify(r, g, b) {
  const v = Math.max(r, g, b), s = v ? (v - Math.min(r, g, b)) / v : 0, exg = 2 * g - r - b;
  if (v < 70) return 0; // senca: ne vemo
  if (s < 0.12 && v >= 140) return GREY;
  if (exg < 6 && v >= 130) return SOIL;
  if (exg >= 18 && v >= 140) return GRASS;
  if (exg >= 6 && v < 140) return TREE;
  return 0;
}

async function chunk(x0, y0, x1, y1) {
  const file = new URL(`${x0}_${y0}.png`, DIR);
  if (existsSync(file) && !refresh) return readFileSync(file);
  const w = Math.round((x1 - x0) / RES), h = Math.round((y1 - y0) / RES);
  const url = `${SERVICE}?bbox=${x0},${y0},${x1},${y1}&bboxSR=3794&imageSR=3794&size=${w},${h}&format=png24&transparent=false&f=image`;
  const res = await fetch(url, { headers: { 'User-Agent': 'tiny-crna/0.1' } });
  if (!res.ok || !/image/.test(res.headers.get('content-type') || '')) throw new Error(`DOF 2023 ${res.status} za ${x0},${y0}`);
  const buf = Buffer.from(await res.arrayBuffer());
  mkdirSync(DIR, { recursive: true });
  writeFileSync(file, buf);
  console.log(`preneseno ${x0}_${y0}: ${(buf.length / 1e6).toFixed(1)} MB`);
  return buf;
}

const W = Math.ceil((AREA[2] - AREA[0]) / CELL), H = Math.ceil((AREA[3] - AREA[1]) / CELL);
const counts = Object.fromEntries(LAYERS.map(k => [k, new Uint8Array(W * H)]));
for (let y0 = AREA[1]; y0 < AREA[3]; y0 += CHUNK) {
  for (let x0 = AREA[0]; x0 < AREA[2]; x0 += CHUNK) {
    const x1 = Math.min(AREA[2], x0 + CHUNK), y1 = Math.min(AREA[3], y0 + CHUNK);
    const img = readPng(await chunk(x0, y0, x1, y1));
    const sx = (x1 - x0) / img.width, sy = (y1 - y0) / img.height;
    for (let py = 0; py < img.height; py++) {
      const y = y1 - (py + 0.5) * sy, j = Math.floor((AREA[3] - y) / CELL);
      for (let px = 0; px < img.width; px++) {
        const x = x0 + (px + 0.5) * sx, i = Math.floor((x - AREA[0]) / CELL);
        const o = (py * img.width + px) * 3, c = classify(img.rgb[o], img.rgb[o + 1], img.rgb[o + 2]);
        if (!c) continue;
        const k = j * W + i, arr = counts[LAYERS[c - 1]];
        if (arr[k] < 255) arr[k]++;
      }
    }
  }
}
mkdirSync(DERIVED, { recursive: true });
writeFileSync(new URL('ortho.bin', DERIVED), Buffer.concat(LAYERS.map(k => counts[k])));
writeFileSync(new URL('ortho.json', DERIVED), JSON.stringify({ source: 'GURS DOF 2023 (posnetki 2021–2023), GeoHub-SI', area: AREA, cell: CELL, w: W, h: H, perCell: (CELL / RES) ** 2, layers: LAYERS }));
const tot = k => counts[k].reduce((s, v) => s + v, 0);
const all = LAYERS.reduce((s, k) => s + tot(k), 0);
console.log(`ortofoto: ${W}×${H} celic po ${CELL} m; ${LAYERS.map(k => `${k} ${(100 * tot(k) / all).toFixed(0)} %`).join(', ')}`);
