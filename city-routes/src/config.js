// Глобальные константы, баланс и описание инструментов CITY ROUTES.

export const VERSION = '1.0.0';
export const SAVE_VERSION = 3;

/** Размер клетки в мировых пикселях. Симуляция ведётся в единицах клеток. */
export const TILE = 40;
/** Максимум зданий на карте (резерв под виртуальные узлы графа). */
export const MAX_BUILDINGS = 1024;

// Восемь направлений: В, ЮВ, Ю, ЮЗ, З, СЗ, С, СВ (ось Y направлена вниз).
export const DIRS = [
  [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1],
];
export const DIR_LEN = DIRS.map(([x, y]) => Math.hypot(x, y));
export const DIR_UNIT = DIRS.map(([x, y]) => {
  const l = Math.hypot(x, y);
  return [x / l, y / l];
});
export const ORTHO_DIRS = [0, 2, 4, 6];
export const opposite = (d) => (d + 4) & 7;

export const TERRAIN = { LAND: 0, WATER: 1, MOUNTAIN: 2, RESERVE: 3 };

/** Цвета районов: дома и здания одного цвета обслуживают друг друга. */
export const PALETTE = [
  { id: 0, key: 'blue', name: 'Синие', category: 'Офисы', main: '#3B7DDD', light: '#A8C7F3', dark: '#265AA6' },
  { id: 1, key: 'amber', name: 'Жёлтые', category: 'Торговля', main: '#EFAE2B', light: '#F8DA8F', dark: '#B07B14' },
  { id: 2, key: 'coral', name: 'Красные', category: 'Общественные', main: '#E2553C', light: '#F3AA9B', dark: '#A33A25' },
  { id: 3, key: 'green', name: 'Зелёные', category: 'Спецобъекты', main: '#2EA478', light: '#93D7BC', dark: '#1D7353' },
  { id: 4, key: 'violet', name: 'Фиолетовые', category: 'Культура', main: '#8A5CEE', light: '#C9B3F8', dark: '#5F38BE' },
];

/** Параметры симуляции движения (в клетках и секундах). */
export const SIM = {
  carLength: 0.34,
  carWidth: 0.2,
  minGap: 0.08,
  laneOffset: 0.13,
  maxSpeed: 1.5,
  accel: 2.2,
  decel: 4.5,
  hardDecel: 14,

  yieldRadius: 0.3,
  roundaboutRadius: 0.44,
  ringRadius: 0.29,
  yieldRequestDist: 0.9,
  yieldGrantDist: 0.22,
  signalRequestDist: 1.6,
  ringRequestDist: 0.9,
  ringGrantDist: 0.5,
  maxRingCars: 5,

  parkTime: 1.4,
  carsPerHouse: 2,
  destinationSlots: 4,
  maxSpan: 6,
  /** Шоссе: длина между концами (в клетках) и множитель скорости на эстакаде. */
  highwayMin: 3,
  highwayMax: 14,
  highwaySpeed: 1.8,

  stuckRemoveTime: 22,
  noRouteRemoveTime: 18,
  dispatchInterval: 0.2,
  congestionInterval: 0.5,
};

export const SIGNAL = { minGreen: 2.2, maxGreen: 6.5, clearance: 0.9 };

/** Визуальные размеры дорог (в долях клетки). */
export const ROAD_STYLE = {
  width: 0.5,
  outline: 0.055,
  bridgeExtra: 0.2,
  roundaboutRadius: 0.47,
  islandRadius: 0.15,
};

