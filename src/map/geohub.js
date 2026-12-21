// Državni prostorski podatki z GeoHub-SI (geohub.gov.si):
//  - dof2023://   letalski posnetki po poplavah avgusta 2023 (Direkcija RS za vode), ~26 cm/px
//  - lidar2325:// prikaz reliefa iz lidarskega snemanja 2023–2025 (GURS, ZRC SAZU), 0,5 m model
//  - dmr1://      digitalni model reliefa DMR1 (GURS, lidar), 1 m, kot Terrarium ploščice za 3D teren
//
// Ploščice posnetkov so na strežniku samo v D96/TM (EPSG:3794), MapLibre pa zna samo Web Mercator,
// zato jih sproti preslikamo. DMR1 strežnik preslika sam (exportImage z imageSR=3857).
// GeoHub ne pošilja CORS glav, zato gredo vse zahteve prek Vite proxyja (glej vite.config.js).

export const GEOHUB_BOUNDS = [13.3, 45.35, 16.7, 46.95];

export const GEOHUB_RASTERS = {
  dof2023: {
    base: '/geohub-dof2023',
    attribution: 'Letalski posnetki po poplavah 2023: <a href="https://geohub.gov.si/">Direkcija RS za vode, GeoHub-SI</a>'
  },
  lidar2325: {
    base: '/geohub-lidar2325',
    attribution: 'Lidar 2023–2025: <a href="https://geohub.gov.si/">GURS, ZRC SAZU</a>'
  }
};

export const DMR_ATTRIBUTION = 'Relief DMR1: <a href="https://geohub.gov.si/">GURS</a>; zunaj Slovenije <a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md">Mapzen Terrain Tiles</a>';

const DMR_BASE = '/geohub-dmr1';
const TERRARIUM_FALLBACK = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium';
const FALLBACK_MAXZOOM = 15;

const ORIGIN_X = -5122600;
const ORIGIN_Y = 5001100;
const TILE = 256;
const MAX_LEVEL = 19; // najgloblji predpomnjeni nivo na strežniku (~26 cm/px)
const RES0 = 138718.1441029549;
const levelRes = level => RES0 / 2 ** level;

// D96/TM (EPSG:3794): prečni Mercator, GRS80, lon0 = 15°, k0 = 0.9999. Krügerjeva vrsta (natančnost < 1 mm).
const A_AXIS = 6378137;
const FLAT = 1 / 298.257222101;
const N = FLAT / (2 - FLAT);
const RECT_A = A_AXIS / (1 + N) * (1 + N * N / 4 + N ** 4 / 64);
const ALPHA = [N / 2 - 2 * N * N / 3 + 5 * N ** 3 / 16, 13 * N * N / 48 - 3 * N ** 3 / 5, 61 * N ** 3 / 240];
const K0 = 0.9999;
const LON0 = 15 * Math.PI / 180;
const E_FACTOR = 2 * Math.sqrt(N) / (1 + N);

export function toD96TM(lng, lat) {
  const phi = lat * Math.PI / 180;
  const dLon = lng * Math.PI / 180 - LON0;
  const sinPhi = Math.sin(phi);
  const t = Math.sinh(Math.atanh(sinPhi) - E_FACTOR * Math.atanh(E_FACTOR * sinPhi));
  const xi0 = Math.atan2(t, Math.cos(dLon));
  const eta0 = Math.atanh(Math.sin(dLon) / Math.sqrt(1 + t * t));
  let xi = xi0;
  let eta = eta0;
  for (let j = 1; j <= 3; j++) {
    xi += ALPHA[j - 1] * Math.sin(2 * j * xi0) * Math.cosh(2 * j * eta0);
    eta += ALPHA[j - 1] * Math.cos(2 * j * xi0) * Math.sinh(2 * j * eta0);
  }
  return [500000 + K0 * RECT_A * eta, -5000000 + K0 * RECT_A * xi];
}

function mercatorToLngLat(z, fx, fy) {
  const scale = 2 ** z;
  const lng = fx / scale * 360 - 180;
  const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * fy / scale))) * 180 / Math.PI;
  return [lng, lat];
}

