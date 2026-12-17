// Window manager: draggable, resizable, snappable Windows 11-style windows.
import { APPS, appMeta, G } from './data.js';
import { $, clamp, esc } from './util.js';
import { mountApp } from './apps/index.js';

const TASKBAR_H = 48;
const SNAP_GAP = 6;
const windows = [];
let zTop = 100;
let cascade = 0;
let activeId = null;
let winSeq = 0;

function emitWm(action, detail = {}) {
  window.dispatchEvent(new CustomEvent('wm-change', { detail: { action, windows: getWindows(), activeId, ...detail } }));
}
export function onWmChange(fn) {
  const h = e => fn(e.detail || {});
  window.addEventListener('wm-change', h);
  return () => window.removeEventListener('wm-change', h);
}

export function workArea() { return { w: window.innerWidth, h: Math.max(200, window.innerHeight - TASKBAR_H) }; }

export function snapRect(id) {
  const { w: W, h: H } = workArea();
  const g = SNAP_GAP;
  const halfW = Math.floor((W - g) / 2);
  const halfH = Math.floor((H - g) / 2);
  const thirdW = Math.floor((W - 2 * g) / 3);
  switch (id) {
    case 'max': return { x: 0, y: 0, w: W, h: H };
    case 'left-half': return { x: 0, y: 0, w: halfW, h: H };
    case 'right-half': return { x: halfW + g, y: 0, w: W - halfW - g, h: H };
    case 'left-two-thirds': return { x: 0, y: 0, w: thirdW * 2 + g, h: H };
    case 'right-third': return { x: thirdW * 2 + 2 * g, y: 0, w: W - thirdW * 2 - 2 * g, h: H };
    case 'left-third': return { x: 0, y: 0, w: thirdW, h: H };
    case 'right-two-thirds': return { x: thirdW + g, y: 0, w: W - thirdW - g, h: H };
    case 'left-top': return { x: 0, y: 0, w: halfW, h: halfH };
    case 'right-top': return { x: halfW + g, y: 0, w: W - halfW - g, h: halfH };
    case 'left-bottom': return { x: 0, y: halfH + g, w: halfW, h: H - halfH - g };
    case 'right-bottom': return { x: halfW + g, y: halfH + g, w: W - halfW - g, h: H - halfH - g };
    default: return { x: 0, y: 0, w: W, h: H };
  }
}

const SNAP_BUTTON_TITLES = {
  'left-half': 'Snap window to the left half',
  'right-half': 'Snap window to the right half',
  'left-two-thirds': 'Snap window to the left two thirds',
  'right-third': 'Snap window to the right third',
  'left-third': 'Snap window to the left third',
  'right-two-thirds': 'Snap window to the right two thirds',
  'left-top': 'Snap window to the top left',
  'right-top': 'Snap window to the top right',
  'left-bottom': 'Snap window to the bottom left',
  'right-bottom': 'Snap window to the bottom right',
};

function snapLayoutHtml() {
  const cell = id => `<button type="button" class="snap-cell" data-snap="${id}" title="${SNAP_BUTTON_TITLES[id]}" aria-label="${SNAP_BUTTON_TITLES[id]}"></button>`;
  return `
    <div class="snap-flyout" role="dialog" aria-label="Snap layouts">
      <div class="snap-flyout-title">Snap layouts</div>
      <div class="snap-options">
        <div class="snap-opt" data-layout="halves">${cell('left-half')}${cell('right-half')}</div>
        <div class="snap-opt" data-layout="wide-left">${cell('left-two-thirds')}${cell('right-third')}</div>
        <div class="snap-opt" data-layout="wide-right">${cell('left-third')}${cell('right-two-thirds')}</div>
        <div class="snap-opt" data-layout="quad">${cell('left-top')}${cell('right-top')}${cell('left-bottom')}${cell('right-bottom')}</div>
      </div>
    </div>`;
}

function getWin(id) { return windows.find(w => w.id === id) || null; }
export function getWindow(id) { return getWin(id); }

export function getWindows() {
  return windows.filter(w => !w.destroyed).sort((a, b) => a.z - b.z).map(w => ({
    id: w.id, appId: w.appId, title: w.title, icon: w.icon, minimized: !!w.minimized,
    state: w.state, snap: w.snap, active: w.id === activeId, x: w.x, y: w.y, w: w.w, h: w.h,
  }));
}
export function getActiveWindow() { return activeId ? getWin(activeId) : null; }
export function getActiveWindowId() { return activeId; }
export function isAppRunning(appId) { return windows.some(w => w.appId === appId && !w.destroyed); }

