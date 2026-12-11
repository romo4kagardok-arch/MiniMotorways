// Точка входа: приложение CITY ROUTES. Управляет экранами, игровым циклом,
// вводом, сохранениями, звуком и интерфейсом.
import { TILE, TOOLS, PALETTE, RESOURCE_NAMES, DIFFICULTY } from './config.js';
import { Game } from './game.js';
import { Renderer } from './render/renderer.js';
import { InputManager } from './input/inputManager.js';
import { AudioManager } from './systems/audio.js';
import {
  loadSettings, saveSettings, loadProgress, saveProgress, bestScore, recordResult,
  saveGame, loadGame, hasSavedGame, clearGame, resetAll, DEFAULT_SETTINGS,
} from './systems/save.js';
import { Dialogs, escapeHtml } from './ui/dialogs.js';
import { Hud } from './ui/hud.js';
import { Toolbar } from './ui/tools.js';
import { Menu } from './ui/menu.js';
import { settingsHtml, bindSettings } from './ui/settings.js';
import { showResults } from './ui/results.js';
import { icon } from './ui/icons.js';
import { getMapDef } from './map/mapDefs.js';
import { REWARD_OPTIONS } from './config.js';
import { plural, formatNumber, clamp } from './utils/math.js';

const AUTOSAVE_INTERVAL = 20;
const EDGE_PAN_ZONE = 38;

function describeGain(gain) {
  const parts = [];
  for (const k in gain) {
    const n = gain[k];
    if (n > 0 && RESOURCE_NAMES[k]) parts.push(`+${n} ${plural(n, RESOURCE_NAMES[k])}`);
  }
  return parts.join(', ');
}

class App {
  constructor() {
    this.settings = loadSettings();
    this.progress = loadProgress();
    this.audio = new AudioManager(this.settings);
    this.canvas = document.getElementById('world');
    this.renderer = new Renderer(this.canvas, this.settings);
    this.dialogs = new Dialogs(this);
    this.hud = new Hud(this);
    this.toolbar = new Toolbar(this);
    this.menu = new Menu(this);
    this.input = new InputManager(this.canvas, this);
    this.state = 'boot';
    this.game = null;
    this.tool = 'road';
    this.hoverPos = null;
    this.pointerScreen = null;
    this.lastPointerType = 'mouse';
    this.last = performance.now();
    this.uiTimer = 0;
    this.saveTimer = AUTOSAVE_INTERVAL;
    this.demoTime = 0;
    this.gameOverTimer = null;
    this.fps = { frames: 0, t: 0, value: 60 };

    this.updateLayout();
    window.addEventListener('resize', () => this.onResize());
    window.addEventListener('orientationchange', () => setTimeout(() => this.onResize(), 120));
    document.addEventListener('visibilitychange', () => this.onVisibility());
    window.addEventListener('pagehide', () => this.autosave());
    const unlock = () => {
      this.audio.unlock();
      this.audio.startMusic();
    };
    window.addEventListener('pointerdown', unlock, { capture: true });
    window.addEventListener('keydown', unlock, { capture: true });
    window.addEventListener('pointerdown', (e) => {
      this.lastPointerType = e.pointerType || 'mouse';
    }, { capture: true });
    // Запрет прокрутки страницы жестами вне холста (кроме прокручиваемых панелей).
    document.addEventListener('touchmove', (e) => {
      if (!e.target.closest('.scrollable, .menu-panel, .modal-body, .table-wrap')) e.preventDefault();
    }, { passive: false });

    this.toMenu();
    requestAnimationFrame((t) => this.frame(t));
  }

  // --- Экраны ----------------------------------------------------------------

  createDemo() {
    if (this.game) this.game.destroy();
    try {
      this.game = new Game({ mode: 'demo', difficulty: 'easy', seed: 4242 + Math.floor(Math.random() * 1000), audio: null });
    } catch (err) {
      console.error('Не удалось создать демо-карту', err);
      this.game = null;
      return;
    }
    const cam = this.renderer.camera;
    this.renderer.setMap(this.game.map);
    const W = this.game.map.w * TILE;
    const H = this.game.map.h * TILE;
    cam.jumpTo(W / 2, H / 2, this.demoZoom());
    this.demoTime = 0;
  }

