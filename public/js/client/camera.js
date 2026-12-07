// Управление камерой: слежение за героем, края экрана, клавиши, перетаскивание, зум, тряска.
import * as THREE from 'three';
import { ARENA } from '../shared/constants.js';
import { settings, binds } from './config.js';

export function createCameraRig({ camera, camOffset, root, heroPos, half = ARENA }) {
  const focus = new THREE.Vector3(heroPos.x, 0, heroPos.z);
  const view = focus.clone();
  const tmp = new THREE.Vector3();
  let follow = false, zoom = 1, zoomT = 1, shake = 0;

  camera.position.copy(heroPos).add(camOffset);
  camera.lookAt(heroPos);

  return {
    center(pos) { follow = true; focus.set(pos.x, 0, pos.z); },
    focusAt(x, z) { focus.x = x; focus.z = z; follow = false; },
    drag(dx, dy) { // перетаскивание зажатым колесом
      const k = 12.8 * zoom / root.clientHeight;
      focus.x -= dx * k; focus.z -= (dy * k) / 0.85; follow = false;
    },
    zoomBy(deltaY) { zoomT = THREE.MathUtils.clamp(zoomT * (deltaY > 0 ? 1.1 : 1 / 1.1), 0.55, 2); },
    addShake(s) { shake = s; },
    // pointer: { x, y, in } — положение курсора; keysDown — зажатые клавиши
    update(dt, pointer, keysDown, hero) {
      shake = Math.max(0, shake - dt);
      let mvx = 0, mvz = 0; const EDGE = 130;
      if (pointer.in && settings.edge) {
        if (pointer.x < EDGE) mvx = -1; else if (pointer.x > root.clientWidth - EDGE) mvx = 1;
        if (pointer.y < EDGE) mvz = -1; else if (pointer.y > root.clientHeight - EDGE) mvz = 1;
      }
      if (settings.keys) {
        if (keysDown.has(binds.left)) mvx -= 1; if (keysDown.has(binds.right)) mvx += 1;
        if (keysDown.has(binds.up)) mvz -= 1; if (keysDown.has(binds.down)) mvz += 1;
        mvx = Math.max(-1, Math.min(1, mvx)); mvz = Math.max(-1, Math.min(1, mvz));
      }
      if (mvx || mvz) { follow = false; focus.x += mvx * 28 * dt; focus.z += mvz * 28 * dt; }
      if (follow) focus.set(hero.pos.x, 0, hero.pos.z);
      focus.x = THREE.MathUtils.clamp(focus.x, -half, half); focus.z = THREE.MathUtils.clamp(focus.z, -half, half);
      zoom += (zoomT - zoom) * Math.min(1, dt * 8);   // плавный зум
      view.lerp(focus, Math.min(1, dt * 14));          // плавное движение
      camera.position.copy(view).addScaledVector(camOffset, zoom);
      if (shake > 0) camera.position.add(tmp.set((Math.random() - 0.5) * shake * 0.5, (Math.random() - 0.5) * shake * 0.5, 0));
      camera.lookAt(camera.position.x - camOffset.x * zoom, 0, camera.position.z - camOffset.z * zoom);
    }
  };
}
