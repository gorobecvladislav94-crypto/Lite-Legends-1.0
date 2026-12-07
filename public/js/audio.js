// Звук: фоновая музыка (зациклена), громкость и «выкл.» в настройках, боевые звуки интерфейса и ударов.
// Все эффекты синтезируются кодом (WebAudio), отдельных файлов не нужно.
import { getHero } from './shared/data.js';
const KEY = 'mygame_audio_v1';
const cfg = { music: 0.5, musicMuted: false, sfx: 0.7, sfxMuted: false, voice: 0.8, voiceMuted: false,
  mtMenu: 1, mtMenuMuted: false, mtDraft: 1, mtDraftMuted: false, mtPregame: 1, mtPregameMuted: false, mtBattle: 1, mtBattleMuted: false };   // mt* — громкость и «выкл.» КАЖДОГО трека (поверх общей громкости музыки)
try { Object.assign(cfg, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* без сохранения */ }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (e) { /* не страшно */ } };

const FILES = { menu: '/audio/menu.mp3', battle: '/audio/battle.mp3', draft: '/audio/draft.mp3', buy: '/audio/buy.mp3', death: '/audio/death.mp3', kill: '/audio/kill.mp3', pregame: '/audio/pregame.mp3' };
let ctx = null, musicGain = null, sfxGain = null, voiceGain = null, noiseBuf = null;
let dest = null;   // куда сейчас играют синтезированные звуки (по умолчанию sfxGain; для звуков на карте — гейн с затуханием по расстоянию)
let wanted = null, current = null, starting = null;
const buffers = {};

const TRACKS = [['mtMenu', 'menu', 'Музыка: главное меню'], ['mtDraft', 'draft', 'Музыка: выбор героев'], ['mtPregame', 'pregame', 'Музыка: закуп и подготовка'], ['mtBattle', 'battle', 'Музыка: бой']];
const trackVol = name => { const t = TRACKS.find(x => x[1] === name); return t ? (cfg[t[0] + 'Muted'] ? 0 : cfg[t[0]]) : 1; };
function applyVol() {
  if (!ctx) return;
  if (current) { const t = ctx.currentTime; current.g.gain.cancelScheduledValues(t); current.g.gain.setTargetAtTime(trackVol(current.name), t, 0.05); }
  musicGain.gain.value = cfg.musicMuted ? 0 : cfg.music;
  sfxGain.gain.value = cfg.sfxMuted ? 0 : cfg.sfx;
  voiceGain.gain.value = cfg.voiceMuted ? 0 : cfg.voice;
}
function ensure() {
  if (ctx) return ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  musicGain = ctx.createGain(); sfxGain = ctx.createGain(); voiceGain = ctx.createGain();
  musicGain.connect(ctx.destination); sfxGain.connect(ctx.destination); voiceGain.connect(ctx.destination);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  applyVol();
  return ctx;
}
function load(name) {
  if (!buffers[name]) {
    buffers[name] = fetch(FILES[name]).then(r => r.arrayBuffer()).then(b => ctx.decodeAudioData(b)).catch(err => { delete buffers[name]; throw err; });
  }
  return buffers[name];
}
async function startMusic() {
  if (!ctx || ctx.state !== 'running' || !wanted) return;
  if ((current && current.name === wanted) || starting === wanted) return;
  const name = wanted; starting = name;
  let buf = null;
  try { buf = await load(name); } catch (e) { console.warn('Музыка не загрузилась:', name, e); }
  starting = null;
  if (!buf && name === 'pregame' && wanted === name) { wanted = 'battle'; return startMusic(); }   // файла Pre-game нет — играет боевая
  if (!buf || wanted !== name) { if (wanted !== name) startMusic(); return; }
  const t = ctx.currentTime;
  if (current) {
    const old = current;
    old.g.gain.cancelScheduledValues(t); old.g.gain.setValueAtTime(old.g.gain.value, t); old.g.gain.linearRampToValueAtTime(0, t + 0.8);
    old.src.stop(t + 0.9);
  }
  const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
  const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(trackVol(name), t + 1);
  src.connect(g); g.connect(musicGain); src.start();
  current = { name, src, g };
}
function unlock() {
  if (!ensure()) return;
  if (ctx.state !== 'running') ctx.resume().then(startMusic).catch(() => {}); else startMusic();
}

