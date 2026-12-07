// Визуал способностей Sans: костяные поля (красное/синее), двойной луч с черепами, кость-снаряд атаки, телепорт.
// Только картинка: логика и урон — на сервере (shared/match.js castSans/tickZones). События 'sansfx' приходят в net.js.
import * as THREE from 'three';
import { Sound } from '../audio.js';

const ADD = THREE.AdditiveBlending;
const mat = (color, op = 1, add = true) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity: op, depthWrite: false, side: THREE.DoubleSide, blending: add ? ADD : THREE.NormalBlending });

function makeBone(len, color) {   // классическая кость: стержень и по два «шарика» на концах
  const g = new THREE.Group(), m = new THREE.MeshBasicMaterial({ color, transparent: true });
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(len * 0.07, len * 0.07, len, 8), m); g.add(shaft);
  for (const sy of [1, -1]) for (const sx of [-1, 1]) { const b = new THREE.Mesh(new THREE.SphereGeometry(len * 0.11, 8, 8), m); b.position.set(sx * len * 0.08, sy * len * 0.5, 0); g.add(b); }
  return g;
}
function makeSkull() {   // череп-бластер: голова, глазницы с огоньками, челюсть
  const g = new THREE.Group(), w = new THREE.MeshBasicMaterial({ color: 0xe6f4ff }), k = new THREE.MeshBasicMaterial({ color: 0x050a18 }), c = new THREE.MeshBasicMaterial({ color: 0x5fd8ff });
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.5, 14, 12), w); head.scale.set(1, 0.92, 1.05); g.add(head);
  for (const sx of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), k); eye.position.set(sx * 0.2, 0.08, 0.38); eye.scale.set(1, 1.2, 0.5); g.add(eye);
    const pup = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 8), c); pup.position.set(sx * 0.2, 0.08, 0.46); g.add(pup);
  }
  const jaw = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.18, 0.4), w); jaw.position.set(0, -0.42, 0.18); g.add(jaw);
  const mouth = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), mat(0x9be9ff, 0.95)); mouth.position.set(0, -0.3, 0.52); g.add(mouth);
  g.userData.mouth = mouth; return g;
}

