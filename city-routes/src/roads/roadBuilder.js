// Строительный контроллер: логика инструментов «Дорога», «Удаление»,
// «Перестройка», «Мост», «Тоннель», «Светофор», «Кольцо».
// Во время перетаскивания путь только проектируется (с проверкой правил и
// бюджета), фиксация происходит при отпускании пальца/кнопки.
import { TERRAIN, SIM, DIRS } from '../config.js';
import { KIND, emptyRefund } from './roadManager.js';
import { dirFromDelta } from '../map/grid.js';

const REASONS = {
  area: 'Этот район ещё не открыт',
  building: 'Здесь стоит здание',
  reserve: 'Заповедник: строить нельзя',
  diagonal: 'Диагональ пересекает другую дорогу или здание',
  span: 'К мосту и тоннелю можно подключиться только с торца',
  straight: 'Мосты и тоннели строятся только по прямой',
  long: `Пролёт слишком длинный (максимум ${SIM.maxSpan} клеток)`,
  noBridge: 'Нет мостов — их дают в недельной награде',
  noTunnel: 'Нет тоннелей — их дают в недельной награде',
  noRoads: 'Закончились дорожные сегменты',
  start: 'Начните дорогу на суше',
  edge: 'Нельзя строить у самого края карты',
};

function newState() {
  return { used: { roads: 0, bridges: 0, tunnels: 0 }, run: null, runs: [], edges: new Set(), set: new Set() };
}

export class RoadBuilder {
  constructor(game) {
    this.game = game;
    this.roads = game.roads;
    this.map = game.map;
    this.grid = game.map.grid;
    this.selection = null;
    this.hoverTile = -1;
    this.reset();
  }

  reset() {
    this.mode = null;
    this.tool = null;
    this.path = [];
    this.st = newState();
    this.eraseSet = new Set();
    this.invalidTile = -1;
    this.removed = null;
    this.bonus = { roads: 0, bridges: 0, tunnels: 0 };
    this.startTile = -1;
    this.moved = false;
    this.pointer = null;
    this.curTile = -1;
    this.prevTile = -1;
    this.cornerMax = [0, 0, 0, 0];
    this.straightDir = -1;
    /** Здание, с которого начат жест (его клетки при протягивании пропускаются). */
    this.startBuilding = -1;
    /** Дом, который можно повернуть этим жестом, и выбранный поворот (предпросмотр). */
    this.rotHouse = null;
    this.rot = null;
  }

  get active() {
    return this.mode !== null;
  }

  edgeKey(a, b) {
    return a < b ? a * this.roads.N + b : b * this.roads.N + a;
  }

  available(kind) {
    return this.game.resources.get(kind) + (this.bonus[kind] || 0);
  }

  tileAt(wx, wy) {
    const x = Math.floor(wx);
    const y = Math.floor(wy);
    if (!this.grid.inBounds(x, y)) return -1;
    return y * this.map.w + x;
  }

  toast(reason) {
    this.game.notify(REASONS[reason] || reason, 'warn', reason);
  }

  // --- Жизненный цикл жеста -------------------------------------------------

  begin(tool, wx, wy) {
    this.reset();
    this.tool = tool;
    this.pointer = { x: wx, y: wy };
    let tile = this.tileAt(wx, wy);
    if (tile < 0) return;
    this.startTile = tile;

    if (tool === 'erase') {
      this.mode = 'erase';
      this.curTile = tile;
      this.addErase(tile);
      return;
    }
    if (tool === 'signal' || tool === 'roundabout') {
      this.mode = 'tap';
      return;
    }
    if (tool === 'rebuild') {
      this.beginRebuild(tile);
      return;
    }
    if (tool === 'road' || tool === 'bridge' || tool === 'tunnel') {
      const b = this.map.building[tile];
      if (b >= 0) {
        const bld = this.game.buildings.list[b];
        tile = bld.driveway;
        this.startBuilding = b;
        // Дом без подключённой дороги поворачивается подъездом туда, куда тянут.
        if (tool === 'road' && this.game.buildings.canRotate(bld)) this.rotHouse = bld;
      }
      if (!this.validStart(tile)) return;
      this.mode = tool === 'road' ? 'build' : 'straight';
      this.path = [tile];
      this.st = newState();
      this.applyStart(tile);
      this.curTile = tile;
      this.game.emitBuildTick(0);
    }
  }

