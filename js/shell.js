// Desktop shell: wallpaper, desktop icons, taskbar, Start, Search, Quick Settings,
// Calendar/Notifications, Widgets, Task View, context menus and keyboard shortcuts.
import { APPS, appMeta, ALL_APPS, PINNED_START, PINNED_TASKBAR, START_CATEGORIES, WALLPAPERS, NEWS, G } from './data.js';
import { state, setSetting, setManySettings, getKv, setKv } from './state.js';
import * as VFS from './vfs.js';
import * as WM from './wm.js';
import * as Auth from './auth.js';
import {
  $, $$, esc, clamp, fmtTime, fmtLongDate, fmtLongDateYear, fmtShortDate, fmtDateTime, fmtDateTimeShort,
  formatBytes, isEditableTarget, sleep, debounce, extOf, stripExt,
} from './util.js';
import {
  glyph, openContextMenu, closeContextMenus, openContextMenuAt, showToast, pushNotification, getNotifications,
  clearNotifications, dismissNotification, showConfirm, showAlert, requestOpenNode, showProperties,
} from './ui.js';

const FAST = new URLSearchParams(location.search).get('fast') === '1';
const TASKBAR_H = 48;
const FLYOUT_PANELS = {
  start: 'start-menu', search: 'search-panel', widgets: 'widgets-panel',
  quick: 'quick-settings', calendar: 'calendar-panel', hidden: 'hidden-icons-panel',
};
const SETTINGS_PAGES = [
  { id: 'home', name: 'Settings', sub: 'Home', keywords: 'settings home' },
  { id: 'system', name: 'System', sub: 'Display, sound, notifications, power', keywords: 'system display brightness night light about device' },
  { id: 'bluetooth', name: 'Bluetooth & devices', sub: 'Mouse, keyboard, pen, audio', keywords: 'bluetooth devices mouse keyboard audio' },
  { id: 'network', name: 'Network & internet', sub: 'Wi-Fi, airplane mode, VPN', keywords: 'network internet wifi wi-fi ethernet airplane mode' },
  { id: 'personalization', name: 'Personalization', sub: 'Background, colors, themes, lock screen', keywords: 'personalization background wallpaper theme color accent dark light lock screen taskbar' },
  { id: 'apps', name: 'Apps', sub: 'Installed apps, default apps', keywords: 'apps installed default uninstall' },
  { id: 'accounts', name: 'Accounts', sub: 'Your info, sign-in options, other users', keywords: 'accounts password user sign in indexdb indexdb security' },
  { id: 'time', name: 'Time & language', sub: 'Date & time, language & region', keywords: 'time language date clock region' },
  { id: 'gaming', name: 'Gaming', sub: 'Game Bar, captures', keywords: 'gaming game bar captures xbox' },
  { id: 'accessibility', name: 'Accessibility', sub: 'Vision, hearing, interaction', keywords: 'accessibility narrator magnifier animations contrast' },
  { id: 'privacy', name: 'Privacy & security', sub: 'Location, diagnostics, Windows Security', keywords: 'privacy security location diagnostics' },
  { id: 'update', name: 'Windows Update', sub: 'Updates, update history', keywords: 'windows update patch security' },
];

