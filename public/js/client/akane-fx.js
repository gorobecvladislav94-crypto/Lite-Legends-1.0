// Визуал Akane (красная ниндзя): импульс Blood Harvest, свечение по стакам, разрез Cleave, рывок Hunt, вспышки Crimson Resolve,
// крит и вампиризм Bloodlust, аура и взрыв Red Frenzy. ТОЛЬКО картинка: логика — shared/match.js (castAkane/akaneAttack), события 'akfx' приходят из net.js.
// Лёгкие эффекты (короткие меши через G.fx.add); постоянно у героя только одна аура (3 меша) и свечение материалов модели — тяжёлых систем частиц нет.
import * as THREE from 'three';

const RED = 0xff1a1a, DARK = 0x8a0000, SCARLET = 0xff4a3a;
const mat = (c, o = 1) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
const glowOf = kills => Math.min(1, Math.log10(1 + kills) / 3.3);   // 0 стаков — нет свечения, ~2000 — максимум

// Свечение материалов модели (emissive) — по стакам Blood Harvest; исходные значения хранятся в userData
function setModelGlow(obj, k) {
  if (!obj || Math.abs((obj._akGlow || 0) - k) < 0.03) return; obj._akGlow = k;
  obj.traverse(o => {
    if (!o.isMesh || !o.material) return;
    for (const m of (Array.isArray(o.material) ? o.material : [o.material])) {
      if (!m.emissive) continue;
      if (!m.userData._ag) m.userData._ag = { e: m.emissive.clone(), i: m.emissiveIntensity };
      m.emissive.copy(m.userData._ag.e).lerp(new THREE.Color(0xff0a0a), Math.min(0.9, k)); m.emissiveIntensity = m.userData._ag.i + k * 0.9;
    }
  });
}