function setBounds(win, b, animate = false) {
  win.x = Math.round(b.x); win.y = Math.round(b.y); win.w = Math.round(b.w); win.h = Math.round(b.h);
  if (animate) {
    win.el.classList.add('bounds-anim');
    clearTimeout(win._boundsTimer);
    win._boundsTimer = setTimeout(() => win.el.classList.remove('bounds-anim'), 240);
  }
  win.el.style.left = win.x + 'px';
  win.el.style.top = win.y + 'px';
  win.el.style.width = win.w + 'px';
  win.el.style.height = win.h + 'px';
}

function updateMaxGlyph(win) {
  const btn = win.el.querySelector('.win-ctrl.max .glyph');
  if (btn) btn.textContent = win.state === 'maximized' ? G.restore : G.maximize;
  const mb = win.el.querySelector('.win-ctrl.max');
  if (mb) mb.title = win.state === 'maximized' ? 'Restore Down' : 'Maximize';
  win.el.classList.toggle('maximized', win.state === 'maximized');
  win.el.classList.toggle('snapped', win.state === 'snapped');
}

export function focusWindow(id) {
  const win = getWin(id);
  if (!win || win.destroyed) return;
  if (win.minimized) { restoreFromMinimize(win); return; }
  if (activeId === id && win.el.classList.contains('active')) return;
  activeId = id;
  win.z = ++zTop;
  win.el.style.zIndex = win.z;
  for (const w of windows) w.el.classList.toggle('active', w.id === id);
  emitWm('focus', { id });
}

function blurAll() {
  activeId = null;
  for (const w of windows) w.el.classList.remove('active');
  emitWm('blur');
}
export function clearActiveWindow() { if (activeId) blurAll(); }

function nextTopWindow(exclude = null) {
  let best = null;
  for (const w of windows) {
    if (w.destroyed || w.minimized || w.id === exclude) continue;
    if (!best || w.z > best.z) best = w;
  }
  return best;
}

export function minimizeWindow(id) {
  const win = getWin(id);
  if (!win || win.minimized) return;
  win.el.classList.add('minimizing');
  win.el.style.pointerEvents = 'none';
  setTimeout(() => {
    if (win.destroyed) return;
    win.minimized = true;
    win.el.classList.add('minimized');
    win.el.classList.remove('minimizing');
    win.el.style.pointerEvents = '';
    if (activeId === id) {
      const next = nextTopWindow(id);
      if (next) focusWindow(next.id); else blurAll();
    }
    emitWm('minimize', { id });
  }, 190);
}

export function restoreMinimizedWindow(id) {
  const win = getWin(id);
  if (win && win.minimized) restoreFromMinimize(win);
}

function restoreFromMinimize(win) {
  win.minimized = false;
  win.el.classList.remove('minimized');
  win.el.classList.add('restoring');
  clearTimeout(win._restoreTimer);
  win._restoreTimer = setTimeout(() => win.el.classList.remove('restoring'), 260);
  activeId = win.id;
  win.z = ++zTop;
  win.el.style.zIndex = win.z;
  for (const w of windows) w.el.classList.toggle('active', w.id === win.id);
  emitWm('restore', { id: win.id });
  setTimeout(() => win.controller?.onResize?.({ w: win.w, h: win.h }), 20);
}

function toggleMinimizeFromTaskbar(id) {
  const win = getWin(id);
  if (!win) return;
  if (win.minimized) restoreFromMinimize(win);
  else if (activeId === id) minimizeWindow(id);
  else focusWindow(id);
}

export function maximizeWindow(id) {
  const win = getWin(id);
  if (!win) return;
  if (win.state !== 'maximized') {
    if (win.state === 'normal') win.prevBounds = { x: win.x, y: win.y, w: win.w, h: win.h };
    win.state = 'maximized'; win.snap = null;
    updateMaxGlyph(win);
    const r = snapRect('max');
    setBounds(win, r, true);
    setTimeout(() => win.controller?.onResize?.({ w: r.w, h: r.h }), 20);
    emitWm('maximize', { id });
  } else {
    restoreWindow(win);
  }
}

