// Связь с игрой: два транспорта с одинаковым интерфейсом.
//   • сервер (WebSocket /ws) — основной режим: всё считает сервер, клиент шлёт команды и рисует снимки;
//   • локальный запасной режим — та же симуляция (shared/sim.js) прямо в браузере, если сервер недоступен.
// Интерфейс: { kind, smooth, send(cmd), step(dt), close() }
import { KEYS } from '../shared/data.js';
import { computeStats } from '../shared/rules.js';
import { createSim } from '../shared/sim.js';
import { createMatch } from '../shared/match.js';
import { attachBots } from '../shared/bots.js';
import { setNow } from './util.js';
import { Sound } from '../audio.js';

// Кладёт снимок состояния в G и прогоняет события
function applySnapshot(G, snap) {
  const h = snap.hero, H = G.hero;
  Object.assign(H, { hero: h.hero || H.hero, level: h.level, facing: h.facing, hp: h.hp, mana: h.mana, cd: h.cd, stanceEnd: h.stanceEnd, stanceDur: h.stanceDur, skill: h.skill, attr: h.attr, anim: h.anim, itemBuff: h.itemBuff || {}, ak: h.ak || null, alive: true, respawnAt: 0 });
  G.autoOn = !!h.auto;
  G.itemCdEnd = Object.fromEntries(Object.entries(h.itemCd || {}).map(([k, v]) => [k, snap.t + v]));
  G.heroTarget.set(h.pos.x, 0, h.pos.z);
  Object.assign(G.dummy, snap.dummy);
  const invSig = snap.inv.map(i => (i ? i.id : '-')).join();
  const invChanged = invSig !== G.invSig, goldChanged = snap.gold !== G.gold;
  if (invChanged && typeof G.gold === 'number' && snap.gold < G.gold) Sound.buy();   // золото ушло и ранец изменился — покупка
  G.invSig = invSig; G.inv = snap.inv; G.gold = snap.gold;
  G.st = computeStats(H, G.inv, snap.t);
  if (G.creeps && snap.creeps) G.creeps.sync(snap.creeps);
  const sig = H.hero + '|' + h.level + '|' + KEYS.map(k => h.skill[k]).join() + '|' + h.attr;   // герой в подписи: смена героя перерисовывает способности
  if (sig !== G.progSig) { G.progSig = sig; if (G.abilUi) G.abilUi.renderStatic(); }
  if (G.shop) { if (invChanged) G.shop.render(); else if (goldChanged) G.shop.refreshGold(); }
  if (G.chopUi && snap.cut) G.chopUi.sync(snap.cut);   // рубка деревьев в пробе
  for (const e of snap.ev) {
    if (e.e === 'chopsel' || e.e === 'chopdone' || e.e === 'chopcancel' || e.e === 'chophit') { if (G.chopUi) G.chopUi.onEvent(e); continue; }
    if (e.e === 'sansfx') { if (G.sansFx) G.sansFx.onEvent(e); continue; }
    if (e.e === 'akfx') { if (G.akFx) G.akFx.onEvent(e); continue; }
    if (e.e === 'zbfx') { if (G.zbFx) G.zbFx.onEvent(e); continue; }
    if (G.heroView) G.heroView.onEvent(e);
  }
}

export function createLocalNet(G, heroId) {
  const sim = createSim({ debug: true });
  if (heroId) sim.command({ type: 'hero', id: heroId });
  const net = {
    kind: 'local', smooth: false,
    send: cmd => sim.command(cmd),
    step(dt) { sim.tick(dt); const snap = sim.snapshot(); setNow(snap.t); applySnapshot(G, snap); },
    close() {}
  };
  net.step(0);
  return net;
}