export function createSansFx(G) {
  const items = [];   // { obj, life, t, update(k, dt, t) }
  const scene = G.scene;
  const add = (obj, life, update) => { scene.add(obj); items.push({ obj, life, t: 0, update }); };

  // ----- Костяное поле (kind: 'red' | 'blue') -----
  function field(e) {
    const red = e.kind === 'red', col = red ? 0xff1f3a : 0x2a9dff, boneCol = red ? 0xffc2d0 : 0xcdeaff, flame = red ? 0xff3355 : 0x3fb0ff, half = e.half;
    const g = new THREE.Group(); g.position.set(e.x, 0, e.z);
    const fill = new THREE.Mesh(new THREE.PlaneGeometry(half * 2, half * 2), mat(col, 0)); fill.rotation.x = -Math.PI / 2; fill.position.y = 0.05; g.add(fill);
    const pts = [[-half, -half], [half, -half], [half, half], [-half, half]], outline = new THREE.Group();   // яркая рамка (толстые полосы)
    for (let i = 0; i < 4; i++) { const a = pts[i], b = pts[(i + 1) % 4], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const s = new THREE.Mesh(new THREE.PlaneGeometry(len, 0.22), mat(red ? 0xff8090 : 0x9fd8ff, 1)); s.rotation.x = -Math.PI / 2;
      const wg = new THREE.Group(); wg.position.set((a[0] + b[0]) / 2, 0.08, (a[1] + b[1]) / 2); wg.rotation.y = i % 2 ? Math.PI / 2 : 0; wg.add(s); outline.add(wg); }
    outline.children.forEach(w => { w.material = w.children[0].material; });
    g.add(outline);
    const flames = [];   // вертикальные «языки» пламени по краям
    for (let i = 0; i < 4; i++) { const a = pts[i], b = pts[(i + 1) % 4], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const p = new THREE.Mesh(new THREE.PlaneGeometry(len, 3.2), mat(flame, 0)); p.position.set((a[0] + b[0]) / 2, 1.6, (a[1] + b[1]) / 2); p.rotation.y = i % 2 ? Math.PI / 2 : 0; g.add(p); flames.push(p); }
    const bones = [];
    for (let i = 0; i < 17; i++) { const L = 0.9 + Math.random() * 1.5, b = makeBone(L, boneCol); b.position.set((Math.random() * 2 - 1) * (half - 0.3), 0, (Math.random() * 2 - 1) * (half - 0.3)); b.rotation.z = (Math.random() - 0.5) * 0.5; b.rotation.y = Math.random() * 6; b.userData.L = L; b.scale.y = 0.001; g.add(b); bones.push(b); }
    scene.add(g);
    const life = e.delay + e.dur + 0.3;
    items.push({ obj: g, life, t: 0, update(k, dt, t) {
      if (t < e.delay) {   // предупреждение: дважды мигает красным
        const on = Math.floor(t / (e.delay / 4)) % 2 === 0;
        fill.material.color.setHex(0xff1f3a); fill.material.opacity = on ? 0.35 : 0; outline.children.forEach(s => { s.material.color.setHex(0xff3040); s.material.opacity = on ? 1 : 0.15; });
        bones.forEach(b => { b.scale.y = 0.001; }); flames.forEach(p => { p.material.opacity = 0; });
        return;
      }
      const a = t - e.delay, grow = Math.min(1, a / 0.3), fade = t > e.delay + e.dur ? Math.max(0, 1 - (t - e.delay - e.dur) / 0.3) : 1;
      fill.material.color.setHex(col); fill.material.opacity = (0.28 + 0.08 * Math.sin(t * 6)) * fade;
      outline.children.forEach(s => { s.material.color.setHex(red ? 0xff6a80 : 0x8fd0ff); s.material.opacity = fade; });
      bones.forEach((b, i) => { const gr = Math.min(1, Math.max(0, grow * 1.4 - (i % 5) * 0.08)); b.scale.set(1, gr, 1); b.position.y = b.userData.L * 0.5 * gr; b.children.forEach(c => { c.material.opacity = fade; }); });
      flames.forEach((p, i) => { p.material.opacity = (0.28 + 0.12 * Math.sin(t * 9 + i * 1.7)) * grow * fade; p.scale.y = 0.85 + 0.15 * Math.sin(t * 7 + i); });
    } });
  }

  // ----- Двойной луч: два черепа и два луча (направление зафиксировано) -----
  function beams(e) {
    const g = new THREE.Group(), parts = [];
    for (const b of e.beams) {
      const yaw = Math.atan2(b.dx, b.dz), sk = makeSkull(); sk.position.set(b.ox, 1.5, b.oz); sk.rotation.y = yaw; sk.scale.setScalar(0.001); g.add(sk);
      const bg = new THREE.Group(); bg.position.set(b.ox + b.dx * e.len / 2, 1.4, b.oz + b.dz * e.len / 2); bg.rotation.y = yaw;
      const outer = new THREE.Mesh(new THREE.BoxGeometry(e.width, 0.5, e.len), mat(0x2a9dff, 0.55)), core = new THREE.Mesh(new THREE.BoxGeometry(e.width * 0.45, 0.28, e.len), mat(0xe6fbff, 0.95));
      bg.add(outer, core); bg.visible = false; g.add(bg); parts.push({ sk, bg, outer, core });
    }
    scene.add(g);
    const life = e.delay + e.dur + 0.3;
    items.push({ obj: g, life, t: 0, update(k, dt, t) {
      const fade = t > e.delay + e.dur ? Math.max(0, 1 - (t - e.delay - e.dur) / 0.3) : 1;
      for (const p of parts) {
        const pop = Math.min(1, t / 0.2) * (t > e.delay + e.dur ? fade : 1); p.sk.scale.setScalar(Math.max(0.001, pop * 1.1));
        p.bg.visible = t >= e.delay * 0.6;
        if (t < e.delay) { p.outer.material.opacity = 0.18; p.core.material.opacity = 0.5; p.outer.scale.x = 0.15; p.core.scale.x = 0.15; p.sk.userData.mouth.scale.setScalar(0.4 + t / e.delay); }   // заряд: тонкая линия
        else { const w = 1 + 0.12 * Math.sin(t * 30); p.outer.scale.x = w; p.core.scale.x = w; p.outer.material.opacity = 0.55 * fade; p.core.material.opacity = 0.95 * fade; p.sk.userData.mouth.scale.setScalar(1.5 + 0.3 * Math.sin(t * 25)); }
      }
    } });
  }

  // ----- Кость-снаряд обычной атаки: side 0 — правая рука (кость справа сверху), 1 — левая -----
  function bone(from, facing, side, to) {
    const sg = side ? 1 : -1, cx = Math.cos(facing), sx = Math.sin(facing);   // правая рука модели — локальный -x
    const start = new THREE.Vector3(from.x + cx * 0.9 * sg, 2.6, from.z - sx * 0.9 * sg), end = new THREE.Vector3(to.x, 1.5, to.z);
    const b = makeBone(0.8, 0xf2fbff); b.position.copy(start); scene.add(b);
    const dur = Math.max(0.18, Math.min(0.4, start.distanceTo(end) / 22)), dir = end.clone().sub(start);
    b.rotation.z = Math.PI / 2; b.rotation.y = Math.atan2(dir.x, dir.z);
    items.push({ obj: b, life: dur, t: 0, update(k) { b.position.lerpVectors(start, end, k); b.rotation.x += 0.35; if (k > 0.97 && G.fx) { G.fx.burstFx(end.clone(), 0xdff4ff, 6, 2.5, 0.25); b.visible = false; } } });
  }

  function column(x, z, color) {   // светящийся столб телепорта
    const c = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.8, 7, 20, 1, true), mat(color, 0.8)); c.position.set(x, 3.5, z);
    add(c, 0.6, (k) => { c.material.opacity = 0.8 * (1 - k); const s = 1 - k * 0.8; c.scale.set(s, 1, s); });
    if (G.fx) { G.fx.ringFx({ x, z }, 0.4, 3, color, 0.6); G.fx.burstFx(new THREE.Vector3(x, 0.4, z), color, 22, 4, 0.7); }
  }

  return {
    onEvent(e) {
      if (e.e !== 'sansfx') return;
      Sound.cast({ red: 'q', blue: 'w', beam: 'e', teleport: 'f' }[e.kind], e.kind === 'teleport' ? e.fx : e.x, e.kind === 'teleport' ? e.fz : e.z, 'sans');   // звук ИИ или свой файл (админ-панель → звуки способностей)
      if (e.kind === 'red' || e.kind === 'blue') field(e);
      else if (e.kind === 'beam') beams(e);
      else if (e.kind === 'teleport') { column(e.fx, e.fz, 0x7ad0ff); column(e.x, e.z, 0xbfe9ff); }
    },
    bone,
    update(dt) {
      for (let i = items.length - 1; i >= 0; i--) {
        const it = items[i]; it.t += dt;
        const k = Math.min(1, it.t / it.life); it.update(k, dt, it.t);
        if (it.t >= it.life) { scene.remove(it.obj); it.obj.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); items.splice(i, 1); }
      }
    },
    dispose() { for (const it of items) scene.remove(it.obj); items.length = 0; }
  };
}
