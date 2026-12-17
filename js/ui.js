// Shared Fluent UI primitives: context menus, dialogs, toasts, notifications, pickers.
import { $, esc, formatBytes, fmtDateTime, fmtTime, extOf, clamp, focusWithoutScroll } from './util.js';
import { G } from './data.js';
import * as VFS from './vfs.js';

export function glyph(code, cls = '') {
  return `<span class="glyph ${cls}" aria-hidden="true">${code}</span>`;
}
export function appIconTag(path, size = 20, cls = '') {
  return `<img class="ui-icon ${cls}" src="${esc(path)}" width="${size}" height="${size}" alt="" draggable="false">`;
}

// ---------------------------------------------------------------------------
// Context menus
// ---------------------------------------------------------------------------
const ctxLayer = () => document.getElementById('context-menu-layer');
let topMenuEl = null;

export function closeContextMenus() {
  const layer = ctxLayer();
  if (!layer) return;
  layer.innerHTML = '';
  layer.classList.remove('open');
  topMenuEl = null;
  document.removeEventListener('pointerdown', onDocPointerDown, true);
  document.removeEventListener('keydown', onCtxKeyDown, true);
  window.removeEventListener('blur', closeContextMenus);
  window.removeEventListener('resize', closeContextMenus);
}

function onDocPointerDown(e) {
  if (!e.target.closest('.context-menu')) closeContextMenus();
}
function onCtxKeyDown(e) {
  if (e.key === 'Escape') { e.stopPropagation(); closeContextMenus(); }
}

function buildMenu(items, opts, depth = 0) {
  const menu = document.createElement('div');
  menu.className = 'context-menu' + (opts.className ? ' ' + opts.className : '') + (opts.dark ? ' dark' : '');
  menu.setAttribute('role', 'menu');
  menu.style.minWidth = (opts.minWidth || (depth ? 200 : 240)) + 'px';

  const iconBar = Array.isArray(opts.iconBar) ? opts.iconBar : null;
  if (iconBar && depth === 0) {
    const bar = document.createElement('div');
    bar.className = 'ctx-iconbar';
    for (const item of iconBar) {
      const b = document.createElement('button');
      b.className = 'ctx-iconbtn' + (item.disabled ? ' disabled' : '');
      b.type = 'button';
      b.innerHTML = `${glyph(item.glyph)}<span>${esc(item.label)}</span>`;
      if (item.disabled) b.disabled = true;
      b.addEventListener('click', ev => {
        ev.stopPropagation();
        if (item.disabled) return;
        closeContextMenus();
        item.action && item.action();
      });
      bar.appendChild(b);
    }
    menu.appendChild(bar);
  }

  let lastWasSep = true;
  for (const raw of items) {
    if (!raw) continue;
    if (raw.sep || raw.type === 'separator') {
      if (!lastWasSep) {
        const s = document.createElement('div'); s.className = 'ctx-sep'; menu.appendChild(s); lastWasSep = true;
      }
      continue;
    }
    lastWasSep = false;
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'ctx-item' + (raw.disabled ? ' disabled' : '') + (raw.danger ? ' danger' : '');
    row.setAttribute('role', 'menuitem');
    if (raw.disabled) row.disabled = true;
    const leftIcon = raw.checked
      ? glyph(G.check, 'ctx-glyph check')
      : raw.glyph ? glyph(raw.glyph, 'ctx-glyph') : raw.icon ? `<img class="ctx-img" src="${esc(raw.icon)}" alt="">` : '<span class="ctx-glyph"></span>';
    row.innerHTML = `${leftIcon}<span class="ctx-label">${esc(raw.label)}</span>${raw.shortcut ? `<span class="ctx-shortcut">${esc(raw.shortcut)}</span>` : ''}${raw.submenu ? glyph(G.chevronRight, 'ctx-arrow') : ''}`;
    if (raw.submenu) {
      let subEl = null;
      const openSub = () => {
        menu.querySelectorAll(':scope > .ctx-item.sub-open').forEach(x => x.classList.remove('sub-open'));
        row.classList.add('sub-open');
        menu.querySelectorAll(':scope > .context-menu').forEach(x => x.remove());
        subEl = buildMenu(raw.submenu, { ...opts, className: opts.className, minWidth: 190 }, depth + 1);
        subEl.classList.add('ctx-submenu');
        menu.appendChild(subEl);
        const mr = menu.getBoundingClientRect(), rr = row.getBoundingClientRect(), sr = subEl.getBoundingClientRect();
        let left = menu.offsetWidth - 2;
        if (mr.left + left + sr.width > innerWidth - 8) left = -sr.width + 2;
        subEl.style.left = left + 'px';
        let top = rr.top - mr.top - 5;
        if (mr.top + top + sr.height > innerHeight - 8) top = innerHeight - 8 - mr.top - sr.height;
        subEl.style.top = Math.max(4, top) + 'px';
      };
      row.addEventListener('mouseenter', openSub);
      row.addEventListener('click', ev => { ev.stopPropagation(); openSub(); });
    } else {
      row.addEventListener('mouseenter', () => {
        menu.querySelectorAll(':scope > .ctx-item.sub-open').forEach(x => x.classList.remove('sub-open'));
        menu.querySelectorAll(':scope > .context-menu').forEach(x => x.remove());
      });
      row.addEventListener('click', ev => {
        ev.stopPropagation();
        if (raw.disabled) return;
        if (raw.keepOpen) { raw.action && raw.action(); return; }
        closeContextMenus();
        raw.action && raw.action();
      });
    }
    menu.appendChild(row);
  }
  return menu;
}

