import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import './style.css';
import {
  GEOHUB_BOUNDS,
  GEOHUB_RASTERS,
  DMR_ATTRIBUTION,
  createD96RasterLoader,
  loadDmrTile
} from './geohub.js';

const CRNA = [14.8505, 46.4706];
const HOME_VIEW = { center: CRNA, zoom: 15.2, pitch: 52, bearing: -18 };

maplibregl.addProtocol('dof2023', createD96RasterLoader(GEOHUB_RASTERS.dof2023.base));
maplibregl.addProtocol('lidar2325', createD96RasterLoader(GEOHUB_RASTERS.lidar2325.base));
maplibregl.addProtocol('dmr1', loadDmrTile);

const map = new maplibregl.Map({
  container: 'map',
  style: 'https://tiles.openfreemap.org/styles/positron',
  ...HOME_VIEW,
  antialias: true,
  attributionControl: false
});

map.addControl(new maplibregl.AttributionControl({
  compact: true,
  customAttribution: 'Vreme: <a href="https://open-meteo.com/">Open-Meteo</a>'
}), 'bottom-left');

let mapReady = false;
let symbolLayerIds = [];

map.on('load', () => {
  // 3D teren iz državnega lidarskega modela reliefa DMR1 (1 m), zunaj Slovenije javne Terrarium ploščice.
  map.addSource('terrain-dmr1', {
    type: 'raster-dem',
    tiles: ['dmr1://{z}/{x}/{y}'],
    tileSize: 256,
    encoding: 'terrarium',
    maxzoom: 16,
    attribution: DMR_ATTRIBUTION
  });

  map.addSource('satellite-esri', {
    type: 'raster',
    tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
    tileSize: 256,
    attribution: 'Satelitski posnetek: Esri, Maxar, Earthstar Geographics'
  });
  const firstSymbolLayer = map.getStyle().layers.find(layer => layer.type === 'symbol');
  map.addLayer({
    id: 'satellite-imagery',
    type: 'raster',
    source: 'satellite-esri',
    paint: { 'raster-opacity': 1, 'raster-fade-duration': 300 },
    layout: { visibility: 'none' }
  }, firstSymbolLayer?.id);

  // Ostrejši letalski posnetki po poplavah 2023 (kjer obstajajo) čez Esri podlago.
  map.addSource('dof-poplave-2023', {
    type: 'raster',
    tiles: ['dof2023://{z}/{x}/{y}'],
    tileSize: 256,
    minzoom: 12,
    maxzoom: 19,
    bounds: GEOHUB_BOUNDS,
    attribution: GEOHUB_RASTERS.dof2023.attribution
  });
  map.addLayer({
    id: 'flood-imagery',
    type: 'raster',
    source: 'dof-poplave-2023',
    minzoom: 12,
    paint: { 'raster-fade-duration': 200 },
    layout: { visibility: 'none' }
  }, firstSymbolLayer?.id);

  // Prikaz reliefa iz zadnjega lidarskega snemanja 2023–2025.
  map.addSource('lidar-2023-25', {
    type: 'raster',
    tiles: ['lidar2325://{z}/{x}/{y}'],
    tileSize: 256,
    minzoom: 12,
    maxzoom: 19,
    bounds: GEOHUB_BOUNDS,
    attribution: GEOHUB_RASTERS.lidar2325.attribution
  });
  map.addLayer({
    id: 'lidar-relief',
    type: 'raster',
    source: 'lidar-2023-25',
    minzoom: 12,
    paint: { 'raster-opacity': 0.9, 'raster-fade-duration': 200 },
    layout: { visibility: 'none' }
  }, firstSymbolLayer?.id);

  // 3D stavbe: OSM obrisi, višine in oblika streh iz lidarskih točk (scripts/lidar-buildings.mjs).
  // Zunaj obdelanega območja ostanejo ploski obrisi iz osnovnega sloja 'building'.
  map.setLayerZoomRange('building', 0, 24);
  map.addSource('buildings-lidar', {
    type: 'geojson',
    data: `${import.meta.env.BASE_URL}data/buildings-lidar.geojson`,
    attribution: 'Oblika stavb: lidar <a href="https://gis.arso.gov.si/evode/profile.aspx?id=atlas_voda_Lidar@Arso">ARSO/GURS 2014–15</a>, obrisi © OpenStreetMap'
  });
  map.addLayer({
    id: 'building-3d',
    type: 'fill-extrusion',
    source: 'buildings-lidar',
    minzoom: 13,
    paint: {
      'fill-extrusion-color': ['case', ['==', ['get','k'], 'r'], '#a86a55', ['has','src'], '#cbbfae', '#ddd2c2'],
      'fill-extrusion-height': ['get','h'],
      'fill-extrusion-base': ['coalesce', ['get','b'], 0],
      'fill-extrusion-opacity': 0.92,
      'fill-extrusion-vertical-gradient': true
    }
  });

  map.addSource('traffic', {
    type: 'geojson',
    data: {
      type: 'FeatureCollection',
      features: [
        { type:'Feature', properties:{name:'centerwest'}, geometry:{type:'LineString',coordinates:[[14.8428,46.4698],[14.8462,46.4699],[14.8505,46.4706],[14.8542,46.4711],[14.8582,46.4709]]}},
        { type:'Feature', properties:{name:'north'}, geometry:{type:'LineString',coordinates:[[14.8469,46.4751],[14.8481,46.4729],[14.8505,46.4706],[14.8521,46.4682],[14.8533,46.4661]]}},
        { type:'Feature', properties:{name:'east'}, geometry:{type:'LineString',coordinates:[[14.8510,46.4707],[14.8551,46.4730],[14.8580,46.4754],[14.8612,46.4772]]}}
      ]
    }
  });
  map.addLayer({ id:'traffic-glow', type:'line', source:'traffic', paint:{'line-color':'#ef9b67','line-width':7,'line-opacity':.16,'line-blur':3 }});
  map.addLayer({ id:'traffic-line', type:'line', source:'traffic', layout:{'line-cap':'round','line-join':'round'}, paint:{'line-color':'#cc7953','line-width':2,'line-opacity':.75 }});

  // Koordinate cerkve in šole iz OpenStreetMap (OpenFreeMap poi sloj).
  const poi = [
    ['Občina', 14.84855, 46.47014, 'O'],
    ['Župnijska cerkev sv. Ožbolta', 14.84970, 46.47015, 'C'],
    ['Osnovna šola Črna na Koroškem', 14.85560, 46.46831, 'Š']
  ];
  poi.forEach(([name,lng,lat,label]) => {
    const el = document.createElement('div');
    el.className = 'marker';
    const span = document.createElement('span');
    span.textContent = label;
    el.append(span);
    el.title = name;
    const popupContent = document.createElement('strong');
    popupContent.textContent = name;
    new maplibregl.Marker({element:el}).setLngLat([lng,lat]).setPopup(new maplibregl.Popup({offset:18}).setDOMContent(popupContent)).addTo(map);
  });

  symbolLayerIds = map.getStyle().layers.filter(layer => layer.type === 'symbol').map(layer => layer.id);
  mapReady = true;
  applyAllLayers();
});

