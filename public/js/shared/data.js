import { setMapEdits } from './map.js';
// Игровые данные: герой, способности, магазин. Только данные — без логики и без DOM.
export const HERO = {
  id: 'knight', name: 'Knight', primary: 'str',
  base: { str: 20, agi: 15, int: 15 },
  gain: { str: 2.5, agi: 1.5, int: 1.5 },
  baseHp: 60,      // 60 + 20*22 = 500 хп на 1 уровне
  baseMana: 75,
  baseDamage: 30,  // 30 + 20 силы (основной атрибут) = 50 урона с руки
  bat: 1.7,        // базовое время атаки как в Доте
  ms: 300, attackRange: 150, baseArmor: 0, baseMR: 25
};

// РЕЕСТР ГЕРОЕВ: всё, что UI/сервер должны знать о герое по его id (не хардкодим 'knight' по коду).
// Новый герой = новая запись здесь + модель в public/models + иконка. Если id неизвестен — берём героя по умолчанию.
export const HEROES = {
  knight: { id: 'knight', name: 'Knight', model: 'knight', icon: 'icons/knight.png', base: HERO, scale: 1.3,
    desc: 'Крепкий рыцарь с надежной броней и выживаемостью.',
    // ЗВУК применения способности: ai:true — встроенный синтезированный звук (audio.js), ai:false и file — свой файл (public/audio или загрузка из админ-панели). Пассивка (e) без звука.
    sounds: { q: { ai: true, file: '' }, w: { ai: true, file: '' }, r: { ai: true, file: '' }, f: { ai: true, file: '' } },
    // ВРОЖДЁННАЯ СПОСОБНОСТЬ (есть у каждого героя). Логика — в match.js applyInnate (по полю id); числа и описание правятся в админ-панели.
    // allyArmor: все союзные существа (герои и крипы, не строения) в радиусе radius (ед. Доты) прибавляют герою pct % СВОЕЙ брони (у них ничего не отнимается).
    innate: { id: 'allyArmor', name: 'Formation Armor', icon: 'steel-might', radius: 1000, pct: 10, desc: 'Каждое союзное существо в радиусе 1000 даёт Knight +10% от своей брони. У союзников броня при этом не уменьшается.' } }  // scale — размер модели на карте (хитбокс HERO_R/HERO_RING_R в constants.js)
};
export const DEFAULT_HERO = 'knight';
export const getHero = id => HEROES[id] || HEROES[DEFAULT_HERO];
export const heroList = () => Object.values(HEROES);

