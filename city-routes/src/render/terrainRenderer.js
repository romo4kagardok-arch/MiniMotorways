// Отрисовка рельефа в закэшированный offscreen-холст.
// Берега и горы рисуются «каплями»: выпуклые углы скругляются,
// вогнутые заполняются галтелями — получаются мягкие природные контуры.
import { TILE, TERRAIN } from '../config.js';
import { hashInt } from '../utils/rng.js';

function roundRectPath(ctx, x, y, w, h, tl, tr, br, bl) {
  ctx.moveTo(x + tl, y);
  ctx.lineTo(x + w - tr, y);
  if (tr) ctx.arcTo(x + w, y, x + w, y + tr, tr);
  else ctx.lineTo(x + w, y);
  ctx.lineTo(x + w, y + h - br);
  if (br) ctx.arcTo(x + w, y + h, x + w - br, y + h, br);
  else ctx.lineTo(x + w, y + h);
  ctx.lineTo(x + bl, y + h);
  if (bl) ctx.arcTo(x, y + h, x, y + h - bl, bl);
  else ctx.lineTo(x, y + h);
  ctx.lineTo(x, y + tl);
  if (tl) ctx.arcTo(x, y, x + tl, y, tl);
  else ctx.lineTo(x, y);
  ctx.closePath();
}

function blobPath(ctx, test, x0, y0, x1, y1, r, ox = 0, oy = 0) {
  const T = TILE;
  ctx.beginPath();
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      if (!test(x, y)) continue;
      const n = test(x, y - 1);
      const s = test(x, y + 1);
      const e = test(x + 1, y);
      const w = test(x - 1, y);
      roundRectPath(ctx, x * T + ox, y * T + oy, T, T, !n && !w ? r : 0, !n && !e ? r : 0, !s && !e ? r : 0, !s && !w ? r : 0);
    }
  }
}

function filletPath(ctx, test, x0, y0, x1, y1, r, ox = 0, oy = 0) {
  const T = TILE;
  ctx.beginPath();
  const fillet = (cx, cy, ax, ay, bx, by) => {
    ctx.moveTo(cx, cy);
    ctx.lineTo(ax, ay);
    ctx.arcTo(cx, cy, bx, by, r);
    ctx.closePath();
  };
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      if (test(x, y)) continue;
      const px = x * T + ox;
      const py = y * T + oy;
      const W = test(x - 1, y);
      const E = test(x + 1, y);
      const N = test(x, y - 1);
      const S = test(x, y + 1);
      if (W && N && test(x - 1, y - 1)) fillet(px, py, px + r, py, px, py + r);
      if (E && N && test(x + 1, y - 1)) fillet(px + T, py, px + T - r, py, px + T, py + r);
      if (E && S && test(x + 1, y + 1)) fillet(px + T, py + T, px + T - r, py + T, px + T, py + T - r);
      if (W && S && test(x - 1, y + 1)) fillet(px, py + T, px + r, py + T, px, py + T - r);
    }
  }
}

