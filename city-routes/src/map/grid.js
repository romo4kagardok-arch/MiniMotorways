// Сетка карты: индексы клеток, соседи, растеризация линий.
import { DIRS } from '../config.js';

// (dy+1)*3 + (dx+1) -> индекс направления, -1 для нулевого смещения.
const DIR_LOOKUP = new Int8Array(9).fill(-1);
DIRS.forEach(([dx, dy], d) => {
  DIR_LOOKUP[(dy + 1) * 3 + (dx + 1)] = d;
});

export function dirFromDelta(dx, dy) {
  if (dx < -1 || dx > 1 || dy < -1 || dy > 1) return -1;
  return DIR_LOOKUP[(dy + 1) * 3 + (dx + 1)];
}

export class Grid {
  constructor(w, h) {
    this.w = w;
    this.h = h;
    this.size = w * h;
    // Смещения индекса для каждого направления.
    this.offsets = DIRS.map(([dx, dy]) => dx + dy * w);
  }

  idx(x, y) {
    return y * this.w + x;
  }

  x(i) {
    return i % this.w;
  }

  y(i) {
    return (i / this.w) | 0;
  }

  inBounds(x, y) {
    return x >= 0 && y >= 0 && x < this.w && y < this.h;
  }

  neighbor(i, d) {
    const x = (i % this.w) + DIRS[d][0];
    const y = ((i / this.w) | 0) + DIRS[d][1];
    return this.inBounds(x, y) ? y * this.w + x : -1;
  }

  /** Направление от a к соседней клетке b (8-связность) или -1. */
  dirBetween(a, b) {
    const dx = (b % this.w) - (a % this.w);
    const dy = ((b / this.w) | 0) - ((a / this.w) | 0);
    return dirFromDelta(dx, dy);
  }

  /** Клетки 8-связной линии от (x0,y0) до (x1,y1) включительно (Брезенхем). */
  line(x0, y0, x1, y1) {
    const out = [];
    let dx = Math.abs(x1 - x0);
    let dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    let x = x0;
    let y = y0;
    for (let guard = 0; guard < 4096; guard++) {
      out.push([x, y]);
      if (x === x1 && y === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) {
        err += dy;
        x += sx;
      }
      if (e2 <= dx) {
        err += dx;
        y += sy;
      }
    }
    return out;
  }
}
