import * as THREE from 'three';

// Teren iz mreže višin (Uint16, decimetri nad zmin). Koordinate scene: X = vzhod, Y = gor (m nad ELEV0), Z = jug.
export class Terrain {
  constructor(meta, raw, elev0) {
    this.meta = meta;
    this.elev0 = elev0;
    const { w, h } = meta;
    this.heights = new Float32Array(w * h);
    for (let i = 0; i < raw.length; i++) this.heights[i] = meta.zmin + raw[i] * meta.zscale;
    // podrobni teren (mreža 1 m na izbranih mestih, npr. terase): nadomesti celice [i0, i1) × [j0, j1)
    this.detail = meta.detail || [];
  }

  // isti trikotnik kot v mreži (diagonala od zgoraj levo do spodaj desno)
  static tri(H, w, i, j, tx, ty) {
    const a = H[j * w + i], b = H[j * w + i + 1], c = H[(j + 1) * w + i], d = H[(j + 1) * w + i + 1];
    return tx + ty <= 1 ? a + (b - a) * tx + (c - a) * ty : d + (c - d) * (1 - tx) + (b - d) * (1 - ty);
  }

  // nadmorska višina v lokalnih koordinatah (x proti vzhodu, y proti severu)
  heightAt(x, y) {
    for (const d of this.detail) {
      const fx = (x - d.x0) / d.res, fy = (d.y0 - y) / d.res;
      if (fx < 0 || fy < 0 || fx > d.w - 1 || fy > d.h - 1) continue;
      const i = Math.min(d.w - 2, Math.floor(fx)), j = Math.min(d.h - 2, Math.floor(fy));
      return Terrain.tri(d.z, d.w, i, j, fx - i, fy - j);
    }
    const { w, h, res, x0, y0 } = this.meta;
    const fx = (x - x0) / res, fy = (y0 - y) / res;
    const i = Math.max(0, Math.min(w - 2, Math.floor(fx))), j = Math.max(0, Math.min(h - 2, Math.floor(fy)));
    const tx = Math.max(0, Math.min(1, fx - i)), ty = Math.max(0, Math.min(1, fy - j));
    return Terrain.tri(this.heights, w, i, j, tx, ty);
  }

  createMesh(texture, texBounds) {
    const { w, h, res, x0, y0 } = this.meta;
    const extra = this.detail.reduce((s, d) => s + d.w * d.h, 0);
    const positions = new Float32Array((w * h + extra) * 3);
    const uvs = new Float32Array((w * h + extra) * 2);
    const [tx0, ty0, tx1, ty1] = texBounds;
    let k = 0;
    const vertex = (x, y, z) => {
      positions[k * 3] = x;
      positions[k * 3 + 1] = z - this.elev0;
      positions[k * 3 + 2] = -y;
      uvs[k * 2] = (x - tx0) / (tx1 - tx0);
      uvs[k * 2 + 1] = (y - ty0) / (ty1 - ty0);
      k++;
    };
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) vertex(x0 + i * res, y0 - j * res, this.heights[j * w + i]);
    const index = [];
    const quads = (base, gw, gh, skip) => {
      for (let j = 0; j < gh - 1; j++) {
        for (let i = 0; i < gw - 1; i++) {
          if (skip && skip(i, j)) continue;
          const a = base + j * gw + i, b = a + 1, c = a + gw, d = c + 1;
          index.push(a, c, b, b, c, d);
        }
      }
    };
    const covered = (i, j) => this.detail.some(d => i >= d.i0 && i < d.i1 && j >= d.j0 && j < d.j1);
    quads(0, w, h, this.detail.length ? covered : null);
    for (const d of this.detail) {
      const base = k;
      for (let j = 0; j < d.h; j++) for (let i = 0; i < d.w; i++) vertex(d.x0 + i * d.res, d.y0 - j * d.res, d.z[j * d.w + i]);
      quads(base, d.w, d.h, null);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(index), 1));
    geometry.computeVertexNormals();
    const material = new THREE.MeshLambertMaterial({ map: texture });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    mesh.name = 'terrain';
    return mesh;
  }
}
