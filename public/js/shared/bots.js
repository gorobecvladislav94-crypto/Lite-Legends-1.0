// ИИ ботов. Бот — обычный герой матча: каждые «время реакции» он смотрит на мир и шлёт команды
// через match.command(id, cmd), как человек. Подключение: attachBots(match) — добавляет hook в match.hooks.
// Пока карта — одна арена без линий: бот ищет ближайшего врага и дерётся; когда карта с линиями появится (часть 4),
// здесь добавится движение по линии и крипы.
import { ABIL, abilOf, manaCostOf, castRangeOf, SKILL_MAX, KEYS, SHOP, getItem, usedIn } from './data.js';
import { missingFor, itemReady } from './rules.js';
import { U, FOUNTAIN_R, TOWER_RANGE } from './constants.js';

// reaction — пауза между решениями (с); spell — шанс применить способность; retreat — доля HP для отхода
export const DIFFICULTY = {
  passive: { reaction: 99, spell: 0, retreat: 0, active: false },
  easy:    { reaction: 1.1, spell: 0.35, retreat: 0.15, active: true },
  medium:  { reaction: 0.6, spell: 0.7, retreat: 0.25, active: true },
  hard:    { reaction: 0.4, spell: 0.85, retreat: 0.28, active: true },
  unfair:  { reaction: 0.2, spell: 1, retreat: 0.3, active: true }
};
const LEARN_ORDER = ['f', 'q', 'w', 'e', 'r']; // что качать в первую очередь (команда learn сама проверит правила)
// Позиция 1–5 → линия (по команде): свет — 1 низ, 2 центр, 3 верх, 4 верх, 5 низ; тьма — 1 верх, 2 центр, 3 низ, 4 низ, 5 верх
export const LANE_BY_POS = { light: { 1: 'bot', 2: 'mid', 3: 'top', 4: 'top', 5: 'bot' }, dark: { 1: 'top', 2: 'mid', 3: 'bot', 4: 'bot', 5: 'top' } };
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export function attachBots(match) {
  const brain = new Map();
  const LANE_ORDER = ['mid', 'top', 'bot', 'mid', 'bot'];
  const LANES = Object.keys(match.map.lanes);
  const cnt = { light: 0, dark: 0 };
  const mk = (u, lane) => ({ next: 0.5 + Math.random(), bought: false, lane, sig: '', heal: false, shopping: false, last: { x: u.pos.x, z: u.pos.z }, chk: 0, stuck: 0, escapes: 0, escapeUntil: 0 });
  for (const u of match.units) if (u.bot) brain.set(u.id, mk(u, LANE_BY_POS[u.team][u.role] || 'mid'));
  const nearestLane = u => { let best = 'mid', bd = 1e9; for (const k of LANES) for (const p of match.map.lanes[k].dense) { const d = dist(u.pos, p); if (d < bd) { bd = d; best = k; } } return best; };

  match.hooks.push((m, dt) => {
    const t = m.state.t;
    for (const u of m.units) {
      if (!u.bot && !u.auto) continue;   // ИИ управляет ботами и героями с включённым автопилотом (у автопилота — уровень «средний»)
      let b = brain.get(u.id); if (!b) { b = mk(u, nearestLane(u)); brain.set(u.id, b); }
      const cfg = u.bot ? (DIFFICULTY[u.diff] || DIFFICULTY.medium) : DIFFICULTY.medium;
      if (!cfg.active || !u.alive) continue;
      // Защита от застревания: хочет идти, но не сдвинулся ~1.5 с → выбираем свободное направление в обход; повторно застрял — меняем линию
      if (t >= b.chk) {
        b.chk = t + 0.5; const moved = dist(u.pos, b.last); b.last = { x: u.pos.x, z: u.pos.z };
        if (u.order && u.anim === 'Walk' && t >= u.stunEnd && moved < 0.15) b.stuck += 0.5; else b.stuck = 0;
        if (b.stuck >= 1.5) { b.stuck = 0; unstick(m, u, b, t); }
      }
      { const wl = wantLane(m, u); if (b.sig !== wl) { b.sig = wl; b.lane = wl; } }   // позиция/команда игрока задаёт линию
      if (t < b.next || t < b.escapeUntil) continue;
      b.next = t + cfg.reaction * (0.8 + Math.random() * 0.4);
      think(m, u, cfg, b);
    }
  });
}

