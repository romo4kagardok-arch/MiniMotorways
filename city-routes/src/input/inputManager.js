// Единая точка ввода: распределяет Pointer Events между мышью и касаниями.
// target — объект приложения с методами toolBegin/toolMove/toolEnd/toolCancel,
// pan, zoom, hover, tapAlert, currentTool, inputEnabled, onKey.
import { MouseInput } from './mouse.js';
import { TouchInput } from './touch.js';
import { KeyboardInput } from './keyboard.js';

export class InputManager {
  constructor(canvas, target) {
    this.canvas = canvas;
    this.target = target;
    this.mouse = new MouseInput(this);
    this.touch = new TouchInput(this);
    this.keyboard = new KeyboardInput(this);
    const opts = { passive: false };
    canvas.addEventListener('pointerdown', (e) => this.route(e, 'down'), opts);
    canvas.addEventListener('pointermove', (e) => this.route(e, 'move'), opts);
    canvas.addEventListener('pointerup', (e) => this.route(e, 'up'), opts);
    canvas.addEventListener('pointercancel', (e) => this.route(e, 'cancel'), opts);
    canvas.addEventListener('pointerleave', (e) => {
      if (e.pointerType === 'mouse') this.mouse.leave();
    });
    canvas.addEventListener('wheel', (e) => this.mouse.wheel(e), opts);
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    // iOS Safari: запрещаем системный зум страницы.
    document.addEventListener('gesturestart', (e) => e.preventDefault(), opts);
    document.addEventListener('dblclick', (e) => e.preventDefault(), opts);
  }

  route(e, kind) {
    try {
      const handler = e.pointerType === 'mouse' ? this.mouse : this.touch;
      if (kind === 'cancel') handler.cancel(e);
      else handler[kind](e);
    } catch (err) {
      console.error('Ошибка обработки ввода', err);
    }
  }

  local(e) {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  /** Отмена всех жестов (например, при открытии окна). */
  reset() {
    this.mouse.cancel();
    this.touch.pointers.clear();
    this.touch.state = 'none';
    this.touch._clearTimer();
  }
}