// ---------- Эффекты ----------
const live = () => ctx && ctx.state === 'running';
function env(g, t, peak, dur) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + 0.005);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
}
function noise(t, dur, type, f0, f1, peak, q = 1) {
  const n = ctx.createBufferSource(); n.buffer = noiseBuf;
  const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = q;
  f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const g = ctx.createGain(); env(g, t, peak, dur);
  n.connect(f); f.connect(g); g.connect(dest || sfxGain);
  n.start(t, Math.random() * 0.5, dur + 0.05);
}
function tone(t, f0, f1, dur, peak, type = 'sine') {
  const o = ctx.createOscillator(); o.type = type;
  o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const g = ctx.createGain(); env(g, t, peak, dur);
  o.connect(g); g.connect(dest || sfxGain); o.start(t); o.stop(t + dur + 0.05);
}
let lastHover = 0;
const sfx = {
  // наведение: тихий сухой металлический «тик»
  hover() {
    const t = ctx.currentTime;
    noise(t, 0.05, 'bandpass', 3400, 2600, 0.22, 1.4);
    tone(t, 190, 130, 0.06, 0.12);
  },
  // нажатие: тяжёлый глухой удар и короткий лязг железа
  click() {
    const t = ctx.currentTime;
    tone(t, 150, 52, 0.16, 0.7);
    noise(t, 0.07, 'bandpass', 2100, 1500, 0.35, 1.2);
    tone(t, 780, 760, 0.2, 0.09, 'triangle'); tone(t, 1190, 1170, 0.16, 0.06, 'triangle');
  },
  // Q «Огненный выдох»: шипящий поток пламени с потрескиванием
  fire() {
    const t = ctx.currentTime;
    noise(t, 0.95, 'bandpass', 500, 2400, 0.5, 0.8); noise(t, 0.9, 'lowpass', 1400, 220, 0.6); tone(t, 90, 55, 0.8, 0.35, 'sawtooth');
    for (let i = 0; i < 9; i++) noise(t + 0.05 + Math.random() * 0.8, 0.04, 'highpass', 3000, 5000, 0.18);
  },
  // W «Оглушающий удар»: глухой стук, небольшой взрыв и звон
  stun() {
    const t = ctx.currentTime;
    tone(t, 170, 40, 0.3, 1.0); noise(t, 0.22, 'lowpass', 2600, 180, 0.9); noise(t, 0.06, 'highpass', 2500, 4500, 0.4);
    tone(t + 0.02, 900, 300, 0.15, 0.25, 'square'); tone(t, 1250, 1200, 0.3, 0.06, 'triangle');
  },
  // R «Защитная стойка»: восходящий светлый перезвон — получение баффа/благословения
  buff() {
    const t = ctx.currentTime;
    [392, 494, 587, 784, 988].forEach((f, i) => { tone(t + i * 0.075, f, f * 1.01, 0.7, 0.16); tone(t + i * 0.075, f * 2, f * 2, 0.5, 0.05, 'triangle'); });
    tone(t, 196, 294, 0.7, 0.18); noise(t + 0.2, 0.5, 'highpass', 4000, 8000, 0.06);
  },
  // Sans Q «Красное поле»: низкий гул и сухой треск костей
  boneRed() {
    const t = ctx.currentTime;
    tone(t, 110, 60, 0.5, 0.5, 'sawtooth'); noise(t, 0.35, 'lowpass', 1800, 300, 0.5);
    for (let i = 0; i < 6; i++) { const d = 0.05 + i * 0.07; noise(t + d, 0.05, 'bandpass', 2600, 1800, 0.45, 1.6); tone(t + d, 420 - i * 30, 200, 0.07, 0.2, 'square'); }
  },
  // Sans W «Синее поле»: холодный звон с лёгким шорохом
  boneBlue() {
    const t = ctx.currentTime;
    [660, 880, 1320].forEach((f, i) => { tone(t + i * 0.06, f, f * 0.99, 0.55, 0.14, 'triangle'); });
    noise(t, 0.4, 'highpass', 3500, 7000, 0.12); tone(t, 220, 330, 0.4, 0.2);
    for (let i = 0; i < 4; i++) noise(t + 0.08 + i * 0.08, 0.04, 'bandpass', 2400, 1800, 0.3, 1.6);
  },
  // Sans E «Двойной луч»: нарастающий заряд и резкий разряд
  beam() {
    const t = ctx.currentTime;
    tone(t, 140, 900, 0.5, 0.3, 'sawtooth'); noise(t, 0.5, 'bandpass', 600, 4000, 0.3, 0.9);
    tone(t + 0.5, 700, 90, 0.9, 0.4, 'square'); noise(t + 0.5, 0.8, 'lowpass', 5000, 400, 0.5);
  },
  // Sans F «Телепорт»: быстрый свист вверх и хлопок
  tele() {
    const t = ctx.currentTime;
    tone(t, 300, 1800, 0.28, 0.28, 'sine'); noise(t, 0.25, 'highpass', 2000, 7000, 0.25);
    tone(t + 0.26, 200, 70, 0.25, 0.5); noise(t + 0.26, 0.12, 'bandpass', 1500, 900, 0.4, 1.2);
  },
  // F «Землетрясение»: низкий взрыв, раскалывание породы
  quake() {
    const t = ctx.currentTime;
    tone(t, 85, 24, 1.5, 0.9); tone(t, 48, 30, 1.6, 0.7, 'sawtooth'); noise(t, 1.6, 'lowpass', 3500, 60, 0.9); noise(t + 0.02, 0.25, 'bandpass', 900, 300, 0.7, 0.7);
    for (let i = 0; i < 7; i++) { const d = 0.1 + Math.random() * 0.7; noise(t + d, 0.12, 'highpass', 2000, 6000, 0.3); tone(t + d, 300, 80, 0.15, 0.25, 'square'); }
  },
  // удар рыцаря: глухой удар по телу, шорох и звон стали
  hit() {
    const t = ctx.currentTime, p = 0.9 + Math.random() * 0.25;
    noise(t, 0.2, 'lowpass', 2400 * p, 380, 0.9);
    tone(t, 120 * p, 42, 0.24, 0.9);
    noise(t, 0.09, 'highpass', 2200, 3800, 0.3);
    tone(t, 1480 * p, 1450 * p, 0.28, 0.07, 'triangle'); tone(t, 2290 * p, 2260 * p, 0.2, 0.045, 'triangle'); tone(t, 3150 * p, 3100 * p, 0.14, 0.03, 'triangle');
  }
};
async function playFile(name, vol = 1) {   // короткий звук из файла (покупка)
  if (!live() || cfg.sfxMuted || cfg.sfx <= 0) return;
  try { const b = await load(name), s = ctx.createBufferSource(), g = ctx.createGain(); s.buffer = b; g.gain.value = vol; s.connect(g); g.connect(sfxGain); s.start(); } catch (e) { /* без звука */ }
}
// Звуки на карте слышны только возле камеры: listener — точка, куда смотрит камера; дальше MAX_HEAR ничего не слышно
const MAX_HEAR = 38, listener = { x: 0, z: 0 };
function playAt(name, x, z) {
  if (!live() || cfg.sfxMuted || cfg.sfx <= 0 || !sfx[name]) return;
  const d = Math.hypot(x - listener.x, z - listener.z); if (d >= MAX_HEAR) return;
  const g = ctx.createGain(); g.gain.value = Math.pow(1 - d / MAX_HEAR, 1.4); g.connect(sfxGain);
  dest = g; try { sfx[name](); } finally { dest = null; }
}
// Свой звук способности (файл из public/audio или загруженный в админ-панели): играет возле камеры с затуханием по расстоянию
const customBuf = {};
async function playFileAt(file, x, z) {
  if (!live() || cfg.sfxMuted || cfg.sfx <= 0) return;
  const d = Math.hypot(x - listener.x, z - listener.z); if (d >= MAX_HEAR) return;
  try {
    const url = '/audio/' + file;
    if (!customBuf[url]) customBuf[url] = fetch(url).then(r => r.arrayBuffer()).then(b => ctx.decodeAudioData(b)).catch(e => { delete customBuf[url]; throw e; });
    const b = await customBuf[url], src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = b; g.gain.value = Math.pow(1 - d / MAX_HEAR, 1.4); src.connect(g); g.connect(sfxGain); src.start();
  } catch (e) { /* файл не найден или не декодируется — без звука */ }
}
// Смерть своего героя: музыка боя обрывается, играет звук смерти, потом музыка возвращается
async function playKill() {
  if (!live() || cfg.sfxMuted || cfg.sfx <= 0) return;
  let b; try { b = await load('kill'); } catch (e) { return; }
  const s = ctx.createBufferSource(); s.buffer = b; s.connect(sfxGain); s.start();
}
async function playDeath() {
  if (!live() || cfg.sfxMuted || cfg.sfx <= 0) return;
  let b; try { b = await load('death'); } catch (e) { return; }
  const t = ctx.currentTime; musicGain.gain.cancelScheduledValues(t); musicGain.gain.setTargetAtTime(0, t, 0.04);
  const s = ctx.createBufferSource(); s.buffer = b; s.connect(sfxGain); s.start(t);
  s.onended = () => { const n = ctx.currentTime; musicGain.gain.cancelScheduledValues(n); musicGain.gain.setTargetAtTime(cfg.musicMuted ? 0 : cfg.music, n, 0.6); };
}
// Реплики героя (админ-панель → «Звуки героя»): при приказе идти/атаковать.
// Один общий канал: следующая реплика звучит не раньше чем через 15 с после предыдущей (любой файл, любой приказ),
// две последние реплики не повторяются (если файлов хватает); берутся только загруженные в админ-панели файлы героя.
const VOICE_GAP_MS = 15000;
let voiceSrc = null, voiceAt = -1e9;
const voiceRecent = [];   // последние сыгранные файлы (новые в конце)
async function playVoice(heroId) {
  if (cfg.voiceMuted || cfg.voice <= 0 || !heroId) return;
  if (ctx && ctx.state !== 'running') { try { await ctx.resume(); } catch (e) { /* ждём жеста пользователя */ } }
  if (!live()) return;
  const files = [...new Set(getHero(heroId).voice || [])]; if (!files.length) return;
  const now = performance.now();
  if (now - voiceAt < VOICE_GAP_MS) return;   // с прошлой реплики не прошло 15 с — молчим
  const keep = Math.min(2, files.length - 1);   // сколько последних реплик исключаем (если файлов мало — меньше)
  const skip = keep > 0 ? voiceRecent.slice(-keep) : [];
  let c = files.filter(f => !skip.includes(f)); if (!c.length) c = files;
  const f = c[Math.floor(Math.random() * c.length)];
  const prevAt = voiceAt; voiceAt = now; voiceRecent.push(f); if (voiceRecent.length > 4) voiceRecent.shift();   // состояние ставим сразу (до await), иначе быстрые клики запускают сразу несколько файлов
  try {
    const url = '/audio/' + f;
    if (!customBuf[url]) customBuf[url] = fetch(url).then(r => r.arrayBuffer()).then(b => ctx.decodeAudioData(b)).catch(e => { delete customBuf[url]; throw e; });
    const b = await customBuf[url];
    if (voiceSrc) { try { voiceSrc.stop(); } catch (e) {} }
    const s = ctx.createBufferSource(); s.buffer = b; s.connect(voiceGain); voiceSrc = s; s.start();
  } catch (e) { voiceAt = prevAt; const k = voiceRecent.lastIndexOf(f); if (k >= 0) voiceRecent.splice(k, 1); /* файл не найден — без звука, таймер не сжигаем */ }
}
function play(name) { if (live() && !cfg.sfxMuted && cfg.sfx > 0) sfx[name](); }

