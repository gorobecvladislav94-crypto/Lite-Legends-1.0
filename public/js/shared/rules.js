// Правила игры: характеристики, прокачка, урон, продажа. Чистые функции без DOM и three.js.
// Именно этот слой сервер будет вызывать сам, чтобы клиент не мог подделать результат.
import { getHero, ABIL, abilOf, KEYS, SKILL_MAX, skillMax, ATTR_MAX, ATTR_STEP, reqHeroLevel, SELL_FULL_PRICE_SEC, getItem, RECIPES, getRecipe } from './data.js';
import { U, INV_MAIN } from './constants.js';

export const physFactor = armor => 1 - (0.06 * armor) / (1 + 0.06 * Math.abs(armor));
// ----- AKANE: состояние героя (unit.ak). kills — стаки Blood Harvest (НЕ сбрасываются при смерти), cleave — переключатель, *End — время окончания баффов, fs — стаки Red Frenzy -----
export const akState = () => ({ kills: 0, cleave: false, huntEnd: 0, resolveEnd: 0, frenzyEnd: 0, fs: 0 });
// ----- KASHA: состояние героя (unit.kz). swarmAt — когда можно призвать следующего мини-зомби, ult — идущий канал ультимейта (match.js) -----
export const kzState = () => ({ swarmAt: 0, ult: null });
export const emptySkills = () => ({ q: 0, w: 0, e: 0, r: 0, f: 0 });
export const emptyCooldowns = () => ({ q: 0, w: 0, e: 0, r: 0, f: 0 });

// ----- Прокачка -----
export const spentSkills = hero => KEYS.reduce((sum, k) => sum + hero.skill[k], 0);
export const freePoints = hero => hero.level - spentSkills(hero) - hero.attr;
export const canLearn = (hero, k) => {
  const cur = hero.skill[k];
  if (!abilOf(hero)[k]) return false;   // у героя может не быть некоторых слотов (у Kasha нет R)
  return cur < skillMax(hero, k) && freePoints(hero) > 0 && hero.level >= reqHeroLevel(k, cur + 1);
};
export const canAttr = hero => freePoints(hero) > 0 && hero.attr < ATTR_MAX;

