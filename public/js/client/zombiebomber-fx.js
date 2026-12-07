// Визуал Kasha (Zombie Bomber): выстрелы пистолета, гранаты Q/W, канал и взрыв ульта, мини-зомби. Только картинка: урон и логика — shared/match.js (события 'zbfx', net.js).
// Клипы модели: Cast (скилы), Ultimate (5 с, канал), Ult_Explosion (0.8 с, выстрел). Якоря: Muzzle_Pistol, Muzzle_Launcher.
import * as THREE from 'three';
import { Sound } from '../audio.js';

export function createZombieBomberFx(G) {
  // Оптимизация: НИКАКИХ PointLight (добавление/удаление источников света заставляет three.js перекомпилировать шейдеры → фризы) — вспышки рисуются светящимися шарами muzzleFx; частиц мало
  const flash = (pos, color, i) => G.fx.muzzleFx(pos, color, Math.min(2.2, 0.35 + i * 0.045));
  const v = new THREE.Vector3(), timers = [], glows = new Map();   // glows: id -> { light, t }
  const later = (sec, fn) => timers.push({ t: sec, fn });
  const actorOf = id => (!G.matchMode || id === G.meId ? G.actor : (G.remotes && G.remotes.actorOf ? G.remotes.actorOf(id) : null));
  const muzzle = (id, name) => { const a = actorOf(id); const n = a && a.object.getObjectByName(name); if (!n) return null; a.object.updateMatrixWorld(true); return n.getWorldPosition(new THREE.Vector3()); };
  const unitPos = id => { if (!G.matchMode || id === G.meId) return G.hero.pos; return G.remotes && G.remotes.posOf ? G.remotes.posOf(id) : null; };
  const play = (id, clip, len) => { const a = actorOf(id); if (!a) return; const d = a.duration(clip); if (d > 0 && len) a.setSpeed(clip, d / len); a.restart(clip); };
  const P = (x, z, y = 0.06) => new THREE.Vector3(x, y, z);
  const lob = (from, to, color, dur, onHit) => {   // граната летит параболой
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 8), new THREE.MeshBasicMaterial({ color })); G.scene.add(m); let t = 0, tick = 0;
    const it = { t: 0, fn: null }; timers.push(it);
    it.fn = null; it.tick = dt => { t += dt; const k = Math.min(1, t / dur); m.position.lerpVectors(from, to, k); m.position.y += Math.sin(k * Math.PI) * 2.2; if ((tick = (tick + 1) % 4) === 0) G.fx.burstFx(m.position, color, 1, 0.5, 0.25); if (k >= 1) { G.scene.remove(m); m.geometry.dispose(); m.material.dispose(); onHit && onHit(); return true; } return false; };
  };
  function onEvent(e) {
    const fx = G.fx;
    switch (e.kind) {
      case 'shot': {   // дульная вспышка, трассер и гильза
        const a = muzzle(e.id, 'Muzzle_Pistol'), up = unitPos(e.id); const from = a || (up ? new THREE.Vector3(up.x, 1.2, up.z) : null); if (!from) break;
        const to = new THREE.Vector3(e.tx, 1.2, e.tz); Sound.shotAt(from.x, from.z);
        flash(from, 0xffd27a, 14, 0.05); fx.burstFx(from, 0xffc860, 3, 2.5, 0.12);
        fx.projectileFx(from, to, 0xffe9a8, 0.08, 0.06, () => fx.burstFx(to, 0xffffff, 3, 2.5, 0.2));
        fx.burstFx(from.clone().add(new THREE.Vector3(0.1, 0, 0)), 0xd9a441, 3, 1.5, 0.5);   // гильза
        break;
      }
      case 'q': case 'w': {   // гранатомёт/граната: вылет с запозданием из Muzzle_Launcher; на земле — круг-предупреждение
        const col = e.kind === 'q' ? 0xff7a1a : 0x7dff3a, from = muzzle(e.id, 'Muzzle_Launcher') || (unitPos(e.id) ? new THREE.Vector3(unitPos(e.id).x, 1.3, unitPos(e.id).z) : null);
        fx.ringFx(P(e.x, e.z), e.radius, e.radius, col, e.delay, 0.07);
        if (from) later(0.3, () => { const f2 = muzzle(e.id, 'Muzzle_Launcher') || from; flash(f2, col, 18, 0.15); lob(f2, P(e.x, e.z, 0.3), col, Math.max(0.2, e.delay - 0.3)); });
        break;
      }
      case 'q_hit': { const c = P(e.x, e.z); fx.ringFx(c, 0.3, e.radius, 0xff7a1a, 0.5, 0.08); fx.waveFx(c, 0xff5a10, 0.5, e.radius); fx.burstFx(c.clone().setY(0.4), 0xff8a2a, 14, 5, 0.8); flash(c.clone().setY(1), 0xff9a40, 35, 0.4); G.cam.addShake(0.3); break; }
      case 'w_hit': { const c = P(e.x, e.z); fx.ringFx(c, 0.3, e.radius, 0x7dff3a, 0.7, 0.08); fx.waveFx(c, 0x5fdc30, 0.7, e.radius); fx.burstFx(c.clone().setY(0.5), 0x8cff4a, 16, 3, 1.1); flash(c.clone().setY(1), 0x9aff60, 22, 0.4); break; }
      case 'ult_start': {   // Ultimate: канал; красное свечение у гранатомёта копится
        play(e.id, 'Ultimate', 0); glows.set(e.id, { t: 0, ch: e.channel });
        break;
      }
      case 'bite': { const c = P(e.x, e.z, 1.3); G.fx.burstFx(c, 0xb01818, 4, 3, 0.35); flash(c, 0xff4030, 8, 0.1); break; }
      case 'ult_fire': {   // Ult_Explosion: выстрел из Muzzle_Launcher в точку, полёт ~0.5 с
        play(e.id, 'Ult_Explosion', 0); glows.delete(e.id);
        const from = muzzle(e.id, 'Muzzle_Launcher'); const to = P(e.x, e.z, 0.4);
        if (from) { flash(from, 0xff5020, 30, 0.2); fx.burstFx(from, 0xff7030, 7, 4, 0.4); lob(from, to, 0xff3a10, Math.max(0.2, e.delay)); }
        fx.ringFx(P(e.x, e.z), 0.5, e.radius, 0xff3a10, e.delay, 0.07);
        break;
      }
      case 'ult_hit': { const c = P(e.x, e.z); fx.ringFx(c, 0.3, e.radius, 0xff6a20, 0.7, 0.08); fx.ringFx(c, 0.2, e.radius * 0.6, 0xffe0a0, 0.5, 0.09); fx.waveFx(c, 0xff5a10, 0.7, e.radius); fx.burstFx(c.clone().setY(0.5), 0xff8a2a, 24, 7, 1.0); fx.burstFx(c.clone().setY(1), 0x403030, 10, 3, 1.4); flash(c.clone().setY(1.2), 0xffaa50, 60, 0.6); G.cam.addShake(1.0); break; }
      case 'ult_break': case 'ult_end': glows.delete(e.id); break;
      case 'mini_spawn': { const c = P(e.x, e.z); fx.burstFx(c.clone().setY(0.3), 0x6bd13a, 7, 3, 0.7); fx.ringFx(c, 0.2, 1.4, 0x6bd13a, 0.5, 0.08); break; }
      case 'mini_boom': { const c = P(e.x, e.z); fx.ringFx(c, 0.2, e.radius, 0xff8a2a, 0.4, 0.08); fx.burstFx(c.clone().setY(0.6), 0xff8a2a, 9, 5, 0.6); flash(c.clone().setY(1), 0xffaa50, 20, 0.25); break; }
    }
  }
  return {
    onEvent,
    update(dt) {
      for (let i = timers.length - 1; i >= 0; i--) { const t = timers[i]; if (t.tick) { if (t.tick(dt)) timers.splice(i, 1); } else { t.t -= dt; if (t.t <= 0) { timers.splice(i, 1); t.fn(); } } }
      for (const [id, g] of glows) {   // нарастающее красное свечение у Muzzle_Launcher: раз в 0.15 с (поиск узла и обновление матриц — дорогие)
        g.t += dt; g.a = (g.a || 0) + dt; if (g.a < 0.15) continue; g.a = 0; const m = muzzle(id, 'Muzzle_Launcher'); if (!m) continue; const k = Math.min(1, g.t / g.ch);
        G.fx.burstFx(m, 0xff3a20, 1, 1 + k * 2, 0.3); if (Math.random() < 0.3 + k * 0.5) flash(m, 0xff2a10, 8 + k * 16);
      }
    }
  };
}
