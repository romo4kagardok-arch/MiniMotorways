// Перекрёстки: геометрия проезда через узел, таблица конфликтов траекторий
// и контроллеры (нерегулируемый, светофор, кольцо).
//
// Архитектура расширяемая: тип узла определяет радиус зоны конфликта,
// дистанцию запроса, скорость в зоне и правило допуска (canEnter).
import { SIM, SIGNAL, DIR_UNIT, DIR_LEN } from '../config.js';
import { TAU, mod } from '../utils/math.js';

export const CTRL = { NONE: 0, YIELD: 1, SIGNAL: 2, ROUNDABOUT: 3 };
export const CTRL_NAMES = ['none', 'yield', 'signal', 'roundabout'];

/** Половина длины ребра в каждом направлении (до середины ребра). */
export const HALF = DIR_LEN.map((l) => l / 2);

// --- Геометрия -------------------------------------------------------------
// Все функции работают в локальных координатах узла (центр клетки = 0,0)
// и в единицах клеток. inD — направление от узла к предыдущему узлу,
// outD — направление от узла к следующему.

const RING_S = Math.sqrt(SIM.ringRadius * SIM.ringRadius - SIM.laneOffset * SIM.laneOffset);

function ringEntryAngle(inD) {
  const [ux, uy] = DIR_UNIT[inD];
  // Направление движения -u, правая нормаль n = (uy, -ux).
  const ex = ux * RING_S + uy * SIM.laneOffset;
  const ey = uy * RING_S - ux * SIM.laneOffset;
  return Math.atan2(ey, ex);
}

function ringExitAngle(outD) {
  const [ux, uy] = DIR_UNIT[outD];
  // Направление движения u, правая нормаль n = (-uy, ux).
  const ex = ux * RING_S - uy * SIM.laneOffset;
  const ey = uy * RING_S + ux * SIM.laneOffset;
  return Math.atan2(ey, ex);
}

export const RING_ENTRY = Array.from({ length: 8 }, (_, d) => ringEntryAngle(d));
export const RING_EXIT = Array.from({ length: 8 }, (_, d) => ringExitAngle(d));

function ringSpan(inD, outD) {
  let span = mod(RING_ENTRY[inD] - RING_EXIT[outD], TAU);
  if (span < 0.15) span += TAU;
  return span;
}

/**
 * Позиция на участке проезда через узел при доле u ∈ [0,1].
 * Результат в out: x, y (локально), a (угол), ring (на кольце?), ringAngle.
 */
export function evalPiece(inD, outD, u, isRing, out) {
  const lane = SIM.laneOffset;
  out.ring = false;
  let px;
  let py;
  let hx;
  let hy;
  if (inD < 0 && outD < 0) {
    out.x = 0;
    out.y = 0;
    out.a = 0;
    return out;
  }
  if (inD < 0) {
    const [ux, uy] = DIR_UNIT[outD];
    const h = HALF[outD] * u;
    px = ux * h;
    py = uy * h;
    hx = ux;
    hy = uy;
  } else if (outD < 0) {
    const [ux, uy] = DIR_UNIT[inD];
    const h = HALF[inD] * (1 - u);
    px = ux * h;
    py = uy * h;
    hx = -ux;
    hy = -uy;
  } else if (isRing) {
    return evalRing(inD, outD, u, out);
  } else if (inD === outD) {
    return evalUTurn(inD, u, out);
  } else {
    // Квадратичная кривая Безье: середина входящего ребра -> центр -> середина исходящего.
    const [ax, ay] = DIR_UNIT[inD];
    const [bx, by] = DIR_UNIT[outD];
    const p0x = ax * HALF[inD];
    const p0y = ay * HALF[inD];
    const p2x = bx * HALF[outD];
    const p2y = by * HALF[outD];
    const iu = 1 - u;
    px = iu * iu * p0x + u * u * p2x;
    py = iu * iu * p0y + u * u * p2y;
    hx = -2 * iu * p0x + 2 * u * p2x;
    hy = -2 * iu * p0y + 2 * u * p2y;
    const l = Math.hypot(hx, hy) || 1;
    hx /= l;
    hy /= l;
  }
  out.x = px - hy * lane;
  out.y = py + hx * lane;
  out.a = Math.atan2(hy, hx);
  return out;
}

