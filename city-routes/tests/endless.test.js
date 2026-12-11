// Автотест бесконечного режима: все инструменты открыты сразу, все предметы
// бесконечны (стройка их не тратит, недели идут без окна наград); в других
// режимах — запас и открытие по неделям, как раньше; сохранение это переносит.
// Запуск: node tests/endless.test.js
import { Game } from '../src/game.js';
import { TOOLS, DIFFICULTY, TERRAIN } from '../src/config.js';
import { RESOURCE_KEYS } from '../src/systems/resources.js';
import { MAPS } from '../src/map/mapDefs.js';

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

ok(DIFFICULTY.endless.unlockAll === true, 'у бесконечного режима нет флага unlockAll');
ok(DIFFICULTY.endless.infinite === true, 'у бесконечного режима нет флага infinite');
for (const id of ['easy', 'normal', 'hard']) ok(!DIFFICULTY[id].infinite, `режим ${id} не должен давать бесконечные предметы`);
for (const id of ['easy', 'normal', 'hard']) ok(!DIFFICULTY[id].unlockAll, `режим ${id} не должен открывать всё`);

for (const m of MAPS) {
  const g = new Game({ mapId: m.id, difficulty: 'endless', mode: 'play', ui, seed: 7 });
  const tools = g.progression.availableTools();
  for (const t of tools) ok(g.progression.isToolUnlocked(t.id), `${m.id}: «${t.name}» закрыт в бесконечном режиме`);
  for (const k of RESOURCE_KEYS) ok(g.resources.get(k) === Infinity, `${m.id}: запас «${k}» не бесконечен`);

  // Стройка настоящим инструментом не тратит запас: длинная дорога, мост, шоссе.
  const w = g.map.w;
  const free = (t) => g.map.terrain[t] === TERRAIN.LAND && !g.roads.kind[t] && g.map.building[t] < 0 && g.map.inActive(t % w, Math.floor(t / w));
  let row = null;
  const a = g.map.active;
  for (let y = a.y0 + 1; y < a.y1 - 1 && !row; y++) {
    let run = [];
    for (let x = a.x0 + 1; x < a.x1 - 1; x++) {
      const t = y * w + x;
      if (free(t)) run.push(t); else run = [];
      if (run.length >= 8) { row = run.slice(); break; }
    }
  }
  ok(row, `${m.id}: нет ровного места для дороги`);
  const startRoads = DIFFICULTY.endless.startRoads;
  let built = 0;
  for (let rep = 0; rep < 12 && built <= startRoads + 10; rep++) {
    // Строим и сносим одну и ту же дорогу, пока суммарно не потратим больше стартового запаса.
    g.builder.begin('road', (row[0] % w) + 0.5, Math.floor(row[0] / w) + 0.5);
    for (const t of row.slice(1)) g.builder.move((t % w) + 0.5, Math.floor(t / w) + 0.5);
    g.builder.end();
    ok(row.every((t) => g.roads.kind[t]), `${m.id}: дорога не построена`);
    built += row.length;
    g.builder.begin('erase', (row[0] % w) + 0.5, Math.floor(row[0] / w) + 0.5);
    for (const t of row.slice(1)) g.builder.move((t % w) + 0.5, Math.floor(t / w) + 0.5);
    g.builder.end();
  }
  // Без возврата при сносе тоже ничего не кончается: ставим сразу много дорог.
  ui.notes.length = 0;
  g.builder.begin('road', (row[0] % w) + 0.5, Math.floor(row[0] / w) + 0.5);
  for (const t of row.slice(1)) g.builder.move((t % w) + 0.5, Math.floor(t / w) + 0.5);
  g.builder.end();
  ok(built > startRoads && g.resources.get('roads') === Infinity && !ui.notes.includes('noRoads'), `${m.id}: запас дорог кончился`);
  ok(g.resources.spent.roads >= built, `${m.id}: траты не учитываются в статистике`);
  for (const k of RESOURCE_KEYS) ok(Number.isFinite(g.resources.values[k]), `${m.id}: в сохранение попадёт бесконечность`);

  // Недели идут без окна наград, цели — без выдачи предметов.
  g.paused = false;
  ui.reward = null;
  const week0 = g.progression.week;
  for (let i = 0; i < 60 * 240; i++) {
    ok(!g.waitingReward, `${m.id}: в бесконечном режиме открылось окно наград`);
    g.step(1 / 60);
  }
  ok(g.progression.week > week0 && !ui.reward && !g.progression.pendingReward, `${m.id}: недели не идут или ждут награду`);
  ok(ui.notes.includes('week'), `${m.id}: нет уведомления о новой неделе`);
  for (const k of RESOURCE_KEYS) ok(g.resources.get(k) === Infinity, `${m.id}: запас «${k}» стал конечным`);

  // Сохранение: инструменты остаются открытыми; старое сохранение без них тоже открывается.
  const snap = JSON.parse(JSON.stringify(g.serialize()));
  snap.progression.unlockedTools = ['road', 'erase'];
  const g2 = new Game({ mapId: m.id, difficulty: 'endless', mode: 'play', ui, save: snap });
  for (const t of tools) ok(g2.progression.isToolUnlocked(t.id), `${m.id}: после загрузки «${t.name}» закрыт`);
  for (const k of RESOURCE_KEYS) ok(g2.resources.get(k) === Infinity, `${m.id}: после загрузки запас «${k}» конечен`);
}

// Обычный режим — как раньше: на старте открыты только инструменты первой недели.
{
  const g = new Game({ mapId: 'plain', difficulty: 'normal', mode: 'play', ui, seed: 7 });
  for (const t of g.progression.availableTools()) {
    ok(g.progression.isToolUnlocked(t.id) === (t.unlockWeek <= 1), `normal: «${t.name}» открыт не по расписанию`);
  }
  ok(!g.resources.get('signals') && !g.resources.get('roundabouts') && !g.resources.get('highways'), 'normal: лишний стартовый запас');
  ok(!g.resources.infinite && g.resources.get('roads') === DIFFICULTY.normal.startRoads, 'normal: запас дорог не обычный');
  g.resources.spend({ roads: 5 });
  ok(g.resources.get('roads') === DIFFICULTY.normal.startRoads - 5, 'normal: траты не уменьшают запас');
  ok(TOOLS.some((t) => t.unlockWeek > 1), 'нет инструментов с открытием по неделям');
}

console.log(`endless.test: OK (${checks} проверок, карт ${MAPS.length})`);
