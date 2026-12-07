// Простой игровой сервер. Внешние программы не нужны, только Node.js.
// Что он делает сейчас:
//   1. Отдаёт игру (папка public) в браузер.
//   2. Регистрирует игроков и пускает их в аккаунт.
//   3. Хранит аккаунты в файле data/accounts.json (пароли в зашифрованном виде).
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const wsLite = require('./ws-lite');
const { createSocial } = require('./social');

const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = path.join(__dirname, 'data');
const ACCOUNTS_FILE = path.join(DATA_DIR, 'accounts.json');
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 дней

// ---------- Хранилище аккаунтов ----------
fs.mkdirSync(DATA_DIR, { recursive: true });

// accounts: { "логин в нижнем регистре": { login, salt, hash, createdAt } }
let accounts = {};
if (fs.existsSync(ACCOUNTS_FILE)) {
  try {
    accounts = JSON.parse(fs.readFileSync(ACCOUNTS_FILE, 'utf8'));
  } catch (e) {
    console.error('Не удалось прочитать data/accounts.json. Файл повреждён.');
    console.error('Сервер остановлен, чтобы не затереть данные. Подробности:', e.message);
    process.exit(1);
  }
}

// Сохраняем через временный файл, чтобы при сбое не получить половину данных
function saveAccounts() {
  const tmp = ACCOUNTS_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(accounts, null, 2));
  fs.renameSync(tmp, ACCOUNTS_FILE);
}

// ---------- Пароли ----------
function hashPassword(password, salt) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (err, key) => (err ? reject(err) : resolve(key)));
  });
}

const DUMMY_SALT = crypto.randomBytes(16);

// ---------- Проверка данных (те же правила, что и в окне входа) ----------
function validateLogin(login) {
  if (typeof login !== 'string' || !login) return 'Введите логин';
  if (login.length < 3) return 'Логин должен содержать минимум 3 символа';
  if (login.length > 16) return 'Логин должен быть не длиннее 16 символов';
  if (!/^[\p{L}\p{N}_.\-]+$/u.test(login)) {
    return 'Логин может содержать только буквы, цифры и символы _ . -';
  }
  return '';
}

function validateNewPassword(pass) {
  if (typeof pass !== 'string' || !pass) return 'Введите пароль';
  if (pass.length < 6) return 'Пароль должен содержать минимум 6 символов';
  if (pass.length > 128) return 'Пароль должен быть не длиннее 128 символов';
  if (!/\d/.test(pass)) return 'В пароле должна быть хотя бы одна цифра';
  if (!/[^\p{L}\p{N}\s]/u.test(pass)) {
    return 'В пароле должен быть хотя бы один специальный символ, например: @ . ! # $';
  }
  return '';
}

// ---------- Сессии (кто сейчас вошёл) ----------
const sessions = new Map(); // токен -> { key, expires }
// Сессии хранятся в data/sessions.json: после перезапуска сервера игрок остаётся в аккаунте (вход сохраняется на 30 дней)
const SESSIONS_FILE = path.join(DATA_DIR, 'sessions.json');
try { for (const [t, s] of Object.entries(JSON.parse(fs.readFileSync(SESSIONS_FILE, 'utf8')))) if (s && s.expires > Date.now() && accounts[s.key]) sessions.set(t, s); } catch (e) { /* файла ещё нет */ }
let sessSaveTimer = null;
function saveSessions() {
  clearTimeout(sessSaveTimer);
  sessSaveTimer = setTimeout(() => { try { const tmp = SESSIONS_FILE + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(Object.fromEntries(sessions))); fs.renameSync(tmp, SESSIONS_FILE); } catch (e) { /* не критично */ } }, 300);
}

function createSession(key) {
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, { key, expires: Date.now() + SESSION_TTL_MS });
  saveSessions();
  return token;
}

function getSession(req) {
  const token = parseCookies(req).sid;
  if (!token) return null;
  const s = sessions.get(token);
  if (!s) return null;
  if (s.expires < Date.now()) {
    sessions.delete(token);
    return null;
  }
  return { token, key: s.key };
}

function parseCookies(req) {
  const out = {};
  (req.headers.cookie || '').split(';').forEach(part => {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  });
  return out;
}

function cookieHeader(req, token, maxAgeSec) {
  const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
  return `sid=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAgeSec}${secure}`;
}

setInterval(() => {
  const now = Date.now();
  for (const [token, s] of sessions) if (s.expires < now) sessions.delete(token);
}, 10 * 60 * 1000).unref();

// ---------- Защита от подбора паролей ----------
const attempts = new Map(); // ip -> [время попыток]
const MAX_ATTEMPTS = 20;
const WINDOW_MS = 60 * 1000;

// Заголовку cf-connecting-ip верим только за настоящим прокси (TRUST_PROXY=1): иначе его подделывают,
// чтобы обойти ограничение попыток.
let TRUST_PROXY = process.env.TRUST_PROXY === '1';   // включается и сам, когда сервер поднимает туннель (HOST — только локальный)
function clientIp(req) {
  return (TRUST_PROXY && req.headers['cf-connecting-ip']) || req.socket.remoteAddress || 'unknown';
}

function tooManyAttempts(req) {
  const ip = clientIp(req);
  const now = Date.now();
  const list = (attempts.get(ip) || []).filter(t => now - t < WINDOW_MS);
  list.push(now);
  attempts.set(ip, list);
  return list.length > MAX_ATTEMPTS;
}

setInterval(() => {
  const now = Date.now();
  for (const [ip, list] of attempts) {
    if (!list.some(t => now - t < WINDOW_MS)) attempts.delete(ip);
  }
}, 5 * 60 * 1000).unref();

// ---------- Вспомогательное ----------
function sendJson(res, status, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders
  });
  res.end(body);
}

function readJson(req, limit = 10 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', chunk => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error('too_big'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        resolve(parsed && typeof parsed === 'object' ? parsed : {});
      } catch (e) {
        reject(new Error('bad_json'));
      }
    });
    req.on('error', reject);
  });
}