export const DIFFICULTY = {
  easy: {
    id: 'easy', name: 'Лёгкий', desc: 'Больше дорог, спрос растёт медленно, здания терпеливее.',
    startRoads: 40, weeklyRoads: 13, pinStart: 9.5, pinMin: 4, rampMinutes: 22,
    overloadPins: 7, overloadTime: 62, houseEvery: 11, destEvery: 80, colorEvery: 210,
    scoreMul: 0.8, gameOver: true, weekLength: 75,
  },
  normal: {
    id: 'normal', name: 'Обычный', desc: 'Сбалансированный темп для большинства игроков.',
    startRoads: 32, weeklyRoads: 10, pinStart: 8, pinMin: 3.1, rampMinutes: 17,
    overloadPins: 6, overloadTime: 46, houseEvery: 9.5, destEvery: 66, colorEvery: 165,
    scoreMul: 1, gameOver: true, weekLength: 70,
  },
  hard: {
    id: 'hard', name: 'Сложный', desc: 'Скупые ресурсы, быстрый рост спроса и короткое терпение.',
    startRoads: 26, weeklyRoads: 8, pinStart: 6.6, pinMin: 2.6, rampMinutes: 14,
    overloadPins: 5, overloadTime: 32, houseEvery: 8.5, destEvery: 55, colorEvery: 130,
    scoreMul: 1.35, gameOver: true, weekLength: 65,
  },
  endless: {
    id: 'endless', name: 'Бесконечный', desc: 'Песочница без поражения: здания ставите вы сами, все карты и инструменты открыты, предметы не заканчиваются.',
    startRoads: 44, weeklyRoads: 13, pinStart: 8.5, pinMin: 3.4, rampMinutes: 24,
    overloadPins: 6, overloadTime: 50, houseEvery: 10, destEvery: 72, colorEvery: 180,
    scoreMul: 1, gameOver: false, weekLength: 75,
    /** Все карты и инструменты доступны с первой минуты. */
    unlockAll: true,
    /** Бесконечный запас всех предметов: дорог, мостов, тоннелей, светофоров, колец, шоссе. */
    infinite: true,
    /** Здания не появляются сами — игрок ставит и убирает их инструментом «Здания». */
    manualBuildings: true,
  },
};

export const DIFFICULTY_ORDER = ['easy', 'normal', 'hard', 'endless'];

export const SCORE = {
  trip: 10,
  fastTrip: 3,
  fastFactor: 1.4,
  day: 5,
  flowBonus: 15,
  flowInterval: 30,
  flowThreshold: 0.15,
  endlessPenalty: 50,
};

/** Инструменты. requires — особенность карты; unlockWeek — неделя открытия. */
export const TOOLS = [
  {
    id: 'road', short: 'Дорога', name: 'Дорога', key: '1', resource: 'roads', unlockWeek: 1,
    hint: 'Зажмите и ведите по карте. Каждая новая клетка дороги расходует 1 сегмент. Проведите назад — отмените участок.',
  },
  {
    id: 'erase', short: 'Снос', name: 'Удаление', key: '2', resource: null, unlockWeek: 1,
    hint: 'Проведите по дорогам, чтобы снести их — сегменты, мосты и тоннели вернутся. Проведите по эстакаде — снесёте шоссе. Касание светофора или кольца снимает только его.',
  },
  {
    id: 'rebuild', short: 'Правка', name: 'Перестройка', key: '3', resource: null, unlockWeek: 1,
    hint: 'Коснитесь участка между перекрёстками, затем протяните новую трассу от светящегося конца. Старый участок исчезнет.',
  },
  {
    id: 'bridge', short: 'Мост', name: 'Мост', key: '4', resource: 'bridges', requires: 'water', unlockWeek: 1,
    hint: 'Прямой мост через воду: зажмите на берегу и тяните через реку. Инструмент «Дорога» тоже ставит мосты автоматически.',
  },
  {
    id: 'tunnel', short: 'Тоннель', name: 'Тоннель', key: '5', resource: 'tunnels', requires: 'mountain', unlockWeek: 1,
    hint: 'Прямой тоннель сквозь горы: зажмите у подножия и тяните через хребет.',
  },
  {
    id: 'signal', short: 'Светоф.', name: 'Светофор', key: '6', resource: 'signals', unlockWeek: 2,
    hint: 'Коснитесь перекрёстка (3+ направления). Светофор пропускает потоки по очереди, машины не тормозят на зелёный.',
  },
  {
    id: 'roundabout', short: 'Кольцо', name: 'Кольцо', key: '7', resource: 'roundabouts', unlockWeek: 3,
    hint: 'Коснитесь перекрёстка, чтобы построить кольцевую развязку: непрерывный поток и несколько машин одновременно.',
  },
  {
    id: 'highway', short: 'Шоссе', name: 'Шоссе', key: '8', resource: 'highways', unlockWeek: 4,
    hint: 'Скоростная эстакада: зажмите на суше или дороге и тяните к другой точке (3–14 клеток). Проходит над водой, горами и домами, съезды только на концах. Машины едут по ней почти вдвое быстрее.',
  },
  {
    id: 'place', short: 'Здания', name: 'Здания', key: '0', resource: null, requires: 'manual', unlockWeek: 1,
    hint: 'Коснитесь свободной суши — появится дом или здание выбранного на панели цвета. Потяните в сторону — туда будет смотреть подъезд. Коснитесь здания, чтобы убрать его.',
  },
  {
    id: 'pan', short: 'Обзор', name: 'Обзор', key: '9', resource: null, unlockWeek: 1,
    hint: 'Перемещение карты одним пальцем или мышью — ничего не строится.',
  },
];

