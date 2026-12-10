// Описание карт и цветовых тем. Рельеф генерируется процедурно по seed,
// поэтому каждая карта всегда выглядит одинаково, а застройка каждый раз новая.

export const THEMES = {
  meadow: {
    bg: '#D9D2BE', land: '#ECE6D4', landDetail: '#DCD4BE', sand: '#E4D6B0',
    water: ['#A9D3E1', '#90C5D9', '#7CB7CE'], waterLine: '#CBE6EF',
    mountain: ['#D6CDBE', '#C6BBA9', '#B6A994', '#A69782'], snow: '#F6F2EA',
    reserve: '#C6D8AE', reserveEdge: '#AFC895',
    tree: ['#9CBB7D', '#86A86A', '#5F8048'], fog: 'rgba(222,214,192,0.74)',
  },
  coast: {
    bg: '#D8CFBA', land: '#EEE6D2', landDetail: '#DFD5BC', sand: '#EBDBAE',
    water: ['#9DD0E2', '#82C0D8', '#6AAFCC'], waterLine: '#C6E6F0',
    mountain: ['#D6CDBE', '#C6BBA9', '#B6A994', '#A69782'], snow: '#F6F2EA',
    reserve: '#C3D6AA', reserveEdge: '#A9C48E',
    tree: ['#97B97A', '#81A666', '#5B7E45'], fog: 'rgba(224,214,190,0.74)',
  },
  island: {
    bg: '#7FB6CC', land: '#E6EAD3', landDetail: '#D6DCC0', sand: '#ECDDB3',
    water: ['#9ACFE1', '#7DBDD6', '#65ACC9'], waterLine: '#C4E5EF',
    mountain: ['#D3CDBB', '#C2BBA6', '#B1A891', '#A0967E'], snow: '#F6F2EA',
    reserve: '#BBD3A1', reserveEdge: '#9FBF85',
    tree: ['#8FB774', '#78A25F', '#567C42'], fog: 'rgba(210,222,214,0.72)',
  },
  alpine: {
    bg: '#D5D1C6', land: '#E9E6DC', landDetail: '#DAD6C9', sand: '#E2D8BD',
    water: ['#A4CFDF', '#8BC1D5', '#76B3CB'], waterLine: '#CBE5EE',
    mountain: ['#D4CCC0', '#C2B7A8', '#AFA290', '#9C8E7B'], snow: '#F8F6F1',
    reserve: '#C4D5AE', reserveEdge: '#A8C08F',
    tree: ['#8FAF78', '#789A62', '#58754A'], fog: 'rgba(220,216,205,0.75)',
  },
  archipelago: {
    bg: '#78B2CA', land: '#EEE8D4', landDetail: '#E0D8C0', sand: '#F0E0B2',
    water: ['#96CDE0', '#79BBD5', '#60A9C7'], waterLine: '#C1E4EF',
    mountain: ['#D6CDBE', '#C6BBA9', '#B6A994', '#A69782'], snow: '#F6F2EA',
    reserve: '#C0D6A6', reserveEdge: '#A3C089',
    tree: ['#93B977', '#7CA462', '#587E44'], fog: 'rgba(206,222,222,0.72)',
  },
  urban: {
    bg: '#CFCCC4', land: '#E6E3DB', landDetail: '#D8D4CA', sand: '#DCD3BE',
    water: ['#A2CBDB', '#89BDD1', '#73AEC6'], waterLine: '#C8E1EA',
    mountain: ['#D1CBC0', '#BFB6A8', '#ACA191', '#998D7C'], snow: '#F5F3EE',
    reserve: '#C3D6AE', reserveEdge: '#A6C08E',
    tree: ['#93B37B', '#7C9F65', '#5A7A47'], fog: 'rgba(214,211,203,0.76)',
  },
};

export const MAPS = [
  {
    id: 'plain', name: 'Равнина', subtitle: 'Спокойный старт',
    description: 'Открытые поля, неширокая река и пара прудов. Лучшее место, чтобы освоиться.',
    features: ['Река', 'Пруды', 'Рощи'],
    w: 40, h: 26, seed: 7121, generator: 'plain', theme: 'meadow',
    maxColors: 4, colorOrder: [0, 1, 2, 3], start: { bridges: 2, tunnels: 0 }, unlockScore: 0, pace: 1,
  },
  {
    id: 'coast', name: 'Побережье', subtitle: 'Город у моря',
    description: 'Извилистый берег, бухты и впадающая в море река. Застройка прижимается к воде.',
    features: ['Море', 'Бухты', 'Река'],
    w: 42, h: 28, seed: 3307, generator: 'coast', theme: 'coast',
    maxColors: 4, colorOrder: [1, 0, 3, 2], start: { bridges: 3, tunnels: 0 }, unlockScore: 0, pace: 1,
  },
  {
    id: 'island', name: 'Остров', subtitle: 'Ограниченная земля',
    description: 'Остров с озером и заповедным лесом. Места мало — каждая клетка на счету.',
    features: ['Море', 'Озеро', 'Заповедник', 'Островки'],
    w: 40, h: 30, seed: 9455, generator: 'island', theme: 'island',
    maxColors: 4, colorOrder: [3, 2, 0, 1], start: { bridges: 3, tunnels: 0 }, unlockScore: 300, pace: 1,
  },
  {
    id: 'mountains', name: 'Горы', subtitle: 'Перевалы и тоннели',
    description: 'Два горных хребта с узкими перевалами и горная река. Тоннели сокращают путь.',
    features: ['Хребты', 'Перевалы', 'Река'],
    w: 44, h: 28, seed: 5821, generator: 'mountains', theme: 'alpine',
    maxColors: 4, colorOrder: [2, 0, 1, 3], start: { bridges: 2, tunnels: 2 }, unlockScore: 600, pace: 1,
  },
  {
    id: 'archipelago', name: 'Архипелаг', subtitle: 'Город на островах',
    description: 'Пять островов, разделённых проливами. Без мостов здесь не обойтись.',
    features: ['Острова', 'Проливы', 'Мосты'],
    w: 46, h: 30, seed: 2719, generator: 'archipelago', theme: 'archipelago',
    maxColors: 5, colorOrder: [0, 4, 1, 2, 3], start: { bridges: 5, tunnels: 0 }, unlockScore: 1000, pace: 1,
  },
  {
    id: 'megapolis', name: 'Мегаполис', subtitle: 'Большой город',
    description: 'Огромная карта с рекой, парками и холмами. Пять районов и высокий темп роста.',
    features: ['Большая карта', 'Парки', 'Река', 'Холмы'],
    w: 58, h: 38, seed: 8803, generator: 'megapolis', theme: 'urban',
    maxColors: 5, colorOrder: [0, 1, 2, 3, 4], start: { bridges: 3, tunnels: 1 }, unlockScore: 1500, pace: 1.12,
  },
];

/** Небольшая карта для анимированного фона главного меню. */
export const DEMO_MAP = {
  id: 'demo', name: 'Демо', w: 34, h: 20, seed: 1337, generator: 'demo', theme: 'meadow',
  maxColors: 3, colorOrder: [0, 1, 2], start: { bridges: 0, tunnels: 0 }, unlockScore: 0, pace: 1.6,
  features: [],
};

export function getMapDef(id) {
  if (id === DEMO_MAP.id) return DEMO_MAP;
  return MAPS.find((m) => m.id === id) || null;
}