export class TerrainRenderer {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d');
    this.scale = 1;
    this.map = null;
  }

  build(map, quality = 'high') {
    this.map = map;
    const W = map.w * TILE;
    const H = map.h * TILE;
    const budget = quality === 'low' ? 2.4e6 : 7e6;
    this.scale = Math.min(2, Math.sqrt(budget / (W * H)));
    this.canvas.width = Math.ceil(W * this.scale);
    this.canvas.height = Math.ceil(H * this.scale);
    map.dirtyTiles.length = 0;
    this.drawRegion(0, 0, map.w, map.h);
  }

  /** Перерисовывает клетки, где исчезли деревья. */
  update() {
    const map = this.map;
    if (!map || !map.dirtyTiles.length) return;
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const i of map.dirtyTiles) {
      const x = i % map.w;
      const y = (i / map.w) | 0;
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
    map.dirtyTiles.length = 0;
    // Большие изменения рисуем частями, чтобы не перерисовывать всю карту.
    this.drawRegion(Math.max(0, x0 - 1), Math.max(0, y0 - 1), Math.min(map.w, x1 + 2), Math.min(map.h, y1 + 2));
  }

  drawRegion(rx0, ry0, rx1, ry1) {
    const map = this.map;
    const ctx = this.ctx;
    const T = TILE;
    const th = map.theme;
    const { w, h } = map;
    const x0 = Math.max(0, rx0 - 2);
    const y0 = Math.max(0, ry0 - 2);
    const x1 = Math.min(w, rx1 + 2);
    const y1 = Math.min(h, ry1 + 2);
    const cx = (x) => Math.max(0, Math.min(w - 1, x));
    const cy = (y) => Math.max(0, Math.min(h - 1, y));
    const ter = (x, y) => map.terrain[cy(y) * w + cx(x)];

    ctx.save();
    ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    ctx.beginPath();
    ctx.rect(rx0 * T, ry0 * T, (rx1 - rx0) * T, (ry1 - ry0) * T);
    ctx.clip();

    // Суша.
    ctx.fillStyle = th.land;
    ctx.fillRect(x0 * T, y0 * T, (x1 - x0) * T, (y1 - y0) * T);
    ctx.fillStyle = th.landDetail;
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const i = y * w + x;
        if (map.terrain[i] !== TERRAIN.LAND) continue;
        const hv = hashInt(i * 3 + 1);
        if (hv < 0.55) continue;
        const px = (x + 0.15 + hashInt(i * 5 + 2) * 0.7) * T;
        const py = (y + 0.15 + hashInt(i * 7 + 3) * 0.7) * T;
        ctx.globalAlpha = 0.55;
        ctx.beginPath();
        ctx.ellipse(px, py, T * 0.07, T * 0.035, hv * 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;

    // Заповедники.
    const isReserve = (x, y) => ter(x, y) === TERRAIN.RESERVE;
    blobPath(ctx, isReserve, x0, y0, x1, y1, T * 0.45);
    ctx.fillStyle = th.reserve;
    ctx.fill();
    ctx.save();
    ctx.setLineDash([T * 0.16, T * 0.12]);
    ctx.strokeStyle = th.reserveEdge;
    ctx.lineWidth = T * 0.06;
    ctx.stroke();
    ctx.restore();
    filletPath(ctx, isReserve, x0, y0, x1, y1, T * 0.45);
    ctx.fillStyle = th.reserve;
    ctx.fill();

    // Вода: песчаный берег, затем уровни глубины.
    const water = (x, y) => ter(x, y) === TERRAIN.WATER;
    ctx.lineJoin = 'round';
    blobPath(ctx, water, x0, y0, x1, y1, T * 0.45);
    ctx.strokeStyle = th.sand;
    ctx.lineWidth = T * 0.34;
    ctx.stroke();
    ctx.fillStyle = th.water[0];
    ctx.fill();
    filletPath(ctx, water, x0, y0, x1, y1, T * 0.45);
    ctx.lineWidth = T * 0.34;
    ctx.stroke();
    ctx.fill();
    const wd = map.waterDist;
    const depth = (k) => (x, y) => ter(x, y) === TERRAIN.WATER && wd[cy(y) * w + cx(x)] >= k;
    for (let k = 2; k <= 3; k++) {
      ctx.fillStyle = th.water[k - 1];
      blobPath(ctx, depth(k), x0, y0, x1, y1, T * 0.5);
      ctx.fill();
      filletPath(ctx, depth(k), x0, y0, x1, y1, T * 0.5);
      ctx.fill();
    }
    // Лёгкие блики на воде.
    ctx.strokeStyle = th.waterLine;
    ctx.lineWidth = T * 0.04;
    ctx.lineCap = 'round';
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const i = y * w + x;
        if (map.terrain[i] !== TERRAIN.WATER || wd[i] < 2 || hashInt(i * 11 + 7) < 0.82) continue;
        const px = (x + 0.3 + hashInt(i * 13) * 0.4) * T;
        const py = (y + 0.35 + hashInt(i * 17) * 0.3) * T;
        ctx.globalAlpha = 0.7;
        ctx.beginPath();
        ctx.moveTo(px - T * 0.14, py);
        ctx.quadraticCurveTo(px, py - T * 0.07, px + T * 0.14, py);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;

    // Горы — террасы по расстоянию до подножия.
    const md = map.mountainDist;
    const mountainLevel = (k) => (x, y) => ter(x, y) === TERRAIN.MOUNTAIN && md[cy(y) * w + cx(x)] >= k;
    const levels = th.mountain.length;
    for (let k = 1; k <= levels + 1; k++) {
      const test = mountainLevel(k);
      const r = T * (0.42 + k * 0.04);
      ctx.fillStyle = 'rgba(70,55,40,0.13)';
      blobPath(ctx, test, x0, y0, x1, y1, r, T * 0.05, T * 0.09);
      ctx.fill();
      filletPath(ctx, test, x0, y0, x1, y1, r, T * 0.05, T * 0.09);
      ctx.fill();
      ctx.fillStyle = k > levels ? th.snow : th.mountain[k - 1];
      blobPath(ctx, test, x0, y0, x1, y1, r);
      ctx.fill();
      filletPath(ctx, test, x0, y0, x1, y1, r);
      ctx.fill();
    }
    // Каменистая фактура.
    ctx.fillStyle = 'rgba(90,75,60,0.18)';
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const i = y * w + x;
        if (map.terrain[i] !== TERRAIN.MOUNTAIN || hashInt(i * 19 + 3) < 0.5) continue;
        ctx.beginPath();
        ctx.arc((x + 0.2 + hashInt(i * 23) * 0.6) * T, (y + 0.2 + hashInt(i * 29) * 0.6) * T, T * 0.035, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Деревья.
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const i = y * w + x;
        const n = map.trees[i];
        if (!n) continue;
        const reserve = map.terrain[i] === TERRAIN.RESERVE;
        for (let j = 0; j < n; j++) {
          const px = (x + 0.22 + hashInt(i * 31 + j * 7) * 0.56) * T;
          const py = (y + 0.22 + hashInt(i * 37 + j * 11 + 1) * 0.56) * T;
          const rad = T * (reserve ? 0.17 : 0.13) * (0.8 + hashInt(i * 41 + j) * 0.45);
          ctx.fillStyle = 'rgba(60,70,40,0.18)';
          ctx.beginPath();
          ctx.ellipse(px + rad * 0.35, py + rad * 0.5, rad, rad * 0.85, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = hashInt(i * 43 + j) > 0.5 ? th.tree[0] : th.tree[1];
          ctx.beginPath();
          ctx.arc(px, py, rad, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = 'rgba(255,255,255,0.18)';
          ctx.beginPath();
          ctx.arc(px - rad * 0.3, py - rad * 0.3, rad * 0.45, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    ctx.restore();
  }

  /** Маленькое превью карты для экрана выбора. */
  static preview(map, width, height) {
    const r = new TerrainRenderer();
    r.map = map;
    const W = map.w * TILE;
    const H = map.h * TILE;
    r.scale = Math.min(width / W, height / H);
    r.canvas.width = Math.ceil(W * r.scale);
    r.canvas.height = Math.ceil(H * r.scale);
    r.drawRegion(0, 0, map.w, map.h);
    return r.canvas;
  }
}