export const Sound = {
  cfg, TRACKS,
  music(name) { wanted = name; startMusic(); },
  hover() { const n = performance.now(); if (n - lastHover < 40) return; lastHover = n; play('hover'); },
  click() { play('click'); },
  hit() { play('hit'); },
  buy() { playFile('buy', 0.9); },
  death() { playDeath(); },
  kill() { playKill(); },
  voice(heroId) { playVoice(heroId); },
  setListener(x, z) { listener.x = x; listener.z = z; },
  hitAt(x, z) { playAt('hit', x, z); },
  shotAt(x, z) { playFileAt('kasha_shot.mp3', x, z); },   // выстрел из пистолета Kasha
  // heroId — чей герой применил способность: у героя в data.js (sounds) может быть свой файл вместо встроенного звука ИИ
  cast(key, x, z, heroId) {
    const sd = (getHero(heroId).sounds || {})[key];
    if (sd && !sd.ai && sd.file) { playFileAt(sd.file, x, z); return; }
    playAt((heroId === 'sans' ? { q: 'boneRed', w: 'boneBlue', e: 'beam', f: 'tele' } : { q: 'fire', w: 'stun', r: 'buff', f: 'quake' })[key], x, z);   // e (у Knight) и r (у Sans) — пассивки, без звука
  },
  set(kind, v) { cfg[kind] = Math.max(0, Math.min(1, v)); applyVol(); save(); },
  mute(kind, on) { cfg[kind + 'Muted'] = !!on; applyVol(); save(); }
};
window.Sound = Sound;

