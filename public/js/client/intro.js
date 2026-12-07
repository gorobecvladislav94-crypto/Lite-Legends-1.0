// 3D-заставка перед боем: пять Knight Сил света на светлой локации, затем пять Knight Сил тьмы на тёмной. Клик — пропустить.
// Запускается, когда до старта боя остаётся INTRO_TIME секунд (сервер в это время держит игру на паузе).
import * as THREE from 'three';
import { createHeroActor } from '../models.js';
import { getHero } from '../shared/data.js';
import { INTRO_TIME } from '../shared/match.js';

function rnd(seed) { let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647; }

function buildScene(dark) {
  const sc = new THREE.Scene(), R = rnd(dark ? 7 : 3);
  sc.background = new THREE.Color(dark ? 0x2a2326 : 0x9ccfee);
  sc.fog = new THREE.Fog(dark ? 0x2a2326 : 0x9ccfee, 18, 60);
  sc.add(new THREE.HemisphereLight(dark ? 0xb08a90 : 0xffffff, dark ? 0x2a2a30 : 0x4a7a3a, dark ? 0.9 : 1.1));
  const sun = new THREE.DirectionalLight(dark ? 0xff9a80 : 0xfff2cc, dark ? 1.3 : 2.4); sun.position.set(-8, 14, 10); sun.castShadow = true; sc.add(sun);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(140, 140), new THREE.MeshStandardMaterial({ color: dark ? 0x5b5b61 : 0x4f8f3b, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; sc.add(ground);
  const trunkM = new THREE.MeshStandardMaterial({ color: dark ? 0x2b2020 : 0x5a3b22 }), leafM = new THREE.MeshStandardMaterial({ color: 0x2f7a30 }), redM = new THREE.MeshStandardMaterial({ color: 0xa8281f });
  for (let i = 0; i < 46; i++) {
    const a = R() * Math.PI * 2, d = 9 + R() * 40, x = Math.cos(a) * d, z = -4 - Math.abs(Math.sin(a)) * d, h = 3 + R() * 3, t = new THREE.Group();
    const tr = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.35, h, 6), trunkM); tr.position.y = h / 2; tr.castShadow = true; t.add(tr);
    if (!dark) { const c = new THREE.Mesh(new THREE.ConeGeometry(1.5, h * 0.9, 8), leafM); c.position.y = h + 0.5; c.castShadow = true; t.add(c); }
    else if (i % 2) { const c = new THREE.Mesh(new THREE.IcosahedronGeometry(1.3, 0), redM); c.position.y = h + 0.6; t.add(c); }
    else for (let k = 0; k < 4; k++) { const br = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.12, 2, 4), trunkM); br.position.set(Math.cos(k * 1.6) * 0.5, h + 0.2, Math.sin(k * 1.6) * 0.5); br.rotation.set(Math.sin(k) * 0.9, 0, Math.cos(k) * 0.9); t.add(br); }
    t.position.set(x, 0, z); sc.add(t);
  }
  if (dark) for (const [x, z] of [[-9, -6], [10, -9], [0, -14], [-16, -16]]) {   // ямы
    const pit = new THREE.Mesh(new THREE.CircleGeometry(2.2, 20), new THREE.MeshBasicMaterial({ color: 0x0a0708 })); pit.rotation.x = -Math.PI / 2; pit.position.set(x, 0.03, z); sc.add(pit);
    const rim = new THREE.Mesh(new THREE.RingGeometry(2.2, 2.8, 20), new THREE.MeshBasicMaterial({ color: 0x3a2f2a })); rim.rotation.x = -Math.PI / 2; rim.position.set(x, 0.02, z); sc.add(rim);
  }
  return sc;
}

