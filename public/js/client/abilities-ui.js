// Панель способностей: слоты, значки «+», всплывающие подсказки с таблицей уровней.
import { abilOf, KEYS, SKILL_MAX, skillMax, ATTR_MAX, reqHeroLevel, getHero } from '../shared/data.js';
import { canLearn, canAttr } from '../shared/rules.js';
import { binds, keyLabel } from './config.js';
import { $, syncDelay } from './util.js';
import * as THREE from 'three';
import { U } from '../shared/constants.js';

// Строка эффекта способности для таблицы по уровням
function effectStr(k, i, ABIL) {
  const ab = ABIL[k];
  if (ab.mini) return 'пассивно: мини-зомби каждые ' + ab.every + ' с при здоровье < ' + ab.hpPct + '%';
  if (ab.bites) return ab.bites + ' укусов × ' + ab.bite + ', взрыв ' + ab.dmg[i];
  if (ab.burnPct) return 'урон ' + ab.dmg[i] + ', ожог ' + ab.burnPct + '%/с × ' + ab.burnDur + ' с';
  if (ab.dotPct) return '−' + ab.armor + ' брони, замедление ' + ab.slow + '%, ' + ab.dotPct + '%/с × ' + ab.dur + ' с';
  if (ab.cleaveRange) return 'урон ' + ab.pct[i] + '% за целью, дальность ' + ab.cleaveRange[i];
  if (ab.ad) return '+' + ab.ad[i] + ' урон и скор. атаки, ' + ab.dur + ' с';
  if (ab.mres) return 'броня +' + ab.armor[i] + ', сопр. магии ' + ab.mres[i] + '%, ' + ab.dur + ' с';
  if (ab.cmult) return 'крит ' + ab.crit[i] + '% (×' + ab.cmult[i] / 100 + '), вампиризм ' + ab.vamp[i] + '%';
  if (ab.maxStacks) return ab.dur + ' с, +' + ab.asStack + '% скор. атаки за удар по герою (до ' + ab.maxStacks + '), +' + ab.critBonus + '% крит. урона';
  if (ab.passive) return ab.mult ? 'урон метки: уровень врага × ' + ab.mult[i] : 'броня и сила +' + ab.bonus[i];
  if (ab.manaPct && k === 'f') return 'телепорт в любую точку карты';
  if (ab.beamLen) return 'урон ' + ab.dmg[i] + '/с, 2 луча';
  if (ab.slow) return 'урон ' + ab.dmg[i] + '/с при движении, замедление ' + ab.slow[i] + '%';
  if (ab.side) return 'урон ' + ab.dmg[i] + '/с';
  if (k === 'r' && ab.armor) return 'броня +' + ab.armor[i] + ' на ' + ab.dur + ' с';
  return 'урон ' + ab.dmg[i] + (ab.stun ? ', стан ' + ab.stun[i] + ' с' : '');
}

// Радиус применения/действия способности (ед. Доты) для подсветки круга на земле при наведении на слот: [радиус дальности, радиус области]
function abilRanges(hero, k) {
  const ab = abilOf(hero)[k], lv = Math.max(1, hero.skill[k] || 1), i = lv - 1; let cast = 0, area = 0;
  if (ab.cleaveRange) cast = ab.cleaveRange[i];                                                // Akane Q: дальность Cleave
  else if (hero.hero === 'akane' && k === 'w') cast = abilOf(hero).q.cleaveRange[Math.max(1, hero.skill.q || 1) - 1];   // Akane W: дальность рывка = дальность Cleave
  else { const c = ab.castRange != null ? ab.castRange : ab.range; if (c >= 100 && c < 5000) cast = c; }
  if (typeof ab.radius === 'number') area = ab.radius;
  return [cast, area];
}