const dateFormatter = new Intl.DateTimeFormat('sl-SI', { weekday:'long', day:'numeric', month:'long' });
document.querySelector('#date').textContent = dateFormatter.format(new Date());

document.querySelector('#zoom-in').addEventListener('click', () => map.zoomIn({duration:500}));
document.querySelector('#zoom-out').addEventListener('click', () => map.zoomOut({duration:500}));
document.querySelector('#compass').addEventListener('click', () => map.easeTo({bearing:0,duration:700}));

let locationMarker;
document.querySelector('#locate').addEventListener('click', () => {
  if (!navigator.geolocation) return;
  navigator.geolocation.getCurrentPosition(pos => {
    const lngLat = [pos.coords.longitude,pos.coords.latitude];
    locationMarker ??= new maplibregl.Marker({color:'#557469'}).setLngLat(lngLat).addTo(map);
    locationMarker.setLngLat(lngLat);
    map.flyTo({center:lngLat,zoom:16,pitch:52,duration:1400});
  }, () => alert('Lokacije ni mogoče pridobiti.'));
});

// --- Sloji ---------------------------------------------------------------------------------

const layersButton = document.querySelector('#layers-button');
const layersPanel = document.querySelector('#layers-panel');
const layersBadge = layersButton.querySelector('span');
const layerInputs = [...layersPanel.querySelectorAll('input[type="checkbox"]')];
layersButton.addEventListener('click', () => {
  layersPanel.hidden = !layersPanel.hidden;
  layersButton.setAttribute('aria-expanded', String(!layersPanel.hidden));
});

