// Автотест поворота домов: жест «от домика в сторону» настоящим RoadBuilder.
// Запуск: node tests/rotate.test.js [seed]
import { Game } from '../src/game.js';
import { DIRS, TERRAIN } from '../src/config.js';
import { KIND } from '../src/roads/roadManager.js';

const seed = Number(process.argv[2] || 12345);
const ui = {
  notes: [],
  notify(text, kind, key) { this.notes.push({ text, kind, key }); },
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

/** Жест инструментом «Дорога» через центры клеток (x, y) мелкими шагами. */
function drag(g, cells, { release = true } = {}) {
  const b = g.builder;
  b.begin('road', cells[0][0] + 0.5, cells[0][1] + 0.5);
  b.move(cells[0][0] + 0.62, cells[0][1] + 0.41); // дрожание внутри стартовой клетки
  for (let i = 1; i < cells.length; i++) {
    const [ax, ay] = cells[i - 1];
    const [bx, by] = cells[i];
    for (let k = 1; k <= 6; k++) b.move(ax + 0.5 + ((bx - ax) * k) / 6, ay + 0.5 + ((by - ay) * k) / 6);
  }
  return release ? b.end() : null;
}

const xy = (g, t) => [t % g.map.w, Math.floor(t / g.map.w)];
const step = (g, t, d) => t + DIRS[d][1] * g.map.w + DIRS[d][0];
const freeLand = (g, t) => g.map.terrain[t] === TERRAIN.LAND && !g.roads.kind[t] && g.map.building[t] < 0
  && g.map.inActive(...xy(g, t));

function checkHouseLinks(g) {
  const r = g.roads;
  for (const b of g.buildings.list) {
    ok(r.link[b.driveway] === b.index, `${b.id}: подъезд не связан с домом`);
    ok(r.locked[b.driveway] === 1, `${b.id}: подъезд не закреплён`);
    ok(r.buildingNodes[b.index].driveway === b.driveway, `${b.id}: узел здания указывает не на тот подъезд`);
    ok(g.map.grid.dirBetween(b.driveway, b.doorTile) === r.buildingNodes[b.index].dir, `${b.id}: неверное направление узла`);
    ok(step(g, b.doorTile, b.doorDir) === b.driveway, `${b.id}: doorDir не совпадает с подъездом`);
  }
  let linked = 0;
  for (let i = 0; i < r.N; i++) if (r.link[i] >= 0) linked++;
  ok(linked === g.buildings.list.length, 'лишние связи link у клеток');
}

/** Находит дом без дороги с двумя свободными боковыми сторонами и свободным углом. */
function findHouse(g) {
  for (const h of g.buildings.houses) {
    if (!g.buildings.canRotate(h)) continue;
    for (const r of [(h.doorDir + 2) & 7, (h.doorDir + 6) & 7]) {
      const side = step(g, h.doorTile, r);
      const corner = step(g, side, h.doorDir);
      const other = step(g, h.doorTile, (r + 4) & 7);
      if (!g.buildings.rotationBlock(h, side) && freeLand(g, corner) && !g.buildings.rotationBlock(h, other)) {
        return { h, r, side, corner, other };
      }
    }
  }
  return null;
}

let found = null;
let g = null;
for (let s = seed; s < seed + 40 && !found; s++) {
  g = new Game({ mapId: 'plain', difficulty: 'normal', mode: 'play', ui, seed: s });
  found = findHouse(g);
}
ok(found, 'не найден подходящий дом для теста');
const { h, r, side, corner, other } = found;
const houseXY = xy(g, h.doorTile);
const origDir = h.doorDir;
const origDriveway = h.driveway;

// 1. Предпросмотр и отмена ничего не меняют.
let roads0 = g.resources.get('roads');
let tiles0 = g.roads.tileCount;
drag(g, [houseXY, xy(g, side)], { release: false });
ok(g.builder.rot && g.builder.rot.tile === side && g.builder.rot.dir === r, 'предпросмотр поворота не выбран');
ok(h.doorDir === origDir && h.driveway === origDriveway, 'дом повернулся до отпускания');
g.builder.cancel();
ok(h.doorDir === origDir && h.driveway === origDriveway && g.roads.tileCount === tiles0, 'отмена жеста изменила дом');

// 2. Поворот без строительства: подъезд переезжает, сегменты не тратятся.
ui.notes.length = 0;
const v0 = g.roads.version;
const res = drag(g, [houseXY, xy(g, side)]);
ok(res && res.rotated, 'жест не вернул результат поворота');
ok(h.doorDir === r && h.driveway === side, 'дом не повернулся');
ok(!g.roads.kind[origDriveway] && g.roads.link[origDriveway] === -1, 'старый пустой подъезд не убран');
ok(g.roads.kind[side] === KIND.ROAD && !g.roads.paid[side], 'новый подъезд должен быть бесплатной клеткой');
ok(g.resources.get('roads') === roads0 && g.roads.tileCount === tiles0, 'поворот потратил сегменты или изменил число клеток');
ok(g.roads.version > v0, 'сеть не зафиксирована после поворота');
ok(!ui.notes.some((n) => n.key === 'building'), 'жест от дома показал «Здесь стоит здание»');
checkHouseLinks(g);

// 3. Возврат подъезда на исходную сторону тем же жестом.
drag(g, [houseXY, xy(g, origDriveway)]);
ok(h.doorDir === origDir && h.driveway === origDriveway, 'дом не вернулся в исходное положение');
ok(!g.roads.kind[side], 'временный подъезд не убран');
checkHouseLinks(g);

// 4. Поворот + дорога через старый подъезд: старая клетка оплачивается как новая.
roads0 = g.resources.get('roads');
tiles0 = g.roads.tileCount;
drag(g, [houseXY, xy(g, side), xy(g, corner), xy(g, origDriveway)]);
ok(h.driveway === side, 'дом не повернулся при строительстве');
ok(g.roads.hasEdge(side, corner) && g.roads.hasEdge(corner, origDriveway), 'дорога от нового подъезда не построена');
ok(g.roads.paid[origDriveway] && !g.roads.locked[origDriveway] && g.roads.link[origDriveway] === -1, 'старый подъезд не стал обычной оплаченной дорогой');
ok(roads0 - g.resources.get('roads') === 2, `ожидалось 2 потраченных сегмента, потрачено ${roads0 - g.resources.get('roads')}`);
ok(g.roads.tileCount === tiles0 + 2, 'неверное число клеток после поворота и строительства');
checkHouseLinks(g);

// 5. Подключённый дом тоже поворачивается: старый подъезд остаётся дорогой (сеть цела),
//    новая клетка подъезда стоит сегмент. Сегменты сохраняются: запас + купленные клетки = const.
const paidTiles = (gg) => { let n = 0; for (let i = 0; i < gg.roads.N; i++) if (gg.roads.kind[i] === KIND.ROAD && gg.roads.paid[i]) n++; return n; };
const conserved = (gg) => gg.resources.get('roads') + paidTiles(gg);
ok(g.buildings.canRotate(h), 'подключённый дом не поворачивается');
const c5 = conserved(g);
roads0 = g.resources.get('roads');
drag(g, [houseXY, xy(g, other)]);
ok(h.driveway === other && h.doorDir === ((r + 4) & 7), 'подключённый дом не повернулся');
ok(g.roads.kind[side] === KIND.ROAD && g.roads.link[side] === -1 && !g.roads.locked[side], 'старый подключённый подъезд не стал обычной дорогой');
ok(g.roads.hasEdge(side, corner) && g.roads.hasEdge(corner, origDriveway), 'поворот разорвал построенную дорогу');
ok(roads0 - g.resources.get('roads') === 1 && g.roads.paid[other] === 1, 'новая клетка подъезда должна стоить 1 сегмент');
ok(conserved(g) === c5, 'поворот подключённого дома нарушил баланс сегментов');
checkHouseLinks(g);

// 5b. Обратно — к уже готовой дороге: купленный подъезд убирается и возвращает сегмент.
drag(g, [houseXY, xy(g, side)]);
ok(h.driveway === side && g.roads.locked[side] && g.roads.link[side] === h.index, 'дом не подключился к готовой дороге');
ok(!g.roads.kind[other], 'купленный пустой подъезд не убран');
ok(g.resources.get('roads') === roads0 && conserved(g) === c5, 'сегмент за купленный подъезд не вернулся');
checkHouseLinks(g);

// 5c. Предпросмотр у подключённого дома тоже отменяется без следа.
drag(g, [houseXY, xy(g, other)], { release: false });
ok(g.builder.rot && g.builder.rot.cost === 1 && !g.builder.rot.removeOld, 'неверный предпросмотр поворота подключённого дома');
g.builder.cancel();
ok(h.driveway === side && conserved(g) === c5, 'отмена изменила дом');

// 5d. Без сегментов подключённый дом к пустой клетке не повернуть.
const spare = g.resources.get('roads');
g.resources.spend({ roads: spare });
ui.notes.length = 0;
drag(g, [houseXY, xy(g, other)]);
ok(h.driveway === side && ui.notes.some((n) => n.key === 'noRoads'), 'поворот без сегментов прошёл или не объяснён');
g.resources.add({ roads: spare });

// 5e. Повороты подключённого дома посреди движения машин.
function checkTraffic(gg) {
  for (const car of gg.traffic.cars) {
    if (car.removed) continue;
    ok(Number.isFinite(car.x) && Number.isFinite(car.y), `машина ${car.id}: позиция NaN`);
  }
  for (const [, lane] of gg.traffic.lanes) {
    for (let i = 1; i < lane.cars.length; i++) {
      ok(lane.cars[i - 1].d >= lane.cars[i].d - 1e-6, 'нарушен порядок машин на полосе');
      ok(lane.cars[i - 1].d - lane.cars[i].d >= 0.3, 'машины наложились');
    }
  }
}
{
  const dest = g.buildings.destinations.find((d) => d.color === h.color);
  ok(dest, 'нет здания цвета дома');
  const path = g.planPath(h.driveway, dest.driveway);
  ok(path && path.length > 1, 'не удалось проложить путь от дома к зданию');
  drag(g, path.map((t) => xy(g, t)));
  g.paused = false;
  for (let i = 0; i < 60 * 40; i++) { if (g.waitingReward) g.chooseReward(ui.reward.options[0]); g.step(1 / 60); }
  const c = conserved(g);
  let carsSeen = 0;
  for (let k = 0; k < 16 && !g.over; k++) {
    const target = k % 2 ? side : other;
    drag(g, [houseXY, xy(g, target)]);
    for (let i = 0; i < 45; i++) { if (g.waitingReward) g.chooseReward(ui.reward.options[0]); g.step(1 / 60); }
    carsSeen = Math.max(carsSeen, g.traffic.cars.length);
    checkTraffic(g);
    checkHouseLinks(g);
  }
  ok(conserved(g) === c || g.over, 'серия поворотов нарушила баланс сегментов');
  ok(carsSeen > 0, 'во время поворотов не было машин — проверка движения ничего не проверила');
}

// 6. Машины ездят, связи согласованы, сохранение переносит поворот.
for (let i = 0; i < 60 * 120; i++) {
  if (g.waitingReward) g.chooseReward(ui.reward.options[0]);
  g.step(1 / 60);
  if (g.over) break;
}
checkHouseLinks(g);
const snap = JSON.parse(JSON.stringify(g.serialize()));
const g2 = new Game({ mapId: 'plain', difficulty: 'normal', mode: 'play', ui, save: snap });
const h2 = g2.buildings.list[h.index];
ok(h2.doorDir === h.doorDir && h2.driveway === h.driveway, 'поворот не сохранился');
checkHouseLinks(g2);
for (let i = 0; i < 600; i++) {
  if (g2.waitingReward) g2.chooseReward(g2.progression.pendingReward?.options[0]);
  g2.step(1 / 60);
}
checkHouseLinks(g2);

// 7. Поворот на уже существующую дорогу: клетка не меняется, дом подключается к ней.
const g3 = new Game({ mapId: 'plain', difficulty: 'normal', mode: 'play', ui, seed: g.seed ?? seed });
const f3 = findHouse(g3);
ok(f3, 'нет дома для проверки поворота на дорогу');
g3.roads.placeTile(f3.side, KIND.ROAD, { paid: true });
g3.roads.commit({ type: 'test' });
const tiles3 = g3.roads.tileCount;
drag(g3, [xy(g3, f3.h.doorTile), xy(g3, f3.side)]);
ok(f3.h.driveway === f3.side && g3.roads.paid[f3.side] === 1, 'дом не подключился к существующей дороге');
ok(g3.roads.tileCount === tiles3 - 1, 'старый подъезд не убран при повороте на дорогу');
checkHouseLinks(g3);

console.log(`rotate.test: OK (${checks} проверок, дом ${h.id}, seed ${g.seed ?? seed})`);
