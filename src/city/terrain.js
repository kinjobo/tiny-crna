import * as THREE from 'three';

// Teren iz mreže višin (Uint16, decimetri nad zmin). Koordinate scene: X = vzhod, Y = gor (m nad ELEV0), Z = jug.
export class Terrain {
  constructor(meta, raw, elev0) {
    this.meta = meta;
    this.elev0 = elev0;
    const { w, h } = meta;
    this.heights = new Float32Array(w * h);
    for (let i = 0; i < raw.length; i++) this.heights[i] = meta.zmin + raw[i] * meta.zscale;
  }

  // nadmorska višina v lokalnih koordinatah (x proti vzhodu, y proti severu)
  heightAt(x, y) {
    const { w, h, res, x0, y0 } = this.meta;
    const fx = (x - x0) / res, fy = (y0 - y) / res;
    const i = Math.max(0, Math.min(w - 2, Math.floor(fx))), j = Math.max(0, Math.min(h - 2, Math.floor(fy)));
    const tx = Math.max(0, Math.min(1, fx - i)), ty = Math.max(0, Math.min(1, fy - j));
    const H = this.heights;
    const a = H[j * w + i], b = H[j * w + i + 1], c = H[(j + 1) * w + i], d = H[(j + 1) * w + i + 1];
    // isti trikotnik kot v mreži (diagonala od zgoraj levo do spodaj desno)
    return tx + ty <= 1 ? a + (b - a) * tx + (c - a) * ty : d + (c - d) * (1 - tx) + (b - d) * (1 - ty);
  }

  createMesh(texture, texBounds) {
    const { w, h, res, x0, y0 } = this.meta;
    const positions = new Float32Array(w * h * 3);
    const uvs = new Float32Array(w * h * 2);
    const [tx0, ty0, tx1, ty1] = texBounds;
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        const k = j * w + i;
        const x = x0 + i * res, y = y0 - j * res;
        positions[k * 3] = x;
        positions[k * 3 + 1] = this.heights[k] - this.elev0;
        positions[k * 3 + 2] = -y;
        uvs[k * 2] = (x - tx0) / (tx1 - tx0);
        uvs[k * 2 + 1] = (y - ty0) / (ty1 - ty0);
      }
    }
    const index = new Uint32Array((w - 1) * (h - 1) * 6);
    let n = 0;
    for (let j = 0; j < h - 1; j++) {
      for (let i = 0; i < w - 1; i++) {
        const a = j * w + i, b = a + 1, c = a + w, d = c + 1;
        index[n++] = a; index[n++] = c; index[n++] = b;
        index[n++] = b; index[n++] = c; index[n++] = d;
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geometry.setIndex(new THREE.BufferAttribute(index, 1));
    geometry.computeVertexNormals();
    const material = new THREE.MeshLambertMaterial({ map: texture });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    mesh.name = 'terrain';
    return mesh;
  }
}
