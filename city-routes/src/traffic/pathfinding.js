// Поиск маршрутов: A* для пути точка-точка и Дейкстра от здания назначения
// для выбора ближайшего подходящего дома. Узлы зданий — тупиковые:
// через чужое здание проехать нельзя.
import { SIM } from '../config.js';
import { MinHeap } from '../utils/heap.js';
import { CTRL } from '../roads/intersections.js';

const NODE_PENALTY = [0, 0.4, 0.28, 0.18];

export class PathFinder {
  constructor(traffic) {
    this.traffic = traffic;
    this.roads = traffic.roads;
    const cap = this.roads.nodeCap;
    this.g = new Float64Array(cap);
    this.seen = new Uint32Array(cap);
    this.closed = new Uint32Array(cap);
    this.prev = new Int32Array(cap);
    this.stamp = 0;
    this.heap = new MinHeap(1024);
    /** Кэш деревьев кратчайших путей от зданий назначения. */
    this.trees = new Map();
  }

  _nextStamp() {
    this.stamp++;
    if (this.stamp > 0xfffffff0) {
      this.seen.fill(0);
      this.closed.fill(0);
      this.stamp = 1;
    }
    return this.stamp;
  }

  edgeCost(a, b, len, dynamic) {
    const tm = this.traffic;
    let cost = len / SIM.maxSpeed;
    if (b < this.roads.N) {
      const t = tm.ctrlType[b];
      if (t) cost += NODE_PENALTY[t];
    }
    if (dynamic) {
      const lane = tm.lanes.get(tm.laneKey(a, b));
      if (lane) cost += (len / SIM.maxSpeed) * lane.load * 3 + lane.cars.length * 0.12;
      if (b < this.roads.N && tm.ctrlType[b]) {
        const st = tm.nodes.get(b);
        if (st) cost += st.queue * 0.35;
      }
    }
    return cost;
  }

  /** Кратчайший путь start -> goal (массив узлов) или null. */
  astar(start, goal, dynamic = false) {
    if (start === goal) return [start];
    const roads = this.roads;
    const N = roads.N;
    const stamp = this._nextStamp();
    const { g, seen, closed, prev, heap } = this;
    const gx = roads.nodeX[goal];
    const gy = roads.nodeY[goal];
    // С шоссе машины едут быстрее обычного — эвристика должна это учитывать.
    const invSpeed = 1 / (SIM.maxSpeed * (roads.highways.size ? SIM.highwaySpeed : 1));
    heap.clear();
    g[start] = 0;
    seen[start] = stamp;
    prev[start] = -1;
    heap.push(start, Math.hypot(roads.nodeX[start] - gx, roads.nodeY[start] - gy) * invSpeed);
    const conn = roads.conn;
    const link = roads.link;
    const hwMask = roads.hwMask;
    const hwAt = roads.hwAt;
    const offs = roads.grid.offsets;
    let expanded = 0;
    while (heap.size) {
      const node = heap.pop();
      if (closed[node] === stamp) continue;
      closed[node] = stamp;
      if (node === goal) return this._reconstruct(goal);
      if (++expanded > 60000) break;
      if (node >= N && node !== start) continue; // через здания не ездим
      const gn = g[node];
      const visit = (nb, len) => {
        if (nb >= N && nb !== goal) return;
        if (closed[nb] === stamp) return;
        const ng = gn + this.edgeCost(node, nb, len, dynamic);
        if (seen[nb] !== stamp || ng < g[nb]) {
          seen[nb] = stamp;
          g[nb] = ng;
          prev[nb] = node;
          const h = Math.hypot(roads.nodeX[nb] - gx, roads.nodeY[nb] - gy) * invSpeed;
          heap.push(nb, ng + h);
        }
      };
      if (node >= N) {
        const bn = roads.buildingNodes[node - N];
        if (bn) visit(bn.driveway, 1);
        continue;
      }
      const c = conn[node];
      if (c) {
        for (let d = 0; d < 8; d++) {
          if ((c >> d) & 1) visit(node + offs[d], d & 1 ? Math.SQRT2 : 1);
        }
      }
      if (link[node] >= 0) visit(N + link[node], 1);
      const hm = hwMask[node];
      if (hm) {
        for (let d = 0; d < 8; d++) {
          if (!((hm >> d) & 1)) continue;
          const h = hwAt.get(node * 8 + d);
          if (h) visit(h.a === node ? h.b : h.a, h.len / SIM.highwaySpeed);
        }
      }
    }
    return null;
  }