export function createAkaneFx(G) {
  const units = new Map();   // key -> { g, col, ring, disk }
  const V = (x, z, y = 0) => new THREE.Vector3(x, y, z);
  const add = (...a) => G.fx.add(...a);
  const pulse = (x, z, r1 = 2.4, c = RED) => { G.fx.ringFx(V(x, z), 0.3, r1, c, 0.35, 0.08); G.fx.waveFx(V(x, z), c, 0.35, r1); };

  function mkAura() {
    const g = new THREE.Group();
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 2.6, 24, 1, true), mat(RED, 0)); col.position.y = 1.3;
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.85, 1.05, 36), mat(RED, 0)); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.07;
    const disk = new THREE.Mesh(new THREE.CircleGeometry(0.95, 28), mat(DARK, 0)); disk.rotation.x = -Math.PI / 2; disk.position.y = 0.06;
    g.add(col, ring, disk); g.visible = false; G.scene.add(g); return { g, col, ring, disk };
  }

  // Вызывается каждый кадр для каждого героя Akane: key — id героя, obj — модель, ak — состояние из снимка, t — игровое время
  function updateUnit(key, obj, pos, ak, show, t, dt) {
    let u = units.get(key);
    if (!ak) { if (u) { u.g.visible = false; } return; }
    if (!u) { u = mkAura(); units.set(key, u); }
    const alive = show;
    const base = glowOf(ak.kills), hunt = t < ak.huntEnd, res = t < ak.resolveEnd, fr = t < ak.frenzyEnd;
    const act = Math.max(hunt ? 0.5 : 0, res ? 0.75 : 0, fr ? 0.5 + 0.1 * ak.fs : 0);   // «активная» часть ауры
    const lvl = Math.min(1, base * 0.55 + act);
    setModelGlow(obj, alive ? Math.min(1, base * 0.6 + (fr ? 0.25 + 0.1 * ak.fs : 0) + (res ? 0.3 : 0)) : 0);
    u.g.visible = alive && lvl > 0.02; if (!u.g.visible) return;
    const p = 0.5 + 0.5 * Math.sin(t * 5);
    u.g.position.set(pos.x, 0, pos.z); u.ring.rotation.z += dt * 1.4;
    const s = 1 + 0.1 * p + (fr ? 0.06 * ak.fs : 0); u.col.scale.set(s, 1, s);
    u.col.material.opacity = lvl * (0.16 + 0.08 * p); u.ring.material.opacity = lvl * (0.35 + 0.3 * p); u.disk.material.opacity = lvl * 0.25;
    u.col.material.color.setHex(res ? SCARLET : RED);
  }

  function slash(x, z, dx, dz, lv, crit) {   // широкий красный разрез в направлении удара (появляется в момент попадания и тут же гаснет)
    const R = 1.8 + lv * 0.55, span = 1.2 + lv * 0.28;
    const m = new THREE.Mesh(new THREE.RingGeometry(R * 0.55, R, 28, 1, -span / 2, span), mat(crit ? 0xff6a5a : RED, 0.95));
    m.rotation.order = 'YXZ'; m.rotation.x = -Math.PI / 2; m.rotation.y = Math.atan2(-dz, dx);   // дуга лежит на земле, центр — по направлению удара
    m.position.set(x + dx / (Math.hypot(dx, dz) || 1) * 0.6, 1.0, z + dz / (Math.hypot(dx, dz) || 1) * 0.6);
    add(m, 0.28, k => { const s = 0.7 + 0.5 * k; m.scale.set(s, s, s); m.material.opacity = 0.95 * (1 - k); });
    const core = new THREE.Mesh(new THREE.RingGeometry(R * 0.86, R, 28, 1, -span / 2, span), mat(0xffffff, 0.8)); core.rotation.order = 'YXZ'; core.rotation.copy(m.rotation); core.position.copy(m.position);
    add(core, 0.2, k => { const s = 0.75 + 0.5 * k; core.scale.set(s, s, s); core.material.opacity = 0.8 * (1 - k); });
  }

  function trailLine(a, b, life = 0.3, w = 0.5) {   // красный след рывка
    const d = b.clone().sub(a), len = d.length() || 0.01, m = new THREE.Mesh(new THREE.PlaneGeometry(len, w), mat(RED, 0.8));
    m.rotation.order = 'YXZ'; m.rotation.x = -Math.PI / 2; m.rotation.y = Math.atan2(-d.z, d.x);
    m.position.copy(a.clone().add(b).multiplyScalar(0.5)); m.position.y = 0.9;
    add(m, life, k => { m.material.opacity = 0.8 * (1 - k); m.scale.y = 1 - k * 0.8; });
  }

  function onEvent(e) {
    const x = e.x, z = e.z, fx = G.fx;
    switch (e.kind) {
      case 'harvest': pulse(x, z, 2.2, RED); break;   // красный импульс после каждого убийства
      case 'toggle': break;
      case 'hunt': pulse(x, z, 3, RED); fx.flashFx(V(x, z), RED, 12, 0.3); break;
      case 'resolve': pulse(x, z, 3.2, SCARLET); fx.burstFx(V(x, z, 1), SCARLET, 14, 3, 0.5); break;
      case 'resolvehit': fx.burstFx(V(x, z, 1.1), 0xff5a4a, 5, 2.4, 0.2); fx.flashFx(V(x, z), RED, 6, 0.15); break;
      case 'cleave': slash(x, z, e.dx, e.dz, e.lv || 1, e.crit); break;
      case 'crit': {
        fx.flashFx(V(x, z), 0xff3030, 22, 0.35); fx.burstFx(V(x, z, 1.3), RED, 16, 4.2, 0.45); fx.ringFx(V(x, z), 0.2, 1.8, 0xff6a5a, 0.3, 0.1);
        const l = Math.hypot(e.dx, e.dz) || 1; trailLine(V(x - e.dx / l * 2.2, z - e.dz / l * 2.2), V(x + e.dx / l * 1.4, z + e.dz / l * 1.4), 0.35, 0.9); break;
      }
      case 'vamp': {   // часть красной энергии летит от цели к героине
        for (let i = 0; i < 5; i++) {
          const m = new THREE.Mesh(new THREE.SphereGeometry(0.09, 6, 6), mat(RED, 0.95)), a = V(e.tx, e.tz, 1.2), b = V(e.x, e.z, 1.2), dl = i * 0.04;
          add(m, 0.4 + dl, (k, dt, t) => { const kk = Math.max(0, (t - dl) / 0.4); m.position.lerpVectors(a, b, Math.min(1, kk)); m.position.y += Math.sin(kk * 3.14) * 0.5; m.material.opacity = 0.95 * (1 - Math.min(1, kk) * 0.5); });
        }
        break;
      }
      case 'blink': {   // исчезновение в одной точке и появление рядом с врагом
        const a = V(e.fx, e.fz), b = V(e.x, e.z);
        fx.burstFx(V(e.fx, e.fz, 1), 0x220000, 14, 3, 0.4); fx.ringFx(a, 1.2, 0.2, RED, 0.3, 0.1); fx.flashFx(a, RED, 10, 0.2);
        trailLine(a, b, 0.35, 0.7);
        fx.burstFx(V(e.x, e.z, 1), RED, 16, 3.4, 0.4); fx.ringFx(b, 0.2, 1.6, RED, 0.3, 0.1); fx.flashFx(b, RED, 14, 0.25);
        break;
      }
      case 'frenzy': pulse(x, z, 4.2, RED); fx.waveFx(V(x, z), DARK, 0.6, 5); fx.flashFx(V(x, z), RED, 25, 0.5); break;
      case 'frenzyhit': fx.burstFx(V(x, z, 1.4), RED, 4 + e.fs * 2, 2.5 + e.fs * 0.5, 0.35); if (e.fs >= 5) fx.ringFx(V(x, z), 0.3, 2.5, 0xffffff, 0.3, 0.1); break;   // на 5 стаках — максимальная интенсивность
      case 'frenzykill': {   // мощный красный взрыв
        pulse(x, z, 6, RED); fx.waveFx(V(x, z), 0xff3a2a, 0.7, 7); fx.burstFx(V(x, z, 1.2), RED, 36, 7, 0.8); fx.flashFx(V(x, z), 0xff2020, 35, 0.6);
        if (G.cam && G.cam.addShake) G.cam.addShake(0.5); break;
      }
    }
  }
  return {
    onEvent, updateUnit,
    dispose() { for (const u of units.values()) { G.scene.remove(u.g); u.g.traverse(o => { o.geometry && o.geometry.dispose(); o.material && o.material.dispose(); }); } units.clear(); }
  };
}
