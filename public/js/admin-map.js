// Редактор карты (админ-панель → «Карта»): башни/бараки (позиция, поворот, размер хитбокса), места кемпов нейтралов,
// деревья/камни/заборы (двигать, масштабировать, удалять). Правки — только отличия от сгенерированной карты (индексы стабильны),
// хранятся на сервере (data/map-edits.json) и применяются во всех новых матчах (shared/map.js → setMapEdits).
import { createMap, setMapEdits, getMapEdits } from './shared/map.js';
import { open3D, PAINTS } from './admin-map3d.js';

export const mapHtml = () => '<p class="ad-note">Карта 180×180. Кликни объект (башня, барак, кемп, дерево, камень, забор) — он выделится; тащи мышью, чтобы переместить. Справа — поворот, размер и удаление. Правки применяются в новых матчах после «Сохранить карту». Кнопка «💬 Комментарий» ставит заметку в точку карты — нейросеть прочитает её из data/map-edits.json при следующем запросе и внесёт изменение. Кнопка «3D-режим» открывает всю карту в 3D с игровой графикой: там же можно красить пол текстурами и рисовать свои тропинки.</p>' +
  '<div class="ad-mapwrap" style="display:flex;gap:12px;flex-wrap:wrap"><canvas id="adm-cv" width="640" height="640" style="width:min(640px,100%);aspect-ratio:1;background:#16201a;border:1px solid #444;cursor:crosshair;touch-action:none"></canvas>' +
  '<div id="adm-side" style="min-width:220px;flex:1"><div id="adm-sel" class="ad-note">Ничего не выбрано</div>' +
  '<div class="ad-row" style="flex-wrap:wrap;gap:6px"><label>Поворот <input type="range" id="adm-rot" min="-3.14" max="3.14" step="0.05" disabled></label>' +
  '<label>Размер <input type="range" id="adm-sc" min="0.4" max="3" step="0.05" disabled></label>' +
  '<button type="button" id="adm-del" disabled>Удалить</button><button type="button" id="adm-undo" disabled>Вернуть исходное</button></div>' +
  '<div class="ad-row" style="gap:6px;flex-wrap:wrap"><label><input type="checkbox" id="adm-tr" checked> деревья/камни</label><label><input type="checkbox" id="adm-fe"> заборы</label></div>' +
  '<div class="ad-row" style="gap:6px;flex-wrap:wrap"><button type="button" id="adm-3d" style="font-weight:bold;background:#3a7;color:#fff">🧊 Перейти в 3D-режим просмотра и редактирования</button></div>' +
  '<div class="ad-row" style="gap:6px;flex-wrap:wrap"><button type="button" id="adm-nadd">💬 Комментарий для нейросети: клик по карте</button></div><div id="adm-notes"></div>' +
  '<div class="ad-row"><button type="button" class="ad-save" id="adm-save">Сохранить карту</button><button type="button" id="adm-reset">Сбросить всю карту</button><span class="ad-status" id="adm-st"></span></div></div></div>';