// ----- Характеристики героя (атрибуты → хп, мана, броня, урон...) -----
// t — текущее время в секундах (нужно только для окончания «Защитной стойки»).
const NOSTACK = new Set(['lifesteal', 'spellVamp']);   // вампиризм от предметов не суммируется: берётся наибольший
export function computeStats(hero, inv, t) {
  const HERO = getHero(hero.hero).base;   // базовые параметры именно этого героя (hero.hero — id; нет id — герой по умолчанию)
  const AB = abilOf(hero), L = hero.level, steel = (AB.e && AB.e.bonus && AB.e.bonus[hero.skill.e - 1]) || 0;
  const a = {
    str: HERO.base.str + HERO.gain.str * (L - 1) + steel,
    agi: HERO.base.agi + HERO.gain.agi * (L - 1),
    int: HERO.base.int + HERO.gain.int * (L - 1)
  };
  a[HERO.primary] += hero.attr * ATTR_STEP; // «+2 к осн. атрибуту»
  const B = {};   // сумма бонусов всех предметов в ранце (поле bonus в SHOP) — новые предметы подхватываются сами
  const paOff = it => !!(hero.pasOff && hero.pasOff[it.id] > t);   // пассивки, «слетевшие» от урона (pasBreak), временно не считаются
  const act = inv.slice(0, INV_MAIN), uq = {};   // считаются только активные слоты (ранец не работает); предметы с одинаковым uniq (ботинки) не складываются — берётся лучший
  for (const it of act) if (it && !paOff(it)) { const d = getItem(it.id); if (d && d.uniq) { const v = (d.bonus && d.bonus.ms) || 0; if (!(d.uniq in uq) || v > uq[d.uniq]) uq[d.uniq] = v; } }
  const usedU = {};
  for (const it of act) if (it && !paOff(it)) { const d = getItem(it.id); if (!d || !d.bonus) continue; if (d.uniq) { if (usedU[d.uniq] || ((d.bonus.ms || 0) < uq[d.uniq])) continue; usedU[d.uniq] = 1; } for (const k in d.bonus) B[k] = NOSTACK.has(k) ? Math.max(B[k] || 0, d.bonus[k]) : (B[k] || 0) + d.bonus[k]; }
  for (const id in (hero.itemBuff || {})) {   // временные баффы активок (hero.itemBuff[id] = { end, dur }); живут сами по себе: предмет мог исчезнуть (разовый) или быть применён союзником
    const d = getItem(id), bf = hero.itemBuff[id];
    if (d && d.active && bf && t < bf.end) for (const k in d.active.bonus) B[k] = NOSTACK.has(k) ? Math.max(B[k] || 0, d.active.bonus[k]) : (B[k] || 0) + d.active.bonus[k];
  }
  for (const k of ['str', 'agi', 'int']) a[k] += B[k] || 0;
  const stance = t < hero.stanceEnd && AB.r && AB.r.armor ? (AB.r.armor[hero.skill.r - 1] || 0) : 0;
  const prim = a[HERO.primary];
  // AKANE: бонусы способностей считаются ЗДЕСЬ один раз (единственное место) — так бонусы не могут применяться дважды
  const AK = { d: 0, as: 0, arm: 0, res: 0, crit: 0, cm: 0, vamp: 0, mult: 1 };
  if (hero.hero === 'akane') {
    const k = hero.ak || akState(), sk = hero.skill, inn = getHero('akane').innate;
    AK.mult = 1 + k.kills * ((inn && inn.pctPerKill) || 0.1) / 100;   // Blood Harvest: множитель БАЗОВОГО урона
    if (sk.w && t < k.huntEnd) { AK.d += AB.w.ad[sk.w - 1]; AK.as += AB.w.as[sk.w - 1]; }
    if (sk.e && t < k.resolveEnd) { AK.arm += AB.e.armor[sk.e - 1]; AK.res = AB.e.mres[sk.e - 1]; }
    if (sk.r) { AK.crit = AB.r.crit[sk.r - 1]; AK.cm = AB.r.cmult[sk.r - 1]; AK.vamp = AB.r.vamp[sk.r - 1]; }
    if (sk.f && t < k.frenzyEnd) { AK.as += k.fs * AB.f.asStack; if (k.fs >= AB.f.maxStacks) AK.cm += AB.f.critBonus; }
  }
  const maxHp = HERO.baseHp + a.str * 22 + (B.maxHp || 0), maxMana = HERO.baseMana + a.int * 12 + (B.maxMana || 0);
  const s = {
    ...a, steel,
    maxHp,
    hpRegen: 0.25 + a.str * 0.1 + (B.hpRegen || 0) + maxHp * (B.hpRegenPct || 0) / 100,        // плоская + «% от максимума в секунду» (предметы)
    maxMana,
    manaRegen: a.int * 0.05 + (B.manaRegen || 0) + maxMana * (B.manaRegenPct || 0) / 100,
    physEvasion: Math.max(0, Math.min(100, B.physEvasion || 0)), magEvasion: Math.max(0, Math.min(100, B.magEvasion || 0)),   // уклонение от физ. ударов (атак) / от магических способностей, % (0–100; предметы пассивно и в активке)
    lifesteal: B.lifesteal || 0, spellVamp: B.spellVamp || 0,   // вампиризм от атак / от заклинаний, % (предметы: пассивно и в активке)
    damage: (HERO.baseDamage + prim) * AK.mult + (B.damage || 0) + AK.d,   // база × Blood Harvest + предметы + Hunt
    armor: HERO.baseArmor + a.agi / 6 + steel + stance + (B.armor || 0) + AK.arm,
    mr: 100 - (100 - (HERO.baseMR + a.int * 0.1 + (B.mr || 0))) * (1 - AK.res / 100),   // Crimson Resolve умножается на остаток, не уходит выше 100%
    ms: HERO.ms + (B.ms || 0),
    as: 100 + a.agi + (B.as || 0) + AK.as, // скорость атаки, как в Доте
  };
  s.lifesteal += AK.vamp + (HERO.lifesteal || 0); s.spellVamp += HERO.spellVamp || 0; s.critChance = AK.crit; s.critMult = AK.cm;   // Bloodlust (+ бонус Red Frenzy на 5 стаках уже в cm, только если крит вообще есть)
  s.attackTime = HERO.bat / (s.as / 100);
  return s;
}

// ----- Урон -----
// type: 'phys' (броня), 'magic' (сопротивление магии), 'pure' (без защиты)
export function applyDefense(amount, type, target) {
  if (type === 'phys') return amount * physFactor(target.armor);
  if (type === 'magic') return amount * (1 - target.mr / 100);
  return amount;
}

