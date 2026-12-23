import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

// GeoHub-SI (geohub.gov.si) ne pošilja CORS glav, zato državne podatke vlečemo prek proxyja.
// Vsaka pot je omejena na točno eno storitev in na pričakovano obliko zahteve, proxy ni splošen.
const route = (pattern, servicePath) => ({
  target: 'https://geohub.gov.si',
  changeOrigin: true,
  bypass: req => (pattern.test(req.url) ? undefined : false),
  rewrite: path => path.replace(/^\/geohub-[a-z0-9]+/, servicePath)
});

const geohubProxy = {
  '/geohub-dof2023/': route(
    /^\/geohub-dof2023\/\d+\/\d+\/\d+$/,
    '/ags/rest/services/TEMELJNI_RASTRI/Poplavljena_obmocja_avgust_2023/MapServer/tile'
  ),
  '/geohub-lidar2325/': route(
    /^\/geohub-lidar2325\/\d+\/\d+\/\d+$/,
    '/ags/rest/services/TEMELJNE_KARTE/LIDAR202325CVAT/MapServer/tile'
  ),
  '/geohub-dmr1?': route(
    /^\/geohub-dmr1\?[\w%.,&=-]+$/,
    '/image/rest/services/TEMELJNI_RASTRI/DMR1/ImageServer/exportImage'
  )
};

export default defineConfig({
  // GitHub Pages streže iz podmape (/tiny-crna/): pot poda delovni tok prek BASE_PATH
  base: process.env.BASE_PATH || '/',
  server: { proxy: geohubProxy },
  preview: { proxy: geohubProxy },
  build: {
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        karta: fileURLToPath(new URL('./karta.html', import.meta.url))
      }
    }
  }
});