// Значения по уровням способности (индекс = уровень - 1)
export const ABIL = {
  q: { icon: 'fire-breath', title: 'Fire Breath', dmg: [100, 150, 200, 250], mana: [80, 80, 80, 80], cd: [22, 18, 14, 10],
       area: 'cone', range: 500, angle: 40, castRange: 500, dtype: 'magic', desc: 'Поток огня перед героем по области. Не бьёт строения.' },
  w: { icon: 'stun', title: 'Stunning Blow', dmg: [100, 150, 200, 250], stun: [1.5, 2, 2.5, 3], mana: [120, 120, 120, 120],
       cd: [14, 12, 10, 8], castRange: 125, dtype: 'magic', desc: 'Направленная: бьёт выбранного врага (не строение) — урон и оглушение.' },
  e: { icon: 'steel-might', title: 'Steel Might', passive: true, bonus: [5, 10, 15, 20],
       desc: 'Пассивно: броня и сила +5/+10/+15/+20.' },
  r: { icon: 'defensive-stance', title: 'Defensive Stance', armor: [5, 10, 15, 20], dur: 10, mana: [0, 0, 0, 0], cd: [30, 30, 30, 30],
       desc: 'Временно повышает броню на 10 с.' },
  f: { icon: 'earthquake', title: 'Earthquake', ult: true, dmg: [500, 750, 1000], stun: [3, 3, 3], mana: [300, 300, 300],
       cd: [120, 80, 40], area: 'circle', radius: 500, dtype: 'magic', desc: 'Урон и оглушение всем врагам вокруг (строения не страдают). Открывается на 6 уровне.' }
};
// ability.area = 'cone' | 'circle' — «область применения»: метку при создании героя ставит ТОЛЬКО нейросеть (в админ-панели не правится); для таких способностей панель показывает радиус/угол.
// ability.castRange — дальность применения (на цель или точку), редактируется в админ-панели; если нет — берётся range.
export const castRangeOf = ab => (ab.castRange != null ? ab.castRange : ab.range) || 0;
export const KEYS = ['q', 'w', 'e', 'r', 'f'];
HEROES.knight.voice = [];   // «Звуки героя» — файлы /audio/<имя>: реплики при приказе идти/атаковать (загружаются в админ-панели)
HEROES.knight.abil = ABIL;
// ===== SANS (интеллект, дальний бой костями). Слоты: Q — красное поле, W — синее поле, E — двойной луч, R — пассивка «Метка души», F — телепорт (ультимейт). Врождёнка — «Уклонение» (match.js damage()). =====
// area:'square' — квадратная область (side — длина стороны в ед.), 'beam' — лучи. Метку area ставит нейросеть; castRange — дальность применения (точка под курсором, дальше — обрезается). manaPct — расход маны в % от максимума.
HEROES.sans = { id: 'sans', name: 'Sans', model: 'sans', icon: 'icons/sans.png', scale: 1.25,
  desc: 'Ленивый скелет-маг: уклоняется от большей части урона и бьёт по площади костями и лучами.',
  base: { id: 'sans', name: 'Sans', primary: 'int', base: { str: 18, agi: 14, int: 24 }, gain: { str: 1.8, agi: 1.4, int: 3 }, baseHp: 60, baseMana: 75, baseDamage: 25, bat: 1.6, ms: 300, attackRange: 550, baseArmor: 0, baseMR: 25, ranged: true },
  sounds: { q: { ai: true, file: '' }, w: { ai: true, file: '' }, e: { ai: true, file: '' }, f: { ai: true, file: '' } }, voice: [],
  innate: { id: 'dodge', name: 'Dodge', icon: 'sans_dodge', base: 70, perLevel: 1, manaPct: 3, manaPerLevel: 0.06, minHitPct: 3, minManaPct: 5,
    desc: 'Шанс уклониться от любого урона, если он больше 3% от макс. здоровья: 70% (+1% за уровень). Успешное уклонение тратит 3% макс. маны (−0,06% за уровень) и полностью отменяет урон. Не работает, если маны меньше 5%. Эффекты «гарантированного попадания» не пробивают уклонение.' },
  abil: {
    q: { icon: 'sans_red_field', title: 'Red Bone Field', dmg: [100, 200, 300, 400], mana: [70, 80, 90, 100], cd: [16, 14, 12, 10], area: 'square', side: 500, castRange: 700, delay: 0.5, dur: 3, dtype: 'magic',
         desc: 'Через 0,5 с (дважды мигает красным) в выбранной точке (до 700) появляется квадрат 500×500 на 3 с: каждую секунду наносит магический урон врагам внутри. Не бьёт строения.' },
    w: { icon: 'sans_blue_field', title: 'Blue Bone Field', dmg: [120, 240, 360, 480], slow: [10, 20, 30, 40], mana: [90, 110, 130, 150], cd: [23, 20, 17, 14], area: 'square', side: 500, castRange: 700, delay: 0.5, dur: 5, dtype: 'magic',
         desc: 'Через 0,5 с в точке (до 700) появляется квадрат 500×500 на 5 с: каждую секунду магический урон только врагам, которые двигались внутри. Движущиеся замедляются на 1 с (обновляется). Не бьёт строения.' },
    e: { icon: 'sans_beams', title: 'Double Beam', dmg: [120, 240, 360, 480], mana: [80, 100, 120, 140], cd: [20, 18, 16, 14], area: 'beam', beamLen: 1500, beamWidth: 100, beamOffset: 100, castRange: 1500, dur: 3, dtype: 'magic',
         desc: 'Два луча (слева и справа от героя на 100) бьют в выбранную точку (до 1500) 3 с: длина 1500, ширина 100, магический урон каждую секунду. Направление фиксируется на всё время. Не бьёт строения.' },
    r: { icon: 'sans_soul', title: 'Soul Mark', passive: true, mult: [1, 1.25, 1.5, 1.75], rate: 30,
         desc: 'Враги, задетые способностями или обычными атаками Sans, получают дополнительный периодический урон: уровень врага × множитель (1/1,25/1,5/1,75), по 30 в секунду. Не убивает (оставляет 1 HP); если враг лечится, урон продолжается, пока весь объём не будет нанесён.' },
    f: { icon: 'sans_teleport', title: 'Teleportation', ult: true, mana: [0, 0, 0], manaPct: [20, 16, 12], cd: [10, 8, 6], castRange: 99999, dtype: 'none',
         desc: 'Мгновенный телепорт в любую точку карты без ограничения дальности. Открывается на 6 уровне.' } } };