  /** Масштаб демо-карты: заполняет экран целиком (как background-size: cover). */
  demoZoom(k = 1) {
    const g = this.game;
    const cam = this.renderer.camera;
    const W = g.map.w * TILE;
    const H = g.map.h * TILE;
    const cover = Math.max(this.renderer.cssW / W, this.renderer.cssH / H);
    return Math.max(cover * 1.08 * k, cam.minZoom);
  }

  toMenu(panel = 'main') {
    clearTimeout(this.gameOverTimer);
    if (this.state === 'play' && this.game && !this.game.over) this.autosave();
    this.dialogs.closeAll();
    this.dialogs.toastRoot.innerHTML = '';
    this.state = 'menu';
    this.hud.show(false);
    this.toolbar.showContext(false);
    this.toolbar.hideTip();
    document.body.classList.remove('in-game');
    document.body.classList.add('in-menu');
    this.createDemo();
    this.menu.show(panel);
  }

  savedGameInfo() {
    if (!hasSavedGame()) return null;
    const s = loadGame();
    if (!s) return null;
    const def = getMapDef(s.mapId);
    return {
      mapName: def ? def.name : s.mapId,
      week: s.progression?.week || 1,
      score: s.economy?.score || 0,
      difficulty: s.difficulty,
    };
  }

  startGame(mapId, difficulty, confirmed = false) {
    if (!confirmed && this.state === 'menu' && hasSavedGame()) {
      const info = this.savedGameInfo();
      if (info) {
        this.dialogs.confirm(
          'Начать новую партию?',
          `Сохранённая партия (${escapeHtml(info.mapName)}, неделя ${info.week}) будет потеряна.`,
          () => this.startGame(mapId, difficulty, true),
          'Начать',
        );
        return;
      }
    }
    const def = getMapDef(mapId);
    if (!def) return;
    this.settings.lastMap = mapId;
    this.settings.lastDifficulty = difficulty;
    this.saveSettings();
    clearGame();
    this.beginSession(() => new Game({ mapId, difficulty, mode: 'play', ui: this, audio: this.audio }));
    if (!this.settings.tutorialDone) this.showTutorial();
    else this.dialogs.toast(`${def.name} · ${DIFFICULTY[difficulty].name}. Удачи!`, 'info');
    if (this.game && this.game.progression.manual) {
      this.dialogs.toast('Песочница: выберите на панели дом или здание и цвет, затем коснитесь карты. Потяните — повернёте подъезд.', 'info', 'sandbox', 6000);
    }
  }

  continueGame() {
    const state = loadGame();
    if (!state) {
      this.dialogs.toast('Сохранение не найдено или повреждено', 'warn');
      this.menu.open('main');
      return;
    }
    const ok = this.beginSession(() => new Game({
      mapId: state.mapId, difficulty: state.difficulty, mode: 'play', ui: this, audio: this.audio, save: state,
    }));
    if (!ok) {
      clearGame();
      this.dialogs.toast('Сохранение повреждено и удалено', 'warn');
      this.toMenu();
      return;
    }
    const g = this.game;
    if (g.pendingRewardOnStart) {
      g.onWeekEnd(g.pendingRewardOnStart);
      g.pendingRewardOnStart = null;
    } else {
      g.paused = true;
      this.dialogs.toast('Партия загружена — пауза. Нажмите ▶, чтобы продолжить', 'info');
    }
  }

  beginSession(factory) {
    clearTimeout(this.gameOverTimer);
    this.dialogs.closeAll();
    if (this.game) this.game.destroy();
    let game;
    try {
      game = factory();
    } catch (err) {
      console.error('Ошибка запуска партии', err);
      this.game = null;
      return false;
    }
    this.game = game;
    this.state = 'play';
    this.dialogs.toastRoot.innerHTML = '';
    this.menu.hide();
    document.body.classList.remove('in-menu');
    document.body.classList.add('in-game');
    this.hud.reset();
    this.hud.show(true);
    // Песочница с пустой картой начинается с инструмента «Здания».
    this.tool = game.progression.manual && game.buildings.count === 0 ? 'place' : 'road';
    this.canvas.dataset.tool = this.tool;
    this.toolbar.build(game);
    this.toolbar.showContext(false);
    this.input.reset();
    this.saveTimer = AUTOSAVE_INTERVAL;
    this.renderer.setMap(game.map);
    this.focusActiveArea(false);
    game.events.on('rotated', () => this.haptic(6));
    game.events.on('built', (info) => {
      if (info.placed > 0) this.haptic(8);
    });
    game.events.on('expanded', () => this.focusActiveArea(true));
    this.audio.startMusic();
    return true;
  }

