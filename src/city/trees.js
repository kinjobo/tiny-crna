import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Drevesa: low-poly iglavci in listavci, instancirani v kosih 250 m (da kamera izriše le vidne kose).
const CHUNK = 250;

function coniferGeometry() {
  const trunk = new THREE.CylinderGeometry(0.06, 0.08, 0.2, 5).translate(0, 0.1, 0);
  const low = new THREE.ConeGeometry(0.5, 0.55, 7).translate(0, 0.42, 0);
  const high = new THREE.ConeGeometry(0.36, 0.45, 7).translate(0, 0.78, 0);
  return colorize([trunk, low, high], ['#7a5a40', null, null]);
}

function deciduousGeometry() {
  const trunk = new THREE.CylinderGeometry(0.05, 0.07, 0.35, 5).translate(0, 0.175, 0);
  const crown = new THREE.IcosahedronGeometry(0.5, 0).scale(1, 0.75, 1).translate(0, 0.66, 0);
  return colorize([trunk, crown], ['#7a5a40', null]);
}

// barva debla fiksna, krošnja dobi barvo instance (bela tukaj -> pomnožena z instanceColor)
function colorize(parts, colors) {
  const merged = parts.map((g, i) => {
    const geo = g.toNonIndexed();
    const c = new THREE.Color(colors[i] || '#ffffff');
    const arr = new Float32Array(geo.attributes.position.count * 3);
    for (let k = 0; k < arr.length; k += 3) { arr[k] = c.r; arr[k + 1] = c.g; arr[k + 2] = c.b; }
    geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    geo.deleteAttribute('uv');
    return geo;
  });
  const g = mergeGeometries(merged);
  g.computeVertexNormals();
  return g;
}

export function buildTrees(raw, count, terrain, elev0) {
  const geos = [deciduousGeometry(), coniferGeometry()];
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  const chunks = new Map();
  for (let i = 0; i < count; i++) {
    const x = raw[i * 6] / 10, y = raw[i * 6 + 1] / 10;
    const key = `${Math.floor(x / CHUNK)}:${Math.floor(y / CHUNK)}:${raw[i * 6 + 5]}`;
    if (!chunks.has(key)) chunks.set(key, []);
    chunks.get(key).push(i);
  }
  const group = new THREE.Group();
  group.name = 'trees';
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const color = new THREE.Color();
  for (const [key, ids] of chunks) {
    const type = Number(key.split(':')[2]);
    const mesh = new THREE.InstancedMesh(geos[type], material, ids.length);
    ids.forEach((i, n) => {
      const x = raw[i * 6] / 10, y = raw[i * 6 + 1] / 10;
      const h = raw[i * 6 + 3] / 10, r = raw[i * 6 + 4] / 10;
      const width = type ? Math.min(2 * r, h * 0.55) : 2 * r;
      p.set(x, terrain.heightAt(x, y) - elev0 - 0.3, -y);
      q.setFromAxisAngle(up, ((i * 2654435761) % 628) / 100);
      s.set(width, h, width);
      m.compose(p, q, s);
      mesh.setMatrixAt(n, m);
      const jitter = ((i * 40503) % 100) / 100;
      if (type) color.setHSL(0.36 + jitter * 0.04, 0.32, 0.27 + jitter * 0.07);
      else color.setHSL(0.24 + jitter * 0.07, 0.38, 0.38 + jitter * 0.08);
      mesh.setColorAt(n, color);
    });
    mesh.computeBoundingSphere();
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    group.add(mesh);
  }
  return group;
}

// senca le za kose blizu točke pogleda (drago)
export function updateTreeShadows(group, target, radius = 450) {
  let changed = false;
  for (const mesh of group.children) {
    const c = mesh.boundingSphere?.center;
    if (!c) continue;
    const cast = Math.hypot(c.x - target.x, c.z - target.z) < radius;
    if (cast !== mesh.castShadow) { mesh.castShadow = cast; changed = true; }
  }
  return changed;
}