// ===== AKANE (Carry, ловкость, красная ниндзя с катаной). Слоты: Q — Cleave (переключатель), W — Hunt, E — Crimson Resolve, R — Bloodlust (пассивка), F — Red Frenzy (ультимейт). Врождёнка — Blood Harvest.
// Вся логика — match.js (akane*), rules.js computeStats (статы) и sim.js (проба). Состояние героя: unit.ak = { kills, cleave, huntEnd, resolveEnd, frenzyEnd, fs } (создаёт rules.akState).
// Числа по уровням (индекс = уровень − 1): правятся в админ-панели. Расстояния Cleave — в единицах Доты (как castRange).
HEROES.akane = { id: 'akane', name: 'Akane', model: 'akane', icon: 'icons/akane.png', scale: 1.35,
  desc: 'Красная ниндзя с катаной. Чем больше убивает, тем выше её базовый урон: быстрый фарм, рывки к героям, криты и цепные убийства.',
  base: { id: 'akane', name: 'Akane', primary: 'agi', base: { str: 20, agi: 24, int: 14 }, gain: { str: 2.2, agi: 3, int: 1.4 }, baseHp: 60, baseMana: 75, baseDamage: 25, bat: 1.55, ms: 310, attackRange: 150, baseArmor: 0, baseMR: 25 },
  sounds: { q: { ai: false, file: '' }, w: { ai: false, file: '' }, e: { ai: false, file: '' }, f: { ai: false, file: '' } }, voice: [],   // звуки автор попросил пока не добавлять
  innate: { id: 'bloodHarvest', name: 'Blood Harvest', icon: 'akane_blood_harvest', pctPerKill: 0.1,
    desc: 'За каждое убийство любого вражеского существа (герой, крип, нейтрал, призванное существо, любой другой юнит) Akane навсегда получает +0,1% к БАЗОВОМУ урону атаки (1 убийство = 1 стак). Стаки не ограничены и не сбрасываются, в том числе после смерти. Убийства союзников стаков не дают. Чем больше стаков, тем ярче красное свечение.' },
  abil: {
    q: { icon: 'akane_cleave', title: 'Cleave', toggle: true, dtype: 'phys', pct: [40, 60, 80, 100], cleaveRange: [400, 500, 600, 700], mana: [0, 0, 0, 0], cd: [0, 0, 0, 0],
         desc: 'Переключаемая (без маны и перезарядки). Пока включена, каждая обычная атака рубит физическим уроном ВСЕХ врагов за основной целью (основная цель получает 100%): 40/60/80/100% урона атаки, дальность 400/500/600/700. Урон не делится между целями.' },
    w: { icon: 'akane_hunt', title: 'Hunt', ad: [15, 30, 45, 60], as: [15, 30, 45, 60], dur: 10, mana: [50, 60, 70, 80], cd: [30, 20, 15, 10],
         desc: 'На 10 с даёт +15/30/45/60 к урону атаки и +15/30/45/60 к скорости атаки. Пока Hunt активна, если Akane атакует ВРАЖЕСКОГО ГЕРОЯ вне обычной дальности атаки, но в пределах дальности Cleave, она мгновенно телепортируется к нему и бьёт (на каждую атаку; не работает на крипов, нейтралов и союзников).' },
    e: { icon: 'akane_crimson_resolve', title: 'Crimson Resolve', armor: [10, 20, 30, 40], mres: [20, 40, 60, 80], dur: 10, mana: [50, 60, 70, 80], cd: [40, 35, 30, 25],
         desc: 'На 10 с: +10/20/30/40 к броне и +20/40/60/80% сопротивления магии (складывается с имеющимся множителем, не превышает 100%). Сопротивления замедлению не даёт.' },
    r: { icon: 'akane_bloodlust', title: 'Bloodlust', passive: true, crit: [5, 10, 15, 20], vamp: [5, 10, 15, 20], cmult: [200, 250, 300, 350],
         desc: 'Пассивно: шанс критического удара 5/10/15/20% (множитель 200/250/300/350% от ПОЛНОГО урона атаки: база, предметы, Hunt, Blood Harvest) и вампиризм атак 5/10/15/20%.' },
    f: { icon: 'akane_red_frenzy', title: 'Red Frenzy', ult: true, dur: 8, asStack: 10, maxStacks: 5, critBonus: 25, mana: [100, 125, 150], cd: [100, 85, 70],
         desc: 'На 8 с: каждая обычная атака по вражескому герою даёт +10% скорости атаки (до 5 стаков, +50%). На 5 стаках критические удары наносят ещё на 25% больше. Убийство вражеского героя (если убийца — Akane) полностью обновляет длительность до 8 с, стаки сохраняются. Открывается на 6 уровне.' } } };
