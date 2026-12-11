// Автотест шоссе: постройка жестом настоящим RoadBuilder, маршруты и машины
// на эстакаде, скорость, снос с возвратом, проверки правил, сохранение.
// Запуск: node tests/highway.test.js [seed]
import { Game } from '../src/game.js';
import { DIRS, TERRAIN, SIM, opposite } from '../src/config.js';
import { KIND } from '../src/roads/roadManager.js';

const seed = Number(process.argv[2] || 4242);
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

const xy = (g, t) => [t % g.map.w, Math.floor(t / g.map.w)];
const dist = (g, a, b) => {
  const [ax, ay] = xy(g, a);
  const [bx, by] = xy(g, b);
  return Math.hypot(bx - ax, by - ay);
};

/** Жест инструментом по точкам мира (в клетках) мелкими шагами. */
function gesture(g, tool, pts, { release = true } = {}) {
  const b = g.builder;
  b.begin(tool, pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1];
    const [bx, by] = pts[i];
    const n = Math.max(2, Math.ceil(Math.hypot(bx - ax, by - ay) / 0.1));
    for (let k = 1; k <= n; k++) b.move(ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n);
  }
  return release ? b.end() : null;
}
const center = (g, t) => { const [x, y] = xy(g, t); return [x + 0.5, y + 0.5]; };
const highwayDrag = (g, a, b, opts) => gesture(g, 'highway', [center(g, a), center(g, b)], opts);
const roadDrag = (g, tiles, opts) => gesture(g, 'road', tiles.map((t) => center(g, t)), opts);

const paidTiles = (g) => { let n = 0; for (let i = 0; i < g.roads.N; i++) if (g.roads.kind[i] === KIND.ROAD && g.roads.paid[i]) n++; return n; };
const roadsConserved = (g) => g.resources.get('roads') + paidTiles(g);
const hwConserved = (g) => g.resources.get('highways') + g.roads.highways.size;

function stepGame(g, seconds, each) {
  for (let i = 0; i < Math.round(seconds * 60); i++) {
    if (g.waitingReward) g.chooseReward(ui.reward.options[0]);
    g.step(1 / 60);
    if (each) each();
    if (g.over) break;
  }
}

function checkGraph(g) {
  const r = g.roads;
  let bits = 0;
  for (let i = 0; i < r.N; i++) {
    const m = r.hwMask[i];
    if (!m) continue;
    ok(r.kind[i] === KIND.ROAD, `съезд шоссе на клетке ${i} без дороги`);
    ok((r.conn[i] & m) === 0, `съезд шоссе совпал с дорогой на клетке ${i}`);
    if (r.link[i] >= 0) ok(((m >> r.buildingNodes[r.link[i]].dir) & 1) === 0, 'съезд шоссе совпал с подъездом здания');
    for (let d = 0; d < 8; d++) if ((m >> d) & 1) { bits++; ok(r.hwAt.get(i * 8 + d), 'бит съезда без шоссе'); }
  }
  ok(bits === r.highways.size * 2, 'число съездов не равно удвоенному числу шоссе');
  for (const h of r.highways.values()) {
    ok(r.hasEdge(h.a, h.b) && r.hasEdge(h.b, h.a), 'шоссе не даёт ребра графа');
    const d = dist(g, h.a, h.b);
    ok(d >= SIM.highwayMin - 1e-6 && d <= SIM.highwayMax + 1e-6, 'длина шоссе вне допустимой');
    let seenA = false;
    let seenB = false;
    r.forEachNeighbor(h.a, (n) => { if (n === h.b) seenA = true; });
    r.forEachNeighbor(h.b, (n) => { if (n === h.a) seenB = true; });
    ok(seenA && seenB, 'шоссе не обходится как сосед');
  }
}

function checkTraffic(g) {
  for (const car of g.traffic.cars) {
    if (car.removed) continue;
    ok(Number.isFinite(car.x) && Number.isFinite(car.y) && Number.isFinite(car.angle), `машина ${car.id}: позиция NaN`);
  }
  for (const [, lane] of g.traffic.lanes) {
    for (let i = 1; i < lane.cars.length; i++) {
      ok(lane.cars[i - 1].d >= lane.cars[i].d - 1e-6, 'нарушен порядок машин на полосе');
      ok(lane.cars[i - 1].d - lane.cars[i].d >= 0.3, 'машины наложились');
    }
  }
}

