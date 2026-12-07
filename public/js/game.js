// Тестовая арена «Опробовать героя» — точка входа и сборка частей.
// Запуск: событие document 'start-game' (его шлёт кнопка «Опробовать героя» в index.html).
// Выход в меню: кнопка «В меню» или Esc.
//
// Структура (см. также README.md):
//   shared/   — правила, данные, мир и поиск пути. Без DOM и three.js: тот же код будет работать на сервере.
//   client/   — всё, что связано с браузером: сцена, интерфейс, ввод, эффекты.
//   client/commands.js — единственная «дверь» от ввода игрока к игре (потом превратится в сетевые сообщения).
//
// Общее состояние боя лежит в объекте G; модули создаются по очереди и кладут свои API в G.
import { createTpUi } from './client/tp-ui.js';
import { createBotUi } from './client/botui.js';
import { createHeroActor } from './models.js';
import { Sound } from './audio.js';
import { HERO, START_GOLD, getHero } from './shared/data.js';
import { generateObstacles, createNav } from './shared/world.js';
import { createMap } from './shared/map.js';
import { $, nowSec } from './client/util.js';
import { createLocalNet, connectServer, createLocalMatchNet, connectMatch } from './client/net.js';
import { createRemotes } from './client/remotes.js';
import { createCreeps } from './client/creeps.js';
import { createBuildings } from './client/buildings.js';
import { createRoster } from './client/roster.js';
import { heroIcon } from './client/hero-icons.js';
import { createIntro } from './client/intro.js';
import { createBuyPhase } from './client/buyphase.js';
import { createTInfo } from './client/tinfo.js';
import { createScene } from './client/scene.js';
import { createFow } from './client/fow.js';
import { U, FOUNTAIN_R, HERO_START } from './shared/constants.js';
import { createFountain } from './client/fountain.js';
import { INTRO_TIME } from './shared/match.js';
import { buildWorld } from './client/world.js';
import { createFx } from './client/fx.js';
import { createSansFx } from './client/sans-fx.js';
import { createAkaneFx } from './client/akane-fx.js';
import { createZombieBomberFx } from './client/zombiebomber-fx.js';
import { createDummyState, createDummyCtl } from './client/dummy.js';
import { createHeroState, createHeroView } from './client/hero.js';
import { createChopUi } from './client/chop-ui.js';
import { createHud } from './client/hud.js';
import { createAbilityUi } from './client/abilities-ui.js';
import { createShopUi } from './client/shop-ui.js';
import { createSettingsUi } from './client/settings-ui.js';
import { createMinimap } from './client/minimap.js';
import { createKillFeed } from './client/killfeed.js';
import { createCameraRig } from './client/camera.js';
import { createDayNight } from './client/daynight.js';
import { createPost } from './client/post.js';
import { createAmbient } from './client/ambient.js';
import { createCommands } from './client/commands.js';
import { createInput } from './client/input.js';

let session = null, starting = false;

document.addEventListener('start-game', ev => {
  const cfg = ev.detail && Array.isArray(ev.detail.players) ? ev.detail : null; // с конфигом из выбора героев — матч, без — тестовая арена
  if (session || starting) return;
  starting = true;
  startGame(cfg)
    .catch(err => { console.error('Не удалось запустить арену:', err); stopGame(); })
    .finally(() => { starting = false; });
});

function stopGame() {
  if (session) { const s = session; session = null; try { s.stop(); } catch (e) { console.error('Ошибка при выходе из боя', e); } }   // session обнуляем ВСЕГДА, иначе после ошибки новую игру не запустить
  starting = false;
  $('game').classList.add('hidden');
  $('menu').classList.remove('hidden');
  Sound.music('menu');
}