export function createIntro(G) {
  const els = { light: null, dark: null }, actors = [];
  const scenes = { light: buildScene(false), dark: buildScene(true) };
  const cam = new THREE.PerspectiveCamera(45, 1, 0.1, 200);
  const cap = document.createElement('div');
  cap.style.cssText = 'position:absolute;left:0;right:0;bottom:12%;text-align:center;font:800 54px sans-serif;color:#fff;text-shadow:0 0 14px #000;z-index:60;pointer-events:none;display:none';
  const hint = document.createElement('div'); hint.textContent = 'Клик — пропустить';
  hint.style.cssText = 'position:absolute;right:16px;bottom:14px;color:#ccc;font:14px sans-serif;z-index:60;display:none';
  const fade = document.createElement('div');   // чёрная пелена: плавное затухание между сценами и перед боем
  fade.style.cssText = 'position:absolute;inset:0;background:#000;z-index:66;pointer-events:none;opacity:0';
  const host = document.getElementById('game') || document.body; cap.dataset.keep = hint.dataset.keep = fade.dataset.keep = '1'; host.appendChild(cap); host.appendChild(hint); host.appendChild(fade);
  let fadeOut = 0;   // после заставки: пелена растворяется, открывая бой
  let started = false, done = false, t = 0, loading = null;
  const self = { active: false };

  async function load() {   // 5 Knight на каждую команду
    for (const team of ['light', 'dark']) for (let i = 0; i < 5; i++) {
      if (i === 0) {   // трон команды на заднем плане
        const th = await createHeroActor('throne_' + team); th.object.position.set(0, 0, -10); th.object.scale.setScalar(1.6);
        th.object.traverse(o => { if (o.isMesh) o.castShadow = true; }); scenes[team].add(th.object); actors.push(th);
      }
      const tp = (G.cfgPlayers || []).filter(p => p.team === team), hd = getHero(tp.length ? tp[i % tp.length].hero : 'knight');   // герои, которых реально выбрала команда
      const a = await createHeroActor(hd.model); a.play('Idle'); a.object.scale.setScalar(hd.scale || 1);
      const ang = (i - 2) * 0.42; a.object.position.set(Math.sin(ang) * 6, 0, -Math.cos(ang) * 1.5 + (i === 2 ? 0.8 : 0)); a.object.rotation.y = -ang * 0.6;
      a.object.traverse(o => { if (o.isMesh) o.castShadow = true; }); scenes[team].add(a.object); actors.push(a);
    }
  }
  const skip = () => { if (self.active) finish(); };
  function finish() { if (self.active) fadeOut = 0.9; self.active = false; done = true; cap.style.display = hint.style.display = 'none'; window.removeEventListener('pointerdown', skip); }
  loading = load().catch(e => console.warn('Заставка: модели не загрузились', e));

  Object.assign(self, {
    update(dt) {
      if (fadeOut > 0) { fadeOut = Math.max(0, fadeOut - dt); fade.style.opacity = String(fadeOut / 0.9); }
      if (done || started || !G.matchMode) return;
      if (G.pre > 0 && G.pre <= INTRO_TIME) { started = true; t = 0; self.active = true; cap.style.display = hint.style.display = 'block'; window.addEventListener('pointerdown', skip); }
    },
    render(dt) {
      t += dt; for (const a of actors) a.update(dt);
      if (G.pre <= 0.05 || t > INTRO_TIME) { finish(); return; }
      const dark = t > INTRO_TIME / 2, k = dark ? t - INTRO_TIME / 2 : t, half = INTRO_TIME / 2;
      cam.aspect = G.renderer.domElement.clientWidth / Math.max(1, G.renderer.domElement.clientHeight); cam.updateProjectionMatrix();
      const FD = 0.9; fade.style.opacity = String(Math.max(0, 1 - k / FD, (k - (half - FD)) / FD));   // затухание в начале и конце каждой сцены
      const f = k / half; cam.position.set(Math.sin(f * 0.5 - 0.25) * 4, 1.6 + f * 0.3, 9 - f * 2); cam.lookAt(0, 2.2, -3);
      cap.textContent = dark ? 'Силы тьмы' : 'Силы света'; cap.style.color = dark ? '#ff8a85' : '#a8ffb0';
      G.renderer.render(scenes[dark ? 'dark' : 'light'], cam);
    },
    dispose() { finish(); cap.remove(); hint.remove(); fade.remove(); for (const a of actors) a.dispose(); }
  });
  return self;
}
