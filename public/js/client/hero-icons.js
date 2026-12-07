// Кэш портретов героев: ОДИН общий WebGL-рендерер рисует кадр Idle каждого героя один раз в картинку (dataURL).
// Нужен драфту, закупу и верхней панели, чтобы не держать WebGL-канвас на каждый слот. Герой берётся из реестра data.js.
import * as THREE from 'three';
import { createHeroActor } from '../models.js';
import { getHero } from '../shared/data.js';

const urls = new Map();      // id героя -> dataURL
const pending = new Map();   // id героя -> Promise
let renderer = null, scene = null, camera = null;
const W = 300, H = 340;

function ensure() {
  if (renderer) return;
  renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1); renderer.setSize(W, H, false);
  scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x556677, 1.6));
  const dl = new THREE.DirectionalLight(0xffffff, 2); dl.position.set(3, 5, 6); scene.add(dl);
  camera = new THREE.PerspectiveCamera(30, W / H, 0.1, 20);
  camera.position.set(0.3, 1.75, 1.85); camera.lookAt(0, 1.68, 0);
}

// Синхронно: готовый dataURL или null (если ещё рисуется — вызови heroIcon() и перерисуй позже)
export const heroIconUrl = id => urls.get(getHero(id).id) || null;

export function heroIcon(id) {
  const hd = getHero(id);
  if (urls.has(hd.id)) return Promise.resolve(urls.get(hd.id));
  if (pending.has(hd.id)) return pending.get(hd.id);
  const p = (async () => {
    ensure();
    const actor = await createHeroActor(hd.model);
    actor.play('Idle'); actor.update(0);
    scene.add(actor.object); renderer.render(scene, camera);
    const url = renderer.domElement.toDataURL('image/png');
    scene.remove(actor.object); if (actor.dispose) actor.dispose();
    urls.set(hd.id, url); pending.delete(hd.id); return url;
  })().catch(() => { pending.delete(hd.id); return null; });
  pending.set(hd.id, p); return p;
}
