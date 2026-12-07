// Экран закупа — продолжение выбора героев (как в Доте): сверху таймер 30 с и команды, по центру 3D-модель выбранного героя,
// слева описание и способности, справа магазин, снизу инвентарь и золото. Виден, пока G.pre > INTRO_TIME; потом идёт заставка.
import { SHOP, SHOP_CATS, KEYS, RECIPES, getItem, getHero, itemDesc, itemInfoHtml, costCornerHtml } from '../shared/data.js';
import { missingFor } from '../shared/rules.js';
import { craftHtml, bindCraft, injectCraftCss, defaultCraftId } from './craft-ui.js';
import { heroIconUrl } from './hero-icons.js';
import { INTRO_TIME } from '../shared/match.js';
import { createPortrait } from './portrait.js';

const CSS = '#bp{position:absolute;inset:0;z-index:70;display:flex;flex-direction:column;background:radial-gradient(ellipse at 50% 40%,#1b2634,#0a0e14 75%);color:#e6edf3;font-family:inherit}' +
  '#bp .top{display:flex;align-items:stretch;gap:12px;padding:12px 16px;background:#111827;border-bottom:1px solid #1f2937}' +
  '#bp .tm{flex:1;display:flex;gap:8px}#bp .sl{flex:1;min-width:0;height:128px;flex-direction:column;gap:2px;border-radius:8px;background:#161b22;border:2px solid #222b36;display:flex;align-items:center;justify-content:center;font-size:12px;padding:4px;text-align:center}' +
  '#bp .tm.l .sl{border-color:#2f6b34}#bp .tm.d .sl{border-color:#7a2f2d}#bp .sl.me{box-shadow:0 0 0 2px #f5c542}' +
  '#bp .clk{width:150px;text-align:center}#bp .clk .t{font-size:38px;font-weight:800;color:#ffd678}#bp .clk .l{font-size:12px;opacity:.7}' +
  '#bp .mid{flex:1;display:flex;gap:16px;padding:14px 20px;min-height:0}' +
  '#bp .col{width:330px;overflow:auto;background:rgba(17,24,39,.8);border:1px solid #2a3544;border-radius:10px;padding:12px}' +
  '#bp .col h3{margin:0 0 8px;font-size:18px}#bp .ab{display:flex;gap:10px;margin-bottom:10px;font-size:13px}#bp .ab img{width:60px;height:60px;border-radius:8px;border:1px solid #3a4658}' +
  '#bp .ab b{display:block;font-size:14px}#bp .ab span{opacity:.75}#bp .ab i{font-style:normal;color:#9ad;font-size:12px}' +
  '#bp .ctr{flex:1;position:relative;display:flex;align-items:center;justify-content:center;min-width:0}#bp .ph{position:relative;height:100%;aspect-ratio:1;max-width:100%}' +
  '#bp .nm{position:absolute;left:0;right:0;bottom:6px;text-align:center;font-size:26px;font-weight:800;text-shadow:0 0 12px #000;pointer-events:none}' +
  '#bp .it{display:flex;gap:10px;align-items:center;padding:8px;margin-bottom:8px;background:#161b22;border:1px solid #2a3544;border-radius:8px;font-size:13px}' +
  '#bp .it>img{width:72px;height:72px;border-radius:8px;flex:none}#bp .sl img{width:84px;height:84px;object-fit:cover;border-radius:8px}#bp .it .in{flex:1}#bp .it b{display:block}#bp .it .pr{color:#ffd678}' +
  '#bp .it button{padding:6px 12px;border:0;border-radius:6px;background:#f5c542;color:#111;font-weight:700;cursor:pointer}#bp .it button:disabled{background:#3a4350;color:#888;cursor:default}' +
  '#bp .bot{display:flex;align-items:center;justify-content:center;gap:16px;padding:12px;background:#111827;border-top:1px solid #1f2937}' +
  '#bp .inv{display:flex;gap:8px}#bp .iv{width:76px;height:76px;border-radius:8px;background:#161b22;border:2px solid #2a3544;display:flex;align-items:center;justify-content:center}#bp .iv img{width:70px;height:70px;border-radius:6px}' +
  '#bp .gd{font-size:22px;font-weight:800;color:#ffd678;min-width:110px}#bp .hn{font-size:12px;opacity:.6;max-width:260px}';

