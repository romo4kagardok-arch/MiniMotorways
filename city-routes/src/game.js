// Игровая партия: связывает карту, дороги, здания, транспорт, экономику
// и прогрессию. Не знает о DOM — общается с приложением через события
// и объект ui (уведомления, окна наград и т. п.).
import { DIFFICULTY, PALETTE, SIM, TERRAIN, DIRS, ORTHO_DIRS, opposite } from './config.js';
import { GameMap } from './map/map.js';
import { getMapDef, DEMO_MAP } from './map/mapDefs.js';
import { RoadManager, KIND } from './roads/roadManager.js';
import { RoadBuilder } from './roads/roadBuilder.js';
import { BuildingManager } from './map/buildings.js';
import { TrafficManager } from './traffic/trafficManager.js';
import { Resources } from './systems/resources.js';
import { Economy } from './systems/economy.js';
import { Progression } from './systems/progression.js';
import { Effects } from './render/effects.js';
import { Emitter } from './utils/events.js';
import { RNG, randomSeed } from './utils/rng.js';
import { MinHeap } from './utils/heap.js';
import { clamp } from './utils/math.js';

const MAX_STEP = 1 / 60;

export class Game {
  /**
   * opts: { mapId, difficulty, mode: 'play'|'demo', seed, ui, audio, save }
   * ui — объект приложения с методами notify, onWeekEnd, onGoalReached,
   * onGameOver, onSelectionChanged (все необязательные).
   */
  constructor(opts) {
    this.mode = opts.mode || 'play';
    this.demo = this.mode === 'demo';
    this.mapDef = this.demo ? DEMO_MAP : getMapDef(opts.mapId);
    if (!this.mapDef) throw new Error(`Неизвестная карта: ${opts.mapId}`);
    this.difficultyId = DIFFICULTY[opts.difficulty] ? opts.difficulty : 'normal';
    this.difficulty = this.demo
      ? { ...DIFFICULTY.easy, overloadPins: 99, gameOver: false, houseEvery: 7, destEvery: 40, colorEvery: 60, weekLength: 9999 }
      : DIFFICULTY[this.difficultyId];
    this.ui = opts.ui || null;
    this.audio = opts.audio || null;
    this.seed = opts.save?.seed ?? opts.seed ?? randomSeed();
    this.rng = new RNG(this.seed);
    this.events = new Emitter();

    this.map = new GameMap(this.mapDef);
    this.roads = new RoadManager(this.map);
    this.buildings = new BuildingManager(this.map, this.roads);
    this.resources = new Resources(this.demo ? {} : {
      roads: this.difficulty.startRoads,
      bridges: this.mapDef.start.bridges || 0,
      tunnels: this.mapDef.start.tunnels || 0,
    }, { infinite: !this.demo && !!this.difficulty.infinite });
    this.economy = new Economy(this, this.difficulty);
    this.progression = new Progression(this);
    this.traffic = new TrafficManager(this);
    this.builder = new RoadBuilder(this);
    this.effects = new Effects();

    /** Реальное время (сек) — для анимаций. Игровое время — progression.time. */
    this.clock = 0;
    this.speed = 1;
    this.paused = false;
    this.over = false;
    this.overReason = null;
    this.waitingReward = false;
    this.buildCount = 0;
    this.demoT = 1.5;
    this.lastAutosave = 0;
    this.stats = { built: 0, erased: 0, peakCars: 0 };

    this._bindEvents();

    if (opts.save) {
      this.restore(opts.save);
    } else {
      this.progression.setupStart();
      if (this.demo) this.demoBootstrap();
    }
  }

  // --- Доступ -------------------------------------------------------------------

  get time() {
    return this.progression.time;
  }

  get week() {
    return this.progression.week;
  }

  get score() {
    return this.economy.score;
  }

  // --- События симуляции --------------------------------------------------------