// ---------- Админ-настройки (админ-панель в меню → Главная) ----------
// data/admin.json хранит только ОТЛИЧИЯ от значений в коде (см. data.js applyAdminConfig). Код доступа — переменная ADMIN_CODE (по умолчанию ниже).
// Это защита «от шутников», не настоящая: позже будет доступ по id аккаунта.
// Правки карты (редактор в админ-панели): data/map-edits.json → { b:{idx:{x,z,rot,hs}}, c:{idx:{x,z,del}}, o:{idx:{x,z,s,rot,del}} }
const MAP_FILE = path.join(DATA_DIR, 'map-edits.json');
let mapEdits = null; try { mapEdits = JSON.parse(fs.readFileSync(MAP_FILE, 'utf8')); } catch (e) { mapEdits = null; }
const cleanMapEdits = raw => {
  const out = { b: {}, c: {}, o: {}, n: [], g: [], tr: [] }, n = (v, a, b) => (typeof v === 'number' && isFinite(v) && v >= a && v <= b ? Math.round(v * 100) / 100 : undefined);
  for (const k of ['b', 'c', 'o']) { const src = raw && raw[k]; if (!src || typeof src !== 'object') continue;
    for (const i of Object.keys(src).slice(0, 3000)) { if (!/^\d{1,5}$/.test(i) || !src[i] || typeof src[i] !== 'object') continue; const e = src[i], r = {};
      for (const f of ['x', 'z']) { const v = n(e[f], -100, 100); if (v !== undefined) r[f] = v; }
      const rot = n(e.rot, -50, 50); if (rot !== undefined) r.rot = rot;
      const sc = n(k === 'b' ? e.hs : e.s, 0.31, 5.9); if (sc !== undefined) r[k === 'b' ? 'hs' : 's'] = sc;
      if (k !== 'b' && e.del === true) r.del = true;
      if (Object.keys(r).length) out[k][i] = r; } }
  if (raw && Array.isArray(raw.g)) for (const q of raw.g.slice(0, 600)) { const x = n(q && q.x, -110, 110), z = n(q && q.z, -110, 110), r = n(q && q.r, 0.5, 20); if (x !== undefined && z !== undefined && r !== undefined && ['grass', 'dirt', 'stone', 'sand', 'snow', 'dark', 'lava', 'water'].includes(q.t)) out.g.push({ x, z, r, t: q.t }); }
  if (raw && Array.isArray(raw.tr)) for (const q of raw.tr.slice(0, 60)) { if (!Array.isArray(q) || q.length !== 4) continue; const v = q.map(a => n(a, -110, 110)); if (v.every(a => a !== undefined)) out.tr.push(v); }
  // Комментарии для нейросети в точках карты: { x, z, t } — в игре не участвуют и клиентам не отдаются (только админу)
  if (raw && Array.isArray(raw.n)) for (const q of raw.n.slice(0, 200)) { const x = n(q && q.x, -100, 100), z = n(q && q.z, -100, 100), t = q && typeof q.t === 'string' ? q.t.trim().slice(0, 2000) : ''; if (x !== undefined && z !== undefined && t) out.n.push({ x, z, t }); }
  return out;
};
const pubMap = m => { if (!m) return null; const { n, ...rest } = m; return rest; };
const ADMIN_FILE = path.join(DATA_DIR, 'admin.json');
const ADMIN_CODE = process.env.ADMIN_CODE || 'lite-admin';   // запасной вход по коду — ТОЛЬКО пока не задан ни один админ-аккаунт
let adminCfg = { heroes: {}, items: {}, recipes: [], creatures: {} };   // публичная часть (отдаётся всем через /api/config)
const GLOBAL_NOTE = '__global';                          // главный комментарий ко всей игре (не привязан к предмету/герою)
let adminNotes = {};                                      // сообщения нейросети к предметам { id: текст } — только в admin.json и в панели, в /api/config НЕ попадают
let fileAdmins = [];                                      // id аккаунтов-админов из data/admin.json (поле admins; в /api/config не попадает)
try {
  if (fs.existsSync(ADMIN_FILE)) {
    const j = JSON.parse(fs.readFileSync(ADMIN_FILE, 'utf8'));
    if (j && typeof j === 'object') {
      adminCfg = { heroes: j.heroes || {}, items: j.items || {}, recipes: Array.isArray(j.recipes) ? j.recipes : [], creatures: j.creatures && typeof j.creatures === 'object' ? j.creatures : {} };
      if (j.notes && typeof j.notes === 'object' && !Array.isArray(j.notes)) for (const k of Object.keys(j.notes)) if (typeof j.notes[k] === 'string' && j.notes[k].trim()) adminNotes[k] = j.notes[k].slice(0, 6000);
      if (Array.isArray(j.admins)) fileAdmins = j.admins.filter(x => typeof x === 'string').map(x => x.trim().toLowerCase()).filter(Boolean);
    }
  }
} catch (e) { console.warn('admin.json повреждён, игнорируем:', e.message); }
// Админы: id аккаунта (= логин в нижнем регистре) из переменной окружения ADMIN_IDS (через запятую) и/или поля admins в data/admin.json
const adminIds = () => new Set(['admin', ...fileAdmins, ...String(process.env.ADMIN_IDS || '').split(',').map(x => x.trim().toLowerCase()).filter(Boolean)]);
// Имена файлов (иконка/модель/звук) — только безопасные символы
function scrubNames(o) {
  if (!o || typeof o !== 'object') return;
  for (const k of Object.keys(o)) {
    if (typeof o[k] === 'string' && (k === 'icon' || k === 'model' || k === 'file') && !/^[A-Za-z0-9_.-]{0,80}$/.test(o[k])) delete o[k];
    else if (o[k] && typeof o[k] === 'object') scrubNames(o[k]);
  }
}
// Загрузки из админ-панели лежат в data/uploads/{icons,models,audio} и отдаются по тем же URL, что и файлы игры (/icons/…, /models/…, /audio/…), если такого файла нет в public
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const UP = { icon: { dir: 'icons', max: 2 * 1024 * 1024 }, model: { dir: 'models', max: 40 * 1024 * 1024 }, audio: { dir: 'audio', max: 12 * 1024 * 1024 } };
function sniffUpload(kind, b) {   // тип определяем по первым байтам, а не по имени
  if (kind === 'icon') return b.length > 8 && b[0] === 0x89 && b.toString('latin1', 1, 4) === 'PNG' ? 'png' : null;
  if (kind === 'model') return b.toString('latin1', 0, 4) === 'glTF' ? 'glb' : null;
  if (b.toString('latin1', 0, 3) === 'ID3' || (b[0] === 0xFF && (b[1] & 0xE0) === 0xE0)) return 'mp3';
  if (b.toString('latin1', 0, 4) === 'OggS') return 'ogg';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WAVE') return 'wav';
  return null;
}
function readRaw(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > limit) { reject(new Error('too_big')); req.destroy(); return; } chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks))); req.on('error', reject);
  });
}
let dataModule = null;
const adminFails = new Map();
// Доступ: 1) аккаунт, чей id в списке админов (по cookie сессии); 2) пока список админов пуст — запасной код ADMIN_CODE (с ограничением попыток).
// Возвращает true / false / 'many'. Свой id игрок видит на экране входа в панель — его и вписывают в ADMIN_IDS или data/admin.json → admins.
function adminOk(req, code) {
  const ids = adminIds(), s = getSession(req);
  if (s && accounts[s.key] && ids.has(s.key)) return true;   // аккаунт «admin» (и из ADMIN_IDS/admin.json) входит без кода; остальные — по ADMIN_CODE (тестеры)
  if (typeof code !== 'string' || !code) return false;   // пустой код — не попытка подбора
  const ip = clientIp(req), now = Date.now(), l = (adminFails.get(ip) || []).filter(t => now - t < 60000);
  if (l.length >= 5) return 'many';
  if (typeof code === 'string' && code.length === ADMIN_CODE.length && crypto.timingSafeEqual(Buffer.from(code), Buffer.from(ADMIN_CODE))) return true;
  l.push(now); adminFails.set(ip, l); return false;
}
const adminDenied = (req, res, ok) => {   // ответ на отказ; подсказывает id аккаунта, если вошли, и можно ли входить кодом
  if (ok === 'many') return sendJson(res, 429, { error: 'Слишком много попыток. Подождите минуту' });
  return sendJson(res, 403, { error: 'Неверный админ-код', codeAllowed: true });
};
// Оставляем только известные поля и тот же тип, что у значения из кода: числа — числа (с ограничением), строки — строки, массивы — той же длины.
function sanitizeAdmin(v, def) {
  if (typeof def === 'number') return typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 1e7 ? v : undefined;
  if (typeof def === 'string') return typeof v === 'string' ? v.slice(0, 600) : undefined;
  if (typeof def === 'boolean') return typeof v === 'boolean' ? v : undefined;
  if (Array.isArray(def)) { if (!Array.isArray(v) || v.length !== def.length) return undefined; const a = def.map((d, i) => sanitizeAdmin(v[i], d)); return a.some(x => x === undefined) ? undefined : a; }
  if (def && typeof def === 'object') { if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined; const o = {}; for (const k of Object.keys(def)) if (k in v && k !== 'area') { const x = sanitizeAdmin(v[k], def[k]); if (x !== undefined) o[k] = x; } return o; }
  return undefined;
}
// ----- Предметы и рецепты из панели: явный валидатор (для новых предметов нет «значения из кода») -----
const ITEM_ID = /^[a-z0-9_-]{2,40}$/;
const BONUS_KEYS_OK = ['str', 'agi', 'int', 'armor', 'mr', 'damage', 'maxHp', 'maxMana', 'hpRegen', 'hpRegenPct', 'manaRegen', 'manaRegenPct', 'ms', 'as', 'lifesteal', 'spellVamp', 'physEvasion', 'magEvasion'];
const numIn = (v, lo, hi) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : undefined);
const strIn = (v, max) => (typeof v === 'string' ? v.slice(0, max) : undefined);
function cleanBonus(b) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) return undefined;
  const o = {}; for (const k of BONUS_KEYS_OK) { const x = numIn(b[k], -100000, 100000); if (x !== undefined && x !== 0) o[k] = x; }
  return o;
}
function cleanActive(a) {
  if (a === null) return null;   // null — убрать активку
  if (!a || typeof a !== 'object' || Array.isArray(a)) return undefined;
  const cd = numIn(a.cd, 0, 3600), dur = numIn(a.dur, 0, 600), bonus = cleanBonus(a.bonus || {}), name = strIn(a.name, 40);
  if (cd === undefined || dur === undefined || !bonus || !name || !name.trim()) return undefined;
  const o = { name: name.trim(), cd, dur, bonus };
  const mana = numIn(a.mana, 0, 10000); if (mana) o.mana = mana;
  const hpCost = numIn(a.hpCost, 0, 100000); if (hpCost) o.hpCost = hpCost;   // расход здоровья при использовании
  const desc = strIn(a.desc, 600); if (desc && desc.trim()) o.desc = desc.trim();
  if (a.trail === true) o.trail = true;
  if (a.vfx === 'aura' || a.vfx === 'aura_blue' || a.vfx === 'leaves' || a.vfx === 'blood') o.vfx = a.vfx;   // визуальный эффект баффа (client/buffvfx.js)
  for (const f of ['oneUse', 'allyUse', 'chop']) if (a[f] === true) o[f] = true;   // разовое / на союзников / после рубки дерева
  if (a.breakOnDmg === true) { o.breakOnDmg = true; o.breakFrom = cleanFrom(a.breakFrom); }   // бафф слетает при уроне от отмеченных источников
  if (a.shield && typeof a.shield === 'object' && !Array.isArray(a.shield)) {   // щит: ХП физического и/или магического (0/пусто = нет этого щита)
    const nz = v => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.min(Math.round(v), 100000) : 0);   // мусор/минус → 0 (щита нет), предмет при этом НЕ отбрасывается
    const ph = nz(a.shield.phys), mg = nz(a.shield.magic);
    if (ph > 0 || mg > 0) { o.shield = {}; if (ph > 0) o.shield.phys = ph; if (mg > 0) o.shield.magic = mg; }
  }
  if (a.chopTime !== undefined && a.chopTime !== null && a.chopTime !== '') { const ct = numIn(a.chopTime, 0, 60); if (ct === undefined) return undefined; o.chopTime = ct; }   // время рубки дерева у «топора», с (0 = мгновенно)
  return o;
}
// От кого слетает: только известные источники, без повторов
const BREAK_FROM_OK = ['hero', 'creep', 'neutral'];
function cleanFrom(v) { return Array.isArray(v) ? BREAK_FROM_OK.filter(k => v.includes(k)) : []; }
// Пассивки, отключаемые уроном: { from:[…], time } или null (убрать)
function cleanPasBreak(p) {
  if (p === null) return null;
  if (!p || typeof p !== 'object' || Array.isArray(p)) return undefined;
  const time = numIn(p.time === undefined ? 3 : p.time, 0, 600); if (time === undefined) return undefined;
  return { from: cleanFrom(p.from), time: time > 0 ? time : 3 };
}
// Поля предмета; isNew — все обязательные поля должны быть (новый предмет), иначе проверяем только присланные (правка предмета из кода)
function cleanPassives(p) {   // несколько пассивных способностей предмета: [{ name, desc?, cd?, mana? }]
  if (p === null) return null;
  if (!Array.isArray(p) || p.length > 8) return undefined;
  const out = [];
  for (const q of p) {
    if (!q || typeof q !== 'object') return undefined;
    const name = typeof q.name === 'string' ? q.name.trim().slice(0, 40) : ''; if (!name) return undefined;
    const o = { name }; const desc = typeof q.desc === 'string' ? q.desc.trim().slice(0, 400) : ''; if (desc) o.desc = desc;
    if (typeof q.cd === 'number' && q.cd > 0 && q.cd <= 3600) o.cd = q.cd; if (typeof q.mana === 'number' && q.mana > 0 && q.mana <= 10000) o.mana = q.mana;
    out.push(o);
  }
  return out;
}
function cleanItem(c, isNew, cats) {
  if (!c || typeof c !== 'object' || Array.isArray(c)) return undefined;
  const o = {};
  if ('name' in c) { const x = strIn(c.name, 60); if (!x || !x.trim()) return undefined; o.name = x.trim(); }
  if ('price' in c) { const x = numIn(c.price, 0, 100000); if (x === undefined) return undefined; o.price = Math.round(x); }
  if ('desc' in c) { const x = strIn(c.desc, 600); if (x === undefined) return undefined; o.desc = x; }
  if ('cat' in c) { if (!cats.includes(c.cat)) return undefined; o.cat = c.cat; }
  if ('bonus' in c) { const x = cleanBonus(c.bonus); if (!x) return undefined; o.bonus = x; }
  if ('active' in c) { const x = cleanActive(c.active); if (x === undefined) return undefined; o.active = x; }
  if ('pasBreak' in c) { const x = cleanPasBreak(c.pasBreak); if (x === undefined) return undefined; o.pasBreak = x; }
  if ('passives' in c) { const x = cleanPassives(c.passives); if (x === undefined) return undefined; o.passives = x; }
  if (isNew) { if (!o.name || o.price === undefined || !o.cat) return undefined; o.desc = o.desc || ''; o.bonus = o.bonus || {}; if (o.active === null) delete o.active; if (o.pasBreak === null) delete o.pasBreak; if (o.passives === null) delete o.passives; }
  return o;
}
// Рецепты: результат и компоненты — существующие предметы (не телепорт), 2–6 компонентов, результат не входит в собственные компоненты, без циклов; needs:[] — убрать рецепт из кода
function cleanRecipes(list, ids, codeRecipes, tpIds) {
  const out = [], seen = new Set();
  for (const r of Array.isArray(list) ? list.slice(0, 200) : []) {
    if (!r || typeof r.result !== 'string' || !ids.has(r.result) || tpIds.has(r.result) || seen.has(r.result) || !Array.isArray(r.needs)) continue;
    if (r.needs.length === 0) { if (codeRecipes.some(x => x.result === r.result)) { seen.add(r.result); out.push({ result: r.result, needs: [] }); } continue; }
    if (r.needs.length < 2 || r.needs.length > 6 || !r.needs.every(n => typeof n === 'string' && ids.has(n) && !tpIds.has(n) && n !== r.result)) continue;
    seen.add(r.result); out.push({ result: r.result, needs: r.needs.slice() });
  }
  // цикл: A собирается из B, а B — из A (через цепочку). Рецепты принимаем по очереди; тот, что замкнул бы цикл, отбрасываем
  const final = new Map(); for (const x of codeRecipes) final.set(x.result, x.needs);
  const cyc = id => { const st = [id], vis = new Set(); while (st.length) { const c = st.pop(); for (const n of final.get(c) || []) { if (n === id) return true; if (!vis.has(n)) { vis.add(n); st.push(n); } } } return false; };
  const ok = [];
  for (const x of out) { const prev = final.get(x.result); final.set(x.result, x.needs); if (x.needs.length && cyc(x.result)) { if (prev) final.set(x.result, prev); else final.delete(x.result); } else ok.push(x); }
  return ok;
}
// История изменений админ-панели: data/admin-history.json (последние 300 записей: время, кто, что изменилось)
const HIST_FILE = path.join(DATA_DIR, 'admin-history.json');
let adminHistory = []; try { adminHistory = JSON.parse(fs.readFileSync(HIST_FILE, 'utf8')); if (!Array.isArray(adminHistory)) adminHistory = []; } catch (e) { adminHistory = []; }
function diffCfg(a, b, na, nb) {
  const out = [], J = JSON.stringify, sec = { heroes: 'Герой', items: 'Предмет', creatures: 'Существо' };
  for (const s of Object.keys(sec)) for (const id of new Set([...Object.keys(a[s] || {}), ...Object.keys(b[s] || {})])) {
    const x = (a[s] || {})[id], y = (b[s] || {})[id]; if (J(x) === J(y)) continue;
    const keys = [...new Set([...Object.keys(x || {}), ...Object.keys(y || {})])].filter(k => J((x || {})[k]) !== J((y || {})[k]));
    out.push(sec[s] + ' ' + id + ': ' + (!x ? 'добавлено/изменено' : !y ? 'сброшено к коду' : 'изменено') + (keys.length ? ' (' + keys.join(', ') + ')' : ''));
  }
  if (J(a.recipes) !== J(b.recipes)) out.push('Крафты изменены');
  for (const k of new Set([...Object.keys(na), ...Object.keys(nb)])) if (na[k] !== nb[k]) out.push((k === '__global' ? 'Главный комментарий' : 'Комментарий ' + k) + (nb[k] ? ': ' + nb[k].slice(0, 80) : ' очищен'));
  return out;
}
function setAdminConfig(cfg, who) {
  const oldCfg = JSON.parse(JSON.stringify(adminCfg)), oldNotes = { ...adminNotes };
  const D = dataModule.DEFAULTS, cats = dataModule.SHOP_CATS.map(c => c.id), clean = { heroes: {}, items: {}, recipes: [], creatures: {} };
  for (const id of Object.keys((cfg && cfg.creatures) || {})) if (D.creatures[id]) { const c = sanitizeAdmin(cfg.creatures[id], D.creatures[id]); if (c) { delete c.name; if (Object.keys(c).length) clean.creatures[id] = c; } }   // «Существа»: только числа, только отличия
  for (const id of Object.keys((cfg && cfg.heroes) || {})) if (D.heroes[id]) {
    clean.heroes[id] = sanitizeAdmin(cfg.heroes[id], D.heroes[id]) || {};
    const vc = cfg.heroes[id] && cfg.heroes[id].voice;   // «Звуки героя»: список файлов из /audio (любой длины)
    if (Array.isArray(vc)) clean.heroes[id].voice = vc.filter(f => typeof f === 'string' && /^[\w.\- ()]{1,100}$/.test(f)).slice(0, 200);
  }
  let custom = 0;
  for (const id of Object.keys((cfg && cfg.items) || {})) {
    if (!ITEM_ID.test(id)) continue;
    const isNew = !D.items[id];
    if (isNew) {   // новый предмет: id не должен совпасть с чужим файлом иконки (способности и т.п.), не больше 200 штук
      if (++custom > 200 || fs.existsSync(path.join(PUBLIC_DIR, 'icons', id + '.png')) || id === 'item_default') continue;
    }
    const it = cleanItem(cfg.items[id], isNew, cats);
    if (it && (isNew || Object.keys(it).length)) clean.items[id] = it;
  }
  const ids = new Set([...Object.keys(D.items), ...Object.keys(clean.items)]), tpIds = new Set(dataModule.SHOP.filter(i => i.tp).map(i => i.id));
  clean.recipes = cleanRecipes(cfg && cfg.recipes, ids, D.recipes, tpIds);
  scrubNames(clean);
  adminNotes = {};   // сообщения нейросети (только для существующих предметов)
  for (const id of Object.keys((cfg && cfg.notes) || {})) { const t = strIn(cfg.notes[id], 6000), hid = id.startsWith('hero:') ? id.slice(5) : null; if ((ids.has(id) || id === GLOBAL_NOTE || (hid && D.heroes[hid])) && t && t.trim()) adminNotes[id] = t.trim(); }   // комментарии к предметам (id) и героям (hero:<id>)
  adminCfg = clean;
  dataModule.resetToDefaults(); dataModule.applyAdminConfig(adminCfg);   // новые матчи и расчёты сервера сразу используют новые значения
  const ch = diffCfg(oldCfg, adminCfg, oldNotes, adminNotes);
  if (ch.length) { adminHistory.push({ t: Date.now(), who: who || 'admin', changes: ch }); adminHistory = adminHistory.slice(-300); try { fs.writeFileSync(HIST_FILE, JSON.stringify(adminHistory)); } catch (e) { /* не критично */ } }
  const tmp = ADMIN_FILE + '.tmp'; fs.writeFileSync(tmp, JSON.stringify({ ...adminCfg, ...(Object.keys(adminNotes).length ? { notes: adminNotes } : {}), ...(fileAdmins.length ? { admins: fileAdmins } : {}) }, null, 2)); fs.renameSync(tmp, ADMIN_FILE);
}