export function openContextMenu(items, x, y, opts = {}) {
  closeContextMenus();
  const layer = ctxLayer();
  if (!layer) return null;
  layer.classList.add('open');
  const menu = buildMenu(items, opts, 0);
  layer.appendChild(menu);
  topMenuEl = menu;
  const r = menu.getBoundingClientRect();
  let px = x, py = y;
  if (px + r.width > innerWidth - 8) px = Math.max(8, innerWidth - r.width - 8);
  if (py + r.height > innerHeight - 8) py = Math.max(8, innerHeight - r.height - 8);
  menu.style.left = px + 'px';
  menu.style.top = py + 'px';
  menu.style.visibility = 'visible';
  // Re-adjust after final positioning (submenus may need callback)
  opts.onPosition && opts.onPosition(menu);
  setTimeout(() => {
    document.addEventListener('pointerdown', onDocPointerDown, true);
    document.addEventListener('keydown', onCtxKeyDown, true);
    window.addEventListener('blur', closeContextMenus);
    window.addEventListener('resize', closeContextMenus);
  }, 0);
  return menu;
}

export function openContextMenuAt(items, anchor, opts = {}) {
  const r = anchor.getBoundingClientRect();
  return openContextMenu(items, r.left, r.bottom + 4, opts);
}

// ---------------------------------------------------------------------------
// Modal dialogs
// ---------------------------------------------------------------------------
const modalLayer = () => document.getElementById('modal-layer');

export function showDialog({ title = '', body = '', buttons = [{ label: 'OK', value: 'ok', primary: true }], width = 460, className = '', persistent = false, onMount = null, icon = null }) {
  return new Promise(resolve => {
    const layer = modalLayer();
    const wrap = document.createElement('div');
    wrap.className = 'modal-layer-inner';
    wrap.innerHTML = `
      <div class="modal-backdrop"></div>
      <div class="modal-dialog ${className}" role="dialog" aria-modal="true" style="width:${typeof width === 'number' ? width + 'px' : width}">
        ${title ? `<div class="modal-head">${icon ? `<img class="modal-icon" src="${esc(icon)}" alt="">` : ''}<div class="modal-title">${esc(title)}</div></div>` : ''}
        <div class="modal-body">${body}</div>
        <div class="modal-actions"></div>
      </div>`;
    const dialog = wrap.querySelector('.modal-dialog');
    const actions = wrap.querySelector('.modal-actions');
    let done = false;
    const finish = value => {
      if (done) return;
      done = true;
      document.removeEventListener('keydown', onKey, true);
      wrap.classList.add('closing');
      setTimeout(() => { wrap.remove(); if (!layer.children.length) layer.classList.remove('open'); }, 140);
      resolve(value);
    };
    buttons.forEach(b => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn' + (b.primary ? ' primary' : '') + (b.danger ? ' danger' : '');
      btn.textContent = b.label;
      btn.addEventListener('click', async () => {
        if (b.onClick) {
          const res = await b.onClick({ dialog, finish });
          if (res === false) return;
          if (res !== undefined) { finish(res); return; }
        }
        finish(b.value !== undefined ? b.value : b.label);
      });
      actions.appendChild(btn);
    });
    const onKey = e => {
      if (e.key === 'Escape' && !persistent) { e.stopPropagation(); finish(null); }
      else if (e.key === 'Enter' && !e.isComposing) {
        const t = e.target;
        if (t && t.tagName === 'TEXTAREA') return;
        const primary = actions.querySelector('.btn.primary');
        if (primary && dialog.contains(document.activeElement) || (primary && !modalLayer().classList.contains('nokey'))) {
          if (t && t.tagName === 'BUTTON' && actions.contains(t)) return;
          if (primary && (t?.tagName === 'INPUT' || t?.tagName === 'SELECT' || !t || t === document.body || dialog.contains(t))) {
            e.preventDefault(); e.stopPropagation(); primary.click();
          }
        }
      }
    };
    wrap.querySelector('.modal-backdrop').addEventListener('click', () => { if (!persistent) finish(null); });
    layer.appendChild(wrap);
    layer.classList.add('open');
    wrap.classList.add('opening');
    document.addEventListener('keydown', onKey, true);
    requestAnimationFrame(() => {
      const firstInput = dialog.querySelector('input:not([type=checkbox]), select, textarea');
      if (firstInput) { focusWithoutScroll(firstInput); if (firstInput.select && firstInput.type !== 'file') firstInput.select(); }
      else { const p = dialog.querySelector('.btn.primary'); p && focusWithoutScroll(p); }
      if (onMount) onMount(dialog, finish);
    });
    return dialog;
  });
}

