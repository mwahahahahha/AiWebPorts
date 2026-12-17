// Notepad — tabbed plain text editor backed by the virtual file system.
import { G, appMeta } from '../data.js';
import * as VFS from '../vfs.js';
import { esc, uid, extOf, fmtTime, fmtShortDate } from '../util.js';
import { openContextMenuAt, showDialog, showAlert, showToast, chooseSaveLocation, pickVfsFile } from '../ui.js';

export async function mountNotepad(ctx) {
  const root = ctx.root;
  ctx.setChromeClass('notepad-window');
  const S = { tabs: [], activeId: null, zoom: 100, wordWrap: true, showStatus: true };

  root.innerHTML = `<div class="notepad">
    <div class="np-tabs" id="np-tabs" role="tablist"></div>
    <div class="np-toolbar">
      <button type="button" class="np-menu-btn" data-menu="file">File</button>
      <button type="button" class="np-menu-btn" data-menu="edit">Edit</button>
      <button type="button" class="np-menu-btn" data-menu="view">View</button>
      <div class="np-toolbar-spacer"></div>
      <button type="button" class="np-icon-btn" data-np="settings" title="Settings" aria-label="Settings"><span class="glyph">${G.settings}</span></button>
    </div>
    <textarea class="np-editor" id="np-editor" spellcheck="false" autocomplete="off" autocapitalize="off" aria-label="Text editor"></textarea>
    <div class="np-status" id="np-status"><span id="np-pos">Ln 1, Col 1</span><span id="np-zoom">100%</span><span>Windows (CRLF)</span><span>UTF-8</span></div>
  </div>`;

  const tabsEl = root.querySelector('#np-tabs');
  const editor = root.querySelector('#np-editor');
  const statusEl = root.querySelector('#np-status');
  const posEl = root.querySelector('#np-pos');
  const zoomEl = root.querySelector('#np-zoom');

  const activeTab = () => S.tabs.find(t => t.id === S.activeId) || null;

  function makeTab({ fileId = null, title = 'Untitled', content = '', savedContent = content } = {}) {
    return { id: uid('tab'), fileId, title, content, savedContent, dirty: content !== savedContent };
  }
  function openFileInTab(fileId) {
    const existing = S.tabs.find(t => t.fileId === fileId);
    if (existing) { activateTab(existing.id); return; }
    const node = VFS.getNode(fileId);
    if (!node || node.type !== 'file') { showAlert({ title: 'Notepad', message: 'This file could not be opened.' }); return; }
    const content = typeof node.content === 'string' ? node.content : '';
    const tab = makeTab({ fileId: node.id, title: node.name, content, savedContent: content });
    S.tabs.push(tab);
    activateTab(tab.id);
  }
  function newTab() {
    const tab = makeTab({});
    S.tabs.push(tab);
    activateTab(tab.id);
  }
  function activateTab(id) {
    const cur = activeTab();
    if (cur) cur.content = editor.value;
    S.activeId = id;
    const tab = activeTab();
    if (!tab) return;
    editor.value = tab.content;
    editor.style.whiteSpace = S.wordWrap ? 'pre-wrap' : 'pre';
    editor.style.overflowX = S.wordWrap ? 'hidden' : 'auto';
    editor.style.fontSize = `${(14 * S.zoom / 100).toFixed(1)}px`;
    renderTabs();
    updateTitle();
    updateStatus();
    editor.focus();
    try { editor.setSelectionRange(editor.value.length, editor.value.length); } catch (_) {}
  }
  function renderTabs() {
    tabsEl.innerHTML = S.tabs.map(t => `<div class="np-tab ${t.id === S.activeId ? 'active' : ''}" role="tab" aria-selected="${t.id === S.activeId}" data-tab="${t.id}">
        <span class="np-tab-title">${esc(t.title)}</span>${t.dirty ? '<span class="np-dirty" title="Unsaved changes"></span>' : ''}
        <button type="button" class="np-tab-close" data-close-tab="${t.id}" title="Close tab" aria-label="Close tab"><span class="glyph">${G.closeSmall}</span></button>
      </div>`).join('') + `<button type="button" class="np-newtab" data-np="new-tab" title="New tab" aria-label="New tab"><span class="glyph">${G.add}</span></button>`;
  }
  function updateTitle() {
    const tab = activeTab();
    const name = tab ? `${tab.title}${tab.dirty ? '*' : ''}` : 'Notepad';
    ctx.setTitle(`${name} - Notepad`);
  }
  function updateStatus() {
    const tab = activeTab();
    if (!tab) return;
    const val = editor.value;
    const pos = editor.selectionStart || 0;
    const before = val.slice(0, pos);
    const lines = before.split('\n');
    const ln = lines.length;
    const col = lines[lines.length - 1].length + 1;
    posEl.textContent = `Ln ${ln}, Col ${col}`;
    zoomEl.textContent = `${S.zoom}%`;
    statusEl.style.display = S.showStatus ? '' : 'none';
  }
  function onEditorInput() {
    const tab = activeTab();
    if (!tab) return;
    tab.content = editor.value;
    const dirty = tab.content !== tab.savedContent;
    if (dirty !== tab.dirty) { tab.dirty = dirty; renderTabs(); updateTitle(); }
    updateStatus();
  }

  async function saveTab(tab, forceDialog = false) {
    if (!tab) return false;
    tab.content = tab.id === S.activeId ? editor.value : tab.content;
    if (tab.fileId && !forceDialog) {
      const res = await VFS.updateContent(tab.fileId, tab.content);
      if (!res.ok) { await showAlert({ title: 'Notepad', message: 'The file could not be saved.', detail: res.error }); return false; }
      tab.savedContent = tab.content; tab.dirty = false;
      renderTabs(); updateTitle();
      return true;
    }
    const res = await chooseSaveLocation({
      title: forceDialog ? 'Save As' : 'Save As',
      fileName: tab.title === 'Untitled' ? 'Untitled.txt' : tab.title,
      typeLabel: 'Text Document', ext: 'txt',
    });
    if (!res) return false;
    const node = await VFS.createNode(res.folderId, { name: res.name, type: 'file', kind: 'text', content: tab.content, ext: extOf(res.name) || 'txt' });
    tab.fileId = node.id; tab.title = node.name; tab.savedContent = tab.content; tab.dirty = false;
    renderTabs(); updateTitle();
    return true;
  }

  async function closeTab(id) {
    const tab = S.tabs.find(t => t.id === id);
    if (!tab) return;
    if (tab.id === S.activeId) tab.content = editor.value;
    if (tab.dirty) {
      const choice = await showDialog({
        title: 'Notepad', width: 440,
        body: `<div class="alert-message">Do you want to save changes to ${esc(tab.title)}?</div><div class="alert-detail">Your changes will be lost if you don't save them.</div>`,
        buttons: [
          { label: 'Cancel', value: 'cancel' },
          { label: "Don't save", value: 'discard' },
          { label: 'Save', value: 'save', primary: true },
        ],
      });
      if (choice === 'cancel' || choice == null) return;
      if (choice === 'save') {
        const ok = await saveTab(tab, false);
        if (!ok) return;
      }
    }
    const idx = S.tabs.findIndex(t => t.id === id);
    S.tabs.splice(idx, 1);
    if (!S.tabs.length) { ctx.close(); return; }
    if (S.activeId === id) {
      const next = S.tabs[Math.min(idx, S.tabs.length - 1)];
      activateTab(next.id);
    } else renderTabs();
  }

  function insertText(text) {
    const start = editor.selectionStart ?? editor.value.length;
    const end = editor.selectionEnd ?? editor.value.length;
    editor.value = editor.value.slice(0, start) + text + editor.value.slice(end);
    const pos = start + text.length;
    try { editor.setSelectionRange(pos, pos); } catch (_) {}
    onEditorInput();
    editor.focus();
  }
  function setZoom(z) {
    S.zoom = Math.max(50, Math.min(300, z));
    editor.style.fontSize = `${(14 * S.zoom / 100).toFixed(1)}px`;
    updateStatus();
  }
  function toggleWrap() {
    S.wordWrap = !S.wordWrap;
    editor.style.whiteSpace = S.wordWrap ? 'pre-wrap' : 'pre';
    editor.style.overflowX = S.wordWrap ? 'hidden' : 'auto';
  }

  function openMenu(which, anchor) {
    if (which === 'file') {
      openContextMenuAt([
        { label: 'New tab', glyph: G.add, shortcut: 'Ctrl+N', action: newTab },
        { label: 'New window', glyph: G.add, action: () => ctx.openApp('notepad', {}, { forceNew: true }) },
        { label: 'Open…', glyph: G.folder, shortcut: 'Ctrl+O', action: doOpen },
        { sep: true },
        { label: 'Save', glyph: G.save, shortcut: 'Ctrl+S', action: () => saveTab(activeTab(), false) },
        { label: 'Save as…', glyph: G.save, shortcut: 'Ctrl+Shift+S', action: () => saveTab(activeTab(), true) },
        { sep: true },
        { label: 'Close tab', glyph: G.closeSmall, shortcut: 'Ctrl+W', action: () => activeTab() && closeTab(S.activeId) },
      ], anchor, { minWidth: 230 });
    } else if (which === 'edit') {
      openContextMenuAt([
        { label: 'Undo', glyph: G.undo, shortcut: 'Ctrl+Z', action: () => { editor.focus(); document.execCommand('undo'); onEditorInput(); } },
        { label: 'Redo', glyph: G.redo, shortcut: 'Ctrl+Y', action: () => { editor.focus(); document.execCommand('redo'); onEditorInput(); } },
        { sep: true },
        { label: 'Cut', glyph: G.cut, shortcut: 'Ctrl+X', action: () => { editor.focus(); document.execCommand('cut'); onEditorInput(); } },
        { label: 'Copy', glyph: G.copy, shortcut: 'Ctrl+C', action: () => { editor.focus(); document.execCommand('copy'); } },
        { label: 'Paste', glyph: G.paste, shortcut: 'Ctrl+V', action: async () => {
          try { const txt = await navigator.clipboard.readText(); if (txt) insertText(txt); } catch (_) { editor.focus(); document.execCommand('paste'); onEditorInput(); }
        } },
        { label: 'Select all', shortcut: 'Ctrl+A', action: () => { editor.focus(); editor.select(); updateStatus(); } },
        { sep: true },
        { label: 'Time/Date', shortcut: 'F5', action: () => insertText(`${fmtTime()} ${fmtShortDate()}`) },
      ], anchor, { minWidth: 230 });
    } else {
      openContextMenuAt([
        { label: 'Zoom in', glyph: G.zoomIn, shortcut: 'Ctrl++', action: () => setZoom(S.zoom + 10) },
        { label: 'Zoom out', glyph: G.zoomOut, shortcut: 'Ctrl+-', action: () => setZoom(S.zoom - 10) },
        { label: 'Restore default zoom', shortcut: 'Ctrl+0', action: () => setZoom(100) },
        { sep: true },
        { label: 'Word wrap', checked: S.wordWrap, action: toggleWrap },
        { label: 'Status bar', checked: S.showStatus, action: () => { S.showStatus = !S.showStatus; updateStatus(); } },
      ], anchor, { minWidth: 230 });
    }
  }

  async function doOpen() {
    const node = await pickVfsFile({ title: 'Open', filter: n => n.kind === 'text' || ['txt', 'md', 'log', 'json', 'csv', 'ini', 'xml', 'js', 'css', 'html'].includes((n.ext || '').toLowerCase()) });
    if (node) openFileInTab(node.id);
  }

  // Events
  tabsEl.addEventListener('click', e => {
    const closeBtn = e.target.closest('[data-close-tab]');
    if (closeBtn) { e.stopPropagation(); closeTab(closeBtn.dataset.closeTab); return; }
    if (e.target.closest('[data-np="new-tab"]')) { newTab(); return; }
    const tabEl = e.target.closest('[data-tab]');
    if (tabEl && tabEl.dataset.tab !== S.activeId) activateTab(tabEl.dataset.tab);
  });
  tabsEl.addEventListener('auxclick', e => {
    if (e.button !== 1) return;
    const tabEl = e.target.closest('[data-tab]');
    if (tabEl) { e.preventDefault(); closeTab(tabEl.dataset.tab); }
  });
  root.querySelector('.np-toolbar').addEventListener('click', e => {
    const menuBtn = e.target.closest('[data-menu]');
    if (menuBtn) { openMenu(menuBtn.dataset.menu, menuBtn); return; }
    if (e.target.closest('[data-np="settings"]')) showToast({ title: 'Notepad settings', body: 'Font: Consolas · Theme follows Windows mode.' });
  });
  editor.addEventListener('input', onEditorInput);
  editor.addEventListener('keyup', updateStatus);
  editor.addEventListener('click', updateStatus);
  editor.addEventListener('select', updateStatus);
  editor.addEventListener('scroll', () => {});
  editor.addEventListener('keydown', e => {
    if (e.key === 'Tab' && !e.ctrlKey && !e.altKey) {
      e.preventDefault(); insertText('\t'); return;
    }
    if (e.key === 'F5') { e.preventDefault(); insertText(`${fmtTime()} ${fmtShortDate()}`); return; }
    if (e.key === 'PageDown' || e.key === 'PageUp') { setTimeout(updateStatus, 0); }
  });
  root.addEventListener('keydown', e => {
    if (!(e.ctrlKey || e.metaKey)) return;
    const k = e.key.toLowerCase();
    if (k === 's') { e.preventDefault(); e.stopPropagation(); saveTab(activeTab(), e.shiftKey); }
    else if (k === 'o') { e.preventDefault(); e.stopPropagation(); doOpen(); }
    else if (k === 'n') { e.preventDefault(); e.stopPropagation(); newTab(); }
    else if (k === 'w') { e.preventDefault(); e.stopPropagation(); if (activeTab()) closeTab(S.activeId); }
    else if (k === '=' || k === '+') { e.preventDefault(); e.stopPropagation(); setZoom(S.zoom + 10); }
    else if (k === '-') { e.preventDefault(); e.stopPropagation(); setZoom(S.zoom - 10); }
    else if (k === '0') { e.preventDefault(); e.stopPropagation(); setZoom(100); }
  });

  const offFs = VFS.onFsChange(() => {
    let changed = false;
    for (const tab of S.tabs) {
      if (!tab.fileId) continue;
      const node = VFS.getNode(tab.fileId);
      if (!node || VFS.isEffectivelyDeleted(tab.fileId)) {
        tab.fileId = null; changed = true;
      } else if (node.name !== tab.title) {
        tab.title = node.name; changed = true;
      }
    }
    if (changed) { renderTabs(); updateTitle(); }
  });

  // Initial tab
  if (ctx.args?.fileId) openFileInTab(ctx.args.fileId);
  else newTab();

  return {
    onArgs(args) { if (args?.fileId) openFileInTab(args.fileId); },
    async onBeforeClose() {
      const dirty = S.tabs.filter(t => t.dirty);
      if (!dirty.length) return true;
      const cur = activeTab();
      if (cur) cur.content = editor.value;
      const choice = await showDialog({
        title: 'Notepad', width: 460,
        body: `<div class="alert-message">Do you want to save changes to ${dirty.length === 1 ? esc(dirty[0].title) : `${dirty.length} open files`}?</div><div class="alert-detail">Your changes will be lost if you don't save them.</div>`,
        buttons: [
          { label: 'Cancel', value: 'cancel' },
          { label: "Don't save", value: 'discard' },
          { label: 'Save', value: 'save', primary: true },
        ],
      });
      if (choice === 'cancel' || choice == null) return false;
      if (choice === 'discard') return true;
      for (const tab of dirty) {
        const ok = await saveTab(tab, false);
        if (!ok) return false;
      }
      return true;
    },
    onClose() { offFs(); },
  };
}
