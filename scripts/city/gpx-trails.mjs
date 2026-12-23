// Gorskokolesarske steze (singletraili) iz GPX v mapi trails/, ki jih v OSM ni.
// Vsaka steza dobi ime, težavnost (modra / rdeča / črna kot na smučiščih) in avtorja posnetka.
// Točke zunaj območja modela odrežemo; steza se pri tem lahko razdeli na več delov.
import { readFileSync } from 'node:fs';
import { AREA, ORIGIN } from './config.mjs';
import { toD96TM } from '../../src/map/geohub.js';

const DIR = new URL('./trails/', import.meta.url);
// datoteka -> ime na zemljevidu (izvirna imena v GPX so brez šumnikov)
export const GPX_TRAILS = [
  { file: 'zicna-1.gpx', name: 'Žična trail 1' },
  { file: 'zicna-2.gpx', name: 'Žična trail 2' },
  { file: 'zicna-3.gpx', name: 'Žična trail 3' },
  { file: 'the-ridge.gpx', name: 'The Ridge' },
  { file: 'kavsakov-vrh-ridge.gpx', name: 'Kavsakov vrh Ridge Trail' }
];
const DIFFICULTY = { blue: 'modra', red: 'rdeča', black: 'črna' };

const r1 = v => Math.round(v * 10) / 10;
const inArea = ([x, y]) => x >= AREA[0] && x <= AREA[2] && y >= AREA[1] && y <= AREA[3];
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
const tag = (xml, name) => { const m = xml.match(new RegExp(`<${name}>([^<]*)</${name}>`)); return m ? m[1].trim() : ''; };

export function gpxTrails() {
  const lines = [], labels = [], info = [];
  for (const { file, name } of GPX_TRAILS) {
    let xml;
    try { xml = readFileSync(new URL(file, DIR), 'utf8'); } catch { continue; }
    const color = (tag(xml, 'keywords').match(/\b(blue|red|black)\b/) || [])[1];
    const author = tag(xml, 'author').replace(/<[^>]*>/g, '') || tag(xml.match(/<author>[\s\S]*?<\/author>/)?.[0] || '', 'name');
    const d = DIFFICULTY[color];
    const runs = []; let run = [], all = 0;
    for (const m of xml.matchAll(/<trkpt\s+lat="([-\d.]+)"\s+lon="([-\d.]+)"/g)) {
      const D = toD96TM(Number(m[2]), Number(m[1]));
      all++;
      if (inArea(D)) { run.push([r1(D[0] - ORIGIN[0]), r1(D[1] - ORIGIN[1])]); continue; }
      if (run.length > 1) runs.push(run);
      run = [];
    }
    if (run.length > 1) runs.push(run);
    if (!runs.length) continue;
    for (const pts of runs) lines.push({ k: 'mtb', n: name, d: color, pts });
    const longest = runs.reduce((a, b) => (lengthOf(b) > lengthOf(a) ? b : a));
    labels.push({ k: 'mtb', n: d ? `${name} (${d})` : name, d: color, p: pointAt(longest, 0.5) });
    info.push({ name, d: color, author, km: runs.reduce((s, p) => s + lengthOf(p), 0) / 1000, cut: all - runs.reduce((s, p) => s + p.length, 0) });
  }
  return { lines, labels, info };
}
