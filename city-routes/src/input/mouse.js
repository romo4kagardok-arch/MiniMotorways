// Управление мышью: ЛКМ — инструмент, ПКМ — быстрое удаление,
// СКМ или пробел + перетаскивание — перемещение карты, колесо — масштаб.

export class MouseInput {
  constructor(manager) {
    this.m = manager;
    this.mode = null;
    this.last = null;
    this.pointerId = null;
  }

  down(e) {
    const m = this.m;
    const t = m.target;
    if (!t.inputEnabled()) return;
    const p = m.local(e);
    if (e.button === 0 && t.tapAlert(p.x, p.y)) return;
    try {
      m.canvas.setPointerCapture(e.pointerId);
    } catch {
      /* старые браузеры */
    }
    this.pointerId = e.pointerId;
    if (e.button === 1 || (e.button === 0 && (m.keyboard.spaceHeld || t.currentTool() === 'pan'))) {
      this.mode = 'pan';
      this.last = p;
      if (m.keyboard.spaceHeld) m.keyboard.spaceUsed = true;
      m.canvas.classList.add('grabbing');
    } else if (e.button === 2) {
      this.mode = 'tool';
      t.toolBegin(p.x, p.y, 'erase');
    } else if (e.button === 0) {
      this.mode = 'tool';
      t.toolBegin(p.x, p.y);
    }
    e.preventDefault();
  }

  move(e) {
    const m = this.m;
    const t = m.target;
    const p = m.local(e);
    if (this.mode === 'pan') {
      t.pan(p.x - this.last.x, p.y - this.last.y);
      this.last = p;
    } else if (this.mode === 'tool') {
      t.toolMove(p.x, p.y);
    } else if (t.inputEnabled()) {
      t.hover(p.x, p.y);
    }
  }

  up(e) {
    const m = this.m;
    if (this.mode === 'tool') m.target.toolEnd();
    this.mode = null;
    m.canvas.classList.remove('grabbing');
    try {
      m.canvas.releasePointerCapture(e.pointerId);
    } catch {
      /* указатель уже отпущен */
    }
  }

  cancel() {
    if (this.mode === 'tool') this.m.target.toolCancel();
    this.mode = null;
    this.m.canvas.classList.remove('grabbing');
  }

  leave() {
    if (!this.mode) this.m.target.hover(null);
  }

  wheel(e) {
    e.preventDefault();
    const t = this.m.target;
    if (!t.inputEnabled(true)) return;
    const p = this.m.local(e);
    let dy = e.deltaY;
    if (e.deltaMode === 1) dy *= 32;
    else if (e.deltaMode === 2) dy *= 400;
    const factor = Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0018));
    t.zoom(Math.min(1.6, Math.max(0.6, factor)), p.x, p.y);
  }
}