// ---------- Туннель для игры по сети (cloudflared) ----------
// Кладём cloudflared.exe (на Linux/macOS — cloudflared) рядом с server.js, либо указываем путь в CLOUDFLARED, либо он должен быть в PATH.
// Запускается из админ-панели (вкладка «Сеть»): выдаёт адрес https://….trycloudflare.com, который отправляют друзьям.
const { spawn } = require('child_process');
const tunnel = { proc: null, state: 'off', url: '', log: [], error: '' };   // state: off | starting | up | error
function findCloudflared() {
  const names = process.platform === 'win32' ? ['cloudflared.exe'] : ['cloudflared'];
  if (process.env.CLOUDFLARED) return process.env.CLOUDFLARED;
  for (const n of names) for (const dir of [__dirname, path.join(__dirname, 'bin'), process.cwd()]) { const f = path.join(dir, n); if (fs.existsSync(f)) return f; }
  return names[0];   // из PATH
}
function startTunnel() {
  if (tunnel.proc) return;
  Object.assign(tunnel, { state: 'starting', url: '', log: [], error: '' });
  let proc;
  try { proc = spawn(findCloudflared(), ['tunnel', '--no-autoupdate', '--url', 'http://127.0.0.1:' + PORT], { windowsHide: true }); }
  catch (e) { Object.assign(tunnel, { state: 'error', error: 'Не удалось запустить cloudflared: ' + e.message }); return; }
  tunnel.proc = proc;
  if (/^(127\.|localhost$|::1$)/.test(HOST)) TRUST_PROXY = true;   // за туннелем реальный IP игрока — в cf-connecting-ip
  const onData = d => {
    for (const line of String(d).split(/\r?\n/)) {
      if (!line.trim()) continue;
      tunnel.log.push(line.slice(0, 300)); if (tunnel.log.length > 40) tunnel.log.shift();
      const m = line.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i);
      if (m && !tunnel.url) { tunnel.url = m[0]; tunnel.state = 'up'; console.log('Туннель поднят:', tunnel.url); }
    }
  };
  proc.stdout.on('data', onData); proc.stderr.on('data', onData);
  proc.on('error', e => { if (tunnel.proc && tunnel.proc !== proc) return; tunnel.proc = null; Object.assign(tunnel, { state: 'error', url: '', error: e.code === 'ENOENT' ? 'cloudflared не найден. Положите cloudflared.exe в папку с server.js (рядом с start.bat) и повторите.' : 'Ошибка cloudflared: ' + e.message }); });
  proc.on('exit', code => { if (tunnel.proc && tunnel.proc !== proc) return; const was = tunnel.state; tunnel.proc = null; if (tunnel.state !== 'error') Object.assign(tunnel, { state: was === 'off' ? 'off' : 'error', url: '', error: was === 'off' ? '' : 'Туннель остановился (код ' + code + '). Последние строки лога ниже.' }); });
}
function stopTunnel() { const p = tunnel.proc; tunnel.state = 'off'; tunnel.url = ''; tunnel.error = ''; if (p) { try { p.kill(); } catch (e) { /* уже закрыт */ } } tunnel.proc = null; }
const tunnelInfo = () => ({ state: tunnel.state, url: tunnel.url, error: tunnel.error, log: tunnel.log.slice(-8) });
process.on('exit', () => { if (tunnel.proc) try { tunnel.proc.kill(); } catch (e) { /* ignore */ } });
process.on('SIGINT', () => { stopTunnel(); process.exit(0); });

