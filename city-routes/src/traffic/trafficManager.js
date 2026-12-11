// Управление транспортом: диспетчеризация машин, движение по полосам,
// очереди, проезд перекрёстков, парковка, перестроение маршрутов.
//
// Модель: каждое направленное ребро графа — полоса (lane) с упорядоченной
// очередью машин. Машина держит дистанцию до впереди идущей; перед
// регулируемым узлом она останавливается у стоп-линии и запрашивает проезд.
// Контроллер узла выдаёт разрешение, если траектория не конфликтует с уже
// проезжающими машинами и на выезде есть место (правило «не блокируй перекрёсток»).
import { SIM } from '../config.js';
import { Car } from './car.js';
import { PathFinder } from './pathfinding.js';
import { Congestion } from './congestion.js';
import {
  CTRL, NodeState, evalPiece, pieceVisualLength, movementsConflict,
  createSignal, updateSignal, signalIsGreen, ringCanEnter, RING_ENTRY,
} from '../roads/intersections.js';
import { KIND } from '../roads/roadManager.js';
import { sampleHighway } from '../roads/highways.js';
import { clamp, mod, TAU } from '../utils/math.js';

const SPACING = SIM.carLength + SIM.minGap;
const POSE = {};

export class TrafficManager {
  constructor(game) {
    this.game = game;
    this.roads = game.roads;
    this.buildings = game.buildings;
    this.events = game.events;
    this.cars = [];
    this.lanes = new Map();
    this.nodes = new Map();
    this.ctrlType = new Uint8Array(this.roads.N);
    this.pathfinder = new PathFinder(this);
    this.congestion = new Congestion(this);
    this.nextId = 1;
    this.time = 0;
    this.dispatchT = 0.4;
    this.routesDirty = false;
    this.needsCompact = false;
    this.stats = { vanished: 0, honks: 0 };
    this._waiting = new Int32Array(8);
    this._blocked = [];
    this._ring = [];
    this._unsub = this.roads.events.on('change', () => this.onRoadsChanged());
    this.refreshControl();
  }

  destroy() {
    if (this._unsub) this._unsub();
  }

  // --- Вспомогательное -------------------------------------------------------

  laneKey(a, b) {
    return a * this.roads.nodeCap + b;
  }

  getLane(a, b) {
    const key = this.laneKey(a, b);
    let lane = this.lanes.get(key);
    if (!lane) {
      lane = { key, from: a, to: b, len: this.roads.edgeLength(a, b), hw: this.roads.hwBetween(a, b), cars: [], reserved: 0, load: 0 };
      this.lanes.set(key, lane);
    }
    return lane;
  }

  refreshControl() {
    const r = this.roads;
    const ct = this.ctrlType;
    for (let i = 0; i < r.N; i++) {
      if (!r.kind[i]) {
        ct[i] = CTRL.NONE;
        continue;
      }
      const sp = r.special.get(i);
      if (sp === 'signal') ct[i] = CTRL.SIGNAL;
      else if (sp === 'roundabout') ct[i] = CTRL.ROUNDABOUT;
      else ct[i] = r.degree(i) >= 3 ? CTRL.YIELD : CTRL.NONE;
    }
    for (const [id, st] of this.nodes) {
      const t = ct[id];
      if (!t) {
        if (!st.occupants.length) this.nodes.delete(id);
        continue;
      }
      if (t !== st.type) st.setType(t);
      if (t === CTRL.SIGNAL) {
        const groups = createSignal(r.approachDirs(id));
        const same = st.signal && JSON.stringify(st.signal.groups) === JSON.stringify(groups.groups);
        if (!same) st.signal = groups;
      }
    }
  }

  getNode(n) {
    if (n >= this.roads.N) return null;
    const t = this.ctrlType[n];
    if (!t) return null;
    let st = this.nodes.get(n);
    if (!st) {
      st = new NodeState(n, t);
      if (t === CTRL.SIGNAL) st.signal = createSignal(this.roads.approachDirs(n));
      this.nodes.set(n, st);
    } else if (st.type !== t) {
      st.setType(t);
    }
    return st;
  }

  onRoadsChanged() {
    this.refreshControl();
    this.routesDirty = true;
  }

