// Меню, вход и регистрация, лобби. Раньше жило прямо внутри index.html.
  // ----- Окно загрузки файлов -----
  // Сервер отдаёт список файлов игры (/api/manifest); браузер скачивает их заранее и кладёт в кэш (сервер шлёт ETag, повторный вход — почти мгновенный).
  // Показываем реальный прогресс: имя файла, сколько файлов и мегабайт загружено.
  const fill = document.getElementById('loader-fill');
  const percent = document.getElementById('loader-percent');
  const fileInfo = document.getElementById('loader-file');
  const loading = document.getElementById('loading');
  const menu = document.getElementById('menu');

  // Меню сначала скрыто, пока идёт загрузка
  menu.classList.add('hidden');

  const t0 = performance.now(), MIN_SPLASH = 3000;   // заставка показывается минимум 3 секунды, даже если всё уже загружено
  const splashOver = () => performance.now() - t0 >= MIN_SPLASH;
  let skipped = false, shown = false;
  const skipBtn = document.getElementById('loader-skip');
  const showAuth = () => { if (shown) return; shown = true; document.getElementById('auth').classList.remove('hidden'); loading.classList.add('hidden'); };
  if (skipBtn) skipBtn.addEventListener('click', () => { if (!splashOver()) return; skipped = true; showAuth(); });   // пропуск экрана загрузки (файлы докачаются при обращении)
  window.addEventListener('keydown', e => { if (splashOver() && !skipped && !loading.classList.contains('hidden') && (e.code === 'Space' || e.code === 'Enter' || e.code === 'Escape')) { skipped = true; showAuth(); } });

  async function preloadFiles() {
    let files = null;
    try { const r = await fetch('/api/manifest', { cache: 'no-store' }); if (r.ok) files = (await r.json()).files; } catch (e) { /* сервер недоступен */ }
    if (!files || !files.length) { fileInfo.textContent = 'Нет связи с сервером — запуск без предзагрузки'; await new Promise(r => setTimeout(r, 1200)); return; }
    // тяжёлое (модели) качаем первым, чтобы они точно успели; мелочь — потом
    files.sort((x, y) => y.size - x.size);
    const total = files.reduce((n, f) => n + f.size, 0) || 1, mb = n => (n / 1048576).toFixed(1);
    let got = 0, done = 0, next = 0, failed = 0;
    const paint = name => {
      const p = Math.min(100, Math.round(got / total * 100));
      fill.style.width = p + '%'; percent.textContent = p + '%';
      fileInfo.textContent = (name ? name + ' · ' : '') + 'файлов ' + done + ' / ' + files.length + ' · ' + mb(got) + ' / ' + mb(total) + ' МБ' + (failed ? ' · ошибок: ' + failed : '');
    };
    async function worker() {
      while (!skipped && next < files.length) {
        const f = files[next++], name = f.url.split('/').pop();
        paint(name);
        try {
          const r = await fetch(f.url);
          if (!r.ok) throw new Error(r.status);
          if (r.body && r.body.getReader) {
            const rd = r.body.getReader(); let last = 0;
            for (;;) { const { done: d, value } = await rd.read(); if (d) break; got += value.length; last += value.length; if (last > 65536) { last = 0; paint(name); } }
          } else { got += (await r.arrayBuffer()).byteLength; }
        } catch (e) { failed++; got += f.size; }
        done++; paint(name);
      }
    }
    await Promise.all([worker(), worker(), worker(), worker()]);
    if (!skipped) { fill.style.width = '100%'; percent.textContent = '100%'; fileInfo.textContent = 'Готово · ' + files.length + ' файлов · ' + mb(total) + ' МБ'; }
  }
  preloadFiles().catch(e => console.warn('Предзагрузка не удалась', e)).then(() => { if (!skipped) setTimeout(showAuth, Math.max(350, MIN_SPLASH - (performance.now() - t0))); });

  // ----- Переключение разделов -----
  document.querySelectorAll('.nav button').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.nav button').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById('view-' + btn.dataset.view).classList.add('active');
    });
  });

  // ----- Сервис аккаунтов -----
  // Все аккаунты хранит и проверяет сервер (файл server.js).
  // Страница только отправляет ему запросы.
  const AccountService = {
    async _post(url, body) {
      let res;
      try {
        res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body || {})
        });
      } catch (e) {
        throw new Error('Не удалось связаться с сервером. Он запущен? Открой игру через http://localhost:3000');
      }
      let data = {};
      try { data = await res.json(); } catch (e) { /* ответ без тела */ }
      if (!res.ok) {
        const err = new Error(data.error || 'Ошибка сервера. Попробуй ещё раз');
        err.field = data.field;
        throw err;
      }
      return data;
    },

    register(login, password) { return this._post('/api/register', { login, password }); },
    login(login, password) { return this._post('/api/login', { login, password }); },
    loginCode(code) { return this._post('/api/login', { code }); },
    async logout() { try { await this._post('/api/logout'); } catch (e) { /* не страшно */ } }
  };

  // ----- Окно входа -----
  // Здесь нет <form>: отправка формы блокируется в некоторых окнах
  // предпросмотра, поэтому кнопки и Enter обрабатываем сами.
  const authScreen = document.getElementById('auth');
  const fLogin = document.getElementById('f-login');
  const fPass = document.getElementById('f-pass');
  const fPass2 = document.getElementById('f-pass2');
  const confirmField = document.getElementById('confirm-field');
  const authError = document.getElementById('auth-error');
  const authSubmit = document.getElementById('auth-submit');
  let authMode = 'register';
  let authBusy = false;

  const fieldErrors = new Map([
    [fLogin, document.getElementById('err-login')],
    [fPass, document.getElementById('err-pass')],
    [fPass2, document.getElementById('err-pass2')]
  ]);

  function setFieldError(input, message) {
    fieldErrors.get(input).textContent = message || '';
    input.classList.toggle('invalid', !!message);
  }

  function clearErrors() {
    fieldErrors.forEach((_, input) => setFieldError(input, ''));
    authError.textContent = '';
  }

  // ----- Глазик у паролей -----
  const EYE_ON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/></svg>';
  const EYE_OFF = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.9 10.9 0 0 1 12 19C5 19 1 12 1 12a18.5 18.5 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.1 9.1 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><path d="M14.12 14.12A3 3 0 1 1 9.88 9.88"/><line x1="1" y1="1" x2="23" y2="23"/></svg>';

  function setPasswordVisible(input, btn, visible) {
    input.type = visible ? 'text' : 'password';
    btn.innerHTML = visible ? EYE_OFF : EYE_ON;
    btn.setAttribute('aria-label', visible ? 'Скрыть пароль' : 'Показать пароль');
  }

  document.querySelectorAll('.eye-btn').forEach(btn => {
    const input = document.getElementById(btn.dataset.target);
    setPasswordVisible(input, btn, false);
    // не забираем фокус у поля при нажатии на глазик
    btn.addEventListener('mousedown', e => e.preventDefault());
    btn.addEventListener('click', () => {
      setPasswordVisible(input, btn, input.type === 'password');
    });
  });

  function hideAllPasswords() {
    document.querySelectorAll('.eye-btn').forEach(btn => {
      setPasswordVisible(document.getElementById(btn.dataset.target), btn, false);
    });
  }

  // ----- Режимы: создать аккаунт / войти -----
  function setAuthMode(mode) {
    authMode = mode;
    document.querySelectorAll('.auth-tabs button').forEach(b => {
      b.classList.toggle('active', b.dataset.mode === mode);
    });
    confirmField.style.display = mode === 'register' ? 'block' : 'none';
    authSubmit.textContent = mode === 'register' ? 'Создать аккаунт' : 'Войти';
    document.getElementById('auth-code').style.display = mode === 'login' ? 'block' : 'none';   // поле кода — только при входе
    clearErrors();
  }

  document.querySelectorAll('.auth-tabs button').forEach(btn => {
    btn.addEventListener('click', () => setAuthMode(btn.dataset.mode));
  });

  // ----- Проверка пароля при создании аккаунта -----
  function checkNewPassword(pass) {
    if (!pass) return 'Введите пароль';
    if (pass.length < 6) return 'Пароль должен содержать минимум 6 символов';
    if (!/\d/.test(pass)) return 'В пароле должна быть хотя бы одна цифра';
    if (!/[^\p{L}\p{N}\s]/u.test(pass)) {
      return 'В пароле должен быть хотя бы один специальный символ, например: @ . ! # $';
    }
    return '';
  }

  // Подсказка "пароли не совпадают" появляется сразу, пока человек печатает
  function checkMatchLive() {
    if (authMode !== 'register') return;
    if (fPass2.value && fPass2.value !== fPass.value) {
      setFieldError(fPass2, 'Пароли не совпадают');
    } else {
      setFieldError(fPass2, '');
    }
  }

  fLogin.addEventListener('input', () => { setFieldError(fLogin, ''); authError.textContent = ''; });
  fPass.addEventListener('input', () => {
    setFieldError(fPass, '');
    authError.textContent = '';
    if (fPass2.value) checkMatchLive();
  });
  fPass2.addEventListener('input', () => { authError.textContent = ''; checkMatchLive(); });

  // ----- Вход по коду (3 цифры из настроек профиля) -----
  const fCode = document.getElementById('f-code'), errCode = document.getElementById('err-code'), codeBtn = document.getElementById('code-submit');
  async function submitCode() {
    if (authBusy) return; errCode.textContent = '';
    if (!/^\d{3}$/.test(fCode.value)) { errCode.textContent = 'Введите 3 цифры'; return; }
    authBusy = true; codeBtn.disabled = true;
    try { enterMenu(await AccountService.loginCode(fCode.value)); fCode.value = ''; }
    catch (err) { errCode.textContent = err.message || 'Ошибка'; }
    finally { authBusy = false; codeBtn.disabled = false; }
  }
  fCode.addEventListener('input', () => { fCode.value = fCode.value.replace(/\D/g, '').slice(0, 3); errCode.textContent = ''; });
  fCode.addEventListener('keydown', e => { if (e.key === 'Enter') submitCode(); });
  codeBtn.addEventListener('click', submitCode);

  // ----- Отправка -----
  async function submitAuth() {
    if (authBusy) return;
    clearErrors();
    const login = fLogin.value.trim();
    const pass = fPass.value;
    let ok = true;

    if (!login) {
      setFieldError(fLogin, 'Введите логин');
      ok = false;
    } else if (authMode === 'register' && login.length < 3) {
      setFieldError(fLogin, 'Логин должен содержать минимум 3 символа');
      ok = false;
    } else if (authMode === 'register' && !/^[\p{L}\p{N}_.\-]+$/u.test(login)) {
      setFieldError(fLogin, 'Логин может содержать только буквы, цифры и символы _ . -');
      ok = false;
    }

    if (authMode === 'register') {
      const passError = checkNewPassword(pass);
      if (passError) { setFieldError(fPass, passError); ok = false; }
      if (!fPass2.value) {
        setFieldError(fPass2, 'Повторите пароль');
        ok = false;
      } else if (fPass2.value !== pass) {
        setFieldError(fPass2, 'Пароли не совпадают');
        ok = false;
      }
    } else if (!pass) {
      setFieldError(fPass, 'Введите пароль');
      ok = false;
    }

    if (!ok) return;

    authBusy = true;
    authSubmit.disabled = true;
    try {
      const player = authMode === 'register'
        ? await AccountService.register(login, pass)
        : await AccountService.login(login, pass);
      enterMenu(player);
    } catch (err) {
      if (err.field === 'login') setFieldError(fLogin, err.message);
      else if (err.field === 'password') setFieldError(fPass, err.message);
      else authError.textContent = err.message;
    } finally {
      authBusy = false;
      authSubmit.disabled = false;
    }
  }

  authSubmit.addEventListener('click', submitAuth);
  [fLogin, fPass, fPass2].forEach(input => {
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); submitAuth(); }
    });
  });

  function enterMenu(player) {
    document.getElementById('player-name').textContent = player.nickname;
    document.getElementById('player-avatar').textContent = player.nickname.charAt(0);
    if (window.Profile) window.Profile.apply({ nickname: player.nickname, id: player.id || '', avatar: player.avatar || null, av: player.av || 0 });
    fLogin.value = '';
    fPass.value = '';
    fPass2.value = '';
    hideAllPasswords();
    clearErrors();
    menu.classList.remove('hidden');
    authScreen.classList.add('hidden');
  }

  document.getElementById('logout-btn').addEventListener('click', () => {
    AccountService.logout();
    menu.classList.add('hidden');
    authScreen.classList.remove('hidden');
    setAuthMode('login');
  });

  // ----- Герои -----
  // Способности героя. Иконки лежат в public/icons (квадрат 1:1).
  // Порядок: 4 обычные + ультимейт (пятый слот).
  const HEROES = {
    knight: {
      name: 'Knight',
      abilities: [
        { icon: 'fire-breath', title: 'Огненный выдох', type: 'Активная · магический урон',
          desc: 'Поток огня перед героем. Бьёт врагов и нейтралов, игнорирует броню.',
          stats: 'Дальность 250 · Урон 100/150/200/250 · Мана 80 · КД 22/18/14/10 с' },
        { icon: 'stun', title: 'Оглушающий удар', type: 'Активная · магический урон',
          desc: 'Направленная способность: наносит урон и оглушает выбранного врага или нейтрала.',
          stats: 'Дальность 125 · Урон 100/150/200/250 · Стан 1.5/2/2.5/3 с · Мана 120' },
        { icon: 'steel-might', title: 'Стальная мощь', type: 'Пассивная',
          desc: 'Постоянно повышает броню и силу героя.',
          stats: 'Броня и сила +5/+10/+15/+20' },
        { icon: 'defensive-stance', title: 'Защитная стойка', type: 'Активная · без маны',
          desc: 'Временно повышает броню героя.',
          stats: 'Броня +5/+10/+15/+20 · 10 с · КД 30 с' },
        { icon: 'earthquake', title: 'Землетрясение', type: 'Ультимейт · магический урон',
          desc: 'Удар о землю: урон и оглушение всем врагам и нейтралам вокруг.',
          stats: 'Радиус 500 · Урон 500/750/1000 · Стан 3 с · Мана 300 · КД 120/80/40 с',
          ultimate: true }
      ]
    }
  };

  const heroDetail = document.getElementById('hero-detail');
  const abilitiesBox = document.getElementById('abilities');

  HEROES.knight.abilities.forEach(a => {
    const el = document.createElement('div');
    el.className = 'ability' + (a.ultimate ? ' ultimate' : '');
    el.innerHTML =
      '<img src="/icons/' + a.icon + '.png" alt="' + a.title + '" draggable="false">' +
      '<div class="ability-tip"><b>' + a.title + '</b>' +
      '<span class="tip-type">' + a.type + '</span>' +
      '<span class="tip-desc">' + a.desc + '</span>' +
      '<i class="tip-stats">' + a.stats + '</i></div>';
    abilitiesBox.appendChild(el);
  });

  const heroesView = document.getElementById('view-heroes');
  function setHeroDetail(open) {
    heroDetail.classList.toggle('active', open);
    heroesView.classList.toggle('detail-open', open);
    // Сообщаем показу модели (js/hero-viewer.js), что страницу героя открыли или закрыли
    document.dispatchEvent(new CustomEvent('hero-detail', { detail: { open } }));
  }

  document.querySelector('.hero-list').addEventListener('click', e => {   // любая плитка героя (Knight, Sans, ...)
    const t = e.target.closest('.hero-tile'); if (!t) return;
    window.menuHero = t.dataset.hero || 'knight';
    document.dispatchEvent(new CustomEvent('hero-select', { detail: { id: window.menuHero } }));
    setHeroDetail(true);
  });
  document.getElementById('hero-back').addEventListener('click', () => setHeroDetail(false));
  // «Опробовать героя»: запускает тестовую арену (js/game.js)
  document.getElementById('try-btn').addEventListener('click', () => {
    window.trialHero = window.menuHero || 'knight';   // проба идёт за героя, открытого в меню
    setHeroDetail(false);
    window.lobbyConfig = null;
    document.dispatchEvent(new CustomEvent('start-game'));
  });

  // При смене раздела закрываем страницу героя и прячем лобби (оно не удаляется)
  document.querySelectorAll('.nav button').forEach(btn => {
    btn.addEventListener('click', () => {
      setHeroDetail(false);
      if (lobbyExists) showLobby(false);
    });
  });

  // ----- Лобби -----
  const DIFF_NAMES = { passive: 'Пассивный', easy: 'Лёгкий', medium: 'Средний', hard: 'Сложный', unfair: 'Нечестный' };
  const TEAM_SIZE = 5;

  const lobbyEl = document.getElementById('lobby');
  const lobbyToggle = document.getElementById('lobby-toggle');
  const playBtn = document.getElementById('play-btn');
  const settingsPanel = document.getElementById('lobby-settings');
  const settingsBtn = document.getElementById('settings-btn');
  const botsSwitch = document.getElementById('set-bots');
  const botOptions = document.getElementById('bot-options');
  const lobbyHint = document.getElementById('lobby-hint');

  let lobbyExists = false;
  let lobbyShown = false;
  // ally = силы света (в этой команде хост), enemy = силы тьмы; сложность у каждой команды своя
  const lobby = { bots: false, diffAlly: 'medium', diffEnemy: 'medium', ally: 0, enemy: 0, hostSide: 'ally' };   // hostSide — в какой команде стоит игрок (можно занять место в другой, кликнув по слоту)
  // Лобби с друзьями (js/friends.js): люди из группы занимают слоты своей команды. Хозяин — тот, кто настраивает ботов.
  const party = () => { const p = window.Friends && window.Friends.party(); return p && p.isHost && p.members.length > 1 ? p : null; };
  const humansOn = side => { const p = party(), t = side === 'ally' ? 'light' : 'dark'; if (p) return p.members.filter(m => m.team === t).length; return lobby.hostSide === side ? 1 : 0; };
  const hostMax = side => TEAM_SIZE - humansOn(side);   // сколько мест для ботов в команде

  function slotHtml(num, label, cls, side) {
    return '<div class="slot ' + cls + '" data-side="' + (side || '') + '"><div class="slot-num">' + num + '</div>' + label + '</div>';
  }

  // Команды: свет = хост + боты света, тьма = боты тьмы. Играть можно, если в обеих есть хотя бы один участник.
  const teamCounts = () => ({ light: humansOn('ally') + (lobby.bots ? Math.min(lobby.ally, hostMax('ally')) : 0), dark: humansOn('enemy') + (lobby.bots ? Math.min(lobby.enemy, hostMax('enemy')) : 0) });
  function lobbyReady() { const c = teamCounts(); return lobbyExists && c.light > 0 && c.dark > 0; }
  // Конфиг матча для игры: window.lobbyConfig (его прочитает game.js / сервер в следующих частях)
  function buildLobbyConfig() {
    return {
      host: document.getElementById('player-name').textContent,
      hostTeam: lobby.hostSide === 'enemy' ? 'dark' : 'light',
      light: { bots: lobby.bots ? lobby.ally : 0, difficulty: lobby.diffAlly },
      dark: { bots: lobby.bots ? lobby.enemy : 0, difficulty: lobby.diffEnemy },
      hero: null   // выбирается на экране драфта; запасной путь ниже берёт героя по умолчанию
    };
  }

  function renderLobby() {
    const allyBot = n => DIFF_NAMES[lobby.diffAlly] + ' бот ' + n;
    const enemyBot = n => DIFF_NAMES[lobby.diffEnemy] + ' бот ' + n;
    let ally = '';
    let enemy = '';
    const me = document.getElementById('player-name').textContent;
    for (let i = 1; i <= TEAM_SIZE; i++) {
      // Слот 1 команды игрока занимает хост, боты идут дальше. В чужой команде клик по слоту — перейти туда.
      const mk = (side, bot) => {
        const p = party(), team = side === 'ally' ? 'light' : 'dark';
        const humans = p ? p.members.filter(m => m.team === team).map(m => m.name) : (lobby.hostSide === side ? [me] : []);   // люди этой команды (хост/друзья)
        const n = lobby[side];
        if (i <= humans.length) return slotHtml(i, humans[i - 1], 'filled ' + (humans[i - 1] === me ? 'me' : 'friend'), side);
        if (lobby.bots && i - humans.length <= n) return slotHtml(i, bot(i), 'filled bot' + (lobby.hostSide === side ? '' : ' joinable'), side);
        return slotHtml(i, 'Пусто', lobby.hostSide === side ? '' : 'joinable', side);
      };
      ally += mk('ally', allyBot); enemy += mk('enemy', enemyBot);
    }
    document.getElementById('ally-slots').innerHTML = ally;
    document.getElementById('enemy-slots').innerHTML = enemy;

    botOptions.classList.toggle('set-disabled', !lobby.bots);
    document.querySelectorAll('.seg').forEach(seg => {
      const current = seg.dataset.team === 'ally' ? lobby.diffAlly : lobby.diffEnemy;
      seg.querySelectorAll('button').forEach(b => b.classList.toggle('active', b.dataset.diff === current));
    });
    document.querySelector('.stepper[data-team="ally"] output').textContent = lobby.ally;
    document.querySelector('.stepper[data-team="enemy"] output').textContent = lobby.enemy;

    // «Играть» горит, когда есть хотя бы один враг (союзники не обязательны)
    const ready = lobbyReady();
    playBtn.classList.toggle('ready', ready);
    playBtn.disabled = !ready;
    if (window.Friends) window.Friends.pushCfg({ bots: lobby.bots, ally: lobby.ally, enemy: lobby.enemy, diffAlly: lobby.diffAlly, diffEnemy: lobby.diffEnemy });
    lobbyHint.textContent = ready ? '' : 'Чтобы начать, нужен хотя бы один участник в каждой команде (включите ботов и добавьте врагов)';
  }

  function updateLobbyToggle() {
    lobbyToggle.classList.toggle('open', lobbyExists && lobbyShown);
    if (!lobbyExists) lobbyToggle.textContent = 'Создать лобби';
    else lobbyToggle.textContent = lobbyShown ? 'Распустить лобби' : 'Открыть лобби';
  }

  function showLobby(show) {
    lobbyShown = show;
    lobbyEl.classList.toggle('active', show);
    updateLobbyToggle();
  }

  function resetLobby() {
    lobbyExists = false;
    lobby.bots = false; lobby.diffAlly = 'medium'; lobby.diffEnemy = 'medium'; lobby.ally = 0; lobby.enemy = 0; lobby.hostSide = 'ally';
    botsSwitch.checked = false;
    settingsPanel.classList.remove('active');
    settingsBtn.classList.remove('active');
    showLobby(false);
    renderLobby();
  }

  lobbyToggle.addEventListener('click', () => {
    if (!lobbyExists) {
      lobbyExists = true;
      renderLobby();
      showLobby(true);
    } else if (lobbyShown) {
      if (window.Friends) window.Friends.leave();
      resetLobby();
    } else {
      showLobby(true);
    }
  });

  settingsBtn.addEventListener('click', () => {
    const open = !settingsPanel.classList.contains('active');
    settingsPanel.classList.toggle('active', open);
    settingsBtn.classList.toggle('active', open);
  });

  // Приглашение друзей: пока заглушка (списка друзей ещё нет)
  document.getElementById('invite-btn').addEventListener('click', () => { if (window.Friends) window.Friends.open(); });

  botsSwitch.addEventListener('change', () => {
    lobby.bots = botsSwitch.checked;
    renderLobby();
  });

  document.querySelectorAll('.seg').forEach(seg => {
    const key = seg.dataset.team === 'ally' ? 'diffAlly' : 'diffEnemy';
    seg.querySelectorAll('button').forEach(b => {
      b.addEventListener('click', () => { lobby[key] = b.dataset.diff; renderLobby(); });
    });
  });

  document.querySelectorAll('.stepper').forEach(st => {
    const team = st.dataset.team;
    st.querySelectorAll('button').forEach(b => {
      b.addEventListener('click', () => {
        const max = hostMax(team);   // в команде игрока один слот занят им самим
        lobby[team] = Math.max(0, Math.min(max, lobby[team] + Number(b.dataset.d)));
        renderLobby();
      });
    });
  });

  playBtn.addEventListener('click', () => {
    if (!lobbyReady()) return;
    if (party()) { window.Friends.start(); return; }   // игра с друзьями: сервер соберёт состав, выбор героев откроется у всех сам
    window.lobbyConfig = buildLobbyConfig();
    if (window.draftReady) {
      let fade = document.getElementById('screen-fade');
      if (!fade) { fade = document.createElement('div'); fade.id = 'screen-fade'; document.body.appendChild(fade); }
      if (fade.classList.contains('on')) return;                 // двойной клик
      fade.classList.remove('out'); void fade.offsetWidth; fade.classList.add('on');   // экран плавно темнеет
      setTimeout(() => {
        document.dispatchEvent(new CustomEvent('start-draft', { detail: window.lobbyConfig }));
        fade.classList.add('out'); fade.classList.remove('on');  // за чёрным уже драфт — быстро проявляем
      }, 2500);
      return;
    }
    // Запасной путь: экран выбора героев (js/draft.js) не загрузился — сразу в бой, все берут Knight
    const c = window.lobbyConfig, players = [{ team: c.hostTeam || 'light', name: c.host, bot: false, hero: undefined }];
    for (let i = 0; i < c.light.bots; i++) players.push({ team: 'light', name: 'Бот', bot: true, diff: c.light.difficulty, hero: undefined });
    for (let i = 0; i < c.dark.bots; i++) players.push({ team: 'dark', name: 'Бот', bot: true, diff: c.dark.difficulty, hero: undefined });
    console.warn('draft.js не загружен — запуск без выбора героев');
    document.dispatchEvent(new CustomEvent('start-game', { detail: Object.assign({}, c, { players }) }));
  });

  // Занять место в другой команде: клик по слоту чужой команды (или по слоту «Пусто»)
  ['ally-slots', 'enemy-slots'].forEach(id => document.getElementById(id).addEventListener('click', e => {
    const sl = e.target.closest('.slot.joinable'); if (!sl || !lobbyExists) return;
    if (party()) { window.Friends.setTeam(sl.dataset.side === 'ally' ? 'light' : 'dark'); return; }
    lobby.hostSide = sl.dataset.side; lobby.ally = Math.min(lobby.ally, hostMax('ally')); lobby.enemy = Math.min(lobby.enemy, hostMax('enemy'));
    renderLobby();
  }));

  renderLobby();
  document.addEventListener('party-changed', renderLobby);   // состав группы друзей изменился (friends.js)

  // При выходе из аккаунта лобби удаляется
  document.getElementById('logout-btn').addEventListener('click', () => {
    if (window.Friends) window.Friends.leave();
    setHeroDetail(false);
    resetLobby();
  });

  // Сортировка героев по основному атрибуту (у каждой плитки героя data-attr="str|agi|int")
  document.querySelectorAll('#hero-filter button').forEach(b => {
    b.addEventListener('click', () => {
      document.querySelectorAll('#hero-filter button').forEach(o => o.classList.toggle('active', o === b));
      document.querySelectorAll('.hero-tile').forEach(t => {
        t.style.display = (b.dataset.attr === 'all' || t.dataset.attr === b.dataset.attr) ? '' : 'none';
      });
    });
  });

  setAuthMode('register');
  // Автовход: если cookie сессии ещё действует — сразу в меню (вход сохраняется)
  fetch('/api/me').then(r => (r.ok ? r.json() : null)).then(p => { if (p && p.nickname) enterMenu(p); }).catch(() => {});
