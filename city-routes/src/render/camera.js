// Камера: масштаб, перемещение, плавные переходы и ограничение границами карты.
import { clamp, lerp, easeInOutSine } from '../utils/math.js';

export class Camera {
  constructor() {
    this.x = 0; // центр обзора в мировых пикселях
    this.y = 0;
    this.zoom = 1;
    this.viewW = 1;
    this.viewH = 1;
    this.minZoom = 0.2;
    this.maxZoom = 3;
    this.worldW = 1;
    this.worldH = 1;
    this.anim = null;
    this.margin = 120;
  }

  setViewport(w, h) {
    this.viewW = Math.max(1, w);
    this.viewH = Math.max(1, h);
    this.updateZoomLimits();
    this.clamp();
  }

  setWorld(w, h) {
    this.worldW = w;
    this.worldH = h;
    this.updateZoomLimits();
  }

  updateZoomLimits() {
    const fit = Math.min(this.viewW / this.worldW, this.viewH / this.worldH);
    this.minZoom = Math.max(0.08, fit * 0.9);
    this.maxZoom = Math.max(this.minZoom * 1.5, 2.8);
    this.zoom = clamp(this.zoom, this.minZoom, this.maxZoom);
  }

  screenToWorld(sx, sy) {
    return {
      x: (sx - this.viewW / 2) / this.zoom + this.x,
      y: (sy - this.viewH / 2) / this.zoom + this.y,
    };
  }

  worldToScreen(wx, wy) {
    return {
      x: (wx - this.x) * this.zoom + this.viewW / 2,
      y: (wy - this.y) * this.zoom + this.viewH / 2,
    };
  }

  zoomAt(factor, sx, sy) {
    this.anim = null;
    const before = this.screenToWorld(sx, sy);
    this.zoom = clamp(this.zoom * factor, this.minZoom, this.maxZoom);
    const after = this.screenToWorld(sx, sy);
    this.x += before.x - after.x;
    this.y += before.y - after.y;
    this.clamp();
  }

  pan(dx, dy) {
    this.anim = null;
    this.x -= dx / this.zoom;
    this.y -= dy / this.zoom;
    this.clamp();
  }

  clamp() {
    const halfW = this.viewW / (2 * this.zoom);
    const halfH = this.viewH / (2 * this.zoom);
    const m = this.margin;
    if (this.worldW + 2 * m <= 2 * halfW) this.x = this.worldW / 2;
    else this.x = clamp(this.x, halfW - m, this.worldW - halfW + m);
    if (this.worldH + 2 * m <= 2 * halfH) this.y = this.worldH / 2;
    else this.y = clamp(this.y, halfH - m, this.worldH - halfH + m);
  }

  /** Масштаб, при котором прямоугольник целиком помещается в экран. */
  fitZoom(w, h, padding = 40) {
    return clamp(Math.min((this.viewW - padding * 2) / w, (this.viewH - padding * 2) / h), this.minZoom, this.maxZoom);
  }

  /** Плавно перевести камеру к точке. */
  focusOn(x, y, zoom = this.zoom, duration = 0.8) {
    this.anim = {
      fx: this.x, fy: this.y, fz: this.zoom,
      tx: x, ty: y, tz: clamp(zoom, this.minZoom, this.maxZoom),
      t: 0, dur: duration,
    };
  }

  jumpTo(x, y, zoom = this.zoom) {
    this.anim = null;
    this.zoom = clamp(zoom, this.minZoom, this.maxZoom);
    this.x = x;
    this.y = y;
    this.clamp();
  }

  update(dt) {
    const a = this.anim;
    if (!a) return;
    a.t += dt;
    const k = easeInOutSine(clamp(a.t / a.dur, 0, 1));
    this.zoom = lerp(a.fz, a.tz, k);
    this.x = lerp(a.fx, a.tx, k);
    this.y = lerp(a.fy, a.ty, k);
    this.clamp();
    if (a.t >= a.dur) this.anim = null;
  }
}
