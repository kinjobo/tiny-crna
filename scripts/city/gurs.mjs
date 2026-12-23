// Državni podatki GURS za občino Črna na Koroškem (šifra 16), Javni geodetski podatki (JGP, CC BY 4.0):
//  - kataster nepremičnin: stavbe (obris, etaže, leto izgradnje, nadmorske višine)
//  - zbirni kataster GJI: svetila javne razsvetljave (vrsta objekta 2111)
//  - register naslovov: hišne številke s točko (za naslove stavb in kartice krajev)
// Paketa se preneseta v .lidar-cache/gurs/, izluščeni podatki pa zapišejo v .lidar-cache/gurs/*.json.
// Podatkov o lastnikih (imetniki, osebe) ne beremo.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { CACHE } from './config.mjs';
import { readZip, zipEntry } from './zip.mjs';
import { readShp, readDbf } from './shp.mjs';

export const OBCINA = 16;
const DIR = new URL('gurs/', CACHE);
const API = 'https://ipi.eprostor.gov.si/jgp-service-api/display-views/groups';
const PRODUCTS = {
  stavbe: { group: 129, product: 6, file: `KN_${String(OBCINA).padStart(3, '0')}_STAVBE.zip` },
  gji: { group: 130, product: 262, file: `KGI_${String(OBCINA).padStart(3, '0')}_GJI.zip` },
  // v URL gre displayCompositeProductId (301), ne compositeProductId (342), ki vrne prazno datoteko
  naslovi: { group: 343, product: 301, file: `RN_${String(OBCINA).padStart(3, '0')}_NASLOVI.zip` }
};

async function download({ group, product, file }, refresh) {
  const target = new URL(file, DIR);
  if (existsSync(target) && !refresh) return readFileSync(target);
  const q = `filterParam=OBCINE&filterValue=${OBCINA}`;
  const res = await fetch(`${API}/${group}/composite-products/${product}/file?${q}`);
  if (!res.ok) throw new Error(`JGP ${res.status} (${file})`);
  const { url } = await res.json();
  const data = await fetch(url);
  if (!data.ok) throw new Error(`JGP prenos ${data.status} (${file})`);
  const buf = Buffer.from(await data.arrayBuffer());
  mkdirSync(DIR, { recursive: true });
  writeFileSync(target, buf);
  console.log(`preneseno ${file}: ${(buf.length / 1e6).toFixed(1)} MB`);
  return buf;
}

const ringArea = r => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]); return a / 2; };
const num = v => (v === null || v === undefined || Number.isNaN(v) ? null : v);

function stavbe(zipBuf) {
  const outer = readZip(zipBuf);
  const layer = re => {
    const inner = readZip(zipEntry(outer, re));
    return { shp: readShp(zipEntry(inner, /\.shp$/)), dbf: readDbf(zipEntry(inner, /\.dbf$/)) };
  };
  const pts = layer(/_stavbe_\d+\.zip$/);
  // obris: nadzemni tloris (obris strehe, ujema se z lidarjem), sicer izmerjeni tloris, sicer ZK prikaz
  const rings = new Map();
  for (const [re, src] of [[/_tloris_zps_\d+\.zip$/, 'zps'], [/_tloris_\d+\.zip$/, 'tloris'], [/_nadzemni_tloris_\d+\.zip$/, 'nadzemni']]) {
    const { shp, dbf } = layer(re);
    dbf.forEach((row, i) => {
      if (!shp[i]) return;
      // največji obroč je zunanji; luknje in drobne dele izpustimo
      const ring = shp[i].rings.reduce((best, r) => (Math.abs(ringArea(r)) > Math.abs(ringArea(best)) ? r : best));
      rings.set(row.EID_STAVBA, { src, ring: ring.map(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100]) });
    });
  }
  const out = [];
  pts.dbf.forEach((r, i) => {
    const fp = rings.get(r.EID_STAVBA);
    if (!fp) return;
    const ring = fp.ring.slice();
    if (ring.length > 3 && ring[0][0] === ring.at(-1)[0] && ring[0][1] === ring.at(-1)[1]) ring.pop();
    if (ring.length < 3) return;
    out.push({
      ko: r.KO_ID, st: r.ST_STAVBE, src: fp.src, ring,
      floors: num(r.STEVILO_ET), flats: num(r.STEVILO_ST), year: num(r.LETO_IZGRA),
      h1: num(r.VISINA_H1), h2: num(r.VISINA_H2), pt: pts.shp[i]?.xy
    });
  });
  return out;
}

