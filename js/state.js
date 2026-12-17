// Persistent app state + settings stored in IndexedDB (kv store).
import { idbGet, idbPut } from './db.js';
import { PINNED_START, PINNED_TASKBAR } from './data.js';

export const DEFAULT_SETTINGS = {
  theme: 'light',
  wallpaper: 'bloom-light',
  lockScreen: 'spotlight',
  accent: '#0078d4',
  accentName: 'Windows blue',
  taskbarAlign: 'center',
  transparency: true,
  animations: true,
  volume: 64,
  muted: false,
  brightness: 85,
  wifi: true,
  bluetooth: true,
  airplane: false,
  nightLight: false,
  notifications: true,
  focusAssist: false,
  location: true,
  diagnostics: true,
  personalizedAds: false,
  gameBar: true,
  captures: true,
  weatherUnit: 'fahrenheit',
  iconSize: 'medium',
  desktopSort: 'name',
  batterySaver: false,
  desktopPositions: {},
  pinnedStart: [...PINNED_START],
  pinnedTaskbar: [...PINNED_TASKBAR],
  copilotEnabled: true,
  copilotControl: true,
  copilotMemory: true,
  copilotMemoryEvery: 4,
  branchCache: false,
};

export const state = {
  user: null,
  settings: { ...DEFAULT_SETTINGS },
  ready: false,
};

export function emit(name, detail) {
  window.dispatchEvent(new CustomEvent(name, { detail }));
}

export async function loadSettings() {
  const next = { ...DEFAULT_SETTINGS };
  for (const key of Object.keys(DEFAULT_SETTINGS)) {
    const rec = await idbGet('kv', 'setting:' + key);
    if (rec && rec.value !== undefined) next[key] = rec.value;
  }
  // Defensive copies for arrays/objects.
  next.pinnedStart = Array.isArray(next.pinnedStart) ? [...next.pinnedStart] : [...PINNED_START];
  next.pinnedTaskbar = Array.isArray(next.pinnedTaskbar) ? [...next.pinnedTaskbar] : [...PINNED_TASKBAR];
  next.desktopPositions = next.desktopPositions && typeof next.desktopPositions === 'object' ? { ...next.desktopPositions } : {};
  state.settings = next;
  state.ready = true;
  emit('settings-change', { key: '*', value: next });
  return next;
}

export async function setSetting(key, value) {
  state.settings[key] = value;
  await idbPut('kv', { key: 'setting:' + key, value });
  emit('settings-change', { key, value });
  return value;
}

export async function setManySettings(patch) {
  const changed = [];
  for (const [key, value] of Object.entries(patch)) {
    state.settings[key] = value;
    await idbPut('kv', { key: 'setting:' + key, value });
    changed.push([key, value]);
  }
  for (const [key, value] of changed) emit('settings-change', { key, value });
}

export async function getKv(key, fallback = null) {
  const rec = await idbGet('kv', key);
  return rec ? rec.value : fallback;
}
export async function setKv(key, value) {
  await idbPut('kv', { key, value });
  return value;
}