  focusActiveArea(animated) {
    const a = this.game.map.active;
    const cam = this.renderer.camera;
    const w = (a.x1 - a.x0) * TILE;
    const h = (a.y1 - a.y0) * TILE;
    const pad = this.renderer.cssW < 700 ? 24 : 70;
    const z = cam.fitZoom(w, h, pad);
    const cx = ((a.x0 + a.x1) / 2) * TILE;
    const cy = ((a.y0 + a.y1) / 2) * TILE;
    if (animated) {
      // Отдаляем камеру, только если новая зона не помещается.
      cam.focusOn(cx, cy, Math.min(cam.zoom, z), 1.4);
    } else {
      cam.jumpTo(cx, cy, z);
    }
  }

  // --- Колбэки игры ---------------------------------------------------------------

  notify(text, kind, key) {
    this.dialogs.toast(text, kind, key);
  }

  onSelectionChanged(sel) {
    this.toolbar.showContext(!!sel);
  }

  onWeekEnd(reward) {
    const g = this.game;
    const prog = g.progression;
    const unlocked = (reward.unlocked || []).map((id) => TOOLS.find((t) => t.id === id)).filter(Boolean);
    const unlockedHtml = unlocked.map((t) => `<div class="unlock-note">${icon(t.id)}<div><b>Новый инструмент: ${t.name}</b><p>${t.hint}</p></div></div>`).join('');
    const cards = reward.options.map((id) => {
      const o = REWARD_OPTIONS.find((r) => r.id === id);
      if (!o) return '';
      const ic = { roads: 'road', bridges: 'bridge', tunnels: 'tunnel', signals: 'signal', roundabout: 'roundabout', highway: 'highway', mixed: 'bridge' }[o.id] || 'star';
      return `<button class="reward-card" data-reward="${o.id}">${icon(ic)}<b>${o.title}</b><span>${o.desc}</span></button>`;
    }).join('');
    const pick = (id) => {
      this.game.chooseReward(id);
      this.toolbar.update(this.game, this.tool);
      this.autosave();
    };
    this.input.reset();
    if (g.builder.active) g.builder.cancel();
    this.dialogs.open({
      title: `${icon('star')} Неделя ${reward.week}`,
      className: 'week-modal',
      html: `<p class="week-gain">Город получил <b>+${g.difficulty.weeklyRoads} ${plural(g.difficulty.weeklyRoads, RESOURCE_NAMES.roads)}</b>. Выберите награду:</p>
        <div class="reward-cards">${cards}</div>${unlockedHtml}`,
      onOpen: (card, close) => {
        card.querySelectorAll('[data-reward]').forEach((b) => {
          b.addEventListener('click', () => {
            this.audio.play('click');
            close();
            pick(b.dataset.reward);
          });
        });
      },
    });
    if (unlocked.length) this.audio.play('unlock');
    void prog;
  }

  onGoalReached(goal, reward) {
    const gain = describeGain(reward);
    this.dialogs.toast(`Цель: ${formatNumber(goal.trips)} поездок! ${gain}`, 'good', 'goal', 3600);
  }

  onGameOver(game, dest) {
    this.input.reset();
    this.toolbar.showContext(false);
    const cam = this.renderer.camera;
    if (dest) cam.focusOn(dest.cx * TILE, dest.cy * TILE, Math.max(cam.zoom, 1.3), 1.2);
    this.haptic([30, 60, 30]);
    clearTimeout(this.gameOverTimer);
    this.gameOverTimer = setTimeout(() => this.finishGame(dest, false), 1900);
  }

  finishGame(dest, byPlayer) {
    const g = this.game;
    if (!g) return;
    g.over = true;
    const summary = g.summary();
    const record = recordResult(this.progress, summary);
    clearGame();
    this.dialogs.closeAll();
    showResults(this, summary, record, dest, byPlayer);
  }

  // --- Управление партией ---------------------------------------------------------