  move(wx, wy) {
    if (!this.mode) return;
    const prev = this.pointer || { x: wx, y: wy };
    this.pointer = { x: wx, y: wy };
    const dist = Math.hypot(wx - prev.x, wy - prev.y);
    if (!this.moved && this.startTile >= 0) {
      const t = this.tileAt(wx, wy);
      if (t !== this.startTile) this.moved = true;
    }
    if (this.mode === 'straight') {
      this.updateStraight(wx, wy);
      return;
    }
    if (this.mode === 'tap' || this.mode === 'select') return;
    // Мелкий шаг вдоль траектории указателя, чтобы не пропускать клетки.
    const steps = Math.max(1, Math.ceil(dist / 0.08));
    for (let s = 1; s <= steps; s++) {
      const px = prev.x + ((wx - prev.x) * s) / steps;
      const py = prev.y + ((wy - prev.y) * s) / steps;
      this.samplePoint(px, py);
    }
  }

  samplePoint(px, py) {
    const tile = this.tileAt(px, py);
    if (tile < 0) return;
    if (tile === this.curTile) {
      this.trackCorners(px, py, tile);
      return;
    }
    if (this.mode === 'erase') {
      this.curTile = tile;
      this.addErase(tile);
      return;
    }
    if (this.mode === 'build') {
      // Указатель над зданием, с которого начали, — это не попытка строить сквозь него.
      if (this.startBuilding >= 0 && this.map.building[tile] === this.startBuilding) return;
      if (this.rotHouse && this.path.length === 1 && this.tryRotate(tile)) return;
    }
    const A = this.prevTile;
    const O = this.curTile;
    let handled = false;
    if (A >= 0 && O >= 0) {
      const dAB = this.grid.dirBetween(A, tile);
      const dAO = this.grid.dirBetween(A, O);
      const dOB = this.grid.dirBetween(O, tile);
      if (dAB >= 0 && (dAB & 1) && dAO >= 0 && (dAO & 1) === 0 && dOB >= 0 && (dOB & 1) === 0) {
        const corner = this.sharedCorner(O, A, tile);
        if (corner >= 0 && this.cornerMax[corner] < 0.38) {
          handled = this.tryCornerCut(A, O, tile);
        }
      }
    }
    if (!handled) this.extendTo(tile);
    this.prevTile = O;
    this.curTile = tile;
    this.cornerMax = [0, 0, 0, 0];
    this.trackCorners(px, py, tile);
  }

  trackCorners(px, py, tile) {
    const x = tile % this.map.w;
    const y = (tile / this.map.w) | 0;
    const c = this.cornerMax;
    c[0] = Math.max(c[0], Math.hypot(px - x, py - y));
    c[1] = Math.max(c[1], Math.hypot(px - x - 1, py - y));
    c[2] = Math.max(c[2], Math.hypot(px - x, py - y - 1));
    c[3] = Math.max(c[3], Math.hypot(px - x - 1, py - y - 1));
  }

  /** Угол клетки O, общий для A и B (0 TL, 1 TR, 2 BL, 3 BR). */
  sharedCorner(O, A, B) {
    const w = this.map.w;
    const ox = O % w;
    const oy = (O / w) | 0;
    const ax = (A % w) - ox;
    const ay = ((A / w) | 0) - oy;
    const bx = (B % w) - ox;
    const by = ((B / w) | 0) - oy;
    const sx = ax !== 0 ? ax : bx;
    const sy = ay !== 0 ? ay : by;
    if (sx === 0 || sy === 0) return -1;
    return (sy > 0 ? 2 : 0) + (sx > 0 ? 1 : 0);
  }

