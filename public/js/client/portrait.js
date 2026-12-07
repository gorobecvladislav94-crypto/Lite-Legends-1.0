// 3D-портрет выбранного существа в нижней панели: застывшая модель с анимацией Idle (крипы — кадр Walk, строения — статично).
import * as THREE from 'three';
import { createHeroActor } from '../models.js';

export function createPortrait(host, opts = {}) {
  const SZ = opts.size || 380;   // разрешение (для большого окна закупа — выше)
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = SZ;
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:none;border-radius:inherit';
  host.style.position = host.style.position || 'relative'; host.insertBefore(canvas, host.firstChild);
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true }); renderer.setSize(SZ, SZ, false); renderer.setPixelRatio(1);
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x556677, 1.6)); const dl = new THREE.DirectionalLight(0xffffff, 2); dl.position.set(3, 5, 6); scene.add(dl);
  if (opts.rotate) {   // вращение модели мышью (как на странице героя в меню)
    let drag = false, lx = 0, vel = 0; canvas.style.cursor = 'grab'; canvas.style.touchAction = 'none';
    canvas.addEventListener('pointerdown', e => { drag = true; lx = e.clientX; canvas.setPointerCapture(e.pointerId); canvas.style.cursor = 'grabbing'; });
    canvas.addEventListener('pointermove', e => { if (!drag || !cur) return; cur.actor.object.rotation.y += (e.clientX - lx) * 0.012; lx = e.clientX; });
    const up = () => { drag = false; canvas.style.cursor = 'grab'; };
    canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
  }
  const cache = new Map();   // key -> { actor, kind, ready }
  let cur = null, want = null, shown = false;
  function frame(e) {
    const box = new THREE.Box3().setFromObject(e.actor.object), size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
    const R = Math.max(size.y, size.x * 0.9) * 0.5 + 0.2, dist = R / Math.tan(THREE.MathUtils.degToRad(15)) * 1.05;
    e.cam = { pos: new THREE.Vector3(c.x, c.y + size.y * 0.05, c.z + dist), look: c };
  }
  async function ensure(key) {
    if (cache.has(key)) return;
    const e = { ready: false }; cache.set(key, e);
    try {
      const actor = await createHeroActor(key); e.actor = actor;
      if (key === 'knight' || key === 'sans' || key === 'akane' || key === 'zombie_bomber') actor.play('Idle'); else if (key.startsWith('creep_')) { actor.play('Walk'); actor.setSpeed('Walk', 0); }
      actor.update(0.001); actor.object.updateMatrixWorld(true); frame(e); e.ready = true;
    } catch (err) { console.warn('Портрет не загрузился', key, err); }
  }
  return {
    show(key) { want = key; ensure(key); canvas.style.display = 'block'; shown = true; },
    hide() { want = null; if (shown) { canvas.style.display = 'none'; shown = false; if (cur) { scene.remove(cur.actor.object); cur = null; } } },
    update(dt) {
      if (!shown) return;
      const e = cache.get(want); if (!e || !e.ready) return;
      if (cur !== e) { if (cur) scene.remove(cur.actor.object); scene.add(e.actor.object); e.actor.object.position.set(0, 0, 0); cur = e; }
      if (want === 'knight' || want === 'sans' || want === 'akane' || want === 'zombie_bomber') e.actor.update(dt);
      cam.position.copy(e.cam.pos); cam.lookAt(e.cam.look); renderer.render(scene, cam);
    },
    dispose() { renderer.dispose(); canvas.remove(); for (const e of cache.values()) if (e.actor) e.actor.dispose(); }
  };
}