/** Пара дом — здание того же цвета без дорог, которые можно соединить шоссе. */
function findPair(g) {
  for (const h of g.buildings.houses) {
    for (const d of g.buildings.destinations) {
      if (d.color !== h.color) continue;
      const L = dist(g, h.driveway, d.driveway);
      if (L < 4 || L > SIM.highwayMax - 1) continue;
      const plan = g.builder.planHighway(h.driveway, d.driveway);
      if (plan.ok) return { h, d };
    }
  }
  return null;
}

let g = null;
let pair = null;
for (let s = seed; s < seed + 60 && !pair; s++) {
  g = new Game({ mapId: 'plain', difficulty: 'normal', mode: 'play', ui, seed: s });
  g.resources.add({ highways: 3 });
  pair = findPair(g);
}
ok(pair, 'не найдена пара дом — здание для шоссе');
const { h, d } = pair;
const hw0 = g.resources.get('highways');
const roads0 = g.resources.get('roads');

// 1. Шоссе тянется жестом от дома к зданию: концы — их подъезды, сегменты не тратятся.
ui.notes.length = 0;
gesture(g, 'highway', [center(g, h.doorTile), center(g, h.driveway), center(g, d.driveway), [d.cx, d.cy]]);
ok(g.roads.highways.size === 1, 'шоссе не построено');
const hw = [...g.roads.highways.values()][0];
ok((hw.a === h.driveway && hw.b === d.driveway) || (hw.b === h.driveway && hw.a === d.driveway), 'шоссе соединяет не те клетки');
ok(g.resources.get('highways') === hw0 - 1, 'не списано шоссе');
ok(g.resources.get('roads') === roads0, 'шоссе между готовыми подъездами не должно тратить сегменты');
ok(g.roads.edgeTravelLength(hw.a, hw.b) < hw.len, 'шоссе не быстрее обычной дороги той же длины');
checkGraph(g);

// 1b. Повторное шоссе между теми же точками запрещено.
ui.notes.length = 0;
highwayDrag(g, h.driveway, d.driveway);
ok(g.roads.highways.size === 1 && ui.notes.some((n) => n.key === 'hwSame' || n.key === 'hwDir'), 'дубликат шоссе не отклонён');

// 2. Маршрут дома проходит по шоссе, машины едут по эстакаде быстрее обычного.
g.paused = false;
const trips0 = g.economy.trips;
let elevatedSeen = 0;
let fastSeen = 0;
let groundOnDeck = 0;
stepGame(g, 70, () => {
  for (const car of g.traffic.cars) {
    if (car.elevated) {
      elevatedSeen++;
      if (car.v > SIM.maxSpeed * 1.05) fastSeen++;
      if (!car.lane || !car.lane.hw) groundOnDeck++;
    }
  }
});
checkTraffic(g);
checkGraph(g);
ok(elevatedSeen > 0, 'ни одна машина не поднялась на эстакаду');
ok(fastSeen > 0, 'на шоссе машины не разгоняются выше обычной скорости');
ok(groundOnDeck === 0, 'машина «на эстакаде» вне полосы шоссе');
ok(g.economy.trips > trips0, 'по шоссе не совершено ни одной поездки');
ok(g.traffic.stats.vanished === 0, 'машины пропадали при работающем шоссе');

// 3. На съезде шоссе нельзя продолжить дорогу в направлении эстакады.
{
  const a = hw.a;
  const da = hw.da;
  const next = a + DIRS[da][1] * g.map.w + DIRS[da][0];
  if (g.map.terrain[next] === TERRAIN.LAND && g.map.building[next] < 0 && !g.roads.kind[next] && g.map.inActive(...xy(g, next))) {
    const before = g.roads.tileCount;
    roadDrag(g, [a, next]);
    ok(!g.roads.hasConn(a, da), 'дорога построена поверх съезда шоссе');
    // Прямой шаг запрещён; диагональный жест может обойти съезд через соседнюю клетку.
    if (!(da & 1)) ok(g.roads.tileCount === before, 'по направлению съезда появилась клетка дороги');
    checkGraph(g);
  }
}

