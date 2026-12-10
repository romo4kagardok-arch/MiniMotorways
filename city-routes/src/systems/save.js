// Сохранение настроек, рекордов, прогресса и текущей партии в localStorage.
// Сохранение партии хранится с контрольной суммой: повреждённые данные
// не загружаются, а удаляются.
import { SAVE_VERSION, DIFFICULTY } from '../config.js';
import { MAPS } from '../map/mapDefs.js';
import { hashString } from '../utils/rng.js';

const KEYS = {
  settings: 'cityroutes.settings.v1',
  progress: 'cityroutes.progress.v1',
  game: 'cityroutes.save.v1',
};

// Если localStorage недоступен (приватный режим), работаем в памяти.
const memoryStore = new Map();
const storage = {
  get(key) {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return memoryStore.has(key) ? memoryStore.get(key) : null;
    }
  },
  set(key, value) {
    try {
      window.localStorage.setItem(key, value);
      return true;
    } catch {
      memoryStore.set(key, value);
      return false;
    }
  },
  remove(key) {
    try {
      window.localStorage.removeItem(key);
    } catch {
      memoryStore.delete(key);
    }
  },
};

export const DEFAULT_SETTINGS = {
  musicVolume: 0.45,
  sfxVolume: 0.8,
  showCongestion: true,
  grid: 'auto', // 'auto' | 'always' | 'off'
  haptics: true,
  quality: 'high', // 'high' | 'low'
  lastMap: 'plain',
  lastDifficulty: 'normal',
  tutorialDone: false,
};

function readJSON(key) {
  const raw = storage.get(key);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    storage.remove(key);
    return null;
  }
}

export function loadSettings() {
  const data = readJSON(KEYS.settings) || {};
  const s = { ...DEFAULT_SETTINGS };
  const num01 = (v, d) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : d);
  s.musicVolume = num01(data.musicVolume, s.musicVolume);
  s.sfxVolume = num01(data.sfxVolume, s.sfxVolume);
  if (typeof data.showCongestion === 'boolean') s.showCongestion = data.showCongestion;
  if (['auto', 'always', 'off'].includes(data.grid)) s.grid = data.grid;
  if (typeof data.haptics === 'boolean') s.haptics = data.haptics;
  if (['high', 'low'].includes(data.quality)) s.quality = data.quality;
  if (MAPS.some((m) => m.id === data.lastMap)) s.lastMap = data.lastMap;
  if (DIFFICULTY[data.lastDifficulty]) s.lastDifficulty = data.lastDifficulty;
  if (typeof data.tutorialDone === 'boolean') s.tutorialDone = data.tutorialDone;
  return s;
}

export function saveSettings(settings) {
  storage.set(KEYS.settings, JSON.stringify(settings));
}

function emptyProgress() {
  return {
    records: {},
    stats: { games: 0, trips: 0, playTime: 0, bestWeek: 0, bestScore: 0 },
    unlockedMaps: MAPS.filter((m) => m.unlockScore === 0).map((m) => m.id),
    toolsSeen: ['road', 'erase', 'rebuild', 'pan'],
  };
}

export function loadProgress() {
  const data = readJSON(KEYS.progress);
  const p = emptyProgress();
  if (!data || typeof data !== 'object') return p;
  if (data.records && typeof data.records === 'object') {
    for (const m of MAPS) {
      const rec = data.records[m.id];
      if (!rec || typeof rec !== 'object') continue;
      p.records[m.id] = {};
      for (const d of Object.keys(DIFFICULTY)) {
        const r = rec[d];
        if (r && Number.isFinite(r.score)) {
          p.records[m.id][d] = {
            score: Math.max(0, r.score | 0), trips: Math.max(0, r.trips | 0),
            time: Math.max(0, Number(r.time) || 0), week: Math.max(1, r.week | 0), date: String(r.date || ''),
          };
        }
      }
    }
  }
  const st = data.stats || {};
  for (const k of Object.keys(p.stats)) if (Number.isFinite(st[k])) p.stats[k] = Math.max(0, st[k]);
  if (Array.isArray(data.unlockedMaps)) {
    for (const id of data.unlockedMaps) if (MAPS.some((m) => m.id === id) && !p.unlockedMaps.includes(id)) p.unlockedMaps.push(id);
  }
  if (Array.isArray(data.toolsSeen)) {
    for (const t of data.toolsSeen) if (typeof t === 'string' && !p.toolsSeen.includes(t)) p.toolsSeen.push(t);
  }
  return p;
}

export function saveProgress(progress) {
  storage.set(KEYS.progress, JSON.stringify(progress));
}

export function bestScore(progress, mapId, difficulty) {
  return progress.records?.[mapId]?.[difficulty]?.score || 0;
}

export function isMapUnlocked(progress, mapDef) {
  return mapDef.unlockScore === 0 || progress.unlockedMaps.includes(mapDef.id) || progress.stats.bestScore >= mapDef.unlockScore;
}

/** Записывает результат партии. Возвращает { isRecord, newMaps }. */
export function recordResult(progress, result) {
  const { mapId, difficulty, score, trips, time, week } = result;
  progress.records[mapId] = progress.records[mapId] || {};
  const prev = progress.records[mapId][difficulty];
  const isRecord = !prev || score > prev.score;
  if (isRecord) {
    progress.records[mapId][difficulty] = { score, trips, time, week, date: new Date().toISOString().slice(0, 10) };
  }
  const s = progress.stats;
  s.games += 1;
  s.trips += trips;
  s.playTime += time;
  s.bestWeek = Math.max(s.bestWeek, week);
  s.bestScore = Math.max(s.bestScore, score);
  const newMaps = [];
  for (const m of MAPS) {
    if (!progress.unlockedMaps.includes(m.id) && s.bestScore >= m.unlockScore) {
      progress.unlockedMaps.push(m.id);
      newMaps.push(m);
    }
  }
  saveProgress(progress);
  return { isRecord, newMaps, previous: prev ? prev.score : 0 };
}

// --- Сохранение партии --------------------------------------------------------

export function saveGame(state) {
  try {
    const data = JSON.stringify(state);
    const wrapper = JSON.stringify({ v: SAVE_VERSION, sum: hashString(data), data });
    return storage.set(KEYS.game, wrapper);
  } catch (err) {
    console.warn('Не удалось сохранить партию', err);
    return false;
  }
}

export function loadGame() {
  const raw = storage.get(KEYS.game);
  if (!raw) return null;
  try {
    const w = JSON.parse(raw);
    if (!w || w.v !== SAVE_VERSION || typeof w.data !== 'string' || hashString(w.data) !== w.sum) {
      throw new Error('Версия или контрольная сумма не совпадают');
    }
    const state = JSON.parse(w.data);
    if (!state || typeof state !== 'object' || !MAPS.some((m) => m.id === state.mapId) || !DIFFICULTY[state.difficulty]) {
      throw new Error('Неверные данные партии');
    }
    return state;
  } catch (err) {
    console.warn('Сохранение повреждено и будет удалено:', err.message);
    clearGame();
    return null;
  }
}

export function hasSavedGame() {
  return !!storage.get(KEYS.game);
}

export function clearGame() {
  storage.remove(KEYS.game);
}

export function resetAll() {
  storage.remove(KEYS.progress);
  storage.remove(KEYS.game);
  storage.remove(KEYS.settings);
}
