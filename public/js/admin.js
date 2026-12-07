import { mapHtml, mapInit } from './admin-map.js';
// Админ-панель (меню → Главная). Доступ по id аккаунта (ADMIN_IDS / data/admin.json → admins); пока админов нет — по запасному коду ADMIN_CODE.
// Панель строится из ЖИВЫХ данных игры (shared/data.js): новый герой, способность или поле в коде появляются здесь сами.
// Сохраняются только отличия от значений в коде — на сервере (data/admin.json); применяются в игре у всех (data.js applyAdminConfig).
import { CREATURES, HEROES, DEFAULTS, SHOP, SHOP_CATS, RECIPES, BONUS_KEYS, BREAK_SRC, bonusText, getItem, heroList, applyAdminConfig, resetToDefaults } from './shared/data.js';

const LBL = {
  name: 'Название', primary: 'Основной атрибут', base: 'Стартовые атрибуты', gain: 'Прирост за уровень', str: 'Сила', agi: 'Ловкость', int: 'Интеллект',
  baseHp: 'Базовое HP', baseMana: 'Базовая мана', baseDamage: 'Базовый урон', bat: 'Время атаки (BAT)', ms: 'Скорость движения', attackRange: 'Дальность атаки', baseArmor: 'Базовая броня', baseMR: 'Сопротивление магии, %', scale: 'Размер модели',
  title: 'Название', desc: 'Описание', dmg: 'Урон по уровням', mana: 'Мана по уровням', cd: 'Перезарядка по уровням, с', stun: 'Оглушение по уровням, с', bonus: 'Бонус по уровням', armor: 'Броня по уровням',
  dtype: 'Тип урона', dur: 'Длительность, с', range: 'Длина области', castRange: 'Дальность применения (на цель / точку)', angle: 'Угол, °', radius: 'Радиус', pct: 'Процент, %',
  model: 'Модель героя (.glb)', icon: 'Иконка', file: 'Свой звук (файл)', ai: 'Использовать звук ИИ (встроенный синтез)'
};
const SKIP = new Set(['id']);                                      // служебные поля не показываем
const UPKIND = { icon: 'icon', model: 'model', file: 'audio' };   // поля-файлы: ключ → тип загрузки
const TEXT = new Set(['name', 'title', 'desc']);                  // строки, которые можно править
const esc = s => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const getP = (o, p) => p.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
const setP = (o, p, v) => { const ks = p.split('.'); ks.slice(0, -1).forEach(k => { o = o[k] = o[k] || {}; }); o[ks[ks.length - 1]] = v; };
const GNOTE = '__global';   // ключ главного комментария в NOTES / data/admin.json → notes
let NOTES = {}, HISTORY = [];   // сообщения нейросети к предметам { id: текст } (хранятся на сервере в data/admin.json → notes, в игру не попадают)
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const TOP = { voice: 'Звуки героя', base: 'Базовые параметры', innate: 'Врождённая способность', abil: 'Способности', sounds: 'Звуки способностей' };
const legend = (path, key) => (path === '' ? TOP[key] : path === 'abil' ? 'Способность ' + key.toUpperCase() : path === 'sounds' ? 'Звук способности ' + key.toUpperCase() : LBL[key]) || key;
// Поле-файл: текущее имя + выбор файла (иконка → PNG из любой картинки, модель .glb, звук mp3/ogg/wav) и предпросмотр
const upWidget = (key, p, v) => '<div class="ad-f wide ad-up"><span>' + (LBL[key] || key) + '</span><div class="ad-uprow">' +
  (key === 'icon' ? '<img class="ad-prev" src="/icons/' + esc(v) + '.png" alt="">' : '') +
  '<input type="text" readonly data-p="' + p + '" data-t="s" value="' + esc(v) + '">' +
  '<input type="file" data-up="' + UPKIND[key] + '" accept="' + (key === 'icon' ? 'image/*' : key === 'model' ? '.glb' : 'audio/*') + '">' +
  (key === 'file' ? '<button type="button" data-play="1">▶</button>' : '') + '<button type="button" data-clear="1">По умолчанию</button></div></div>';
// Поля одного объекта (рекурсивно). path — «base.gain», по нему поле читается и пишется.
function fields(obj, path) {
  let h = '';
  for (const key of Object.keys(obj)) {
    const v = obj[key], p = path ? path + '.' + key : key, l = LBL[key] || key;
    if (SKIP.has(key) || (path === 'base' && key === 'name')) continue;
    if (/^abil\./.test(path) && key === 'area') { h += '<div class="ad-f wide ad-note">Область применения: ' + (v === 'cone' ? 'конус (длина и угол)' : v === 'circle' ? 'круг (радиус)' : esc(v)) + ' — метку ставит нейросеть</div>'; continue; }
    if (/^abil\./.test(path) && !obj.area && (key === 'radius' || key === 'angle' || key === 'range')) continue;   // радиус/угол/длина — только у способностей с областью
    if (key === 'dtype' && /^abil\./.test(path)) { if (v !== 'none') h += '<label class="ad-f">Тип урона<select data-p="' + p + '" data-t="sel">' + [['magic', 'Магический'], ['phys', 'Физический'], ['pure', 'Чистый']].map(([k, n]) => '<option value="' + k + '"' + (v === k ? ' selected' : '') + '>' + n + '</option>').join('') + '</select></label>'; continue; }
    if (UPKIND[key] && typeof v === 'string') h += upWidget(key, p, v);
    else if (typeof v === 'boolean') h += '<label class="ad-f ad-chk"><input type="checkbox" data-p="' + p + '" data-t="b"' + (v ? ' checked' : '') + '> ' + l + '</label>';
    else if (key === 'primary') h += '<label class="ad-f">' + l + '<select data-p="' + p + '" data-t="sel">' + [['str', 'Сила'], ['agi', 'Ловкость'], ['int', 'Интеллект']].map(([k, n]) => '<option value="' + k + '"' + (v === k ? ' selected' : '') + '>' + n + '</option>').join('') + '</select></label>';
    else if (typeof v === 'number') h += '<label class="ad-f">' + l + '<input type="number" step="any" data-p="' + p + '" data-t="n" value="' + v + '"></label>';
    else if (Array.isArray(v) && v.every(x => typeof x === 'number')) h += '<label class="ad-f">' + l + '<input type="text" data-p="' + p + '" data-t="a" value="' + v.join(', ') + '"></label>';
    else if (typeof v === 'string' && TEXT.has(key)) h += '<label class="ad-f wide">' + l + (key === 'desc' ? '<textarea rows="3" data-p="' + p + '" data-t="s">' + esc(v) + '</textarea>' : '<input type="text" data-p="' + p + '" data-t="s" value="' + esc(v) + '">') + '</label>';
    else if (v && typeof v === 'object' && !Array.isArray(v)) { const inner = fields(v, p); if (inner) h += '<fieldset class="ad-set"><legend>' + legend(path, key) + '</legend>' + inner + '</fieldset>'; }
  }
  return h;
}