export function restoreWindow(winOrId) {
  const win = typeof winOrId === 'string' ? getWin(winOrId) : winOrId;
  if (!win) return;
  const { w: vw, h: vh } = workArea();
  const prev = win.prevBounds || { x: 60, y: 40, w: Math.min(1000, vw - 80), h: Math.min(660, vh - 60) };
  win.state = 'normal'; win.snap = null;
  updateMaxGlyph(win);
  const nw = Math.min(prev.w, vw - 16), nh = Math.min(prev.h, vh - 16);
  const nb = { x: clamp(prev.x, 0, Math.max(0, vw - nw)), y: clamp(prev.y, 0, Math.max(0, vh - nh)), w: nw, h: nh };
  setBounds(win, nb, true);
  setTimeout(() => win.controller?.onResize?.({ w: nb.w, h: nb.h }), 20);
  emitWm('restore', { id: win.id });
}

export function snapWindow(id, snapId) {
  const win = getWin(id);
  if (!win) return;
  if (win.state === 'normal' && !win._keepPrevBounds) win.prevBounds = { x: win.x, y: win.y, w: win.w, h: win.h };
  win._keepPrevBounds = false;
  if (snapId === 'max') { maximizeWindow(id); return; }
  win.state = 'snapped'; win.snap = snapId;
  updateMaxGlyph(win);
  const r = snapRect(snapId);
  setBounds(win, r, true);
  setTimeout(() => win.controller?.onResize?.({ w: r.w, h: r.h }), 20);
  emitWm('snap', { id, snap: snapId });
}

export function toggleMaximizeWindow(id) {
  const win = getWin(id);
  if (!win) return;
  if (win.state !== 'maximized') maximizeWindow(id);
  else restoreWindow(win);
}

let snapPreviewEl = null;
function showSnapPreview(snapId) {
  if (!snapPreviewEl) snapPreviewEl = document.getElementById('snap-preview');
  if (!snapPreviewEl) return;
  if (!snapId) { snapPreviewEl.classList.remove('show'); return; }
  const r = snapRect(snapId);
  snapPreviewEl.style.left = r.x + 'px';
  snapPreviewEl.style.top = r.y + 'px';
  snapPreviewEl.style.width = r.w + 'px';
  snapPreviewEl.style.height = r.h + 'px';
  snapPreviewEl.classList.add('show');
}
function hideSnapPreview() {
  if (snapPreviewEl) snapPreviewEl.classList.remove('show');
}

function attachDrag(win) {
  const titlebar = win.el.querySelector('.win-titlebar');
  titlebar.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    if (e.target.closest('.win-controls, .snap-flyout, button, input')) return;
    focusWindow(win.id);
    hideSnapFlyout(win);
    beginDrag(win, e);
  });
  titlebar.addEventListener('dblclick', e => {
    if (e.target.closest('.win-controls, button, input')) return;
    if (win.state === 'normal') maximizeWindow(win.id);
    else restoreWindow(win);
  });
}

