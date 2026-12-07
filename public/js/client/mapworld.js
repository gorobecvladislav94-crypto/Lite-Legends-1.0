// Визуал карты матча (по shared/map.js): текстура земли (трава Света / серый камень Тьмы, линии, река, базы, кемпы, тропинки),
// инстансные деревья и камни (светлый лес — зелёный; тёмный — голые и с красной листвой), столбы по границе хайграундов.
import * as THREE from 'three';

const PAD = 20;
// Рисует карту целиком в canvas (покрывает [-half-PAD, half+PAD] по обеим осям)
export function drawMapCanvas(map, px = 2048) {
  const half = map.half, L = half + PAD, S = L * 2, k = px / S;
  const cv = document.createElement('canvas'); cv.width = cv.height = px;
  const c = cv.getContext('2d');
  const X = v => (v + L) * k;
  const line = (pts, w, color) => { c.strokeStyle = color; c.lineWidth = w * k; c.lineCap = c.lineJoin = 'round'; c.beginPath(); pts.forEach((p, i) => (i ? c.lineTo(X(p.x), X(p.z)) : c.moveTo(X(p.x), X(p.z)))); c.stroke(); };
  const disc = (x, z, r, fill, stroke) => { c.beginPath(); c.arc(X(x), X(z), r * k, 0, 7); if (fill) { c.fillStyle = fill; c.fill(); } if (stroke) { c.strokeStyle = stroke; c.lineWidth = 0.35 * k; c.stroke(); } };
  const sides = {
    light: { poly: [[-L, -L], [-L, L], [L, L]], ground: '#3d5f36', lane: '#8d7b55', trail: '#7a6a49', camp: '#5a7a44', base: '#6c8f5a', ring: '#cfe8b0' },
    dark: { poly: [[-L, -L], [L, -L], [L, L]], ground: '#4b4a52', lane: '#6a6470', trail: '#5c5762', camp: '#58555e', base: '#3c3a42', ring: '#c0392b' }
  };
  const rnd = (() => { let s = 12345; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
  for (const side of ['light', 'dark']) {
    const sd = sides[side];
    c.save();
    c.beginPath(); sd.poly.forEach(([x, z], i) => (i ? c.lineTo(X(x), X(z)) : c.moveTo(X(x), X(z)))); c.closePath(); c.clip();
    c.fillStyle = sd.ground; c.fillRect(0, 0, px, px);
    for (let i = 0; i < 26000; i++) { // крапинки земли
      c.fillStyle = rnd() < 0.5 ? 'rgba(0,0,0,.07)' : 'rgba(255,255,255,.05)';
      c.fillRect(rnd() * px, rnd() * px, 2 + rnd() * 5, 2 + rnd() * 5);
    }
    for (const t of map.trails) line(t, 2.6, sd.trail);
    for (const name of Object.keys(map.lanes)) { line(map.lanes[name].path, map.LANE_W * 2, sd.lane); line(map.lanes[name].path, map.LANE_W * 1.5, sd.lane + 'cc'); }
    for (const cm of map.camps) disc(cm.x, cm.z, 4.2, sd.camp, 'rgba(0,0,0,.25)');
    for (const t of ['light', 'dark']) if (t === side) {
      const b = map.base[t];
      disc(b.x, b.z, 21, sd.base); disc(b.x, b.z, map.HIGH_R, null, sd.ring);
      disc(b.x, b.z, 9, 'rgba(255,255,255,.07)', 'rgba(255,255,255,.25)');
    }
    if (side === 'dark') for (let i = 0; i < 40; i++) { // ямы на тёмной стороне
      const x = (rnd() * 2 - 1) * half, z = (rnd() * 2 - 1) * half;
      if (x > z + 8 && map.riverDist(x, z) > 7) disc(x, z, 1 + rnd() * 2.2, '#26242b', 'rgba(150,40,30,.5)');
    }
    c.restore();
  }
  // Река (Роша́н — в яме на реке)
  const R = map.river, shape = (grow, col) => {   // полоса переменной ширины с круглыми концами
    c.fillStyle = col; c.beginPath();
    const pts = []; for (let s = -R.end; s <= R.end; s += 3) pts.push(s); pts.push(R.end);
    const P = (s, sg) => { const w = R.halfW(s) + grow, cx = s / Math.SQRT2, nx = sg * w / Math.SQRT2; return [X(cx + nx), X(cx - nx)]; };
    pts.forEach((s, i) => { const [a, b] = P(s, 1); i ? c.lineTo(a, b) : c.moveTo(a, b); });
    for (let i = pts.length - 1; i >= 0; i--) { const [a, b] = P(pts[i], -1); c.lineTo(a, b); }
    c.closePath(); c.fill();
    for (const sg of [-1, 1]) { const cx = sg * R.end / Math.SQRT2; c.beginPath(); c.arc(X(cx), X(cx), (R.halfW(R.end) + grow) * k, 0, 7); c.fill(); }
  };
  shape(1.2, '#7fb6d0'); shape(0, '#2d6f9c');
  for (let i = 0; i < 160; i++) { const t = rnd() * S - L, off = (rnd() - 0.5) * 6; c.strokeStyle = 'rgba(255,255,255,.18)'; c.lineWidth = 0.15 * k; c.beginPath(); c.moveTo(X(t + off * 0.7), X(t - off * 0.7)); c.lineTo(X(t + off * 0.7 + 1.6), X(t - off * 0.7 + 1.6)); c.stroke(); }
  for (const rp of map.roshans) { disc(rp.x, rp.z, map.pitR, '#2a2623', '#8a7a60'); disc(rp.x, rp.z, map.pitR * 0.55, '#15110f'); }
  return cv;
}

const TREE_VIS = 0.78;   // визуальный масштаб деревьев (коллизии берутся из map.obstacles и не меняются)
export function buildMapScenery(map, scene, fow) {
  const { applyFow } = fow, half = map.half, S = half * 2 + PAD * 2;
  // ----- Земля: настоящая сетка (вершины с цветом и небольшой высотой), а не картинка -----
  buildTerrain(map, scene, applyFow);
  buildWater(map, scene, applyFow);
  // Деревья: 4 инстанс-меша (ствол + 3 яруса хвои)
  const trees = map.obstacles.filter(o => o.kind === 'tree'), rocks = map.obstacles.filter(o => o.kind === 'rock');
  const mat = () => applyFow(new THREE.MeshStandardMaterial({ roughness: 0.95 }));
  const parts = [
    new THREE.CylinderGeometry(0.18, 0.26, 1.2, 6).translate(0, 0.6, 0),
    ...[0, 1, 2].map(i => new THREE.ConeGeometry(1.35 - i * 0.3, 1.7, 7).translate(0, 1.7 + i, 0))
  ];
  const meshes = parts.map(g => { const m = new THREE.InstancedMesh(g, mat(), trees.length); m.frustumCulled = false; m.castShadow = true; scene.add(m); return m; });
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), pos = new THREE.Vector3(), sc = new THREE.Vector3(), col = new THREE.Color();
  const LIGHT_LEAF = [0x1f5a2a, 0x2a6b2f, 0x23602e], RED_LEAF = [0x9b2a22, 0x7d1d1d, 0xb23a2a], DARK_LEAF = [0x3a2f33, 0x2c2528];
  trees.forEach((o, i) => {
    const dark = o.side === 'dark', bare = dark && o.v < 0.35, red = dark && o.v >= 0.35 && o.v < 0.7;
    pos.set(o.x, 0, o.z);
    meshes.forEach((m, pi) => {
      const hide = pi > 0 && bare;
      sc.setScalar(hide ? 0.0001 : o.s * TREE_VIS);
      m4.compose(pos, q, sc); m.setMatrixAt(i, m4);
      if (pi === 0) col.set(dark ? 0x3a3030 : 0x5a3c22);
      else col.set(dark ? (red ? RED_LEAF : DARK_LEAF)[(i + pi) % (red ? 3 : 2)] : LIGHT_LEAF[(i + pi) % 3]);
      m.setColorAt(i, col);
    });
  });
  meshes.forEach(m => { m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; });

  buildFences(map, scene, applyFow);
  buildBossLairs(map, scene);

  // Камни
  const rm = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), mat(), rocks.length);
  rm.frustumCulled = false; rm.castShadow = rm.receiveShadow = true; scene.add(rm);
  const qq = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  rocks.forEach((o, i) => {
    qq.setFromAxisAngle(up, o.rot); pos.set(o.x, o.s * 0.5, o.z); sc.set(o.s, o.s * 0.75, o.s);
    m4.compose(pos, qq, sc); rm.setMatrixAt(i, m4); rm.setColorAt(i, col.set(o.side === 'dark' ? 0x4a4650 : 0x7a7f86));
  });
  rm.instanceMatrix.needsUpdate = true; rm.instanceColor.needsUpdate = true;
  // срубленное дерево (активка-топор): прячем его инстансы (o — объект препятствия из map.obstacles)
  const treeIdx = new Map(trees.map((o, i) => [o, i]));
  return { hideTree(o) { const i = treeIdx.get(o); if (i === undefined) return; const z = new THREE.Matrix4().makeScale(0.0001, 0.0001, 0.0001); meshes.forEach(m => { m.setMatrixAt(i, z); m.instanceMatrix.needsUpdate = true; }); } };
}

