// Автомобиль: логическое положение (ребро маршрута + смещение) и визуальная поза.
//
// Состояния:
//  departing — ждёт выезда из дома (подъезд занят);
//  outbound  — едет к зданию назначения;
//  parked    — стоит на парковке назначения;
//  leaving   — ждёт выезда с парковки;
//  inbound   — возвращается домой;
//  stuck     — маршрута нет, ждёт восстановления дороги.

export class Car {
  constructor(id, house, dest, pin, route, time) {
    this.id = id;
    this.house = house;
    this.dest = dest;
    this.pin = pin;
    this.color = house.color;
    this.route = route;
    this.target = dest.node;
    this.state = 'departing';
    this.prevState = 'outbound';

    this.e = 0; // индекс ребра route[e] -> route[e+1]
    this.d = 0; // смещение по ребру (в клетках)
    this.v = 0; // скорость (клеток/с)
    this.lane = null;

    this.grantNode = -1;
    this.grantMov = 0;
    /** Предыдущий узел, который машина ещё физически не покинула. */
    this.prevGrant = -1;
    this.reservedLane = null;
    this.reqSince = -1;
    this.reqDist = 0;
    this.parkGranted = false;

    this.wait = 0;
    this.stuckT = 0;
    this.retryT = 0;
    this.rerouteCooldown = 2 + (id % 7) * 0.4;
    this.removed = false;

    this.tripStart = time;
    this.freeFlow = 0;

    // Визуальная поза (в клетках).
    this.x = 0;
    this.y = 0;
    this.angle = 0;
    this.scale = 1; // логическая длина / визуальная длина текущего участка
    this.ringNode = -1;
    this.ringAngle = 0;
    this.inTunnel = false;
    /** Машина на эстакаде шоссе (рисуется поверх зданий). */
    this.elevated = false;
    this.braking = false;
    this.honkT = 0;
  }

  get moving() {
    return this.lane !== null;
  }
}
