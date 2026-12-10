// Отрисовка рельефа в закэшированный offscreen-холст.
// Берега и горы рисуются «каплями»: выпуклые углы скругляются,
// вогнутые заполняются галтелями — получаются мягкие природные контуры.
import { TILE, TERRAIN } from '../config.js';
import { hashInt } from '../utils/rng.js';

// Природные контуры строятся по сглаженному полю принадлежности клеток:
// бинарная маска -> мягкое размытие -> интерполяция на мелкую сетку ->
// marching squares. Берега получаются плавными, без «лесенки» по клеткам.
const SUB = 4;
const ISO = 0.5;

/** Поле для области [x0,x1)×[y0,y1) (в клетках) по предикату test(x, y). */
function sampleField(test, x0, y0, x1, y1) {
  const gx0 = x0 - 1;
  const gy0 = y0 - 1;
  const gw = x1 - x0 + 2;
  const gh = y1 - y0 + 2;
  const rw = gw + 2;
  const raw = new Uint8Array(rw * (gh + 2));
  for (let j = 0; j < gh + 2; j++) {
    for (let i = 0; i < rw; i++) raw[j * rw + i] = test(gx0 - 1 + i, gy0 - 1 + j) ? 1 : 0;
  }
  const F = new Float32Array(gw * gh);
  for (let j = 0; j < gh; j++) {
    for (let i = 0; i < gw; i++) {
      const k = (j + 1) * rw + (i + 1);
      const orth = raw[k - 1] + raw[k + 1] + raw[k - rw] + raw[k + rw];
      const diag = raw[k - rw - 1] + raw[k - rw + 1] + raw[k + rw - 1] + raw[k + rw + 1];
      F[j * gw + i] = raw[k] * 0.6 + orth * 0.075 + diag * 0.025;
    }
  }
  const sw = (gw - 1) * SUB + 1;
  const sh = (gh - 1) * SUB + 1;
  const S = new Float32Array(sw * sh);
  let any = false;
  for (let sj = 0; sj < sh; sj++) {
    const fy = sj / SUB;
    const iy = Math.min(gh - 2, Math.floor(fy));
    let ty = fy - iy;
    ty = ty * ty * (3 - 2 * ty);
    for (let si = 0; si < sw; si++) {
      const fx = si / SUB;
      const ix = Math.min(gw - 2, Math.floor(fx));
      let tx = fx - ix;
      tx = tx * tx * (3 - 2 * tx);
      const a = F[iy * gw + ix];
      const b = F[iy * gw + ix + 1];
      const c = F[(iy + 1) * gw + ix];
      const d = F[(iy + 1) * gw + ix + 1];
      const v = (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty;
      S[sj * sw + si] = v;
      if (v >= ISO) any = true;
    }
  }
  return { S, sw, sh, ox: (gx0 + 0.5) * TILE, oy: (gy0 + 0.5) * TILE, step: TILE / SUB, any };
}

const PX = new Float32Array(8);
const PY = new Float32Array(8);
const PE = new Uint8Array(8);

/** Строит путь фигуры (fill) или только её контура (stroke). */
function fieldPath(ctx, fld, dx = 0, dy = 0, strokeOnly = false) {
  ctx.beginPath();
  if (!fld.any) return;
  const { S, sw, sh, step } = fld;
  const ox = fld.ox + dx;
  const oy = fld.oy + dy;
  for (let j = 0; j < sh - 1; j++) {
    let run = -1;
    const y = oy + j * step;
    for (let i = 0; i < sw - 1; i++) {
      const a = S[j * sw + i];
      const b = S[j * sw + i + 1];
      const c = S[(j + 1) * sw + i + 1];
      const d = S[(j + 1) * sw + i];
      const ia = a >= ISO;
      const ib = b >= ISO;
      const ic = c >= ISO;
      const id = d >= ISO;
      if (ia && ib && ic && id) {
        if (!strokeOnly && run < 0) run = i;
        continue;
      }
      if (run >= 0) {
        ctx.rect(ox + run * step, y, (i - run) * step, step);
        run = -1;
      }
      if (!ia && !ib && !ic && !id) continue;
      const x = ox + i * step;
      // Обход: углы TL, TR, BR, BL и точки пересечения на рёбрах между ними.
      const cv = [a, b, c, d];
      const cin = [ia, ib, ic, id];
      const cxs = [x, x + step, x + step, x];
      const cys = [y, y, y + step, y + step];
      let n = 0;
      for (let k = 0; k < 4; k++) {
        if (cin[k]) {
          PX[n] = cxs[k];
          PY[n] = cys[k];
          PE[n++] = 0;
        }
        const k2 = (k + 1) & 3;
        if (cin[k] !== cin[k2]) {
          const t = (ISO - cv[k]) / (cv[k2] - cv[k]);
          PX[n] = cxs[k] + (cxs[k2] - cxs[k]) * t;
          PY[n] = cys[k] + (cys[k2] - cys[k]) * t;
          PE[n++] = 1;
        }
      }
      if (strokeOnly) {
        for (let k = 0; k < n; k++) {
          const k2 = (k + 1) % n;
          if (PE[k] && PE[k2]) {
            ctx.moveTo(PX[k], PY[k]);
            ctx.lineTo(PX[k2], PY[k2]);
          }
        }
      } else {
        ctx.moveTo(PX[0], PY[0]);
        for (let k = 1; k < n; k++) ctx.lineTo(PX[k], PY[k]);
        ctx.closePath();
      }
    }
    if (run >= 0) ctx.rect(ox + run * step, y, (sw - 1 - run) * step, step);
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
    const reserveF = sampleField((x, y) => ter(x, y) === TERRAIN.RESERVE, x0, y0, x1, y1);
    if (reserveF.any) {
      fieldPath(ctx, reserveF);
      ctx.fillStyle = th.reserve;
      ctx.fill();
      fieldPath(ctx, reserveF, 0, 0, true);
      ctx.save();
      ctx.setLineDash([T * 0.16, T * 0.12]);
      ctx.strokeStyle = th.reserveEdge;
      ctx.lineWidth = T * 0.06;
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.restore();
    }

    // Вода: песчаный берег, затем уровни глубины.
    const wd = map.waterDist;
    const waterF = sampleField((x, y) => ter(x, y) === TERRAIN.WATER, x0, y0, x1, y1);
    if (waterF.any) {
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      fieldPath(ctx, waterF, 0, 0, true);
      ctx.strokeStyle = th.sand;
      ctx.lineWidth = T * 0.3;
      ctx.stroke();
      fieldPath(ctx, waterF);
      ctx.fillStyle = th.water[0];
      ctx.fill();
      for (let k = 2; k <= 3; k++) {
        const f = sampleField((x, y) => ter(x, y) === TERRAIN.WATER && wd[cy(y) * w + cx(x)] >= k, x0, y0, x1, y1);
        if (!f.any) continue;
        fieldPath(ctx, f);
        ctx.fillStyle = th.water[k - 1];
        ctx.fill();
      }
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
    const levels = th.mountain.length;
    for (let k = 1; k <= levels + 1; k++) {
      const f = sampleField((x, y) => ter(x, y) === TERRAIN.MOUNTAIN && md[cy(y) * w + cx(x)] >= k, x0, y0, x1, y1);
      if (!f.any) break;
      fieldPath(ctx, f, T * 0.05, T * 0.09);
      ctx.fillStyle = 'rgba(70,55,40,0.13)';
      ctx.fill();
      fieldPath(ctx, f);
      ctx.fillStyle = k > levels ? th.snow : th.mountain[k - 1];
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
