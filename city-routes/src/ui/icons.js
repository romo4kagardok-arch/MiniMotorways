// Собственные SVG-иконки интерфейса (24×24, обводка currentColor).

const svg = (body, extra = '') =>
  `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${body}</svg>`;

export const ICONS = {
  road: svg('<path d="M5 21c0-6 3-8.5 7-9s7-3 7-9" stroke-width="5" opacity=".9"/><path d="M5 21c0-6 3-8.5 7-9s7-3 7-9" stroke="#fff" stroke-width="1.2" stroke-dasharray="2 2.4"/>'),
  erase: svg('<path d="M20 20H9l-5-5a2 2 0 0 1 0-2.8l8.2-8.2a2 2 0 0 1 2.8 0l5 5a2 2 0 0 1 0 2.8L12.5 19"/><path d="M8.5 8.5l7 7"/>'),
  rebuild: svg('<circle cx="5" cy="18" r="2"/><circle cx="19" cy="6" r="2"/><path d="M7 18h4a4 4 0 0 0 4-4v-4a4 4 0 0 1 4-4" stroke-dasharray="0"/><path d="M5 16V9a3 3 0 0 1 3-3h6" stroke-dasharray="2 2.6"/>'),
  bridge: svg('<path d="M2 9h20"/><path d="M4 9v10M20 9v10"/><path d="M4 19c2-5 14-5 16 0"/><path d="M8 9v4M12 9v3M16 9v4"/>'),
  tunnel: svg('<path d="M2 20l7-13 3 5 3-4 7 12z"/><path d="M9.5 20v-3a2.5 2.5 0 0 1 5 0v3" fill="currentColor"/>'),
  signal: svg('<rect x="8" y="2.5" width="8" height="15" rx="3"/><circle cx="12" cy="6.5" r="1.4" fill="currentColor"/><circle cx="12" cy="10" r="1.4" fill="currentColor"/><circle cx="12" cy="13.5" r="1.4" fill="currentColor"/><path d="M12 17.5V22"/>'),
  roundabout: svg('<circle cx="12" cy="12" r="5.5"/><circle cx="12" cy="12" r="1.8" fill="currentColor"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>'),
  highway: svg('<path d="M2 8.5c6 0 8 1.5 10 1.5s4-1.5 10-1.5" stroke-width="4.2"/><path d="M2 8.5c6 0 8 1.5 10 1.5s4-1.5 10-1.5" stroke="#fff" stroke-width="1" stroke-dasharray="1.6 2"/><path d="M6.5 12v8M17.5 12v8M12 12.5v7.5" stroke-width="2.2"/>'),
  place: svg('<path d="M3 12l7-6 7 6v8H3z"/><path d="M8 20v-5h4v5"/><path d="M19 2v6M16 5h6"/>'),
  house: svg('<path d="M4 11l8-7 8 7v9H4z"/><path d="M10 20v-5h4v5"/>'),
  pan: svg('<path d="M12 3v18M3 12h18"/><path d="M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3"/>'),
  pause: svg('<rect x="6" y="4.5" width="4" height="15" rx="1.2" fill="currentColor" stroke="none"/><rect x="14" y="4.5" width="4" height="15" rx="1.2" fill="currentColor" stroke="none"/>'),
  play: svg('<path d="M7 4.5l12 7.5-12 7.5z" fill="currentColor" stroke="none"/>'),
  fast: svg('<path d="M3 5l9 7-9 7zM12 5l9 7-9 7z" fill="currentColor" stroke="none"/>'),
  menu: svg('<path d="M4 7h16M4 12h16M4 17h16"/>'),
  close: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  back: svg('<path d="M15 5l-7 7 7 7"/>'),
  trophy: svg('<path d="M8 4h8v5a4 4 0 0 1-8 0z"/><path d="M16 5h3v2a3 3 0 0 1-3 3M8 5H5v2a3 3 0 0 0 3 3"/><path d="M12 13v4M8 20h8M9 17h6"/>'),
  settings: svg('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
  help: svg('<circle cx="12" cy="12" r="9.5"/><path d="M9.3 9a2.8 2.8 0 0 1 5.4 1c0 2-2.7 2.5-2.7 4"/><circle cx="12" cy="17.5" r=".6" fill="currentColor"/>'),
  map: svg('<path d="M9 4L3 6.5v13.5l6-2.5 6 2.5 6-2.5V4l-6 2.5z"/><path d="M9 4v13.5M15 6.5V20"/>'),
  lock: svg('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'),
  car: svg('<path d="M5 16V11l2-5h10l2 5v5z"/><path d="M5 11h14"/><circle cx="8" cy="16.5" r="1.6" fill="currentColor"/><circle cx="16" cy="16.5" r="1.6" fill="currentColor"/>'),
  building: svg('<rect x="5" y="3" width="14" height="18" rx="1.5"/><path d="M9 7h2M13 7h2M9 11h2M13 11h2M9 15h2M13 15h2"/>'),
  clock: svg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
  jam: svg('<path d="M3 17h4l2-6 3 9 3-12 2 9h4"/>'),
  star: svg('<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>'),
  play2: svg('<circle cx="12" cy="12" r="9.5"/><path d="M10 8.5l5.5 3.5-5.5 3.5z" fill="currentColor"/>'),
  restart: svg('<path d="M4 12a8 8 0 1 0 2.4-5.7"/><path d="M4 4v4.5h4.5"/>'),
  home: svg('<path d="M4 11l8-7 8 7v9H4z"/><path d="M10 20v-5h4v5"/>'),
  volume: svg('<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/>'),
  music: svg('<path d="M9 18V5l11-2v13"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>'),
  check: svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
  goal: svg('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/>'),
  trash: svg('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>'),
  sparkle: svg('<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M6 18l2.5-2.5M15.5 8.5L18 6"/>'),
};

export function icon(name, cls = '') {
  return `<span class="icon ${cls}">${ICONS[name] || ''}</span>`;
}

/** Логотип CITY ROUTES: стилизованная развязка из трёх маршрутов. */
export const LOGO_MARK = `<svg class="logo-mark" viewBox="0 0 64 64" aria-hidden="true">
  <rect x="2" y="2" width="60" height="60" rx="16" fill="#22252C"/>
  <path d="M12 46 C 24 46, 26 18, 40 18 L 52 18" fill="none" stroke="#3B7DDD" stroke-width="6" stroke-linecap="round"/>
  <path d="M12 30 L 52 30" fill="none" stroke="#EFAE2B" stroke-width="6" stroke-linecap="round"/>
  <path d="M22 12 C 22 30, 40 34, 40 52" fill="none" stroke="#E2553C" stroke-width="6" stroke-linecap="round"/>
  <circle cx="52" cy="18" r="4.5" fill="#fff"/><circle cx="52" cy="30" r="4.5" fill="#fff"/><circle cx="40" cy="52" r="4.5" fill="#fff"/>
</svg>`;
