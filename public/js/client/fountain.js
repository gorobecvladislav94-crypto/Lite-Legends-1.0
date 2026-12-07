// Фонтан: каменная чаша с водой, колонна, брызги и светящееся кольцо зоны лечения/магазина (радиус FOUNTAIN_R). Только картинка.
import * as THREE from 'three';
import { FOUNTAIN_R } from '../shared/constants.js';

export function createFountain(scene, x, z, team) {
  const light = team !== 'dark', g = new THREE.Group(); g.position.set(x, 0, z);
  const stone = new THREE.MeshStandardMaterial({ color: light ? 0xd9d3c5 : 0x4b4752, roughness: 0.85, metalness: 0.05 });
  const waterCol = light ? 0x4fb8ff : 0xa05cff, glowCol = light ? 0x7fd6ff : 0xc08bff;
  const water = new THREE.MeshStandardMaterial({ color: waterCol, emissive: waterCol, emissiveIntensity: 1.4, transparent: true, opacity: 0.88, roughness: 0.15 });
  const add = (geo, mat, y) => { const m = new THREE.Mesh(geo, mat); m.position.y = y; m.castShadow = m.receiveShadow = true; g.add(m); return m; };
  add(new THREE.CylinderGeometry(2.3, 2.5, 0.36, 36), stone, 0.18);
  const rim = add(new THREE.TorusGeometry(2.1, 0.22, 10, 36), stone, 0.42); rim.rotation.x = Math.PI / 2;
  add(new THREE.CylinderGeometry(1.95, 1.95, 0.1, 36), water, 0.34);
  add(new THREE.CylinderGeometry(0.3, 0.45, 1.5, 14), stone, 1.0);
  add(new THREE.CylinderGeometry(1.0, 0.45, 0.26, 20), stone, 1.78);
  add(new THREE.CylinderGeometry(0.85, 0.85, 0.08, 20), water, 1.9);
  const orb = add(new THREE.SphereGeometry(0.34, 16, 12), water, 2.35);
  const ring = new THREE.Mesh(new THREE.RingGeometry(FOUNTAIN_R - 0.14, FOUNTAIN_R, 72), new THREE.MeshBasicMaterial({ color: glowCol, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.07; g.add(ring);
  const disc = new THREE.Mesh(new THREE.CircleGeometry(FOUNTAIN_R, 56), new THREE.MeshBasicMaterial({ color: glowCol, transparent: true, opacity: 0.09, depthWrite: false, blending: THREE.AdditiveBlending }));
  disc.rotation.x = -Math.PI / 2; disc.position.y = 0.06; g.add(disc);
  const N = 44, ph = Array.from({ length: N }, () => Math.random()), an = Array.from({ length: N }, () => Math.random() * 6.28);
  const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
  const drops = new THREE.Points(pg, new THREE.PointsMaterial({ color: glowCol, size: 0.14, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending })); drops.frustumCulled = false; g.add(drops);
  const lamp = new THREE.PointLight(waterCol, 2.2, 14); lamp.position.y = 2.6; g.add(lamp);
  scene.add(g);
  let t = Math.random() * 10;
  return {
    update(dt) {
      t += dt; orb.position.y = 2.35 + Math.sin(t * 2) * 0.08; ring.material.opacity = 0.4 + 0.15 * Math.sin(t * 2.2); water.emissiveIntensity = 1.2 + 0.4 * Math.sin(t * 3);
      const p = pg.attributes.position;
      for (let i = 0; i < N; i++) { const u = (t * 0.7 + ph[i]) % 1, r = u * 1.7; p.setXYZ(i, Math.cos(an[i]) * r, Math.max(0.4, 2.2 + 2.6 * u - 4.4 * u * u), Math.sin(an[i]) * r); }
      p.needsUpdate = true;
    },
    dispose() { scene.remove(g); g.traverse(o => { o.geometry && o.geometry.dispose(); }); }
  };
}