// Обход препятствия: пробуем направления вокруг желаемого (±45°…180°), идём туда, где есть прямой путь; при частых застреваниях — другая линия
function unstick(m, u, b, t) {
  const tg = u.order && u.order.type === 'move' ? u.order.pt : u.order && u.order.target ? (m.byId.get(u.order.target) || {}).pos : null;
  const base = tg ? Math.atan2(tg.x - u.pos.x, tg.z - u.pos.z) : Math.random() * 6.28;
  const sgn = Math.random() < 0.5 ? 1 : -1, nav = m.map.nav;
  b.escapes++;
  if (b.escapes % 3 === 0) { const ls = Object.keys(m.map.lanes).filter(k => k !== b.lane); b.lane = ls[Math.floor(Math.random() * ls.length)]; }   // третий раз подряд — меняем маршрут
  for (const deg of [60, 100, 140, 180, 30, 120]) for (const sg of [sgn, -sgn]) {
    const a = base + sg * deg * Math.PI / 180, d = 4 + Math.random() * 2, x = u.pos.x + Math.sin(a) * d, z = u.pos.z + Math.cos(a) * d;
    if (Math.abs(x) < m.map.half - 2 && Math.abs(z) < m.map.half - 2 && nav.segmentClear(u.pos.x, u.pos.z, x, z)) { m.command(u.id, { type: 'move', x, z }, true); b.escapeUntil = t + 1.4; return; }
  }
  const a = Math.random() * 6.28; m.command(u.id, { type: 'move', x: u.pos.x + Math.sin(a) * 9, z: u.pos.z + Math.cos(a) * 9 }, true); b.escapeUntil = t + 1.6;
}

// ---- помощники ----
const shopIdx = id => SHOP.findIndex(i => i.id === id);
const hasItem = (u, id) => u.inv.some(i => i && i.id === id);
// Что бот хочет купить сейчас (индекс в SHOP) или -1: сначала телепорт, потом Boots V2 (если хватает на недостающее) или обычные ботинки
function nextBuy(u) {
  const free = u.inv.includes(null);
  if (!(u.tpN > 0) && shopIdx('tp') >= 0 && u.gold >= getItem('tp').price) return shopIdx('tp');
  if (!hasItem(u, 'boots_v2')) {
    const mf = missingFor(u.inv, 'boots_v2');
    if (shopIdx('boots_v2') >= 0 && mf.missing.length && u.gold >= mf.cost) return shopIdx('boots_v2');
    if (!hasItem(u, 'boots') && u.gold >= SHOP[0].price && free) return 0;   // SHOP[0] — всегда boots
  }
  // Дальше — ВСЕ остальные предметы магазина (в том числе созданные в админ-панели): по одному, расходники до 2 штук.
  // Компоненты рецептов (usedIn) пропускаем: их докупает покупка составного предмета; boots_v2 обработан выше.
  const cnt = id => u.inv.filter(i => i && i.id === id).length;
  for (let k = 0; k < SHOP.length; k++) {
    const it = SHOP[k];
    if (it.tp || it.id === 'boots_v2' || it.cat === 'recipes' || usedIn(it.id).length) continue;
    const consumable = it.cat === 'consumables' || (it.active && it.active.oneUse);
    if (cnt(it.id) >= (consumable ? 2 : 1)) continue;
    if (it.uniq && u.inv.some(i => i && i.id !== it.id && getItem(i.id) && getItem(i.id).uniq === it.uniq)) continue;
    const mf = missingFor(u.inv, it.id);
    if (mf.missing.length && free && u.gold >= mf.cost) return k;
  }
  return -1;
}
const BONUS_HP = ['hpRegen', 'hpRegenPct', 'maxHp'], BONUS_MP = ['manaRegen', 'manaRegenPct', 'maxMana'];
// Применение активок по назначению: лечащие — при низком HP, на ману — при низкой мане, остальные (скорость, урон, броня...) — в бою
function useItems(m, u, foeNear, cmd) {
  const t = m.state.t, hpR = u.hp / (u.st.maxHp || 1), mpR = u.mana / (u.st.maxMana || 1);
  for (let sl = 0; sl < 6; sl++) {
    const d = itemReady(u, u.inv, sl, t); if (!d || d.active.chop) continue;
    const b = d.active.bonus || {}, has = keys => keys.some(k => b[k]);
    const heal = has(BONUS_HP) && !has(['ms', 'damage', 'armor', 'as']), mana = has(BONUS_MP) && !has(['ms', 'damage', 'armor', 'as']);
    const buffed = u.itemBuff && u.itemBuff[d.id] && u.itemBuff[d.id].end > t;
    if (buffed) continue;
    if (heal ? hpR < 0.55 : mana ? mpR < 0.35 : foeNear(14)) { cmd({ type: 'useItem', slot: sl }); return true; }
  }
  return false;
}
const tpReady = (m, u) => { const sl = u.tpN > 0 ? 0 : -1; return sl >= 0 && ((u.itemCd && u.itemCd.tp) || 0) <= m.state.t && u.mana >= 100 && !u.tpCh && m.state.t >= u.stunEnd ? sl : -1; };
// самая выдвинутая вперёд живая башня своей команды на линии
function frontTower(m, u, lane) {
  const f = m.map.fountains[u.team]; let best = null, bs = -1;
  for (const o of m.blds) if (o.alive && o.team === u.team && o.kind === 'tower' && o.lane === lane) { const d = dist(o.pos, f); if (d > bs) { bs = d; best = o; } }
  return best;
}
export const wantLane = (m, u) => { const o = m.orders && m.orders[u.team]; return (o && (o.kind === 'push' || o.kind === 'defend') && o.lane) || LANE_BY_POS[u.team][u.role] || 'mid'; };

