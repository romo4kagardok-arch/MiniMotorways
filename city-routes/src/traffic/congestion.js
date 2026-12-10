// Оценка загруженности: нагрузка на каждую полосу, на участок дороги
// (для цветовой подсветки) и общий процент машин, стоящих в пробке.
import { SIM } from '../config.js';
import { lerp, clamp } from '../utils/math.js';

const SPACING = SIM.carLength + SIM.minGap;

export class Congestion {
  constructor(traffic) {
    this.traffic = traffic;
    this.timer = 0;
    /** Нагрузка участков: ключ min*cap+max -> 0..1. */
    this.segLoad = new Map();
    this.jam = 0;
    this.peak = 0;
    this.carsOnRoad = 0;
  }

  segKey(a, b) {
    const cap = this.traffic.roads.nodeCap;
    return a < b ? a * cap + b : b * cap + a;
  }

  update(dt) {
    this.timer -= dt;
    if (this.timer > 0) return;
    this.timer = SIM.congestionInterval;
    const tm = this.traffic;
    this.segLoad.clear();
    let jammed = 0;
    let total = 0;
    for (const [key, lane] of tm.lanes) {
      const n = lane.cars.length;
      let raw = 0;
      if (n) {
        let slow = 0;
        for (const c of lane.cars) {
          if (c.v < SIM.maxSpeed * 0.3) slow++;
          total++;
          if (c.wait > 1.2) jammed++;
        }
        const occupancy = clamp((n * SPACING) / lane.len, 0, 1.4);
        raw = clamp(occupancy * (0.25 + 0.95 * (slow / n)), 0, 1);
      } else if (!tm.roads.hasEdge(lane.from, lane.to)) {
        tm.lanes.delete(key);
        continue;
      }
      lane.load = lerp(lane.load, raw, 0.4);
      if (lane.load < 0.01) lane.load = 0;
      if (lane.load > 0 || n) {
        const sk = this.segKey(lane.from, lane.to);
        const prev = this.segLoad.get(sk) || 0;
        this.segLoad.set(sk, Math.max(prev, lane.load + (n ? 0.0001 : 0)));
      }
    }
    this.carsOnRoad = total;
    const rawJam = total ? jammed / total : 0;
    this.jam = lerp(this.jam, rawJam, 0.3);
    if (total >= 4) this.peak = Math.max(this.peak, this.jam);
  }

  loadOf(a, b) {
    return this.segLoad.get(this.segKey(a, b));
  }
}