  /**
   * Поворот дома в начале жеста: пока от подъезда ещё ничего не протянуто,
   * подъезд следует за указателем вокруг дома. Только предпросмотр —
   * применяется при отпускании (commitRotation).
   */
  tryRotate(tile) {
    const h = this.rotHouse;
    const cur = this.rot ? this.rot.tile : h.driveway;
    if (tile === cur) return false;
    const d = this.grid.dirBetween(h.doorTile, tile);
    if (d < 0 || (d & 1)) return false;
    if (tile === h.driveway) {
      this.rot = null;
    } else {
      if (this.game.buildings.rotationBlock(h, tile)) return false;
      this.rot = { house: h, from: h.driveway, tile, dir: d, removeOld: !this.roads.paid[h.driveway] };
    }
    this.path = [tile];
    this.replay();
    this.invalidTile = -1;
    this.prevTile = -1;
    this.curTile = tile;
    this.cornerMax = [0, 0, 0, 0];
    this.game.emitBuildTick(0);
    return true;
  }

  /** Применяет выбранный поворот дома. Возвращает true, если дом повернулся. */
  commitRotation() {
    const r = this.rot;
    if (!r || this.mode !== 'build') return false;
    const buildings = this.game.buildings;
    if (buildings.rotationBlock(r.house, r.tile)) return false;
    buildings.rotate(r.house, r.tile);
    this.game.resources.add(this.roads.commit({ type: 'rotate', tiles: [r.from, r.tile] }));
    this.game.onHouseRotated(r.house);
    return true;
  }

  tryCornerCut(A, O, B) {
    const p = this.path;
    const n = p.length;
    if (n >= 2 && p[n - 1] === O && p[n - 2] === A) {
      const saved = p.slice();
      // Убираем только угловую клетку O, A остаётся концом пути.
      this.truncateTo(n - 1);
      if (this.tryStep(A, B, true)) return true;
      this.path = saved;
      this.replay();
      return false;
    }
    if (n >= 1 && p[n - 1] === A) return this.tryStep(A, B, true);
    return false;
  }

  end() {
    const mode = this.mode;
    let result = null;
    try {
      if (mode === 'build' || mode === 'straight') {
        const rotated = this.commitRotation();
        result = this.commitBuild();
        if (rotated && !result) result = { placed: 0, rotated: true };
      }
      else if (mode === 'erase') result = this.commitErase();
      else if (mode === 'tap') result = this.commitSpecial(this.tool, this.startTile);
    } catch (err) {
      console.error('Ошибка при строительстве', err);
      this.game.notify('Не удалось применить изменение', 'warn');
    }
    const keepSelection = mode === 'select';
    this.reset();
    if (!keepSelection && (mode === 'build' || mode === 'straight')) this.selection = null;
    return result;
  }

  cancel() {
    this.reset();
  }

  // --- Проектирование пути -------------------------------------------------

  validStart(tile) {
    const x = tile % this.map.w;
    const y = (tile / this.map.w) | 0;
    if (!this.map.inActive(x, y) && !this.roads.kind[tile]) {
      this.toast('area');
      return false;
    }
    if (this.roads.kind[tile] && !this.isRemoved(tile)) {
      if (this.roads.span[tile] >= 0) {
        this.toast('span');
        return false;
      }
      return true;
    }
    const ter = this.map.terrain[tile];
    if (ter === TERRAIN.RESERVE) {
      this.toast('reserve');
      return false;
    }
    if (ter !== TERRAIN.LAND) {
      this.toast('start');
      return false;
    }
    if (x < 1 || y < 1 || x >= this.map.w - 1 || y >= this.map.h - 1) {
      this.toast('edge');
      return false;
    }
    if (this.available('roads') < 1) {
      this.toast('noRoads');
      return false;
    }
    return true;
  }

  isRemoved(t) {
    if (this.rot && this.rot.removeOld && t === this.rot.from) return true;
    return !!this.removed && this.removed.has(t);
  }

  isRoadV(t) {
    return this.roads.kind[t] !== KIND.NONE && !this.isRemoved(t);
  }

  applyStart(tile) {
    this.st.set.add(tile);
    // Новый подъезд повёрнутого дома бесплатный, как и прежний.
    if (!this.isRoadV(tile) && !(this.rot && tile === this.rot.tile)) this.st.used.roads++;
  }

