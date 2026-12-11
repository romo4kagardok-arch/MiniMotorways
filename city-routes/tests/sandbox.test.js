// Автотест песочницы (бесконечный режим): здания не появляются сами, игрок
// ставит и убирает их инструментом «Здания» (жестом настоящего RoadBuilder),
// машины ездят к поставленным зданиям, удаление не ломает движение, сохранение
// переносит расстановку. В обычном режиме всё по-старому.
// Запуск: node tests/sandbox.test.js [seed]
import { Game } from '../src/game.js';
import { DIRS, TERRAIN } from '../src/config.js';
import { KIND } from '../src/roads/roadManager.js';

const seed = Number(process.argv[2] || 2026);
const ui = {
  notes: [],
  notify(text, kind, key) { this.notes.push(key); },
  onWeekEnd(reward) { this.reward = reward; },
  onGoalReached() {},
  onGameOver() {},
  onSelectionChanged() {},
};

let checks = 0;
function ok(cond, message) {
  checks++;
  if (!cond) throw new Error(`FAIL: ${message}`);
}

const xy = (g, t) => [t % g.map.w, Math.floor(t / g.map.w)];
const step = (g, n) => { for (let i = 0; i < Math.round(n * 60); i++) g.step(1 / 60); };

function checkTraffic(g) {
  for (const car of g.traffic.cars) {
    if (car.removed) continue;
    ok(Number.isFinite(car.x) && Number.isFinite(car.y), `машина ${car.id}: позиция NaN`);
    ok(!car.house.removed && !car.dest.removed, `машина ${car.id} ездит к убранному зданию`);
  }
  for (const [, lane] of g.traffic.lanes) {
    for (let i = 1; i < lane.cars.length; i++) {
      ok(lane.cars[i - 1].d - lane.cars[i].d >= 0.3, 'машины наложились');
    }
  }
}

function checkLinks(g) {
  const r = g.roads;
  let linked = 0;
  for (let i = 0; i < r.N; i++) if (r.link[i] >= 0) linked++;
  ok(linked === g.buildings.count, 'число подъездов не равно числу зданий');
  for (const b of [...g.buildings.houses, ...g.buildings.destinations]) {
    ok(!b.removed && r.link[b.driveway] === b.index && r.locked[b.driveway], `${b.id}: подъезд не связан`);
    for (const t of b.footprint(g.map.w)) ok(g.map.building[t] === b.index, `${b.id}: клетки здания не отмечены`);
  }
  for (const b of g.buildings.list) {
    if (!b.removed) continue;
    for (const t of b.footprint(g.map.w)) ok(g.map.building[t] !== b.index, `${b.id}: убранное здание осталось на карте`);
  }
}

/** Касание инструментом «Здания» в точке (x, y) с протягиванием к (tx, ty). */
function placeGesture(g, kind, color, x, y, tx = null, ty = null) {
  const b = g.builder;
  b.placeKind = kind;
  b.placeColor = color;
  b.begin('place', x, y);
  if (tx !== null) for (let k = 1; k <= 8; k++) b.move(x + ((tx - x) * k) / 8, y + ((ty - y) * k) / 8);
  return b.end();
}
const tap = (g, tool, x, y) => { g.builder.begin(tool, x, y); return g.builder.end(); };

function drag(g, path) {
  const cells = path.map((t) => xy(g, t));
  g.builder.begin('road', cells[0][0] + 0.5, cells[0][1] + 0.5);
  for (let i = 1; i < cells.length; i++) {
    const [ax, ay] = cells[i - 1];
    const [bx, by] = cells[i];
    for (let k = 1; k <= 4; k++) g.builder.move(ax + 0.5 + ((bx - ax) * k) / 4, ay + 0.5 + ((by - ay) * k) / 4);
  }
  return g.builder.end();
}