// Попадает ли цель (круг target.pos/target.radius) в конус перед героем. dir — единичный вектор {x, z}.
export function inCone(from, dir, target, range, angleDeg) {
  const dx = target.pos.x - from.x, dz = target.pos.z - from.z;
  const len = Math.hypot(dx, dz);
  if (len - target.radius > range * U) return false;
  if (len < target.radius) return true;
  const dot = Math.max(-1, Math.min(1, (dx * dir.x + dz * dir.z) / len));
  return Math.acos(dot) <= (angleDeg * Math.PI) / 180 + Math.asin(Math.min(1, target.radius / len));
}

// ----- Экономика -----
export const sellValue = (item, t) => (t - item.boughtAt < SELL_FULL_PRICE_SEC ? item.price : Math.floor(item.price / 2));

// ----- Крафт и покупка предметов (общие для match.js и sim.js: inv — массив из 6 ячеек, предмет = { ...SHOP[i], boughtAt }) -----
// Сливает компоненты в готовый предмет, пока есть что сливать. Результат встаёт в ячейку первого найденного компонента.
export function autoCombine(inv, t) {
  let changed = true;
  while (changed) {
    changed = false;
    for (const r of RECIPES) {
      const slots = [], used = new Set();
      for (const id of r.needs) { const i = inv.findIndex((it, j) => it && it.id === id && !used.has(j)); if (i < 0) break; used.add(i); slots.push(i); }
      if (slots.length !== r.needs.length) continue;
      const res = getItem(r.result); if (!res) continue;
      slots.forEach(i => { inv[i] = null; });
      inv[Math.min(...slots)] = { ...res, boughtAt: t }; changed = true;
    }
  }
}
// Что нужно докупить, чтобы получить предмет id при данном ранце: { missing: [id...], cost }. Для простого предмета — он сам.
export function missingFor(inv, id) {
  const r = getRecipe(id), item = getItem(id);
  if (!r) return { missing: [id], cost: item ? item.price : 0 };
  const used = new Set(), missing = [];
  for (const need of r.needs) {
    const i = inv.findIndex((it, j) => it && it.id === need && !used.has(j));
    if (i >= 0) used.add(i); else missing.push(need);
  }
  return { missing, cost: missing.reduce((s, m) => s + getItem(m).price, 0) };
}
// Пробная покупка: возвращает { inv, cost } (новый ранец после покупки и слияния) или null, если не хватает золота/места.
export function tryBuy(inv, gold, id, t) {
  const item = getItem(id); if (!item) return null;
  const { missing, cost } = missingFor(inv, id);
  if (!missing.length || gold < cost) return null;
  const next = inv.map(i => (i ? { ...i } : null));
  for (const m of missing) { const slot = next.indexOf(null); if (slot < 0) return null; next[slot] = { ...getItem(m), boughtAt: t }; }
  autoCombine(next, t);
  return { inv: next, cost };
}
// Применить активку предмета в ячейке slot. Перезарядка и бафф хранятся у героя по id предмета (нельзя сбросить продажей).
// itemReady: можно ли применить активку из ячейки сейчас (есть предмет, прошла перезарядка, хватает маны). Возвращает описание предмета или null.
export function itemReady(hero, inv, slot, t) {
  const it = slot < INV_MAIN ? inv[slot] : null, d = it && getItem(it.id);
  if (!d || !d.active || d.tp) return null;
  if (((hero.itemCd || {})[d.id] || 0) > t) return null;
  if ((d.active.mana || 0) > (hero.mana || 0)) return null;
  if ((d.active.hpCost || 0) > 0 && (hero.hp || 0) <= d.active.hpCost) return null;   // расход здоровья: нельзя убить себя активкой
  return d;
}
// recv — кто получает бафф (по умолчанию сам герой; при active.allyUse может быть союзник). Перезарядка и мана — у того, кто применил. oneUse — предмет исчезает из ячейки.
export function useItem(hero, inv, slot, t, recv) {
  const d = itemReady(hero, inv, slot, t); if (!d) return false;
  recv = recv || hero; hero.itemCd = hero.itemCd || {}; recv.itemBuff = recv.itemBuff || {};
  const mc = d.active.mana || 0;   // расход маны (нет = без маны)
  if (mc > 0) hero.mana -= mc;
  const hc = d.active.hpCost || 0; if (hc > 0) hero.hp = Math.max(1, hero.hp - hc);   // расход здоровья (админ-панель)
  hero.itemCd[d.id] = t + d.active.cd;
  recv.itemBuff[d.id] = { end: t + d.active.dur, dur: d.active.dur };
  const sh = d.active.shield;   // щит активки { phys, magic } — ХП физ- и/или маг-щита (админ-панель); хранится в баффе (уходит в снимок вместе с itemBuff), действует dur секунд
  if (sh && (sh.phys > 0 || sh.magic > 0)) { const o = {}; for (const k of ['phys', 'magic']) if (sh[k] > 0) o[k] = { hp: sh[k], max: sh[k] }; recv.itemBuff[d.id].sh = o; }
  if (d.active.oneUse) inv[slot] = null;
  return true;
}

