// Главное меню и его разделы: выбор карты, рекорды, настройки, «Как играть».
import { icon, LOGO_MARK } from './icons.js';
import { settingsHtml, bindSettings } from './settings.js';
import { escapeHtml } from './dialogs.js';
import { MAPS } from '../map/mapDefs.js';
import { GameMap } from '../map/map.js';
import { TerrainRenderer } from '../render/terrainRenderer.js';
import { DIFFICULTY, DIFFICULTY_ORDER, PALETTE, VERSION } from '../config.js';
import { bestScore, isMapUnlocked } from '../systems/save.js';
import { formatNumber, formatTime } from '../utils/math.js';

const previewCache = new Map();

export class Menu {
  constructor(app) {
    this.app = app;
    this.root = document.getElementById('screen-menu');
    this.panel = 'main';
    this.selectedMap = app.settings.lastMap;
    this.selectedDiff = app.settings.lastDifficulty;
  }

  show(panel = 'main') {
    this.root.classList.remove('hidden');
    this.open(panel);
  }

  hide() {
    this.root.classList.add('hidden');
  }

  get visible() {
    return !this.root.classList.contains('hidden');
  }

  open(panel) {
    this.panel = panel;
    const render = {
      main: () => this.renderMain(),
      maps: () => this.renderMaps(),
      records: () => this.renderRecords(),
      settings: () => this.renderSettings(),
      help: () => this.renderHelp(),
    }[panel] || (() => this.renderMain());
    this.root.innerHTML = '';
    const el = document.createElement('div');
    el.className = `menu-panel panel-${panel}`;
    el.innerHTML = render();
    this.root.appendChild(el);
    requestAnimationFrame(() => el.classList.add('show'));
    this.bind(el, panel);
  }

  back() {
    if (this.panel === 'main') return false;
    this.app.audio.play('click');
    this.open('main');
    return true;
  }

  header(title) {
    return `<div class="panel-head">
      <button class="icon-btn" data-act="back" aria-label="Назад">${icon('back')}</button>
      <h2>${title}</h2>
    </div>`;
  }

  // --- Главный экран ----------------------------------------------------------

  renderMain() {
    const app = this.app;
    const save = app.savedGameInfo();
    const lastMap = MAPS.find((m) => m.id === this.selectedMap) || MAPS[0];
    const diff = DIFFICULTY[this.selectedDiff] || DIFFICULTY.normal;
    const cont = save
      ? `<button class="btn big" data-act="continue">${icon('play2')}<span>Продолжить<small>${escapeHtml(save.mapName)} · неделя ${save.week} · ${formatNumber(save.score)} очков</small></span></button>`
      : `<button class="btn big disabled" disabled title="Нет сохранённой партии">${icon('play2')}<span>Продолжить<small>нет сохранённой партии</small></span></button>`;
    const stats = app.progress.stats;
    return `
      <div class="logo">
        ${LOGO_MARK}
        <div class="logo-text"><h1>CITY<span>ROUTES</span></h1><p>Проложите дороги — город поедет сам</p></div>
      </div>
      <div class="menu-buttons">
        <button class="btn big primary" data-act="play">${icon('play')}<span>Играть<small>${escapeHtml(lastMap.name)} · ${diff.name}</small></span></button>
        ${cont}
        <button class="btn" data-act="maps">${icon('map')}<span>Выбор карты</span></button>
        <div class="btn-row">
          <button class="btn" data-act="records">${icon('trophy')}<span>Рекорды</span></button>
          <button class="btn" data-act="settings">${icon('settings')}<span>Настройки</span></button>
        </div>
        <button class="btn" data-act="help">${icon('help')}<span>Как играть</span></button>
      </div>
      <div class="menu-foot">
        <span>Лучший результат: <b>${formatNumber(stats.bestScore)}</b></span>
        <span>v${VERSION}</span>
      </div>`;
  }

  // --- Выбор карты ------------------------------------------------------------

  /** Карта доступна: открыта рекордом или выбран режим, где открыто всё (бесконечный). */
  mapOpen(m, diffId = this.selectedDiff) {
    const d = DIFFICULTY[diffId];
    return isMapUnlocked(this.app.progress, m) || !!(d && d.unlockAll);
  }