const checked = id => document.querySelector(`#${id}`).checked;
const setVisible = (ids, visible) => ids.forEach(id => {
  if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', visible ? 'visible' : 'none');
});

const layerAppliers = {
  'traffic-toggle': on => setVisible(['traffic-glow','traffic-line'], on),
  'buildings-toggle': on => {
    document.querySelectorAll('.marker').forEach(marker => { marker.style.display = on ? 'grid' : 'none'; });
    setVisible(['building-3d'], on);
  },
  'terrain-toggle': on => map.setTerrain(on ? { source:'terrain-dmr1', exaggeration:1 } : null),
  'lidar-relief-toggle': on => setVisible(['lidar-relief'], on),
  'satellite-toggle': on => setVisible(['satellite-imagery','flood-imagery'], on),
  'labels-toggle': on => setVisible(symbolLayerIds, on)
};

function updateLayersBadge() {
  layersBadge.textContent = String(layerInputs.filter(input => input.checked).length);
}

function applyLayer(id) {
  updateLayersBadge();
  if (mapReady) layerAppliers[id](checked(id));
}

function applyAllLayers() {
  Object.keys(layerAppliers).forEach(applyLayer);
}

layerInputs.forEach(input => input.addEventListener('change', () => applyLayer(input.id)));
updateLayersBadge();

// --- Vreme ---------------------------------------------------------------------------------

const WEATHER_CODES = {
  0: ['Jasno', '☀'],
  1: ['Pretežno jasno', '🌤'],
  2: ['Delno oblačno', '⛅'],
  3: ['Oblačno', '☁'],
  45: ['Megla', '≋'],
  48: ['Megla z ivjem', '≋'],
  51: ['Rahlo rosenje', '🌦'],
  53: ['Rosenje', '🌦'],
  55: ['Močno rosenje', '🌦'],
  56: ['Rosenje, ki zmrzuje', '🧊'],
  57: ['Močno rosenje, ki zmrzuje', '🧊'],
  61: ['Rahel dež', '☂'],
  63: ['Dežuje', '☂'],
  65: ['Močan dež', '☂'],
  66: ['Žled', '🧊'],
  67: ['Močan žled', '🧊'],
  71: ['Rahlo sneži', '❄'],
  73: ['Sneži', '❄'],
  75: ['Močno sneži', '❄'],
  77: ['Snežna zrna', '❄'],
  80: ['Rahle plohe', '🌦'],
  81: ['Plohe', '🌧'],
  82: ['Močne plohe', '🌧'],
  85: ['Snežne plohe', '🌨'],
  86: ['Močne snežne plohe', '🌨'],
  95: ['Nevihta', '⚡'],
  96: ['Nevihta s točo', '⚡'],
  99: ['Močna nevihta s točo', '⚡']
};

