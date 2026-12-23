// Padavine (dež, sneg) in snežna odeja.
// Delci so ovita mreža v škatli okoli pogleda; fazo premika sproti seštevamo na CPE.
import * as THREE from 'three';

const RAIN_COUNT = 14000;
const tmpCenter = new THREE.Vector3();
const SNOW_COUNT = 16000;

const common = /* glsl */`
uniform vec3 uCenter;
uniform vec3 uSize;
uniform float uTime;
uniform vec3 uOffset;
uniform float uSpeed;
uniform vec2 uWind;
attribute vec3 aBase;
vec3 wrapped(vec3 base) {
  vec3 p = fract(base + uOffset);
  return uCenter + (p - 0.5) * uSize;
}`;

function rainMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false,
    uniforms: {
      uCenter: { value: new THREE.Vector3() }, uSize: { value: new THREE.Vector3(400, 300, 400) },
      uTime: { value: 0 }, uOffset: { value: new THREE.Vector3() }, uSpeed: { value: 70 }, uWind: { value: new THREE.Vector2(3, 1) },
      uLen: { value: 4 }, uOpacity: { value: 0 }, uLight: { value: 1 }
    },
    vertexShader: `${common}
attribute float aEnd;
uniform float uLen;
varying float vEnd;
void main() {
  vec3 p = wrapped(aBase);
  // curek: zgornji konec je za dolžino curka više in malo proti vetru
  vec3 dir = normalize(vec3(uWind.x, -uSpeed, uWind.y));
  p -= dir * uLen * aEnd;
  vEnd = aEnd;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`,
    fragmentShader: `
uniform float uOpacity;
uniform float uLight;
varying float vEnd;
void main() {
  gl_FragColor = vec4(mix(vec3(0.35, 0.42, 0.5), vec3(0.82, 0.88, 0.95), uLight), uOpacity * (0.25 + 0.75 * vEnd));
}`
  });
}

function snowMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false,
    uniforms: {
      uCenter: { value: new THREE.Vector3() }, uSize: { value: new THREE.Vector3(400, 300, 400) },
      uTime: { value: 0 }, uOffset: { value: new THREE.Vector3() }, uSpeed: { value: 6 }, uWind: { value: new THREE.Vector2(1, 0.5) },
      uPx: { value: 300 }, uFlake: { value: 0.5 }, uOpacity: { value: 0 }, uLight: { value: 1 }
    },
    vertexShader: `${common}
uniform float uPx;
uniform float uFlake;
void main() {
  vec3 p = wrapped(aBase);
  // rahlo zibanje kosmičev
  float ph = aBase.x * 61.0 + aBase.z * 17.0;
  p.x += sin(uTime * 0.9 + ph) * uSize.x * 0.004;
  p.z += cos(uTime * 0.7 + ph * 1.3) * uSize.z * 0.004;
  vec4 mv = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(uPx * uFlake / -mv.z, 1.5, 9.0);
}`,
    fragmentShader: `
uniform float uOpacity;
uniform float uLight;
void main() {
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5) discard;
  float a = 1.0 - smoothstep(0.15, 0.5, d);
  gl_FragColor = vec4(mix(vec3(0.55, 0.6, 0.7), vec3(1.0), uLight), a * uOpacity);
}`
  });
}

