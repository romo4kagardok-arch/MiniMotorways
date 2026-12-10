// Экран результатов партии.
import { icon } from './icons.js';
import { DIFFICULTY, PALETTE } from '../config.js';
import { formatNumber, formatTime, plural } from '../utils/math.js';
import { escapeHtml } from './dialogs.js';

export function showResults(app, summary, record, reasonDest, endedByPlayer = false) {
  const diff = DIFFICULTY[summary.difficulty];
  const cause = endedByPlayer
    ? 'Партия завершена'
    : reasonDest
      ? `Перегрузка: ${escapeHtml(PALETTE[reasonDest.color].category.toLowerCase())} не дождались машин`
      : 'Город остановился';
  const newMaps = record.newMaps.length
    ? `<div class="res-unlock">${icon('map', 'sm')} Открыты новые карты: <b>${record.newMaps.map((m) => escapeHtml(m.name)).join(', ')}</b></div>`
    : '';
  const best = Math.max(record.previous, summary.score);
  const stat = (ic, label, value) => `<div class="res-stat">${icon(ic, 'sm')}<span>${label}</span><b>${value}</b></div>`;
  const html = `
    <div class="res-head">
      <div class="res-cause">${cause}</div>
      <div class="res-score ${record.isRecord && summary.score > 0 ? 'record' : ''}">
        <span>${formatNumber(summary.score)}</span>
        ${record.isRecord && summary.score > 0 ? `<em>${icon('star', 'xs')} Новый рекорд!</em>` : `<em>Рекорд: ${formatNumber(best)}</em>`}
      </div>
      <div class="res-meta">${escapeHtml(summary.mapName)} · ${diff.name} · неделя ${summary.week}</div>
    </div>
    <div class="res-grid">
      ${stat('car', 'Поездок', formatNumber(summary.trips))}
      ${stat('sparkle', 'Быстрых поездок', formatNumber(summary.fastTrips))}
      ${stat('building', 'Обслужено зданий', `${summary.served} из ${summary.buildings}`)}
      ${stat('clock', 'Время в игре', formatTime(summary.time))}
      ${stat('jam', 'Пиковая загруженность', `${Math.round(summary.peakJam * 100)}%`)}
      ${stat('road', 'Клеток дорог', formatNumber(summary.roads))}
    </div>
    ${newMaps}
    <p class="res-tip">${tipFor(summary)}</p>`;
  app.dialogs.open({
    title: `${icon('trophy')} Итоги`,
    className: 'results',
    html,
    buttons: [
      { label: 'В меню', icon: 'home', cls: 'ghost', action: () => app.toMenu() },
      { label: 'Ещё раз', icon: 'restart', cls: 'primary', action: () => app.startGame(summary.mapId, summary.difficulty) },
    ],
  });
}

function tipFor(s) {
  if (s.trips < 15) return 'Совет: начинайте с коротких дорог от домов к ближайшему зданию того же цвета.';
  if (s.peakJam > 0.45) return 'Совет: длинные очереди лечатся параллельными дорогами, кольцами и светофорами на загруженных перекрёстках.';
  if (s.week < 4) return 'Совет: оставляйте запас дорожных сегментов на новые районы — они появляются каждую неделю.';
  const n = s.vanished;
  if (n > 3) return `Совет: ${n} ${plural(n, ['машина застряла', 'машины застряли', 'машин застряли'])} без маршрута. Не разрывайте используемые дороги.`;
  return 'Совет: перестраивайте старые участки инструментом «Перестройка», чтобы сокращать пути без потери сегментов.';
}