  /** Проверка шага p -> t. Возвращает код причины отказа или null. */
  validateStep(p, t) {
    const map = this.map;
    const roads = this.roads;
    const st = this.st;
    const w = map.w;
    const tx = t % w;
    const ty = (t / w) | 0;
    const d = this.grid.dirBetween(p, t);
    if (d < 0) return 'gap';
    if (map.building[t] >= 0) return 'building';
    const ter = map.terrain[t];
    if (ter === TERRAIN.RESERVE) return 'reserve';
    const roadT = this.isRoadV(t);
    const roadP = this.isRoadV(p);
    if (!roadT && !map.inActive(tx, ty)) return 'area';
    if (!roadT && (tx < 1 || ty < 1 || tx >= w - 1 || ty >= map.h - 1)) return 'edge';
    const connected = roadT && roadP && roads.hasConn(p, d);
    if (!connected && (d & 1)) {
      if (roads.diagonalBlock(p, d)) return 'diagonal';
      const [c1, c2] = roads.crossingPair(p, d);
      if (st.edges.has(this.edgeKey(c1, c2))) return 'diagonal';
    }
    if (!connected && ((roadT && roads.span[t] >= 0) || (roadP && roads.span[p] >= 0))) return 'span';
    if (ter === TERRAIN.WATER || ter === TERRAIN.MOUNTAIN) {
      if (roadT) return connected ? null : 'span';
      const kind = ter === TERRAIN.WATER ? 'bridges' : 'tunnels';
      if (st.run) {
        if (st.run.res !== kind) return 'span';
        if (d !== st.run.dir) return 'straight';
        if (st.run.tiles.length + 1 > SIM.maxSpan) return 'long';
      } else {
        if (map.terrain[p] !== TERRAIN.LAND) return 'span';
        if (this.available(kind) - st.used[kind] < 1) return kind === 'bridges' ? 'noBridge' : 'noTunnel';
      }
      return null;
    }
    if (st.run && d !== st.run.dir) return 'straight';
    if (!roadT && !st.set.has(t) && this.available('roads') - st.used.roads < 1) return 'noRoads';
    return null;
  }

  applyStep(p, t) {
    const st = this.st;
    const ter = this.map.terrain[t];
    const d = this.grid.dirBetween(p, t);
    const roadT = this.isRoadV(t);
    if ((ter === TERRAIN.WATER || ter === TERRAIN.MOUNTAIN) && !roadT) {
      if (!st.run) {
        const res = ter === TERRAIN.WATER ? 'bridges' : 'tunnels';
        st.run = { res, kind: res === 'bridges' ? KIND.BRIDGE : KIND.TUNNEL, dir: d, tiles: [], start: this.path.length };
        st.used[res]++;
      }
      st.run.tiles.push(t);
    } else {
      if (st.run) {
        st.runs.push(st.run);
        st.run = null;
      }
      if (!roadT && !st.set.has(t)) st.used.roads++;
    }
    st.edges.add(this.edgeKey(p, t));
    st.set.add(t);
    this.path.push(t);
  }

  tryStep(p, t, silent = false) {
    const reason = this.validateStep(p, t);
    if (reason) {
      this.invalidTile = t;
      if (!silent && reason !== 'gap') this.toast(reason);
      return false;
    }
    this.applyStep(p, t);
    this.invalidTile = -1;
    this.game.emitBuildTick(this.path.length);
    return true;
  }

  truncateTo(len) {
    this.path.length = Math.max(1, len);
    this.replay();
  }

  replay() {
    const path = this.path.slice();
    this.st = newState();
    this.path = [path[0]];
    this.applyStart(path[0]);
    for (let i = 1; i < path.length; i++) {
      if (this.validateStep(this.path[this.path.length - 1], path[i])) break;
      this.applyStep(this.path[this.path.length - 1], path[i]);
    }
  }