export function createBuyPhase(G, players) {
  const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
  const el = document.createElement('div'); el.id = 'bp'; el.dataset.keep = '1';
  const team = t => '<div class="tm ' + t[0] + '">' + players.filter(p => p.team === t).map(p => '<div class="sl' + (p.me || (p === players[0] && !players.some(x => x.me)) ? ' me' : '') + '">' + (heroIconUrl(p.hero) ? '<img src="' + heroIconUrl(p.hero) + '">' : '') + getHero(p.hero).name + ' · ' + p.name + '</div>').join('') + '</div>';
  const myP = players.find(p => p.me) || players[0], hd = getHero(myP && myP.hero), h = Object.assign({ name: hd.name }, hd.base), ABIL = hd.abil;
  const abils = KEYS.filter(k => ABIL[k]).map(k => { const a = ABIL[k]; return '<div class="ab"><img src="/icons/' + a.icon + '.png"><div><b>' + a.title + ' <i>[' + k.toUpperCase() + ']' + (a.passive ? ' пассивная' : a.ult ? ' ультимейт' : '') + '</i></b>' + (a.dtype === 'magic' ? '<span style="color:#4da3ff;font-weight:700">Магический урон</span>' : '') + '<span>' + a.desc + '</span></div></div>'; }).join('');
  el.innerHTML = '<div class="top">' + team('light') + '<div class="clk"><div class="t" id="bp-t">30</div><div class="l">Закуп предметов</div></div>' + team('dark') + '</div>' +
    '<div class="mid"><div class="col"><h3>' + h.name + '</h3><div class="ab"><span>Основной атрибут: ' + ({ str: 'сила', agi: 'ловкость', int: 'интеллект' })[h.primary] + '. Сила ' + h.base.str + ' (+' + h.gain.str + '), ловкость ' + h.base.agi + ' (+' + h.gain.agi + '), интеллект ' + h.base.int + ' (+' + h.gain.int + '). Урон ' + h.baseDamage + ', скорость ' + h.ms + '.</span></div>' + abils + '</div>' +
    '<div class="ctr"><div class="ph" id="bp-ph"></div><div class="nm">' + h.name + '</div></div>' +
    '<div class="col"><h3>Магазин</h3><div style="font-size:12px;opacity:.7;margin-bottom:8px">ЛКМ — окно крафта, ПКМ — купить; клик по предмету в окне крафта покупает всё недостающее. Покупки — только у фонтана</div><div id="bp-shop"></div><div id="bp-craft"></div></div></div>' +
    '<div class="bot"><div class="inv" id="bp-inv"></div><div class="gd" id="bp-gold"></div><div class="hn">ПКМ по предмету в инвентаре — продать. Модель можно вращать мышью. Когда таймер дойдёт до нуля, начнётся заставка и бой.</div></div>';
  (document.getElementById('game') || document.body).appendChild(el);
  const $ = id => el.querySelector('#' + id);
  const portrait = createPortrait($('bp-ph'), { size: Math.min(2048, Math.round(Math.max(900, window.innerHeight * 1.2 * Math.min(2, window.devicePixelRatio || 1)))), rotate: true }); portrait.show(hd.model);
  injectCraftCss();
  let sig = '', visible = true, tab = SHOP_CATS[0].id, sel = defaultCraftId();
  const afford = it => { const m = missingFor(G.inv, it.id); return !!G.atFountain && m.missing.length > 0 && G.gold >= m.cost; };

  // Меню предмета по ПКМ: «Продать» или «Крафты» (нет крафтов — сообщение поверх экрана)
  let menuEl = null;
  const closeMenu = () => { if (menuEl) { menuEl.remove(); menuEl = null; } };
  function say(t) { let h = document.getElementById('g-hint'); if (!h) { h = document.createElement('div'); h.id = 'g-hint'; document.body.appendChild(h); } h.textContent = t; h.style.display = ''; clearTimeout(say.t); say.t = setTimeout(() => { h.style.display = 'none'; }, 2200); }
  function openMenu(i, x, y) {
    closeMenu(); const it = G.inv[i]; if (!it) return;
    menuEl = document.createElement('div'); menuEl.id = 'g-itmenu'; menuEl.innerHTML = '<button type="button" data-a="sell">Продать</button><button type="button" data-a="craft">Крафты</button>';
    menuEl.style.left = Math.min(x, innerWidth - 170) + 'px'; menuEl.style.top = Math.max(8, y - 90) + 'px'; document.body.appendChild(menuEl);
    menuEl.addEventListener('mousedown', e => e.stopPropagation()); menuEl.addEventListener('contextmenu', e => e.preventDefault());
    menuEl.addEventListener('click', e => {
      const a = e.target.dataset && e.target.dataset.a; if (!a) return; closeMenu();
      if (a === 'sell') { G.dispatch({ type: 'sell', slot: i }); return; }
      if (!RECIPES.some(r => r.result === it.id || r.needs.includes(it.id))) { say('У этого предмета нет крафтов'); return; }
      sel = it.id; const d = getItem(it.id); if (d && d.cat) tab = d.cat; render();
    });
  }
  const onDocDown = e => { if (menuEl && !menuEl.contains(e.target)) closeMenu(); };
  document.addEventListener('mousedown', onDocDown, true);

  function render() {
    $('bp-gold').innerHTML = '<img class="gold-ic" src="/icons/gold.svg" alt=""> ' + G.gold;
    const tabsHtml = '<div class="sh-tabs">' + SHOP_CATS.map(c => '<button type="button" data-tab="' + c.id + '" class="' + (c.id === tab ? 'on' : '') + '">' + c.name + '</button>').join('') + '</div>';
    $('bp-shop').innerHTML = tabsHtml + SHOP.map((it, i) => it.cat !== tab ? '' : '<div class="it'  + (it.id === sel ? ' sel' : '') + '" data-i="' + i + '" style="cursor:context-menu"><img src="/icons/' + it.id + '.png">' + costCornerHtml(it) + '<div class="in"><b class="itn">' + it.name + '</b>' + itemInfoHtml(it) + '<div class="pr"><img class="gold-ic" src="/icons/gold.svg" alt=""> ' + it.price + '</div></div></div>').join('');
    $('bp-shop').querySelectorAll('.sh-tabs button').forEach(b => b.addEventListener('click', () => { tab = b.dataset.tab; render(); }));
    $('bp-shop').querySelectorAll('.it').forEach(d => {
      const i = Number(d.dataset.i);
      d.title = 'ЛКМ — крафт, ПКМ — купить'; d.style.opacity = afford(SHOP[i]) ? '1' : '.45';
      d.addEventListener('contextmenu', e => { e.preventDefault(); G.dispatch({ type: 'buy', index: i }); });
      d.addEventListener('click', () => { sel = SHOP[i].id; render(); });
    });
    $('bp-craft').innerHTML = craftHtml(sel, G.inv); bindCraft($('bp-craft'), id => { sel = id; G.dispatch({ type: 'buy', index: SHOP.findIndex(i => i.id === id) }); render(); });
    $('bp-inv').innerHTML = G.inv.map((it, i) => '<div class="iv" data-s="' + i + '" style="position:relative">' + (it ? '<img src="/icons/' + it.id + '.png" title="' + it.name.toUpperCase() + '">' + costCornerHtml(getItem(it.id)) : '') + '</div>').join('');
    $('bp-inv').querySelectorAll('.iv').forEach(d => d.addEventListener('contextmenu', e => { e.preventDefault(); const i = Number(d.dataset.s); if (G.inv[i]) openMenu(i, e.clientX, e.clientY); }));   // ПКМ: выбор — продать / крафты
  }
  return {
    get active() { return visible; },
    update(dt) {
      const on = G.matchMode && G.pre > INTRO_TIME;
      if (on !== visible) { visible = on; el.style.display = on ? 'flex' : 'none'; }
      if (!on) return;
      $('bp-t').textContent = Math.max(0, Math.ceil(G.pre - INTRO_TIME));
      const s = G.gold + '|' + G.inv.map(i => i ? i.id : '-').join(',') + '|' + sel + '|' + (G.atFountain ? 1 : 0);
      if (s !== sig) { sig = s; render(); }
      portrait.update(dt);
    },
    dispose() { closeMenu(); document.removeEventListener('mousedown', onDocDown, true); portrait.dispose(); el.remove(); st.remove(); }
  };
}