export function createPrecipitation() {
  const group = new THREE.Group();
  group.name = 'precipitation';
  group.frustumCulled = false;

  const rainGeo = new THREE.BufferGeometry();
  const rb = new Float32Array(RAIN_COUNT * 2 * 3), re = new Float32Array(RAIN_COUNT * 2);
  for (let i = 0; i < RAIN_COUNT; i++) {
    const x = Math.random(), y = Math.random(), z = Math.random();
    rb.set([x, y, z, x, y, z], i * 6);
    re[i * 2] = 0; re[i * 2 + 1] = 1;
  }
  rainGeo.setAttribute('aBase', new THREE.BufferAttribute(rb, 3));
  rainGeo.setAttribute('aEnd', new THREE.BufferAttribute(re, 1));
  rainGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(RAIN_COUNT * 2 * 3), 3));
  const rain = new THREE.LineSegments(rainGeo, rainMaterial());
  rain.frustumCulled = false;
  rain.renderOrder = 5;

  const snowGeo = new THREE.BufferGeometry();
  const sb = new Float32Array(SNOW_COUNT * 3);
  for (let i = 0; i < sb.length; i++) sb[i] = Math.random();
  snowGeo.setAttribute('aBase', new THREE.BufferAttribute(sb, 3));
  snowGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SNOW_COUNT * 3), 3));
  const snow = new THREE.Points(snowGeo, snowMaterial());
  snow.frustumCulled = false;
  snow.renderOrder = 5;

  group.add(rain, snow);
  let rainAmt = 0, snowAmt = 0;

  group.userData = {
    // mode: { rain: 0..1, snow: 0..1, wind: km/h }, light: 0..1 (dan)
    update(seconds, camera, target, mode, light, dt) {
      // mehko prehajanje med stanji
      const k = Math.min(1, dt * 0.8);
      rainAmt += (mode.rain - rainAmt) * k;
      snowAmt += (mode.snow - snowAmt) * k;
      rain.visible = rainAmt > 0.01;
      snow.visible = snowAmt > 0.01;
      if (!rain.visible && !snow.visible) return;

      // škatla med kamero in tarčo, velikost glede na oddaljenost
      const dist = camera.position.distanceTo(target);
      const w = THREE.MathUtils.clamp(dist * 1.1, 120, 2600), h = THREE.MathUtils.clamp(dist * 0.9, 100, 2200);
      const center = tmpCenter.lerpVectors(target, camera.position, 0.35);
      const wind = (mode.wind || 5) / 3.6; // m/s
      const scale = w / 400; // pri večji škatli daljši curki in večji kosmiči, da ostanejo vidni
      for (const [obj, amt, speed] of [[rain, rainAmt, 70], [snow, snowAmt, 6]]) {
        const u = obj.material.uniforms;
        u.uCenter.value.copy(center);
        u.uSize.value.set(w, h, w);
        u.uTime.value = seconds;
        u.uSpeed.value = speed * Math.max(1, scale * 0.6);
        u.uWind.value.set(wind * Math.max(1, scale * 0.6), wind * 0.4 * Math.max(1, scale * 0.6));
        // Normalizirana faza ostane ob spremembi velikosti; hitrost vpliva le na novi korak.
        const offset = u.uOffset.value;
        offset.x = THREE.MathUtils.euclideanModulo(offset.x + u.uWind.value.x * dt / w, 1);
        offset.y = THREE.MathUtils.euclideanModulo(offset.y - u.uSpeed.value * dt / h, 1);
        offset.z = THREE.MathUtils.euclideanModulo(offset.z + u.uWind.value.y * dt / w, 1);
        u.uOpacity.value = amt;
        u.uLight.value = light;
      }
      rain.material.uniforms.uLen.value = 4 * Math.max(1, scale * 0.7);
      snow.material.uniforms.uPx.value = window.innerHeight * 1.2;
      snow.material.uniforms.uFlake.value = 0.45 * Math.max(1, scale * 0.6);
      // gostota: pri šibkih padavinah izrišemo le del delcev
      rain.geometry.setDrawRange(0, Math.ceil(RAIN_COUNT * 2 * Math.min(1, 0.25 + rainAmt * 0.75) / 2) * 2);
      snow.geometry.setDrawRange(0, Math.ceil(SNOW_COUNT * Math.min(1, 0.25 + snowAmt * 0.75)));
    }
  };
  return group;
}

// Snežna odeja: navzgor obrnjene ploskve (strehe, tla, krošnje) postanejo bele glede na uSnow (0..1).
// opts: lo/hi – prag naklona (0 navpično, 1 vodoravno); ground: voda ostane, ceste so splužene
export function addSnowCover(material, uSnow, tag, { lo = 0.45, hi = 0.8, ground = false } = {}) {
  const prev = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    if (prev) prev.call(material, shader, renderer);
    shader.uniforms.uSnow = uSnow;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vSnowUp;')
      .replace('#include <defaultnormal_vertex>', '#include <defaultnormal_vertex>\nvSnowUp = normalize(transpose(mat3(viewMatrix)) * transformedNormal).y;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uSnow;\nvarying float vSnowUp;')
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  float up = smoothstep(${lo.toFixed(2)}, ${hi.toFixed(2)}, vSnowUp);
  vec3 c = diffuseColor.rgb;
  float keep = 0.0;
  ${ground ? `
  // voda (izrazito modra) ostane, svetle tople ceste iz talne palete so splužene
  keep = smoothstep(0.06, 0.16, c.b - max(c.r, c.g));
  // ceste so svetlejše od sivih območij (naselje, industrija, parkirišča: R <= 0,72 linearno), ki jih sneg pokrije
  float road = smoothstep(0.74, 0.82, c.r) * step(c.g, c.r) * step(c.b, c.g);
  keep = max(keep, 0.55 * road);` : ''}
  diffuseColor.rgb = mix(c, vec3(0.93, 0.95, 0.98), uSnow * up * 0.92 * (1.0 - keep));
}`);
  };
  material.customProgramCacheKey = () => `snow-${tag}`;
  material.needsUpdate = true;
}

// Weather code (WMO) -> jakost dežja/snega
export function precipFromCode(code) {
  const rain = { 51: 0.25, 53: 0.4, 55: 0.55, 56: 0.35, 57: 0.5, 61: 0.45, 63: 0.7, 65: 1, 66: 0.5, 67: 0.85, 80: 0.5, 81: 0.75, 82: 1, 95: 0.9, 96: 1, 99: 1 };
  const snow = { 71: 0.4, 73: 0.7, 75: 1, 77: 0.3, 85: 0.6, 86: 1 };
  return { rain: rain[code] || 0, snow: snow[code] || 0, storm: code >= 95 };
}
