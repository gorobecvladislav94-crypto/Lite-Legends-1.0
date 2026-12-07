// Окно «Настройки · Управление»: камера, клавиши, громкость.
import { Sound } from '../audio.js';
import { abilOf, KEYS } from '../shared/data.js';
import { settings, binds, saveCfg, keyLabel, ACT_NAMES } from './config.js';
import { $ } from './util.js';

export function createSettingsUi(G) {
  let rebinding = null, setTab = 'ctrl';

  function applyBind(act, code) {
    const other = Object.keys(binds).find(a => a !== act && binds[a] === code);
    if (other) binds[other] = binds[act];
    binds[act] = code; saveCfg(); G.abilUi.renderStatic();
  }
  function render() {
    const body = $('g-set-body');
    const chk = (id, label) => '<label class="set-chk"><input type="checkbox" data-s="' + id + '"' + (settings[id] ? ' checked' : '') + '> ' + label + '</label>';
    const btn = a => '<button type="button" class="bind-btn' + (rebinding === a ? ' wait' : '') + '" data-bind="' + a + '">' + (rebinding === a ? 'Нажмите клавишу…' : keyLabel(binds[a])) + '</button>';
    const vol = (id, label) => '<div class="set-vol"><span>' + label + '</span><input type="range" min="0" max="100" value="' + Math.round(Sound.cfg[id] * 100) + '" data-vol="' + id + '">' +
      '<label class="set-chk2"><input type="checkbox" data-mute="' + id + '"' + (Sound.cfg[id + 'Muted'] ? ' checked' : '') + '> Выкл.</label></div>';
    const tabs = '<div class="set-tabs"><button type="button" data-tab="ctrl" class="' + (setTab === 'ctrl' ? 'active' : '') + '">Управление</button>' +
      '<button type="button" data-tab="game" class="' + (setTab === 'game' ? 'active' : '') + '">Игра</button>' +
      '<button type="button" data-tab="snd" class="' + (setTab === 'snd' ? 'active' : '') + '">Звуки</button></div>';
    const ctrl =
      '<h4>Движение камеры</h4>' + chk('edge', 'Перемещение курсором у края экрана') + chk('keys', 'Перемещение клавишами') + chk('drag', 'Перемещение зажатым колесом мыши') +
      '<h4>Панель способностей (нажми на кнопку и выбери клавишу)</h4><div class="set-abil">' +
      KEYS.filter(k => abilOf(G.hero)[k]).map(k => '<div class="set-slot"><img src="/icons/' + abilOf(G.hero)[k].icon + '.png">' + (abilOf(G.hero)[k].passive ? '<span class="pas">пассивная</span>' : btn(k)) + '</div>').join('') + '</div>' +
      '<h4>Остальное</h4><div class="set-list">' + Object.keys(ACT_NAMES).map(a => '<div class="set-row2"><span>' + ACT_NAMES[a] + '</span>' + btn(a) + '</div>').join('') + '</div>';
    const sub = (id, label) => '<div style="margin-left:22px">' + chk(id, label) + '</div>';
    const game = '<h4>Графика</h4>' + chk('post', 'Улучшенная графика (свечение, цветокоррекция, виньетка, сглаживание)') + '<div class="set-vol"><span>Яркость в тумане войны</span><input type="range" min="0" max="90" value="' + Math.round((typeof settings.fowDark === 'number' ? settings.fowDark : 0.4) * 100) + '" data-fow="1"></div>' + '<h4>Индикация урона</h4>' + chk('dmgOn', 'Показывать числа урона') +
      (settings.dmgOn ? sub('dmgMe', 'Урон по моему герою') + sub('dmgAllyHero', 'Урон по союзным героям') + sub('dmgEnemyHero', 'Урон по вражеским героям') +
        sub('dmgAllyCreep', 'Урон по союзным существам (крипам)') + sub('dmgEnemyCreep', 'Урон по вражеским существам (крипам)') + sub('dmgNeutral', 'Урон по нейтральным существам') + sub('dmgBld', 'Урон по строениям') : '') +
      '';
    const snd = '<h4>Громкость</h4>' + vol('music', 'Общая громкость музыки') + Sound.TRACKS.map(t => vol(t[0], t[2])).join('') + vol('sfx', 'Звуки интерфейса и ударов') + vol('voice', 'Голос персонажей');
    body.innerHTML = tabs + (setTab === 'ctrl' ? ctrl : setTab === 'snd' ? snd : game);
    body.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => { setTab = b.dataset.tab; rebinding = null; render(); }));
    body.querySelectorAll('input[data-s]').forEach(i => i.addEventListener('change', () => { settings[i.dataset.s] = i.checked; saveCfg(); if (i.dataset.s === 'dmgOn') render(); }));
    body.querySelectorAll('[data-fow]').forEach(i => i.addEventListener('input', () => { settings.fowDark = i.value / 100; saveCfg(); }));
    body.querySelectorAll('[data-bind]').forEach(b => b.addEventListener('click', () => { rebinding = b.dataset.bind; render(); }));
    body.querySelectorAll('[data-vol]').forEach(i => i.addEventListener('input', () => Sound.set(i.dataset.vol, i.value / 100)));
    body.querySelectorAll('[data-mute]').forEach(i => i.addEventListener('change', () => Sound.mute(i.dataset.mute, i.checked)));
  }
  const isOpen = () => $('g-set').classList.contains('open');
  function toggle(open) { $('g-set').classList.toggle('open', open); rebinding = null; if (open) render(); }
  $('g-setbtn').addEventListener('click', () => toggle(!isOpen()));
  $('g-set-close').addEventListener('click', () => toggle(false));

  return {
    isOpen, toggle,
    // Если сейчас выбираем новую клавишу — забирает нажатие себе (возвращает true)
    handleKey(e) {
      if (!rebinding) return false;
      e.preventDefault();
      if (e.code !== 'Escape') applyBind(rebinding, e.code);
      rebinding = null; render();
      return true;
    }
  };
}
