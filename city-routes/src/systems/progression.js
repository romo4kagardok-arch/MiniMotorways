// Прогрессия: игровое время и недели, появление зданий, рост спроса,
// новые районы и цвета, награды, цели и открытие инструментов.
import { GOALS, REWARD_OPTIONS, TOOLS, PALETTE, MAX_BUILDINGS } from '../config.js';
import { clamp, lerp } from '../utils/math.js';

export class Progression {
  constructor(game) {
    this.game = game;
    this.diff = game.difficulty;
    this.def = game.mapDef;
    this.time = 0;
    this.week = 1;
    this.weekLen = this.diff.weekLength;
    this.nextWeekAt = this.weekLen;
    this.houseT = 6;
    this.destT = this.diff.destEvery * 0.85;
    this.nextColorAt = this.diff.colorEvery;
    this.colorsUsed = [];
    this.expandEvery = this.weekLen * 1.3;
    this.nextExpandAt = this.expandEvery;
    this.goalIndex = 0;
    this.pendingReward = null;
    this.unlockedTools = new Set();
    for (const t of this.availableTools()) if (t.unlockWeek <= 1 || this.diff.unlockAll) this.unlockedTools.add(t.id);
  }

  /** Стартовый запас, который выдаётся вместе с открытием инструмента. */
  grantToolStock(id) {
    if (id === 'signal') this.game.resources.add({ signals: 2 });
    if (id === 'roundabout') this.game.resources.add({ roundabouts: 1 });
    if (id === 'highway') this.game.resources.add({ highways: 1 });
  }

  get pace() {
    return this.def.pace || 1;
  }

  /** Общее число прошедших игровых дней. */
  get day() {
    return Math.floor(this.time / (this.weekLen / 7));
  }

  dayOfWeek() {
    return Math.floor(((this.time % this.weekLen) / this.weekLen) * 7) % 7;
  }

  weekProgress() {
    return clamp(1 - (this.nextWeekAt - this.time) / this.weekLen, 0, 1);
  }

  /** Инструменты, имеющие смысл на этой карте. */
  availableTools() {
    const map = this.game.map;
    return TOOLS.filter((t) => {
      if (t.requires === 'water' && !map.hasWater) return false;
      if (t.requires === 'mountain' && !map.hasMountains) return false;
      if (t.requires === 'manual' && !this.manual) return false;
      return true;
    });
  }

  /** Здания ставит игрок (бесконечный режим), а не случайное появление. */
  get manual() {
    return !!this.diff.manualBuildings && !this.game.demo;
  }

  /** Цвета, доступные для ручной расстановки на этой карте. */
  manualColors() {
    return this.def.colorOrder.slice(0, this.def.maxColors);
  }

  /** Ставит здание, выбранное игроком (place — из BuildingManager.checkPlacement). */
  placeBuilding(kind, color, place) {
    const bm = this.game.buildings;
    if (bm.list.length >= MAX_BUILDINGS - 4) return null;
    const b = bm.add(kind, color, place, this.time);
    if (kind === 'dest') b.nextPin = 6 + this.game.rng.range(0, 3);
    if (!this.colorsUsed.includes(color)) this.colorsUsed.push(color);
    return b;
  }

  isToolUnlocked(id) {
    return this.unlockedTools.has(id);
  }

  // --- Начало партии -------------------------------------------------------

  setupStart() {
    const map = this.game.map;
    const a = map.active;
    // Всё открыто сразу (бесконечный режим) — сразу и стартовый запас этих инструментов.
    if (this.diff.unlockAll) {
      for (const t of this.availableTools()) if (t.unlockWeek > 1) this.grantToolStock(t.id);
    }
    // Песочница: карта пустая, здания ставит игрок.
    if (this.manual) return;
    const color = this.def.colorOrder[0];
    this.colorsUsed.push(color);
    const center = { x: (a.x0 + a.x1) / 2, y: (a.y0 + a.y1) / 2 };
    const dest = this.spawnDestination(color, { anchor: center, minDist: 0, maxDist: 5 }, true)
      || this.spawnDestination(color, {}, true);
    if (dest) {
      dest.nextPin = 4;
      this.spawnHouse(color, dest, true);
      this.spawnHouse(color, dest, true);
    }
  }

  // --- Появление зданий -----------------------------------------------------