  togglePause(force) {
    const g = this.game;
    if (!g || this.state !== 'play' || g.over) return;
    g.paused = force !== undefined ? force : !g.paused;
    if (g.paused) this.autosave();
  }

  toggleSpeed() {
    const g = this.game;
    if (!g || this.state !== 'play') return;
    g.speed = g.speed === 1 ? 2 : g.speed === 2 ? 3 : 1;
    if (g.paused) g.paused = false;
  }

  selectTool(id) {
    const g = this.game;
    if (!g || this.state !== 'play') return;
    const t = TOOLS.find((x) => x.id === id);
    if (!t || !g.progression.availableTools().includes(t)) return;
    if (!g.progression.isToolUnlocked(id)) {
      this.dialogs.toast(`«${t.name}» откроется на неделе ${t.unlockWeek}`, 'info', `lock-${id}`);
      this.audio.play('error');
      return;
    }
    this.audio.play('click');
    if (g.builder.active) g.builder.cancel();
    if (id !== 'rebuild') g.builder.clearSelection();
    this.tool = id;
    this.toolbar.update(g, id);
    this.canvas.dataset.tool = id;
    if (t.resource && g.resources.get(t.resource) === 0 && id !== 'road') {
      this.dialogs.toast(`Нет в запасе: ${t.name.toLowerCase()}`, 'info', `empty-${id}`);
    }
  }

  openPauseMenu() {
    const g = this.game;
    if (!g || this.state !== 'play' || g.over || this.dialogs.isOpen) return;
    if (g.builder.active) g.builder.cancel();
    const wasPaused = g.paused;
    g.paused = true;
    this.autosave();
    const best = bestScore(this.progress, g.mapDef.id, g.difficultyId);
    this.dialogs.open({
      title: 'Пауза',
      className: 'pause-modal',
      dismissible: true,
      html: `<div class="pause-info">
          <div><span>Карта</span><b>${escapeHtml(g.mapDef.name)}</b></div>
          <div><span>Сложность</span><b>${g.difficulty.name}</b></div>
          <div><span>Очки</span><b>${formatNumber(g.economy.score)}</b></div>
          <div><span>Рекорд</span><b>${formatNumber(best)}</b></div>
        </div>
        <div class="pause-actions">
          <button class="btn primary" data-p="resume">${icon('play')}<span>Продолжить</span></button>
          <button class="btn" data-p="settings">${icon('settings')}<span>Настройки</span></button>
          <button class="btn" data-p="help">${icon('help')}<span>Как играть</span></button>
          <button class="btn" data-p="menu">${icon('home')}<span>Сохранить и выйти</span></button>
          <button class="btn" data-p="restart">${icon('restart')}<span>Начать заново</span></button>
          <button class="btn danger ghost" data-p="end">${icon('trophy')}<span>Завершить партию</span></button>
        </div>`,
      onClose: () => {
        if (this.game === g && !g.over && !this.pauseKeep) g.paused = wasPaused;
        this.pauseKeep = false;
      },
      onOpen: (card, close) => {
        card.querySelectorAll('[data-p]').forEach((b) => {
          b.addEventListener('click', () => {
            this.audio.play('click');
            const act = b.dataset.p;
            if (act === 'resume') {
              close();
              g.paused = false;
            } else if (act === 'settings') {
              this.openSettingsModal();
            } else if (act === 'help') {
              this.showTutorial(true);
            } else if (act === 'menu') {
              this.pauseKeep = true;
              close();
              this.toMenu();
            } else if (act === 'restart') {
              this.dialogs.confirm('Начать заново?', 'Текущая партия будет потеряна.', () => {
                this.pauseKeep = true;
                close();
                this.startGame(g.mapDef.id, g.difficultyId, true);
              }, 'Заново', true);
            } else if (act === 'end') {
              this.dialogs.confirm('Завершить партию?', 'Результат будет записан в рекорды.', () => {
                this.pauseKeep = true;
                close();
                this.finishGame(null, true);
              }, 'Завершить', true);
            }
          });
        });
      },
    });
  }

  openSettingsModal() {
    this.dialogs.open({
      title: `${icon('settings')} Настройки`,
      className: 'settings-modal',
      dismissible: true,
      html: settingsHtml(this.settings),
      buttons: [{ label: 'Готово', cls: 'primary' }],
      onOpen: (card) => bindSettings(card, this),
    });
  }

