import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import './style.css';

const CRNA = [14.8505, 46.4706];

const map = new maplibregl.Map({
  container: 'map',
  style: 'https://tiles.openfreemap.org/styles/positron',
  center: CRNA,
  zoom: 15.2,
  pitch: 52,
  bearing: -18,
  antialias: true
});

map.on('load', () => {
  map.addSource('lidar-dem', {
    type: 'raster-dem',
    tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
    tileSize: 256,
    encoding: 'terrarium',
    maxzoom: 15,
    attribution: 'Relief: public elevation tiles'
  });
  map.setTerrain({ source: 'lidar-dem', exaggeration: 1.35 });

  map.addSource('satellite-esri', {
    type: 'raster',
    tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
    tileSize: 256,
    attribution: 'Satellitski posnetek: Esri, Maxar, Earthstar Geographics'
  });
  const firstSymbolLayer = map.getStyle().layers.find(layer => layer.type === 'symbol');
  map.addLayer({
    id: 'satellite-imagery',
    type: 'raster',
    source: 'satellite-esri',
    paint: { 'raster-opacity': 1, 'raster-fade-duration': 300 },
    layout: { visibility: 'none' }
  }, firstSymbolLayer?.id);

  map.setLayerZoomRange('building', 0, 24);
  map.setLayoutProperty('building','visibility','none');
  map.addLayer({
    id: 'building-3d',
    type: 'fill-extrusion',
    source: 'openmaptiles',
    'source-layer': 'building',
    minzoom: 14,
    paint: {
      'fill-extrusion-color': ['interpolate',['linear'],['to-number',['get','render_height'],7],3,'#d8cbb7',12,'#b8ab95',30,'#938674'],
      'fill-extrusion-height': ['to-number',['get','render_height'],7],
      'fill-extrusion-base': 0,
      'fill-extrusion-opacity': 0.82,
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

  const poi = [
    ['Občina', 14.84855, 46.47014, 'O'],
    ['Župnijska cerkev', 14.85410, 46.47095, 'C'],
    ['Osnovna šola', 14.84720, 46.47220, 'Š']
  ];
  poi.forEach(([name,lng,lat,label]) => {
    const el = document.createElement('div');
    el.className = 'marker';
    el.innerHTML = `<span>${label}</span>`;
    el.title = name;
    new maplibregl.Marker({element:el}).setLngLat([lng,lat]).setPopup(new maplibregl.Popup({offset:18}).setHTML(`<strong>${name}</strong>`)).addTo(map);
  });
});

map.addControl(new maplibregl.NavigationControl({showCompass:false,showZoom:false}), 'top-right');

const dateFormatter = new Intl.DateTimeFormat('sl-SI', { weekday:'long', day:'numeric', month:'long' });
document.querySelector('#date').textContent = dateFormatter.format(new Date());

document.querySelector('#zoom-in').addEventListener('click', () => map.zoomIn({duration:500}));
document.querySelector('#zoom-out').addEventListener('click', () => map.zoomOut({duration:500}));
document.querySelector('#compass').addEventListener('click', () => map.easeTo({bearing:-18,pitch:52,duration:700}));

document.querySelector('#locate').addEventListener('click', () => {
  if (!navigator.geolocation) return;
  navigator.geolocation.getCurrentPosition(pos => {
    const lngLat = [pos.coords.longitude,pos.coords.latitude];
    new maplibregl.Marker({color:'#557469'}).setLngLat(lngLat).addTo(map);
    map.flyTo({center:lngLat,zoom:16,pitch:52,duration:1400});
  }, () => alert('Lokacije ni mogoče pridobiti.')); 
});

const layersButton = document.querySelector('#layers-button');
const layersPanel = document.querySelector('#layers-panel');
layersButton.addEventListener('click', () => { layersPanel.hidden = !layersPanel.hidden; });

document.querySelector('#traffic-toggle').addEventListener('change', event => {
  ['traffic-glow','traffic-line'].forEach(id => {
    if (map.getLayer(id)) map.setLayoutProperty(id,'visibility',event.target.checked?'visible':'none');
  });
});
document.querySelector('#buildings-toggle').addEventListener('change', event => {
  document.querySelectorAll('.marker').forEach(marker => marker.style.display = event.target.checked?'grid':'none');
  if (map.getLayer('building-3d')) map.setLayoutProperty('building-3d','visibility',event.target.checked?'visible':'none');
});
document.querySelector('#lidar-toggle').addEventListener('change', event => {
  if (event.target.checked) {
    if (!map.getSource('lidar-dem')) {
      map.addSource('lidar-dem',{type:'raster-dem',tiles:['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],tileSize:256,encoding:'terrarium',maxzoom:15});
    }
    map.setTerrain({source:'lidar-dem',exaggeration:1.35});
  } else {
    map.setTerrain(null);
  }
});
document.querySelector('#satellite-toggle').addEventListener('change', event => {
  if (map.getLayer('satellite-imagery')) {
    map.setLayoutProperty('satellite-imagery','visibility',event.target.checked?'visible':'none');
  }
});
document.querySelector('#labels-toggle').addEventListener('change', event => {
  const style = map.getStyle();
  style.layers.filter(layer => layer.type === 'symbol').forEach(layer => map.setLayoutProperty(layer.id,'visibility',event.target.checked?'visible':'none'));
});

async function loadWeather() {
  try {
    const params = new URLSearchParams({ latitude:'46.4706', longitude:'14.8505', current:'temperature_2m,apparent_temperature,weather_code,wind_speed_10m', hourly:'temperature_2m,weather_code', forecast_days:'4', timezone:'Europe/Ljubljana' });
    const response = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`);
    const data = await response.json();
    const temperature = Math.round(data.current.temperature_2m);
    document.querySelector('#temperature').textContent = `${temperature}°`;
    document.querySelector('#wind').textContent = `Veter ${Math.round(data.current.wind_speed_10m)} km/h`;
    const code = data.current.weather_code;
    const conditionMap = [[0,'Jasno','☀'],[1,'Pretežno jasno','🌤'],[2,'Oblačno','⛅'],[3,'Oblačno','☁'],[45,'Megla','≋'],[61,'Dežuje','☂'],[71,'Sneži','❄'],[95,'Nevihta','⚡']];
    let found = conditionMap.find(([from]) => from === code) || [code,'Vremenski podatki','◌'];
    document.querySelector('#condition').textContent = found[1];
    document.querySelector('#weather-icon').textContent = found[2];

    const now = new Date();
    const times = data.hourly.time.filter((_,i) => i%6 === 0).slice(0,4);
    document.querySelector('#forecast').innerHTML = times.map((time,i) => {
      const index = data.hourly.time.indexOf(time);
      const hour = i === 0 ? 'zdaj' : new Intl.DateTimeFormat('sl-SI',{hour:'2-digit'}).format(new Date(time));
      return `<div><span>${hour}</span><b>${Math.round(data.hourly.temperature_2m[index])}°</b></div>`;
    }).join('');
  } catch {
    document.querySelector('#condition').textContent = 'Vremena ni mogoče naložiti';
  }
}
loadWeather();

const searchForm = document.querySelector('#search-form');
const searchInput = document.querySelector('#search-input');
const searchResults = document.querySelector('#search-results');
let searchTimer;
searchInput.addEventListener('input', () => {
  clearTimeout(searchTimer);
  const query = searchInput.value.trim();
  if (query.length < 3) { searchResults.hidden = true; return; }
  searchTimer = setTimeout(async () => {
    try {
      const params = new URLSearchParams({ q:`${query}, Črna na Koroškem, Slovenija`, format:'json', limit:'6', addressdetails:'1' });
      const response = await fetch(`https://nominatim.openstreetmap.org/search?${params}`, {headers:{'Accept-Language':'sl'}});
      const results = await response.json();
      searchResults.innerHTML = results.map((item,i) => `<button type="button" data-i="${i}">${item.display_name}</button>`).join('');
      searchResults.hidden = results.length === 0;
      searchResults.querySelectorAll('button').forEach((button,i) => button.addEventListener('click', () => {
        const item = results[i];
        map.flyTo({center:[Number(item.lon),Number(item.lat)],zoom:17,pitch:55,duration:1400});
        searchInput.value = item.display_name.split(',')[0];
        searchResults.hidden = true;
      }));
    } catch { searchResults.hidden = true; }
  }, 350);
});
searchForm.addEventListener('submit', event => event.preventDefault());