  _bindEvents() {
    const ev = this.events;
    ev.on('trip', (info) => {
      if (this.demo) {
        this.effects.ripple(info.dest.cx, info.dest.cy, PALETTE[info.dest.color].main, 1);
        return;
      }
      const { gained, fast } = this.economy.onTrip(info);
      const p = PALETTE[info.dest.color];
      this.effects.floatText(info.dest.cx, info.dest.y - 0.25, `+${gained}`, fast ? p.dark : '#2B2F36', fast ? 0.4 : 0.34);
      this.sfx('arrive', { color: info.dest.color, fast });
    });
    ev.on('carVanish', (car) => {
      this.effects.poof(car.x, car.y, PALETTE[car.color].main);
      if (!this.demo) this.sfx('vanish');
    });
    ev.on('honk', () => {
      if (!this.demo) this.sfx('honk');
    });
    ev.on('pin', (dest) => {
      const pin = dest.pins[dest.pins.length - 1];
      if (pin) pin.realT = this.clock;
      if (!this.demo) this.sfx('pin', { color: dest.color });
    });
    ev.on('overloadStart', (dest) => {
      if (this.demo) return;
      this.sfx('warn');
      this.notify(`${PALETTE[dest.color].category}: здание перегружено — проложите путь!`, 'warn', `ovl${dest.index}`);
    });
    ev.on('overloadCritical', () => {
      if (!this.demo) this.sfx('critical');
    });
    ev.on('score', (s) => {
      if (this.demo || !s.points) return;
      if (s.reason === 'flow') {
        this.notify(`Плавное движение: +${s.points}`, 'good', 'flow');
      } else if (s.reason === 'penalty' && s.x !== undefined) {
        this.effects.floatText(s.x, s.y - 0.4, `${s.points}`, '#E8523C', 0.42);
      }
    });
  }

  sfx(name, opts) {
    if (this.audio) this.audio.play(name, opts);
  }

  // --- Хуки, которые вызывают подсистемы ------------------------------------------

  notify(text, kind = 'info', key = null) {
    if (this.demo) return;
    if (kind === 'warn' && (key === 'noRoads' || key === 'noBridge' || key === 'noTunnel')) this.sfx('error');
    if (this.ui && this.ui.notify) this.ui.notify(text, kind, key);
  }

  emitBuildTick(n) {
    if (!this.demo) this.sfx('tick', { step: n });
  }

  onBuilt(info) {
    this.stats.built += info.placed;
    if (info.placed > 0 || info.rebuilt) this.sfx('build');
    this.events.emit('built', info);
  }

  onHighwayBuilt(hw, placed) {
    this.stats.built += placed;
    const w = this.map.w;
    for (const t of [hw.a, hw.b]) this.effects.ripple((t % w) + 0.5, Math.floor(t / w) + 0.5, '#2B2F36', 1);
    this.sfx('build');
    this.events.emit('built', { placed: placed || 1, highway: true });
  }

  onHouseRotated(house) {
    this.effects.ripple(house.cx, house.cy, PALETTE[house.color].main, 0.8);
    this.sfx('tick', { step: 3 });
    this.events.emit('rotated', { house });
  }

  onErased(info) {
    this.stats.erased += info.count;
    this.sfx('erase');
    this.events.emit('erased', info);
  }

  onSpecial(type, tile, added) {
    const x = (tile % this.map.w) + 0.5;
    const y = Math.floor(tile / this.map.w) + 0.5;
    this.effects.ripple(x, y, added ? '#2B2F36' : '#9AA0A8', 1);
    this.sfx(added ? 'build' : 'erase');
    this.events.emit('special', { type, tile, added });
  }

  onSelectionChanged(sel) {
    if (this.ui && this.ui.onSelectionChanged) this.ui.onSelectionChanged(sel);
  }