function evalUTurn(d, u, out) {
  const lane = SIM.laneOffset;
  const [ux, uy] = DIR_UNIT[d];
  const h = HALF[d];
  const straight = h;
  const arc = Math.PI * lane;
  const total = straight * 2 + arc;
  let s = u * total;
  // Нормаль справа при движении к центру (-u): n = (uy, -ux).
  const nx = uy;
  const ny = -ux;
  if (s < straight) {
    const k = h - s;
    out.x = ux * k + nx * lane;
    out.y = uy * k + ny * lane;
    out.a = Math.atan2(-uy, -ux);
  } else if (s < straight + arc) {
    const t = (s - straight) / arc; // 0..1 — полуокружность через дальнюю сторону
    const base = Math.atan2(ny, nx);
    // Поворачиваем от n к -n через -u.
    const sign = (nx * -uy - ny * -ux) > 0 ? 1 : -1;
    const ang = base + sign * Math.PI * t;
    out.x = Math.cos(ang) * lane;
    out.y = Math.sin(ang) * lane;
    out.a = ang + sign * Math.PI / 2;
  } else {
    s -= straight + arc;
    out.x = ux * s - nx * lane;
    out.y = uy * s - ny * lane;
    out.a = Math.atan2(uy, ux);
  }
  return out;
}

function evalRing(inD, outD, u, out) {
  const R = SIM.ringRadius;
  const lane = SIM.laneOffset;
  const [ix, iy] = DIR_UNIT[inD];
  const [ox, oy] = DIR_UNIT[outD];
  const seg1 = Math.max(0, HALF[inD] - RING_S);
  const seg2 = Math.max(0, HALF[outD] - RING_S);
  const span = ringSpan(inD, outD);
  const arc = span * R;
  const total = seg1 + arc + seg2;
  const s = u * total;
  if (s < seg1) {
    const k = HALF[inD] - s;
    out.x = ix * k + iy * lane;
    out.y = iy * k - ix * lane;
    out.a = Math.atan2(-iy, -ix);
    out.ring = true;
    out.ringAngle = RING_ENTRY[inD];
    out.ringPart = 0;
  } else if (s < seg1 + arc) {
    const ang = RING_ENTRY[inD] - (s - seg1) / R;
    out.x = Math.cos(ang) * R;
    out.y = Math.sin(ang) * R;
    out.a = ang - Math.PI / 2;
    out.ring = true;
    out.ringAngle = ang;
    out.ringPart = 1;
  } else {
    const k = RING_S + (s - seg1 - arc);
    out.x = ox * k - oy * lane;
    out.y = oy * k + ox * lane;
    out.a = Math.atan2(oy, ox);
    out.ring = false;
    out.ringPart = 2;
  }
  return out;
}

// --- Визуальные длины для согласования скорости ------------------------------

export const QUAD_VIS = new Float32Array(64);
export const RING_VIS = new Float32Array(64);

(function buildLengthTables() {
  const tmp = {};
  for (let i = 0; i < 8; i++) {
    for (let o = 0; o < 8; o++) {
      let len = 0;
      let px = 0;
      let py = 0;
      const steps = 32;
      for (let s = 0; s <= steps; s++) {
        evalPiece(i, o, s / steps, false, tmp);
        if (s > 0) len += Math.hypot(tmp.x - px, tmp.y - py);
        px = tmp.x;
        py = tmp.y;
      }
      QUAD_VIS[i * 8 + o] = len;
      const seg1 = Math.max(0, HALF[i] - RING_S);
      const seg2 = Math.max(0, HALF[o] - RING_S);
      RING_VIS[i * 8 + o] = seg1 + seg2 + ringSpan(i, o) * SIM.ringRadius;
    }
  }
})();

export function pieceVisualLength(inD, outD, isRing) {
  if (inD < 0) return HALF[outD];
  if (outD < 0) return HALF[inD];
  return isRing ? RING_VIS[inD * 8 + outD] : QUAD_VIS[inD * 8 + outD];
}

// --- Таблица конфликтов ------------------------------------------------------
// Две траектории (вход, выход) конфликтуют, если их точки в зоне перекрёстка
// сближаются меньше ширины машины. Одинаковые траектории не конфликтуют —
// их разводит обычная дистанция следования.

export const CONFLICT = new Uint8Array(64 * 64);

