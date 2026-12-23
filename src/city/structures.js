// Manjši objekti iz ročnih popravkov (city.structures): nadstreški (terasa s streho na stebrih) in rastlinjaki
// (prosojne stene, dvokapnica vzdolž daljše stranice). c: središče (lokalno), size: [š, d], h: višina.
import * as THREE from 'three';

export function buildStructures(city, terrain, elev0) {
  const group = new THREE.Group();
  group.name = 'structures';
  const post = new THREE.MeshLambertMaterial({ color: '#8a7f73' });
  const canopyRoof = new THREE.MeshLambertMaterial({ color: '#dfe5e8', transparent: true, opacity: 0.88 });
  const glass = new THREE.MeshLambertMaterial({ color: '#f1f6f3', transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false });
  const frame = new THREE.MeshLambertMaterial({ color: '#e9ecea' });
  const deck = new THREE.MeshLambertMaterial({ color: '#b59d80' });
  const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; group.add(m); return m; };

  for (const s of city.structures || []) {
    const [cx, cy] = s.c, [w, d] = s.size, h = s.h;
    // najnižji teren pod objektom, da ne lebdi na pobočju
    let g = Infinity;
    for (const [dx, dy] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0]]) g = Math.min(g, terrain.heightAt(cx + dx * w / 2, cy + dy * d / 2));
    const base = g - elev0, X = cx, Z = -cy;
    if (s.k === 'canopy') {
      add(new THREE.BoxGeometry(w, 0.16, d), deck, X, base + 0.08, Z).castShadow = false; // pod terase
      for (const [dx, dz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) add(new THREE.BoxGeometry(0.14, h, 0.14), post, X + dx * (w / 2 - 0.15), base + h / 2, Z + dz * (d / 2 - 0.15));
      add(new THREE.BoxGeometry(w + 0.3, 0.12, d + 0.3), canopyRoof, X, base + h, Z);
    } else if (s.k === 'greenhouse') {
      const along = w >= d; // sleme vzdolž daljše stranice
      const L = along ? w : d, B = along ? d : w, wall = h * 0.7;
      const body = add(new THREE.BoxGeometry(w, wall, d), glass, X, base + wall / 2, Z);
      body.castShadow = false;
      // dvokapnica kot trikotna prizma
      const shape = new THREE.Shape([new THREE.Vector2(-B / 2, 0), new THREE.Vector2(B / 2, 0), new THREE.Vector2(0, h - wall)]);
      const roof = add(new THREE.ExtrudeGeometry(shape, { depth: L, bevelEnabled: false }), glass, X, base + wall, Z);
      roof.castShadow = false;
      // prizmo postavimo vzdolž daljše stranice (ExtrudeGeometry teče po +z)
      if (along) { roof.rotation.y = Math.PI / 2; roof.position.x -= L / 2; } else roof.position.z -= L / 2;
      // okvir: robovi sten
      for (const [dx, dz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) add(new THREE.BoxGeometry(0.06, wall, 0.06), frame, X + dx * w / 2, base + wall / 2, Z + dz * d / 2);
    }
  }
  return group;
}