function beginDrag(win, e) {
  const startX = e.clientX, startY = e.clientY;
  let baseX = win.x, baseY = win.y, baseW = win.w, baseH = win.h;
  const wasTiled = win.state === 'maximized' || win.state === 'snapped';
  let restoredFromTiled = false;
  const origPrev = win.prevBounds ? { ...win.prevBounds } : null;
  let pending = null;
  let anchorX = startX, anchorY = startY, anchorBaseX = baseX, anchorBaseY = baseY;
  win.el.classList.add('dragging');
  const { w: vw, h: vh } = workArea();

  const onMove = ev => {
    const dx = ev.clientX - startX, dy = ev.clientY - startY;
    if (wasTiled && !restoredFromTiled && (Math.abs(dx) > 6 || Math.abs(dy) > 6)) {
      restoredFromTiled = true;
      win.state = 'normal'; win.snap = null;
      updateMaxGlyph(win);
      const prev = origPrev || { x: 80, y: 60, w: Math.min(980, vw - 80), h: Math.min(640, vh - 60) };
      const rw = Math.min(prev.w, vw - 16), rh = Math.min(prev.h, vh - 16);
      const nx = clamp(ev.clientX - rw / 2, 0, Math.max(0, vw - rw));
      const ny = clamp(ev.clientY - 18, 0, Math.max(0, vh - 60));
      anchorX = ev.clientX; anchorY = ev.clientY; anchorBaseX = nx; anchorBaseY = ny;
      setBounds(win, { x: nx, y: ny, w: rw, h: rh }, false);
    }
    let nx, ny;
    if (restoredFromTiled) { nx = anchorBaseX + (ev.clientX - anchorX); ny = anchorBaseY + (ev.clientY - anchorY); }
    else { nx = baseX + dx; ny = baseY + dy; }
    ny = Math.max(0, ny);
    nx = clamp(nx, -win.w + 90, vw - 90);
    setBounds(win, { x: nx, y: Math.min(ny, vh - 32), w: win.w, h: win.h }, false);

    // Edge snap intent.
    let target = null;
    if (ev.clientY <= 4) target = 'max';
    else if (ev.clientX <= 4) target = 'left-half';
    else if (ev.clientX >= window.innerWidth - 5) target = 'right-half';
    if (target !== pending) { pending = target; showSnapPreview(pending); }
  };

  const onUp = () => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onUp);
    win.el.classList.remove('dragging');
    hideSnapPreview();
    if (pending) {
      win.prevBounds = origPrev || { x: clamp(win.x, 20, vw - 300), y: 40, w: Math.min(960, vw - 80), h: Math.min(620, vh - 60) };
      win._keepPrevBounds = true;
      if (pending === 'max') maximizeWindow(win.id);
      else snapWindow(win.id, pending);
    } else {
      // Keep the window reachable inside the work area.
      const b = { x: clamp(win.x, -win.w + 110, vw - 110), y: clamp(win.y, 0, vh - 34), w: win.w, h: win.h };
      setBounds(win, b, false);
      win.controller?.onResize?.({ w: win.w, h: win.h });
      emitWm('move', { id: win.id });
    }
  };
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
}

function attachResize(win) {
  const dirs = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];
  win.el.querySelectorAll('.win-resizer').forEach(handle => {
    handle.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      e.preventDefault(); e.stopPropagation();
      focusWindow(win.id);
      if (win.state !== 'normal') return;
      const dir = handle.dataset.dir;
      const startX = e.clientX, startY = e.clientY;
      const b0 = { x: win.x, y: win.y, w: win.w, h: win.h };
      const minW = win.meta.minW || 420, minH = win.meta.minH || 320;
      const { w: vw, h: vh } = workArea();
      win.el.classList.add('resizing');
      const onMove = ev => {
        const dx = ev.clientX - startX, dy = ev.clientY - startY;
        let x = b0.x, y = b0.y, w = b0.w, h = b0.h;
        if (dir.includes('e')) w = clamp(b0.w + dx, minW, vw - b0.x);
        if (dir.includes('s')) h = clamp(b0.h + dy, minH, vh - b0.y);
        if (dir.includes('w')) {
          const maxLeft = b0.x + b0.w - minW;
          const nx = clamp(b0.x + dx, 0, maxLeft);
          w = b0.w + (b0.x - nx); x = nx;
        }
        if (dir.includes('n')) {
          const maxTop = b0.y + b0.h - minH;
          const ny = clamp(b0.y + dy, 0, maxTop);
          h = b0.h + (b0.y - ny); y = ny;
        }
        setBounds(win, { x, y, w, h }, false);
        win.controller?.onResize?.({ w, h });
      };
      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        win.el.classList.remove('resizing');
        emitWm('resize', { id: win.id });
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    });
  });
}

function hideSnapFlyout(win) {
  clearTimeout(win._snapShowTimer);
  clearTimeout(win._snapHideTimer);
  const f = win.el.querySelector('.snap-flyout');
  if (f) f.classList.remove('show');
}

function attachSnapFlyout(win) {
  const wrap = win.el.querySelector('.win-max-wrap');
  const flyout = win.el.querySelector('.snap-flyout');
  if (!wrap || !flyout) return;
  wrap.addEventListener('mouseenter', () => {
    clearTimeout(win._snapHideTimer);
    clearTimeout(win._snapShowTimer);
    win._snapShowTimer = setTimeout(() => {
      if (!win.destroyed) flyout.classList.add('show');
    }, 420);
  });
  wrap.addEventListener('mouseleave', () => {
    clearTimeout(win._snapShowTimer);
    win._snapHideTimer = setTimeout(() => {
      if (!flyout.matches(':hover')) flyout.classList.remove('show');
    }, 260);
  });
  flyout.addEventListener('mouseenter', () => clearTimeout(win._snapHideTimer));
  flyout.addEventListener('mouseleave', () => flyout.classList.remove('show'));
  flyout.querySelectorAll('.snap-cell').forEach(cell => {
    cell.addEventListener('click', e => {
      e.stopPropagation();
      const snap = cell.dataset.snap;
      flyout.classList.remove('show');
      snapWindow(win.id, snap);
    });
  });
}

