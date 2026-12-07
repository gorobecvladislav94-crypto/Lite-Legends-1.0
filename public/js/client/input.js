// Ввод игрока: мышь, колесо, клавиатура. Игру не меняет напрямую — только шлёт команды (G.dispatch).
import * as THREE from 'three';
import { abilOf, getItem } from '../shared/data.js';
import { settings, binds } from './config.js';
import { Sound } from '../audio.js';

export function createInput(G) {
  const { canvas, root, camera } = G;
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const mouseGround = new THREE.Vector3(0, 0, 0);
  const pointer = { x: 0, y: 0, in: false };   // положение курсора для прокрутки у края экрана
  const keysDown = new Set();
  let hoverDummy = false, hoverUnit = null, targeting = null;

  let hintEl = null, hintT = 0;
  function hintMsg(t) { if (!hintEl) { hintEl = document.createElement('div'); hintEl.id = 'g-hint'; (G.ui || document.body).appendChild(hintEl); } hintEl.textContent = t; hintEl.style.display = ''; clearTimeout(hintT); hintT = setTimeout(() => { hintEl.style.display = 'none'; }, 2200); }
  function pick(e) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const onDummy = G.dummySeen && ray.intersectObject(G.world.dummyHit).length > 0;
    const p = new THREE.Vector3();
    const unit = G.remotes ? G.remotes.pickEnemy(ray) : null;   // матч: вражеский герой под курсором
    const any = G.remotes ? G.remotes.pickAny(ray) : null;       // любой юнит — для выбора/подсветки
    const invuln = !unit && G.buildings && G.buildings.pickInvuln ? G.buildings.pickInvuln(ray) : false;
    return { onDummy, unit, any, invuln, p: ray.ray.intersectPlane(plane, p) ? p : null };
  }
  const endTargeting = () => { targeting = null; canvas.style.cursor = ''; };

  // Нажатие способности (клавиша или клик по слоту)
  function pressAbility(k) {
    if (abilOf(G.hero)[k].passive) return;
    G.dispatch({ type: 'cast', key: k, aim: { x: mouseGround.x, z: mouseGround.z }, target: G.remotes ? hoverUnit : (hoverDummy && G.dummySeen ? 'dummy' : null) });
  }
  // Сервер сообщил, что способности нужна цель — ждём клика
  function beginTargeting(k) { targeting = k; canvas.style.cursor = 'pointer'; }

  const onMove = e => {
    if ((e.buttons & 4) && settings.drag) G.cam.drag(e.movementX, e.movementY); // зажатое колесо
    const { p, onDummy, unit, any } = pick(e); if (p) mouseGround.copy(p); hoverDummy = onDummy; hoverUnit = unit;
    G.hoverId = any || (onDummy ? 'dummy' : null);
  };
  const onWinMove = e => { pointer.x = e.clientX; pointer.y = e.clientY; pointer.in = e.target === canvas; };
  const onWinOut = e => { if (!e.relatedTarget) pointer.in = false; };
  const onDown = e => {
    if (e.button !== 0 && e.button !== 2) return;
    const { onDummy, p, unit, any, invuln } = pick(e);
    if (G.tpUi && G.tpUi.targeting) { if (e.button === 0) G.tpUi.confirm(); else G.tpUi.cancel(); return; }   // прицеливание телепорта: ЛКМ — телепортироваться, ПКМ — отмена
    if (e.button === 0 && G.tinfo && !targeting && (any || onDummy)) G.tinfo.select(any || 'dummy');   // ЛКМ по существу — показать его характеристики (не ходьба)
    if (e.button === 2 && G.tinfo) G.tinfo.clear();                                                      // ПКМ — приказ, панель снова своего героя
    if (targeting) { // выбор цели для направленной способности
      const key = targeting; endTargeting();
      if (e.button === 0 && onDummy) G.dispatch({ type: 'castOrder', key });
      else if (e.button === 0 && unit) G.dispatch({ type: 'castOrder', key, target: unit });
      return;
    }
    if (invuln) hintMsg(G.prep > 0 ? 'Цель неуязвима (идёт подготовка к бою)' : 'Цель неуязвима: сначала уничтожьте предыдущие строения');   // Т2 — после Т1, Т3 — после Т2 (как в Доте)
    if (e.button !== 2) return;   // ЛКМ не ходит и не атакует (только выбор и прицеливание способностей)
    if (unit) { G.dispatch({ type: 'attack', target: unit }); Sound.voice((G.hero && G.hero.hero) || 'knight'); }
    else if (onDummy) { G.dispatch({ type: 'attack' }); Sound.voice((G.hero && G.hero.hero) || 'knight'); }   // в пробе реплика — героя игрока (у Sans раньше звучал Knight)
    else if (p) { G.dispatch({ type: 'move', x: p.x, z: p.z }); Sound.voice((G.hero && G.hero.hero) || 'knight'); }
  };
  // АВТО-АТАКА (клавиша не задана по умолчанию): герой идёт в точку курсора и бьёт врагов в радиусе AUTO_R от точки — сначала с меньшим HP (при равенстве — ближайшего); убил — берёт следующего. Любая ручная команда мышью / «Стоп» выключают.
  let auto = null; const AUTO_R = 12;
  const autoTimer = setInterval(() => {
    if (!auto || !G.hero || G.hero.alive === false) { if (auto && G.hero && G.hero.alive === false) auto = null; return; }
    const now = performance.now(), c = [];
    if (G.remotes) { c.push(...G.remotes.enemiesNear(auto.x, auto.z, AUTO_R)); if (G.creeps) c.push(...G.creeps.enemiesNear(auto.x, auto.z, AUTO_R)); }
    else if (G.dummySeen && G.dummy) c.push({ id: 'dummy', x: G.dummy.pos.x, z: G.dummy.pos.z, hp: 0 });
    if (!c.length) { auto.tgt = null; if (Math.hypot(G.hero.pos.x - auto.x, G.hero.pos.z - auto.z) > 1.5 && now - auto.last > 800) { auto.last = now; G.dispatch({ type: 'move', x: auto.x, z: auto.z }); } return; }
    c.sort((a, b) => a.hp - b.hp || Math.hypot(a.x - G.hero.pos.x, a.z - G.hero.pos.z) - Math.hypot(b.x - G.hero.pos.x, b.z - G.hero.pos.z));
    const t = c[0];
    if (auto.tgt !== t.id || now - auto.last > 1500) { auto.tgt = t.id; auto.last = now; G.dispatch(t.id === 'dummy' ? { type: 'attack' } : { type: 'attack', target: t.id }); }
  }, 200);
  const onWheel = e => { e.preventDefault(); G.cam.zoomBy(e.deltaY); };
  const onMiddle = e => { if (e.button === 1) e.preventDefault(); };
  const onCtx = e => e.preventDefault();
  const onKeyUp = e => keysDown.delete(e.code);
  const onBlur = () => keysDown.clear();
  const onKey = e => {
    if (G.settingsUi.handleKey(e)) return;
    if (e.code === 'Escape' && G.tpUi && G.tpUi.targeting) { G.tpUi.cancel(); return; }
    if (e.code === 'Escape') { if (G.settingsUi.isOpen()) G.settingsUi.toggle(false); else G.stop(); return; }
    if (G.settingsUi.isOpen()) return;
    keysDown.add(e.code);
    if (e.repeat) return;
    const act = Object.keys(binds).find(a => binds[a] === e.code);
    if (act === 'autoatk') { auto = { x: mouseGround.x, z: mouseGround.z, last: 0, tgt: null }; G.dispatch({ type: 'move', x: auto.x, z: auto.z }); }
    else if (act === 'stop') { auto = null; endTargeting(); G.dispatch({ type: 'stop' }); }
    else if (act === 'tp') { if (G.tpUi) G.tpUi.instant(); }
    else if (act === 'center') G.cam.center(G.hero.pos);
    else if (act && abilOf(G.hero)[act]) pressAbility(act);
    else if (act && /^item[0-5]$/.test(act)) {
      const slot = Number(act.slice(4)), it = G.inv[slot];
      // target — союзный герой под курсором (для allyUse; сервер сам проверит)
      if (it && getItem(it.id) && getItem(it.id).active) G.dispatch({ type: 'useItem', slot, target: typeof G.hoverId === 'number' ? G.hoverId : undefined });
      else if (it && it.id === 'tp' && G.tpUi) G.tpUi.instant();
    }
  };

  window.addEventListener('pointermove', onWinMove);
  window.addEventListener('mouseout', onWinOut);
  window.addEventListener('keydown', onKey);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);
  canvas.addEventListener('mousedown', onMiddle);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('contextmenu', onCtx);

  return {
    pointer, keysDown, pressAbility, beginTargeting, mouseGround,
    isHoveringDummy: () => hoverDummy,
    dispose() {
      window.removeEventListener('pointermove', onWinMove);
      window.removeEventListener('mouseout', onWinOut);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur); clearInterval(autoTimer);
    }
  };
}
