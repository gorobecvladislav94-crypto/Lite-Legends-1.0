import { getHero } from '../shared/data.js';
import { heroIconUrl } from './hero-icons.js';
// Данные выбранного существа. Показывает их НИЖНЯЯ панель hud.js (та же, что у своего героя, как в Доте).
// Способности чужих героев скрыты (как в Доте). Данные берём из последнего снимка G.lastSnap.
const NAMES = { sword: 'Мечник', mage: 'Маг', tower: 'Башня', barracks: 'Бараки', throne: 'Трон' };
const TEAM = { light: 'Силы света', dark: 'Силы тьмы' };
const f1 = v => (Math.round(v * 10) / 10).toString();

export function createTInfo(G) {
  let sel = null;
  const iconSrc = (document.getElementById('hero-tile-icon') || {}).src || '';
  function find(id) {
    const s = G.lastSnap; if (!s) return null;
    let e = s.units.find(u => u.id === id); if (e) return { k: 'hero', e };
    e = (s.creeps || []).find(u => u.id === id); if (e) return { k: 'creep', e };
    e = (s.blds || []).find(u => u.id === id); if (e) return { k: 'bld', e };
    return null;
  }
  // Данные выбранного существа для нижней панели (той же, что у своего героя): null — показывать своего героя
  function info() {
    if (sel === null || sel === G.meId) return null;
    if (sel === 'dummy') { const d = G.dummy; return { hero: false, name: 'Мишень', sub: 'тренировочная', icon: '🎯', team: 'dark', level: '', hp: d.hp, maxHp: d.maxHp, st: { str: 0, agi: 0, int: 0, dmg: 0, armor: 0, mr: 0, as: 0, ms: 0 } }; }
    const r = find(sel); if (!r || !r.e.alive) { sel = null; return null; }
    const e = r.e;
    if (r.k === 'hero') { const hd = getHero(e.hero); return { hero: true, heroId: hd.id, ally: e.team === G.myTeam, model: hd.model, name: e.name || hd.name, sub: hd.name + ' · ур. ' + e.level, icon: 'url(' + (heroIconUrl(e.hero) || iconSrc) + ')', team: e.team, level: e.level, hp: e.hp, maxHp: e.maxHp, mana: e.mana, maxMana: e.maxMana, st: e.stats, items: e.inv, skill: e.skill }; }
    if (r.k === 'creep') return { hero: false, model: 'creep_' + (e.kind === 'ranged' ? 'mage' : 'sword') + '_' + e.team, name: NAMES[e.kind === 'ranged' ? 'mage' : 'sword'], sub: 'крип · ' + TEAM[e.team], icon: e.kind === 'ranged' ? '🔮' : '🗡', team: e.team, level: '', hp: e.hp, maxHp: e.maxHp, items: [], st: { str: 0, agi: 0, int: 0, dmg: e.dmg, armor: e.armor, mr: e.mr, as: e.as, ms: e.ms } };
    return { hero: false, model: e.kind + '_' + e.team, name: NAMES[e.kind] + (e.kind === 'tower' ? ' Т' + e.tier : ''), sub: TEAM[e.team] + (e.vuln ? '' : ' · неуязвима'), icon: e.kind === 'tower' ? '🗼' : e.kind === 'throne' ? '👑' : '🏛', team: e.team, level: e.tier || '', hp: e.hp, maxHp: e.maxHp, items: [], st: { str: e.str, agi: 0, int: 0, dmg: e.dmg, armor: e.armor, mr: e.mr, as: e.as, ms: 0 } };
  }
  return { select(id) { sel = id; }, clear() { sel = null; }, info, get selected() { return sel; }, update() {}, dispose() {} };
}
