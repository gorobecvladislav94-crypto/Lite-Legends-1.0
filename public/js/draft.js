// Выбор героев перед боем. Запуск: событие 'start-draft' (detail = lobbyConfig из app.js).
// Игрок выбирает героя за 60 с; боты берут героев по очереди каждые 5 с. Потом событие 'start-game' с тем же конфигом.
// Героев пока один (Knight), поэтому все выбирают его. Список — HEROES ниже.
import { heroList, DEFAULT_HERO } from './shared/data.js';
import { heroIcon, heroIconUrl } from './client/hero-icons.js';
const HEROES = heroList().map(h => ({ id: h.id, name: h.name, tile: 'hero-tile-icon' }));   // из реестра data.js (плитка меню пока одна)
// Иконка героя — тот же кадр Idle, что и на плитке героя в меню (её рисует hero-viewer.js); если ещё не готова — запасной значок
const iconHtml = (h, size) => {
  const u = heroIconUrl(h.id), el = document.getElementById(h.tile), src = u || (el && el.src && el.src.startsWith('data:') ? el.src : null);   // кэш героя → иначе плитка меню
  return src ? '<img src="' + src + '" alt="' + h.name + '" style="width:' + size + 'px;height:' + size + 'px;object-fit:cover;border-radius:8px">' : '<span style="font-size:' + size * 0.8 + 'px">🛡️</span>';
};
const PICK_TIME = 60, BOT_EVERY = 5, TEAM_SIZE = 5;
const DIFF = { passive: 'Пассивный', easy: 'Лёгкий', medium: 'Средний', hard: 'Сложный', unfair: 'Нечестный' };

const root = document.createElement('div');
root.id = 'draft';
root.innerHTML = '<div class="dr-top"><div class="dr-team light" id="dr-light"></div><div class="dr-clock"><div class="t" id="dr-t">60</div><div class="l" id="dr-l">Выбор героя</div></div><div class="dr-team dark" id="dr-dark"></div></div>' +
  '<div class="dr-main"><div class="dr-grid" id="dr-grid"></div><button class="dr-btn" id="dr-pick" disabled>Выбрать</button><div class="dr-msg" id="dr-msg"></div><div class="dr-roles" id="dr-roles"></div></div>';
document.body.appendChild(root);
const $ = id => root.querySelector('#' + id);

let timer = null;

