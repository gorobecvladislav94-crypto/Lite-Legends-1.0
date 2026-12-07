// Настройки и привязки клавиш (хранятся в браузере, на сервер не уходят).
const CFG_KEY = 'mygame_cfg_v1';
// dmgOn — общий переключатель индикации урона (по умолчанию выключено); остальные dmg* — что именно показывать, когда он включён
export const settings = { edge: true, keys: true, drag: true, dmgOn: false, dmgMe: true, dmgAllyHero: true, dmgEnemyHero: true, dmgAllyCreep: true, dmgEnemyCreep: true, dmgNeutral: true, dmgBld: true, post: true, fowDark: 0.4 };
export const binds = { autoatk: '', q: 'KeyQ', w: 'KeyE', r: 'KeyR', f: 'KeyF', stop: 'KeyH', tp: 'KeyT', item0: 'KeyZ', item1: 'KeyX', item2: 'KeyC', item3: 'KeyV', item4: 'KeyB', item5: 'KeyN', center: 'Digit1', up: 'KeyW', left: 'KeyA', down: 'KeyS', right: 'KeyD' };
try { const c = JSON.parse(localStorage.getItem(CFG_KEY) || '{}'); Object.assign(settings, c.settings || {}); Object.assign(binds, c.binds || {}); } catch (e) { /* без сохранения */ }
let syncT = 0;
export const saveCfg = () => {
  try { localStorage.setItem(CFG_KEY, JSON.stringify({ settings, binds })); } catch (e) { /* не страшно */ }
  clearTimeout(syncT);   // и в аккаунт на сервере (если игрок вошёл), чтобы настройки были на любом устройстве
  syncT = setTimeout(() => { try { fetch('/api/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ settings: { settings, binds } }) }).catch(() => {}); } catch (e) { /* не страшно */ } }, 600);
};
try { fetch('/api/settings').then(r => (r.ok ? r.json() : null)).then(d => { if (d && d.settings) { Object.assign(settings, d.settings.settings || {}); Object.assign(binds, d.settings.binds || {}); try { localStorage.setItem(CFG_KEY, JSON.stringify({ settings, binds })); } catch (e) { /* ок */ } } }).catch(() => {}); } catch (e) { /* без сервера */ }
const KEY_NAMES = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Space: 'Пробел' };
export const keyLabel = c => (c ? KEY_NAMES[c] || String(c).replace(/^(Key|Digit)/, '') : 'не задано');
export const ITEM_KEYS = [0, 1, 2, 3, 4, 5].map(i => 'item' + i);   // слот рюкзака i → binds['item'+i] (по умолчанию Z X C V B N), только для предметов с активкой
export const ACT_NAMES = { autoatk: 'Авто-атака (идти в точку курсора и бить врагов рядом)', stop: 'Стоп', tp: 'Телепорт', item0: 'Предмет: слот 1', item1: 'Предмет: слот 2', item2: 'Предмет: слот 3', item3: 'Предмет: слот 4', item4: 'Предмет: слот 5', item5: 'Предмет: слот 6', center: 'Камера на героя', up: 'Камера вверх', left: 'Камера влево', down: 'Камера вниз', right: 'Камера вправо' };
