// Верхняя панель героев (как в Доте): слева 5 строк Сил света, справа 5 строк Сил тьмы.
// Один и тот же компонент для «Опробовать героя» и для матча. Мёртвый герой — серый, с таймером возрождения.
import { MAX_LEVEL } from '../shared/constants.js';
import { heroIconUrl } from './hero-icons.js';

export function createRoster(G) {
  const L = document.getElementById('gt-l'), R = document.getElementById('gt-r');
  const iconSrc = (document.getElementById('hero-tile-icon') || {}).src || '';   // пока у всех героев одна иконка; getHero(u.hero).icon — позже
  const rows = new Map();
  function row(u) {
    const el = document.createElement('div'); el.className = 'tr ' + u.team;
    const ico = heroIconUrl(u.hero) || iconSrc;
    el.innerHTML = '<div class="ic" style="background-image:url(' + ico + ')"><span class="lv">1</span><span class="rs"></span><span class="dc">✖</span></div><div class="hpb"><i></i></div>';
    el.title = u.name || ''; el.style.cursor = 'pointer';
    el.addEventListener('click', () => { if (G.tinfo) { if (u.id === G.meId) G.tinfo.clear(); else G.tinfo.select(u.id); } });   // клик по иконке героя = перейти к его панели
    (u.team === 'light' ? L : R).appendChild(el);
    const r = { el, hero: u.hero, ic: el.querySelector('.ic'), dc: el.querySelector('.dc'), lv: el.querySelector('.lv'), rs: el.querySelector('.rs'), hp: el.querySelector('.hpb i') }; rows.set(u.id, r); return r;
  }
  return {
    // units: [{id, team, level, alive, respawnAt, hp, maxHp, kills}], t — серверное время матча
    update(units, t) {
      if (!L || !R) return;
      let kl = 0, kd = 0;
      for (const u of units) {
        const r = rows.get(u.id) || row(u);
        if (u.hero && u.hero !== r.hero) { r.hero = u.hero; const ic = heroIconUrl(u.hero); if (ic) r.ic.style.backgroundImage = 'url(' + ic + ')'; }   // герой другой, чем в драфте — берём иконку из снимка
        r.el.classList.toggle('disc', !!u.dc); r.el.title = (u.name || '') + (u.dc ? ' — отключился' : '');
        r.lv.textContent = u.level; r.hp.style.width = Math.max(0, Math.min(100, (u.hp / u.maxHp) * 100)) + '%';
        r.el.classList.toggle('dead', !u.alive); r.el.classList.toggle('me', u.id === G.meId);
        r.rs.textContent = u.alive ? '' : Math.max(0, Math.ceil(u.respawnAt - t));
        if (u.team === 'light') kl += u.kills || 0; else kd += u.kills || 0;
      }
      const a = document.getElementById('gt-kl'), b = document.getElementById('gt-kd'); if (a) a.textContent = kl; if (b) b.textContent = kd;
    }
  };
}