let desktopEl, wallpaperEl, iconsEl, taskbarEl, weatherBtn, centerEl, rightEl, taskviewEl, nightOverlay, dimOverlay;
let openFlyout = null;
let flyoutOpts = {};
let taskviewOpen = false;
let desktopPeek = false;
let selectedDesktop = new Set();
let editingDesktopId = null;
let draggingDesktop = false;
let suppressClickUntil = 0;
let clockTimer = null;
let startState = { view: 'pinned', category: null, query: '' };
let searchState = { query: '' };
let calMonth = new Date();
let calSelected = new Date();
let widgetTodos = null;
let metaDown = false;
let metaCombo = false;
let initialized = false;

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------
function hexToRgb(hex) {
  let h = String(hex || '#0078d4').replace('#', '');
  if (h.length === 3) h = h.split('').map(c => c + c).join('');
  const n = parseInt(h, 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}
function rgbToHex(r, g, b) {
  const c = v => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}
function shade(hex, percent) {
  const { r, g, b } = hexToRgb(hex);
  const f = v => percent < 0 ? v * (1 + percent / 100) : v + (255 - v) * (percent / 100);
  return rgbToHex(f(r), f(g), f(b));
}
function luminance(hex) {
  const { r, g, b } = hexToRgb(hex);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}
function hexToRgba(hex, a) {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}
function isAuthActive() { return !!document.querySelector('.screen.active'); }
function isDesktopReady() { return desktopEl && desktopEl.classList.contains('active') && !isAuthActive(); }
function isSameDay(a, b) { return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate(); }
function relTime(ts) {
  const s = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (s < 45) return 'Just now';
  if (s < 3600) return `${Math.max(1, Math.floor(s / 60))}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return fmtShortDate(new Date(ts));
}
function batterySvg(level = 86, charging = true, cls = '') {
  const w = Math.max(2, Math.round(18 * clamp(level, 0, 100) / 100));
  return `<svg class="battery-svg ${cls}" viewBox="0 0 28 16" width="26" height="15" aria-hidden="true">
    <rect x="1" y="2" width="23" height="12" rx="2.6" fill="none" stroke="currentColor" stroke-width="1.3" opacity=".8"/>
    <rect x="25.2" y="5.2" width="2.2" height="5.6" rx="1" fill="currentColor" opacity=".75"/>
    <rect class="batt-fill" x="3" y="4" width="${w}" height="8" rx="1.2" fill="#3fbf4a"/>
    ${charging ? `<path class="batt-bolt" d="M14.4 3.2 10.6 8.6h2.8l-.9 4.2 4-5.6h-2.9z" fill="#fff" stroke="rgba(0,0,0,.25)" stroke-width=".4"/>` : ''}
  </svg>`;
}
function tempText(c) {
  const unit = state.settings.weatherUnit === 'celsius' ? 'celsius' : 'fahrenheit';
  return unit === 'celsius' ? `${Math.round(c)}°C` : `${Math.round(c * 9 / 5 + 32)}°F`;
}
function openSettingsPage(page) {
  closeAllFlyouts();
  closeTaskView(true);
  WM.openApp('settings', { page });
}
function openMenuAbove(items, anchor, minWidth = 200) {
  const r = anchor.getBoundingClientRect();
  const h = 8 + items.reduce((acc, it) => acc + (it && (it.sep || it.type === 'separator') ? 9 : 32), 0);
  const x = clamp(r.right - minWidth, 8, innerWidth - minWidth - 8);
  const y = Math.max(8, r.top - h - 6);
  return openContextMenu(items, x, y, { minWidth });
}

// ---------------------------------------------------------------------------
// Init
// ---------------------------------------------------------------------------
export function initShell() {
  if (initialized) return;
  initialized = true;
  desktopEl = $('#desktop');
  wallpaperEl = $('#wallpaper');
  iconsEl = $('#desktop-icons');
  taskbarEl = $('#taskbar');
  weatherBtn = $('#weather-btn');
  centerEl = $('#taskbar-center');
  rightEl = $('#taskbar-right');
  taskviewEl = $('#taskview-layer');

  // Display overlays (night light + brightness) sit above windows and taskbar.
  nightOverlay = document.createElement('div');
  nightOverlay.id = 'night-light-overlay';
  nightOverlay.className = 'display-overlay';
  desktopEl.appendChild(nightOverlay);
  dimOverlay = document.createElement('div');
  dimOverlay.id = 'brightness-overlay';
  dimOverlay.className = 'display-overlay';
  desktopEl.appendChild(dimOverlay);

  bindDesktopEvents();
  bindTaskbarEvents();
  bindFlyoutEvents();
  bindTaskViewEvents();
  bindGlobalKeys();

  window.addEventListener('wm-change', onWmChange);
  window.addEventListener('settings-change', onSettingsChange);
  window.addEventListener('vfs-change', onVfsChange);
  window.addEventListener('notifications-change', onNotificationsChange);
  window.addEventListener('resize', debounce(() => { if (state.user) renderDesktopIcons(); }, 120));

  applyVisualSettings();
  renderTaskbar();
  startTaskbarClock();
}

// ---------------------------------------------------------------------------
// Visual settings
// ---------------------------------------------------------------------------
export function applyVisualSettings() {
  const s = state.settings;
  const dark = s.theme === 'dark';
  document.body.classList.toggle('dark', dark);
  document.body.classList.toggle('light', !dark);
  document.body.classList.toggle('reduce-motion', !s.animations);
  document.body.classList.toggle('no-transparency', !s.transparency);
  const root = document.documentElement.style;
  root.setProperty('--accent', s.accent);
  root.setProperty('--accent-hover', shade(s.accent, -14));
  root.setProperty('--accent-pressed', shade(s.accent, -26));
  root.setProperty('--accent-soft', hexToRgba(s.accent, dark ? 0.24 : 0.12));
  const lum = luminance(s.accent);
  root.setProperty('--accent-text', dark ? (lum < 0.42 ? shade(s.accent, 48) : shade(s.accent, 22)) : (lum > 0.56 ? shade(s.accent, -28) : s.accent));
  const wp = WALLPAPERS.find(w => w.id === s.wallpaper) || WALLPAPERS[0];
  if (wallpaperEl) {
    wallpaperEl.style.backgroundImage = `url('${wp.file}')`;
    wallpaperEl.style.backgroundColor = dark ? '#0a1322' : '#a9c8ea';
  }
  if (taskbarEl) taskbarEl.dataset.align = s.taskbarAlign || 'center';
  if (nightOverlay) nightOverlay.style.display = s.nightLight ? 'block' : 'none';
  if (dimOverlay) dimOverlay.style.opacity = String(clamp((100 - (s.brightness ?? 85)) * 0.0068, 0, 0.62));
}

function onSettingsChange(e) {
  const key = e.detail?.key || '*';
  applyVisualSettings();
  if (key === '*' || key === 'pinnedTaskbar' || key === 'weatherUnit' || key === 'wifi' || key === 'airplane' || key === 'muted' || key === 'volume' || key === 'copilotEnabled') {
    if (key !== '*' || state.user) renderTaskbar();
  }
  if (key === 'pinnedStart' || key === 'pinnedTaskbar') {
    if (openFlyout === 'start') updateStartBody();
  }
  if (['wifi', 'bluetooth', 'airplane', 'batterySaver', 'nightLight', 'volume', 'muted', 'brightness'].includes(key)) {
    updateQuickSettingsLive();
  }
  if (key === 'weatherUnit' && openFlyout === 'widgets') renderWidgetsPanel();
  if (key === 'focusAssist' && openFlyout === 'calendar') renderCalendarPanel();
  if (key === 'iconSize' || key === 'desktopSort') { if (state.user) renderDesktopIcons(); }
  if (key === 'theme' || key === 'accent' || key === 'wallpaper') {
    // Keep the open Start menu footer / widgets in sync with theme changes.
    if (openFlyout === 'widgets') renderWidgetsPanel();
  }
}

function onWmChange(e) {
  if (!state.user) return;
  if (e.detail?.action === 'open') desktopPeek = false;
  renderTaskbar();
  if (taskviewOpen) renderTaskView();
}

function onVfsChange(e) {
  if (!state.user) return;
  if (draggingDesktop) return;
  renderDesktopIcons();
  if (openFlyout === 'start') updateStartBody();
  if (openFlyout === 'search') { const body = $('#search-body'); if (body) body.innerHTML = searchBodyHtml(); }
}

function onNotificationsChange() {
  if (!state.user) return;
  renderTaskbar();
  if (openFlyout === 'calendar') renderCalendarPanel();
}

// ---------------------------------------------------------------------------
// Desktop icons
// ---------------------------------------------------------------------------
function deskMetrics() {
  const size = state.settings.iconSize || 'medium';
  if (size === 'small') return { img: 32, cellW: 72, cellH: 86, pad: 8 };
  if (size === 'large') return { img: 64, cellW: 102, cellH: 116, pad: 8 };
  return { img: 48, cellW: 84, cellH: 98, pad: 8 };
}
function deskRows(m) { return Math.max(1, Math.floor((innerHeight - TASKBAR_H - 12) / m.cellH)); }
function deskCols(m) { return Math.max(1, Math.floor((innerWidth - 8) / m.cellW)); }

function desktopItems() {
  const recycle = {
    id: 'recycle', virtual: true, name: 'Recycle Bin',
    icon: VFS.recycleCount() > 0 ? 'assets/icons/objects-recyclebinfull.png' : 'assets/icons/objects-recyclebinempty.png',
  };
  const folder = VFS.getSpecial('Desktop');
  let items = folder ? VFS.children(folder.id) : [];
  const sortBy = state.settings.desktopSort || 'name';
  const map = { name: 'name', size: 'size', type: 'type', date: 'modified' };
  items = VFS.sortNodes(items, map[sortBy] || 'name');
  return [recycle, ...items.map(n => ({ id: n.id, node: n, name: n.name, icon: VFS.iconFor(n) }))];
}

function findFreeCell(col, row, occupied, m) {
  const cols = deskCols(m), rows = deskRows(m);
  col = clamp(col, 0, cols - 1); row = clamp(row, 0, rows - 1);
  for (let radius = 0; radius < Math.max(cols, rows) + 2; radius++) {
    let best = null, bestDist = Infinity;
    for (let dc = -radius; dc <= radius; dc++) {
      for (let dr = -radius; dr <= radius; dr++) {
        if (Math.max(Math.abs(dc), Math.abs(dr)) !== radius) continue;
        const c = col + dc, r = row + dr;
        if (c < 0 || r < 0 || c >= cols || r >= rows) continue;
        if (occupied.has(`${c},${r}`)) continue;
        const dist = dc * dc + dr * dr;
        if (dist < bestDist) { bestDist = dist; best = { col: c, row: r }; }
      }
    }
    if (best) return best;
  }
  return { col, row };
}

function renderDesktopIcons() {
  if (!iconsEl || !state.user) return;
  const m = deskMetrics();
  const items = desktopItems();
  const stored = state.settings.desktopPositions || {};
  const occupied = new Set();
  const positions = new Array(items.length).fill(null);
  // First pass: stored positions.
  items.forEach((it, i) => {
    const p = stored[it.id];
    if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) {
      const x = clamp(p.x, 0, Math.max(0, innerWidth - m.cellW));
      const y = clamp(p.y, 0, Math.max(0, innerHeight - TASKBAR_H - m.cellH));
      positions[i] = { x, y };
      occupied.add(`${Math.round((x - m.pad) / m.cellW)},${Math.round((y - m.pad) / m.cellH)}`);
    }
  });
  // Second pass: auto grid (column-major, like Windows).
  const rows = deskRows(m);
  items.forEach((it, i) => {
    if (positions[i]) return;
    let idx = i;
    let guard = 0;
    while (guard++ < 400) {
      const col = Math.floor(idx / rows), row = idx % rows;
      if (!occupied.has(`${col},${row}`)) { occupied.add(`${col},${row}`); positions[i] = { x: m.pad + col * m.cellW, y: m.pad + row * m.cellH }; break; }
      idx++;
    }
    if (!positions[i]) positions[i] = { x: m.pad, y: m.pad };
  });

  iconsEl.className = 'desktop-icons size-' + (state.settings.iconSize || 'medium');
  iconsEl.innerHTML = items.map((it, i) => {
    const pos = positions[i];
    const selected = selectedDesktop.has(it.id);
    const isEditing = editingDesktopId === it.id;
    let iconHtml;
    if (it.virtual) iconHtml = `<img src="${esc(it.icon)}" width="${m.img}" height="${m.img}" alt="" draggable="false">`;
    else if (it.node.kind === 'image' && VFS.getImageSrc(it.node)) iconHtml = `<img class="desk-thumb" src="${esc(VFS.getImageSrc(it.node))}" width="${m.img}" height="${m.img}" alt="" draggable="false">`;
    else iconHtml = `<img src="${esc(it.icon)}" width="${m.img}" height="${m.img}" alt="" draggable="false">`;
    const labelHtml = isEditing
      ? `<input class="desk-rename-input" type="text" value="${esc(it.name)}" spellcheck="false" autocomplete="off" aria-label="Rename item">`
      : `<span class="desk-icon-label">${esc(it.name)}</span>`;
    return `<button type="button" class="desk-icon ${selected ? 'selected' : ''} ${it.virtual ? 'virtual' : ''}" role="listitem" data-id="${esc(it.id)}" style="left:${pos.x}px;top:${pos.y}px;width:${m.cellW}px;height:${m.cellH}px" title="${esc(it.name)}">
      <span class="desk-icon-img">${iconHtml}</span>${labelHtml}</button>`;
  }).join('');

  if (editingDesktopId) {
    const inp = iconsEl.querySelector('.desk-rename-input');
    if (inp) {
      const id = editingDesktopId;
      const node = VFS.getNode(id);
      const dot = inp.value.lastIndexOf('.');
      try { inp.focus({ preventScroll: true }); inp.setSelectionRange(0, dot > 0 ? dot : inp.value.length); } catch (_) {}
      const finish = async commit => {
        if (editingDesktopId !== id) return;
        editingDesktopId = null;
        const val = inp.value.trim();
        if (commit && node && val && val !== node.name) {
          const res = await VFS.renameNode(id, val);
          if (!res.ok) { await showAlert({ title: 'Rename', message: 'The item could not be renamed.', detail: res.error }); }
        }
        renderDesktopIcons();
      };
      inp.addEventListener('keydown', ev => {
        ev.stopPropagation();
        if (ev.key === 'Enter') { ev.preventDefault(); finish(true); }
        else if (ev.key === 'Escape') { ev.preventDefault(); finish(false); }
      });
      inp.addEventListener('blur', () => finish(true));
      inp.addEventListener('pointerdown', ev => ev.stopPropagation());
      inp.addEventListener('dblclick', ev => ev.stopPropagation());
    }
  }
}

function syncDesktopSelection() {
  if (!iconsEl) return;
  iconsEl.querySelectorAll('.desk-icon').forEach(el => el.classList.toggle('selected', selectedDesktop.has(el.dataset.id)));
}

function startDesktopRename(id) {
  const node = VFS.getNode(id);
  if (!node || node.system) return;
  editingDesktopId = id;
  renderDesktopIcons();
}

async function createDesktopItem(kind) {
  const desktop = VFS.getSpecial('Desktop');
  if (!desktop) return;
  closeAllFlyouts();
  let node;
  if (kind === 'folder') node = await VFS.createFolder(desktop.id, 'New folder');
  else node = await VFS.createTextFile(desktop.id, 'New Text Document.txt', '');
  selectedDesktop = new Set([node.id]);
  startDesktopRename(node.id);
}

async function deleteDesktopSelection() {
  const ids = [...selectedDesktop].filter(id => id !== 'recycle');
  if (!ids.length) return;
  await VFS.deleteNodes(ids);
  selectedDesktop.clear();
  renderDesktopIcons();
}

function copyDesktopSelection(cut = false) {
  const ids = [...selectedDesktop].filter(id => id !== 'recycle');
  if (!ids.length) return;
  VFS.setClipboard(cut ? 'cut' : 'copy', ids);
}

async function pasteOnDesktop() {
  const desktop = VFS.getSpecial('Desktop');
  if (!desktop) return;
  const clip = VFS.getClipboard();
  if (!clip.mode || !clip.ids.length) return;
  const res = await VFS.pasteInto(desktop.id);
  if (res.error) showAlert({ title: 'Paste', message: res.error });
}

function openDesktopItem(id) {
  if (id === 'recycle') { closeAllFlyouts(); WM.openApp('explorer', { view: 'recycle' }); return; }
  const node = VFS.getNode(id);
  if (!node) return;
  closeAllFlyouts();
  if (node.type === 'folder') WM.openApp('explorer', { folderId: node.id });
  else requestOpenNode(node.id);
}

function openWithItems(node) {
  const items = [];
  if (node.kind === 'text') items.push({ label: 'Notepad', icon: appMeta('notepad').icon, action: () => WM.openApp('notepad', { fileId: node.id }) });
  if (node.kind === 'image') {
    items.push({ label: 'Photos', icon: appMeta('photos').icon, action: () => WM.openApp('photos', { fileId: node.id }) });
    items.push({ label: 'Paint', icon: appMeta('paint').icon, action: () => WM.openApp('paint', { fileId: node.id }) });
  }
  if (node.kind === 'word') items.push({ label: 'Word', icon: appMeta('word').icon, action: () => WM.openApp('word', { fileId: node.id }) });
  if (node.kind === 'excel') items.push({ label: 'Excel', icon: appMeta('excel').icon, action: () => WM.openApp('excel', { fileId: node.id }) });
  if (node.kind === 'powerpoint') items.push({ label: 'PowerPoint', icon: appMeta('powerpoint').icon, action: () => WM.openApp('powerpoint', { fileId: node.id }) });
  if (node.kind === 'onenote') items.push({ label: 'OneNote', icon: appMeta('onenote').icon, action: () => WM.openApp('onenote', { fileId: node.id }) });
  if (node.kind !== 'image' && node.kind !== 'text') items.push({ label: 'Notepad', icon: appMeta('notepad').icon, action: () => WM.openApp('notepad', { fileId: node.id }) });
  items.push({ sep: true }, { label: 'Choose another app', glyph: G.link, action: () => showToast({ title: 'Open with', body: 'This file type is not associated with another app in this demo.' }) });
  return items;
}

function openDesktopIconMenu(id, x, y) {
  if (id === 'recycle') {
    const count = VFS.recycleCount();
    openContextMenu([
      { label: 'Open', glyph: G.folder, action: () => openDesktopItem('recycle') },
      { label: 'Empty Recycle Bin', glyph: G.delete, disabled: count === 0, action: async () => {
        const ok = await showConfirm({ title: 'Delete Multiple Items', message: `Are you sure you want to permanently delete these ${count} items?`, confirmText: 'Yes', cancelText: 'No', danger: true });
        if (ok) { await VFS.emptyRecycleBin(); }
      } },
      { sep: true },
      { label: 'Properties', glyph: G.info, action: () => showAlert({ title: 'Recycle Bin Properties', message: `Items: ${count}`, detail: 'Deleted files are kept in IndexedDB until you empty the Recycle Bin.' }) },
    ], x, y, { minWidth: 230 });
    return;
  }
  const node = VFS.getNode(id);
  if (!node) return;
  const sys = !!node.system;
  const iconBar = [
    { glyph: G.cut, label: 'Cut', disabled: sys, action: () => { VFS.setClipboard('cut', [id]); } },
    { glyph: G.copy, label: 'Copy', disabled: sys, action: () => { VFS.setClipboard('copy', [id]); } },
    { glyph: G.rename, label: 'Rename', disabled: sys, action: () => startDesktopRename(id) },
    { glyph: G.share, label: 'Share', action: () => showToast({ title: 'Share', body: 'Sharing is not available for local files in this demo.' }) },
    { glyph: G.delete, label: 'Delete', disabled: sys, action: () => { VFS.deleteNodes([id]); selectedDesktop.delete(id); } },
  ];
  const items = [
    { label: 'Open', glyph: node.type === 'folder' ? G.folder : G.file, action: () => openDesktopItem(id) },
    ...(node.type === 'file' ? [{ label: 'Open with', glyph: G.openExternal, submenu: openWithItems(node) }] : []),
    { sep: true },
    { label: 'Cut', glyph: G.cut, shortcut: 'Ctrl+X', disabled: sys, action: () => VFS.setClipboard('cut', [id]) },
    { label: 'Copy', glyph: G.copy, shortcut: 'Ctrl+C', disabled: sys, action: () => VFS.setClipboard('copy', [id]) },
    { sep: true },
    { label: 'Rename', glyph: G.rename, shortcut: 'F2', disabled: sys, action: () => startDesktopRename(id) },
    { label: 'Delete', glyph: G.delete, shortcut: 'Del', disabled: sys, action: () => { VFS.deleteNodes([id]); selectedDesktop.delete(id); } },
    { sep: true },
    { label: 'Properties', glyph: G.info, shortcut: 'Alt+Enter', action: () => showProperties(node) },
  ];
  openContextMenu(items, x, y, { iconBar, minWidth: 250 });
}

function openDesktopBackgroundMenu(x, y) {
  const s = state.settings;
  const sortBy = s.desktopSort || 'name';
  const size = s.iconSize || 'medium';
  const items = [
    { label: 'View', glyph: G.views, submenu: [
      { label: 'Large icons', checked: size === 'large', action: () => changeIconSize('large') },
      { label: 'Medium icons', checked: size === 'medium', action: () => changeIconSize('medium') },
      { label: 'Small icons', checked: size === 'small', action: () => changeIconSize('small') },
    ] },
    { label: 'Sort by', glyph: G.sort, submenu: [
      { label: 'Name', checked: sortBy === 'name', action: () => setSetting('desktopSort', 'name') },
      { label: 'Size', checked: sortBy === 'size', action: () => setSetting('desktopSort', 'size') },
      { label: 'Item type', checked: sortBy === 'type', action: () => setSetting('desktopSort', 'type') },
      { label: 'Date modified', checked: sortBy === 'date', action: () => setSetting('desktopSort', 'date') },
    ] },
    { label: 'Refresh', glyph: G.refresh, action: () => refreshDesktop() },
    { sep: true },
    { label: 'New', glyph: G.add, submenu: [
      { label: 'Folder', glyph: G.folder, action: () => createDesktopItem('folder') },
      { label: 'Text Document', glyph: G.file, action: () => createDesktopItem('text') },
      { sep: true },
      { label: 'Shortcut', glyph: G.link, disabled: true },
    ] },
    ...(s.copilotEnabled !== false ? [
      { sep: true },
      { label: 'Ask Copilot', icon: 'assets/icons/app-copilot.svg', action: () => { closeAllFlyouts(); WM.openApp('copilot'); } },
    ] : []),
    { sep: true },
    { label: 'Display settings', glyph: G.display, action: () => openSettingsPage('system') },
    { label: 'Personalize', glyph: G.brush, action: () => openSettingsPage('personalization') },
    { sep: true },
    { label: 'Open in Terminal', glyph: G.list, action: () => { const d = VFS.getSpecial('Desktop'); if (d) { closeAllFlyouts(); WM.openApp('terminal', { cwd: d.id }); } } },
  ];
  openContextMenu(items, x, y, { minWidth: 240 });
}

async function changeIconSize(size) {
  await setManySettings({ iconSize: size, desktopPositions: {} });
  renderDesktopIcons();
}
function refreshDesktop() {
  if (!iconsEl) return;
  iconsEl.classList.add('refreshing');
  setTimeout(() => { iconsEl.classList.remove('refreshing'); renderDesktopIcons(); }, 180);
}

function bindDesktopEvents() {
  const surface = $('#desktop-surface');
  surface.addEventListener('pointerdown', e => {
    if (e.target.closest('.desk-icon')) return;
    if (e.button === 0) {
      selectedDesktop.clear(); syncDesktopSelection();
      WM.clearActiveWindow();
      closeAllFlyouts();
      if (taskviewOpen) closeTaskView();
    }
  });
  surface.addEventListener('contextmenu', e => {
    if (e.target.closest('.desk-icon')) return;
    e.preventDefault();
    closeAllFlyouts();
    WM.clearActiveWindow();
    selectedDesktop.clear(); syncDesktopSelection();
    openDesktopBackgroundMenu(e.clientX, e.clientY);
  });

  iconsEl.addEventListener('pointerdown', e => {
    const iconEl = e.target.closest('.desk-icon');
    if (!iconEl || e.button !== 0) return;
    if (e.target.closest('.desk-rename-input')) return;
    e.preventDefault();
    const id = iconEl.dataset.id;
    WM.clearActiveWindow();
    closeAllFlyouts();
    if (taskviewOpen) closeTaskView();
    if (e.ctrlKey || e.metaKey) {
      if (selectedDesktop.has(id)) selectedDesktop.delete(id); else selectedDesktop.add(id);
    } else if (!selectedDesktop.has(id)) {
      selectedDesktop = new Set([id]);
    }
    syncDesktopSelection();

    const startX = e.clientX, startY = e.clientY;
    const startLeft = parseFloat(iconEl.style.left) || 0, startTop = parseFloat(iconEl.style.top) || 0;
    let dragging = false;
    const onMove = ev => {
      const dx = ev.clientX - startX, dy = ev.clientY - startY;
      if (!dragging && Math.hypot(dx, dy) > 5) {
        dragging = true; draggingDesktop = true; iconEl.classList.add('dragging');
      }
      if (dragging) {
        iconEl.style.left = clamp(startLeft + dx, 0, innerWidth - 72) + 'px';
        iconEl.style.top = clamp(startTop + dy, 0, innerHeight - TASKBAR_H - 76) + 'px';
      }
    };
    const onUp = async () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      if (!dragging) return;
      draggingDesktop = false;
      iconEl.classList.remove('dragging');
      suppressClickUntil = Date.now() + 380;
      const m = deskMetrics();
      const col = clamp(Math.round((parseFloat(iconEl.style.left) - m.pad) / m.cellW), 0, deskCols(m) - 1);
      const row = clamp(Math.round((parseFloat(iconEl.style.top) - m.pad) / m.cellH), 0, deskRows(m) - 1);
      const occupied = new Set();
      iconsEl.querySelectorAll('.desk-icon').forEach(other => {
        if (other === iconEl) return;
        const c = Math.round((parseFloat(other.style.left) - m.pad) / m.cellW);
        const r = Math.round((parseFloat(other.style.top) - m.pad) / m.cellH);
        occupied.add(`${c},${r}`);
      });
      const cell = findFreeCell(col, row, occupied, m);
      const pos = { x: m.pad + cell.col * m.cellW, y: m.pad + cell.row * m.cellH };
      const positions = { ...(state.settings.desktopPositions || {}), [id]: pos };
      await setSetting('desktopPositions', positions);
      renderDesktopIcons();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  });

  iconsEl.addEventListener('dblclick', e => {
    const iconEl = e.target.closest('.desk-icon');
    if (!iconEl) return;
    if (Date.now() < suppressClickUntil) return;
    if (e.target.closest('.desk-rename-input')) return;
    openDesktopItem(iconEl.dataset.id);
  });

  iconsEl.addEventListener('contextmenu', e => {
    const iconEl = e.target.closest('.desk-icon');
    if (!iconEl) return;
    e.preventDefault(); e.stopPropagation();
    const id = iconEl.dataset.id;
    if (!selectedDesktop.has(id)) { selectedDesktop = new Set([id]); syncDesktopSelection(); }
    openDesktopIconMenu(id, e.clientX, e.clientY);
  });
}

// ---------------------------------------------------------------------------
// Taskbar
// ---------------------------------------------------------------------------
function renderTaskbar() {
  if (!centerEl || !rightEl) return;
  const s = state.settings;
  const wins = WM.getWindows();
  const runningApps = wins.map(w => w.appId);
  const activeApp = WM.activeAppId();
  const pinned = (s.pinnedTaskbar || []).filter(id => APPS[id]);
  const extra = [...new Set(runningApps)].filter(id => !pinned.includes(id) && APPS[id]);
  const notifCount = getNotifications().length;

  weatherBtn.innerHTML = `<img src="assets/icons/weather-sun.svg" width="30" height="30" alt="" draggable="false"><div class="tb-weather-text"><span class="tb-weather-temp">${tempText(14)}</span><span class="tb-weather-cond">Sunny</span></div>`;
  weatherBtn.classList.toggle('active', openFlyout === 'widgets');

  const appBtn = id => {
    const meta = appMeta(id);
    const appWins = wins.filter(w => w.appId === id);
    const active = activeApp === id && appWins.some(w => w.active);
    return `<button type="button" class="tb-app ${active ? 'active' : ''} ${appWins.length ? 'running' : ''}" data-tb="app:${id}" data-app="${id}" title="${esc(meta.name)}" aria-label="${esc(meta.name)}">
      <img src="${esc(meta.icon)}" width="24" height="24" alt="" draggable="false"><span class="tb-ind"></span></button>`;
  };

  centerEl.innerHTML = `
    <button type="button" class="tb-start ${openFlyout === 'start' ? 'active' : ''}" data-tb="start" title="Start" aria-label="Start"><img src="assets/icons/start-logo.svg" width="24" height="24" alt="" draggable="false"></button>
    <button type="button" class="tb-search ${openFlyout === 'search' ? 'active' : ''}" data-tb="search" title="Search" aria-label="Search"><span class="glyph">${G.search}</span><span class="tb-search-label">Search</span></button>
    <button type="button" class="tb-icon-btn ${taskviewOpen ? 'active' : ''}" data-tb="taskview" title="Task view" aria-label="Task view"><img src="assets/icons/applications-taskview2.png" width="24" height="24" alt="" draggable="false"></button>
    ${s.copilotEnabled !== false ? `<button type="button" class="tb-app tb-copilot ${activeApp === 'copilot' ? 'active' : ''} ${runningApps.includes('copilot') ? 'running' : ''}" data-tb="app:copilot" data-app="copilot" title="Copilot" aria-label="Copilot"><img src="assets/icons/app-copilot.svg" width="24" height="24" alt="" draggable="false"><span class="tb-ind"></span></button>` : ''}
    <div class="tb-divider" aria-hidden="true"></div>
    ${pinned.map(appBtn).join('')}
    ${extra.map(appBtn).join('')}`;

  rightEl.innerHTML = `
    <button type="button" class="tb-tray-btn tb-chevron" data-tray="hidden" title="Show hidden icons" aria-label="Show hidden icons"><span class="glyph">${G.chevronUp}</span></button>
    <button type="button" class="tb-lang" data-tray="quick" title="ENG (United States)"><span>ENG</span><span>US</span></button>
    <button type="button" class="tb-tray-btn tb-net" data-tray="quick" title="Ethernet — Connected" aria-label="Network"><span class="glyph">${s.airplane ? G.airplane : G.ethernet}</span></button>
    <button type="button" class="tb-tray-btn tb-vol" data-tray="quick" title="Volume" aria-label="Volume"><span class="glyph">${s.muted || s.volume === 0 ? G.mute : G.volume}</span></button>
    <button type="button" class="tb-tray-btn tb-battery" data-tray="quick" title="Battery 86% — Charging" aria-label="Battery"><span class="tb-battery-wrap">${batterySvg(86, true)}</span></button>
    <button type="button" class="tb-clock" data-tray="calendar" title="Notifications"><span class="tb-time" id="tb-time">${fmtTime()}</span><span class="tb-date" id="tb-date">${new Date().toLocaleDateString('en-US')}</span></button>
    <button type="button" class="tb-tray-btn tb-bell" data-tray="calendar" title="Notifications" aria-label="Notifications"><span class="glyph">${G.bell}</span>${notifCount ? '<span class="tb-bell-dot"></span>' : ''}</button>`;
  updateTaskbarActive();
}

function updateTaskbarActive() {
  if (!centerEl) return;
  centerEl.querySelector('[data-tb="start"]')?.classList.toggle('active', openFlyout === 'start');
  centerEl.querySelector('[data-tb="search"]')?.classList.toggle('active', openFlyout === 'search');
  centerEl.querySelector('[data-tb="taskview"]')?.classList.toggle('active', taskviewOpen);
  weatherBtn?.classList.toggle('active', openFlyout === 'widgets');
  rightEl?.querySelectorAll('[data-tray]').forEach(b => {
    const t = b.dataset.tray;
    b.classList.toggle('active', (t === 'quick' && openFlyout === 'quick') || (t === 'calendar' && openFlyout === 'calendar') || (t === 'hidden' && openFlyout === 'hidden'));
  });
}

function updateTaskbarClock() {
  const t = $('#tb-time'), d = $('#tb-date');
  if (t) t.textContent = fmtTime();
  if (d) d.textContent = new Date().toLocaleDateString('en-US');
}
function startTaskbarClock() {
  stopTaskbarClock();
  updateTaskbarClock();
  clockTimer = setInterval(updateTaskbarClock, 1000);
}
function stopTaskbarClock() { if (clockTimer) { clearInterval(clockTimer); clockTimer = null; } }

function bindTaskbarEvents() {
  weatherBtn.addEventListener('click', () => toggleFlyout('widgets'));
  weatherBtn.addEventListener('contextmenu', e => e.preventDefault());

  centerEl.addEventListener('click', e => {
    const btn = e.target.closest('[data-tb]');
    if (!btn) return;
    const tb = btn.dataset.tb;
    if (tb === 'start') { toggleFlyout('start'); return; }
    if (tb === 'search') { toggleFlyout('search'); return; }
    if (tb === 'taskview') { toggleTaskView(); return; }
    if (tb.startsWith('app:')) {
      const appId = tb.slice(4);
      closeAllFlyouts();
      if (taskviewOpen) closeTaskView(true);
      if (!WM.focusOrMinimizeApp(appId)) WM.openApp(appId);
    }
  });

  centerEl.addEventListener('contextmenu', e => {
    const btn = e.target.closest('[data-tb]');
    if (!btn) return;
    e.preventDefault();
    const tb = btn.dataset.tb;
    if (tb === 'start') {
      openContextMenu([
        { label: 'Start settings', glyph: G.settings, action: () => openSettingsPage('personalization') },
        { label: 'Terminal', icon: appMeta('terminal').icon, action: () => { closeAllFlyouts(); WM.openApp('terminal'); } },
        { sep: true },
        { label: 'Shut down or sign out', glyph: G.power, submenu: [
          { label: 'Sign out', glyph: G.back, action: () => { closeAllFlyouts(); window.dispatchEvent(new CustomEvent('win11:signout')); } },
          { label: 'Sleep', glyph: G.moon, action: () => { closeAllFlyouts(); Auth.sleepSystem(); } },
          { label: 'Shut down', glyph: G.power, action: () => { closeAllFlyouts(); Auth.shutdownSystem(); } },
          { label: 'Restart', glyph: G.refresh, action: () => { closeAllFlyouts(); Auth.restartSystem(); } },
        ] },
      ], e.clientX, e.clientY, { minWidth: 220 });
      return;
    }
    if (tb.startsWith('app:')) {
      const appId = tb.slice(4);
      const meta = appMeta(appId);
      const pinned = (state.settings.pinnedTaskbar || []).includes(appId);
      const wins = WM.getWindows().filter(w => w.appId === appId);
      const items = [
        { label: meta.name, icon: meta.icon, disabled: true },
        { sep: true },
        ...(meta.multi ? [{ label: 'Open new window', glyph: G.add, action: () => { closeAllFlyouts(); WM.openApp(appId, {}, { forceNew: true }); } }] : []),
        { label: pinned ? 'Unpin from taskbar' : 'Pin to taskbar', glyph: pinned ? G.pin : G.pin2, action: async () => {
          const cur = state.settings.pinnedTaskbar || [];
          await setSetting('pinnedTaskbar', pinned ? cur.filter(x => x !== appId) : [...cur, appId]);
        } },
        ...(wins.length ? [{ sep: true }, { label: wins.length > 1 ? 'Close all windows' : 'Close window', glyph: G.closeSmall, action: async () => { for (const w of wins) await WM.closeWindow(w.id); } }] : []),
      ];
      openContextMenu(items, e.clientX, e.clientY, { minWidth: 220 });
    }
  });

  rightEl.addEventListener('click', e => {
    const b = e.target.closest('[data-tray]');
    if (!b) return;
    const t = b.dataset.tray;
    if (t === 'quick') toggleFlyout('quick');
    else if (t === 'calendar') toggleFlyout('calendar');
    else if (t === 'hidden') toggleFlyout('hidden');
  });

  taskbarEl.addEventListener('contextmenu', e => {
    if (e.target.closest('[data-tb], [data-tray], #weather-btn')) return;
    e.preventDefault();
    openContextMenu([
      { label: 'Taskbar settings', glyph: G.settings, action: () => openSettingsPage('personalization') },
      { label: 'Task Manager', icon: appMeta('terminal').icon, action: () => { closeAllFlyouts(); WM.openApp('terminal'); } },
    ], e.clientX, e.clientY, { minWidth: 200 });
  });
}

// ---------------------------------------------------------------------------
// Flyouts: open / close
// ---------------------------------------------------------------------------
function toggleFlyout(name, opts = {}) {
  if (openFlyout === name && !opts.force) { closeAllFlyouts(); return; }
  closeAllFlyouts();
  if (taskviewOpen) closeTaskView(true);
  openFlyout = name;
  flyoutOpts = opts;
  const panel = document.getElementById(FLYOUT_PANELS[name]);
  if (!panel) return;
  if (name === 'start') { startState = { view: 'pinned', category: null, query: '' }; renderStartMenu(); }
  else if (name === 'search') { searchState = { query: '' }; renderSearchPanel(); }
  else if (name === 'quick') renderQuickSettings();
  else if (name === 'calendar') {
    if (opts.resetCalendar !== false) { calMonth = new Date(); calMonth.setDate(1); calSelected = new Date(); }
    renderCalendarPanel();
  }
  else if (name === 'hidden') renderHiddenIcons();
  else if (name === 'widgets') renderWidgetsPanel();
  panel.classList.add('open');
  panel.setAttribute('aria-hidden', 'false');
  updateTaskbarActive();
  const focusAfterOpen = selector => {
    if (openFlyout !== name) return;
    const inp = $(selector);
    if (!inp) return;
    try { inp.focus({ preventScroll: true }); } catch (_) { try { inp.focus(); } catch (_) {} }
  };
  if (name === 'start' || name === 'search') {
    const sel = name === 'start' ? '#start-search-input' : '#search-input';
    panel.getBoundingClientRect();
    focusAfterOpen(sel);
    requestAnimationFrame(() => focusAfterOpen(sel));
    setTimeout(() => focusAfterOpen(sel), 60);
    setTimeout(() => focusAfterOpen(sel), 300);
  }
}

function closeAllFlyouts() {
  if (!openFlyout) {
    for (const id of Object.values(FLYOUT_PANELS)) document.getElementById(id)?.classList.remove('open');
    return;
  }
  openFlyout = null;
  flyoutOpts = {};
  for (const id of Object.values(FLYOUT_PANELS)) {
    const node = document.getElementById(id);
    if (node) { node.classList.remove('open'); node.setAttribute('aria-hidden', 'true'); }
  }
  updateTaskbarActive();
}

// ---------------------------------------------------------------------------
// Search helpers
// ---------------------------------------------------------------------------
function searchAll(query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return { apps: [], files: [], settings: [] };
  const apps = ALL_APPS.filter(a => a.name.toLowerCase().includes(q) || (a.keywords || '').toLowerCase().includes(q) || (a.desc || '').toLowerCase().includes(q));
  const owner = VFS.currentOwner();
  const files = VFS.searchNodes(q, VFS.getDriveId(), { filesOnly: false, limit: 24 })
    .filter(n => (n.owner === owner || n.owner === '*') && !(n.type === 'folder' && n.system))
    .slice(0, 10);
  const settings = SETTINGS_PAGES.filter(p => `${p.name} ${p.sub} ${p.keywords}`.toLowerCase().includes(q));
  return { apps, files, settings };
}

function searchResultsHtml(query, attrsPrefix = 'search') {
  const q = query.trim();
  const { apps, files, settings } = searchAll(q);
  const any = apps.length || files.length || settings.length;
  let html = '';
  if (apps.length) {
    html += `<div class="sr-group"><div class="sr-title">Apps</div>${apps.slice(0, 6).map(a => `<button type="button" class="sr-item" data-${attrsPrefix}-app="${a.id}"><img src="${esc(a.icon)}" width="24" height="24" alt=""><span class="sr-name">${esc(a.name)}</span><span class="sr-sub">App</span></button>`).join('')}</div>`;
  }
  if (settings.length) {
    html += `<div class="sr-group"><div class="sr-title">Settings</div>${settings.slice(0, 4).map(p => `<button type="button" class="sr-item" data-${attrsPrefix}-settings="${p.id}"><span class="sr-glyph glyph">${G.settings}</span><span class="sr-name">${esc(p.name)}</span><span class="sr-sub">${esc(p.sub)}</span></button>`).join('')}</div>`;
  }
  if (files.length) {
    html += `<div class="sr-group"><div class="sr-title">Files and folders</div>${files.slice(0, 6).map(n => `<button type="button" class="sr-item" data-${attrsPrefix}-file="${esc(n.id)}"><img src="${esc(VFS.iconFor(n))}" width="24" height="24" alt=""><span class="sr-name">${esc(n.name)}</span><span class="sr-sub">${esc(VFS.pathOf(VFS.getNode(n.parentId) || n))}</span></button>`).join('')}</div>`;
  }
  if (!any) {
    html += `<div class="search-empty"><span class="glyph">${G.search}</span><div class="search-empty-title">No results for “${esc(q)}”</div><div class="search-empty-sub">Check the spelling or try a different search.</div></div>`;
  }
  if (attrsPrefix === 'search') {
    html += `<button type="button" class="sr-web" data-search-web="${esc(q)}"><span class="glyph">${G.globe}</span><span>Search the web for “${esc(q)}”</span></button>`;
  }
  return html;
}

// ---------------------------------------------------------------------------
// Start menu
// ---------------------------------------------------------------------------
function startTileHtml(id) {
  const meta = appMeta(id);
  return `<button type="button" class="start-tile" data-start-app="${id}" title="${esc(meta.name)}"><img src="${esc(meta.icon)}" width="32" height="32" alt="" draggable="false"><span class="start-tile-label">${esc(meta.name)}</span></button>`;
}

function startBodyHtml() {
  const q = startState.query.trim();
  if (q) {
    return `<div class="start-results">${searchResultsHtml(q, 'start')}</div>`;
  }
  if (startState.view === 'all') {
    const pills = ['All', ...START_CATEGORIES.map(c => c.name)];
    const activeCat = startState.category;
    let apps = ALL_APPS;
    if (activeCat) {
      const cat = START_CATEGORIES.find(c => c.name === activeCat);
      if (cat) apps = cat.apps.map(id => ({ id, ...appMeta(id) })).sort((a, b) => a.name.localeCompare(b.name));
    }
    return `<div class="start-all-head">
        <button type="button" class="start-back-btn" data-start-back><span class="glyph">${G.back}</span><span>All apps</span></button>
        <div class="start-pills">${pills.map(p => `<button type="button" class="start-pill ${(p === 'All' && !activeCat) || p === activeCat ? 'active' : ''}" data-start-pill="${esc(p)}">${esc(p)}</button>`).join('')}</div>
      </div>
      <div class="start-all-grid">${apps.map(a => startTileHtml(a.id)).join('')}</div>`;
  }
  const pinned = (state.settings.pinnedStart || []).filter(id => APPS[id]).slice(0, 16);
  const recents = VFS.getRecentFiles(3);
  const recItems = [{ type: 'app', id: 'getstarted', name: 'Get Started', sub: 'Welcome to Windows' }];
  if (recents.length) {
    for (const n of recents.slice(0, 3)) recItems.push({ type: 'file', id: n.id, name: n.name, sub: 'Recent' });
  } else {
    const docs = VFS.getFilesOfKind(n => n.name === 'Welcome.txt' || n.name === 'Project Plan.txt').slice(0, 2);
    for (const n of docs) recItems.push({ type: 'file', id: n.id, name: n.name, sub: 'Recently added' });
  }
  const recHtml = recItems.slice(0, 4).map(it => {
    const icon = it.type === 'app' ? appMeta(it.id).icon : VFS.iconFor(VFS.getNode(it.id));
    const attr = it.type === 'app' ? `data-start-app="${it.id}"` : `data-start-file="${esc(it.id)}"`;
    return `<button type="button" class="start-rec" ${attr}><img src="${esc(icon)}" width="32" height="32" alt="" draggable="false"><span class="start-rec-meta"><span class="start-rec-name">${esc(it.name)}</span><span class="start-rec-sub">${esc(it.sub)}</span></span></button>`;
  }).join('');
  const catsHtml = START_CATEGORIES.map(cat => {
    const icons = cat.apps.slice(0, 4).map(id => `<img src="${esc(appMeta(id).icon)}" width="22" height="22" alt="" draggable="false">`).join('');
    return `<button type="button" class="start-cat" data-start-cat="${esc(cat.name)}"><span class="start-cat-box"><span class="start-cat-icons">${icons}</span></span><span class="start-cat-name">${esc(cat.name)}</span></button>`;
  }).join('');
  return `<div class="start-section-head"><span class="start-section-title">Pinned</span><button type="button" class="start-link-btn" id="start-all-btn">All apps <span class="glyph">${G.chevronRight}</span></button></div>
    <div class="start-pinned">${pinned.map(startTileHtml).join('')}</div>
    <div class="start-section-head"><span class="start-section-title">Recommended</span><button type="button" class="start-link-btn" id="start-more-btn">More <span class="glyph">${G.chevronRight}</span></button></div>
    <div class="start-recommended">${recHtml}</div>
    <div class="start-section-head"><span class="start-section-title">All</span><button type="button" class="start-link-btn" id="start-view-toggle">View: Category <span class="glyph">${G.chevronDown}</span></button></div>
    <div class="start-cats">${catsHtml}</div>`;
}

function renderStartMenu() {
  const panel = $('#start-menu');
  if (!panel) return;
  const user = state.user;
  panel.innerHTML = `<div class="start-shell">
      <div class="start-search"><span class="glyph">${G.search}</span><input id="start-search-input" type="text" placeholder="Search for apps, settings, and documents" spellcheck="false" autocomplete="off" aria-label="Search apps, settings, and documents"></div>
      <div class="start-scroll" id="start-scroll">${startBodyHtml()}</div>
      <div class="start-footer">
        <button type="button" class="start-user" id="start-user" title="Account options"><span class="avatar-xs"><span class="glyph">${G.person}</span></span><span class="start-user-name">${esc(user?.displayName || 'User')}</span></button>
        <button type="button" class="start-power" id="start-power" title="Power" aria-label="Power"><span class="glyph">${G.power}</span></button>
      </div>
    </div>`;
  const inp = $('#start-search-input');
  if (inp) {
    inp.addEventListener('input', () => {
      startState.query = inp.value;
      startState.view = 'pinned'; startState.category = null;
      const sc = $('#start-scroll');
      if (sc) { sc.innerHTML = startBodyHtml(); sc.scrollTop = 0; }
    });
    inp.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        const first = $('#start-scroll')?.querySelector('[data-start-app], [data-start-file], [data-start-settings]');
        if (first) { e.preventDefault(); first.click(); }
      } else if (e.key === 'Escape' && inp.value) {
        e.stopPropagation(); e.preventDefault();
        inp.value = ''; startState.query = ''; updateStartBody();
      }
    });
  }
}

function updateStartBody() {
  const sc = $('#start-scroll');
  if (!sc) return;
  sc.innerHTML = startBodyHtml();
  sc.scrollTop = 0;
}

function openStartUserMenu(anchor) {
  openMenuAbove([
    { label: 'Change account settings', glyph: G.settings, action: () => { closeAllFlyouts(); openSettingsPage('accounts'); } },
    { label: 'Lock', glyph: G.lock, shortcut: 'Win+L', action: () => { closeAllFlyouts(); Auth.lockFromDesktop(); } },
    { label: 'Sign out', glyph: G.back, action: () => { closeAllFlyouts(); window.dispatchEvent(new CustomEvent('win11:signout')); } },
    { label: 'Switch user', glyph: G.people, action: () => { closeAllFlyouts(); window.dispatchEvent(new CustomEvent('win11:switch-user')); } },
  ], anchor, 230);
}
function openStartPowerMenu(anchor) {
  openMenuAbove([
    { label: 'Sleep', glyph: G.moon, action: () => { closeAllFlyouts(); Auth.sleepSystem(); } },
    { label: 'Shut down', glyph: G.power, action: () => { closeAllFlyouts(); Auth.shutdownSystem(); } },
    { label: 'Restart', glyph: G.refresh, action: () => { closeAllFlyouts(); Auth.restartSystem(); } },
  ], anchor, 190);
}

function bindStartPanel() {
  const panel = $('#start-menu');
  panel.addEventListener('click', e => {
    const t = e.target;
    const appBtn = t.closest('[data-start-app]');
    if (appBtn) { closeAllFlyouts(); WM.openApp(appBtn.dataset.startApp); return; }
    const fileBtn = t.closest('[data-start-file]');
    if (fileBtn) { closeAllFlyouts(); requestOpenNode(fileBtn.dataset.startFile); return; }
    const settingsBtn = t.closest('[data-start-settings]');
    if (settingsBtn) { closeAllFlyouts(); WM.openApp('settings', { page: settingsBtn.dataset.startSettings }); return; }
    if (t.closest('#start-all-btn') || t.closest('#start-view-toggle')) {
      startState.view = 'all'; startState.category = null; startState.query = '';
      const inp = $('#start-search-input'); if (inp) inp.value = '';
      updateStartBody(); return;
    }
    if (t.closest('#start-more-btn')) { closeAllFlyouts(); WM.openApp('explorer', { view: 'home' }); return; }
    if (t.closest('[data-start-back]')) { startState.view = 'pinned'; startState.category = null; updateStartBody(); return; }
    const cat = t.closest('[data-start-cat]');
    if (cat) { startState.view = 'all'; startState.category = cat.dataset.startCat; updateStartBody(); return; }
    const pill = t.closest('[data-start-pill]');
    if (pill) { startState.category = pill.dataset.startPill === 'All' ? null : pill.dataset.startPill; updateStartBody(); return; }
    const userBtn = t.closest('#start-user');
    if (userBtn) { openStartUserMenu(userBtn); return; }
    const powerBtn = t.closest('#start-power');
    if (powerBtn) { openStartPowerMenu(powerBtn); return; }
  });
  panel.addEventListener('contextmenu', e => {
    const tile = e.target.closest('.start-tile');
    if (tile) {
      e.preventDefault();
      const appId = tile.dataset.startApp;
      const meta = appMeta(appId);
      const pinnedStart = (state.settings.pinnedStart || []).includes(appId);
      const pinnedTb = (state.settings.pinnedTaskbar || []).includes(appId);
      openContextMenu([
        { label: 'Open', icon: meta.icon, action: () => { closeAllFlyouts(); WM.openApp(appId); } },
        { sep: true },
        { label: 'Unpin from Start', glyph: G.pin, disabled: !pinnedStart, action: async () => { await setSetting('pinnedStart', (state.settings.pinnedStart || []).filter(x => x !== appId)); } },
        { label: pinnedTb ? 'Unpin from taskbar' : 'Pin to taskbar', glyph: pinnedTb ? G.pin : G.pin2, action: async () => {
          const cur = state.settings.pinnedTaskbar || [];
          await setSetting('pinnedTaskbar', pinnedTb ? cur.filter(x => x !== appId) : [...cur, appId]);
        } },
      ], e.clientX, e.clientY, { minWidth: 220 });
      return;
    }
    const rec = e.target.closest('.start-rec[data-start-file]');
    if (rec) {
      e.preventDefault();
      const node = VFS.getNode(rec.dataset.startFile);
      if (!node) return;
      openContextMenu([
        { label: 'Open', glyph: G.file, action: () => { closeAllFlyouts(); requestOpenNode(node.id); } },
        { label: 'Open file location', glyph: G.folder, action: () => { closeAllFlyouts(); WM.openApp('explorer', { folderId: node.parentId }); } },
        { sep: true },
        { label: 'Properties', glyph: G.info, action: () => showProperties(node) },
      ], e.clientX, e.clientY, { minWidth: 210 });
    }
  });
}

// ---------------------------------------------------------------------------
// Search panel
// ---------------------------------------------------------------------------
function searchBodyHtml() {
  const q = searchState.query.trim();
  if (q) return `<div class="search-results">${searchResultsHtml(q, 'search')}</div>`;
  const topApps = ['edge', 'explorer', 'notepad', 'settings', 'photos', 'calculator'];
  const recents = VFS.getRecentFiles(4);
  const recentHtml = recents.length
    ? recents.map(n => `<button type="button" class="sr-item" data-search-file="${esc(n.id)}"><img src="${esc(VFS.iconFor(n))}" width="24" height="24" alt=""><span class="sr-name">${esc(n.name)}</span><span class="sr-sub">${esc(VFS.pathOf(VFS.getNode(n.parentId) || n))}</span></button>`).join('')
    : `<div class="search-suggestions">${['Paint', 'Calculator', 'Wallpaper', 'Password', 'Recycle Bin'].map(s => `<button type="button" class="search-chip" data-search-suggest="${s}"><span class="glyph">${G.search}</span>${s}</button>`).join('')}</div>`;
  return `<div class="search-section"><div class="search-section-title">Top apps</div><div class="search-top-apps">${topApps.map(id => { const m = appMeta(id); return `<button type="button" class="search-app-tile" data-search-app="${id}"><img src="${esc(m.icon)}" width="32" height="32" alt=""><span>${esc(m.name)}</span></button>`; }).join('')}</div></div>
    <div class="search-section"><div class="search-section-title">${recents.length ? 'Recent' : 'Try searching for'}</div><div class="search-recent">${recentHtml}</div></div>`;
}

function renderSearchPanel() {
  const panel = $('#search-panel');
  if (!panel) return;
  panel.innerHTML = `<div class="search-shell">
      <div class="search-top"><span class="glyph">${G.search}</span><input id="search-input" type="text" placeholder="Type here to search" spellcheck="false" autocomplete="off" aria-label="Search" value="${esc(searchState.query)}"><button type="button" class="search-close" id="search-close" aria-label="Close search"><span class="glyph">${G.close}</span></button></div>
      <div class="search-body" id="search-body">${searchBodyHtml()}</div>
    </div>`;
  const inp = $('#search-input');
  if (inp) {
    inp.addEventListener('input', () => {
      searchState.query = inp.value;
      const body = $('#search-body');
      if (body) { body.innerHTML = searchBodyHtml(); body.scrollTop = 0; }
    });
    inp.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        const first = $('#search-body')?.querySelector('[data-search-app], [data-search-file], [data-search-settings]');
        if (first) { e.preventDefault(); first.click(); }
        else if (searchState.query.trim()) { e.preventDefault(); window.open('https://www.bing.com/search?q=' + encodeURIComponent(searchState.query.trim()), '_blank', 'noopener'); closeAllFlyouts(); }
      } else if (e.key === 'Escape' && inp.value) {
        e.stopPropagation(); e.preventDefault();
        inp.value = ''; searchState.query = ''; const body = $('#search-body'); if (body) body.innerHTML = searchBodyHtml();
      }
    });
  }
}

function bindSearchPanel() {
  const panel = $('#search-panel');
  panel.addEventListener('click', e => {
    const t = e.target;
    if (t.closest('#search-close')) { closeAllFlyouts(); return; }
    const appBtn = t.closest('[data-search-app]');
    if (appBtn) { closeAllFlyouts(); WM.openApp(appBtn.dataset.searchApp); return; }
    const fileBtn = t.closest('[data-search-file]');
    if (fileBtn) { closeAllFlyouts(); requestOpenNode(fileBtn.dataset.searchFile); return; }
    const settingsBtn = t.closest('[data-search-settings]');
    if (settingsBtn) { closeAllFlyouts(); WM.openApp('settings', { page: settingsBtn.dataset.searchSettings }); return; }
    const webBtn = t.closest('[data-search-web]');
    if (webBtn) { window.open('https://www.bing.com/search?q=' + encodeURIComponent(webBtn.dataset.searchWeb), '_blank', 'noopener'); closeAllFlyouts(); return; }
    const sug = t.closest('[data-search-suggest]');
    if (sug) {
      const inp = $('#search-input'); if (inp) { inp.value = sug.dataset.searchSuggest; searchState.query = inp.value; const body = $('#search-body'); if (body) body.innerHTML = searchBodyHtml(); inp.focus(); }
    }
  });
}

// ---------------------------------------------------------------------------
// Quick Settings
// ---------------------------------------------------------------------------
function qsTile(id, iconHtml, title, sub, active, extra = '') {
  return `<button type="button" class="qs-tile ${active ? 'on' : ''} ${extra}" data-qs="${id}" aria-pressed="${active}">
    <span class="qs-tile-icon">${iconHtml}</span><span class="qs-tile-text"><span class="qs-tile-title">${esc(title)}</span><span class="qs-tile-sub">${esc(sub)}</span></span></button>`;
}

function renderQuickSettings() {
  const panel = $('#quick-settings');
  if (!panel) return;
  const s = state.settings;
  panel.innerHTML = `<div class="qs-shell">
      <div class="qs-grid">
        ${qsTile('wifi', `<span class="glyph">${G.wifi}</span>`, 'Wi-Fi', s.wifi ? 'Home Wi-Fi' : 'Off', s.wifi)}
        ${qsTile('bluetooth', `<span class="glyph">${G.bluetooth}</span>`, 'Bluetooth', s.bluetooth ? 'On' : 'Off', s.bluetooth)}
        ${qsTile('airplane', `<span class="glyph">${G.airplane}</span>`, 'Airplane mode', s.airplane ? 'On' : 'Off', s.airplane)}
        ${qsTile('batterySaver', batterySvg(86, false, 'qs-batt'), 'Battery saver', s.batterySaver ? 'On' : 'Off', s.batterySaver)}
        ${qsTile('nightLight', `<span class="glyph">${G.brightness}</span>`, 'Night light', s.nightLight ? 'On' : 'Off', s.nightLight)}
        ${qsTile('accessibility', `<span class="glyph">${G.accessibility}</span>`, 'Accessibility', 'Display', false, 'nav')}
      </div>
      <div class="qs-sliders">
        <div class="qs-slider-row"><span class="qs-slider-icon glyph">${G.brightness}</span><input type="range" id="qs-brightness" min="20" max="100" step="1" value="${clamp(s.brightness ?? 85, 20, 100)}" aria-label="Brightness"></div>
        <div class="qs-slider-row"><button type="button" class="qs-mute" id="qs-mute" title="${s.muted ? 'Unmute' : 'Mute'}" aria-label="Mute"><span class="glyph">${s.muted || s.volume === 0 ? G.mute : G.volume}</span></button><input type="range" id="qs-volume" min="0" max="100" step="1" value="${s.muted ? 0 : s.volume}" aria-label="Volume"><span class="qs-volume-val">${s.muted ? 0 : s.volume}</span></div>
      </div>
      <div class="qs-footer"><span class="qs-battery">${batterySvg(86, true)}<span>86%</span></span><button type="button" class="qs-edit" id="qs-edit" title="Edit quick settings" aria-label="Edit quick settings"><span class="glyph">${G.edit}</span></button></div>
    </div>`;
  const bright = $('#qs-brightness');
  if (bright) bright.addEventListener('input', () => { setSetting('brightness', +bright.value); });
  const vol = $('#qs-volume');
  if (vol) vol.addEventListener('input', async () => {
    const v = +vol.value;
    const lbl = panel.querySelector('.qs-volume-val'); if (lbl) lbl.textContent = v;
    const muteGlyph = panel.querySelector('#qs-mute .glyph'); if (muteGlyph) muteGlyph.textContent = v === 0 ? G.mute : G.volume;
    if (state.settings.muted && v > 0) await setManySettings({ muted: false, volume: v });
    else await setSetting('volume', v);
  });
  const mute = $('#qs-mute');
  if (mute) mute.addEventListener('click', async () => {
    const next = !state.settings.muted;
    await setSetting('muted', next);
    if (vol) vol.value = next ? 0 : state.settings.volume;
    const lbl = panel.querySelector('.qs-volume-val'); if (lbl) lbl.textContent = next ? 0 : state.settings.volume;
    const mg = panel.querySelector('#qs-mute .glyph'); if (mg) mg.textContent = next ? G.mute : G.volume;
  });
}

function updateQuickSettingsLive() {
  if (openFlyout !== 'quick') return;
  const panel = $('#quick-settings');
  if (!panel) return;
  const s = state.settings;
  const setTile = (id, on, sub) => {
    const tile = panel.querySelector(`[data-qs="${id}"]`);
    if (!tile) return;
    tile.classList.toggle('on', !!on);
    tile.setAttribute('aria-pressed', String(!!on));
    const subEl = tile.querySelector('.qs-tile-sub'); if (subEl && sub !== undefined) subEl.textContent = sub;
  };
  setTile('wifi', s.wifi, s.wifi ? 'Home Wi-Fi' : 'Off');
  setTile('bluetooth', s.bluetooth, s.bluetooth ? 'On' : 'Off');
  setTile('airplane', s.airplane, s.airplane ? 'On' : 'Off');
  setTile('batterySaver', s.batterySaver, s.batterySaver ? 'On' : 'Off');
  setTile('nightLight', s.nightLight, s.nightLight ? 'On' : 'Off');
  const bright = panel.querySelector('#qs-brightness');
  if (bright && document.activeElement !== bright) bright.value = clamp(s.brightness ?? 85, 20, 100);
  const vol = panel.querySelector('#qs-volume');
  if (vol && document.activeElement !== vol) vol.value = s.muted ? 0 : s.volume;
  const lbl = panel.querySelector('.qs-volume-val'); if (lbl) lbl.textContent = s.muted ? 0 : s.volume;
  const mg = panel.querySelector('#qs-mute .glyph'); if (mg) mg.textContent = s.muted || s.volume === 0 ? G.mute : G.volume;
}

function bindQuickSettings() {
  const panel = $('#quick-settings');
  panel.addEventListener('click', async e => {
    const tile = e.target.closest('[data-qs]');
    if (tile) {
      const id = tile.dataset.qs;
      const s = state.settings;
      if (id === 'wifi') await setManySettings({ wifi: !s.wifi, airplane: false });
      else if (id === 'bluetooth') await setManySettings({ bluetooth: !s.bluetooth, airplane: false });
      else if (id === 'airplane') {
        if (!s.airplane) await setManySettings({ airplane: true, wifi: false, bluetooth: false });
        else await setManySettings({ airplane: false, wifi: true, bluetooth: true });
      }
      else if (id === 'batterySaver') await setSetting('batterySaver', !s.batterySaver);
      else if (id === 'nightLight') await setSetting('nightLight', !s.nightLight);
      else if (id === 'accessibility') { closeAllFlyouts(); openSettingsPage('accessibility'); }
      return;
    }
    if (e.target.closest('#qs-edit')) { closeAllFlyouts(); openSettingsPage('personalization'); }
  });
}

// ---------------------------------------------------------------------------
// Calendar + notifications
// ---------------------------------------------------------------------------
function renderCalendarPanel() {
  const panel = $('#calendar-panel');
  if (!panel) return;
  const notifs = getNotifications();
  const s = state.settings;
  const y = calMonth.getFullYear(), m = calMonth.getMonth();
  const monthName = calMonth.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  const first = new Date(y, m, 1);
  const startDay = first.getDay();
  const daysInMonth = new Date(y, m + 1, 0).getDate();
  const prevDays = new Date(y, m, 0).getDate();
  const today = new Date();
  let cells = '';
  for (let i = 0; i < 42; i++) {
    let dateObj, dayNum, muted = false;
    if (i < startDay) { dayNum = prevDays - startDay + 1 + i; dateObj = new Date(y, m - 1, dayNum); muted = true; }
    else if (i >= startDay + daysInMonth) { dayNum = i - startDay - daysInMonth + 1; dateObj = new Date(y, m + 1, dayNum); muted = true; }
    else { dayNum = i - startDay + 1; dateObj = new Date(y, m, dayNum); }
    const isToday = isSameDay(dateObj, today);
    const isSel = isSameDay(dateObj, calSelected);
    cells += `<button type="button" class="cal-day ${muted ? 'muted' : ''} ${isToday ? 'today' : ''} ${isSel ? 'selected' : ''}" data-cal-day="${dateObj.getTime()}">${dayNum}</button>`;
  }
  const notifHtml = notifs.length ? notifs.map(n => {
    const icon = n.icon || appMeta('getstarted').icon;
    return `<div class="notif-item" data-notif-id="${esc(n.id)}">
      <img class="notif-icon" src="${esc(icon)}" width="28" height="28" alt="">
      <div class="notif-main"><div class="notif-top"><span class="notif-app">${esc(n.app)}</span><span class="notif-time">${relTime(n.time)}</span></div><div class="notif-title">${esc(n.title)}</div>${n.body ? `<div class="notif-body">${esc(n.body)}</div>` : ''}</div>
      <button type="button" class="notif-dismiss" data-notif-dismiss="${esc(n.id)}" aria-label="Dismiss notification"><span class="glyph">${G.close}</span></button>
    </div>`;
  }).join('') : `<div class="notif-empty"><span class="glyph">${G.bell}</span><div>No new notifications</div></div>`;

  panel.innerHTML = `<div class="cal-shell">
      <div class="cal-notifs">
        <div class="cal-notifs-head"><span class="cal-notifs-title">Notifications</span><div class="cal-notifs-actions"><button type="button" class="cal-link ${s.focusAssist ? 'on' : ''}" data-cal-dnd title="Focus assist">${s.focusAssist ? 'Focus assist on' : 'Focus assist'}</button><button type="button" class="cal-link" data-cal-clear ${notifs.length ? '' : 'disabled'}>Clear all</button></div></div>
        <div class="cal-notif-list">${notifHtml}</div>
      </div>
      <div class="cal-divider"></div>
      <div class="cal-widget">
        <div class="cal-month-row"><div class="cal-month-title">${esc(monthName)}</div><div class="cal-nav"><button type="button" class="cal-nav-btn" data-cal-prev aria-label="Previous month"><span class="glyph">${G.chevronUp}</span></button><button type="button" class="cal-nav-btn" data-cal-next aria-label="Next month"><span class="glyph">${G.chevronDown}</span></button></div></div>
        <div class="cal-weekdays"><span>Sun</span><span>Mon</span><span>Tue</span><span>Wed</span><span>Thu</span><span>Fri</span><span>Sat</span></div>
        <div class="cal-grid">${cells}</div>
        <div class="cal-selected-label">${esc(fmtLongDateYear(calSelected))}</div>
      </div>
    </div>`;
}

function bindCalendarPanel() {
  const panel = $('#calendar-panel');
  panel.addEventListener('click', e => {
    const t = e.target;
    if (t.closest('[data-cal-prev]')) { calMonth = new Date(calMonth.getFullYear(), calMonth.getMonth() - 1, 1); renderCalendarPanel(); return; }
    if (t.closest('[data-cal-next]')) { calMonth = new Date(calMonth.getFullYear(), calMonth.getMonth() + 1, 1); renderCalendarPanel(); return; }
    const day = t.closest('[data-cal-day]');
    if (day) {
      const d = new Date(+day.dataset.calDay);
      calSelected = d;
      calMonth = new Date(d.getFullYear(), d.getMonth(), 1);
      renderCalendarPanel(); return;
    }
    if (t.closest('[data-cal-clear]')) { clearNotifications(); return; }
    if (t.closest('[data-cal-dnd]')) { setSetting('focusAssist', !state.settings.focusAssist); return; }
    const dismiss = t.closest('[data-notif-dismiss]');
    if (dismiss) { e.stopPropagation(); dismissNotification(dismiss.dataset.notifDismiss); return; }
    const item = t.closest('.notif-item');
    if (item) {
      const n = getNotifications().find(x => x.id === item.dataset.notifId);
      if (n) { dismissNotification(n.id); closeAllFlyouts(); if (n.onClick) n.onClick(); }
    }
  });
}

// ---------------------------------------------------------------------------
// Hidden icons
// ---------------------------------------------------------------------------
function renderHiddenIcons() {
  const panel = $('#hidden-icons-panel');
  if (!panel) return;
  const items = [
    { id: 'onedrive', name: 'OneDrive', icon: appMeta('store').icon, sub: 'Up to date' },
    { id: 'security', name: 'Windows Security', glyph: G.shield, sub: 'Protected' },
    { id: 'bluetooth', name: 'Bluetooth', glyph: G.bluetooth, sub: state.settings.bluetooth ? 'On' : 'Off' },
    { id: 'mic', name: 'Microphone', glyph: G.microphone, sub: 'Not in use' },
  ];
  panel.innerHTML = `<div class="hidden-shell"><div class="hidden-title">Hidden icons</div><div class="hidden-grid">${items.map(it => `<button type="button" class="hidden-item" data-hidden="${it.id}" title="${esc(it.name)}">${it.icon ? `<img src="${esc(it.icon)}" width="24" height="24" alt="">` : `<span class="glyph">${it.glyph}</span>`}<span>${esc(it.name)}</span></button>`).join('')}</div></div>`;
}

function bindHiddenPanel() {
  const panel = $('#hidden-icons-panel');
  panel.addEventListener('click', e => {
    const b = e.target.closest('[data-hidden]');
    if (!b) return;
    const id = b.dataset.hidden;
    closeAllFlyouts();
    if (id === 'bluetooth') toggleFlyout('quick');
    else if (id === 'security') openSettingsPage('privacy');
    else if (id === 'onedrive') showToast({ title: 'OneDrive', body: 'You are signed in. All files are up to date.' });
    else if (id === 'mic') showToast({ title: 'Microphone', body: 'No apps are using the microphone.' });
  });
}

// ---------------------------------------------------------------------------
// Widgets
// ---------------------------------------------------------------------------
async function ensureWidgetTodos() {
  if (widgetTodos) return widgetTodos;
  const owner = VFS.currentOwner() || 'guest';
  const saved = await getKv('todos:' + owner, null);
  widgetTodos = Array.isArray(saved) ? saved : [
    { text: 'Review Project Plan.txt', done: true },
    { text: 'Try the Paint app', done: false },
    { text: 'Change the desktop wallpaper', done: false },
  ];
  return widgetTodos;
}

function renderWidgetsPanel() {
  const panel = $('#widgets-panel');
  if (!panel) return;
  const s = state.settings;
  const unit = s.weatherUnit === 'celsius' ? 'celsius' : 'fahrenheit';
  const temp = unit === 'celsius' ? '14°C' : '57°F';
  const hi = unit === 'celsius' ? '16°' : '61°', lo = unit === 'celsius' ? '7°' : '44°';
  const forecast = [['Now', 14], ['1 PM', 15], ['2 PM', 16], ['3 PM', 15], ['4 PM', 13]];
  const todos = widgetTodos || [{ text: 'Review Project Plan.txt', done: true }, { text: 'Try the Paint app', done: false }, { text: 'Change the desktop wallpaper', done: false }];
  const now = new Date();
  const dateNum = now.getDate();
  const monthShort = now.toLocaleDateString('en-US', { month: 'short' });
  const weekday = now.toLocaleDateString('en-US', { weekday: 'long' });
  panel.innerHTML = `<div class="widgets-shell">
      <div class="widgets-head"><div class="widgets-title">Widgets</div><button type="button" class="widgets-avatar" data-widget-account title="Account"><span class="glyph">${G.person}</span></button></div>
      <div class="widgets-scroll">
        <section class="w-card w-weather">
          <div class="w-weather-top"><div><div class="w-weather-loc">Redmond, Washington</div><button type="button" class="w-temp-btn" data-widget-unit title="Switch temperature unit">${temp}</button><div class="w-weather-cond">Sunny · H:${hi} L:${lo}</div></div><img src="assets/icons/weather-sun.svg" width="84" height="84" alt="" draggable="false"></div>
          <div class="w-forecast">${forecast.map(([label, c]) => `<div class="w-forecast-item"><span>${label}</span><img src="assets/icons/weather-sun.svg" width="26" height="26" alt=""><b>${unit === 'celsius' ? Math.round(c) + '°' : Math.round(c * 9 / 5 + 32) + '°'}</b></div>`).join('')}</div>
        </section>
        <section class="w-card w-tasks">
          <div class="w-card-head"><span class="w-card-title">To Do</span><span class="w-card-sub">${esc(weekday)}, ${esc(monthShort)} ${dateNum}</span></div>
          <div class="w-todo-list">${todos.map((t, i) => `<button type="button" class="w-todo ${t.done ? 'done' : ''}" data-todo-index="${i}"><span class="w-check">${t.done ? `<span class="glyph">${G.check}</span>` : ''}</span><span class="w-todo-text">${esc(t.text)}</span></button>`).join('')}</div>
        </section>
        <section class="w-card w-cal" data-widget-calendar role="button" tabindex="0">
          <div class="w-cal-date"><span class="w-cal-num">${dateNum}</span><span class="w-cal-mon">${esc(monthShort)}</span></div>
          <div class="w-cal-info"><div class="w-card-title">${esc(weekday)}</div><div class="w-cal-event"><span class="w-cal-dot"></span>Design review <span>10:00 AM</span></div><div class="w-cal-event"><span class="w-cal-dot alt"></span>Team sync <span>2:30 PM</span></div></div>
        </section>
        <section class="w-card w-news">
          <div class="w-card-head"><span class="w-card-title">Top stories</span><span class="w-card-sub">Bing News</span></div>
          ${NEWS.slice(0, 4).map((n, i) => `<button type="button" class="w-news-item" data-widget-news="${esc(n.title)}"><span class="w-news-thumb" style="background:linear-gradient(135deg, ${n.color}, ${shade(n.color, 28)})"><span>${esc(n.tag)}</span></span><span class="w-news-meta"><span class="w-news-title">${esc(n.title)}</span><span class="w-news-src">${esc(n.source)} · ${esc(n.time)} ago</span></span></button>`).join('')}
        </section>
        <section class="w-card w-photo" data-widget-photo role="button" tabindex="0">
          <div class="w-photo-img" style="background-image:url('assets/wallpapers/spotlight.jpg')"></div>
          <div class="w-photo-caption"><span class="w-card-title">Photo of the day</span><span class="w-card-sub">Jablines-Annet, France</span></div>
        </section>
        <section class="w-card w-markets">
          <div class="w-card-head"><span class="w-card-title">Markets</span><span class="w-card-sub">Watchlist</span></div>
          ${[['S&P 500', '6,842.31', '+0.42%', true], ['NASDAQ', '23,118.55', '+0.71%', true], ['MSFT', '512.40', '+0.64%', true], ['Dow', '48,210.90', '-0.08%', false]].map(([name, val, chg, up]) => `<div class="w-market-row"><span class="w-market-name">${name}</span><span class="w-market-val">${val}</span><span class="w-market-chg ${up ? 'up' : 'down'}">${chg}</span></div>`).join('')}
        </section>
      </div>
    </div>`;
  if (!widgetTodos) ensureWidgetTodos().then(() => { if (openFlyout === 'widgets') renderWidgetsPanel(); });
}

async function openPhotoOfDay() {
  const pics = VFS.getSpecial('Pictures');
  let node = pics ? VFS.children(pics.id).find(n => /spotlight/i.test(n.name)) : null;
  if (!node) node = VFS.getFilesOfKind(n => /spotlight/i.test(n.name))[0];
  closeAllFlyouts();
  if (node) requestOpenNode(node.id); else WM.openApp('photos');
}

function bindWidgetsPanel() {
  const panel = $('#widgets-panel');
  panel.addEventListener('click', async e => {
    const t = e.target;
    if (t.closest('[data-widget-unit]')) { await setSetting('weatherUnit', state.settings.weatherUnit === 'celsius' ? 'fahrenheit' : 'celsius'); return; }
    if (t.closest('[data-widget-account]')) { closeAllFlyouts(); openSettingsPage('accounts'); return; }
    const todo = t.closest('[data-todo-index]');
    if (todo) {
      const idx = +todo.dataset.todoIndex;
      const list = widgetTodos || [];
      if (list[idx]) {
        list[idx].done = !list[idx].done;
        await setKv('todos:' + (VFS.currentOwner() || 'guest'), list);
        renderWidgetsPanel();
      }
      return;
    }
    if (t.closest('[data-widget-calendar]')) { toggleFlyout('calendar'); return; }
    const news = t.closest('[data-widget-news]');
    if (news) { window.open('https://www.bing.com/news/search?q=' + encodeURIComponent(news.dataset.widgetNews), '_blank', 'noopener'); return; }
    if (t.closest('[data-widget-photo]')) { openPhotoOfDay(); return; }
  });
  panel.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') {
      if (e.target.closest('[data-widget-calendar]')) { e.preventDefault(); toggleFlyout('calendar'); }
      else if (e.target.closest('[data-widget-photo]')) { e.preventDefault(); openPhotoOfDay(); }
    }
  });
}

// ---------------------------------------------------------------------------
// Task view
// ---------------------------------------------------------------------------
function renderTaskView() {
  if (!taskviewEl) return;
  const wins = WM.getWindows();
  const W = innerWidth, H = Math.max(200, innerHeight - TASKBAR_H);
  const activeWins = wins.filter(w => !w.minimized);
  const wp = WALLPAPERS.find(w => w.id === state.settings.wallpaper) || WALLPAPERS[0];
  const mini = activeWins.map(w => `<span class="tv-mini" data-tv-win="${w.id}" role="button" style="left:${(w.x / W * 100).toFixed(2)}%;top:${(w.y / H * 100).toFixed(2)}%;width:${(w.w / W * 100).toFixed(2)}%;height:${(w.h / H * 100).toFixed(2)}%" title="${esc(w.title)}"><img src="${esc(w.icon)}" width="14" height="14" alt=""><span>${esc(w.title)}</span></span>`).join('');
  let recentApps = [...new Set(wins.map(w => w.appId))];
  if (!recentApps.length) recentApps = ['explorer', 'edge', 'settings', 'notepad', 'photos'];
  const cards = recentApps.slice(0, 6).map(id => {
    const meta = appMeta(id);
    const count = wins.filter(w => w.appId === id).length;
    return `<button type="button" class="tv-recent" data-tv-app="${id}"><img src="${esc(meta.icon)}" width="28" height="28" alt=""><span class="tv-recent-meta"><span class="tv-recent-name">${esc(meta.name)}</span><span class="tv-recent-sub">${count ? `${count} open window${count > 1 ? 's' : ''}` : 'Recent app'}</span></span></button>`;
  }).join('');
  taskviewEl.innerHTML = `<div class="tv-backdrop"></div>
    <div class="tv-content">
      <div class="tv-desktop-wrap">
        <div class="tv-desktop" data-tv-desktop role="button" tabindex="0" aria-label="Desktop 1">
          <span class="tv-wall" style="background-image:url('${wp.file}')"><span class="tv-mini-layer">${mini}</span><span class="tv-taskbar-line"></span></span>
          <span class="tv-desktop-label"><span class="tv-radio"></span>Desktop 1</span>
        </div>
        <button type="button" class="tv-newdesk" data-tv-newdesk title="New desktop" aria-label="New desktop"><span class="glyph">${G.add}</span></button>
      </div>
      <div class="tv-recent-wrap"><div class="tv-recent-title">Recent</div><div class="tv-recent-row">${cards}</div></div>
    </div>`;
}

function toggleTaskView() {
  if (taskviewOpen) { closeTaskView(); return; }
  closeAllFlyouts();
  taskviewOpen = true;
  taskviewEl.classList.add('open');
  taskviewEl.setAttribute('aria-hidden', 'false');
  renderTaskView();
  updateTaskbarActive();
}
function closeTaskView(silent = false) {
  if (!taskviewOpen) return;
  taskviewOpen = false;
  taskviewEl.classList.remove('open');
  taskviewEl.setAttribute('aria-hidden', 'true');
  updateTaskbarActive();
}

function bindTaskViewEvents() {
  taskviewEl.addEventListener('click', e => {
    const t = e.target;
    if (t.closest('[data-tv-newdesk]')) { e.stopPropagation(); showToast({ title: 'Virtual desktops', body: 'This PC has one desktop. Close Task view to go back.' }); return; }
    if (t.closest('[data-tv-desktop]') || t.classList.contains('tv-backdrop')) { closeTaskView(); return; }
    const mini = t.closest('[data-tv-win]');
    if (mini) { closeTaskView(); WM.focusWindow(mini.dataset.tvWin); return; }
    const rec = t.closest('[data-tv-app]');
    if (rec) {
      const appId = rec.dataset.tvApp;
      closeTaskView();
      const wins = WM.getWindows().filter(w => w.appId === appId);
      if (wins.length) {
        const top = wins[wins.length - 1];
        if (top.minimized) WM.restoreMinimizedWindow(top.id); else WM.focusWindow(top.id);
      } else WM.openApp(appId);
    }
  });
}

// ---------------------------------------------------------------------------
// Flyout event wiring
// ---------------------------------------------------------------------------
function bindFlyoutEvents() {
  bindStartPanel();
  bindSearchPanel();
  bindQuickSettings();
  bindCalendarPanel();
  bindHiddenPanel();
  bindWidgetsPanel();

  // Clicking outside a flyout closes it. Clicks inside windows also close flyouts.
  document.addEventListener('pointerdown', e => {
    if (!openFlyout) return;
    if (e.target.closest('.flyout, #taskbar, .context-menu, #modal-layer, .toast-layer, .taskview-layer')) return;
    closeAllFlyouts();
  }, true);
}

// ---------------------------------------------------------------------------
// Global keyboard shortcuts
// ---------------------------------------------------------------------------
function bindGlobalKeys() {
  window.addEventListener('keydown', e => {
    if (!isDesktopReady()) return;
    const modalOpen = $('#modal-layer')?.classList.contains('open');
    const editable = isEditableTarget(e.target);
    const key = e.key.toLowerCase();

    // Windows key combinations work even while typing.
    if (e.metaKey && !e.ctrlKey && !e.altKey) {
      if (e.key === 'Meta' || e.key === 'OS') { metaDown = true; return; }
      if (key === 'e') { e.preventDefault(); metaCombo = true; closeAllFlyouts(); closeTaskView(true); WM.openApp('explorer'); return; }
      if (key === 'i') { e.preventDefault(); metaCombo = true; closeAllFlyouts(); closeTaskView(true); WM.openApp('settings'); return; }
      if (key === 'l') { e.preventDefault(); metaCombo = true; closeAllFlyouts(); closeTaskView(true); Auth.lockFromDesktop(); return; }
      if (key === 'a') { e.preventDefault(); metaCombo = true; toggleFlyout('quick'); return; }
      if (key === 's') { e.preventDefault(); metaCombo = true; toggleFlyout('search'); return; }
      if (key === 'd') {
        e.preventDefault(); metaCombo = true;
        const wins = WM.getWindows();
        const anyOpen = wins.some(w => !w.minimized) || openFlyout || taskviewOpen;
        if (anyOpen) {
          closeAllFlyouts(); closeTaskView(true);
          for (const w of wins) if (!w.minimized) WM.minimizeWindow(w.id);
          desktopPeek = true;
        } else {
          for (const w of wins) if (w.minimized) WM.restoreMinimizedWindow(w.id);
          desktopPeek = false;
        }
        return;
      }
      if (e.key === 'Tab') { e.preventDefault(); metaCombo = true; toggleTaskView(); return; }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        const aw = WM.getActiveWindow();
        if (aw) {
          e.preventDefault(); metaCombo = true;
          if (e.key === 'ArrowLeft') WM.snapWindow(aw.id, aw.snap === 'left-half' ? 'left-third' : 'left-half');
          else if (e.key === 'ArrowRight') WM.snapWindow(aw.id, aw.snap === 'right-half' ? 'right-third' : 'right-half');
          else if (e.key === 'ArrowUp') { if (aw.state !== 'maximized') WM.maximizeWindow(aw.id); }
          else if (e.key === 'ArrowDown') { if (aw.state !== 'normal') WM.restoreWindow(aw.id); else WM.minimizeWindow(aw.id); }
        }
        return;
      }
      return;
    }

    if (modalOpen) return;
    if (e.key === 'Escape') {
      if (openFlyout) { e.preventDefault(); closeAllFlyouts(); return; }
      if (taskviewOpen) { e.preventDefault(); closeTaskView(); return; }
      return;
    }
    if (e.altKey && e.key === 'F4') {
      const aw = WM.getActiveWindow();
      if (aw) { e.preventDefault(); WM.closeWindow(aw.id); }
      return;
    }
    if (editable) return;

    const activeWin = WM.getActiveWindow();
    if (activeWin) return; // let apps handle their own keys

    if (e.key === 'F2' && selectedDesktop.size === 1) {
      const id = [...selectedDesktop][0];
      if (id !== 'recycle') { e.preventDefault(); startDesktopRename(id); }
      return;
    }
    if (e.key === 'Delete' && selectedDesktop.size) { e.preventDefault(); deleteDesktopSelection(); return; }
    if (e.key === 'Enter' && selectedDesktop.size === 1) {
      const id = [...selectedDesktop][0];
      e.preventDefault(); openDesktopItem(id); return;
    }
    if (e.ctrlKey && !e.altKey && key === 'a') {
      if (e.target === document.body || e.target.closest('#desktop-surface, #desktop-icons')) {
        e.preventDefault();
        selectedDesktop = new Set(desktopItems().map(it => it.id));
        syncDesktopSelection();
      }
      return;
    }
    if (e.ctrlKey && !e.altKey && key === 'c') { if (selectedDesktop.size) { e.preventDefault(); copyDesktopSelection(false); } return; }
    if (e.ctrlKey && !e.altKey && key === 'x') { if (selectedDesktop.size) { e.preventDefault(); copyDesktopSelection(true); } return; }
    if (e.ctrlKey && !e.altKey && key === 'v') { e.preventDefault(); pasteOnDesktop(); return; }
  }, true);

  window.addEventListener('keyup', e => {
    if (e.key === 'Meta' || e.key === 'OS') {
      if (metaDown && !metaCombo && isDesktopReady()) toggleFlyout('start');
      metaDown = false; metaCombo = false;
    }
  });
}

// ---------------------------------------------------------------------------
// Session lifecycle
// ---------------------------------------------------------------------------
export async function enterDesktop({ newAccount = false } = {}) {
  closeAllFlyouts();
  closeTaskView(true);
  selectedDesktop.clear();
  editingDesktopId = null;
  desktopPeek = false;
  widgetTodos = null;
  desktopEl.classList.add('active');
  desktopEl.setAttribute('aria-hidden', 'false');
  document.body.classList.add('desktop-active');
  applyVisualSettings();
  renderDesktopIcons();
  renderTaskbar();
  startTaskbarClock();
  if (newAccount) {
    setTimeout(() => {
      if (!state.user) return;
      pushNotification({
        app: 'Get Started', title: 'Welcome to Windows 11',
        body: 'Your local account is ready. Open Get Started to look around.',
        icon: appMeta('getstarted').icon,
        onClick: () => WM.openApp('getstarted'),
      });
    }, FAST ? 500 : 1500);
  }
}

export function resumeDesktop() {
  closeAllFlyouts();
  closeTaskView(true);
  desktopEl.classList.add('active');
  desktopEl.setAttribute('aria-hidden', 'false');
  document.body.classList.add('desktop-active');
  applyVisualSettings();
  renderDesktopIcons();
  renderTaskbar();
  startTaskbarClock();
}

export function leaveDesktop() {
  closeAllFlyouts();
  closeTaskView(true);
  closeContextMenus();
  stopTaskbarClock();
  desktopEl.classList.remove('active');
  desktopEl.setAttribute('aria-hidden', 'true');
  document.body.classList.remove('desktop-active');
  selectedDesktop.clear();
  editingDesktopId = null;
  widgetTodos = null;
}