  routeValid(route, from) {
    for (let k = from; k < route.length - 1; k++) {
      if (!this.roads.hasEdge(route[k], route[k + 1])) return false;
    }
    return true;
  }

  hasSpace(lane, radius) {
    const n = lane.cars.length;
    const tailRear = n ? lane.cars[n - 1].d - SIM.carLength * 0.5 : lane.len;
    return tailRear - lane.reserved * SPACING >= radius + SIM.carLength + SIM.minGap;
  }

  laneHasEntry(lane) {
    const n = lane.cars.length;
    return (!n || lane.cars[n - 1].d >= SPACING) && lane.reserved === 0;
  }

  // --- Главный шаг -----------------------------------------------------------

  update(dt) {
    this.time += dt;
    if (this.routesDirty) {
      this.routesDirty = false;
      this.revalidate();
    }
    this.processDepartures();
    const cars = this.cars;
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i];
      if (c.lane && !c.removed) this.updateCar(c, dt);
    }
    for (const st of this.nodes.values()) this.processNode(st, dt);
    this.updateParking(dt);
    this.dispatchT -= dt;
    if (this.dispatchT <= 0) {
      this.dispatchT = SIM.dispatchInterval;
      this.dispatch();
    }
    this.congestion.update(dt);
    this.maintenance(dt);
    if (this.needsCompact) {
      this.cars = this.cars.filter((c) => !c.removed);
      this.needsCompact = false;
    }
    for (const c of this.cars) if (c.lane) this.computePose(c);
  }

  // --- Движение машины ---------------------------------------------------------

  updateCar(car, dt) {
    const lane = car.lane;
    const route = car.route;
    const e = car.e;
    const L = lane.len;
    const laneCars = lane.cars;
    const idx = laneCars.indexOf(car);
    let limit = 1e9;
    if (idx > 0) limit = laneCars[idx - 1].d - car.d - SPACING;
    const b = route[e + 1];
    const last = e + 2 >= route.length;
    let vmax = lane.hw ? SIM.maxSpeed * SIM.highwaySpeed : SIM.maxSpeed;

    if (last) {
      if (car.state === 'stuck') {
        limit = Math.min(limit, L - SIM.yieldRadius - SIM.carLength * 0.5 - car.d);
      } else if (car.state === 'outbound' && !car.parkGranted) {
        const dest = car.dest;
        const stopAt = L - 0.6;
        if (stopAt - car.d < 0.9 && dest.parked.length + dest.incoming < dest.slots) {
          car.parkGranted = true;
          dest.incoming++;
        }
        if (!car.parkGranted) limit = Math.min(limit, stopAt - car.d);
      }
    } else {
      const st = this.getNode(b);
      if (st && car.grantNode !== b) {
        const dist = L - st.radius - SIM.carLength * 0.5 - car.d;
        limit = Math.min(limit, dist);
        if (dist < st.requestDist) {
          if (car.reqSince < 0) car.reqSince = this.time;
          car.reqDist = dist;
          st.requests.push(car);
        }
        if (st.type === CTRL.YIELD && dist < 0.9) {
          vmax = Math.min(vmax, SIM.maxSpeed * (0.32 + 0.68 * Math.max(0, dist) / 0.9));
        } else if (st.type === CTRL.ROUNDABOUT && dist < 0.9) {
          vmax = Math.min(vmax, SIM.maxSpeed * 0.68);
        }
      }
      if (idx === 0) {
        const next = this.lanes.get(this.laneKey(b, route[e + 2]));
        if (next && next.cars.length) {
          const tail = next.cars[next.cars.length - 1];
          if (tail !== car) limit = Math.min(limit, L - car.d + tail.d - SPACING);
        }
      }
    }

    if (car.grantNode >= 0) {
      const gst = this.nodes.get(car.grantNode);
      if (gst && gst.type === CTRL.ROUNDABOUT) {
        vmax = Math.min(vmax, SIM.maxSpeed * 0.8);
        if (car.ringNode === car.grantNode) limit = Math.min(limit, this.ringLimit(car, gst));
      }
    }

    const scale = car.scale || 1;
    const limVis = limit / scale;
    const vStop = limVis > 0 ? Math.sqrt(2 * SIM.decel * limVis) : 0;
    const target = Math.min(vmax, vStop);
    if (car.v < target) car.v = Math.min(target, car.v + SIM.accel * dt);
    else car.v = Math.max(target, car.v - SIM.hardDecel * dt);
    let adv = car.v * dt * scale;
    if (adv > limit) {
      adv = Math.max(0, limit);
      car.v = Math.min(car.v, adv / dt / scale);
    }
    car.braking = target < vmax * 0.9 && car.v < vmax * 0.9;
    if (car.v < 0.05) car.wait += dt;
    else if (car.v > 0.35) car.wait = Math.max(0, car.wait - dt * 4);
    car.d += adv;

    if (car.d >= L) {
      if (last) {
        if (car.state === 'stuck') car.d = L - 0.001;
        else {
          this.arrive(car);
          return;
        }
      } else {
        const next = this.getLane(b, route[e + 2]);
        const i = laneCars.indexOf(car);
        if (i >= 0) laneCars.splice(i, 1);
        car.d -= L;
        car.e = e + 1;
        car.lane = next;
        next.cars.push(car);
        if (car.reservedLane === next) {
          next.reserved = Math.max(0, next.reserved - 1);
          car.reservedLane = null;
        }
      }
    }

    if (car.grantNode >= 0 && car.lane && car.lane.from === car.grantNode) {
      const gst = this.nodes.get(car.grantNode);
      const R = gst ? gst.radius : SIM.yieldRadius;
      if (car.d >= R + SIM.carLength * 0.5) this.releaseGrant(car);
    }
    if (car.prevGrant >= 0 && car.lane) {
      const pst = this.nodes.get(car.prevGrant);
      const R = pst ? pst.radius : SIM.yieldRadius;
      if (car.lane.from !== car.prevGrant || car.d >= R + SIM.carLength * 0.5) this.leaveNode(car, car.prevGrant);
    }
  }

  /** Убирает машину из числа занимающих узел. */
  leaveNode(car, nodeId) {
    const st = this.nodes.get(nodeId);
    if (st) {
      const i = st.occupants.indexOf(car);
      if (i >= 0) st.occupants.splice(i, 1);
      if (!st.occupants.length && !this.ctrlType[st.id]) this.nodes.delete(st.id);
    }
    if (car.prevGrant === nodeId) car.prevGrant = -1;
  }

  ringLimit(car, st) {
    let lim = 1e9;
    const me = car.ringAngle;
    for (const o of st.occupants) {
      if (o === car || o.ringNode !== st.id) continue;
      const ahead = mod(me - o.ringAngle, TAU);
      if (ahead <= 0.001 || ahead > Math.PI) continue;
      const distVis = ahead * SIM.ringRadius - SPACING;
      lim = Math.min(lim, distVis * (car.scale || 1));
    }
    return lim;
  }

  releaseGrant(car, keepPrev = false) {
    if (!keepPrev && car.prevGrant >= 0) this.leaveNode(car, car.prevGrant);
    if (car.grantNode >= 0) {
      this.leaveNode(car, car.grantNode);
      car.grantNode = -1;
    }
    if (car.reservedLane) {
      car.reservedLane.reserved = Math.max(0, car.reservedLane.reserved - 1);
      car.reservedLane = null;
    }
  }

  // --- Перекрёстки -----------------------------------------------------------

  processNode(st, dt) {
    const reqs = st.requests;
    st.queue = reqs.length;
    if (st.type === CTRL.SIGNAL) {
      if (!st.signal) st.signal = createSignal(this.roads.approachDirs(st.id));
      const waiting = this._waiting.fill(0);
      for (const c of reqs) {
        const d = this.roads.dirBetweenNodes(st.id, c.route[c.e]);
        if (d >= 0) waiting[d]++;
      }
      updateSignal(st.signal, dt, waiting);
    }
    if (!reqs.length) return;
    if (reqs.length > 1) reqs.sort((a, b) => a.reqSince - b.reqSince);
    const blocked = this._blocked;
    blocked.length = 0;
    let ringCars = null;
    if (st.type === CTRL.ROUNDABOUT) {
      ringCars = this._ring;
      ringCars.length = 0;
      for (const o of st.occupants) if (o.ringNode === st.id) ringCars.push(o);
    }
    for (const car of reqs) {
      if (car.removed || car.grantNode === st.id || !car.lane) continue;
      if (car.reqDist > st.grantDist) continue;
      const route = car.route;
      const e = car.e;
      if (route[e + 1] !== st.id || e + 2 >= route.length) continue;
      const next = route[e + 2];
      const inD = this.roads.dirBetweenNodes(st.id, route[e]);
      const outD = this.roads.dirBetweenNodes(st.id, next);
      if (inD < 0 || outD < 0) continue;
      const mov = inD * 8 + outD;
      if (st.type === CTRL.SIGNAL && !signalIsGreen(st.signal, inD)) continue;
      let conflict = false;
      if (st.type === CTRL.ROUNDABOUT) {
        conflict = !ringCanEnter(st, inD, ringCars);
      } else {
        for (const o of st.occupants) {
          if (movementsConflict(mov, o.grantMov)) {
            conflict = true;
            break;
          }
        }
        if (!conflict) {
          for (const m of blocked) {
            if (movementsConflict(mov, m)) {
              conflict = true;
              break;
            }
          }
        }
      }
      if (conflict) {
        blocked.push(mov);
        continue;
      }
      const out = this.getLane(st.id, next);
      if (!this.hasSpace(out, st.radius)) continue;
      if (car.grantNode >= 0) {
        // Машина ещё в пределах предыдущего узла (короткий участок между
        // перекрёстками): запоминаем его, чтобы освободить, когда она отъедет.
        if (car.prevGrant >= 0) this.leaveNode(car, car.prevGrant);
        car.prevGrant = car.grantNode;
        car.grantNode = -1;
      }
      if (car.reservedLane) {
        car.reservedLane.reserved = Math.max(0, car.reservedLane.reserved - 1);
        car.reservedLane = null;
      }
      car.grantNode = st.id;
      car.grantMov = mov;
      car.reqSince = -1;
      st.occupants.push(car);
      out.reserved++;
      car.reservedLane = out;
      if (ringCars) ringCars.push({ ringAngle: RING_ENTRY[inD] });
    }
    reqs.length = 0;
  }

  // --- Поза для отрисовки ---------------------------------------------------

  computePose(car) {
    const r = this.roads;
    const route = car.route;
    const e = car.e;
    const lane = car.lane;
    const L = lane.len;
    const d = car.d;
    const A = route[e];
    const B = route[e + 1];
    // Ребро делится на две половины, примыкающие к узлам; у шоссе между
    // наземными съездами (hA, hB) лежит эстакада.
    const hw = lane.hw;
    const fromA = hw ? hw.a === A : true;
    const hA = hw ? (fromA ? hw.hA : hw.hB) : L * 0.5;
    const hB = hw ? (fromA ? hw.hB : hw.hA) : L * 0.5;
    if (hw && d > hA && d < L - hB) {
      sampleHighway(hw, d - hA, fromA, POSE);
      car.x = POSE.x;
      car.y = POSE.y;
      car.angle = POSE.a;
      car.scale = 1;
      car.ringNode = -1;
      car.inTunnel = false;
      car.elevated = true;
      return;
    }
    car.elevated = false;
    let node;
    let prev;
    let next;
    let a;
    let b;
    let s;
    if (d <= hA) {
      node = A;
      prev = e > 0 ? route[e - 1] : -1;
      next = B;
      b = hA;
      a = prev >= 0 ? r.halfLen(node, prev) : 0;
      s = a + d;
    } else {
      node = B;
      prev = A;
      next = e + 2 < route.length ? route[e + 2] : -1;
      a = hB;
      b = next >= 0 ? r.halfLen(node, next) : 0;
      s = d - (L - hB);
    }
    const inD = prev >= 0 ? r.dirBetweenNodes(node, prev) : -1;
    const outD = next >= 0 ? r.dirBetweenNodes(node, next) : -1;
    const isRing = node < r.N && prev >= 0 && next >= 0 && r.special.get(node) === 'roundabout';
    const total = a + b;
    const u = total > 0 ? clamp(s / total, 0, 1) : 0;
    evalPiece(inD, outD, u, isRing, POSE);
    car.x = r.nodeX[node] + POSE.x;
    car.y = r.nodeY[node] + POSE.y;
    car.angle = POSE.a;
    const vis = pieceVisualLength(inD, outD, isRing);
    car.scale = vis > 0.01 && total > 0.01 ? total / vis : 1;
    if (isRing && POSE.ring) {
      car.ringNode = node;
      car.ringAngle = POSE.ringAngle;
    } else {
      car.ringNode = -1;
    }
    car.inTunnel = node < r.N && r.kind[node] === KIND.TUNNEL;
  }

  // --- Отправление, прибытие, парковка ----------------------------------------

  spawnCar(house, dest, pin, route, freeFlow) {
    const car = new Car(this.nextId++, house, dest, pin, route, this.time);
    car.freeFlow = freeFlow;
    pin.car = car;
    house.carsOut++;
    house.departQueue.push(car);
    this.cars.push(car);
    return car;
  }

  enterLane(car, lane) {
    car.lane = lane;
    car.e = 0;
    car.d = 0;
    car.v = 0.4;
    car.wait = 0;
    lane.cars.push(car);
    this.computePose(car);
  }

  processDepartures() {
    for (const house of this.buildings.houses) {
      const q = house.departQueue;
      if (!q.length) continue;
      const car = q[0];
      const lane = this.getLane(car.route[0], car.route[1]);
      if (this.laneHasEntry(lane)) {
        q.shift();
        car.state = 'outbound';
        car.tripStart = this.time;
        this.enterLane(car, lane);
      }
    }
    for (const dest of this.buildings.destinations) {
      const q = dest.departQueue;
      if (!q.length) continue;
      const car = q[0];
      const lane = this.getLane(car.route[0], car.route[1]);
      if (this.laneHasEntry(lane)) {
        q.shift();
        const pi = dest.parked.findIndex((p) => p.car === car);
        if (pi >= 0) dest.parked.splice(pi, 1);
        car.state = 'inbound';
        this.enterLane(car, lane);
      }
    }
  }

  arrive(car) {
    const lane = car.lane;
    const i = lane.cars.indexOf(car);
    if (i >= 0) lane.cars.splice(i, 1);
    car.lane = null;
    this.releaseGrant(car);
    if (car.state === 'outbound') {
      const dest = car.dest;
      if (car.parkGranted) dest.incoming = Math.max(0, dest.incoming - 1);
      car.parkGranted = false;
      dest.parked.push({ car, t: SIM.parkTime, retries: 0, queued: false });
      car.state = 'parked';
      if (car.pin) {
        const pi = dest.pins.indexOf(car.pin);
        if (pi >= 0) dest.pins.splice(pi, 1);
        car.pin = null;
      }
      dest.served++;
      car.house.trips++;
      this.events.emit('trip', {
        car, dest, house: car.house, tripTime: this.time - car.tripStart, freeFlow: car.freeFlow,
      });
    } else {
      car.house.carsOut = Math.max(0, car.house.carsOut - 1);
      car.removed = true;
      this.needsCompact = true;
      this.events.emit('carHome', car);
    }
  }

  updateParking(dt) {
    for (const dest of this.buildings.destinations) {
      for (const p of dest.parked) {
        if (p.queued) continue;
        p.t -= dt;
        if (p.t > 0) continue;
        const car = p.car;
        const route = this.pathfinder.astar(dest.node, car.house.node, true);
        if (route && route.length >= 2) {
          car.route = route;
          car.target = car.house.node;
          car.state = 'leaving';
          p.queued = true;
          dest.departQueue.push(car);
        } else {
          p.t = 1;
          p.retries++;
          if (p.retries > 20) {
            p.queued = true;
            this.vanish(car, false);
          }
        }
      }
    }
  }

  abandonPin(car) {
    if (car.pin) {
      car.pin.car = null;
      car.pin = null;
    }
    if (car.parkGranted) {
      car.dest.incoming = Math.max(0, car.dest.incoming - 1);
      car.parkGranted = false;
    }
  }

  /** Убирает машину с карты (дорогу снесли, глухая пробка). Машина возвращается в гараж дома. */
  vanish(car, withEffect = true, count = true) {
    if (car.removed) return;
    if (car.lane) {
      const i = car.lane.cars.indexOf(car);
      if (i >= 0) car.lane.cars.splice(i, 1);
      car.lane = null;
    }
    this.releaseGrant(car);
    if (car.state === 'outbound' || car.state === 'departing' || (car.state === 'stuck' && car.prevState === 'outbound')) {
      this.abandonPin(car);
    }
    const hq = car.house.departQueue.indexOf(car);
    if (hq >= 0) car.house.departQueue.splice(hq, 1);
    const dq = car.dest.departQueue.indexOf(car);
    if (dq >= 0) car.dest.departQueue.splice(dq, 1);
    const pk = car.dest.parked.findIndex((p) => p.car === car);
    if (pk >= 0) car.dest.parked.splice(pk, 1);
    car.house.carsOut = Math.max(0, car.house.carsOut - 1);
    car.removed = true;
    this.needsCompact = true;
    if (count) this.stats.vanished++;
    if (withEffect) this.events.emit('carVanish', car);
  }

  // --- Диспетчеризация -------------------------------------------------------

  dispatch() {
    const dests = this.buildings.destinations;
    if (!dests.length) return;
    const order = [];
    for (const d of dests) if (d.pins.some((p) => !p.car)) order.push(d);
    if (!order.length) return;
    order.sort((a, b) => b.overload - a.overload || b.pins.length - a.pins.length);
    for (const dest of order) {
      let tree = null;
      for (const pin of dest.pins) {
        if (pin.car) continue;
        if (!tree) tree = this.pathfinder.destinationTree(dest);
        let chosen = null;
        for (const h of tree.houses) {
          if (h.house.color === dest.color && h.house.idle > 0) {
            chosen = h;
            break;
          }
        }
        if (!chosen) break;
        const route = this.pathfinder.routeFromTree(tree, chosen.house.node);
        if (!route || route.length < 3) break;
        this.spawnCar(chosen.house, dest, pin, route, chosen.dist);
      }
    }
  }

  // --- Реакция на изменение дорог -------------------------------------------

  revalidate() {
    const r = this.roads;
    // Полосы шоссе: шоссе могло исчезнуть или появиться заново между теми же клетками.
    for (const lane of this.lanes.values()) {
      if (lane.from >= r.N || lane.to >= r.N || r.grid.dirBetween(lane.from, lane.to) >= 0) continue;
      lane.hw = r.hwBetween(lane.from, lane.to);
      if (lane.hw) lane.len = lane.hw.len;
    }
    for (const car of this.cars) {
      if (car.removed) continue;
      if (car.lane) {
        const route = car.route;
        const e = car.e;
        if (!r.hasEdge(route[e], route[e + 1])) {
          this.vanish(car, true);
          continue;
        }
        if (car.state === 'stuck' || !this.routeValid(route, e + 1)) this.rerouteFrom(car);
      } else if (car.state === 'departing' || car.state === 'leaving') {
        if (this.routeValid(car.route, 0)) continue;
        const p = this.pathfinder.astar(car.route[0], car.target, false);
        if (p && p.length >= 2) {
          car.route = p;
          if (car.state === 'departing') {
            car.freeFlow = this.pathfinder.routeCost(p, 0, false);
          }
        } else if (car.state === 'departing') {
          this.cancelDeparture(car);
        } else {
          this.returnToParking(car);
        }
      }
    }
  }

  cancelDeparture(car) {
    const q = car.house.departQueue;
    const i = q.indexOf(car);
    if (i >= 0) q.splice(i, 1);
    this.abandonPin(car);
    car.house.carsOut = Math.max(0, car.house.carsOut - 1);
    car.removed = true;
    this.needsCompact = true;
  }

  returnToParking(car) {
    const dest = car.dest;
    const q = dest.departQueue;
    const i = q.indexOf(car);
    if (i >= 0) q.splice(i, 1);
    const p = dest.parked.find((x) => x.car === car);
    if (p) {
      p.queued = false;
      p.t = 1;
    }
    car.state = 'parked';
  }

  rerouteFrom(car) {
    const route = car.route;
    const e = car.e;
    const from = route[e + 1];
    let p = from === car.target ? [from] : this.pathfinder.astar(from, car.target, true);
    const goingOut = car.state === 'outbound' || (car.state === 'stuck' && car.prevState === 'outbound');
    if (!p && goingOut) {
      const home = car.house.node;
      const p2 = from === home ? [from] : this.pathfinder.astar(from, home, true);
      if (p2) {
        this.abandonPin(car);
        car.target = home;
        car.prevState = 'inbound';
        if (car.state !== 'stuck') car.state = 'inbound';
        p = p2;
      }
    }
    if (p) {
      const newRoute = route.slice(0, e + 1).concat(p);
      car.route = newRoute;
      if (car.state === 'stuck') car.state = car.prevState;
      car.stuckT = 0;
      if (car.grantNode === from && newRoute.length > e + 2) {
        if (car.reservedLane) car.reservedLane.reserved = Math.max(0, car.reservedLane.reserved - 1);
        const out = this.getLane(from, newRoute[e + 2]);
        out.reserved++;
        car.reservedLane = out;
        const inD = this.roads.dirBetweenNodes(from, route[e]);
        const outD = this.roads.dirBetweenNodes(from, newRoute[e + 2]);
        if (inD >= 0 && outD >= 0) car.grantMov = inD * 8 + outD;
      }
      return true;
    }
    if (car.state !== 'stuck') {
      car.prevState = car.state === 'outbound' ? 'outbound' : 'inbound';
      car.state = 'stuck';
      car.stuckT = 0;
      car.retryT = 1;
    }
    car.route = route.slice(0, e + 2);
    if (car.grantNode === from) this.releaseGrant(car);
    return false;
  }

  tryCongestionReroute(car) {
    const e = car.e;
    const from = car.route[e + 1];
    if (from === car.target || e + 2 >= car.route.length) return;
    const p = this.pathfinder.astar(from, car.target, true);
    if (!p) return;
    const oldCost = this.pathfinder.routeCost(car.route, e + 1, true);
    const newCost = this.pathfinder.routeCost(p, 0, true);
    if (newCost < oldCost * 0.78 - 0.3) car.route = car.route.slice(0, e + 1).concat(p);
  }

  /** Повторные попытки для застрявших, объезд пробок, снятие безнадёжно застрявших. */
  maintenance(dt) {
    let budget = 6;
    for (const car of this.cars) {
      if (!car.lane || car.removed) continue;
      if (car.state === 'stuck') {
        car.stuckT += dt;
        car.retryT -= dt;
        if (car.retryT <= 0 && budget > 0) {
          car.retryT = 1;
          budget--;
          this.rerouteFrom(car);
        }
        if (car.state === 'stuck' && car.stuckT > SIM.noRouteRemoveTime) this.vanish(car, true);
        continue;
      }
      if (car.wait > SIM.stuckRemoveTime) {
        this.vanish(car, true);
        continue;
      }
      if (car.wait > 5) {
        car.honkT -= dt;
        if (car.honkT <= 0) {
          car.honkT = 6 + (car.id % 5);
          this.events.emit('honk', car);
        }
      }
      car.rerouteCooldown -= dt;
      if (car.rerouteCooldown <= 0 && budget > 0 && car.wait > 2.5 && car.grantNode < 0) {
        car.rerouteCooldown = 4;
        budget--;
        this.tryCongestionReroute(car);
      }
    }
  }

  // --- Статистика --------------------------------------------------------------

  carsOnRoad() {
    let n = 0;
    for (const c of this.cars) if (c.lane) n++;
    return n;
  }

  /** Сбрасывает все машины (после загрузки сохранения). */
  clear() {
    this.cars.length = 0;
    this.lanes.clear();
    this.nodes.clear();
    for (const h of this.buildings.houses) {
      h.carsOut = 0;
      h.departQueue.length = 0;
    }
    for (const d of this.buildings.destinations) {
      d.parked.length = 0;
      d.departQueue.length = 0;
      d.incoming = 0;
      for (const p of d.pins) p.car = null;
    }
    this.refreshControl();
  }
}
