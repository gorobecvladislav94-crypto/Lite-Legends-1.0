// Окно крафта: показывает, из чего собирается предмет и куда он входит (компоненты → стрелка → результат).
// Общий для игрового магазина (shop-ui.js) и экрана закупа (buyphase.js). Данные берёт из shared/data.js (RECIPES), ничего не меняет.
// Оформлено как инвентарь: тёмные слоты 88:64 с коричнево-золотой рамкой, панель с градиентом.
import { getItem, getRecipe, usedIn, SHOP } from '../shared/data.js';
import { missingFor } from '../shared/rules.js';

const CSS = '.cr-box{margin-top:8px;padding:8px;background:linear-gradient(#141a22,#0b0e13);border:2px solid #3a2f22;border-radius:10px;color:#e6edf3;font-size:13px}' +
  '.cr-title{font-weight:800;color:#ffd678;font-size:15px;margin-bottom:6px}' +
  '.cr-row{display:flex;align-items:center;gap:5px;margin-bottom:6px;flex-wrap:nowrap;overflow:hidden}' +
  '.cr-slot{position:relative;flex:1 1 0;min-width:0;max-width:78px;aspect-ratio:88/64;background:#05070a;border:2px solid #4a3f2c;border-radius:6px;box-shadow:inset 0 0 10px #000;overflow:hidden;cursor:pointer}' +
  '.cr-slot img{width:100%;height:100%;object-fit:cover;display:block}.cr-slot.own{border-color:#4cae5a;box-shadow:0 0 8px rgba(76,174,90,.6),inset 0 0 10px #000}' +
  '.cr-slot.sel{border-color:#ffd678}.cr-slot .pr{position:absolute;right:2px;bottom:1px;font-size:11px;font-weight:800;color:#ffd678;text-shadow:0 0 3px #000,0 0 3px #000}' +
  '.cr-op{flex:none;color:#c9a85c;font-weight:900;font-size:16px}.cr-arrow{flex:none;color:#ffd678;font-size:22px;font-weight:900;padding:0 2px;text-shadow:0 0 8px rgba(255,214,120,.5)}' +
  '.cr-note{color:#9aa7b5;font-size:12px}.cr-note b{color:#ffd678}.cr-hd{color:#9aa7b5;font-size:12px;margin:2px 0 4px}' +
  '#g-shop{height:auto!important;max-height:96vh;width:420px}#g-shop .sh-body{display:block!important;overflow:visible!important;flex:none!important;min-height:0;padding:8px 12px!important}.sh-item{padding:4px!important}.sh-item>img{width:72px!important;height:52px!important;flex:none}.sh-info b{font-size:15px!important}.sh-info>span{font-size:12px!important}#bp .it>img{width:58px!important;height:42px!important;object-fit:cover;flex:none}#bp .it{padding:5px!important;margin-bottom:5px!important}#bp .col{overflow-x:hidden}' +
  '#sh-items{display:flex;flex-direction:column;gap:6px}#sh-items .sh-item.sel,#bp .it.sel{border-color:#ffd678}' +
  '#sh-craft{padding:0 12px 12px}';
let injected = false;
export function injectCraftCss() { if (injected) return; injected = true; const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st); }

const slot = (id, inv, sel) => {
  const it = getItem(id), own = inv && inv.some(i => i && i.id === id);
  return '<div class="cr-slot' + (own ? ' own' : '') + (sel ? ' sel' : '') + '" data-id="' + id + '" title="' + it.name.toUpperCase() + ' — ' + it.price + ' зол. Клик — купить (докупится всё недостающее)' + (own ? ' · есть в рюкзаке' : '') + '"><img src="/icons/' + id + '.png"><span class="pr">' + it.price + '</span></div>';
};
function recipeRow(r, inv, selId) {
  return '<div class="cr-row">' + r.needs.map(id => slot(id, inv, id === selId)).join('<span class="cr-op">+</span>') + '<span class="cr-arrow">➜</span>' + slot(r.result, inv, r.result === selId) + '</div>';
}
// HTML окна крафта для предмета id (null → подсказка). inv — рюкзак игрока (зелёная рамка у компонентов, которые уже есть).
export function craftHtml(id, inv) {
  const it = id && getItem(id);
  if (!it) return '<div class="cr-box"><div class="cr-title">Крафт</div><div class="cr-note">ЛКМ по предмету в магазине — показать, из чего он собирается. Клик по предмету в окне крафта — купить его вместе со всем недостающим.</div></div>';
  const own = getRecipe(id), up = usedIn(id);
  let h = '<div class="cr-box"><div class="cr-title">Крафт: ' + it.name.toUpperCase() + '</div>';
  if (own) {
    const m = missingFor(inv || [], id);
    h += '<div class="cr-hd">Собирается из:</div>' + recipeRow(own, inv, id) +
      '<div class="cr-note">' + (m.missing.length ? 'Докупить: <b><img class="gold-ic" src="/icons/gold.svg" alt=""> ' + m.cost + '</b> (клик по предмету в этом окне — купить всё недостающее, оно сразу соберётся)' : 'Все компоненты уже в рюкзаке — предмет соберётся сам.') + '</div>';
  }
  if (up.length) h += '<div class="cr-hd">Входит в:</div>' + up.map(r => recipeRow(r, inv, id)).join('');
  if (!own && !up.length) h += '<div class="cr-note">Этот предмет не участвует в крафте.</div>';
  return h + '</div>';
};
// Клик по слоту внутри окна крафта выбирает этот предмет (ходить по цепочке рецептов)
export function bindCraft(box, onSelect) { box.querySelectorAll('.cr-slot').forEach(d => d.addEventListener('click', () => onSelect(d.dataset.id))); }
export const defaultCraftId = () => (SHOP.find(i => getRecipe(i.id)) || {}).id || null;
