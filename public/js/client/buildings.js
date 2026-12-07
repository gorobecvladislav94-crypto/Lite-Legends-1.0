// Строения на клиенте: башни Т1–Т4 и трон (пока простые модели-заглушки), полоска HP, выбор мышью, экран конца матча.
import * as THREE from 'three';
import { createHeroActor } from '../models.js';
import { TOWER_RANGE } from '../shared/constants.js';
import { hpTrail } from './util.js';

const TOWER_SCALE = { 1: 1.28, 2: 1.28, 3: 1.28, 4: 1.28 };   // башни крупнее (часть 27)

const COLORS = { light: 0x6fcf6a, dark: 0xb34a44 };
const barGeo = new THREE.PlaneGeometry(1, 0.14);
const shots = [];        // летящие снаряды башен

export function createBuildings(G) {
  const list = new Map();
  let endShown = false;
  function make(b) {
    const grp = new THREE.Group(), tier = b.tier, throne = b.kind === 'throne';
    const stone = new THREE.MeshStandardMaterial({ color: b.team === 'light' ? 0xcfd2c4 : 0x4a4a52, roughness: 0.9 });
    const accent = new THREE.MeshStandardMaterial({ color: COLORS[b.team], roughness: 0.5, emissive: COLORS[b.team], emissiveIntensity: 0.25 });
    const body = new THREE.Group(); grp.add(body);
    const h = throne ? 5 : 2.6 + tier * 0.5, w = throne ? 2.6 : (b.kind === 'barracks' ? 2.0 : 0.9 + tier * 0.1);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(w, w * 1.2, h, 8), stone); base.position.y = h / 2; base.castShadow = base.receiveShadow = true; body.add(base);
    const top = new THREE.Mesh(throne ? new THREE.OctahedronGeometry(1.6) : new THREE.ConeGeometry(w * 1.15, 1.2, 8), accent); top.position.y = h + (throne ? 1.6 : 0.6); top.castShadow = true; body.add(top);
    const hr = b.kind === 'throne' ? 3 : b.kind === 'barracks' ? 1.6 : 1.3 * (TOWER_SCALE[tier] || 1);
    const hit = new THREE.Mesh(new THREE.CylinderGeometry(hr, hr, h + 1, 10), new THREE.MeshBasicMaterial({ visible: false })); hit.position.y = (h + 1) / 2; hit.userData.bldId = b.id; body.add(hit);
    const bg = new THREE.Mesh(barGeo, new THREE.MeshBasicMaterial({ color: 0, depthTest: false, transparent: true })), fg = new THREE.Mesh(barGeo, new THREE.MeshBasicMaterial({ color: b.team === G.myTeam ? 0x4cd964 : 0xff4040, depthTest: false, transparent: true }));
    const tr = new THREE.Mesh(barGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true })); tr.renderOrder = 10.5;   // белый след потери ХП
    bg.renderOrder = 10; fg.renderOrder = 11; grp.add(bg, tr, fg);
    grp.position.set(b.x, 0, b.z); G.scene.add(grp);
    const r = { grp, body, hit, bg, fg, tr, top, barY: h + (throne ? 3.8 : 1.9), team: b.team, enemy: b.team !== G.myTeam, x: b.x, z: b.z, alive: true, vuln: b.vuln, hp: b.hp, maxHp: b.maxHp, deadT: 0, kind: b.kind };
    { const mb = G.map && G.map.buildings[b.id - 2000]; r.rot = mb && mb.rot !== undefined ? mb.rot : Math.atan2(-b.x, -b.z); r.hs = mb && mb.hs || 1; } grp.rotation.y = r.rot;   // лицом к центру карты (к линиям/врагу)
    // GLB автора: башня (все тиры, масштаб по тиру), бараки, трон — пока заглушка
    const mid = b.kind === 'tower' ? 'tower_' + b.team : b.kind === 'barracks' ? 'barracks_' + b.team : b.kind === 'throne' ? 'throne_' + b.team : null;
    if (mid) createHeroActor(mid).then(a => {
      if (!list.has(b.id)) return a.dispose();
      const sc = b.kind === 'tower' ? (TOWER_SCALE[tier] || 1) : b.kind === 'barracks' ? 0.62 : 1; a.object.scale.setScalar(sc * (r.hs || 1));
      a.object.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; } });
      base.visible = false; top.visible = false; body.add(a.object); r.model = a.object; r.barY = (b.kind === 'tower' ? 4.5 * sc : b.kind === 'throne' ? 5.65 : 3.3 * sc) + 0.8;
    }).catch(e => console.warn('Модель строения не загрузилась', e));
    list.set(b.id, r); r.id = b.id; return r;
  }
  function showEnd(win) {
    if (endShown) return; endShown = true;
    const d = document.createElement('div');
    d.style.cssText = 'position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;background:rgba(0,0,0,.65);z-index:50;color:#fff;font-family:sans-serif';
    d.innerHTML = '<div style="font-size:56px;font-weight:800;color:' + (win ? '#7fdc84' : '#ff8a85') + '">' + (win ? 'ПОБЕДА' : 'ПОРАЖЕНИЕ') + '</div><div style="opacity:.8">Трон ' + (win ? (G.myTeam === 'light' ? 'Сил тьмы' : 'Сил света') : (G.myTeam === 'light' ? 'Сил света' : 'Сил тьмы')) + ' разрушен</div>';
    const b = document.createElement('button'); b.textContent = 'В меню'; b.style.cssText = 'padding:12px 36px;font-size:20px;border:0;border-radius:10px;cursor:pointer;background:#ffd678;color:#222;font-weight:700';
    b.onclick = () => { const x = document.getElementById('g-exit'); if (x) x.click(); };
    d.appendChild(b); (document.getElementById('game') || document.body).appendChild(d); r_end = d;
  }
  let r_end = null;
  return {
    sync(arr, winner) {
      for (const b of arr) {
        const r = list.get(b.id) || make(b);
        r.alive = b.alive; r.vuln = b.vuln; r.hp = b.hp; r.maxHp = b.maxHp;
      }
      if (winner) showEnd(winner === G.myTeam);
    },
    onEvent(e) {
      if (e.e === 'fountainhit') {   // белый снаряд фонтана (500 урона): летит с верхушки фонтана в цель
        if (!G.fx) return; const from = new THREE.Vector3(e.fx, 5, e.fz), to = new THREE.Vector3(e.tx, 1.5, e.tz);
        G.fx.muzzleFx(from, 0xffffff, 1.2); G.fx.projectileFx(from, to, 0xffffff, 0.3, 0.45, () => { G.fx.burstFx(to.clone(), 0xffffff, 18, 4, 0.4); G.fx.ringFx(to, 0.3, 2, 0xffffff, 0.35, 0.1); }); return;
      }
      if (e.e !== 'towerhit') return;
      const r = list.get(e.id), y0 = r ? Math.max(3, r.barY - 1) : 4, from = new THREE.Vector3(r ? r.x : e.tx, y0, r ? r.z : e.tz), to = new THREE.Vector3(e.tx, 1.2, e.tz);
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 10), new THREE.MeshBasicMaterial({ color: r && r.team === 'dark' ? 0xff4a3a : 0xfff08a, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
      const glow = new THREE.Mesh(new THREE.SphereGeometry(0.55, 10, 10), new THREE.MeshBasicMaterial({ color: r && r.team === 'dark' ? 0xff2010 : 0xffc040, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.35 }));
      m.add(glow); m.position.copy(from); G.scene.add(m);
      if (G.fx && G.fx.muzzleFx) G.fx.muzzleFx(from, r && r.team === 'dark' ? 0xff5030 : 0xffd060, 0.8);   // вспышка в месте вылета снаряда
      shots.push({ m, from, to, t: 0, dur: 0.22, col: r && r.team === 'dark' ? 0xff5030 : 0xffd060 });   // сам снаряд (раньше был случайно закомментирован)
    },
    update(dt) {
      for (let i = shots.length - 1; i >= 0; i--) {   // полёт снарядов башен + искры при попадании
        const sh = shots[i]; sh.t += dt; const k = Math.min(1, sh.t / sh.dur);
        sh.m.position.lerpVectors(sh.from, sh.to, k); sh.m.position.y += Math.sin(k * Math.PI) * 0.6;
        if (k >= 1) { G.scene.remove(sh.m); sh.m.traverse(o => { o.geometry && o.geometry.dispose(); o.material && o.material.dispose(); }); shots.splice(i, 1); if (G.fx) { G.fx.burstFx(sh.to.clone(), sh.col, 12, 3.5, 0.3); G.fx.ringFx(sh.to, 0.2, 1.1, sh.col, 0.25, 0.3); } }
      }
      const hp = G.hero && G.hero.pos;
      for (const r of list.values()) {   // радиус атаки каждой башни виден всегда (тонкая прозрачная линия); ближе к ней — заметнее
        if (r.kind !== 'tower') continue;
        if (!r.ring) { r.ring = new THREE.Mesh(new THREE.RingGeometry(TOWER_RANGE - 0.1, TOWER_RANGE, 96), new THREE.MeshBasicMaterial({ color: r.enemy ? 0xff3a2a : 0x4cd964, transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false })); r.ring.rotation.x = -Math.PI / 2; r.ring.position.set(r.x, 0.09, r.z); G.scene.add(r.ring); }
        const near = r.alive && hp ? Math.max(0, Math.min(1, (TOWER_RANGE + 10 - Math.hypot(hp.x - r.x, hp.z - r.z)) / 10)) : 0;
        r.ringA = (r.ringA || 0) + (near - (r.ringA || 0)) * Math.min(1, dt * 6);
        r.ring.visible = r.alive; r.ring.material.opacity = 0.2 + r.ringA * 0.5;
      }
      for (const r of list.values()) {
        if (r.model) { const gl = G.hoverId === r.id ? (r.enemy ? 0xff3030 : 0x30ff60) : null; if (r.glow !== gl) { r.glow = gl; r.model.traverse(o => { if (o.isMesh && o.material && o.material.emissive) { o.material.emissive.set(gl === null ? 0x000000 : gl); o.material.emissiveIntensity = gl === null ? 0 : 0.6; } }); } }
        if (!r.alive && r.kind !== 'throne') { r.grp.visible = false; if (r.ring) r.ring.visible = false; r.bg.visible = r.fg.visible = r.tr.visible = false; continue; }   // разрушенная башня/бараки исчезают полностью
        if (!r.alive) { r.deadT += dt; r.body.scale.y = Math.max(0.25, 1 - r.deadT * 1.5); if (r.model) r.model.visible = true; r.top.visible = false; r.bg.visible = r.fg.visible = r.tr.visible = false; continue; }
        const dmg = r.hp < r.maxHp, k = Math.max(0.001, r.hp / r.maxHp);
        r.bg.visible = r.fg.visible = r.tr.visible = dmg;
        if (r.top.material) r.top.material.emissiveIntensity = r.vuln ? 0.25 : 0.05;   // неуязвимая башня «притушена»
        const q = G.camera.quaternion; r.bg.quaternion.copy(q); r.fg.quaternion.copy(q);
        r.bg.position.set(0, r.barY, 0); r.bg.scale.x = 2.4; r.fg.scale.x = 2.4 * k;
        const off = new THREE.Vector3(-1.2 * (1 - k), 0, 0).applyQuaternion(q); r.fg.position.set(off.x, r.barY + off.y, off.z);
        const kt = Math.max(k, hpTrail(r, k, dt)); r.tr.quaternion.copy(q); r.tr.scale.x = 2.4 * kt; const o2 = new THREE.Vector3(-1.2 * (1 - kt), 0, 0).applyQuaternion(q); r.tr.position.set(o2.x, r.barY + o2.y, o2.z);
      }
    },
    pickInvuln(ray) {   // вражеская неуязвимая башня/строение под курсором (для подсказки)
      const m = []; for (const r of list.values()) if (r.alive && r.enemy && !r.vuln) m.push(r.hit);
      return ray.intersectObjects(m).length > 0;
    },
    pickEnemy(ray, any) {
      const m = []; for (const r of list.values()) if (r.alive && (any || (r.enemy && r.vuln))) m.push(r.hit);
      const h = ray.intersectObjects(m); return h.length ? h[0].object.userData.bldId : null;
    },
    // зоны для телепорта: живые свои башни (радиус атаки = зона действия)
    tpZones() { const o = []; for (const r of list.values()) if (r.alive && !r.enemy && r.kind === 'tower') o.push({ x: r.x, z: r.z, r: TOWER_RANGE }); return o; },
    visionSources() { const o = []; for (const r of list.values()) if (r.alive && !r.enemy) o.push({ x: r.x, z: r.z, r: r.kind === 'throne' ? 12 : 11 }); return o; },
    minimapList() { const o = []; for (const r of list.values()) if (r.alive) o.push({ team: r.team, x: r.x, z: r.z, big: r.kind === 'throne' }); return o; },
    dispose() { for (const r of list.values()) { G.scene.remove(r.grp); if (r.ring) G.scene.remove(r.ring); } for (const sh of shots) G.scene.remove(sh.m); shots.length = 0; list.clear(); if (r_end) r_end.remove(); }
  };
}
