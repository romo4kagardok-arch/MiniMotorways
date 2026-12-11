// Дорожная сеть — граф с явными соединениями между соседними клетками
// (8 направлений). Две параллельные дороги не сливаются сами по себе:
// соединение появляется только там, где игрок провёл дорогу.
//
// Узлы графа: клетки 0..N-1 и виртуальные узлы зданий N + индекс здания.
// Здание соединено ровно с одной клеткой — своим подъездом (driveway).
import { DIRS, DIR_LEN, MAX_BUILDINGS, SIM, TERRAIN, opposite } from '../config.js';
import { Emitter } from '../utils/events.js';
import { highwayGeometry } from './highways.js';
import { dirFromDelta } from '../map/grid.js';
import { bytesToBase64, base64ToBytes } from '../utils/codec.js';

export const KIND = { NONE: 0, ROAD: 1, BRIDGE: 2, TUNNEL: 3 };

const POPCOUNT = new Uint8Array(256);
for (let i = 0; i < 256; i++) {
  let c = 0;
  for (let b = i; b; b >>= 1) c += b & 1;
  POPCOUNT[i] = c;
}

export function emptyRefund() {
  return { roads: 0, bridges: 0, tunnels: 0, signals: 0, roundabouts: 0, highways: 0 };
}

export class RoadManager {
  constructor(map) {
    this.map = map;
    this.grid = map.grid;
    this.w = map.w;
    this.h = map.h;
    this.N = map.size;
    this.nodeCap = this.N + MAX_BUILDINGS;
    const n = this.N;
    this.kind = new Uint8Array(n);
    this.conn = new Uint8Array(n);
    this.locked = new Uint8Array(n);
    this.paid = new Uint8Array(n);
    this.link = new Int32Array(n).fill(-1);
    this.span = new Int32Array(n).fill(-1);
    this.spans = new Map();
    this.nextSpanId = 1;
    /** Особые перекрёстки: клетка -> 'signal' | 'roundabout'. */
    this.special = new Map();
    /**
     * Шоссе: ребро между двумя удалёнными клетками. hwMask — направления выезда
     * на шоссе у клетки (заняты как подходы перекрёстка), hwAt: клетка*8+dir -> шоссе.
     */
    this.hwMask = new Uint8Array(n);
    this.highways = new Map();
    this.hwAt = new Map();
    this.nextHwId = 1;
    /** Индекс здания -> { driveway, door, dir (от подъезда к двери) }. */
    this.buildingNodes = [];
    this.nodeX = new Float32Array(this.nodeCap);
    this.nodeY = new Float32Array(this.nodeCap);
    for (let i = 0; i < n; i++) {
      this.nodeX[i] = (i % this.w) + 0.5;
      this.nodeY[i] = ((i / this.w) | 0) + 0.5;
    }
    this.version = 0;
    this.tileCount = 0;
    this.events = new Emitter();
    /** Анимация появления клеток: клетка -> время начала. */
    this.anim = new Map();
    this.time = 0;
  }

  // --- Запросы ---------------------------------------------------------------

  isRoad(i) {
    return this.kind[i] !== KIND.NONE;
  }

  hasConn(i, d) {
    return ((this.conn[i] >> d) & 1) === 1;
  }

  roadDegree(i) {
    return POPCOUNT[this.conn[i]];
  }

  /** Степень узла с учётом подключённого здания и шоссе. */
  degree(i) {
    return POPCOUNT[this.conn[i] | this.hwMask[i]] + (this.link[i] >= 0 ? 1 : 0);
  }

  // --- Шоссе -----------------------------------------------------------------

  /** Шоссе между клетками a и b или null. */
  hwBetween(a, b) {
    if (a >= this.N || b >= this.N) return null;
    const m = this.hwMask[a];
    if (!m) return null;
    for (let d = 0; d < 8; d++) {
      if (!((m >> d) & 1)) continue;
      const h = this.hwAt.get(a * 8 + d);
      if (h && (h.a === a ? h.b : h.a) === b) return h;
    }
    return null;
  }

  hwOther(h, node) {
    return node === h.a ? h.b : h.a;
  }

  hwDirAt(h, node) {
    return node === h.a ? h.da : h.db;
  }

  /** Направление d у клетки занято дорогой, шоссе или подъездом здания. */
  dirTaken(i, d) {
    if (((this.conn[i] | this.hwMask[i]) >> d) & 1) return true;
    const l = this.link[i];
    return l >= 0 && this.buildingNodes[l] && this.buildingNodes[l].dir === d;
  }