function svetila(zipBuf) {
  const entries = readZip(zipBuf);
  const gpkg = zipEntry(entries, /ELEKTRICNA_ENERGIJA_tocke_\d+\.gpkg$/);
  // node:sqlite bere le datoteke: začasno jo odložimo
  const tmp = join(tmpdir(), `gji-${process.pid}.gpkg`);
  writeFileSync(tmp, gpkg);
  const db = new DatabaseSync(tmp, { readOnly: true });
  try {
    const [{ table_name: table }] = db.prepare('select table_name from gpkg_contents').all();
    const typeId = 32; // id vrste objekta 2111 »Svetilo« (šifrant GJI_VRSTE_OBJEKTOV)
    const rows = db.prepare(`select GEOM, ZUNANJA_VERTIKALNA_DIMENZIJA as h, GJI_OPUSCENOST_ID as op from "${table}" where GJI_VRSTA_OBJEKTA_ID = ?`).all(typeId);
    const out = [];
    for (const r of rows) {
      if (r.op !== 1) continue; // 1 = v uporabi
      const b = Buffer.from(r.GEOM);
      const env = [0, 32, 48, 48, 64][(b[3] >> 1) & 7];
      const w = b.subarray(8 + env), le = w[0] === 1;
      const rd = o => (le ? w.readDoubleLE(o) : w.readDoubleBE(o));
      out.push({ x: Math.round(rd(5) * 100) / 100, y: Math.round(rd(13) * 100) / 100, h: r.h || 4.5 });
    }
    return out;
  } finally {
    db.close();
    rmSync(tmp, { force: true });
  }
}

// register naslovov (CSV): ena točka na hišno številko; vrstice posameznih stanovanj združimo.
// Kjer ulice ni (zaselki), je naslov naselje + številka, npr. »Žerjav 24«.
function naslovi(zipBuf) {
  const lines = zipEntry(readZip(zipBuf), /\.csv$/i).toString('utf8').split(/\r?\n/).filter(Boolean);
  const head = lines.shift().split(',');
  const col = n => head.indexOf(n);
  const [ul, nas, hs, dod, e, n, eid] = ['ULICA_NAZIV', 'NASELJE_NAZIV', 'HS_STEVILKA', 'HS_DODATEK', 'E', 'N', 'EID_HISNA_STEVILKA'].map(col);
  const out = new Map();
  for (const line of lines) {
    const r = line.split(',');
    if (out.has(r[eid])) continue;
    out.set(r[eid], { a: `${r[ul] || r[nas]} ${r[hs]}${(r[dod] || '').toLowerCase()}`, x: Number(r[e]), y: Number(r[n]) });
  }
  return [...out.values()];
}

export function loadGurs() {
  const file = name => new URL(name, DIR);
  if (!existsSync(file('stavbe.json')) || !existsSync(file('svetila.json'))) throw new Error('Ni podatkov GURS: zaženi npm run city:gurs');
  if (!existsSync(file('naslovi.json'))) throw new Error('Ni registra naslovov GURS: zaženi npm run city:gurs');
  const naslovi = JSON.parse(readFileSync(file('naslovi.json'), 'utf8'));
  return { stavbe: JSON.parse(readFileSync(file('stavbe.json'), 'utf8')), svetila: JSON.parse(readFileSync(file('svetila.json'), 'utf8')), naslovi };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const refresh = process.argv.includes('--refresh');
  const s = stavbe(await download(PRODUCTS.stavbe, refresh));
  const l = svetila(await download(PRODUCTS.gji, refresh));
  writeFileSync(new URL('stavbe.json', DIR), JSON.stringify(s));
  const a = naslovi(await download(PRODUCTS.naslovi, refresh));
  writeFileSync(new URL('svetila.json', DIR), JSON.stringify(l));
  writeFileSync(new URL('naslovi.json', DIR), JSON.stringify(a));
  console.log(`stavb: ${s.length}, svetil: ${l.length}, naslovov: ${a.length}`);
}
