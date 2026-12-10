// Игровой HUD: очки, рекорд, поездки, неделя/день, загруженность, цель,
// кнопки паузы, скорости и меню.
import { icon } from './icons.js';
import { DAY_NAMES } from '../config.js';
import { formatNumber, clamp } from '../utils/math.js';
import { loadColor } from '../roads/roadRenderer.js';

const RING_LEN = 2 * Math.PI * 15;

export class Hud {
  constructor(app) {
    this.app = app;
    this.root = document.getElementById('hud');
    this.root.innerHTML = `
      <div class="hud-top">
        <button class="hud-btn" data-act="menu" aria-label="Меню паузы" title="Меню (Esc)">${icon('menu')}</button>
        <div class="hud-card hud-score">
          <div class="hud-score-main"><span class="hud-label">Очки</span><b data-f="score">0</b></div>
          <div class="hud-sub">${icon('trophy', 'sm')}<span data-f="best">0</span></div>
        </div>
        <div class="hud-card hud-week" title="Неделя и день">
          <svg class="week-ring" viewBox="0 0 36 36" aria-hidden="true">
            <circle cx="18" cy="18" r="15" class="ring-bg"/>
            <circle cx="18" cy="18" r="15" class="ring-fg" data-f="ring" stroke-dasharray="${RING_LEN}" stroke-dashoffset="${RING_LEN}"/>
          </svg>
          <div class="week-text"><span class="hud-label" data-f="day">Пн</span><b data-f="week">Неделя 1</b></div>
        </div>
        <div class="hud-card hud-stats">
          <div class="stat" title="Совершено поездок">${icon('car', 'sm')}<b data-f="trips">0</b></div>
          <div class="stat" title="Обслужено зданий">${icon('building', 'sm')}<b data-f="served">0</b></div>
          <div class="stat jam" title="Загруженность дорог">${icon('jam', 'sm')}
            <div class="jam-bar"><i data-f="jambar"></i></div><b data-f="jam">0%</b>
          </div>
        </div>
        <div class="hud-spacer"></div>
        <div class="hud-controls">
          <button class="hud-btn" data-act="pause" aria-label="Пауза" title="Пауза (Пробел)">${icon('pause')}</button>
          <button class="hud-btn speed" data-act="speed" aria-label="Скорость" title="Скорость (F)"><span data-f="speed">1×</span></button>
        </div>
      </div>
      <div class="hud-goal" data-f="goalbox" title="Следующая цель">
        ${icon('goal', 'sm')}<span data-f="goal">Цель: 10 поездок</span>
        <div class="goal-bar"><i data-f="goalbar"></i></div>
      </div>
      <div class="paused-badge" data-f="paused">${icon('pause', 'sm')}<span>Пауза — стройте спокойно</span></div>
    `;
    this.f = {};
    this.root.querySelectorAll('[data-f]').forEach((el) => {
      this.f[el.dataset.f] = el;
    });
    this.cache = {};
    this.root.querySelectorAll('[data-act]').forEach((btn) => {
      btn.addEventListener('click', () => {
        app.audio.play('click');
        const act = btn.dataset.act;
        if (act === 'menu') app.openPauseMenu();
        else if (act === 'pause') app.togglePause();
        else if (act === 'speed') app.toggleSpeed();
      });
    });
    this.pauseBtn = this.root.querySelector('[data-act="pause"]');
    this.speedBtn = this.root.querySelector('[data-act="speed"]');
  }

  show(v) {
    this.root.classList.toggle('hidden', !v);
  }

  set(key, value, prop = 'textContent') {
    if (this.cache[key] === value) return false;
    this.cache[key] = value;
    this.f[key][prop] = value;
    return true;
  }

  pulse(el) {
    el.classList.remove('pulse');
    void el.offsetWidth;
    el.classList.add('pulse');
  }

  update(game, best) {
    const e = game.economy;
    const p = game.progression;
    if (this.set('score', formatNumber(e.score))) this.pulse(this.f.score);
    this.set('best', formatNumber(Math.max(best, e.score)));
    this.set('trips', formatNumber(e.trips));
    this.set('served', String(e.served.size));
    this.set('week', `Неделя ${p.week}`);
    this.set('day', DAY_NAMES[p.dayOfWeek()]);
    const ring = Math.round(RING_LEN * (1 - p.weekProgress()) * 10) / 10;
    if (this.cache.ring !== ring) {
      this.cache.ring = ring;
      this.f.ring.setAttribute('stroke-dashoffset', ring);
    }
    const jam = game.traffic.congestion.jam;
    const jamPct = Math.round(jam * 100);
    if (this.set('jam', `${jamPct}%`)) {
      this.f.jambar.style.width = `${clamp(jamPct, 2, 100)}%`;
      this.f.jambar.style.background = loadColor(clamp(jam * 1.6, 0, 1));
    }
    const goal = p.currentGoal();
    const prevTrips = p.goalIndex > 0 ? this.prevGoalTrips(p) : 0;
    this.set('goal', `Цель: ${formatNumber(goal.trips)} поездок`);
    const k = clamp((e.trips - prevTrips) / Math.max(1, goal.trips - prevTrips), 0, 1);
    const w = `${Math.round(k * 100)}%`;
    if (this.cache.goalbar !== w) {
      this.cache.goalbar = w;
      this.f.goalbar.style.width = w;
    }
    const paused = game.paused;
    if (this.cache.paused !== paused) {
      this.cache.paused = paused;
      this.f.paused.classList.toggle('show', paused);
      this.pauseBtn.innerHTML = icon(paused ? 'play' : 'pause');
      this.pauseBtn.classList.toggle('active', paused);
    }
    const sp = `${game.speed}×`;
    if (this.set('speed', sp)) this.speedBtn.classList.toggle('active', game.speed > 1);
  }

  prevGoalTrips(p) {
    const saved = p.goalIndex;
    p.goalIndex = saved - 1;
    const g = p.currentGoal();
    p.goalIndex = saved;
    return g.trips;
  }

  reset() {
    this.cache = {};
  }
}