  addHighway(a, b, da, db, ownA = false, ownB = false) {
    const geo = highwayGeometry(this.w, a, b, da, db);
    const h = { id: this.nextHwId++, a, b, da, db, ownA, ownB, ...geo };
    this.highways.set(h.id, h);
    this.hwAt.set(a * 8 + da, h);
    this.hwAt.set(b * 8 + db, h);
    this.hwMask[a] |= 1 << da;
    this.hwMask[b] |= 1 << db;
    return h;
  }

  /** Убирает шоссе (+1 шоссе в возврат) и оставшиеся без связей собственные съезды. */
  removeHighway(h, refund = emptyRefund()) {
    if (!this.highways.has(h.id)) return refund;
    this.highways.delete(h.id);
    this.hwAt.delete(h.a * 8 + h.da);
    this.hwAt.delete(h.b * 8 + h.db);
    this.hwMask[h.a] &= ~(1 << h.da);
    this.hwMask[h.b] &= ~(1 << h.db);
    refund.highways++;
    for (const [t, own] of [[h.a, h.ownA], [h.b, h.ownB]]) {
      if (own && this.kind[t] && !this.conn[t] && !this.hwMask[t] && this.link[t] < 0 && !this.locked[t]) {
        this._clearTile(t, refund);
      }
    }
    return refund;
  }

  isBuildingNode(node) {
    return node >= this.N;
  }

  hasEdge(a, b) {
    const N = this.N;
    if (a < N && b < N) {
      const d = this.grid.dirBetween(a, b);
      if (d >= 0) return this.hasConn(a, d);
      return this.hwBetween(a, b) !== null;
    }
    if (a >= N && b < N) return this.link[b] === a - N;
    if (b >= N && a < N) return this.link[a] === b - N;
    return false;
  }

  dirBetweenNodes(a, b) {
    const N = this.N;
    if (a < N && b < N) {
      const d = this.grid.dirBetween(a, b);
      if (d >= 0) return d;
      const h = this.hwBetween(a, b);
      return h ? this.hwDirAt(h, a) : -1;
    }
    if (a < N && b >= N) {
      const bn = this.buildingNodes[b - N];
      return bn ? bn.dir : -1;
    }
    if (a >= N && b < N) {
      const bn = this.buildingNodes[a - N];
      return bn ? opposite(bn.dir) : -1;
    }
    return -1;
  }

  edgeLength(a, b) {
    if (a < this.N && b < this.N) {
      const d = this.grid.dirBetween(a, b);
      if (d >= 0) return DIR_LEN[d];
      const h = this.hwBetween(a, b);
      return h ? h.len : 1;
    }
    return 1;
  }

  /** Длина ребра «во времени»: по шоссе едут быстрее. */
  edgeTravelLength(a, b) {
    const h = a < this.N && b < this.N && this.grid.dirBetween(a, b) < 0 ? this.hwBetween(a, b) : null;
    return h ? h.len / SIM.highwaySpeed : this.edgeLength(a, b);
  }

  /** Половина ребра a-b, примыкающая к узлу a (для поз машин у перекрёстка). */
  halfLen(a, b) {
    if (a >= this.N || b >= this.N) return 0.5;
    const d = this.grid.dirBetween(a, b);
    if (d >= 0) return DIR_LEN[d] * 0.5;
    const h = this.hwBetween(a, b);
    return h ? DIR_LEN[this.hwDirAt(h, a)] * 0.5 : 0.5;
  }

  /** Обход соседей узла: fn(neighbor, dir, length). */
  forEachNeighbor(node, fn) {
    const N = this.N;
    if (node >= N) {
      const bn = this.buildingNodes[node - N];
      if (bn) fn(bn.driveway, opposite(bn.dir), 1);
      return;
    }
    const c = this.conn[node];
    if (c) {
      const offs = this.grid.offsets;
      for (let d = 0; d < 8; d++) {
        if ((c >> d) & 1) fn(node + offs[d], d, DIR_LEN[d]);
      }
    }
    const l = this.link[node];
    if (l >= 0) fn(N + l, this.buildingNodes[l].dir, 1);
    const m = this.hwMask[node];
    if (m) {
      for (let d = 0; d < 8; d++) {
        if (!((m >> d) & 1)) continue;
        const h = this.hwAt.get(node * 8 + d);
        if (h) fn(this.hwOther(h, node), d, h.len);
      }
    }
  }

  /** Направления всех подходов к узлу (для светофоров и колец). */
  approachDirs(node) {
    const out = [];
    if (node >= this.N) return out;
    const c = this.conn[node] | this.hwMask[node];
    for (let d = 0; d < 8; d++) if ((c >> d) & 1) out.push(d);
    const l = this.link[node];
    if (l >= 0) out.push(this.buildingNodes[l].dir);
    return out;
  }

