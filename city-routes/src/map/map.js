// Игровая карта: рельеф, деревья, занятость клетками зданий и активная зона.
import { TERRAIN } from '../config.js';
import { Grid } from './grid.js';
import { generateTerrain } from './terrain.js';
import { THEMES } from './mapDefs.js';

export class GameMap {
  constructor(def) {
    this.def = def;
    this.id = def.id;
    this.w = def.w;
    this.h = def.h;
    this.size = def.w * def.h;
    this.grid = new Grid(def.w, def.h);
    Object.assign(this, generateTerrain(def));
    this.building = new Int32Array(this.size).fill(-1);
    this.theme = THEMES[def.theme] || THEMES.meadow;
    /** Клетки, на которых изменился декор (для частичной перерисовки рельефа). */
    this.dirtyTiles = [];
    this.active = this.initialActiveArea();
  }

  initialActiveArea() {
    const { w, h } = this;
    const aw = Math.min(w - 2, Math.max(16, Math.round(w * 0.55)));
    const ah = Math.min(h - 2, Math.max(12, Math.round(h * 0.6)));
    const x0 = Math.floor((w - aw) / 2);
    const y0 = Math.floor((h - ah) / 2);
    return { x0, y0, x1: x0 + aw, y1: y0 + ah };
  }

  /** Расширяет активную зону; возвращает true, если она изменилась. */
  expandActive(step = 2) {
    const a = this.active;
    const next = {
      x0: Math.max(0, a.x0 - step),
      y0: Math.max(0, a.y0 - Math.max(1, step - 1)),
      x1: Math.min(this.w, a.x1 + step),
      y1: Math.min(this.h, a.y1 + Math.max(1, step - 1)),
    };
    const changed = next.x0 !== a.x0 || next.y0 !== a.y0 || next.x1 !== a.x1 || next.y1 !== a.y1;
    this.active = next;
    return changed;
  }

  isFullyActive() {
    const a = this.active;
    return a.x0 === 0 && a.y0 === 0 && a.x1 === this.w && a.y1 === this.h;
  }

  inActive(x, y) {
    const a = this.active;
    return x >= a.x0 && y >= a.y0 && x < a.x1 && y < a.y1;
  }

  inActiveIdx(i) {
    return this.inActive(i % this.w, (i / this.w) | 0);
  }

  terrainAt(i) {
    return this.terrain[i];
  }

  isLand(i) {
    return this.terrain[i] === TERRAIN.LAND;
  }

  isWater(i) {
    return this.terrain[i] === TERRAIN.WATER;
  }

  isMountain(i) {
    return this.terrain[i] === TERRAIN.MOUNTAIN;
  }

  isReserve(i) {
    return this.terrain[i] === TERRAIN.RESERVE;
  }

  /** Убирает деревья с клетки (при строительстве). */
  clearTrees(i) {
    if (this.trees[i]) {
      this.trees[i] = 0;
      this.dirtyTiles.push(i);
      return true;
    }
    return false;
  }

  tileCenter(i) {
    return { x: (i % this.w) + 0.5, y: ((i / this.w) | 0) + 0.5 };
  }
}
