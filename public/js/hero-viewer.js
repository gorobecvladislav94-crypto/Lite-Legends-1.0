// Показ героя в меню:
//   1. Статичная иконка (голова и плечи, поза Idle, кадр 0) для списка героев.
//   2. Полная модель на странице героя: анимация Idle, вращение вокруг оси мышью/пальцем.
// Если модель или three.js не загрузились, остаётся запасной цилиндр.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createHeroActor } from './models.js';
import { getHero, heroList } from './shared/data.js';

const modelOf = id => getHero(id).model;   // ключ модели из реестра героев (может быть заменён в админ-панели)

function makeRenderer(options) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, ...options });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  return renderer;
}

function makeScene(renderer) {
  const scene = new THREE.Scene();
  // Окружение нужно металлу (латы без него выглядят чёрными)
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();

  scene.add(new THREE.AmbientLight(0xffffff, 0.35));
  const key = new THREE.DirectionalLight(0xffffff, 2.2);
  key.position.set(2.5, 4, 3.5);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xff8a70, 1.4);
  rim.position.set(-3, 2.5, -3);
  scene.add(rim);
  return scene;
}

// ---------- Иконка для списка героев ----------
async function renderIcon(heroId, art, img) {
  if (!art || !img) return;
  const actor = await createHeroActor(modelOf(heroId));
  actor.play('Idle');
  actor.update(0); // замираем на первом кадре стойки, без анимации

  const w = 300, h = 340;
  const renderer = makeRenderer({ preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(w, h, false);

  const scene = makeScene(renderer);
  scene.add(actor.object);

  const camera = new THREE.PerspectiveCamera(30, w / h, 0.1, 20);
  if (heroId === 'knight') { camera.position.set(0.3, 1.75, 1.85); camera.lookAt(0, 1.68, 0); }
  else {   // другие герои: кадр по размеру модели (голова и плечи)
    const box = new THREE.Box3().setFromObject(actor.object), H = Math.max(0.5, box.max.y - box.min.y), ty = box.max.y - H * 0.16;
    camera.position.set(H * 0.16, ty + H * 0.06, H * 0.95); camera.lookAt(0, ty, 0);
  }

  renderer.render(scene, camera);
  img.src = renderer.domElement.toDataURL('image/png');
  art.classList.add('icon-ready');

  actor.dispose();
  renderer.dispose();
  renderer.forceContextLoss();
}

// ---------- Страница героя ----------
async function initViewer() {
  const stage = document.getElementById('hero-stage');
  const detail = document.getElementById('hero-detail');
  if (!stage || !detail) return;

  let actor = await createHeroActor(modelOf(window.menuHero || 'knight'));
  actor.play('Idle');

  const renderer = makeRenderer();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  const canvas = renderer.domElement;
  canvas.className = 'hero-canvas';
  stage.appendChild(canvas);

  const scene = makeScene(renderer);
  scene.add(actor.object);

  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 50);
  camera.position.set(0, 1.2, 3.7);
  camera.lookAt(0, 1.0, 0);

  function resize() {
    const w = stage.clientWidth;
    const h = stage.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(stage);
  resize();

  // Вращение вокруг своей оси: тянем влево/вправо
  let targetRot = 0;
  let dragging = false;
  let lastX = 0;
  canvas.addEventListener('pointerdown', e => {
    dragging = true;
    lastX = e.clientX;
    canvas.setPointerCapture(e.pointerId);
    canvas.classList.add('grabbing');
  });
  canvas.addEventListener('pointermove', e => {
    if (!dragging) return;
    targetRot += (e.clientX - lastX) * 0.012;
    lastX = e.clientX;
  });
  const stopDrag = () => { dragging = false; canvas.classList.remove('grabbing'); };
  canvas.addEventListener('pointerup', stopDrag);
  canvas.addEventListener('pointercancel', stopDrag);

  // Рисуем только пока страница героя открыта
  const clock = new THREE.Clock();
  let rafId = 0;
  function frame() {
    const dt = Math.min(clock.getDelta(), 0.1);
    actor.update(dt);
    const rot = actor.object.rotation;
    rot.y += (targetRot - rot.y) * Math.min(1, dt * 14);
    renderer.render(scene, camera);
    rafId = requestAnimationFrame(frame);
  }
  function setOpen(open) {
    if (open && !rafId) {
      resize();
      clock.getDelta();
      rafId = requestAnimationFrame(frame);
    } else if (!open && rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }

  document.addEventListener('hero-detail', e => setOpen(e.detail.open));
  document.addEventListener('hero-select', async e => {   // выбрали другого героя: меняем модель на сцене
    try {
      const na = await createHeroActor(modelOf(e.detail.id)); na.play('Idle');
      scene.remove(actor.object); try { actor.dispose(); } catch (er) { /* ок */ }
      actor = na; scene.add(actor.object); targetRot = 0;
    } catch (er) { console.error('Не удалось сменить модель героя:', er); }
  });
  stage.classList.add('model-ready');
  setOpen(detail.classList.contains('active'));
}

// иконки для всех плиток героев (плитки создаёт hero-page.js, до этого модуля)
(async () => {
  for (const h of heroList()) {
    const tile = document.querySelector('.hero-tile[data-hero="' + h.id + '"]'); if (!tile) continue;
    try { await renderIcon(h.id, tile.querySelector('.hero-tile-art'), tile.querySelector('.hero-tile-icon')); } catch (err) { console.error('Не удалось построить иконку героя:', err); }
  }
})();
initViewer().catch(err => console.error('Не удалось показать модель героя:', err));