// ===== KASHA (Zombie Bomber: жирный танк дальнего боя, пистолет + гранатомёт). Слоты: Q — Incendiary Launcher, W — Venom Grenade, E — Zombie Swarm (пассивка), F — Devour & Detonate (ультимейт); слота R нет (в UI он просто не рисуется).
// Врождёнка Bio-Armor — match.js damage(). Состояние героя: unit.kz = { swarmAt, ult } (rules.kzState). Мини-зомби — существа в match.js (creeps[] с mini:true, модель zombie_mini.glb).
// Радиус «средний» = 300 ед. Доты. ВАЖНО: `max` у способности — максимальный уровень именно у этого героя (у W и пассивки E значения от уровня не зависят, поэтому 1 уровень); если max нет — берётся SKILL_MAX.
// Проценты ожога/яда — от МАКС. ЗДОРОВЬЯ цели В СЕКУНДУ в течение dur секунд (тики раз в секунду). Базовые статы подобраны под таблицу «30 уровень» (str 137.5, agi 65, int 40 → HP 3250, реген 14, мана 900, реген 2, урон 185, AS 165, броня 21, МР 25%).
HEROES.kasha = { id: 'kasha', name: 'Kasha', model: 'zombie_bomber', icon: 'icons/kasha.png', scale: 1.3,
  desc: 'Жирный зомби-подрывник с пистолетом и гранатомётом: держит удар био-бронёй, жжёт и травит врагов, зовёт мини-зомби при низком здоровье, а ультимейтом хватает врага, кусает и взрывает.',
  base: { id: 'kasha', name: 'Kasha', primary: 'str', base: { str: 21.5, agi: 7, int: 11 }, gain: { str: 4, agi: 2, int: 1 }, baseHp: 225, baseMana: 420, baseDamage: 47.5, bat: 1.7, ms: 200, attackRange: 500, baseArmor: 10.1667, baseMR: 21, ranged: true, lifesteal: 8, spellVamp: 3 },
  sounds: { q: { ai: false, file: '' }, w: { ai: false, file: '' }, f: { ai: false, file: '' } }, voice: ['kasha_voice_1.mp3', 'kasha_voice_2.mp3', 'kasha_voice_3.mp3'],   // реплики на приказ идти/атаковать (audio.js playVoice); звук выстрела — audio/kasha_shot.mp3 (Sound.shotAt)
  innate: { id: 'bioArmor', name: 'Bio-Armor', icon: 'kasha_bio_armor', melee: 30, ranged: 10, magic: 20,
    desc: 'Снижает входящий урон по Kasha: на 30% от физических атак в ближнем бою, на 10% от физических атак в дальнем бою и на 20% от магического урона любых героев. Чистый урон не снижается.' },
  abil: {
    q: { icon: 'kasha_incendiary', title: 'Incendiary Launcher', dmg: [250, 350, 450, 550], mana: [115, 115, 115, 115], cd: [20, 17, 16, 15], area: 'circle', radius: 300, castRange: 700, delay: 0.8, burnPct: 1, burnDur: 5, dtype: 'magic',
         desc: 'Выстрел из гранатомёта в точку (до 700): через 0,8 с взрыв радиусом 300 наносит 250/350/450/550 магического урона всем врагам в области (строения не страдают) и поджигает их: по 1% от макс. здоровья в секунду в течение 5 с.' },
    w: { icon: 'kasha_venom', title: 'Venom Grenade', max: 1, mana: [150], cd: [15], area: 'circle', radius: 300, castRange: 700, delay: 0.8, armor: 7, slow: 25, dotPct: 2, dur: 5, dtype: 'magic',
         desc: 'Бросок ядовитой гранаты в точку (до 700): через 0,8 с все враги в радиусе 300 на 5 с теряют 7 брони, замедляются на 25% и получают по 2% от макс. здоровья в секунду. Строения не страдают.' },
    e: { icon: 'kasha_swarm', title: 'Zombie Swarm', passive: true, max: 1, hpPct: 50, every: 5, mini: { hp: 400, life: 20, hand: 40, boom: 150, boomRadius: 250, ms: 330, at: 1.0, range: 90 },
         desc: 'Пассивно: пока здоровье Kasha ниже 50%, каждые 5 с призывается мини-зомби (400 HP, живёт 20 с). Зомби кусают врагов (40 урона рукой), а когда время жизни выходит или зомби убивают — взрываются на 150 урона по области.' },
    f: { icon: 'kasha_devour', title: 'Devour & Detonate', ult: true, dmg: [800, 950, 1050], mana: [600, 600, 600], cd: [120, 120, 120], castRange: 400, radius: 400, bites: 8, bite: 250, biteDtype: 'phys', channel: 4.2, flight: 0.5, dtype: 'magic',
         desc: 'Kasha хватает выбранного врага (до 400; не строение), удерживает и кусает 8 раз по 250 физического урона (около 4 с, враг оглушён). Затем гранатомёт взрывает цель: 800/950/1050 магического урона по области радиуса 400 — задевает и самого Kasha (Bio-Armor снижает урон на 20%). Прерывается оглушением. Открывается на 6 уровне.' } } };
export const abilOf = hero =>(getHero(typeof hero === 'string' ? hero : hero && hero.hero).abil) || ABIL;
export const manaCostOf = (ab, i, maxMana) => (ab.manaPct ? maxMana * ab.manaPct[i] / 100 : ab.mana[i]);   // способности героя (при втором герое у него будет своя таблица abil; админ-панель читает HEROES[id].abil)

// ===== СУЩЕСТВА (крипы, башни, бараки, трон) — правятся в админ-панели, вкладка «Существа». Ключ: тип_команда. =====
// hp, armor, mr (сопр. магии, %), dmg (урон), at (период атаки, с), range и ms — только у крипов. Крипы без dmg-тиков у строений: dmg есть только у башен.
const mkCr = (name, o) => ({ name, ...o });
export const CREATURES = {};
for (const tm of ['light', 'dark']) {
  const T = tm === 'light' ? ' сил света' : ' сил тьмы';
  CREATURES['creep_melee_' + tm] = mkCr('Крип-мечник' + T, { hp: 550, armor: 0, mr: 0, dmg: 21, at: 1.0, range: 0.7, ms: 325 });
  CREATURES['creep_ranged_' + tm] = mkCr('Крип-маг' + T, { hp: 300, armor: 0, mr: 0, dmg: 24, at: 1.1, range: 4.5, ms: 325 });
  [[1, 1800, 8], [2, 2100, 10], [3, 2400, 12], [4, 2600, 14]].forEach(([t, hp, ar]) => { CREATURES['tower' + t + '_' + tm] = mkCr('Башня Т' + t + T, { hp, armor: ar, mr: 0, dmg: 95, at: 1.0 }); });
  CREATURES['barracks_' + tm] = mkCr('Бараки' + T, { hp: 1400, armor: 8, mr: 0 });
  CREATURES['throne_' + tm] = mkCr('Трон' + T, { hp: 4500, armor: 15, mr: 0 });
}
export const creatureKey = (b, team) => (b.kind === 'tower' ? 'tower' + b.tier : b.kind === 'throne' ? 'throne' : 'barracks') + '_' + (team || b.team);
export const creepDef = (kind, team) => CREATURES['creep_' + (kind === 'ranged' ? 'ranged' : 'melee') + '_' + team] || CREATURES.creep_melee_light;

