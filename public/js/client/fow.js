// Туман войны: всё дальше радиуса обзора героя затемнено, деревья и камни отбрасывают «тень».
import * as THREE from 'three';
import { settings } from './config.js';
import { U, VISION_DAY } from '../shared/constants.js';

const FOW_N = 720; // лучей для видимости

export function createFow(obstacles) {
  let visionNow = VISION_DAY;
  const raysData = new Float32Array(FOW_N).fill(VISION_DAY * U);
  const raysTex = new THREE.DataTexture(raysData, FOW_N, 1, THREE.RedFormat, THREE.FloatType);
  raysTex.minFilter = raysTex.magFilter = THREE.NearestFilter; raysTex.needsUpdate = true;
  // Общий обзор союзников (герои, крипы, башни): низкоразрешённая карта видимости, круги без учёта деревьев
  const SN = 192; const sharedData = new Uint8Array(SN * SN);
  const sharedTex = new THREE.DataTexture(sharedData, SN, SN, THREE.RedFormat, THREE.UnsignedByteType);
  sharedTex.minFilter = sharedTex.magFilter = THREE.LinearFilter; sharedTex.needsUpdate = true;
  let sharedHalf = 0, sharedOn = false;
  const fow = { shared: { value: sharedTex }, sharedHalf: { value: 90 }, sharedOn: { value: 0 }, hero: { value: new THREE.Vector2(0, 9) }, vis: { value: VISION_DAY * U }, soft: { value: 3 }, dark: { value: 0.4 }, rays: { value: raysTex } };

  // Подмешивает затемнение в шейдер материала
  function applyFow(mat) {
    mat.onBeforeCompile = sh => {
      sh.uniforms.uFowShared = fow.shared; sh.uniforms.uFowSharedHalf = fow.sharedHalf; sh.uniforms.uFowSharedOn = fow.sharedOn; sh.uniforms.uFowHero = fow.hero; sh.uniforms.uFowVis = fow.vis;
      sh.uniforms.uFowSoft = fow.soft; sh.uniforms.uFowDark = fow.dark; sh.uniforms.uFowRays = fow.rays;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vFowPos;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n#ifdef USE_INSTANCING\nvFowPos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;\n#else\nvFowPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\n#endif');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vFowPos;\nuniform vec2 uFowHero;\nuniform float uFowVis;\nuniform float uFowSoft;\nuniform float uFowDark;\nuniform sampler2D uFowRays;\nuniform sampler2D uFowShared;\nuniform float uFowSharedHalf;\nuniform float uFowSharedOn;')
        .replace('#include <dithering_fragment>', '#include <dithering_fragment>\n' +
          'vec2 fowV = vFowPos.xz - uFowHero;\n' +
          'float fowD = length(fowV);\n' +
          'float fowF = (atan(fowV.y, fowV.x) / 6.2831853 + 0.5) * 720.0;\n' +
          'float fowI = floor(fowF);\n' +
          'float fowA = texture2D(uFowRays, vec2((mod(fowI, 720.0) + 0.5) / 720.0, 0.5)).r;\n' +
          'float fowB = texture2D(uFowRays, vec2((mod(fowI + 1.0, 720.0) + 0.5) / 720.0, 0.5)).r;\n' +
          'float fowLim = mix(fowA, fowB, fowF - fowI);\n' +
          'float fowS = fowLim >= uFowVis - 0.01 ? uFowSoft : 0.6;\n' +
          'float fowK = 1.0 - smoothstep(fowLim - fowS, fowLim, fowD);\n' +
          'vec2 fowUv = vFowPos.xz / (2.0 * uFowSharedHalf) + 0.5;\n' +
          'float fowSh = uFowSharedOn * texture2D(uFowShared, fowUv).r;\n' +
          'fowK = max(fowK, fowSh);\n' +
          'gl_FragColor.rgb *= mix(uFowDark, 1.0, fowK);');
    };
    mat.customProgramCacheKey = () => 'fow4';
    mat.needsUpdate = true;
    return mat;
  }

  // Видимость: лучи от героя, препятствия отбрасывают «тень»
  function update(hero) {
    fow.dark.value = typeof settings.fowDark === 'number' ? settings.fowDark : 0.4;   // яркость в тумане (настройки → Игра)
    fow.hero.value.set(hero.pos.x, hero.pos.z);
    const R = visionNow * U, hx = hero.pos.x, hz = hero.pos.z;
    const near = obstacles.filter(o => !o.dummy && Math.abs(o.x - hx) < R + 4 && Math.abs(o.z - hz) < R + 4);   // только близкие (на большой карте их тысячи)
    for (let i = 0; i < FOW_N; i++) {
      const a = ((i + 0.5) / FOW_N) * Math.PI * 2 - Math.PI, dx = Math.cos(a), dz = Math.sin(a);
      let lim = R;
      for (const o of near) {
        const ox = o.x - hx, oz = o.z - hz, tca = ox * dx + oz * dz;
        if (tca <= 0 || tca > R + o.r * 2) continue;
        const rb = o.r * 1.3, d2 = ox * ox + oz * oz - tca * tca;
        if (d2 >= rb * rb) continue;
        const t0 = tca - Math.sqrt(rb * rb - d2);
        if (t0 > 0) lim = Math.min(lim, t0 + o.r * 1.6);
      }
      raysData[i] = lim;
    }
    raysTex.needsUpdate = true;
  }
  // sources: [{x,z,r}] — союзные источники обзора (в мировых единицах)
  function setShared(sources, half) {
    sharedHalf = half; fow.sharedHalf.value = half; fow.sharedOn.value = 1; sharedOn = true;
    sharedData.fill(0); const cs = (2 * half) / SN;
    for (const s of sources) {
      const x0 = Math.max(0, Math.floor((s.x - s.r + half) / cs)), x1 = Math.min(SN - 1, Math.ceil((s.x + s.r + half) / cs));
      const z0 = Math.max(0, Math.floor((s.z - s.r + half) / cs)), z1 = Math.min(SN - 1, Math.ceil((s.z + s.r + half) / cs));
      for (let j = z0; j <= z1; j++) for (let i = x0; i <= x1; i++) {
        const d = Math.hypot((i + 0.5) * cs - half - s.x, (j + 0.5) * cs - half - s.z);
        const v = Math.max(0, Math.min(1, (s.r - d) / 1.5)) * 255; if (v > sharedData[j * SN + i]) sharedData[j * SN + i] = v;
      }
    }
    sharedTex.needsUpdate = true;
  }
  function sharedSees(x, z) {
    if (!sharedOn) return false;
    const cs = (2 * sharedHalf) / SN, i = Math.floor((x + sharedHalf) / cs), j = Math.floor((z + sharedHalf) / cs);
    return i >= 0 && j >= 0 && i < SN && j < SN && sharedData[j * SN + i] > 127;
  }
  function canSee(hero, x, z) {
    if (sharedSees(x, z)) return true;
    const dx = x - hero.pos.x, dz = z - hero.pos.z, d = Math.hypot(dx, dz);
    if (d < 0.6) return true;
    const i = Math.floor((Math.atan2(dz, dx) / (Math.PI * 2) + 0.5) * FOW_N) % FOW_N;
    return d - 0.6 <= raysData[i];
  }
  function setVision(v) { visionNow = v; fow.vis.value = v * U; }
  function vision() { return visionNow; }
  return { applyFow, update, canSee, setVision, setShared, sharedSees, vision };
}
