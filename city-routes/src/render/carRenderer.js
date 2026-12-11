// Отрисовка машин: корпус, лобовое стекло, стоп-сигналы, тень.
import { TILE, SIM, PALETTE } from '../config.js';

function roundRectPath(x, y, w, h, r) {
  const p = new Path2D();
  p.moveTo(x + r, y);
  p.arcTo(x + w, y, x + w, y + h, r);
  p.arcTo(x + w, y + h, x, y + h, r);
  p.arcTo(x, y + h, x, y, r);
  p.arcTo(x, y, x + w, y, r);
  p.closePath();
  return p;
}

export class CarRenderer {
  constructor() {
    const T = TILE;
    const L = SIM.carLength * T;
    const W = SIM.carWidth * T;
    this.body = roundRectPath(-L / 2, -W / 2, L, W, W * 0.35);
    this.shadow = roundRectPath(-L / 2 + T * 0.03, -W / 2 + T * 0.05, L, W, W * 0.35);
    this.glass = roundRectPath(L * 0.02, -W * 0.36, L * 0.26, W * 0.72, W * 0.15);
    this.roof = roundRectPath(-L * 0.3, -W * 0.34, L * 0.3, W * 0.68, W * 0.15);
    this.L = L;
    this.W = W;
  }

  /**
   * base: матрица мира [k, ox, oy] — масштаб и смещение.
   * elevated: true — только машины на эстакадах, false — только наземные.
   */
  draw(ctx, cars, base, view, elevated = false) {
    const T = TILE;
    const [k, ox, oy] = base;
    const L = this.L;
    const W = this.W;
    const x0 = view.x0 - 1;
    const x1 = view.x1 + 1;
    const y0 = view.y0 - 1;
    const y1 = view.y1 + 1;
    for (const car of cars) {
      if (!car.lane || !!car.elevated !== elevated) continue;
      if (car.x < x0 || car.x > x1 || car.y < y0 || car.y > y1) continue;
      const cos = Math.cos(car.angle);
      const sin = Math.sin(car.angle);
      const px = car.x * T;
      const py = car.y * T;
      ctx.setTransform(k * cos, k * sin, -k * sin, k * cos, ox + k * px, oy + k * py);
      const p = PALETTE[car.color];
      ctx.globalAlpha = car.inTunnel ? 0.22 : 1;
      if (!car.inTunnel) {
        ctx.fillStyle = 'rgba(30,25,20,0.22)';
        ctx.fill(this.shadow);
      }
      ctx.fillStyle = p.main;
      ctx.fill(this.body);
      ctx.fillStyle = p.light;
      ctx.fill(this.glass);
      ctx.fillStyle = p.dark;
      ctx.globalAlpha *= 0.35;
      ctx.fill(this.roof);
      ctx.globalAlpha = car.inTunnel ? 0.22 : 1;
      if (car.braking && !car.inTunnel) {
        ctx.fillStyle = '#FF5A47';
        ctx.fillRect(-L / 2 - T * 0.005, -W * 0.42, T * 0.03, W * 0.22);
        ctx.fillRect(-L / 2 - T * 0.005, W * 0.2, T * 0.03, W * 0.22);
      }
    }
    ctx.globalAlpha = 1;
  }
}