function heroCard(h) {
  const vrow = (k, v) => '<div class="ad-f wide ad-up ad-vrow"><div class="ad-uprow"><input type="text" readonly data-p="voice.' + k + '" data-t="s" value="' + esc(v) + '"><input type="file" data-up="audio" accept="audio/*"><button type="button" data-play="1">▶</button><button type="button" data-vdel="1">Удалить</button></div></div>';
  const voice = '<fieldset class="ad-set ad-voice"><legend>Звуки героя</legend><p class="ad-note">Реплики при приказе идти/атаковать. Файлов можно сколько угодно; один и тот же файл звучит не чаще раза в 15 с, подряд одинаковые не повторяются (если файлов больше одного).</p>' + (h.voice || []).map((v, i) => vrow(i, v)).join('') + '<div class="ad-row"><button type="button" data-vadd="1">+ Добавить звук</button></div></fieldset>';
  window.__vrow = vrow;
  const notes = String(NOTES['hero:' + h.id] || '').split('\n---\n').filter(x => x.trim());
  const noteRow = t => '<div class="ad-hnrow"><textarea rows="2" data-hnote="1" placeholder="Например: добавь герою новую пассивку / поменяй модель атаки…">' + esc(t) + '</textarea><button type="button" data-hndel="1" title="Удалить комментарий">✖</button></div>';
  window.__hnrow = noteRow;
  const hnotes = '<fieldset class="ad-set ad-hnotes"><legend>Комментарии для нейросети</legend><p class="ad-note">Что нужно сделать с этим героем (нейросеть выполнит в следующем запросе и очистит). Комментариев можно добавлять сколько угодно; приложите data/admin.json.</p>' + (notes.length ? notes : ['']).map(noteRow).join('') + '<div class="ad-row"><button type="button" data-hnadd="1">+ Добавить комментарий</button></div></fieldset>';
  const body = hnotes + fields({ name: h.name, desc: h.desc || '', model: h.model || '' }, '') + voice + fields({ base: h.base, innate: h.innate || {}, sounds: h.sounds || {}, abil: h.abil || {} }, '');
  return '<details class="ad-hero" data-h="' + h.id + '"><summary>' + esc(h.name) + ' <small>(' + h.id + ')</small></summary>' + body +
    '<div class="ad-row"><button type="button" class="ad-reset" data-reset="' + h.id + '">Сбросить героя к значениям из кода</button></div></details>';
}

// Собирает значения полей карточки героя и оставляет только отличия от кода
function collect(card, id, errs) {
  const cur = {};
  card.querySelectorAll('[data-p]').forEach(el => {
    const p = el.dataset.p, t = el.dataset.t; let v;
    if (t === 'n') { v = Number(el.value); if (el.value === '' || !Number.isFinite(v)) { errs.push(p); return; } }
    else if (t === 'a') { v = el.value.split(',').map(x => x.trim()).filter(x => x !== '').map(Number); const n = (getP(DEFAULTS.heroes[id], p) || []).length; if (v.length !== n || v.some(x => !Number.isFinite(x))) { errs.push(p + ' (нужно ' + n + ' чисел через запятую)'); return; } }
    else if (t === 'b') v = el.checked;
    else v = el.value;
    setP(cur, p, v);
  });
  if (card.querySelector('.ad-voice')) cur.voice = Object.keys(cur.voice || {}).sort((x, y) => x - y).map(k => cur.voice[k]).filter(Boolean);
  const diff = (c, d) => {
    if (Array.isArray(c) || typeof c !== 'object') return same(c, d) ? undefined : c;
    const o = {}; for (const k of Object.keys(c)) { const x = diff(c[k], d ? d[k] : undefined); if (x !== undefined && !(typeof x === 'object' && !Array.isArray(x) && !Object.keys(x).length)) o[k] = x; }
    return Object.keys(o).length ? o : undefined;
  };
  return diff(cur, DEFAULTS.heroes[id]);
}

// Любая картинка → PNG не больше max px по большей стороне (иконки в игре — PNG; иконки предметов 352×256)
async function toPng(file, max = 256) {
  const bmp = await createImageBitmap(file), k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return await new Promise(res => c.toBlob(res, 'image/png'));
}

// ===== ПРЕДМЕТЫ И КРАФТЫ =====
const canon = v => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map(q => [q, x[q]])) : x));
const ITEM_KEYS = ['name', 'price', 'desc', 'cat', 'bonus', 'active', 'pasBreak', 'passives'];
const pickItem = it => Object.fromEntries(ITEM_KEYS.filter(k => k in it).map(k => [k, it[k]]));
const ID_RE = /^[a-z0-9_-]{2,40}$/;
const imgTag = id => '<img class="ad-prev" src="/icons/' + esc(id) + '.png" alt="">';
const bonusGrid = (pre, b) => '<div class="ad-bgrid">' + BONUS_KEYS.map(([k, n, u]) => '<label class="ad-f">' + n + (u ? ' <small>(' + u + ')</small>' : '') + '<input type="number" step="any" data-f="' + pre + k + '" value="' + (b && b[k] ? b[k] : '') + '" placeholder="нет"></label>').join('') + '</div>';
const fld = (k, l, v, type, extra) => '<label class="ad-f">' + l + '<input type="' + (type || 'text') + '"' + (type === 'number' ? ' step="any"' : '') + ' data-f="' + k + '" value="' + esc(v == null ? '' : v) + '"' + (extra || '') + '></label>';

