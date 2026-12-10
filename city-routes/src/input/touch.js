// Сенсорное управление: один палец — инструмент (с короткой задержкой,
// чтобы распознать щипок), два пальца — масштаб и перемещение.
// Если второй палец появился во время стройки, проектируемая дорога отменяется.

const START_DELAY = 90; // мс
const MOVE_THRESHOLD = 7; // px

export class TouchInput {
  constructor(manager) {
    this.m = manager;
    this.pointers = new Map();
    this.state = 'none';
    this.primary = null;
    this.start = null;
    this.timer = null;
    this.pinch = null;
    this.last = null;
  }

  _clearTimer() {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  _beginTool() {
    this._clearTimer();
    if (this.state !== 'pending') return;
    this.state = 'tool';
    this.m.target.toolBegin(this.start.x, this.start.y);
  }

  _pinchInfo() {
    const pts = [...this.pointers.values()];
    const a = pts[0];
    const b = pts[1];
    return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
  }

  down(e) {
    e.preventDefault();
    const m = this.m;
    const t = m.target;
    if (!t.inputEnabled()) return;
    const p = m.local(e);
    try {
      m.canvas.setPointerCapture(e.pointerId);
    } catch {
      /* игнорируем */
    }
    this.pointers.set(e.pointerId, p);
    if (this.pointers.size === 1) {
      this.primary = e.pointerId;
      this.start = p;
      this.last = p;
      if (t.tapAlert(p.x, p.y)) {
        this.state = 'none';
        return;
      }
      if (t.currentTool() === 'pan') {
        this.state = 'pan';
        return;
      }
      this.state = 'pending';
      this.timer = setTimeout(() => this._beginTool(), START_DELAY);
    } else if (this.pointers.size === 2) {
      this._clearTimer();
      if (this.state === 'tool') t.toolCancel();
      this.state = 'pinch';
      this.pinch = this._pinchInfo();
    }
  }

  move(e) {
    if (!this.pointers.has(e.pointerId)) return;
    e.preventDefault();
    const m = this.m;
    const t = m.target;
    const p = m.local(e);
    this.pointers.set(e.pointerId, p);
    if (this.state === 'pending' && e.pointerId === this.primary) {
      if (Math.hypot(p.x - this.start.x, p.y - this.start.y) > MOVE_THRESHOLD) {
        this._beginTool();
        t.toolMove(p.x, p.y);
      }
    } else if (this.state === 'tool' && e.pointerId === this.primary) {
      t.toolMove(p.x, p.y);
    } else if (this.state === 'pan' && e.pointerId === this.primary) {
      t.pan(p.x - this.last.x, p.y - this.last.y);
      this.last = p;
    } else if (this.state === 'pinch' && this.pointers.size >= 2) {
      const info = this._pinchInfo();
      const prev = this.pinch;
      t.zoom(info.d / prev.d, info.cx, info.cy);
      t.pan(info.cx - prev.cx, info.cy - prev.cy);
      this.pinch = info;
    }
  }

  up(e, cancelled = false) {
    if (!this.pointers.has(e.pointerId)) return;
    const t = this.m.target;
    this.pointers.delete(e.pointerId);
    try {
      this.m.canvas.releasePointerCapture(e.pointerId);
    } catch {
      /* игнорируем */
    }
    if (this.state === 'pending' && e.pointerId === this.primary) {
      // Короткое касание: светофор, кольцо, выбор участка.
      this._clearTimer();
      if (!cancelled) {
        this.state = 'pending';
        this._beginTool();
        t.toolEnd();
      }
      this.state = 'none';
    } else if (this.state === 'tool' && e.pointerId === this.primary) {
      if (cancelled) t.toolCancel();
      else t.toolEnd();
      this.state = 'none';
    } else if (this.state === 'pinch') {
      if (this.pointers.size === 1) {
        const [id, p] = [...this.pointers.entries()][0];
        this.primary = id;
        this.last = p;
        this.state = 'pan';
      } else if (this.pointers.size === 0) {
        this.state = 'none';
      }
    }
    if (this.pointers.size === 0) {
      this.state = 'none';
      this._clearTimer();
    }
  }

  cancel(e) {
    this.up(e, true);
  }
}
