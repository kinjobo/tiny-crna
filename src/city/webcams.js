// Javne spletne kamere v Črni: oznaka 📷 v prizoru, ob kliku živa slika v uradnem predvajalniku Windy
// (webcams.windy.com, namenjen vgradnji). Lega je približna (lokalni m: x proti vzhodu, y proti severu).
import * as THREE from 'three';

export const WEBCAMS = [
  {
    name: 'Kamera: smučišče Črna', windy: 1737036016, p: [-320, -235], lift: 8,
    about: 'Smučišče Črna na Koroškem (vlečnica)', source: 'whatsupcams.com prek Windy Webcams'
  },
  {
    name: 'Kamera DRSI: R2-425 v Črni', windy: 1746361135, p: [103, 455], lift: 8,
    about: 'Državna cesta R2-425 (Poljana–Šentvid), postajališče Rudarjevo; lega približna', source: 'DRSI (promet.si) prek Windy Webcams'
  }
];

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export function webcamLabels(terrain, elev0, card) {
  const open = cam => {
    card.innerHTML = `<button type="button" class="card-close" aria-label="Zapri">×</button>
      <strong>📷 ${esc(cam.name)}</strong>
      <span>${esc(cam.about)}</span>
      <iframe class="webcam" src="https://webcams.windy.com/webcams/public/embed/player/${cam.windy}/day" title="${esc(cam.name)}" loading="lazy" allowfullscreen></iframe>
      <span>Vir: ${esc(cam.source)} · <a href="https://www.windy.com/webcams/${cam.windy}" target="_blank" rel="noopener">odpri na Windy</a></span>`;
    card.classList.add('card-wide');
    card.querySelector('.card-close').addEventListener('click', () => { card.hidden = true; card.classList.remove('card-wide'); card.innerHTML = ''; });
    card.hidden = false;
  };
  return WEBCAMS.map(cam => ({
    text: cam.name, cls: 'poi', icon: '📷', priority: 58, maxDist: 5000,
    pos: new THREE.Vector3(cam.p[0], terrain.heightAt(cam.p[0], cam.p[1]) - elev0 + cam.lift, -cam.p[1]),
    onClick: () => open(cam)
  }));
}
