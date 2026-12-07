// Карта матча (в духе Доты): 3 линии + мид, река по диагонали, лес с кемпами и тропинками, базы Света и Тьмы,
// хайграунды (территория баз). Без DOM и three.js — один и тот же код на сервере и в браузере.
// Все координаты в мировых единицах (x вправо, z вниз). Свет — левый нижний угол, Тьма — правый верхний.
// Старая тестовая арена (shared/world.js, «Опробовать героя») не затронута.
import { HERO_R } from './constants.js';
import { createRng } from './world.js';

export const MAP_HALF = 90;           // полуразмер карты (180×180 ед.; герой пересекает её за ~50 с)
const CELL = 0.8;                     // клетка навигации
const BASE = { light: { x: -72, z: 72 }, dark: { x: 72, z: -72 } };
const HIGH_R = 26;                    // радиус хайграунда вокруг базы
// ФОНТАНЫ: за троном, в углу карты (Свет — левый нижний, Тьма — правый верхний). Здесь возрождение, лечение и магазин (FOUNTAIN_R в constants.js)
const FOUNTAINS = { light: { x: -80.5, z: 80.5 }, dark: { x: 80.5, z: -80.5 } };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// Линии «от Света к Тьме»
const LANES = {
  top: [{ x: -70, z: 60 }, { x: -70, z: -70 }, { x: 60, z: -70 }],
  mid: [{ x: -62, z: 62 }, { x: 0, z: 0 }, { x: 62, z: -62 }],
  bot: [{ x: -60, z: 70 }, { x: 70, z: 70 }, { x: 70, z: -60 }]
};
const LANE_W = 5.2;                   // половина ширины очищенной полосы линии

// Лесные кемпы Света (Тьма — зеркально, точка (x,z) → (-x,-z)). Ровер-ямы Рошана — в реке сверху.
const CAMPS_LIGHT = [{ x: -25, z: 45 }, { x: 0, z: 55 }, { x: -5, z: 30 }, { x: -45, z: 10 }, { x: -55, z: -15 }, { x: -30, z: -5 }, { x: -48, z: 30 }];
// Река идёт по диагонали x=z, но НЕ доходит до верхней/нижней линий (кончается при |s| = RIVER_END) и расширяется к концам.
// s — координата вдоль реки: (x+z)/√2. На концах реки — два логова босса (босса пока нет).
const RIVER_END = 55, RIVER_W0 = 3.0, RIVER_W1 = 8.2;
const riverHalfW = s => RIVER_W0 + (RIVER_W1 - RIVER_W0) * Math.pow(Math.min(Math.abs(s), RIVER_END) / RIVER_END, 2);
const PIT_S = 46, PIT_R = 5.5;
const ROSHANS = [{ x: -PIT_S / Math.SQRT2, z: -PIT_S / Math.SQRT2 }, { x: PIT_S / Math.SQRT2, z: PIT_S / Math.SQRT2 }];
const ROSHAN = ROSHANS[0];

function distSeg(px, pz, a, b) {
  const dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz;
  const t = l2 ? clamp(((px - a.x) * dx + (pz - a.z) * dz) / l2, 0, 1) : 0;
  return { d: Math.hypot(px - a.x - dx * t, pz - a.z - dz * t), x: a.x + dx * t, z: a.z + dz * t };
}
function distPoly(px, pz, pts) {
  let best = { d: 1e9, x: 0, z: 0 };
  for (let i = 0; i < pts.length - 1; i++) { const r = distSeg(px, pz, pts[i], pts[i + 1]); if (r.d < best.d) best = r; }
  return best;
}
// Густая цепочка точек вдоль линии (шаг ~3 ед.) — по ней ходят боты и крипы
function dense(pts, step = 3) {
  const out = [{ ...pts[0] }];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], n = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.z - a.z) / step));
    for (let k = 1; k <= n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, z: a.z + ((b.z - a.z) * k) / n });
  }
  return out;
}

// ПРАВКИ КАРТЫ из админ-панели: { b:{индекс:{x,z,rot,hs}}, c:{индекс:{x,z,del}}, o:{индекс:{x,z,s,rot,del}} } — индексы в порядке генерации.
// Хранятся на сервере (data/map-edits.json), приходят клиентам вместе с /api/config и накладываются на карту после генерации.
let MAP_EDITS = null;
export function setMapEdits(e) { MAP_EDITS = e && typeof e === 'object' ? e : null; }
export const getMapEdits = () => MAP_EDITS;

