// Визуальная часть арены: земля, деревья, камни, мишень, контуры, кольца-хитбоксы.
import * as THREE from 'three';
import { ARENA, HERO_RING_R } from '../shared/constants.js';
import { buildMapScenery } from './mapworld.js';

export function buildWorld({ scene, fow, obstacles, dummy, map }) {
  const { applyFow } = fow; let scenery = null;

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(ARENA * 2 + 40, ARENA * 2 + 40),
    new THREE.MeshStandardMaterial({ color: 0x3b5a35, roughness: 1 }));
  applyFow(ground.material);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);
  const grid = new THREE.GridHelper(ARENA * 2, ARENA, 0x4d7046, 0x44663e);
  grid.position.y = 0.01;
  grid.material.opacity = 0.25; grid.material.transparent = true;
  scene.add(grid);
  if (map) { scene.remove(ground, grid); scenery = buildMapScenery(map, scene, fow); obstacles = []; }   // матч: вместо тестовой арены — карта

  // Деревья и камни — по списку препятствий (он общий с логикой и сервером)
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5a3c22, roughness: 1 });
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x1f5a2a, roughness: 0.9 });
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x7a7f86, roughness: 0.95, flatShading: true });
  [trunkMat, leafMat, rockMat].forEach(applyFow);
  const treeGroups = new Map();   // препятствие → группа дерева (проба: срубленное дерево скрывается)
  function addTree(x, z, s, o) {
    const g = new THREE.Group();
    const tr = new THREE.Mesh(new THREE.CylinderGeometry(0.18 * s, 0.26 * s, 1.2 * s, 6), trunkMat);
    tr.position.y = 0.6 * s;
    g.add(tr);
    for (let i = 0; i < 3; i++) {
      const c = new THREE.Mesh(new THREE.ConeGeometry((1.35 - i * 0.3) * s, 1.7 * s, 7), leafMat);
      c.position.y = (1.7 + i * 1.0) * s;
      g.add(c);
    }
    g.position.set(x, 0, z);
    g.traverse(o => { if (o.isMesh) { o.castShadow = true; } });
    scene.add(g); if (o) treeGroups.set(o, g);
  }
  function addRock(x, z, s, rot) {
    const m = new THREE.Mesh(new THREE.DodecahedronGeometry(s, 0), rockMat);
    m.position.set(x, s * 0.6, z);
    m.scale.y = 0.75;
    m.rotation.y = rot;
    m.castShadow = m.receiveShadow = true;
    scene.add(m);
  }
  if (!scenery) scenery = { hideTree(o) { const g = treeGroups.get(o); if (g) g.visible = false; } };   // в пробе деревья рисуются здесь
  for (const o of obstacles) {
    if (o.kind === 'tree') addTree(o.x, o.z, o.s, o);
    else if (o.kind === 'rock') addRock(o.x, o.z, o.s, o.rot);
  }

  // ----- Мишень-манекен -----
  const dummyGroup = new THREE.Group();
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 2.2, 8), trunkMat);
  post.position.y = 1.1;
  const targetMat = [0xffffff, 0xd6392b, 0xffffff, 0xd6392b].map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.7 }));
  targetMat.forEach(applyFow);
  const disc = new THREE.Group();
  [0.95, 0.72, 0.48, 0.24].forEach((r, i) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.12 + i * 0.015, 28), targetMat[i]);
    m.rotation.x = Math.PI / 2;
    disc.add(m);
  });
  disc.position.set(0, 1.55, 0.1);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.0, 0.18, 20), rockMat);
  base.position.y = 0.09;
  dummyGroup.add(post, disc, base);
  dummyGroup.traverse(o => { if (o.isMesh) o.castShadow = true; });
  dummyGroup.position.set(dummy.pos.x, 0, dummy.pos.z);
  scene.add(dummyGroup);
  const dummyHit = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 2.6, 12), new THREE.MeshBasicMaterial({ visible: false }));
  dummyHit.position.set(dummy.pos.x, 1.3, dummy.pos.z);
  scene.add(dummyHit);

  // Контур вокруг модели при наведении (красный — враг, зелёный — союзник)
  function outlineMat(skinned) {
    const m = new THREE.MeshBasicMaterial({ color: 0xff3030, side: THREE.BackSide, transparent: true, opacity: 0.85, depthWrite: false });
    m.onBeforeCompile = sh => {
      sh.vertexShader = sh.vertexShader.replace('#include <project_vertex>',
        '#include <project_vertex>\nvec3 onv = normalize(normalMatrix * ' + (skinned ? 'objectNormal' : 'normal') + ');\n' +
        'gl_Position.xy += normalize(onv.xy + vec2(1e-5)) * 0.007 * gl_Position.w;');
    };
    m.customProgramCacheKey = () => 'outline' + skinned;
    return m;
  }
  function makeOutline(obj) {
    const list = [], mats = [outlineMat(false), outlineMat(true)];
    obj.traverse(o => { if (o.isMesh && !o.userData.isOutline) list.push(o); });
    const meshes = list.map(o => {
      const sk = !!o.isSkinnedMesh;
      const om = sk ? new THREE.SkinnedMesh(o.geometry, mats[1]) : new THREE.Mesh(o.geometry, mats[0]);
      om.userData.isOutline = true;
      om.position.copy(o.position); om.quaternion.copy(o.quaternion); om.scale.copy(o.scale);
      om.frustumCulled = false; om.visible = false;
      o.parent.add(om);
      if (sk) om.bind(o.skeleton, o.bindMatrix);
      return om;
    });
    return { meshes, mats };
  }
  function setOutline(out, color) {
    if (color !== null) out.mats.forEach(m => m.color.setHex(color));
    out.meshes.forEach(m => { m.visible = color !== null; });
  }
  const dummyOut = makeOutline(dummyGroup);

  // Хитбокс-круг: всегда виден, тонкий, светло-серый
  const mkRing = r => {
    const m = new THREE.Mesh(new THREE.RingGeometry(r - 0.035, r, 48),
      new THREE.MeshBasicMaterial({ color: 0xcfcfcf, transparent: true, opacity: 0.75, side: THREE.DoubleSide, depthWrite: false }));
    m.rotation.x = -Math.PI / 2; scene.add(m); return m;
  };
  const dummyRing = mkRing(0.7), heroRing = mkRing(HERO_RING_R);

  // Звёздочки над оглушённой мишенью и аура защитной стойки
  const stars = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    stars.add(new THREE.Mesh(new THREE.OctahedronGeometry(0.13), new THREE.MeshBasicMaterial({ color: 0xffe36a })));
  }
  stars.position.set(0, 2.9, 0);
  stars.visible = false;
  scene.add(stars);
  const aura = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.1, 40),
    new THREE.MeshBasicMaterial({ color: 0x55aaff, transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false }));
  aura.rotation.x = -Math.PI / 2; aura.visible = false;
  scene.add(aura);

  return { dummyGroup, dummyHit, dummyOut, setOutline, dummyRing, heroRing, stars, aura, scenery };
}