function think(m, u, cfg, b) {
  const cmd = c => m.command(u.id, c, true), t = m.state.t, fount = m.map.fountains[u.team];
  const dF = dist(u.pos, fount), atHome = dF < FOUNTAIN_R - 0.5;
  // прокачка
  for (const k of LEARN_ORDER) if (u.skill[k] < SKILL_MAX[k]) cmd({ type: 'learn', key: k });
  cmd({ type: 'learnAttr' });
  if (u.tpCh) return;   // идёт телепортация — ничего не делаем (любой приказ её прервёт)
  const foeNear = r => m.units.some(o => o.alive && o.team !== u.team && dist(o.pos, u.pos) < r);
  useItems(m, u, foeNear, cmd);   // активки всех предметов — по назначению
  const goHome = () => {   // на фонтан: телепортом, если он готов и далеко, иначе пешком
    const sl = tpReady(m, u);
    if (sl >= 0 && dF > 30) { cmd({ type: 'tp', slot: sl, x: fount.x, z: fount.z }); return; }
    if (!u.order || u.order.type !== 'move' || dist(u.order.pt, fount) > 1) cmd({ type: 'move', x: fount.x, z: fount.z });
  };

  // ЛЕЧЕНИЕ: мало HP → 100% идём на фонтан и стоим там, пока не вылечимся (без метаний у линии)
  const hpR = u.hp / u.st.maxHp;
  if (!b.heal && hpR < Math.max(cfg.retreat, 0.3)) b.heal = true;
  if (b.heal && hpR >= 0.92) b.heal = false;
  if (b.heal) {
    if (!atHome) { goHome(); return; }
    if (u.order) cmd({ type: 'stop' });
  }
  // ЗАКУП: покупки только у фонтана. Если есть что купить и деньги — идём домой (телепортом/пешком), покупаем, возвращаемся
  if (!b.heal && !b.shopping && nextBuy(u) >= 0 && !foeNear(14)) b.shopping = true;
  if (b.shopping || (b.heal && atHome)) {
    if (atHome) { for (let i = 0; i < 4; i++) { const k = nextBuy(u); if (k < 0) break; cmd({ type: 'buy', index: k }); } b.shopping = false; }
    else { goHome(); return; }
  }
  if (b.heal) return;
  // вернуться на линию телепортом (после покупок/лечения/смерти), если до передовой башни далеко
  if (atHome || dF < 14) {
    const ft = frontTower(m, u, b.lane), sl = tpReady(m, u);
    if (ft && sl >= 0 && hpR > 0.85 && dist(u.pos, ft.pos) > 45) { cmd({ type: 'tp', slot: sl, x: ft.pos.x, z: ft.pos.z }); return; }
  }

  const AGGRO = 16;   // врагов дальше этого расстояния бот не замечает и идёт по своей линии к базе врага
  const allyCreep = m.creeps.some(c => c.alive && c.team === u.team && dist(c.pos, u.pos) < 10);
  const tw = m.blds.find(o => o.alive && o.team !== u.team && o.kind === 'tower' && dist(o.pos, u.pos) < TOWER_RANGE + 2);
  if (tw && !allyCreep) { const dn = m.map.lanes[b.lane].dense, dir = u.team === 'light' ? 1 : -1; let bi = 0, bd2 = 1e9; for (let i = 0; i < dn.length; i++) { const d = dist(u.pos, dn[i]); if (d < bd2) { bd2 = d; bi = i; } } const t2 = dn[Math.max(0, Math.min(dn.length - 1, bi - dir * 6))]; cmd({ type: 'move', x: t2.x, z: t2.z }); return; }   // без крипов под вражескую башню не лезем
  const foes = m.units.concat(m.creeps, m.blds.filter(o => o.alive && o.team !== u.team && o.vuln)).filter(o => o.team !== u.team && o.alive && dist(u.pos, o.pos) < AGGRO);
  if (!foes.length) { idle(m, u, b, cmd); return; }
  foes.sort((a, b2) => dist(u.pos, a.pos) - dist(u.pos, b2.pos));
  const foe = foes[0];
  if (u.stunEnd > t || u.castT > 0) return;

  if (u.ak && u.skill.q && !u.ak.cleave) cmd({ type: 'cast', key: 'q' });   // Akane: Cleave включаем сразу
  // Способности
  const heroFoes = foes.filter(o => !o.creep);
  if (heroFoes.length && Math.random() < cfg.spell) {
    const AB = abilOf(u), ready = k => u.skill[k] > 0 && u.cd[k] <= 0 && u.mana >= manaCostOf(AB[k], u.skill[k] - 1, u.st.maxMana);
    if (u.hero === 'sans') {   // Sans: поля и луч по ближайшему вражескому герою (телепорт бот не использует)
      const hf = heroFoes[0], dd = dist(u.pos, hf.pos);
      if (ready('e') && dd <= castRangeOf(AB.e) * U) { cmd({ type: 'cast', key: 'e', aim: { x: hf.pos.x, z: hf.pos.z } }); return; }
      if (ready('q') && dd <= castRangeOf(AB.q) * U) { cmd({ type: 'cast', key: 'q', aim: { x: hf.pos.x, z: hf.pos.z } }); return; }
      if (ready('w') && dd <= castRangeOf(AB.w) * U) { cmd({ type: 'cast', key: 'w', aim: { x: hf.pos.x, z: hf.pos.z } }); return; }
    } else if (u.kz) {   // Kasha: ульт на героя вблизи, гранаты по ближайшему герою
      const hf = heroFoes[0], dd = dist(u.pos, hf.pos);
      if (ready('f') && dd <= castRangeOf(AB.f) * U) { cmd({ type: 'castOrder', key: 'f', target: hf.id }); return; }
      if (ready('q') && dd <= castRangeOf(AB.q) * U) { cmd({ type: 'cast', key: 'q', aim: { x: hf.pos.x, z: hf.pos.z } }); return; }
      if (ready('w') && dd <= castRangeOf(AB.w) * U) { cmd({ type: 'cast', key: 'w', aim: { x: hf.pos.x, z: hf.pos.z } }); return; }
    } else if (u.ak) {   // Akane: Cleave включён всегда, Hunt/Frenzy по герою рядом, Crimson Resolve в бою с героем
      const hf = heroFoes[0], dd = dist(u.pos, hf.pos);
      if (u.skill.q && !u.ak.cleave) { cmd({ type: 'cast', key: 'q' }); }
      if (ready('f') && dd < 9) { cmd({ type: 'cast', key: 'f' }); return; }
      if (ready('w') && dd < 12) { cmd({ type: 'cast', key: 'w' }); return; }
      if (ready('e') && dd < 6) { cmd({ type: 'cast', key: 'e' }); return; }
    } else {
    if (ready('f') && heroFoes.some(o => dist(u.pos, o.pos) <= ABIL.f.radius * U)) { cmd({ type: 'cast', key: 'f' }); return; }
    if (ready('w') && dist(u.pos, heroFoes[0].pos) <= castRangeOf(ABIL.w) * U + 1) { cmd({ type: 'castOrder', key: 'w', target: heroFoes[0].id }); return; }
    if (ready('q') && dist(u.pos, heroFoes[0].pos) <= castRangeOf(ABIL.q) * U) { cmd({ type: 'cast', key: 'q', aim: { x: heroFoes[0].pos.x, z: heroFoes[0].pos.z } }); return; }
    if (ready('r') && dist(u.pos, heroFoes[0].pos) < 6 && u.stanceEnd <= t) { cmd({ type: 'cast', key: 'r' }); return; }
    }
  }
  // Иначе — атаковать ближайшего врага (приказ сам догонит цель)
  if (!u.order || u.order.type !== 'attack' || u.order.target !== foe.id) cmd({ type: 'attack', target: foe.id });
}