(function buildConflicts() {
  const samples = [];
  const tmp = {};
  const zone = 0.44;
  for (let m = 0; m < 64; m++) {
    const i = m >> 3;
    const o = m & 7;
    const pts = [];
    for (let s = 0; s <= 24; s++) {
      evalPiece(i, o, s / 24, false, tmp);
      if (Math.hypot(tmp.x, tmp.y) <= zone) pts.push(tmp.x, tmp.y);
    }
    samples.push(pts);
  }
  const thr = SIM.carWidth + 0.03;
  const thr2 = thr * thr;
  for (let a = 0; a < 64; a++) {
    for (let b = a + 1; b < 64; b++) {
      const pa = samples[a];
      const pb = samples[b];
      let hit = false;
      for (let x = 0; x < pa.length && !hit; x += 2) {
        for (let y = 0; y < pb.length; y += 2) {
          const dx = pa[x] - pb[y];
          const dy = pa[x + 1] - pb[y + 1];
          if (dx * dx + dy * dy < thr2) {
            hit = true;
            break;
          }
        }
      }
      if (hit) {
        CONFLICT[a * 64 + b] = 1;
        CONFLICT[b * 64 + a] = 1;
      }
    }
  }
})();

export function movementsConflict(m1, m2) {
  return CONFLICT[m1 * 64 + m2] === 1;
}

// --- Состояние узла ----------------------------------------------------------

export class NodeState {
  constructor(id, type) {
    this.id = id;
    this.occupants = [];
    this.requests = [];
    this.queue = 0;
    this.signal = null;
    this.setType(type);
  }

  setType(type) {
    this.type = type;
    this.radius = type === CTRL.ROUNDABOUT ? SIM.roundaboutRadius : SIM.yieldRadius;
    this.requestDist = type === CTRL.SIGNAL ? SIM.signalRequestDist : type === CTRL.ROUNDABOUT ? SIM.ringRequestDist : SIM.yieldRequestDist;
    this.grantDist = type === CTRL.SIGNAL ? SIM.signalRequestDist : type === CTRL.ROUNDABOUT ? SIM.ringGrantDist : SIM.yieldGrantDist;
    if (type !== CTRL.SIGNAL) this.signal = null;
  }
}

/** Фазы светофора: группы подходов, которые получают зелёный одновременно. */
export function signalGroups(approaches) {
  const a = approaches.filter((d) => d === 0 || d === 4 || d === 1 || d === 5);
  const b = approaches.filter((d) => !(d === 0 || d === 4 || d === 1 || d === 5));
  let groups = [a, b].filter((g) => g.length);
  if (groups.length === 1 && groups[0].length > 1) {
    const g = groups[0];
    const ortho = g.filter((d) => (d & 1) === 0);
    const diag = g.filter((d) => (d & 1) === 1);
    groups = ortho.length && diag.length ? [ortho, diag] : [[g[0]], g.slice(1)];
  }
  return groups;
}

export function createSignal(approaches) {
  return { groups: signalGroups(approaches), phase: 0, t: 0, clearance: 0 };
}

export function signalIsGreen(sig, inD) {
  if (!sig || sig.clearance > 0) return false;
  const g = sig.groups[sig.phase];
  return !!g && g.includes(inD);
}

/** Цвет сигнала подхода: 'green' | 'amber' | 'red'. */
export function signalColor(sig, inD) {
  if (!sig) return 'green';
  const g = sig.groups[sig.phase];
  const inGroup = !!g && g.includes(inD);
  if (sig.clearance > 0) return inGroup ? 'amber' : 'red';
  return inGroup ? 'green' : 'red';
}

/** Адаптивное переключение фаз по наличию очереди. */
export function updateSignal(sig, dt, waitingByDir) {
  if (!sig || sig.groups.length < 2) return;
  if (sig.clearance > 0) {
    sig.clearance -= dt;
    if (sig.clearance <= 0) {
      sig.clearance = 0;
      sig.phase = (sig.phase + 1) % sig.groups.length;
      sig.t = 0;
    }
    return;
  }
  sig.t += dt;
  const green = sig.groups[sig.phase];
  let waitingGreen = 0;
  let waitingRed = 0;
  for (let d = 0; d < 8; d++) {
    if (!waitingByDir[d]) continue;
    if (green.includes(d)) waitingGreen += waitingByDir[d];
    else waitingRed += waitingByDir[d];
  }
  if (waitingRed > 0 && ((sig.t > SIGNAL.minGreen && waitingGreen === 0) || sig.t > SIGNAL.maxGreen)) {
    sig.clearance = SIGNAL.clearance;
  }
}

/**
 * Допуск на кольцо: в верхнем по потоку секторе перед точкой въезда
 * не должно быть машин, а на кольце — не больше лимита.
 */
export function ringCanEnter(st, inD, ringCars) {
  if (ringCars.length >= SIM.maxRingCars) return false;
  const entry = RING_ENTRY[inD];
  for (const o of ringCars) {
    const delta = mod(o.ringAngle - entry, TAU);
    if (delta < 1.3 || delta > TAU - 0.55) return false;
  }
  return true;
}
