// Подсчёт очков и игровой статистики.
import { SCORE } from '../config.js';

export class Economy {
  constructor(game, difficulty) {
    this.game = game;
    this.mul = difficulty.scoreMul;
    this.score = 0;
    this.trips = 0;
    this.fastTrips = 0;
    this.served = new Set();
    this.peakJam = 0;
    this.flowTimer = SCORE.flowInterval;
    this.flowJamMax = 0;
    this.lastDay = 0;
    this.penalties = 0;
  }

  addScore(points, reason, x, y) {
    const pts = Math.round(points * this.mul);
    if (!pts) return 0;
    this.score = Math.max(0, this.score + pts);
    this.game.events.emit('score', { points: pts, reason, x, y, total: this.score });
    return pts;
  }

  onTrip({ dest, house, tripTime, freeFlow }) {
    this.trips++;
    this.served.add(dest.index);
    this.served.add(house.index);
    let pts = SCORE.trip;
    let fast = false;
    if (freeFlow > 0 && tripTime <= freeFlow * SCORE.fastFactor + 1.2) {
      pts += SCORE.fastTrip;
      this.fastTrips++;
      fast = true;
    }
    const gained = this.addScore(pts, fast ? 'fast' : 'trip', dest.cx, dest.y - 0.2);
    return { gained, fast };
  }

  update(dt, jam, day) {
    this.peakJam = Math.max(this.peakJam, jam);
    this.flowJamMax = Math.max(this.flowJamMax, jam);
    this.flowTimer -= dt;
    if (this.flowTimer <= 0) {
      this.flowTimer = SCORE.flowInterval;
      if (this.trips > 0 && this.flowJamMax < SCORE.flowThreshold) this.addScore(SCORE.flowBonus, 'flow');
      this.flowJamMax = 0;
    }
    if (day > this.lastDay) {
      const days = day - this.lastDay;
      this.lastDay = day;
      this.addScore(SCORE.day * days, 'day');
    }
  }

  penalty(points, x, y) {
    this.penalties++;
    this.score = Math.max(0, this.score - points);
    this.game.events.emit('score', { points: -points, reason: 'penalty', x, y, total: this.score });
  }

  serialize() {
    return {
      score: this.score, trips: this.trips, fastTrips: this.fastTrips, served: [...this.served],
      peakJam: this.peakJam, flowTimer: this.flowTimer, lastDay: this.lastDay, penalties: this.penalties,
    };
  }

  restore(d) {
    const num = (v, def = 0) => (Number.isFinite(Number(v)) ? Number(v) : def);
    this.score = Math.max(0, num(d.score));
    this.trips = Math.max(0, Math.floor(num(d.trips)));
    this.fastTrips = Math.max(0, Math.floor(num(d.fastTrips)));
    this.served = new Set(Array.isArray(d.served) ? d.served.filter((x) => Number.isInteger(x)) : []);
    this.peakJam = num(d.peakJam);
    this.flowTimer = num(d.flowTimer, SCORE.flowInterval);
    this.lastDay = Math.max(0, Math.floor(num(d.lastDay)));
    this.penalties = Math.max(0, Math.floor(num(d.penalties)));
  }
}