// ---------- Список файлов для окна загрузки ----------
let manifestCache = null, manifestAt = 0;
function getManifest() {
  if (manifestCache && Date.now() - manifestAt < 30000) return manifestCache;
  const out = [];
  (function walk(dir, rel) {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const r = rel + '/' + ent.name;
      if (ent.isDirectory()) walk(path.join(dir, ent.name), r);
      else if (/\.(glb|png|jpg|mp3|ogg|wav|css|js|html)$/i.test(ent.name) && r !== '/index.html') out.push({ url: r, size: fs.statSync(path.join(dir, ent.name)).size });
    }
  })(PUBLIC_DIR, '');
  manifestCache = out; manifestAt = Date.now(); return out;
}

// Простая защита от спама запросами друзей/лобби: не больше 10 действий за 5 секунд на аккаунт
const socialHits = new Map();
function tooManySocial(key) {
  const now = Date.now(), l = (socialHits.get(key) || []).filter(t => now - t < 5000); l.push(now); socialHits.set(key, l); return l.length > 10;
}

// ---------- Запросы к API ----------
async function handleApi(req, res, pathname) {
  // Настройки героев/предметов от админ-панели: читают все клиенты при загрузке (data.js)
  if (pathname === '/api/config' && req.method === 'GET') return sendJson(res, 200, { ...adminCfg, map: pubMap(mapEdits) });   // adminCfg без notes — они хранятся отдельно (adminNotes)
  // Загрузка файла (иконка png / модель glb / звук mp3, ogg, wav): тело запроса — сырой файл, код — в заголовке x-admin-code
  if (pathname === '/api/admin/upload' && req.method === 'POST') {
    const ok = adminOk(req, req.headers['x-admin-code']);
    if (ok !== true) return adminDenied(req, res, ok);
    const q = new URL(req.url, 'http://localhost').searchParams, kind = q.get('kind'), spec = UP[kind];
    if (!spec) return sendJson(res, 400, { error: 'Неизвестный тип файла' });
    let buf; try { buf = await readRaw(req, spec.max); } catch (e) { return sendJson(res, 413, { error: 'Файл слишком большой (максимум ' + Math.round(spec.max / 1048576) + ' МБ)' }); }
    const ext = sniffUpload(kind, buf);
    if (!ext) return sendJson(res, 400, { error: kind === 'icon' ? 'Нужен PNG' : kind === 'model' ? 'Нужна модель .glb' : 'Нужен звук mp3, ogg или wav' });
    const itemId = q.get('item');   // иконка предмета: файл называется ровно по id предмета (/icons/<id>.png)
    if (itemId !== null && !(kind === 'icon' && ITEM_ID.test(itemId))) return sendJson(res, 400, { error: 'Некорректный id предмета' });
    const tag = String(q.get('tag') || 'file').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 40) || 'file', name = itemId !== null ? itemId : tag + '_' + Date.now().toString(36);
    const dir = path.join(UPLOAD_DIR, spec.dir); fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, name + '.' + ext), buf);
    return sendJson(res, 200, { ok: true, name: kind === 'audio' ? name + '.' + ext : name });
  }
  if (pathname === '/api/admin/tunnel' && req.method === 'POST') {   // туннель: { code, action: 'status'|'start'|'stop' }
    let body; try { body = await readJson(req, 4096); } catch (e) { return sendJson(res, 400, { error: 'Некорректный запрос' }); }
    const ok = adminOk(req, body.code);
    if (ok !== true) return adminDenied(req, res, ok);
    if (body.action === 'start') startTunnel(); else if (body.action === 'stop') stopTunnel();
    return sendJson(res, 200, { ok: true, tunnel: tunnelInfo() });
  }
  if (pathname === '/api/admin/map' && req.method === 'POST') {
    let body; try { body = await readJson(req, 512 * 1024); } catch (e) { return sendJson(res, 400, { error: 'Некорректный запрос' }); }
    const ok = adminOk(req, body.code); if (ok !== true) return adminDenied(req, res, ok);
    if (body.get) return sendJson(res, 200, { ok: true, edits: mapEdits || { b: {}, c: {}, o: {}, n: [] } });
    mapEdits = body.reset ? null : cleanMapEdits(body.edits);
    try { if (mapEdits) fs.writeFileSync(MAP_FILE, JSON.stringify(mapEdits)); else fs.rmSync(MAP_FILE, { force: true }); } catch (e) { /* не критично */ }
    dataModule.applyAdminConfig({ map: pubMap(mapEdits) });   // новые матчи сразу строятся по новой карте
    return sendJson(res, 200, { ok: true, map: pubMap(mapEdits) });
  }
  if ((pathname === '/api/admin/check' || pathname === '/api/admin/save') && req.method === 'POST') {
    let body; try { body = await readJson(req, 512 * 1024); } catch (e) { return sendJson(res, 400, { error: 'Некорректный запрос' }); }
    const ok = adminOk(req, body.code);
    if (ok !== true) return adminDenied(req, res, ok);
    if (pathname === '/api/admin/check') return sendJson(res, 200, { ok: true, notes: adminNotes, history: adminHistory.slice(-100).reverse() });
    if (!dataModule) return sendJson(res, 503, { error: 'Сервер ещё запускается' });
    try { const ss = getSession(req); setAdminConfig(body.config, ss && ss.key ? ss.key : 'код'); } catch (e) { return sendJson(res, 500, { error: 'Не удалось сохранить' }); }
    return sendJson(res, 200, { ok: true, config: adminCfg, notes: adminNotes, history: adminHistory.slice(-100).reverse() });
  }
  // Список файлов игры для окна загрузки (имя + размер): клиент скачивает их заранее и показывает прогресс
  if (pathname === '/api/manifest' && req.method === 'GET') return sendJson(res, 200, { files: getManifest() });

  // Друзья и лобби с друзьями (см. social.js)
  if (pathname === '/api/social' || pathname.startsWith('/api/friends/') || pathname.startsWith('/api/party/')) {
    const s = getSession(req);
    if (!s || !accounts[s.key]) return sendJson(res, 401, { error: 'Не выполнен вход' });
    let body = {};
    if (req.method === 'POST') { try { body = await readJson(req); } catch (e) { return sendJson(res, 400, { error: 'Некорректный запрос' }); } }
    else if (pathname !== '/api/social') return sendJson(res, 405, { error: 'Нужен POST' });
    if (req.method === 'POST' && pathname !== '/api/social' && tooManySocial(s.key)) return sendJson(res, 429, { error: 'Слишком часто. Подождите секунду' });
    const r = social.handle(s.key, pathname, body);
    return r ? sendJson(res, r.status, r.data) : sendJson(res, 404, { error: 'Не найдено' });
  }

  // Драфт с друзьями: каждый человек отправляет свой выбор, все остальные его видят (опрос раз в секунду)
  if (pathname === '/api/room/pick' && (req.method === 'POST' || req.method === 'GET')) {
    const s = getSession(req); if (!s || !accounts[s.key]) return sendJson(res, 401, { error: 'Не выполнен вход' });
    const q = new URL(req.url, 'http://localhost').searchParams; let body = {};
    if (req.method === 'POST') { try { body = await readJson(req); } catch (e) { return sendJson(res, 400, { error: 'Некорректный запрос' }); } }
    const room = rooms.get(String(body.room || q.get('room') || ''));
    if (!room || !room.humans.has(s.key)) return sendJson(res, 404, { error: 'Комната не найдена' });
    room.picks = room.picks || {};
    if (req.method === 'POST' && dataModule.HEROES[body.hero] && !room.match) { room.picks[room.humans.get(s.key)] = body.hero; room.heroOf.set(s.key, body.hero); }
    return sendJson(res, 200, { picks: room.picks });
  }
  // Идущий бой аккаунта (если отключился) — кнопка «Вернуться в бой»
  if (pathname === '/api/active-match' && req.method === 'GET') {
    const s = getSession(req); if (!s || !accounts[s.key]) return sendJson(res, 401, { error: 'Не выполнен вход' });
    for (const r of rooms.values()) {
      if (!r.match || r.match.state.winner || !r.humans.has(s.key) || r.conns.has(s.key)) continue;
      const pid = r.humans.get(s.key), snap = r.match.snapshot(pid);
      return sendJson(res, 200, { room: r.id, hero: (snap.units.find(u => u.id === pid) || {}).hero || '', players: r.match.snapshot(pid).units.map(u => ({ team: u.team, name: u.name, bot: !!u.bot, hero: u.hero, me: u.id === pid, role: 0 })) });
    }
    return sendJson(res, 200, { room: null });
  }
  if (pathname === '/api/me' && req.method === 'GET') {
    const s = getSession(req);
    const acc = s && accounts[s.key];
    if (!acc) return sendJson(res, 401, { error: 'Не выполнен вход' });
    return sendJson(res, 200, { nickname: acc.nick || acc.login, id: s.key, avatar: acc.avatar ? s.key : null, av: acc.avTs || 0, loginCode: acc.loginCode || '' });
  }

  // Аватар игрока (картинка из аккаунта): /api/avatar/<ключ аккаунта>
  if (pathname.startsWith('/api/avatar/') && req.method === 'GET') {
    const a = accounts[decodeURIComponent(pathname.slice(12)).toLowerCase()];
    const m = a && a.avatar && /^data:image\/jpeg;base64,([A-Za-z0-9+\/=]+)$/.exec(a.avatar);
    if (!m) return sendJson(res, 404, { error: 'Нет аватара' });
    res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=300' });
    return res.end(Buffer.from(m[1], 'base64'));
  }

  // Профиль: ник, фото, пароль (только новый пароль)
  if (pathname.startsWith('/api/profile/') && req.method === 'POST') {
    const s = getSession(req), acc = s && accounts[s.key];
    if (!acc) return sendJson(res, 401, { error: 'Не выполнен вход' });
    let body; try { body = await readJson(req, 120 * 1024); } catch (e) { return sendJson(res, 400, { error: 'Некорректный запрос или слишком большой файл' }); }
    if (pathname === '/api/profile/nick') {
      const nick = typeof body.nick === 'string' ? body.nick.trim() : '';
      const err = validateLogin(nick); if (err) return sendJson(res, 400, { error: err });
      const k = nick.toLowerCase();
      for (const [key, a] of Object.entries(accounts)) if (key !== s.key && (key === k || (a.nick && a.nick.toLowerCase() === k))) return sendJson(res, 409, { error: 'Этот ник уже занят' });
      acc.nick = nick; saveAccounts(); return sendJson(res, 200, { nickname: nick });
    }
    if (pathname === '/api/profile/code') {   // код входа: 3 цифры, уникальный; пустой — отключить
      const code = typeof body.code === 'string' ? body.code.trim() : '';
      if (code === '') { delete acc.loginCode; saveAccounts(); return sendJson(res, 200, { code: '' }); }
      if (!/^\d{3}$/.test(code)) return sendJson(res, 400, { error: 'Код — ровно 3 цифры' });
      for (const [key, a] of Object.entries(accounts)) if (key !== s.key && a.loginCode === code) return sendJson(res, 409, { error: 'Этот код занят, выбери другой' });
      acc.loginCode = code; saveAccounts(); return sendJson(res, 200, { code });
    }
    if (pathname === '/api/profile/password') {
      const pw = typeof body.password === 'string' ? body.password : '';
      const err = validateNewPassword(pw); if (err) return sendJson(res, 400, { error: err });
      const salt = crypto.randomBytes(16); const hash = await hashPassword(pw, salt);
      acc.salt = salt.toString('hex'); acc.hash = hash.toString('hex'); saveAccounts(); return sendJson(res, 200, { ok: true });
    }
    if (pathname === '/api/profile/avatar') {
      const av = body.avatar;
      if (av === null) { delete acc.avatar; acc.avTs = Date.now(); saveAccounts(); return sendJson(res, 200, { ok: true, av: acc.avTs }); }
      if (typeof av !== 'string' || av.length > 90000 || !/^data:image\/jpeg;base64,[A-Za-z0-9+\/=]+$/.test(av)) return sendJson(res, 400, { error: 'Нужна картинка JPEG до ~60 КБ' });
      acc.avatar = av; acc.avTs = Date.now(); saveAccounts(); return sendJson(res, 200, { ok: true, av: acc.avTs });
    }
    return sendJson(res, 404, { error: 'Не найдено' });
  }

  // Настройки (графика, управление) хранятся в аккаунте: GET — получить, POST — сохранить (JSON до 20 КБ)
  if (pathname === '/api/settings') {
    const s = getSession(req), acc = s && accounts[s.key];
    if (!acc) return sendJson(res, 401, { error: 'Не выполнен вход' });
    if (req.method === 'GET') return sendJson(res, 200, { settings: acc.settings || null });
    if (req.method === 'POST') {
      let body; try { body = await readJson(req); } catch (e) { return sendJson(res, 400, { error: 'Некорректный запрос' }); }
      const st = body.settings;
      if (!st || typeof st !== 'object' || JSON.stringify(st).length > 20000) return sendJson(res, 400, { error: 'Некорректные настройки' });
      acc.settings = st; saveAccounts(); return sendJson(res, 200, { ok: true });
    }
  }

  if (pathname === '/api/logout' && req.method === 'POST') {
    const s = getSession(req);
    if (s) { sessions.delete(s.token); saveSessions(); }
    return sendJson(res, 200, { ok: true }, { 'Set-Cookie': cookieHeader(req, '', 0) });
  }

  if ((pathname === '/api/register' || pathname === '/api/login') && req.method === 'POST') {
    if (tooManyAttempts(req)) {
      return sendJson(res, 429, { error: 'Слишком много попыток. Подождите минуту и попробуйте снова' });
    }

    let body;
    try {
      body = await readJson(req);
    } catch (e) {
      return sendJson(res, 400, { error: 'Некорректный запрос' });
    }
    const login = typeof body.login === 'string' ? body.login.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (pathname === '/api/login' && typeof body.code === 'string' && body.code) {   // вход по коду из настроек профиля (без пароля)
      const hit = /^\d{3}$/.test(body.code) ? Object.entries(accounts).find(([, a]) => a.loginCode === body.code) : null;
      if (!hit) return sendJson(res, 401, { error: 'Неверный код' });
      const token = createSession(hit[0]);
      return sendJson(res, 200, { nickname: hit[1].nick || hit[1].login }, { 'Set-Cookie': cookieHeader(req, token, SESSION_TTL_MS / 1000) });
    }

    if (pathname === '/api/register') {
      const loginError = validateLogin(login);
      if (loginError) return sendJson(res, 400, { error: loginError, field: 'login' });
      const passError = validateNewPassword(password);
      if (passError) return sendJson(res, 400, { error: passError, field: 'password' });

      const key = login.toLowerCase();
      if (accounts[key]) return sendJson(res, 409, { error: 'Этот логин уже занят', field: 'login' });

      const salt = crypto.randomBytes(16);
      const hash = await hashPassword(password, salt);
      // Повторная проверка: пока считался хэш, логин мог занять кто-то другой
      if (accounts[key]) return sendJson(res, 409, { error: 'Этот логин уже занят', field: 'login' });

      accounts[key] = {
        login,
        salt: salt.toString('hex'),
        hash: hash.toString('hex'),
        createdAt: new Date().toISOString()
      };
      saveAccounts();

      const token = createSession(key);
      return sendJson(res, 200, { nickname: login }, {
        'Set-Cookie': cookieHeader(req, token, SESSION_TTL_MS / 1000)
      });
    }

    // вход
    const key = login.toLowerCase();
    const acc = accounts[key];
    // Хэш считаем всегда, даже если логина нет: так нельзя узнать по времени ответа, есть ли такой игрок
    const salt = acc ? Buffer.from(acc.salt, 'hex') : DUMMY_SALT;
    const hash = await hashPassword(password, salt);
    const ok = acc && crypto.timingSafeEqual(hash, Buffer.from(acc.hash, 'hex'));
    if (!ok) return sendJson(res, 401, { error: 'Неверный логин или пароль' });

    const token = createSession(key);
    return sendJson(res, 200, { nickname: acc.nick || acc.login }, {
      'Set-Cookie': cookieHeader(req, token, SESSION_TTL_MS / 1000)
    });
  }

  return sendJson(res, 404, { error: 'Не найдено' });
}

