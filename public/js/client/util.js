// Мелкие помощники клиента.
export const $ = id => document.getElementById(id);
export const fmt = n => Math.round(n).toLocaleString('ru-RU');
// Игровое время (секунды симуляции). Обновляется сетевым слоем каждый кадр.
let simNow = 0;
export const setNow = v => { simNow = v; };
export const nowSec = () => simNow;
// Синхронизирует мигание кнопок «+» между собой
export const syncDelay = el => { el.style.animationDelay = '-' + ((performance.now() / 1000) % 1.1).toFixed(3) + 's'; };
// Белый «след» потерянного здоровья на полосках над головами: при уроне след на миг замирает, затем плавно догоняет полоску ХП. o — любой объект для хранения состояния, k — доля ХП (0..1).
export function hpTrail(o, k, dt) {
  if (o._last === undefined || k >= o._tr) { o._tr = k; o._hold = 0; o._last = k; return k; }
  if (k < o._last - 1e-4) o._hold = 0.1;
  o._last = k;
  if (o._hold > 0) { o._hold -= dt; return o._tr; }
  o._tr -= Math.max((o._tr - k) * 10, 0.5) * dt; if (o._tr - k < 0.004) o._tr = k;   // быстро исчезает (было медленное догонялово)
  return o._tr;
}
