// Prometne obremenitve državnih cest (DRSI, »Prometne obremenitve od leta 1997 dalje«, OPSI, CC BY 4.0).
// Prenese najnovejšo letno tabelo PLDP (povprečni letni dnevni promet) in jo shrani v .lidar-cache/pldp.csv;
// odseke na cestah v modelu poveže s potmi po OSM (ceste z ref 425 in 926).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { AREA, CACHE, ORIGIN } from './config.mjs';

const DATASET = 'https://podatki.gov.si/api/3/action/package_show?id=pldp-karte-prometnih-obremenitev';
const CSV = new URL('pldp.csv', CACHE), META = new URL('pldp.json', CACHE);

// Odseki DRSI v modelu. Vsak gre od krožišča v središču Črne (junction) do roba modela (end, približno, D96/TM).
// town: dolžina naselja ob krožišču (m), kjer se začne ali konča večina voženj (Črna je cilj, ne tranzit);
// v: hitrost v naselju in zunaj njega (m/s); local: delež voženj, ki se začnejo ali končajo v naselju.
const JUNCTION = [488480, 147870];
// far: kraj na drugem koncu odseka; commute: izrazita dnevna migracija (zjutraj iz Črne, popoldne nazaj).
export const LINKS = [
  { id: 'r425n', ref: '425', section: '1265', name: 'MEŽICA - ČRNA', label: 'R2-425 Mežica–Črna', far: 'Mežica', end: [489832, 151313], town: 800, v: [13.9, 16.7], local: 0.8, commute: true },
  { id: 'r425s', ref: '425', section: '1265', name: 'ČRNA - ŠENTVID', label: 'R2-425 Črna–Šentvid', far: 'Šentvid', end: [490647, 146262], town: 700, v: [13.9, 13.9], local: 0.6 },
  { id: 'rt926', ref: '926', section: '6506', name: 'KOPRIVNA - ČRNA', label: 'RT-926 Koprivna–Črna', far: 'Koprivna', end: [485913, 147783], town: 500, v: [13.9, 11.1], local: 0.6 }
];
// stolpci tabele PLDP (vrstni red v CSV) -> razredi vozil v modelu
const CLASSES = [['moto', 'Motorji'], ['car', 'Osebna vozila'], ['bus', 'Avtobusi'], ['van', 'Lah. tov.'], ['medium', 'Sr. tov.'], ['heavy', 'Tež. tov.'], ['trailer', 'Tov. s prik.'], ['semi', 'Vlačilci']];

const num = s => Number(String(s ?? '').trim().replace(/\./g, '').replace(',', '.'));

// najnovejša tabela PLDP (CSV) iz kataloga OPSI; brez povezave uporabi predpomnilnik
export async function loadCounts({ refresh = false } = {}) {
  if (!existsSync(CSV) || !existsSync(META) || refresh) {
    try {
      const pkg = await (await fetch(DATASET)).json();
      const res = (pkg.result?.resources || [])
        .map(r => ({ r, year: Number((/PLDP_?(\d{4})_NOO/i.exec(r.name || '') || [])[1]) }))
        .filter(x => x.year && /csv/i.test(x.r.format || ''))
        .sort((a, b) => b.year - a.year)[0];
      if (!res) throw new Error('v katalogu ni tabele PLDP (CSV)');
      const response = await fetch(res.r.url);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const text = (await response.text()).replace(/^\uFEFF/, '');
      if (!/Vsa vozila \(PLDP\)/.test(text.split('\n')[0])) throw new Error('nepričakovana glava tabele PLDP');
      mkdirSync(CACHE, { recursive: true });
      writeFileSync(CSV, text);
      writeFileSync(META, JSON.stringify({ year: res.year, url: res.r.url, fetched: new Date().toISOString() }));
    } catch (err) {
      if (!existsSync(CSV)) { console.warn(`PLDP: ${err.message}; promet bo brez podatkov štetja`); return null; }
      console.warn(`PLDP: ${err.message}; uporabljam predpomnilnik`);
    }
  }
  const meta = JSON.parse(readFileSync(META, 'utf8'));
  const [head, ...lines] = readFileSync(CSV, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean);
  const cols = head.split(';').map(s => s.trim());
  const col = prefix => cols.findIndex(c => c.replace(/\s+/g, ' ').startsWith(prefix));
  const idx = { road: col('Štev. ceste'), section: col('Štev. odseka'), name: col('Prometni odsek'), counter: col('Ime števnega mesta'), total: col('Vsa vozila') };
  const classIdx = CLASSES.map(([k, prefix]) => [k, col(prefix)]);
  if (Object.values(idx).some(i => i < 0) || classIdx.some(([, i]) => i < 0)) throw new Error('PLDP: manjkajo stolpci');
  const rows = lines.map(l => l.split(';')).map(c => ({
    road: c[idx.road]?.trim(), section: c[idx.section]?.trim(), name: c[idx.name]?.replace(/\s+/g, ' ').trim(),
    counter: c[idx.counter]?.trim(), total: num(c[idx.total]),
    mix: Object.fromEntries(classIdx.map(([k, i]) => [k, num(c[i]) || 0]))
  }));
  return { ...meta, rows };
}