const fromChecks = (pre, list) => '<div class="ad-sub">' + BREAK_SRC.map(([k, n]) => '<label class="ad-f ad-chk"><input type="checkbox" data-f="' + pre + k + '"' + ((list || []).includes(k) ? ' checked' : '') + '> от ' + n + '</label>').join('') + '</div>';
function itemCard(it) {
  const def = DEFAULTS.items[it.id], tp = !!it.tp, a = it.active, ab = a || { name: '', cd: 30, dur: 5, bonus: {} };
  const badge = !def ? '<span class="ad-badge new">новый</span>' : canon(pickItem(it)) !== canon(def) ? '<span class="ad-badge">изменён</span>' : '';
  return '<details class="ad-item" data-id="' + it.id + '" data-new="' + (def ? '0' : '1') + '"><summary>' + imgTag(it.id) + ' <b>' + esc(it.name) + '</b> <small>(' + it.id + ') · <img class="gold-ic" src="/icons/gold.svg" alt=""> ' + it.price + '</small> ' + badge + (NOTES[it.id] ? ' <span class="ad-badge new">есть сообщение для нейросети</span>' : '') + '</summary>' +
    '<div class="ad-f wide ad-up"><span>Иконка (PNG, ~352×256; любая картинка сожмётся сама). Файл сохраняется как /icons/' + it.id + '.png</span><div class="ad-uprow">' + imgTag(it.id) + '<input type="file" data-upitem="' + it.id + '" accept="image/*"></div></div>' +
    '<div class="ad-grid">' + fld('name', 'Название', it.name) + fld('price', 'Цена', it.price, 'number') +
    '<label class="ad-f">Раздел магазина<select data-f="cat">' + SHOP_CATS.map(c => '<option value="' + c.id + '"' + (it.cat === c.id ? ' selected' : '') + '>' + c.name + '</option>').join('') + '</select></label></div>' +
    '<p class="ad-note">Если предмет — результат крафта из панели («Крафты»), его цена = сумма цен компонентов (пересчитывается при сохранении).</p>' +
    '<label class="ad-f wide">Описание (серый мелкий текст в рамке под характеристиками; цифры бонусов сюда писать не нужно)<textarea rows="2" data-f="desc">' + esc(it.desc || '') + '</textarea></label>' +
    (tp ? '<p class="ad-note">Особый предмет (телепорт): характеристики и действие заданы кодом — здесь правятся название, цена, раздел, описание и иконка.</p>' :
      '<fieldset class="ad-set"><legend>Пассивные характеристики (пусто = нет бонуса)</legend>' + bonusGrid('b.', it.bonus) + '<p class="ad-note">Характеристики выводятся в игре сами: белым текстом сверху у всех предметов.</p>' +
        '<label class="ad-f ad-chk"><input type="checkbox" data-f="pas.brk"' + (it.pasBreak ? ' checked' : '') + '> Пассивки слетают при получении урона (бонусы временно отключаются)</label>' + fromChecks('pas.from.', it.pasBreak && it.pasBreak.from) +
        fld('pas.time', 'На сколько секунд отключаются (пусто = 3)', it.pasBreak && it.pasBreak.time ? it.pasBreak.time : '', 'number') + '</fieldset>' +
        '<fieldset class="ad-set"><legend>Пассивные способности (несколько, по одной на строку)</legend><label class="ad-f wide">Формат строки: Название | описание | КД, с | мана (КД и мана необязательны; они показываются справа сверху в карточке предмета)<textarea rows="3" data-f="pas.list">' + esc((it.passives || []).map(p => [p.name, p.desc || '', p.cd || '', p.mana || ''].join(' | ')).join('\n')) + '</textarea></label></fieldset>' +
      '<label class="ad-f ad-chk"><input type="checkbox" data-f="hasAct"' + (a ? ' checked' : '') + '> Есть активка</label>' +
      '<div class="ad-actbox' + (a ? '' : ' hidden') + '"><div class="ad-grid">' + fld('a.name', 'Название активки', ab.name) + fld('a.cd', 'Перезарядка, с', ab.cd, 'number') + fld('a.mana', 'Расход маны (пусто = без маны)', ab.mana || '', 'number') + fld('a.hpCost', 'Расход здоровья (пусто = без)', ab.hpCost || '', 'number') + fld('a.dur', 'Длительность баффа, с', ab.dur, 'number') + '</div>' +
      '<fieldset class="ad-set"><legend>Бонусы баффа на время действия</legend>' + bonusGrid('ab.', ab.bonus) + '</fieldset>' +
      '<fieldset class="ad-set ad-shield"><legend>Щит при использовании (пусто или 0 = без щита)</legend><div class="ad-grid">' + fld('a.shPhys', '🟡 ХП физического щита (жёлтый бар)', (ab.shield && ab.shield.phys) || '', 'number') + fld('a.shMagic', '🟣 ХП магического щита (фиолетовый бар)', (ab.shield && ab.shield.magic) || '', 'number') + '</div>' +
        '<p class="ad-note">Щит действует столько секунд, сколько указано в «Длительность баффа». Физический щит поглощает физический урон (после брони), магический — магический (после сопротивления), чистый урон щиты не берут. Если пробит или время вышло — исчезает. Можно задать оба сразу; ХП щита и бонусы баффа (+ХП и т.п.) независимы. Полоска щита рисуется под ХП героя и в панели героя сама.</p></fieldset>' +
      '<div class="ad-flags"><label class="ad-f ad-chk"><input type="checkbox" data-f="a.oneUse"' + (ab.oneUse ? ' checked' : '') + '> Разовое использование (предмет исчезает после применения)</label>' +
      '<label class="ad-f ad-chk"><input type="checkbox" data-f="a.allyUse"' + (ab.allyUse ? ' checked' : '') + '> Можно применять на союзников (навести курсор на союзного героя и нажать клавишу; без галочки — только на себя)</label>' +
      '<label class="ad-f ad-chk"><input type="checkbox" data-f="a.chop"' + (ab.chop ? ' checked' : '') + '> Срабатывает только после рубки дерева (герой подходит к ближайшему дереву, рубит его, и только потом активка)</label>' +
      '<div class="ad-grid">' + fld('a.chopTime', 'Время рубки дерева, с (0 = мгновенно; пусто = стандартное 2.2)', ab.chopTime === undefined ? '' : ab.chopTime, 'number') + '</div>' +
       '<label class="ad-f ad-chk"><input type="checkbox" data-f="a.breakOnDmg"' + (ab.breakOnDmg ? ' checked' : '') + '> Бафф слетает при получении урона</label>' + fromChecks('a.from.', ab.breakFrom) + '</div>' +
      '<label class="ad-f wide">Описание активной способности (пусто — соберётся из чисел; логика особых эффектов пишется в коде)<textarea rows="2" data-f="a.desc">' + esc(ab.desc || '') + '</textarea></label></div>') +
    '<label class="ad-f wide ad-note-ai">Сообщение для нейросети (в следующем запросе нейросеть выполнит это для предмета и очистит поле; приложите data/admin.json)<textarea rows="3" data-f="note" placeholder="Например: при применении добавь зелёный эффект исцеления вокруг героя">' + esc(NOTES[it.id] || '') + '</textarea></label>' +
    '<div class="ad-row">' + (def ? '<button type="button" class="ad-reset" data-itreset="' + it.id + '">Сбросить предмет к значениям из кода</button>' : '<button type="button" class="ad-reset" data-itdel="' + it.id + '">Удалить предмет</button>') + '</div></details>';
}
// Собирает предмет из полей карточки. Для предметов из кода возвращает только изменённые поля, для новых — все.
function collectItem(card, errs) {
  const id = card.dataset.id, isNew = card.dataset.new === '1', live = getItem(id) || {}, F = k => card.querySelector('[data-f="' + k + '"]');
  const num = (k, lbl, req) => { const el = F(k); if (!el) return undefined; const t = el.value.trim(); if (t === '') { if (req) errs.push(id + ': ' + lbl); return undefined; } const n = Number(t); if (!Number.isFinite(n)) { errs.push(id + ': ' + lbl); return undefined; } return n; };
  const bon = pre => { const o = {}; for (const [k, n] of BONUS_KEYS) { const el = F(pre + k); if (!el || el.value.trim() === '') continue; const v = Number(el.value); if (!Number.isFinite(v)) errs.push(id + ': ' + n); else if (v !== 0) o[k] = v; } return o; };
  const o = { name: F('name').value.trim(), price: num('price', 'цена', true), desc: F('desc').value, cat: F('cat').value };
  if (!o.name) errs.push(id + ': название');
  if (!live.tp) {
    o.bonus = bon('b.');
    const fromOf = pre => BREAK_SRC.map(x => x[0]).filter(k => F(pre + k) && F(pre + k).checked);
    if (F('pas.brk').checked) { const from = fromOf('pas.from.'); if (!from.length) errs.push(id + ': отметьте, от кого слетают пассивки'); o.pasBreak = { from, time: num('pas.time', 'время отключения пассивок') || 3 }; }
    else if (live.pasBreak || (DEFAULTS.items[id] && DEFAULTS.items[id].pasBreak)) o.pasBreak = null;
    { const rows = (F('pas.list') ? F('pas.list').value : '').split('\n').map(x => x.trim()).filter(Boolean), list = [];
      for (const row of rows) { const [nm, ds, cd, mn] = row.split('|').map(x => x.trim()); if (!nm) { errs.push(id + ': у пассивки нет названия'); continue; } const p = { name: nm }; if (ds) p.desc = ds; if (Number(cd) > 0) p.cd = Number(cd); if (Number(mn) > 0) p.mana = Number(mn); list.push(p); }
      if (list.length) o.passives = list; else if (live.passives || (DEFAULTS.items[id] && DEFAULTS.items[id].passives)) o.passives = null; }
    if (F('hasAct').checked) {
      const nm = F('a.name').value.trim(), cd = num('a.cd', 'перезарядка активки', true), dur = num('a.dur', 'длительность активки', true);
      if (!nm) errs.push(id + ': название активки');
      o.active = { name: nm, cd, dur, bonus: bon('ab.') };
      const mana = num('a.mana', 'мана активки'); if (mana) o.active.mana = mana;
      const hpc = num('a.hpCost', 'расход здоровья'); if (hpc) o.active.hpCost = hpc;
      const ad = F('a.desc').value.trim(); if (ad) o.active.desc = ad;
      if (live.active && live.active.trail) o.active.trail = true;
      if (live.active && live.active.vfx) o.active.vfx = live.active.vfx;   // эффект баффа (aura/leaves) панель не стирает
      for (const fl of ['oneUse', 'allyUse', 'chop']) if (F('a.' + fl).checked) o.active[fl] = true;
      const shP = num('a.shPhys', 'ХП физического щита') || 0, shM = num('a.shMagic', 'ХП магического щита') || 0;
      if (shP < 0 || shM < 0) errs.push(id + ': ХП щита не может быть отрицательным');
      if (shP > 0 || shM > 0) { o.active.shield = {}; if (shP > 0) o.active.shield.phys = shP; if (shM > 0) o.active.shield.magic = shM; }
      if (F('a.chop').checked) { const ct = num('a.chopTime', 'время рубки'); if (ct !== undefined) o.active.chopTime = ct; }
      if (F('a.breakOnDmg').checked) { o.active.breakOnDmg = true; o.active.breakFrom = fromOf('a.from.'); if (!o.active.breakFrom.length) errs.push(id + ': отметьте, от кого слетает бафф'); }
    } else if (live.active || (DEFAULTS.items[id] && DEFAULTS.items[id].active)) o.active = null;
  }
  if (isNew) { if (o.active === null) delete o.active; if (o.pasBreak === null) delete o.pasBreak; if (o.passives === null) delete o.passives; return o; }
  const diff = {}, d = DEFAULTS.items[id];
  for (const k of ITEM_KEYS) { if (!(k in o)) continue; const dv = d[k]; if (o[k] === null ? dv === undefined : canon(o[k]) === canon(dv)) continue; diff[k] = o[k]; }
  return Object.keys(diff).length ? diff : undefined;
}
const recDiff = rs => {   // рабочий список рецептов → отличия от кода
  const out = rs.filter(r => { const d = DEFAULTS.recipes.find(x => x.result === r.result); return !d || canon(d.needs) !== canon(r.needs); }).map(r => ({ result: r.result, needs: r.needs.slice() }));
  for (const d of DEFAULTS.recipes) if (!rs.some(r => r.result === d.result)) out.push({ result: d.result, needs: [] });
  return out;
};
const craftable = () => SHOP.filter(i => !i.tp);
const slotBtn = (id, attrs, rm) => '<span class="ad-slotw"><button type="button" class="ad-slot' + (id ? '' : ' empty') + '" ' + attrs + ' title="' + (id ? esc(getItem(id).name) : 'Выбрать предмет') + '">' + (id ? imgTag(id) + '<small>' + esc(getItem(id).name) + '</small>' : '+') + '</button>' + (rm ? '<button type="button" class="ad-x" ' + rm + ' title="Убрать компонент">×</button>' : '') + '</span>';
function recipesHtml(rs) {
  return '<p class="ad-note">Крафт: выберите компоненты и результат (предметы создаются заранее, во вкладке «Предметы»). Когда все компоненты есть в рюкзаке — они сливаются в результат сами; покупка результата докупает недостающее. Цена результата = сумма цен компонентов.</p>' +
    (rs.length ? rs.map((r, i) => {
      const sum = r.needs.reduce((t, id) => t + (id && getItem(id) ? getItem(id).price : 0), 0), own = !!DEFAULTS.recipes.find(x => x.result === r.result);
      return '<div class="ad-rec">' + r.needs.map((id, j) => slotBtn(id, 'data-ri="' + i + '" data-rj="' + j + '"', r.needs.length > 2 ? 'data-rrm="' + i + ':' + j + '"' : '')).join('<span class="ad-op">+</span>') +
        (r.needs.length < 6 ? '<button type="button" class="ad-add" data-radd="' + i + '" title="Добавить компонент">+</button>' : '') + '<span class="ad-arrow">➜</span>' + slotBtn(r.result, 'data-ri="' + i + '" data-rj="r"') +
        '<span class="ad-rsum"><img class="gold-ic" src="/icons/gold.svg" alt=""> ' + sum + '</span>' + (own ? '<small class="ad-badge">из кода</small>' : '') + '<button type="button" class="ad-reset" data-rdel="' + i + '">Удалить крафт</button></div>';
    }).join('') : '<p class="ad-note">Крафтов пока нет.</p>') +
    '<div class="ad-row"><button type="button" id="ad-radd">Добавить крафт</button><button type="button" class="ad-reset" id="ad-rreset">Сбросить крафты к значениям из кода</button></div>';
}
function pickItemDialog(root, onPick) {   // окно выбора предмета: плитки «иконка + название»
  const m = document.createElement('div'); m.className = 'ad-modal';
  m.innerHTML = '<div class="ad-mbox"><div class="ad-title">Выберите предмет</div><div class="ad-tiles">' + craftable().map(i => '<button type="button" class="ad-tile" data-pick="' + i.id + '">' + imgTag(i.id) + '<span>' + esc(i.name) + '</span></button>').join('') + '</div><div class="ad-row"><button type="button" data-pick="">Закрыть</button></div></div>';
  m.addEventListener('click', e => { const b = e.target.closest('[data-pick]'); if (b) { m.remove(); if (b.dataset.pick) onPick(b.dataset.pick); } else if (e.target === m) m.remove(); });
  m.querySelectorAll('img').forEach(im => im.addEventListener('error', () => { im.src = '/icons/item_default.png'; }, { once: true }));
  root.appendChild(m);
}