  showTutorial(fromPause = false) {
    const g = this.game;
    const wasPaused = g ? g.paused : false;
    if (g && !fromPause) g.paused = true;
    const dot = (c) => `<i class="dot" style="background:${PALETTE[c].main}"></i>`;
    const touch = matchMedia('(pointer: coarse)').matches;
    const steps = [
      ['road', 'Соединяйте цвета', `Дома ${dot(0)} отправляют машины к зданиям того же цвета. ${touch ? 'Ведите пальцем' : 'Зажмите кнопку мыши и ведите'} от дома к зданию — так строится дорога, а домик сам повернётся в её сторону.`],
      ['goal', 'Выполняйте заказы', 'Точки над зданием — заказы. Если их слишком много, запускается таймер перегрузки. Не дайте ему закончиться!'],
      ['jam', 'Следите за пробками', 'Красные участки — пробки. Стройте объезды, светофоры и кольца, удаляйте лишнее и перестраивайте трассы.'],
      ['star', 'Развивайте город', `Каждую неделю — новые дороги и награда на выбор. ${touch ? 'Двумя пальцами двигайте и масштабируйте карту.' : 'Колесо — масштаб, ПКМ — удаление, Пробел — пауза.'}`],
    ];
    this.dialogs.open({
      title: 'Как играть',
      className: 'tutorial',
      html: `<div class="tut-steps">${steps.map(([ic, t, d], i) => `<div class="tut-step"><div class="tut-num">${i + 1}</div><div class="tut-ic">${icon(ic)}</div><div><b>${t}</b><p>${d}</p></div></div>`).join('')}</div>`,
      buttons: [{ label: 'Понятно!', cls: 'primary', icon: 'check' }],
      onClose: () => {
        this.settings.tutorialDone = true;
        this.saveSettings();
        if (g && this.game === g && !fromPause) g.paused = wasPaused;
      },
    });
  }

  // --- Настройки и прогресс -------------------------------------------------------

  applySettings(name) {
    if (name === 'musicVolume' || name === 'sfxVolume') this.audio.applyVolumes();
    if (name === 'quality') {
      this.renderer.resize();
      this.renderer.rebuildTerrain();
    }
  }

  saveSettings() {
    saveSettings(this.settings);
  }

  resetProgress() {
    resetAll();
    const keep = { lastMap: 'plain', lastDifficulty: 'normal' };
    Object.assign(this.settings, DEFAULT_SETTINGS, keep);
    this.progress = loadProgress();
    this.saveSettings();
    saveProgress(this.progress);
    this.audio.applyVolumes();
    this.dialogs.toast('Прогресс сброшен', 'info');
    this.menu.selectedMap = 'plain';
    this.menu.selectedDiff = 'normal';
    if (this.state === 'menu') this.menu.open('main');
  }

  autosave() {
    const g = this.game;
    if (!g || g.demo || g.over || this.state !== 'play') return false;
    try {
      return saveGame(g.serialize());
    } catch (err) {
      console.warn('Автосохранение не удалось', err);
      return false;
    }
  }

  haptic(pattern) {
    if (!this.settings.haptics || this.lastPointerType !== 'touch') return;
    try {
      if (navigator.vibrate) navigator.vibrate(pattern);
    } catch {
      /* вибрация недоступна */
    }
  }

  onModalChange() {
    if (this.dialogs.isOpen) {
      this.input.reset();
      if (this.game && this.game.builder.active) this.game.builder.cancel();
      this.toolbar.hideTip();
    }
  }

  onVisibility() {
    if (document.hidden) {
      this.autosave();
      if (this.game && this.state === 'play' && !this.game.over && !this.dialogs.isOpen) this.game.paused = true;
      this.audio.suspend();
    } else {
      this.audio.resume();
      this.last = performance.now();
    }
  }

  onResize() {
    this.renderer.resize();
    this.updateLayout();
  }