// Нет врагов рядом: выполняем команду игрока (group/defend/push) или идём по своей линии
function idle(m, u, b, cmd) {
  const o = u.bot ? m.orders[u.team] : null;
  if (o && o.kind === 'group') {   // «собираемся»: все идут за игроком, отдавшим команду
    const L = m.byId.get(o.leader);
    if (L && L.alive) {
      if (dist(u.pos, L.pos) > 6) { const a = (u.role || 1) * 1.26, x = L.pos.x + Math.sin(a) * 3, z = L.pos.z + Math.cos(a) * 3; if (!u.order || u.order.type !== 'move' || dist(u.order.pt, { x, z }) > 2) cmd({ type: 'move', x, z }); }
      else if (u.order) cmd({ type: 'stop' });
      return;
    }
  }
  if (o && o.kind === 'defend') {   // защита линии: стоим у самой выдвинутой башни этой линии (или у трона)
    const ft = frontTower(m, u, o.lane), base = ft ? ft.pos : m.map.fountains[u.team], len = Math.hypot(base.x, base.z) || 1;
    const x = base.x - (base.x / len) * 3, z = base.z - (base.z / len) * 3;   // чуть в сторону центра карты
    if (dist(u.pos, { x, z }) > 3) { if (!u.order || u.order.type !== 'move' || dist(u.order.pt, { x, z }) > 2) cmd({ type: 'move', x, z }); }
    else if (u.order) cmd({ type: 'stop' });
    return;
  }
  walkLane(m, u, b, cmd, !!(o && o.kind === 'push'));
}