// ===== СУЩЕСТВА: крипы, башни, бараки, трон (данные data.js CREATURES) =====
const CR_F = [['hp', 'Здоровье'], ['armor', 'Броня'], ['mr', 'Сопротивление магии, %'], ['dmg', 'Урон'], ['at', 'Период атаки, с (меньше = быстрее)'], ['range', 'Дальность атаки'], ['ms', 'Скорость движения']];
const CR_GROUPS = [['creep_melee', 'Крипы-мечники'], ['creep_ranged', 'Крипы-маги'], ['tower1', 'Башни Т1'], ['tower2', 'Башни Т2'], ['tower3', 'Башни Т3'], ['tower4', 'Башни Т4'], ['barracks', 'Бараки'], ['throne', 'Трон']];
function creaturesHtml() {
  return '<p class="ad-note">Характеристики существ: у каждой команды свои. Здесь можно менять здоровье, броню, сопротивление магии, урон и т.д. Новые матчи используют значения после сохранения. Подсвеченное отличается от кода.</p>' +
    CR_GROUPS.map(([g, title]) => '<fieldset class="ad-set"><legend>' + title + '</legend>' + ['light', 'dark'].map(tm => { const id = g + '_' + tm, c = CREATURES[id]; if (!c) return ''; return '<details class="ad-crd" data-cr="' + id + '"><summary>' + esc(c.name) + ' <small>(' + id + ')</small></summary><div class="ad-grid">' + CR_F.filter(([k]) => k in c).map(([k, n]) => '<label class="ad-f">' + n + '<input type="number" step="any" data-cf="' + k + '" value="' + c[k] + '"></label>').join('') + '</div><div class="ad-row"><button type="button" class="ad-reset" data-crreset="' + id + '">Сбросить к значениям из кода</button></div></details>'; }).join('') + '</fieldset>').join('');
}
function collectCreatures(root) {
  const out = {};
  root.querySelectorAll('[data-cr]').forEach(card => { const id = card.dataset.cr, d = DEFAULTS.creatures[id], o = {}; card.querySelectorAll('[data-cf]').forEach(el => { const v = Number(el.value); if (el.value !== '' && Number.isFinite(v) && v !== d[el.dataset.cf]) o[el.dataset.cf] = v; }); if (Object.keys(o).length) out[id] = o; });
  return out;
}

