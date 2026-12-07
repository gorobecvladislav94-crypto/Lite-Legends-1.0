// Друзья и группы (пати). Работает поверх аккаунтов server.js. Внешние пакеты не нужны.
// Данные друзей хранятся в аккаунте (data/accounts.json): friends[], reqIn[], reqOut[] (логины в нижнем регистре).
// Группы живут в памяти сервера. Присутствие («в сети») — по недавним запросам /api/social (опрос раз в ~2 с) или по игровому соединению.
'use strict';
const crypto = require('crypto');

const MAX_FRIENDS = 200, TEAM_MAX = 5, PARTY_MAX = 10, ONLINE_MS = 12000, INVITE_TTL = 5 * 60 * 1000;
const DIFFS = ['passive', 'easy', 'medium', 'hard', 'unfair'];

function createSocial({ accounts, saveAccounts, inGame, createRoom }) {
  const lastSeen = new Map();      // key -> ms
  const parties = new Map();       // id -> party
  const partyOf = new Map();       // key -> id
  const ensure = a => { a.friends = a.friends || []; a.reqIn = a.reqIn || []; a.reqOut = a.reqOut || []; return a; };
  const online = k => inGame(k) || (lastSeen.get(k) || 0) > Date.now() - ONLINE_MS;
  const nameOf = k => (accounts[k] ? (accounts[k].nick || accounts[k].login) : k);
  // Имя → ключ аккаунта: по логину или по нику
  const keyOf = raw => { const k = String(raw || '').trim().toLowerCase(); if (accounts[k]) return k; for (const [kk, a] of Object.entries(accounts)) if (a.nick && a.nick.toLowerCase() === k) return kk; return k; };
  const err = (status, error) => ({ status, data: { error } });
  const ok = (data = { ok: true }) => ({ status: 200, data });
  const rm = (arr, v) => { const i = arr.indexOf(v); if (i >= 0) arr.splice(i, 1); };

  // ----- друзья -----
  function addFriend(me, loginRaw) {
    const key = keyOf(loginRaw);
    if (!key) return err(400, 'Введите логин друга');
    if (key === me) return err(400, 'Нельзя добавить самого себя');
    const other = accounts[key]; if (!other) return err(404, 'Игрок с таким логином не найден');
    const a = ensure(accounts[me]), b = ensure(other);
    if (a.friends.includes(key)) return err(409, 'Этот игрок уже у вас в друзьях');
    if (a.reqIn.includes(key)) return acceptFriend(me, key);            // он уже просил нас — просто принимаем
    if (a.reqOut.includes(key)) return err(409, 'Заявка уже отправлена');
    if (a.friends.length >= MAX_FRIENDS || b.friends.length >= MAX_FRIENDS) return err(400, 'Достигнут лимит друзей');
    a.reqOut.push(key); b.reqIn.push(me); saveAccounts();
    return ok({ ok: true, message: 'Заявка отправлена игроку ' + nameOf(key) });
  }
  function acceptFriend(me, loginRaw) {
    const key = keyOf(loginRaw), a = ensure(accounts[me]), b = accounts[key] && ensure(accounts[key]);
    if (!b || !a.reqIn.includes(key)) return err(404, 'Заявка не найдена');
    rm(a.reqIn, key); rm(b.reqOut, me);
    if (!a.friends.includes(key)) a.friends.push(key);
    if (!b.friends.includes(me)) b.friends.push(me);
    saveAccounts(); return ok();
  }
  function declineFriend(me, loginRaw) {
    const key = keyOf(loginRaw), a = ensure(accounts[me]), b = accounts[key] && ensure(accounts[key]);
    rm(a.reqIn, key); rm(a.reqOut, key); if (b) { rm(b.reqOut, me); rm(b.reqIn, me); }
    saveAccounts(); return ok();
  }
  function removeFriend(me, loginRaw) {
    const key = keyOf(loginRaw), a = ensure(accounts[me]), b = accounts[key] && ensure(accounts[key]);
    rm(a.friends, key); if (b) rm(b.friends, me); saveAccounts(); return ok();
  }

  // ----- группа -----
  const defaultCfg = () => ({ bots: false, ally: 0, enemy: 0, diffAlly: 'medium', diffEnemy: 'medium' });
  function getParty(me) { const id = partyOf.get(me); return id ? parties.get(id) : null; }
  function leaveParty(me) {
    const p = getParty(me); if (!p) return ok();
    partyOf.delete(me);
    p.members = p.members.filter(m => m.key !== me);
    if (!p.members.length) { parties.delete(p.id); return ok(); }
    if (p.host === me) p.host = p.members[0].key;                       // хост ушёл — им становится следующий
    return ok();
  }
  function invite(me, loginRaw) {
    const key = keyOf(loginRaw), a = ensure(accounts[me]);
    if (!a.friends.includes(key)) return err(400, 'Приглашать можно только друзей');
    let p = getParty(me);
    if (!p) {
      p = { id: crypto.randomBytes(6).toString('hex'), host: me, members: [{ key: me, team: 'light' }], cfg: defaultCfg(), invites: new Map(), started: null };
      parties.set(p.id, p); partyOf.set(me, p.id);
    }
    if (p.host !== me) return err(403, 'Приглашать может только хозяин лобби');
    if (p.members.some(m => m.key === key)) return err(409, 'Игрок уже в вашем лобби');
    if (p.members.length >= PARTY_MAX) return err(400, 'Лобби заполнено');
    if (!online(key)) return err(409, 'Друг сейчас не в сети');
    p.invites.set(key, Date.now()); return ok({ ok: true, message: 'Приглашение отправлено: ' + nameOf(key) });
  }
  function respond(me, id, accept) {
    const p = parties.get(String(id)); if (!p || !p.invites.has(me)) return err(404, 'Приглашение устарело');
    p.invites.delete(me); if (!accept) return ok();
    if (p.members.length >= PARTY_MAX) return err(400, 'Лобби заполнено');
    leaveParty(me);
    const light = p.members.filter(m => m.team === 'light').length, dark = p.members.length - light;
    p.members.push({ key: me, team: light <= dark ? 'light' : 'dark' }); partyOf.set(me, p.id);
    return ok();
  }
  function setTeam(me, team) {
    const p = getParty(me); if (!p || p.started) return err(400, 'Вы не в лобби');
    if (team !== 'light' && team !== 'dark') return err(400, 'Некорректная команда');
    if (p.members.filter(m => m.team === team && m.key !== me).length >= TEAM_MAX) return err(400, 'Команда заполнена');
    p.members.find(m => m.key === me).team = team; return ok();
  }
  function setCfg(me, c) {
    const p = getParty(me); if (!p || p.host !== me) return err(403, 'Настройки меняет хозяин лобби');
    if (!c || typeof c !== 'object') return err(400, 'Некорректные настройки');
    const n = v => Math.max(0, Math.min(TEAM_MAX, Number(v) | 0));
    p.cfg = { bots: !!c.bots, ally: n(c.ally), enemy: n(c.enemy), diffAlly: DIFFS.includes(c.diffAlly) ? c.diffAlly : 'medium', diffEnemy: DIFFS.includes(c.diffEnemy) ? c.diffEnemy : 'medium' };
    return ok();
  }
  function kick(me, loginRaw) {
    const p = getParty(me), key = keyOf(loginRaw);
    if (!p || p.host !== me || key === me) return err(403, 'Нельзя');
    if (partyOf.get(key) === p.id) leaveParty(key); return ok();
  }
  function start(me) {
    const p = getParty(me); if (!p || p.host !== me) return err(403, 'Начать игру может только хозяин лобби');
    if (p.started) return err(409, 'Игра уже запускается');
    const players = [];
    for (const m of p.members) players.push({ id: players.length + 1, key: m.key, team: m.team, name: nameOf(m.key), bot: false, diff: null });
    for (const [team, cnt, diff] of [['light', p.cfg.ally, p.cfg.diffAlly], ['dark', p.cfg.enemy, p.cfg.diffEnemy]]) {
      const humans = players.filter(x => x.team === team).length;
      const k = p.cfg.bots ? Math.max(0, Math.min(cnt, TEAM_MAX - humans)) : 0;
      for (let i = 0; i < k; i++) players.push({ id: players.length + 1, team, name: 'Бот ' + (players.length + 1), bot: true, diff });
    }
    const c = t => players.filter(x => x.team === t).length;
    if (c('light') < 1 || c('dark') < 1) return err(400, 'Нужен хотя бы один участник в каждой команде (включите ботов или разделите друзей по командам)');
    for (const t of ['light', 'dark']) { let r = 0; for (const x of players) if (x.team === t) x.role = ++r; }   // позиции 1..5 по порядку
    const room = createRoom(players);
    p.started = { room, players, at: Date.now() };
    setTimeout(() => { if (p.started && p.started.room === room) p.started = null; }, 90000).unref();   // потом лобби снова можно запускать
    return ok();
  }

  // ----- сводка для опроса -----
  function summary(me) {
    const a = ensure(accounts[me]); lastSeen.set(me, Date.now());
    const p = getParty(me), now = Date.now(), invites = [];
    for (const q of parties.values()) { const t = q.invites.get(me); if (t) { if (now - t > INVITE_TTL) q.invites.delete(me); else invites.push({ id: q.id, from: nameOf(q.host) }); } }
    return {
      me: nameOf(me),
      friends: a.friends.map(k => ({ name: nameOf(k), online: online(k), key: k, av: accounts[k] && accounts[k].avatar ? (accounts[k].avTs || 1) : 0 })).sort((x, y) => (y.online - x.online) || x.name.localeCompare(y.name)),
      incoming: a.reqIn.map(nameOf), outgoing: a.reqOut.map(nameOf), invites,
      party: p ? {
        id: p.id, isHost: p.host === me, cfg: p.cfg, myTeam: p.members.find(m => m.key === me).team,
        members: p.members.map(m => ({ name: nameOf(m.key), team: m.team, host: m.key === p.host, online: online(m.key) })),
        started: p.started ? { room: p.started.room, players: p.started.players.map(x => ({ id: x.id, team: x.team, name: x.name, bot: x.bot, diff: x.diff, role: x.role, me: x.key === me })) } : null
      } : null
    };
  }

  function handle(me, pathname, body) {
    if (pathname === '/api/social') return ok(summary(me));
    switch (pathname) {
      case '/api/friends/add': return addFriend(me, body.login);
      case '/api/friends/accept': return acceptFriend(me, body.login);
      case '/api/friends/decline': return declineFriend(me, body.login);
      case '/api/friends/remove': return removeFriend(me, body.login);
      case '/api/party/invite': return invite(me, body.login);
      case '/api/party/respond': return respond(me, body.id, !!body.accept);
      case '/api/party/leave': return leaveParty(me);
      case '/api/party/team': return setTeam(me, body.team);
      case '/api/party/cfg': return setCfg(me, body.cfg);
      case '/api/party/kick': return kick(me, body.login);
      case '/api/party/start': return start(me);
    }
    return null;
  }
  return { handle, leaveParty, touch: k => lastSeen.set(k, Date.now()) };
}
module.exports = { createSocial };
