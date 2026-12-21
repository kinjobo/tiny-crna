// Avtobusi iz nacionalnega voznega reda (GTFS, DUJPP/IJPP, CC BY-SA 4.0) -> public/city/buses.json
// Uporaba: node scripts/city/buses.mjs [--download]
// Vir: https://www.nap.si (nabor »Vozni red v formatu GTFS«), datoteka https://dujpp.si/gtfs/dujpp-ijpp.zip
import { createReadStream, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { AREA, CACHE, ORIGIN, OUT } from './config.mjs';
import { toD96TM } from '../../src/map/geohub.js';

const GTFS_URL = 'https://dujpp.si/gtfs/dujpp-ijpp.zip';
const DIR = new URL('gtfs/', CACHE);
const FEED = new URL('feed/', DIR);
const MARGIN = 300; // m okoli območja: oblika poti malo čez rob, da avtobus pripelje od zunaj

if (process.argv.includes('--download') || !existsSync(new URL('stops.txt', FEED))) {
  mkdirSync(FEED, { recursive: true });
  const zip = fileURLToPath(new URL('dujpp-ijpp.zip', DIR));
  console.log('prenašam', GTFS_URL);
  const res = await fetch(GTFS_URL);
  if (!res.ok) throw new Error(`GTFS: HTTP ${res.status}`);
  writeFileSync(zip, Buffer.from(await res.arrayBuffer()));
  const dest = fileURLToPath(FEED);
  try { execFileSync('unzip', ['-o', '-q', zip, '-d', dest]); }
  catch { execFileSync('powershell', ['-NoProfile', '-Command', `Expand-Archive -Force -LiteralPath '${zip}' -DestinationPath '${dest}'`]); }
}

// --- CSV ------------------------------------------------------------------------------------------
function parseLine(line) {
  const out = [];
  let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true;
    else if (c === ',') { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out;
}
function readCsv(name) {
  const [head, ...rows] = readFileSync(new URL(name, FEED), 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean);
  const cols = parseLine(head);
  return rows.map(r => { const v = parseLine(r); return Object.fromEntries(cols.map((c, i) => [c, v[i]])); });
}
async function streamCsv(name, onRow) {
  const rl = createInterface({ input: createReadStream(new URL(name, FEED)), crlfDelay: Infinity });
  let cols = null;
  for await (const line of rl) {
    if (!line) continue;
    if (!cols) { cols = parseLine(line.replace(/^\uFEFF/, '')); continue; }
    const v = parseLine(line);
    onRow(Object.fromEntries(cols.map((c, i) => [c, v[i]])));
  }
}

const local = (lat, lon) => { const [x, y] = toD96TM(+lon, +lat); return [x - ORIGIN[0], y - ORIGIN[1]]; };
const inArea = ([x, y], m = 0) => x + ORIGIN[0] >= AREA[0] - m && x + ORIGIN[0] <= AREA[2] + m && y + ORIGIN[1] >= AREA[1] - m && y + ORIGIN[1] <= AREA[3] + m;
const secs = t => { const [h, m, s] = t.split(':').map(Number); return h * 3600 + m * 60 + (s || 0); };
const r1 = v => Math.round(v * 10) / 10;

// --- postajališča in vožnje skozi območje ---------------------------------------------------------
const allStops = new Map(readCsv('stops.txt').map(s => [s.stop_id, { id: s.stop_id, n: s.stop_name, p: local(s.stop_lat, s.stop_lon) }]));
const areaStops = new Set([...allStops.values()].filter(s => inArea(s.p)).map(s => s.id));

const stopTimes = new Map(); // trip_id -> [{ seq, stop, arr, dep }]
const touched = new Set();
await streamCsv('stop_times.txt', r => {
  if (!stopTimes.has(r.trip_id)) stopTimes.set(r.trip_id, []);
  stopTimes.get(r.trip_id).push({ seq: +r.stop_sequence, stop: r.stop_id, arr: secs(r.arrival_time), dep: secs(r.departure_time) });
  if (areaStops.has(r.stop_id)) touched.add(r.trip_id);
});
const trips = readCsv('trips.txt').filter(t => touched.has(t.trip_id));
const routes = new Map(readCsv('routes.txt').map(r => [r.route_id, r]));
const shapeIds = new Set(trips.map(t => t.shape_id));

const shapes = new Map();
await streamCsv('shapes.txt', r => {
  if (!shapeIds.has(r.shape_id)) return;
  if (!shapes.has(r.shape_id)) shapes.set(r.shape_id, []);
  shapes.get(r.shape_id).push([+r.shape_pt_sequence, local(r.shape_pt_lat, r.shape_pt_lon)]);
});

// oblika -> polilinija z razdaljami; projekcija točke na polilinijo (od dane razdalje naprej)
function polyline(pts) {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { pts, cum };
}
function project(poly, p, fromDist = 0) {
  let best = Infinity, dist = 0;
  for (let i = 1; i < poly.pts.length; i++) {
    if (poly.cum[i] < fromDist) continue;
    const [x1, y1] = poly.pts[i - 1], [x2, y2] = poly.pts[i];
    const l = poly.cum[i] - poly.cum[i - 1] || 1;
    const t = Math.max(0, Math.min(1, ((p[0] - x1) * (x2 - x1) + (p[1] - y1) * (y2 - y1)) / (l * l)));
    const d = Math.hypot(p[0] - x1 - (x2 - x1) * t, p[1] - y1 - (y2 - y1) * t);
    if (d < best - 1e-6) { best = d; dist = Math.max(fromDist, poly.cum[i - 1] + t * l); }
  }
  return { dist, off: best };
}

const outShapes = {}, outTrips = [];
const usedServices = new Set(), usedStops = new Set();
for (const t of trips) {
  const raw = shapes.get(t.shape_id);
  if (!raw) continue;
  raw.sort((a, b) => a[0] - b[0]);
  const full = polyline(raw.map(r => r[1]));
  // izsek oblike znotraj območja (+ rob)
  let i0 = full.pts.findIndex(p => inArea(p, MARGIN)), i1 = full.pts.length - 1;
  if (i0 < 0) continue;
  while (i1 > i0 && !inArea(full.pts[i1], MARGIN)) i1--;
  const clipStart = full.cum[i0];
  if (!outShapes[t.shape_id]) {
    // poenostavljeno: točke na ~3 m
    const pts = [];
    for (let i = i0; i <= i1; i++) {
      const p = full.pts[i];
      if (!pts.length || i === i1 || Math.hypot(p[0] - pts.at(-1)[0], p[1] - pts.at(-1)[1]) > 3) pts.push(p);
    }
    outShapes[t.shape_id] = pts.map(([x, y]) => [r1(x), r1(y)]);
  }
  // časovne točke: postajališča (projicirana zaporedoma na obliko), razdalja relativno na izsek
  const st = stopTimes.get(t.trip_id).sort((a, b) => a.seq - b.seq);
  const times = [];
  let from = 0;
  for (const s of st) {
    const stop = allStops.get(s.stop);
    if (!stop) continue;
    const { dist } = project(full, stop.p, from);
    from = dist;
    times.push([r1(dist - clipStart), s.arr, s.dep, s.stop]);
  }
  // ohranimo le del okoli območja: zadnje postajališče pred, vsa v območju, prvo po
  const inside = times.map(tm => areaStops.has(tm[3]));
  const first = inside.indexOf(true), last = inside.lastIndexOf(true);
  if (first < 0) continue;
  const keep = times.slice(Math.max(0, first - 1), Math.min(times.length, last + 2));
  keep.forEach(tm => { if (areaStops.has(tm[3])) usedStops.add(tm[3]); });
  const route = routes.get(t.route_id);
  const firstStop = allStops.get(st[0].stop)?.n, lastStop = allStops.get(st.at(-1).stop)?.n;
  usedServices.add(t.service_id);
  outTrips.push({
    r: route?.route_short_name, n: route?.route_long_name, to: lastStop, from: firstStop,
    c: route?.route_color ? `#${route.route_color}` : undefined,
    s: t.service_id, sh: t.shape_id,
    // [razdalja po izseku (m), prihod (s od polnoči), odhod (s), ime postajališča v območju ali null]
    t: keep.map(([d, a, dep, id]) => [d, a, dep, areaStops.has(id) ? allStops.get(id).n : null])
  });
}

// --- koledar ---------------------------------------------------------------------------------------
const services = {};
for (const c of readCsv('calendar.txt')) {
  if (!usedServices.has(c.service_id)) continue;
  services[c.service_id] = { d: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].map(k => c[k]).join(''), from: c.start_date, to: c.end_date, add: [], rem: [] };
}
for (const e of readCsv('calendar_dates.txt')) {
  if (!usedServices.has(e.service_id)) continue;
  services[e.service_id] ??= { d: '0000000', from: e.date, to: e.date, add: [], rem: [] };
  (e.exception_type === '1' ? services[e.service_id].add : services[e.service_id].rem).push(e.date);
}

const feedInfo = readCsv('feed_info.txt')[0] || {};
const out = {
  source: 'Nacionalni vozni red IJPP (DUJPP), NAP Slovenija, CC BY-SA 4.0',
  version: feedInfo.feed_version, valid: [feedInfo.feed_start_date, feedInfo.feed_end_date],
  stops: [...usedStops].map(id => { const s = allStops.get(id); return { id, n: s.n, p: s.p.map(r1) }; }),
  shapes: outShapes, services, trips: outTrips.sort((a, b) => a.t[0][2] - b.t[0][2])
};
mkdirSync(OUT, { recursive: true });
writeFileSync(new URL('buses.json', OUT), JSON.stringify(out));
console.log(`avtobusi: ${outTrips.length} voženj, ${Object.keys(outShapes).length} oblik, ${out.stops.length} postajališč, ${Object.keys(services).length} koledarjev; ${(JSON.stringify(out).length / 1024).toFixed(0)} KB`);