  /**
   * Проверка диагонального соединения a -> a+DIRS[d].
   * Возвращает null, если можно, иначе код причины.
   */
  diagonalBlock(a, d) {
    if ((d & 1) === 0) return null;
    const x = a % this.w;
    const y = (a / this.w) | 0;
    const [dx, dy] = DIRS[d];
    const c1 = y * this.w + (x + dx);
    const c2 = (y + dy) * this.w + x;
    for (const c of [c1, c2]) {
      if (this.map.building[c] >= 0) return 'building';
      const t = this.map.terrain[c];
      if (t === TERRAIN.MOUNTAIN || t === TERRAIN.RESERVE) return 'corner';
    }
    const dc = dirFromDelta(-dx, dy);
    if (this.hasConn(c1, dc)) return 'cross';
    // Диагональный съезд шоссе тоже занимает угол клетки.
    if ((this.hwMask[c1] >> dc) & 1 || (this.hwMask[c2] >> opposite(dc)) & 1) return 'cross';
    return null;
  }

  /** Диагональ, которую пересекает диагональ a->d (пара клеток углов). */
  crossingPair(a, d) {
    const x = a % this.w;
    const y = (a / this.w) | 0;
    const [dx, dy] = DIRS[d];
    return [y * this.w + (x + dx), (y + dy) * this.w + x];
  }

  spanOf(i) {
    const id = this.span[i];
    return id >= 0 ? this.spans.get(id) : null;
  }

  // --- Изменение -------------------------------------------------------------

  connect(a, b) {
    const d = this.grid.dirBetween(a, b);
    if (d < 0) return false;
    this.conn[a] |= 1 << d;
    this.conn[b] |= 1 << opposite(d);
    return true;
  }

  disconnect(a, b) {
    const d = this.grid.dirBetween(a, b);
    if (d < 0) return;
    this.conn[a] &= ~(1 << d);
    this.conn[b] &= ~(1 << opposite(d));
  }

  placeTile(i, kind, { locked = false, paid = false, delay = 0, animate = true } = {}) {
    if (this.kind[i] !== KIND.NONE) return false;
    this.kind[i] = kind;
    this.paid[i] = paid ? 1 : 0;
    this.locked[i] = locked ? 1 : 0;
    this.tileCount++;
    if (kind !== KIND.BRIDGE) this.map.clearTrees(i);
    if (animate) this.anim.set(i, this.time + delay);
    return true;
  }

  createSpan(kind, dir, tiles) {
    const id = this.nextSpanId++;
    this.spans.set(id, { id, kind, dir, tiles: tiles.slice() });
    for (const t of tiles) this.span[t] = id;
    return id;
  }

  _clearTile(i, refund) {
    const hws = [];
    if (this.hwMask[i]) {
      for (let d = 0; d < 8; d++) {
        const h = (this.hwMask[i] >> d) & 1 ? this.hwAt.get(i * 8 + d) : null;
        if (h) hws.push(h);
      }
    }
    const c = this.conn[i];
    for (let d = 0; d < 8; d++) {
      if ((c >> d) & 1) {
        const n = i + this.grid.offsets[d];
        this.conn[n] &= ~(1 << opposite(d));
      }
    }
    this.conn[i] = 0;
    const sp = this.special.get(i);
    if (sp) {
      refund[sp === 'signal' ? 'signals' : 'roundabouts']++;
      this.special.delete(i);
    }
    if (this.paid[i]) refund.roads++;
    this.kind[i] = KIND.NONE;
    this.paid[i] = 0;
    this.locked[i] = 0;
    this.span[i] = -1;
    this.anim.delete(i);
    this.tileCount--;
    // Шоссе с этим концом исчезает (после очистки клетки, чтобы не зациклиться).
    for (const h of hws) this.removeHighway(h, refund);
  }

  /** Удаление клетки (или всего пролёта моста/тоннеля). Подъезды зданий удалить нельзя. */
  removeTile(i, refund = emptyRefund()) {
    if (!this.kind[i] || this.locked[i]) return null;
    const id = this.span[i];
    if (id >= 0) return this.removeSpan(id, refund);
    this._clearTile(i, refund);
    return refund;
  }

  removeSpan(id, refund = emptyRefund()) {
    const sp = this.spans.get(id);
    if (!sp) return refund;
    for (const t of sp.tiles) if (this.kind[t]) this._clearTile(t, refund);
    refund[sp.kind === KIND.BRIDGE ? 'bridges' : 'tunnels']++;
    this.spans.delete(id);
    return refund;
  }

  setSpecial(i, type) {
    this.special.set(i, type);
  }

  removeSpecial(i, refund = emptyRefund()) {
    const sp = this.special.get(i);
    if (!sp) return refund;
    this.special.delete(i);
    refund[sp === 'signal' ? 'signals' : 'roundabouts']++;
    return refund;
  }

