// Prenos podatkov OpenStreetMap za območje modela (Overpass), shranjeno v .lidar-cache/osm-city.json.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { CACHE, OSM_BBOX, OVERPASS } from './config.mjs';
import { pathToFileURL } from 'node:url';

const FILE = new URL('osm-city.json', CACHE);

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
    const response = await fetch(OVERPASS, { method: 'POST', body: new URLSearchParams({ data: query }) });
    if (!response.ok) throw new Error(`Overpass ${response.status}`);
    const text = await response.text();
    if (!text.trimStart().startsWith('{')) throw new Error(`Overpass ni vrnil JSON: ${text.slice(0, 200)}`);
    writeFileSync(FILE, text);
  }
  return JSON.parse(readFileSync(FILE, 'utf8'));
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const osm = await loadOsm({ refresh: process.argv.includes('--refresh') });
  const counts = {};
  for (const e of osm.elements) {
    const t = e.tags || {};
    const k = t.building ? 'building' : t.highway ? `highway` : t.waterway ? 'waterway' : t.landuse ? 'landuse' : t.natural ? `natural=${t.natural}` : t.leisure ? 'leisure' : t.amenity ? 'amenity' : e.type;
    counts[k] = (counts[k] || 0) + 1;
  }
  console.log(osm.elements.length, counts);
}