// 1. Пустая карта, инструмент «Здания» есть только в песочнице.
const g = new Game({ mapId: 'plain', difficulty: 'endless', mode: 'play', ui, seed });
ok(g.progression.manual, 'бесконечный режим — не песочница');
ok(g.buildings.count === 0, 'в песочнице на старте уже есть здания');
ok(g.progression.availableTools().some((t) => t.id === 'place'), 'нет инструмента «Здания»');
g.paused = false;
step(g, 150);
ok(g.buildings.count === 0, 'здания появились сами');
{
  const n = new Game({ mapId: 'plain', difficulty: 'normal', mode: 'play', ui, seed });
  ok(!n.progression.manual && n.buildings.count >= 3, 'в обычном режиме нет стартовых зданий');
  ok(!n.progression.availableTools().some((t) => t.id === 'place'), 'в обычном режиме есть инструмент «Здания»');
  n.paused = false;
  const c0 = n.buildings.count;
  step(n, 60);
  ok(n.buildings.count > c0, 'в обычном режиме здания перестали появляться');
}

// 2. Ставим большое здание жестом: подъезд смотрит туда, куда потянули.
const color = g.progression.manualColors()[1];
const spot = g.buildings.findSpot('dest', g.rng, {});
ok(spot, 'нет места для здания');
const [dwx, dwy] = xy(g, spot.driveway);
placeGesture(g, 'dest', color, spot.x + 1, spot.y + 1, dwx + 0.5 + DIRS[spot.doorDir][0], dwy + 0.5 + DIRS[spot.doorDir][1]);
ok(g.buildings.destinations.length === 1, 'здание не поставлено');
const dest = g.buildings.destinations[0];
ok(dest.x === spot.x && dest.y === spot.y && dest.color === color, 'здание поставлено не туда или не того цвета');
ok(dest.doorDir === spot.doorDir, 'подъезд не повернулся туда, куда тянули');
ok(g.roads.kind[dest.driveway] === KIND.ROAD, 'у здания нет подъезда');
checkLinks(g);

// 3. Дома касанием (подъезд выбирается сам), рядом со зданием.
const houses = [];
for (let k = 0; k < 3; k++) {
  const hs = g.buildings.findSpot('house', g.rng, { anchor: { x: dest.cx, y: dest.cy }, minDist: 3, maxDist: 8 });
  ok(hs, 'нет места для дома');
  const before = g.buildings.houses.length;
  placeGesture(g, 'house', color, hs.x + 0.5, hs.y + 0.5);
  ok(g.buildings.houses.length === before + 1, 'дом не поставлен касанием');
  houses.push(g.buildings.houses[g.buildings.houses.length - 1]);
}
checkLinks(g);

// 4. Нельзя: вода, закрытая территория, поверх здания (касание убирает).
{
  const a = g.map.active;
  let water = -1;
  for (let t = 0; t < g.roads.N && water < 0; t++) {
    const [x, y] = xy(g, t);
    if (g.map.terrain[t] === TERRAIN.WATER && g.map.inActive(x, y)) water = t;
  }
  if (water >= 0) {
    ui.notes.length = 0;
    const c = g.buildings.count;
    placeGesture(g, 'house', color, ...xy(g, water).map((v) => v + 0.5));
    ok(g.buildings.count === c && ui.notes.includes('bBlocked'), 'дом поставлен в воду');
  }
  if (a.x0 > 2) {
    ui.notes.length = 0;
    const c = g.buildings.count;
    placeGesture(g, 'house', color, a.x0 - 1.5, (a.y0 + a.y1) / 2);
    ok(g.buildings.count === c && ui.notes.includes('bArea'), 'дом поставлен на закрытой территории');
  }
}

// 5. Дороги от домов к зданию — машины едут, поездки идут.
for (const h of houses) {
  const p = g.planPath(h.driveway, dest.driveway);
  ok(p && p.length > 1, 'нет пути от дома к зданию');
  drag(g, p);
}
const trips0 = g.economy.trips;
step(g, 60);
checkTraffic(g);
ok(g.economy.trips > trips0, 'к поставленному зданию нет поездок');
ok(g.traffic.stats.vanished === 0, 'машины пропадали');

