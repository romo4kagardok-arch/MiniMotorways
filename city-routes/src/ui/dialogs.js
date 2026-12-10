// Модальные окна, подтверждения и всплывающие уведомления.
import { icon } from './icons.js';

export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export class Dialogs {
  constructor(app) {
    this.app = app;
    this.root = document.getElementById('modal-root');
    this.toastRoot = document.getElementById('toasts');
    this.stack = [];
    this.toastKeys = new Map();
  }

  get isOpen() {
    return this.stack.length > 0;
  }

  /**
   * Открывает окно. opts: { title, html, buttons: [{ label, icon, cls, action, close }], className, onClose, dismissible }
   */
  open(opts) {
    const wrap = document.createElement('div');
    wrap.className = 'modal-backdrop';
    const card = document.createElement('div');
    card.className = `modal ${opts.className || ''}`;
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'true');
    let html = '';
    if (opts.title) html += `<h2 class="modal-title">${opts.title}</h2>`;
    html += `<div class="modal-body">${opts.html || ''}</div>`;
    if (opts.buttons && opts.buttons.length) {
      html += '<div class="modal-actions">';
      opts.buttons.forEach((b, i) => {
        html += `<button class="btn ${b.cls || ''}" data-idx="${i}">${b.icon ? icon(b.icon) : ''}<span>${b.label}</span></button>`;
      });
      html += '</div>';
    }
    card.innerHTML = html;
    wrap.appendChild(card);
    this.root.appendChild(wrap);
    requestAnimationFrame(() => wrap.classList.add('show'));
    const entry = { wrap, card, opts, closed: false };
    const close = () => this._close(entry);
    entry.close = close;
    card.querySelectorAll('.modal-actions .btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const b = opts.buttons[Number(btn.dataset.idx)];
        this.app.audio.play('click');
        if (b.close !== false) close();
        if (b.action) b.action();
      });
    });
    if (opts.dismissible) {
      wrap.addEventListener('pointerdown', (e) => {
        if (e.target === wrap) close();
      });
    }
    this.stack.push(entry);
    this.app.onModalChange();
    if (opts.onOpen) opts.onOpen(card, close);
    const first = card.querySelector('.btn.primary') || card.querySelector('.btn');
    if (first) setTimeout(() => first.focus({ preventScroll: true }), 50);
    return close;
  }

  _close(entry) {
    if (entry.closed) return;
    entry.closed = true;
    entry.wrap.classList.remove('show');
    entry.wrap.classList.add('hide');
    setTimeout(() => entry.wrap.remove(), 220);
    const i = this.stack.indexOf(entry);
    if (i >= 0) this.stack.splice(i, 1);
    if (entry.opts.onClose) entry.opts.onClose();
    this.app.onModalChange();
  }

  closeTop() {
    const top = this.stack[this.stack.length - 1];
    if (top && top.opts.dismissible) top.close();
    return !!top;
  }

  closeAll() {
    for (const e of [...this.stack]) e.close();
  }

  confirm(title, text, onYes, yesLabel = 'Да', danger = false) {
    this.open({
      title,
      html: `<p>${text}</p>`,
      dismissible: true,
      buttons: [
        { label: 'Отмена', cls: 'ghost' },
        { label: yesLabel, cls: danger ? 'danger' : 'primary', action: onYes },
      ],
    });
  }

  /** Уведомление. key — подавляет повторы одного и того же сообщения. */
  toast(text, kind = 'info', key = null, duration = 2600) {
    const k = key || text;
    const now = performance.now();
    const prev = this.toastKeys.get(k);
    if (prev && now - prev.time < 1400) {
      prev.time = now;
      return;
    }
    const el = document.createElement('div');
    el.className = `toast ${kind}`;
    el.textContent = text;
    this.toastRoot.appendChild(el);
    this.toastKeys.set(k, { time: now });
    requestAnimationFrame(() => el.classList.add('show'));
    while (this.toastRoot.children.length > 3) this.toastRoot.firstChild.remove();
    setTimeout(() => {
      el.classList.remove('show');
      setTimeout(() => el.remove(), 300);
    }, duration);
  }
}