function start(cfg) {
  clearInterval(timer);
  const players = [];
  const add = (team, name, bot, diff) => players.push({ team, name, bot, diff, hero: null, me: false, role: 0 });
  if (cfg.fixedPlayers) {   // матч с друзьями: состав и порядок (id) задал сервер
    for (const f of cfg.fixedPlayers) players.push({ team: f.team, name: f.name, bot: f.bot, diff: f.diff, hero: null, me: !!f.me, human: !f.bot, role: f.role || 0 });
  } else {
    const ht = cfg.hostTeam === 'dark' ? 'dark' : 'light';   // игрок мог занять место в команде тьмы
    add(ht, cfg.host, false); players[0].me = true;
    for (let i = 0; i < Math.min(cfg.light.bots, ht === 'light' ? TEAM_SIZE - 1 : TEAM_SIZE); i++) add('light', 'Бот ' + (i + 1), true, cfg.light.difficulty);
    for (let i = 0; i < Math.min(cfg.dark.bots, ht === 'dark' ? TEAM_SIZE - 1 : TEAM_SIZE); i++) add('dark', 'Бот ' + (i + 1), true, cfg.dark.difficulty);
    { const c = { light: 0, dark: 0 }; for (const p of players) p.role = ++c[p.team]; }   // позиции по умолчанию: 1..5 по порядку (человек — 1)
  }
  const me = players.find(p => p.me);
  $('dr-l').textContent = 'Выбор героя'; $('dr-t').textContent = PICK_TIME; $('dr-pick').disabled = true; $('dr-msg').textContent = '';   // сброс после прошлой игры (иначе второй запуск «залипает»)
  const botQueue = players.filter(p => p.bot).sort(() => Math.random() - 0.5);
  let sel = null, left = PICK_TIME, botT = BOT_EVERY, done = false;

  const grid = $('dr-grid');
  grid.innerHTML = '';
  const buildGrid = () => { grid.innerHTML = ''; HEROES.forEach(h => {
    const d = document.createElement('div');
    d.className = 'dr-hero';
    d.innerHTML = '<div class="ic">' + iconHtml(h, 110) + '</div>' + h.name;
    d.onclick = () => { if (me.hero) return; sel = h.id; grid.querySelectorAll('.dr-hero').forEach(x => x.classList.toggle('sel', x === d)); $('dr-pick').disabled = false; };
    grid.appendChild(d);
  }); };
  buildGrid();

  const render = () => {
    for (const team of ['light', 'dark']) {
      const el = $('dr-' + team);
      el.innerHTML = '';
      const list = players.filter(p => p.team === team);
      for (let i = 0; i < TEAM_SIZE; i++) {
        const p = list[i], d = document.createElement('div');
        d.className = 'dr-slot';
        if (!p) d.innerHTML = '<span class="nm">—</span>';
        else {
          if (p.hero) d.classList.add('picked');
          if (p.me) d.classList.add('me');
          const h = HEROES.find(x => x.id === p.hero);
          const u = h && heroIconUrl(h.id);
          d.innerHTML = (h ? (u ? '<img class="dr-pic" src="' + u + '" alt="">' : '<span class="dr-pic ph">🛡️</span>') + '<b>' + h.name + '</b>' : '<span style="font-size:22px">?</span>') +
            '<span class="nm">' + p.name + (p.bot ? ' (' + (DIFF[p.diff] || '') + ')' : '') + '</span>';
        }
        el.appendChild(d);
      }
    }
  };

  // Позиции ботов своей команды (1–5): определяют линию. Свет: 1 низ, 2 центр, 3 верх, 4 верх, 5 низ. Тьма: 1 верх, 2 центр, 3 низ, 4 низ, 5 верх
  const LANE_RU = { light: { 1: 'нижняя', 2: 'центр', 3: 'верхняя', 4: 'верхняя', 5: 'нижняя' }, dark: { 1: 'верхняя', 2: 'центр', 3: 'нижняя', 4: 'нижняя', 5: 'верхняя' } };
  const renderRoles = () => {
    const box = $('dr-roles'), bots = players.filter(p => p.bot && p.team === me.team);
    box.innerHTML = bots.length ? '<div class="rt">Позиции ботов</div>' + bots.map((p, i) => '<label>' + p.name + ' <select data-i="' + i + '">' + [1, 2, 3, 4, 5].map(r => '<option value="' + r + '"' + (p.role === r ? ' selected' : '') + '>' + r + '</option>').join('') + '</select> <small>' + LANE_RU[me.team][p.role] + '</small></label>').join('') : '';
    box.querySelectorAll('select').forEach(sel => { sel.onchange = () => { bots[Number(sel.dataset.i)].role = Number(sel.value); renderRoles(); }; });
  };
  const finish = () => {
    if (done) return; done = true; clearInterval(timer); clearInterval(pollT);
    $('dr-l').textContent = 'Начинаем…'; $('dr-pick').disabled = true;
    setTimeout(() => {
      root.classList.remove('active');
      document.dispatchEvent(new CustomEvent('start-game', { detail: Object.assign({}, cfg, { players: players.map(p => ({ team: p.team, name: p.name, bot: p.bot, diff: p.diff, hero: p.hero || DEFAULT_HERO, role: p.role, me: p.me })) }) }));
    }, 1200);
  };
  // Как только игрок выбрал — остальные боты берут героев мгновенно
  const botsAll = () => { while (botQueue.length) botQueue.shift().hero = HEROES[Math.floor(Math.random() * HEROES.length)].id; };
  // Друзья: свой выбор уходит на сервер, чужие приходят опросом (id игрока = порядок в fixedPlayers)
  let pollT = null;
  if (cfg.online) pollT = setInterval(async () => {
    try {
      const r = await fetch('/api/room/pick?room=' + encodeURIComponent(cfg.online.room), { cache: 'no-store' }); if (!r.ok) return;
      const pk = (await r.json()).picks || {}; let ch = false;
      players.forEach((p, i) => { const h = pk[i + 1]; if (p.human && !p.me && h && p.hero !== h) { p.hero = h; ch = true; } });
      if (ch && !done) { render(); check(); }
    } catch (e) { /* повторим */ }
  }, 1000);
  const check = () => { if (me.hero && players.every(p => p.hero)) finish(); };   // друзей-людей не ждём: герой каждого уходит на сервер при входе
  const pick = () => { if (!sel || me.hero) return; me.hero = sel; botsAll(); if (cfg.online) fetch('/api/room/pick', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ room: cfg.online.room, hero: sel }) }).catch(() => {}); $('dr-pick').disabled = true; $('dr-msg').textContent = 'Ждём остальных…'; render(); check(); };
  $('dr-pick').onclick = pick;

  $('dr-msg').textContent = '';
  root.classList.add('active');
  if (window.Sound) window.Sound.music('draft');   // музыка выбора героев (продолжается на экране закупа)
  render(); renderRoles();
  Promise.all(HEROES.map(h => heroIcon(h.id))).then(() => { if (!done) { buildGrid(); render(); } });   // портреты героев из общего кэша (Idle)
  timer = setInterval(() => {
    if (!me.hero) {
      left--; $('dr-t').textContent = Math.max(left, 0);
      if (left <= 0) { sel = sel || DEFAULT_HERO; pick(); }
    }
    if (--botT <= 0 && botQueue.length) {
      botT = BOT_EVERY;
      botQueue.shift().hero = HEROES[Math.floor(Math.random() * HEROES.length)].id;
      render(); check();
    }
  }, 1000);
}

document.addEventListener('start-draft', e => start(e.detail));
window.draftReady = true;   // app.js проверяет: если draft.js не подключён, «Играть» запускает бой напрямую
