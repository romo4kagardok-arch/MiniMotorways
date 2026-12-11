// Отрисовка дорог: плавные повороты кривыми Безье, перекрёстки, мосты,
// тоннели, кольца, светофоры, подсветка загруженности и предпросмотр стройки.
import { TILE, DIRS, DIR_UNIT, ROAD_STYLE, SIM, TERRAIN } from '../config.js';
import { KIND } from './roadManager.js';
import { signalColor, CTRL } from './intersections.js';
import { easeOutBack, clamp } from '../utils/math.js';

const C = {
  road: '#5C606C',
  edge: '#464A54',
  dash: 'rgba(255,255,255,0.38)',
  deck: '#F2EDE3',
  deckEdge: '#B9AF9F',
  deckShadow: 'rgba(30,60,80,0.2)',
  tunnel: 'rgba(60,50,40,0.35)',
  portal: '#3D3833',
  island: '#9CC27F',
  preview: 'rgba(59,125,221,0.9)',
  previewFill: 'rgba(92,96,108,0.55)',
  invalid: '#E2553C',
  erase: 'rgba(226,85,60,0.75)',
  select: '#F0A92B',
  green: '#3FBF7F',
  yellow: '#F2C033',
  red: '#E8523C',
};

const SIGNAL_COLORS = { green: '#3CCB7F', amber: '#F5B83A', red: '#EC4C3C' };

export function loadColor(load) {
  if (load < 0.3) return C.green;
  if (load < 0.62) return C.yellow;
  return C.red;
}

export class RoadRenderer {
  constructor() {
    this.cacheVersion = -1;
    this.cacheAnimKey = '';
    this.roadPath = null;
    this.bridgePath = null;
    this.tunnelPath = null;
    this.dashPath = null;
  }

  /** Добавляет геометрию клетки i в путь. */
  addTile(path, roads, i, widthScale = 1) {
    const T = TILE;
    const w = roads.w;
    const cx = ((i % w) + 0.5) * T;
    const cy = (((i / w) | 0) + 0.5) * T;
    // Съезды шоссе рисуются наземным отрезком до края клетки.
    const c = roads.conn[i] | roads.hwMask[i];
    const dirs = [];
    for (let d = 0; d < 8; d++) if ((c >> d) & 1) dirs.push(d);
    const link = roads.link[i];
    const linkDir = link >= 0 ? roads.buildingNodes[link].dir : -1;
    const all = linkDir >= 0 ? dirs.concat([linkDir]) : dirs;
    const half = 0.5 * widthScale;
    if (all.length === 2 && ((all[0] + 4) & 7) !== all[1]) {
      const [a, b] = all;
      path.moveTo(cx + DIRS[a][0] * T * half, cy + DIRS[a][1] * T * half);
      path.quadraticCurveTo(cx, cy, cx + DIRS[b][0] * T * half, cy + DIRS[b][1] * T * half);
    } else if (all.length === 0) {
      path.moveTo(cx, cy);
      path.lineTo(cx + 0.01, cy);
    } else {
      for (const d of all) {
        path.moveTo(cx, cy);
        path.lineTo(cx + DIRS[d][0] * T * half, cy + DIRS[d][1] * T * half);
      }
    }
    if (linkDir >= 0) {
      const [ux, uy] = DIR_UNIT[linkDir];
      path.moveTo(cx + ux * T * 0.5, cy + uy * T * 0.5);
      path.lineTo(cx + ux * T * 0.72, cy + uy * T * 0.72);
    }
  }