  spawnDestination(color, opts, silent = false) {
    const b = this.game.buildings;
    if (b.list.length >= MAX_BUILDINGS - 4) return null;
    const place = b.findSpot('dest', this.game.rng, { minDestGap: 4, ...opts });
    if (!place) return null;
    const dest = b.add('dest', color, place, this.time);
    dest.nextPin = 8 + this.game.rng.range(0, 4);
    this.game.onBuildingSpawned(dest, silent);
    return dest;
  }

  spawnHouse(color, near, silent = false) {
    const b = this.game.buildings;
    if (b.list.length >= MAX_BUILDINGS - 4) return null;
    const rng = this.game.rng;
    const map = this.game.map;
    const maxD = 6 + Math.min(7, this.time / 100);
    let place = null;
    if (near) {
      const anchor = { x: near.cx, y: near.cy };
      place = b.findSpot('house', rng, {
        anchor, minDist: near.kind === 'dest' ? 2.6 : 1.4, maxDist: maxD, preferRegion: map.region[near.driveway],
      });
      if (!place) place = b.findSpot('house', rng, { anchor, minDist: 2, maxDist: maxD + 7 });
    }
    if (!place) place = b.findSpot('house', rng, {});
    if (!place) return null;
    const house = b.add('house', color, place, this.time);
    this.game.onBuildingSpawned(house, silent);
    return house;
  }

  activeColors() {
    return this.colorsUsed.filter((c) => this.game.buildings.countColor('dest', c) > 0);
  }

  trySpawnHouse() {
    const bm = this.game.buildings;
    const rng = this.game.rng;
    const colors = this.activeColors();
    if (!colors.length) return;
    const target = 2.8 + Math.min(2.4, this.time / 360);
    let best = colors[0];
    let bestDeficit = -Infinity;
    for (const c of colors) {
      const deficit = bm.countColor('dest', c) * target - bm.countColor('house', c);
      if (deficit > bestDeficit) {
        bestDeficit = deficit;
        best = c;
      }
    }
    if (bestDeficit <= 0 && rng.next() > 0.3) return;
    const dests = bm.destinations.filter((d) => d.color === best);
    const houses = bm.houses.filter((h) => h.color === best);
    const dest = rng.weighted(dests, (d) => 1 + d.pins.length);
    let anchor = dest;
    if (houses.length && rng.chance(0.4)) anchor = rng.pick(houses);
    this.spawnHouse(best, anchor);
  }

  trySpawnDestination() {
    const bm = this.game.buildings;
    const rng = this.game.rng;
    const used = this.colorsUsed;
    let color;
    let isNew = false;
    if (used.length < this.def.maxColors && this.time >= this.nextColorAt) {
      color = this.def.colorOrder[used.length];
      isNew = true;
    } else {
      let bestRatio = -Infinity;
      for (const c of used) {
        const ratio = (bm.countColor('house', c) + 1) / Math.max(1, bm.countColor('dest', c));
        const w = ratio + rng.next() * 0.8;
        if (w > bestRatio) {
          bestRatio = w;
          color = c;
        }
      }
    }
    if (color === undefined) return;
    let dest = null;
    if (isNew) {
      dest = this.spawnDestination(color, { minDestGap: 6 }) || this.spawnDestination(color, { minDestGap: 4 });
    } else {
      const houses = bm.houses.filter((h) => h.color === color);
      const anchorB = houses.length ? rng.pick(houses) : null;
      if (anchorB) dest = this.spawnDestination(color, { anchor: { x: anchorB.cx, y: anchorB.cy }, minDist: 3, maxDist: 11 });
      if (!dest) dest = this.spawnDestination(color, {});
    }
    if (!dest) return;
    if (isNew) {
      used.push(color);
      this.nextColorAt = this.time + this.diff.colorEvery;
      this.spawnHouse(color, dest);
      this.spawnHouse(color, dest);
      const p = PALETTE[color];
      this.game.notify(`Новый район: ${p.name.toLowerCase()} — ${p.category.toLowerCase()}`, 'good');
    } else {
      this.spawnHouse(color, dest);
    }
  }

  // --- Главный шаг --------------------------------------------------------------

