// «Вернуться в бой»: если аккаунт отключился от идущего матча, в меню появляется кнопка. Сервер держит героя на автопилоте.
const btn = document.createElement('button');
btn.id = 'rejoin-btn'; btn.textContent = '⚔ Вернуться в бой';
btn.style.cssText = 'display:none;position:fixed;left:50%;top:14px;transform:translateX(-50%);z-index:9999;padding:12px 26px;font:800 18px sans-serif;color:#1a1204;background:#f5c542;border:2px solid #fff3b0;border-radius:10px;cursor:pointer;box-shadow:0 0 18px rgba(245,197,66,.7)';
document.body.appendChild(btn);
let info = null;
async function poll() {
  const menu = document.getElementById('menu'), game = document.getElementById('game');
  if (!menu || menu.classList.contains('hidden') || (game && !game.classList.contains('hidden'))) { btn.style.display = 'none'; return; }
  try { const r = await fetch('/api/active-match', { cache: 'no-store' }); if (r.ok) info = await r.json(); } catch (e) { return; }
  btn.style.display = info && info.room ? 'block' : 'none';
}
btn.onclick = () => {
  if (!info || !info.room) return;
  btn.style.display = 'none';
  const players = info.players;
  document.dispatchEvent(new CustomEvent('start-game', { detail: { players, online: { room: info.room, hero: info.hero }, rejoin: true } }));
};
setInterval(poll, 4000); poll();