// Прокачка: 1 очко за каждый уровень героя (всего 30).
// 15 очков уходят в способности (4+4+4+4 и ульта 3), остальные 15 можно вложить в «+2 к осн. атрибуту».
export const SKILL_MAX = { q: 4, w: 4, e: 4, r: 4, f: 3 };
export const skillMax = (hero, k) => { const ab = abilOf(hero)[k]; return (ab && ab.max) || SKILL_MAX[k]; };   // максимум уровней способности у данного героя (ab.max, иначе общий SKILL_MAX)
export const ATTR_MAX = 15;
export const ATTR_STEP = 2;
// Какой уровень героя нужен для n-го уровня способности: обычные 1/3/5/7, ультимейт 6/12/18
export const reqHeroLevel = (key, n) => (key === 'f' ? n * 6 : n * 2 - 1);

// ПРЕДМЕТЫ. Подробная инструкция «как добавить предмет» — в README.md (раздел «Предметы и крафт»).
// bonus: любые из str, agi, int, damage, armor, mr, ms, as, maxHp, maxMana, hpRegen, manaRegen (плоская прибавка, считается всегда)
//   + hpRegenPct, manaRegenPct — восстановление в % от максимума в секунду (rules.computeStats). BONUS_KEYS ниже — полный список для админ-панели.
// desc — описание пассивки (текст); active.desc — описание активки (текст; пусто → соберётся из чисел, см. activeText). active.mana — расход маны при применении (нет = без маны).
// active (необязательно): активная способность предмета { name, cd, dur, bonus:{...}, mana?, trail? } (trail:true — красный след за героем, client/trail.js; vfx:'aura'|'aura_blue'|'leaves' — зелёная / синяя аура / падающие листья на время баффа, client/buffvfx.js) — бафф bonus на dur секунд, перезарядка cd.
//   active.shield { phys, magic } — щит на dur секунд: ХП физического (жёлтый бар) и/или магического (фиолетовый бар) щита; поглощает урон своего типа после брони/сопротивления (rules.js absorbShield, match.js damage), чистый урон не берёт. active.chopTime — секунды рубки дерева у «топора» (0 = мгновенно; нет = CHOP_TIME).
//   Предмет с active: слоты рюкзака 1–6 → клавиши Z X C V B N (config.js ITEM_KEYS), бафф показывается над панелью способностей (hud.js).
// Рецепты — в RECIPES ниже. ВАЖНО: SHOP[0] должен остаться 'boots' (боты покупают по индексу 0).
export const SHOP = [
  { id: 'boots', name: 'Boots of Speed', price: 500, desc: 'Неплохие начальные сапоги: лёгкие и прочные, с ними путь короче.', bonus: { ms: 45 }, uniq: 'boots', cat: 'mobility' },
  { id: 'bracelet_speed', name: 'Bracelet of Speed', price: 250, desc: 'Лёгкий браслет, которым дорожат гонцы и разведчики.', bonus: { ms: 15 }, cat: 'mobility' },
  { id: 'boots_recipe', name: 'Recipe: Boots of Speed V2', price: 1250, desc: 'Старый чертёж улучшенных сапог. Сам по себе бесполезен.', bonus: {}, cat: 'recipes' },
  { id: 'boots_v2', name: 'Boots of Speed V2', price: 2000, desc: 'Сапоги мастера-скорохода: земля едва успевает коснуться подошв.', bonus: { ms: 90 }, uniq: 'boots',
    active: { name: 'Dash', cd: 30, dur: 5, bonus: { ms: 60 }, trail: true }, cat: 'mobility' },
  // Телепорт: многоразовый, НЕ бафф (поле tp вместо active). Цель — любая точка в зоне действия своей живой башни или своего фонтана; канал tp.channel с (прерывается движением/приказом/оглушением)
  { id: 'tp', name: 'Teleport Scroll', price: 100, desc: 'Свиток с древним заклинанием. Не занимает слот; один выдаётся на старте и после каждой смерти.', bonus: {}, cat: 'consumables', tp: { mana: 100, cd: 60, channel: 2.5 } }
];
// Разделы магазина (вкладки): поле cat у предмета. Вкладки прокручиваются.
export const SHOP_CATS = [{ id: 'mobility', name: 'Мобильность' }, { id: 'defense', name: 'Защита' }, { id: 'damage', name: 'Урон' }, { id: 'magic', name: 'Магия' }, { id: 'consumables', name: 'Расходники' }, { id: 'recipes', name: 'Рецепты' }];
// РЕЦЕПТЫ (крафт): если в рюкзаке одновременно есть ВСЕ предметы из needs — они сами сливаются в result.
// Цена результата в SHOP = сумма цен компонентов (чтобы продажа/покупка были честными). Покупка составного предмета докупает недостающее.
export const RECIPES = [
  { result: 'boots_v2', needs: ['boots', 'bracelet_speed', 'boots_recipe'] }
];
export const getItem = id => SHOP.find(i => i.id === id) || null;
export const getRecipe = id => RECIPES.find(r => r.result === id) || null;
export const usedIn = id => RECIPES.filter(r => r.needs.includes(id));
export const START_GOLD = 600;
export const GOLD_PER_SEC = 1.5;          // 90 золота в минуту
export const SELL_FULL_PRICE_SEC = 10;    // столько секунд предмет продаётся за полную цену

