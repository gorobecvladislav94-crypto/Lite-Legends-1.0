// Лента убийств (справа снизу над миникартой): «ник Герой 💀 Герой ник», зелёная подсветка — союзник убил, красная — враг.
import { Sound } from '../audio.js';
import { getHero } from '../shared/data.js';
import { heroIcon, heroIconUrl } from './hero-icons.js';

const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export function createKillFeed(G) {
  const box = document.createElement('div'); box.id = 'g-killfeed'; (document.getElementById('g-ui') || document.body).appendChild(box);
  const side = t => (t === G.myTeam ? 'l' : 'd');   // l — зелёный (своя команда), d — красный
  const part = (u, left) => {
    if (!u) return '<span>Нейтрал</span>';
    const c = side(u.t), hd = u.h ? getHero(u.h) : null, nick = esc(u.n || (u.h ? '' : (u.k === 'tower' ? 'Башня' : 'Крип')));
    const img = hd ? '<img class="' + c + '" data-hero="' + esc(hd.id) + '" src="' + (heroIconUrl(hd.id) || '') + '">' : '';
    const nm = hd ? '<span class="' + c + '">' + (left ? nick + ' ' + esc(hd.name) : esc(hd.name) + ' ' + nick) + '</span>' : '<span class="' + c + '">' + nick + '</span>';
    return left ? nm + img : img + nm;
  };
  function add(e) {
    if (e.k && e.k.t === G.myTeam) Sound.kill();   // звук убийства — когда героя убила наша команда
    const d = document.createElement('div'); d.className = 'kf ' + side(e.k ? e.k.t : e.v.t);
    d.innerHTML = part(e.k, true) + '<span class="sk">💀</span>' + part(e.v, false);
    d.querySelectorAll('img[data-hero]').forEach(im => { if (!im.getAttribute('src')) heroIcon(im.dataset.hero).then(u => { if (u) im.src = u; }); });
    box.appendChild(d); while (box.children.length > 6) box.firstChild.remove();
    setTimeout(() => { d.style.opacity = '0'; setTimeout(() => d.remove(), 700); }, 7000);
  }
  return { add };
}