  extendTo(tile) {
    const path = this.path;
    if (!path.length) return;
    const k = path.indexOf(tile);
    if (k >= 0) {
      if (k < path.length - 1) {
        this.truncateTo(k + 1);
        this.invalidTile = -1;
      }
      return;
    }
    const last = path[path.length - 1];
    if (this.grid.dirBetween(last, tile) >= 0) {
      this.tryStep(last, tile);
      return;
    }
    const w = this.map.w;
    const line = this.grid.line(last % w, (last / w) | 0, tile % w, (tile / w) | 0);
    for (let i = 1; i < line.length; i++) {
      const t = line[i][1] * w + line[i][0];
      const cur = this.path[this.path.length - 1];
      const ki = this.path.indexOf(t);
      if (ki >= 0) {
        this.truncateTo(ki + 1);
        continue;
      }
      if (!this.tryStep(cur, t)) break;
    }
  }

  /** Мост/тоннель: прямой отрезок от стартовой клетки в ближайшем из 8 направлений. */
  updateStraight(wx, wy) {
    const start = this.path[0];
    const w = this.map.w;
    const sx = (start % w) + 0.5;
    const sy = ((start / w) | 0) + 0.5;
    const vx = wx - sx;
    const vy = wy - sy;
    const len = Math.hypot(vx, vy);
    let best = -1;
    let bestDot = -Infinity;
    for (let d = 0; d < 8; d++) {
      const [dx, dy] = DIRS[d];
      const l = Math.hypot(dx, dy);
      const dot = (vx * dx + vy * dy) / l;
      if (dot > bestDot) {
        bestDot = dot;
        best = d;
      }
    }
    this.straightDir = best;
    const stepLen = Math.hypot(DIRS[best][0], DIRS[best][1]);
    const steps = Math.min(SIM.maxSpan + 6, Math.max(0, Math.round(Math.max(0, bestDot) / stepLen)));
    this.st = newState();
    this.path = [start];
    this.applyStart(start);
    this.invalidTile = -1;
    let cur = start;
    for (let i = 0; i < steps && len > 0.4; i++) {
      const nt = this.grid.neighbor(cur, best);
      if (nt < 0) break;
      if (!this.tryStep(cur, nt, true)) break;
      cur = nt;
    }
  }

  // --- Фиксация -----------------------------------------------------------------

  commitBuild() {
    const st = this.st;
    if (st.run) {
      // Незавершённый мост/тоннель отбрасываем.
      this.truncateTo(st.run.start);
    }
    const path = this.path;
    if (path.length < 2) return null;
    if (this.mode === 'straight' && !this.st.runs.length) {
      this.game.notify(this.tool === 'bridge' ? 'Мост должен пересекать воду' : 'Тоннель должен проходить сквозь горы', 'warn');
      return null;
    }
    const roads = this.roads;
    const refund = emptyRefund();
    if (this.removed) {
      for (const t of this.removed) if (roads.kind[t]) roads.removeTile(t, refund);
    }
    let placed = 0;
    for (let i = 0; i < path.length; i++) {
      const t = path[i];
      if (roads.kind[t]) continue;
      const ter = this.map.terrain[t];
      const kind = ter === TERRAIN.WATER ? KIND.BRIDGE : ter === TERRAIN.MOUNTAIN ? KIND.TUNNEL : KIND.ROAD;
      roads.placeTile(t, kind, { paid: kind === KIND.ROAD, delay: placed * 0.03 });
      placed++;
    }
    for (let i = 1; i < path.length; i++) roads.connect(path[i - 1], path[i]);
    for (const run of this.st.runs) roads.createSpan(run.kind, run.dir, run.tiles);
    const res = this.game.resources;
    res.add(refund);
    res.spend({ roads: st.used.roads, bridges: st.used.bridges, tunnels: st.used.tunnels });
    const r2 = roads.commit({ type: 'build', tiles: path.slice() });
    res.add(r2);
    this.game.onBuilt({ placed, bridges: st.used.bridges, tunnels: st.used.tunnels, path: path.slice(), rebuilt: !!this.removed });
    return { placed };
  }

  addErase(tile) {
    const roads = this.roads;
    if (!roads.kind[tile] || roads.locked[tile]) return;
    const sp = roads.spanOf(tile);
    if (sp) for (const t of sp.tiles) this.eraseSet.add(t);
    else this.eraseSet.add(tile);
  }

