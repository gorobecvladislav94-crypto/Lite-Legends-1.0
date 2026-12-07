// 3D-режим редактора карты: вся карта с игровой графикой (земля, река, деревья, камни, заборы, башни/бараки/трон — GLB),
// выделение и перетаскивание объектов, кемпы (зоны крипов), покраска пола текстурами, свои тропинки.
// Правки пишутся в тот же объект ED, что и у 2D-редактора (b/c/o + g — покраска, tr — тропы).
import * as THREE from 'three';
import { createMap, setMapEdits } from './shared/map.js';
import { buildMapScenery } from './client/mapworld.js';
import { createHeroActor } from './models.js';

export const PAINTS = { grass: ['Трава', '#3f7d37'], dirt: ['Земля', '#8f7b52'], stone: ['Камень', '#5d5a63'], sand: ['Песок', '#c9b98a'], snow: ['Снег', '#e8eef2'], dark: ['Тёмная земля', '#2c2830'], lava: ['Лава', '#c8401a'], water: ['Вода', '#2d6f9c'] };

const stubFow = { applyFow(mat) {
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    if (prev) prev.call(mat, sh, r);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vFowPos;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvFowPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vFowPos;');
  };
  return mat;
} };

export function open3D(ctx) {
  const { items, cur, set, ED, onClose, onChange } = ctx;
  ED.g = ED.g || []; ED.tr = ED.tr || [];
  const ov = document.createElement('div');
  ov.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#0b1016;display:flex;flex-direction:column;font:13px sans-serif;color:#eee';
  ov.innerHTML = '<div id="m3-bar" style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:6px 10px;background:#1b2530;border-bottom:1px solid #345"></div><div id="m3-wrap" style="position:relative;flex:1;min-height:0"></div>';
  document.body.appendChild(ov);
  const bar = ov.querySelector('#m3-bar'), wrap = ov.querySelector('#m3-wrap');
  const btn = (t, f, title) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = t; b.title = title || ''; b.onclick = f; b.style.cssText = 'padding:4px 9px;cursor:pointer'; bar.appendChild(b); return b; };
  const lab = (t, el) => { const l = document.createElement('label'); l.textContent = t + ' '; l.appendChild(el); bar.appendChild(l); return el; };
  const rng = (min, max, step, v) => { const e = document.createElement('input'); e.type = 'range'; e.min = min; e.max = max; e.step = step; e.value = v; e.style.width = '90px'; return e; };
  let mode = 'select', paintType = 'dirt', trStart = null;
  const modeBtns = {};
  for (const [m, t] of [['select', '🖱 Выбор/перенос'], ['paint', '🎨 Покраска пола'], ['trail', '🛤 Тропинка']]) modeBtns[m] = btn(t, () => { mode = m; trStart = null; sync(); });
  const sel = document.createElement('select'); for (const k in PAINTS) { const o = document.createElement('option'); o.value = k; o.textContent = PAINTS[k][0]; sel.appendChild(o); } sel.value = paintType; sel.onchange = () => { paintType = sel.value; }; lab('Текстура', sel);
  const brush = lab('Кисть', rng(1, 14, 0.5, 4));
  const rot = lab('Поворот', rng(-3.14, 3.14, 0.05, 0)), sc = lab('Размер', rng(0.4, 3, 0.05, 1));
  const delB = btn('Удалить', () => { if (!selIt) return; const e = ED[selIt.k][selIt.i] = ED[selIt.k][selIt.i] || {}; if (e.del) delete e.del; else e.del = true; changed(true); });
  btn('Вернуть исходное', () => { if (selIt) { delete ED[selIt.k][selIt.i]; changed(true); } });
  btn('↶ Убрать последний мазок/тропу', () => { if (mode === 'trail') ED.tr.pop(); else ED.g.pop(); changed(true); });
  btn('💾 Сохранить карту', async () => { st.textContent = 'Сохранение…'; st.textContent = (await ctx.save()) ? 'Сохранено ✓' : 'Ошибка'; });
  btn('✕ Закрыть 3D', () => close());
  const info = document.createElement('span'); info.style.opacity = '.8'; bar.appendChild(info); const st = document.createElement('span'); st.style.color = '#8f8'; bar.appendChild(st);
  const hint = document.createElement('div'); hint.style.cssText = 'position:absolute;left:8px;bottom:8px;padding:5px 8px;background:rgba(0,0,0,.55);border-radius:6px;font-size:12px;pointer-events:none'; hint.textContent = 'ЛКМ — выбрать/тащить объект (на пустом месте — двигать карту) · ПКМ — вращать · колесо — зум · WASD/стрелки — двигать'; wrap.appendChild(hint);

  const renderer = new THREE.WebGLRenderer({ antialias: true }); renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  wrap.appendChild(renderer.domElement); const cv = renderer.domElement; cv.style.cssText = 'width:100%;height:100%;display:block;touch-action:none';
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x9fc2dc);
  scene.add(new THREE.HemisphereLight(0xcfe0f0, 0x3a4a3a, 1.0));
  const sun = new THREE.DirectionalLight(0xfff0d8, 2.2); sun.position.set(60, 110, 40); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004;
  Object.assign(sun.shadow.camera, { left: -125, right: 125, top: 125, bottom: -125, near: 1, far: 300 }); scene.add(sun);
  const camera = new THREE.PerspectiveCamera(45, 1, 0.5, 700);
  const tgt = new THREE.Vector3(0, 0, 0); let yaw = 0.0, pitch = 0.95, dist = 150;
  const placeCam = () => { camera.position.set(tgt.x + Math.sin(yaw) * Math.cos(pitch) * dist, tgt.y + Math.sin(pitch) * dist, tgt.z + Math.cos(yaw) * Math.cos(pitch) * dist); camera.lookAt(tgt); };
  const resize = () => { const w = wrap.clientWidth, h = wrap.clientHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); };
  addEventListener('resize', resize); resize(); placeCam();

  let world = null, overlay = new THREE.Group(), selIt = null, alive = true, hover = null; scene.add(overlay);
  const bGroups = [];
  function rebuild() {
    if (world) { scene.remove(world); world.traverse(o => { if (o.geometry) o.geometry.dispose(); }); }
    setMapEdits(ED); const map = createMap(); ctx.setMap && ctx.setMap(map);
    world = new THREE.Group(); scene.add(world);
    const sc3 = new THREE.Group(); world.add(sc3); world.userData = sc3.userData;
    buildMapScenery(map, sc3, stubFow);
    for (const b of map.buildings) {
      const mid = b.kind === 'tower' ? 'tower_' + b.team : b.kind === 'barracks' ? 'barracks_' + b.team : 'throne_' + b.team;
      const g = new THREE.Group(); g.position.set(b.x, 0, b.z); g.rotation.y = b.rot ?? Math.atan2(-b.x, -b.z); const k = (b.hs || 1); world.add(g); g.scale.setScalar(k); bGroups[map.buildings.indexOf(b)] = g;
      createHeroActor(mid).then(a => { if (!alive) return; a.object.scale.setScalar(b.kind === 'tower' ? 1.28 : b.kind === 'barracks' ? 0.62 : 1); a.object.traverse(o => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; } }); g.add(a.object); }).catch(() => {});
    }
    for (const c of map.camps) {   // кемп = зона появления крипов
      const r = new THREE.Mesh(new THREE.RingGeometry(3.6, 4.3, 40), new THREE.MeshBasicMaterial({ color: 0xffcc44, side: THREE.DoubleSide, transparent: true, opacity: 0.85, depthWrite: false })); r.rotation.x = -Math.PI / 2; r.position.set(c.x, 0.12, c.z); world.add(r);
      const t = new THREE.Mesh(new THREE.ConeGeometry(1, 2, 6), new THREE.MeshStandardMaterial({ color: 0xc89b3c })); t.position.set(c.x, 1, c.z); t.castShadow = true; world.add(t);
    }
    for (const t of ED.tr) { const m = new THREE.Mesh(new THREE.BoxGeometry(1, 0.1, 1), new THREE.MeshBasicMaterial({ color: 0xffe8a0 })); const dx = t[2] - t[0], dz = t[3] - t[1]; m.scale.set(0.5, 1, Math.hypot(dx, dz)); m.position.set((t[0] + t[2]) / 2, 0.15, (t[1] + t[3]) / 2); m.rotation.y = Math.atan2(dx, dz); world.add(m); }
    drawSel();
  }
  const sphereGeo = new THREE.RingGeometry(1, 1.2, 32);
  function drawSel() {
    overlay.clear();
    if (selIt) { const c = cur(selIt); const m = new THREE.Mesh(sphereGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, depthTest: false, transparent: true })); m.rotation.x = -Math.PI / 2; m.position.set(c.x, 0.3, c.z); m.scale.setScalar(Math.max(1.5, c.r + 0.8)); m.renderOrder = 99; overlay.add(m); }
    panel();
  }
  function panel() {
    for (const b of Object.keys(modeBtns)) modeBtns[b].style.background = b === mode ? '#3a7' : '';
    sel.style.display = brush.parentNode.style.display = mode === 'paint' ? '' : 'none'; sel.parentNode.style.display = mode === 'paint' ? '' : 'none';
    const has = !!selIt && mode === 'select'; rot.disabled = sc.disabled = delB.disabled = !has;
    if (selIt) { const c = cur(selIt); rot.value = c.rot; sc.value = c.s; delB.textContent = c.del ? 'Восстановить' : 'Удалить'; delB.disabled = selIt.k === 'b'; sc.disabled = selIt.k === 'c'; info.textContent = selIt.label + ' #' + selIt.i + ' (' + c.x.toFixed(1) + ', ' + c.z.toFixed(1) + ')'; }
    else info.textContent = mode === 'select' ? 'Ничего не выбрано' : mode === 'paint' ? 'ЛКМ — поставить пятно текстуры (радиус = «Кисть»)' : (trStart ? 'Теперь кликни конец тропы' : 'Кликни начало тропы');
  }
  const sync = panel;
  rot.oninput = () => { if (!selIt) return; set(selIt, { rot: +rot.value }); const g = selIt.k === 'b' && bGroups[selIt.i]; if (g) { g.rotation.y = +rot.value; changed(false, false); } else changed(false, true); };   // башня вращается в реальном времени
  sc.oninput = () => { if (!selIt) return; set(selIt, selIt.k === 'b' ? { hs: +sc.value } : { s: +sc.value }); const g = selIt.k === 'b' && bGroups[selIt.i]; if (g) { g.scale.setScalar(+sc.value); changed(false, false); } else changed(false, true); };
  let rebuildT = 0;
  let saveT = 0;
  function changed(now, lazy) { onChange && onChange(); clearTimeout(saveT); saveT = setTimeout(async () => { if (alive) { const ok = await ctx.save(); st.textContent = ok ? 'Сохранено автоматически ✓' : 'Не удалось сохранить'; } }, 1200); st.textContent = 'Изменено…'; drawSel(); clearTimeout(rebuildT); if (now) rebuild(); else if (lazy) rebuildT = setTimeout(rebuild, 350); }

  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const ground = e => { const b = cv.getBoundingClientRect(); ndc.set(((e.clientX - b.left) / b.width) * 2 - 1, -((e.clientY - b.top) / b.height) * 2 + 1); ray.setFromCamera(ndc, camera); const p = new THREE.Vector3(); return ray.ray.intersectPlane(plane, p) ? p : null; };
  const pickAt = p => { let best = null, bd = 1e9; for (const it of items) { if (!ctx.visible(it)) continue; const c = cur(it), d = Math.hypot(c.x - p.x, c.z - p.z) - c.r; if (d < 1.2 && d < bd) { bd = d; best = it; } } return best; };
  let drag = null, pan = null, orbit = null, painting = false, lastPaint = null;
  const r1 = v => Math.round(v * 10) / 10;
  const paintAt = p => { if (lastPaint && Math.hypot(p.x - lastPaint.x, p.z - lastPaint.z) < +brush.value * 0.35) return; lastPaint = p; if (ED.g.length > 590) ED.g.shift(); ED.g.push({ x: r1(p.x), z: r1(p.z), r: +brush.value, t: paintType }); };
  cv.oncontextmenu = e => e.preventDefault();
  cv.onpointerdown = e => {
    cv.setPointerCapture(e.pointerId);
    if (e.button === 2) { orbit = { x: e.clientX, y: e.clientY }; return; }
    const p = ground(e); if (!p) return;
    if (mode === 'paint') { lastPaint = null; paintAt(p); changed(true); return; }   // красим одним кликом в точку (не «мазком»)
    if (mode === 'trail') { if (!trStart) { trStart = { x: r1(p.x), z: r1(p.z) }; } else { if (ED.tr.length < 60) ED.tr.push([trStart.x, trStart.z, r1(p.x), r1(p.z)]); trStart = null; changed(true); } panel(); return; }
    const it = pickAt(p); selIt = it; if (it) { const c = cur(it); drag = { it, dx: c.x - p.x, dz: c.z - p.z }; } else pan = { x: e.clientX, y: e.clientY, t: tgt.clone() };
    drawSel();
  };
  cv.onpointermove = e => {
    if (orbit) { yaw -= (e.clientX - orbit.x) * 0.006; pitch = Math.max(0.15, Math.min(1.5, pitch + (e.clientY - orbit.y) * 0.005)); orbit = { x: e.clientX, y: e.clientY }; placeCam(); return; }
    if (pan) { const k = dist * 0.0016, dx = (e.clientX - pan.x) * k, dy = (e.clientY - pan.y) * k; tgt.set(pan.t.x - dx * Math.cos(yaw) - dy * Math.sin(yaw), 0, pan.t.z + dx * Math.sin(yaw) - dy * Math.cos(yaw)); placeCam(); return; }
    if (drag) { const p = ground(e); if (!p) return; set(drag.it, { x: r1(p.x + drag.dx), z: r1(p.z + drag.dz) }); drag.moved = true; const g = drag.it.k === 'b' && bGroups[drag.it.i]; if (g) g.position.set(r1(p.x + drag.dx), 0, r1(p.z + drag.dz)); drawSel(); }
  };
  cv.onpointerup = () => { orbit = null; pan = null; if (painting) { painting = false; changed(true); } if (drag) { const m = drag.moved; drag = null; if (m) changed(true); } };
  cv.onwheel = e => { e.preventDefault(); dist = Math.max(15, Math.min(320, dist * (1 + Math.sign(e.deltaY) * 0.1))); placeCam(); };
  const keys = {}; const kd = e => { keys[e.key.toLowerCase()] = true; }, ku = e => { keys[e.key.toLowerCase()] = false; };
  addEventListener('keydown', kd); addEventListener('keyup', ku);
  let last = performance.now();
  (function loop(t) {
    if (!alive) return; requestAnimationFrame(loop); const dt = Math.min(0.05, (t - last) / 1000); last = t;
    const f = (keys['w'] || keys['arrowup'] ? 1 : 0) - (keys['s'] || keys['arrowdown'] ? 1 : 0), s = (keys['d'] || keys['arrowright'] ? 1 : 0) - (keys['a'] || keys['arrowleft'] ? 1 : 0);
    if (f || s) { const v = dist * 0.7 * dt; tgt.x += (-Math.sin(yaw) * f + Math.cos(yaw) * s) * v; tgt.z += (-Math.cos(yaw) * f - Math.sin(yaw) * s) * v; placeCam(); }
    if (world && world.userData.waterTime) world.userData.waterTime.value = t / 1000;
    renderer.render(scene, camera);
  })(last);
  function close() { if (saveT) { clearTimeout(saveT); ctx.save(); } alive = false; clearTimeout(rebuildT); removeEventListener('resize', resize); removeEventListener('keydown', kd); removeEventListener('keyup', ku); renderer.dispose(); ov.remove(); onClose && onClose(); }
  panel(); rebuild();
}