export function showAlert({ title = 'Windows', message = '', detail = '', button = 'OK', icon = null, className = '' } = {}) {
  return showDialog({
    title, width: 430, className: 'dialog-alert ' + className, icon,
    body: `<div class="alert-message">${esc(message)}</div>${detail ? `<div class="alert-detail">${esc(detail)}</div>` : ''}`,
    buttons: [{ label: button, value: true, primary: true }],
  });
}

export function showConfirm({ title = 'Confirm', message = '', detail = '', confirmText = 'Yes', cancelText = 'No', danger = false, width = 430, icon = null } = {}) {
  return showDialog({
    title, width, icon, className: 'dialog-confirm',
    body: `<div class="alert-message">${esc(message)}</div>${detail ? `<div class="alert-detail">${esc(detail)}</div>` : ''}`,
    buttons: [
      { label: cancelText, value: false },
      { label: confirmText, value: true, primary: !danger, danger },
    ],
  }).then(v => v === true);
}

export function showPrompt({ title = '', label = '', value = '', placeholder = '', hint = '', confirmText = 'OK', cancelText = 'Cancel', validate = null, width = 440, selectStem = false, onMount = null } = {}) {
  return showDialog({
    title, width,
    body: `<label class="field-label">${esc(label)}</label><input class="text-field prompt-input" type="text" value="${esc(value)}" placeholder="${esc(placeholder)}" spellcheck="false" autocomplete="off"><div class="field-error" aria-live="polite"></div>${hint ? `<div class="field-hint">${esc(hint)}</div>` : ''}`,
    buttons: [
      { label: cancelText, value: null },
      {
        label: confirmText, primary: true,
        onClick: async ({ dialog }) => {
          const input = dialog.querySelector('.prompt-input');
          const errEl = dialog.querySelector('.field-error');
          const val = input.value.trim();
          const err = validate ? await validate(val) : null;
          if (err) { errEl.textContent = err; input.classList.add('invalid'); input.focus(); return false; }
          return val;
        },
      },
    ],
    onMount: (dialog, finish) => {
      const input = dialog.querySelector('.prompt-input');
      if (selectStem) {
        const dot = input.value.lastIndexOf('.');
        input.setSelectionRange(0, dot > 0 ? dot : input.value.length);
      }
      input.addEventListener('input', () => { input.classList.remove('invalid'); const e = dialog.querySelector('.field-error'); if (e) e.textContent = ''; });
      input.addEventListener('keydown', e => {
        if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); const p = dialog.querySelector('.btn.primary'); p && p.click(); }
      });
      onMount && onMount(input, finish);
    },
  });
}

// ---------------------------------------------------------------------------
// Toasts & notifications
// ---------------------------------------------------------------------------
export const notifications = [];
let toastSeq = 0;

