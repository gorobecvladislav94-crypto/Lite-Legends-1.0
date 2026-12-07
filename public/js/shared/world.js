// Мир арены: детерминированная расстановка препятствий и поиск пути (сетка + A*).
// Без DOM и three.js — один и тот же код работает в браузере и на сервере.
import { ARENA, NAV_CELL, HERO_R, HERO_START, DUMMY_RADIUS } from './constants.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function createRng(seed) {
  let s = seed;
  return () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
}

// Круги препятствий. У деревьев/камней есть масштаб s (нужен для отрисовки), у камня — поворот rot.
// Последним идёт круг мишени (dummy: true) — он блокирует путь, но не отбрасывает тень тумана.
export function generateObstacles(seed = 7) {
  const rnd = createRng(seed);
  const obstacles = [];
  const addTree = (x, z, s) => obstacles.push({ x, z, r: 0.55 * s, s, kind: 'tree' });
  const addRock = (x, z, s) => { const rot = rnd() * 6; obstacles.push({ x, z, r: s * 0.9, s, rot, kind: 'rock' }); };
  // Лес по краю арены и группы деревьев/камней внутри (порядок вызовов rnd важен — от него зависит карта)
  for (let i = 0; i < 90; i++) {
    const a = rnd() * Math.PI * 2;
    const rad = 22 + rnd() * 12;
    addTree(Math.cos(a) * rad, Math.sin(a) * rad, 0.9 + rnd() * 0.7);
  }
  for (let i = 0; i < 22; i++) {
    const a = rnd() * Math.PI * 2;
    const rad = 8 + rnd() * 13;
    const x = Math.cos(a) * rad, z = Math.sin(a) * rad;
    if (Math.hypot(x - HERO_START.x, z - HERO_START.z) < 4) continue; // место старта героя
    if (i % 3 === 0) addRock(x, z, 0.8 + rnd() * 0.9); else addTree(x, z, 0.9 + rnd() * 0.5);
  }
  obstacles.push({ x: 0, z: 0, r: DUMMY_RADIUS, dummy: true });
  return obstacles;
}

// Сетка проходимости и поиск пути. Возвращает { segmentClear, findPath }.
export function createNav(obstacles) {
  const NAV_N = Math.ceil((ARENA * 2) / NAV_CELL);
  const blocked = new Uint8Array(NAV_N * NAV_N);
  const toCell = v => clamp(Math.floor((v + ARENA) / NAV_CELL), 0, NAV_N - 1);
  const cellCenter = c => -ARENA + (c + 0.5) * NAV_CELL;
  function fillBlocked() {
    blocked.fill(0);
    for (let cz = 0; cz < NAV_N; cz++) for (let cx = 0; cx < NAV_N; cx++) {
      const x = cellCenter(cx), z = cellCenter(cz);
      for (const o of obstacles) {
        if (o.cut) continue;   // срубленное дерево не мешает
        if (Math.hypot(x - o.x, z - o.z) < o.r + HERO_R + 0.2) { blocked[cz * NAV_N + cx] = 1; break; }
      }
    }
  }
  fillBlocked();
  // Свободен ли прямой отрезок для героя (не пересекает круги препятствий)
  function segmentClear(ax, az, bx, bz) {
    const dx = bx - ax, dz = bz - az, len2 = dx * dx + dz * dz;
    for (const o of obstacles) {
      const rr = o.r + HERO_R - 0.03;
      const t = len2 > 1e-9 ? clamp(((o.x - ax) * dx + (o.z - az) * dz) / len2, 0, 1) : 0;
      if (Math.hypot(ax + dx * t - o.x, az + dz * t - o.z) < rr) return false;
    }
    return true;
  }
  // Ближайшая свободная клетка (кольцами)
  function nearestFree(cx, cz) {
    if (!blocked[cz * NAV_N + cx]) return [cx, cz];
    for (let r = 1; r < NAV_N; r++) {
      let best = null, bd = 1e9;
      for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const x = cx + dx, z = cz + dz;
        if (x < 0 || z < 0 || x >= NAV_N || z >= NAV_N || blocked[z * NAV_N + x]) continue;
        const d = dx * dx + dz * dz;
        if (d < bd) { bd = d; best = [x, z]; }
      }
      if (best) return best;
    }
    return [cx, cz];
  }
  // Возвращает список точек [{x,z}...] от героя к цели (без стартовой точки)
  function findPath(sx, sz, gx, gz) {
    gx = clamp(gx, -ARENA, ARENA); gz = clamp(gz, -ARENA, ARENA);
    if (segmentClear(sx, sz, gx, gz)) return [{ x: gx, z: gz }];
    const [s0, s1] = nearestFree(toCell(sx), toCell(sz));
    const [g0, g1] = nearestFree(toCell(gx), toCell(gz));
    const start = s1 * NAV_N + s0, goal = g1 * NAV_N + g0;
    const gScore = new Float32Array(NAV_N * NAV_N).fill(Infinity);
    const from = new Int32Array(NAV_N * NAV_N).fill(-1);
    const closed = new Uint8Array(NAV_N * NAV_N);
    const heap = []; // мин-куча [f, id]
    const push = (f, id) => { heap.push([f, id]); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
    const hF = id => Math.hypot((id % NAV_N) - g0, Math.floor(id / NAV_N) - g1);
    gScore[start] = 0; push(hF(start), start);
    let found = false;
    while (heap.length) {
      const [, cur] = pop();
      if (closed[cur]) continue;
      closed[cur] = 1;
      if (cur === goal) { found = true; break; }
      const cx = cur % NAV_N, cz = Math.floor(cur / NAV_N);
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue;
        const nx = cx + dx, nz = cz + dz;
        if (nx < 0 || nz < 0 || nx >= NAV_N || nz >= NAV_N) continue;
        const nid = nz * NAV_N + nx;
        if (blocked[nid] || closed[nid]) continue;
        // по диагонали не режем углы препятствий
        if (dx && dz && (blocked[cz * NAV_N + nx] || blocked[nz * NAV_N + cx])) continue;
        const g = gScore[cur] + (dx && dz ? 1.4142 : 1);
        if (g < gScore[nid]) { gScore[nid] = g; from[nid] = cur; push(g + hF(nid), nid); }
      }
    }
    if (!found) return [{ x: gx, z: gz }];
    const pts = [];
    for (let id = goal; id !== -1; id = from[id]) pts.push({ x: cellCenter(id % NAV_N), z: cellCenter(Math.floor(id / NAV_N)) });
    pts.reverse();
    // Спрямление: убираем лишние точки, пока виден прямой путь
    const out = [];
    let ax = sx, az = sz, i = 0;
    while (i < pts.length) {
      let j = pts.length - 1;
      while (j > i && !segmentClear(ax, az, pts[j].x, pts[j].z)) j--;
      out.push(pts[j]); ax = pts[j].x; az = pts[j].z; i = j + 1;
    }
    // Если цель сама свободна — финальная точка точно в цель
    if (segmentClear(out[out.length - 1].x, out[out.length - 1].z, gx, gz)) out.push({ x: gx, z: gz });
    return out;
  }
  return { segmentClear, findPath, refresh: fillBlocked };
}