// ===== ХАРАКТЕРИСТИКИ ПРЕДМЕТОВ (для админ-панели, подсказок и описаний) =====
// [ключ bonus, подпись, единица]. Поля hpRegenPct/manaRegenPct — «% от максимума в секунду».
export const BONUS_KEYS = [['str', 'Сила', ''], ['agi', 'Ловкость', ''], ['int', 'Интеллект', ''], ['armor', 'Броня', ''], ['mr', 'Сопротивление магии', '%'], ['damage', 'Урон', ''],
  ['maxHp', 'Здоровье (maxHp)', ''], ['maxMana', 'Мана (maxMana)', ''], ['hpRegen', 'Восстановление HP', '/с'], ['hpRegenPct', 'Восстановление HP, % от макс.', '%/с'],
  ['manaRegen', 'Восстановление маны', '/с'], ['manaRegenPct', 'Восстановление маны, % от макс.', '%/с'], ['ms', 'Скорость движения', ''], ['as', 'Скорость атаки', ''], ['lifesteal', 'Вампиризм от атак', '%'], ['spellVamp', 'Вампиризм от заклинаний', '%'],
  ['physEvasion', 'Физ. уклонение', '%'], ['magEvasion', 'Маг. уклонение', '%']];   // уклонение: шанс (%) полностью избежать КАЖДОГО физ. удара (атаки) / КАЖДОЙ магической способности; суммируется у предметов и баффов активок (rules.computeStats, match.js damage)
export const bonusText = b => BONUS_KEYS.filter(([k]) => b && b[k]).map(([k, n, u]) => (b[k] > 0 ? '+' : '') + b[k] + (u && u[0] === '%' ? '%' : '') + ' ' + n.toLowerCase().replace(', % от макс.', ' (от макс.)')).join(', ');
// Флаги активки: oneUse — разовое (предмет исчезает после применения), allyUse — можно применять на союзного героя (навести курсор и нажать клавишу), chop — срабатывает только после рубки выбранного дерева (match.js startChop)
// Строки характеристик предмета (ВСЕГДА показываются белым текстом над описанием, у всех предметов автоматически из bonus): ['+5 Урон', '+10 Восстановление HP /с', ...]
export const bonusLines = b => BONUS_KEYS.filter(([k]) => b && b[k]).map(([k, n, u]) => (b[k] > 0 ? '+' : '') + b[k] + (u && u[0] === '%' ? '%' : '') + ' ' + n.replace(', % от макс.', ' (от макс.)') + (u === '/с' || u === '%/с' ? ' /с' : ''));
const escH = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// Единый блок информации о предмете (магазин, закуп, подсказки): белые характеристики сверху + серое описание мелким шрифтом в отдельной рамке. Использовать ВЕЗДЕ, где показывается предмет.
export const itemInfoHtml = (d, withActive = true) => {
  const lines = bonusLines(d && d.bonus).concat(d && d.uniq === 'boots' ? ['Не складывается с другими ботинками'] : []), txt = (((d && d.desc) || '') + pasBreakText(d)).trim();
  const bd = (t, c) => '<span class="it-b' + (c ? ' ' + c : '') + '">' + escH(t) + '</span>';
  const sec = (title, right, body, cls) => '<div class="it-sec ' + cls + '"><div class="it-sec-h"><b>' + escH(title) + '</b><span class="it-sec-r">' + right + '</span></div>' + (body ? '<div class="it-sec-t">' + escH(body) + '</div>' : '') + '</div>';
  const pas = ((d && d.passives) || []).map(p => sec(p.name, (p.cd > 0 ? bd('⏱ ' + p.cd + ' с', 'cd') : '') + (p.mana > 0 ? bd('💧 ' + p.mana, 'mn') : ''), p.desc || '', 'pas')).join('');
  let act = '';
  if (withActive && d && d.active) { const a = d.active, sh = a.shield || {}; act = sec(a.name, activeBadges(a), ((a.desc || '') + ' ' + activeFlags(a)).trim(), 'act'); }
  if (!act && withActive && d && d.tp) act = sec('Teleport', bd('⏱ ' + d.tp.cd + ' с', 'cd') + bd('💧 ' + d.tp.mana, 'mn') + (d.tp.channel > 0 ? bd('⌛ ' + d.tp.channel + ' с (канал)', 'du') : ''), 'Телепорт в зону любой своей башни или на фонтан.', 'act');   // у свитка телепорта нет active — индикация из d.tp
  return (lines.length ? '<div class="it-stats">' + lines.map(l => '<div>' + escH(l) + '</div>').join('') + '</div>' : '') +
    (txt ? '<div class="it-desc">' + escH(txt) + '</div>' : '') + (pas ? '<div class="it-secs"><div class="it-sech">Пассивные способности</div>' + pas + '</div>' : '') + (act ? '<div class="it-secs"><div class="it-sech">Активная способность</div>' + act + '</div>' : '');
};
// Расход в углу иконки предмета (как в Доте): мана — голубым «−50», здоровье — красным «−50». Для активок и свитка телепорта.
export const costCornerHtml = d => { const a = d && (d.active || null), mana = (a && a.mana) || (d && d.tp && d.tp.mana) || 0, hp = (a && a.hpCost) || 0;
  return (mana > 0 ? '<span class="icost mn">−' + mana + '</span>' : '') + (hp > 0 ? '<span class="icost hp">−' + hp + '</span>' : ''); };
