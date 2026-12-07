// Интерфейс боя: разметка, полосы здоровья, рамки над юнитами, баффы, цифры урона.
import { hpTrail } from './util.js';
import * as THREE from 'three';
import { MAX_LEVEL, FOUNTAIN_REGEN } from '../shared/constants.js';
import { START_GOLD, abilOf, KEYS, SKILL_MAX, skillMax, getItem, getHero, itemInfoHtml } from '../shared/data.js';
import { freePoints, shieldTotals } from '../shared/rules.js';
import { INTRO_TIME } from '../shared/match.js';
import { createPortrait } from './portrait.js';
import { heroIconUrl } from './hero-icons.js';
import { $, fmt, nowSec } from './util.js';

let HERO = getHero(null).base;   // базовые параметры героя игрока (ставятся в createHud)
const DEB_NAMES = { sansdot: 'МЕТКА ДУШИ', burn: 'ПОДЖОГ', venom: 'ЯД', slow: 'ЗАМЕДЛЕНИЕ',  stun: 'ОГЛУШЕНИЕ', silence: 'БЕЗМОЛВИЕ', tp: 'ТЕЛЕПОРТ' };   // все статусы рисуются ОДИНАКОВО: белый текст с чёрной обводкой + полоска, убывающая справа налево

const GOLD_IC = '<img class="gold-ic" src="/icons/gold.svg" alt="">';   // нарисованная иконка золота (смайлик монеты на других ПК не показывается)
// Разметка боевого экрана (заполняет контейнер ui)
function markup(heroId) {
  const portraitSrc = heroIconUrl(heroId) || (document.getElementById('hero-tile-icon') || {}).src || '';
  return '<button id="g-exit" type="button">← В меню</button>' +
    '<div id="g-ping"></div><div id="g-top"><div class="tt" id="gt-l"></div><div id="gt-c"><div id="gt-row"><span class="k light" id="gt-kl">0</span><div id="g-timer">00:00</div><span class="k dark" id="gt-kd">0</span></div><div id="g-dn"></div></div><div class="tt" id="gt-r"></div></div>' +
    '<div id="g-help">ПКМ/ЛКМ: идти или атаковать · колесо: масштаб · клавиши и камера: ⚙ Настройки · Esc: меню</div>' +
    '<div id="g-dummy"><div class="t">Мишень · броня 0 · сопротивление магии 0%</div>' +
    '<div class="hpline"><i id="gd-hp"></i></div>' +
    '<div class="row"><span>HP <b id="gd-hptxt"></b></span><span>Последний удар <b id="gd-last">0</b></span></div>' +
    '<div class="row"><span>DPS (5 с) <b id="gd-dps">0</b></span><span>Всего урона <b id="gd-total">0</b></span></div>' +
    '<button id="gd-reset" type="button">Сбросить счётчик</button></div>' +
    '<button id="g-goldadd" type="button">+99999 ' + GOLD_IC + '</button>' +
    '<div id="g-levels"><div class="lv">Уровень<br><b id="gl-lv">1</b> / ' + MAX_LEVEL + '</div>' +
    '<div class="pts">Очков прокачки: <span id="gl-pts">1</span></div>' +
    '<button id="gl-up1" type="button">▲ +1 уровень</button>' +
    '<button id="gl-max" type="button">▲▲ Сразу ' + MAX_LEVEL + '</button>' +
    '<button id="gl-heal" type="button">♥ Восстановить HP/MP</button>' +
    '<button id="gl-reset" type="button">⟲ Сбросить прокачку</button></div>' +
    '<div id="g-bar"><div id="g-buffs"></div>' +
    '<button id="g-attrup" type="button"><span class="pl">+</span>+2 к осн. атрибуту</button><div id="g-pcol"><div id="g-portrait" style="background-image:url(' + portraitSrc + ')"><span id="gp-lv">1</span></div>' +
    '<div id="g-attrs"><div class="a str' + (HERO.primary === 'str' ? ' main' : '') + '"><span><i></i>Сила</span><b id="ga-str"></b></div>' +
    '<div class="a agi' + (HERO.primary === 'agi' ? ' main' : '') + '"><span><i></i>Ловкость</span><b id="ga-agi"></b></div>' +
    '<div class="a int' + (HERO.primary === 'int' ? ' main' : '') + '"><span><i></i>Интеллект</span><b id="ga-int"></b></div></div></div>' +
    '<div id="g-panel"><div id="g-name"><span>' + HERO.name + '</span><small id="gn-lv"></small></div>' +
    '<div><div class="g-bar2 hp"><i id="gb-hp"></i><span id="gb-hptxt"></span><em id="gb-hpreg"></em></div>' +
    '<div class="g-bar2 sh phys" id="gb-shpw"><i id="gb-shp"></i><span id="gb-shptxt"></span></div><div class="g-bar2 sh magic" id="gb-shmw"><i id="gb-shm"></i><span id="gb-shmtxt"></span></div>' +
    '<div class="g-bar2 mp"><i id="gb-mp"></i><span id="gb-mptxt"></span><em id="gb-mpreg"></em></div></div>' +
    '<div id="g-stats"></div><div id="g-abil"></div></div>' +
    '<div id="g-invwrap"><div id="g-invother">' + '<div class="g-oslot"></div>'.repeat(6) + '</div><div id="g-inv">' + '<div class="g-inv-slot"></div>'.repeat(6) + '</div>' +
    '<div id="g-pack">' + '<div class="g-pack-slot" title="Ранец: предметы здесь не работают (перетащи ЛКМ в основной слот)"></div>'.repeat(3) + '</div></div><button id="g-tp" type="button" title="Телепорт"></button></div>' +
    '<label id="g-auto" title="За героя играет бот среднего уровня. Выключи, чтобы снова управлять самому."><input type="checkbox" id="g-auto-cb"><span>Включить автопилот</span></label>' +
    '<div id="g-mini"><canvas id="g-minicv" width="256" height="256"></canvas></div>' +
    '<button id="g-gold" type="button">' + GOLD_IC + ' <b id="gold-amt">' + START_GOLD + '</b></button>' +
    '<div id="g-shop"><div class="sh-head"><span>Магазин</span><button id="sh-close" type="button">✕</button></div><div class="sh-body"><div id="sh-items"></div></div><div id="sh-craft"></div></div>' +
    '<button id="g-setbtn" type="button">⚙ Настройки</button>' +
    '<div id="g-set"><div class="sh-head"><span>Настройки · Управление</span><button id="g-set-close" type="button">✕</button></div><div id="g-set-body"></div></div>' +
    '<div id="g-tip"></div>';
}

