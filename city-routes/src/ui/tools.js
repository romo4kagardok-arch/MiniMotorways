// Панель инструментов: выбор, счётчики ресурсов, блокировки, подсказки,
// контекстная панель перестройки.
import { icon } from './icons.js';
import { TOOLS, PALETTE } from '../config.js';

/** Число в запасе; бесконечный запас — знак ∞. */
const fmtCount = (n) => (n === Infinity ? '∞' : String(n));

export class Toolbar {
  constructor(app) {
    this.app = app;
    this.root = document.getElementById('toolbar');
    this.ctxPanel = document.getElementById('context-panel');
    this.tip = document.getElementById('tooltip');
    this.buttons = new Map();
    this.cache = new Map();
    this.tipTimer = null;
    this.longPress = null;
    this.ctxPanel.innerHTML = `
      <div class="ctx-text">${icon('rebuild', 'sm')}<span>Протяните новую трассу от <b>светящегося конца</b> — старый участок исчезнет. Или удалите его целиком.</span></div>
      <div class="ctx-actions">
        <button class="btn danger sm" data-act="delete">${icon('trash')}<span>Удалить участок</span></button>
        <button class="btn ghost sm" data-act="cancel">${icon('close')}<span>Отмена</span></button>
      </div>`;
    // Песочница: панель выбора, что ставит инструмент «Здания».
    this.placePanel = document.createElement('div');
    this.placePanel.id = 'place-panel';
    this.placePanel.setAttribute('role', 'region');
    this.placePanel.setAttribute('aria-label', 'Что ставить');
    this.ctxPanel.parentNode.insertBefore(this.placePanel, this.ctxPanel);
    this.ctxPanel.querySelector('[data-act="delete"]').addEventListener('click', () => {
      const g = app.game;
      if (g && g.builder.selection) g.builder.deleteSelection();
    });
    this.ctxPanel.querySelector('[data-act="cancel"]').addEventListener('click', () => {
      app.audio.play('click');
      if (app.game) app.game.builder.clearSelection();
    });
  }

  /** Перестраивает кнопки для текущей партии (набор зависит от карты). */
  build(game) {
    this.root.innerHTML = '';
    this.buttons.clear();
    this.cache.clear();
    const tools = game.progression.availableTools();
    this.root.classList.toggle('many', tools.length > 8);
    for (const t of tools) {
      const btn = document.createElement('button');
      btn.className = 'tool';
      btn.dataset.tool = t.id;
      btn.setAttribute('aria-label', t.name);
      btn.innerHTML = `
        <span class="tool-icon">${icon(t.id)}</span>
        <span class="tool-name"><span class="full">${t.name}</span><span class="short">${t.short || t.name}</span></span>
        <span class="tool-count"></span>
        <span class="tool-lock">${icon('lock', 'xs')}</span>
        <span class="tool-key">${t.key}</span>`;
      btn.addEventListener('click', () => this.onClick(t));
      btn.addEventListener('pointerenter', (e) => {
        if (e.pointerType === 'mouse') this.scheduleTip(t, btn, 450);
      });
      btn.addEventListener('pointerleave', () => this.hideTip());
      btn.addEventListener('pointerdown', (e) => {
        if (e.pointerType !== 'mouse') {
          clearTimeout(this.longPress);
          this.longPress = setTimeout(() => {
            this.longPress = 'shown';
            this.showTip(t, btn);
            if (this.app.settings.haptics && navigator.vibrate) navigator.vibrate(10);
          }, 420);
        }
      });
      const endPress = () => {
        if (this.longPress && this.longPress !== 'shown') clearTimeout(this.longPress);
        if (this.longPress === 'shown') setTimeout(() => this.hideTip(), 1600);
      };
      btn.addEventListener('pointerup', endPress);
      btn.addEventListener('pointercancel', endPress);
      btn.addEventListener('contextmenu', (e) => e.preventDefault());
      this.root.appendChild(btn);
      this.buttons.set(t.id, { btn, tool: t, count: btn.querySelector('.tool-count') });
    }
    this.buildPlacePanel(game);
    this.update(game, this.app.tool);
  }

