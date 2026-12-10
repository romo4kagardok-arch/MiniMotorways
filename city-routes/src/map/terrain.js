// Процедурная генерация рельефа: суша, вода, горы, заповедники и деревья.
// Генератор гарантирует, что вся пригодная для застройки суша достижима
// (по земле или через мост/тоннель допустимой длины).
import { TERRAIN, SIM } from '../config.js';
import { RNG } from '../utils/rng.js';
import { createValueNoise, fbm } from '../utils/noise.js';

const { LAND, WATER, MOUNTAIN, RESERVE } = TERRAIN;

function makeContext(def) {
  const { w, h } = def;
  const terrain = new Uint8Array(w * h);
  const ctx = {
    w,
    h,
    terrain,
    trees: new Uint8Array(w * h),
    rng: new RNG(def.seed),
    n1: createValueNoise(def.seed * 7 + 1),
    n2: createValueNoise(def.seed * 13 + 5),
    n3: createValueNoise(def.seed * 31 + 11),
    inb: (x, y) => x >= 0 && y >= 0 && x < w && y < h,
    get(x, y) {
      return this.inb(x, y) ? terrain[y * w + x] : -1;
    },
    set(x, y, v) {
      if (this.inb(x, y)) terrain[y * w + x] = v;
    },
  };
  return ctx;
}

/** Отпечаток круга (в клетках) — используется для рек, озёр и холмов. */
function stamp(ctx, cx, cy, r, value, onlyOn = null) {
  const x0 = Math.floor(cx - r - 1);
  const x1 = Math.ceil(cx + r + 1);
  const y0 = Math.floor(cy - r - 1);
  const y1 = Math.ceil(cy + r + 1);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (!ctx.inb(x, y)) continue;
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      if (dx * dx + dy * dy <= r * r) {
        if (onlyOn === null || ctx.get(x, y) === onlyOn) ctx.set(x, y, value);
      }
    }
  }
}

/** Извилистая река вдоль ломаной с шумовыми отклонениями. */
function carveRiver(ctx, points, radius, wobble = 2.2, seedOffset = 0) {
  for (let s = 0; s < points.length - 1; s++) {
    const [ax, ay] = points[s];
    const [bx, by] = points[s + 1];
    const len = Math.hypot(bx - ax, by - ay);
    const steps = Math.ceil(len / 0.2);
    const nx = -(by - ay) / len;
    const ny = (bx - ax) / len;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const px = ax + (bx - ax) * t;
      const py = ay + (by - ay) * t;
      const off = (fbm(ctx.n1, px * 0.09 + seedOffset, py * 0.09 - seedOffset, 3) - 0.5) * wobble * 2;
      const r = radius * (0.85 + 0.35 * ctx.n2(px * 0.15 + seedOffset, py * 0.15));
      stamp(ctx, px + nx * off, py + ny * off, r, WATER);
    }
  }
}

function blob(ctx, cx, cy, r, value, roughness = 0.35, onlyOn = null) {
  const x0 = Math.floor(cx - r * 1.6);
  const x1 = Math.ceil(cx + r * 1.6);
  const y0 = Math.floor(cy - r * 1.6);
  const y1 = Math.ceil(cy + r * 1.6);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (!ctx.inb(x, y)) continue;
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / r;
      const n = (ctx.n3(x * 0.25 + cx, y * 0.25 + cy) - 0.5) * roughness * 2;
      if (d + n < 1 && (onlyOn === null || ctx.get(x, y) === onlyOn)) ctx.set(x, y, value);
    }
  }
}

