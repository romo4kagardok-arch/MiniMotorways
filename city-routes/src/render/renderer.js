// Главный рендерер мира: собирает слои (рельеф, дороги, машины, здания,
// эффекты, интерфейс поверх карты) и управляет холстом и камерой.
import { TILE, PALETTE } from '../config.js';
import { Camera } from './camera.js';
import { TerrainRenderer } from './terrainRenderer.js';
import { BuildingRenderer } from './buildingRenderer.js';
import { CarRenderer } from './carRenderer.js';
import { RoadRenderer } from '../roads/roadRenderer.js';
import { clamp, TAU, lerp } from '../utils/math.js';

export class Renderer {
  constructor(canvas, settings) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.settings = settings;
    this.camera = new Camera();
    this.terrain = new TerrainRenderer();
    this.roadRenderer = new RoadRenderer();
    this.buildingRenderer = new BuildingRenderer();
    this.carRenderer = new CarRenderer();
    this.map = null;
    this.dpr = 1;
    this.cssW = 1;
    this.cssH = 1;
    this.alertHits = [];
    this.activeAnim = null;
    this.resize();
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    this.cssW = Math.max(1, Math.round(rect.width || window.innerWidth));
    this.cssH = Math.max(1, Math.round(rect.height || window.innerHeight));
    const maxDpr = this.settings.quality === 'low' ? 1.25 : 2.5;
    this.dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
    this.canvas.width = Math.round(this.cssW * this.dpr);
    this.canvas.height = Math.round(this.cssH * this.dpr);
    this.camera.setViewport(this.cssW, this.cssH);
  }

  setMap(map) {
    this.map = map;
    this.terrain.build(map, this.settings.quality);
    this.roadRenderer.cacheVersion = -1;
    this.camera.setWorld(map.w * TILE, map.h * TILE);
    this.shownActive = { ...map.active };
  }

  rebuildTerrain() {
    if (this.map) this.terrain.build(this.map, this.settings.quality);
  }

  visibleTiles() {
    const cam = this.camera;
    const tl = cam.screenToWorld(0, 0);
    const br = cam.screenToWorld(this.cssW, this.cssH);
    const map = this.map;
    return {
      x0: clamp(Math.floor(tl.x / TILE) - 1, 0, map.w),
      y0: clamp(Math.floor(tl.y / TILE) - 1, 0, map.h),
      x1: clamp(Math.ceil(br.x / TILE) + 1, 0, map.w),
      y1: clamp(Math.ceil(br.y / TILE) + 1, 0, map.h),
    };
  }

  render(game, opts = {}) {
    const ctx = this.ctx;
    const map = game.map;
    if (this.map !== map) this.setMap(map);
    const cam = this.camera;
    const dpr = this.dpr;
    const time = game.clock;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = map.theme.bg;
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

    const k = cam.zoom * dpr;
    const ox = (this.cssW / 2 - cam.x * cam.zoom) * dpr;
    const oy = (this.cssH / 2 - cam.y * cam.zoom) * dpr;
    ctx.setTransform(k, 0, 0, k, ox, oy);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    this.terrain.update();
    const W = map.w * TILE;
    const H = map.h * TILE;
    ctx.drawImage(this.terrain.canvas, 0, 0, this.terrain.canvas.width, this.terrain.canvas.height, 0, 0, W, H);

    const view = this.visibleTiles();
    const tool = opts.tool || null;
    const building = game.builder && game.builder.active;
    const gridMode = this.settings.grid;
    if (gridMode === 'always' || (gridMode === 'auto' && (building || (tool && tool !== 'pan' && opts.hover)))) {
      this.drawGrid(ctx, map, view, cam.zoom);
    }

    this.roadRenderer.draw(ctx, game, view, time, this.settings);
    if (game.builder) this.roadRenderer.drawPreview(ctx, game, time);
    if (tool && game.builder) this.roadRenderer.drawToolHints(ctx, game, tool, view, time);

    this.carRenderer.draw(ctx, game.traffic.cars, [k, ox, oy], view, false);
    ctx.setTransform(k, 0, 0, k, ox, oy);

    this.buildingRenderer.draw(ctx, game, view, time);
    // Шоссе и машины на них — над зданиями и обычными дорогами.
    if (game.roads.highways.size) {
      this.roadRenderer.drawHighways(ctx, game, view, time, this.settings);
      this.carRenderer.draw(ctx, game.traffic.cars, [k, ox, oy], view, true);
      ctx.setTransform(k, 0, 0, k, ox, oy);
    }
    if (game.builder) this.roadRenderer.drawHighwayPreview(ctx, game, time);
    if (game.builder) this.buildingRenderer.drawPlacement(ctx, game, time, tool);
    this.drawFog(ctx, map, opts.dt || 0);
    game.effects.draw(ctx);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!opts.demo) this.drawAlerts(ctx, game, time);
  }

  drawGrid(ctx, map, view, zoom) {
    if (zoom < 0.42) return;
    const T = TILE;
    const a = map.active;
    ctx.fillStyle = 'rgba(60,64,72,0.22)';
    const r = Math.max(1.1, 1.6 / zoom);
    for (let y = Math.max(view.y0, a.y0); y <= Math.min(view.y1, a.y1); y++) {
      for (let x = Math.max(view.x0, a.x0); x <= Math.min(view.x1, a.x1); x++) {
        ctx.fillRect(x * T - r / 2, y * T - r / 2, r, r);
      }
    }
  }

  drawFog(ctx, map, dt) {
    const T = TILE;
    const target = map.active;
    const s = this.shownActive || { ...target };
    const f = dt > 0 ? 1 - Math.pow(0.04, dt) : 1;
    for (const key of ['x0', 'y0', 'x1', 'y1']) {
      s[key] = Math.abs(s[key] - target[key]) < 0.01 ? target[key] : lerp(s[key], target[key], f);
    }
    this.shownActive = s;
    const W = map.w * T;
    const H = map.h * T;
    if (s.x0 <= 0.01 && s.y0 <= 0.01 && s.x1 >= map.w - 0.01 && s.y1 >= map.h - 0.01) return;
    const ax0 = s.x0 * T;
    const ay0 = s.y0 * T;
    const ax1 = s.x1 * T;
    const ay1 = s.y1 * T;
    ctx.fillStyle = map.theme.fog;
    ctx.beginPath();
    ctx.rect(-T * 4, -T * 4, W + T * 8, H + T * 8);
    ctx.moveTo(ax0, ay0);
    ctx.lineTo(ax0, ay1);
    ctx.lineTo(ax1, ay1);
    ctx.lineTo(ax1, ay0);
    ctx.closePath();
    ctx.fill('evenodd');
    ctx.save();
    ctx.setLineDash([T * 0.25, T * 0.18]);
    ctx.strokeStyle = 'rgba(80,80,90,0.28)';
    ctx.lineWidth = T * 0.05;
    ctx.strokeRect(ax0, ay0, ax1 - ax0, ay1 - ay0);
    ctx.restore();
  }

  /** Стрелки у края экрана к перегруженным зданиям вне обзора. */
  drawAlerts(ctx, game, time) {
    this.alertHits.length = 0;
    const cam = this.camera;
    const margin = 34;
    const topSafe = 84;
    const bottomSafe = 110;
    for (const d of game.buildings.destinations) {
      if (d.overload <= 0) continue;
      const wx = (d.x + 1) * TILE;
      const wy = (d.y + 1) * TILE;
      const s = cam.worldToScreen(wx, wy);
      if (s.x > 0 && s.y > 0 && s.x < this.cssW && s.y < this.cssH) continue;
      const cx = this.cssW / 2;
      const cy = this.cssH / 2;
      const dx = s.x - cx;
      const dy = s.y - cy;
      const sx = (this.cssW / 2 - margin) / Math.max(1e-3, Math.abs(dx));
      const sy = ((dy < 0 ? cy - topSafe : this.cssH - bottomSafe - cy)) / Math.max(1e-3, Math.abs(dy));
      const sc = Math.min(sx, sy);
      const px = cx + dx * sc;
      const py = cy + dy * sc;
      const ang = Math.atan2(dy, dx);
      const p = PALETTE[d.color];
      const k = clamp(d.overload / game.difficulty.overloadTime, 0, 1);
      ctx.save();
      ctx.translate(px, py);
      ctx.fillStyle = 'rgba(255,255,255,0.95)';
      ctx.shadowColor = 'rgba(0,0,0,0.18)';
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.arc(0, 0, 18, 0, TAU);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.lineWidth = 4;
      ctx.strokeStyle = k > 0.6 ? '#E8523C' : '#F2A93B';
      ctx.beginPath();
      ctx.arc(0, 0, 18, -Math.PI / 2, -Math.PI / 2 + TAU * k);
      ctx.stroke();
      ctx.fillStyle = p.main;
      ctx.beginPath();
      ctx.arc(0, 0, 9 + Math.sin(time * 8) * 1.2, 0, TAU);
      ctx.fill();
      ctx.rotate(ang);
      ctx.fillStyle = '#2B2F36';
      ctx.beginPath();
      ctx.moveTo(27, 0);
      ctx.lineTo(20, -6);
      ctx.lineTo(20, 6);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      this.alertHits.push({ x: px, y: py, r: 26, dest: d });
    }
  }

  hitAlert(sx, sy) {
    for (const a of this.alertHits) if (Math.hypot(sx - a.x, sy - a.y) <= a.r) return a.dest;
    return null;
  }
}
