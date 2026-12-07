// Магазин и инвентарь (только отображение; покупка/продажа идут через команды).
import { SHOP, SHOP_CATS, SELL_FULL_PRICE_SEC, RECIPES, getItem, itemDesc, activeText, itemInfoHtml, costCornerHtml } from '../shared/data.js';
import { sellValue, missingFor } from '../shared/rules.js';
import { binds, keyLabel } from './config.js';
import { craftHtml, bindCraft, injectCraftCss, defaultCraftId } from './craft-ui.js';
import { $, nowSec } from './util.js';

export function createShopUi(G) {
  const tipEl = $('g-tip');
  let tipTimer = 0;
  const hideTip = () => { clearTimeout(tipTimer); tipEl.style.display = 'none'; };

  injectCraftCss();
  let lastAt = null, sel = defaultCraftId();   // предмет, для которого открыто окно крафта (ЛКМ в магазине)
  let tab = SHOP_CATS[0].id;   // выбранный раздел магазина
  const isActive = it => { const d = it && getItem(it.id); return !!(d && (d.active || d.tp)); };
  const allSlots = () => [...document.querySelectorAll('.g-inv-slot'), ...document.querySelectorAll('.g-pack-slot')];   // 0–5 — активные, 6–8 — ранец (предметы там не работают)
  function renderInv() {
    allSlots().forEach((el, i) => {
      const it = G.inv[i];
      el.innerHTML = it ? '<img src="/icons/' + it.id + '.png">' + costCornerHtml(getItem(it.id)) + (i < 6 && isActive(it) ? '<span class="ik">' + keyLabel(binds['item' + i]) + '</span><div class="icd"></div>' : '') : '';
    });
    $('gold-amt').textContent = G.gold;
  }
  function renderShop() {   // ЛКМ — окно крафта, ПКМ — купить (у составных докупается недостающее)
    const tabsHtml = '<div class="sh-tabs">' + SHOP_CATS.map(c => '<button type="button" data-tab="' + c.id + '" class="' + (c.id === tab ? 'on' : '') + '">' + c.name + '</button>').join('') + '</div>';
    $('sh-items').innerHTML = tabsHtml + '<div style="font-size:12px;margin-bottom:2px;' + (G.atFountain ? 'opacity:.7' : 'color:#ff9a6a') + '">' + (G.atFountain ? 'ЛКМ — крафт, ПКМ — купить' : '⚠ Покупка только у фонтана (в углу за троном)') + '</div>' + SHOP.map((it, i) => it.cat !== tab ? '' :
      '<div class="sh-item' + (it.id === sel ? ' sel' : '') + '" data-i="' + i + '" style="cursor:context-menu"><img src="/icons/' + it.id + '.png">' + costCornerHtml(it) + '<div class="sh-info"><b class="itn">' + it.name + '</b>' + itemInfoHtml(it) + '<span class="pr"><img class="gold-ic" src="/icons/gold.svg" alt=""> ' + it.price + '</span></div></div>').join('');
    $('sh-items').querySelectorAll('.sh-tabs button').forEach(b => b.addEventListener('click', () => { tab = b.dataset.tab; renderShop(); }));
    $('sh-items').querySelectorAll('.sh-item').forEach(d => {
      d.addEventListener('contextmenu', e => { e.preventDefault(); G.dispatch({ type: 'buy', index: Number(d.dataset.i) }); });
      d.addEventListener('click', () => { sel = SHOP[d.dataset.i].id; renderShop(); });
    });
    const box = $('sh-craft'); box.innerHTML = craftHtml(sel, G.inv);
    bindCraft(box, id => { sel = id; G.dispatch({ type: 'buy', index: SHOP.findIndex(i => i.id === id) }); renderShop(); });   // клик в окне крафта — купить (с недостающими компонентами)
    refreshShopBtns();
  }
  function afford(it) { const m = missingFor(G.inv, it.id); return !!G.atFountain && m.missing.length && G.gold >= m.cost; }
  function refreshShopBtns() {
    $('sh-items').querySelectorAll('.sh-item').forEach(d => { d.style.opacity = afford(SHOP[d.dataset.i]) ? '1' : '.45'; });
  }
  // Всплывающая подсказка предмета и продажа правой кнопкой
  function showTip(i, el) {
    const it = G.inv[i]; if (!it) return;
    const d = getItem(it.id), act = d && d.tp ? '<span class="pr">Телепорт: клавиша ' + keyLabel(binds.tp) + ' (в точку под курсором) или кнопка справа от предметов</span>' : d && d.active ? '<span class="pr">' + (i < 6 ? 'Клавиша ' + keyLabel(binds['item' + i]) : 'В ранце активка не работает') + '</span>' : '';   // описание активки с индикацией (КД, мана, здоровье…) — тот же блок, что в магазине
    const age = nowSec() - it.boughtAt, full = age < SELL_FULL_PRICE_SEC, r = el.getBoundingClientRect();
    tipEl.innerHTML = '<b class="itn">' + it.name + '</b>' + itemInfoHtml(d || it, true) + act + '<span class="pr">Цена: ' + it.price + '</span>' +
      '<span>ПКМ — продать за ' + (full ? sellValue(it, nowSec()) + ' (полная цена ещё ' + Math.ceil(SELL_FULL_PRICE_SEC - age) + ' с)' : sellValue(it, nowSec())) + '</span>';
    tipEl.style.left = (r.left + r.width / 2) + 'px'; tipEl.style.top = (r.top - 8) + 'px'; tipEl.style.display = 'block';
  }
  // Меню предмета по ПКМ: «Продать» или «Крафты» (нет крафтов — сообщение поверх экрана)
  let menuEl = null;
  const closeMenu = () => { if (menuEl) { menuEl.remove(); menuEl = null; } };
  function say(t) { let h = $('g-hint'); if (!h) { h = document.createElement('div'); h.id = 'g-hint'; (G.ui || document.body).appendChild(h); } h.textContent = t; h.style.display = ''; clearTimeout(say.t); say.t = setTimeout(() => { h.style.display = 'none'; }, 2200); }
  function openMenu(i, x, y) {
    closeMenu(); const it = G.inv[i]; if (!it) return;
    menuEl = document.createElement('div'); menuEl.id = 'g-itmenu'; menuEl.innerHTML = '<button type="button" data-a="sell">Продать</button><button type="button" data-a="craft">Крафты</button>';
    menuEl.style.left = Math.min(x, innerWidth - 170) + 'px'; menuEl.style.top = Math.max(8, y - 80) + 'px'; document.body.appendChild(menuEl);
    menuEl.addEventListener('mousedown', e => e.stopPropagation()); menuEl.addEventListener('contextmenu', e => e.preventDefault());
    menuEl.addEventListener('click', e => {
      const a = e.target.dataset && e.target.dataset.a; if (!a) return; closeMenu();
      if (a === 'sell') { G.dispatch({ type: 'sell', slot: i }); return; }
      const has = RECIPES.some(r => r.result === it.id || r.needs.includes(it.id));
      if (!has) { say('У этого предмета нет крафтов'); return; }
      sel = it.id; const d = getItem(it.id); if (d && d.cat) tab = d.cat; $('g-shop').classList.add('open'); renderShop();
    });
  }
  document.addEventListener('mousedown', e => { if (menuEl && !menuEl.contains(e.target)) closeMenu(); }, true);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeMenu(); });
  allSlots().forEach((el, i) => {
    el.dataset.s = i;
    el.addEventListener('mouseenter', () => { clearTimeout(tipTimer); tipTimer = setTimeout(() => showTip(i, el), 350); });
    el.addEventListener('mouseleave', hideTip);
    el.addEventListener('contextmenu', e => { e.preventDefault(); hideTip(); if (G.inv[i]) openMenu(i, e.clientX, e.clientY); });   // ПКМ: выбор — продать / показать крафты
    // перетаскивание: зажать ЛКМ на предмете и отпустить на другом слоте (или в ранце — там предмет неактивен)
    el.addEventListener('mousedown', e => {
      if (e.button !== 0 || !G.inv[i]) return; hideTip(); e.preventDefault();
      const gh = $('g-dragghost') || Object.assign(document.createElement('img'), { id: 'g-dragghost' }); if (!gh.parentNode) document.body.appendChild(gh);
      gh.src = '/icons/' + G.inv[i].id + '.png'; gh.style.display = 'block';
      const mv = ev => { gh.style.left = (ev.clientX - 38) + 'px'; gh.style.top = (ev.clientY - 27) + 'px'; allSlots().forEach(s => s.classList.toggle('drop', s !== el && s === ev.target.closest('.g-inv-slot,.g-pack-slot'))); };
      const up = ev => {
        document.removeEventListener('mousemove', mv); document.removeEventListener('mouseup', up); gh.style.display = 'none'; allSlots().forEach(s => s.classList.remove('drop'));
        const to = ev.target.closest && ev.target.closest('.g-inv-slot,.g-pack-slot');
        if (to && to !== el) G.dispatch({ type: 'swap', a: i, b: Number(to.dataset.s) });
      };
      document.addEventListener('mousemove', mv); document.addEventListener('mouseup', up); mv(e);
    });
  });
  $('g-gold').addEventListener('click', () => $('g-shop').classList.toggle('open'));
  $('sh-close').addEventListener('click', () => $('g-shop').classList.remove('open'));

  renderInv(); renderShop();
  return {
    tick(t) {
      if (G.atFountain !== lastAt) { lastAt = G.atFountain; renderShop(); }   // каждый кадр: перезарядка активок на слотах рюкзака
      allSlots().forEach((el, i) => {
        const it = G.inv[i], cd = el.querySelector('.icd'); el.classList.toggle('brk', !!(it && G.hero.pasOff && G.hero.pasOff[it.id] > t)); if (!cd) return;
        const left = it ? ((G.itemCdEnd && G.itemCdEnd[it.id]) || 0) - t : 0;
        cd.style.display = left > 0 ? 'flex' : 'none'; if (left > 0) cd.textContent = left >= 10 ? Math.ceil(left) : left.toFixed(1);
      });
    },
    render() { renderInv(); renderShop(); },
    refreshGold() { $('gold-amt').textContent = G.gold; refreshShopBtns(); }
  };
}
