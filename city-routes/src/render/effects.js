// Короткоживущие визуальные эффекты: всплывающие очки, волны, облачка.
import { TILE } from '../config.js';
import { clamp, easeOutCubic, TAU } from '../utils/math.js';

export class Effects {
  constructor() {
    this.items = [];
  }

  floatText(x, y, text, color = '#2B2F36', size = 0.34) {
    this.items.push({ type: 'text', x, y, text, color, size, t: 0, life: 1.2 });
  }

  ripple(x, y, color, radius = 1.2) {
    this.items.push({ type: 'ripple', x, y, color, radius, t: 0, life: 0.9 });
  }

  poof(x, y, color) {
    const parts = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU + Math.random() * 0.5;
      parts.push({ a, s: 0.25 + Math.random() * 0.25 });
    }
    this.items.push({ type: 'poof', x, y, color, parts, t: 0, life: 0.6 });
  }

  update(dt) {
    for (const it of this.items) it.t += dt;
    if (this.items.length) this.items = this.items.filter((it) => it.t < it.life);
    if (this.items.length > 200) this.items.splice(0, this.items.length - 200);
  }

  draw(ctx) {
    const T = TILE;
    for (const it of this.items) {
      const k = clamp(it.t / it.life, 0, 1);
      if (it.type === 'text') {
        ctx.globalAlpha = 1 - Math.pow(k, 2);
        ctx.font = `800 ${Math.round(T * it.size)}px system-ui, -apple-system, Segoe UI, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const y = (it.y - easeOutCubic(k) * 0.7) * T;
        ctx.lineWidth = T * 0.09;
        ctx.strokeStyle = 'rgba(255,255,255,0.9)';
        ctx.strokeText(it.text, it.x * T, y);
        ctx.fillStyle = it.color;
        ctx.fillText(it.text, it.x * T, y);
      } else if (it.type === 'ripple') {
        ctx.globalAlpha = (1 - k) * 0.7;
        ctx.strokeStyle = it.color;
        ctx.lineWidth = T * 0.08 * (1 - k) + 1;
        ctx.beginPath();
        ctx.arc(it.x * T, it.y * T, it.radius * T * easeOutCubic(k), 0, TAU);
        ctx.stroke();
      } else if (it.type === 'poof') {
        ctx.globalAlpha = 1 - k;
        ctx.fillStyle = it.color;
        for (const p of it.parts) {
          const d = p.s * easeOutCubic(k);
          ctx.beginPath();
          ctx.arc((it.x + Math.cos(p.a) * d) * T, (it.y + Math.sin(p.a) * d) * T, T * 0.07 * (1 - k * 0.6), 0, TAU);
          ctx.fill();
        }
      }
    }
    ctx.globalAlpha = 1;
  }
}
