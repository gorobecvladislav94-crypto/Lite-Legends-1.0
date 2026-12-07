// Профиль: смена ника, фото профиля (сжимается до 128×128 JPEG), смена пароля (только новый пароль).
// Открывается кликом по карточке игрока в правой колонке. Сервер: /api/profile/*, /api/avatar/<ключ>.
(function () {
  const $ = id => document.getElementById(id);
  const card = document.querySelector('.player-card'), av = $('player-avatar'), nameEl = $('player-name');
  let me = { nickname: '', id: '', avatar: null, av: 0 };
  const post = async (url, body) => {
    let r; try { r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); } catch (e) { return { error: 'Нет связи с сервером' }; }
    let d = {}; try { d = await r.json(); } catch (e) { /* пусто */ }
    return r.ok ? d : { error: d.error || 'Ошибка' };
  };
  function paint() {
    nameEl.textContent = me.nickname;
    if (me.avatar) { av.textContent = ''; av.style.backgroundImage = 'url(/api/avatar/' + encodeURIComponent(me.id) + '?v=' + me.av + ')'; av.classList.add('has-img'); }
    else { av.style.backgroundImage = ''; av.classList.remove('has-img'); av.textContent = (me.nickname || '?').charAt(0); }
  }
  // app.js вызывает после входа
  window.Profile = {
    apply: p => { me = Object.assign(me, p); if (!me.id) fetch('/api/me').then(r => r.json()).then(d => { me = Object.assign(me, d); paint(); }).catch(() => {}); else paint(); },
    nick: () => me.nickname
  };

  const dlg = document.createElement('div'); dlg.className = 'pf-modal'; dlg.style.display = 'none';
  dlg.innerHTML = '<div class="pf-box"><div class="pf-h"><b>Профиль</b><button type="button" class="pf-x">×</button></div>' +
    '<div class="pf-sec"><div class="pf-t">Фото профиля</div><div class="pf-row"><div class="pf-pic" id="pf-pic"></div><button type="button" id="pf-up">Загрузить…</button><button type="button" id="pf-del">Убрать</button><input type="file" id="pf-file" accept="image/*" hidden></div></div>' +
    '<div class="pf-sec"><div class="pf-t">Ник</div><div class="pf-row"><input id="pf-nick" maxlength="16" autocomplete="off"><button type="button" id="pf-nick-ok">Сохранить</button></div></div>' +
    '<div class="pf-sec"><div class="pf-t">Новый пароль</div><div class="pf-row"><input id="pf-pass" type="password" autocomplete="new-password"><button type="button" id="pf-pass-ok">Сменить</button></div></div>' +
    '<div class="pf-sec"><div class="pf-t">Код для входа без пароля (3 цифры, по умолчанию не задан)</div><div class="pf-row"><input id="pf-code" maxlength="3" inputmode="numeric" placeholder="не задан" autocomplete="off"><button type="button" id="pf-code-ok">Сохранить</button><button type="button" id="pf-code-off">Отключить</button></div></div>' +
    '<div class="pf-msg" id="pf-msg"></div></div>';
  document.body.appendChild(dlg);
  const q = id => dlg.querySelector('#' + id), msg = q('pf-msg');
  const say = (t, bad) => { msg.textContent = t; msg.className = 'pf-msg' + (bad ? ' bad' : ''); };
  const pic = () => { const e = q('pf-pic'); e.style.backgroundImage = me.avatar ? 'url(/api/avatar/' + encodeURIComponent(me.id) + '?v=' + me.av + ')' : ''; e.textContent = me.avatar ? '' : (me.nickname || '?').charAt(0); };
  const openD = () => { fetch('/api/me').then(r => r.json()).then(d => { q('pf-code').value = d.loginCode || ''; }).catch(() => {}); q('pf-nick').value = me.nickname; q('pf-pass').value = ''; say(''); pic(); dlg.style.display = 'flex'; };
  const closeD = () => { dlg.style.display = 'none'; };
  card.style.cursor = 'pointer'; card.title = 'Профиль';
  card.addEventListener('click', e => { if (e.target.closest('.logout-btn')) return; openD(); });
  dlg.querySelector('.pf-x').onclick = closeD; dlg.addEventListener('mousedown', e => { if (e.target === dlg) closeD(); });
  dlg.addEventListener('keydown', e => e.stopPropagation());

  q('pf-nick-ok').onclick = async () => { const r = await post('/api/profile/nick', { nick: q('pf-nick').value }); if (r.error) return say(r.error, true); me.nickname = r.nickname; paint(); pic(); say('Ник изменён'); document.dispatchEvent(new CustomEvent('party-changed')); };
  q('pf-pass-ok').onclick = async () => { const r = await post('/api/profile/password', { password: q('pf-pass').value }); if (r.error) return say(r.error, true); q('pf-pass').value = ''; say('Пароль изменён'); };
  q('pf-code-ok').onclick = async () => { const r = await post('/api/profile/code', { code: q('pf-code').value }); if (r.error) return say(r.error, true); say(r.code ? 'Код входа сохранён' : 'Код отключён'); };
  q('pf-code-off').onclick = async () => { const r = await post('/api/profile/code', { code: '' }); if (r.error) return say(r.error, true); q('pf-code').value = ''; say('Код отключён'); };
  q('pf-up').onclick = () => q('pf-file').click();
  q('pf-del').onclick = async () => { const r = await post('/api/profile/avatar', { avatar: null }); if (r.error) return say(r.error, true); me.avatar = null; me.av = r.av; paint(); pic(); say('Фото убрано'); };
  q('pf-file').onchange = () => {
    const f = q('pf-file').files[0]; q('pf-file').value = ''; if (!f) return;
    const img = new Image(), url = URL.createObjectURL(f);
    img.onerror = () => { URL.revokeObjectURL(url); say('Не удалось открыть картинку', true); };
    img.onload = async () => {
      const S = 128, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d');
      const m = Math.min(img.width, img.height); g.drawImage(img, (img.width - m) / 2, (img.height - m) / 2, m, m, 0, 0, S, S); URL.revokeObjectURL(url);
      let data = c.toDataURL('image/jpeg', 0.85); if (data.length > 80000) data = c.toDataURL('image/jpeg', 0.6);
      const r = await post('/api/profile/avatar', { avatar: data }); if (r.error) return say(r.error, true);
      me.avatar = me.id; me.av = r.av; paint(); pic(); say('Фото сохранено');
    };
    img.src = url;
  };
})();