  rebuildCache(roads) {
    const roadPath = new Path2D();
    const bridgePath = new Path2D();
    const tunnelPath = new Path2D();
    const dashPath = new Path2D();
    const N = roads.N;
    for (let i = 0; i < N; i++) {
      const k = roads.kind[i];
      if (!k || roads.anim.has(i)) continue;
      if (k === KIND.TUNNEL) {
        this.addTile(tunnelPath, roads, i);
        continue;
      }
      this.addTile(roadPath, roads, i);
      if (k === KIND.BRIDGE) this.addTile(bridgePath, roads, i);
      if (roads.degree(i) <= 2 && !roads.special.has(i)) this.addTile(dashPath, roads, i);
    }
    this.roadPath = roadPath;
    this.bridgePath = bridgePath;
    this.tunnelPath = tunnelPath;
    this.dashPath = dashPath;
  }

  draw(ctx, game, view, time, settings) {
    const roads = game.roads;
    const T = TILE;
    const W = ROAD_STYLE.width * T;

    // Анимации появления: завершённые убираем из списка.
    let animKey = '';
    if (roads.anim.size) {
      for (const [i, start] of roads.anim) {
        if (time - start > 0.32) roads.anim.delete(i);
      }
      animKey = String(roads.anim.size);
    }
    if (this.cacheVersion !== roads.version || this.cacheAnimKey !== animKey) {
      this.rebuildCache(roads);
      this.cacheVersion = roads.version;
      this.cacheAnimKey = animKey;
    }

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Мосты: тень и настил.
    ctx.strokeStyle = C.deckShadow;
    ctx.lineWidth = W + ROAD_STYLE.bridgeExtra * T;
    ctx.save();
    ctx.translate(T * 0.06, T * 0.12);
    ctx.stroke(this.bridgePath);
    ctx.restore();
    ctx.strokeStyle = C.deckEdge;
    ctx.lineWidth = W + ROAD_STYLE.bridgeExtra * T;
    ctx.stroke(this.bridgePath);
    ctx.strokeStyle = C.deck;
    ctx.lineWidth = W + ROAD_STYLE.bridgeExtra * T * 0.62;
    ctx.stroke(this.bridgePath);

    // Тоннели — пунктир под горой.
    ctx.save();
    ctx.setLineDash([T * 0.12, T * 0.12]);
    ctx.strokeStyle = C.tunnel;
    ctx.lineWidth = T * 0.12;
    ctx.stroke(this.tunnelPath);
    ctx.restore();

    // Дорожное полотно.
    ctx.strokeStyle = C.edge;
    ctx.lineWidth = W + ROAD_STYLE.outline * 2 * T;
    ctx.stroke(this.roadPath);
    ctx.strokeStyle = C.road;
    ctx.lineWidth = W;
    ctx.stroke(this.roadPath);

    // Новые клетки «вырастают».
    if (roads.anim.size) {
      for (const [i, start] of roads.anim) {
        const t = clamp((time - start) / 0.3, 0, 1);
        if (t <= 0) continue;
        const k = easeOutBack(t);
        const p = new Path2D();
        this.addTile(p, roads, i, Math.min(1, k));
        if (roads.kind[i] === KIND.TUNNEL) continue;
        if (roads.kind[i] === KIND.BRIDGE) {
          ctx.strokeStyle = C.deck;
          ctx.lineWidth = (W + ROAD_STYLE.bridgeExtra * T) * k;
          ctx.stroke(p);
        }
        ctx.strokeStyle = C.edge;
        ctx.lineWidth = (W + ROAD_STYLE.outline * 2 * T) * k;
        ctx.stroke(p);
        ctx.strokeStyle = C.road;
        ctx.lineWidth = W * k;
        ctx.stroke(p);
      }
    }

    // Разметка или подсветка загруженности.
    ctx.save();
    ctx.setLineDash([T * 0.13, T * 0.15]);
    ctx.strokeStyle = C.dash;
    ctx.lineWidth = T * 0.035;
    ctx.stroke(this.dashPath);
    ctx.restore();
    if (settings.showCongestion) this.drawCongestion(ctx, game, view);

    this.drawSpecials(ctx, game, view, time);
    this.drawPortals(ctx, roads, view);
  }