// ---------- Заголовки безопасности ----------
// Скрипты разрешены только с нашего сайта и из CDN с three.js (importmap в index.html разрешён по хэшу).
// Если вынесешь three.js в public/vendor/, убери cdn.jsdelivr.net отсюда.
function cspFor(html, host) {
  const m = /<script type="importmap">([\s\S]*?)<\/script>/.exec(html);
  const hash = m ? " 'sha256-" + crypto.createHash('sha256').update(m[1]).digest('base64') + "'" : '';
  return [
    "default-src 'self'",
    "script-src 'self'" + hash + ' https://cdn.jsdelivr.net',
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "media-src 'self' blob: data:",
    // blob: нужен загрузчику моделей three.js; ws/wss — наш игровой WebSocket (/ws)
    "connect-src 'self' blob:" + (host ? ' ws://' + host + ' wss://' + host : ''),
    "font-src 'self' data:",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'"
  ].join('; ');
}

function setSecurityHeaders(req, res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  if (req.headers['x-forwarded-proto'] === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  }
}

// Защита от подделки запросов с чужих сайтов: запросы, меняющие данные, должны идти с нашего же адреса
function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true; // не браузер (curl и т.п.) — куки у него всё равно нет
  try { return new URL(origin).host === req.headers.host; } catch (e) { return false; }
}