  commitErase() {
    const roads = this.roads;
    const refund = emptyRefund();
    const tiles = [...this.eraseSet];
    if (!tiles.length) {
      const t = this.startTile;
      if (t >= 0 && roads.locked[t]) this.game.notify('Подъезд к зданию удалить нельзя', 'info', 'locked');
      return null;
    }
    if (!this.moved && tiles.length === 1 && roads.special.has(tiles[0])) {
      roads.removeSpecial(tiles[0], refund);
    } else {
      for (const t of tiles) if (roads.kind[t]) roads.removeTile(t, refund);
    }
    const r2 = roads.commit({ type: 'erase', tiles });
    for (const k in r2) refund[k] += r2[k];
    this.game.resources.add(refund);
    this.game.onErased({ count: tiles.length, refund, tiles });
    return refund;
  }

  commitSpecial(type, tile) {
    if (tile < 0 || this.moved) return null;
    const roads = this.roads;
    const res = this.game.resources;
    const resKey = type === 'signal' ? 'signals' : 'roundabouts';
    const name = type === 'signal' ? 'Светофор' : 'Кольцо';
    if (!roads.kind[tile]) {
      this.game.notify('Коснитесь перекрёстка дорог', 'info', 'special');
      return null;
    }
    const cur = roads.special.get(tile);
    const refund = emptyRefund();
    if (cur === type) {
      roads.removeSpecial(tile, refund);
      roads.commit({ type: 'special', tiles: [tile] });
      res.add(refund);
      this.game.notify(`${name} снят${type === 'roundabout' ? 'о' : ''}`, 'info');
      this.game.onSpecial(type, tile, false);
      return refund;
    }
    if (!roads.canHoldSpecial(tile)) {
      this.game.notify('Нужен перекрёсток минимум из трёх направлений (не мост и не тоннель)', 'warn', 'special');
      return null;
    }
    if (res.get(resKey) < 1) {
      this.game.notify(type === 'signal' ? 'Нет светофоров' : 'Нет колец', 'warn', 'special');
      return null;
    }
    if (cur) roads.removeSpecial(tile, refund);
    roads.setSpecial(tile, type);
    res.add(refund);
    res.spend({ [resKey]: 1 });
    roads.commit({ type: 'special', tiles: [tile] });
    this.game.onSpecial(type, tile, true);
    return refund;
  }

  // --- Перестройка ----------------------------------------------------------------

  beginRebuild(tile) {
    const sel = this.selection;
    if (sel) {
      const anchor = this.anchorNear(tile);
      if (anchor >= 0) {
        this.mode = 'build';
        this.removed = sel.members;
        this.bonus = sel.bonus;
        this.path = [anchor];
        this.st = newState();
        this.applyStart(anchor);
        this.curTile = tile;
        return;
      }
    }
    if (this.roads.kind[tile]) {
      const chain = this.computeChain(tile);
      if (chain) {
        this.selection = chain;
        this.mode = 'select';
        this.game.onSelectionChanged(chain);
        return;
      }
      this.game.notify('Это перекрёсток или подъезд — выберите участок между перекрёстками', 'info', 'chain');
    }
    if (this.selection) {
      this.selection = null;
      this.game.onSelectionChanged(null);
    }
  }

  anchorNear(tile) {
    const sel = this.selection;
    if (!sel) return -1;
    if (sel.anchors.includes(tile)) return tile;
    // Удобство для пальцев: соседняя клетка к якорю тоже подходит.
    for (const a of sel.anchors) {
      if (this.grid.dirBetween(a, tile) >= 0 && !sel.members.has(tile)) return a;
    }
    return -1;
  }