  mapBestHtml(m) {
    if (!this.mapOpen(m)) return `${icon('lock', 'xs')} Нужен рекорд ${formatNumber(m.unlockScore)} очков`;
    const best = bestScore(this.app.progress, m.id, this.selectedDiff);
    return best ? `${icon('trophy', 'xs')} ${formatNumber(best)}` : 'Ещё не пройдена';
  }

  renderMaps() {
    if (!MAPS.some((m) => m.id === this.selectedMap && this.mapOpen(m))) this.selectedMap = MAPS[0].id;
    const cards = MAPS.map((m) => {
      const unlocked = this.mapOpen(m);
      const sel = m.id === this.selectedMap;
      return `<button class="map-card ${sel ? 'selected' : ''} ${unlocked ? '' : 'locked'}" data-map="${m.id}">
        <div class="map-thumb" data-thumb="${m.id}"></div>
        <div class="map-info">
          <div class="map-title"><b>${escapeHtml(m.name)}</b><span>${escapeHtml(m.subtitle)}</span></div>
          <div class="map-feats">${m.features.map((f) => `<i>${escapeHtml(f)}</i>`).join('')}</div>
          <div class="map-best">${this.mapBestHtml(m)}</div>
        </div>
        <div class="map-lock" ${unlocked ? 'hidden' : ''}>${icon('lock')}</div>
      </button>`;
    }).join('');
    const diffs = DIFFICULTY_ORDER.map((id) => `<button class="seg-btn ${id === this.selectedDiff ? 'on' : ''}" data-diff="${id}">${DIFFICULTY[id].name}</button>`).join('');
    const sel = MAPS.find((m) => m.id === this.selectedMap) || MAPS[0];
    return `${this.header('Выбор карты')}
      <div class="map-grid">${cards}</div>
      <div class="map-footer">
        <div class="diff-block">
          <div class="seg diff-seg">${diffs}</div>
          <p class="diff-desc" data-f="diffdesc">${DIFFICULTY[this.selectedDiff].desc}</p>
        </div>
        <div class="map-desc" data-f="mapdesc">${escapeHtml(sel.description)}</div>
        <button class="btn big primary" data-act="start">${icon('play')}<span>Начать</span></button>
      </div>`;
  }

  drawThumbs(el) {
    const thumbs = [...el.querySelectorAll('[data-thumb]')];
    let i = 0;
    const next = () => {
      if (i >= thumbs.length || !el.isConnected) return;
      const box = thumbs[i++];
      const id = box.dataset.thumb;
      try {
        let canvas = previewCache.get(id);
        if (!canvas) {
          const def = MAPS.find((m) => m.id === id);
          const map = new GameMap(def);
          map.active = { x0: 0, y0: 0, x1: map.w, y1: map.h };
          canvas = TerrainRenderer.preview(map, 320, 200);
          previewCache.set(id, canvas);
        }
        const img = document.createElement('canvas');
        img.width = canvas.width;
        img.height = canvas.height;
        img.getContext('2d').drawImage(canvas, 0, 0);
        box.appendChild(img);
      } catch (err) {
        console.warn('Не удалось построить превью карты', id, err);
      }
      setTimeout(next, 0);
    };
    setTimeout(next, 30);
  }

  // --- Рекорды ----------------------------------------------------------------

  renderRecords() {
    const p = this.app.progress;
    const rows = MAPS.map((m) => {
      const unlocked = isMapUnlocked(p, m);
      const cells = DIFFICULTY_ORDER.map((d) => {
        const r = p.records?.[m.id]?.[d];
        return `<td>${r ? `<b>${formatNumber(r.score)}</b><small>${r.trips} поездок · нед. ${r.week}</small>` : '<span class="muted">—</span>'}</td>`;
      }).join('');
      return `<tr class="${unlocked ? '' : 'locked'}"><th>${unlocked ? '' : icon('lock', 'xs')}${escapeHtml(m.name)}</th>${cells}</tr>`;
    }).join('');
    const s = p.stats;
    return `${this.header('Рекорды')}
      <div class="stats-row">
        <div class="stat-box"><span>Партий</span><b>${formatNumber(s.games)}</b></div>
        <div class="stat-box"><span>Всего поездок</span><b>${formatNumber(s.trips)}</b></div>
        <div class="stat-box"><span>Время в игре</span><b>${formatTime(s.playTime)}</b></div>
        <div class="stat-box"><span>Лучшая неделя</span><b>${s.bestWeek || '—'}</b></div>
      </div>
      <div class="table-wrap"><table class="records">
        <thead><tr><th>Карта</th>${DIFFICULTY_ORDER.map((d) => `<th>${DIFFICULTY[d].name}</th>`).join('')}</tr></thead>
        <tbody>${rows}</tbody>
      </table></div>`;
  }