/** Цели по количеству поездок с наградами. После списка цели продолжаются автоматически. */
export const GOALS = [
  { trips: 10, reward: { roads: 5 } },
  { trips: 30, reward: { roads: 6 } },
  { trips: 60, reward: { roads: 6, bridges: 1 } },
  { trips: 100, reward: { roads: 6, signals: 1 } },
  { trips: 160, reward: { roads: 8 } },
  { trips: 240, reward: { roads: 8, roundabouts: 1 } },
  { trips: 340, reward: { roads: 8, bridges: 1 } },
  { trips: 460, reward: { roads: 10, signals: 1 } },
  { trips: 600, reward: { roads: 10, tunnels: 1 } },
  { trips: 800, reward: { roads: 12, highways: 1 } },
];

/** Варианты еженедельной награды. */
export const REWARD_OPTIONS = [
  { id: 'roads', title: '+15 дорог', desc: 'Больше сегментов для новых трасс.', give: { roads: 15 }, weight: 3 },
  { id: 'bridges', title: '+2 моста', desc: 'Пересекайте реки и проливы.', give: { bridges: 2 }, needs: 'water', weight: 1.5 },
  { id: 'tunnels', title: '+1 тоннель', desc: 'Прямой путь сквозь горы.', give: { tunnels: 1 }, needs: 'mountain', weight: 2 },
  { id: 'signals', title: '+2 светофора', desc: 'Упорядочивают загруженные перекрёстки.', give: { signals: 2 }, needsTool: 'signal', weight: 2.2 },
  { id: 'roundabout', title: '+1 кольцо', desc: 'Непрерывный поток без остановок.', give: { roundabouts: 1 }, needsTool: 'roundabout', weight: 2 },
  { id: 'highway', title: '+1 шоссе', desc: 'Скоростная эстакада над городом.', give: { highways: 1 }, needsTool: 'highway', weight: 1.6 },
  { id: 'mixed', title: '+8 дорог и мост', desc: 'Немного всего.', give: { roads: 8, bridges: 1 }, needs: 'water', weight: 1.2 },
];

export const RESOURCE_NAMES = {
  roads: ['дорога', 'дороги', 'дорог'],
  bridges: ['мост', 'моста', 'мостов'],
  tunnels: ['тоннель', 'тоннеля', 'тоннелей'],
  signals: ['светофор', 'светофора', 'светофоров'],
  roundabouts: ['кольцо', 'кольца', 'колец'],
  highways: ['шоссе', 'шоссе', 'шоссе'],
};

export const DAY_NAMES = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