// 6. Убираем дом посреди движения (касание «Зданиями»): его машины исчезают без штрафа,
//    подъезд с дорогой остаётся дорогой, движение продолжается.
{
  const h = houses[0];
  const dw = h.driveway;
  const score = g.economy.score;
  tap(g, 'place', h.x + 0.5, h.y + 0.5);
  ok(h.removed && g.buildings.houses.length === 2, 'дом не убран касанием');
  ok(g.roads.kind[dw] && g.roads.link[dw] === -1 && !g.roads.locked[dw], 'подключённый подъезд убранного дома не стал дорогой');
  ok(g.economy.score >= score, 'за уборку здания сняли очки');
  checkLinks(g);
  step(g, 20);
  checkTraffic(g);
  ok(g.traffic.stats.vanished === 0, 'уборка дома посчиталась как пропажа машин');
}

// 7. Дом без дорог убираем удалением: пустой подъезд исчезает.
{
  const hs = g.buildings.findSpot('house', g.rng, {});
  const kindBefore = g.roads.kind.slice();
  placeGesture(g, 'house', color, hs.x + 0.5, hs.y + 0.5);
  const h = g.buildings.houses[g.buildings.houses.length - 1];
  const dw = h.driveway;
  const tiles = g.roads.tileCount;
  const hadRoad = !!kindBefore[dw];
  tap(g, 'erase', h.x + 0.5, h.y + 0.5);
  ok(h.removed, 'удаление не убрало дом');
  if (hadRoad) ok(g.roads.kind[dw] && g.roads.tileCount === tiles, 'дорога под подъездом пропала вместе с домом');
  else ok(!g.roads.kind[dw] && g.roads.tileCount === tiles - 1, 'пустой подъезд убранного дома остался');
  checkLinks(g);
}

// 8. Убираем здание, к которому едут машины: всё движение к нему снимается.
{
  step(g, 10);
  const going = g.traffic.cars.filter((c) => !c.removed && c.dest === dest).length;
  tap(g, 'place', dest.x + 1, dest.y + 1);
  ok(dest.removed && g.buildings.destinations.length === 0, 'здание не убрано');
  checkTraffic(g);
  ok(g.traffic.cars.every((c) => c.removed || c.dest !== dest), 'машины к убранному зданию остались');
  step(g, 20);
  checkTraffic(g);
  console.log(`  убрано здание, к которому ехало машин: ${going}`);
}

// 9. Сохранение: убранные здания не сохраняются, индексы сжимаются, ставить можно дальше.
{
  const spot2 = g.buildings.findSpot('dest', g.rng, {});
  placeGesture(g, 'dest', color, spot2.x + 1, spot2.y + 1);
  checkLinks(g);
  const snap = JSON.parse(JSON.stringify(g.serialize()));
  ok(snap.buildings.length === g.buildings.count, 'в сохранение попали убранные здания');
  const g2 = new Game({ mapId: 'plain', difficulty: 'endless', mode: 'play', ui, save: snap });
  ok(g2.buildings.count === g.buildings.count && g2.buildings.list.length === g.buildings.count, 'загрузка изменила число зданий');
  checkLinks(g2);
  const hs = g2.buildings.findSpot('house', g2.rng, { anchor: { x: g2.buildings.destinations[0].cx, y: g2.buildings.destinations[0].cy }, minDist: 3, maxDist: 8 });
  placeGesture(g2, 'house', color, hs.x + 0.5, hs.y + 0.5);
  ok(g2.buildings.count === g.buildings.count + 1, 'после загрузки дом не ставится');
  checkLinks(g2);
  g2.paused = false;
  step(g2, 30);
  checkTraffic(g2);
  ok(g2.buildings.count === g.buildings.count + 1, 'после загрузки здания стали появляться сами');
}

console.log(`sandbox.test: OK (${checks} проверок, seed ${seed})`);