// --- poti po OSM ------------------------------------------------------------------------------------
const key = p => `${p[0]},${p[1]}`;
function graphOf(roads, ref) {
  const nodes = new Map();
  const node = p => { const k = key(p); if (!nodes.has(k)) nodes.set(k, { p, edges: [] }); return nodes.get(k); };
  for (const r of roads) {
    if (r.r !== ref) continue;
    for (let i = 1; i < r.pts.length; i++) {
      const a = node(r.pts[i - 1]), b = node(r.pts[i]), len = Math.hypot(a.p[0] - b.p[0], a.p[1] - b.p[1]);
      a.edges.push({ to: b, len }); b.edges.push({ to: a, len }); // obe smeri (krožišče je na koncu poti)
    }
  }
  return nodes;
}
const nearest = (nodes, [x, y]) => {
  let best = null, d = Infinity;
  for (const n of nodes.values()) { const dd = Math.hypot(n.p[0] - x, n.p[1] - y); if (dd < d) { d = dd; best = n; } }
  return { node: best, d };
};
function shortest(nodes, from, to) {
  const dist = new Map([[from, 0]]), prev = new Map(), done = new Set(), queue = [from];
  while (queue.length) {
    let bi = 0;
    for (let i = 1; i < queue.length; i++) if (dist.get(queue[i]) < dist.get(queue[bi])) bi = i;
    const n = queue.splice(bi, 1)[0];
    if (done.has(n)) continue;
    done.add(n);
    if (n === to) break;
    for (const { to: m, len } of n.edges) {
      const nd = dist.get(n) + len;
      if (nd < (dist.get(m) ?? Infinity)) { dist.set(m, nd); prev.set(m, n); queue.push(m); }
    }
  }
  if (!done.has(to)) return null;
  const path = [];
  for (let n = to; n; n = prev.get(n)) path.unshift(n.p);
  return path;
}
// pot od krožišča navzven odreže na robu modela (15 m znotraj), da vozila ne vozijo zunaj terena
function clipToArea(pts) {
  const lo = [AREA[0] - ORIGIN[0] + 15, AREA[1] - ORIGIN[1] + 15], hi = [AREA[2] - ORIGIN[0] - 15, AREA[3] - ORIGIN[1] - 15];
  const inside = ([x, y]) => x >= lo[0] && x <= hi[0] && y >= lo[1] && y <= hi[1];
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    if (inside(pts[i])) { out.push(pts[i]); continue; }
    // presečišče zadnjega odseka z robom: bisekcija
    let a = pts[i - 1], b = pts[i];
    for (let k = 0; k < 30; k++) { const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; if (inside(m)) a = m; else b = m; }
    out.push([Math.round(a[0] * 10) / 10, Math.round(a[1] * 10) / 10]);
    break;
  }
  return out;
}
const pathLength = pts => pts.reduce((s, p, i) => i ? s + Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0, 0);

// odseki DRSI s potjo po OSM; pts gredo od krožišča (pts[0]) do roba modela
export function trafficLinks(counts, roads) {
  if (!counts) return null;
  const local = ([x, y]) => [x - ORIGIN[0], y - ORIGIN[1]];
  const links = [];
  for (const L of LINKS) {
    const row = counts.rows.find(r => r.road === L.ref && r.section === L.section && r.name === L.name);
    if (!row || !(row.total > 0)) { console.warn(`PLDP: ni odseka ${L.ref}/${L.section} ${L.name}`); continue; }
    const g = graphOf(roads, L.ref);
    // konec je lahko zunaj modela (tam OSM ni naložen): vzame se najbližje vozlišče ceste
    const a = nearest(g, local(JUNCTION)), b = nearest(g, local(L.end));
    if (!a.node || !b.node || a.d > 80 || Math.hypot(a.node.p[0] - b.node.p[0], a.node.p[1] - b.node.p[1]) < 300) {
      console.warn(`PLDP: cesta ${L.ref} ni v OSM ob ${L.label}`); continue;
    }
    const path = shortest(g, a.node, b.node);
    if (!path || path.length < 2) { console.warn(`PLDP: ni poti za ${L.label}`); continue; }
    const pts = clipToArea(path);
    const length = pathLength(pts);
    links.push({
      id: L.id, label: L.label, far: L.far, counter: row.counter, pldp: row.total, mix: row.mix,
      town: Math.round(Math.min(L.town, length * 0.6)), v: L.v, local: L.local, commute: L.commute ? 1 : undefined, length: Math.round(length), pts
    });
  }
  return { year: counts.year, source: `DRSI, Prometne obremenitve ${counts.year} (OPSI, CC BY 4.0)`, url: counts.url, links };
}