export async function closeWindow(id, { force = false } = {}) {
  const win = getWin(id);
  if (!win || win.destroyed) return false;
  if (!force) {
    try {
      if (win.controller?.onBeforeClose) {
        const ok = await win.controller.onBeforeClose();
        if (ok === false) return false;
      }
    } catch (err) { console.error('onBeforeClose error', err); }
  }
  if (win.destroyed) return true;
  win.destroyed = true;
  hideSnapFlyout(win);
  clearTimeout(win._boundsTimer);
  clearTimeout(win._snapShowTimer);
  clearTimeout(win._snapHideTimer);
  if (!force) {
    win.el.classList.add('closing');
    await new Promise(r => setTimeout(r, 150));
  }
  try { win.controller?.onClose?.(); } catch (err) { console.error(err); }
  win.el.remove();
  const idx = windows.indexOf(win);
  if (idx >= 0) windows.splice(idx, 1);
  if (activeId === id) {
    activeId = null;
    const next = nextTopWindow(id);
    if (next) focusWindow(next.id);
  }
  emitWm('close', { id, appId: win.appId });
  return true;
}

export async function closeAllWindows({ force = true } = {}) {
  const list = windows.slice();
  for (const w of list) {
    if (force) { w.destroyed = true; try { w.controller?.onClose?.(); } catch (_) {} w.el.remove(); }
    else await closeWindow(w.id);
  }
  if (force) {
    windows.length = 0;
    activeId = null;
    zTop = 100;
    cascade = 0;
    emitWm('close-all');
  }
}

export function focusOrMinimizeApp(appId) {
  const list = windows.filter(w => w.appId === appId && !w.destroyed).sort((a, b) => b.z - a.z);
  if (!list.length) return false;
  const top = list[0];
  if (!top.minimized && activeId === top.id) minimizeWindow(top.id);
  else if (top.minimized) restoreFromMinimize(top);
  else focusWindow(top.id);
  return true;
}

export function activeAppId() { return activeId ? getWin(activeId)?.appId : null; }
export function isWindowActive(id) { return activeId === id; }