// Музыка стартует после первого клика/нажатия (так требует браузер)
const SEL = 'button, .g-slot, .g-inv-slot';
['pointerdown', 'keydown'].forEach(ev => document.addEventListener(ev, unlock, true));
let hovered = null;
document.addEventListener('mouseover', e => {
  const el = e.target.closest && e.target.closest(SEL);
  if (el && el !== hovered && !el.disabled) Sound.hover();
  hovered = el || null;
}, true);
document.addEventListener('pointerdown', e => {
  const el = e.target.closest && e.target.closest(SEL);
  if (el && !el.disabled && e.button === 0) Sound.click();
}, true);
Sound.music('menu');

// ---------- Кнопка громкости в главном меню ----------
const topbar = document.querySelector('.topbar');
if (topbar) {
  const st = document.createElement('style');
  st.textContent = '#snd-btn{margin-left:auto;background:none;border:1px solid var(--line);border-radius:6px;color:var(--text);font-size:18px;padding:6px 12px;cursor:pointer}' +
    '#snd-btn:hover{border-color:var(--accent-2)}' +
    '#snd-panel{display:none;position:fixed;top:68px;right:24px;width:300px;max-height:80vh;overflow:auto;padding:16px;background:#0d1117;border:1px solid var(--line);border-radius:8px;z-index:60;box-shadow:0 10px 30px rgba(0,0,0,.6)}' +
    '#snd-panel.open{display:block}#snd-panel .r{margin-bottom:14px;font-size:14px}#snd-panel .r span{display:block;margin-bottom:6px;color:var(--muted);letter-spacing:1px;text-transform:uppercase;font-size:11px}' +
    '#snd-panel input[type=range]{width:100%}#snd-panel label{font-size:13px;color:var(--text);cursor:pointer}';
  document.head.appendChild(st);
  const btn = document.createElement('button'); btn.id = 'snd-btn'; btn.type = 'button'; btn.textContent = '🔊';
  topbar.appendChild(btn);
  const panel = document.createElement('div'); panel.id = 'snd-panel';
  const row = (kind, label) => '<div class="r"><span>' + label + '</span><input type="range" min="0" max="100" data-k="' + kind + '" value="' + Math.round(cfg[kind] * 100) + '">' +
    '<label><input type="checkbox" data-m="' + kind + '"' + (cfg[kind + 'Muted'] ? ' checked' : '') + '> Выключить</label></div>';
  panel.innerHTML = row('music', 'Общая громкость музыки') + TRACKS.map(t => row(t[0], t[2])).join('') + row('sfx', 'Звуки интерфейса');
  document.body.appendChild(panel);
  panel.querySelectorAll('[data-k]').forEach(i => i.addEventListener('input', () => Sound.set(i.dataset.k, i.value / 100)));
  panel.querySelectorAll('[data-m]').forEach(i => i.addEventListener('change', () => Sound.mute(i.dataset.m, i.checked)));
  btn.addEventListener('click', e => { e.stopPropagation(); panel.classList.toggle('open'); });
  document.addEventListener('click', e => { if (!panel.contains(e.target) && e.target !== btn) panel.classList.remove('open'); });
}
