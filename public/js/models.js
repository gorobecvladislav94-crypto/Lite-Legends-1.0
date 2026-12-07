// Общий загрузчик моделей героев.
// Им пользуется и меню (страница героя), и будущая игровая сцена:
//   const knight = await createHeroActor('knight');
//   scene.add(knight.object);
//   knight.play('Walk');           // или 'Idle', 'Attack', 'Death'
//   knight.update(deltaSeconds);   // вызывать каждый кадр
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

// Реестр героев. Новый герой = новая строка (файл кладём в public/models).
export const HERO_MODELS = {
  knight: { url: '/models/knight.glb' },
  sans: { url: '/models/sans.glb' },
  akane: { url: '/models/akane.glb' },
  zombie_bomber: { url: '/models/zombie_bomber.glb' },   // Kasha
  zombie_mini: { url: '/models/zombie_mini.glb' },       // мини-зомби Kasha (Zombie Swarm)
  // Крипы (анимации только Walk и Attack; Idle = застывшая Walk, Death делается на клиенте)
  creep_sword_light: { url: '/models/creep_sword_light.glb' },
  creep_sword_dark: { url: '/models/creep_sword_dark.glb' },
  creep_mage_light: { url: '/models/creep_mage_light.glb' },
  creep_mage_dark: { url: '/models/creep_mage_dark.glb' },
  // Строения (статичные, без анимаций; башня одна на все тиры — масштаб по тиру)
  tower_light: { url: '/models/tower_t3_light.glb' },
  tower_dark: { url: '/models/tower_t3_dark.glb' },
  throne_light: { url: '/models/throne_light.glb' },
  throne_dark: { url: '/models/throne_dark.glb' },
  barracks_light: { url: '/models/barracks_light.glb' },
  barracks_dark: { url: '/models/barracks_dark.glb' }
};

// Эти анимации проигрываются один раз и остаются на последнем кадре
const ONE_SHOT = new Set(['Attack', 'Attack2', 'Death', 'Cast', 'Ultimate', 'Ult_Explosion']);

const loader = new GLTFLoader();
const cache = new Map();

// Файл модели грузится один раз, дальше берётся из кэша
export function loadHeroModel(id) {
  const info = HERO_MODELS[id] || (/^[A-Za-z0-9_-]+$/.test(id) ? { url: '/models/' + id + '.glb' } : null);   // загруженные в админ-панели лежат в data/uploads/models (сервер отдаёт как /models/…)
  if (!info) return Promise.reject(new Error('Неизвестный герой: ' + id));
  if (!cache.has(id)) {
    cache.set(id, loader.loadAsync(info.url).catch(err => {
      cache.delete(id);
      throw err;
    }));
  }
  return cache.get(id);
}

// Создаёт независимую копию героя со своим скелетом и проигрывателем анимаций.
// В игре у каждого героя на карте будет свой такой actor.
export async function createHeroActor(id) {
  const gltf = await loadHeroModel(id);
  const object = SkeletonUtils.clone(gltf.scene);
  object.traverse(node => {
    if (node.isMesh) node.frustumCulled = false; // чтобы анимированная модель не пропадала у края экрана
    if (node.name === 'Bone') node.visible = false;   // Sans: кость-снаряд «запечена» в анимации Attack — прячем, летит только одна кость из sans-fx.js
  });

  // свои материалы у каждой копии — иначе подсветка одного юнита зажигала бы всех
  const glowMats = [];
  object.traverse(node => { if (node.isMesh && node.material) { node.material = node.material.clone(); if (node.material.emissive) glowMats.push({ m: node.material, e: node.material.emissive.clone(), i: node.material.emissiveIntensity }); } });
  let glowOn = null;
  // Свечение при наведении (зелёное — союзник, красное — враг); null — выключить
  function setGlow(hex) {
    if (hex === glowOn) return; glowOn = hex;
    for (const g of glowMats) { if (hex === null) { g.m.emissive.copy(g.e); g.m.emissiveIntensity = g.i; } else { g.m.emissive.set(hex); g.m.emissiveIntensity = 0.75; } }
  }
  const mixer = new THREE.AnimationMixer(object);
  const actions = {};
  for (const clip of gltf.animations) actions[clip.name] = mixer.clipAction(clip);

  // Подсказка для отладки: какие анимации реально есть в файле модели
  console.info('Анимации героя "' + id + '":', Object.keys(actions).join(', ') || 'нет ни одной');

  // Ищем анимацию без учёта регистра: Idle, idle и IDLE считаются одним и тем же.
  // Для стойки, если точного названия нет, берём похожее (Stand, Standing...) или первую анимацию в файле.
  function findAction(name) {
    if (actions[name]) return actions[name];
    const lower = name.toLowerCase();
    const key = Object.keys(actions).find(k => k.toLowerCase() === lower);
    if (key) return actions[key];
    if (lower === 'idle') {
      const alt = Object.keys(actions).find(k => /idle|stand|breath|wait/i.test(k));
      if (alt) return actions[alt];
      const first = Object.keys(actions)[0];
      if (first) return actions[first];
    }
    return null;
  }

  let current = null;

  function play(name, { fade = 0.15 } = {}) {
    const next = findAction(name);
    if (!next) {
      console.warn('У героя "' + id + '" нет анимации "' + name + '"');
      return null;
    }
    if (next === current) return next;

    next.reset();
    if (ONE_SHOT.has(name)) {
      next.setLoop(THREE.LoopOnce, 1);
      next.clampWhenFinished = true;
    } else {
      next.setLoop(THREE.LoopRepeat, Infinity);
    }
    if (current) next.crossFadeFrom(current, fade, false);
    next.play();
    current = next;
    return next;
  }

  // Перезапуск анимации с начала (нужен, когда одна атака идёт сразу за другой)
  function restart(name) {
    const a = findAction(name);
    if (!a) return;
    if (a === current) { a.reset(); a.play(); return; }
    play(name);
  }

  // Длительность клипа и скорость его проигрывания (для подгонки под скорость атаки/ходьбы)
  function duration(name) { const a = findAction(name); return a ? a.getClip().duration : 0; }
  function setSpeed(name, k) { const a = findAction(name); if (a) a.timeScale = k; }

  return {
    object,
    actions,
    play,
    duration,
    restart,
    setSpeed,
    setGlow,
    update(dt) { mixer.update(dt); },
    dispose() { mixer.stopAllAction(); }
  };
}
