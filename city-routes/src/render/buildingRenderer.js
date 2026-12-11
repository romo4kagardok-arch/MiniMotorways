// Отрисовка зданий: дома с двускатной крышей и пять типов объектов
// назначения с собственными силуэтами, парковкой, заказами и таймером перегрузки.
import { TILE, PALETTE } from '../config.js';
import { easeOutBack, clamp, TAU, mixColor } from '../utils/math.js';

function rr(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

const shadeCache = new Map();
function shade(hex, t, to = '#1d1f26') {
  const key = `${hex}|${t}|${to}`;
  let v = shadeCache.get(key);
  if (!v) {
    v = mixColor(hex, to, t);
    shadeCache.set(key, v);
  }
  return v;
}

/** Поворот, при котором дверь смотрит «вниз» (+y) в локальной системе. */
const doorRotation = (d) => (d * Math.PI) / 4 - Math.PI / 2;

export class BuildingRenderer {
  draw(ctx, game, view, time) {
    const T = TILE;
    for (const b of game.buildings.list) {
      if (b.x + b.w < view.x0 - 1 || b.x > view.x1 + 1 || b.y + b.h < view.y0 - 2 || b.y > view.y1 + 1) continue;
      const age = time - b.spawnRealTime;
      const s = age < 0.6 ? Math.max(0.01, easeOutBack(clamp(age / 0.6, 0, 1))) : 1;
      if (b.kind === 'house') {
        const rot = game.builder && game.builder.mode === 'build' ? game.builder.rot : null;
        this.drawHouse(ctx, b, s, T, this.houseAngle(b, rot && rot.house === b ? rot.dir : b.doorDir, time));
      }
      else this.drawDestination(ctx, b, s, T, time, game);
    }
    for (const d of game.buildings.destinations) {
      if (d.x + d.w < view.x0 - 2 || d.x > view.x1 + 2 || d.y + d.h < view.y0 - 2 || d.y > view.y1 + 2) continue;
      this.drawPins(ctx, d, T, time, game.difficulty);
    }
  }

  /** Угол дома с плавным доворотом к нужному направлению подъезда. */
  houseAngle(h, dir, time) {
    const target = doorRotation(dir);
    if (h._ang === undefined || !(time >= h._angT)) {
      h._ang = target;
      h._angT = time;
      return target;
    }
    const dt = Math.min(0.1, time - h._angT);
    h._angT = time;
    const diff = Math.atan2(Math.sin(target - h._ang), Math.cos(target - h._ang));
    h._ang = Math.abs(diff) < 0.003 ? target : h._ang + diff * Math.min(1, dt * 16);
    return h._ang;
  }

  drawHouse(ctx, h, s, T, angle) {
    const p = PALETTE[h.color];
    const cx = (h.x + 0.5) * T;
    const cy = (h.y + 0.5) * T;
    const size = 0.62 * T;
    const half = size / 2;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(s, s);
    ctx.fillStyle = 'rgba(40,30,20,0.2)';
    rr(ctx, -half + T * 0.05, -half + T * 0.09, size, size, T * 0.1);
    ctx.fill();
    ctx.rotate(angle);
    // Основание.
    ctx.fillStyle = p.dark;
    rr(ctx, -half, -half, size, size, T * 0.1);
    ctx.fill();
    // Скаты крыши.
    ctx.fillStyle = p.main;
    rr(ctx, -half + T * 0.035, -half + T * 0.03, size - T * 0.07, half - T * 0.03, T * 0.07);
    ctx.fill();
    ctx.fillStyle = shade(p.main, 0.12, '#ffffff');
    rr(ctx, -half + T * 0.035, 0, size - T * 0.07, half - T * 0.05, T * 0.07);
    ctx.fill();
    ctx.strokeStyle = shade(p.main, 0.45, '#ffffff');
    ctx.lineWidth = T * 0.025;
    ctx.beginPath();
    ctx.moveTo(-half + T * 0.08, 0);
    ctx.lineTo(half - T * 0.08, 0);
    ctx.stroke();
    // Труба.
    ctx.fillStyle = p.dark;
    ctx.fillRect(-half * 0.55, -half * 0.68, T * 0.08, T * 0.08);
    // Дверь.
    ctx.fillStyle = '#F4EFE6';
    rr(ctx, -T * 0.07, half - T * 0.045, T * 0.14, T * 0.07, T * 0.02);
    ctx.fill();
    // Машины дома.
    for (let k = 0; k < h.carsTotal; k++) {
      const x = (k - (h.carsTotal - 1) / 2) * T * 0.17;
      ctx.beginPath();
      ctx.arc(x, half * 0.45, T * 0.045, 0, TAU);
      if (k < h.idle) {
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
      } else {
        ctx.strokeStyle = 'rgba(255,255,255,0.7)';
        ctx.lineWidth = T * 0.018;
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  drawDestination(ctx, d, s, T, time, game) {
    const p = PALETTE[d.color];
    const cx = (d.x + 1) * T;
    const cy = (d.y + 1) * T;
    const inset = T * 0.08;
    const half = T - inset;
    const overload = d.overload > 0 ? clamp(d.overload / game.difficulty.overloadTime, 0, 1) : 0;
    const pulse = overload > 0 ? 1 + Math.sin(time * (6 + overload * 8)) * 0.02 * (0.5 + overload) : 1;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(s * pulse, s * pulse);
    ctx.fillStyle = 'rgba(40,30,20,0.2)';
    rr(ctx, -half + T * 0.07, -half + T * 0.12, half * 2, half * 2, T * 0.16);
    ctx.fill();
    ctx.rotate(doorRotation(d.doorDir));

    // Площадка с парковкой у фасада.
    ctx.fillStyle = '#E9E4D9';
    rr(ctx, -half, -half, half * 2, half * 2, T * 0.16);
    ctx.fill();
    const lotTop = T * 0.28;
    ctx.strokeStyle = 'rgba(120,110,95,0.35)';
    ctx.lineWidth = T * 0.02;
    const slots = d.slots;
    const slotW = (half * 2 - T * 0.12) / slots;
    for (let k = 1; k < slots; k++) {
      const x = -half + T * 0.06 + k * slotW;
      ctx.beginPath();
      ctx.moveTo(x, lotTop + T * 0.08);
      ctx.lineTo(x, half - T * 0.12);
      ctx.stroke();
    }
    for (let k = 0; k < Math.min(slots, d.parked.length); k++) {
      const x = -half + T * 0.06 + (k + 0.5) * slotW;
      const car = d.parked[k].car;
      const cp = PALETTE[car.color];
      ctx.fillStyle = cp.main;
      rr(ctx, x - T * 0.075, lotTop + T * 0.12, T * 0.15, T * 0.27, T * 0.04);
      ctx.fill();
      ctx.fillStyle = cp.light;
      ctx.fillRect(x - T * 0.055, lotTop + T * 0.15, T * 0.11, T * 0.07);
    }

    // Корпус здания.
    const bx = -half;
    const by = -half;
    const bw = half * 2;
    const bh = lotTop + half;
    ctx.fillStyle = p.dark;
    rr(ctx, bx, by, bw, bh, T * 0.16);
    ctx.fill();
    ctx.fillStyle = p.main;
    rr(ctx, bx + T * 0.05, by + T * 0.04, bw - T * 0.1, bh - T * 0.1, T * 0.12);
    ctx.fill();
    this.drawRoofDetail(ctx, d.color, bx, by, bw, bh, T, p);
    ctx.restore();
  }

  drawRoofDetail(ctx, type, bx, by, bw, bh, T, p) {
    const mx = bx + bw / 2;
    const my = by + bh / 2 - T * 0.02;
    const light = shade(p.main, 0.55, '#ffffff');
    ctx.fillStyle = light;
    ctx.strokeStyle = light;
    switch (type) {
      case 0: { // Офисы — сетка окон.
        const cols = 4;
        const rows = 2;
        const ww = T * 0.22;
        const wh = T * 0.2;
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const x = mx + (c - (cols - 1) / 2) * T * 0.34 - ww / 2;
            const y = my + (r - (rows - 1) / 2) * T * 0.34 - wh / 2;
            rr(ctx, x, y, ww, wh, T * 0.04);
            ctx.fill();
          }
        }
        break;
      }
      case 1: { // Торговля — полосатый навес и вывеска.
        const n = 7;
        const aw = (bw - T * 0.16) / n;
        for (let k = 0; k < n; k++) {
          ctx.fillStyle = k % 2 ? '#FFFFFF' : shade(p.main, 0.2);
          ctx.fillRect(bx + T * 0.08 + k * aw, by + bh - T * 0.24, aw, T * 0.16);
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(mx, my - T * 0.12, T * 0.26, 0, TAU);
        ctx.fill();
        ctx.fillStyle = p.main;
        rr(ctx, mx - T * 0.12, my - T * 0.17, T * 0.24, T * 0.2, T * 0.04);
        ctx.fill();
        ctx.strokeStyle = p.main;
        ctx.lineWidth = T * 0.035;
        ctx.beginPath();
        ctx.arc(mx, my - T * 0.17, T * 0.07, Math.PI, 0);
        ctx.stroke();
        break;
      }
      case 2: { // Общественные — крест в круге.
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(mx, my, T * 0.34, 0, TAU);
        ctx.fill();
        ctx.fillStyle = p.main;
        ctx.fillRect(mx - T * 0.07, my - T * 0.22, T * 0.14, T * 0.44);
        ctx.fillRect(mx - T * 0.22, my - T * 0.07, T * 0.44, T * 0.14);
        break;
      }
      case 3: { // Спецобъекты — стадион.
        ctx.fillStyle = light;
        rr(ctx, mx - T * 0.68, my - T * 0.36, T * 1.36, T * 0.72, T * 0.36);
        ctx.fill();
        ctx.fillStyle = shade(p.main, 0.15);
        rr(ctx, mx - T * 0.5, my - T * 0.22, T * 1.0, T * 0.44, T * 0.22);
        ctx.fill();
        ctx.strokeStyle = light;
        ctx.lineWidth = T * 0.025;
        ctx.beginPath();
        ctx.moveTo(mx, my - T * 0.22);
        ctx.lineTo(mx, my + T * 0.22);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(mx, my, T * 0.09, 0, TAU);
        ctx.stroke();
        break;
      }
      default: { // Культура — купол и арки.
        ctx.fillStyle = '#FFFFFF';
        for (let k = -1; k <= 1; k++) {
          ctx.beginPath();
          ctx.arc(mx + k * T * 0.42, by + bh - T * 0.1, T * 0.15, Math.PI, 0);
          ctx.fill();
        }
        ctx.fillStyle = light;
        ctx.beginPath();
        ctx.arc(mx, my - T * 0.12, T * 0.3, 0, TAU);
        ctx.fill();
        ctx.fillStyle = shade(p.main, 0.1);
        ctx.beginPath();
        ctx.arc(mx, my - T * 0.12, T * 0.16, 0, TAU);
        ctx.fill();
        break;
      }
    }
  }

  drawPins(ctx, d, T, time, diff) {
    const p = PALETTE[d.color];
    const cx = (d.x + 1) * T;
    const cy = (d.y + 1) * T;
    const max = diff.overloadPins;
    const n = d.pins.length;
    const overloaded = n >= max;
    // Таймер перегрузки — кольцо вокруг здания.
    if (d.overload > 0) {
      const k = clamp(d.overload / diff.overloadTime, 0, 1);
      const R = T * 1.32;
      ctx.lineWidth = T * 0.12;
      ctx.strokeStyle = 'rgba(40,40,50,0.12)';
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, TAU);
      ctx.stroke();
      ctx.strokeStyle = k > 0.6 ? '#E8523C' : '#F2A93B';
      if (k > 0.6) ctx.globalAlpha = 0.75 + 0.25 * Math.sin(time * 10);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(cx, cy, R, -Math.PI / 2, -Math.PI / 2 + TAU * k);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    if (!n) return;
    const shown = Math.min(n, max);
    const r = T * 0.12;
    const gap = T * 0.28;
    const rowY = d.y * T - T * 0.18;
    const startX = cx - ((shown - 1) * gap) / 2;
    // Подложка.
    ctx.fillStyle = overloaded ? 'rgba(232,82,60,0.9)' : 'rgba(255,255,255,0.92)';
    rr(ctx, startX - r - T * 0.08, rowY - r - T * 0.07, (shown - 1) * gap + 2 * r + T * 0.16 + (n > max ? T * 0.36 : 0), 2 * r + T * 0.14, r + T * 0.07);
    ctx.fill();
    for (let k = 0; k < shown; k++) {
      const pin = d.pins[k];
      const age = time - (pin.realT ?? -10);
      const sc = age < 0.35 ? easeOutBack(clamp(age / 0.35, 0, 1)) : 1;
      const x = startX + k * gap;
      ctx.beginPath();
      ctx.arc(x, rowY, r * Math.max(0.01, sc), 0, TAU);
      if (pin.car) {
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
        ctx.strokeStyle = p.main;
        ctx.lineWidth = T * 0.045;
        ctx.stroke();
      } else {
        ctx.fillStyle = overloaded ? '#FFFFFF' : p.main;
        ctx.fill();
      }
    }
    if (n > max) {
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `700 ${Math.round(T * 0.26)}px system-ui, sans-serif`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(`+${n - max}`, startX + (shown - 1) * gap + r + T * 0.04, rowY + 1);
    }
  }
}