// Индикация активки справа сверху: перезарядка, мана, расход здоровья, длительность и всё, что активка даёт (берётся из параметров админ-панели)
export const activeBadges = a => { const bd = (t, c) => '<span class="it-b ' + c + '">' + escH(t) + '</span>', sh = a.shield || {};
  return (a.cd > 0 ? bd('⏱ ' + a.cd + ' с', 'cd') : '') + (a.mana > 0 ? bd('💧 ' + a.mana, 'mn') : '') + (a.hpCost > 0 ? bd('❤ −' + a.hpCost, 'hp') : '') + (a.dur > 0 ? bd('⌛ ' + a.dur + ' с', 'du') : '') +
    (bonusText(a.bonus) ? bd(bonusText(a.bonus), 'fx') : '') + (sh.phys > 0 ? bd('🟡 щит ' + sh.phys, 'fx') : '') + (sh.magic > 0 ? bd('🟣 щит ' + sh.magic, 'fx') : ''); };
export const activeFlags = a => (a.chop ? 'Срабатывает, только когда герой срубит выбранное дерево' + (a.chopTime === 0 ? ' (рубка мгновенная)' : '') + '. ' : '') + (a.allyUse ? 'Можно применять на союзного героя. ' : '') + (a.oneUse ? 'Разовое использование: предмет исчезает. ' : '') + (a.breakOnDmg && a.breakFrom && a.breakFrom.length ? 'Бафф слетает при получении урона от ' + srcNames(a.breakFrom) + '. ' : '');

// Текст активки: описание (если задано — своё, иначе из чисел) + перезарядка и мана
export const activeText = d => { const a = d && d.active; if (!a) return ''; const own = a.desc || (bonusText(a.bonus) ? bonusText(a.bonus) + (a.dur ? ' на ' + a.dur + ' с' : '') + '.' : ''); return 'Активно «' + a.name + '»: ' + (own ? own + ' ' : '') + (a.shield && (a.shield.phys > 0 || a.shield.magic > 0) ? 'Щит' + (a.shield.phys > 0 ? ': ' + a.shield.phys + ' ед. физического урона' : '') + (a.shield.phys > 0 && a.shield.magic > 0 ? ',' : '') + (a.shield.magic > 0 ? (a.shield.phys > 0 ? '' : ':') + ' ' + a.shield.magic + ' ед. магического урона' : '') + ' на ' + a.dur + ' с. ' : '') + (a.chop ? 'Срабатывает, только когда герой срубит выбранное дерево' + (a.chopTime === 0 ? ' (рубка мгновенная)' : '') + '. ' : '') + (a.allyUse ? 'Можно применять на союзного героя. ' : '') + (a.oneUse ? 'Разовое использование: предмет исчезает. ' : '') + (a.breakOnDmg && a.breakFrom && a.breakFrom.length ? 'Бафф слетает при получении урона от ' + srcNames(a.breakFrom) + '. ' : '') ; };
// ----- «Слетает при получении урона» (rules.js onHeroDamaged) -----
// active.breakOnDmg + active.breakFrom:['hero','creep','neutral'] — бафф активки снимается, когда герой получает урон от отмеченных источников.
// pasBreak:{ from:[…], time } (поле самого предмета) — пассивные бонусы отключаются на time секунд (по умолчанию 3) при уроне от отмеченных источников.
export const BREAK_SRC = [['hero', 'героев'], ['creep', 'крипов'], ['neutral', 'нейтралов']];
const srcNames = list => (list || []).map(k => (BREAK_SRC.find(x => x[0] === k) || [k, k])[1]).join(', ');
export const pasBreakText = d => { const p = d && d.pasBreak; return p && p.from && p.from.length ? ' Пассивные бонусы отключаются на ' + (p.time > 0 ? p.time : 3) + ' с при получении урона от ' + srcNames(p.from) + '.' : ''; };
// Полное описание предмета для магазина/закупа: пассивка + активка
export const itemDesc = d => (d.desc || '') + pasBreakText(d) + (d.active ? ' ' + activeText(d) : '');