export function createAbilityUi(G) {
  // Круги радиуса: белёсый — дальность применения, красный — область действия; показываются вокруг героя, пока курсор на слоте способности
  let hoverKey = null, rings = null;
  function mkRing(c) {   // только белый контур, без заливки
    const g = new THREE.Group();
    const edge = new THREE.Mesh(new THREE.RingGeometry(0.985, 1, 96), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.95, depthWrite: false, side: THREE.DoubleSide }));
    edge.rotation.x = -Math.PI / 2; g.add(edge); g.visible = false; g.position.y = 0.09; G.scene.add(g); return g;
  }
  function updateRings() {
    if (!rings) { if (!hoverKey) return; rings = { cast: mkRing(0xffffff), area: mkRing(0xffffff) }; }
    if (hoverKey && !(document.querySelector('#g-abil .g-slotwrap:hover'))) hoverKey = null;   // курсор ушёл со слота — круг сразу исчезает
    const [cast, area] = hoverKey && G.hero && G.hero.alive !== false ? abilRanges(G.hero, hoverKey) : [0, 0];
    for (const [g, r] of [[rings.cast, cast], [rings.area, area]]) {
      g.visible = r > 0; if (r > 0) { g.position.x = G.hero.pos.x; g.position.z = G.hero.pos.z; g.scale.set(r * U, 1, r * U); }
    }
  }
  // Подсказка: перезарядка и мана на всех уровнях вкачки (текущий уровень подсвечен)
  function tipHtml(k) {
    const ab = abilOf(G.hero)[k], cur = G.hero.skill[k];
    let rows = '';
    for (let n = 1; n <= skillMax(G.hero, k); n++) {
      const i = n - 1;
      rows += '<tr class="' + (n === cur ? 'cur' : n > cur ? 'off' : '') + '"><td>' + n + '</td><td>' + reqHeroLevel(k, n) + '</td><td>' +
        (ab.cd ? ab.cd[i] + ' с' : '—') + '</td><td>' + (ab.manaPct ? ab.manaPct[i] + '%' : ab.mana ? ab.mana[i] : '—') + '</td><td>' + effectStr(k, i, abilOf(G.hero)) + '</td></tr>';
    }
    return '<b>' + ab.title + '</b>' + (ab.dtype === 'magic' ? '<br><span style="color:#4da3ff;font-weight:700">Магический урон</span>' : '') + '<br>' + ab.desc +
      '<table><tr><th>Ур.</th><th>С героя</th><th>КД</th><th>Мана</th><th>Эффект</th></tr>' + rows + '</table>';
  }

  function renderStatic() {
    const { hero } = G;
    const box = $('g-abil');
    box.innerHTML = '';
    KEYS.forEach(k => {
      if (!abilOf(hero)[k]) return;   // у героя может не быть слота (у Kasha нет R)
      const ab = abilOf(hero)[k], lv = hero.skill[k], i = Math.max(0, lv - 1);
      const wrap = document.createElement('div');
      wrap.className = 'g-slotwrap' + (ab.ult ? ' ult' : '');
      const plus = document.createElement('button');
      plus.type = 'button'; plus.className = 'g-plus'; plus.textContent = '+'; syncDelay(plus);
      plus.style.visibility = canLearn(hero, k) ? 'visible' : 'hidden';
      plus.addEventListener('click', e => { e.stopPropagation(); G.dispatch({ type: 'learn', key: k }); });
      const el = document.createElement('div');
      el.className = 'g-slot' + (ab.ult ? ' ult' : '') + (lv === 0 ? ' locked' : '');
      el.dataset.key = k;
      el.innerHTML = '<img src="/icons/' + ab.icon + '.png" draggable="false">' + (ab.passive ? '' : '<span class="key">' + keyLabel(binds[k]) + '</span>') +
        '<span class="lvl">' + (lv ? 'ур. ' + lv : '') + '</span>' +
        (lv && ab.manaPct ? '<span class="cost">' + ab.manaPct[i] + '%</span>' : lv && ab.mana && ab.mana[i] ? '<span class="cost">' + ab.mana[i] + '</span>' : '') +
        '<div class="cd"></div>';
      el.addEventListener('click', () => G.input.pressAbility(k));
      const tip = document.createElement('div');
      tip.className = 'tip'; tip.innerHTML = tipHtml(k);
      wrap.append(plus, el, tip);
      wrap.addEventListener('mouseenter', () => { hoverKey = k; });
      wrap.addEventListener('mouseleave', () => { if (hoverKey === k) hoverKey = null; });
      box.appendChild(wrap);
    });
    // Врождённая способность героя: небольшой значок справа от способностей, описание — в подсказке (текст из data.js / админ-панели)
    const inn = getHero(hero.hero).innate;
    if (inn) {
      const wrap = document.createElement('div'); wrap.className = 'g-slotwrap g-innate';
      const el = document.createElement('div'); el.className = 'g-slot g-innate-slot';
      el.innerHTML = '<img src="/icons/' + inn.icon + '.png" draggable="false">' + (hero.ak ? '<span class="stk">' + hero.ak.kills + '</span>' : '');   // у Akane на значке врождёнки — число стаков Blood Harvest
      const tip = document.createElement('div'); tip.className = 'tip';
      tip.innerHTML = '<b>' + inn.name + '</b><br><span style="color:#ffd678;font-weight:700">Врождённая способность</span><br>' + inn.desc;
      wrap.append(el, tip); box.appendChild(wrap);
    }
    // Кнопка «+2 к осн. атрибуту» над портретом
    const ab = $('g-attrup');
    ab.style.visibility = canAttr(hero) ? 'visible' : 'hidden';
    ab.title = 'Основной атрибут: ' + ({ str: 'Сила', agi: 'Ловкость', int: 'Интеллект' })[getHero(hero.hero).base.primary] + '. Улучшено ' + hero.attr + ' из ' + ATTR_MAX + ' раз';
  }

  // Каждый кадр: перезарядки, «нет маны», подсветка стойки
  function updateSlots(t) {
    updateRings();
    const stk = document.querySelector('#g-abil .g-innate-slot .stk'); if (stk && G.hero && G.hero.ak) stk.textContent = G.hero.ak.kills;
    const { hero } = G;
    document.querySelectorAll('.g-slot').forEach(el => {
      const k = el.dataset.key; if (!k) return;   // значок врождёнки без ключа
      const ab = abilOf(hero)[k]; if (!ab) return; const lv = hero.skill[k];
      const cdEl = el.querySelector('.cd');
      const cd = ab.passive ? 0 : hero.cd[k];
      cdEl.style.display = cd > 0 ? 'flex' : 'none';
      if (cd > 0) cdEl.textContent = cd >= 10 ? Math.ceil(cd) : cd.toFixed(1);
      const cost = lv && ab.manaPct ? hero.maxMana * ab.manaPct[lv - 1] / 100 : ab.mana && lv ? ab.mana[lv - 1] : 0;
      el.classList.toggle('nomana', !!lv && hero.mana < cost);
      const ak = hero.ak; el.classList.toggle('active', (k === 'r' && t < hero.stanceEnd) || !!(ak && ((k === 'q' && ak.cleave) || (k === 'w' && t < ak.huntEnd) || (k === 'e' && t < ak.resolveEnd) || (k === 'f' && t < ak.frenzyEnd))));
    });
  }
  renderStatic();
  syncDelay($('g-attrup'));
  return { renderStatic, updateSlots };
}
