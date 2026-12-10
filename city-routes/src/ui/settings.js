// Панель настроек: громкость, отображение, вибрация, качество, сброс прогресса.
import { icon } from './icons.js';

export function settingsHtml(s) {
  const pct = (v) => Math.round(v * 100);
  const seg = (name, value, options) => `
    <div class="seg" data-name="${name}">
      ${options.map(([v, label]) => `<button class="seg-btn ${String(value) === String(v) ? 'on' : ''}" data-value="${v}">${label}</button>`).join('')}
    </div>`;
  return `
  <div class="settings">
    <label class="set-row">
      <span class="set-label">${icon('music', 'sm')}Музыка</span>
      <input type="range" min="0" max="100" step="1" value="${pct(s.musicVolume)}" data-name="musicVolume">
      <span class="set-val" data-val="musicVolume">${pct(s.musicVolume)}%</span>
    </label>
    <label class="set-row">
      <span class="set-label">${icon('volume', 'sm')}Звуки</span>
      <input type="range" min="0" max="100" step="1" value="${pct(s.sfxVolume)}" data-name="sfxVolume">
      <span class="set-val" data-val="sfxVolume">${pct(s.sfxVolume)}%</span>
    </label>
    <div class="set-row">
      <span class="set-label">${icon('jam', 'sm')}Загруженность дорог</span>
      ${seg('showCongestion', s.showCongestion, [[true, 'Показывать'], [false, 'Скрыть']])}
    </div>
    <div class="set-row">
      <span class="set-label">${icon('map', 'sm')}Сетка</span>
      ${seg('grid', s.grid, [['auto', 'Авто'], ['always', 'Всегда'], ['off', 'Нет']])}
    </div>
    <div class="set-row">
      <span class="set-label">${icon('sparkle', 'sm')}Качество</span>
      ${seg('quality', s.quality, [['high', 'Высокое'], ['low', 'Экономное']])}
    </div>
    <div class="set-row">
      <span class="set-label">${icon('car', 'sm')}Вибрация</span>
      ${seg('haptics', s.haptics, [[true, 'Вкл'], [false, 'Выкл']])}
    </div>
    <div class="set-row danger-row">
      <button class="btn danger ghost sm" data-act="reset">${icon('trash')}<span>Сбросить прогресс</span></button>
      <button class="btn ghost sm" data-act="tutorial">${icon('help')}<span>Показать обучение снова</span></button>
    </div>
  </div>`;
}

/** Подключает обработчики к разметке settingsHtml внутри root. */
export function bindSettings(root, app) {
  const s = app.settings;
  root.querySelectorAll('input[type="range"]').forEach((inp) => {
    inp.addEventListener('input', () => {
      const name = inp.dataset.name;
      s[name] = Number(inp.value) / 100;
      root.querySelector(`[data-val="${name}"]`).textContent = `${inp.value}%`;
      app.applySettings(name);
    });
    inp.addEventListener('change', () => {
      app.saveSettings();
      if (inp.dataset.name === 'sfxVolume') app.audio.play('click');
    });
  });
  root.querySelectorAll('.seg').forEach((seg) => {
    const name = seg.dataset.name;
    seg.querySelectorAll('.seg-btn').forEach((b) => {
      b.addEventListener('click', () => {
        let v = b.dataset.value;
        if (v === 'true') v = true;
        else if (v === 'false') v = false;
        s[name] = v;
        seg.querySelectorAll('.seg-btn').forEach((x) => x.classList.toggle('on', x === b));
        app.audio.play('click');
        app.applySettings(name);
        app.saveSettings();
      });
    });
  });
  const reset = root.querySelector('[data-act="reset"]');
  if (reset) {
    reset.addEventListener('click', () => {
      app.dialogs.confirm(
        'Сбросить прогресс?',
        'Будут удалены рекорды, статистика, открытые карты и сохранённая партия. Это действие нельзя отменить.',
        () => app.resetProgress(),
        'Сбросить',
        true,
      );
    });
  }
  const tut = root.querySelector('[data-act="tutorial"]');
  if (tut) {
    tut.addEventListener('click', () => {
      s.tutorialDone = false;
      app.saveSettings();
      app.dialogs.toast('Обучение покажется в начале следующей партии', 'good');
    });
  }
}
