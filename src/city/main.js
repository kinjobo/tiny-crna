import * as THREE from 'three';
import { MapControls } from 'three/addons/controls/MapControls.js';
import './style.css';
import { Terrain } from './terrain.js';
import { createGroundTexture } from './ground.js';
import { buildBuildings, buildingAtFace } from './buildings.js';
import { buildTrees, updateTreeShadows } from './trees.js';
import { sunPosition, sunDirection } from './sun.js';
import { initWeather } from './weather.js';
import { buildLamps } from './lamps.js';
import { createLabels } from './labels.js';
import { buildSingletrails } from './singletrails.js';
import { webcamLabels } from './webcams.js';
import { buildAerialways } from './aerialways.js';
import { buildTraffic, fmtTime } from './traffic.js';
import { createPrecipitation, addSnowCover, precipFromCode } from './precip.js';
import { buildStructures } from './structures.js';
import { buildStadiums } from './stadium.js';
import { buildRocks } from './rocks.js';

const LAT = 46.4706, LON = 14.8505;
const $ = id => document.getElementById(id);
const loaderMsg = $('loader-msg'), loaderBar = $('loader-bar');
const stage = (text, share) => { loaderMsg.textContent = text; loaderBar.style.width = `${Math.round(share * 100)}%`; };

// --- osnova ----------------------------------------------------------------------------------
const canvas = $('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false; // senčno karto rišemo znova le, ko se luč ali metalci senc spremenijo
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(32, 1, 5, 20000);
const controls = new MapControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.maxPolarAngle = THREE.MathUtils.degToRad(72);
controls.minPolarAngle = THREE.MathUtils.degToRad(15);
controls.minDistance = 40;
controls.maxDistance = 5000;
controls.zoomToCursor = true;

const hemi = new THREE.HemisphereLight('#dfeeff', '#7c8a5f', 1.1);
const sun = new THREE.DirectionalLight('#fff3dc', 2.4);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.6;
const sc = sun.shadow.camera;
sc.left = -700; sc.right = 700; sc.top = 700; sc.bottom = -700; sc.near = 10; sc.far = 6000;
scene.add(hemi, sun, sun.target);
scene.fog = new THREE.Fog('#dfe8ee', 2500, 9000);
scene.background = new THREE.Color('#dfe8ee');

function resize() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', () => { resize(); labelsDirty = true; });
resize();

// --- podatki -----------------------------------------------------------------------------------
let terrain, buildingsMesh, treesGroup, lampsGroup, aerialGroup, trafficGroup, nightLevel = 0, isDay = true, updateLabels, city, elev0;
let labelsDirty = true;
controls.addEventListener('change', () => { labelsDirty = true; });

async function load() {
  stage('Merimo dolino…', 0.05);
  // vozni red nalagamo vzporedno (neobvezen; ob napaki poskusimo še dvakrat)
  const gtfsPromise = (async () => {
    for (let i = 0; i < 3; i++) {
      try { const r = await fetch(`${import.meta.env.BASE_URL}city/buses.json`); if (r.ok) return await r.json(); if (r.status === 404) return null; }
      catch (e) { console.warn('vozni red:', e.message); }
      await new Promise(res => setTimeout(res, 800 * (i + 1)));
    }
    return null;
  })();
  city = await (await fetch(`${import.meta.env.BASE_URL}city/city.json`)).json();
  // binarni sloj s preverjeno velikostjo (strežnik za manjkajočo datoteko lahko vrne kar index.html)
  const bin = async (file, Type, bytes) => {
    const r = await fetch(`${import.meta.env.BASE_URL}city/${file}`);
    if (!r.ok) throw new Error(`${file}: HTTP ${r.status}`);
    const buf = await r.arrayBuffer();
    if (buf.byteLength !== bytes) throw new Error(`${file}: ${buf.byteLength} B namesto ${bytes} B`);
    return new Type(buf);
  };
  // neobvezni sloji (skalovje, poseke, skale): brez njih se maketa vseeno naloži
  const optional = (file, Type, bytes) => file ? bin(file, Type, bytes).catch(e => { console.warn(e.message); return null; }) : null;
  const cells = city.cover.w * city.cover.h;
  const [terrainRaw, coverRaw, treesRaw, rockRaw, clearRaw, rocksRaw] = await Promise.all([
    bin(city.terrain.file, Uint16Array, city.terrain.w * city.terrain.h * 2), bin(city.cover.file, Uint8Array, cells),
    bin(city.trees.file, Int16Array, city.trees.count * 12),
    optional(city.cover.rock, Uint8Array, cells),
    optional(city.cover.clear, Uint8Array, cells),
    optional(city.rocks?.file, Int16Array, (city.rocks?.count ?? 0) * 8)
  ]);
  elev0 = city.terrain.zmin;

  stage('Postavljamo hribe…', 0.3);
  await frame();
  terrain = new Terrain(city.terrain, terrainRaw, elev0);
  city.coverData = coverRaw;
  city.rockData = rockRaw;
  city.clearData = clearRaw;
  const ground = createGroundTexture(city, Math.min(4096, renderer.capabilities.maxTextureSize));
  ground.texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const terrainMesh = terrain.createMesh(ground.texture, ground.bounds);
  addSnowCover(terrainMesh.material, uSnow, 'terrain', { ground: true });
  scene.add(terrainMesh);

  stage('Napeljujemo Mežo in pokrivamo strehe…', 0.55);
  await frame();
  buildingsMesh = buildBuildings(city, terrain, elev0);
  addSnowCover(buildingsMesh.material, uSnow, 'buildings');
  scene.add(buildingsMesh);
  const structures = buildStructures(city, terrain, elev0);
  for (const m of new Set(structures.children.map(c => c.material))) addSnowCover(m, uSnow, `structures-${m.uuid}`);
  scene.add(structures);
  const stadiums = buildStadiums(city, terrain, elev0);
  const stadiumMats = new Set();
  stadiums.traverse(o => { if (o.isMesh) stadiumMats.add(o.material); });
  for (const m of stadiumMats) addSnowCover(m, uSnow, `stadiums-${m.uuid}`);
  scene.add(stadiums);

  stage(`Sadimo ${city.trees.count.toLocaleString('sl-SI')} dreves…`, 0.75);
  await frame();
  treesGroup = buildTrees(treesRaw, city.trees.count, terrain, elev0);
  for (const m of new Set(treesGroup.children.map(c => c.material))) addSnowCover(m, uSnow, `trees-${m.uuid}`, { lo: 0.15, hi: 0.6 });
  scene.add(treesGroup);
  const rocksGroup = buildRocks(rocksRaw, terrain, elev0);
  for (const m of new Set(rocksGroup.children.map(c => c.material))) addSnowCover(m, uSnow, 'rocks', { lo: 0.3, hi: 0.7 });
  scene.add(rocksGroup);
  lampsGroup = buildLamps(city, terrain, elev0);
  scene.add(lampsGroup);
  aerialGroup = buildAerialways(city, terrain, elev0);
  scene.add(aerialGroup);
  scene.add(buildSingletrails(city, terrain, elev0));
  // vozni red je neobvezen: brez njega vozijo le avtomobili
  const gtfs = await gtfsPromise;
  trafficGroup = buildTraffic(city, terrain, elev0, gtfs);
  scene.add(trafficGroup);
  updateLabels = createLabels($('labels'), city, terrain, elev0, [...aerialGroup.userData.labels, ...webcamLabels(terrain, elev0, $('card'))], showBuilding);
  sunDirty = true; // nova geometrija: senčno karto narišemo znova

  stage('Prižigamo luči…', 0.95);
  // ?c=x,y[,razdalja] (lokalni metri) nastavi začetni pogled
  const [cx = 0, cy = 0, cd = 800] = (new URLSearchParams(location.search).get('c') || '').split(',').filter(Boolean).map(Number).map(v => Number.isFinite(v) ? v : undefined);
  const start = new THREE.Vector3(cx, terrain.heightAt(cx, cy) - elev0, -cy);
  controls.target.copy(start);
  const k = cd / 800;
  // ?v=azimut,naklon (stopinje): od kod gleda kamera (0 = s severa, 90 = z vzhoda) in kako strmo
  const [az, el] = (new URLSearchParams(location.search).get('v') || '').split(',').map(Number);
  if (Number.isFinite(az) && Number.isFinite(el)) {
    const d = 836 * k, h = d * Math.cos(el * Math.PI / 180);
    camera.position.set(start.x + h * Math.sin(az * Math.PI / 180), start.y + d * Math.sin(el * Math.PI / 180), start.z - h * Math.cos(az * Math.PI / 180));
  } else camera.position.set(start.x - 380 * k, start.y + 520 * k, start.z + 520 * k);
  controls.update();
  $('loader').classList.add('done');
  setTimeout(() => { $('loader').hidden = true; }, 450);
}
const frame = () => new Promise(r => requestAnimationFrame(() => r()));

// --- čas in sonce ------------------------------------------------------------------------------
const slider = $('clock-slider'), clockTime = $('clock-time'), liveBtn = $('clock-live');
let live = true, manualOffset = 0, dragging = false;
const fmt = new Intl.DateTimeFormat('sl-SI', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Ljubljana' });
const dateFmt = new Intl.DateTimeFormat('sl-SI', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Ljubljana' });
const setDateText = d => { const t = dateFmt.format(d); if ($('date').textContent !== t) $('date').textContent = t; };
setDateText(new Date());

// ljubljanski civilni čas (pravilno tudi ob prehodu na poletni/zimski čas)
const ljFormat = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Ljubljana', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
function ljFields(d) {
  const o = {};
  for (const p of ljFormat.formatToParts(d)) if (p.type !== 'literal') o[p.type] = Number(p.value);
  return o;
}
const ljOffset = d => { const f = ljFields(d); return Date.UTC(f.year, f.month - 1, f.day, f.hour, f.minute) - Math.floor(d.getTime() / 60000) * 60000; };
// izbrana ura današnjega dne po ljubljanskem času -> trenutek
function todayAt(minutes) {
  const f = ljFields(new Date());
  const wall = Date.UTC(f.year, f.month - 1, f.day, Math.floor(minutes / 60), minutes % 60);
  let t = wall - ljOffset(new Date(wall));
  t = wall - ljOffset(new Date(t));
  return t;
}
// ročno izbran čas teče naprej od izbrane ure (da se promet in žičnica premikata)
const sceneDate = () => new Date(live ? Date.now() : Date.now() + manualOffset);
const setManual = minutes => { live = false; manualOffset = todayAt(minutes) - Date.now(); liveBtn.classList.remove('on'); };
let sunDirty = true;
slider.addEventListener('input', () => { sunDirty = true; setManual(Number(slider.value)); });
slider.addEventListener('pointerdown', () => { dragging = true; });
window.addEventListener('pointerup', () => { dragging = false; });
liveBtn.addEventListener('click', () => { sunDirty = true; live = true; liveBtn.classList.add('on'); });
liveBtn.classList.add('on');
{ // ?t=HH:MM nastavi uro (za preizkušanje)
  const m = /^(\d{1,2}):(\d{2})$/.exec(new URLSearchParams(location.search).get('t') || '');
  if (m) { const minutes = Math.min(1439, Number(m[1]) * 60 + Number(m[2])); setManual(minutes); slider.value = minutes; }
}

const moonLight = new THREE.Color('#8fa6d6'), sunLight = new THREE.Color('#fff3dc'), duskLight = new THREE.Color('#ffd2a1');
const skyDay = new THREE.Color('#cfe3f2'), skyDusk = new THREE.Color('#f2c9a5'), skyNight = new THREE.Color('#1d2740');
const tmpColor = new THREE.Color();
let weatherState = { cloud: 0.3, fog: 0, code: 0, snowDepth: 0, wind: 5 };
// --- vreme v prizoru: v živo ali ročno izbrano (gumbi, ?w=rain|snow|clear) ------------------------
let weatherMode = 'live', dayLight = 1, hemiBase = 1;
const uSnow = { value: 0 };
const precip = createPrecipitation();
scene.add(precip);
function setWeatherMode(mode) {
  weatherMode = mode;
  for (const b of document.querySelectorAll('.weather-mode button')) b.classList.toggle('on', b.dataset.w === mode);
  sunDirty = true;
}
for (const b of document.querySelectorAll('.weather-mode button')) b.addEventListener('click', () => setWeatherMode(b.dataset.w));
{ const w = new URLSearchParams(location.search).get('w'); if (['rain', 'snow', 'clear'].includes(w)) setWeatherMode(w); }
// dejansko stanje za prizor
function sceneWeather() {
  const live = weatherState;
  if (weatherMode === 'rain') return { cloud: 0.95, fog: 0.35, rain: 0.85, snow: 0, storm: false, cover: 0, wind: 12 };
  if (weatherMode === 'snow') return { cloud: 0.9, fog: 0.3, rain: 0, snow: 0.85, storm: false, cover: 1, wind: 6 };
  if (weatherMode === 'clear') return { cloud: 0.05, fog: 0, rain: 0, snow: 0, storm: false, cover: 0, wind: 5 };
  const p = precipFromCode(live.code);
  // snežna odeja: izmerjena višina snega (m) ali sneženje
  const cover = Math.max(Math.min(1, (live.snowDepth || 0) / 0.08), p.snow > 0 ? 0.6 : 0);
  return { cloud: live.cloud, fog: live.fog, rain: p.rain, snow: p.snow, storm: p.storm, cover, wind: live.wind || 5 };
}
function updateSun() {
  const date = sceneDate();
  const pos = sunPosition(date, LAT, LON);
  const [dx, dy, dz] = sunDirection(pos);
  const alt = Math.sin(pos.altitude);
  const day = THREE.MathUtils.smoothstep(alt, -0.08, 0.25);
  const night = 1 - THREE.MathUtils.smoothstep(alt, -0.12, 0.04);
  const dusk = Math.max(0, 1 - Math.abs(alt - 0.02) / 0.14) * (1 - night * 0.6);
  const t = controls.target;
  const dist = 2500;
  // ponoči ista luč sveti kot mesečina z nasprotne strani neba
  const moon = night > 0.5;
  const [lx, ly, lz] = moon ? [-dx, 0.6, -dz] : [dx, Math.max(dy, 0.05), dz];
  sun.position.set(t.x + lx * dist, t.y + ly * dist, t.z + lz * dist);
  sun.target.position.copy(t);
  const sw = sceneWeather();
  const clouds = 1 - sw.cloud * 0.6;
  sun.intensity = moon ? 0.45 * night * clouds : 2.6 * day * clouds;
  sun.color.copy(moon ? moonLight : dusk > 0.3 ? duskLight : sunLight);
  hemi.intensity = 0.6 + 0.6 * day;
  hemi.color.copy(moonLight).lerp(skyDay, day);
  hemi.groundColor.set(day > 0.5 ? '#7c8a5f' : '#2e3a4a');
  tmpColor.copy(skyNight).lerp(skyDay, day).lerp(skyDusk, dusk * 0.6);
  scene.background.copy(tmpColor);
  scene.fog.color.copy(tmpColor);
  scene.fog.near = 2500 * (1 - sw.fog * 0.85);
  scene.fog.far = 9000 * (1 - sw.fog * 0.75);
  // oblačno nebo ob padavinah: sivkasto ozadje
  if (sw.rain || sw.snow) { scene.background.lerp(tmpColor.set(night > 0.5 ? '#1a1f28' : '#aab3bb'), 0.55); scene.fog.color.copy(scene.background); }
  dayLight = day;
  hemiBase = hemi.intensity;
  if (buildingsMesh) buildingsMesh.userData.uniforms.uNight.value = night;
  lampsGroup?.userData.setNight(night);
  document.body.classList.toggle('night', night > 0.5);
  isDay = day > 0.3;
  nightLevel = night;
  clockTime.textContent = fmt.format(date);
  setDateText(date);
  if (!dragging) { const f = ljFields(date); slider.value = String(f.hour * 60 + f.minute); }
  renderer.shadowMap.needsUpdate = true;
}

// --- izbira stavbe -----------------------------------------------------------------------------
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let downAt = null;
canvas.addEventListener('pointerdown', e => { downAt = [e.clientX, e.clientY]; });
canvas.addEventListener('pointerup', e => {
  if (!downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 5 || !buildingsMesh) return;
  pointer.set((e.clientX / canvas.clientWidth) * 2 - 1, -(e.clientY / canvas.clientHeight) * 2 + 1);
  raycaster.setFromCamera(pointer, camera);
  // zadetki za hribom ne štejejo: teren preverimo s korakanjem po žarku
  const terrainBlocks = dist => {
    const o = raycaster.ray.origin, d = raycaster.ray.direction;
    for (let s = 5; s < dist - 3; s += 5) {
      const x = o.x + d.x * s, y = o.y + d.y * s, z = o.z + d.z * s;
      if (terrain.heightAt(x, -z) - elev0 > y) return true;
    }
    return false;
  };
  let hit = raycaster.intersectObject(buildingsMesh)[0];
  if (hit && terrainBlocks(hit.distance)) hit = undefined;
  const card = $('card');
  card.classList.remove('card-wide');
  let bus = trafficGroup?.userData.pick(raycaster);
  if (bus && terrainBlocks(bus.distance)) bus = null;
  if (bus?.kind === 'vehicle' && (!hit || bus.distance < hit.distance)) {
    const VEHICLE = { car: '🚗 Osebno vozilo', van: '🚐 Lahko tovorno vozilo', medium: '🚚 Srednje tovorno vozilo', heavy: '🚛 Težko tovorno vozilo', trailer: '🚛 Tovornjak s prikolico', semi: '🚛 Vlačilec', moto: '🏍️ Motorno kolo' };
    const n = v => Math.round(v).toLocaleString('sl-SI');
    card.innerHTML = bus.estimated ? `<button type="button" class="card-close" aria-label="Zapri">×</button>
      <strong>${VEHICLE[bus.cls] || 'Vozilo'}</strong>
      <span>${escapeHtml(bus.label)} · ${bus.toward === 'enosmerna' ? 'enosmerna ulica' : `vožnja ${bus.toward === 'doma' ? 'domov' : 'od doma'}`}</span>
      <span>Ocena: ~${n(bus.units)} gospodinjstev ob ulici, ~${n(bus.pldp)} voženj na dan</span>
      <span>Ta ura po tipičnem dnevnem poteku: ~${n(bus.rate)} vozil/h v obe smeri</span>
      <span>Ulice niso števne: promet je ocenjen iz stavb ob ulici (kataster GURS, OSM)</span>` : `<button type="button" class="card-close" aria-label="Zapri">×</button>
      <strong>${VEHICLE[bus.cls] || 'Vozilo'}</strong>
      <span>${escapeHtml(bus.label)} · smer ${escapeHtml(bus.toward)}</span>
      <span>Štetje ${bus.year} (števec ${escapeHtml(bus.counter)}): povprečno ${n(bus.pldp)} vozil na dan</span>
      <span>Ta ura po tipičnem dnevnem poteku: ~${n(bus.rate)} vozil/h v obe smeri</span>
      <span>Vir: DRSI, Prometne obremenitve (OPSI, CC BY 4.0); posamezna vozila so simulirana</span>`;
    card.querySelector('.card-close').addEventListener('click', () => { card.hidden = true; });
    card.hidden = false;
    return;
  }
  if (bus && bus.t && (!hit || bus.distance < hit.distance)) {
    const stops = bus.t.filter(p => p[3]).map(p => `${escapeHtml(p[3])} ${fmtTime(p[2])}`).join(' · ');
    card.innerHTML = `<button type="button" class="card-close" aria-label="Zapri">×</button>
      <strong>🚌 ${escapeHtml(bus.r || '')} ${escapeHtml(bus.n || '')}</strong>
      <span>Smer: ${escapeHtml(bus.to || '')}</span><span>${stops}</span>
      <span>Po voznem redu IJPP (DUJPP, CC BY-SA 4.0); položaj je izračunan iz voznega reda</span>`;
    card.querySelector('.card-close').addEventListener('click', () => { card.hidden = true; });
    card.hidden = false;
    return;
  }
  if (!hit) { card.hidden = true; return; }
  showBuilding(buildingAtFace(buildingsMesh, hit.faceIndex));
});

// kartica stavbe; če so v njej kraji (gostilna, TIC …), so na vrhu njihovi podatki
function showBuilding(bi) {
  const card = $('card');
  card.classList.remove('card-wide');
  const b = city.buildings[bi];
  if (!b) return;
  // del stavbe (zvonik, stolp, stopnica strehe): pokažemo kartico glavne stavbe z naslovom in kraji
  if (b.part && b.parent != null) {
    const pi = city.buildings.findIndex(o => o.id === b.parent && !o.part);
    if (pi >= 0) return showBuilding(pi);
  }
  const places = (b.places || []).map(i => city.places[i]);
  const ROOF = { flat: 'ravna', shed: 'enokapnica', gable: 'dvokapnica', hip: 'štirikapnica', pyramid: 'piramidna' };
  const top = buildingsMesh.userData.tops[bi] ?? b.eave;
  const rows = [
    ...places.flatMap((pl, k) => [k > 0 && '<hr>', ...placeRows(pl)]),
    places.length && '<hr>',
    b.name && !places.some(pl => pl.name === b.name) && `<strong>${escapeHtml(b.name)}</strong>`,
    b.addr && `<span>${escapeHtml(b.addr)}</span>`,
    (b.year || b.levels) && `<span>${[b.year && `Zgrajena ${b.year}`, b.levels && `etaž: ${b.levels}`].filter(Boolean).join(' · ')}</span>`,
    `<span>Streha: ${ROOF[b.roof.t] || b.roof.t}${b.roof.src === 'kn' ? ' (ocena iz katastra stavb)' : b.roof.src === 'osm' ? ' (ocena, brez lidarja)' : ' · iz lidarja'}</span>`,
    `<span>Višina kapi: ${b.eave.toFixed(1)} m${b.roof.t !== 'flat' ? `, sleme do ~${top.toFixed(1)} m` : ''}</span>`
  ].filter(Boolean);
  card.innerHTML = `<button type="button" class="card-close" aria-label="Zapri">×</button>${rows.join('')}`;
  card.querySelector('.card-close').addEventListener('click', () => { card.hidden = true; });
  card.hidden = false;
}

const hostOf = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
function placeRows(pl) {
  return [
    `<strong>${pl.icon || ''} ${escapeHtml(pl.name)}</strong>`,
    `<span class="card-place">${escapeHtml(pl.kind)} · ${escapeHtml(pl.addr)}</span>`,
    pl.offer && `<span>${escapeHtml(pl.offer)}</span>`,
    pl.hours && `<span>🕒 ${escapeHtml(pl.hours)}</span>`,
    pl.phone?.length && `<span>☎ ${pl.phone.map(t => `<a href="tel:+386${t.replace(/\D/g, '').replace(/^0/, '')}">${escapeHtml(t)}</a>`).join(', ')}</span>`,
    pl.mail && `<span>✉ <a href="mailto:${escapeHtml(pl.mail)}">${escapeHtml(pl.mail)}</a></span>`,
    pl.web && `<span>🔗 <a href="${escapeHtml(pl.web)}" target="_blank" rel="noopener">${escapeHtml(hostOf(pl.web))}</a></span>`,
    `<span class="card-src">Vir: ${[...new Set((pl.src || []).map(hostOf))].map(escapeHtml).join(', ')} · stanje dec. 2026, pred obiskom preveri</span>`
  ].filter(Boolean);
}

const escapeHtml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// --- gumbi ------------------------------------------------------------------------------------
const dolly = f => {
  const off = camera.position.clone().sub(controls.target).multiplyScalar(f);
  if (off.length() < controls.minDistance || off.length() > controls.maxDistance) return;
  camera.position.copy(controls.target).add(off);
};
$('zoom-in').addEventListener('click', () => dolly(0.7));
$('zoom-out').addEventListener('click', () => dolly(1 / 0.7));
$('north').addEventListener('click', () => {
  const off = camera.position.clone().sub(controls.target);
  const r = Math.hypot(off.x, off.z);
  camera.position.set(controls.target.x, camera.position.y, controls.target.z + r);
});

// --- zanka ------------------------------------------------------------------------------------
let lastSun = 0, lastShadow = 0, lastTime = 0, flash = 0;
const sunTarget = new THREE.Vector3(Infinity, 0, 0);
renderer.setAnimationLoop(time => {
  controls.update();
  if (terrain) {
    // tarča sledi terenu, da se kamera ne zarije v hrib
    const t = controls.target;
    const ground = terrain.heightAt(t.x, -t.z) - elev0;
    t.y += (ground - t.y) * 0.15;
  }
  // sonce (in s tem senčna kamera) se posodobi ob spremembi časa, vremena ali ko se tarča premakne
  if (sunDirty || time - lastSun > 1000 || sunTarget.distanceToSquared(controls.target) > 400) {
    updateSun(); lastSun = time; sunDirty = false; sunTarget.copy(controls.target);
  }
  if (treesGroup && time - lastShadow > 500) {
    if (updateTreeShadows(treesGroup, controls.target)) renderer.shadowMap.needsUpdate = true;
    lastShadow = time;
  }
  aerialGroup?.userData.update(time / 1000, isDay);
  // padavine, snežna odeja (počasi narašča/kopni), bliski ob nevihti
  const dt = Math.min(0.1, (time - lastTime) / 1000); lastTime = time;
  const sw = sceneWeather();
  precip.userData.update(time / 1000, camera, controls.target, sw, Math.max(0.15, dayLight), dt);
  uSnow.value += (sw.cover - uSnow.value) * Math.min(1, dt * 0.5);
  if (!sw.storm) { flash = 0; hemi.intensity = hemiBase; }
  else {
    if (Math.random() < dt * 0.12) flash = 1;
    if (flash > 0) { flash = Math.max(0, flash - dt * 6); hemi.intensity = hemiBase + flash * 2.5; }
  }
  if (trafficGroup) {
    const d = sceneDate(), f = ljFields(d);
    const today = new Date(Date.UTC(f.year, f.month - 1, f.day)), prev = new Date(today.getTime() - 86400000);
    const ymd = x => `${x.getUTCFullYear()}${String(x.getUTCMonth() + 1).padStart(2, '0')}${String(x.getUTCDate()).padStart(2, '0')}`;
    const mon0 = x => (x.getUTCDay() + 6) % 7; // 0 = ponedeljek
    trafficGroup.userData.update({
      daySeconds: f.hour * 3600 + f.minute * 60 + d.getUTCSeconds() + d.getUTCMilliseconds() / 1000,
      date: ymd(today), weekday: mon0(today), prevDate: ymd(prev), prevWeekday: mon0(prev),
      night: nightLevel, epochSec: d.getTime() / 1000, tzSec: ljOffset(d) / 1000
    });
  }
  renderer.render(scene, camera);
  if (updateLabels && labelsDirty) { updateLabels(camera, canvas.clientWidth, canvas.clientHeight); labelsDirty = false; }
});

load().catch(err => {
  console.error(err);
  stage(`Modela ni bilo mogoče naložiti: ${err.message}`, 1);
});
initWeather(state => { weatherState = state; sunDirty = true; });
