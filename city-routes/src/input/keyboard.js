// Клавиатура: 1–9, 0 — инструменты, пробел — пауза (удержание + мышь — перемещение),
// стрелки/WASD — прокрутка, +/− — масштаб, F — скорость, Esc — меню паузы.

export class KeyboardInput {
  constructor(manager) {
    this.m = manager;
    this.spaceHeld = false;
    this.spaceUsed = false;
    this.held = new Set();
    this._down = (e) => this.down(e);
    this._up = (e) => this.up(e);
    this._blur = () => {
      this.held.clear();
      this.spaceHeld = false;
    };
    window.addEventListener('keydown', this._down);
    window.addEventListener('keyup', this._up);
    window.addEventListener('blur', this._blur);
  }

  isTyping(e) {
    const el = e.target;
    return el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
  }

  down(e) {
    if (this.isTyping(e)) return;
    const t = this.m.target;
    const key = e.key;
    if (key === 'Escape') {
      t.onKey('escape');
      return;
    }
    if (!t.inputEnabled(true)) return;
    if (key === ' ') {
      e.preventDefault();
      if (!this.spaceHeld) {
        this.spaceHeld = true;
        this.spaceUsed = false;
      }
      return;
    }
    if (/^[0-9]$/.test(key)) {
      t.onKey('tool', Number(key));
      return;
    }
    const lower = key.toLowerCase();
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'w', 'a', 's', 'd', 'ц', 'ф', 'ы', 'в'].includes(lower)) {
      this.held.add(this.normalize(lower));
      e.preventDefault();
      return;
    }
    if (key === '+' || key === '=') t.onKey('zoomIn');
    else if (key === '-' || key === '_') t.onKey('zoomOut');
    else if (lower === 'f' || lower === 'а') t.onKey('speed');
    else if (lower === 'c' || lower === 'с') t.onKey('congestion');
  }

  normalize(k) {
    const map = { w: 'up', 'ц': 'up', arrowup: 'up', s: 'down', 'ы': 'down', arrowdown: 'down', a: 'left', 'ф': 'left', arrowleft: 'left', d: 'right', 'в': 'right', arrowright: 'right' };
    return map[k] || k;
  }

  up(e) {
    const key = e.key;
    if (key === ' ') {
      if (this.spaceHeld && !this.spaceUsed && !this.isTyping(e)) this.m.target.onKey('pause');
      this.spaceHeld = false;
      return;
    }
    this.held.delete(this.normalize(key.toLowerCase()));
  }

  /** Смещение прокрутки за кадр. */
  panVector() {
    let x = 0;
    let y = 0;
    if (this.held.has('left')) x += 1;
    if (this.held.has('right')) x -= 1;
    if (this.held.has('up')) y += 1;
    if (this.held.has('down')) y -= 1;
    return { x, y };
  }

  destroy() {
    window.removeEventListener('keydown', this._down);
    window.removeEventListener('keyup', this._up);
    window.removeEventListener('blur', this._blur);
  }
}