  // --- Настройки --------------------------------------------------------------

  renderSettings() {
    return `${this.header('Настройки')}${settingsHtml(this.app.settings)}`;
  }

  // --- Как играть ---------------------------------------------------------------

  renderHelp() {
    const dot = (c) => `<i class="dot" style="background:${PALETTE[c].main}"></i>`;
    return `${this.header('Как играть')}
      <div class="help">
        <section>
          <h3>${icon('goal', 'sm')} Цель</h3>
          <p>Маленькие домики ${dot(0)}${dot(1)}${dot(2)} отправляют машины к большим зданиям <b>своего цвета</b>. Над зданием появляются заказы — точки. Соедините дома и здания дорогами, чтобы машины успевали их выполнять.</p>
          <p>Если у здания копится слишком много заказов, вокруг него запускается таймер. Не успели — партия окончена (в бесконечном режиме — штраф).</p>
          <p>В бесконечном режиме все карты и инструменты открыты сразу, а дороги, мосты, тоннели, светофоры, кольца и шоссе не заканчиваются (∞) — поэтому недельных наград нет, стройте сколько хотите.</p>
          <p>Здания в бесконечном режиме сами не появляются: выберите инструмент «Здания» (клавиша 0), на панели — дом или здание и цвет, затем коснитесь свободной суши. Потяните в сторону, чтобы повернуть подъезд. Коснитесь здания этим инструментом или «Удалением», чтобы убрать его.</p>
        </section>
        <section>
          <h3>${icon('road', 'sm')} Дороги</h3>
          <p>Зажмите палец или кнопку мыши и ведите по карте. Дорога соединяется с соседними автоматически, по диагонали тоже. Ведите назад — отмените последние клетки. Каждая клетка расходует сегмент; удаление возвращает его.</p>
          <p>Начните от домика и потяните в нужную сторону — домик повернётся подъездом туда, куда вы строите. Если к старому подъезду уже подведена дорога, она останется, а новый подъезд стоит один сегмент.</p>
          <p>Мосты и тоннели ставятся сами, когда вы тянете дорогу через воду или горы (если они есть в запасе), — или отдельными инструментами по прямой.</p>
        </section>
        <section>
          <h3>${icon('highway', 'sm')} Шоссе</h3>
          <p>С 4-й недели открывается шоссе — скоростная эстакада. Зажмите на суше, дороге или домике и тяните к другой точке в 3–14 клетках: шоссе пройдёт над водой, горами, домами и дорогами. Съезды только на концах, машины едут по нему почти вдвое быстрее. Пустой конец стоит сегмент дороги.</p>
          <p>Чтобы снести шоссе, проведите удалением по эстакаде или по её съезду — шоссе вернётся в запас.</p>
        </section>
        <section>
          <h3>${icon('roundabout', 'sm')} Перекрёстки</h3>
          <p>На обычных перекрёстках машины пропускают друг друга по очереди. Светофор чередует направления, а кольцо пропускает несколько машин одновременно. Ставятся касанием на перекрёсток из 3+ дорог.</p>
        </section>
        <section>
          <h3>${icon('jam', 'sm')} Пробки</h3>
          <p>Цвет дороги показывает загрузку: <span class="tag g">свободно</span> <span class="tag y">плотно</span> <span class="tag r">пробка</span>. Машины сами ищут объезд, если он есть. Стройте параллельные пути и разносите потоки разных районов.</p>
        </section>
        <section>
          <h3>${icon('star', 'sm')} Развитие</h3>
          <p>Каждую неделю вы получаете дороги и выбираете одну из наград. Новые инструменты открываются со временем, город растёт и захватывает новые районы. За поездки, быстрые поездки и движение без пробок начисляются очки.</p>
        </section>
        <section class="controls">
          <h3>${icon('settings', 'sm')} Управление</h3>
          <div class="ctl-cols">
            <div><h4>Мышь и клавиатура</h4><ul>
              <li><kbd>ЛКМ</kbd> — инструмент</li>
              <li><kbd>ПКМ</kbd> — удалить дорогу</li>
              <li><kbd>Колесо</kbd> — масштаб</li>
              <li><kbd>СКМ</kbd> / <kbd>Пробел</kbd>+мышь, стрелки, <kbd>WASD</kbd> — обзор</li>
              <li><kbd>1</kbd>–<kbd>8</kbd> — инструменты</li>
              <li><kbd>Пробел</kbd> — пауза, <kbd>F</kbd> — скорость, <kbd>C</kbd> — пробки, <kbd>Esc</kbd> — меню</li>
            </ul></div>
            <div><h4>Сенсорный экран</h4><ul>
              <li>Один палец — инструмент</li>
              <li>Два пальца — перемещение и масштаб</li>
              <li>Инструмент «Обзор» — перемещение одним пальцем</li>
              <li>Долгое нажатие на инструмент — подсказка</li>
            </ul></div>
          </div>
        </section>
      </div>`;
  }