export async function openApp(appId, args = {}, options = {}) {
  const meta = appMeta(appId);
  if (!options.forceNew && !meta.multi) {
    const existing = windows.find(w => w.appId === appId && !w.destroyed);
    if (existing) {
      if (existing.minimized) restoreFromMinimize(existing);
      else focusWindow(existing.id);
      try { existing.controller?.onArgs?.(args); } catch (err) { console.error(err); }
      return existing;
    }
  }
  // If explicitly asked for a new instance of a multi-instance app, still reuse a hidden one only for non-multi.
  const { w: vw, h: vh } = workArea();
  const w = Math.min(options.width || meta.w || 900, Math.max(320, vw - 16));
  const h = Math.min(options.height || meta.h || 600, Math.max(260, vh - 16));
  const off = (cascade++ % 5) * 24;
  const x = clamp(Math.round((vw - w) / 2 - 36 + off), 8, Math.max(8, vw - w - 8));
  const y = clamp(Math.round((vh - h) / 2 - 24 + off), 8, Math.max(8, vh - h - 8));

  const id = `win_${++winSeq}`;
  const el = document.createElement('div');
  el.className = `window app-${appId} opening`;
  el.dataset.winId = id;
  el.dataset.app = appId;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', options.title || meta.name);
  el.style.zIndex = ++zTop;
  el.innerHTML = `
    <div class="win-titlebar" data-drag-handle>
      <div class="win-title-wrap">
        <img class="win-app-icon" src="${esc(meta.icon)}" alt="" draggable="false">
        <span class="win-title">${esc(options.title || meta.name)}</span>
      </div>
      <div class="win-controls">
        <button type="button" class="win-ctrl min" title="Minimize" aria-label="Minimize"><span class="glyph">${G.minimize}</span></button>
        <div class="win-max-wrap">
          <button type="button" class="win-ctrl max" title="Maximize" aria-label="Maximize"><span class="glyph">${G.maximize}</span></button>
          ${snapLayoutHtml()}
        </div>
        <button type="button" class="win-ctrl close" title="Close" aria-label="Close"><span class="glyph">${G.closeSmall}</span></button>
      </div>
    </div>
    <div class="win-body"></div>
    <div class="win-resizers">
      ${['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'].map(d => `<div class="win-resizer res-${d}" data-dir="${d}"></div>`).join('')}
    </div>`;

  const win = {
    id, appId, title: options.title || meta.name, icon: options.icon || meta.icon, meta,
    el, body: el.querySelector('.win-body'), x, y, w, h, prevBounds: null,
    state: 'normal', snap: null, minimized: false, z: zTop, controller: null, destroyed: false, openedAt: Date.now(),
  };
  windows.push(win);
  $('#window-layer').appendChild(el);
  setBounds(win, { x, y, w, h }, false);

  // Buttons
  el.querySelector('.win-ctrl.min').addEventListener('click', e => { e.stopPropagation(); minimizeWindow(id); });
  el.querySelector('.win-ctrl.max').addEventListener('click', e => { e.stopPropagation(); hideSnapFlyout(win); toggleMaximizeWindow(id); });
  el.querySelector('.win-ctrl.close').addEventListener('click', e => { e.stopPropagation(); closeWindow(id); });
  el.querySelector('.win-titlebar').addEventListener('contextmenu', e => {
    // Windows 11 system menu via right-click on title bar.
    e.preventDefault(); e.stopPropagation();
    // Lazy import to avoid a hard circular dependency at module load.
    import('./ui.js').then(ui => {
      ui.openContextMenu([
        { label: 'Restore', glyph: G.restore, disabled: win.state === 'normal', action: () => restoreWindow(win) },
        { label: 'Move', glyph: G.sort, disabled: win.state !== 'normal' },
        { label: 'Size', glyph: G.maximize, disabled: win.state !== 'normal' },
        { label: 'Minimize', glyph: G.minimize, action: () => minimizeWindow(id) },
        { label: 'Maximize', glyph: G.maximize, disabled: win.state === 'maximized', action: () => maximizeWindow(id) },
        { sep: true },
        { label: 'Close', glyph: G.closeSmall, shortcut: 'Alt+F4', action: () => closeWindow(id) },
      ], e.clientX, e.clientY, { minWidth: 190 });
    });
  });
  el.addEventListener('pointerdown', () => focusWindow(id), true);

  attachDrag(win);
  attachResize(win);
  attachSnapFlyout(win);

  // Open animation cleanup
  setTimeout(() => el.classList.remove('opening'), 300);

  focusWindow(id);
  emitWm('open', { id, appId });

  const ctx = {
    winId: id, appId, root: win.body, args, windowEl: el, meta,
    setTitle(title, icon) { win.title = title || win.title; if (title) el.querySelector('.win-title').textContent = title; if (icon) { win.icon = icon; el.querySelector('.win-app-icon').src = icon; } emitWm('title', { id }); },
    close() { return closeWindow(id); },
    minimize() { minimizeWindow(id); },
    maximize() { maximizeWindow(id); },
    restore() { restoreWindow(win); },
    snap(snapId) { snapWindow(id, snapId); },
    openApp, getWindows, focus() { focusWindow(id); },
    isActive: () => activeId === id,
    setChromeClass(cls) { el.classList.add(cls); },
  };

  try {
    win.controller = await mountApp(appId, ctx);
  } catch (err) {
    console.error('Failed to mount app', appId, err);
    win.body.innerHTML = `<div class="app-error"><div class="glyph">${G.warning}</div><div>Something went wrong while opening ${esc(meta.name)}.</div></div>`;
  }
  emitWm('mounted', { id, appId });
  return win;
}

export function handleViewportResize() {
  const { w: vw, h: vh } = workArea();
  for (const win of windows) {
    if (win.destroyed) continue;
    if (win.state === 'maximized') {
      setBounds(win, snapRect('max'), false);
    } else if (win.state === 'snapped' && win.snap) {
      setBounds(win, snapRect(win.snap), false);
    } else {
      const w = Math.min(win.w, vw - 8), h = Math.min(win.h, vh - 8);
      const x = clamp(win.x, -w + 100, vw - 100), y = clamp(win.y, 0, Math.max(0, vh - 34));
      setBounds(win, { x, y, w, h }, false);
    }
    try { win.controller?.onResize?.({ w: win.w, h: win.h }); } catch (_) {}
  }
}

window.addEventListener('resize', handleViewportResize);
