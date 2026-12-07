// Крипы на клиенте: GLB-модели автора (creep_sword_/creep_mage_ + light/dark), анимации Walk и Attack.
// Состояние приходит от сервера (msnap.creeps), здесь только отображение, полоска HP и выбор мышью.
import * as THREE from 'three';
import { createHeroActor } from '../models.js';
import { hpTrail } from './util.js';

const SCALE = 0.93;  // модели крипов ~1.1 ед. высотой, Knight ~1.9 — крипы заметно меньше героя

const COLORS = { light: 0x4caf50, dark: 0xd9534f };
const geoMelee = new THREE.CylinderGeometry(0.3, 0.35, 1.2, 10), geoRanged = new THREE.ConeGeometry(0.35, 1.3, 10);
const barGeo = new THREE.PlaneGeometry(1, 0.1);
const BAR_Y = 1.9;   // высота полоски HP над крипом: фон, заливка и белый след обязаны стоять на одной высоте
const _off = new THREE.Vector3();   // общий временный вектор (без аллокаций на каждого крипа в каждом кадре)

export function createCreeps(G) {
  const list = new Map();   // id -> { grp, body, fg, pos, target, st, seen }
  function make(c) {
    const grp = new THREE.Group();
    const body = new THREE.Group(); body.userData.creepId = c.id; grp.add(body);
    const hit = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 1.3, 8), new THREE.MeshBasicMaterial({ visible: false })); hit.position.y = 0.65; hit.userData.creepId = c.id; body.add(hit);
    const bg = new THREE.Mesh(barGeo, new THREE.MeshBasicMaterial({ color: 0x000000, depthTest: false, transparent: true })); bg.position.y = BAR_Y; bg.scale.x = 0.9; bg.renderOrder = 10;
    const fg = new THREE.Mesh(barGeo, new THREE.MeshBasicMaterial({ color: c.team === G.myTeam ? 0x4cd964 : 0xff4040, depthTest: false, transparent: true })); fg.position.y = BAR_Y; fg.renderOrder = 11;
    const tr = new THREE.Mesh(barGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true })); tr.renderOrder = 10.5;   // белый след потери ХП
    grp.add(bg, tr, fg); G.scene.add(grp);
    const r = { grp, body, bg, fg, tr, team: c.team, enemy: c.team !== G.myTeam, pos: new THREE.Vector3(c.x, 0, c.z), target: new THREE.Vector3(c.x, 0, c.z), f: c.f, hp: c.hp, maxHp: c.maxHp, alive: true, anim: c.anim, seen: true, t: 0 };
    const hb = new THREE.Group(), hbm = o => new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: o, depthWrite: false, side: THREE.DoubleSide }); const hbr = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.58, 40), hbm(0.95)), hbf = new THREE.Mesh(new THREE.CircleGeometry(0.58, 40), hbm(0.18)); hbr.rotation.x = hbf.rotation.x = -Math.PI / 2; hb.add(hbr, hbf); hb.position.y = 0.07; hb.scale.setScalar(0.95); hb.visible = false; grp.add(hb); r.hbox = hb;   // круг хитбокса на земле вместо проволочного цилиндра   // подсветка хитбокса при наведении
    list.set(c.id, r); r.hit = hit; r.id = c.id;
    const mini = c.kind === 'mini';   // мини-зомби Kasha: своя модель, клипы Idle/Walk/Run/Attack
    createHeroActor(mini ? 'zombie_mini' : 'creep_' + (c.kind === 'ranged' ? 'mage' : 'sword') + '_' + c.team).then(actor => {
      if (!list.has(c.id)) return actor.dispose();
      actor.object.scale.setScalar(mini ? 1.6 : SCALE); r.mini = mini; actor.object.traverse(o => { if (o.isMesh) o.castShadow = true; });
      body.add(actor.object); r.actor = actor; r.cur = ''; r.atkT = 0;
    }).catch(e => console.warn('Модель крипа не загрузилась', e));
    return r;
  }
  return {
    sync(arr) {
      const ids = new Set();
      for (const c of arr) {
        ids.add(c.id); const r = list.get(c.id) || make(c);
        r.target.set(c.x, 0, c.z); r.f = c.f; r.hp = c.hp; r.maxHp = c.maxHp; r.alive = c.alive; r.anim = c.anim;
      }
      for (const [id, r] of list) if (!ids.has(id)) { G.scene.remove(r.grp); if (r.actor) r.actor.dispose(); r.bg.material.dispose(); r.fg.material.dispose(); r.tr.material.dispose(); list.delete(id); }
    },
    onEvent(e) {
      const r = list.get(e.id); if (!r || !r.seen) return;
      if (r.actor) { r.actor.restart('Attack'); r.cur = 'Attack'; r.atkT = 0.8; }
      if (e.tx !== undefined && G.fx) {
        const to = new THREE.Vector3(e.tx, 1.2, e.tz);
        if (e.ranged) {   // маг: белый магический заряд вылетает из посоха и летит в цель
          const from = new THREE.Vector3(r.pos.x + Math.sin(r.f) * 0.5, 1.7, r.pos.z + Math.cos(r.f) * 0.5);
          G.fx.projectileFx(from, to, 0xffffff, 0.28, 0.15, () => G.fx.burstFx(to, 0xffffff, 5, 2, 0.22));
        } else G.fx.burstFx(to, 0xffffff, 4, 2, 0.2);
      }
    },
    update(dt) {
      for (const r of list.values()) {
        r.seen = G.fow.canSee(G.hero, r.target.x, r.target.z);
        if (r.pos.distanceTo(r.target) < 3) r.pos.lerp(r.target, Math.min(1, dt * 18)); else r.pos.copy(r.target);
        r.t = Math.max(0, r.t - dt);
        r.grp.visible = r.seen;
        if (r.hbox) { const on = G.hoverId === r.id && r.alive; r.hbox.visible = on; if (on) r.hbox.children.forEach(m => m.material.color.set(r.enemy ? 0xff3030 : 0x30ff60)); }
        if (r.actor) r.actor.setGlow(G.hoverId === r.id ? (r.enemy ? 0xff3030 : 0x30ff60) : null); r.grp.position.copy(r.pos); r.grp.rotation.y = r.f;
        r.dead = r.dead || !r.alive; if (r.alive) r.dead = false;
        if (r.actor) {
          r.atkT = Math.max(0, (r.atkT || 0) - dt);
          if (!r.alive) { r.deadT = (r.deadT || 0) + dt; r.body.rotation.x = -Math.min(1.4, r.deadT * 4); r.body.position.y = -Math.min(0.5, Math.max(0, r.deadT - 1) * 0.5); r.actor.setSpeed('Walk', 0); }
          else {
            r.deadT = 0; r.body.rotation.x = 0; r.body.position.y = 0;
            if (r.mini) { if (r.atkT <= 0) { const want = r.anim === 'Walk' ? 'Run' : 'Idle'; if (r.cur !== want) { r.cur = want; r.actor.play(want); } } }
            else if (r.atkT <= 0) { const want = r.anim === 'Walk' ? 'Walk' : 'Idle'; if (r.cur !== want) { r.cur = want; r.actor.play('Walk'); r.actor.setSpeed('Walk', want === 'Walk' ? 1 : 0); } }
          }
          r.actor.update(dt);
        }
        r.bg.visible = r.fg.visible = r.tr.visible = r.alive;
        const k = Math.max(0.001, r.hp / r.maxHp); r.fg.scale.x = 0.9 * k; r.fg.position.x = -0.45 * (1 - k);
        r.bg.quaternion.copy(G.camera.quaternion); r.fg.quaternion.copy(G.camera.quaternion);   // полоска лицом к камере
        r.bg.position.set(0, BAR_Y, 0); r.fg.position.y = BAR_Y;
        // сдвиг заполнения в мировых осях камеры
        if (r.alive) { const off = _off.set(-0.45 * (1 - k), 0, 0).applyQuaternion(G.camera.quaternion); r.fg.position.set(off.x, BAR_Y + off.y, off.z);
          const kt = Math.max(k, hpTrail(r, k, dt)); r.tr.quaternion.copy(G.camera.quaternion); r.tr.scale.x = 0.9 * kt; const o2 = _off.set(-0.45 * (1 - kt), 0, 0).applyQuaternion(G.camera.quaternion); r.tr.position.set(o2.x, BAR_Y + o2.y, o2.z); }
      }
    },
    pickEnemy(ray, any) {
      const meshes = []; for (const r of list.values()) if (r.alive && r.seen && (any || r.enemy)) meshes.push(r.hit);
      const h = ray.intersectObjects(meshes); return h.length ? h[0].object.userData.creepId : null;
    },
    enemiesNear(x, z, R) { const o = []; for (const r of list.values()) if (r.alive && r.seen && r.enemy && Math.hypot(r.pos.x - x, r.pos.z - z) <= R) o.push({ id: r.id, x: r.pos.x, z: r.pos.z, hp: r.hp, hero: false }); return o; },   // для авто-атаки
    visionSources() { const o = []; for (const r of list.values()) if (r.alive && !r.enemy) o.push({ x: r.pos.x, z: r.pos.z, r: 8 }); return o; },
    minimapList() { const out = []; for (const r of list.values()) if (r.alive && (!r.enemy || r.seen)) out.push({ team: r.team, x: r.pos.x, z: r.pos.z }); return out; },
    dispose() { for (const r of list.values()) { G.scene.remove(r.grp); if (r.actor) r.actor.dispose(); } list.clear(); }
  };
}