const GENERATORS = {
  demo(ctx) {
    ctx.terrain.fill(LAND);
  },

  plain(ctx) {
    const { w, h, rng } = ctx;
    ctx.terrain.fill(LAND);
    const rx = w * 0.7 + rng.range(-1.5, 1.5);
    carveRiver(ctx, [[rx - 2, -2], [rx + 2, h * 0.35], [rx - 1, h * 0.7], [rx + 1.5, h + 2]], 0.8, 2.4, 3.1);
    blob(ctx, w * 0.2 + rng.range(-2, 2), h * 0.3 + rng.range(-2, 2), 2.1, WATER, 0.3);
    blob(ctx, w * 0.36 + rng.range(-2, 2), h * 0.82, 1.7, WATER, 0.3);
  },

  coast(ctx) {
    const { w, h, n1 } = ctx;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const v = (x / w) * 0.62 + (y / h) * 0.58 + (fbm(n1, x * 0.08, y * 0.08, 4) - 0.5) * 0.5;
        ctx.set(x, y, v > 0.95 ? WATER : LAND);
      }
    }
    carveRiver(ctx, [[w * 0.14, -2], [w * 0.28, h * 0.3], [w * 0.4, h * 0.62], [w * 0.55, h + 3]], 0.75, 2, 1.7);
    blob(ctx, w * 0.12, h * 0.78, 1.8, WATER, 0.3);
  },

  island(ctx) {
    const { w, h, n1, rng } = ctx;
    const cx = w / 2;
    const cy = h / 2;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const dx = (x + 0.5 - cx) / (w * 0.43);
        const dy = (y + 0.5 - cy) / (h * 0.43);
        const d = Math.hypot(dx, dy);
        const v = d + (fbm(n1, x * 0.1, y * 0.1, 4) - 0.5) * 0.55;
        ctx.set(x, y, v < 0.84 ? LAND : WATER);
      }
    }
    blob(ctx, cx + w * 0.14, cy - h * 0.12, 2.2, WATER, 0.25);
    blob(ctx, cx - w * 0.22, cy + h * 0.14, 2.6, RESERVE, 0.3, LAND);
    // Небольшие островки у берега.
    const islets = [[0.12, 0.18], [0.88, 0.72], [0.82, 0.14]];
    for (const [ix, iy] of islets) {
      blob(ctx, w * ix + rng.range(-1, 1), h * iy + rng.range(-1, 1), rng.range(1.6, 2.4), LAND, 0.25);
    }
  },

  mountains(ctx) {
    const { w, h, n1, n2 } = ctx;
    ctx.terrain.fill(LAND);
    carveRiver(ctx, [[w * 0.52, -2], [w * 0.47, h * 0.45], [w * 0.53, h * 0.75], [w * 0.49, h + 2]], 0.75, 1.6, 4.2);
    const ranges = [
      { base: 0.27, freq: 0.22, phase: 1.1, amp: 2.2 },
      { base: 0.75, freq: 0.18, phase: 3.3, amp: 2.5 },
    ];
    for (let y = 0; y < h; y++) {
      for (const [ri, rg] of ranges.entries()) {
        const cxl = w * rg.base + Math.sin(y * rg.freq + rg.phase) * rg.amp;
        let t = 1.1 + 2.4 * fbm(n1, y * 0.14 + ri * 10, 2.5, 3);
        if (n2(y * 0.21 + ri * 7, 5.5) > 0.7) t = 0; // перевал
        for (let x = Math.floor(cxl - t - 1); x <= Math.ceil(cxl + t + 1); x++) {
          if (Math.abs(x + 0.5 - cxl) < t) ctx.set(x, y, MOUNTAIN);
        }
      }
    }
    blob(ctx, w * 0.5, h * 0.08, 2.6, MOUNTAIN, 0.3, LAND);
    blob(ctx, w * 0.46, h * 0.95, 2.2, MOUNTAIN, 0.3, LAND);
  },

  archipelago(ctx) {
    const { w, h, rng } = ctx;
    ctx.terrain.fill(WATER);
    const islands = [
      [0.2, 0.3, 6.2], [0.22, 0.74, 5.6], [0.5, 0.5, 6.6], [0.79, 0.28, 5.8], [0.8, 0.72, 6],
    ];
    for (const [ix, iy, r] of islands) {
      blob(ctx, w * ix + rng.range(-1.2, 1.2), h * iy + rng.range(-1, 1), r, LAND, 0.32);
    }
    blob(ctx, w * 0.5, h * 0.12, 2.2, LAND, 0.3);
    blob(ctx, w * 0.52, h * 0.9, 2.4, LAND, 0.3);
    blob(ctx, w * 0.2, h * 0.3, 1.3, RESERVE, 0.2, LAND);
  },

  megapolis(ctx) {
    const { w, h, rng } = ctx;
    ctx.terrain.fill(LAND);
    carveRiver(ctx, [[-2, h * 0.22], [w * 0.3, h * 0.38], [w * 0.62, h * 0.55], [w + 2, h * 0.8]], 1.05, 2.4, 2.2);
    carveRiver(ctx, [[w * 0.62, -2], [w * 0.6, h * 0.25], [w * 0.56, h * 0.5]], 0.7, 1.4, 8.4);
    blob(ctx, w * 0.17, h * 0.76, 2.8, WATER, 0.25);
    blob(ctx, w * 0.86, h * 0.18, 3.4, MOUNTAIN, 0.3, LAND);
    blob(ctx, w * 0.08, h * 0.05, 2.4, MOUNTAIN, 0.3, LAND);
    const parks = [[0.3, 0.68], [0.78, 0.42], [0.42, 0.18], [0.66, 0.84]];
    for (const [px, py] of parks) {
      blob(ctx, w * px + rng.range(-1.5, 1.5), h * py + rng.range(-1.5, 1.5), rng.range(1.8, 2.6), RESERVE, 0.25, LAND);
    }
  },
};

// --- Регионы и связность ----------------------------------------------------

function computeRegions(w, h, terrain) {
  const region = new Int32Array(w * h).fill(-1);
  const sizes = [];
  const stack = [];
  for (let i = 0; i < w * h; i++) {
    if (terrain[i] !== LAND || region[i] >= 0) continue;
    const id = sizes.length;
    let size = 0;
    stack.push(i);
    region[i] = id;
    while (stack.length) {
      const c = stack.pop();
      size++;
      const x = c % w;
      const y = (c / w) | 0;
      const nb = [x > 0 ? c - 1 : -1, x < w - 1 ? c + 1 : -1, y > 0 ? c - w : -1, y < h - 1 ? c + w : -1];
      for (const n of nb) {
        if (n >= 0 && terrain[n] === LAND && region[n] < 0) {
          region[n] = id;
          stack.push(n);
        }
      }
    }
    sizes.push(size);
  }
  return { region, sizes };
}

