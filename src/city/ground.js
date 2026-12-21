import * as THREE from 'three';

// Talna tekstura: travniki, gozd, voda, ceste, poti ... narisani iz OSM in lidarskih krošenj.
const COLORS = {
  base: '#b5cf8e',
  meadow: '#b9d593',
  farmland: '#c9d79a',
  orchard: '#aecb86',
  forest: '#86a96a',
  scrub: '#9fbd7f',
  park: '#a9d08a',
  pitch: '#9ccf86',
  cemetery: '#a8c393',
  residential: '#d8d6c6',
  commercial: '#dcd3c4',
  industrial: '#d2cdc2',
  brownfield: '#cfc6b0',
  parking: '#cfcbc3',
  rock: '#cbc6bb',
  water: '#8cc3de'
};

const ROAD_FILL = { primary: '#fbf3df', secondary: '#fbf3df', tertiary: '#fbf6ea', track: '#e2d6bc', footway: '#efe6d2', path: '#e4d8bd', steps: '#efe6d2', cycleway: '#efe6d2', bridleway: '#e4d8bd' };
const ROAD_CASING = '#bdb3a2';

export function createGroundTexture(city, maxSize = 4096) {
  const [x0, y0, x1, y1] = city.local;
  const scale = maxSize / Math.max(x1 - x0, y1 - y0);
  const W = Math.round((x1 - x0) * scale), H = Math.round((y1 - y0) * scale);
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  const px = (x, y) => [(x - x0) * scale, (y1 - y) * scale];

  ctx.fillStyle = COLORS.base;
  ctx.fillRect(0, 0, W, H);

  const pathOf = pts => { pts.forEach(([x, y], i) => { const [u, v] = px(x, y); i ? ctx.lineTo(u, v) : ctx.moveTo(u, v); }); };
  for (const area of city.osm.areas) {
    const color = COLORS[area.k];
    if (!color) continue;
    ctx.beginPath();
    pathOf(area.outer);
    ctx.closePath();
    for (const hole of area.holes || []) { pathOf(hole); ctx.closePath(); }
    ctx.fillStyle = color;
    ctx.fill('evenodd');
  }

  // Lidarske krošnje: pod drevesi je tla temnejša in bolj zelena
  if (city.coverData) {
    const { w, h, res, x0: cx0, y0: cy0 } = city.cover;
    const img = new ImageData(w, h);
    for (let i = 0; i < w * h; i++) {
      const c = city.coverData[i];
      img.data[i * 4] = 92; img.data[i * 4 + 1] = 128; img.data[i * 4 + 2] = 76;
      img.data[i * 4 + 3] = c > 2 ? Math.min(200, 80 + c * 6) : 0;
    }
    const small = document.createElement('canvas');
    small.width = w; small.height = h;
    small.getContext('2d').putImageData(img, 0, 0);
    const [u, v] = px(cx0, cy0);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(small, u, v, w * res * scale, h * res * scale);
  }

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // vodotoki
  for (const wv of city.osm.waterways) {
    ctx.beginPath(); pathOf(wv.pts);
    ctx.strokeStyle = COLORS.water;
    ctx.lineWidth = Math.max(1, wv.w * scale);
    ctx.stroke();
  }
  // ceste: najprej robovi, nato polnila; ožje prej, širše čez
  const roads = city.osm.roads.slice().sort((a, b) => a.w - b.w);
  for (const r of roads) {
    if (r.w < 2) continue;
    ctx.beginPath(); pathOf(r.pts);
    ctx.strokeStyle = ROAD_CASING;
    ctx.lineWidth = (r.w + 1.2) * scale;
    ctx.stroke();
  }
  for (const r of roads) {
    ctx.beginPath(); pathOf(r.pts);
    ctx.strokeStyle = ROAD_FILL[r.k] || '#f7f3ea';
    ctx.lineWidth = Math.max(1, r.w * scale);
    if (r.w < 2) ctx.setLineDash([3 * scale, 2 * scale]); else ctx.setLineDash([]);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return { texture, bounds: [x0, y0, x1, y1] };
}