// ---------- Раздача файлов игры ----------
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav'
};

function serveStatic(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405);
    return res.end();
  }

  let rel;
  try {
    rel = decodeURIComponent(pathname);
  } catch (e) {
    res.writeHead(400);
    return res.end();
  }
  if (rel === '/') rel = '/index.html';

  let filePath = path.join(PUBLIC_DIR, rel);
  const im = /^\/icons\/([a-z0-9_-]+)\.png$/.exec(rel), itemIcon = im && dataModule && dataModule.getItem(im[1]);   // иконка предмета: загруженная в панели важнее файла из public
  if (itemIcon) {
    const up = path.join(UPLOAD_DIR, rel), def = path.join(PUBLIC_DIR, rel);
    if (fs.existsSync(up)) filePath = up; else if (!fs.existsSync(def)) filePath = path.join(PUBLIC_DIR, 'icons', 'item_default.png');
  } else if (/^\/(icons|models|audio)\//.test(rel) && !fs.existsSync(filePath)) {   // нет в public — ищем среди загруженных из админ-панели
    const alt = path.join(UPLOAD_DIR, rel);
    if (alt.startsWith(UPLOAD_DIR + path.sep) && fs.existsSync(alt)) filePath = alt;
  }
  // Нельзя выходить за пределы папки public
  if (filePath !== PUBLIC_DIR && !filePath.startsWith(PUBLIC_DIR + path.sep) && !filePath.startsWith(UPLOAD_DIR + path.sep)) {
    res.writeHead(403);
    return res.end();
  }

  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Страница не найдена');
    }
    const type = MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
    if (type.startsWith('text/html')) {
      return fs.readFile(filePath, 'utf8', (e, html) => {
        if (e) { res.writeHead(500); return res.end(); }
        res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache', 'Content-Security-Policy': cspFor(html, req.headers.host) });
        res.end(req.method === 'HEAD' ? undefined : html);
      });
    }
    // ETag: при повторной загрузке браузер получает 304 и не качает файлы заново (модели весят много)
    const etag = '"' + stat.size.toString(36) + '-' + Math.floor(stat.mtimeMs).toString(36) + '"';
    if (req.headers['if-none-match'] === etag) { res.writeHead(304, { ETag: etag, 'Cache-Control': 'no-cache' }); return res.end(); }
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': stat.size, 'Cache-Control': 'no-cache', ETag: etag });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(filePath).pipe(res);
  });
}