  onBuildingSpawned(b, silent) {
    b.spawnRealTime = silent ? this.clock - 5 : this.clock;
    if (!silent && !this.demo) {
      this.effects.ripple(b.cx, b.cy, PALETTE[b.color].main, b.kind === 'dest' ? 2.2 : 1.3);
      this.sfx('spawn', { color: b.color });
    }
    this.events.emit('spawn', b);
  }

  /** Игрок ставит здание (песочница). */
  placeBuilding(kind, color, place) {
    const b = this.progression.placeBuilding(kind, color, place);
    if (!b) return null;
    this.roads.commit({ type: 'building', tiles: [b.driveway] });
    this.onBuildingSpawned(b, false);
    return b;
  }

  /** Игрок убирает здание (песочница): его машины исчезают без штрафа. */
  removeBuilding(b) {
    if (!b || b.removed) return false;
    for (const car of this.traffic.cars) {
      if (!car.removed && (car.house === b || car.dest === b)) this.traffic.vanish(car, false, false);
    }
    if (!this.buildings.remove(b)) return false;
    this.roads.commit({ type: 'building', tiles: [b.driveway] });
    this.traffic.pathfinder.invalidate();
    this.effects.ripple(b.cx, b.cy, '#9AA0A8', b.kind === 'dest' ? 2 : 1.2);
    this.sfx('erase');
    this.events.emit('buildingRemoved', b);
    return true;
  }

  onWeekEnd(reward) {
    if (this.demo) {
      this.progression.chooseReward(reward.options[0]);
      return;
    }
    this.waitingReward = true;
    this.sfx('reward');
    if (this.ui && this.ui.onWeekEnd) this.ui.onWeekEnd(reward);
    else this.chooseReward(reward.options[0]);
  }

  /** Новая неделя без выбора награды (бесконечный запас — награды не нужны). */
  onNewWeek(week) {
    if (this.demo) return;
    this.sfx('reward');
    this.notify(`Неделя ${week}: город растёт`, 'info', 'week');
    this.events.emit('week', week);
  }

  chooseReward(id) {
    const opt = this.progression.chooseReward(id);
    this.waitingReward = false;
    if (opt) this.sfx('goal');
    this.events.emit('rewardChosen', opt);
    return opt;
  }

  onGoalReached(goal, reward) {
    if (this.demo) return;
    this.sfx('goal');
    if (this.ui && this.ui.onGoalReached) this.ui.onGoalReached(goal, reward);
  }

  onAreaExpanded() {
    if (this.demo) return;
    this.notify('Город растёт: открыт новый район', 'good', 'expand');
    this.sfx('unlock');
    this.events.emit('expanded');
  }

  triggerGameOver(dest) {
    if (this.over) return;
    this.over = true;
    this.overReason = dest;
    this.builder.cancel();
    this.sfx('gameover');
    if (this.ui && this.ui.onGameOver) this.ui.onGameOver(this, dest);
  }

  // --- Главный цикл -----------------------------------------------------------------

  /** Шаг по реальному времени dtReal (сек). */
  update(dtReal) {
    dtReal = clamp(dtReal, 0, 0.1);
    this.clock += dtReal;
    this.roads.time = this.clock;
    this.effects.update(dtReal);
    if (this.over || this.paused || this.waitingReward) return;
    let remaining = dtReal * this.speed;
    let guard = 0;
    while (remaining > 1e-6 && guard++ < 8) {
      const dt = Math.min(MAX_STEP, remaining);
      remaining -= dt;
      this.step(dt);
      if (this.over || this.waitingReward) break;
    }
  }

  step(dt) {
    this.progression.update(dt);
    if (this.over) return;
    this.traffic.update(dt);
    if (!this.demo) {
      this.economy.update(dt, this.traffic.congestion.jam, this.progression.day);
      this.stats.peakCars = Math.max(this.stats.peakCars, this.traffic.cars.length);
    } else {
      this.demoT -= dt;
      if (this.demoT <= 0) {
        this.demoT = 2.5;
        this.demoConnect();
      }
    }
  }

