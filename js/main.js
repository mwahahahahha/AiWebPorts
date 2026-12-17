// Entry point: opens IndexedDB, loads settings, wires auth + shell + file associations.
import { openDB, deleteDatabase } from './db.js';
import { loadSettings, state } from './state.js';
import * as Auth from './auth.js';
import * as Shell from './shell.js';
import * as WM from './wm.js';
import * as VFS from './vfs.js';
import { appMeta, G } from './data.js';
import { parseArgs, extOf } from './util.js';
import { closeContextMenus, showDialog, showAlert, requestOpenNode } from './ui.js';
import { initBranchApps, getBranchCatalog, getBranchApp } from './branch-apps.js';

const args = parseArgs();

async function handleSignedIn(user, { unlock = false, newAccount = false } = {}) {
  const sameUser = state.user && state.user.username === user.username;
  if (unlock && sameUser) {
    Shell.resumeDesktop();
    return;
  }
  closeContextMenus();
  await WM.closeAllWindows({ force: true });
  state.user = user;
  await VFS.initVFS(user, { force: true });
  await Shell.enterDesktop({ newAccount });
}

async function handleReset() {
  state.user = null;
  closeContextMenus();
  await WM.closeAllWindows({ force: true });
  Shell.leaveDesktop();
}

async function handleSignOut() {
  const username = state.user?.username || null;
  state.user = null;
  closeContextMenus();
  await WM.closeAllWindows({ force: true });
  Shell.leaveDesktop();
  await Auth.signOutToSignIn(username);
}

async function handleSwitchUser() {
  state.user = null;
  closeContextMenus();
  await WM.closeAllWindows({ force: true });
  Shell.leaveDesktop();
  await Auth.showAccountPicker();
}

export async function openFileNode(id, opts = {}) {
  const node = VFS.getNode(id);
  if (!node) {
    await showAlert({ title: 'Windows', message: 'This item no longer exists.', detail: 'It may have been moved, renamed or deleted.' });
    return;
  }
  if (node.type === 'folder') {
    await WM.openApp('explorer', { folderId: node.id });
    return;
  }
  try { await VFS.markRecent(node.id); } catch (_) {}
  const ext = (node.ext || extOf(node.name) || '').toLowerCase();
  const kind = node.kind;
  if (kind === 'text' || ['txt', 'md', 'log', 'ini', 'json', 'xml', 'js', 'css', 'html'].includes(ext)) {
    await WM.openApp('notepad', { fileId: node.id });
    return;
  }
  if (kind === 'image' || ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp'].includes(ext)) {
    await WM.openApp('photos', { fileId: node.id });
    return;
  }
  if (kind === 'word' || ['docx', 'doc', 'rtf'].includes(ext)) { await WM.openApp('word', { fileId: node.id }); return; }
  if (kind === 'excel' || ['xlsx', 'xls', 'csv'].includes(ext)) { await WM.openApp('excel', { fileId: node.id }); return; }
  if (kind === 'powerpoint' || ['pptx', 'ppt'].includes(ext)) { await WM.openApp('powerpoint', { fileId: node.id }); return; }
  if (kind === 'onenote' || ['one', 'onepkg'].includes(ext)) { await WM.openApp('onenote', { fileId: node.id }); return; }

  const choice = await showDialog({
    title: 'How do you want to open this file?', width: 460, icon: VFS.iconFor(node),
    body: `<div class="alert-message">${node.name}</div><div class="alert-detail">Windows does not have an app associated with this file type yet. You can open it as plain text in Notepad.</div>`,
    buttons: [
      { label: 'Cancel', value: null },
      { label: 'Open in Notepad', value: 'notepad', primary: true },
    ],
  });
  if (choice === 'notepad') await WM.openApp('notepad', { fileId: node.id });
}

async function boot() {
  if (args.reset) {
    try { await deleteDatabase(); } catch (err) { console.warn('Could not reset database', err); }
  }
  await openDB();
  await loadSettings();
  // Register the branch-app service worker and sync the GitHub catalog on start.
  initBranchApps().catch(err => console.warn('Branch apps init failed', err));
  Shell.initShell();
  Auth.initAuth({
    onSignedIn: handleSignedIn,
    onReset: handleReset,
  });
  window.addEventListener('win11:open-node', e => { openFileNode(e.detail?.id, e.detail || {}); });
  window.addEventListener('win11:signout', () => { handleSignOut(); });
  window.addEventListener('win11:switch-user', () => { handleSwitchUser(); });

  // Debug / test hook (read-only helpers plus the same APIs the UI uses).
  window.__win11 = { WM, VFS, Auth, Shell, state, openFileNode, openApp: WM.openApp, requestOpenNode, getBranchCatalog, getBranchApp };

  Auth.startBoot();
}

boot().catch(err => {
  console.error('Failed to start Windows 11 Web Edition', err);
  document.body.innerHTML = `<div style="position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:#000;color:#fff;font:15px 'Segoe UI',sans-serif;text-align:center;padding:24px">Windows could not start. Reload the page to try again.<br><small style="opacity:.6">${String(err && err.message || err)}</small></div>`;
});