// ===== СЕТЬ: туннель cloudflared для игры с друзьями =====
function netHtml() {
  return '<p class="ad-note">Многопользовательская игра через интернет: сервер поднимает туннель Cloudflare и выдаёт адрес вида https://….trycloudflare.com — отправьте его друзьям, они открывают его в браузере. Файл <b>cloudflared.exe</b> должен лежать рядом с server.js (рядом с start.bat). Адрес меняется при каждом новом запуске туннеля. Туннель закроется вместе с сервером.</p>' +
    '<div class="ad-row"><button type="button" class="ad-save" id="ad-tun-go">▶ Поднять туннель</button><button type="button" class="ad-reset" id="ad-tun-stop">■ Остановить</button><span id="ad-tun-st" class="ad-status"></span></div>' +
    '<div id="ad-tun-url" class="ad-tunurl hidden"><input type="text" readonly id="ad-tun-link"><button type="button" id="ad-tun-copy">Копировать</button></div><pre id="ad-tun-log" class="ad-note" style="white-space:pre-wrap"></pre>';
}
function netInit(root, code) {
  const $q = s => root.querySelector(s); let timer = null;
  const paint = t => {
    const names = { off: 'Туннель выключен', starting: 'Запускаем туннель… (до 15 с)', up: 'Туннель работает ✓', error: t.error || 'Ошибка' };
    const st = $q('#ad-tun-st'); st.textContent = names[t.state] || ''; st.className = 'ad-status' + (t.state === 'error' ? ' err' : '');
    $q('#ad-tun-url').classList.toggle('hidden', !t.url); if (t.url) $q('#ad-tun-link').value = t.url;
    $q('#ad-tun-log').textContent = t.state === 'error' || t.state === 'starting' ? (t.log || []).join('\n') : '';
    $q('#ad-tun-go').disabled = t.state === 'starting' || t.state === 'up';
    if (t.state === 'starting' && !timer) timer = setInterval(() => call('status'), 1500); if (t.state !== 'starting' && timer) { clearInterval(timer); timer = null; }
  };
  const call = async action => { try { const r = await fetch('/api/admin/tunnel', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, action }) }), j = await r.json(); if (!r.ok) { paint({ state: 'error', error: j.error || 'Ошибка' }); return; } paint(j.tunnel); } catch (e) { paint({ state: 'error', error: 'Нет связи с сервером' }); } };
  $q('#ad-tun-go').addEventListener('click', () => { paint({ state: 'starting', log: [] }); call('start'); });
  $q('#ad-tun-stop').addEventListener('click', () => call('stop'));
  $q('#ad-tun-copy').addEventListener('click', async () => { const v = $q('#ad-tun-link').value; try { await navigator.clipboard.writeText(v); } catch (e) { $q('#ad-tun-link').select(); document.execCommand('copy'); } $q('#ad-tun-copy').textContent = 'Скопировано ✓'; setTimeout(() => { $q('#ad-tun-copy').textContent = 'Копировать'; }, 1500); });
  call('status');
}
function build(root, code, keep) {
  keep = keep || {};
  let rs = RECIPES.map(r => ({ result: r.result, needs: r.needs.slice() })), sub = keep.sub || 'items';
  root.innerHTML = '<fieldset class="ad-set ad-gnote"><legend>📝 Главный комментарий (ко всей игре)</legend><p class="ad-note">Не привязан к герою или предмету и виден всегда при открытии панели: что нужно изменить в игре в целом. Нейросеть выполнит это в следующем запросе и очистит поле; приложите data/admin.json. Сохраняется кнопкой «Сохранить изменения».</p>' +
    '<textarea rows="4" id="ad-gnote" data-gnote="1" placeholder="Например: переделай интерфейс магазина / добавь новую карту / поправь баланс золота…">' + esc(NOTES[GNOTE] || '') + '</textarea></fieldset>' +
    '<div class="ad-tabs"><button type="button" class="active" data-tab="heroes">Герои</button><button type="button" data-tab="items">Предметы</button><button type="button" data-tab="creatures">Существа</button><button type="button" data-tab="map">Карта</button><button type="button" data-tab="net">Сеть</button><button type="button" data-tab="hist">История</button><button type="button" id="ad-lock">Выйти</button></div>' +
    '<div class="ad-pane" data-pane="heroes"><p class="ad-note">Здесь все герои из игры. Изменения применяются в игре для этого героя (после сохранения; уже открытым вкладкам нужна перезагрузка страницы). Подсвеченные поля отличаются от значений в коде.</p>' +
    '<div id="ad-heroes">' + heroList().map(heroCard).join('') + '</div><div class="ad-row"><button type="button" class="ad-save" data-save="1">Сохранить изменения</button><span class="ad-status"></span></div></div>' +
    '<div class="ad-pane hidden" data-pane="creatures">' + creaturesHtml() + '<div class="ad-row"><button type="button" class="ad-save" data-save="1">Сохранить изменения</button><span class="ad-status"></span></div></div>' +
    '<div class="ad-pane hidden" data-pane="hist">' + (HISTORY.length ? HISTORY.map(h => '<fieldset class="ad-set"><legend>' + new Date(h.t).toLocaleString('ru-RU') + ' · ' + esc(h.who) + '</legend>' + h.changes.map(c => '<div class="ad-note">• ' + esc(c) + '</div>').join('') + '</fieldset>').join('') : '<p class="ad-note">Изменений пока нет.</p>') + '</div>' +
    '<div class="ad-pane hidden" data-pane="map">' + mapHtml() + '</div>' +
    '<div class="ad-pane hidden" data-pane="net">' + netHtml() + '</div>' +
    '<div class="ad-pane hidden" data-pane="items"><div class="ad-tabs sub"><button type="button" data-sub="items">Предметы</button><button type="button" data-sub="recipes">Крафты</button></div>' +
    '<div data-subpane="items"><p class="ad-note">Все предметы магазина (из кода и созданные здесь). Предметы из кода можно править и сбрасывать; удалять можно только созданные в панели. Пустая характеристика = нет бонуса. Изменения видны в игре после сохранения и перезагрузки страницы.</p>' +
    '<div class="ad-newitem"><input type="text" id="ad-nid" placeholder="id: a-z 0-9 _ -" maxlength="40"><input type="text" id="ad-nname" placeholder="Название" maxlength="60"><button type="button" id="ad-nadd">Добавить предмет</button></div>' +
    '<div id="ad-items">' + SHOP.map(itemCard).join('') + '</div></div>' +
    '<div data-subpane="recipes" class="hidden"><div id="ad-recipes"></div></div>' +
    '<div class="ad-row"><button type="button" class="ad-save" data-save="1">Сохранить изменения</button><span class="ad-status"></span></div></div>';
  const stat = (t, bad) => root.querySelectorAll('.ad-status').forEach(e => { e.textContent = t; e.className = 'ad-status' + (bad ? ' err' : ''); });
  const showTab = n => { root.querySelectorAll('.ad-tabs:not(.sub) [data-tab]').forEach(x => x.classList.toggle('active', x.dataset.tab === n)); root.querySelectorAll('.ad-pane').forEach(p => p.classList.toggle('hidden', p.dataset.pane !== n)); };
  const showSub = n => { sub = n; root.querySelectorAll('[data-sub]').forEach(x => x.classList.toggle('active', x.dataset.sub === n)); root.querySelectorAll('[data-subpane]').forEach(p => p.classList.toggle('hidden', p.dataset.subpane !== n)); };
  const drawRec = () => { root.querySelector('#ad-recipes').innerHTML = recipesHtml(rs); };
  const fixImgs = () => root.querySelectorAll('.ad-prev').forEach(im => { if (!im.dataset.fx) { im.dataset.fx = 1; im.addEventListener('error', () => { if (!im.src.endsWith('item_default.png')) im.src = '/icons/item_default.png'; }); } });
  drawRec(); showTab(keep.tab || 'heroes'); showSub(sub); fixImgs(); try { netInit(root, code); } catch (e) { console.error('netInit', e); } try { mapInit(root, code); } catch (e) { console.error('mapInit', e); }   // сбой одной вкладки не должен ломать переключение остальных
  (keep.openH || []).forEach(id => { const c = root.querySelector('.ad-hero[data-h="' + id + '"]'); if (c) c.open = true; });
  (keep.openI || []).forEach(id => { const c = root.querySelector('.ad-item[data-id="' + id + '"]'); if (c) c.open = true; });
  const mark = () => root.querySelectorAll('[data-p]').forEach(el => { const id = el.closest('[data-h]').dataset.h, d = getP(DEFAULTS.heroes[id], el.dataset.p); const v = el.dataset.t === 'b' ? el.checked : el.dataset.t === 'n' ? Number(el.value) : el.dataset.t === 'a' ? el.value.split(',').map(x => Number(x.trim())) : el.value; el.classList.toggle('chg', !same(v, d)); });
  mark(); root.oninput = mark;
  const state = () => ({ tab: root.querySelector('.ad-tabs:not(.sub) .active').dataset.tab, sub, openH: [...root.querySelectorAll('.ad-hero[open]')].map(x => x.dataset.h), openI: [...root.querySelectorAll('.ad-item[open]')].map(x => x.dataset.id) });
  // Единый сбор: герои + предметы + крафты (сохраняется всё сразу). skipHero/skipItem — карточка, которую не включать (сброс/удаление)
  function gather(skipHero, skipItem) {
    const config = { heroes: {}, items: {}, recipes: [], notes: {} }, errs = [];
    root.querySelectorAll('.ad-hero').forEach(card => { if (card.dataset.h === skipHero) return; const d = collect(card, card.dataset.h, errs); if (d) config.heroes[card.dataset.h] = d; const hn = [...card.querySelectorAll('[data-hnote]')].map(x => x.value.trim()).filter(Boolean); if (hn.length) config.notes['hero:' + card.dataset.h] = hn.join('\n---\n'); });
    { const g = root.querySelector('#ad-gnote'); if (g && g.value.trim()) config.notes[GNOTE] = g.value.trim(); }   // главный комментарий — всегда сохраняется
    config.creatures = collectCreatures(root);
    root.querySelectorAll('.ad-item').forEach(card => { if (card.dataset.id === skipItem) return; const d = collectItem(card, errs); if (d) config.items[card.dataset.id] = d; const nt = card.querySelector('[data-f="note"]'); if (nt && nt.value.trim() && card.dataset.id !== skipItem) config.notes[card.dataset.id] = nt.value.trim(); });
    const seen = new Set();
    for (const r of rs) {
      if (!r.result || r.needs.some(x => !x)) errs.push('крафт: заполните все слоты (или удалите крафт)');
      else if (seen.has(r.result)) errs.push('крафт: у «' + getItem(r.result).name + '» два рецепта');
      else if (r.needs.length < 2) errs.push('крафт: нужно минимум 2 компонента');
      seen.add(r.result);
    }
    config.recipes = recDiff(rs);
    return { config, errs };
  }
  async function save(config, okText, sent) {
    stat('Сохранение…');
    try {
      const r = await fetch('/api/admin/save', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, config }) }), j = await r.json();
      if (!r.ok) { stat(j.error || 'Ошибка', true); return false; }
      resetToDefaults(); applyAdminConfig(j.config); NOTES = j.notes || {}; HISTORY = j.history || [];
      const lost = [];
      if (sent) { const ni = Object.keys(sent.items).filter(k => !j.config.items[k]).length, nr = sent.recipes.length - j.config.recipes.length; if (ni) lost.push('предметов отклонено: ' + ni + ' (проверьте id и поля)'); if (nr) lost.push('крафтов отклонено: ' + nr + ' (цикл или неверные предметы)'); }
      build(root, code, state()); stat(lost.length ? 'Сохранено, но ' + lost.join('; ') : okText, !!lost.length); return true;
    } catch (e) { stat('Нет связи с сервером', true); return false; }
  }
  const doSave = async (skipHero, skipItem, okText) => {
    const { config, errs } = gather(skipHero, skipItem);
    if (errs.length) { stat('Проверь поля: ' + [...new Set(errs)].slice(0, 3).join('; '), true); return; }
    await save(config, okText || 'Сохранено ✓', config);
  };
  root.querySelectorAll('[data-save]').forEach(b => b.addEventListener('click', () => doSave()));
  root.querySelectorAll('[data-reset]').forEach(b => b.addEventListener('click', () => doSave(b.dataset.reset, null, 'Герой сброшен ✓')));
  // Предпросмотр иконки/звука героя, «По умолчанию», действия с предметами и крафтами
  root.onclick = e => {
    const t = e.target;
    const b = t.closest('button'); if (!b) return;
    if (b.dataset.crreset) { const card = b.closest('[data-cr]'), d = DEFAULTS.creatures[b.dataset.crreset]; card.querySelectorAll('[data-cf]').forEach(el => { el.value = d[el.dataset.cf]; }); stat('Сброшено — нажмите «Сохранить изменения»'); return; }
    if (b.dataset.hnadd) { b.closest('.ad-row').insertAdjacentHTML('beforebegin', window.__hnrow('')); return; }
    if (b.dataset.hndel) { const box = b.closest('.ad-hnotes'); b.closest('.ad-hnrow').remove(); if (!box.querySelector('.ad-hnrow')) box.querySelector('.ad-row').insertAdjacentHTML('beforebegin', window.__hnrow('')); return; }
    if (b.dataset.vadd) { const row = b.closest('.ad-row'); row.insertAdjacentHTML('beforebegin', window.__vrow(Date.now(), '')); return; }
    if (b.dataset.vdel) { b.closest('.ad-vrow').remove(); return; }
    if (b.dataset.play || b.dataset.clear) {
      const box = b.closest('.ad-up'), text = box.querySelector('input[data-p]');
      if (b.dataset.play) { if (text.value) new Audio('/audio/' + text.value).play().catch(() => {}); return; }
      text.value = getP(DEFAULTS.heroes[box.closest('[data-h]').dataset.h], text.dataset.p) || ''; text.dispatchEvent(new Event('input', { bubbles: true }));
      const im = box.querySelector('img'); if (im) im.src = '/icons/' + text.value + '.png';
      return;
    }
    if (b.dataset.itreset) { doSave(null, b.dataset.itreset, 'Предмет сброшен ✓'); return; }
    if (b.dataset.itdel) { const id = b.dataset.itdel; if (!confirm('Удалить предмет «' + id + '»? Крафты с ним тоже удалятся.')) return; rs = rs.filter(r => r.result !== id && !r.needs.includes(id)); doSave(null, id, 'Предмет удалён ✓'); return; }
    if (b.id === 'ad-nadd') {
      const id = root.querySelector('#ad-nid').value.trim().toLowerCase(), name = root.querySelector('#ad-nname').value.trim();
      if (!ID_RE.test(id)) return stat('id: 2–40 символов a-z, 0-9, _ и -', true);
      if (!name) return stat('Введите название предмета', true);
      if (root.querySelector('.ad-item[data-id="' + id + '"]')) return stat('Предмет с таким id уже есть', true);
      const holder = document.createElement('div'); holder.innerHTML = itemCard({ id, name, price: 100, desc: '', bonus: {}, cat: SHOP_CATS[0].id, custom: true });
      const card = holder.firstChild; card.open = true; root.querySelector('#ad-items').prepend(card); fixImgs();
      root.querySelector('#ad-nid').value = root.querySelector('#ad-nname').value = ''; stat('Предмет добавлен — заполните поля и нажмите «Сохранить изменения»'); return;
    }
    if (b.dataset.rj !== undefined || b.dataset.ri !== undefined) {   // слот крафта: выбрать предмет
      if (!b.classList.contains('ad-slot')) return;
      const i = Number(b.dataset.ri), j = b.dataset.rj;
      pickItemDialog(root, id => { if (j === 'r') rs[i].result = id; else rs[i].needs[Number(j)] = id; if (rs[i].needs.includes(rs[i].result) && rs[i].result) stat('Результат не может быть своим компонентом', true); drawRec(); fixImgs(); });
      return;
    }
    if (b.dataset.rrm) { const [i, j] = b.dataset.rrm.split(':').map(Number); rs[i].needs.splice(j, 1); drawRec(); fixImgs(); return; }
    if (b.dataset.radd) { rs[Number(b.dataset.radd)].needs.push(''); drawRec(); return; }
    if (b.dataset.rdel) { rs.splice(Number(b.dataset.rdel), 1); drawRec(); fixImgs(); return; }
    if (b.id === 'ad-radd') { rs.push({ result: '', needs: ['', ''] }); drawRec(); return; }
    if (b.id === 'ad-rreset') { rs = DEFAULTS.recipes.map(r => ({ result: r.result, needs: r.needs.slice() })); drawRec(); fixImgs(); stat('Крафты возвращены к коду — нажмите «Сохранить изменения»'); }
  };
  // Загрузка файла на сервер; имя подставляется в поле, в настройки героя попадёт после «Сохранить». Иконка предмета сохраняется сразу как /icons/<id>.png
  root.onchange = async e => {
    const f = e.target;
    if (f.dataset && f.dataset.f === 'hasAct') { f.closest('.ad-item').querySelector('.ad-actbox').classList.toggle('hidden', !f.checked); return; }
    if (!f.dataset || !(f.dataset.up || f.dataset.upitem) || !f.files[0]) return;
    stat('Загрузка файла…');
    try {
      if (f.dataset.upitem) {
        const id = f.dataset.upitem, blob = await toPng(f.files[0], 352);
        const r = await fetch('/api/admin/upload?kind=icon&item=' + encodeURIComponent(id), { method: 'POST', headers: { 'x-admin-code': code }, body: blob }), j = await r.json();
        if (!r.ok) { stat(j.error || 'Ошибка загрузки', true); f.value = ''; return; }
        root.querySelectorAll('.ad-item[data-id="' + id + '"] .ad-prev').forEach(im => { im.src = '/icons/' + id + '.png?' + Date.now(); });
        stat('Иконка предмета загружена ✓ (в игре — после перезагрузки страницы)'); f.value = ''; return;
      }
      const box = f.closest('.ad-up'), text = box.querySelector('input[data-p]'), kind = f.dataset.up, blob = kind === 'icon' ? await toPng(f.files[0]) : f.files[0];
      const tag = box.closest('[data-h]').dataset.h + '_' + text.dataset.p.replace(/\./g, '_');
      const r = await fetch('/api/admin/upload?kind=' + kind + '&tag=' + encodeURIComponent(tag), { method: 'POST', headers: { 'x-admin-code': code }, body: blob }), j = await r.json();
      if (!r.ok) { stat(j.error || 'Ошибка загрузки', true); return; }
      text.value = j.name; text.dispatchEvent(new Event('input', { bubbles: true }));
      const im = box.querySelector('img'); if (im) im.src = '/icons/' + j.name + '.png?' + Date.now();
      stat('Файл загружен — нажмите «Сохранить изменения»');
    } catch (err) { stat('Не удалось загрузить файл', true); }
    f.value = '';
  };
  root.querySelectorAll('.ad-tabs:not(.sub) [data-tab]').forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab)));
  root.querySelectorAll('[data-sub]').forEach(b => b.addEventListener('click', () => showSub(b.dataset.sub)));
  root.querySelector('#ad-lock').addEventListener('click', () => { sessionStorage.removeItem('ll-admin'); sessionStorage.removeItem('ll-admin-in'); init(); });
}