  // --- Результаты --------------------------------------------------------------------

  summary() {
    const e = this.economy;
    return {
      mapId: this.mapDef.id,
      mapName: this.mapDef.name,
      difficulty: this.difficultyId,
      score: e.score,
      trips: e.trips,
      fastTrips: e.fastTrips,
      served: e.served.size,
      buildings: this.buildings.count,
      time: this.progression.time,
      week: this.progression.week,
      day: this.progression.day,
      peakJam: e.peakJam,
      roads: this.roads.tileCount,
      vanished: this.traffic.stats.vanished,
    };
  }

  // --- Сохранение -------------------------------------------------------------------

  serialize() {
    const blist = this.buildings.list.filter((b) => !b.removed).map((b) => {
      const o = {
        k: b.kind === 'house' ? 0 : 1, c: b.color, x: b.x, y: b.y, w: b.w, h: b.h,
        dd: b.doorDir, dt: b.doorTile, dw: b.driveway, st: b.spawnTime, tr: b.trips,
      };
      if (b.kind === 'dest') {
        o.pins = b.pins.map((p) => p.t);
        o.np = b.nextPin;
        o.ov = b.overload;
        o.ow = b.overloadWarned;
        o.sv = b.served;
      }
      return o;
    });
    return {
      mapId: this.mapDef.id,
      difficulty: this.difficultyId,
      seed: this.seed,
      rng: this.rng.state,
      active: { ...this.map.active },
      roads: this.roads.serialize(),
      buildings: blist,
      resources: this.resources.serialize(),
      economy: this.economy.serialize(),
      progression: this.progression.serialize(),
      stats: { ...this.stats },
      savedAt: Date.now(),
    };
  }

  restore(s) {
    const map = this.map;
    const a = s.active || {};
    const okRect = [a.x0, a.y0, a.x1, a.y1].every((v) => Number.isInteger(v))
      && a.x0 >= 0 && a.y0 >= 0 && a.x1 <= map.w && a.y1 <= map.h && a.x0 < a.x1 && a.y0 < a.y1;
    if (!okRect) throw new Error('Повреждена активная зона');
    map.active = { x0: a.x0, y0: a.y0, x1: a.x1, y1: a.y1 };
    this.roads.restore(s.roads);
    if (!Array.isArray(s.buildings)) throw new Error('Нет списка зданий');
    for (const o of s.buildings) {
      const size = o.k === 0 ? 1 : 2;
      if (!(o.c >= 0 && o.c < PALETTE.length) || o.w !== size || o.h !== size) throw new Error('Повреждено здание');
      if (!(o.x >= 0 && o.y >= 0 && o.x + size <= map.w && o.y + size <= map.h)) throw new Error('Здание вне карты');
      for (let dy = 0; dy < size; dy++) {
        for (let dx = 0; dx < size; dx++) {
          const i = (o.y + dy) * map.w + o.x + dx;
          if (map.building[i] >= 0 || this.roads.kind[i]) throw new Error('Здания пересекаются');
        }
      }
      if (!(o.dw >= 0 && o.dw < map.size) || !(o.dt >= 0 && o.dt < map.size)) throw new Error('Повреждён подъезд');
      if (map.grid.dirBetween(o.dw, o.dt) < 0) throw new Error('Подъезд не примыкает к зданию');
      const place = { x: o.x, y: o.y, w: size, h: size, doorDir: o.dd, doorTile: o.dt, driveway: o.dw };
      const b = this.buildings.add(o.k === 0 ? 'house' : 'dest', o.c, place, Number(o.st) || 0);
      b.trips = Math.max(0, Number(o.tr) || 0);
      b.spawnRealTime = -10;
      if (b.kind === 'dest') {
        b.pins = (Array.isArray(o.pins) ? o.pins : []).slice(0, 20).map((t) => ({ t: Number(t) || 0, car: null, realT: -10 }));
        b.nextPin = Number.isFinite(o.np) ? o.np : 5;
        b.overload = Math.max(0, Number(o.ov) || 0);
        b.overloadWarned = [0, 1, 2].includes(o.ow) ? o.ow : 0;
        b.served = Math.max(0, Number(o.sv) || 0);
      }
    }
    this.resources.restore(s.resources);
    this.economy.restore(s.economy || {});
    this.progression.restore(s.progression || {});
    if (Number.isInteger(s.rng)) this.rng.state = s.rng >>> 0;
    if (s.stats) {
      this.stats.built = Number(s.stats.built) || 0;
      this.stats.erased = Number(s.stats.erased) || 0;
      this.stats.peakCars = Number(s.stats.peakCars) || 0;
    }
    this.roads.commit({ type: 'restore' });
    this.traffic.clear();
    this.traffic.pathfinder.invalidate();
    // Незавершённый выбор награды показываем снова после загрузки.
    if (this.progression.pendingReward) this.pendingRewardOnStart = this.progression.pendingReward;
  }

