// Визуальные эффекты баффов активок предметов (active.vfx в data.js). Только картинка, на игру не влияют.
//   vfx:'aura'   — зелёное магическое свечение вокруг героя на время баффа (Crimson Tonic): колонна света, кольцо на земле, поднимающиеся искры;
//   vfx:'aura_blue' — то же самое, но синее (Azure Tonic).
//   vfx:'blood'  — только брызги крови вокруг героя + красноватый тон модели героя (setRedTint), без ауры/колонны/кольца (Vampire Blade).
//   vfx:'leaves' — с героя сыплются маленькие зелёные листья на время баффа (Verdant Hatchet).
// Работает и у своего героя, и у чужих (баффы приходят в itemBuff), включая бафф, применённый союзником.
import * as THREE from 'three';
import { getItem } from '../shared/data.js';

// Барьер щита (active.shield): полупрозрачный купол вокруг героя — жёлтый для физического щита, фиолетовый для магического (можно оба сразу)
const SH_COL = { phys: 0xffd24a, magic: 0xb06bff };

const MAXP = 70;
const AURA_COL = { aura: { main: 0x3dff7a, ring: 0x55ff88, burst: 0x66ff99, spark: 0x8dffb0 }, aura_blue: { main: 0x3d9bff, ring: 0x55aaff, burst: 0x66b8ff, spark: 0x8dc8ff } };   // зелёная (Crimson Tonic) и синяя (Azure Tonic)
const leafGeo = new THREE.CircleGeometry(0.5, 8);          // эллипс-листок (масштабируется по осям)
const sparkGeo = new THREE.SphereGeometry(0.06, 6, 6);
const LEAF_COLS = [0x3fb84a, 0x5fd85a, 0x2f9a3c, 0x8be06a];

// Какие виды эффектов сейчас нужны герою (itemBuff = { id: {end,dur} }) → Set('aura'|'aura_blue'|'leaves')
export const buffVfxKinds = (itemBuff, t) => {
  const s = new Set();
  for (const id in (itemBuff || {})) { const d = getItem(id), b = itemBuff[id]; if (d && d.active && d.active.vfx && t < b.end) s.add(d.active.vfx); }
  return s;
};

// Красноватый тон МОДЕЛИ героя на время баффа с vfx:'blood' (без ауры): цвет материалов умножается на красный + лёгкая красная подсветка.
// Исходные цвета запоминаются в userData материала и возвращаются при выключении. Работает у своего и чужих героев.
const RED_MUL = new THREE.Color(1.0, 0.38, 0.34), RED_EM = new THREE.Color(0x3a0000);
export function setRedTint(obj, on) {
  if (!obj || !!obj._redTint === !!on) return; obj._redTint = !!on;
  obj.traverse(o => {
    if (!o.isMesh || !o.material) return;
    for (const m of (Array.isArray(o.material) ? o.material : [o.material])) {
      if (on) { if (!m.userData._rt0) m.userData._rt0 = { c: m.color ? m.color.clone() : null, e: m.emissive ? m.emissive.clone() : null }; if (m.color) m.color.multiply(RED_MUL); if (m.emissive) m.emissive.add(RED_EM); }
      else if (m.userData._rt0) { if (m.color && m.userData._rt0.c) m.color.copy(m.userData._rt0.c); if (m.emissive && m.userData._rt0.e) m.emissive.copy(m.userData._rt0.e); delete m.userData._rt0; }
    }
  });
}

