// Автотест симуляции без браузера: бот строит дороги настоящим инструментом
// (RoadBuilder.begin/move/end) и играет партию. Проверяет инварианты.
// Запуск: node tests/sim.test.js [mapId] [difficulty] [seconds] [seed]
import { Game } from '../src/game.js';
import { MAPS } from '../src/map/mapDefs.js';

const args = process.argv.slice(2);
const maps = args[0] && args[0] !== 'all' ? [args[0]] : MAPS.map((m) => m.id);
const difficulty = args[1] || 'normal';
const seconds = Number(args[2] || 600);
const seed = Number(args[3] || 12345);

const ui = {
  notes: [],
  notify(text, kind) { this.notes.push(`${kind}: ${text}`); },
  onWeekEnd(reward) { this.reward = reward; },
  onGoalReached() {},
  onGameOver() {},
  onSelectionChanged() {},
};

function drawPath(g, path) {
  const w = g.map.w;
  const cells = path.map((t) => [t % w, Math.floor(t / w)]);
  g.builder.begin('road', cells[0][0] + 0.5, cells[0][1] + 0.5);
  for (let i = 1; i < cells.length; i++) {
    const [ax, ay] = cells[i - 1];
    const [bx, by] = cells[i];
    for (let k = 1; k <= 4; k++) g.builder.move(ax + 0.5 + ((bx - ax) * k) / 4, ay + 0.5 + ((by - ay) * k) / 4);
  }
  return g.builder.end();
}

/** Шоссе жестом от клетки a к клетке b. */
function drawHighway(g, a, b) {
  const w = g.map.w;
  g.builder.begin('highway', (a % w) + 0.5, Math.floor(a / w) + 0.5);
  g.builder.move((b % w) + 0.5, Math.floor(b / w) + 0.5);
  return g.builder.end();
}

function connected(g, house) {
  // Есть ли маршрут от дома до любого здания его цвета.
  const tf = g.traffic;
  for (const d of g.buildings.destinations) {
    if (d.color !== house.color) continue;
    const tree = tf.pathfinder.destinationTree(d);
    if (tree && tree.houses.some((x) => x.house === house)) return true;
  }
  return false;
}

/** Песочница: бот сам ставит здания инструментом «Здания» (касанием карты). */
function placeBot(g) {
  if (!g.progression.manual) return;
  if (g.time < (g.botPlaceAt || 0) || g.buildings.count >= 48) return;
  g.botPlaceAt = g.time + 12;
  const bm = g.buildings;
  const b = g.builder;
  for (const c of g.progression.manualColors().slice(0, 3)) {
    const dests = bm.destinations.filter((d) => d.color === c);
    const nHouses = bm.houses.filter((h) => h.color === c).length;
    let kind = null;
    let spot = null;
    if (!dests.length || (nHouses >= dests.length * 4 && dests.length < 3)) {
      kind = 'dest';
      spot = bm.findSpot('dest', g.rng, { minDestGap: 4 });
    } else if (nHouses < dests.length * 4) {
      kind = 'house';
      const d = dests[nHouses % dests.length];
      spot = bm.findSpot('house', g.rng, { anchor: { x: d.cx, y: d.cy }, minDist: 2.6, maxDist: 9 });
    }
    if (!spot) continue;
    b.placeKind = kind;
    b.placeColor = c;
    const size = kind === 'house' ? 1 : 2;
    b.begin('place', spot.x + size / 2, spot.y + size / 2);
    b.end();
  }
}

function bot(g) {
  placeBot(g);
  for (const h of g.buildings.houses) {
    if (h.botTried && g.time - h.botTried < 20) continue;
    if (connected(g, h)) continue;
    h.botTried = g.time;
    let best = null;
    for (const d of g.buildings.destinations) {
      if (d.color !== h.color) continue;
      const p = g.planPath(h.driveway, d.driveway);
      if (p && (!best || p.length < best.length)) best = p;
    }
    // Нет пути по земле или он сильно петляет — соединяем шоссе, если оно есть в запасе.
    if (!process.env.NO_HIGHWAYS && g.resources.get('highways') > 0 && g.progression.isToolUnlocked('highway')) {
      const w = g.map.w;
      const d = g.buildings.destinations.find((x) => {
        if (x.color !== h.color) return false;
        const L = Math.hypot((x.driveway % w) - (h.driveway % w), Math.floor(x.driveway / w) - Math.floor(h.driveway / w));
        return (!best || best.length > L * 1.6 + 2) && g.builder.planHighway(h.driveway, x.driveway).ok;
      });
      if (d) {
        drawHighway(g, h.driveway, d.driveway);
        g.botHighways = (g.botHighways || 0) + 1;
        continue;
      }
    }
    if (best && best.length > 1) drawPath(g, best);
  }
  // Новые здания назначения подключаем к ближайшему дому своего цвета.
  for (const d of g.buildings.destinations) {
    if (d.botTried && g.time - d.botTried < 20) continue;
    const tree = g.traffic.pathfinder.destinationTree(d);
    if (tree.houses.some((x) => x.house.color === d.color)) continue;
    d.botTried = g.time;
    let best = null;
    for (const h of g.buildings.houses) {
      if (h.color !== d.color) continue;
      const p = g.planPath(d.driveway, h.driveway);
      if (p && (!best || p.length < best.length)) best = p;
    }
    if (best && best.length > 1) drawPath(g, best);
  }
}