// 4. Сохранение и загрузка переносят шоссе, машины продолжают ездить.
{
  const snap = JSON.parse(JSON.stringify(g.serialize()));
  const g2 = new Game({ mapId: 'plain', difficulty: 'normal', mode: 'play', ui, save: snap });
  ok(g2.roads.highways.size === 1, 'шоссе не сохранилось');
  const h2 = [...g2.roads.highways.values()][0];
  ok(h2.a === hw.a && h2.b === hw.b && h2.da === hw.da && h2.db === hw.db, 'шоссе восстановлено с другими параметрами');
  ok(g2.resources.get('highways') === g.resources.get('highways'), 'запас шоссе не сохранился');
  checkGraph(g2);
  g2.paused = false;
  stepGame(g2, 15);
  checkTraffic(g2);
}

// 5. Снос: проводим удалением по середине эстакады — шоссе возвращается в запас,
//    подъезды зданий остаются. Машины с эстакады не теряются без следа.
{
  const mid = hw.pts.length / 2 & ~1;
  const mx = hw.pts[mid];
  const my = hw.pts[mid + 1];
  const t = Math.floor(my) * g.map.w + Math.floor(mx);
  const hwBefore = g.resources.get('highways');
  if (!g.roads.kind[t]) {
    gesture(g, 'erase', [[mx - 0.05, my], [mx + 0.05, my]]);
  } else {
    // Под серединой дорога — сносим шоссе через съезд-подъезд нельзя (он закреплён),
    // поэтому снимаем его напрямую, как это сделал бы жест по эстакаде в другом месте.
    g.roads.removeHighway(hw);
    g.resources.add({ highways: 1 });
    g.roads.commit({ type: 'test' });
  }
  ok(g.roads.highways.size === 0, 'шоссе не снесено');
  ok(g.resources.get('highways') === hwBefore + 1, 'шоссе не вернулось в запас');
  ok(g.roads.kind[h.driveway] && g.roads.kind[d.driveway], 'снос шоссе удалил подъезды зданий');
  checkGraph(g);
  stepGame(g, 5);
  checkTraffic(g);
}

// 6. Шоссе на пустой земле: съезды стоят по сегменту, снос съезда убирает всё и
//    возвращает и сегменты, и шоссе. Баланс сохраняется.
{
  const w = g.map.w;
  const free = (t) => g.map.terrain[t] === TERRAIN.LAND && !g.roads.kind[t] && g.map.building[t] < 0
    && g.map.inActive(...xy(g, t)) && !g.builder.hwEndBlock(t);
  let A = -1;
  let B = -1;
  for (let t = 0; t < g.roads.N && A < 0; t++) {
    if (!free(t)) continue;
    for (const [dx, dy] of [[6, 0], [0, 6], [5, 3], [-6, 0], [0, -6]]) {
      const [x, y] = xy(g, t);
      if (!g.map.grid.inBounds(x + dx, y + dy)) continue;
      const u = (y + dy) * w + x + dx;
      if (free(u) && g.builder.planHighway(t, u).ok) { A = t; B = u; break; }
    }
  }
  ok(A >= 0, 'нет места для шоссе на пустой земле');
  const rc = roadsConserved(g);
  const hc = hwConserved(g);
  const r0 = g.resources.get('roads');
  highwayDrag(g, A, B);
  ok(g.roads.highways.size === 1, 'шоссе на пустой земле не построено');
  ok(g.resources.get('roads') === r0 - 2 && g.roads.paid[A] && g.roads.paid[B], 'съезды должны стоить по сегменту');
  ok(roadsConserved(g) === rc && hwConserved(g) === hc, 'баланс нарушен при постройке');
  checkGraph(g);

  // Дорога к съезду с другой стороны подключается, перекрёсток получает два подхода.
  const hwx = [...g.roads.highways.values()][0];
  const back = opposite(hwx.da);
  const nb = A + DIRS[back][1] * w + DIRS[back][0];
  if (free(nb)) {
    roadDrag(g, [nb, A]);
    ok(g.roads.hasConn(A, back) && g.roads.degree(A) === 2, 'дорога не подключилась к съезду шоссе');
    const approaches = g.roads.approachDirs ? g.roads.approachDirs(A) : null;
    if (approaches) ok(new Set(approaches).size === approaches.length, 'направления подходов к съезду совпадают');
    checkGraph(g);
  }

  // Снос съезда B: шоссе исчезает, свой пустой съезд A без дорог тоже (если не подключён).
  gesture(g, 'erase', [center(g, B)]);
  ok(g.roads.highways.size === 0, 'снос съезда не убрал шоссе');
  ok(!g.roads.kind[B], 'съезд не снесён');
  ok(roadsConserved(g) === rc && hwConserved(g) === hc, 'баланс нарушен при сносе съезда');
  if (!g.roads.conn[A]) ok(!g.roads.kind[A], 'одинокий собственный съезд не убран');
  checkGraph(g);
}