  updateLayout() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const b = document.body.classList;
    const side = h < 520 && w > h;
    b.toggle('layout-side', side);
    b.toggle('layout-compact', !side && w < 720);
    b.toggle('layout-wide', !side && w >= 720);
  }

  // --- Цель ввода (InputManager) ------------------------------------------------------

  inputEnabled(forKeys = false) {
    if (this.state !== 'play' || !this.game || this.game.over) return false;
    if (this.dialogs.isOpen) return false;
    return forKeys || !this.game.waitingReward;
  }

  currentTool() {
    return this.tool;
  }

  toTiles(sx, sy) {
    const p = this.renderer.camera.screenToWorld(sx, sy);
    return { x: p.x / TILE, y: p.y / TILE };
  }

  toolBegin(sx, sy, override) {
    const g = this.game;
    if (!g) return;
    const tool = override || this.tool;
    if (tool === 'pan') return;
    if (!g.progression.isToolUnlocked(tool) && tool !== 'erase') return;
    const p = this.toTiles(sx, sy);
    this.pointerScreen = { x: sx, y: sy };
    g.builder.begin(tool, p.x, p.y);
  }

  toolMove(sx, sy) {
    const g = this.game;
    if (!g) return;
    this.pointerScreen = { x: sx, y: sy };
    const p = this.toTiles(sx, sy);
    g.builder.move(p.x, p.y);
    g.builder.setHover(p.x, p.y);
  }

  toolEnd() {
    const g = this.game;
    this.pointerScreen = null;
    if (!g) return;
    g.builder.end();
    if (this.lastPointerType !== 'mouse') g.builder.setHover(null, null);
    this.toolbar.update(g, this.tool);
  }

  toolCancel() {
    this.pointerScreen = null;
    if (this.game) this.game.builder.cancel();
  }

  pan(dx, dy) {
    this.renderer.camera.pan(dx, dy);
  }

  zoom(factor, sx, sy) {
    this.renderer.camera.zoomAt(factor, sx, sy);
  }

  hover(sx, sy) {
    const g = this.game;
    if (!g) return;
    if (sx === null || sx === undefined) {
      this.hoverPos = null;
      g.builder.setHover(null, null);
      return;
    }
    this.hoverPos = { x: sx, y: sy };
    const p = this.toTiles(sx, sy);
    g.builder.setHover(p.x, p.y);
  }

  tapAlert(sx, sy) {
    const dest = this.renderer.hitAlert(sx, sy);
    if (!dest) return false;
    const cam = this.renderer.camera;
    cam.focusOn(dest.cx * TILE, dest.cy * TILE, Math.max(cam.zoom, 0.9), 0.7);
    this.audio.play('click');
    return true;
  }

  onKey(name, arg) {
    if (name === 'escape') {
      const g = this.game;
      if (this.state === 'play' && g) {
        if (g.builder.active) {
          g.builder.cancel();
          return;
        }
        if (g.builder.selection) {
          g.builder.clearSelection();
          return;
        }
      }
      if (this.dialogs.isOpen) {
        this.dialogs.closeTop();
        return;
      }
      if (this.state === 'play') this.openPauseMenu();
      else if (this.state === 'menu') this.menu.back();
      return;
    }
    if (this.state !== 'play' || this.dialogs.isOpen) return;
    const cam = this.renderer.camera;
    switch (name) {
      case 'pause':
        this.togglePause();
        break;
      case 'tool': {
        const t = TOOLS.find((x) => x.key === String(arg));
        if (t) this.selectTool(t.id);
        break;
      }
      case 'zoomIn':
        cam.zoomAt(1.2, this.renderer.cssW / 2, this.renderer.cssH / 2);
        break;
      case 'zoomOut':
        cam.zoomAt(1 / 1.2, this.renderer.cssW / 2, this.renderer.cssH / 2);
        break;
      case 'speed':
        this.toggleSpeed();
        break;
      case 'congestion':
        this.settings.showCongestion = !this.settings.showCongestion;
        this.saveSettings();
        this.dialogs.toast(this.settings.showCongestion ? 'Загруженность дорог: показана' : 'Загруженность дорог: скрыта', 'info', 'cong');
        break;
      default:
        break;
    }
  }

  // --- Игровой цикл -----------------------------------------------------------------

  frame(now) {
    const dt = clamp((now - this.last) / 1000, 0, 0.1);
    this.last = now;
    try {
      this.tick(dt);
    } catch (err) {
      console.error('Ошибка кадра', err);
    }
    requestAnimationFrame((t) => this.frame(t));
  }

  tick(dt) {
    const g = this.game;
    const cam = this.renderer.camera;
    if (g) {
      if (this.state === 'play') {
        const v = this.input.keyboard.panVector();
        if ((v.x || v.y) && !this.dialogs.isOpen) cam.pan(v.x * dt * 700, v.y * dt * 700);
        this.edgePan(dt);
      } else {
        this.demoTime += dt;
        const W = g.map.w * TILE;
        const H = g.map.h * TILE;
        const t = this.demoTime;
        const z = this.demoZoom(1 + Math.sin(t * 0.05) * 0.06);
        cam.jumpTo(W / 2 + Math.sin(t * 0.07) * W * 0.12, H / 2 + Math.cos(t * 0.05) * H * 0.1, z);
      }
      g.update(dt);
      cam.update(dt);
      this.renderer.render(g, {
        tool: this.state === 'play' ? this.tool : null,
        hover: this.hoverPos,
        dt,
        demo: this.state !== 'play',
      });
    } else {
      const ctx = this.renderer.ctx;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = '#EEEAE0';
      ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    }

    this.uiTimer -= dt;
    if (this.uiTimer <= 0 && g && this.state === 'play') {
      this.uiTimer = 0.1;
      const best = bestScore(this.progress, g.mapDef.id, g.difficultyId);
      this.hud.update(g, best);
      this.toolbar.update(g, this.tool);
    }
    if (this.state === 'play' && g && !g.over && !g.paused) {
      this.saveTimer -= dt;
      if (this.saveTimer <= 0) {
        this.saveTimer = AUTOSAVE_INTERVAL;
        this.autosave();
      }
    }
    this.fps.frames++;
    this.fps.t += dt;
    if (this.fps.t >= 1) {
      this.fps.value = Math.round(this.fps.frames / this.fps.t);
      this.fps.frames = 0;
      this.fps.t = 0;
    }
  }

  /** Автопрокрутка камеры, когда палец/курсор с дорогой у края экрана. */
  edgePan(dt) {
    const g = this.game;
    const p = this.pointerScreen;
    if (!g || !p || !g.builder.active) return;
    const W = this.renderer.cssW;
    const H = this.renderer.cssH;
    const z = EDGE_PAN_ZONE;
    let vx = 0;
    let vy = 0;
    if (p.x < z) vx = (z - p.x) / z;
    else if (p.x > W - z) vx = -(p.x - (W - z)) / z;
    if (p.y < z) vy = (z - p.y) / z;
    else if (p.y > H - z) vy = -(p.y - (H - z)) / z;
    if (!vx && !vy) return;
    const speed = 520 * dt;
    this.renderer.camera.pan(vx * speed, vy * speed);
    const t = this.toTiles(p.x, p.y);
    g.builder.move(t.x, t.y);
  }
}

