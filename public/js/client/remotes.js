// Остальные герои матча на клиенте (союзники, враги, боты): модель, анимации, кольцо команды, полоска HP.
// Состояние приходит от сервера (msnap.units); здесь только отображение. Свой герой рисует client/hero.js.
import * as THREE from 'three';
import { createHeroActor } from '../models.js';
import { HERO, getHero } from '../shared/data.js';
import { HERO_RING_R } from '../shared/constants.js';
import { U } from '../shared/constants.js';
import { ABIL } from '../shared/data.js';
import { nowSec } from './util.js';
import { shieldTotals } from '../shared/rules.js';
import { Sound } from '../audio.js';
import { createTrail, trailActive } from './trail.js';
import { createBuffVfx, buffVfxKinds, setRedTint } from './buffvfx.js';

const COLORS = { light: 0x4caf50, dark: 0xd9534f };

export async function createRemotes(G, units, meId) {
  const list = new Map();   // id -> { actor, group, hpFg, ring, hit, st: последнее состояние, anim }
  const hitMeshes = [];
    for (const u of units) {
    if (u.id === meId) continue;
    const hdef = getHero(u.hero), actor = await createHeroActor(hdef.model);   // герой берётся из u.hero (в матче — из конфига/снимка)
     actor.object.scale.setScalar(hdef.scale || 1);
    actor.object.traverse(o => { if (o.isMesh) o.castShadow = true; });
    actor.play('Idle');
    G.scene.add(actor.object);
    const ring = new THREE.Mesh(new THREE.RingGeometry(HERO_RING_R - 0.035, HERO_RING_R, 48), new THREE.MeshBasicMaterial({ color: 0xcfcfcf, transparent: true, opacity: 0.75, side: THREE.DoubleSide, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.06; G.scene.add(ring);
    const hit = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.0, 3.4, 10), new THREE.MeshBasicMaterial({ visible: false }));
    hit.userData.unitId = u.id; G.scene.add(hit); hitMeshes.push(hit);
    list.set(u.id, { id: u.id, heroId: hdef.id, actor, ring, frame: null, enemy: u.team !== G.myTeam, hit, mana: 1, maxMana: 1, debuffs: [], team: u.team, pos: new THREE.Vector3(u.pos.x, 0, u.pos.z), target: new THREE.Vector3(u.pos.x, 0, u.pos.z), facing: u.facing, anim: 'Idle', cur: '', alive: true, hp: 1, maxHp: 1, seen: true });
  }

  // Табло убийств сверху по центру
  const score = document.createElement('div');
  score.style.cssText = 'position:absolute;top:44px;left:50%;transform:translateX(-50%);padding:4px 16px;background:rgba(0,0,0,.55);color:#fff;border-radius:8px;font:600 16px sans-serif;z-index:5;pointer-events:none';
  // ui пересоздаётся при создании HUD, поэтому табло добавляем при первом обновлении

  const swapHero = async (r, id) => {   // меняем модель героя на лету, без хардкода конкретных героев
    r.swapping = true; const hdef = getHero(id);
    try { const a = await createHeroActor(hdef.model); a.object.scale.setScalar(hdef.scale || 1); a.object.traverse(o => { if (o.isMesh) o.castShadow = true; }); a.play('Idle'); G.scene.add(a.object); const old = r.actor; r.actor = a; r.heroId = hdef.id; r.cur = ''; if (r.frame && r.frame.setName) r.frame.setName(hdef.name); try { old.dispose(); } catch (e) { /* ок */ } } catch (e) { console.warn('swapHero', e); }
    r.swapping = false;
  };
  const restart = (r, len, clip = 'Attack') => { const cl = r.actor.duration(clip); if (cl > 0 && len) r.actor.setSpeed(clip, cl / len); r.actor.restart(clip); r.cur = 'Attack'; };

  return {
    // Новый снимок: запоминаем, куда сдвинулись герои
    sync(units) {
      let l = 0, d = 0;
      for (const u of units) {
        if (u.team === 'light') l += u.kills; else d += u.kills;
        const r = list.get(u.id); if (!r) continue;
        if (u.hero && r.heroId !== u.hero && !r.swapping) swapHero(r, u.hero);   // сервер сказал, что это другой герой (Sans вместо Knight)
        if (u.dc !== undefined) r.dc = !!u.dc;
        r.target.set(u.pos.x, 0, u.pos.z); r.facing = u.facing; r.anim = u.anim; r.alive = u.alive; r.hp = u.hp; r.maxHp = u.maxHp; r.mana = u.mana; r.maxMana = u.maxMana; r.debuffs = u.debuffs; r.itemBuff = u.itemBuff; r.ak = u.ak;
        if (u.alive && !r.wasAlive) r.pos.copy(r.target);
        r.wasAlive = u.alive;
      }
    },
    // События чужих героев: удар, способность
    onEvent(e) {
      const r = list.get(e.id); if (!r) return;
      if (e.e === 'swing') restart(r, e.len, e.side ? 'Attack2' : 'Attack');
      else if (e.e === 'autohit') { if (e.bone && r.seen && G.sansFx) { G.sansFx.bone(r.pos, r.facing, e.side, { x: e.tx, z: e.tz }); return; } if (r.seen) { Sound.hitAt(r.pos.x, r.pos.z); if (e.tx !== undefined) G.fx.burstFx(new THREE.Vector3(e.tx, 1.5, e.tz), 0xffffff, 6, 2.5, 0.25); } }
      else if (e.e === 'cast') {
        if ((units.find(x => x.id === e.id) || {}).hero === 'sans') { restart(r, 0.45); return; }
        if ((units.find(x => x.id === e.id) || {}).hero === 'kasha') { restart(r, 0.45, 'Cast'); return; }
        restart(r, 0.45); if (r.seen) Sound.cast(e.key, r.pos.x, r.pos.z, (units.find(x => x.id === e.id) || {}).hero);
        const ab = ABIL[e.key], dir = new THREE.Vector3(e.dx, 0, e.dz), p = r.pos;
        if (e.key === 'q') G.fx.fireFx(p, dir, ab.range * U, ab.angle);
        else if (e.key === 'w') G.fx.ringFx(p.clone().addScaledVector(dir, 1.2), 0.3, 1.8, 0xffe36a, 0.35);
        else if (e.key === 'r') G.fx.ringFx(p, 0.5, 3, 0x55aaff, 0.6);
        else if (e.key === 'f') { G.fx.ringFx(p, 0.5, ab.radius * U, 0xc9a16a, 0.8, 0.08); G.fx.burstFx(p.clone().setY(0.3), 0x8a7050, 30, 6, 0.9); }
      }
    },
    update(dt) {
      for (const r of list.values()) {
        // пока туман считает клиент (серверный — позже). С низины не видно хайграунд (там, где свой герой не стоит)
        const hg = G.map ? G.map.highground(r.target.x, r.target.z) : null;
        const onHg = !hg || hg === G.myTeam || G.map.highground(G.hero.pos.x, G.hero.pos.z) === hg ||   // хайграунд врага виден, только если на нём стоит союзник (или вард — позже)
          (G.vsrc || []).some(s => G.map.highground(s.x, s.z) === hg && Math.hypot(s.x - r.target.x, s.z - r.target.z) < s.r);
        r.seen = G.fow.canSee(G.hero, r.target.x, r.target.z) && onHg;
        if (r.pos.distanceTo(r.target) < 3) r.pos.lerp(r.target, Math.min(1, dt * 18)); else r.pos.copy(r.target);
        const vis = r.seen;
        r.actor.setGlow(G.hoverId === r.id ? (r.enemy ? 0xff3030 : 0x30ff60) : null);
        r.actor.object.visible = vis; r.ring.visible = vis; r.hit.visible = false;
        if (r.anim === 'Walk' || r.anim === 'Idle' || r.anim === 'Death') { if (r.cur !== r.anim) { r.cur = r.anim; r.actor.play(r.anim); } }
        else r.cur = r.anim;
        r.deadT = r.alive === false ? (r.deadT || 0) + dt : 0;   // смерть: после анимации падения герой проваливается под землю и исчезает (как крип)
        const sink = r.deadT > 1.2 ? Math.min(1, (r.deadT - 1.2) / 1.4) : 0;
        r.actor.object.position.set(r.pos.x, -sink * 2.6, r.pos.z); r.ring.position.set(r.pos.x, 0.06, r.pos.z); if (r.alive === false) r.ring.visible = false;
        if (sink >= 1) r.actor.object.visible = false;
        let dr = r.facing - r.actor.object.rotation.y; dr = Math.atan2(Math.sin(dr), Math.cos(dr));
        r.actor.object.rotation.y += dr * Math.min(1, dt * 14);
        r.actor.update(dt);
        if (!r.trail) r.trail = createTrail(G.scene);
        r.trail.update(dt, r.pos, r.alive && trailActive(r.itemBuff, nowSec()), vis && r.alive, G.fx);   // след активки у других героев
        setRedTint(r.actor.object, buffVfxKinds(r.itemBuff, nowSec()).has('blood') && r.alive !== false);   // красноватый тон модели у других героев (vfx:'blood')
        if (!r.bvfx) r.bvfx = createBuffVfx(G.scene);
        r.bvfx.update(dt, r.pos, buffVfxKinds(r.itemBuff, nowSec()), vis && r.alive, G.fx, shieldTotals(r.itemBuff, nowSec()));   // аура / листья у других героев
        if (!r.frame) r.frame = G.hud.remoteFrame(getHero((units.find(x => x.id === r.id) || {}).hero).name, r.enemy);   // рамка как у своего героя (HUD создаётся после сцены, поэтому лениво)
        if (G.akFx) G.akFx.updateUnit(r.id, r.actor.object, r.pos, r.ak, vis && r.alive, nowSec(), dt);   // Akane: свечение по стакам и ауры баффов
        r.frame.update(r.pos, vis && r.alive, r.hp, r.maxHp, r.mana, r.maxMana, r.debuffs, shieldTotals(r.itemBuff, nowSec()));
      }
    },
    actorOf(id) { const r = list.get(id); return r ? r.actor : null; },
    posOf(id) { const r = list.get(id); return r ? r.pos : null; },
    // Какой видимый живой враг под лучом мыши (id или null)
    pickEnemy(ray) {
      const meshes = hitMeshes.filter(m => { const r = list.get(m.userData.unitId); return r && r.alive && r.seen && r.team !== G.myTeam; });
      for (const m of meshes) { m.position.set(list.get(m.userData.unitId).pos.x, 1.3, list.get(m.userData.unitId).pos.z); m.updateMatrixWorld(); }
      const h = ray.intersectObjects(meshes);
      if (h.length) return h[0].object.userData.unitId;
      return (G.creeps && G.creeps.pickEnemy(ray)) || (G.buildings && G.buildings.pickEnemy(ray)) || null;   // иначе — вражеский крип или строение
    },
    // Любое видимое существо под курсором (герой/крип/строение, свой или чужой) — для выбора и подсветки
    pickAny(ray) {
      const meshes = hitMeshes.filter(m => { const r = list.get(m.userData.unitId); return r && r.alive && r.seen; });
      for (const m of meshes) { const r = list.get(m.userData.unitId); m.position.set(r.pos.x, 1.3, r.pos.z); m.updateMatrixWorld(); }
      const h = ray.intersectObjects(meshes);
      if (h.length) return h[0].object.userData.unitId;
      return (G.creeps && G.creeps.pickEnemy(ray, true)) || (G.buildings && G.buildings.pickEnemy(ray, true)) || null;
    },
    enemiesNear(x, z, R) { const o = []; for (const [id, r] of list) if (r.alive && r.seen && r.team !== G.myTeam && Math.hypot(r.pos.x - x, r.pos.z - z) <= R) o.push({ id, x: r.pos.x, z: r.pos.z, hp: r.st && r.st.hp != null ? r.st.hp : (r.hp || 0), hero: true }); return o; },   // для авто-атаки
    // Видимые враги и все союзники для миникарты
    visionSources(R) { const o = []; for (const r of list.values()) if (r.alive && !r.enemy) o.push({ x: r.pos.x, z: r.pos.z, r: R }); return o; },
    minimapList() { const out = []; for (const r of list.values()) if (r.alive && (r.team === G.myTeam || r.seen)) out.push({ team: r.team, x: r.pos.x, z: r.pos.z }); return out; },
    nearestEnemyPos() {
      let best = null, bd = 1e9;
      for (const r of list.values()) if (r.team !== G.myTeam && r.alive) { const d = r.target.distanceTo(G.hero.pos); if (d < bd) { bd = d; best = r.target; } }
      return best;
    },
    dispose() { score.remove(); for (const r of list.values()) { r.actor.dispose(); if (r.bvfx) r.bvfx.dispose(); if (r.trail) r.trail.dispose(); if (r.frame) r.frame.remove(); } }
  };
}