export function showToast({ title = '', body = '', icon = null, app = null, onClick = null, duration = 4600, silent = false } = {}) {
  if (!silent) {
    const layer = document.getElementById('toast-layer');
    if (!layer) return;
    const el = document.createElement('div');
    el.className = 'toast';
    const id = 'toast_' + (++toastSeq);
    el.id = id;
    el.innerHTML = `${icon ? `<img class="toast-icon" src="${esc(icon)}" alt="">` : `<span class="toast-icon glyph">${G.info}</span>`}
      <div class="toast-text"><div class="toast-title">${esc(title)}</div>${body ? `<div class="toast-body">${esc(body)}</div>` : ''}</div>
      <button class="toast-close" type="button" aria-label="Dismiss">${glyph(G.close)}</button>`;
    const dismiss = () => {
      if (el.classList.contains('leaving')) return;
      el.classList.add('leaving');
      setTimeout(() => el.remove(), 240);
    };
    el.querySelector('.toast-close').addEventListener('click', ev => { ev.stopPropagation(); dismiss(); });
    el.addEventListener('click', () => { dismiss(); onClick && onClick(); });
    layer.appendChild(el);
    while (layer.children.length > 3) layer.firstElementChild.remove();
    setTimeout(dismiss, duration);
  }
}

export function pushNotification({ app = 'Windows', title = '', body = '', icon = null, onClick = null } = {}) {
  const item = { id: 'ntf_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6), app, title, body, icon, time: Date.now(), onClick };
  notifications.unshift(item);
  if (notifications.length > 30) notifications.pop();
  window.dispatchEvent(new CustomEvent('notifications-change'));
  showToast({ title, body, icon, app, onClick });
  return item;
}
export function getNotifications() { return notifications.slice(); }
export function clearNotifications() { notifications.length = 0; window.dispatchEvent(new CustomEvent('notifications-change')); }
export function dismissNotification(id) {
  const i = notifications.findIndex(n => n.id === id);
  if (i >= 0) { notifications.splice(i, 1); window.dispatchEvent(new CustomEvent('notifications-change')); }
}
export function notify({ app = 'Windows', title, body, icon }) {
  return pushNotification({ app, title, body, icon });
}

export function requestOpenNode(id, opts = {}) {
  window.dispatchEvent(new CustomEvent('win11:open-node', { detail: { id, ...opts } }));
}

// ---------------------------------------------------------------------------
// File properties
// ---------------------------------------------------------------------------
export async function showProperties(nodeOrId) {
  const node = typeof nodeOrId === 'string' ? VFS.getNode(nodeOrId) : nodeOrId;
  if (!node) return;
  const isFolder = node.type === 'folder';
  const stats = VFS.getStats(node);
  const loc = node.id === 'C:' ? 'This PC' : VFS.pathOf(VFS.getNode(node.parentId) || node) || 'This PC';
  const icon = VFS.iconFor(node);
  const rows = [
    ['Type', VFS.getTypeName(node)],
    ['Location', loc],
    isFolder ? ['Contains', `${stats.files} file${stats.files === 1 ? '' : 's'}, ${stats.folders} folder${stats.folders === 1 ? '' : 's'}`] : null,
    isFolder ? ['Size', formatBytes(VFS.getFolderSize(node.id))] : ['Size', formatBytes(VFS.nodeSize(node))],
    ['Created', fmtDateTime(node.createdAt)],
    ['Modified', fmtDateTime(node.modifiedAt)],
    ['Stored in', 'IndexedDB · win11-replica › fs'],
  ].filter(Boolean);
  // Let the attributes row show up in an Explorer-free Properties dialog.
  await showDialog({
    title: `${stripExtName(node.name)} Properties`, width: 440, className: 'dialog-properties', icon,
    body: `<div class="prop-head"><img src="${esc(icon)}" width="40" height="40" alt=""><div class="prop-name">${esc(node.name)}</div></div>
      <div class="prop-table">${rows.map(([k, v]) => `<div class="prop-row"><div class="prop-k">${esc(k)}:</div><div class="prop-v">${esc(v)}</div></div>`).join('')}</div>`,
    buttons: [{ label: 'OK', value: true, primary: true }],
  });
}
function stripExtName(name) {
  const i = name.lastIndexOf('.');
  return i > 0 ? name.slice(0, i) : name;
}

// ---------------------------------------------------------------------------
// Save As / Open pickers (shared by Notepad, Word, Excel, PowerPoint, Paint)
// ---------------------------------------------------------------------------
export async function chooseSaveLocation({ title = 'Save As', initialFolderId = null, fileName = 'Untitled.txt', typeLabel = 'Text Document', ext = 'txt', extraHtml = '' } = {}) {
  const owner = VFS.currentOwner();
  const folders = VFS.folderItemsForPicker(owner);
  const preferred = initialFolderId || (VFS.getSpecial('Documents') && VFS.getSpecial('Documents').id) || (VFS.getSpecial('Desktop') && VFS.getSpecial('Desktop').id);
  const normalizeExt = name => {
    const n = name.trim();
    if (!ext) return n;
    return extOf(n) ? n : `${n}.${ext}`;
  };
  const result = await showDialog({
    title, width: 520, className: 'dialog-save',
    body: `
      <label class="field-label">Save in</label>
      <select class="text-field save-folder">${folders.map(f => `<option value="${esc(f.node.id)}" ${f.node.id === preferred ? 'selected' : ''}>${esc(f.path)}</option>`).join('')}</select>
      <label class="field-label" style="margin-top:12px">File name</label>
      <input class="text-field save-name" type="text" value="${esc(fileName)}" spellcheck="false" autocomplete="off">
      <div class="field-error" aria-live="polite"></div>
      <div class="field-hint">Save as type: ${esc(typeLabel)} (*.${esc(ext || 'all')})</div>
      ${extraHtml}`,
    buttons: [
      { label: 'Cancel', value: null },
      {
        label: 'Save', primary: true,
        onClick: ({ dialog }) => {
          const folderId = dialog.querySelector('.save-folder').value;
          const name = normalizeExt(dialog.querySelector('.save-name').value);
          const err = VFS.nameError(name, folderId, null, 'file');
          const input = dialog.querySelector('.save-name');
          if (!name || err) {
            const e = dialog.querySelector('.field-error'); if (e) e.textContent = err || 'Enter a file name.';
            input.classList.add('invalid'); input.focus(); return false;
          }
          return { folderId, name };
        },
      },
    ],
    onMount: dialog => {
      const input = dialog.querySelector('.save-name');
      const dot = input.value.lastIndexOf('.');
      input.setSelectionRange(0, dot > 0 ? dot : input.value.length);
      input.addEventListener('input', () => { input.classList.remove('invalid'); const e = dialog.querySelector('.field-error'); if (e) e.textContent = ''; });
    },
  });
  return result;
}

export async function pickVfsFile({ title = 'Open', filter = null, initialFolderId = null } = {}) {
  const owner = VFS.currentOwner();
  const all = VFS.ownerNodes(owner).filter(n => n.type === 'file' && (!filter || filter(n)));
  all.sort((a, b) => (b.modifiedAt || 0) - (a.modifiedAt || 0));
  let selectedId = all[0]?.id || null;
  const body = `
    <div class="picker-search"><span class="glyph">${G.search}</span><input class="text-field picker-filter" placeholder="Search files" spellcheck="false"></div>
    <div class="picker-list" role="listbox">
      ${all.length ? all.map(n => `<button type="button" class="picker-item ${n.id === selectedId ? 'selected' : ''}" data-id="${esc(n.id)}" role="option"><img src="${esc(VFS.iconFor(n))}" width="24" height="24" alt=""><span class="picker-name">${esc(n.name)}</span><span class="picker-loc">${esc(VFS.pathOf(VFS.getNode(n.parentId) || n))}</span></button>`).join('') : '<div class="picker-empty">No files of this type yet.</div>'}
    </div>`;
  const res = await showDialog({
    title, width: 580, className: 'dialog-picker', body,
    buttons: [
      { label: 'Cancel', value: null },
      { label: 'Open', primary: true, onClick: ({ dialog }) => dialog.querySelector('.picker-item.selected')?.dataset.id || false },
    ],
    onMount: (dialog, finish) => {
      const list = dialog.querySelector('.picker-list');
      list.addEventListener('click', e => {
        const item = e.target.closest('.picker-item');
        if (!item) return;
        list.querySelectorAll('.picker-item.selected').forEach(x => x.classList.remove('selected'));
        item.classList.add('selected'); selectedId = item.dataset.id;
      });
      list.addEventListener('dblclick', e => {
        const item = e.target.closest('.picker-item');
        if (item) { selectedId = item.dataset.id; finish(selectedId); }
      });
      dialog.querySelector('.picker-filter').addEventListener('input', e => {
        const q = e.target.value.trim().toLowerCase();
        list.querySelectorAll('.picker-item').forEach(el => {
          const txt = el.textContent.toLowerCase();
          el.style.display = !q || txt.includes(q) ? '' : 'none';
        });
      });
    },
  });
  return res ? VFS.getNode(res) : null;
}
