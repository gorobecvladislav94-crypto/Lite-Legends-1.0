// Управление ботами своей команды: кнопка-сообщение справа сверху → меню команд (давим линию / собираемся / защищаем линию / свободно)
// и раздел «Позиции ботов» (1–5 → линия). Только в матче. Команды: {type:'botcmd', cmd, lane}, {type:'botrole', id, role}.
import { $ } from './util.js';

const LANES = [['top', 'Верхняя'], ['mid', 'Центр'], ['bot', 'Нижняя']];
const LANE_RU = { light: { 1: 'нижняя', 2: 'центр', 3: 'верхняя', 4: 'верхняя', 5: 'нижняя' }, dark: { 1: 'верхняя', 2: 'центр', 3: 'нижняя', 4: 'нижняя', 5: 'верхняя' } };
const LN = { top: 'верхнюю', mid: 'центральную', bot: 'нижнюю' };

export function createBotUi(G) {
  const btn = document.createElement('button'); btn.id = 'g-msgbtn'; btn.type = 'button'; btn.title = 'Команды ботам'; btn.textContent = '💬';
  const menu = document.createElement('div'); menu.id = 'g-msgmenu';
  const toast = document.createElement('div'); toast.id = 'g-msgtoast';
  G.ui.appendChild(btn); G.ui.appendChild(menu); G.ui.appendChild(toast);
  const send = c => { G.dispatch(c); };
  const laneBtns = cmd => LANES.map(([k, n]) => '<button type="button" data-cmd="' + cmd + '" data-lane="' + k + '">' + n + '</button>').join('');
  function roles() {
    const bots = ((G.lastSnap && G.lastSnap.units) || []).filter(u => u.bot && u.team === G.myTeam);
    return bots.length ? '<div class="mh">Позиции ботов</div>' + bots.map(u => '<div class="mr"><span>' + u.name + '</span><select data-role-id="' + u.id + '">' + [1, 2, 3, 4, 5].map(r => '<option value="' + r + '"' + (u.role === r ? ' selected' : '') + '>' + r + '</option>').join('') + '</select><small>' + LANE_RU[G.myTeam][u.role] + '</small></div>').join('') : '';
  }
  function render() {
    menu.innerHTML = '<div class="mh">Команды ботам</div><div class="mr"><span>Давим линию</span>' + laneBtns('push') + '</div><div class="mr"><span>Защищаем</span>' + laneBtns('defend') + '</div>' +
      '<div class="mr"><button type="button" data-cmd="group">Собираемся — все за мной</button><button type="button" data-cmd="free">Свободная игра</button></div>' + roles();
    menu.querySelectorAll('button[data-cmd]').forEach(b => b.addEventListener('click', () => { send({ type: 'botcmd', cmd: b.dataset.cmd, lane: b.dataset.lane }); menu.classList.remove('open'); }));
    menu.querySelectorAll('select[data-role-id]').forEach(s => s.addEventListener('change', () => { send({ type: 'botrole', id: Number(s.dataset.roleId), role: Number(s.value) }); setTimeout(render, 150); }));
  }
  btn.addEventListener('click', () => { if (!menu.classList.contains('open')) render(); menu.classList.toggle('open'); });
  let toastT = 0;
  return {
    onEvent(e) {
      if (e.team !== G.myTeam) return;
      const who = (((G.lastSnap && G.lastSnap.units) || []).find(u => u.id === e.by) || {}).name || 'Игрок';
      toast.textContent = who + ': ' + (e.cmd === 'push' ? 'давим ' + LN[e.lane] + ' линию' : e.cmd === 'defend' ? 'защищаем ' + LN[e.lane] + ' линию' : e.cmd === 'group' ? 'собираемся, все за мной' : 'играем свободно');
      toast.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => toast.classList.remove('show'), 3500);
    },
    dispose() { btn.remove(); menu.remove(); toast.remove(); }
  };
}