  /** Перекрёсток, на который можно поставить светофор или кольцо. */
  canHoldSpecial(i) {
    return this.kind[i] === KIND.ROAD && this.degree(i) >= 3;
  }

  /** Снимает светофоры и кольца с клеток, которые перестали быть перекрёстками. */
  validateSpecials(refund = emptyRefund()) {
    for (const [i] of [...this.special]) {
      if (!this.canHoldSpecial(i)) this.removeSpecial(i, refund);
    }
    return refund;
  }

  attachBuilding(b) {
    const bn = {
      driveway: b.driveway,
      door: b.doorTile,
      dir: this.grid.dirBetween(b.driveway, b.doorTile),
    };
    this.buildingNodes[b.index] = bn;
    const node = this.N + b.index;
    this.nodeX[node] = (b.doorTile % this.w) + 0.5;
    this.nodeY[node] = ((b.doorTile / this.w) | 0) + 0.5;
    if (!this.kind[b.driveway]) this.placeTile(b.driveway, KIND.ROAD, { locked: true, paid: false });
    else this.locked[b.driveway] = 1;
    this.link[b.driveway] = b.index;
  }

  /** Фиксирует изменение сети: увеличивает версию и оповещает подписчиков. */
  commit(info = {}) {
    const refund = this.validateSpecials(emptyRefund());
    this.version++;
    this.events.emit('change', { ...info, refund });
    return refund;
  }

  // --- Сохранение ------------------------------------------------------------

  serialize() {
    return {
      kind: bytesToBase64(this.kind),
      conn: bytesToBase64(this.conn),
      locked: bytesToBase64(this.locked),
      paid: bytesToBase64(this.paid),
      spans: [...this.spans.values()].map((s) => [s.kind, s.dir, s.tiles]),
      special: [...this.special.entries()],
      highways: [...this.highways.values()].map((h) => [h.a, h.b, h.da, h.db, h.ownA ? 1 : 0, h.ownB ? 1 : 0]),
    };
  }

  restore(data) {
    const n = this.N;
    this.kind.set(base64ToBytes(data.kind, n));
    this.conn.set(base64ToBytes(data.conn, n));
    this.locked.set(base64ToBytes(data.locked, n));
    this.paid.set(base64ToBytes(data.paid, n));
    this.tileCount = 0;
    for (let i = 0; i < n; i++) {
      const k = this.kind[i];
      if (k > KIND.TUNNEL) throw new Error('Повреждённый тип дороги');
      if (k) {
        this.tileCount++;
        if (k !== KIND.BRIDGE) this.map.trees[i] = 0;
      } else if (this.conn[i]) {
        throw new Error('Соединение у пустой клетки');
      }
    }
    // Соединения должны быть симметричными и вести к дорогам.
    for (let i = 0; i < n; i++) {
      const c = this.conn[i];
      for (let d = 0; d < 8; d++) {
        if (!((c >> d) & 1)) continue;
        const j = this.grid.neighbor(i, d);
        if (j < 0 || !this.kind[j] || !this.hasConn(j, opposite(d))) throw new Error('Несимметричное соединение');
      }
    }
    this.spans.clear();
    this.span.fill(-1);
    for (const [kind, dir, tiles] of data.spans || []) {
      if (!Array.isArray(tiles) || tiles.some((t) => !(t >= 0 && t < n) || !this.kind[t])) throw new Error('Повреждённый пролёт');
      this.createSpan(kind, dir, tiles);
    }
    this.special.clear();
    for (const [i, type] of data.special || []) {
      if (type === 'signal' || type === 'roundabout') this.special.set(i, type);
    }
    this.highways.clear();
    this.hwAt.clear();
    this.hwMask.fill(0);
    this.nextHwId = 1;
    for (const e of Array.isArray(data.highways) ? data.highways : []) {
      const [a, b, da, db, oa, ob] = Array.isArray(e) ? e : [];
      const okTile = (t) => Number.isInteger(t) && t >= 0 && t < n && this.kind[t] === KIND.ROAD;
      const okDir = (d) => Number.isInteger(d) && d >= 0 && d < 8;
      if (!okTile(a) || !okTile(b) || a === b || !okDir(da) || !okDir(db)) throw new Error('Повреждённое шоссе');
      if (((this.conn[a] | this.hwMask[a]) >> da) & 1 || ((this.conn[b] | this.hwMask[b]) >> db) & 1) throw new Error('Шоссе пересекается с дорогой');
      const dist = Math.hypot((a % this.w) - (b % this.w), ((a / this.w) | 0) - ((b / this.w) | 0));
      if (dist < SIM.highwayMin - 0.01 || dist > SIM.highwayMax + 0.01) throw new Error('Неверная длина шоссе');
      this.addHighway(a, b, da, db, oa === 1, ob === 1);
    }
    this.anim.clear();
  }
}
