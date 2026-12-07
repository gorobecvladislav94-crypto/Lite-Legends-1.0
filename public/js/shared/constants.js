// Общие константы мира. Файл не зависит ни от браузера, ни от three.js,
// поэтому его можно импортировать и на сервере (Node), и в клиенте.
//
// Масштаб: 1 игровая единица (как в Доте) = 1/80 единицы мира. Скорость 300 = 3.75 ед/с.
export const U = 1 / 80;
export const CHOP_FIND_R = 10, CHOP_TIME = 2.2, ITEM_ALLY_R = 9;   // активка-«топор»: радиус поиска дерева, время рубки (с); дальность применения предмета на союзника (ед.)
export const MAX_LEVEL = 30;
export const ARENA = 34;            // полуразмер арены
export const NAV_CELL = 0.4;        // размер клетки сетки поиска пути
export const HERO_RING_R = 0.8;   // радиус белого кольца-хитбокса (визуально, один для всех героев)
export const HERO_R = 0.5;          // радиус героя для столкновений
export const HERO_START = { x: 0, z: 9 };
export const DUMMY_RADIUS = 0.95;
export const DAY_LENGTH = 300;      // секунд: день и ночь сменяются каждые 5 минут
export const VISION_DAY = 1800;     // радиус обзора днём (единицы Доты)
export const VISION_NIGHT = 800;    // ночью
export const FOUNTAIN_R = 6;        // радиус фонтана: внутри — лечение 5% HP и маны в секунду и ТОЛЬКО здесь можно покупать предметы
export const FOUNTAIN_REGEN = 0.05; // доля от максимума в секунду
export const TOWER_RANGE = 9.5;     // радиус атаки башни (и «зоны действия» для телепорта)
export const FOUNTAIN_DMG = 500;    // урон снаряда фонтана по врагу, зашедшему в зону вражеского фонтана
export const FOUNTAIN_ATK_EVERY = 1; // период выстрелов фонтана, с
export const INV_MAIN = 6;        // активные слоты предметов (клавиши Z..N)
export const INV_SIZE = 9;        // + 3 слота ранца (предметы там не работают)
export const TP_START_CD = 60;    // телепорт, выданный на старте, можно применить только через 60 с
export const TP_CHANNEL = 2.5;      // длительность телепортации, с