// ---------- Игра по сети (WebSocket /ws) ----------
// На каждого вошедшего игрока сервер ведёт свою симуляцию (public/js/shared/sim.js) и 20 раз в секунду
// шлёт ей снимки состояния. Клиент только присылает команды — результат считает сервер.
const TICK_MS = 50;
const MAX_CONNECTIONS = 50;
const ALLOW_DEBUG = process.env.ALLOW_DEBUG !== '0';   // отладочные кнопки тестовой арены («Сразу 30» и т.п.)
let simModule = null, matchModule = null, botsModule = null;
Promise.all([import('./public/js/shared/sim.js'), import('./public/js/shared/match.js'), import('./public/js/shared/bots.js'), import('./public/js/shared/data.js')])
  .then(([a, b, c, d]) => { simModule = a; matchModule = b; botsModule = c; dataModule = d; d.applyAdminConfig(adminCfg); d.applyAdminConfig({ map: pubMap(mapEdits) }); }, e => { console.error('Не удалось загрузить игровые модули:', e); process.exit(1); });
const DIFFS = ['passive', 'easy', 'medium', 'hard', 'unfair'];
const TEAM_MAX = 5;

// Матч из конфига клиента. Человек один (id 1, Силы света); остальные — боты. Всё проверяется на сервере:
// в обеих командах должен быть хотя бы один участник, не больше 5 в команде, сложность из списка.
function buildMatchPlayers(cfg) {
  if (!cfg || !Array.isArray(cfg.players) || cfg.players.length > TEAM_MAX * 2) return null;
  const list = [];
  for (const [i, p] of cfg.players.entries()) {
    if (!p || (p.team !== 'light' && p.team !== 'dark')) return null;
    const bot = i !== 0;                                   // первый — сам игрок
    const diff = DIFFS.includes(p.diff) ? p.diff : 'medium';
    list.push({ id: i + 1, team: p.team, role: Number.isInteger(p.role) && p.role >= 1 && p.role <= 5 ? p.role : undefined, hero: String(p.hero || '').slice(0, 32), bot, diff: bot ? diff : null, name: bot ? 'Бот ' + (i + 1) : String(p.name || 'Игрок').slice(0, 24) });
  }
  const n = t => list.filter(p => p.team === t).length;
  if (n('light') < 1 || n('dark') < 1 || n('light') > TEAM_MAX || n('dark') > TEAM_MAX) return null;
  return list;
}
const conns = new Set();
const byAccount = new Map(); // логин -> соединение (одно на аккаунт)