  computeChain(t) {
    const roads = this.roads;
    const isMember = (i) => roads.kind[i] && !roads.locked[i] && roads.link[i] < 0 && !roads.special.has(i) && roads.roadDegree(i) <= 2;
    if (!isMember(t)) return null;
    const members = new Set([t]);
    const anchors = [];
    const offs = this.grid.offsets;
    for (let d = 0; d < 8; d++) {
      if (!roads.hasConn(t, d)) continue;
      let prev = t;
      let cur = t + offs[d];
      for (let guard = 0; guard < 4000; guard++) {
        if (cur === t) break;
        if (!isMember(cur)) {
          anchors.push(cur);
          break;
        }
        if (members.has(cur)) break;
        members.add(cur);
        let nxt = -1;
        for (let k = 0; k < 8; k++) {
          if (!roads.hasConn(cur, k)) continue;
          const nb = cur + offs[k];
          if (nb !== prev) {
            nxt = nb;
            break;
          }
        }
        if (nxt < 0) break;
        prev = cur;
        cur = nxt;
      }
    }
    // Пролёты удаляются целиком.
    for (const m of [...members]) {
      const sp = roads.spanOf(m);
      if (sp) for (const s of sp.tiles) members.add(s);
    }
    if (!anchors.length) {
      for (const m of [...members]) {
        if (roads.roadDegree(m) <= 1 && roads.span[m] < 0) {
          anchors.push(m);
          members.delete(m);
        }
      }
      if (!anchors.length) {
        anchors.push(t);
        members.delete(t);
      }
    }
    if (!members.size) return null;
    const bonus = { roads: 0, bridges: 0, tunnels: 0 };
    const spans = new Set();
    for (const m of members) {
      if (roads.paid[m]) bonus.roads++;
      if (roads.span[m] >= 0) spans.add(roads.span[m]);
    }
    for (const id of spans) {
      const sp = roads.spans.get(id);
      if (sp) bonus[sp.kind === KIND.BRIDGE ? 'bridges' : 'tunnels']++;
    }
    return { members, anchors: [...new Set(anchors)], bonus, start: t };
  }

  deleteSelection() {
    const sel = this.selection;
    if (!sel) return;
    const refund = emptyRefund();
    for (const t of sel.members) if (this.roads.kind[t]) this.roads.removeTile(t, refund);
    const r2 = this.roads.commit({ type: 'erase', tiles: [...sel.members] });
    for (const k in r2) refund[k] += r2[k];
    this.game.resources.add(refund);
    this.selection = null;
    this.game.onSelectionChanged(null);
    this.game.onErased({ count: sel.members.size, refund, tiles: [...sel.members] });
  }

  clearSelection() {
    if (this.selection) {
      this.selection = null;
      this.game.onSelectionChanged(null);
    }
  }

  /** Состояние для подсказки при наведении (десктоп). */
  setHover(wx, wy) {
    this.hoverTile = wx === null ? -1 : this.tileAt(wx, wy);
  }

  /** Строит путь программно (демо-режим и автотесты): игнорирует бюджет. */
  buildPathFree(path) {
    const roads = this.roads;
    let placed = 0;
    for (const t of path) {
      if (roads.kind[t]) continue;
      const ter = this.map.terrain[t];
      const kind = ter === TERRAIN.WATER ? KIND.BRIDGE : ter === TERRAIN.MOUNTAIN ? KIND.TUNNEL : KIND.ROAD;
      roads.placeTile(t, kind, { paid: false, delay: placed * 0.03 });
      placed++;
    }
    for (let i = 1; i < path.length; i++) {
      const d = this.grid.dirBetween(path[i - 1], path[i]);
      if (d >= 0) roads.connect(path[i - 1], path[i]);
    }
    // Непрерывные участки над водой/горами становятся пролётами.
    let run = null;
    for (let i = 0; i <= path.length; i++) {
      const t = path[i];
      const k = t === undefined ? KIND.ROAD : roads.kind[t];
      const isSpan = (k === KIND.BRIDGE || k === KIND.TUNNEL) && roads.span[t] < 0;
      if (isSpan && run && run.kind === k) {
        run.tiles.push(t);
        continue;
      }
      if (run && run.tiles.length) roads.createSpan(run.kind, run.dir, run.tiles);
      run = isSpan ? { kind: k, dir: this.grid.dirBetween(path[i - 1], t), tiles: [t] } : null;
    }
    roads.commit({ type: 'build', tiles: path.slice(), auto: true });
    return placed;
  }
}

export { REASONS, dirFromDelta };
