// Герой на клиенте: модель, анимации и эффекты. Состояние и правила приходят от сервера (net.js / shared/sim.js).
import * as THREE from 'three';
import { Sound } from '../audio.js';
import { U, HERO_START } from '../shared/constants.js';
import { ABIL } from '../shared/data.js';
import { emptySkills, emptyCooldowns } from '../shared/rules.js';
import { fmt, nowSec } from './util.js';
import { settings } from './config.js';
import { createTrail, trailActive } from './trail.js';
import { createBuffVfx, buffVfxKinds, setRedTint } from './buffvfx.js';
import { shieldTotals } from '../shared/rules.js';

export function createHeroState() {
  return {
    level: 1, pos: new THREE.Vector3(HERO_START.x, 0, HERO_START.z), facing: Math.PI, hp: 1, mana: 1,
    cd: emptyCooldowns(), stanceEnd: 0, stanceDur: 0, anim: 'Idle', skill: emptySkills(), attr: 0, itemBuff: {}, alive: true, respawnAt: 0
  };
}

export function createHeroView(G) {
  const { actor } = G;
  let animCur = '';
  const trail = createTrail(G.scene);
  const bvfx = createBuffVfx(G.scene);
  const up = new THREE.Vector3(0, 1, 0);

  actor.object.position.copy(G.hero.pos);
  actor.object.rotation.y = G.hero.facing;
  actor.object.traverse(o => { if (o.isMesh) o.castShadow = true; });
  G.scene.add(actor.object);

  const dummyHit = () => new THREE.Vector3(G.dummy.pos.x, 1.5, G.dummy.pos.z);
  const restartAttack = (len, clip = 'Attack') => {
    const cl = actor.duration(clip); if (cl > 0) actor.setSpeed(clip, cl / len);
    actor.restart(clip); animCur = 'Attack';
  };

  // События сервера → эффекты и звук
  function onEvent(e) {
    const { fx } = G, hero = G.hero;
    switch (e.e) {
      case 'float':
        if (e.dk) {   // числа урона: только если включено в настройках (Игра → Индикация урона) и разрешена эта категория
          const S = settings; let ok = S.dmgOn;
          if (ok) {
            const ally = e.tt === G.myTeam;
            ok = e.dk === 'dummy' ? S.dmgEnemyCreep : e.dk === 'hero' ? (e.tid === G.meId ? S.dmgMe : ally ? S.dmgAllyHero : S.dmgEnemyHero) : e.dk === 'creep' ? (ally ? S.dmgAllyCreep : S.dmgEnemyCreep) : S.dmgBld;
          }
          if (!ok) break;
        }
        G.hud.floatText(new THREE.Vector3(e.x, 0, e.z), e.text != null ? e.text : fmt(e.v), e.color); break;
      case 'marker': fx.markerFx({ x: e.x, z: e.z }); break;
      case 'attack-order': fx.burstFx(dummyHit(), 0xff5544, 6, 2, 0.3); break;
      case 'need-target': G.input.beginTargeting(e.key); break;
      case 'swing': restartAttack(e.len, e.side ? 'Attack2' : 'Attack'); break;   // Sans чередует правую (Attack) и левую (Attack2) руку
      case 'autohit': {
        if (e.bone && G.sansFx) { G.sansFx.bone(hero.pos, hero.facing, e.side, { x: e.tx, z: e.tz }); break; }
        Sound.hitAt(hero.pos.x, hero.pos.z);
        const away = new THREE.Vector3(hero.pos.x - G.dummy.pos.x, 0, hero.pos.z - G.dummy.pos.z).normalize();
        fx.burstFx(dummyHit().addScaledVector(away, 0.5), 0xffffff, 6, 2.5, 0.25);
        break;
      }
      case 'cast': {
        if (hero.hero === 'sans') { restartAttack(0.45, 'Attack'); break; }
        if (hero.hero === 'kasha') { restartAttack(0.45, 'Cast'); break; }   // визуал Kasha — client/zombiebomber-fx.js по событию zbfx   // визуал Sans — client/sans-fx.js по событию sansfx
        restartAttack(0.45); Sound.cast(e.key, hero.pos.x, hero.pos.z, hero.hero);
        const ab = ABIL[e.key], dir = new THREE.Vector3(e.dx, 0, e.dz), hp = hero.pos, hit = dummyHit();
        if (e.key === 'q') {
          fx.fireFx(hp, dir, ab.range * U, ab.angle);
          fx.flashFx(hp.clone().addScaledVector(dir, 1.5), 0xff7a1a, 25, 0.5);
          if (e.hit) fx.burstFx(hit, 0xff8a2a, 14);
        } else if (e.key === 'w') {
          const wp = hp.clone().addScaledVector(dir, 1.2);
          fx.ringFx(wp, 0.3, 1.8, 0xffe36a, 0.35); fx.waveFx(wp, 0xffe36a, 0.35, 1.8); fx.flashFx(wp, 0xffe36a, 20, 0.3);
          if (e.hit) fx.burstFx(hit, 0xffe36a, 16);
        } else if (e.key === 'r') {
          fx.ringFx(hp, 0.5, 3, 0x55aaff, 0.6); fx.waveFx(hp, 0x55aaff, 0.6, 3);
        } else if (e.key === 'f') {
          fx.ringFx(hp, 0.5, ab.radius * U, 0xc9a16a, 0.8, 0.08);
          fx.ringFx(hp, 0.2, ab.radius * U * 0.6, 0xffe0a0, 0.6, 0.09);
          fx.burstFx(hp.clone().setY(0.3), 0x8a7050, 40, 6, 0.9);
          fx.waveFx(hp, 0xc9a16a, 0.9, ab.radius * U); fx.flashFx(hp, 0xffcc88, 30, 0.5);
          G.cam.addShake(0.6);
        }
        break;
      }
    }
  }

  function update(dt) {
    const hero = G.hero, t = nowSec();
    // Позиция: из локальной симуляции берём как есть, по сети — плавно догоняем снимок
    if (G.net.smooth && hero.pos.distanceTo(G.heroTarget) < 3) hero.pos.lerp(G.heroTarget, Math.min(1, dt * 18));
    else hero.pos.copy(G.heroTarget);
    // Анимация: ходьба/покой — от состояния, атака запускается событиями
    if (hero.anim === 'Walk' || hero.anim === 'Idle' || hero.anim === 'Death') {
      if (animCur !== hero.anim) { animCur = hero.anim; actor.play(hero.anim); }
      if (hero.anim === 'Walk') actor.setSpeed('Walk', G.st.ms / 300);
    } else animCur = hero.anim;

    actor.object.position.copy(hero.pos);
    G.deadT = hero.alive === false ? (G.deadT || 0) + dt : 0;   // смерть: проваливаемся под землю
    { const sink = G.deadT > 1.2 ? Math.min(1, (G.deadT - 1.2) / 1.4) : 0; actor.object.position.y = -sink * 2.6; actor.object.visible = sink < 1; }
    let dr = hero.facing - actor.object.rotation.y;
    dr = Math.atan2(Math.sin(dr), Math.cos(dr));
    actor.object.rotation.y += dr * Math.min(1, dt * 14);
    actor.update(dt);

    trail.update(dt, hero.pos, trailActive(hero.itemBuff, t), true, G.fx);   // красный след активки (Boots of Speed V2)
    setRedTint(actor.object, buffVfxKinds(hero.itemBuff, t).has('blood') && hero.alive !== false);   // красноватый тон модели при активке с vfx:'blood'
    bvfx.update(dt, hero.pos, buffVfxKinds(hero.itemBuff, t), hero.alive !== false, G.fx, shieldTotals(hero.itemBuff, t));   // зелёная аура / листья от баффов предметов
    if (G.akFx) G.akFx.updateUnit('me', actor.object, hero.pos, hero.ak, hero.alive !== false, t, dt);   // Akane
    // Аура защитной стойки
    const { aura } = G.world, on = t < hero.stanceEnd;
    aura.visible = on;
    if (on) { aura.position.set(hero.pos.x, 0.07, hero.pos.z); aura.scale.setScalar(1.1 + Math.sin(t * 4) * 0.08); }
  }
  return { onEvent, update };
}