/** Объединяет регионы суши, соединимые прямым мостом или тоннелем. */
function computeGroups(w, h, terrain, region, count) {
  const parent = Array.from({ length: count }, (_, i) => i);
  const find = (a) => {
    while (parent[a] !== a) {
      parent[a] = parent[parent[a]];
      a = parent[a];
    }
    return a;
  };
  const dirs = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1]];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (region[i] < 0) continue;
      for (const [dx, dy] of dirs) {
        let cx = x + dx;
        let cy = y + dy;
        const first = cx >= 0 && cy >= 0 && cx < w && cy < h ? terrain[cy * w + cx] : -1;
        if (first !== WATER && first !== MOUNTAIN) continue;
        let len = 0;
        while (cx >= 0 && cy >= 0 && cx < w && cy < h && terrain[cy * w + cx] === first && len <= SIM.maxSpan) {
          cx += dx;
          cy += dy;
          len++;
        }
        if (len > SIM.maxSpan || cx < 0 || cy < 0 || cx >= w || cy >= h) continue;
        const j = cy * w + cx;
        if (region[j] >= 0) {
          const a = find(region[i]);
          const b = find(region[j]);
          if (a !== b) parent[a] = b;
        }
      }
    }
  }
  return find;
}

function nearestLandToCenter(w, h, terrain) {
  let best = -1;
  let bestD = Infinity;
  for (let i = 0; i < w * h; i++) {
    if (terrain[i] !== LAND) continue;
    const d = Math.hypot((i % w) - w / 2, ((i / w) | 0) - h / 2);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

/** Расстояние Чебышёва до ближайшей клетки другого типа (для уровней рельефа). */
function distanceField(w, h, terrain, type) {
  const dist = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let qh = 0;
  let qt = 0;
  for (let i = 0; i < w * h; i++) {
    if (terrain[i] === type) dist[i] = 255;
    else {
      dist[i] = 0;
      queue[qt++] = i;
    }
  }
  // Края карты считаем продолжением того же типа (вода уходит за горизонт).
  while (qh < qt) {
    const c = queue[qh++];
    const x = c % w;
    const y = (c / w) | 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const n = ny * w + nx;
        if (dist[n] === 255) {
          dist[n] = Math.min(254, dist[c] + 1);
          queue[qt++] = n;
        }
      }
    }
  }
  for (let i = 0; i < w * h; i++) if (dist[i] === 255) dist[i] = 254;
  return dist;
}

function placeTrees(ctx) {
  const { w, h, terrain, trees, n2, rng } = ctx;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (terrain[i] === RESERVE) {
        trees[i] = 3;
        continue;
      }
      if (terrain[i] !== LAND) continue;
      const d = fbm(n2, x * 0.13 + 40, y * 0.13 - 17, 3);
      if (d > 0.6) trees[i] = 1 + (d > 0.66 ? 1 : 0) + (d > 0.72 ? 1 : 0);
      else if (rng.chance(0.025)) trees[i] = 1;
    }
  }
}

export function generateTerrain(def) {
  const ctx = makeContext(def);
  const gen = GENERATORS[def.generator];
  if (!gen) throw new Error(`Неизвестный генератор карты: ${def.generator}`);
  gen(ctx, def);
  const { w, h, terrain } = ctx;

  let { region, sizes } = computeRegions(w, h, terrain);
  let find = computeGroups(w, h, terrain, region, sizes.length);
  let start = nearestLandToCenter(w, h, terrain);
  if (start < 0) throw new Error('На карте нет суши');
  let mainGroup = find(region[start]);

  // Недостижимую сушу превращаем в воду — на ней ничего не появится.
  let changed = false;
  for (let i = 0; i < w * h; i++) {
    if (region[i] >= 0 && find(region[i]) !== mainGroup) {
      terrain[i] = WATER;
      changed = true;
    }
  }
  if (changed) {
    ({ region, sizes } = computeRegions(w, h, terrain));
    find = computeGroups(w, h, terrain, region, sizes.length);
    start = nearestLandToCenter(w, h, terrain);
    mainGroup = find(region[start]);
  }

  const spawnable = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const r = region[i];
    if (r >= 0 && sizes[r] >= 8 && find(r) === mainGroup) spawnable[i] = 1;
  }

  placeTrees(ctx);

  let hasWater = false;
  let hasMountains = false;
  for (let i = 0; i < w * h; i++) {
    if (terrain[i] === WATER) hasWater = true;
    else if (terrain[i] === MOUNTAIN) hasMountains = true;
  }

  return {
    terrain,
    trees: ctx.trees,
    region,
    regionSizes: sizes,
    spawnable,
    waterDist: distanceField(w, h, terrain, WATER),
    mountainDist: distanceField(w, h, terrain, MOUNTAIN),
    hasWater,
    hasMountains,
  };
}