// ===== АДМИН-НАСТРОЙКИ (админ-панель в меню → Главная) =====
// Значения из кода (HEROES/ABIL/HERO/SHOP/RECIPES) — «заводские». Админ-панель хранит на сервере только ОТЛИЧИЯ (data/admin.json) и накладывает их поверх.
// Поэтому любые правки Claude в коде подтягиваются в панель сами, а правки из панели действуют на игре сервера и у всех клиентов.
// Редактируемые поля героя: name, base (все числа и primary), innate (name, desc, числа), abil[ключ] (title, desc, числа и массивы чисел).
// cfg.items = { id: {name, price, desc, cat, bonus, active|null} } — для предметов из кода только изменённые поля (целиком, без слияния), для созданных в панели — все поля (они добавляются в конец SHOP, custom:true).
// cfg.recipes = [{ result, needs:[id…] }] — переопределяют/добавляют рецепты; needs:[] = рецепт из кода убран. Цена результата рецепта из панели = сумма цен компонентов.
const EDIT_KEYS = ['name', 'desc', 'model', 'base', 'innate', 'sounds', 'voice', 'abil'];
const ITEM_KEYS = ['name', 'price', 'desc', 'cat', 'bonus', 'active', 'pasBreak', 'passives'];
const cloneJson = v => JSON.parse(JSON.stringify(v));
export const DEFAULTS = {
  heroes: Object.fromEntries(Object.entries(HEROES).map(([id, h]) => [id, cloneJson(Object.fromEntries(EDIT_KEYS.filter(k => k in h).map(k => [k, h[k]])))])),
  items: Object.fromEntries(SHOP.map(i => [i.id, cloneJson(Object.fromEntries(ITEM_KEYS.filter(k => k in i).map(k => [k, i[k]])))])),
  recipes: cloneJson(RECIPES),
  creatures: cloneJson(CREATURES)
};
const deepMerge = (t, s) => {
  for (const k of Object.keys(s)) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
    const v = s[k];
    if (Array.isArray(v)) t[k] = v.slice();
    else if (v && typeof v === 'object') { if (!t[k] || typeof t[k] !== 'object') t[k] = {}; deepMerge(t[k], v); }
    else t[k] = v;
  }
};
// Цена результата рецепта = сумма цен компонентов (несколько проходов — компонент сам может быть составным). Рецепты из кода не трогаем: их цены заданы в SHOP.
function syncRecipePrices(own) {
  for (let pass = 0; pass <= own.length; pass++) {
    let ch = false;
    for (const r of own) { const res = getItem(r.result), sum = r.needs.reduce((s, id) => s + ((getItem(id) || {}).price || 0), 0); if (res && sum > 0 && res.price !== sum) { res.price = sum; ch = true; } }
    if (!ch) break;
  }
}
// Накладывает cfg = { heroes: {...}, items: {...}, recipes: [...] } на живые объекты (на месте — все модули видят изменения).
export function applyAdminConfig(cfg) {
  if (!cfg) return;
  if (cfg.map !== undefined) setMapEdits(cfg.map);   // правки карты (редактор в админ-панели)
  for (const id of Object.keys(cfg.heroes || {})) {
    const h = HEROES[id], c = cfg.heroes[id];
    if (!h || !c) continue;
    for (const k of EDIT_KEYS) if (c[k] !== undefined && h[k] !== undefined) { if (Array.isArray(c[k])) h[k] = c[k].slice(); else if (c[k] && typeof c[k] === 'object') deepMerge(h[k], c[k]); else h[k] = c[k]; }
    if (h.base === HERO) HERO.name = h.name;
  }
  for (const id of Object.keys(cfg.items || {})) {
    const c = cfg.items[id]; if (!c || typeof c !== 'object' || id === '__proto__') continue;
    let it = getItem(id);
    if (!it) { if (!c.name) continue; it = { id, name: id, price: 0, desc: '', bonus: {}, cat: SHOP_CATS[0].id, custom: true }; SHOP.push(it); }   // новый предмет автора
    for (const k of ITEM_KEYS) if (k in c) { if (c[k] === null) delete it[k]; else it[k] = cloneJson(c[k]); }
  }
  for (const id of Object.keys(cfg.creatures || {})) { const c = cfg.creatures[id]; if (CREATURES[id] && c && typeof c === 'object') for (const k of Object.keys(c)) if (k !== 'name' && typeof CREATURES[id][k] === 'number' && Number.isFinite(c[k])) CREATURES[id][k] = c[k]; }
  if (Array.isArray(cfg.recipes)) {
    const own = [];
    for (const r of cfg.recipes) {
      if (!r || !getItem(r.result) || !Array.isArray(r.needs)) continue;
      const i = RECIPES.findIndex(x => x.result === r.result); if (i >= 0) RECIPES.splice(i, 1);
      if (r.needs.length && r.needs.every(n => getItem(n))) { const rr = { result: r.result, needs: r.needs.slice() }; RECIPES.push(rr); own.push(rr); }
    }
    syncRecipePrices(own);
  }
}
// Возвращает живые данные к значениям из кода (перед повторным наложением настроек)
export function resetToDefaults() {
  applyAdminConfig({ heroes: DEFAULTS.heroes });
  for (let i = SHOP.length - 1; i >= 0; i--) if (!DEFAULTS.items[SHOP[i].id]) SHOP.splice(i, 1);   // созданные в панели предметы убираем
  for (const it of SHOP) { for (const k of ITEM_KEYS) delete it[k]; Object.assign(it, cloneJson(DEFAULTS.items[it.id])); }
  RECIPES.length = 0; RECIPES.push(...cloneJson(DEFAULTS.recipes));
  for (const id of Object.keys(DEFAULTS.creatures)) Object.assign(CREATURES[id], cloneJson(DEFAULTS.creatures[id]));
}
// В браузере настройки подтягиваются с сервера до того, как кто-либо начнёт играть (top-level await: все модули, импортирующие data.js, ждут). На сервере (Node) их накладывает server.js.
if (typeof window !== 'undefined') {
  try { const r = await fetch('/api/config', { cache: 'no-store' }); if (r.ok) applyAdminConfig(await r.json()); } catch (e) { /* без сервера — значения из кода */ }
}
