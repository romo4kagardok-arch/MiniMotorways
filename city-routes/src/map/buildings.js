// Здания: жилые дома (источники машин) и объекты назначения (источники заказов).
// BuildingManager отвечает за размещение без наложений и с гарантированным подъездом.
import { DIRS, SIM, TERRAIN, ORTHO_DIRS, opposite } from '../config.js';
import { KIND } from '../roads/roadManager.js';

export class Building {
  constructor(kind, index, color, place, time) {
    this.kind = kind;
    this.index = index;
    this.id = `${kind[0]}${index}`;
    this.color = color;
    this.x = place.x;
    this.y = place.y;
    this.w = place.w;
    this.h = place.h;
    this.doorDir = place.doorDir;
    this.doorTile = place.doorTile;
    this.driveway = place.driveway;
    this.node = -1;
    this.spawnTime = time;
    this.trips = 0;
  }

  get cx() {
    return this.x + this.w / 2;
  }

  get cy() {
    return this.y + this.h / 2;
  }

  footprint(w) {
    const out = [];
    for (let dy = 0; dy < this.h; dy++) for (let dx = 0; dx < this.w; dx++) out.push((this.y + dy) * w + this.x + dx);
    return out;
  }
}

export class House extends Building {
  constructor(index, color, place, time) {
    super('house', index, color, place, time);
    this.carsTotal = SIM.carsPerHouse;
    this.carsOut = 0;
    /** Машины, ожидающие выезда (подъезд занят). */
    this.departQueue = [];
  }

  get idle() {
    return this.carsTotal - this.carsOut;
  }
}

export class Destination extends Building {
  constructor(index, color, place, time) {
    super('dest', index, color, place, time);
    /** Заказы: { t: время появления, car: назначенная машина|null }. */
    this.pins = [];
    /** Припаркованные машины: { car, t: оставшееся время стоянки }. */
    this.parked = [];
    this.incoming = 0;
    this.departQueue = [];
    this.slots = SIM.destinationSlots;
    this.overload = 0;
    this.overloadWarned = 0;
    this.nextPin = 9;
    this.served = 0;
  }

  get load() {
    return this.pins.length;
  }
}

export class BuildingManager {
  constructor(map, roads) {
    this.map = map;
    this.roads = roads;
    this.list = [];
    this.houses = [];
    this.destinations = [];
  }

  byIndex(i) {
    return this.list[i];
  }

  countColor(kind, color) {
    const arr = kind === 'house' ? this.houses : this.destinations;
    let c = 0;
    for (const b of arr) if (b.color === color) c++;
    return c;
  }