  // --- Демо: автоматический строитель для фона меню -----------------------------------

  demoBootstrap() {
    // Ускоряем начало: сразу добавляем ещё районы.
    const prog = this.progression;
    const order = this.mapDef.colorOrder;
    for (let i = 1; i < Math.min(3, order.length); i++) {
      const c = order[i];
      prog.colorsUsed.push(c);
      const d = prog.spawnDestination(c, { minDestGap: 5 }, true);
      if (d) {
        prog.spawnHouse(c, d, true);
        prog.spawnHouse(c, d, true);
        prog.spawnHouse(c, d, true);
      }
    }
    for (const d of this.buildings.destinations) prog.spawnHouse(d.color, d, true);
    for (let i = 0; i < 12; i++) this.demoConnect();
    // Немного «прогреваем» трафик, чтобы на фоне сразу ездили машины.
    for (let i = 0; i < 360; i++) this.step(MAX_STEP);
  }

  /** Соединяет один неподключённый дом с ближайшей дорогой или целью своего цвета. */
  demoConnect() {
    const bm = this.buildings;
    for (const h of bm.houses) {
      if (h.demoLinked) continue;
      const dest = this.nearestDest(h);
      if (!dest) continue;
      const path = this.planPath(h.driveway, dest.driveway);
      h.demoLinked = true;
      if (path && path.length > 1) {
        this.builder.buildPathFree(path);
        return true;
      }
    }
    // Подключаем изолированные цели друг к другу.
    const ds = bm.destinations;
    for (let i = 1; i < ds.length; i++) {
      if (ds[i].demoLinked) continue;
      ds[i].demoLinked = true;
      const path = this.planPath(ds[i].driveway, ds[0].driveway);
      if (path && path.length > 1) {
        this.builder.buildPathFree(path);
        return true;
      }
    }
    return false;
  }

  nearestDest(h) {
    let best = null;
    let bd = Infinity;
    for (const d of this.buildings.destinations) {
      if (d.color !== h.color) continue;
      const dist = Math.abs(d.cx - h.cx) + Math.abs(d.cy - h.cy);
      if (dist < bd) {
        bd = dist;
        best = d;
      }
    }
    return best;
  }

