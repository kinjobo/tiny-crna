import * as THREE from 'three';

// Skalni izdanki (rocks.bin iz build-city): nizkopoligonske skale, podolgovate vzdolž plastnic, nagnjene
// s pobočjem in napol pogreznjene vanj. Instancirane v kosih po 500 m, tri oblike.
const CHUNK = 500;

// ikozaeder z razmaknjenimi oglišči; ploskve ostanejo ravne (ploskovno senčenje)
function rockGeometry(seed) {
  const g = new THREE.IcosahedronGeometry(0.5, 0);
  const pos = g.attributes.position, offset = new Map();
  const rnd = n => { const v = Math.sin(n * 12.9898 + seed * 78.233) * 43758.5453; return v - Math.floor(v); };
  for (let i = 0; i < pos.count; i++) {
    const key = `${pos.getX(i).toFixed(3)},${pos.getY(i).toFixed(3)},${pos.getZ(i).toFixed(3)}`;
    if (!offset.has(key)) offset.set(key, 0.7 + 0.6 * rnd(offset.size + 1));
    const f = offset.get(key);
    pos.setXYZ(i, pos.getX(i) * f, pos.getY(i) * f, pos.getZ(i) * f);
  }
  g.computeVertexNormals();
  g.deleteAttribute('uv');
  return g;
}

export function buildRocks(raw, terrain, elev0) {
  const group = new THREE.Group();
  group.name = 'rocks';
  if (!raw) return group;
  const geos = [rockGeometry(1), rockGeometry(2), rockGeometry(3)];
  const material = new THREE.MeshLambertMaterial({ color: '#ffffff' });
  const count = raw.length / 4, chunks = new Map();
  for (let i = 0; i < count; i++) {
    const x = raw[i * 4] / 10, y = raw[i * 4 + 1] / 10;
    const key = `${Math.floor(x / CHUNK)}:${Math.floor(y / CHUNK)}:${raw[i * 4 + 3] % 3}`;
    if (!chunks.has(key)) chunks.set(key, []);
    chunks.get(key).push(i);
  }
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), yaw = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0), normal = new THREE.Vector3(), color = new THREE.Color();
  for (const [key, ids] of chunks) {
    const mesh = new THREE.InstancedMesh(geos[Number(key.split(':')[2])], material, ids.length);
    ids.forEach((i, n) => {
      const x = raw[i * 4] / 10, y = raw[i * 4 + 1] / 10, size = raw[i * 4 + 2] / 100, seed = raw[i * 4 + 3];
      const r = k => ((Math.imul(seed + 1, 2654435761 + k * 40503) >>> 0) % 1000) / 1000;
      // nagib po pobočju (normala terena), a le delno, da skale ne ležijo plosko
      const e = 2, hx = (terrain.heightAt(x + e, y) - terrain.heightAt(x - e, y)) / (2 * e);
      const hy = (terrain.heightAt(x, y + e) - terrain.heightAt(x, y - e)) / (2 * e);
      normal.set(-hx, 1, hy).normalize().lerp(up, 0.35).normalize();
      // daljša os (x) vzdolž plastnice: pravokotno na smer padca (hx, hy)
      const along = Math.atan2(-hx, hy) + (r(1) - 0.5) * 0.7;
      q.setFromUnitVectors(up, normal).multiply(yaw.setFromAxisAngle(up, along));
      s.set(size * (1 + 0.6 * r(2)), size * (0.45 + 0.35 * r(3)), size * (0.6 + 0.3 * r(4)));
      p.set(x, terrain.heightAt(x, y) - elev0 - 0.25 * s.y, -y);
      m.compose(p, q, s);
      mesh.setMatrixAt(n, m);
      // apnenec: svetlo siv, malo toplejši ali hladnejši
      color.setHSL(0.08 + 0.06 * r(5), 0.04 + 0.05 * r(6), 0.46 + 0.13 * r(7));
      mesh.setColorAt(n, color);
    });
    mesh.computeBoundingSphere();
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}