async function loadWeather() {
  try {
    const params = new URLSearchParams({ latitude:'46.4706', longitude:'14.8505', current:'temperature_2m,weather_code,wind_speed_10m', hourly:'temperature_2m', forecast_days:'2', timezone:'Europe/Ljubljana' });
    const response = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`);
    if (!response.ok) throw new Error(`Open-Meteo ${response.status}`);
    const data = await response.json();
    document.querySelector('#temperature').textContent = `${Math.round(data.current.temperature_2m)}°`;
    document.querySelector('#wind').textContent = `Veter ${Math.round(data.current.wind_speed_10m)} km/h`;
    const [condition, icon] = WEATHER_CODES[data.current.weather_code] || ['Vremenski podatki', '◌'];
    document.querySelector('#condition').textContent = condition;
    document.querySelector('#weather-icon').textContent = icon;

    // Časi so v krajevnem času Ljubljane ("YYYY-MM-DDTHH:MM"), zato primerjamo nize, ne Date v brskalnikovem pasu.
    const currentHour = data.current.time.slice(0, 13);
    const start = Math.max(0, data.hourly.time.findIndex(time => time.slice(0, 13) === currentHour));
    const forecast = document.querySelector('#forecast');
    forecast.replaceChildren(...[0, 6, 12, 18].map(offset => {
      const index = start + offset;
      const cell = document.createElement('div');
      const label = document.createElement('span');
      label.textContent = offset === 0 ? 'zdaj' : `${Number(data.hourly.time[index].slice(11, 13))}h`;
      const value = document.createElement('b');
      value.textContent = `${Math.round(data.hourly.temperature_2m[index])}°`;
      cell.append(label, value);
      return cell;
    }));
  } catch {
    document.querySelector('#condition').textContent = 'Vremena ni mogoče naložiti';
  }
}
loadWeather();

// --- Iskanje (Nominatim: samo ob potrditvi, največ 1 zahteva na sekundo) -------------------

const searchForm = document.querySelector('#search-form');
const searchInput = document.querySelector('#search-input');
const searchResults = document.querySelector('#search-results');
const NOMINATIM_MIN_INTERVAL = 1100;
let lastSearchAt = 0;
let searchController;
let searchSeq = 0;

function showSearchMessage(text) {
  const message = document.createElement('p');
  message.className = 'search-message';
  message.textContent = text;
  searchResults.replaceChildren(message);
  searchResults.hidden = false;
}

async function runSearch(query) {
  const seq = ++searchSeq;
  searchController?.abort();
  searchController = new AbortController();
  const wait = lastSearchAt + NOMINATIM_MIN_INTERVAL - Date.now();
  if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
  if (seq !== searchSeq) return;
  lastSearchAt = Date.now();
  try {
    const params = new URLSearchParams({ q:`${query}, Črna na Koroškem, Slovenija`, format:'json', limit:'6' });
    const response = await fetch(`https://nominatim.openstreetmap.org/search?${params}`, { headers:{'Accept-Language':'sl'}, signal:searchController.signal });
    if (!response.ok) throw new Error(`Nominatim ${response.status}`);
    const results = await response.json();
    if (seq !== searchSeq) return;
    if (results.length === 0) { showSearchMessage('Ni zadetkov.'); return; }
    searchResults.replaceChildren(...results.map(item => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = item.display_name;
      button.addEventListener('click', () => {
        searchSeq++;
        searchController?.abort();
        map.flyTo({center:[Number(item.lon),Number(item.lat)],zoom:17,pitch:55,duration:1400});
        searchInput.value = item.display_name.split(',')[0];
        searchResults.hidden = true;
      });
      return button;
    }));
    searchResults.hidden = false;
  } catch (error) {
    if (error.name === 'AbortError' || seq !== searchSeq) return;
    showSearchMessage('Iskanje trenutno ni na voljo.');
  }
}

searchForm.addEventListener('submit', event => {
  event.preventDefault();
  const query = searchInput.value.trim();
  if (query.length < 2) return;
  runSearch(query);
});
searchInput.addEventListener('input', () => {
  if (searchInput.value.trim() === '') {
    searchSeq++;
    searchController?.abort();
    searchResults.hidden = true;
  }
});

