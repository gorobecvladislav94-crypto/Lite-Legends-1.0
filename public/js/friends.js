// Друзья и лобби с друзьями (клиент). Сервер: social.js. Панель живёт внутри #menu (скрывается вместе с меню).
// Опрос /api/social каждые ~2 с: друзья, заявки, приглашения, состав лобби. Когда хозяин нажал «Начать игру» —
// у ВСЕХ участников появляется party.started → открывается выбор героев (draft.js) со списком игроков от сервера,
// потом бой заходит в общую комнату матча на сервере (net.js connectMatch(..., {room})).
(function () {
  const menu = document.getElementById('menu');
  const $ = (t, c, txt) => { const e = document.createElement(t); if (c) e.className = c; if (txt != null) e.textContent = txt; return e; };
  const post = async (url, body) => {
    let r; try { r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) }); } catch (e) { return { error: 'Нет связи с сервером' }; }
    let d = {}; try { d = await r.json(); } catch (e) { /* пусто */ }
    return r.ok ? d : { error: d.error || 'Ошибка' };
  };

  // Панель живёт в правой колонке (.friends под карточкой игрока); нижней левой кнопки больше нет.
  const box = document.querySelector('.friends');
  const badge = $('span', 'fr-badge');
  const hd = box.querySelector('.friends-header');
  const cnt = hd.querySelector('span'); hd.appendChild(badge);
  const oldList = box.querySelector('.friends-list'); if (oldList) oldList.remove();
  const addRow = $('div', 'fr-add'); const inp = $('input'); inp.placeholder = 'Логин друга'; inp.maxLength = 16; const addB = $('button', '', 'Добавить'); addB.type = 'button'; addRow.append(inp, addB);
  const msg = $('div', 'fr-msg');
  const body = $('div', 'fr-body');
  box.classList.add('fr-panel'); box.append(addRow, msg, body);
  const toast = $('div', 'fr-toast'); toast.style.display = 'none';
  menu.append(toast);

  let state = null, sig = '', open = true, timer = null, handledRoom = null, msgT = 0, pushT = 0, lastCfg = '';
  const say = (t, bad) => { msg.textContent = t || ''; msg.className = 'fr-msg' + (bad ? ' bad' : ''); clearTimeout(msgT); if (t) msgT = setTimeout(() => { msg.textContent = ''; }, 4000); };
  const act = async (url, b, okMsg) => { const r = await post(url, b); if (r.error) say(r.error, true); else if (okMsg || r.message) say(r.message || okMsg); poll(); return r; };

  function render() {
    const s = state; body.textContent = '';
    if (!s) { if (cnt) cnt.textContent = '0'; body.appendChild($('div', 'fr-empty', 'Войдите в аккаунт')); return; }
    if (cnt) cnt.textContent = String(s.friends.length);
    const sec = (title) => { const d = $('div', 'fr-sec'); d.appendChild($('div', 'fr-t', title)); body.appendChild(d); return d; };
    const row = (parent, name, extra) => { const r = $('div', 'fr-row'); r.appendChild($('span', 'fr-n', name)); if (extra) extra.forEach(e => r.appendChild(e)); parent.appendChild(r); return r; };
    const b = (t, fn, cls) => { const e = $('button', cls || '', t); e.type = 'button'; e.onclick = fn; return e; };
    const p = s.party;
    if (s.invites.length) { const d = sec('Приглашения в лобби'); s.invites.forEach(i => row(d, i.from + ' зовёт вас в игру', [b('Принять', () => act('/api/party/respond', { id: i.id, accept: true }), 'ok'), b('✕', () => act('/api/party/respond', { id: i.id, accept: false }))])); }
    if (s.incoming.length) { const d = sec('Заявки в друзья'); s.incoming.forEach(n => row(d, n, [b('✓', () => act('/api/friends/accept', { login: n }), 'ok'), b('✕', () => act('/api/friends/decline', { login: n }))])); }
    if (p) {
      const d = sec('Лобби (' + p.members.length + ')');
      p.members.forEach(m => row(d, (m.host ? '👑 ' : '') + m.name, [$('span', 'fr-team ' + m.team, m.team === 'light' ? 'Свет' : 'Тьма'), ...(p.isHost && !m.host ? [b('✕', () => act('/api/party/kick', { login: m.name }))] : [])]));
      const tr = $('div', 'fr-row'); tr.appendChild($('span', 'fr-n', 'Моя команда:'));
      ['light', 'dark'].forEach(t => tr.appendChild(b(t === 'light' ? 'Свет' : 'Тьма', () => act('/api/party/team', { team: t }), p.myTeam === t ? 'on' : '')));
      d.appendChild(tr);
      const c = p.cfg; d.appendChild($('div', 'fr-info', 'Боты: ' + (c.bots ? 'Свет ' + c.ally + ', Тьма ' + c.enemy : 'выключены') + (p.isHost ? ' (настраиваются в лобби)' : '')));
      const ar = $('div', 'fr-row');
      if (p.isHost) ar.appendChild(b('▶ Начать игру', () => act('/api/party/start'), 'go')); else ar.appendChild($('span', 'fr-info', 'Ждём, пока хозяин начнёт игру…'));
      ar.appendChild(b('Выйти', () => act('/api/party/leave')));
      d.appendChild(ar);
    }
    const d = sec('Друзья (' + s.friends.length + ')');
    if (!s.friends.length) d.appendChild($('div', 'fr-empty', 'Пока никого. Введите логин друга выше — он увидит заявку.'));
    s.friends.forEach(f => {
      const inParty = p && p.members.some(m => m.name.toLowerCase() === f.name.toLowerCase());
      const r = $('div', 'fr-row'); const dot = $('span', 'fr-dot' + (f.online ? ' on' : '')); r.appendChild(dot);
      if (f.av) { const im = $('span', 'fr-av'); im.style.backgroundImage = 'url(/api/avatar/' + encodeURIComponent(f.key) + '?v=' + f.av + ')'; r.appendChild(im); } r.appendChild($('span', 'fr-n', f.name));
      if (f.online && !inParty && (!p || p.isHost)) r.appendChild(b('Пригласить', () => act('/api/party/invite', { login: f.name }), 'ok'));
      r.appendChild(b('✕', () => { if (confirm('Удалить ' + f.name + ' из друзей?')) act('/api/friends/remove', { login: f.name }); }));
      d.appendChild(r);
    });
    if (s.outgoing.length) d.appendChild($('div', 'fr-info', 'Ждут ответа: ' + s.outgoing.join(', ')));
  }

  async function poll() {
    if (menu.classList.contains('hidden') && !(state && state.party && state.party.started)) return schedule();
    let r; try { r = await fetch('/api/social', { cache: 'no-store' }); } catch (e) { return schedule(); }
    if (r.status === 401) { state = null; badge.textContent = ''; return schedule(); }
    if (!r.ok) return schedule();
    state = await r.json();
    const n = state.invites.length + state.incoming.length; badge.textContent = n ? String(n) : ''; badge.style.display = n ? '' : 'none';
    const s = JSON.stringify([state.friends, state.incoming, state.outgoing, state.invites, state.party && [state.party.members, state.party.cfg, state.party.myTeam, state.party.isHost]]);
    if (s !== sig) { sig = s; render(); document.dispatchEvent(new CustomEvent('party-changed')); }
    toast.style.display = 'none';
    // Хозяин начал игру → всем открываем выбор героев
    const st = state.party && state.party.started;
    if (st && st.room !== handledRoom && window.draftReady) {
      handledRoom = st.room;
      document.dispatchEvent(new CustomEvent('start-draft', { detail: { host: state.me, hostTeam: state.party.myTeam, light: { bots: 0, difficulty: 'medium' }, dark: { bots: 0, difficulty: 'medium' }, fixedPlayers: st.players, online: { room: st.room } } }));
    }
    schedule();
  }
  function schedule() { clearTimeout(timer); timer = setTimeout(poll, 1500); }

  const add = async () => { const v = inp.value.trim(); if (!v) return; const r = await post('/api/friends/add', { login: v }); if (r.error) say(r.error, true); else { say(r.message || 'Готово'); inp.value = ''; } poll(); };
  addB.onclick = add; inp.addEventListener('keydown', e => { if (e.key === 'Enter') add(); e.stopPropagation(); });

  // ----- мост с лобби из app.js -----
  window.Friends = {
    party: () => (state && state.party) || null,
    open: () => { box.scrollIntoView({ block: 'nearest' }); inp.focus(); },
    setTeam: team => act('/api/party/team', { team }),
    leave: () => { if (state && state.party) return act('/api/party/leave'); },
    start: () => act('/api/party/start'),
    // app.js сообщает настройки лобби хозяина (боты и сложность) — отправляем на сервер, чтобы он собрал матч
    pushCfg: cfg => {
      const j = JSON.stringify(cfg); if (j === lastCfg) return; lastCfg = j;
      clearTimeout(pushT); pushT = setTimeout(() => { if (state && state.party && state.party.isHost) post('/api/party/cfg', { cfg }); }, 250);
    },
    refresh: poll
  };
  // Если в лобби что-то поменялось до создания группы — отправим конфиг при первой возможности
  setInterval(() => { if (state && state.party && state.party.isHost && lastCfg) { try { const c = JSON.parse(lastCfg), p = state.party.cfg; if (c.bots !== p.bots || c.ally !== p.ally || c.enemy !== p.enemy || c.diffAlly !== p.diffAlly || c.diffEnemy !== p.diffEnemy) post('/api/party/cfg', { cfg: c }); } catch (e) { /* ок */ } } }, 3000);
  poll();
})();