async function startGame(cfg) {
  const root = $('game');
  root.classList.remove('hidden');
  $('menu').classList.add('hidden');
  Sound.music(cfg ? 'draft' : 'battle');   // в матче музыка выбора героев играет до заставки
  root.innerHTML = '<div id="g-ui"></div>';
  const ui = $('g-ui');

  const myP = cfg && cfg.players ? (cfg.players.find(p => p.me) || cfg.players[0]) : null, trialId = !cfg && window.trialHero ? window.trialHero : null, myHeroDef = getHero(myP ? myP.hero : trialId);   // проба: герой, открытый в меню
  const actor = await createHeroActor(myHeroDef.model);
  actor.play('Idle');
  actor.object.scale.setScalar(myHeroDef.scale || 1);   // размер героя (Knight крупнее)

  const G = { cfgPlayers: (cfg && cfg.players) || [], root, ui, actor, stop: stopGame, debugEnabled: true, gameTime: 0, dummySeen: true, gold: START_GOLD, inv: [null, null, null, null, null, null] };

  // 1. Сцена, мир (данные), туман
  Object.assign(G, createScene(root, ui));                 // renderer, canvas, scene, hemi, sun, camera, camOffset, resize, dispose
  G.map = cfg ? createMap() : null;                       // матч — большая карта, «Опробовать героя» — маленькая арена
  G.obstacles = G.map ? G.map.obstacles : generateObstacles();
  G.nav = G.map ? G.map.nav : createNav(G.obstacles);
  G.fow = createFow(G.obstacles);
  // 2. Состояние: мишень, герой
  G.dummy = createDummyState();
  G.hero = createHeroState(); G.hero.hero = myHeroDef.id;
  G.world = buildWorld(G);
  G.fx = createFx(G.scene); G.sansFx = createSansFx(G); G.akFx = createAkaneFx(G); G.zbFx = createZombieBomberFx(G);
  G.post = createPost(G); G.ambient = createAmbient(G);
  G.dummyCtl = createDummyCtl(G);
  G.cam = createCameraRig({ camera: G.camera, camOffset: G.camOffset, root, heroPos: G.hero.pos, half: G.map ? G.map.half : undefined });
  G.heroTarget = G.hero.pos.clone();                       // куда сервер поставил героя (клиент плавно догоняет)
  G.heroView = createHeroView(G);
  G.chopUi = createChopUi(G);   // рубка деревьев активкой-топором
  // Связь с игрой: сервер по WebSocket, а если недоступен (не вошли, сервер выключен) — локальная симуляция
  if (cfg) {   // МАТЧ: герои из выбора, свой id = 1, остальные — боты
    const meIdx = Math.max(0, cfg.players.findIndex(p => p.me)); G.matchMode = true; G.meId = meIdx + 1; G.myTeam = cfg.players[meIdx].team;   // при игре с друзьями свой герой — не обязательно первый
    const units = cfg.players.map((p, i) => ({ id: i + 1, team: p.team, hero: p.hero, pos: { x: 0, z: 0 }, facing: 0 }));
    G.remotes = await createRemotes(G, units, G.meId);
    G.creeps = createCreeps(G); G.buildings = createBuildings(G); G.intro = createIntro(G);
    if (cfg.online) {   // матч с друзьями: ждём остальных игроков (до 3 минут), локального запасного режима нет
      const w = document.createElement('div'); w.id = 'g-wait'; w.textContent = 'Ждём остальных игроков…'; w.style.cssText = 'position:absolute;inset:0;z-index:60;display:flex;align-items:center;justify-content:center;background:rgba(5,8,12,.88);color:#f5c542;font:700 26px sans-serif'; ui.appendChild(w);
      G.net = await connectMatch(G, cfg.players, 200000, { room: cfg.online.room, hero: (cfg.players[meIdx] || {}).hero });
      w.remove();
      if (!G.net) { stopGame(); alert('Не удалось подключиться к матчу. Попробуйте создать лобби заново.'); return; }
    } else {
      G.net = await connectMatch(G, cfg.players);
      if (!G.net) { console.warn('Сервер игры недоступен — локальный матч'); G.net = createLocalMatchNet(G, cfg.players); }
    }
    if (G.lastSnap) for (const u of G.lastSnap.units) if (cfg.players[u.id - 1] && u.hero) cfg.players[u.id - 1].hero = u.hero;   // настоящие герои людей — от сервера (драфт друзей их не знает)
    G.hero.pos.copy(G.heroTarget); G.cam.center(G.hero.pos);     // камера сразу на герое (он стоит на своей базе)
  } else {
    G.creeps = createCreeps(G);   // проба: мини-зомби Kasha
    G.net = await connectServer(G, 2500, myHeroDef.id);
    if (!G.net) { console.warn('Сервер игры недоступен — запущена локальная симуляция'); G.net = createLocalNet(G, myHeroDef.id); }
  }
  // Фонтаны: в матче — по одному у каждой базы (за троном), в пробе — в точке старта героя
  G.fountains = [];
  if (G.map) for (const tm of ['light', 'dark']) G.fountains.push(createFountain(G.scene, G.map.fountains[tm].x, G.map.fountains[tm].z, tm));
  else G.fountains.push(createFountain(G.scene, HERO_START.x, HERO_START.z, 'light'));
  G.fountainPos = () => (G.map ? G.map.fountains[G.myTeam || 'light'] : HERO_START);
  G.onDisconnect = () => { console.warn('Соединение с сервером потеряно'); stopGame(); };
  // 3. Интерфейс
  if (!G.matchMode) { try { await heroIcon(myHeroDef.id); } catch (e) { /* иконка героя пробы: без неё — запасная */ } }   // иначе портрет/иконка берутся запасные (Knight)
  G.hud = createHud(G);
  G.roster = createRoster(G); G.tinfo = createTInfo(G);
  if (G.matchMode) { await Promise.all(cfg.players.map(p => heroIcon(p.hero))); G.buyphase = createBuyPhase(G, cfg.players); }   // закуп 30 с — как продолжение драфта
  if (G.matchMode) { const dp = $('g-dummy'); if (dp) dp.style.display = 'none'; const dr = $('gd-reset'); if (dr) dr.style.display = 'none'; const lv = $('g-levels'); if (lv) lv.style.display = 'none'; const ga = $('g-goldadd'); if (ga) ga.style.display = 'none'; }  // в матче нет отладочных кнопок (уровень/HP/сброс)
  G.abilUi = createAbilityUi(G);
  G.shop = createShopUi(G);
  if (G.matchMode) { G.tpUi = createTpUi(G); G.botUi = createBotUi(G); } else { const tb = $('g-tp'); if (tb) tb.style.display = 'none'; }   // телепорт и команды ботам — только в матче
  G.settingsUi = createSettingsUi(G);
  G.minimap = createMinimap(G);
  G.killFeed = createKillFeed(G);
  G.daynight = createDayNight(G);
  // 4. Команды и ввод
  G.dispatch = createCommands(G);
  G.input = createInput(G);

  $('g-exit').addEventListener('click', stopGame);
  $('gl-up1').addEventListener('click', () => G.dispatch({ type: 'debug', action: 'levelUp' }));
  $('gl-max').addEventListener('click', () => G.dispatch({ type: 'debug', action: 'maxOut' }));
  $('g-goldadd').addEventListener('click', () => G.dispatch({ type: 'debug', action: 'addGold' }));
  $('gl-heal').addEventListener('click', () => G.dispatch({ type: 'debug', action: 'heal' }));
  $('gl-reset').addEventListener('click', () => G.dispatch({ type: 'debug', action: 'resetProgress' }));
  $('g-attrup').addEventListener('click', () => G.dispatch({ type: 'learnAttr' }));
  $('gd-reset').addEventListener('click', () => G.dispatch({ type: 'debug', action: 'resetDummy' }));

  // ----- Основной цикл -----
  const clockStart = performance.now();
  let last = clockStart, rafId = 0, destroyed = false;
  G.resize();
  window.addEventListener('resize', G.resize);

  function frame() {
    if (destroyed) return;
    const now = performance.now();
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    try { frameBody(dt); } catch (err) { console.error('Ошибка кадра:', err); }
    rafId = requestAnimationFrame(frame);
  }
  function frameBody(dt) {
    G.net.step(dt);
    G.heroView.update(dt);
    if (G.chopUi) G.chopUi.update(dt);
    G.daynight.update(dt);
    G.fow.update(G.hero);
    if (G.matchMode && G.map && ((G.vsT = (G.vsT || 0) + dt) > 0.1)) {   // общий обзор союзников
      G.vsT = 0; const R = G.fow.vision() * U;
      G.vsrc = [...(G.remotes ? G.remotes.visionSources(R) : []), ...(G.creeps ? G.creeps.visionSources() : []), ...(G.buildings ? G.buildings.visionSources() : [])];
      G.fow.setShared([...(G.remotes ? G.remotes.visionSources(R) : []), ...(G.creeps ? G.creeps.visionSources() : []), ...(G.buildings ? G.buildings.visionSources() : [])], G.map.half);
    }
    G.dummySeen = G.matchMode ? false : G.fow.canSee(G.hero, G.dummy.pos.x, G.dummy.pos.z);
    if (G.remotes) G.remotes.update(dt);
    if (G.creeps) G.creeps.update(dt);
    if (G.buildings) G.buildings.update(dt);
    if (G.tpUi) G.tpUi.update(dt);
    const w = G.world;
    w.dummyGroup.visible = G.dummySeen;
    G.dummyCtl.update(dt);
    w.setOutline(w.dummyOut, G.input.isHoveringDummy() && G.dummySeen ? 0xff3030 : null);
    w.dummyRing.visible = G.dummySeen; w.dummyRing.position.set(G.dummy.pos.x, 0.05, G.dummy.pos.z);
    w.heroRing.position.set(G.hero.pos.x, 0.05, G.hero.pos.z);
    G.fx.update(dt); if (G.sansFx) G.sansFx.update(dt); if (G.zbFx) G.zbFx.update(dt);
    { const fp = G.fountainPos(); G.atFountain = G.hero.alive !== false && Math.hypot(G.hero.pos.x - fp.x, G.hero.pos.z - fp.z) <= FOUNTAIN_R;   // в зоне фонтана: лечение и магазин
      G.healT = (G.healT || 0) - dt; if (G.atFountain && G.healT <= 0 && G.hero.hp < (G.st ? G.st.maxHp : 1) - 1) { G.healT = 0.3; G.fx.burstFx({ x: G.hero.pos.x, y: 0.3, z: G.hero.pos.z }, 0x66ff88, 3, 1.6, 0.6); } }
    Sound.setListener(G.camera.position.x - G.camOffset.x, G.camera.position.z - G.camOffset.z);   // звуки на карте слышны только возле камеры
    if (G.scene.userData.waterTime) G.scene.userData.waterTime.value = performance.now() / 1000;   // анимация воды
    if (G.matchMode) { G.sun.target.position.set(G.hero.pos.x, 0, G.hero.pos.z); G.sun.position.set(G.hero.pos.x + 14, 26, G.hero.pos.z + 10); }  // тени следуют за героем
    G.cam.update(dt, G.input.pointer, G.input.keysDown, G.hero);
    if (G.buyphase) G.buyphase.update(dt);
    if (G.matchMode) {   // на экране закупа и во время заставки весь игровой интерфейс (HP, имена, панели) скрыт; музыка боя — со старта заставки
      const cover = !!((G.intro && G.intro.active) || (G.buyphase && G.buyphase.active) || (G.pre > 0 && !G.intro));
      document.body.classList.toggle('intro-on', !!(G.intro && G.intro.active));   // CSS прячет кнопки прокачки на время заставки
      if (cover !== G.covered) { G.covered = cover; for (const ch of G.root.children) if (ch !== G.renderer.domElement && !ch.dataset.keep) ch.style.visibility = cover ? 'hidden' : ''; }
      if (G.pre <= INTRO_TIME && G.lastSnap) {   // музыка: ночь подготовки — pregame, потом battle
        const want = G.prep > 0 && G.pre <= 0 ? 'pregame' : 'battle';
        if (G.musicNow !== want && (want === 'battle' || G.pre <= 0)) { G.musicNow = want; G.battleMusic = true; Sound.music(want); }
      }
    }
    if (G.intro) G.intro.update(dt);
    if (G.intro && G.intro.active) G.intro.render(dt); else { if (G.ambient) G.ambient.update(dt, G.hero.pos); G.fountains.forEach(f => f.update(dt)); if (!(G.post && G.post.render())) G.renderer.render(G.scene, G.camera); }
    G.gameTime = nowSec();
    G.hud.update(dt); if (G.tinfo) G.tinfo.update(dt);
    if (!G.matchMode && G.roster) G.roster.update([{ id: G.meId || 1, hero: G.hero.hero, team: 'light', level: G.hero.level, alive: true, hp: G.hero.hp, maxHp: G.st ? G.st.maxHp : 1, respawnAt: 0, kills: 0 }], 0);   // проба: тот же интерфейс, один герой
    G.minimap.draw();
  }
  rafId = requestAnimationFrame(frame);

  session = {
    stop() {
      destroyed = true;
      const safe = f => { try { f(); } catch (e) { console.error('dispose:', e); } };   // сбой одного модуля не должен ломать выход и следующий запуск
      safe(() => cancelAnimationFrame(rafId));
      safe(() => window.removeEventListener('resize', G.resize));
      safe(() => G.input.dispose()); safe(() => G.post && G.post.dispose()); safe(() => G.ambient && G.ambient.dispose());
      safe(() => G.net.close());
      safe(() => actor.dispose());
      for (const k of ['tinfo', 'intro', 'buyphase', 'remotes', 'creeps', 'buildings', 'tpUi', 'botUi']) safe(() => G[k] && G[k].dispose());
      safe(() => G.dispose());
      safe(() => { const gh = document.getElementById('g-dragghost'); if (gh) gh.remove(); });
      root.innerHTML = '';
    }
  };
}