function parseTileUrl(url) {
  const [z, x, y] = url.replace(/^[a-z0-9]+:\/\//, '').split('/').map(Number);
  return { z, x, y };
}

let emptyTile;
async function getEmptyTile() {
  if (!emptyTile) {
    const canvas = new OffscreenCanvas(1, 1);
    canvas.getContext('2d');
    emptyTile = await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer();
  }
  return emptyTile.slice(0);
}

async function fetchBitmap(url, signal) {
  const response = await fetch(url, { signal });
  if (!response.ok) return null;
  const blob = await response.blob();
  if (!blob.type.startsWith('image/')) return null;
  return createImageBitmap(blob);
}

// Nalagalnik za protokol MapLibre, ki ploščice D96/TM storitve preslika v Web Mercator.
export function createD96RasterLoader(base) {
  return async function loadTile(params, abortController) {
    const { z, x, y } = parseTileUrl(params.url);

    // Mreža 17×17 točk čez ploščico: D96/TM koordinate vmes interpoliramo bilinearno.
    const GRID = 16;
    const STEP = TILE / GRID;
    const gx = new Float64Array((GRID + 1) ** 2);
    const gy = new Float64Array((GRID + 1) ** 2);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let j = 0; j <= GRID; j++) {
      for (let i = 0; i <= GRID; i++) {
        const [lng, lat] = mercatorToLngLat(z, x + i / GRID, y + j / GRID);
        const [e, n] = toD96TM(lng, lat);
        const k = j * (GRID + 1) + i;
        gx[k] = e; gy[k] = n;
        if (e < minX) minX = e; if (e > maxX) maxX = e;
        if (n < minY) minY = n; if (n > maxY) maxY = n;
      }
    }

    // Najgrobejši nivo, ki je vsaj tako oster kot izhodna ploščica.
    const groundRes = Math.max(maxX - minX, maxY - minY) / TILE;
    let level = 0;
    while (level < MAX_LEVEL && levelRes(level) > groundRes) level++;
    const res = levelRes(level);
    const span = res * TILE;
    // en izvorni piksel rezerve na vsako stran, da ima bilinearno vzorčenje na robu sosede
    minX -= res; maxX += res; minY -= res; maxY += res;
    const col0 = Math.floor((minX - ORIGIN_X) / span);
    const col1 = Math.floor((maxX - ORIGIN_X) / span);
    const row0 = Math.floor((ORIGIN_Y - maxY) / span);
    const row1 = Math.floor((ORIGIN_Y - minY) / span);
    const cols = col1 - col0 + 1;
    const rows = row1 - row0 + 1;
    if (cols * rows > 16) return { data: await getEmptyTile() };

    const mosaic = new OffscreenCanvas(cols * TILE, rows * TILE);
    const mctx = mosaic.getContext('2d', { willReadFrequently: true });
    const jobs = [];
    for (let r = row0; r <= row1; r++) {
      for (let c = col0; c <= col1; c++) {
        jobs.push(fetchBitmap(`${base}/${level}/${r}/${c}`, abortController.signal)
          .then(bitmap => {
            if (!bitmap) return false;
            mctx.drawImage(bitmap, (c - col0) * TILE, (r - row0) * TILE);
            bitmap.close();
            return true;
          })
          .catch(error => {
            if (error.name === 'AbortError') throw error;
            return false;
          }));
      }
    }
    const loaded = await Promise.all(jobs);
    if (!loaded.some(Boolean)) return { data: await getEmptyTile() };

    const src = mctx.getImageData(0, 0, mosaic.width, mosaic.height);
    const sw = src.width, sh = src.height, sd = src.data;
    const out = new ImageData(TILE, TILE);
    const od = out.data;
    const offX = ORIGIN_X + col0 * span;
    const offY = ORIGIN_Y - row0 * span;

    for (let py = 0; py < TILE; py++) {
      const gj = Math.min(Math.floor(py / STEP), GRID - 1);
      const fy = (py + 0.5) / STEP - gj;
      for (let px = 0; px < TILE; px++) {
        const gi = Math.min(Math.floor(px / STEP), GRID - 1);
        const fx = (px + 0.5) / STEP - gi;
        const k00 = gj * (GRID + 1) + gi, k10 = k00 + 1, k01 = k00 + GRID + 1, k11 = k01 + 1;
        const e = (gx[k00] * (1 - fx) + gx[k10] * fx) * (1 - fy) + (gx[k01] * (1 - fx) + gx[k11] * fx) * fy;
        const n = (gy[k00] * (1 - fx) + gy[k10] * fx) * (1 - fy) + (gy[k01] * (1 - fx) + gy[k11] * fx) * fy;
        // bilinearno vzorčenje izvornega mozaika
        const sx = (e - offX) / res - 0.5;
        const sy = (offY - n) / res - 0.5;
        const x0 = Math.floor(sx), y0 = Math.floor(sy);
        if (x0 < 0 || y0 < 0 || x0 + 1 >= sw || y0 + 1 >= sh) continue;
        const ax = sx - x0, ay = sy - y0;
        const i00 = (y0 * sw + x0) * 4, i10 = i00 + 4, i01 = i00 + sw * 4, i11 = i01 + 4;
        if (sd[i00 + 3] === 0 || sd[i10 + 3] === 0 || sd[i01 + 3] === 0 || sd[i11 + 3] === 0) continue;
        const o = (py * TILE + px) * 4;
        for (let ch = 0; ch < 3; ch++) {
          od[o + ch] = (sd[i00 + ch] * (1 - ax) + sd[i10 + ch] * ax) * (1 - ay) + (sd[i01 + ch] * (1 - ax) + sd[i11 + ch] * ax) * ay;
        }
        od[o + 3] = 255;
      }
    }

    const canvas = new OffscreenCanvas(TILE, TILE);
    canvas.getContext('2d').putImageData(out, 0, 0);
    const blob = await canvas.convertToBlob({ type: 'image/webp', quality: 0.92 });
    return { data: await blob.arrayBuffer() };
  };
}