export function createBuffVfx(scene) {
  const parts = [];   // { m, v, t, life, kind, ph }
  let aura = null, auraKind = null, was = false, wasBlood = false, tLeaf = 0, tSpark = 0, clock = 0;
  const dome = {};   // { phys, magic } → Mesh купола (создаются при первом щите)
  function mkDome(k) {
    const g = new THREE.Group(), r = k === 'phys' ? 1.25 : 1.45;
    const mat = o => new THREE.MeshBasicMaterial({ color: SH_COL[k], transparent: true, opacity: o, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
    const sph = new THREE.Mesh(new THREE.SphereGeometry(r, 24, 16), mat(0.16)), wire = new THREE.Mesh(new THREE.SphereGeometry(r * 1.01, 12, 8), mat(0.22)); wire.material.wireframe = true;
    const ring = new THREE.Mesh(new THREE.RingGeometry(r * 0.92, r, 40), mat(0.5)); ring.rotation.x = -Math.PI / 2; ring.position.y = -0.95;
    g.add(sph, wire, ring); g.userData = { sph, wire, ring, r }; g.visible = false; scene.add(g); return g;
  }

  function mkAura(kind) {
    const g = new THREE.Group(), C = AURA_COL[kind] || AURA_COL.aura; g.userData.kind = kind;
    const mat = (o) => new THREE.MeshBasicMaterial({ color: C.main, transparent: true, opacity: o, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, 2.6, 28, 1, true), mat(0.2)); col.position.y = 1.3;
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.85, 1.05, 40), mat(0.6)); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.07;
    const disk = new THREE.Mesh(new THREE.CircleGeometry(0.95, 32), mat(0.18)); disk.rotation.x = -Math.PI / 2; disk.position.y = 0.06;
    g.add(col, ring, disk); Object.assign(g.userData, { col, ring, disk }); g.visible = false; scene.add(g); return g;
  }
  // капля крови: тёмно-красная, разлетается во все стороны и падает (без свечения и ауры)
  function bloodDrop(pos, sp) {
    const a = Math.random() * 6.283, m = new THREE.Mesh(sparkGeo, new THREE.MeshBasicMaterial({ color: Math.random() < 0.5 ? 0xb00000 : 0x7a0000, transparent: true, depthWrite: false })); m.scale.setScalar(1.2 + Math.random() * 1.1);
    m.position.set(pos.x, 1.0 + Math.random() * 1.0, pos.z); scene.add(m);
    parts.push({ m, v: new THREE.Vector3(Math.cos(a) * sp, 1.2 + Math.random() * 1.2, Math.sin(a) * sp), t: 0, life: 0.7 + Math.random() * 0.5, kind: 'b', ph: 0 });
  }
  const dropAura = () => { if (aura) { scene.remove(aura); aura.traverse(o => { o.geometry && o.geometry.dispose(); o.material && o.material.dispose(); }); aura = null; } };
  const kill = (i) => { const p = parts[i]; scene.remove(p.m); p.m.material.dispose(); parts.splice(i, 1); };

  return {
    // pos — позиция героя, kinds — Set видов (buffVfxKinds), show — виден ли герой (туман/жив), fx — G.fx для вспышки
    update(dt, pos, kinds, show, fx, sh) {
      clock += dt;
      for (const k of ['phys', 'magic']) {   // купола щитов: есть, пока у героя есть ХП этого щита
        const on = !!(show && sh && sh[k] && sh[k].hp > 0);
        if (on && !dome[k]) dome[k] = mkDome(k);
        const g = dome[k]; if (!g) continue;
        g.visible = on; if (!on) continue;
        const { sph, wire, ring } = g.userData, pu = 0.5 + 0.5 * Math.sin(clock * 2.6 + (k === 'magic' ? 1.7 : 0)), fr = Math.max(0.25, sh[k].hp / sh[k].max);   // чем меньше щита — тем бледнее
        g.position.set(pos.x, 1.0, pos.z); wire.rotation.y += dt * (k === 'phys' ? 0.6 : -0.45);
        sph.material.opacity = (0.08 + 0.1 * pu) * fr + 0.04; wire.material.opacity = (0.12 + 0.14 * pu) * fr + 0.05; ring.material.opacity = 0.3 + 0.3 * pu;
      }
      const wantKind = kinds.has('aura') ? 'aura' : kinds.has('aura_blue') ? 'aura_blue' : null, C = AURA_COL[wantKind || 'aura'];
      const hasAura = show && !!wantKind, hasLeaves = show && kinds.has('leaves');
      if (hasAura && !was && fx) { fx.ringFx(pos, 0.5, 2.6, C.ring, 0.6, 0.1); fx.burstFx(new THREE.Vector3(pos.x, 0.8, pos.z), C.burst, 12, 2.4, 0.6); }
      was = hasAura;
      if (aura && wantKind && auraKind !== wantKind) dropAura();   // сменился вид ауры
      if (hasAura && !aura) { aura = mkAura(wantKind); auraKind = wantKind; }
      if (aura) {
        aura.visible = hasAura;
        if (hasAura) {
          const { col, ring, disk } = aura.userData, pu = 0.5 + 0.5 * Math.sin(clock * 3.2);
          aura.position.set(pos.x, 0, pos.z);
          col.material.opacity = 0.16 + 0.1 * pu; col.rotation.y += dt * 0.8; col.scale.set(1 + 0.06 * pu, 1, 1 + 0.06 * pu);
          ring.material.opacity = 0.45 + 0.3 * pu; ring.rotation.z += dt * 1.2; disk.material.opacity = 0.12 + 0.08 * pu;
          if ((tSpark -= dt) <= 0 && parts.length < MAXP) {   // искры поднимаются вокруг героя
            tSpark = 0.07; const a = Math.random() * 6.283, r = 0.55 + Math.random() * 0.4;
            const m = new THREE.Mesh(sparkGeo, new THREE.MeshBasicMaterial({ color: C.spark, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
            m.position.set(pos.x + Math.cos(a) * r, 0.2, pos.z + Math.sin(a) * r); scene.add(m);
            parts.push({ m, v: new THREE.Vector3(0, 0.9 + Math.random() * 0.9, 0), t: 0, life: 1.1 + Math.random() * 0.5, kind: 's', ph: 0 });
          }
        }
      }
      const hasBlood = show && kinds.has('blood');
      if (hasBlood && !wasBlood) for (let n = 0; n < 16 && parts.length < MAXP + 16; n++) bloodDrop(pos, 2 + Math.random() * 2.4);   // всплеск капель в момент применения
      wasBlood = hasBlood;
      if (hasBlood && (tLeaf -= dt) <= 0 && parts.length < MAXP) {   // брызги крови разлетаются во все стороны и падают
        tLeaf = 0.05; bloodDrop(pos, 1.2 + Math.random() * 1.8);
      }
      if (hasLeaves && (tLeaf -= dt) <= 0 && parts.length < MAXP) {   // листья падают с героя
        tLeaf = 0.06; const a = Math.random() * 6.283, r = Math.random() * 0.7;
        const m = new THREE.Mesh(leafGeo, new THREE.MeshBasicMaterial({ color: LEAF_COLS[(Math.random() * LEAF_COLS.length) | 0], transparent: true, side: THREE.DoubleSide, depthWrite: false }));
        const s = 0.12 + Math.random() * 0.08; m.scale.set(s * 1.5, s, s);
        m.position.set(pos.x + Math.cos(a) * r, 1.0 + Math.random() * 1.5, pos.z + Math.sin(a) * r);
        m.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6); scene.add(m);
        parts.push({ m, v: new THREE.Vector3((Math.random() - 0.5) * 0.4, -(0.7 + Math.random() * 0.6), (Math.random() - 0.5) * 0.4), t: 0, life: 1.5 + Math.random() * 0.7, kind: 'l', ph: Math.random() * 6.283 });
      }
      for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i]; p.t += dt; const k = p.t / p.life;
        if (k >= 1 || p.m.position.y < 0.03) { kill(i); continue; }
        p.m.position.addScaledVector(p.v, dt); if (p.kind === 'b') p.v.y -= 6 * dt;
        if (p.kind === 'l') { p.m.position.x += Math.sin(clock * 4 + p.ph) * 0.5 * dt; p.m.position.z += Math.cos(clock * 3 + p.ph) * 0.5 * dt; p.m.rotation.x += dt * 3; p.m.rotation.z += dt * 2; p.m.material.opacity = k > 0.7 ? (1 - k) / 0.3 : 1; }
        else p.m.material.opacity = 0.9 * (1 - k);
      }
    },
    dispose() {
      while (parts.length) kill(parts.length - 1);
      for (const k in dome) { scene.remove(dome[k]); dome[k].traverse(o => { o.geometry && o.geometry.dispose(); o.material && o.material.dispose(); }); delete dome[k]; }
      dropAura();
    }
  };
}