// Движение по линии к базе врага: берём ближайшую точку линии и идём на несколько точек вперёд
function walkLane(m, u, b, cmd, push) {
  const dn = m.map.lanes[b.lane].dense, dir = u.team === 'light' ? 1 : -1;
  let bi = 0, bd = 1e9;
  for (let i = 0; i < dn.length; i++) { const d = dist(u.pos, dn[i]); if (d < bd) { bd = d; bi = i; } }
  // держимся рядом с волной своих крипов на этой линии (чуть позади самого переднего), без крипов — ждём на своей половине линии (при «давим» — идём к центру)
  const idxOf = p => { let k = 0, kd = 1e9; for (let i = 0; i < dn.length; i++) { const d = dist(p, dn[i]); if (d < kd) { kd = d; k = i; } } return k; };
  let ti;
  if (bd > 8) ti = bi;
  else {
    let front = null;
    for (const c of m.creeps) if (c.alive && c.team === u.team && c.lane === b.lane) { const k = idxOf(c.pos); if (front === null || k * dir > front * dir) front = k; }
    const wait = push ? 0.5 : (dir > 0 ? 0.3 : 0.7);
    ti = front === null ? Math.floor(dn.length * wait) : front - (push ? 0 : dir * 1);
  }
  const target = dn[Math.max(0, Math.min(dn.length - 1, ti))];
  if (!u.order || u.order.type !== 'move' || dist(u.order.pt, target) > 1) cmd({ type: 'move', x: target.x, z: target.z });
}
