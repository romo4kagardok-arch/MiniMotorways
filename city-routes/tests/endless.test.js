// Автотест бесконечного режима: все инструменты открыты сразу, со стартовым
// запасом; в других режимах — по неделям, как раньше; сохранение это переносит.
// Запуск: node tests/endless.test.js
import { Game } from '../src/game.js';
import { TOOLS, DIFFICULTY } from '../src/config.js';
import { MAPS } from '../src/map/mapDefs.js';

const ui = {
  notify() {},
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
for (const id of ['easy', 'normal', 'hard']) ok(!DIFFICULTY[id].unlockAll, `режим ${id} не должен открывать всё`);

for (const m of MAPS) {
  const g = new Game({ mapId: m.id, difficulty: 'endless', mode: 'play', ui, seed: 7 });
  const tools = g.progression.availableTools();
  for (const t of tools) ok(g.progression.isToolUnlocked(t.id), `${m.id}: «${t.name}» закрыт в бесконечном режиме`);
  ok(g.resources.get('signals') === 2, `${m.id}: нет стартовых светофоров`);
  ok(g.resources.get('roundabouts') === 1, `${m.id}: нет стартового кольца`);
  ok(g.resources.get('highways') === 1, `${m.id}: нет стартового шоссе`);
  ok(g.resources.get('roads') === DIFFICULTY.endless.startRoads, `${m.id}: изменился стартовый запас дорог`);

  // Недели идут — повторной выдачи «за открытие» нет, награды могут включать всё.
  g.paused = false;
  const before = { ...g.resources.values };
  let rewards = 0;
  for (let i = 0; i < 60 * 240; i++) {
    if (g.waitingReward) {
      ok(!(ui.reward.unlocked || []).length, `${m.id}: в бесконечном режиме что-то «открылось» на неделе`);
      g.chooseReward(ui.reward.options[0]);
      rewards++;
    }
    g.step(1 / 60);
  }
  ok(rewards > 0, `${m.id}: не было недельных наград`);
  ok(g.resources.get('signals') >= 0 && before.signals === 2, `${m.id}: запас светофоров испорчен`);

  // Сохранение: инструменты остаются открытыми; старое сохранение без них тоже открывается.
  const snap = JSON.parse(JSON.stringify(g.serialize()));
  snap.progression.unlockedTools = ['road', 'erase'];
  const g2 = new Game({ mapId: m.id, difficulty: 'endless', mode: 'play', ui, save: snap });
  for (const t of tools) ok(g2.progression.isToolUnlocked(t.id), `${m.id}: после загрузки «${t.name}» закрыт`);
  ok(g2.resources.get('signals') === g.resources.get('signals'), `${m.id}: загрузка повторно выдала запас`);
}

// Обычный режим — как раньше: на старте открыты только инструменты первой недели.
{
  const g = new Game({ mapId: 'plain', difficulty: 'normal', mode: 'play', ui, seed: 7 });
  for (const t of g.progression.availableTools()) {
    ok(g.progression.isToolUnlocked(t.id) === (t.unlockWeek <= 1), `normal: «${t.name}» открыт не по расписанию`);
  }
  ok(!g.resources.get('signals') && !g.resources.get('roundabouts') && !g.resources.get('highways'), 'normal: лишний стартовый запас');
  ok(TOOLS.some((t) => t.unlockWeek > 1), 'нет инструментов с открытием по неделям');
}

console.log(`endless.test: OK (${checks} проверок, карт ${MAPS.length})`);
