// Строительные ресурсы игрока.
import { Emitter } from '../utils/events.js';

export const RESOURCE_KEYS = ['roads', 'bridges', 'tunnels', 'signals', 'roundabouts', 'highways'];

export class Resources {
  /**
   * infinite — бесконечный запас (бесконечный режим): get() даёт Infinity,
   * траты только учитываются в статистике, сам запас не меняется.
   */
  constructor(initial = {}, { infinite = false } = {}) {
    this.events = new Emitter();
    this.infinite = infinite;
    this.values = Object.fromEntries(RESOURCE_KEYS.map((k) => [k, 0]));
    this.spent = Object.fromEntries(RESOURCE_KEYS.map((k) => [k, 0]));
    this.add(initial, true);
  }

  get(key) {
    if (this.infinite && key in this.values) return Infinity;
    return this.values[key] || 0;
  }

  canSpend(cost) {
    for (const k in cost) if ((cost[k] || 0) > this.get(k)) return false;
    return true;
  }

  spend(cost) {
    for (const k in cost) {
      const n = cost[k] || 0;
      if (!n || !(k in this.values)) continue;
      if (!this.infinite) this.values[k] = Math.max(0, this.values[k] - n);
      this.spent[k] += n;
    }
    this.events.emit('change', this.values);
  }

  add(gain, silent = false) {
    let any = false;
    for (const k in gain) {
      const n = gain[k] || 0;
      if (!n || !(k in this.values)) continue;
      this.values[k] = Math.max(0, this.values[k] + n);
      any = true;
    }
    if (any) this.events.emit('change', this.values);
  }

  serialize() {
    return { values: { ...this.values }, spent: { ...this.spent } };
  }

  restore(data) {
    for (const k of RESOURCE_KEYS) {
      const v = Number(data?.values?.[k]);
      const s = Number(data?.spent?.[k]);
      this.values[k] = Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0;
      this.spent[k] = Number.isFinite(s) && s >= 0 ? Math.floor(s) : 0;
    }
    this.events.emit('change', this.values);
  }
}