export function createHud(G) {
  const { ui, root, camera } = G;
  HERO = getHero(G.hero && G.hero.hero).base; ui.innerHTML = markup(G.hero && G.hero.hero);
  const v3 = new THREE.Vector3();
  const floats = [];

  function makeFrame(name, enemy, withMana) {
    const el = document.createElement('div');
    el.className = 'g-float g-unit' + (enemy ? ' enemy' : '');
    el.innerHTML = '<div class="nm">' + name + '</div><div class="hp"><i class="tr"></i><i class="f"></i></div>' +
      (withMana ? '<div class="shb phys"><i></i></div><div class="shb magic"><i></i></div><div class="mp"><i></i></div>' : '') +
      '<div class="g-debuffs"></div>';
    ui.appendChild(el);
    return el;
  }
  const dummyFrame = makeFrame('Мишень', true, false);
  const heroFrame = makeFrame(HERO.name, false, true);

  // Перенос точки мира на экран
  function project(pos, el, yOff) {
    v3.set(pos.x, pos.y + yOff, pos.z).project(camera);
    const x = (v3.x * 0.5 + 0.5) * root.clientWidth, y = (-v3.y * 0.5 + 0.5) * root.clientHeight;
    el.style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px)';
  }

  function floatText(pos, text, color) {
    const el = document.createElement('div');
    el.className = 'g-float g-dmg';
    el.style.color = color; el.textContent = text;
    ui.appendChild(el);
    floats.push({ el, pos: pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.6, 2.4, 0)), t: 0 });
  }

  // Щиты (active.shield): жёлтая полоска — физический, фиолетовая — магический; видны только пока щит есть (sh = rules.js shieldTotals)
  function renderShieldBars(el, sh) {
    for (const k of ['phys', 'magic']) {
      const b = el.querySelector('.shb.' + k); if (!b) continue;
      const q = sh && sh[k], on = !!(q && q.hp > 0);
      b.style.display = on ? 'block' : 'none';
      if (on) b.firstChild.style.width = Math.max(0, Math.min(100, q.hp / q.max * 100)).toFixed(1) + '%';
    }
  }
  function setPanelShield(sh) {   // бары щита в нижней панели героя (под полосой ХП)
    for (const [k, w, i, tx] of [['phys', 'gb-shpw', 'gb-shp', 'gb-shptxt'], ['magic', 'gb-shmw', 'gb-shm', 'gb-shmtxt']]) {
      const q = sh && sh[k], on = !!(q && q.hp > 0);
      $(w).style.display = on ? 'block' : 'none';
      if (on) { $(i).style.width = Math.max(0, Math.min(100, q.hp / q.max * 100)).toFixed(1) + '%'; $(tx).textContent = (k === 'phys' ? 'Физ. щит ' : 'Маг. щит ') + fmt(q.hp) + ' / ' + fmt(q.max); }
    }
  }
  function renderUnitFrame(el, frac, mpFrac, debuffs, sh) {
    renderShieldBars(el, sh);
    el.querySelector('.hp i.f').style.width = (frac * 100).toFixed(1) + '%';
    { const n = performance.now(), dt = Math.min(0.1, (n - (el._tt || n)) / 1000); el._tt = n; el.querySelector('.hp i.tr').style.width = (Math.max(frac, hpTrail(el, frac, dt)) * 100).toFixed(1) + '%'; }   // белый след потери ХП
    const mp = el.querySelector('.mp i'); if (mp) mp.style.width = (mpFrac * 100).toFixed(1) + '%';
    const box = el.querySelector('.g-debuffs');
    if (box.childElementCount !== debuffs.length || debuffs.some((d, i) => box.children[i].dataset.id !== d.id)) {
      box.innerHTML = debuffs.map(d => '<div class="g-stunbar ' + d.id + '" data-id="' + d.id + '"><i></i><span>' + (DEB_NAMES[d.id] || d.id) + '</span></div>').join('');
    }
    debuffs.forEach((d, i) => { box.children[i].querySelector('i').style.width = (Math.max(0, Math.min(1, d.left / d.dur)) * 100).toFixed(1) + '%'; });
  }

  // Баффы героя: иконки внизу по центру над панелью, со временем действия (как в Доте)
  function renderBuffs(list) {
    const box = $('g-buffs');
    if (box.childElementCount !== list.length || list.some((d, i) => box.children[i].dataset.id !== d.id)) {
      box.innerHTML = list.map(d => '<div class="g-buff' + (d.tip ? ' inn' : '') + '" data-id="' + d.id + '"><img src="/icons/' + d.icon +
        '.png"><div class="sw"></div><span class="tm"></span>' + (d.tip ? '<div class="bt"></div>' : '') + '</div>').join('');
    }
    list.forEach((d, i) => {
      const el = box.children[i], left = Math.max(0, d.left);
      if (d.tip) {   // постоянная врождёнка: вместо таймера — число стаков, подсказка по наведению
        el.querySelector('.tm').textContent = d.stk; el.querySelector('.sw').style.background = 'none';
        const bt = el.querySelector('.bt'); if (el._tip !== d.tip) { el._tip = d.tip; bt.innerHTML = d.tip; } return;
      }
      const elapsed = 1 - left / d.dur;
      el.querySelector('.sw').style.background = 'conic-gradient(rgba(0,0,0,.65) 0deg ' + (elapsed * 360).toFixed(1) + 'deg, transparent ' + (elapsed * 360).toFixed(1) + 'deg)';
      el.querySelector('.tm').textContent = left >= 10 ? Math.ceil(left) : left.toFixed(1);
    });
  }

  // Выбрано чужое существо: та же нижняя панель показывает ЕГО (портрет, HP/мана, атрибуты, урон, броня, закуп), способности скрыты
  let portraitEm = null, portrait = null, ownBg = null;
  // Ранец выбранного существа: подсказка по наведению (название, описание, что даёт, цена) — как у своих предметов
  let otherItems = [], otherTipT = 0;
  (function bindOtherTips() {
    const tip = $('g-tip');
    [...$('g-invother').children].forEach((el, i) => {
      el.addEventListener('mouseenter', () => { clearTimeout(otherTipT); otherTipT = setTimeout(() => {
        const def = otherItems[i] ? getItem(otherItems[i]) : null; if (!def) return; const r = el.getBoundingClientRect();
        tip.innerHTML = '<b class="itn">' + def.name + '</b>' + itemInfoHtml(def) + '<span class="pr">Цена: ' + def.price + '</span>';
        tip.style.left = (r.left + r.width / 2) + 'px'; tip.style.top = (r.top - 8) + 'px'; tip.style.display = 'block'; }, 250); });
      el.addEventListener('mouseleave', () => { clearTimeout(otherTipT); tip.style.display = 'none'; });
    });
  })();
  // Способности СОЮЗНОГО героя (только значки и вложенные уровни, без кнопок): список берём из ABIL/KEYS, число способностей не зашито
  let allyAb = null;
  function renderAllyAb(s) {
    if (!allyAb) { allyAb = document.createElement('div'); allyAb.id = 'g-allyab'; const a = $('g-abil'); a.parentNode.insertBefore(allyAb, a.nextSibling); }
    const show = !!(s && s.hero), en = show && !s.ally;
    allyAb.style.display = show ? 'flex' : 'none'; if (!show) return;
    allyAb.classList.toggle('en', en);   // у врагов способности всегда серые, уровни скрыты
    allyAb.innerHTML = KEYS.filter(k => abilOf(s.heroId)[k]).map(k => '<div class="aa" title="' + abilOf(s.heroId)[k].title + '"><img src="icons/' + abilOf(s.heroId)[k].icon + '.png" alt="">' + (en ? '' : '<span>' + ((s.skill && s.skill[k]) || 0) + '/' + skillMax(s.heroId, k) + '</span>') + '</div>').join('');
    const inn = getHero(s.heroId).innate;   // врождённая способность справа от остальных (видна и у врагов); описание — по наведению
    if (inn) allyAb.insertAdjacentHTML('beforeend', '<div class="aa inn" title="' + (inn.name + ' — врождённая способность. ' + inn.desc).replace(/"/g, '&quot;') + '"><img src="icons/' + inn.icon + '.png" alt=""></div>');
  }
  function applySelected() {
    const s = G.tinfo ? G.tinfo.info() : null, bar = $('g-bar'), pt = $('g-portrait');
    renderAllyAb(s);
    bar.classList.toggle('other', !!s);
    if (!s) {
      bar.classList.remove('nonhero', 'nomana', 'ally-sel', 'enemy-sel'); pt.classList.remove('em');
      if (portraitEm) { portraitEm.remove(); portraitEm = null; }
      if (portrait) portrait.hide();
      if (ownBg !== null && pt.style.backgroundImage !== ownBg) pt.style.backgroundImage = ownBg;   // вернуть портрет своего героя
      $('g-name').firstChild.textContent = HERO.name; return;
    }
    if (ownBg === null) ownBg = pt.style.backgroundImage;
    bar.classList.toggle('nonhero', !s.hero); bar.classList.toggle('nomana', !s.mana);
    bar.classList.toggle('ally-sel', s.team === G.myTeam); bar.classList.toggle('enemy-sel', s.team !== G.myTeam);
    if (s.model) {   // 3D-портрет с Idle
      if (!portrait) portrait = createPortrait(pt);
      pt.classList.remove('em'); if (portraitEm) { portraitEm.remove(); portraitEm = null; }
      if (pt.style.backgroundImage !== 'none') pt.style.backgroundImage = 'none';
      portrait.show(s.model);
    } else {
      if (portrait) portrait.hide();
      pt.classList.add('em'); if (pt.style.backgroundImage !== 'none') pt.style.backgroundImage = 'none';
      if (!portraitEm) { portraitEm = document.createElement('b'); pt.insertBefore(portraitEm, pt.firstChild); }
      portraitEm.textContent = s.icon;
    }
    $('gp-lv').textContent = s.level;
    $('g-name').firstChild.textContent = s.name; $('gn-lv').textContent = s.sub;
    setPanelShield(null);
    $('gb-hp').style.width = (s.hp / s.maxHp * 100) + '%'; $('gb-hptxt').textContent = fmt(s.hp) + ' / ' + fmt(s.maxHp); $('gb-hpreg').textContent = '';
    if (s.mana) { $('gb-mp').style.width = (s.mana / s.maxMana * 100) + '%'; $('gb-mptxt').textContent = fmt(s.mana) + ' / ' + fmt(s.maxMana); } $('gb-mpreg').textContent = '';
    const a = s.st; $('ga-str').textContent = (a.str || 0).toFixed(1); $('ga-agi').textContent = (a.agi || 0).toFixed(1); $('ga-int').textContent = (a.int || 0).toFixed(1);
    $('g-stats').innerHTML = '<span>Урон <b>' + fmt(a.dmg || 0) + '</b></span><span>Скор. атаки <b>' + fmt(a.as || 0) + '</b></span><span>Броня <b>' + (a.armor || 0).toFixed(1) + '</b></span><span>Сопр. магии <b>' + (a.mr || 0).toFixed(1) + '%</b></span>' + (a.ms ? '<span>Скорость <b>' + fmt(a.ms) + '</b></span>' : '');
    otherItems = s.items || [];
    const sl = $('g-invother').children;
    for (let i = 0; i < sl.length; i++) {
      const id = otherItems[i] || null, def = id ? getItem(id) : null, key = id || '';
      if (sl[i].dataset.k !== key) { sl[i].dataset.k = key; sl[i].innerHTML = id ? '<img src="/icons/' + id + '.png" alt="">' : ''; }
    }
    $('gn-lv').title = 'Нажмите на портрет, чтобы вернуться к своему герою';
  }
  $('g-portrait').addEventListener('click', () => { if (G.tinfo) G.tinfo.clear(); });
  const autoCb = $('g-auto-cb'), autoTx = $('g-auto').querySelector('span');
  autoCb.addEventListener('change', () => { G.autoOn = autoCb.checked; G.dispatch({ type: 'autopilot', on: autoCb.checked }); });
  const deadEl = document.createElement('div'); deadEl.id = 'g-deadt'; $('g-portrait').appendChild(deadEl);   // таймер возрождения вместо портрета

  function update(dt) {
    const { hero, dummy, st } = G;
    const t = nowSec();
    // Мишень: DPS за последние 5 секунд
    dummy.events = dummy.events.filter(e => t - e.t <= 5);
    const first = dummy.events.length ? dummy.events[0].t : t;
    const window5 = Math.max(1, Math.min(5, t - first));
    const dps = dummy.events.reduce((s, e) => s + e.v, 0) / window5;
    $('gd-hp').style.width = (dummy.hp / dummy.maxHp * 100) + '%';
    $('gd-hptxt').textContent = fmt(dummy.hp) + ' / ' + fmt(dummy.maxHp);
    $('gd-last').textContent = fmt(dummy.last);
    $('gd-dps').textContent = fmt(dps);
    $('gd-total').textContent = fmt(dummy.total);

    // Панель героя
    $('gl-lv').textContent = hero.level; $('gp-lv').textContent = hero.level;
    $('gl-pts').textContent = freePoints(hero);
    $('gn-lv').textContent = 'Уровень ' + hero.level + ' · основной атрибут: ' + ({ str: 'Сила', agi: 'Ловкость', int: 'Интеллект' })[HERO.primary];
    $('gl-up1').disabled = $('gl-max').disabled = hero.level >= MAX_LEVEL;
    setPanelShield(shieldTotals(hero.itemBuff, t));
    $('gb-hp').style.width = (hero.hp / st.maxHp * 100) + '%';
    $('gb-mp').style.width = (hero.mana / st.maxMana * 100) + '%';
    $('gb-hptxt').textContent = fmt(hero.hp) + ' / ' + fmt(st.maxHp);
    $('gb-mptxt').textContent = fmt(hero.mana) + ' / ' + fmt(st.maxMana);
    $('ga-str').textContent = st.str.toFixed(1); $('ga-agi').textContent = st.agi.toFixed(1); $('ga-int').textContent = st.int.toFixed(1);
    const sec = Math.floor(G.gameTime), tm = Math.floor(sec / 60), ts = sec % 60;
    $('g-timer').textContent = G.pre > INTRO_TIME ? 'ЗАКУП 0:' + (Math.ceil(G.pre - INTRO_TIME) < 10 ? '0' : '') + Math.ceil(G.pre - INTRO_TIME) : G.pre > 0 ? 'СТАРТ' : G.matchMode && G.prep > 0 ? Math.floor(Math.ceil(G.prep) / 60) + ':' + (Math.ceil(G.prep) % 60 < 10 ? '0' : '') + (Math.ceil(G.prep) % 60) : (tm < 10 ? '0' : '') + tm + ':' + (ts < 10 ? '0' : '') + ts;
    { const fr = G.atFountain ? FOUNTAIN_REGEN : 0, he = $('gb-hpreg'), me = $('gb-mpreg');   // на фонтане показываем реген с учётом бафа фонтана (+5% от максимума в секунду)
      he.textContent = '+' + (st.hpRegen + st.maxHp * fr).toFixed(1); me.textContent = '+' + (st.manaRegen + st.maxMana * fr).toFixed(2);
      he.style.color = me.style.color = fr ? '#7dffa0' : ''; }
    $('g-stats').innerHTML =
      '<span>Урон <b>' + fmt(st.damage) + '</b></span><span>Скор. атаки <b>' + fmt(st.as) + '</b> (' + (1 / st.attackTime).toFixed(2) + '/с)</span>' +
      '<span>Броня <b>' + st.armor.toFixed(1) + '</b></span><span>Сопр. магии <b>' + st.mr.toFixed(1) + '%</b></span><span>Скорость <b>' + st.ms + '</b></span>' +
      '<span>Вамп. (физ) <b>' + fmt(st.lifesteal || 0) + '%</b></span><span>Вамп. (маг) <b>' + fmt(st.spellVamp || 0) + '%</b></span>' +
      '<span>Уклон. (физ) <b>' + fmt(st.physEvasion || 0) + '%</b></span><span>Уклон. (маг) <b>' + fmt(st.magEvasion || 0) + '%</b></span>' +
      '<span>Реген HP <b>' + st.hpRegen.toFixed(1) + '/с</b></span><span>Реген маны <b>' + st.manaRegen.toFixed(2) + '/с</b></span>' +
      (st.critChance ? '<span>Крит <b>' + fmt(st.critChance) + '% (×' + (st.critMult / 100).toFixed(2) + ')</b></span>' : '');

    applySelected();
    { const dead = hero.alive === false && !(G.tinfo && G.tinfo.info()); deadEl.style.display = dead ? 'flex' : 'none'; if (dead) deadEl.textContent = Math.max(0, Math.ceil(hero.respawnAt - t)); }
    if (autoCb.checked !== !!G.autoOn) autoCb.checked = !!G.autoOn;
    autoTx.textContent = G.autoOn ? 'Автопилот включён (снять галочку — выключить)' : 'Включить автопилот';
    if (portrait) portrait.update(dt);
    G.abilUi.updateSlots(t);
    if (G.shop && G.shop.tick) G.shop.tick(t);

    // Рамки над юнитами
    project(dummy.pos, dummyFrame, 3.4);
    { const dp = $('g-dummy'); if (dp && !G.matchMode) { v3.set(dummy.pos.x, dummy.pos.y + 5.0, dummy.pos.z).project(camera); dp.style.transform = 'translate(' + ((v3.x * 0.5 + 0.5) * root.clientWidth).toFixed(1) + 'px,' + ((-v3.y * 0.5 + 0.5) * root.clientHeight).toFixed(1) + 'px) translate(-50%,-100%)'; dp.style.display = G.dummySeen ? '' : 'none'; } }   // панель DPS висит над мишенью
    dummyFrame.style.display = G.dummySeen ? '' : 'none';
    renderUnitFrame(dummyFrame, dummy.hp / dummy.maxHp, 0,
      dummy.debuffs.map(d => ({ id: d.id, icon: d.icon, left: d.end - t, dur: d.dur })));
    project(hero.pos, heroFrame, 4.4);
    const buffs = t < hero.stanceEnd ? [{ id: 'stance', icon: 'defensive-stance', left: hero.stanceEnd - t, dur: hero.stanceDur, buff: true }] : [];
    for (const id in (hero.itemBuff || {})) { const b = hero.itemBuff[id]; if (t < b.end) buffs.push({ id: 'item_' + id, icon: id, left: b.end - t, dur: b.dur, buff: true }); }   // баффы активок предметов — тоже над панелью способностей
    if (hero.ak) {   // Akane: врождёнка Blood Harvest — иконка со стаками; по наведению — сколько бонусного урона дают добитые существа
      const inn = getHero(hero.hero).innate, pk = (inn && inn.pctPerKill) || 0.1, hb = getHero(hero.hero).base, baseDmg = hb.baseDamage + (st[hb.primary] || 0), bonus = baseDmg * hero.ak.kills * pk / 100;
      buffs.push({ id: 'ak_innate', icon: inn.icon, left: 1, dur: 1, buff: true, stk: hero.ak.kills,
        tip: '<b>' + inn.name + '</b><br><span style="color:#ffd678;font-weight:700">Врождённая способность</span><br>Стаков (добитых существ): <b>' + hero.ak.kills + '</b><br>Бонус: <b>+' + (hero.ak.kills * pk).toFixed(1) + '%</b> к базовому урону = <b>+' + bonus.toFixed(1) + ' урона</b><br><span style="color:#9aa">Базовый урон: ' + baseDmg.toFixed(1) + ' → ' + (baseDmg + bonus).toFixed(1) + ' (+0,1% за каждое убийство врага; не сбрасывается после смерти)</span>' });
    }
    if (hero.ak) for (const [k, key, icon] of [['w', 'huntEnd', 'akane_hunt'], ['e', 'resolveEnd', 'akane_crimson_resolve'], ['f', 'frenzyEnd', 'akane_red_frenzy']]) {   // Akane: Hunt / Crimson Resolve / Red Frenzy — баффы над панелью
      const dur = abilOf(hero)[k].dur; if (t < hero.ak[key]) buffs.push({ id: 'ak_' + k, icon, left: hero.ak[key] - t, dur, buff: true });
    }
    renderUnitFrame(heroFrame, hero.hp / st.maxHp, hero.mana / st.maxMana, (hero.debuffs || []).filter(d => DEB_NAMES[d.id] && d.end > t).map(d => ({ id: d.id, icon: d.icon, left: d.end - t, dur: d.dur })), shieldTotals(hero.itemBuff, t));
    renderBuffs(buffs);
    // Чёрные черточки на полосе здоровья: каждые 300 хп
    const p = 300 / st.maxHp * 100, hpEl = heroFrame.querySelector('.hp');
    hpEl.classList.toggle('seg-on', p >= 1.2); hpEl.style.setProperty('--seg', p + '%');

    // Цифры урона
    for (let i = floats.length - 1; i >= 0; i--) {
      const f = floats[i]; f.t += dt;
      f.pos.y += dt * 1.2;
      project(f.pos, f.el, 0);
      f.el.style.opacity = String(Math.max(0, 1 - f.t / 1.1));
      if (f.t > 1.1) { f.el.remove(); floats.splice(i, 1); }
    }
  }
  // Рамка над чужим героем (как над своим: имя, HP с чёрными делениями по 300, мана, дебаффы)
  function remoteFrame(name, enemy) {
    const el = makeFrame(name, enemy, true);
    return {
      update(pos, show, hp, maxHp, mana, maxMana, debuffs, sh) {
        el.style.display = show ? '' : 'none';
        if (!show) return;
        project(pos, el, 4.4);
        renderUnitFrame(el, hp / maxHp, mana / maxMana, debuffs.filter(d => DEB_NAMES[d.id]).map(d => ({ id: d.id, icon: d.icon, left: d.end - nowSec(), dur: d.dur })), sh);
        const p = 300 / maxHp * 100, hpEl = el.querySelector('.hp');
        hpEl.classList.toggle('seg-on', p >= 1.2); hpEl.style.setProperty('--seg', p + '%');
      },
      setName(n) { const nm = el.querySelector('.nm, .name'); if (nm) nm.textContent = n; },
      remove() { el.remove(); }
    };
  }
  return { floatText, update, remoteFrame };
}
