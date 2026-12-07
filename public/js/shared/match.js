// Авторитетная симуляция МАТЧА: много героев (люди и боты) в одной арене, две команды (light / dark).
// Чистый модуль (без DOM и three.js): работает на сервере; тот же код можно крутить локально.
// Старый sim.js (один герой + мишень) остаётся для режима «Опробовать героя».
// Команды приходят как command(unitId, cmd): сервер подставляет unitId игрока, боты используют тот же вход.
import { U, MAX_LEVEL, HERO_R, FOUNTAIN_R, FOUNTAIN_REGEN, TOWER_RANGE, FOUNTAIN_DMG, FOUNTAIN_ATK_EVERY, TP_CHANNEL, INV_SIZE, INV_MAIN, TP_START_CD, CHOP_FIND_R, CHOP_TIME, ITEM_ALLY_R } from './constants.js';
import { HERO, ABIL, abilOf, manaCostOf, KEYS, castRangeOf, SHOP, START_GOLD, GOLD_PER_SEC, getHero, getItem, CREATURES, creatureKey, creepDef } from './data.js';
import { computeStats, absorbShield, canLearn, canAttr, emptySkills, emptyCooldowns, inCone, applyDefense, sellValue, tryBuy, akState, kzState, useItem, itemReady, tpClamp, dmgSrcKind, onHeroDamaged } from './rules.js';
import { createMap } from './map.js';