  _reconstruct(goal) {
    const path = [];
    for (let n = goal; n !== -1; n = this.prev[n]) {
      path.push(n);
      if (path.length > 100000) break;
    }
    return path.reverse();
  }

  /** Стоимость оставшейся части маршрута (для сравнения при объезде пробок). */
  routeCost(route, from, dynamic = true) {
    let cost = 0;
    for (let k = from; k < route.length - 1; k++) {
      const a = route[k];
      const b = route[k + 1];
      cost += this.edgeCost(a, b, this.roads.edgeTravelLength(a, b), dynamic);
    }
    return cost;
  }

  /**
   * Полное дерево кратчайших путей от здания назначения.
   * Возвращает { version, houses: [{ house, dist }], prev }.
   */
  destinationTree(dest) {
    const roads = this.roads;
    const cached = this.trees.get(dest.index);
    if (cached && cached.version === roads.version) return cached;
    const N = roads.N;
    const source = dest.node;
    const stamp = this._nextStamp();
    const { g, seen, closed, heap } = this;
    const prev = cached && cached.prev.length === roads.nodeCap ? cached.prev : new Int32Array(roads.nodeCap);
    const houses = [];
    heap.clear();
    g[source] = 0;
    seen[source] = stamp;
    prev[source] = -1;
    heap.push(source, 0);
    const conn = roads.conn;
    const link = roads.link;
    const hwMask = roads.hwMask;
    const hwAt = roads.hwAt;
    const offs = roads.grid.offsets;
    const buildings = this.traffic.game.buildings;
    while (heap.size) {
      const node = heap.pop();
      if (closed[node] === stamp) continue;
      closed[node] = stamp;
      const gn = g[node];
      if (node >= N && node !== source) {
        const b = buildings.list[node - N];
        if (b && b.kind === 'house') houses.push({ house: b, dist: gn });
        continue;
      }
      const visit = (nb, len) => {
        if (closed[nb] === stamp) return;
        const ng = gn + this.edgeCost(node, nb, len, false);
        if (seen[nb] !== stamp || ng < g[nb]) {
          seen[nb] = stamp;
          g[nb] = ng;
          prev[nb] = node;
          heap.push(nb, ng);
        }
      };
      if (node >= N) {
        const bn = roads.buildingNodes[node - N];
        if (bn) visit(bn.driveway, 1);
        continue;
      }
      const c = conn[node];
      if (c) {
        for (let d = 0; d < 8; d++) {
          if ((c >> d) & 1) visit(node + offs[d], d & 1 ? Math.SQRT2 : 1);
        }
      }
      if (link[node] >= 0) visit(N + link[node], 1);
      const hm = hwMask[node];
      if (hm) {
        for (let d = 0; d < 8; d++) {
          if (!((hm >> d) & 1)) continue;
          const h = hwAt.get(node * 8 + d);
          if (h) visit(h.a === node ? h.b : h.a, h.len / SIM.highwaySpeed);
        }
      }
    }
    const tree = { version: roads.version, houses, prev, source };
    this.trees.set(dest.index, tree);
    return tree;
  }

  /** Маршрут дом -> назначение по дереву (дерево хранит указатели к источнику). */
  routeFromTree(tree, houseNode) {
    const route = [];
    for (let n = houseNode; n !== -1; n = tree.prev[n]) {
      route.push(n);
      if (n === tree.source) return route;
      if (route.length > 100000) break;
    }
    return null;
  }

  invalidate() {
    this.trees.clear();
  }
}