// Подключается к серверу. Если за timeoutMs не вышло — возвращает null (вызывающий включит локальный режим).
export function connectServer(G, timeoutMs = 2500, heroId) {
  return new Promise(resolve => {
    let ws, net = null, simT = 0, recvAt = 0, done = false;
    const finish = v => { if (!done) { done = true; clearTimeout(timer); resolve(v); } };
    const timer = setTimeout(() => { try { ws && ws.close(); } catch (e) { /* ок */ } finish(null); }, timeoutMs);
    try { ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws'); } catch (e) { return finish(null); }
    ws.onmessage = m => {
      let snap; try { snap = JSON.parse(m.data); } catch (e) { return; }
      if (!snap || snap.type !== 'snap') return;
      if (heroId && !net && snap.hero && snap.hero.hero !== heroId) return;   // первый снимок сервера — ещё Knight (команда hero не дошла): ждём снимок с выбранным героем
      simT = snap.t; recvAt = performance.now();
      applySnapshot(G, snap);
      if (!net) {
        net = {
          kind: 'server', smooth: true,
          send: cmd => { if (ws.readyState === 1) ws.send(JSON.stringify(cmd)); },
          step() { setNow(simT + (performance.now() - recvAt) / 1000); },
          close() { ws.onclose = null; try { ws.close(); } catch (e) { /* ок */ } }
        };
        finish(net);
      }
    };
    ws.onopen = () => { if (heroId) ws.send(JSON.stringify({ type: 'hero', id: heroId })); };   // проба за выбранного героя
    ws.onerror = () => finish(null);
    ws.onclose = () => { if (!net) finish(null); else if (G.onDisconnect) G.onDisconnect(); };
  });
}

// ===== Матч (много героев): снимок msnap → G =====
// Свой герой (id G.meId) кладётся в G.hero как раньше; остальные — в G.remotes. Мишень в матче спрятана.
function applyMatchSnapshot(G, snap) {
  const me = snap.units.find(u => u.id === G.meId), p = snap.me, H = G.hero;
  if (!me || !p) return;
  Object.assign(H, { hero: me.hero, level: me.level, facing: me.facing, hp: me.hp, mana: me.mana, cd: p.cd, stanceEnd: me.stanceEnd, stanceDur: me.stanceDur, skill: p.skill, attr: p.attr, anim: me.anim, itemBuff: me.itemBuff || {}, ak: me.ak || null, pasOff: me.pasOff || {}, alive: me.alive, respawnAt: me.respawnAt });
  G.autoOn = !!me.auto; G.tpCh = me.tp || null; G.tpCount = p.tpN || 0; H.debuffs = me.debuffs || [];
  if (G.heroAlive !== false && me.alive === false) Sound.death();   // умер мой герой: музыка обрывается, играет звук смерти
  G.heroAlive = me.alive;
  G.itemCdEnd = Object.fromEntries(Object.entries(p.itemCd || {}).map(([k, v]) => [k, snap.t + v]));
  G.heroTarget.set(me.pos.x, 0, me.pos.z);
  const invSig = p.inv.map(i => (i ? i.id : '-')).join();
  const invChanged = invSig !== G.invSig, goldChanged = p.gold !== G.gold;
  if (invChanged && typeof G.gold === 'number' && p.gold < G.gold) Sound.buy();
  G.invSig = invSig; G.inv = p.inv; G.gold = p.gold;
  G.st = computeStats(H, G.inv, snap.t); G.st.armor += (me.stats && me.stats.innate) || 0;   // врождёнка героя считается на сервере
  const sig = me.level + '|' + KEYS.map(k => p.skill[k]).join() + '|' + p.attr;
  if (sig !== G.progSig) { G.progSig = sig; if (G.abilUi) G.abilUi.renderStatic(); }
  if (G.shop) { if (invChanged) G.shop.render(); else if (goldChanged) G.shop.refreshGold(); }
  G.lastSnap = snap; G.pre = snap.pre || 0; G.prep = snap.prep || 0;
  if (!G.preLogged) { G.preLogged = true; console.info('[матч] первый снимок: pre =', snap.pre, ' t =', snap.t); }   // отладка фазы закупа/заставки
  if (G.roster) G.roster.update(snap.units, snap.t);
  if (G.remotes) {
    G.remotes.sync(snap.units);
    const near = G.remotes.nearestEnemyPos();                 // «мишень» для эффектов своего героя = ближайший враг
    if (near) G.dummy.pos.set(near.x, 0, near.z);
  }
  if (G.creeps && snap.creeps) G.creeps.sync(snap.creeps);
  if (G.buildings && snap.blds) G.buildings.sync(snap.blds, snap.winner);
  if (G.chopUi && snap.cut) G.chopUi.sync(snap.cut);
  for (const e of snap.ev) {
    if (e.e === 'chopsel' || e.e === 'chopdone' || e.e === 'chopcancel' || e.e === 'chophit') { if (G.chopUi) G.chopUi.onEvent(e); continue; }
    if (e.e === 'sansfx') { if (G.sansFx) G.sansFx.onEvent(e); continue; }
    if (e.e === 'akfx') { if (G.akFx) G.akFx.onEvent(e); continue; }
    if (e.e === 'zbfx') { if (G.zbFx) G.zbFx.onEvent(e); continue; }
    if (e.e === 'towerhit' || e.e === 'fountainhit') { if (G.buildings) G.buildings.onEvent(e); continue; }
    if (e.e === 'tpstart' || e.e === 'tpdone' || e.e === 'tpcancel' || e.e === 'botcmd') { if (G.tpUi) G.tpUi.onEvent(e); continue; }
    if (e.e === 'herokill') { if (G.killFeed) G.killFeed.add(e); continue; }
    if (e.e === 'creepatk') { if (G.creeps) G.creeps.onEvent(e); continue; }
    if (e.id === undefined || e.id === G.meId) { if (G.heroView) G.heroView.onEvent(e); }
    else if (G.remotes) G.remotes.onEvent(e);
  }
}

// Локальный матч в браузере (если сервер недоступен): тот же match.js + боты
export function createLocalMatchNet(G, players) {
  const match = createMatch({ players: players.map((p, i) => ({ id: i + 1, team: p.team, bot: i !== 0, diff: p.diff || 'medium', name: p.name, hero: p.hero, role: p.role })), debug: true });
  attachBots(match);
  const net = {
    kind: 'local', smooth: false,
    send: cmd => match.command(G.meId, cmd),
    step(dt) { match.tick(dt); const snap = match.snapshot(G.meId); setNow(snap.t); applyMatchSnapshot(G, snap); match.flushEvents(); },
    close() {}
  };
  net.step(0);
  return net;
}

// Матч на сервере: шлём {type:'start', players}, дальше получаем msnap
export function connectMatch(G, players, timeoutMs = 2500, online = null) {   // online = { room, hero } — матч с друзьями: заходим в комнату и ждём остальных
  return new Promise(resolve => {
    let ws, net = null, simT = 0, recvAt = 0, done = false;
    const finish = v => { if (!done) { done = true; clearTimeout(timer); resolve(v); } };
    const timer = setTimeout(() => { try { ws && ws.close(); } catch (e) { /* ок */ } finish(null); }, timeoutMs);
    try { ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws'); } catch (e) { return finish(null); }
    ws.onopen = () => ws.send(JSON.stringify(online ? { type: 'join', room: online.room, hero: online.hero } : { type: 'start', players: players.map(p => ({ team: p.team, name: p.name, diff: p.diff, hero: p.hero, role: p.role })) }));
    const pingT = setInterval(() => { if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: 'ping', t: performance.now() })); }, 2000);   // замер пинга
    ws.onmessage = m => {
      let snap; try { snap = JSON.parse(m.data); } catch (e) { return; }
      if (snap && snap.type === 'pong') { G.ping = Math.round(performance.now() - snap.t); const el = document.getElementById('g-ping'); if (el) { el.textContent = 'Пинг ' + G.ping + ' мс'; el.style.color = G.ping < 80 ? '#9f9' : G.ping < 160 ? '#fd6' : '#f77'; } return; }
      if (!snap || snap.type !== 'msnap') return;
      simT = snap.t; recvAt = performance.now();
      applyMatchSnapshot(G, snap);
      if (!net) {
        net = {
          kind: 'server', smooth: true,
          send: cmd => { if (ws.readyState === 1) ws.send(JSON.stringify(cmd)); },
          step() { setNow(simT + (performance.now() - recvAt) / 1000); },
          close() { clearInterval(pingT); ws.onclose = null; try { ws.close(); } catch (e) { /* ок */ } }
        };
        finish(net);
      }
    };
    ws.onerror = () => finish(null);
    ws.onclose = () => { clearInterval(pingT); if (!net) finish(null); else if (G.onDisconnect) G.onDisconnect(); };
  });
}