// ===== Рельеф и вода =====
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const hash = (x, y) => { let h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return h - Math.floor(h); };
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  return hash(xi, yi) * (1 - u) * (1 - v) + hash(xi + 1, yi) * u * (1 - v) + hash(xi, yi + 1) * (1 - u) * v + hash(xi + 1, yi + 1) * u * v;
}
const fbm = (x, y) => vnoise(x, y) * 0.55 + vnoise(x * 2.1, y * 2.1) * 0.3 + vnoise(x * 4.3, y * 4.3) * 0.15;
function dSeg(px, pz, a, b) { const dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz, t = l2 ? Math.max(0, Math.min(1, ((px - a.x) * dx + (pz - a.z) * dz) / l2)) : 0; return Math.hypot(px - a.x - dx * t, pz - a.z - dz * t); }
const dPoly = (px, pz, pts) => { let m = 1e9; for (let i = 0; i < pts.length - 1; i++) m = Math.min(m, dSeg(px, pz, pts[i], pts[i + 1])); return m; };

// Высота земли: только русло реки (берег плавно уходит вниз) и неглубокие ямы босса. Юниты ходят по y=0 — на берегах это «по колено в воде».
export function terrainHeight(map, x, z) {
  const rd = map.riverDist(x, z); let h = -0.5 * smooth(5.8, 2.8, rd);
  for (const rp of map.roshans) { const d = Math.hypot(x - rp.x, z - rp.z); h -= 0.35 * smooth(map.pitR, map.pitR * 0.4, d); }
  return h;
}

