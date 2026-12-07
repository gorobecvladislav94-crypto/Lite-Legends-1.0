// Авторитетная симуляция тестовой арены: герой, мишень, золото, магазин.
// Чистый модуль (без DOM и three.js): на сервере она считает игру, в браузере та же симуляция
// работает локально, если сервер недоступен. Клиент только шлёт команды и рисует снимки (snapshot()).
import { U, MAX_LEVEL, ARENA, HERO_R, HERO_START, DUMMY_RADIUS, FOUNTAIN_R, FOUNTAIN_REGEN, INV_SIZE, INV_MAIN, CHOP_FIND_R, CHOP_TIME } from './constants.js';
import { HERO, ABIL, KEYS, skillMax, castRangeOf, abilOf, manaCostOf, getHero, HEROES, SKILL_MAX, ATTR_MAX, SHOP, START_GOLD, GOLD_PER_SEC, getItem } from './data.js';
import { computeStats, canLearn, canAttr, emptySkills, emptyCooldowns, inCone, applyDefense, sellValue, tryBuy, akState, useItem, itemReady } from './rules.js';
import { generateObstacles, createNav } from './world.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const isNum = v => typeof v === 'number' && Number.isFinite(v);
const CAST_TIME = 0.45;

export function createSim({ debug = false } = {}) {
  const obstacles = generateObstacles();
  const nav = createNav(obstacles);
  const H = {
    ak: null, hero: 'knight', level: 1, pos: { x: HERO_START.x, z: HERO_START.z }, facing: Math.PI, hp: 1, mana: 1,
    order: null, path: null, attackCd: 0, swing: null, castT: 0, cd: emptyCooldowns(),
    stanceEnd: 0, stanceDur: 0, anim: 'Idle', skill: emptySkills(), attr: 0
  };
  const D = {
    pos: { x: 0, z: 0 }, radius: DUMMY_RADIUS, maxHp: 100000, hp: 100000, armor: 0, mr: 0,
    stunEnd: 0, stunDur: 0, debuffs: [], events: [], total: 0, last: 0
  };
  const s = { t: 0, goldT: 0, gold: START_GOLD, inv: new Array(INV_SIZE).fill(null), cut: [] };   // cut — индексы срубленных деревьев
  let ev = [];
  const emit = e => ev.push(e);
  const stats = () => computeStats(H, s.inv, s.t);
  const AB = () => abilOf(H);   // способности выбранного героя (проба работает и с Knight, и с Sans)
  const zones = []; let zid = 1;
  let st = stats();
  H.hp = st.maxHp; H.mana = st.maxMana;

  const float = (x, z, color, text, v, dk) => emit({ e: 'float', x, z, color, text, v, dk });
  const faceTo = (x, z) => { const dx = x - H.pos.x, dz = z - H.pos.z; if (Math.hypot(dx, dz) > 0.001) H.facing = Math.atan2(dx, dz); };
  const setAnim = name => { H.anim = name; };

  // ----- Мишень -----
  // ----- AKANE в пробе (та же логика, что match.js castAkane/akaneAttack; мишень считается и героем, и убитой при HP<=0) -----
  function castAkane(k) {
    const ab = AB()[k]; if (!ab || ab.passive) return;
    const lv = H.skill[k]; if (!lv) { float(H.pos.x, H.pos.z, '#ffffff', 'Не изучено'); return; }
    if (k === 'q') { H.ak.cleave = !H.ak.cleave; float(H.pos.x, H.pos.z, '#ff4a4a', H.ak.cleave ? 'Cleave: вкл' : 'Cleave: выкл'); emit({ e: 'akfx', kind: 'toggle', id: 1, on: H.ak.cleave }); return; }
    if (H.cd[k] > 0 || H.castT > 0) return;
    const i = lv - 1, cost = manaCostOf(ab, i, st.maxMana);
    if (H.mana < cost) { float(H.pos.x, H.pos.z, '#7cb4ff', 'Не хватает маны'); return; }
    H.mana -= cost; H.cd[k] = ab.cd[i];
    if (k === 'w') H.ak.huntEnd = s.t + ab.dur; else if (k === 'e') H.ak.resolveEnd = s.t + ab.dur; else if (k === 'f') { H.ak.frenzyEnd = s.t + ab.dur; H.ak.fs = 0; }
    st = stats(); emit({ e: 'akfx', kind: { w: 'hunt', e: 'resolve', f: 'frenzy' }[k], id: 1, x: H.pos.x, z: H.pos.z, dur: ab.dur });
  }
  function akaneAttack() {
    const ak = H.ak; let dmg = st.damage, crit = false;
    if (st.critChance > 0 && Math.random() * 100 < st.critChance) { crit = true; dmg *= st.critMult / 100; }
    const hp0 = H.hp; const dhp = D.hp; dealDamage(dmg, 'phys');
    if (H.hp > hp0) emit({ e: 'akfx', kind: 'vamp', id: 1, x: H.pos.x, z: H.pos.z, tx: D.pos.x, tz: D.pos.z });
    if (ak.cleave && H.skill.q) emit({ e: 'akfx', kind: 'cleave', id: 1, x: H.pos.x, z: H.pos.z, dx: D.pos.x - H.pos.x, dz: D.pos.z - H.pos.z, lv: H.skill.q, crit, hits: 0 });
    if (crit) emit({ e: 'akfx', kind: 'crit', id: 1, x: D.pos.x, z: D.pos.z, dx: D.pos.x - H.pos.x, dz: D.pos.z - H.pos.z });
    if (D.hp > dhp) { ak.kills++; emit({ e: 'akfx', kind: 'harvest', id: 1, x: H.pos.x, z: H.pos.z, kills: ak.kills }); if (H.skill.f && s.t < ak.frenzyEnd) ak.frenzyEnd = s.t + AB().f.dur; }   // мишень «умерла» и возродилась = убийство героя
    else if (H.skill.f && s.t < ak.frenzyEnd && ak.fs < AB().f.maxStacks) { ak.fs++; emit({ e: 'akfx', kind: 'frenzyhit', id: 1, x: H.pos.x, z: H.pos.z, fs: ak.fs }); }
    st = stats();
  }
  function dealDamage(amount, type) {
    const dmg = applyDefense(amount, type, D);
    D.hp -= dmg; D.total += dmg; D.last = dmg;
    { const pct = type === 'phys' ? st.lifesteal : type === 'magic' ? st.spellVamp : 0; if (pct > 0) H.hp = Math.min(st.maxHp, H.hp + dmg * pct / 100); }   // вампиризм предметов (как в матче)
    D.events.push({ t: s.t, v: dmg });
    float(D.pos.x, D.pos.z, type === 'phys' ? '#ffffff' : '#ff9a3a', null, dmg, 'dummy');
    if (D.hp <= 0) D.hp = D.maxHp; // мишень «возрождается»
  }
  function addDebuff(id, icon, sec) {
    const ex = D.debuffs.find(x => x.id === id);
    if (ex) { ex.end = s.t + sec; ex.dur = sec; } else D.debuffs.push({ id, icon, end: s.t + sec, dur: sec });
  }
  function stun(sec) { D.stunEnd = Math.max(D.stunEnd, s.t + sec); D.stunDur = sec; addDebuff('stun', 'stun', sec); }
  const resetDummy = () => { D.events = []; D.total = 0; D.last = 0; D.hp = D.maxHp; };

  // ----- Прокачка -----
  // Любое изменение прокачки: пересчитываем статы, сохраняя долю хп и маны
  function progress(fn) {
    const hpR = H.hp / st.maxHp, mpR = H.mana / st.maxMana;
    fn(); st = stats();
    H.hp = Math.max(1, hpR * st.maxHp); H.mana = mpR * st.maxMana;
  }
  const heal = () => { H.hp = st.maxHp; H.mana = st.maxMana; H.cd = emptyCooldowns(); };
  const debugActions = {
    levelUp: () => progress(() => { H.level = clamp(H.level + 1, 1, MAX_LEVEL); }),
    maxOut: () => progress(() => { // уровень 30, все способности на максимум, остальные очки в атрибут
      H.level = MAX_LEVEL; H.skill = emptySkills(); for (const k of KEYS) if (AB()[k]) H.skill[k] = skillMax(H, k);
      H.attr = Math.min(ATTR_MAX, MAX_LEVEL - KEYS.reduce((a, k) => a + (AB()[k] ? skillMax(H, k) : 0), 0));
    }),
    heal,
    addGold: () => { s.gold += 99999; },   // проба: +99999 золота
    resetProgress: () => { progress(() => { H.level = 1; H.skill = emptySkills(); H.attr = 0; }); heal(); H.stanceEnd = 0; },
    resetDummy
  };

  // ----- Приказы -----
  function orderMove(x, z) {
    if (H.castT > 0) return;
    x = clamp(x, -ARENA, ARENA); z = clamp(z, -ARENA, ARENA);
    H.order = { type: 'move', pt: { x, z } };
    H.path = nav.findPath(H.pos.x, H.pos.z, x, z);
    emit({ e: 'marker', x, z });
  }
  function orderAttack() {
    if (H.castT > 0) return;
    H.order = { type: 'attack' };
    H.path = nav.findPath(H.pos.x, H.pos.z, D.pos.x, D.pos.z);
    emit({ e: 'attack-order' });
  }
  function orderCast(key) {
    H.order = { type: 'cast', key };
    H.path = nav.findPath(H.pos.x, H.pos.z, D.pos.x, D.pos.z);
  }

  // ----- Способности -----
  function cast(k, o = {}) {
    if (H.ak) { castAkane(k); return; }
    const ab = AB()[k];
    if (!ab || ab.passive) return;
    const lv = H.skill[k];
    if (!lv) { float(H.pos.x, H.pos.z, '#ffffff', 'Не изучено'); return; }
    if (H.cd[k] > 0 || H.castT > 0) return;
    const i = lv - 1, cost = manaCostOf(ab, i, st.maxMana);
    if (H.mana < cost) { float(H.pos.x, H.pos.z, '#7cb4ff', 'Не хватает маны'); return; }
    if (H.hero === 'sans') { castSans(k, ab, i, cost, o); return; }
    if (H.hero === 'kasha') { castKasha(k, ab, i, cost, o); return; }
    if (k === 'w' && !o.fromOrder) { // направленная способность: нужна цель
      if (o.target === 'dummy') orderCast('w'); else emit({ e: 'need-target', key: 'w' });
      return;
    }
    H.mana -= cost; H.cd[k] = ab.cd[i];
    H.order = null; H.path = null; H.swing = null;
    if (o.fromOrder) faceTo(D.pos.x, D.pos.z); else if (o.aim) faceTo(o.aim.x, o.aim.z);
    const dir = { x: Math.sin(H.facing), z: Math.cos(H.facing) };
    H.castT = CAST_TIME; setAnim('Attack');
    let hit = false;
    if (k === 'q') {
      if (inCone(H.pos, dir, D, ab.range, ab.angle)) { dealDamage(ab.dmg[i], ['magic', 'phys', 'pure'].includes(ab.dtype) ? ab.dtype : 'magic'); hit = true; }
    } else if (k === 'w') {
      if (o.fromOrder || Math.hypot(H.pos.x - D.pos.x, H.pos.z - D.pos.z) - D.radius <= castRangeOf(ab) * U) { dealDamage(ab.dmg[i], ['magic', 'phys', 'pure'].includes(ab.dtype) ? ab.dtype : 'magic'); stun(ab.stun[i]); hit = true; }
    } else if (k === 'r') {
      H.stanceEnd = s.t + ab.dur; H.stanceDur = ab.dur;
    } else if (k === 'f') {
      const dist = Math.hypot(H.pos.x - D.pos.x, H.pos.z - D.pos.z) - D.radius;
      if (dist <= ab.radius * U) { dealDamage(ab.dmg[i], ['magic', 'phys', 'pure'].includes(ab.dtype) ? ab.dtype : 'magic'); stun(ab.stun[i]); hit = true; }
    }
    emit({ e: 'cast', key: k, dx: dir.x, dz: dir.z, hit });
  }


  // ----- KASHA в пробе (упрощённо, те же числа, что match.js; цель — мишень): Q/W по точке, ульт — укусы и взрыв, мини-зомби не призываются -----
  const kzT = []; let kzUlt = null;
  function castKasha(k, ab, i, cost, o) {
    if (k === 'f') {
      if (!o.fromOrder) { if (o.target === 'dummy') orderCast('f'); else emit({ e: 'need-target', key: 'f', id: 1 }); return; }
      H.mana -= cost; H.cd[k] = ab.cd[i]; H.order = null; H.path = null; H.swing = null; faceTo(D.pos.x, D.pos.z); setAnim('Attack');
      kzUlt = { t0: s.t, bites: 0, phase: 'bite', lv: i }; emit({ e: 'zbfx', kind: 'ult_start', id: 1, x: D.pos.x, z: D.pos.z, channel: ab.channel }); return;
    }
    const aim = o.aim; if (!aim || !isNum(aim.x) || !isNum(aim.z)) return;
    let dx = aim.x - H.pos.x, dz = aim.z - H.pos.z, d = Math.hypot(dx, dz); const R = castRangeOf(ab) * U; if (d > R) { dx *= R / d; dz *= R / d; }
    const pt = { x: H.pos.x + dx, z: H.pos.z + dz };
    H.mana -= cost; H.cd[k] = ab.cd[i]; H.order = null; H.path = null; H.swing = null; faceTo(pt.x, pt.z); H.castT = CAST_TIME; setAnim('Attack');
    emit({ e: 'zbfx', kind: k, id: 1, x: pt.x, z: pt.z, delay: ab.delay, radius: ab.radius * U });
    emit({ e: 'cast', key: k, dx: Math.sin(H.facing), dz: Math.cos(H.facing), hit: false });
    kzT.push({ at: s.t + ab.delay, fn: () => {
      emit({ e: 'zbfx', kind: k + '_hit', id: 1, x: pt.x, z: pt.z, radius: ab.radius * U });
      if (Math.hypot(D.pos.x - pt.x, D.pos.z - pt.z) - D.radius > ab.radius * U) return;
      if (k === 'q') dealDamage(ab.dmg[i], 'magic'); else { addDebuff('venom', 'kasha_venom', ab.dur); D.slow = true; }
    } });
  }
  function tickKasha() {
    for (let n = kzT.length - 1; n >= 0; n--) if (s.t >= kzT[n].at) kzT.splice(n, 1)[0].fn();
    if (!kzUlt) return; const ab = AB().f, el = s.t - kzUlt.t0, gap = (ab.channel - 0.2) / ab.bites;
    if (kzUlt.phase === 'bite') {
      while (kzUlt.bites < ab.bites && el >= (kzUlt.bites + 1) * gap) { kzUlt.bites++; dealDamage(ab.bite, 'phys'); emit({ e: 'zbfx', kind: 'bite', id: 1, x: D.pos.x, z: D.pos.z, n: kzUlt.bites }); }
      if (el >= ab.channel) { kzUlt.phase = 'fire'; kzUlt.hit = s.t + ab.flight; emit({ e: 'zbfx', kind: 'ult_fire', id: 1, x: D.pos.x, z: D.pos.z, delay: ab.flight, radius: ab.radius * U }); }
    } else if (kzUlt.phase === 'fire' && s.t >= kzUlt.hit) { kzUlt.phase = 'boom'; dealDamage(ab.dmg[kzUlt.lv], 'magic'); H.hp = Math.max(1, H.hp - applyDefense(ab.dmg[kzUlt.lv], 'magic', { armor: st.armor, mr: st.mr }) * 0.8); emit({ e: 'zbfx', kind: 'ult_hit', id: 1, x: D.pos.x, z: D.pos.z, radius: ab.radius * U }); }
    else if (kzUlt.phase === 'boom' && el >= ab.channel + 0.8) { kzUlt = null; setAnim('Idle'); }
  }
  // ----- SANS в пробе: та же логика, что match.js castSans/tickZones, но цель — мишень -----
  function markSoul() {
    const lvR = H.skill.r, pa = AB().r; if (!lvR || !pa || !pa.mult) return;
    const pool = H.level * pa.mult[lvR - 1];
    if (!D.dot || D.dot.pool <= 0.01) D.dot = { pool, rate: pa.rate }; else D.dot.pool = Math.max(D.dot.pool, pool);
    addDebuff('sansdot', 'sans_soul', 1.2);
  }
  function castSans(k, ab, i, cost, o) {
    const aim = o.aim; if (!aim || !isNum(aim.x) || !isNum(aim.z)) return;
    const p = H.pos; let dx = aim.x - p.x, dz = aim.z - p.z, d = Math.hypot(dx, dz);
    H.mana -= cost; H.cd[k] = ab.cd[i]; H.order = null; H.path = null; H.swing = null; cancelChop();
    if (k === 'f') {   // телепорт в любую точку арены
      const from = { ...H.pos }; H.pos.x = clamp(aim.x, -ARENA, ARENA); H.pos.z = clamp(aim.z, -ARENA, ARENA);
      emit({ e: 'sansfx', kind: 'teleport', id: 1, fx: from.x, fz: from.z, x: H.pos.x, z: H.pos.z }); return;
    }
    const R = castRangeOf(ab) * U; if (d > R) { dx *= R / d; dz *= R / d; d = R; }
    if (d < 0.05) { dx = Math.sin(H.facing) * 0.05; dz = Math.cos(H.facing) * 0.05; d = 0.05; }
    const tx = p.x + dx, tz = p.z + dz; faceTo(tx, tz);
    H.castT = 0.35; setAnim('Attack');
    const dir = { x: Math.sin(H.facing), z: Math.cos(H.facing) };
    const z = { id: zid++, key: k, kind: k === 'e' ? 'beam' : k === 'q' ? 'red' : 'blue', dmg: ab.dmg[i], slow: ab.slow ? ab.slow[i] : 0, age: 0, delay: k === 'e' ? 0.5 : ab.delay, dur: ab.dur, ticks: 0, x: tx, z: tz, half: ab.side ? ab.side * U / 2 : 0 };
    if (k === 'e') {
      const rx = dir.z, rz = -dir.x, off = ab.beamOffset * U; z.len = ab.beamLen * U; z.width = ab.beamWidth * U; z.beams = [];
      for (const sg of [1, -1]) { const ox = p.x + rx * off * sg, oz = p.z + rz * off * sg; let bx = tx - ox, bz = tz - oz; const bl = Math.hypot(bx, bz) || 1; z.beams.push({ ox, oz, dx: bx / bl, dz: bz / bl }); }
    }
    zones.push(z);
    emit({ e: 'sansfx', kind: z.kind, zid: z.id, id: 1, x: tx, z: tz, half: z.half, delay: z.delay, dur: z.dur, beams: z.beams || null, len: z.len || 0, width: z.width || 0 });
    emit({ e: 'cast', key: k, dx: dir.x, dz: dir.z, hit: false });
  }
  function tickZones(dt) {
    for (let n = zones.length - 1; n >= 0; n--) {
      const z = zones[n]; z.age += dt;
      if (z.age >= z.delay + z.dur + 0.05) { zones.splice(n, 1); continue; }
      if (z.age < z.delay) continue;
      const hits = z.kind === 'beam'
        ? z.beams.filter(b => { const ex = D.pos.x - b.ox, ez = D.pos.z - b.oz, t = ex * b.dx + ez * b.dz, w = Math.abs(ex * b.dz - ez * b.dx); return t >= 0 && t <= z.len && w <= z.width / 2 + D.radius; }).length
        : (Math.abs(D.pos.x - z.x) <= z.half + D.radius && Math.abs(D.pos.z - z.z) <= z.half + D.radius ? 1 : 0);
      const need = Math.min(z.dur, Math.floor(z.age - z.delay));
      while (z.ticks < need) {   // мишень стоит на месте, но синее поле в пробе считает её «движущейся», чтобы урон был виден
        z.ticks++;
        for (let h = hits; h > 0; h--) { dealDamage(z.dmg, 'magic'); markSoul(); }
      }
    }
    if (D.dot) { const take = Math.min(D.dot.rate * dt, D.dot.pool, Math.max(0, D.hp - 1)); D.hp -= take; D.total += take; D.dot.pool -= take; if (D.dot.pool <= 0.01) D.dot = null; else addDebuff('sansdot', 'sans_soul', 1.2); }
  }

  // ----- Экономика -----
  // ----- Активка-«топор» (active.chop) в пробе: та же логика, что match.js startChop/tickChop -----
  function cancelChop() { if (H.chop) { emit({ e: 'chopcancel', ti: H.chop.ti }); H.chop = null; } }
  function startChop(slot, d) {
    let best = -1, bd = CHOP_FIND_R;
    obstacles.forEach((o, i) => { if (o.kind !== 'tree' || o.cut) return; const k = Math.hypot(o.x - H.pos.x, o.z - H.pos.z); if (k < bd) { bd = k; best = i; } });
    if (best < 0) { float(H.pos.x, H.pos.z, '#ff8a8a', 'Нет деревьев рядом'); return; }
    const o = obstacles[best], k = Math.hypot(H.pos.x - o.x, H.pos.z - o.z) || 1, stand = o.r + HERO_R + 0.5;
    cancelChop(); H.chop = { slot, id: d.id, ti: best, end: null, nextSwing: 0 };
    orderMove(o.x + (H.pos.x - o.x) / k * stand, o.z + (H.pos.z - o.z) / k * stand);
    emit({ e: 'chopsel', ti: best, x: o.x, z: o.z, r: o.r, s: o.s });
  }
  function tickChop(t) {
    const c = H.chop, o = obstacles[c.ti];
    if (!o || o.cut) { cancelChop(); return; }
    if (c.end === null) {   // идёт к дереву
      if (H.order) return;
      if (Math.hypot(o.x - H.pos.x, o.z - H.pos.z) - o.r - HERO_R > 1.3) { cancelChop(); return; }
      { const cd = getItem(c.id); c.end = t + (cd && cd.active && cd.active.chopTime >= 0 ? cd.active.chopTime : CHOP_TIME); }
    }
    faceTo(o.x, o.z); setAnim('Idle');
    if (t >= c.nextSwing && t < c.end) { c.nextSwing = t + 0.55; emit({ e: 'swing', len: 0.5 }); emit({ e: 'chophit', x: o.x, z: o.z }); }
    if (t < c.end) return;
    const it = s.inv[c.slot];
    if (!it || it.id !== c.id || !itemReady(H, s.inv, c.slot, t)) { cancelChop(); return; }   // предмет убрали/перезарядка/нет маны — дерево не рубится
    o.cut = true; o.r = 0; s.cut.push(c.ti); nav.refresh();
    emit({ e: 'chopdone', ti: c.ti, x: o.x, z: o.z });
    H.chop = null;
    useItem(H, s.inv, c.slot, t);
  }
  function buy(index) {
    if (Math.hypot(H.pos.x - HERO_START.x, H.pos.z - HERO_START.z) > FOUNTAIN_R) { float(H.pos.x, H.pos.z, '#ffffff', 'Покупка только у фонтана'); return; }   // в пробе фонтан — в точке старта
    const it = SHOP[index]; if (it && it.tp) return;   // телепорта в пробе нет
    const r = it && tryBuy(s.inv, s.gold, it.id, s.t);
    if (!r) return;
    s.gold -= r.cost; s.inv = r.inv;
  }
  function sell(slot) {
    const it = s.inv[slot]; if (!it) return;
    const v = sellValue(it, s.t);
    s.gold += v; s.inv[slot] = null;
    float(H.pos.x, H.pos.z, '#ffd678', '+' + v + ' золота');
  }

  // ----- Команды игрока (всё приходящее извне проверяется здесь) -----
  function command(c) {
    if (!c || typeof c !== 'object' || typeof c.type !== 'string') return;
    const key = KEYS.includes(c.key) ? c.key : null;
    if (H.chop && ['move', 'attack', 'castOrder', 'stop', 'cast'].includes(c.type)) cancelChop();   // любой другой приказ прерывает рубку
    switch (c.type) {
      case 'move': if (isNum(c.x) && isNum(c.z)) orderMove(c.x, c.z); return;
      case 'attack': orderAttack(); return;
      case 'castOrder': if (H.hero === 'kasha' ? key === 'f' : (key === 'w' && H.hero !== 'sans')) orderCast(key); return;
      case 'hero': if (typeof c.id === 'string' && HEROES[c.id] && c.id !== H.hero) { H.hero = c.id; H.ak = c.id === 'akane' ? akState() : null; H.level = 1; H.skill = emptySkills(); H.attr = 0; H.cd = emptyCooldowns(); H.order = null; H.path = null; H.swing = null; H.castT = 0; zones.length = 0; D.dot = null; st = stats(); H.hp = st.maxHp; H.mana = st.maxMana; } return;
      case 'cast': if (key) cast(key, { aim: c.aim && isNum(c.aim.x) && isNum(c.aim.z) ? c.aim : null, target: c.target === 'dummy' ? 'dummy' : null }); return;
      case 'stop': H.order = null; H.path = null; return;
      case 'learn': if (key && canLearn(H, key)) progress(() => { H.skill[key]++; }); return;
      case 'learnAttr': if (canAttr(H)) progress(() => { H.attr++; }); return;
      case 'buy': if (Number.isInteger(c.index)) buy(c.index); return;
      case 'useItem': if (Number.isInteger(c.slot) && c.slot >= 0 && c.slot < INV_MAIN) { const d = itemReady(H, s.inv, c.slot, s.t); if (d && d.active.chop) { startChop(c.slot, d); return; } useItem(H, s.inv, c.slot, s.t); } return;
      case 'autopilot': s.auto = !!c.on; return;
      case 'swap': if (Number.isInteger(c.a) && Number.isInteger(c.b) && c.a >= 0 && c.b >= 0 && c.a < INV_SIZE && c.b < INV_SIZE && c.a !== c.b) { const t = s.inv[c.a]; s.inv[c.a] = s.inv[c.b]; s.inv[c.b] = t; } return;
      case 'sell': if (Number.isInteger(c.slot) && c.slot >= 0 && c.slot < s.inv.length) sell(c.slot); return;
      case 'debug': if (debug && debugActions[c.action]) debugActions[c.action](); return;
      default: return;
    }
  }

  // ----- Автопилот пробы (упрощённый «средний бот»): качает способности, применяет их по мишени, иначе бьёт рукой -----
  function autoPlay() {
    for (const k of ['f', 'q', 'w', 'e', 'r']) if (canLearn(H, k)) progress(() => { H.skill[k]++; });
    if (canAttr(H)) progress(() => { H.attr++; });
    if (H.castT > 0 || s.t < D.stunEnd * 0) return;
    const d = Math.hypot(H.pos.x - D.pos.x, H.pos.z - D.pos.z) - D.radius;
    const AB_ = AB(), ready = k => AB_[k] && !AB_[k].passive && H.skill[k] > 0 && H.cd[k] <= 0 && H.mana >= manaCostOf(AB_[k], H.skill[k] - 1, st.maxMana);
    const aimD = { x: D.pos.x, z: D.pos.z };
    if (H.hero === 'sans') {
      if (ready('e') && d <= castRangeOf(AB_.e) * U) cast('e', { aim: aimD });
      else if (ready('q') && d <= castRangeOf(AB_.q) * U) cast('q', { aim: aimD });
      else if (ready('w') && d <= castRangeOf(AB_.w) * U) cast('w', { aim: aimD });
      else if (!H.order || H.order.type !== 'attack') orderAttack();
      return;
    }
    if (H.hero === 'kasha') {
      if (ready('f') && d < 6) cast('f', { target: 'dummy' }); else if (ready('q') && d <= 700 / 80) cast('q', { aim: aimD }); else if (ready('w') && d <= 700 / 80) cast('w', { aim: aimD }); else if (!H.order || H.order.type !== 'attack') orderAttack();
      return;
    }
    if (H.ak) {
      if (H.skill.q && !H.ak.cleave) cast('q'); if (ready('f')) cast('f'); if (ready('w')) cast('w'); if (ready('e') && d < 6) cast('e');
      if (!H.order || H.order.type !== 'attack') orderAttack(); return;
    }
    if (ready('f') && d <= AB_.f.radius * U) cast('f', { target: 'dummy' });
    else if (ready('w') && d <= castRangeOf(AB_.w) * U + 1) orderCast('w');
    else if (ready('q') && d <= castRangeOf(AB_.q) * U) cast('q', { aim: aimD, target: 'dummy' });
    else if (ready('r') && d < 6 && s.t >= H.stanceEnd) cast('r', {});
    else if (!H.order || H.order.type !== 'attack') orderAttack();
  }

  // ----- Шаг симуляции -----
  function tick(dt) {
    dt = clamp(dt, 0, 0.1);
    s.t += dt;
    const t = s.t;
    s.goldT += dt;
    const gstep = 1 / GOLD_PER_SEC;
    while (s.goldT >= gstep) { s.goldT -= gstep; s.gold++; }
    D.debuffs = D.debuffs.filter(x => x.end > t);
    D.events = D.events.filter(e => t - e.t <= 5);

    H.hp = Math.min(st.maxHp, H.hp + st.hpRegen * dt);
    H.mana = Math.min(st.maxMana, H.mana + st.manaRegen * dt);
    if (Math.hypot(H.pos.x - HERO_START.x, H.pos.z - HERO_START.z) <= FOUNTAIN_R) { H.hp = Math.min(st.maxHp, H.hp + st.maxHp * FOUNTAIN_REGEN * dt); H.mana = Math.min(st.maxMana, H.mana + st.maxMana * FOUNTAIN_REGEN * dt); }   // фонтан
    for (const k of KEYS) H.cd[k] = Math.max(0, (H.cd[k] || 0) - dt);
    tickZones(dt); tickKasha();
    if (s.auto && (s.autoT = (s.autoT || 0) - dt) <= 0) { s.autoT = 0.5; autoPlay(); }   // автопилот пробы: бьёт мишень способностями и атаками
    if (H.ak && H.ak.frenzyEnd && t >= H.ak.frenzyEnd) { H.ak.frenzyEnd = 0; H.ak.fs = 0; }
    st = stats();
    H.attackCd = Math.max(0, H.attackCd - dt);
    const reach = (getHero(H.hero).base.attackRange || HERO.attackRange) * U, ranged = !!getHero(H.hero).base.ranged;

    const chopping = H.chop && H.chop.end !== null;   // стоит у дерева и рубит
    if (H.chop) tickChop(t);
    if (chopping && H.chop) { /* рубка */ }
    else if (kzUlt) { /* канал ульты Kasha */ }
    else if (H.castT > 0) {
      H.castT -= dt;
      if (H.castT <= 0) setAnim('Idle');
    } else if (H.swing) {
      // Замах атаки: урон проходит в момент удара
      H.swing.t += dt;
      if (!H.swing.hit && H.swing.t >= H.swing.point) {
        H.swing.hit = true;
        if (H.swing.guar || Math.hypot(H.pos.x - D.pos.x, H.pos.z - D.pos.z) - D.radius <= reach + 0.6) {
          if (H.ak) akaneAttack(); else dealDamage(st.damage, 'phys'); if (H.hero === 'sans') markSoul();   // пассивка Sans срабатывает и от обычной атаки
          if (H.hero === 'kasha') emit({ e: 'zbfx', kind: 'shot', id: 1, tx: D.pos.x, tz: D.pos.z, n: 0, side: H.swing.side }); else emit({ e: 'autohit', tx: D.pos.x, tz: D.pos.z, bone: ranged, side: H.swing.side });
        }
      }
      if (H.swing.t >= H.swing.end) { H.swing = null; if (!H.order) setAnim('Idle'); }
    } else if (H.order) {
      const atk = H.order.type !== 'move';
      const tx = atk ? D.pos.x : H.order.pt.x, tz = atk ? D.pos.z : H.order.pt.z;
      const stopDist = H.order.type === 'cast' ? castRangeOf(AB()[H.order.key]) * U * 0.9 + D.radius : atk ? reach + D.radius : 0.05;
      let dx = tx - H.pos.x, dz = tz - H.pos.z, d = Math.hypot(dx, dz);
      if (atk && H.order.type === 'attack' && H.ak && H.skill.q && H.skill.w && s.t < H.ak.huntEnd && H.attackCd <= 0 && d > stopDist && d - D.radius <= AB().q.cleaveRange[H.skill.q - 1] * U) {   // Hunt: рывок к цели (мишень = вражеский герой)
        const from = { ...H.pos }, kk = (reach * 0.85 + D.radius) / d; H.pos.x = tx - dx * kk; H.pos.z = tz - dz * kk; H.path = null; faceTo(tx, tz);
        emit({ e: 'akfx', kind: 'blink', id: 1, fx: from.x, fz: from.z, x: H.pos.x, z: H.pos.z }); H.huntSwing = true; dx = tx - H.pos.x; dz = tz - H.pos.z; d = Math.hypot(dx, dz);
      }
      if (d > stopDist) {
        // Идём по точкам найденного пути
        while (H.path && H.path.length > 1 && Math.hypot(H.path[0].x - H.pos.x, H.path[0].z - H.pos.z) < 0.08) H.path.shift();
        const wp = H.path && H.path.length ? H.path[0] : { x: tx, z: tz };
        const wx = wp.x - H.pos.x, wz = wp.z - H.pos.z, wd = Math.hypot(wx, wz);
        const lastLeg = !H.path || H.path.length <= 1;
        if (!atk && lastLeg && wd < 0.08) { H.order = null; H.path = null; setAnim('Idle'); }
        faceTo(wp.x, wp.z);
        let step = Math.min(st.ms * U * dt, wd);
        if (lastLeg) step = Math.min(step, d - stopDist);
        if (wd > 1e-6) { H.pos.x += (wx / wd) * step; H.pos.z += (wz / wd) * step; }
        if (H.order) setAnim('Walk');
      } else if (H.order.type === 'move') {
        H.order = null; H.path = null; setAnim('Idle');
      } else if (H.order.type === 'cast') {
        const key = H.order.key; H.order = null; H.path = null;
        cast(key, { fromOrder: true });
      } else {
        faceTo(tx, tz);
        if (H.attackCd <= 0) {
          H.attackCd = st.attackTime;
          const len = Math.min(0.7, st.attackTime * 0.85);
          H.atkSide = ranged ? 1 - (H.atkSide || 0) : 0;
          H.swing = { t: 0, hit: false, point: H.huntSwing ? 0.04 : len * 0.45, end: len, side: H.atkSide, guar: !!H.huntSwing }; H.huntSwing = false;
          setAnim('Attack');
          emit({ e: 'swing', len, side: H.swing.side });
        } else setAnim('Idle');
      }
    } else setAnim('Idle');

    // Столкновения с деревьями, камнями и мишенью
    for (const o of obstacles) {
      if (o.cut) continue;   // срубленное дерево не мешает
      const dx = H.pos.x - o.x, dz = H.pos.z - o.z, d = Math.hypot(dx, dz), min = o.r + HERO_R;
      if (d < min && d > 1e-4) { H.pos.x = o.x + (dx / d) * min; H.pos.z = o.z + (dz / d) * min; }
    }
    H.pos.x = clamp(H.pos.x, -ARENA, ARENA);
    H.pos.z = clamp(H.pos.z, -ARENA, ARENA);
  }

  // Снимок состояния для клиента + накопленные события (эффекты, всплывающие числа). Забирает события.
  function snapshot() {
    const out = {
      type: 'snap', t: s.t,
      hero: { hero: H.hero, level: H.level, pos: { ...H.pos }, facing: H.facing, hp: H.hp, mana: H.mana, cd: { ...H.cd },
        stanceEnd: H.stanceEnd, stanceDur: H.stanceDur, auto: !!s.auto, itemBuff: { ...(H.itemBuff || {}) }, itemCd: Object.fromEntries(Object.entries(H.itemCd || {}).map(([k, v]) => [k, Math.max(0, v - s.t)])), skill: { ...H.skill }, attr: H.attr, anim: H.anim, ak: H.ak ? { ...H.ak } : null },
      dummy: { hp: D.hp, maxHp: D.maxHp, stunEnd: D.stunEnd, stunDur: D.stunDur, total: D.total, last: D.last,
        debuffs: D.debuffs.map(d => ({ ...d })), events: D.events.map(e => ({ ...e })) },
      inv: s.inv.map(i => (i ? { ...i } : null)), gold: s.gold, cut: s.cut, ev
    };
    ev = [];
    return out;
  }
  return { command, tick, snapshot, obstacles };
}