  /** Панель инструмента «Здания»: дом или большое здание и цвет района. */
  buildPlacePanel(game) {
    const panel = this.placePanel;
    panel.innerHTML = '';
    panel.classList.remove('show');
    if (!game.progression.manual) return;
    const b = game.builder;
    const colors = game.progression.manualColors();
    if (!colors.includes(b.placeColor)) b.placeColor = colors[0];
    panel.innerHTML = `
      <div class="seg place-kinds">
        <button class="seg-btn" data-kind="house" aria-label="Дом">${icon('house', 'sm')}<span>Дом</span></button>
        <button class="seg-btn" data-kind="dest" aria-label="Здание">${icon('building', 'sm')}<span>Здание</span></button>
      </div>
      <div class="place-colors">${colors.map((c) => {
        const p = PALETTE[c];
        return `<button class="color-dot" data-color="${c}" style="--c:${p.main}" title="${p.name} — ${p.category}" aria-label="${p.name}: ${p.category}"></button>`;
      }).join('')}</div>
      <div class="place-name"></div>`;
    const refresh = () => {
      panel.querySelectorAll('[data-kind]').forEach((x) => x.classList.toggle('on', x.dataset.kind === b.placeKind));
      panel.querySelectorAll('[data-color]').forEach((x) => x.classList.toggle('on', Number(x.dataset.color) === b.placeColor));
      const p = PALETTE[b.placeColor];
      panel.querySelector('.place-name').textContent = b.placeKind === 'house' ? `Дом · ${p.name.toLowerCase()}` : p.category;
    };
    panel.querySelectorAll('[data-kind]').forEach((x) => x.addEventListener('click', () => {
      this.app.audio.play('click');
      b.placeKind = x.dataset.kind;
      refresh();
    }));
    panel.querySelectorAll('[data-color]').forEach((x) => x.addEventListener('click', () => {
      this.app.audio.play('click');
      b.placeColor = Number(x.dataset.color);
      refresh();
    }));
    refresh();
  }

  onClick(t) {
    if (this.longPress === 'shown') {
      this.longPress = null;
      return;
    }
    this.app.selectTool(t.id);
  }

  scheduleTip(t, btn, delay) {
    clearTimeout(this.tipTimer);
    this.tipTimer = setTimeout(() => this.showTip(t, btn), delay);
  }

  showTip(t, btn) {
    const g = this.app.game;
    if (!g) return;
    const locked = !g.progression.isToolUnlocked(t.id);
    let res = '';
    if (t.resource) res = `<div class="tip-res">В запасе: <b>${fmtCount(g.resources.get(t.resource))}</b></div>`;
    const lock = locked ? `<div class="tip-lock">${icon('lock', 'xs')} Откроется на неделе ${t.unlockWeek}</div>` : '';
    this.tip.innerHTML = `<div class="tip-title">${icon(t.id, 'sm')}<b>${t.name}</b><kbd>${t.key}</kbd></div><p>${t.hint}</p>${res}${lock}`;
    this.tip.classList.add('show');
    const r = btn.getBoundingClientRect();
    const tr = this.tip.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let x;
    let y;
    if (r.left > vw * 0.75 && r.height > 0 && document.body.classList.contains('layout-side')) {
      x = r.left - tr.width - 10;
      y = r.top + r.height / 2 - tr.height / 2;
    } else {
      x = r.left + r.width / 2 - tr.width / 2;
      y = r.top - tr.height - 10;
    }
    x = Math.max(8, Math.min(vw - tr.width - 8, x));
    y = Math.max(8, Math.min(vh - tr.height - 8, y));
    this.tip.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  }

  hideTip() {
    clearTimeout(this.tipTimer);
    this.tip.classList.remove('show');
  }

  update(game, selected) {
    const prog = game.progression;
    this.placePanel.classList.toggle('show', selected === 'place' && prog.manual);
    for (const [id, b] of this.buttons) {
      const t = b.tool;
      const locked = !prog.isToolUnlocked(id);
      const count = t.resource ? game.resources.get(t.resource) : -1;
      const key = `${locked}|${count}|${selected === id}`;
      if (this.cache.get(id) === key) continue;
      const prev = this.cache.get(id);
      this.cache.set(id, key);
      b.btn.classList.toggle('locked', locked);
      b.btn.classList.toggle('selected', selected === id);
      b.btn.classList.toggle('empty', count === 0);
      b.count.textContent = count >= 0 ? fmtCount(count) : '';
      b.count.classList.toggle('inf', count === Infinity);
      b.count.classList.toggle('hidden', count < 0 || locked);
      if (prev) {
        const prevCount = Number(prev.split('|')[1]);
        if (count > prevCount) {
          b.count.classList.remove('bump');
          void b.count.offsetWidth;
          b.count.classList.add('bump');
        }
        if (prev.startsWith('true') && !locked) {
          b.btn.classList.add('unlocked-flash');
          setTimeout(() => b.btn.classList.remove('unlocked-flash'), 2200);
        }
      }
    }
  }

  showContext(v) {
    this.ctxPanel.classList.toggle('show', !!v);
  }

  static toolByKey(key) {
    return TOOLS.find((t) => t.key === String(key)) || null;
  }
}