  // --- Обработчики ------------------------------------------------------------

  bind(el, panel) {
    const app = this.app;
    el.querySelectorAll('[data-act]').forEach((b) => {
      b.addEventListener('click', () => {
        const act = b.dataset.act;
        app.audio.unlock();
        app.audio.play('click');
        if (act === 'back') this.open('main');
        else if (act === 'play') app.startGame(this.selectedMap, this.selectedDiff);
        else if (act === 'continue') app.continueGame();
        else if (act === 'maps' || act === 'records' || act === 'settings' || act === 'help') this.open(act);
        else if (act === 'start') app.startGame(this.selectedMap, this.selectedDiff);
      });
    });
    if (panel === 'maps') {
      el.querySelectorAll('.map-card').forEach((card) => {
        card.addEventListener('click', () => {
          app.audio.play('click');
          const def = MAPS.find((m) => m.id === card.dataset.map);
          if (!this.mapOpen(def)) {
            app.dialogs.toast(`Карта «${def.name}» откроется при рекорде ${formatNumber(def.unlockScore)} очков — или играйте в бесконечном режиме`, 'info', 'maplock');
            return;
          }
          this.selectedMap = def.id;
          el.querySelectorAll('.map-card').forEach((c) => c.classList.toggle('selected', c === card));
          el.querySelector('[data-f="mapdesc"]').textContent = def.description;
        });
        card.addEventListener('dblclick', () => {
          const def = MAPS.find((m) => m.id === card.dataset.map);
          if (this.mapOpen(def)) app.startGame(def.id, this.selectedDiff);
        });
      });
      el.querySelectorAll('[data-diff]').forEach((b) => {
        b.addEventListener('click', () => {
          app.audio.play('click');
          this.selectedDiff = b.dataset.diff;
          el.querySelectorAll('[data-diff]').forEach((x) => x.classList.toggle('on', x === b));
          el.querySelector('[data-f="diffdesc"]').textContent = DIFFICULTY[this.selectedDiff].desc;
          // Обновляем замки и рекорды на карточках под выбранную сложность.
          if (!MAPS.some((m) => m.id === this.selectedMap && this.mapOpen(m))) this.selectedMap = MAPS[0].id;
          el.querySelectorAll('.map-card').forEach((card) => {
            const def = MAPS.find((m) => m.id === card.dataset.map);
            const open = this.mapOpen(def);
            card.classList.toggle('locked', !open);
            card.classList.toggle('selected', def.id === this.selectedMap);
            card.querySelector('.map-lock').hidden = open;
            card.querySelector('.map-best').innerHTML = this.mapBestHtml(def);
          });
          const selDef = MAPS.find((m) => m.id === this.selectedMap);
          el.querySelector('[data-f="mapdesc"]').textContent = selDef.description;
        });
      });
      this.drawThumbs(el);
    }
    if (panel === 'settings') bindSettings(el, app);
  }
}