// --- Запуск ---------------------------------------------------------------------------

function boot() {
  try {
    const app = new App();
    // Отладочный интерфейс для автотестов и консоли.
    window.__CR = {
      app,
      get game() {
        return app.game;
      },
      /** Прогоняет симуляцию на seconds игровых секунд без отрисовки. */
      simulate(seconds, step = 1 / 60) {
        const g = app.game;
        if (!g) return null;
        let t = 0;
        while (t < seconds && !g.over) {
          if (g.waitingReward) {
            const pr = g.progression.pendingReward;
            app.dialogs.closeAll();
            g.chooseReward(pr ? pr.options[0] : null);
          }
          g.step(step);
          t += step;
        }
        return g.summary();
      },
      /** Строит дорогу настоящим инструментом по списку клеток [[x,y], ...]. */
      drawRoad(cells, tool = 'road') {
        const g = app.game;
        if (!g) return null;
        const [x0, y0] = cells[0];
        g.builder.begin(tool, x0 + 0.5, y0 + 0.5);
        for (let i = 1; i < cells.length; i++) {
          const [ax, ay] = cells[i - 1];
          const [bx, by] = cells[i];
          for (let k = 1; k <= 4; k++) {
            g.builder.move(ax + 0.5 + ((bx - ax) * k) / 4, ay + 0.5 + ((by - ay) * k) / 4);
          }
        }
        return g.builder.end();
      },
      fps: () => app.fps.value,
    };
  } catch (err) {
    console.error(err);
    const el = document.getElementById('fatal');
    if (el) {
      el.hidden = false;
      el.querySelector('pre').textContent = String(err && err.stack ? err.stack : err);
    }
  }
}

boot();
