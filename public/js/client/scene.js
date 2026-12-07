// three.js: рендерер, сцена, свет, камера.
import * as THREE from 'three';

export function createScene(root, ui) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));   // 2 → 1.5: заметно меньше нагрузка на видеокарту на «ретина»-экранах
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.autoUpdate = true;
  const canvas = renderer.domElement;
  canvas.className = 'g-canvas';
  root.insertBefore(canvas, ui);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0b1016);
  scene.fog = new THREE.Fog(0x0b1016, 38, 80);
  const hemi = new THREE.HemisphereLight(0x9ab8d8, 0x2a3a2a, 0.9);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff0d8, 2.0);
  sun.position.set(14, 26, 10);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);   // было 4096: четверть памяти и заливки теней, вид почти тот же
  sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.035; sun.shadow.radius = 3;
  Object.assign(sun.shadow.camera, { left: -42, right: 42, top: 42, bottom: -42, near: 1, far: 110 });
  scene.add(sun, sun.target);

  const camera = new THREE.PerspectiveCamera(40, 1, 0.5, 200);
  const camOffset = new THREE.Vector3(0, 15, 9.3);

  function resize() {
    const w = root.clientWidth, h = root.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  function dispose() {
    scene.traverse(o => { o.geometry && o.geometry.dispose(); });
    renderer.dispose();
    renderer.forceContextLoss();
  }
  return { renderer, canvas, scene, hemi, sun, camera, camOffset, resize, dispose };
}