export function mapInit(root, code) {
  const cv = root.querySelector('#adm-cv'); if (!cv) return;
  const ctx = cv.getContext('2d'), saved = getMapEdits();
  setMapEdits(null); const base = createMap(); setMapEdits(saved);   // базовая карта без правок: индексы = исходные
  const ED = JSON.parse(JSON.stringify(saved || { b: {}, c: {}, o: {} })); for (const k of ['b', 'c', 'o']) ED[k] = ED[k] || {};
  const H = base.half, W = cv.width, sx = v => ((v + H) / (2 * H)) * W;
  const items = [];   // { k:'b'|'c'|'o', i, base:{x,z,rot,s}, r, color, label }
  base.buildings.forEach((b, i) => items.push({ k: 'b', i, x: b.x, z: b.z, rot: b.rot ?? Math.atan2(-b.x, -b.z), s: 1, r: b.tier === 5 ? 3 : b.kind === 'barracks' ? 1.6 : 1.5, color: b.team === 'light' ? '#6cf' : '#f66', label: (b.kind === 'throne' ? 'Трон' : b.kind === 'barracks' ? 'Барак' : 'Т' + b.tier) + ' ' + (b.team === 'light' ? 'Света' : 'Тьмы') }));
  base.camps.forEach((c, i) => items.push({ k: 'c', i, x: c.x, z: c.z, rot: 0, s: 1, r: 3, color: '#fc4', label: 'Кемп нейтралов' }));
  base.obstacles.forEach((o, i) => items.push({ k: 'o', i, x: o.x, z: o.z, rot: o.rot || 0, s: o.s || 1, r: o.r, color: o.kind === 'tree' ? '#3a7' : o.kind === 'rock' ? '#999' : '#a73', kind: o.kind, label: o.kind === 'tree' ? 'Дерево' : o.kind === 'rock' ? 'Камень' : 'Забор' }));
  const notes = []; let addMode = false;
  const drawNotes = () => { $('#adm-notes').innerHTML = notes.map((q, i) => '<div class="ad-row" style="gap:6px;align-items:flex-start"><b>#' + (i + 1) + ' (' + q.x.toFixed(0) + ', ' + q.z.toFixed(0) + ')</b><textarea data-n="' + i + '" rows="2" style="flex:1;min-width:160px" placeholder="Что сделать в этом месте, например: сделать хайграунд">' + q.t.replace(/&/g, '&amp;').replace(/</g, '&lt;') + '</textarea><button type="button" data-nd="' + i + '">✕</button></div>').join(''); draw(); };
  const cur = it => { const e = ED[it.k][it.i] || {}; const s = it.k === 'b' ? (e.hs || 1) : (e.s || it.s); return { x: e.x ?? it.x, z: e.z ?? it.z, rot: e.rot ?? it.rot, s, del: !!e.del, r: it.k === 'o' ? it.r * (s / it.s) : it.r * (it.k === 'b' ? s : 1) }; };
  let sel = null, drag = null;
  const $ = id => root.querySelector(id), st = t => { $('#adm-st').textContent = t; };
  const visible = it => it.k !== 'o' || (it.kind === 'fence' ? $('#adm-fe').checked : $('#adm-tr').checked);
  function draw() {
    ctx.clearRect(0, 0, W, W);
    ctx.strokeStyle = '#345'; ctx.lineWidth = 8; ctx.beginPath(); ctx.moveTo(sx(-H), sx(-H)); ctx.lineTo(sx(H), sx(H)); ctx.stroke();   // река
    for (const t of ['top', 'mid', 'bot']) { ctx.strokeStyle = '#5a4a2a'; ctx.lineWidth = 6; ctx.beginPath(); base.lanes[t].path.forEach((p, i) => (i ? ctx.lineTo(sx(p.x), sx(p.z)) : ctx.moveTo(sx(p.x), sx(p.z)))); ctx.stroke(); }
    for (const g of ED.g || []) { ctx.fillStyle = (PAINTS[g.t] || [0, '#888'])[1]; ctx.globalAlpha = 0.6; ctx.beginPath(); ctx.arc(sx(g.x), sx(g.z), Math.max(2, (g.r / (2 * H)) * W), 0, 7); ctx.fill(); ctx.globalAlpha = 1; }
    ctx.strokeStyle = '#ffe8a0'; ctx.lineWidth = 3; for (const t of ED.tr || []) { ctx.beginPath(); ctx.moveTo(sx(t[0]), sx(t[1])); ctx.lineTo(sx(t[2]), sx(t[3])); ctx.stroke(); }
    for (const it of items) {
      if (!visible(it)) continue; const c = cur(it), x = sx(c.x), y = sx(c.z), r = Math.max(2, (c.r / (2 * H)) * W);
      ctx.globalAlpha = c.del ? 0.25 : 1; ctx.fillStyle = it.color; ctx.strokeStyle = it === sel ? '#fff' : 'rgba(0,0,0,.5)'; ctx.lineWidth = it === sel ? 3 : 1;
      ctx.beginPath(); if (it.k === 'b') ctx.rect(x - r, y - r, r * 2, r * 2); else ctx.arc(x, y, r, 0, 7); ctx.fill(); ctx.stroke();
      if (it.k !== 'o') { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.sin(c.rot) * r * 1.6, y + Math.cos(c.rot) * r * 1.6); ctx.strokeStyle = '#000'; ctx.lineWidth = 2; ctx.stroke(); }
      ctx.globalAlpha = 1;
    }
    notes.forEach((q, i) => { const x = sx(q.x), y = sx(q.z); ctx.fillStyle = '#c6f'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, 9, 0, 7); ctx.fill(); ctx.stroke(); ctx.fillStyle = '#fff'; ctx.font = 'bold 11px sans-serif'; ctx.textAlign = 'center'; ctx.fillText(i + 1, x, y + 4); });
  }
  const world = e => { const b = cv.getBoundingClientRect(); return { x: ((e.clientX - b.left) / b.width) * 2 * H - H, z: ((e.clientY - b.top) / b.height) * 2 * H - H }; };
  function pickAt(p) {
    let best = null, bd = 1e9;
    for (const it of items) { if (!visible(it)) continue; const c = cur(it), d = Math.hypot(c.x - p.x, c.z - p.z) - c.r; if (d < 1.2 && d < bd) { bd = d; best = it; } }
    return best;
  }
  function panel() {
    const s = sel, has = !!s; for (const id of ['#adm-rot', '#adm-sc', '#adm-del', '#adm-undo']) $(id).disabled = !has;
    if (!s) { $('#adm-sel').textContent = 'Ничего не выбрано'; return; }
    const c = cur(s); $('#adm-sel').textContent = s.label + ' · #' + s.i + ' · (' + c.x.toFixed(1) + ', ' + c.z.toFixed(1) + ')' + (c.del ? ' · УДАЛЁН' : '');
    $('#adm-rot').value = c.rot; $('#adm-sc').value = c.s; $('#adm-rot').disabled = s.k === 'o' && s.kind !== 'fence' && s.kind !== 'rock' && s.kind !== 'tree'; $('#adm-sc').disabled = s.k === 'c';
    $('#adm-del').textContent = c.del ? 'Восстановить' : 'Удалить'; $('#adm-del').disabled = s.k === 'b';   // башни не удаляем (ломает правила победы)
  }
  const set = (it, f) => { const e = ED[it.k][it.i] = ED[it.k][it.i] || {}; Object.assign(e, f); };
  cv.onpointerdown = e => { const p = world(e); if (addMode) { addMode = false; cv.style.cursor = 'crosshair'; notes.push({ x: Math.round(p.x * 10) / 10, z: Math.round(p.z * 10) / 10, t: '' }); drawNotes(); const ta = root.querySelector('[data-n="' + (notes.length - 1) + '"]'); if (ta) ta.focus(); return; } const it = pickAt(p); sel = it; if (it) { const c = cur(it); drag = { it, dx: c.x - p.x, dz: c.z - p.z }; cv.setPointerCapture(e.pointerId); } panel(); draw(); };
  cv.onpointermove = e => { if (!drag) return; const p = world(e); set(drag.it, { x: Math.round((p.x + drag.dx) * 10) / 10, z: Math.round((p.z + drag.dz) * 10) / 10 }); panel(); draw(); };
  cv.onpointerup = () => { drag = null; };
  $('#adm-rot').oninput = e => { if (sel) { set(sel, { rot: +e.target.value }); draw(); } };
  $('#adm-sc').oninput = e => { if (sel) { set(sel, sel.k === 'b' ? { hs: +e.target.value } : { s: +e.target.value }); draw(); } };
  $('#adm-del').onclick = () => { if (!sel) return; const e = ED[sel.k][sel.i] = ED[sel.k][sel.i] || {}; if (e.del) delete e.del; else e.del = true; panel(); draw(); };
  $('#adm-undo').onclick = () => { if (!sel) return; delete ED[sel.k][sel.i]; panel(); draw(); };
  $('#adm-nadd').onclick = () => { addMode = true; cv.style.cursor = 'copy'; st('Кликни по карте, где нужен комментарий'); };
  $('#adm-notes').oninput = e => { const i = e.target.dataset.n; if (i !== undefined) notes[i].t = e.target.value; };
  $('#adm-notes').onclick = e => { const i = e.target.dataset.nd; if (i !== undefined) { notes.splice(+i, 1); drawNotes(); } };
  fetch('/api/admin/map', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, get: true }) }).then(r => r.json()).then(j => { if (j && j.edits && Array.isArray(j.edits.n)) { notes.push(...j.edits.n); drawNotes(); } }).catch(() => {});
  $('#adm-tr').onchange = $('#adm-fe').onchange = draw;
  async function send(body, ok) {
    st('Сохранение…');
    try { const r = await fetch('/api/admin/map', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, ...body }) }), j = await r.json(); if (!r.ok) { st(j.error || 'Ошибка'); return false; } setMapEdits(j.map); st(ok); return true; }
    catch (err) { st('Нет связи с сервером'); return false; }
  }
  $('#adm-save').onclick = () => send({ edits: { ...ED, n: notes } }, 'Карта и комментарии сохранены ✓');
  $('#adm-reset').onclick = async () => { if (!confirm('Сбросить все правки карты?')) return; if (await send({ reset: true }, 'Карта сброшена ✓')) { for (const k of ['b', 'c', 'o']) ED[k] = {}; ED.g = []; ED.tr = []; notes.length = 0; drawNotes(); panel(); } };
  $('#adm-3d').onclick = () => open3D({ items, cur, set, ED, visible, save: () => send({ edits: { ...ED, n: notes } }, 'Карта сохранена ✓'), onChange: () => { draw(); panel(); }, onClose: () => { setMapEdits(getMapEdits()); draw(); panel(); } });
  draw(); panel();
}