// ----- Щиты (active.shield в data.js; в админ-панели у активки задаются ХП физического и магического щита) -----
// Суммарный щит героя по itemBuff: { phys:{hp,max}, magic:{hp,max} } — для HUD, полосок и эффекта барьера (работает и на клиенте, и на сервере).
export function shieldTotals(itemBuff, t) {
  const r = { phys: { hp: 0, max: 0 }, magic: { hp: 0, max: 0 } };
  for (const id in (itemBuff || {})) {
    const b = itemBuff[id]; if (!b || !b.sh || t >= b.end) continue;
    for (const k of ['phys', 'magic']) if (b.sh[k] && b.sh[k].hp > 0) { r[k].hp += b.sh[k].hp; r[k].max += b.sh[k].max; }
  }
  return r;
}
// Поглощение урона щитами: type 'phys' / 'magic' (чистый урон щиты не берут). Урон уже уменьшен бронёй/сопротивлением.
// Возвращает { rest — сколько прошло в ХП, took — сколько поглотили }. Пробитый щит убирается; бафф без других бонусов исчезает вместе с ним.
export function absorbShield(hero, type, amount, t) {
  let left = amount;
  if ((type === 'phys' || type === 'magic') && left > 0) {
    for (const id in (hero.itemBuff || {})) {
      const b = hero.itemBuff[id], q = b && b.sh && b.sh[type];
      if (!q || q.hp <= 0 || t >= b.end) continue;
      const take = Math.min(q.hp, left); q.hp -= take; left -= take;
      if (q.hp <= 0.001) { delete b.sh[type]; if (!b.sh.phys && !b.sh.magic) { delete b.sh; const d = getItem(id); if (d && d.active && d.active.shield && !Object.keys(d.active.bonus || {}).length) delete hero.itemBuff[id]; } }
      if (left <= 0) break;
    }
  }
  return { rest: left, took: amount - left };
}

// Телепорт: zones = [{x,z,r}] (зоны своих живых башен и фонтана). Возвращает ближайшую допустимую точку к (x,z) внутри зоны (всегда валидна).
export function tpClamp(zones, x, z) {
  let best = null, bd = 1e9;
  for (const q of zones) { const d = Math.hypot(x - q.x, z - q.z) - q.r; if (d < bd) { bd = d; best = q; } }
  if (!best) return null;
  const d = Math.hypot(x - best.x, z - best.z);
  if (d <= best.r * 0.92) return { x, z };
  const k = (best.r * 0.92) / (d || 1); return { x: best.x + (x - best.x) * k, z: best.z + (z - best.z) * k };
}

// ----- «Слетают при получении урона» (флаги предмета: active.breakOnDmg/breakFrom — бафф активки; pasBreak {from,time} — пассивные бонусы) -----
// Источник урона: герой / обычный крип / нейтрал. Башни, фонтан и т.п. сюда не входят (null — ничего не слетает).
export const dmgSrcKind = src => (!src ? null : src.isHero ? 'hero' : src.neutral ? 'neutral' : src.creep ? 'creep' : null);
// Герой получил урон от источника kind: снимает баффы активок, у которых отмечен этот источник, и отключает пассивки на pasBreak.time секунд. true — что-то изменилось (нужен пересчёт статов)
export function onHeroDamaged(hero, inv, kind, t) {
  if (!kind) return false;
  let ch = false;
  for (const id in (hero.itemBuff || {})) {
    const d = getItem(id), a = d && d.active;
    if (a && a.breakOnDmg && (a.breakFrom || []).includes(kind) && t < hero.itemBuff[id].end) { delete hero.itemBuff[id]; ch = true; }
  }
  for (const it of inv.slice(0, INV_MAIN)) {
    const d = it && getItem(it.id), p = d && d.pasBreak;
    if (p && (p.from || []).includes(kind)) { hero.pasOff = hero.pasOff || {}; hero.pasOff[d.id] = t + (p.time > 0 ? p.time : 3); ch = true; }
  }
  return ch;
}
