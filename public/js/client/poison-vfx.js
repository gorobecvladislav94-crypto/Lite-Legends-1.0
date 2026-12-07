// Визуал яда «Метки души» (Sans): фиолетовый оттенок модели и ядовитые фиолетовые частицы, поднимающиеся от существа.
// Один общий менеджер на сцену: poison.update(dt) вызывается раз в кадр, а каждое существо отмечается через poison.mark(key, pos, actor, on, show).
import * as THREE from 'three';

const COLS = [0xb050ff, 0x8a2be2, 0xd070ff, 0x6a1fb5];
const geo = new THREE.SphereGeometry(0.07, 6, 6);
const MAXP = 160;

export function createPoisonVfx(scene) {
  const parts = [];   // { m, v, t, life }
  const units = new Map();   // key -> { acc, tinted, seen }
  let frame = 0;
  const kill = i => { const p = parts[i]; scene.remove(p.m); p.m.material.dispose(); parts.splice(i, 1); };
  return {
    // on — существо отравлено, show — оно сейчас видно (туман/жив); actor — модель (setTint) или null
    mark(key, pos, actor, on, show, dt) {
      let u = units.get(key); if (!u) { u = { acc: 0, tinted: false }; units.set(key, u); }
      u.frame = frame;
      const want = !!(on && show);
      if (actor && actor.setTint && want !== u.tinted) { actor.setTint(want ? 0x9b30ff : null); u.tinted = want; }
      if (!want) return;
      u.acc += dt * 14;
      while (u.acc >= 1 && parts.length < MAXP) {
        u.acc -= 1;
        const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: COLS[(Math.random() * COLS.length) | 0], transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending }));
        const a = Math.random() * Math.PI * 2, r = 0.2 + Math.random() * 0.45;
        m.position.set(pos.x + Math.cos(a) * r, 0.2 + Math.random() * 1.6, pos.z + Math.sin(a) * r);
        m.scale.setScalar(0.7 + Math.random() * 1.1);
        scene.add(m); parts.push({ m, v: new THREE.Vector3((Math.random() - 0.5) * 0.3, 0.7 + Math.random() * 0.8, (Math.random() - 0.5) * 0.3), t: 0, life: 0.8 + Math.random() * 0.6 });
      }
      u.acc = Math.min(u.acc, 2);
    },
    update(dt) {
      frame++;
      for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i]; p.t += dt; p.m.position.addScaledVector(p.v, dt); p.m.material.opacity = 0.9 * Math.max(0, 1 - p.t / p.life);
        if (p.t >= p.life) kill(i);
      }
    },
    dispose() { for (let i = parts.length - 1; i >= 0; i--) kill(i); units.clear(); }
  };
}