  /**
   * Поиск трассы по клеткам (A*) с учётом правил строительства: существующие
   * дороги дешевле, здания непроходимы, мосты и тоннели — только прямые
   * пролёты не длиннее SIM.maxSpan, к пролётам подключаемся только с торца.
   * Состояние поиска — (клетка, направление входа), чтобы пролёты были прямыми.
   * Используется демо-режимом и автотестами.
   */
  planPath(from, to, opts = {}) {
    const map = this.map;
    const roads = this.roads;
    const N = map.size;
    const w = map.w;
    const allowDiag = opts.diagonal !== false;
    const S = N * 9; // направление входа 0..7, 8 — старт
    const g = new Float32Array(S).fill(Infinity);
    const prev = new Int32Array(S).fill(-1);
    const run = new Uint8Array(S);
    const closed = new Uint8Array(S);
    const heap = new MinHeap(1024);
    const tx = to % w;
    const ty = (to / w) | 0;
    const h = (i) => {
      const dx = Math.abs((i % w) - tx);
      const dy = Math.abs(((i / w) | 0) - ty);
      return Math.max(dx, dy) + 0.41 * Math.min(dx, dy);
    };
    const isSpanTerrain = (i) => {
      const t = map.terrain[i];
      return t === TERRAIN.WATER || t === TERRAIN.MOUNTAIN;
    };
    const s0 = from * 9 + 8;
    g[s0] = 0;
    heap.push(s0, h(from));
    let goal = -1;
    while (heap.size) {
      const sCur = heap.pop();
      if (closed[sCur]) continue;
      closed[sCur] = 1;
      const cur = (sCur / 9) | 0;
      const din = sCur % 9;
      if (cur === to) {
        goal = sCur;
        break;
      }
      const cx = cur % w;
      const cy = (cur / w) | 0;
      const curSpan = isSpanTerrain(cur) && !roads.kind[cur];
      for (let d = 0; d < 8; d++) {
        if ((d & 1) && !allowDiag) continue;
        if (curSpan && d !== din) continue; // внутри пролёта — только прямо
        const nx = cx + DIRS[d][0];
        const ny = cy + DIRS[d][1];
        if (nx < 1 || ny < 1 || nx >= map.w - 1 || ny >= map.h - 1) continue;
        const n = ny * w + nx;
        if (map.building[n] >= 0 || !map.inActive(nx, ny)) continue;
        const ter = map.terrain[n];
        if (ter === TERRAIN.RESERVE) continue;
        if (roads.link[n] >= 0 && n !== to) continue;
        const connected = roads.kind[cur] && roads.kind[n] && roads.hasConn(cur, d);
        // Направления съездов шоссе заняты.
        if (!connected && (((roads.hwMask[cur] >> d) & 1) || ((roads.hwMask[n] >> opposite(d)) & 1))) continue;
        // Существующие пролёты — только по их собственным соединениям.
        if ((roads.span[n] >= 0 || roads.span[cur] >= 0) && !connected) continue;
        if ((d & 1) && !connected) {
          const a = cy * w + nx;
          const b2 = ny * w + cx;
          if (map.building[a] >= 0 || map.building[b2] >= 0) continue;
          if (roads.diagonalBlock(cur, d)) continue;
        }
        const nSpan = isSpanTerrain(n) && !roads.kind[n];
        let nRun = 0;
        if (nSpan) {
          if (!curSpan && (map.terrain[cur] !== TERRAIN.LAND)) continue;
          if (curSpan && map.terrain[n] !== map.terrain[cur]) continue;
          nRun = curSpan ? run[sCur] + 1 : 1;
          if (nRun > SIM.maxSpan) continue;
        }
        let cost = (d & 1) ? 1.414 : 1;
        if (roads.kind[n]) cost *= 0.35;
        else if (ter === TERRAIN.WATER) cost *= 6;
        else if (ter === TERRAIN.MOUNTAIN) cost *= 7;
        else if (map.trees[n]) cost *= 1.1;
        const sN = n * 9 + d;
        if (closed[sN]) continue;
        const ng = g[sCur] + cost;
        if (ng < g[sN]) {
          g[sN] = ng;
          prev[sN] = sCur;
          run[sN] = nRun;
          heap.push(sN, ng + h(n));
        }
      }
    }
    if (goal < 0) return null;
    const path = [];
    for (let sc = goal; sc >= 0; sc = prev[sc]) path.push((sc / 9) | 0);
    path.reverse();
    return path[0] === from ? path : null;
  }

  destroy() {
    this.builder.cancel();
    this.traffic.destroy();
    this.events.clear();
  }
}

export { KIND };