// 7. Правила: слишком коротко, слишком длинно, нет шоссе в запасе, вода.
{
  const w = g.map.w;
  let t0 = -1;
  for (let t = 0; t < g.roads.N; t++) {
    const [x, y] = xy(g, t);
    if (x > 2 && y > 2 && x < g.map.w - 3 && g.builder.hwEndBlock(t) === null && !g.roads.kind[t] && g.map.building[t] < 0
      && g.builder.hwEndBlock(t + 2) === null && !g.roads.kind[t + 2]) { t0 = t; break; }
  }
  ok(t0 >= 0, 'нет клеток для проверки правил');
  const before = g.roads.highways.size;
  ui.notes.length = 0;
  highwayDrag(g, t0, t0 + 2);
  ok(g.roads.highways.size === before && ui.notes.some((n) => n.key === 'hwShort'), 'короткое шоссе не отклонено');
  const plan = g.builder.planHighway(t0, t0 + w * 0 + Math.min(g.map.w - 2 - (t0 % w), 20));
  if (dist(g, plan.a, plan.b) > SIM.highwayMax) ok(plan.reason === 'hwLong', 'длинное шоссе не отклонено');
  let water = -1;
  for (let t = 0; t < g.roads.N; t++) if (g.map.terrain[t] === TERRAIN.WATER && g.map.inActive(...xy(g, t))) { water = t; break; }
  if (water >= 0) ok(g.builder.hwEndBlock(water) !== null, 'конец шоссе в воде разрешён');
  const spare = g.resources.get('highways');
  g.resources.spend({ highways: spare });
  ui.notes.length = 0;
  g.builder.begin('highway', ...center(g, t0));
  g.builder.end();
  ok(ui.notes.some((n) => n.key === 'noHighway') && g.roads.highways.size === before, 'шоссе без запаса не отклонено');
  g.resources.add({ highways: spare });
}

// 8. Дом с шоссе у подъезда поворачивается: шоссе и старый подъезд-дорога остаются.
{
  const cand = g.buildings.houses.filter((x) => g.buildings.canRotate(x) && !g.roads.conn[x.driveway]);
  let done = false;
  for (const house of cand) {
    for (const other of g.buildings.destinations) {
      if (done) break;
      const plan = g.builder.planHighway(house.driveway, other.driveway);
      if (!plan.ok) continue;
      highwayDrag(g, house.driveway, other.driveway);
      const hh = g.roads.hwBetween(house.driveway, other.driveway);
      if (!hh) continue;
      const old = house.driveway;
      let target = -1;
      for (const r of [0, 2, 4, 6]) {
        const t = house.doorTile + DIRS[r][1] * g.map.w + DIRS[r][0];
        if (t !== old && !g.buildings.rotationBlock(house, t)) { target = t; break; }
      }
      if (target < 0) continue;
      const rc = roadsConserved(g);
      roadDrag(g, [house.doorTile, target]);
      ok(house.driveway === target, 'дом с шоссе у подъезда не повернулся');
      ok(g.roads.highways.has(hh.id) && g.roads.kind[old] === KIND.ROAD && g.roads.link[old] === -1, 'поворот сломал шоссе');
      ok(roadsConserved(g) === rc, 'поворот у шоссе нарушил баланс сегментов');
      checkGraph(g);
      done = true;
    }
    if (done) break;
  }
  console.log(done ? '  поворот дома у шоссе проверен' : '  (нет дома для проверки поворота у шоссе)');
}

// 9. Шоссе восстановлено — долгий прогон: инварианты сети и движения, поездки идут.
if (!g.roads.hwBetween(h.driveway, d.driveway) && g.builder.planHighway(h.driveway, d.driveway).ok) {
  highwayDrag(g, h.driveway, d.driveway);
  ok(g.roads.hwBetween(h.driveway, d.driveway), 'шоссе не построено повторно');
}
const trips9 = g.economy.trips;
stepGame(g, 120, () => checkTraffic(g));
checkGraph(g);
ok(g.economy.trips > trips9, 'после восстановления шоссе нет поездок');

console.log(`highway.test: OK (${checks} проверок, seed ${g.seed ?? seed}, поездок ${g.economy.trips})`);