function buildTerrain(map, scene, applyFow) {
  const half = map.half, S = (half + PAD) * 2, SEG = 440;
  const geo = new THREE.PlaneGeometry(S, S, SEG, SEG); geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position, n = pos.count, colors = new Float32Array(n * 3), c = new THREE.Color();
  const P = hex => new THREE.Color(hex);
  const G1 = P(0x3f7d37), G2 = P(0x5a9444), G3 = P(0x2f6a30), FLOW = P(0x8cae4a), DIRT_L = P(0x8f7b52), DIRT_L2 = P(0xa89268);
  const R1 = P(0x4a4950), R2 = P(0x5d5a63), R3 = P(0x38363d), ASH = P(0x6d5a56), DIRT_D = P(0x6b6470), DIRT_D2 = P(0x7e7684);
  const SAND = P(0xc9b98a), WET = P(0x4f6a6a), BEDC = P(0x2b5a66);
  const PAINT = { grass: P(0x3f7d37), dirt: P(0x8f7b52), stone: P(0x5d5a63), sand: P(0xc9b98a), snow: P(0xe8eef2), dark: P(0x2c2830), lava: P(0xc8401a), water: P(0x2d6f9c) };
  const baseL = P(0x6f9a5a), baseD = P(0x34323a);
  const lanes = Object.values(map.lanes).map(l => l.path), trails = map.trails;
  const tmp = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const side = smooth(-5, 5, (z - x) / Math.SQRT2);                 // 1 — сторона Света, 0 — Тьмы (плавный переход по реке)
    const nz = fbm(x * 0.16, z * 0.16), nz2 = fbm(x * 0.7 + 9, z * 0.7 - 4);
    // трава Света
    const gl = tmp.copy(G1).lerp(G2, nz).lerp(G3, smooth(0.55, 0.9, nz2)); const light = new THREE.Color().copy(gl).lerp(FLOW, smooth(0.78, 0.9, vnoise(x * 0.9, z * 0.9)) * 0.45);
    // камень Тьмы
    const dk = new THREE.Color().copy(R1).lerp(R2, nz).lerp(R3, smooth(0.5, 0.85, nz2)).lerp(ASH, smooth(0.7, 0.9, vnoise(x * 0.35 + 3, z * 0.35)) * 0.5);
    c.copy(dk).lerp(light, side);
    // тропинки и кемпы
    let tr = 0; for (const t of trails) tr = Math.max(tr, 1 - smooth(0.7, 1.7, dSeg(x, z, t[0], t[1])));
    for (const cm of map.camps) tr = Math.max(tr, (1 - smooth(3.6, 5.4, Math.hypot(x - cm.x, z - cm.z))) * 0.85);
    const dirt = new THREE.Color().copy(side > 0.5 ? DIRT_L : DIRT_D).lerp(side > 0.5 ? DIRT_L2 : DIRT_D2, nz2);
    c.lerp(dirt, tr * 0.8);
    // линии: утоптанная земля с травяной «бахромой»
    const ld = Math.min(dPoly(x, z, lanes[0]), dPoly(x, z, lanes[1]), dPoly(x, z, lanes[2]));
    const lk = 1 - smooth(map.LANE_W - 1.6, map.LANE_W + 0.4, ld + (nz2 - 0.5) * 1.2);
    c.lerp(dirt, lk * 0.95);
    // базы
    for (const t of ['light', 'dark']) { const b = map.base[t], d = Math.hypot(x - b.x, z - b.z), bk = 1 - smooth(14, 22, d); if (bk > 0) c.lerp(t === 'light' ? baseL : baseD, bk * 0.9); }
    // река: берег, мокрый песок, дно
    const rd = map.riverDist(x, z);
    if (rd < 8) { c.lerp(WET, 1 - smooth(5.4, 8, rd)); c.lerp(SAND, (1 - smooth(5, 6.6, rd)) * 0.9); c.lerp(BEDC, 1 - smooth(4.6, 3.2, rd)); }
    // ямы босса
    for (const rp of map.roshans) { const d = Math.hypot(x - rp.x, z - rp.z); if (d < map.pitR * 1.7) c.lerp(P(0x0e0a10), 1 - smooth(map.pitR * 0.9, map.pitR * 1.7, d)); }
    if (map.paint && map.paint.length) for (const g of map.paint) { const d = Math.hypot(x - g.x, z - g.z); if (d < g.r) c.lerp(PAINT[g.t] || c, 0.92 * (1 - smooth(g.r * 0.65, g.r, d))); }   // покраска пола из 3D-редактора
    const shade = 0.93 + (hash(Math.round(x * 3), Math.round(z * 3)) - 0.5) * 0.08;   // мелкая зернистость
    colors[i * 3] = c.r * shade; colors[i * 3 + 1] = c.g * shade; colors[i * 3 + 2] = c.b * shade;
    pos.setY(i, terrainHeight(map, x, z));
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3)); geo.computeVertexNormals();
  // мелкая детальная текстура поверх цветов вершин (бесшовная)
  const cv = document.createElement('canvas'); cv.width = cv.height = 256; const g = cv.getContext('2d'); g.fillStyle = '#c8c8c8'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 3500; i++) { g.fillStyle = Math.random() < 0.5 ? 'rgba(0,0,0,.10)' : 'rgba(255,255,255,.10)'; const x = Math.random() * 256, y = Math.random() * 256, w = 1 + Math.random() * 3; for (const ox of [-256, 0, 256]) for (const oy of [-256, 0, 256]) g.fillRect(x + ox, y + oy, w, w); }
  const tex = new THREE.CanvasTexture(cv); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(S / 5, S / 5); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const mesh = new THREE.Mesh(geo, applyFow(new THREE.MeshStandardMaterial({ vertexColors: true, map: tex, roughness: 1 })));
  mesh.receiveShadow = true; scene.add(mesh);
}

