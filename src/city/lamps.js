// Ulične svetilke: svetila javne razsvetljave iz zbirnega katastra GJI (GURS) s pravo višino droga.
// Če jih v podatkih ni, jih postavimo ob ceste v naseljih (blizu stavb) kot ponazoritev.
// Ponoči zasvetijo glave in na tleh se pokažejo mehki svetlobni krogi.
import * as THREE from 'three';

const LIT_ROADS = new Set(['primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street', 'pedestrian']);
const SPACING = 30;   // razmik med svetilkami (m)
const NEAR = 45;      // svetilka le, če je stavba bližje od tega (m)

function placeLamps(city) {
  // mreža sider stavb za hitro iskanje bližnjih
  const CELL = 50, grid = new Set();
  for (const b of city.buildings) grid.add(`${Math.floor(b.anchor[0] / CELL)},${Math.floor(b.anchor[1] / CELL)}`);
  const nearBuilding = (x, y) => {
    const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) if (grid.has(`${cx + dx},${cy + dy}`)) return true;
    return false;
  };
  const lamps = [], taken = new Set();
  for (const road of city.osm.roads) {
    if (!LIT_ROADS.has(road.k)) continue;
    let carry = SPACING / 2, side = 1;
    for (let i = 0; i < road.pts.length - 1; i++) {
      const [x1, y1] = road.pts[i], [x2, y2] = road.pts[i + 1];
      const len = Math.hypot(x2 - x1, y2 - y1);
      if (len < 0.01) continue;
      const nx = -(y2 - y1) / len, ny = (x2 - x1) / len;
      let d = carry;
      for (; d < len; d += SPACING) {
        const t = d / len, off = road.w / 2 + 0.8;
        const x = x1 + (x2 - x1) * t + nx * off * side, y = y1 + (y2 - y1) * t + ny * off * side;
        side = -side;
        // nič podvojenih svetilk na križiščih in vzporednih odsekih
        const key = `${Math.round(x / 12)},${Math.round(y / 12)}`;
        if (taken.has(key) || !nearBuilding(x, y)) continue;
        if (!hasBuildingNear(city, x, y, NEAR)) continue;
        taken.add(key);
        lamps.push([x, y, 5]);
      }
      carry = d - len; // ostanek razdalje do naslednje svetilke prenesemo na naslednji odsek
    }
  }
  return lamps;
}

// natančnejši preizkus: vsaj ena stavba (njeno sidro) v polmeru
function hasBuildingNear(city, x, y, radius) {
  const r2 = radius * radius;
  for (const b of city.buildings) {
    const dx = b.anchor[0] - x, dy = b.anchor[1] - y;
    if (dx * dx + dy * dy < r2) return true;
  }
  return false;
}

export function buildLamps(city, terrain, elev0) {
  const lamps = city.lamps?.length ? city.lamps : placeLamps(city); // [x, y, višina droga]
  const group = new THREE.Group();
  group.name = 'lamps';

  const pole = new THREE.CylinderGeometry(0.09, 0.12, 5, 5);
  pole.translate(0, 2.5, 0);
  const head = new THREE.BoxGeometry(0.7, 0.22, 0.35);
  head.translate(0, 5.05, 0);
  const poleMat = new THREE.MeshLambertMaterial({ color: '#4a5257' });
  const headMat = new THREE.MeshLambertMaterial({ color: '#d8d4c8', emissive: '#ffd58a', emissiveIntensity: 0 });
  const poles = new THREE.InstancedMesh(pole, poleMat, lamps.length);
  const heads = new THREE.InstancedMesh(head, headMat, lamps.length);

  // svetlobni krog na tleh: aditivna, mehka tekstura
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,214,150,0.9)');
  grad.addColorStop(0.45, 'rgba(255,200,120,0.35)');
  grad.addColorStop(1, 'rgba(255,190,110,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const glowTex = new THREE.CanvasTexture(c);
  glowTex.colorSpace = THREE.SRGBColorSpace;
  const pool = new THREE.PlaneGeometry(14, 14);
  pool.rotateX(-Math.PI / 2);
  const poolMat = new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0, polygonOffset: true, polygonOffsetFactor: -4 });
  const pools = new THREE.InstancedMesh(pool, poolMat, lamps.length);
  pools.renderOrder = 2;

  // geometrija je za 5 m drog: drog raztegnemo na pravo višino, glavo premaknemo na vrh, krog na tleh je pri nizkih svetilkah manjši
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  lamps.forEach(([x, y, pole = 5], i) => {
    const h = terrain.heightAt(x, y) - elev0;
    q.setFromAxisAngle(up, (i * 2.399) % (Math.PI * 2));
    poles.setMatrixAt(i, m.compose(p.set(x, h, -y), q, s.set(1, pole / 5, 1)));
    heads.setMatrixAt(i, m.compose(p.set(x, h + pole - 5, -y), q, s.set(1, 1, 1)));
    const r = THREE.MathUtils.clamp(pole / 5, 0.55, 1.2);
    pools.setMatrixAt(i, m.compose(p.set(x, h + 0.35, -y), q, s.set(r, 1, r)));
  });
  for (const mesh of [poles, heads, pools]) { mesh.instanceMatrix.needsUpdate = true; mesh.computeBoundingSphere(); }
  poles.castShadow = true;
  group.add(poles, heads, pools);
  group.userData = {
    count: lamps.length,
    setNight(night) {
      const on = THREE.MathUtils.smoothstep(night, 0.3, 0.8);
      headMat.emissiveIntensity = 2.2 * on;
      poolMat.opacity = 0.85 * on;
      pools.visible = on > 0.01;
    }
  };
  return group;
}