  update(dt) {
    const diff = this.diff;
    const rng = this.game.rng;
    this.time += dt;

    // Недели и награды.
    if (this.time >= this.nextWeekAt && !this.pendingReward) {
      this.week++;
      this.nextWeekAt += this.weekLen;
      if (!this.game.resources.infinite) this.game.resources.add({ roads: diff.weeklyRoads });
      const unlocked = [];
      for (const t of this.availableTools()) {
        if (t.unlockWeek === this.week && !this.unlockedTools.has(t.id)) {
          this.unlockedTools.add(t.id);
          unlocked.push(t);
          this.grantToolStock(t.id);
        }
      }
      if (this.game.resources.infinite) {
        // Предметы и так бесконечны — неделя идёт без окна наград.
        this.game.onNewWeek(this.week);
      } else {
        this.pendingReward = { week: this.week, options: this.makeRewardOptions(), unlocked: unlocked.map((t) => t.id) };
        this.game.onWeekEnd(this.pendingReward);
      }
    }

    // Появление зданий (в песочнице их ставит игрок).
    this.houseT -= dt * this.pace;
    if (this.manual) this.houseT = Math.max(this.houseT, 1);
    if (this.houseT <= 0) {
      this.houseT = diff.houseEvery * (1 - 0.3 * Math.min(1, this.time / 900)) * rng.range(0.8, 1.2);
      this.trySpawnHouse();
    }
    if (this.colorsUsed.length < this.def.maxColors && this.time >= this.nextColorAt) {
      this.destT = Math.min(this.destT, 2);
    }
    this.destT -= dt * this.pace;
    if (this.manual) this.destT = Math.max(this.destT, 1);
    if (this.destT <= 0) {
      this.destT = diff.destEvery * rng.range(0.85, 1.15);
      this.trySpawnDestination();
    }

    // Новые районы.
    if (this.time >= this.nextExpandAt) {
      this.nextExpandAt += this.expandEvery;
      if (this.game.map.expandActive(2)) this.game.onAreaExpanded();
    }

    this.updateDemand(dt);
    this.updateOverload(dt);
    this.checkGoals();
  }

  pinInterval(dest) {
    const diff = this.diff;
    const k = clamp(this.time / (diff.rampMinutes * 60), 0, 1);
    const base = lerp(diff.pinStart, diff.pinMin, k) / this.pace;
    const bm = this.game.buildings;
    const houses = bm.countColor('house', dest.color);
    const dests = Math.max(1, bm.countColor('dest', dest.color));
    const supply = houses / (dests * 2);
    const supplyMul = supply < 1 ? 1 / Math.max(0.45, supply) : 1;
    return base * supplyMul * this.game.rng.range(0.75, 1.25);
  }

  updateDemand(dt) {
    const cap = this.diff.overloadPins + 5;
    for (const dest of this.game.buildings.destinations) {
      if (dest.pins.length >= cap) continue;
      dest.nextPin -= dt;
      if (dest.nextPin <= 0) {
        dest.pins.push({ t: this.time, car: null });
        dest.nextPin = this.pinInterval(dest);
        this.game.events.emit('pin', dest);
      }
    }
  }

  updateOverload(dt) {
    const diff = this.diff;
    for (const dest of this.game.buildings.destinations) {
      if (dest.pins.length >= diff.overloadPins) {
        dest.overload += dt;
        if (dest.overloadWarned === 0) {
          dest.overloadWarned = 1;
          this.game.events.emit('overloadStart', dest);
        } else if (dest.overloadWarned === 1 && dest.overload > diff.overloadTime * 0.6) {
          dest.overloadWarned = 2;
          this.game.events.emit('overloadCritical', dest);
        }
        if (dest.overload >= diff.overloadTime) {
          if (diff.gameOver) {
            this.game.triggerGameOver(dest);
            return;
          }
          this.game.economy.penalty(50, dest.cx, dest.cy);
          dest.overload = 0;
          dest.overloadWarned = 0;
          for (let i = dest.pins.length - 1; i >= 0 && dest.pins.length > diff.overloadPins - 2; i--) {
            if (!dest.pins[i].car) dest.pins.splice(i, 1);
          }
          this.game.notify('Здание перегружено: −50 очков', 'warn');
        }
      } else if (dest.overload > 0) {
        dest.overload = Math.max(0, dest.overload - dt * 1.6);
        if (dest.overload === 0) dest.overloadWarned = 0;
      }
    }
  }

  // --- Награды и цели -------------------------------------------------------

