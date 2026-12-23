// Prenos podatkov OpenStreetMap za območje modela (Overpass), shranjeno v .lidar-cache/osm-city.json,
// relacije planinskih in kolesarskih poti pa v osm-routes.json.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { CACHE, OSM_BBOX, OVERPASS } from './config.mjs';
import { pathToFileURL } from 'node:url';

const FILE = new URL('osm-city.json', CACHE);
const MIRRORS = [OVERPASS, 'https://overpass.private.coffee/api/interpreter', 'https://overpass-api.de/api/interpreter'];

// Poizvedba Overpass s preverjenim odgovorom: ob napaki ali prekinitvi (Overpass tudi tedaj lahko vrne
// HTTP 200 z opombo »runtime error« in nepopolnimi podatki) poskusi naslednji strežnik. V predpomnilnik
// gre le celoten odgovor.
async function overpass(query, what) {
  const errors = [];
  for (const url of MIRRORS) {
    try {
      const response = await fetch(url, { method: 'POST', body: new URLSearchParams({ data: query }) });
      const text = await response.text();
      if (!response.ok) { errors.push(`${url}: HTTP ${response.status}`); continue; }
      let json;
      try { json = JSON.parse(text); } catch { errors.push(`${url}: ni JSON (${text.slice(0, 80).replace(/\s+/g, ' ')})`); continue; }
      if (!Array.isArray(json.elements)) { errors.push(`${url}: brez elements`); continue; }
      if (/error|timed out|timeout/i.test(json.remark || '')) { errors.push(`${url}: ${json.remark.slice(0, 120)}`); continue; }
      return text;
    } catch (err) { errors.push(`${url}: ${err.message}`); }
  }
  throw new Error(`Overpass (${what}): ${errors.join('; ')}`);
}

export async function loadOsm({ refresh = false } = {}) {
  if (!existsSync(FILE) || refresh) {
    mkdirSync(CACHE, { recursive: true });
    const b = OSM_BBOX.join(',');
    const query = `[out:json][timeout:180];
(
  way["building"](${b}); relation["building"](${b});
  way["highway"](${b});
  way["waterway"](${b}); way["natural"](${b}); relation["natural"](${b});
  way["landuse"](${b}); relation["landuse"](${b});
  way["leisure"](${b}); way["amenity"](${b}); way["man_made"](${b});
  way["railway"](${b}); way["aerialway"](${b});
  node["amenity"](${b}); node["highway"~"street_lamp|bus_stop|traffic_signals"](${b});
  node["leisure"](${b}); node["tourism"](${b}); node["place"](${b}); node["natural"~"tree|peak"](${b});
  node["man_made"](${b}); node["historic"](${b});
);
out geom;`;
    writeFileSync(FILE, await overpass(query, 'območje'));
  }
  return JSON.parse(readFileSync(FILE, 'utf8'));
}

// Relacije markiranih poti (planinske, pohodne, gorskokolesarske) z geometrijo članov, obrezano na območje.
// Ločena poizvedba, ker so relacije dolge (npr. Slovenska planinska pot) in velika poizvedba rada poteče.
const ROUTES_FILE = new URL('osm-routes.json', CACHE);

export async function loadRoutes({ refresh = false } = {}) {
  if (!existsSync(ROUTES_FILE) || refresh) {
    const b = OSM_BBOX.join(',');
    const query = `[out:json][timeout:120];relation["route"~"^(hiking|foot|mtb)$"](${b});out geom(${b});`;
    const text = await overpass(query, 'poti');
    mkdirSync(CACHE, { recursive: true });
    writeFileSync(ROUTES_FILE, text);
  }
  return JSON.parse(readFileSync(ROUTES_FILE, 'utf8'));
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const osm = await loadOsm({ refresh: process.argv.includes('--refresh') });
  const routes = await loadRoutes({ refresh: process.argv.includes('--refresh') });
  console.log(`relacij poti: ${routes.elements.length}`);
  const counts = {};
  for (const e of osm.elements) {
    const t = e.tags || {};
    const k = t.building ? 'building' : t.highway ? `highway` : t.waterway ? 'waterway' : t.landuse ? 'landuse' : t.natural ? `natural=${t.natural}` : t.leisure ? 'leisure' : t.amenity ? 'amenity' : e.type;
    counts[k] = (counts[k] || 0) + 1;
  }
  console.log(osm.elements.length, counts);
}