// Вода: полоса по форме реки (с мягким краем) и простой шейдер — бегущие блики, прозрачность, цвет глубины
function buildWater(map, scene, applyFow) {
  const R = map.river, pos = [], edge = [], idx = [];
  const S = []; for (let s = -R.end; s < R.end; s += 1.5) S.push(s); S.push(R.end);
  const pt = (s, k) => { const w = R.halfW(s) + 0.5, cx = s / Math.SQRT2, nx = k * w / Math.SQRT2; return [cx + nx, cx - nx]; };
  for (const s of S) for (const k of [-1, 0, 1]) { const [x, z] = pt(s, k); pos.push(x, 0, z); edge.push(k === 0 ? 1 : 0); }
  for (let i = 0; i < S.length - 1; i++) for (let k = 0; k < 2; k++) { const a = i * 3 + k, b = a + 1, c2 = a + 3, d = b + 3; idx.push(a, c2, b, b, c2, d); }
  for (const sg of [-1, 1]) {   // круглые концы реки (у логов босса)
    const cx = sg * R.end / Math.SQRT2, w = R.halfW(R.end) + 0.5, base = pos.length / 3; pos.push(cx, 0, cx); edge.push(1);
    for (let i = 0; i <= 24; i++) { const a = (i / 24) * Math.PI * 2; pos.push(cx + Math.cos(a) * w, 0, cx + Math.sin(a) * w); edge.push(0); }
    for (let i = 0; i < 24; i++) idx.push(base, base + 2 + i, base + 1 + i);
  }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('aEdge', new THREE.Float32BufferAttribute(edge, 1)); geo.setIndex(idx); geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ color: 0x2a86b8, transparent: true, opacity: 1, roughness: 0.15, metalness: 0.05, depthWrite: false });
  const time = { value: 0 }; scene.userData.waterTime = time;
  applyFow(mat);
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    prev(sh, r); sh.uniforms.uTime = time;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aEdge;\nvarying float vEdge;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvEdge = aEdge;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vEdge;\nuniform float uTime;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 wp = vFowPos.xz;
        float w1 = sin(wp.x * 1.3 + wp.y * 0.9 + uTime * 1.2) * 0.5 + 0.5;
        float w2 = sin(wp.x * 2.7 - wp.y * 2.1 - uTime * 1.7) * 0.5 + 0.5;
        float w3 = sin((wp.x + wp.y) * 0.55 + uTime * 0.6) * 0.5 + 0.5;
        float rip = w1 * w2;
        vec3 deep = vec3(0.07, 0.36, 0.55), shallow = vec3(0.35, 0.78, 0.85);
        diffuseColor.rgb = mix(shallow, deep, smoothstep(0.0, 0.8, vEdge) * (0.65 + 0.35 * w3));
        diffuseColor.rgb += vec3(0.5, 0.75, 0.85) * smoothstep(0.78, 0.97, rip) * 0.55;      // блики
        diffuseColor.rgb += vec3(0.9) * smoothstep(0.0, 0.25, 0.25 - vEdge) * (0.5 + 0.5 * w2) * 0.6;   // пена у берега
        diffuseColor.a = mix(0.35, 0.82, smoothstep(0.0, 0.5, vEdge));`);
  };
  mat.customProgramCacheKey = () => 'water2';
  const mesh = new THREE.Mesh(geo, mat); mesh.position.y = -0.07; mesh.renderOrder = 2; scene.add(mesh);
}

// ===== Заборы баз: тёмный — каменный потрескавшийся (Тьма), светлый — чистый светлый камень (Свет) =====
function fenceTexture(dark) {
  const S = 128, cv = document.createElement('canvas'); cv.width = cv.height = S; const c = cv.getContext('2d');
  c.fillStyle = dark ? '#5a565e' : '#e6e2d6'; c.fillRect(0, 0, S, S);
  const rnd = (() => { let s = dark ? 7 : 3; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
  for (let i = 0; i < 400; i++) { c.fillStyle = (dark ? 'rgba(0,0,0,' : 'rgba(120,110,90,') + (0.03 + rnd() * 0.05) + ')'; c.fillRect(rnd() * S, rnd() * S, 2 + rnd() * 8, 2 + rnd() * 8); }
  c.strokeStyle = dark ? 'rgba(10,8,12,.9)' : 'rgba(150,140,120,.55)'; c.lineWidth = dark ? 1.6 : 1;
  if (dark) for (let i = 0; i < 7; i++) {        // трещины: ломаные линии
    let x = rnd() * S, y = rnd() * S; c.beginPath(); c.moveTo(x, y);
    for (let k = 0; k < 6; k++) { x += (rnd() - 0.5) * 40; y += rnd() * 26; c.lineTo(x, y); } c.stroke();
  } else { c.beginPath(); c.moveTo(0, S / 2); c.lineTo(S, S / 2); c.moveTo(S / 2, 0); c.lineTo(S / 2, S / 2); c.stroke(); }   // чистая кладка
  const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace; return tx;
}
function buildFences(map, scene, applyFow) {
  const geo = new THREE.BoxGeometry(1.15, 1, 1.5).translate(0, 0.5, 0);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), pos = new THREE.Vector3(), sc = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  for (const side of ['light', 'dark']) {
    const list = map.obstacles.filter(o => o.kind === 'fence' && o.side === side); if (!list.length) continue;
    const dark = side === 'dark';
    const mat = applyFow(new THREE.MeshStandardMaterial({ map: fenceTexture(dark), roughness: 0.95, color: dark ? 0xb0aab8 : 0xffffff }));
    const mesh = new THREE.InstancedMesh(geo, mat, list.length); mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false;
    list.forEach((o, i) => {
      const h = (dark ? 1.5 : 1.3) + ((Math.sin(o.x * 12.9 + o.z * 78.2) * 43758.5) % 1 + 1) % 1 * (dark ? 0.9 : 0.35);   // у тёмного рваная высота
      q.setFromAxisAngle(up, -o.rot); pos.set(o.x, 0, o.z); sc.set(1, h, 1);
      m4.compose(pos, q, sc); mesh.setMatrixAt(i, m4);
    });
    mesh.instanceMatrix.needsUpdate = true; scene.add(mesh);
  }
}

// ===== Тёмные логова босса на концах реки (босса пока нет — только место) =====
function buildBossLairs(map, scene) {
  const grp = new THREE.Group();
  for (const rp of map.roshans) {
    const R = map.pitR;
    const disc = new THREE.Mesh(new THREE.CircleGeometry(R * 1.35, 40), new THREE.MeshBasicMaterial({ color: 0x07040a, transparent: true, opacity: 0.88, depthWrite: false }));
    disc.rotation.x = -Math.PI / 2; disc.position.set(rp.x, 0.04, rp.z); grp.add(disc);
    const ring = new THREE.Mesh(new THREE.RingGeometry(R * 1.3, R * 1.42, 48), new THREE.MeshBasicMaterial({ color: 0x7a1020, transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2; ring.position.set(rp.x, 0.05, rp.z); grp.add(ring);
    for (let i = 0; i < 9; i++) {     // чёрные зубцы по краю
      const a = (i / 9) * Math.PI * 2 + rp.x, r = R * 1.45, h = 1.6 + ((i * 7) % 5) * 0.45;
      const sp = new THREE.Mesh(new THREE.ConeGeometry(0.55, h, 5), new THREE.MeshStandardMaterial({ color: 0x18121a, roughness: 1 }));
      sp.position.set(rp.x + Math.cos(a) * r, h / 2, rp.z + Math.sin(a) * r); sp.rotation.z = (Math.sin(i) * 0.25); sp.castShadow = true; grp.add(sp);
    }
  }
  scene.add(grp);
}