  /**
   * Эстакады шоссе поверх зданий: тень на земле, опоры, бортики, полотно,
   * разметка. Высота плавно растёт от съездов к середине.
   */
  drawHighways(ctx, game, view, time, settings) {
    const roads = game.roads;
    if (!roads.highways.size) return;
    const T = TILE;
    const W = ROAD_STYLE.width * T;
    const vx0 = view.x0 - 2;
    const vx1 = view.x1 + 2;
    const vy0 = view.y0 - 2;
    const vy1 = view.y1 + 2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const list = [];
    for (const h of roads.highways.values()) {
      const [x0, y0, , , , , x3, y3] = h.ctrl;
      const bx0 = Math.min(x0, x3, h.ctrl[2], h.ctrl[4]);
      const bx1 = Math.max(x0, x3, h.ctrl[2], h.ctrl[4]);
      const by0 = Math.min(y0, y3, h.ctrl[3], h.ctrl[5]);
      const by1 = Math.max(y0, y3, h.ctrl[3], h.ctrl[5]);
      if (bx1 < vx0 || bx0 > vx1 || by1 < vy0 || by0 > vy1) continue;
      list.push(h);
    }
    if (!list.length) return;
    const lift = (s, L) => {
      const e = Math.min(s, L - s);
      const t = clamp(e / 1.1, 0, 1);
      return t * t * (3 - 2 * t);
    };
    // Тень (смещается тем сильнее, чем выше полотно) и опоры.
    ctx.fillStyle = 'rgba(25,35,50,0.16)';
    for (const h of list) {
      const n = h.cum.length;
      const left = [];
      const right = [];
      for (let i = 0; i < n; i++) {
        const k = lift(h.cum[i], h.curveLen);
        const [x, y, nx, ny] = this.hwFrame(h, i);
        const sx = x * T + k * T * 0.1;
        const sy = y * T + k * T * 0.24;
        left.push(sx + nx * W * 0.62, sy + ny * W * 0.62);
        right.push(sx - nx * W * 0.62, sy - ny * W * 0.62);
      }
      ctx.beginPath();
      ctx.moveTo(left[0], left[1]);
      for (let i = 2; i < left.length; i += 2) ctx.lineTo(left[i], left[i + 1]);
      for (let i = right.length - 2; i >= 0; i -= 2) ctx.lineTo(right[i], right[i + 1]);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = '#B9B2A6';
    for (const h of list) {
      const step = 1.6;
      const count = Math.max(1, Math.round(h.curveLen / step));
      for (let j = 1; j < count; j++) {
        const s = (h.curveLen * j) / count;
        if (lift(s, h.curveLen) < 0.85) continue;
        const i = this.hwIndexAt(h, s);
        const [x, y] = this.hwFrame(h, i);
        ctx.beginPath();
        ctx.ellipse(x * T + T * 0.05, y * T + T * 0.12, T * 0.09, T * 0.13, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // Полотно: бортики, асфальт, разметка, загруженность.
    const paths = list.map((h) => this.hwPath(h));
    ctx.strokeStyle = '#8F8778';
    ctx.lineWidth = W + T * 0.2;
    for (const p of paths) ctx.stroke(p);
    ctx.strokeStyle = '#E8E1D3';
    ctx.lineWidth = W + T * 0.14;
    for (const p of paths) ctx.stroke(p);
    ctx.strokeStyle = '#4A4E59';
    ctx.lineWidth = W;
    for (const p of paths) ctx.stroke(p);
    ctx.save();
    ctx.setLineDash([T * 0.16, T * 0.14]);
    ctx.strokeStyle = 'rgba(255,214,102,0.7)';
    ctx.lineWidth = T * 0.035;
    for (const p of paths) ctx.stroke(p);
    ctx.restore();
    if (settings && settings.showCongestion) {
      const cong = game.traffic.congestion;
      ctx.lineWidth = T * 0.075;
      ctx.globalAlpha = 0.85;
      list.forEach((h, k) => {
        const load = cong.loadOf(h.a, h.b);
        if (load === undefined) return;
        ctx.strokeStyle = loadColor(load);
        ctx.stroke(paths[k]);
      });
      ctx.globalAlpha = 1;
    }
  }

  /** Точка i осевой линии шоссе (в клетках) и единичная нормаль к ней. */
  hwFrame(h, i) {
    const pts = h.pts;
    const n = h.cum.length - 1;
    const a = Math.max(0, i - 1);
    const b = Math.min(n, i + 1);
    let dx = pts[b * 2] - pts[a * 2];
    let dy = pts[b * 2 + 1] - pts[a * 2 + 1];
    const l = Math.hypot(dx, dy) || 1;
    dx /= l;
    dy /= l;
    return [pts[i * 2], pts[i * 2 + 1], -dy, dx];
  }

  hwIndexAt(h, s) {
    const cum = h.cum;
    let i = 0;
    while (i < cum.length - 1 && cum[i] < s) i++;
    return i;
  }

  /** Path2D осевой линии шоссе в пикселях мира (с наземными съездами). */
  hwPath(h, w = null) {
    const T = TILE;
    const p = new Path2D();
    const pts = h.pts;
    if (w !== null) {
      p.moveTo(((h.a % w) + 0.5) * T, (((h.a / w) | 0) + 0.5) * T);
      p.lineTo(pts[0] * T, pts[1] * T);
    } else {
      p.moveTo(pts[0] * T, pts[1] * T);
    }
    for (let i = 2; i < pts.length; i += 2) p.lineTo(pts[i] * T, pts[i + 1] * T);
    if (w !== null) p.lineTo(((h.b % w) + 0.5) * T, (((h.b / w) | 0) + 0.5) * T);
    return p;
  }

  /** Предпросмотр шоссе (поверх зданий) и подсветка шоссе под сносом. */
  drawHighwayPreview(ctx, game, time) {
    const b = game.builder;
    if (!b) return;
    const roads = game.roads;
    const T = TILE;
    const w = roads.w;
    const W = ROAD_STYLE.width * T;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (b.mode === 'erase' && b.eraseHw.size) {
      ctx.strokeStyle = C.erase;
      ctx.lineWidth = W * 1.3;
      for (const id of b.eraseHw) {
        const h = roads.highways.get(id);
        if (h) ctx.stroke(this.hwPath(h, w));
      }
    }
    if (b.mode !== 'highway') return;
    const a = b.path[0];
    const pulse = 0.5 + 0.5 * Math.sin(time * 6);
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    ctx.strokeStyle = C.preview;
    ctx.lineWidth = T * 0.07;
    ctx.beginPath();
    ctx.arc(((a % w) + 0.5) * T, (((a / w) | 0) + 0.5) * T, T * (0.2 + pulse * 0.05), 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    const plan = b.hwPlan;
    if (!plan) return;
    const h = { a: plan.a, b: plan.b, ...plan.geo };
    const p = this.hwPath(h, w);
    const color = plan.ok ? C.preview : C.invalid;
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = W + T * 0.2;
    ctx.stroke(p);
    ctx.globalAlpha = 1;
    ctx.strokeStyle = plan.ok ? 'rgba(74,78,89,0.75)' : 'rgba(226,85,60,0.45)';
    ctx.lineWidth = W;
    ctx.stroke(p);
    ctx.save();
    ctx.setLineDash([T * 0.16, T * 0.14]);
    ctx.strokeStyle = 'rgba(255,255,255,0.8)';
    ctx.lineWidth = T * 0.035;
    ctx.stroke(p);
    ctx.restore();
    for (const t of [plan.a, plan.b]) {
      const x = ((t % w) + 0.5) * T;
      const y = (((t / w) | 0) + 0.5) * T;
      ctx.fillStyle = 'rgba(255,255,255,0.95)';
      ctx.beginPath();
      ctx.arc(x, y, T * (roads.kind[t] ? 0.12 : 0.09), 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = T * 0.05;
      ctx.stroke();
    }
  }

  drawCongestion(ctx, game, view) {
    const roads = game.roads;
    const cong = game.traffic.congestion;
    const T = TILE;
    const w = roads.w;
    const paths = { [C.green]: new Path2D(), [C.yellow]: new Path2D(), [C.red]: new Path2D() };
    let any = false;
    for (let y = view.y0; y < view.y1; y++) {
      for (let x = view.x0; x < view.x1; x++) {
        const i = y * w + x;
        const c = roads.conn[i];
        if (!c || roads.kind[i] === KIND.TUNNEL) continue;
        const cx = (x + 0.5) * T;
        const cy = (y + 0.5) * T;
        for (let d = 0; d < 8; d++) {
          if (!((c >> d) & 1)) continue;
          const j = i + roads.grid.offsets[d];
          const load = cong.loadOf(i, j);
          if (load === undefined) continue;
          const p = paths[loadColor(load)];
          p.moveTo(cx, cy);
          p.lineTo(cx + DIRS[d][0] * T * 0.5, cy + DIRS[d][1] * T * 0.5);
          any = true;
        }
      }
    }
    if (!any) return;
    ctx.lineWidth = T * 0.075;
    ctx.globalAlpha = 0.85;
    for (const color of [C.green, C.yellow, C.red]) {
      ctx.strokeStyle = color;
      ctx.stroke(paths[color]);
    }
    ctx.globalAlpha = 1;
  }

  drawSpecials(ctx, game, view, time) {
    const roads = game.roads;
    const T = TILE;
    const w = roads.w;
    for (const [i, type] of roads.special) {
      const x = i % w;
      const y = (i / w) | 0;
      if (x < view.x0 - 1 || x > view.x1 || y < view.y0 - 1 || y > view.y1) continue;
      const cx = (x + 0.5) * T;
      const cy = (y + 0.5) * T;
      if (type === 'roundabout') {
        ctx.fillStyle = C.edge;
        ctx.beginPath();
        ctx.arc(cx, cy, ROAD_STYLE.roundaboutRadius * T + ROAD_STYLE.outline * T, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = C.road;
        ctx.beginPath();
        ctx.arc(cx, cy, ROAD_STYLE.roundaboutRadius * T, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = C.dash;
        ctx.lineWidth = T * 0.03;
        ctx.setLineDash([T * 0.08, T * 0.08]);
        ctx.beginPath();
        ctx.arc(cx, cy, SIM.ringRadius * T + T * 0.06, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#F4F0E6';
        ctx.beginPath();
        ctx.arc(cx, cy, ROAD_STYLE.islandRadius * T + T * 0.025, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = C.island;
        ctx.beginPath();
        ctx.arc(cx, cy, ROAD_STYLE.islandRadius * T, 0, Math.PI * 2);
        ctx.fill();
      } else if (type === 'signal') {
        const st = game.traffic.nodes.get(i);
        const sig = st && st.type === CTRL.SIGNAL ? st.signal : null;
        for (const d of roads.approachDirs(i)) {
          const [ux, uy] = DIR_UNIT[d];
          // Стоп-линия на правой полосе входящего потока.
          const nx = uy;
          const ny = -ux;
          const r = SIM.yieldRadius + 0.02;
          const px = cx + (ux * r + nx * SIM.laneOffset) * T;
          const py = cy + (uy * r + ny * SIM.laneOffset) * T;
          ctx.strokeStyle = SIGNAL_COLORS[sig ? signalColor(sig, d) : 'green'];
          ctx.lineWidth = T * 0.07;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(px - nx * T * 0.1, py - ny * T * 0.1);
          ctx.lineTo(px + nx * T * 0.1, py + ny * T * 0.1);
          ctx.stroke();
        }
        ctx.fillStyle = '#2E3138';
        ctx.beginPath();
        ctx.arc(cx, cy, T * 0.07, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#F4F0E6';
        ctx.beginPath();
        ctx.arc(cx, cy, T * 0.035, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  drawPortals(ctx, roads, view) {
    const T = TILE;
    const w = roads.w;
    for (const sp of roads.spans.values()) {
      if (sp.kind !== KIND.TUNNEL) continue;
      const ends = [sp.tiles[0], sp.tiles[sp.tiles.length - 1]];
      for (const t of ends) {
        for (let d = 0; d < 8; d++) {
          if (!roads.hasConn(t, d)) continue;
          const n = t + roads.grid.offsets[d];
          if (roads.kind[n] === KIND.TUNNEL) continue;
          const x = t % w;
          const y = (t / w) | 0;
          if (x < view.x0 - 2 || x > view.x1 + 1 || y < view.y0 - 2 || y > view.y1 + 1) continue;
          const [ux, uy] = DIR_UNIT[d];
          const px = (x + 0.5 + DIRS[d][0] * 0.5) * T - ux * T * 0.04;
          const py = (y + 0.5 + DIRS[d][1] * 0.5) * T - uy * T * 0.04;
          const ang = Math.atan2(uy, ux);
          ctx.save();
          ctx.translate(px, py);
          ctx.rotate(ang);
          ctx.fillStyle = '#B5A893';
          ctx.beginPath();
          ctx.ellipse(0, 0, T * 0.14, T * 0.36, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = C.portal;
          ctx.beginPath();
          ctx.ellipse(T * 0.02, 0, T * 0.09, T * 0.27, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }
    }
  }

  // --- Предпросмотр и подсказки -------------------------------------------

  segmentPath(path, roads, list) {
    const T = TILE;
    const w = roads.w;
    for (let k = 1; k < list.length; k++) {
      const a = list[k - 1];
      const b = list[k];
      path.moveTo(((a % w) + 0.5) * T, (((a / w) | 0) + 0.5) * T);
      path.lineTo(((b % w) + 0.5) * T, (((b / w) | 0) + 0.5) * T);
    }
    if (list.length === 1) {
      const a = list[0];
      path.moveTo(((a % w) + 0.5) * T, (((a / w) | 0) + 0.5) * T);
      path.lineTo(((a % w) + 0.5) * T + 0.01, (((a / w) | 0) + 0.5) * T);
    }
  }

  drawPreview(ctx, game, time) {
    const b = game.builder;
    const roads = game.roads;
    const map = game.map;
    const T = TILE;
    const w = roads.w;
    const W = ROAD_STYLE.width * T;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Выбранный участок для перестройки.
    const sel = b.selection;
    if (sel) {
      const p = new Path2D();
      for (const t of sel.members) this.addTile(p, roads, t);
      ctx.strokeStyle = b.mode === 'build' ? 'rgba(226,85,60,0.55)' : 'rgba(240,169,43,0.75)';
      ctx.lineWidth = W * 1.25;
      ctx.stroke(p);
      if (b.mode !== 'build') {
        const pulse = 0.5 + 0.5 * Math.sin(time * 5);
        for (const a of sel.anchors) {
          const ax = ((a % w) + 0.5) * T;
          const ay = (((a / w) | 0) + 0.5) * T;
          ctx.fillStyle = 'rgba(255,255,255,0.95)';
          ctx.beginPath();
          ctx.arc(ax, ay, T * (0.22 + pulse * 0.05), 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = C.select;
          ctx.lineWidth = T * 0.07;
          ctx.stroke();
        }
      }
    }

    // Поворот дома: старый подъезд исчезнет, новый идёт от дома к первой клетке.
    const rot = b.mode === 'build' ? b.rot : null;
    if (rot) {
      const p = new Path2D();
      if (rot.removeOld) {
        this.addTile(p, roads, rot.from);
      } else {
        // Подключённый подъезд остаётся дорогой — исчезает только съезд к дому.
        const d = roads.grid.dirBetween(rot.from, rot.house.doorTile);
        const cx = ((rot.from % w) + 0.5) * T;
        const cy = (((rot.from / w) | 0) + 0.5) * T;
        p.moveTo(cx, cy);
        p.lineTo(cx + DIRS[d][0] * T * 0.5, cy + DIRS[d][1] * T * 0.5);
      }
      ctx.strokeStyle = C.erase;
      ctx.lineWidth = W * 1.15;
      ctx.stroke(p);
    }
    if ((b.mode === 'build' || b.mode === 'straight') && b.path.length) {
      const p = new Path2D();
      this.segmentPath(p, roads, rot ? [rot.house.doorTile, ...b.path] : b.path);
      ctx.strokeStyle = C.preview;
      ctx.lineWidth = W + T * 0.14;
      ctx.globalAlpha = 0.35;
      ctx.stroke(p);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = C.previewFill;
      ctx.lineWidth = W;
      ctx.stroke(p);
      // Отметки новых клеток (расход сегментов).
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      for (const t of b.path) {
        if ((roads.kind[t] && !b.isRemoved(t)) || (rot && t === rot.tile && !rot.cost)) continue;
        const ter = map.terrain[t];
        ctx.beginPath();
        ctx.arc(((t % w) + 0.5) * T, (((t / w) | 0) + 0.5) * T, T * (ter === TERRAIN.LAND ? 0.06 : 0.09), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    if (b.invalidTile >= 0 && (b.mode === 'build' || b.mode === 'straight')) {
      const t = b.invalidTile;
      const x = (t % w) * T;
      const y = ((t / w) | 0) * T;
      ctx.strokeStyle = C.invalid;
      ctx.lineWidth = T * 0.07;
      ctx.beginPath();
      ctx.moveTo(x + T * 0.3, y + T * 0.3);
      ctx.lineTo(x + T * 0.7, y + T * 0.7);
      ctx.moveTo(x + T * 0.7, y + T * 0.3);
      ctx.lineTo(x + T * 0.3, y + T * 0.7);
      ctx.stroke();
    }
    if (b.mode === 'erase' && b.eraseSet.size) {
      const p = new Path2D();
      for (const t of b.eraseSet) this.addTile(p, roads, t);
      ctx.strokeStyle = C.erase;
      ctx.lineWidth = W * 1.15;
      ctx.stroke(p);
    }
  }

  /** Подсказка инструмента под курсором и подсветка подходящих перекрёстков. */
  drawToolHints(ctx, game, tool, view, time) {
    const roads = game.roads;
    const T = TILE;
    const w = roads.w;
    if (tool === 'signal' || tool === 'roundabout') {
      const pulse = 0.6 + 0.4 * Math.sin(time * 4);
      for (let y = view.y0; y < view.y1; y++) {
        for (let x = view.x0; x < view.x1; x++) {
          const i = y * w + x;
          if (!roads.kind[i] || !roads.canHoldSpecial(i)) continue;
          const has = roads.special.get(i) === tool;
          ctx.strokeStyle = has ? 'rgba(226,85,60,0.8)' : `rgba(59,125,221,${0.55 * pulse + 0.3})`;
          ctx.lineWidth = T * 0.05;
          ctx.beginPath();
          ctx.arc((x + 0.5) * T, (y + 0.5) * T, T * 0.4, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
    }
    const h = game.builder.hoverTile;
    if (h >= 0 && !game.builder.active && tool !== 'pan') {
      const x = (h % w) * T;
      const y = ((h / w) | 0) * T;
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.strokeStyle = 'rgba(40,44,52,0.35)';
      ctx.lineWidth = T * 0.03;
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(x + 2, y + 2, T - 4, T - 4, 6) : ctx.rect(x + 2, y + 2, T - 4, T - 4);
      ctx.fill();
      ctx.stroke();
    }
  }
}