// Вход: аккаунт «admin» (и из ADMIN_IDS) жмёт «Войти» без кода; остальные (тестеры) вводят код (ADMIN_CODE на сервере).
async function init() {
  const root = document.getElementById('admin-box'); if (!root) return;
  const check = async c => { try { const r = await fetch('/api/admin/check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: c }) }); return { ok: r.ok, j: await r.json() }; } catch (e) { return { ok: false, j: { error: 'Нет связи с сервером' } }; } };
  if (sessionStorage.getItem('ll-admin-in') === '1') { const c = sessionStorage.getItem('ll-admin') || '', res = await check(c); if (res.ok) { NOTES = res.j.notes || {}; HISTORY = res.j.history || []; return build(root, c); } }
  root.innerHTML = '<div class="ad-lock"><div class="ad-title">Админ панель</div><input type="password" id="ad-code" placeholder="Админ-код" autocomplete="off"><button type="button" id="ad-go">Войти</button><div id="ad-err" class="err"></div></div>';
  const go = async () => {
    const c = root.querySelector('#ad-code').value, err = root.querySelector('#ad-err'), r = await check(c);
    if (r.ok) { sessionStorage.setItem('ll-admin', c); sessionStorage.setItem('ll-admin-in', '1'); NOTES = r.j.notes || {}; HISTORY = r.j.history || []; build(root, c); } else err.textContent = r.j.error || 'Ошибка';
  };
  root.querySelector('#ad-go').addEventListener('click', go);
  root.querySelector('#ad-code').addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
}
init();