export function createMap(seed = 11) {
  const rnd = createRng(seed);
  const half = MAP_HALF;
  const lanes = {}; for (const k of Object.keys(LANES)) lanes[k] = { path: LANES[k], dense: dense(LANES[k]) };
  const camps = [];
  for (const c of CAMPS_LIGHT) { camps.push({ x: c.x, z: c.z, side: 'light' }); camps.push({ x: -c.x, z: -c.z, side: 'dark' }); }
  // «расстояние до воды» в прежних единицах: < 5 — вода/берег (деревья не растут), как у полосы шириной 10
  const riverDist = (x, z) => {
    const d = Math.abs(x - z) / Math.SQRT2, s = (x + z) / Math.SQRT2, ds = Math.max(0, Math.abs(s) - RIVER_END);
    return Math.hypot(d, ds) - riverHalfW(s) + 5;
  };
  const sideOf = (x, z) => (x < z ? 'light' : 'dark');
  const highground = (x, z) => {                                          // чья территория хайграунда (или null)
    for (const t of ['light', 'dark']) if (Math.hypot(x - BASE[t].x, z - BASE[t].z) < HIGH_R) return t;
    return null;
  };
  // Тропинки: от каждого кемпа к ближайшей точке ближайшей линии
  const trails = [];   // видимые тропинки: только нарисованные в 3D-редакторе (ED.tr); автоматические больше не строятся
  const autoTrails = camps.map(c => {
    let best = null;
    for (const k of Object.keys(LANES)) { const r = distPoly(c.x, c.z, LANES[k]); if (!best || r.d < best.d) best = r; }
    return [{ x: c.x, z: c.z }, { x: best.x, z: best.z }];
  });

  // Лесные тропинки между соседними кемпами одной стороны — чтобы лес можно было пройти насквозь
  for (const a of camps) {
    const mates = camps.filter(o => o !== a && o.side === a.side).sort((p, q) => Math.hypot(p.x - a.x, p.z - a.z) - Math.hypot(q.x - a.x, q.z - a.z));
    for (const m of mates.slice(0, 2)) if (!autoTrails.some(t => (t[0] === a && t[1] === m) || (t[0] === m && t[1] === a))) autoTrails.push([a, m]);
  }

  // ЗАБОРЫ БАЗ: дуга радиуса FENCE_R вокруг базы между линиями; там, где проходят линии (крипы) и стоят башни, — проход.
  // Каждое звено = круглое препятствие (r 0.75, шаг 1.1), поэтому коллизии и поиск пути работают как у деревьев.
  const FENCE_R = 33, FENCE_STEP = 1.1, FENCE_GAP = LANE_W + 1.8;
  const fence = [];
  for (const t of ['light', 'dark']) {
    const B = BASE[t], n = Math.round((2 * Math.PI * FENCE_R) / FENCE_STEP);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, x = B.x + Math.cos(a) * FENCE_R, z = B.z + Math.sin(a) * FENCE_R;
      if (Math.abs(x) > half - 1.2 || Math.abs(z) > half - 1.2) continue;
      if (Object.keys(LANES).some(k => distPoly(x, z, LANES[k]).d < FENCE_GAP)) continue;      // проход для линии
      if (riverDist(x, z) < 6) continue;
      fence.push({ x, z, r: 0.75, s: 1, rot: a, kind: 'fence', side: t });
    }
  }
  // Свободно ли место для дерева: не линия, не река, не база, не кемп, не тропа
  const clearZone = (x, z, forTree = true) => {
    for (const k of Object.keys(LANES)) if (distPoly(x, z, LANES[k]).d < LANE_W + (forTree ? 0.6 : 0)) return true;
    if (riverDist(x, z) < 5) return true;
    for (const t of ['light', 'dark']) if (Math.hypot(x - BASE[t].x, z - BASE[t].z) < 21) return true;
    if (forTree) for (const f of fence) if (Math.hypot(x - f.x, z - f.z) < 2.2) return true;   // у забора деревья не растут
    for (const c of camps) if (Math.hypot(x - c.x, z - c.z) < 5.6) return true;
    for (const rp of ROSHANS) if (Math.hypot(x - rp.x, z - rp.z) < PIT_R + 1) return true;
    for (const tr of autoTrails) if (distSeg(x, z, tr[0], tr[1]).d < 2.4) return true;   // лес не растёт на бывших тропах (индексы деревьев стабильны)
    return false;
  };

  // ----- Деревья и камни (детерминированно по seed; обновляя карту, меняй seed осторожно: клиент и сервер должны совпадать) -----
  const obstacles = [];
  const STEP = 2.3;
  for (let gx = -half + 1; gx < half; gx += STEP) for (let gz = -half + 1; gz < half; gz += STEP) {
    const x = gx + (rnd() - 0.5) * STEP * 0.9, z = gz + (rnd() - 0.5) * STEP * 0.9, edge = Math.max(Math.abs(x), Math.abs(z)) > half - 7;
    const patch = (Math.sin(x * 0.09 + 1.3) + Math.sin(z * 0.08 + 0.4) + Math.sin((x + z) * 0.06)) / 3;   // рощи и поляны
    const keep = rnd() < (edge ? 0.95 : clamp(0.36 + 0.42 * patch, 0.04, 0.72)), s = 0.9 + rnd() * 0.8, rk = rnd(), rot = rnd() * 6;
    if (!keep || Math.abs(x) > half - 0.5 || Math.abs(z) > half - 0.5) continue;
    if (Object.values(FOUNTAINS).some(f => Math.hypot(x - f.x, z - f.z) < 8)) continue;   // поляна фонтана
    if (!edge && clearZone(x, z)) continue;
    if (edge && highground(x, z) === null && clearZone(x, z) && Math.max(Math.abs(x), Math.abs(z)) < half - 3) continue;
    if (rk < 0.08) obstacles.push({ x, z, r: s * 0.9, s: 0.8 + rnd() * 0.8, rot, kind: 'rock', side: sideOf(x, z) });
    else obstacles.push({ x, z, r: 0.55 * s, s, kind: 'tree', side: sideOf(x, z), v: rnd() });
  }
  obstacles.push(...fence);
  // Декор на открытых местах: камни у линий и у базы (без блокировки пути — маленькие)
  for (let i = 0; i < 60; i++) {
    const x = (rnd() * 2 - 1) * (half - 10), z = (rnd() * 2 - 1) * (half - 10);
    if (clearZone(x, z, false) && riverDist(x, z) > 3 && Math.hypot(x - BASE.light.x, z - BASE.light.z) > 8 && Math.hypot(x - BASE.dark.x, z - BASE.dark.z) > 8 && distPoly(x, z, LANES.mid).d > 3 && distPoly(x, z, LANES.top).d > 3 && distPoly(x, z, LANES.bot).d > 3)
      obstacles.push({ x, z, r: 0.5, s: 0.5 + rnd() * 0.4, rot: rnd() * 6, kind: 'rock', side: sideOf(x, z) });
  }

  // Правки админа: деревья/камни/заборы (двигать, масштабировать, удалять) — до построения сетки навигации
  const ED = MAP_EDITS || {}, num = v => typeof v === 'number' && isFinite(v);
  if (ED.o) {
    obstacles.forEach((o, i) => { const e = ED.o[i]; if (!e || e.del) return; if (num(e.x)) o.x = e.x; if (num(e.z)) o.z = e.z; if (num(e.rot)) o.rot = e.rot; if (num(e.s) && e.s > 0.2 && e.s < 6) { const k = e.s / (o.s || 1); o.r *= k; o.s = e.s; } });
    for (let i = obstacles.length - 1; i >= 0; i--) if (ED.o[i] && ED.o[i].del) obstacles.splice(i, 1);
  }
  if (ED.c) camps.forEach((c, i) => { const e = ED.c[i]; if (!e) return; if (num(e.x)) c.x = e.x; if (num(e.z)) c.z = e.z; if (e.del) c.del = true; });
  if (ED.c) {
    for (let i = camps.length - 1; i >= 0; i--) if (camps[i].del) camps.splice(i, 1);
  }

  if (Array.isArray(ED.tr)) for (const t of ED.tr) if (Array.isArray(t) && t.length === 4 && t.every(num)) trails.push([{ x: t[0], z: t[1] }, { x: t[2], z: t[3] }]);   // свои тропинки из 3D-редактора

  // ----- Навигация: сетка + A* (препятствия растеризуются в клетки, прямая видимость — выборкой по сетке) -----
  const N = Math.ceil((half * 2) / CELL), blocked = new Uint8Array(N * N);
  const toCell = v => clamp(Math.floor((v + half) / CELL), 0, N - 1), center = c => -half + (c + 0.5) * CELL;
  function fillBlocked() {   // повторный вызов (nav.refresh) нужен, когда дерево срублено (o.cut) — клетки освобождаются
    blocked.fill(0);
    for (const o of obstacles) {
      if (o.cut) continue;
      const R = o.r + HERO_R + 0.1, c0 = toCell(o.x - R), c1 = toCell(o.x + R), r0 = toCell(o.z - R), r1 = toCell(o.z + R);
      for (let cz = r0; cz <= r1; cz++) for (let cx = c0; cx <= c1; cx++) if (Math.hypot(center(cx) - o.x, center(cz) - o.z) < R) blocked[cz * N + cx] = 1;
    }
  }
  fillBlocked();
  const isBlocked = (x, z) => blocked[toCell(z) * N + toCell(x)] === 1;
  function segmentClear(ax, az, bx, bz) {
    const len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(len / 0.35));
    for (let i = 1; i <= n; i++) if (isBlocked(ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n)) return false;
    return true;
  }
  function nearestFree(cx, cz) {
    if (!blocked[cz * N + cx]) return [cx, cz];
    for (let r = 1; r < N; r++) {
      let best = null, bd = 1e9;
      for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const x = cx + dx, z = cz + dz;
        if (x < 0 || z < 0 || x >= N || z >= N || blocked[z * N + x]) continue;
        const d = dx * dx + dz * dz; if (d < bd) { bd = d; best = [x, z]; }
      }
      if (best) return best;
    }
    return [cx, cz];
  }
  function findPath(sx, sz, gx, gz) {
    gx = clamp(gx, -half, half); gz = clamp(gz, -half, half);
    if (segmentClear(sx, sz, gx, gz)) return [{ x: gx, z: gz }];
    const [s0, s1] = nearestFree(toCell(sx), toCell(sz)), [g0, g1] = nearestFree(toCell(gx), toCell(gz));
    const start = s1 * N + s0, goal = g1 * N + g0;
    const gScore = new Float32Array(N * N).fill(Infinity), from = new Int32Array(N * N).fill(-1), closed = new Uint8Array(N * N);
    const heap = [];
    const push = (f, id) => { heap.push([f, id]); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
    const hF = id => Math.hypot((id % N) - g0, Math.floor(id / N) - g1);
    gScore[start] = 0; push(hF(start), start);
    let found = false;
    while (heap.length) {
      const [, cur] = pop(); if (closed[cur]) continue; closed[cur] = 1;
      if (cur === goal) { found = true; break; }
      const cx = cur % N, cz = Math.floor(cur / N);
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue;
        const nx = cx + dx, nz = cz + dz; if (nx < 0 || nz < 0 || nx >= N || nz >= N) continue;
        const nid = nz * N + nx; if (blocked[nid] || closed[nid]) continue;
        if (dx && dz && (blocked[cz * N + nx] || blocked[nz * N + cx])) continue;
        const g = gScore[cur] + (dx && dz ? 1.4142 : 1);
        if (g < gScore[nid]) { gScore[nid] = g; from[nid] = cur; push(g + hF(nid), nid); }
      }
    }
    if (!found) return [{ x: gx, z: gz }];
    const pts = []; for (let id = goal; id !== -1; id = from[id]) pts.push({ x: center(id % N), z: center(Math.floor(id / N)) });
    pts.reverse();
    const out = []; let ax = sx, az = sz, i = 0;
    while (i < pts.length) { let j = pts.length - 1; while (j > i && !segmentClear(ax, az, pts[j].x, pts[j].z)) j--; out.push(pts[j]); ax = pts[j].x; az = pts[j].z; i = j + 1; }
    if (segmentClear(out[out.length - 1].x, out[out.length - 1].z, gx, gz)) out.push({ x: gx, z: gz });
    return out;
  }

  // Точки возрождения: у базы, веером
  const spawn = (team, i) => { const f = FOUNTAINS[team], a = (i / 5) * Math.PI * 2 + 0.6; return { x: f.x + Math.cos(a) * 3.2, z: f.z + Math.sin(a) * 3.2 }; };   // герои появляются кольцом вокруг фонтана

  // Строения (данные для части 6: башни Т1–Т3 по линиям, 2 Т4 и трон у каждой команды)
  const buildings = [];
  const FR = { top: [0.12, 0.3, 0.45], mid: [0.14, 0.3, 0.42], bot: [0.12, 0.3, 0.45] };  // доля длины линии от своей базы: Т3, Т2, Т1
  const lanePointAt = (name, f) => {
    const d = lanes[name].dense; const i = clamp(Math.round(f * (d.length - 1)), 0, d.length - 1); return d[i];
  };
  const T1_GAP = 26;   // расстояние между Т2 и Т1 вдоль линии, одинаковое на всех линиях
  const arcLen = name => { const q = LANES[name]; let l = 0; for (let i = 0; i < q.length - 1; i++) l += Math.hypot(q[i + 1].x - q[i].x, q[i + 1].z - q[i].z); return l; };
  const arcPoint = (name, sd) => { const q = LANES[name]; for (let i = 0; i < q.length - 1; i++) { const l = Math.hypot(q[i + 1].x - q[i].x, q[i + 1].z - q[i].z); if (sd <= l || i === q.length - 2) { const t = clamp(sd / l, 0, 1); return { x: q[i].x + (q[i + 1].x - q[i].x) * t, z: q[i].z + (q[i + 1].z - q[i].z) * t }; } sd -= l; } return q[q.length - 1]; };
  for (const team of ['light', 'dark']) {
    for (const lane of Object.keys(LANES)) {
      // Т3 — на хайграунде, у входа на базу (первая точка линии за 21 ед. от трона)
      const dn = lanes[lane].dense, own = team === 'light' ? dn : dn.slice().reverse();
      const p3 = own.find(p => Math.hypot(p.x - BASE[team].x, p.z - BASE[team].z) >= 21) || own[own.length - 1];
      buildings.push({ team, kind: 'tower', tier: 3, lane, x: p3.x, z: p3.z });
      // Бараки (пока декор с HP): два по бокам за Т3, ближе к трону, поперёк подхода
      { const rx = BASE[team].x - p3.x, rz = BASE[team].z - p3.z, rl = Math.hypot(rx, rz) || 1, ux = rx / rl, uz = rz / rl;
        for (const side of [-1, 1]) buildings.push({ team, kind: 'barracks', tier: 6, lane, sub: side < 0 ? 'melee' : 'ranged', x: p3.x + ux * 3.8 - uz * side * 2.7, z: p3.z + uz * 3.8 + ux * side * 2.7, rot: Math.atan2(ux, uz) }); }
      // Т2 — по центру своей половины линии (по длине), Т1 — на одинаковом расстоянии T1_GAP от Т2 к центру карты (на всех линиях)
      // Т2 ровно посередине между Т3 и Т1 (по длине линии), на всех линиях и у обеих команд
      const L = arcLen(lane), s1 = L / 4 + T1_GAP;
      let s3 = 0; while (s3 < L) { const q = arcPoint(lane, team === 'light' ? s3 : L - s3); if (Math.hypot(q.x - BASE[team].x, q.z - BASE[team].z) >= 21) break; s3 += 0.25; }
      const s2 = (s3 + s1) / 2;
      [s2, s1].forEach((sa, k) => { const p = arcPoint(lane, team === 'light' ? sa : L - sa); buildings.push({ team, kind: 'tower', tier: 2 - k, lane, x: p.x, z: p.z }); });
    }
    const b = BASE[team], sg = team === 'light' ? 1 : -1;
    // Т4 — рядом с троном, бок о бок поперёк оси «база → центр карты» (как в Доте)
    const dx = sg * 0.7071, dz = -sg * 0.7071, px = 0.7071, pz = 0.7071;
    for (const side of [-1, 1]) buildings.push({ team, kind: 'tower', tier: 4, lane: 'base', x: b.x + dx * 6.5 + px * side * 2.8, z: b.z + dz * 6.5 + pz * side * 2.8 });
    buildings.push({ team, kind: 'throne', tier: 5, lane: 'base', x: b.x, z: b.z });
  }

  if (ED.b) buildings.forEach((b, i) => { const e = ED.b[i]; if (!e) return; if (num(e.x)) b.x = e.x; if (num(e.z)) b.z = e.z; if (num(e.rot)) b.rot = e.rot; if (num(e.hs) && e.hs > 0.3 && e.hs < 4) b.hs = e.hs; });

  return { paint: Array.isArray(ED.g) ? ED.g : [], half, base: BASE, fountains: FOUNTAINS, lanes, camps, trails, roshan: ROSHAN, roshans: ROSHANS, pitR: PIT_R, river: { end: RIVER_END, halfW: riverHalfW }, obstacles, buildings, highground, sideOf, riverDist, spawn, nav: { findPath, segmentClear, refresh: fillBlocked }, HIGH_R, LANE_W };
}