function checkInvariants(g) {
  const r = g.roads;
  for (let i = 0; i < r.N; i++) {
    const c = r.conn[i];
    for (let d = 0; d < 8; d++) {
      if (!((c >> d) & 1)) continue;
      const j = g.map.grid.neighbor(i, d);
      if (j < 0 || !r.kind[j] || !r.hasConn(j, (d + 4) & 7)) throw new Error(`asym conn at ${i} dir ${d}`);
    }
  }
  for (const car of g.traffic.cars) {
    if (!Number.isFinite(car.x) || !Number.isFinite(car.y)) throw new Error(`car ${car.id} NaN pose`);
  }
  for (const [, lane] of g.traffic.lanes) {
    for (let i = 1; i < lane.cars.length; i++) {
      const a = lane.cars[i - 1];
      const b = lane.cars[i];
      if (a.d < b.d - 1e-6) throw new Error(`lane order broken ${lane.key}`);
      if (a.d - b.d < 0.3) throw new Error(`overlap on lane ${lane.key}: ${(a.d - b.d).toFixed(3)}`);
    }
  }
  let bits = 0;
  for (let i = 0; i < r.N; i++) {
    const m = r.hwMask[i];
    if (!m) continue;
    if (r.kind[i] !== 1 || (r.conn[i] & m)) throw new Error(`bad highway ramp at ${i}`);
    for (let d = 0; d < 8; d++) if ((m >> d) & 1) { bits++; if (!r.hwAt.get(i * 8 + d)) throw new Error(`ramp bit without highway at ${i}`); }
  }
  if (bits !== r.highways.size * 2) throw new Error('highway ramp count mismatch');
  const res = g.resources.values;
  for (const k in res) if (res[k] < 0 || !Number.isFinite(res[k])) throw new Error(`bad resource ${k}`);
}

let failed = false;
for (const mapId of maps) {
  const t0 = Date.now();
  ui.notes = [];
  const g = new Game({ mapId, difficulty, mode: 'play', ui, seed });
  let t = 0;
  let maxCars = 0;
  let botT = 0;
  try {
    while (t < seconds && !g.over) {
      if (g.waitingReward) g.chooseReward(ui.reward.options[0]);
      botT -= 1 / 60;
      if (botT <= 0) {
        botT = 1;
        bot(g);
      }
      g.step(1 / 60);
      t += 1 / 60;
      maxCars = Math.max(maxCars, g.traffic.cars.length);
      if (Math.round(t * 60) % 300 === 0) checkInvariants(g);
    }
    // Сохранение и восстановление.
    const snap = JSON.parse(JSON.stringify(g.serialize()));
    const g2 = new Game({ mapId, difficulty, mode: 'play', ui, save: snap });
    if (g2.roads.tileCount !== g.roads.tileCount || g2.buildings.list.length !== g.buildings.list.length) throw new Error('restore mismatch');
    if (g2.roads.highways.size !== g.roads.highways.size) throw new Error('restore highway mismatch');
    for (let i = 0; i < 600; i++) {
      if (g2.waitingReward) g2.chooseReward(g2.progression.pendingReward?.options[0]);
      g2.step(1 / 60);
    }
    checkInvariants(g2);
  } catch (err) {
    failed = true;
    console.error(`[${mapId}] FAIL at t=${t.toFixed(1)}:`, err);
  }
  const s = g.summary();
  console.log(`[${mapId}/${difficulty}] ${g.over ? 'GAME OVER' : 'alive'} t=${t.toFixed(0)}s week=${s.week} score=${s.score} trips=${s.trips} fast=${s.fastTrips} buildings=${s.buildings} roads=${s.roads} highways=${g.roads.highways.size}/${g.botHighways || 0} cars(max)=${maxCars} jamPeak=${(s.peakJam * 100).toFixed(0)}% vanished=${s.vanished} res=${JSON.stringify(g.resources.values)} (${Date.now() - t0} ms)`);
}
if (failed) process.exit(1);