// ---------- Комнаты матчей (несколько живых игроков в одной игре) ----------
// Комнату создаёт хост лобби с друзьями (social.js) или одиночный «Играть». Игроки заходят в неё сообщением {type:'join', room}.
// Матч стартует, когда зашли все люди (или через ROOM_WAIT_MS — тогда опоздавшие играют под автопилотом и могут зайти позже).
// Игрок отключился — его герой играет под автопилотом, при возвращении управление возвращается.
const rooms = new Map();
const ROOM_WAIT_MS = 150000, ROOM_EMPTY_MS = 30000;
function createRoom(players) {
  const id = crypto.randomBytes(6).toString('hex');
  rooms.set(id, { id, players, humans: new Map(players.filter(p => !p.bot).map(p => [p.key, p.id])), conns: new Map(), heroOf: new Map(), match: null, createdAt: Date.now(), emptySince: 0, last: Date.now() });
  return id;
}
const randomHero = () => { const ids = Object.keys(dataModule.HEROES); return ids[Math.floor(Math.random() * ids.length)]; };
function startRoomMatch(room) {
  if (room.match) return;
  const list = room.players.map(p => ({ id: p.id, team: p.team, role: p.role, hero: p.bot ? (p.hero && dataModule.HEROES[p.hero] ? p.hero : randomHero()) : (room.heroOf.get(p.key) || ''), bot: p.bot, diff: p.bot ? p.diff : null, name: p.name }));
  room.match = matchModule.createMatch({ players: list, debug: ALLOW_DEBUG });
  botsModule.attachBots(room.match);
  room.last = Date.now();
  for (const [key, id] of room.humans) if (!room.conns.has(key)) room.match.command(id, { type: 'dc', on: true });
}
function joinRoom(conn, roomId, hero) {
  const room = rooms.get(String(roomId)), id = room && room.humans.get(conn.key);
  if (!room || !id || conn.room) return false;
  conn.room = room; conn.pid = id; conn.sim = null;
  room.conns.set(conn.key, conn); room.emptySince = 0;
  room.heroOf.set(conn.key, String(hero || '').slice(0, 32));
  if (room.match) room.match.command(id, { type: 'dc', on: false });                // вернулся в идущую игру
  else if ([...room.humans.keys()].every(k => room.conns.has(k))) startRoomMatch(room);
  return true;
}
const social = createSocial({ accounts, saveAccounts, inGame: k => { const c = byAccount.get(k); return !!(c && c.room); }, createRoom });

function rejectUpgrade(socket, code, text) {
  socket.write('HTTP/1.1 ' + code + ' ' + text + '\r\nConnection: close\r\n\r\n');
  socket.destroy();
}

function onUpgrade(req, socket) {
  const pathname = new URL(req.url, 'http://localhost').pathname;
  if (pathname !== '/ws') return socket.destroy();
  if (!simModule || !matchModule) return rejectUpgrade(socket, 503, 'Service Unavailable');
  const origin = req.headers.origin;
  let originOk = false;
  try { originOk = !!origin && new URL(origin).host === req.headers.host; } catch (e) { /* нет */ }
  if (!originOk) return rejectUpgrade(socket, 403, 'Forbidden');
  const sess = getSession(req);
  if (!sess || !accounts[sess.key]) return rejectUpgrade(socket, 401, 'Unauthorized');
  if (conns.size >= MAX_CONNECTIONS) return rejectUpgrade(socket, 503, 'Service Unavailable');

  const prev = byAccount.get(sess.key);
  if (prev) prev.ws.close(1008); // второй вход выкидывает первый

  const conn = { key: sess.key, sim: simModule.createSim({ debug: true }), ws: null, room: null, pid: 0, tokens: 120, refill: Date.now() };
  conn.ws = wsLite.accept(req, socket, {
    onMessage(text) {
      // не больше ~60 команд в секунду (с запасом на всплеск), иначе отключаем
      const now = Date.now();
      conn.tokens = Math.min(120, conn.tokens + ((now - conn.refill) / 1000) * 60); conn.refill = now;
      if (--conn.tokens < 0) return conn.ws.close(1008);
      let cmd;
      try { cmd = JSON.parse(text); } catch (e) { return; }
      try {
        if (cmd && cmd.type === 'ping') { conn.ws.send(JSON.stringify({ type: 'pong', t: cmd.t })); return; }   // замер пинга клиентом
        if (cmd && cmd.type === 'start') {                 // одиночный матч против ботов: своя комната на одного человека
          const players = buildMatchPlayers(cmd);
          if (!players || conn.room) return;
          players[0].key = conn.key;
          joinRoom(conn, createRoom(players), players[0].hero);
          return;
        }
        if (cmd && cmd.type === 'join') { if (!joinRoom(conn, cmd.room, cmd.hero)) conn.ws.close(1008); return; }   // матч с друзьями
        if (conn.room) { if (conn.room.match) conn.room.match.command(conn.pid, cmd); } else conn.sim.command(cmd);
      } catch (e) { console.error('Ошибка команды:', e.message); }
    },
    onClose() {
      conns.delete(conn); if (byAccount.get(conn.key) === conn) byAccount.delete(conn.key);
      const r = conn.room;
      if (r && r.conns.get(conn.key) === conn) {
        r.conns.delete(conn.key);
        if (r.match) r.match.command(conn.pid, { type: 'dc', on: true });          // герой играет под автопилотом, пока игрок не вернётся
        if (!r.conns.size) r.emptySince = Date.now();
      }
    }
  });
  if (!conn.ws) return;
  conns.add(conn); byAccount.set(conn.key, conn);
  conn.last = Date.now();
  conn.ws.send(JSON.stringify(conn.sim.snapshot())); // первое состояние сразу
}

setInterval(() => {
  const now = Date.now();
  for (const c of conns) {                              // тестовая арена («Опробовать героя»): своя симуляция на соединение
    if (c.room) continue;
    try { c.sim.tick((now - c.last) / 1000); c.last = now; c.ws.send(JSON.stringify(c.sim.snapshot())); }
    catch (e) { console.error('Ошибка симуляции:', e); c.ws.close(1011); }
  }
  for (const r of rooms.values()) {                     // матчи: одна общая симуляция на комнату, каждому игроку — его снимок
    try {
      if (!r.match) { if (now - r.createdAt > ROOM_WAIT_MS && r.conns.size) startRoomMatch(r); else if (!r.conns.size && now - r.createdAt > ROOM_WAIT_MS) rooms.delete(r.id); continue; }
      r.match.tick((now - r.last) / 1000); r.last = now;
      for (const c of r.conns.values()) { try { c.ws.send(JSON.stringify(r.match.snapshot(c.pid))); } catch (e) { /* закроется само */ } }
      r.match.flushEvents();
      if (!r.conns.size && r.emptySince && now - r.emptySince > ROOM_EMPTY_MS) rooms.delete(r.id);
    } catch (e) { console.error('Ошибка матча:', e); for (const c of r.conns.values()) c.ws.close(1011); rooms.delete(r.id); }
  }
}, TICK_MS).unref();

// ---------- Сервер ----------
const server = http.createServer(async (req, res) => {
  try {
    setSecurityHeaders(req, res);
    const pathname = new URL(req.url, 'http://localhost').pathname;
    if (pathname.startsWith('/api/')) {
      if (req.method !== 'GET' && !sameOrigin(req)) return sendJson(res, 403, { error: 'Запрос с чужого сайта отклонён' });
      return await handleApi(req, res, pathname);
    }
    return serveStatic(req, res, pathname);
  } catch (e) {
    console.error('Ошибка при обработке запроса:', e);
    if (!res.headersSent) sendJson(res, 500, { error: 'Ошибка сервера' });
    else res.end();
  }
});

server.listen(PORT, HOST, () => {
  console.log('==============================================');
  console.log('  Сервер запущен');
  console.log(`  Открой в браузере:  http://localhost:${PORT}`);
  console.log(`  Аккаунтов сохранено: ${Object.keys(accounts).length}`);
  console.log('  Чтобы остановить сервер, закрой это окно');
  console.log('  или нажми Ctrl+C');
  console.log('==============================================');
});

server.on('upgrade', onUpgrade);

server.on('error', err => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Порт ${PORT} уже занят. Возможно, сервер уже запущен в другом окне.`);
  } else {
    console.error('Ошибка сервера:', err.message);
  }
  process.exit(1);
});
