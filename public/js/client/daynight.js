// День и ночь: смена каждые 5 минут (свет и дальность обзора).
import * as THREE from 'three';
import { DAY_LENGTH, VISION_DAY, VISION_NIGHT } from '../shared/constants.js';
import { $ } from './util.js';

const DAY = { hemi: new THREE.Color(0xa8c4e4), sun: new THREE.Color(0xfff0d8), bg: new THREE.Color(0x4a6d92) };
const NIGHT = { hemi: new THREE.Color(0x8ea2d8), sun: new THREE.Color(0xb8c8ff), bg: new THREE.Color(0x1c2846) };

export function createDayNight(G) {
  let nightK = 0;
  return {
    update(dt) {
      const { hemi, sun, scene, renderer, fow, gameTime } = G;
      const prep = G.matchMode && G.prep > 0 && G.pre <= 0;
      const night = prep || (Math.floor(gameTime / DAY_LENGTH) % 2 === 1);
      nightK += Math.max(-dt / 8, Math.min(dt / 8, (night ? 1 : 0) - nightK));
      G.nightK = nightK;
      hemi.intensity = 1.15 - 0.4 * nightK; hemi.color.copy(DAY.hemi).lerp(NIGHT.hemi, nightK);
      sun.intensity = 2.6 - 1.2 * nightK; sun.color.copy(DAY.sun).lerp(NIGHT.sun, nightK);
      scene.background.copy(DAY.bg).lerp(NIGHT.bg, nightK); scene.fog.color.copy(scene.background);
      renderer.toneMappingExposure = 1.15 - 0.05 * nightK;
      fow.setVision(VISION_DAY - (VISION_DAY - VISION_NIGHT) * nightK);
      if (prep) { $('g-dn').textContent = '🌙 Подготовка'; return; }
      const left = Math.ceil(DAY_LENGTH - (gameTime % DAY_LENGTH)), m = Math.floor(left / 60), s = left % 60;
      $('g-dn').textContent = (night ? '🌙 Ночь ' : '☀ День ') + m + ':' + (s < 10 ? '0' : '') + s;
    }
  };
}
