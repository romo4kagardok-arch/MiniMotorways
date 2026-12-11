// Геометрия шоссе (эстакад). Шоссе соединяет две клетки дорожной сети:
// у каждого конца — короткий наземный съезд длиной в полклетки по направлению
// выезда, между съездами — приподнятая кривая Безье, которая проходит над
// водой, горами, домами и обычными дорогами. Все размеры — в клетках.
import { DIRS, DIR_LEN, DIR_UNIT, SIM } from '../config.js';

const SAMPLES = 40;

/**
 * Строит геометрию шоссе между клетками a и b (ширина карты w),
 * выезжающего из a в направлении da и из b в направлении db.
 */
export function highwayGeometry(w, a, b, da, db) {
  const ax = (a % w) + 0.5;
  const ay = ((a / w) | 0) + 0.5;
  const bx = (b % w) + 0.5;
  const by = ((b / w) | 0) + 0.5;
  const p0x = ax + DIRS[da][0] * 0.5;
  const p0y = ay + DIRS[da][1] * 0.5;
  const p3x = bx + DIRS[db][0] * 0.5;
  const p3y = by + DIRS[db][1] * 0.5;
  const k = Math.hypot(p3x - p0x, p3y - p0y) * 0.38;
  const p1x = p0x + DIR_UNIT[da][0] * k;
  const p1y = p0y + DIR_UNIT[da][1] * k;
  const p2x = p3x + DIR_UNIT[db][0] * k;
  const p2y = p3y + DIR_UNIT[db][1] * k;
  const pts = new Float32Array((SAMPLES + 1) * 2);
  const cum = new Float32Array(SAMPLES + 1);
  let len = 0;
  let px = p0x;
  let py = p0y;
  for (let i = 0; i <= SAMPLES; i++) {
    const t = i / SAMPLES;
    const it = 1 - t;
    const c0 = it * it * it;
    const c1 = 3 * it * it * t;
    const c2 = 3 * it * t * t;
    const c3 = t * t * t;
    const x = c0 * p0x + c1 * p1x + c2 * p2x + c3 * p3x;
    const y = c0 * p0y + c1 * p1y + c2 * p2y + c3 * p3y;
    if (i > 0) len += Math.hypot(x - px, y - py);
    pts[i * 2] = x;
    pts[i * 2 + 1] = y;
    cum[i] = len;
    px = x;
    py = y;
  }
  const hA = DIR_LEN[da] * 0.5;
  const hB = DIR_LEN[db] * 0.5;
  return {
    ctrl: [p0x, p0y, p1x, p1y, p2x, p2y, p3x, p3y],
    pts, cum, curveLen: len, hA, hB,
    /** Полная длина ребра графа: съезд + эстакада + съезд. */
    len: hA + len + hB,
  };
}

/**
 * Поза машины на эстакаде: s — пройденное расстояние по кривой от начала
 * (fromA = true — едем от конца a к b). Учитывает смещение к своей полосе.
 */
export function sampleHighway(hw, s, fromA, out) {
  const { cum, pts, curveLen } = hw;
  const n = cum.length - 1;
  let t = fromA ? s : curveLen - s;
  t = t < 0 ? 0 : t > curveLen ? curveLen : t;
  let lo = 0;
  let hi = n;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= t) lo = mid;
    else hi = mid;
  }
  const seg = cum[hi] - cum[lo] || 1;
  const f = (t - cum[lo]) / seg;
  const x0 = pts[lo * 2];
  const y0 = pts[lo * 2 + 1];
  const x1 = pts[hi * 2];
  const y1 = pts[hi * 2 + 1];
  let hx = x1 - x0;
  let hy = y1 - y0;
  const l = Math.hypot(hx, hy) || 1;
  hx /= l;
  hy /= l;
  if (!fromA) {
    hx = -hx;
    hy = -hy;
  }
  const lane = SIM.laneOffset;
  out.x = x0 + (x1 - x0) * f - hy * lane;
  out.y = y0 + (y1 - y0) * f + hx * lane;
  out.a = Math.atan2(hy, hx);
  return out;
}

/** Расстояние от точки (в клетках) до осевой линии шоссе. */
export function distanceToHighway(hw, x, y) {
  const { pts } = hw;
  let best = Infinity;
  for (let i = 0; i + 3 < pts.length; i += 2) {
    const ax = pts[i];
    const ay = pts[i + 1];
    const dx = pts[i + 2] - ax;
    const dy = pts[i + 3] - ay;
    const l2 = dx * dx + dy * dy || 1;
    let u = ((x - ax) * dx + (y - ay) * dy) / l2;
    u = u < 0 ? 0 : u > 1 ? 1 : u;
    const d = Math.hypot(x - (ax + dx * u), y - (ay + dy * u));
    if (d < best) best = d;
  }
  return best;
}