  /** Описание размещения (футпринт, дверь, подъезд) или null, если нельзя. */
  checkPlacement(kind, x, y, doorDir, doorOffset = 0) {
    const map = this.map;
    const roads = this.roads;
    const { w, h } = map;
    const size = kind === 'house' ? 1 : 2;
    for (let dy = 0; dy < size; dy++) {
      for (let dx = 0; dx < size; dx++) {
        const tx = x + dx;
        const ty = y + dy;
        if (tx < 1 || ty < 1 || tx >= w - 1 || ty >= h - 1) return null;
        const i = ty * w + tx;
        if (!map.spawnable[i] || map.building[i] >= 0 || roads.kind[i] || !map.inActive(tx, ty)) return null;
      }
    }
    let doorX = x;
    let doorY = y;
    if (size === 2) {
      if (doorDir === 0) { doorX = x + 1; doorY = y + doorOffset; }
      else if (doorDir === 4) { doorX = x; doorY = y + doorOffset; }
      else if (doorDir === 2) { doorX = x + doorOffset; doorY = y + 1; }
      else { doorX = x + doorOffset; doorY = y; }
    }
    const [ddx, ddy] = DIRS[doorDir];
    const dwx = doorX + ddx;
    const dwy = doorY + ddy;
    if (dwx < 1 || dwy < 1 || dwx >= w - 1 || dwy >= h - 1) return null;
    const dw = dwy * w + dwx;
    if (!map.spawnable[dw] || map.building[dw] >= 0 || !map.inActive(dwx, dwy)) return null;
    if (roads.kind[dw] && (roads.kind[dw] !== KIND.ROAD || roads.link[dw] >= 0)) return null;
    if ((roads.hwMask[dw] >> opposite(doorDir)) & 1) return null;

    const inFootprint = (tx, ty) => tx >= x && ty >= y && tx < x + size && ty < y + size;

    // У подъезда должно остаться место для дороги.
    let free = 0;
    for (const d of ORTHO_DIRS) {
      const nx = dwx + DIRS[d][0];
      const ny = dwy + DIRS[d][1];
      if (inFootprint(nx, ny) || nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const n = ny * w + nx;
      if (roads.kind[n] || (map.terrain[n] === TERRAIN.LAND && map.building[n] < 0)) free++;
    }
    if (free < 2) return null;

    // Не закрываем чужие подъезды.
    for (let dy = 0; dy < size; dy++) {
      for (let dx = 0; dx < size; dx++) {
        for (const d of ORTHO_DIRS) {
          const nx = x + dx + DIRS[d][0];
          const ny = y + dy + DIRS[d][1];
          if (inFootprint(nx, ny) || !map.grid.inBounds(nx, ny)) continue;
          const n = ny * w + nx;
          if (roads.link[n] >= 0) return null;
        }
      }
    }
    return {
      x, y, w: size, h: size, doorDir,
      doorTile: doorY * w + doorX,
      driveway: dw,
    };
  }

  /** Поворачивать подъезд можно у любого дома (у больших зданий въезд неподвижен). */
  canRotate(b) {
    return !!b && b.kind === 'house';
  }

  /** Можно ли повернуть дом подъездом к соседней клетке tile: null или код причины. */
  rotationBlock(b, tile) {
    const map = this.map;
    const roads = this.roads;
    const w = map.w;
    if (!this.canRotate(b)) return 'kind';
    if (tile === b.driveway) return 'same';
    const d = map.grid.dirBetween(b.doorTile, tile);
    if (d < 0 || (d & 1)) return 'dir';
    const x = tile % w;
    const y = (tile / w) | 0;
    if (x < 1 || y < 1 || x >= w - 1 || y >= map.h - 1) return 'edge';
    if (!map.inActive(x, y)) return 'area';
    if (map.building[tile] >= 0) return 'building';
    if (map.terrain[tile] !== TERRAIN.LAND) return 'terrain';
    const k = roads.kind[tile];
    if (k && (k !== KIND.ROAD || roads.link[tile] >= 0 || roads.span[tile] >= 0)) return 'road';
    if ((roads.hwMask[tile] >> opposite(d)) & 1) return 'road';
    return null;
  }

  /**
   * Что произойдёт при повороте дома к клетке tile.
   * Сегменты сохраняются: у дома всегда ровно одна «своя» клетка подъезда.
   *  - старый подъезд без дорог убирается, а его статус (бесплатный/купленный)
   *    переходит к новому; если новый подъезд — уже готовая дорога, купленный
   *    старый подъезд возвращает сегмент;
   *  - старый подъезд с дорогами остаётся обычной дорогой (сеть не рвётся),
   *    а новая клетка подъезда стоит один сегмент.
   */
  rotationPlan(b, tile) {
    const roads = this.roads;
    const old = b.driveway;
    const empty = !roads.kind[tile];
    if (!roads.conn[old] && !roads.hwMask[old]) {
      return { removeOld: true, cost: 0, refund: !empty && roads.paid[old] ? 1 : 0, newPaid: empty && roads.paid[old] === 1 };
    }
    return { removeOld: false, cost: empty ? 1 : 0, refund: 0, newPaid: empty };
  }

  /**
   * Поворачивает дом подъездом к клетке tile (проверка — rotationBlock).
   * Возвращает план поворота: сколько сегментов списать (cost) и вернуть (refund).
   */
  rotate(b, tile) {
    const roads = this.roads;
    const plan = this.rotationPlan(b, tile);
    const old = b.driveway;
    roads.link[old] = -1;
    roads.locked[old] = 0;
    if (plan.removeOld) roads.removeTile(old);
    b.driveway = tile;
    b.doorDir = this.map.grid.dirBetween(b.doorTile, tile);
    roads.attachBuilding(b);
    if (plan.newPaid) roads.paid[tile] = 1;
    return plan;
  }

  add(kind, color, place, time) {
    const index = this.list.length;
    const b = kind === 'house' ? new House(index, color, place, time) : new Destination(index, color, place, time);
    b.node = this.roads.N + index;
    for (const t of b.footprint(this.map.w)) {
      this.map.building[t] = index;
      this.map.clearTrees(t);
    }
    this.list.push(b);
    if (kind === 'house') this.houses.push(b);
    else this.destinations.push(b);
    this.roads.attachBuilding(b);
    return b;
  }

  /**
   * Убирает здание с карты (песочница). Индекс в list остаётся за ним
   * (removed = true), чтобы не сдвигать узлы графа других зданий.
   * Подъезд без дорог исчезает, подъезд с дорогами остаётся обычной дорогой.
   */
  remove(b) {
    if (!b || b.removed) return false;
    const roads = this.roads;
    b.removed = true;
    for (const t of b.footprint(this.map.w)) if (this.map.building[t] === b.index) this.map.building[t] = -1;
    const dw = b.driveway;
    if (roads.link[dw] === b.index) {
      roads.link[dw] = -1;
      roads.locked[dw] = 0;
      // Пустой подъезд, который здание создало само (не купленная игроком клетка), исчезает.
      if (roads.kind[dw] && !roads.conn[dw] && !roads.hwMask[dw] && !roads.paid[dw]) roads.removeTile(dw);
    }
    const arr = b.kind === 'house' ? this.houses : this.destinations;
    const i = arr.indexOf(b);
    if (i >= 0) arr.splice(i, 1);
    return true;
  }

  /** Число зданий на карте (без убранных). */
  get count() {
    return this.houses.length + this.destinations.length;
  }

  /** Расстояние Чебышёва между прямоугольниками зданий (в клетках). */
  static gap(a, bx, by, bw, bh) {
    const dx = Math.max(0, Math.max(a.x - (bx + bw), bx - (a.x + a.w)));
    const dy = Math.max(0, Math.max(a.y - (by + bh), by - (a.y + a.h)));
    return Math.max(dx, dy);
  }

  /**
   * Поиск места для нового здания.
   * opts: anchor {x,y}, minDist, maxDist, minDestGap, preferRegion.
   */
  findSpot(kind, rng, opts = {}) {
    const map = this.map;
    const a = map.active;
    const size = kind === 'house' ? 1 : 2;
    const minDestGap = opts.minDestGap ?? (kind === 'dest' ? 4 : 1);
    let best = null;
    let bestScore = -Infinity;
    let found = 0;
    for (let attempt = 0; attempt < 420 && found < 14; attempt++) {
      let x;
      let y;
      if (opts.anchor) {
        const ang = rng.range(0, Math.PI * 2);
        const r = rng.range(opts.minDist ?? 2, opts.maxDist ?? 10);
        x = Math.round(opts.anchor.x + Math.cos(ang) * r - size / 2);
        y = Math.round(opts.anchor.y + Math.sin(ang) * r - size / 2);
      } else {
        x = rng.int(a.x0 + 1, a.x1 - size - 1);
        y = rng.int(a.y0 + 1, a.y1 - size - 1);
      }
      const doorDir = rng.pick(ORTHO_DIRS);
      const place = this.checkPlacement(kind, x, y, doorDir, rng.int(0, 1));
      if (!place) continue;
      let ok = true;
      let nearestDest = Infinity;
      for (const d of this.destinations) {
        const g = BuildingManager.gap(d, x, y, size, size);
        nearestDest = Math.min(nearestDest, g);
        if (g < minDestGap) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      found++;
      let score = rng.next() * 0.8;
      if (opts.anchor) {
        const vx = opts.anchor.x - (x + size / 2);
        const vy = opts.anchor.y - (y + size / 2);
        const len = Math.hypot(vx, vy) || 1;
        const [ddx, ddy] = DIRS[doorDir];
        score += ((ddx * vx + ddy * vy) / len) * 0.6; // дверь смотрит на цель
        if (opts.preferRegion !== undefined && map.region[place.driveway] === opts.preferRegion) score += 1.2;
      } else if (kind === 'dest' && nearestDest < Infinity) {
        score += Math.min(nearestDest, 12) * 0.08;
      }
      // Чуть предпочитаем места, где уже есть дорога рядом с подъездом.
      if (this.roads.kind[place.driveway]) score += 0.3;
      if (score > bestScore) {
        bestScore = score;
        best = place;
      }
    }
    return best;
  }
}
