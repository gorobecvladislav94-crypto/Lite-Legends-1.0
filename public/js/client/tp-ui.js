// Телепорт (предмет tp): кнопка справа снизу от рюкзака, прицеливание мышью (белая линия + круг с «тенью» героя),
// клавиша — моментальный телепорт в точку под курсором, полоска «Телепорт» над героем на 2.5 с. Логику проверяет сервер (match.js startTp).
import * as THREE from 'three';
import { FOUNTAIN_R, TP_CHANNEL } from '../shared/constants.js';
import { tpClamp } from '../shared/rules.js';
import { binds, keyLabel } from './config.js';
import { $, nowSec } from './util.js';

export function createTpUi(G) {
  const btn = $('g-tp'); if (!btn) return { onEvent() {}, update() {}, begin() {}, instant() {}, confirm() {}, cancel() {}, get targeting() { return false; }, dispose() {} };
  btn.innerHTML = '<img src="/icons/tp.png" alt="TP"><span class="tk"></span><span class="tc"></span><div class="tcd"></div>';
  const slot = () => (G.tpCount > 0 ? 0 : -1);   // телепорт — расходник вне слотов, количество приходит в снимке
  let targeting = false;
  const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.3, depthWrite: false });
  const ghost = new THREE.Group();   // «тень» героя: полупрозрачная белая капсула
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.6, 1.9, 14), mat); body.position.y = 1.0; ghost.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.45, 14, 12), mat); head.position.y = 2.3; ghost.add(head);
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.1, 40), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.1; ghost.add(ring);
  const lineGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
  const line = new THREE.Line(lineGeo, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthTest: false }));
  line.renderOrder = 20; line.frustumCulled = false;
  ghost.visible = line.visible = false; G.scene.add(ghost); G.scene.add(line);

  // Голограммы телепорта (свои, союзные и вражеские): в точке назначения — белая «тень» героя с вращающимся кругом, как каст ТП в Доте; в точке старта — такой же круг
  const holos = new Map();
  const ringMat = () => new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false });
  function makeCircle() {
    const g = new THREE.Group();
    const r1 = new THREE.Mesh(new THREE.RingGeometry(1.5, 1.65, 48), ringMat()), r2 = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.0, 6), ringMat()), r3 = new THREE.Mesh(new THREE.RingGeometry(2.1, 2.2, 3), ringMat());
    for (const r of [r1, r2, r3]) { r.rotation.x = -Math.PI / 2; r.position.y = 0.12; g.add(r); }
    g.userData = { r1, r2, r3 }; return g;
  }
  function holoStart(e) {
    holoStop(e.id);
    const dest = new THREE.Group(), src = makeCircle(), dc = makeCircle();
    const hm = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, depthWrite: false });
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.6, 1.9, 14), hm); b.position.y = 1.0; const hd = new THREE.Mesh(new THREE.SphereGeometry(0.45, 14, 12), hm); hd.position.y = 2.3;
    dest.add(dc, b, hd); dest.position.set(e.x, 0, e.z); src.position.set(e.fx, 0, e.fz);
    G.scene.add(dest); G.scene.add(src); holos.set(e.id, { dest, src, dc, hm, t0: nowSec(), dur: e.dur || TP_CHANNEL });
  }
  function holoStop(id) { const h = holos.get(id); if (!h) return; G.scene.remove(h.dest); G.scene.remove(h.src); holos.delete(id); }
  const zones = () => { const z = G.buildings && G.buildings.tpZones ? G.buildings.tpZones() : []; const f = G.fountainPos(); z.push({ x: f.x, z: f.z, r: FOUNTAIN_R }); return z; };
  const point = () => { const m = G.input && G.input.mouseGround; return m ? tpClamp(zones(), m.x, m.z) : null; };
  const setTargeting = v => { targeting = v; ghost.visible = line.visible = v; G.canvas.style.cursor = v ? 'crosshair' : ''; btn.classList.toggle('on', v); };
  const send = () => { const p = point(), s = slot(); if (p && s >= 0) G.dispatch({ type: 'tp', slot: s, x: p.x, z: p.z }); };
  const v3 = new THREE.Vector3();

  btn.addEventListener('click', () => { if (G.hero.alive === false) return; if (targeting) setTargeting(false); else if (slot() >= 0) setTargeting(true); });
  return {
    get targeting() { return targeting; },
    begin() { if (slot() >= 0 && G.hero.alive !== false) setTargeting(true); },
    cancel() { if (targeting) setTargeting(false); },
    confirm() { if (targeting) { send(); setTargeting(false); } },
    instant() { send(); },   // клавиша: сразу, в точку под курсором (ближайшая допустимая)
    onEvent(e) {
      const white = 0xffffff, fx = G.fx; if (!fx) return;
      if (e.e === 'tpstart') { holoStart(e); fx.ringFx(new THREE.Vector3(e.fx, 0.1, e.fz), 0.4, 2.2, white, TP_CHANNEL * 0.4); fx.ringFx(new THREE.Vector3(e.x, 0.1, e.z), 0.4, 2.2, white, TP_CHANNEL * 0.4); }
      else if (e.e === 'tpcancel') holoStop(e.id);
      else if (e.e === 'tpdone') { holoStop(e.id); fx.burstFx(new THREE.Vector3(e.fx, 1, e.fz), white, 18, 3, 0.5); fx.burstFx(new THREE.Vector3(e.x, 1, e.z), white, 24, 4, 0.6); fx.ringFx(new THREE.Vector3(e.x, 0.1, e.z), 0.3, 3, white, 0.5); }
      else if (e.e === 'botcmd' && G.botUi) G.botUi.onEvent(e);
    },
    update() {
      const t = nowSec(), s = slot(), cnt = G.inv ? G.inv.filter(i => i && i.id === 'tp').length : 0, left = ((G.itemCdEnd && G.itemCdEnd.tp) || 0) - t;
      btn.style.opacity = s >= 0 ? '1' : '.35'; btn.querySelector('.tk').textContent = keyLabel(binds.tp); btn.querySelector('.tc').textContent = G.tpCount ? '×' + G.tpCount : '';
      const cd = btn.querySelector('.tcd'); cd.style.display = s >= 0 && left > 0 ? 'flex' : 'none'; if (left > 0) cd.textContent = left >= 10 ? Math.ceil(left) : left.toFixed(1);
      if (targeting && (s < 0 || G.hero.alive === false)) setTargeting(false);
      if (targeting) {   // белая линия от героя к точке + круг с тенью героя
        const p = point(); if (p) {
          const h = G.hero.pos; lineGeo.setFromPoints([new THREE.Vector3(h.x, 0.3, h.z), new THREE.Vector3(p.x, 0.3, p.z)]); ghost.position.set(p.x, 0, p.z);
        }
      }
      for (const [id, h] of holos) {   // анимация кругов; если герой умер/пропал — убираем
        const k = (t - h.t0) / h.dur; if (k > 1.2) { holoStop(id); continue; }
        for (const c of [h.dc, h.src]) { const u = c.userData; u.r1.rotation.z = t * 1.2; u.r2.rotation.z = -t * 2; u.r3.rotation.z = t * 0.8; const sc = 1 + 0.08 * Math.sin(t * 6); c.scale.setScalar(sc); }
        h.hm.opacity = 0.2 + 0.25 * (0.5 + 0.5 * Math.sin(t * 5)); h.dest.children[1].position.y = 1.0 + 0.1 * Math.sin(t * 4);
      }
    },
    dispose() { G.scene.remove(ghost); G.scene.remove(line); for (const id of [...holos.keys()]) holoStop(id); }
  };
}
