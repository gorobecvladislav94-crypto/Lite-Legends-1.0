// Страница героя в меню строится из живых данных (shared/data.js + настройки админ-панели): название, описание, способности, врождёнка.
// Перекрывает захардкоженный список в app.js, чтобы правки из админ-панели и из кода были видны и в меню.
import { getHero, heroList, KEYS } from './shared/data.js';

const esc = s => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const arr = a => (Array.isArray(a) ? a.join('/') : String(a));   // у Kasha часть значений — одно число, а не массив по уровням
function statsOf(k, ab) {   // строка характеристик способности из её данных (поля, которых нет у способности, пропускаются)
  const p = [];
  if (ab.range) p.push('Дальность ' + ab.range);
  if (ab.radius) p.push('Радиус ' + ab.radius);
  if (ab.dmg) p.push('Урон ' + arr(ab.dmg));
  if (ab.stun) p.push('Стан ' + arr(ab.stun) + ' с');
  if (ab.bonus) p.push('Броня и сила +' + arr(ab.bonus));
  if (ab.armor) p.push('Броня +' + arr(ab.armor) + (ab.dur ? ' · ' + ab.dur + ' с' : ''));
  if (Array.isArray(ab.mana) && ab.mana.some(x => x)) p.push('Мана ' + (ab.mana.every(x => x === ab.mana[0]) ? ab.mana[0] : arr(ab.mana)));
  if (ab.cd) p.push('КД ' + arr(ab.cd) + ' с');
  return p.join(' · ');
}
const typeOf = ab => (ab.toggle ? 'Переключаемая' : ab.passive ? 'Пассивная' : ab.ult ? 'Ультимейт' : 'Активная') + (ab.dtype === 'magic' ? ' · магический урон' : Array.isArray(ab.mana) && ab.mana.every(x => !x) ? ' · без маны' : '');

function render(id = window.menuHero || 'knight') {
  const h = getHero(id), box = document.getElementById('abilities'); if (!box) return;
  document.querySelectorAll('.hero-name').forEach(e => { e.textContent = h.name; });
  const desc = document.querySelector('.hero-desc'); if (desc && h.desc) desc.textContent = h.desc;
    box.innerHTML = '';
  const add = (icon, title, type, text, stats, cls) => {
    const el = document.createElement('div'); el.className = 'ability' + cls;
    el.innerHTML = '<img src="/icons/' + esc(icon) + '.png" alt="' + esc(title) + '" draggable="false"><div class="ability-tip"><b>' + esc(title) + '</b><span class="tip-type">' + type + '</span><span class="tip-desc">' + esc(text) + '</span>' + (stats ? '<i class="tip-stats">' + esc(stats) + '</i>' : '') + '</div>';
    box.appendChild(el);
  };
  KEYS.forEach(k => { const ab = h.abil[k]; if (!ab) return; try { add(ab.icon, ab.title, typeOf(ab), ab.desc, statsOf(k, ab), ab.ult ? ' ultimate' : ''); } catch (e) { console.warn('hero-page', k, e); add(ab.icon, ab.title, typeOf(ab), ab.desc, '', ''); } });
  if (h.innate) add(h.innate.icon, h.innate.name, 'Врождённая способность', h.innate.desc, '', ' innate');
}
// Плитки героев в списке: Knight уже есть в HTML, остальные создаются из реестра (клон плитки Knight)
const list = document.querySelector('.hero-list'), base = document.getElementById('hero-tile');
if (list && base) {
  base.dataset.hero = 'knight';
  for (const h of heroList()) {
    let t = list.querySelector('.hero-tile[data-hero="' + h.id + '"]');
    if (!t) { t = base.cloneNode(true); t.removeAttribute('id'); t.dataset.hero = h.id; t.querySelectorAll('[id]').forEach(e => e.removeAttribute('id')); t.querySelector('.hero-tile-art').classList.remove('icon-ready'); list.appendChild(t); }
    t.dataset.attr = h.base.primary; t.querySelector('.hero-tile-name').textContent = h.name; const im = t.querySelector('.hero-tile-icon'); if (im) im.alt = h.name;
  }
}
document.addEventListener('hero-select', e => render(e.detail.id));
render();