  rewardAllowed(opt) {
    const map = this.game.map;
    if (opt.needs === 'water' && !map.hasWater) return false;
    if (opt.needs === 'mountain' && !map.hasMountains) return false;
    if (opt.needsTool && !this.unlockedTools.has(opt.needsTool)) return false;
    return true;
  }

  makeRewardOptions() {
    const rng = this.game.rng;
    const pool = REWARD_OPTIONS.filter((o) => this.rewardAllowed(o));
    const out = [];
    for (let i = 0; i < 2 && pool.length; i++) {
      const pick = rng.weighted(pool, (o) => o.weight);
      out.push(pick.id);
      pool.splice(pool.indexOf(pick), 1);
    }
    return out;
  }

  chooseReward(id) {
    const pr = this.pendingReward;
    if (!pr) return null;
    const opt = REWARD_OPTIONS.find((o) => o.id === id && pr.options.includes(o.id));
    this.pendingReward = null;
    if (opt) this.game.resources.add(opt.give);
    return opt;
  }

  currentGoal() {
    if (this.goalIndex < GOALS.length) return GOALS[this.goalIndex];
    const extra = this.goalIndex - GOALS.length + 1;
    return { trips: GOALS[GOALS.length - 1].trips + extra * 250, reward: { roads: 12 } };
  }

  /** Награда цели с учётом особенностей карты (неприменимое заменяется дорогами). */
  adaptReward(reward) {
    const map = this.game.map;
    const out = { ...reward };
    if (out.bridges && !map.hasWater) {
      out.roads = (out.roads || 0) + out.bridges * 4;
      delete out.bridges;
    }
    if (out.tunnels && !map.hasMountains) {
      out.roads = (out.roads || 0) + out.tunnels * 5;
      delete out.tunnels;
    }
    if (out.signals && !this.unlockedTools.has('signal')) {
      out.roads = (out.roads || 0) + out.signals * 3;
      delete out.signals;
    }
    if (out.roundabouts && !this.unlockedTools.has('roundabout')) {
      out.roads = (out.roads || 0) + out.roundabouts * 4;
      delete out.roundabouts;
    }
    if (out.highways && !this.unlockedTools.has('highway')) {
      out.roads = (out.roads || 0) + out.highways * 6;
      delete out.highways;
    }
    return out;
  }

  checkGoals() {
    const goal = this.currentGoal();
    if (this.game.economy.trips >= goal.trips) {
      const reward = this.game.resources.infinite ? {} : this.adaptReward(goal.reward);
      this.goalIndex++;
      this.game.resources.add(reward);
      this.game.onGoalReached(goal, reward);
    }
  }

  // --- Сохранение -----------------------------------------------------------

  serialize() {
    return {
      time: this.time, week: this.week, nextWeekAt: this.nextWeekAt, houseT: this.houseT, destT: this.destT,
      nextColorAt: this.nextColorAt, colorsUsed: this.colorsUsed.slice(), nextExpandAt: this.nextExpandAt,
      goalIndex: this.goalIndex, unlockedTools: [...this.unlockedTools], pendingReward: this.pendingReward,
    };
  }

  restore(d) {
    const num = (v, def) => (Number.isFinite(Number(v)) ? Number(v) : def);
    this.time = Math.max(0, num(d.time, 0));
    this.week = Math.max(1, Math.floor(num(d.week, 1)));
    this.nextWeekAt = num(d.nextWeekAt, this.weekLen);
    this.houseT = num(d.houseT, 5);
    this.destT = num(d.destT, 30);
    this.nextColorAt = num(d.nextColorAt, this.diff.colorEvery);
    this.colorsUsed = Array.isArray(d.colorsUsed) ? d.colorsUsed.filter((c) => PALETTE[c]) : [];
    this.nextExpandAt = num(d.nextExpandAt, this.expandEvery);
    this.goalIndex = Math.max(0, Math.floor(num(d.goalIndex, 0)));
    const valid = new Set(TOOLS.map((t) => t.id));
    this.unlockedTools = new Set((d.unlockedTools || []).filter((t) => valid.has(t)));
    if (this.diff.unlockAll) for (const t of this.availableTools()) this.unlockedTools.add(t.id);
    const pr = d.pendingReward;
    this.pendingReward = pr && Array.isArray(pr.options) ? { week: pr.week, options: pr.options, unlocked: pr.unlocked || [] } : null;
  }
}