const dtOf = ab => (ab && ['magic', 'phys', 'pure'].includes(ab.dtype) ? ab.dtype : 'magic');   // тип урона способности (админ-панель)
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const isNum = v => typeof v === 'number' && Number.isFinite(v);
const CAST_TIME = 0.45, RESPAWN_BASE = 5, RESPAWN_PER_LEVEL = 2;
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// players: [{ id, team: 'light'|'dark', name, bot, diff }]
export const INTRO_TIME = 8;                 // заставка перед боем, с (игра на паузе)
export const PREP_TIME = 60;                  // «подготовка» после заставки: ночь, крипы стоят, строения неуязвимы
export const PRE_TIME = 30 + INTRO_TIME;     // закуп 30 с + заставка
export function createMatch({ players, debug = false, map = createMap(), pre = PRE_TIME } = {}) {
  const obstacles = map.obstacles, nav = map.nav, HALF = map.half;
  const s = { t: 0, pre, prep: pre > 0 ? PREP_TIME : 0, goldT: 0, winner: null, cut: [] };   // cut — индексы срубленных деревьев (obstacles)
  let ev = [];
  const emit = e => ev.push(e);
  const float = (x, z, color, text, v, t) => emit(t ? { e: 'float', x, z, color, text, v, dk: t.isHero ? 'hero' : t.creep ? 'creep' : 'bld', tt: t.team, tid: t.id } : { e: 'float', x, z, color, text, v });

  // Точки возрождения — у баз (карта map.js)
  const spawnFor = (team, i) => map.spawn(team, i);
  const idx = { light: 0, dark: 0 };

  const units = players.map(p => {
    const spawn = spawnFor(p.team, idx[p.team]++);
    const u = {
      id: p.id, isHero: true, role: Number.isInteger(p.role) && p.role >= 1 && p.role <= 5 ? p.role : idx[p.team], tpCh: null, hero: getHero(p.hero).id, xp: 0, team: p.team, name: p.name || '', bot: !!p.bot, diff: p.diff || null, spawn,
      level: 1, pos: { ...spawn }, facing: p.team === 'light' ? Math.PI * 0.75 : -Math.PI / 4,
      hp: 1, mana: 1, order: null, path: null, attackCd: 0, swing: null, castT: 0, cd: emptyCooldowns(),
      stanceEnd: 0, stanceDur: 0, anim: 'Idle', skill: emptySkills(), attr: 0, ak: getHero(p.hero).id === 'akane' ? akState() : null, kz: getHero(p.hero).id === 'kasha' ? kzState() : null,
      stunEnd: 0, stunDur: 0, debuffs: [], radius: HERO_R,
      alive: true, respawnAt: 0, kills: 0, deaths: 0, gold: START_GOLD, goldT: 0, inv: new Array(INV_SIZE).fill(null), tpN: 1, itemCd: { tp: TP_START_CD }, tpStart: true, st: null
    };
    u.st = computeStats(u, u.inv, 0);
    u.hp = u.st.maxHp; u.mana = u.st.maxMana;
    return u;
  });
  const byId = new Map(units.map(u => [u.id, u]));
  const orders = { light: null, dark: null };   // команды ботам от игроков команды: { kind:'push'|'group'|'defend', lane, leader } (читает bots.js)
  const ftCd = { light: 0, dark: 0 };           // перезарядка выстрела фонтана
  // ВРОЖДЁННАЯ СПОСОБНОСТЬ героя (HEROES[id].innate). allyArmor: +pct % брони каждого союзного существа (героя/крипа, не строения) в радиусе radius.
  // armorBase — броня без врождёнки (чтобы два героя с врождёнкой не усиливали друг друга по кругу).
  const applyInnate = u => {
    u.st.armorBase = u.st.armor; u.st.innateArmor = 0;
    const inn = getHero(u.hero).innate;
    if (!inn || inn.id !== 'allyArmor') return;
    const R = inn.radius * U; let sum = 0;
    for (const o of units) if (o !== u && o.alive && o.team === u.team && dist(o.pos, u.pos) <= R) sum += o.st.armorBase !== undefined ? o.st.armorBase : o.st.armor;
    for (const c of creeps) if (c.alive && c.team === u.team && dist(c.pos, u.pos) <= R) sum += c.st.armor;
    u.st.innateArmor = sum * inn.pct / 100; u.st.armor += u.st.innateArmor;
  };
  const recalc = u => { u.st = computeStats(u, u.inv, s.t); applyInnate(u); };
  // Для applyDefense цель должна иметь armor/mr — берём из статов
  const def = u => ({ armor: u.st.armor - (u.shred && s.t < u.shred.end ? u.shred.val : 0), mr: u.st.mr });   // shred — снижение брони ядом Kasha (Venom Grenade)
  const creeps = [], blds = [];            // крипы (в byId тоже лежат, но не в units)
  const enemies = u => units.filter(o => o.team !== u.team).concat(creeps.filter(o => o.team !== u.team && o.alive), blds.filter(o => o.team !== u.team && o.alive && vulnerable(o)));

  const faceTo = (u, x, z) => { const dx = x - u.pos.x, dz = z - u.pos.z; if (Math.hypot(dx, dz) > 0.001) u.facing = Math.atan2(dx, dz); };
  const addDebuff = (u, id, icon, sec) => {
    const ex = u.debuffs.find(x => x.id === id);
    if (ex) { ex.end = s.t + sec; ex.dur = sec; } else u.debuffs.push({ id, icon, end: s.t + sec, dur: sec });
  };
  const stun = (u, sec) => {
    if (u.kz && u.kz.ult) kzBreak(u, false);   // оглушение прерывает канал ультимейта Kasha (пока не выстрелил)
    u.stunEnd = Math.max(u.stunEnd, s.t + sec); u.stunDur = sec; addDebuff(u, 'stun', 'stun', sec);
    u.order = null; u.path = null; u.swing = null; u.castT = 0; u.anim = 'Idle'; cancelTp(u, false);
  };

  function levelUp(k) { const hpR = k.hp / k.st.maxHp; k.level++; recalc(k); k.hp = Math.max(1, hpR * k.st.maxHp); }
  function giveXp(k, x) { k.xp += x; while (k.level < MAX_LEVEL && k.xp >= 100 + 50 * k.level) { k.xp -= 100 + 50 * k.level; levelUp(k); } }
  // ----- AKANE: Blood Harvest (стак за любое убийство врага) и продление Red Frenzy за убийство вражеского героя. Вызывается из die() один раз на каждое убийство -----
  function akKill(u, killer) {
    const ak = killer && killer.ak; if (!ak || killer.team === u.team) return;   // союзников и «ничьих» не считаем
    ak.kills++; emit({ e: 'akfx', kind: 'harvest', id: killer.id, x: killer.pos.x, z: killer.pos.z, kills: ak.kills });
    if (u.isHero && killer.skill.f && s.t < ak.frenzyEnd) { ak.frenzyEnd = s.t + abilOf(killer).f.dur; emit({ e: 'akfx', kind: 'frenzykill', id: killer.id, x: killer.pos.x, z: killer.pos.z }); }   // стаки fs сохраняются
    recalc(killer);
  }
  function die(u, killer) {
    akKill(u, killer);
    if (u.kz && u.kz.ult) kzBreak(u, true);   // смерть Kasha: канал обрывается, враг отпущен
    if (u.building) {
      u.alive = false; u.hp = 0; emit({ e: 'death', id: u.id, by: killer ? killer.id : null, building: true });
      const bonus = u.kind === 'tower' ? 100 + 25 * u.tier : u.kind === 'barracks' ? 150 : 0;   // золото всей вражеской команде за снос
      if (bonus) for (const h of units) if (h.team !== u.team) h.gold += bonus;
      if (u.kind === 'throne' && !s.winner) { s.winner = u.team === 'light' ? 'dark' : 'light'; emit({ e: 'win', team: s.winner }); }
      return;
    }
    if (u.mini) {   // мини-зомби Kasha: ни золота, ни опыта; при смерти взрывается
      u.alive = false; u.hp = 0; u.anim = 'Death'; u.removeAt = s.t + 0.25;
      emit({ e: 'death', id: u.id, by: killer ? killer.id : null }); miniBoom(u);
      return;
    }
    if (u.creep) {   // крип: золото тому, кто добил (если это герой), без уровня
      u.alive = false; u.hp = 0; u.anim = 'Death'; u.removeAt = s.t + 2.5;
      for (const h of units) if (h.alive && h.team !== u.team && dist(h.pos, u.pos) < 15) giveXp(h, u.kind === 'ranged' ? 35 : 28);
      if (killer && killer.isHero) { killer.gold += u.kind === 'ranged' ? 50 : 38; float(u.pos.x, u.pos.z, '#ffd678', '+' + (u.kind === 'ranged' ? 50 : 38)); }
      emit({ e: 'death', id: u.id, by: killer ? killer.id : null });
      return;
    }
    cancelTp(u, false); u.tpN = (u.tpN || 0) + 1; u.alive = false; u.hp = 0; u.deaths++;   // после каждой смерти даётся один свиток телепорта
    u.order = null; u.path = null; u.swing = null; u.castT = 0; u.anim = 'Death'; cancelChop(u);
    if (u.ak) { u.ak.huntEnd = u.ak.resolveEnd = u.ak.frenzyEnd = 0; u.ak.fs = 0; }   // временные баффы Akane гаснут со смертью; стаки Blood Harvest (kills) остаются навсегда
    u.respawnAt = s.t + RESPAWN_BASE + u.level * RESPAWN_PER_LEVEL;
    if (killer && killer.isHero) {
      killer.kills++;
      killer.gold += 200 + u.level * 10 + 300;   // +300 убийце
      { const mates = units.filter(h => h.isHero && h.team === killer.team); if (mates.length) for (const h of mates) h.gold += 300 / mates.length; }   // +300 делится между всей командой убийцы
      giveXp(killer, 80 + u.level * 20);   // опыт за убийство героя
    }
    emit({ e: 'death', id: u.id, by: killer ? killer.id : null });
    { const inf = x => (x ? { n: x.name || '', h: x.isHero ? x.hero : null, t: x.team, k: x.building ? 'tower' : x.creep ? 'creep' : 'hero' } : null); emit({ e: 'herokill', v: inf(u), k: inf(killer) }); }
  }
  // Ближний ли бой у источника урона (для Bio-Armor): opts.melee перекрывает; башни, фонтан и маги-крипы — дальний бой; мини-зомби и крипы-мечники — ближний
  const isMelee = (src, opts) => (opts && opts.melee != null ? !!opts.melee : !src || src.building ? false : src.creep ? src.kind !== 'ranged' : src.isHero ? !getHero(src.hero).base.ranged : false);
  function damage(src, tgt, amount, type, opts) {
    if (!tgt.alive) return 0;
    let dmg = applyDefense(amount, type, def(tgt));
    if (tgt.isHero && tgt.kz && dmg > 0 && !(opts && opts.pierce)) {   // ВРОЖДЁНКА Kasha — Bio-Armor: −% физ. атак (ближний бой / дальний бой) и −% магии героев; чистый урон не снижается
      const bio = getHero(tgt.hero).innate; let red = 0;
      if (bio && bio.id === 'bioArmor') { if (type === 'phys') red = isMelee(src, opts) ? bio.melee : bio.ranged; else if (type === 'magic' && src && src.isHero) red = bio.magic; }
      if (red > 0) dmg *= 1 - red / 100;
    }
    if (tgt.isHero && dmg > 0 && tgt.st && (type === 'phys' || type === 'magic') && !(opts && opts.pierce) && !(src && src.pierce)) {   // УКЛОНЕНИЕ предметов: шанс % избежать каждого физ. удара / каждой магической способности (чистый урон и «гарантированное попадание» не уклоняются)
      const ev = type === 'phys' ? tgt.st.physEvasion : tgt.st.magEvasion;
      if (ev > 0 && Math.random() * 100 < ev) { float(tgt.pos.x, tgt.pos.z, type === 'magic' ? '#c9b3ff' : '#bfe6ff', 'Уклонение'); emit({ e: 'dodge', id: tgt.id }); return 0; }
    }
    const inn = tgt.isHero ? getHero(tgt.hero).innate : null;   // врождёнка «Уклонение» (Sans): любой источник урона > minHitPct% макс. HP; не работает при мане < minManaPct%; «гарантированное попадание» (opts.pierce / src.pierce) не пробивает
    if (inn && inn.id === 'dodge' && dmg > tgt.st.maxHp * inn.minHitPct / 100 && tgt.mana >= tgt.st.maxMana * inn.minManaPct / 100 && !(opts && opts.pierce) && !(src && src.pierce)) {
      if (Math.random() * 100 < inn.base + inn.perLevel * (tgt.level - 1)) {
        tgt.mana = Math.max(0, tgt.mana - tgt.st.maxMana * Math.max(0, inn.manaPct - inn.manaPerLevel * (tgt.level - 1)) / 100);
        float(tgt.pos.x, tgt.pos.z, '#bfe6ff', 'Уклонение'); emit({ e: 'dodge', id: tgt.id }); return 0;
      }
    }
    let hpDmg = dmg;
    if (tgt.isHero && dmg > 0 && tgt.itemBuff) {   // ЩИТЫ (active.shield): сначала поглощают урон своего типа, остаток идёт в ХП
      const ab = absorbShield(tgt, type, dmg, s.t); hpDmg = ab.rest;
      if (ab.took > 0) { float(tgt.pos.x, tgt.pos.z, type === 'magic' ? '#c58bff' : '#ffd24a', null, ab.took, tgt); emit({ e: 'shieldhit', id: tgt.id, type: type === 'magic' ? 'magic' : 'phys', broke: !!(ab.rest > 0) }); }
    }
    const dealt = Math.min(hpDmg, Math.max(0, tgt.hp));
    tgt.hp -= hpDmg;
    if (dealt > 0 && src && src.isHero && src.alive && src.st && !tgt.building) {   // ВАМПИРИЗМ: атаки (phys) лечат на lifesteal %, заклинания (magic) — на spellVamp % от нанесённого урона
      const pct = opts && opts.noVamp ? 0 : type === 'phys' ? src.st.lifesteal : type === 'magic' ? src.st.spellVamp : 0;
      if (pct > 0) src.hp = Math.min(src.st.maxHp, src.hp + dealt * pct / 100);
    }
    if (dmg > 0 && tgt.isHero && onHeroDamaged(tgt, tgt.inv, src && src.team !== tgt.team ? dmgSrcKind(src) : null, s.t)) recalc(tgt);   // баффы/пассивки предметов, слетающие от урона
    if (dmg > 0 && tgt.ak && tgt.skill.e && s.t < tgt.ak.resolveEnd && s.t >= (tgt.ak.fxT || 0)) { tgt.ak.fxT = s.t + 0.12; emit({ e: 'akfx', kind: 'resolvehit', id: tgt.id, x: tgt.pos.x, z: tgt.pos.z }); }   // Crimson Resolve: вспышки при уроне
    if (hpDmg > 0) float(tgt.pos.x, tgt.pos.z, type === 'magic' ? '#4da3ff' : '#ffffff', null, hpDmg, tgt);
    if (tgt.hp <= 0) die(tgt, src);
    return dmg;
  }

  // ----- Телепорт: зоны = живые свои башни (радиус TOWER_RANGE) и свой фонтан -----
  const tpZones = team => blds.filter(b => b.team === team && b.kind === 'tower' && b.alive).map(b => ({ x: b.pos.x, z: b.pos.z, r: TOWER_RANGE })).concat([{ x: map.fountains[team].x, z: map.fountains[team].z, r: FOUNTAIN_R }]);
  function cancelTp(u, refund) {
    if (!u.tpCh) return;
    u.tpN = (u.tpN || 0) + 1;   // сбитый/отменённый телепорт свиток не тратит (уходит на перезарядку)
    if (refund) { const d = getItem('tp'); u.itemCd = u.itemCd || {}; u.itemCd.tp = 0; u.mana = Math.min(u.st.maxMana, u.mana + (d ? d.tp.mana : 0)); }
    u.tpCh = null; emit({ e: 'tpcancel', id: u.id });
  }
  function startTp(u, x, z) {
    const d = getItem('tp'); if (!d || !(u.tpN > 0) || !u.alive || s.t < u.stunEnd || u.tpCh) return;
    u.itemCd = u.itemCd || {}; if ((u.itemCd.tp || 0) > s.t) return;
    if (u.mana < d.tp.mana) { float(u.pos.x, u.pos.z, '#7cb4ff', 'Не хватает маны'); return; }
    const pt = tpClamp(tpZones(u.team), x, z); if (!pt) return;
    u.tpN--; u.mana -= d.tp.mana; u.itemCd.tp = s.t + d.tp.cd; u.order = null; u.path = null; u.swing = null; u.anim = 'Idle';
    u.tpCh = { end: s.t + TP_CHANNEL, dur: TP_CHANNEL, x: pt.x, z: pt.z };
    emit({ e: 'tpstart', id: u.id, fx: u.pos.x, fz: u.pos.z, x: pt.x, z: pt.z, dur: TP_CHANNEL });
  }
  // Фонтан бьёт врагов в своей зоне: белый снаряд, FOUNTAIN_DMG чистого урона раз в FOUNTAIN_ATK_EVERY с
  function tickFountains(dt) {
    for (const team of ['light', 'dark']) {
      ftCd[team] = Math.max(0, ftCd[team] - dt); if (ftCd[team] > 0) continue;
      const f = map.fountains[team]; let tg = null, bd = FOUNTAIN_R;
      for (const o of units) if (o.alive && o.team !== team) { const d = dist(f, o.pos); if (d < bd) { bd = d; tg = o; } }
      if (!tg) for (const o of creeps) if (o.alive && o.team !== team) { const d = dist(f, o.pos); if (d < bd) { bd = d; tg = o; } }
      if (!tg) continue;
      ftCd[team] = FOUNTAIN_ATK_EVERY;
      emit({ e: 'fountainhit', team, fx: f.x, fz: f.z, tx: tg.pos.x, tz: tg.pos.z });
      damage({ id: null, pos: f, isHero: false }, tg, FOUNTAIN_DMG, 'pure');
    }
  }

  // ----- Приказы -----
  const canAct = u => u.alive && s.t >= u.stunEnd && u.castT <= 0 && !(u.kz && u.kz.ult);   // во время канала ульты Kasha приказы не выполняются
  function orderMove(u, x, z) {
    if (!canAct(u)) return;
    x = clamp(x, -HALF, HALF); z = clamp(z, -HALF, HALF);
    u.order = { type: 'move', pt: { x, z } };
    u.path = nav.findPath(u.pos.x, u.pos.z, x, z);
    emit({ e: 'marker', id: u.id, x, z });
  }
  function validTarget(u, id) { const t = byId.get(id); return t && t.alive && t.team !== u.team && (!t.building || vulnerable(t)) ? t : null; }
  function orderAttack(u, id) {
    const t = validTarget(u, id); if (!canAct(u) || !t) return;
    u.order = { type: 'attack', target: t.id };
    u.path = nav.findPath(u.pos.x, u.pos.z, t.pos.x, t.pos.z);
    emit({ e: 'attack-order', id: u.id });
  }
  function orderCast(u, key, id) {
    const t = validTarget(u, id); if (!t || t.building) return;   // способности не действуют на строения
    u.order = { type: 'cast', key, target: t.id };
    u.path = nav.findPath(u.pos.x, u.pos.z, t.pos.x, t.pos.z);
  }

  // ----- Способности (те же правила и цифры, что в sim.js) -----
  function cast(u, k, o = {}) {
    if (u.ak) { castAkane(u, k); return; }
    const ab = abilOf(u)[k];
    if (!ab || ab.passive || !canAct(u)) return;
    const lv = u.skill[k];
    if (!lv) { float(u.pos.x, u.pos.z, '#ffffff', 'Не изучено'); return; }
    if (u.cd[k] > 0) return;
    const i = lv - 1, cost = manaCostOf(ab, i, u.st.maxMana);
    if (u.mana < cost) { float(u.pos.x, u.pos.z, '#7cb4ff', 'Не хватает маны'); return; }
    if (u.hero === 'sans') { castSans(u, k, ab, i, cost, o); return; }
    if (u.kz) { castKasha(u, k, ab, i, cost, o); return; }
    if (k === 'w' && !o.fromOrder) {   // направленная: нужен враг-цель
      if (o.target) orderCast(u, 'w', o.target); else emit({ e: 'need-target', key: 'w', id: u.id });
      return;
    }
    const tgt = o.fromOrder ? validTarget(u, o.target) : null;
    if (k === 'w' && (!tgt || tgt.building)) return;
    u.mana -= cost; u.cd[k] = ab.cd[i];
    u.order = null; u.path = null; u.swing = null;
    if (tgt) faceTo(u, tgt.pos.x, tgt.pos.z); else if (o.aim) faceTo(u, o.aim.x, o.aim.z);
    const dir = { x: Math.sin(u.facing), z: Math.cos(u.facing) };
    u.castT = CAST_TIME; u.anim = 'Attack';
    let hit = false;
    if (k === 'q') {
      for (const e of enemies(u)) if (e.alive && !e.building && inCone(u.pos, dir, e, ab.range, ab.angle)) { damage(u, e, ab.dmg[i], dtOf(ab)); hit = true; }   // магический урон по области, строения не задевает
    } else if (k === 'w') {
      if (dist(u.pos, tgt.pos) - tgt.radius <= castRangeOf(ab) * U) { damage(u, tgt, ab.dmg[i], dtOf(ab)); if (tgt.alive) stun(tgt, ab.stun[i]); hit = true; }
    } else if (k === 'r') {
      u.stanceEnd = s.t + ab.dur; u.stanceDur = ab.dur; recalc(u);
    } else if (k === 'f') {
      for (const e of enemies(u)) if (e.alive && !e.building && dist(u.pos, e.pos) - e.radius <= ab.radius * U) { damage(u, e, ab.dmg[i], dtOf(ab)); if (e.alive) stun(e, ab.stun[i]); hit = true; }
    }
    emit({ e: 'cast', id: u.id, key: k, dx: dir.x, dz: dir.z, hit });
  }

  // ----- AKANE: Q — переключатель Cleave (без маны/КД), W — Hunt, E — Crimson Resolve, F — Red Frenzy. Мана списывается только при успешной активации -----
  function castAkane(u, k) {
    const ab = abilOf(u)[k]; if (!ab || ab.passive || !u.alive) return;
    const lv = u.skill[k]; if (!lv) { float(u.pos.x, u.pos.z, '#ffffff', 'Не изучено'); return; }
    if (k === 'q') { u.ak.cleave = !u.ak.cleave; float(u.pos.x, u.pos.z, '#ff4a4a', u.ak.cleave ? 'Cleave: вкл' : 'Cleave: выкл'); emit({ e: 'akfx', kind: 'toggle', id: u.id, on: u.ak.cleave }); return; }
    if (!canAct(u) || u.cd[k] > 0) return;
    const i = lv - 1, cost = manaCostOf(ab, i, u.st.maxMana);
    if (u.mana < cost) { float(u.pos.x, u.pos.z, '#7cb4ff', 'Не хватает маны'); return; }
    u.mana -= cost; u.cd[k] = ab.cd[i];
    if (k === 'w') u.ak.huntEnd = s.t + ab.dur; else if (k === 'e') u.ak.resolveEnd = s.t + ab.dur; else if (k === 'f') { u.ak.frenzyEnd = s.t + ab.dur; u.ak.fs = 0; }
    recalc(u); emit({ e: 'akfx', kind: { w: 'hunt', e: 'resolve', f: 'frenzy' }[k], id: u.id, x: u.pos.x, z: u.pos.z, dur: ab.dur });
  }
  // Обычная атака Akane: ОДИН бросок крита на атаку (его множитель общий для основной цели и Cleave), вампиризм — только с основной цели, стак Red Frenzy за удар по герою
  function akaneAttack(u, tg) {
    const st = u.st, ak = u.ak; let dmg = st.damage, crit = false;
    if (st.critChance > 0 && Math.random() * 100 < st.critChance) { crit = true; dmg *= st.critMult / 100; }
    const hp0 = u.hp; damage(u, tg, dmg, 'phys');
    if (u.hp > hp0 && u.hp > 0) emit({ e: 'akfx', kind: 'vamp', id: u.id, x: u.pos.x, z: u.pos.z, tx: tg.pos.x, tz: tg.pos.z });
    const lq = u.skill.q;
    let hits = 0;
    if (ak.cleave && lq) {
      const q = abilOf(u).q, i = lq - 1, dx = tg.pos.x - u.pos.x, dz = tg.pos.z - u.pos.z, dl = Math.hypot(dx, dz) || 1, dir = { x: dx / dl, z: dz / dl };
      for (const e of enemies(u)) {
        if (e === tg || !e.alive || e.building) continue;
        const px = e.pos.x - u.pos.x, pz = e.pos.z - u.pos.z;
        if (px * dir.x + pz * dir.z <= dl) continue;   // только ЗА основной целью
        if (!inCone(u.pos, dir, e, q.cleaveRange[i], 45)) continue;
        damage(u, e, dmg * q.pct[i] / 100, 'phys', { noVamp: true }); hits++;   // полный % каждой цели, без деления
      }
      emit({ e: 'akfx', kind: 'cleave', id: u.id, x: u.pos.x, z: u.pos.z, dx: dir.x, dz: dir.z, lv: lq, crit, hits });
    }
    if (crit) emit({ e: 'akfx', kind: 'crit', id: u.id, x: tg.pos.x, z: tg.pos.z, dx: tg.pos.x - u.pos.x, dz: tg.pos.z - u.pos.z });
    const f = u.skill.f && abilOf(u).f;
    if (f && tg.isHero && s.t < ak.frenzyEnd && ak.fs < f.maxStacks) { ak.fs++; recalc(u); emit({ e: 'akfx', kind: 'frenzyhit', id: u.id, x: u.pos.x, z: u.pos.z, fs: ak.fs }); }
  }

  // ----- SANS: области и лучи (zones[]), метка души (dot), замедление (slow), телепорт -----
  const zones = []; let zid = 1;
  function markSoul(owner, tgt) {   // пассивка R: задетый враг получает доп. урон = уровень × множитель, по rate в секунду, не убивает (min 1 HP)
    const lvR = owner.skill.r, pa = abilOf(owner).r; if (!lvR || !pa || !pa.mult || tgt.building) return;
    const pool = (tgt.level || 1) * pa.mult[lvR - 1];
    if (!tgt.dot || tgt.dot.pool <= 0.01) tgt.dot = { pool, rate: pa.rate, src: owner }; else tgt.dot.pool = Math.max(tgt.dot.pool, pool);
    if (tgt.isHero) addDebuff(tgt, 'sansdot', 'sans_soul', 1.2);
  }
  function castSans(u, k, ab, i, cost, o) {
    const aim = o.aim; if (!aim || !isNum(aim.x) || !isNum(aim.z)) return;
    const p = u.pos; let dx = aim.x - p.x, dz = aim.z - p.z, d = Math.hypot(dx, dz);
    u.mana -= cost; u.cd[k] = ab.cd[i]; u.order = null; u.path = null; u.swing = null; cancelChop(u);
    if (k === 'f') {   // телепорт в любую точку карты, мгновенно
      const to = { x: clamp(aim.x, -HALF + 1, HALF - 1), z: clamp(aim.z, -HALF + 1, HALF - 1) }, from = { ...u.pos };
      u.pos = to; cancelTp(u, false); emit({ e: 'sansfx', kind: 'teleport', id: u.id, fx: from.x, fz: from.z, x: to.x, z: to.z }); return;
    }
    const R = castRangeOf(ab) * U; if (d > R) { dx *= R / d; dz *= R / d; d = R; }
    if (d < 0.05) { dx = Math.sin(u.facing) * 0.05; dz = Math.cos(u.facing) * 0.05; d = 0.05; }
    const tx = p.x + dx, tz = p.z + dz; faceTo(u, tx, tz);
    u.castT = 0.35; u.anim = 'Attack';
    const dir = { x: Math.sin(u.facing), z: Math.cos(u.facing) };
    const z = { id: zid++, owner: u, team: u.team, key: k, kind: k === 'e' ? 'beam' : k === 'q' ? 'red' : 'blue', dt: dtOf(ab), lv: i, dmg: ab.dmg[i], slow: ab.slow ? ab.slow[i] : 0, age: 0, delay: k === 'e' ? 0.5 : ab.delay, dur: ab.dur, ticks: 0, x: tx, z: tz, half: ab.side ? ab.side * U / 2 : 0, prev: new Map(), mv: new Set() };
    if (k === 'e') {   // два луча: слева и справа от героя на beamOffset, оба смотрят в выбранную точку; направление фиксируется
      const rx = dir.z, rz = -dir.x, off = ab.beamOffset * U; z.len = ab.beamLen * U; z.width = ab.beamWidth * U; z.beams = [];
      for (const sg of [1, -1]) { const ox = p.x + rx * off * sg, oz = p.z + rz * off * sg; let bx = tx - ox, bz = tz - oz; const bl = Math.hypot(bx, bz) || 1; bx /= bl; bz /= bl; z.beams.push({ ox, oz, dx: bx, dz: bz }); }
    }
    zones.push(z);
    emit({ e: 'sansfx', kind: z.kind, zid: z.id, id: u.id, x: tx, z: tz, half: z.half, delay: z.delay, dur: z.dur, beams: z.beams || null, len: z.len || 0, width: z.width || 0 });
    emit({ e: 'cast', id: u.id, key: k, dx: dir.x, dz: dir.z, hit: false });
  }
  function tickZones(dt) {
    for (let n = zones.length - 1; n >= 0; n--) {
      const z = zones[n]; z.age += dt;
      if (z.age >= z.delay + z.dur + 0.05 || !z.owner) { zones.splice(n, 1); continue; }
      if (z.age < z.delay) continue;
      const foes = []; for (const e of units) if (e.alive && e.team !== z.team) foes.push(e); for (const e of creeps) if (e.alive && e.team !== z.team) foes.push(e);
      const inBeam = (e, b) => { const ex = e.pos.x - b.ox, ez = e.pos.z - b.oz, t = ex * b.dx + ez * b.dz, w = Math.abs(ex * b.dz - ez * b.dx); return t >= 0 && t <= z.len && w <= z.width / 2 + e.radius; };
      const hits = e => z.kind === 'beam' ? z.beams.filter(b => inBeam(e, b)).length : (Math.abs(e.pos.x - z.x) <= z.half + e.radius && Math.abs(e.pos.z - z.z) <= z.half + e.radius ? 1 : 0);   // луч: каждый из двух лучей бьёт отдельно
      const inside = e => hits(e) > 0;
      if (z.kind === 'blue') for (const e of foes) {   // синее поле: считаем, двигался ли враг внутри; движущиеся замедляются на 1 с
        const pv = z.prev.get(e.id); z.prev.set(e.id, { x: e.pos.x, z: e.pos.z });
        if (inside(e) && pv && Math.hypot(e.pos.x - pv.x, e.pos.z - pv.z) > 1e-3) { z.mv.add(e.id); e.slow = { pct: z.slow, left: 1 }; }
      }
      const need = Math.min(z.dur, Math.floor(z.age - z.delay));
      while (z.ticks < need) {
        z.ticks++;
        for (const e of foes) if (e.alive && (z.kind !== 'blue' || z.mv.has(e.id))) { for (let h = hits(e); h > 0 && e.alive; h--) { damage(z.owner, e, z.dmg, z.dt); if (e.alive) markSoul(z.owner, e); } }
        z.mv.clear();
      }
    }
    for (const e of units.concat(creeps)) {
      if (e.slow) { e.slow.left -= dt; if (e.slow.left <= 0) e.slow = null; }
      if (e.dot && e.alive) {   // метка души: не убивает, оставляет 1 HP; расходуется только реально нанесённый урон
        const take = Math.min(e.dot.rate * dt, e.dot.pool, Math.max(0, e.hp - 1)); e.hp -= take; e.dot.pool -= take;
        if (take > 0 && e.isHero && e.dot.src && e.dot.src.team !== e.team && onHeroDamaged(e, e.inv, 'hero', s.t)) recalc(e);   // метка души — урон вражеского героя: тоже сбивает зелья
        if (e.dot.pool <= 0.01) e.dot = null; else if (e.isHero) addDebuff(e, 'sansdot', 'sans_soul', 1.2);
      } else if (e.dot && !e.alive) e.dot = null;
    }
  }

  // ----- KASHA: Incendiary Launcher (Q), Venom Grenade (W), Zombie Swarm (E, пассивка), Devour & Detonate (F), выстрелы автоатаки, ожог/яд, мини-зомби -----
  // Выстрелы автоатаки в долях клипа: Attack — [0.40 / 1.1]; Attack2 — [0.30 / 1.2, 0.47 / 1.2] (animation.extras.fireTimes модели zombie_bomber.glb); два выстрела делят урон поровну
  const KZ_FIRE = [[0.4 / 1.1], [0.3 / 1.2, 0.47 / 1.2]];
  const kzTimers = []; let miniId = 5000;   // отложенные эффекты (прилёт гранаты); id мини-зомби — отдельный диапазон, чтобы не пересекаться с крипами и строениями
  const applySlow = (e, pct, sec) => { if (!e.slow || pct >= e.slow.pct) e.slow = { pct, left: sec }; };
  function kzShots(u, reach) {
    const sw = u.swing, tg = byId.get(sw.target);
    while (sw.n < sw.shots.length && sw.t >= sw.shots[sw.n]) {
      if (tg && tg.alive && dist(u.pos, tg.pos) - tg.radius <= reach + 0.6 + (tg.building ? 1.5 : 0)) {
        damage(u, tg, u.st.damage / sw.shots.length, 'phys');
        emit({ e: 'zbfx', kind: 'shot', id: u.id, tx: tg.pos.x, tz: tg.pos.z, n: sw.n, side: sw.side });
      }
      sw.n++;
    }
    sw.hit = sw.n >= sw.shots.length;
  }
  function kzDot(src, e, kind, pct, sec) {   // ожог / яд: pct % от макс. HP цели в секунду, тики раз в секунду; повторное попадание обновляет длительность
    e.kd = e.kd || [];
    const ex = e.kd.find(d => d.kind === kind && d.src === src);
    if (ex) { ex.end = s.t + sec; ex.pct = pct; } else e.kd.push({ kind, src, pct, end: s.t + sec, next: s.t + 1 });
    addDebuff(e, kind, kind === 'burn' ? 'kasha_incendiary' : 'kasha_venom', sec);
  }
  function castKasha(u, k, ab, i, cost, o) {
    if (k === 'f') {   // ультимейт: направленный на врага (не строение)
      if (!o.fromOrder) { if (o.target != null) orderCast(u, 'f', o.target); else emit({ e: 'need-target', key: 'f', id: u.id }); return; }
      const tgt = validTarget(u, o.target); if (!tgt || tgt.building) return;
      if (dist(u.pos, tgt.pos) - tgt.radius > castRangeOf(ab) * U + 0.8) return;
      u.mana -= cost; u.cd[k] = ab.cd[i]; u.order = null; u.path = null; u.swing = null; cancelChop(u); cancelTp(u, false);
      faceTo(u, tgt.pos.x, tgt.pos.z); u.anim = 'Attack';
      const sec = ab.channel + ab.flight + 0.3;
      stun(tgt, sec);   // схваченный враг оглушён на всё время канала (позицию держит tickKasha)
      u.kz.ult = { tid: tgt.id, t0: s.t, bites: 0, phase: 'bite', fireAt: s.t + ab.channel, hitAt: 0, endAt: 0, lv: i, px: tgt.pos.x, pz: tgt.pos.z };
      emit({ e: 'zbfx', kind: 'ult_start', id: u.id, tid: tgt.id, x: tgt.pos.x, z: tgt.pos.z, channel: ab.channel });
      return;
    }
    const aim = o.aim; if (!aim || !isNum(aim.x) || !isNum(aim.z)) return;   // Q и W — по точке (граната летит в точку под курсором, дальше castRange — обрезается)
    const p = u.pos; let dx = aim.x - p.x, dz = aim.z - p.z, d = Math.hypot(dx, dz); const R = castRangeOf(ab) * U;
    if (d > R) { dx *= R / d; dz *= R / d; d = R; }
    if (d < 0.05) { dx = Math.sin(u.facing) * 0.05; dz = Math.cos(u.facing) * 0.05; }
    const pt = { x: p.x + dx, z: p.z + dz };
    u.mana -= cost; u.cd[k] = ab.cd[i]; u.order = null; u.path = null; u.swing = null; cancelChop(u);
    faceTo(u, pt.x, pt.z); u.castT = CAST_TIME; u.anim = 'Attack';
    const dir = { x: Math.sin(u.facing), z: Math.cos(u.facing) };
    emit({ e: 'zbfx', kind: k, id: u.id, x: pt.x, z: pt.z, delay: ab.delay, radius: ab.radius * U });
    emit({ e: 'cast', id: u.id, key: k, dx: dir.x, dz: dir.z, hit: false });
    kzTimers.push({ at: s.t + ab.delay, fn: () => kzImpact(u, k, ab, i, pt) });
  }
  function kzImpact(u, k, ab, i, pt) {   // прилёт гранаты: область радиуса, строения не страдают
    emit({ e: 'zbfx', kind: k + '_hit', id: u.id, x: pt.x, z: pt.z, radius: ab.radius * U });
    for (const e of enemies(u)) {
      if (!e.alive || e.building || Math.hypot(e.pos.x - pt.x, e.pos.z - pt.z) - e.radius > ab.radius * U) continue;
      if (k === 'q') { damage(u, e, ab.dmg[i], dtOf(ab)); if (e.alive) kzDot(u, e, 'burn', ab.burnPct, ab.burnDur); }
      else { e.shred = { val: ab.armor, end: s.t + ab.dur }; applySlow(e, ab.slow, ab.dur); kzDot(u, e, 'venom', ab.dotPct, ab.dur); }
    }
  }
  function kzRelease(ult) {   // отпустить схваченного врага
    const t = byId.get(ult.tid); if (!t) return;
    t.stunEnd = Math.min(t.stunEnd, s.t); const d = t.debuffs.find(x => x.id === 'stun'); if (d) d.end = s.t;
  }
  function kzBreak(u, dead) {   // канал оборван оглушением/смертью Kasha (после выстрела гранатомёта оглушение уже ничего не меняет)
    const ult = u.kz && u.kz.ult; if (!ult || (!dead && ult.phase !== 'bite')) return;
    kzRelease(ult); u.kz.ult = null; if (u.alive) u.anim = 'Idle';
    emit({ e: 'zbfx', kind: 'ult_break', id: u.id });
  }
  function tickKasha(dt) {
    for (let n = kzTimers.length - 1; n >= 0; n--) if (s.t >= kzTimers[n].at) { const f = kzTimers.splice(n, 1)[0]; f.fn(); }
    for (const e of units.concat(creeps)) {   // ожог и яд
      if (!e.kd) continue;
      if (!e.alive) { e.kd = null; continue; }
      for (const d of e.kd) { while (e.alive && d.next <= d.end + 1e-6 && s.t >= d.next) { d.next += 1; damage(d.src, e, e.st.maxHp * d.pct / 100, 'magic'); } }
      if (e.kd) e.kd = e.kd.filter(d => d.next <= d.end + 1e-6);
      if (e.kd && !e.kd.length) e.kd = null;
    }
    for (const u of units) {
      const kz = u.kz; if (!kz || !u.alive) continue;
      const sw = abilOf(u).e;   // Zombie Swarm: пока здоровье < hpPct%, раз в every секунд — мини-зомби
      if (u.skill.e && sw && u.hp < u.st.maxHp * sw.hpPct / 100 && s.t >= kz.swarmAt) { spawnMini(u, sw.mini); kz.swarmAt = s.t + sw.every; }
      const ult = kz.ult; if (!ult) continue;
      const ab = abilOf(u).f, tgt = byId.get(ult.tid);
      if (ult.phase === 'bite') {
        if (!tgt || !tgt.alive) ult.fireAt = Math.min(ult.fireAt, s.t);   // жертва погибла от укусов — сразу к выстрелу
        else {
          tgt.pos.x = u.pos.x + Math.sin(u.facing) * 1.7; tgt.pos.z = u.pos.z + Math.cos(u.facing) * 1.7; tgt.order = null; tgt.path = null; ult.px = tgt.pos.x; ult.pz = tgt.pos.z;   // держим врага перед собой
          const gap = (ab.channel - 0.2) / ab.bites;
          while (ult.bites < ab.bites && s.t - ult.t0 >= (ult.bites + 1) * gap && tgt.alive) {
            ult.bites++; damage(u, tgt, ab.bite, ab.biteDtype || 'phys', { melee: true });
            emit({ e: 'zbfx', kind: 'bite', id: u.id, x: tgt.pos.x, z: tgt.pos.z, n: ult.bites });
          }
        }
        if (s.t >= ult.fireAt) {   // конец укусов (или отмена) — выстрел гранатомётом
          ult.phase = 'fire'; ult.hitAt = s.t + ab.flight; ult.endAt = s.t + 0.8;
          emit({ e: 'zbfx', kind: 'ult_fire', id: u.id, x: ult.px, z: ult.pz, delay: ab.flight, radius: ab.radius * U });
        }
      } else if (ult.phase === 'fire') {
        if (s.t >= ult.hitAt) {   // взрыв: урон по области радиуса вокруг жертвы, Kasha не страдает
          ult.phase = 'boom';
          emit({ e: 'zbfx', kind: 'ult_hit', id: u.id, x: ult.px, z: ult.pz, radius: ab.radius * U });
          for (const e of enemies(u)) if (e.alive && !e.building && Math.hypot(e.pos.x - ult.px, e.pos.z - ult.pz) - e.radius <= ab.radius * U) damage(u, e, ab.dmg[ult.lv], dtOf(ab));
          damage(u, u, ab.dmg[ult.lv], dtOf(ab), { noVamp: true });   // взрыв задевает и саму Kasha (магический урон, Bio-Armor снижает его на 20%)
          kzRelease(ult);
        }
      }
      if (ult.phase !== 'bite' && s.t >= ult.endAt && s.t >= ult.hitAt) { kz.ult = null; u.anim = 'Idle'; kzRelease(ult); emit({ e: 'zbfx', kind: 'ult_end', id: u.id }); }
    }
  }
  // ----- Мини-зомби: существа в creeps[] (mini:true), модель zombie_mini.glb. Бьют ближайшего врага рукой, по окончании жизни или смерти взрываются -----
  function spawnMini(owner, P) {
    const a = Math.random() * Math.PI * 2, x = owner.pos.x + Math.sin(a) * 1.6, z = owner.pos.z + Math.cos(a) * 1.6;
    const c = { id: miniId++, creep: true, mini: true, owner: owner.id, kind: 'mini', team: owner.team, lane: null, name: '', pos: { x, z }, facing: owner.facing, hp: P.hp, maxHp: P.hp, st: { armor: 0, mr: 0, maxHp: P.hp }, radius: 0.6, alive: true, anim: 'Idle', attackCd: 0, hitT: 0, stunEnd: 0, stunDur: 0, debuffs: [], dieAt: s.t + P.life, def: P, path: null, repathAt: 0 };
    creeps.push(c); byId.set(c.id, c);
    emit({ e: 'zbfx', kind: 'mini_spawn', id: owner.id, x, z });
  }
  function miniBoom(c) {
    if (c.boomed) return; c.boomed = true;
    const P = c.def, owner = byId.get(c.owner) || { id: null, isHero: false, team: c.team, pos: c.pos };
    emit({ e: 'zbfx', kind: 'mini_boom', id: c.id, x: c.pos.x, z: c.pos.z, radius: P.boomRadius * U });
    for (const e of enemies({ team: c.team })) if (e.alive && !e.building && Math.hypot(e.pos.x - c.pos.x, e.pos.z - c.pos.z) - e.radius <= P.boomRadius * U) damage(owner, e, P.boom, 'magic', { melee: false, noVamp: true });
  }
  function tickMini(c, dt) {
    const P = c.def; c.debuffs = c.debuffs.filter(x => x.end > s.t);
    if (s.t >= c.dieAt) { c.alive = false; c.hp = 0; c.anim = 'Death'; c.removeAt = s.t + 0.25; emit({ e: 'death', id: c.id, by: null }); miniBoom(c); return; }   // время жизни вышло — взрыв
    if (s.t < c.stunEnd) { c.anim = 'Idle'; return; }
    c.attackCd = Math.max(0, c.attackCd - dt); c.hitT = Math.max(0, c.hitT - dt);
    const owner = byId.get(c.owner); let tg = null, bd = 10;
    for (const o of units) if (o.alive && o.team !== c.team) { const d = dist(c.pos, o.pos); if (d < bd) { bd = d; tg = o; } }
    for (const o of creeps) if (o.alive && o.team !== c.team) { const d = dist(c.pos, o.pos); if (d < bd) { bd = d; tg = o; } }
    let tx, tz, stop;
    if (tg) { tx = tg.pos.x; tz = tg.pos.z; stop = P.range * U + tg.radius; }
    else if (owner && owner.alive && dist(c.pos, owner.pos) > 4) { tx = owner.pos.x; tz = owner.pos.z; stop = 3; }
    else { if (c.hitT <= 0) c.anim = 'Idle'; return; }
    const d = Math.hypot(tx - c.pos.x, tz - c.pos.z);
    if (d > 1e-4) c.facing = Math.atan2(tx - c.pos.x, tz - c.pos.z);
    if (d > stop) {
      if (!c.path || !c.path.length || c.repathAt <= s.t) { c.path = nav.findPath(c.pos.x, c.pos.z, tx, tz); c.repathAt = s.t + 0.5; }
      while (c.path && c.path.length > 1 && Math.hypot(c.path[0].x - c.pos.x, c.path[0].z - c.pos.z) < 0.15) c.path.shift();
      const wp = c.path && c.path.length ? c.path[0] : { x: tx, z: tz }, wx = wp.x - c.pos.x, wz = wp.z - c.pos.z, wd = Math.hypot(wx, wz);
      const step = Math.min(P.ms * (c.slow ? 1 - c.slow.pct / 100 : 1) * U * dt, Math.max(0, d - stop) + 0.05);
      if (wd > 1e-6) { c.pos.x += wx / wd * Math.min(step, wd); c.pos.z += wz / wd * Math.min(step, wd); c.facing = Math.atan2(wx, wz); }
      if (c.hitT <= 0) c.anim = 'Walk';
    } else if (tg) {
      if (c.attackCd <= 0) {
        c.attackCd = P.at; c.hitT = 0.45; c.anim = 'Attack';
        damage(owner || c, tg, P.hand, 'phys', { melee: true, noVamp: true });
        emit({ e: 'creepatk', id: c.id, tx: tg.pos.x, tz: tg.pos.z, ranged: false });
      } else if (c.hitT <= 0) c.anim = 'Idle';
    } else if (c.hitT <= 0) c.anim = 'Idle';
    for (const o of obstacles) { if (o.cut) continue; const dx = c.pos.x - o.x, dz = c.pos.z - o.z, dd = Math.hypot(dx, dz), min = o.r + c.radius; if (dd < min && dd > 1e-4) { c.pos.x = o.x + dx / dd * min; c.pos.z = o.z + dz / dd * min; } }
  }

  // ----- Экономика и прокачка -----
  function progress(u, fn) {
    const hpR = u.hp / u.st.maxHp, mpR = u.mana / u.st.maxMana;
    fn(); recalc(u);
    u.hp = Math.max(1, hpR * u.st.maxHp); u.mana = mpR * u.st.maxMana;
  }
  function buy(u, index) {
    if (!u.alive) return;
    if (dist(u.pos, map.fountains[u.team]) > FOUNTAIN_R) { if (!u.bot) float(u.pos.x, u.pos.z, '#ffffff', 'Покупка только у фонтана'); return; }   // предметы — только в зоне фонтана
    const it = SHOP[index];
    if (it && it.tp) { if (u.gold >= it.price) { u.gold -= it.price; u.tpN = (u.tpN || 0) + 1; } return; }   // телепорт — расходник вне слотов
    const r = it && tryBuy(u.inv, u.gold, it.id, s.t);
    if (!r) return;
    u.gold -= r.cost; u.inv = r.inv; recalc(u);
  }
  function sell(u, slot) {
    const it = u.inv[slot]; if (!it) return;
    const v = sellValue(it, s.t); u.gold += v; u.inv[slot] = null; recalc(u);
    float(u.pos.x, u.pos.z, '#ffd678', '+' + v + ' золота');
  }

  // ----- Активка-«топор» (active.chop): герой идёт к ближайшему дереву, рубит его CHOP_TIME с, и только потом срабатывает активка -----
  function cancelChop(u) { if (u.chop) { emit({ e: 'chopcancel', id: u.id, ti: u.chop.ti }); u.chop = null; } }
  function startChop(u, slot, d) {
    let best = -1, bd = CHOP_FIND_R;
    obstacles.forEach((o, i) => { if (o.kind !== 'tree' || o.cut) return; const k = Math.hypot(o.x - u.pos.x, o.z - u.pos.z); if (k < bd) { bd = k; best = i; } });
    if (best < 0) { float(u.pos.x, u.pos.z, '#ff8a8a', 'Нет деревьев рядом'); return; }
    const o = obstacles[best], k = Math.hypot(u.pos.x - o.x, u.pos.z - o.z) || 1, stand = o.r + HERO_R + 0.5;
    cancelChop(u); u.chop = { slot, id: d.id, ti: best, end: null, nextSwing: 0 };
    orderMove(u, o.x + (u.pos.x - o.x) / k * stand, o.z + (u.pos.z - o.z) / k * stand);
    emit({ e: 'chopsel', id: u.id, ti: best, x: o.x, z: o.z, r: o.r, s: o.s });
  }
  function tickChop(u, t) {
    const c = u.chop, o = obstacles[c.ti];
    if (t < u.stunEnd || !u.alive || !o || o.cut) { cancelChop(u); return; }
    if (c.end === null) {   // идёт к дереву
      if (u.order) return;
      if (Math.hypot(o.x - u.pos.x, o.z - u.pos.z) - o.r - HERO_R > 1.3) { cancelChop(u); return; }
      { const cd = getItem(c.id); c.end = t + (cd && cd.active && cd.active.chopTime >= 0 ? cd.active.chopTime : CHOP_TIME); }
    }
    faceTo(u, o.x, o.z); u.anim = 'Idle';
    if (t >= c.nextSwing && t < c.end) { c.nextSwing = t + 0.55; emit({ e: 'swing', id: u.id, len: 0.5 }); emit({ e: 'chophit', x: o.x, z: o.z }); }
    if (t < c.end) return;
    const it = u.inv[c.slot];
    if (!it || it.id !== c.id || !itemReady(u, u.inv, c.slot, t)) { cancelChop(u); return; }   // предмет убрали/перезарядка/нет маны — дерево не рубится
    o.cut = true; o.r = 0; s.cut.push(c.ti); nav.refresh();
    emit({ e: 'chopdone', id: u.id, ti: c.ti, x: o.x, z: o.z });
    u.chop = null;
    if (useItem(u, u.inv, c.slot, t, u)) { recalc(u); emit({ e: 'itemfx', id: u.id, item: c.id, x: u.pos.x, z: u.pos.z }); }
  }

  // ----- Команды (проверяются здесь; unitId — кто отдаёт команду, его выставляет сервер/ИИ) -----
  // fromAi = true — команду отдаёт ИИ (бот или автопилот); у героя на автопилоте ручные приказы игнорируются
  function command(unitId, c, fromAi) {
    const u = byId.get(unitId);
    if (!u || !c || typeof c !== 'object' || typeof c.type !== 'string') return;
    const key = KEYS.includes(c.key) ? c.key : null;
    if (s.pre > 0 && !['buy', 'sell', 'learn', 'learnAttr', 'autopilot', 'dc', 'botrole', 'swap'].includes(c.type)) return;   // предматчевая фаза: только закуп и прокачка
    if (u.auto && !fromAi && ['move', 'attack', 'cast', 'castOrder', 'stop'].includes(c.type)) return;
    if (u.kz && u.kz.ult && u.kz.ult.phase === 'bite' && ['move', 'attack', 'stop'].includes(c.type)) { u.kz.ult.fireAt = s.t; return; }   // игрок отменил канал: Kasha сразу стреляет гранатомётом (укусы, что успели, остаются)
    if (u.chop && ['move', 'attack', 'castOrder', 'stop', 'cast', 'tp'].includes(c.type)) cancelChop(u);   // любой другой приказ прерывает рубку
    if (u.tpCh && !fromAi && ['move', 'attack', 'cast', 'castOrder', 'stop', 'useItem'].includes(c.type)) cancelTp(u, true);   // приказ игрока прерывает телепорт (мана и перезарядка возвращаются)
    if (u.tpCh && fromAi && ['move', 'attack', 'castOrder'].includes(c.type)) return;                                         // ИИ во время канала не двигается (иначе сам себя прервёт)
    switch (c.type) {
      case 'tp': if (isNum(c.x) && isNum(c.z)) startTp(u, c.x, c.z); return;
      case 'swap': if (Number.isInteger(c.a) && Number.isInteger(c.b) && c.a >= 0 && c.b >= 0 && c.a < INV_SIZE && c.b < INV_SIZE && c.a !== c.b) { const t = u.inv[c.a]; u.inv[c.a] = u.inv[c.b]; u.inv[c.b] = t; recalc(u); } return;   // перетаскивание предмета между слотами и ранцем
      case 'botcmd': {   // команда ботам своей команды (только человек): push/defend lane, group, free
        if (u.bot) return; const k = c.cmd, lane = typeof c.lane === 'string' && map.lanes[c.lane] ? c.lane : null;
        if ((k === 'push' || k === 'defend') && !lane) return;
        if (!['push', 'defend', 'group', 'free'].includes(k)) return;
        orders[u.team] = k === 'free' ? null : { kind: k, lane, leader: u.id };
        emit({ e: 'botcmd', team: u.team, by: u.id, cmd: k, lane }); return;
      }
      case 'botrole': {  // позиция бота 1..5 (определяет линию)
        const b = byId.get(c.id); if (u.bot || !b || !b.bot || b.team !== u.team || !Number.isInteger(c.role) || c.role < 1 || c.role > 5) return;
        b.role = c.role; return;
      }
      case 'autopilot': if (!u.bot) u.auto = !!c.on; return;
      case 'dc': if (!u.bot) { u.dc = !!c.on; if (c.on) u.auto = true; else u.auto = false; } return;   // сервер: игрок отключился/вернулся (значок в верхней панели, герой на автопилоте)   // «Включить автопилот»: за героя играет бот среднего уровня (bots.js)
      case 'move': if (isNum(c.x) && isNum(c.z)) orderMove(u, c.x, c.z); return;
      case 'attack': orderAttack(u, c.target); return;
      case 'castOrder': if (u.kz ? key === 'f' : key === 'w') orderCast(u, key, c.target); return;   // направленные: у Knight W, у Kasha ульт F (остальные способности Kasha — по точке)
      case 'cast': if (key) cast(u, key, { aim: c.aim && isNum(c.aim.x) && isNum(c.aim.z) ? c.aim : null, target: c.target }); return;
      case 'stop': u.order = null; u.path = null; return;
      case 'learn': if (u.alive && key && canLearn(u, key)) progress(u, () => { u.skill[key]++; }); return;
      case 'learnAttr': if (u.alive && canAttr(u)) progress(u, () => { u.attr++; }); return;
      case 'buy': if (Number.isInteger(c.index)) buy(u, c.index); return;
      case 'useItem': {
        if (!(Number.isInteger(c.slot) && c.slot >= 0 && c.slot < INV_MAIN && u.alive && s.t >= u.stunEnd)) return;
        const d = itemReady(u, u.inv, c.slot, s.t); if (!d) return;
        if (d.active.chop) { startChop(u, c.slot, d); return; }   // топор: активка сработает после рубки дерева
        let recv = u;
        if (d.active.allyUse && Number.isInteger(c.target) && c.target !== u.id) {   // на союзного героя (иначе — на себя)
          const a = byId.get(c.target);
          if (a && a.isHero && a.alive && a.team === u.team) { if (dist(a.pos, u.pos) > ITEM_ALLY_R) { float(u.pos.x, u.pos.z, '#ff8a8a', 'Слишком далеко'); return; } recv = a; }
        }
        if (useItem(u, u.inv, c.slot, s.t, recv)) { recalc(u); if (recv !== u) recalc(recv); emit({ e: 'itemfx', id: recv.id, item: d.id, x: recv.pos.x, z: recv.pos.z }); }
        return;
      }
      case 'sell': if (Number.isInteger(c.slot) && c.slot >= 0 && c.slot < u.inv.length) sell(u, c.slot); return;
      case 'debug': if (debug && c.action === 'levelUp') progress(u, () => { u.level = clamp(u.level + 1, 1, MAX_LEVEL); }); return;
      default: return;
    }
  }

  // ----- Шаг одного героя -----
  function tickUnit(u, dt) {
    const t = s.t;
    u.debuffs = u.debuffs.filter(x => x.end > t);
    if (!u.alive) {
      if (t >= u.respawnAt) {
        u.alive = true; u.pos = { ...u.spawn }; if (u.kz) u.kz.ult = null; recalc(u); u.hp = u.st.maxHp; u.mana = u.st.maxMana; u.cd = emptyCooldowns(); u.anim = 'Idle';
        emit({ e: 'respawn', id: u.id });
      }
      return;
    }
    u.goldT += dt;
    const gstep = 1 / GOLD_PER_SEC;
    while (u.goldT >= gstep) { u.goldT -= gstep; u.gold++; }
    if (u.ak && u.ak.frenzyEnd && t >= u.ak.frenzyEnd) { u.ak.frenzyEnd = 0; u.ak.fs = 0; }   // Red Frenzy кончился: стаки скорости снимаются
    recalc(u);
    const st = u.st;
    u.hp = Math.min(st.maxHp, u.hp + st.hpRegen * dt);
    u.mana = Math.min(st.maxMana, u.mana + st.manaRegen * dt);
    if (dist(u.pos, map.fountains[u.team]) <= FOUNTAIN_R) { u.hp = Math.min(st.maxHp, u.hp + st.maxHp * FOUNTAIN_REGEN * dt); u.mana = Math.min(st.maxMana, u.mana + st.maxMana * FOUNTAIN_REGEN * dt); }   // фонтан: +5% HP и маны в секунду
    for (const k of KEYS) u.cd[k] = Math.max(0, (u.cd[k] || 0) - dt);
    u.attackCd = Math.max(0, u.attackCd - dt);
    if (u.tpCh && t >= u.tpCh.end) { const a = { ...u.pos }; u.pos = { x: u.tpCh.x, z: u.tpCh.z }; u.order = null; u.path = null; u.anim = 'Idle'; emit({ e: 'tpdone', id: u.id, fx: a.x, fz: a.z, x: u.pos.x, z: u.pos.z }); u.tpCh = null; }
    const reach = (getHero(u.hero).base.attackRange || HERO.attackRange) * U, ranged = !!getHero(u.hero).base.ranged;
    const chopping = u.chop && u.chop.end !== null;   // стоит у дерева и рубит — обычный приказ не выполняется
    if (u.chop) tickChop(u, t);

    if (chopping && u.chop) { /* рубка */ }
    else if (t < u.stunEnd) { u.anim = 'Idle'; }
    else if (u.kz && u.kz.ult) { /* канал ультимейта Kasha: стоим на месте (логика — tickKasha) */ }
    else if (u.castT > 0) { u.castT -= dt; if (u.castT <= 0) u.anim = 'Idle'; }
    else if (u.swing) {
      u.swing.t += dt;
      const tg = byId.get(u.swing.target);
      if (u.kz && u.swing.shots) kzShots(u, reach);   // Kasha: выстрелы пистолета в моменты fireTimes клипа
      else if (!u.swing.hit && u.swing.t >= u.swing.point) {
        u.swing.hit = true;
        if (tg && tg.alive && (u.swing.guar || dist(u.pos, tg.pos) - tg.radius <= reach + 0.6 + (tg.building ? 1.5 : 0)) && u.ak) { akaneAttack(u, tg); emit({ e: 'autohit', id: u.id, tx: tg.pos.x, tz: tg.pos.z, bone: false, side: 0 }); }
        else if (tg && tg.alive && dist(u.pos, tg.pos) - tg.radius <= reach + 0.6 + (tg.building ? 1.5 : 0)) { damage(u, tg, st.damage, 'phys'); if (tg.alive) markSoul(u, tg); emit({ e: 'autohit', id: u.id, tx: tg.pos.x, tz: tg.pos.z, bone: ranged, side: u.swing.side }); }
      }
      if (u.swing.t >= u.swing.end) { u.swing = null; if (!u.order) u.anim = 'Idle'; }
    } else if (u.order) {
      const atk = u.order.type !== 'move';
      const tg = atk ? validTarget(u, u.order.target) : null;
      if (atk && !tg) { u.order = null; u.path = null; u.anim = 'Idle'; }
      else {
        const tx = atk ? tg.pos.x : u.order.pt.x, tz = atk ? tg.pos.z : u.order.pt.z, tr = atk ? tg.radius + (tg.building ? 1.0 : 0) : 0;   // у строений допуск: герой не упирается в деревья/заборы/союзников рядом с Т3
        const stopDist = u.order.type === 'cast' ? castRangeOf(abilOf(u)[u.order.key]) * U * 0.9 + tr : atk ? reach + tr : 0.05;
        let d = Math.hypot(tx - u.pos.x, tz - u.pos.z);
        if (atk && u.ak && tg.isHero && u.skill.q && u.skill.w && s.t < u.ak.huntEnd && u.attackCd <= 0 && d > stopDist && d - tr <= abilOf(u).q.cleaveRange[u.skill.q - 1] * U) {   // HUNT: только вражеский ГЕРОЙ, вне обычной дальности, но в дальности Cleave → мгновенно к цели
          const from = { ...u.pos }, k = (reach * 0.85 + tr) / d;
          cancelTp(u, false); u.pos.x = tx - (tx - u.pos.x) * k; u.pos.z = tz - (tz - u.pos.z) * k; u.path = null; faceTo(u, tx, tz);
          emit({ e: 'akfx', kind: 'blink', id: u.id, fx: from.x, fz: from.z, x: u.pos.x, z: u.pos.z }); u.huntSwing = true;   // после рывка первый удар гарантирован и наносится сразу (цель не успеет убежать)
          d = Math.hypot(tx - u.pos.x, tz - u.pos.z);
        }
        if (d > stopDist) {
          if (atk && (!u.path || !u.path.length || (u.repathAt || 0) <= t)) { u.path = nav.findPath(u.pos.x, u.pos.z, tx, tz); u.repathAt = t + 0.5; } // цель движется
          while (u.path && u.path.length > 1 && Math.hypot(u.path[0].x - u.pos.x, u.path[0].z - u.pos.z) < 0.08) u.path.shift();
          let wp = u.path && u.path.length ? u.path[0] : { x: tx, z: tz };
          if (atk && (!u.path || u.path.length <= 1) && Math.hypot(wp.x - u.pos.x, wp.z - u.pos.z) < 0.5) wp = { x: tx, z: tz };   // путь кончился, а до цели ещё далеко (цель внутри препятствия/строение) — идём прямо на цель
          // умный обход: не приближаемся к цели (что-то мешает, например другие существа) — берём точку сбоку от цели
          if (atk) {
            if (!u.apr || u.apr.id !== tg.id) u.apr = { id: tg.id, best: d, at: t + 0.6, side: 1 };
            if (d < u.apr.best - 0.15) { u.apr.best = d; u.apr.at = t + 0.6; }
            else if (t >= u.apr.at) {
              u.apr.at = t + 0.8; u.apr.side = -u.apr.side; const a0 = Math.atan2(u.pos.x - tx, u.pos.z - tz);
              for (const deg of [50, 90, 130]) { const a = a0 + u.apr.side * deg * Math.PI / 180, px = tx + Math.sin(a) * (stopDist * 0.8), pz = tz + Math.cos(a) * (stopDist * 0.8);
                if (nav.segmentClear(u.pos.x, u.pos.z, px, pz)) { u.path = [{ x: px, z: pz }, { x: tx, z: tz }]; u.apr.best = d + 0.3; break; } }
            }
          }
          const wx = wp.x - u.pos.x, wz = wp.z - u.pos.z, wd = Math.hypot(wx, wz);
          const lastLeg = !u.path || u.path.length <= 1 || (atk && wp.x === tx && wp.z === tz);
          if (!atk && lastLeg && wd < 0.08) { u.order = null; u.path = null; u.anim = 'Idle'; }
          faceTo(u, wp.x, wp.z);
          let step = Math.min(st.ms * (u.slow ? 1 - u.slow.pct / 100 : 1) * U * dt, wd);
          if (lastLeg) step = Math.min(step, d - stopDist);
          if (wd > 1e-6) {
            let dx = wx / wd, dz = wz / wd, sx = 0, sz = 0;
            // ОБХОД существ: заранее огибаем чужих/союзных существ на пути (кроме цели), а не продираемся сквозь них
            const avoid = o => {
              if (o === u || !o.alive || (tg && o === tg) || o.building) return;
              const rx = o.pos.x - u.pos.x, rz = o.pos.z - u.pos.z, ahead = rx * dx + rz * dz; if (ahead <= 0 || ahead > 2.6) return;
              const lat = rx * -dz + rz * dx, need = (o.radius || 0.5) + 0.5 + 0.25; if (Math.abs(lat) >= need) return;
              const sgn = lat > 0.02 ? -1 : lat < -0.02 ? 1 : ((u.apr && u.apr.side) || 1), w = (1 - ahead / 2.6) * (1 - Math.abs(lat) / need * 0.5);
              sx += -dz * sgn * w; sz += dx * sgn * w;
            };
            for (const o of creeps) avoid(o); for (const o of units) avoid(o);
            if (sx || sz) { dx += sx * 1.6; dz += sz * 1.6; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l; }
            u.pos.x += dx * step; u.pos.z += dz * step;
          }
          if (u.order) u.anim = 'Walk';
        } else if (u.order.type === 'move') { u.order = null; u.path = null; u.anim = 'Idle'; }
        else if (u.order.type === 'cast') { const key = u.order.key, target = u.order.target; u.order = null; u.path = null; cast(u, key, { fromOrder: true, target }); }
        else {
          faceTo(u, tx, tz);
          if (u.attackCd <= 0) {
            u.attackCd = st.attackTime;
            const len = Math.min(0.7, st.attackTime * 0.85);
            u.atkSide = ranged ? 1 - (u.atkSide || 0) : 0;   // дальний герой (Sans) чередует правую (0) и левую (1) руку
            u.swing = { t: 0, hit: false, point: u.huntSwing ? 0.04 : len * 0.45, end: len, target: tg.id, side: u.atkSide, guar: !!u.huntSwing }; u.huntSwing = false;
            if (u.kz) { const fr = KZ_FIRE[u.atkSide ? 1 : 0]; u.swing.shots = fr.map(f => f * len); u.swing.n = 0; u.swing.point = u.swing.shots[0]; }   // доли клипа Attack (1 выстрел) / Attack2 (2 выстрела)
            u.anim = 'Attack';
            emit({ e: 'swing', id: u.id, len, side: u.atkSide });
          } else u.anim = 'Idle';
        }
      }
    } else u.anim = 'Idle';

    for (const o of obstacles) {
      if (o.cut) continue;
      const dx = u.pos.x - o.x, dz = u.pos.z - o.z, d = Math.hypot(dx, dz), min = o.r + HERO_R;
      if (d < min && d > 1e-4) { u.pos.x = o.x + (dx / d) * min; u.pos.z = o.z + (dz / d) * min; }
    }
    for (const o of units) {   // коллизия героев: живые герои не проходят друг через друга (расталкиваются пополам)
      if (o === u || !o.alive) continue;
      const dx = u.pos.x - o.pos.x, dz = u.pos.z - o.pos.z, d = Math.hypot(dx, dz), min = HERO_R * 2;
      if (d >= min) continue;
      const nx = d > 1e-4 ? dx / d : 1, nz = d > 1e-4 ? dz / d : 0, push = (min - d) / 2;
      u.pos.x += nx * push; u.pos.z += nz * push; o.pos.x -= nx * push; o.pos.z -= nz * push;
    }
    u.pos.x = clamp(u.pos.x, -HALF, HALF); u.pos.z = clamp(u.pos.z, -HALF, HALF);
  }


  // ----- Строения: башни Т1–Т4 и трон. Неуязвимы, пока не разрушен предыдущий тир (Т2 — после Т1 на линии, Т3 — после Т2, Т4 — после любой Т3, трон — после обоих Т4) -----
  const BLD_R = { 1: 1.5, 2: 1.5, 3: 1.5, 4: 1.5, 5: 3.0, 6: 1.6 };   // радиусы строений; hp/броня/урон — из CREATURES (админ-панель, «Существа»)
  map.buildings.forEach((b, i) => {
    const P = Object.assign({ r: BLD_R[b.tier] }, CREATURES[creatureKey(b)]);
    const o = { id: 2000 + i, rot: b.rot || 0, building: true, team: b.team, kind: b.kind, tier: b.tier, lane: b.lane, name: '', pos: { x: b.x, z: b.z }, radius: P.r * (b.hs || 1), hp: P.hp, maxHp: P.hp, st: { armor: P.armor, mr: P.mr || 0, maxHp: P.hp }, tdmg: P.dmg || 0, tat: P.at || 1, alive: true, vuln: b.tier === 1, attackCd: 0, debuffs: [], stunEnd: 0 };
    blds.push(o); byId.set(o.id, o);
  });
  function vulnerable(b) {
    if (s.prep > 0) return false;   // подготовка: строения неуязвимы
    const mine = blds.filter(o => o.team === b.team);
    if (b.kind === 'barracks') return mine.some(o => o.lane === b.lane && o.tier === 3 && !o.alive);   // как в Доте: после Т3 линии
    if (b.tier === 1) return true;
    if (b.tier === 2 || b.tier === 3) return mine.some(o => o.lane === b.lane && o.tier === b.tier - 1) ? !mine.find(o => o.lane === b.lane && o.tier === b.tier - 1).alive : true;
    if (b.tier === 4) return mine.some(o => o.tier === 3 && !o.alive);
    return mine.filter(o => o.tier === 4).every(o => !o.alive);
  }
  function tickBuildings(dt) {
    for (const b of blds) b.vuln = vulnerable(b);
    for (const b of blds) {
      if (!b.alive || b.kind !== 'tower') continue;
      b.attackCd = Math.max(0, b.attackCd - dt); if (b.attackCd > 0) continue;
      let tg = null, bd = TOWER_RANGE;
      for (const o of creeps) if (o.alive && o.team !== b.team) { const d = dist(b.pos, o.pos); if (d < bd) { bd = d; tg = o; } }
      if (!tg) for (const o of units) if (o.alive && o.team !== b.team) { const d = dist(b.pos, o.pos); if (d < bd) { bd = d; tg = o; } }
      if (tg) { b.attackCd = b.tat; damage(b, tg, b.tdmg, 'phys'); emit({ e: 'towerhit', id: b.id, tx: tg.pos.x, tz: tg.pos.z }); }
    }
  }

  // ----- Крипы: волны по линиям (4 ближнего боя + 1 дальнобойный), идут к базе врага, бьют ближайшего врага -----
  const CREEP_R = 0.75;   // хитбокс крипа (был 0.35) — по нему легче попасть
  const WAVE_FIRST = 5, WAVE_EVERY = 30, CREEP_AGGRO = 7;
  let nextId = 1000, nextWave = WAVE_FIRST; const queue = [];
  function spawnCreep(team, lane, kind) {
    const c = creepDef(kind, team), dn = map.lanes[lane].dense, wp = team === 'light' ? 0 : dn.length - 1;
    const cr = { id: nextId++, creep: true, team, lane, kind, name: '', pos: { x: dn[wp].x, z: dn[wp].z }, facing: team === 'light' ? Math.PI * 0.75 : -Math.PI / 4,
      hp: c.hp, maxHp: c.hp, st: { armor: c.armor || 0, mr: c.mr || 0, maxHp: c.hp }, radius: CREEP_R, alive: true, anim: 'Idle', attackCd: 0, hitT: 0, wp, stunEnd: 0, stunDur: 0, debuffs: [] };
    creeps.push(cr); byId.set(cr.id, cr);
  }
  // Обход строений: если прямая к цели проходит через круг строения — целимся в касательную точку сбоку от него
  function avoidBlds(c, tx, tz, tg) {
    const dx = tx - c.pos.x, dz = tz - c.pos.z, len = Math.hypot(dx, dz); if (len < 0.3) return [tx, tz];
    const ux = dx / len, uz = dz / len; let best = null, bp = 1e9;
    for (const b of blds) {
      if (!b.alive || b === tg) continue;
      const R = b.radius + c.radius + 0.5, bx = b.pos.x - c.pos.x, bz = b.pos.z - c.pos.z, proj = bx * ux + bz * uz;
      if (proj < -R * 0.5 || proj > len + R) continue;
      const cross = ux * bz - uz * bx; if (Math.abs(cross) >= R) continue;
      if (proj < bp) { bp = proj; best = { b, R, cross }; }
    }
    if (!best) return [tx, tz];
    const sg = best.cross > 0 ? -1 : 1, R = best.R * 1.25;
    return [best.b.pos.x + -uz * sg * R + ux * R * 0.6, best.b.pos.z + ux * sg * R + uz * R * 0.6];
  }
  function tickCreep(c, dt) {
    if (!c.alive) { if (s.t >= c.removeAt) { c.gone = true; byId.delete(c.id); } return; }
    if (c.mini) { tickMini(c, dt); return; }
    const P = creepDef(c.kind, c.team);
    c.debuffs = c.debuffs.filter(x => x.end > s.t);
    if (s.t < c.stunEnd) { c.anim = 'Idle'; return; }
    c.attackCd = Math.max(0, c.attackCd - dt); c.hitT = Math.max(0, c.hitT - dt);
    // цель: ближайший вражеский крип, иначе герой
    let tg = null, bd = CREEP_AGGRO;
    for (const o of creeps) if (o.alive && o.team !== c.team) { const d = dist(c.pos, o.pos); if (d < bd) { bd = d; tg = o; } }
    if (!tg) for (const o of units) if (o.alive && o.team !== c.team) { const d = dist(c.pos, o.pos); if (d < bd) { bd = d; tg = o; } }
    if (!tg) for (const o of blds) if (o.alive && o.team !== c.team && vulnerable(o)) { const d = dist(c.pos, o.pos) - o.radius; if (d < bd) { bd = d; tg = o; } }
    let tx, tz, stop = 0.1;
    if (tg) { tx = tg.pos.x; tz = tg.pos.z; stop = P.range + tg.radius; }
    else {
      const dn = map.lanes[c.lane].dense, dir = c.team === 'light' ? 1 : -1;
      // следующая точка: достигли (<1.5) или уже «проскочили» (ближе к следующей, чем текущая точка) — идём дальше
      for (let k = 0; k < 6; k++) {
        const nx = clamp(c.wp + dir, 0, dn.length - 1), cur = dn[c.wp], nxt = dn[nx];
        if (nx === c.wp) break;
        if (Math.hypot(cur.x - c.pos.x, cur.z - c.pos.z) < 1.5 || blds.some(b => b.alive && Math.hypot(b.pos.x - cur.x, b.pos.z - cur.z) < b.radius + 0.9) || Math.hypot(nxt.x - c.pos.x, nxt.z - c.pos.z) < Math.hypot(nxt.x - cur.x, nxt.z - cur.z)) c.wp = nx; else break;
      }
      tx = dn[c.wp].x; tz = dn[c.wp].z;
    }
    if (!tg || tg.kind) [tx, tz] = avoidBlds(c, tx, tz, tg);   // обход строений (своих и чужих), чтобы не упираться в башню
    const dx = tx - c.pos.x, dz = tz - c.pos.z, d = Math.hypot(dx, dz);
    if (d > 1e-4) c.facing = Math.atan2(dx, dz);
    if (d > stop) {
      const step = Math.min(P.ms * (c.slow ? 1 - c.slow.pct / 100 : 1) * U * dt, d - stop > 0 ? d - stop + 0.05 : 0);
      c.pos.x += (dx / d) * step; c.pos.z += (dz / d) * step; if (c.hitT <= 0) c.anim = 'Walk';
    } else if (tg) {
      if (c.attackCd <= 0) { c.attackCd = P.at; c.hitT = 0.45; c.anim = 'Attack'; damage(c, tg, P.dmg, 'phys'); emit({ e: 'creepatk', id: c.id, tx: tg.pos.x, tz: tg.pos.z, ranged: c.kind === 'ranged' }); }
      else if (c.hitT <= 0) c.anim = 'Idle';
    } else if (c.hitT <= 0) c.anim = 'Idle';
  }
  function tickCreeps(dt) {
    if (s.t >= nextWave) {
      nextWave += WAVE_EVERY;
      for (const team of ['light', 'dark']) for (const lane of Object.keys(map.lanes)) for (let i = 0; i < 5; i++) queue.push({ at: s.t + i * 0.8, team, lane, kind: i === 4 ? 'ranged' : 'melee' });
    }
    for (let i = queue.length - 1; i >= 0; i--) if (s.t >= queue[i].at) { const q = queue.splice(i, 1)[0]; spawnCreep(q.team, q.lane, q.kind); }
    for (const c of creeps) tickCreep(c, dt);
    // хитбоксы: крипы не заходят друг в друга (и в героев — выталкиваем только крипа)
    for (let it = 0; it < 2; it++) {
      for (let i = 0; i < creeps.length; i++) {
        const a = creeps[i]; if (!a.alive) continue;
        for (let j = i + 1; j < creeps.length; j++) {
          const b = creeps[j]; if (!b.alive) continue;
          const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, min = a.radius + b.radius + 0.05;
          if (Math.abs(dx) > min || Math.abs(dz) > min) continue;
          const d = Math.hypot(dx, dz) || 0.001; if (d >= min) continue;
          const push = (min - d) / 2, nx = dx / d || 1, nz = dz / d;
          a.pos.x -= nx * push; a.pos.z -= nz * push; b.pos.x += nx * push; b.pos.z += nz * push;
        }
      }
      for (const a of creeps) if (a.alive) for (const h of units) if (h.alive) {
        const dx = a.pos.x - h.pos.x, dz = a.pos.z - h.pos.z, min = a.radius + 0.5, d = Math.hypot(dx, dz);
        if (d < min && d > 1e-4) { a.pos.x += (dx / d) * (min - d); a.pos.z += (dz / d) * (min - d); }
      }
    }
    for (let i = creeps.length - 1; i >= 0; i--) if (creeps[i].gone) creeps.splice(i, 1);
  }

  const hooks = []; // ИИ ботов (часть 3) подключается сюда: hook(match, dt) перед шагом героев
  function tick(dt) {
    dt = clamp(dt, 0, 0.1);
    if (s.winner) return;   // матч окончен
    if (s.pre > 0) { s.pre -= dt; for (const h of hooks) h(api, dt); return; }   // предматчевая фаза (30 с): время игры стоит, герои на базах, идёт закуп
    if (s.prep > 0) { s.prep = Math.max(0, s.prep - dt); if (s.prep <= 0) for (const u of units) if (u.tpStart) { u.tpStart = false; u.itemCd.tp = s.t + TP_START_CD; } }   // свиток ТП начинает перезаряжаться ТОЛЬКО после подготовки
    else s.t += dt;   // в подготовку игровое время стоит (таймер идёт назад)
    for (const h of hooks) h(api, dt);
    for (const u of units) tickUnit(u, dt);
    tickZones(dt); tickKasha(dt);
    if (s.prep <= 0) { tickCreeps(dt); tickBuildings(dt); } tickFountains(dt);
    // коллизии строений: герои и крипы не заходят внутрь (выталкиваем из круга)
    for (const b of blds) {
      if (!b.alive) continue;
      for (const o of units) if (o.alive) pushOut(o, b, 0.5);
      for (const o of creeps) if (o.alive) pushOut(o, b, o.radius);
    }
  }
  function pushOut(o, b, r) {
    const dx = o.pos.x - b.pos.x, dz = o.pos.z - b.pos.z, d = Math.hypot(dx, dz), min = b.radius + r;
    if (d >= min) return;
    if (d < 1e-4) { o.pos.x += min; return; }
    o.pos.x = b.pos.x + (dx / d) * min; o.pos.z = b.pos.z + (dz / d) * min;
  }

  const pub = u => ({
    id: u.id, team: u.team, hero: u.hero, name: u.name, bot: u.bot, level: u.level, pos: { ...u.pos }, facing: u.facing, anim: u.anim,
    hp: u.hp, maxHp: u.st.maxHp, mana: u.mana, maxMana: u.st.maxMana, alive: u.alive, respawnAt: u.respawnAt,
    auto: !!u.auto, dc: !!u.dc, stunEnd: u.stunEnd, stunDur: u.stunDur, stanceEnd: u.stanceEnd, stanceDur: u.stanceDur,
    itemBuff: Object.fromEntries(Object.entries(u.itemBuff || {}).filter(([, b]) => b.end > s.t)),
    pasOff: Object.fromEntries(Object.entries(u.pasOff || {}).filter(([, e]) => e > s.t)),
    kz: u.kz ? { ult: u.kz.ult ? { phase: u.kz.ult.phase, tid: u.kz.ult.tid } : null, swarmAt: u.kz.swarmAt } : undefined,
    ak: u.ak ? { kills: u.ak.kills, cleave: u.ak.cleave, huntEnd: u.ak.huntEnd, resolveEnd: u.ak.resolveEnd, frenzyEnd: u.ak.frenzyEnd, fs: u.ak.fs } : undefined,
    role: u.role, tp: u.tpCh ? { end: u.tpCh.end, dur: u.tpCh.dur } : null, kills: u.kills, deaths: u.deaths, debuffs: u.debuffs.map(d => ({ ...d })).concat(u.tpCh ? [{ id: 'tp', icon: 'tp', end: u.tpCh.end, dur: u.tpCh.dur }] : []),
    // характеристики и закуп видны всем (способности — нет, как в Доте)
    stats: { str: u.st.str, agi: u.st.agi, int: u.st.int, dmg: u.st.damage, armor: u.st.armor, mr: u.st.mr, as: u.st.as, ms: u.st.ms, hpReg: u.st.hpRegen, mpReg: u.st.manaRegen, innate: +(u.st.innateArmor || 0).toFixed(1) },
    inv: u.inv.map(i => (i ? i.id : null))
  });
  // Снимок для одного игрока: все герои (туман войны сервер добавит позже) + личные данные игрока
  function snapshot(forId) {
    const me = byId.get(forId);
    const out = {
      type: 'msnap', t: s.t, pre: Math.max(0, s.pre), prep: Math.max(0, s.prep), winner: s.winner, cut: s.cut, units: units.map(u => { const o = pub(u); if (me && u.team === me.team) { o.skill = { ...u.skill }; o.attr = u.attr; } return o; }), ev,
      blds: blds.map(b => ({ id: b.id, team: b.team, kind: b.kind, tier: b.tier, rot: b.rot, x: b.pos.x, z: b.pos.z, hp: Math.round(b.hp), maxHp: b.maxHp, alive: b.alive, vuln: vulnerable(b),
        dmg: b.kind === 'tower' ? b.tdmg : 0, armor: b.st.armor, mr: b.st.mr || 0, as: b.kind === 'tower' ? Math.round(100 / b.tat) : 0, str: Math.round(b.maxHp / 22), agi: 0, int: 0 })),
      creeps: creeps.map(c => { const P = c.mini ? c.def : creepDef(c.kind, c.team); return { id: c.id, team: c.team, kind: c.kind, x: +c.pos.x.toFixed(2), z: +c.pos.z.toFixed(2), f: +c.facing.toFixed(2), hp: Math.round(c.hp), maxHp: c.maxHp, anim: c.anim, alive: c.alive, dmg: c.mini ? P.hand : P.dmg, armor: c.st.armor, mr: c.st.mr, as: Math.round(100 / (P.at || 1)), ms: P.ms }; }),
      me: me ? { id: me.id, tpN: me.tpN || 0, cd: { ...me.cd }, skill: { ...me.skill }, attr: me.attr, gold: me.gold, inv: me.inv.map(i => (i ? { ...i } : null)), itemCd: Object.fromEntries(Object.entries(me.itemCd || {}).map(([k, v]) => [k, Math.max(0, v - s.t)])) } : null
    };
    return out;
  }
  const flushEvents = () => { ev = []; }; // вызвать после рассылки снимков всем игрокам
  const api = { orders, map, command, tick, snapshot, flushEvents, hooks, units, creeps, blds, byId, obstacles, nav, state: s, emit };
  return api;
}