// --- DMR1 (1 m lidarski model reliefa) kot Terrarium ploščice ---------------------------------

const NODATA = -9999;

function tileBounds3857(z, x, y) {
  const size = 2 * Math.PI * A_AXIS / 2 ** z;
  const minX = -Math.PI * A_AXIS + x * size;
  const maxY = Math.PI * A_AXIS - y * size;
  return [minX, maxY - size, minX + size, maxY];
}

async function fetchDmr(z, x, y, signal) {
  const params = new URLSearchParams({
    bbox: tileBounds3857(z, x, y).join(','),
    bboxSR: '3857',
    imageSR: '3857',
    size: `${TILE},${TILE}`,
    format: 'bsq',
    pixelType: 'F32',
    noData: String(NODATA),
    interpolation: 'RSP_BilinearInterpolation',
    f: 'image'
  });
  const response = await fetch(`${DMR_BASE}?${params}`, { signal });
  if (!response.ok) return null;
  const buffer = await response.arrayBuffer();
  if (buffer.byteLength < TILE * TILE * 4) return null;
  // Za vrednostmi sledi še bitna maska veljavnosti; NoData že dobimo kot -9999.
  return new Float32Array(buffer, 0, TILE * TILE);
}

// Višine zunaj Slovenije (DMR1 tam nima podatkov) vzamemo iz javnih Terrarium ploščic.
async function fetchFallbackHeights(z, x, y, signal) {
  const fz = Math.min(z, FALLBACK_MAXZOOM);
  const scale = 2 ** (z - fz);
  const fx = Math.floor(x / scale), fy = Math.floor(y / scale);
  const bitmap = await fetchBitmap(`${TERRARIUM_FALLBACK}/${fz}/${fx}/${fy}.png`, signal).catch(error => {
    if (error.name === 'AbortError') throw error;
    return null;
  });
  if (!bitmap) return null;
  const canvas = new OffscreenCanvas(TILE, TILE);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const part = TILE / scale;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(bitmap, (x - fx * scale) * part, (y - fy * scale) * part, part, part, 0, 0, TILE, TILE);
  bitmap.close();
  const data = ctx.getImageData(0, 0, TILE, TILE).data;
  const heights = new Float32Array(TILE * TILE);
  for (let i = 0; i < heights.length; i++) {
    heights[i] = data[i * 4] * 256 + data[i * 4 + 1] + data[i * 4 + 2] / 256 - 32768;
  }
  return heights;
}

export async function loadDmrTile(params, abortController) {
  const { z, x, y } = parseTileUrl(params.url);
  const signal = abortController.signal;
  let heights = await fetchDmr(z, x, y, signal).catch(error => {
    if (error.name === 'AbortError') throw error;
    return null;
  });
  const missing = !heights || heights.some(h => !(h > NODATA + 1));
  if (missing) {
    const fallback = await fetchFallbackHeights(z, x, y, signal);
    if (!heights) heights = fallback || new Float32Array(TILE * TILE);
    else if (fallback) heights = heights.map((h, i) => (h > NODATA + 1 ? h : fallback[i]));
    else heights = heights.map(h => (h > NODATA + 1 ? h : 0));
  }

  const out = new ImageData(TILE, TILE);
  const od = out.data;
  for (let i = 0; i < heights.length; i++) {
    const v = Math.max(0, Math.min(65535.99, heights[i] + 32768));
    od[i * 4] = Math.floor(v / 256);
    od[i * 4 + 1] = Math.floor(v) % 256;
    od[i * 4 + 2] = Math.floor((v - Math.floor(v)) * 256);
    od[i * 4 + 3] = 255;
  }
  const canvas = new OffscreenCanvas(TILE, TILE);
  canvas.getContext('2d').putImageData(out, 0, 0);
  const blob = await canvas.convertToBlob({ type: 'image/png' });
  return { data: await blob.arrayBuffer() };
}
