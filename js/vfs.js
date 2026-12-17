// Virtual file system backed by IndexedDB ("fs" object store).
// Windows-style tree: C:\Users\<username>\{Desktop,Documents,Downloads,Music,Pictures,Videos}
import { idbGetAll, idbPut, idbDelete } from './db.js';
import { state, getKv, setKv } from './state.js';
import { uid, extOf, formatBytes, fmtDateTime, stripExt } from './util.js';

const nodes = new Map();
let recentIds = [];
let clipboard = { mode: null, ids: [] };
let seededInfo = { recycleEmpty: true };

const listeners = new Set();
export function onFsChange(fn) {
  const wrapped = e => fn(e.detail || {});
  window.addEventListener('vfs-change', wrapped);
  return () => window.removeEventListener('vfs-change', wrapped);
}
function emit(action, detail = {}) {
  window.dispatchEvent(new CustomEvent('vfs-change', { detail: { action, ...detail } }));
}

export function getNode(id) { return nodes.get(id) || null; }
export function allNodes() { return Array.from(nodes.values()); }
export function currentOwner() { return state.user ? state.user.username : null; }
export function homeId(owner = currentOwner()) { return `${owner}:home`; }
export function specialId(name, owner = currentOwner()) { return `${owner}:${name}`; }
export function getSpecial(name, owner = currentOwner()) { return nodes.get(specialId(name, owner)) || null; }
export function getDriveId() { return 'C:'; }

// ---------------------------------------------------------------------------
// Init + seed
// ---------------------------------------------------------------------------
export async function initVFS(user, { force = false } = {}) {
  nodes.clear();
  const all = await idbGetAll('fs');
  for (const n of all || []) nodes.set(n.id, n);
  await seedBase();
  await seedUser(user);
  recentIds = (await getKv('recent:' + user.username, [])) || [];
  recentIds = recentIds.filter(id => nodes.has(id));
  clipboard = { mode: null, ids: [] };
  emit('init', { owner: user.username });
  return true;
}

async function putRaw(node) {
  nodes.set(node.id, node);
  await idbPut('fs', node);
  return node;
}

function baseFolder(id, parentId, name, extra = {}) {
  const t = Date.now() - 86400000 * 120;
  return { id, owner: '*', parentId, name, type: 'folder', kind: 'folder', ext: '', content: '', src: null, size: 0, createdAt: t, modifiedAt: t, deletedAt: null, originalParentId: null, system: true, readonly: false, favorite: false, ...extra };
}

async function seedBase() {
  if (!nodes.has('C:')) {
    await putRaw({ ...baseFolder('C:', null, 'Local Disk (C:)', { kind: 'drive', special: 'drive' }), total: 512 * 1024 ** 3, free: 326 * 1024 ** 3 });
  }
  const ensureFolder = async (id, parentId, name, extra) => {
    if (!nodes.has(id)) await putRaw(baseFolder(id, parentId, name, extra));
  };
  await ensureFolder('C:/Users', 'C:', 'Users');
  await ensureFolder('C:/Windows', 'C:', 'Windows');
  await ensureFolder('C:/Windows/Web', 'C:/Windows', 'Web');
  await ensureFolder('C:/Windows/Web/Wallpaper', 'C:/Windows/Web', 'Wallpaper');
  await ensureFolder('C:/Windows/Web/Wallpaper/Windows', 'C:/Windows/Web/Wallpaper', 'Windows');
  await ensureFolder('C:/Program Files', 'C:', 'Program Files');

  const ensureImg = async (id, parentId, name, src, size, daysAgo) => {
    if (nodes.has(id)) return;
    const t = Date.now() - 86400000 * daysAgo;
    await putRaw({
      id, owner: '*', parentId, name, type: 'file', kind: 'image', ext: extOf(name), content: '', src, size,
      createdAt: t, modifiedAt: t, deletedAt: null, originalParentId: null, system: false, readonly: false, favorite: false,
    });
  };
  await ensureImg('C:/Windows/Web/Wallpaper/Windows/img0.jpg', 'C:/Windows/Web/Wallpaper/Windows', 'img0.jpg', 'assets/wallpapers/bloom-light.jpg', 612000, 90);
  await ensureImg('C:/Windows/Web/Wallpaper/Windows/img19.jpg', 'C:/Windows/Web/Wallpaper/Windows', 'img19.jpg', 'assets/wallpapers/bloom-dark.jpg', 548000, 90);
  await ensureImg('C:/Windows/Web/Wallpaper/Windows/spotlight.jpg', 'C:/Windows/Web/Wallpaper/Windows', 'spotlight.jpg', 'assets/wallpapers/spotlight.jpg', 393000, 90);
}

async function seedUser(user) {
  const u = user.username;
  const home = homeId(u);
  const existed = nodes.has(home);
  if (!existed) {
    await putRaw({ ...baseFolder(home, 'C:/Users', u, { owner: u, special: 'home', icon: 'folders-user' }) });
  }
  const t0 = Date.now();
  const specials = [
    ['Desktop', 'folders-desktop', 0],
    ['Documents', 'folders-documents', 0],
    ['Downloads', 'folders-downloads', 0],
    ['Music', 'folders-music', 0],
    ['Pictures', 'folders-pictures', 0],
    ['Videos', 'folders-videos', 0],
  ];
  for (const [name, icon] of specials) {
    const id = specialId(name, u);
    if (!nodes.has(id)) {
      const t = t0 - 86400000 * 12;
      await putRaw({
        id, owner: u, parentId: home, name, type: 'folder', kind: 'folder', ext: '', content: '', src: null, size: 0,
        createdAt: t, modifiedAt: t, deletedAt: null, originalParentId: null, system: true, readonly: false, favorite: false,
        special: name, icon,
      });
    }
  }
  if (existed) return;

  // ----- Seed a realistic set of user files on first sign-in -----
  const day = 86400000;
  const mkFolder = async (id, parentId, name, daysAgo) => {
    const t = t0 - day * daysAgo;
    return putRaw({ id, owner: u, parentId, name, type: 'folder', kind: 'folder', ext: '', content: '', src: null, size: 0, createdAt: t, modifiedAt: t, deletedAt: null, originalParentId: null, system: false, readonly: false, favorite: false });
  };
  const mkFile = async (id, parentId, name, content, opts = {}) => {
    const daysAgo = opts.daysAgo ?? 1;
    const t = t0 - day * daysAgo + (opts.hoursAgo ? opts.hoursAgo * 3600000 : 0);
    const ext = extOf(name);
    let kind = opts.kind || (ext === 'txt' || ext === 'md' || ext === 'log' || ext === 'ini' ? 'text' : 'file');
    if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp'].includes(ext)) kind = 'image';
    let size = opts.size ?? (content ? new Blob([content]).size : 0);
    return putRaw({
      id, owner: u, parentId, name, type: 'file', kind, ext, content: content || '', src: opts.src || null, size,
      createdAt: t, modifiedAt: t, deletedAt: null, originalParentId: null, system: false, readonly: !!opts.readonly, favorite: !!opts.favorite,
    });
  };

  const welcomeText = [
    'Welcome to Windows 11 — Web Edition',
    '====================================',
    '',
    'Everything here runs in your browser, and your files are saved in IndexedDB.',
    '',
    'Things to try',
    '  1. Open File Explorer from the taskbar and browse This PC.',
    '  2. Right-click the desktop and pick New > Text Document.',
    '  3. Edit this file in Notepad and press Ctrl+S. Reload the page — it is still here.',
    '  4. Delete a file, then restore it from the Recycle Bin.',
    '  5. Open Settings > Accounts to change your password or add another user.',
    '  6. Open Terminal and type: dir, cd Documents, type Welcome.txt, mkdir Demo',
    '  7. Open Settings > Personalization to change the wallpaper, accent colour and theme.',
    '',
    'About your account',
    '  Your password is stored in IndexedDB as a salted PBKDF2-SHA256 hash.',
    '  No plain-text password is kept anywhere.',
    '',
    'Have fun exploring!',
  ].join('\r\n');

  const docs = specialId('Documents', u);
  const pics = specialId('Pictures', u);
  const downloads = specialId('Downloads', u);

  await mkFile(`${u}:welcome`, docs, 'Welcome.txt', welcomeText, { daysAgo: 2, hoursAgo: 3, favorite: true });
  const projects = `${u}:folder_projects`;
  await mkFolder(projects, docs, 'Projects', 5);
  await mkFile(`${u}:project_plan`, projects, 'Project Plan.txt', [
    'Project: Windows 11 Web Edition',
    '',
    'Milestones',
    '  [x] Boot, lock and sign-in experience',
    '  [x] IndexedDB account store with hashed passwords',
    '  [x] Virtual file system (create, rename, delete, restore)',
    '  [x] Window manager with Snap layout flyout',
    '  [ ] Ship version 1.0',
    '',
    'Notes',
    '  Keyboard: Win, Win+E, Win+I, Win+L, Win+D, Win+Tab',
    '  Files live in IndexedDB > win11-replica > fs',
  ].join('\r\n'), { daysAgo: 5, hoursAgo: 1 });
  await mkFile(`${u}:meeting_notes`, docs, 'Meeting Notes.txt', [
    'Design review — December 17',
    '',
    'Attendees: You, Alex, Morgan',
    '',
    'Decisions',
    '  • Keep the centered taskbar as the default.',
    '  • Use Mica-style title bars for File Explorer and Settings.',
    '  • Save every change to IndexedDB before the next frame.',
    '',
    'Action items',
    '  □ Polish the Start menu animation',
    '  □ Add a few more photos to Pictures',
  ].join('\r\n'), { daysAgo: 0, hoursAgo: 5 });

  await mkFile(`${u}:bloom`, pics, 'Bloom.jpg', '', { src: 'assets/wallpapers/bloom-light.jpg', daysAgo: 10, size: 612000, favorite: true });
  await mkFile(`${u}:bloom_dark`, pics, 'Bloom Dark.jpg', '', { src: 'assets/wallpapers/bloom-dark.jpg', daysAgo: 10, size: 548000 });
  await mkFile(`${u}:spotlight`, pics, 'Spotlight.jpg', '', { src: 'assets/wallpapers/spotlight.jpg', daysAgo: 8, size: 393000 });

  await mkFile(`${u}:release_notes`, downloads, 'Windows 11 Release Notes.txt', [
    'Windows 11, version 24H2 — Release Notes',
    '',
    'Highlights',
    '  • Redesigned Start menu with Pinned, Recommended and category views.',
    '  • File Explorer tabs, modern command bar and a refreshed Details pane.',
    '  • Snap layouts appear when you hover over the maximize button.',
    '  • Quick Settings combines Wi-Fi, Bluetooth, brightness and volume.',
    '',
    'This copy is a browser recreation. Build 26100.4061.web',
  ].join('\r\n'), { daysAgo: 3, hoursAgo: 2 });
}

// ---------------------------------------------------------------------------
// Read-side helpers
// ---------------------------------------------------------------------------
export function pathOf(nodeOrId) {
  const node = typeof nodeOrId === 'string' ? nodes.get(nodeOrId) : nodeOrId;
  if (!node) return '';
  if (node.id === 'C:') return 'C:';
  const parts = [];
  let cur = node;
  let guard = 0;
  while (cur && cur.id !== 'C:' && guard++ < 100) {
    parts.unshift(cur.name);
    cur = cur.parentId ? nodes.get(cur.parentId) : null;
  }
  return cur && cur.id === 'C:' ? 'C:\\' + parts.join('\\') : parts.join('\\');
}

export function rawChildren(parentId) {
  const out = [];
  for (const n of nodes.values()) if (n.parentId === parentId && !n.deletedAt) out.push(n);
  return out;
}

export function children(parentId, { includeDynamic = true } = {}) {
  const out = rawChildren(parentId);
  return sortNodes(out);
}

export function sortNodes(list, by = 'name', dir = 'asc') {
  const cmp = (a, b) => {
    if ((a.type === 'folder') !== (b.type === 'folder')) return a.type === 'folder' ? -1 : 1;
    let r = 0;
    if (by === 'name') r = a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
    else if (by === 'modified') r = (a.modifiedAt || 0) - (b.modifiedAt || 0);
    else if (by === 'type') r = getTypeName(a).localeCompare(getTypeName(b));
    else if (by === 'size') r = nodeSize(a) - nodeSize(b);
    else if (by === 'deleted') r = (a.deletedAt || 0) - (b.deletedAt || 0);
    return dir === 'desc' ? -r : r;
  };
  return list.slice().sort(cmp);
}

function findChildByName(parentId, name, excludeId = null) {
  const lower = name.toLowerCase();
  for (const n of nodes.values()) {
    if (n.parentId === parentId && !n.deletedAt && n.id !== excludeId && n.name.toLowerCase() === lower) return n;
  }
  return null;
}

export function isDescendantOf(nodeId, ancestorId) {
  let cur = nodes.get(nodeId);
  let guard = 0;
  while (cur && guard++ < 100) {
    if (cur.id === ancestorId) return true;
    cur = cur.parentId ? nodes.get(cur.parentId) : null;
  }
  return false;
}

export function deletedRootOf(id) {
  let cur = nodes.get(id);
  let guard = 0;
  let deletedTop = null;
  while (cur && guard++ < 100) {
    if (cur.deletedAt) deletedTop = cur;
    cur = cur.parentId ? nodes.get(cur.parentId) : null;
  }
  return deletedTop;
}
export function isEffectivelyDeleted(id) { return !!deletedRootOf(id); }

export function collectSubtree(id) {
  const out = [];
  const stack = [nodes.get(id)].filter(Boolean);
  while (stack.length) {
    const n = stack.pop();
    if (!n || n.deletedAt) continue;
    out.push(n);
    for (const c of nodes.values()) if (c.parentId === n.id && !c.deletedAt) stack.push(c);
  }
  return out;
}

export function nodeSize(node) {
  if (!node) return 0;
  if (node.type === 'file') return Number(node.size) || 0;
  return getFolderSize(node.id);
}
export function getFolderSize(id) {
  let total = 0;
  for (const n of collectSubtree(id)) if (n.type === 'file') total += Number(n.size) || 0;
  return total;
}
export function getStats(node) {
  let files = 0, folders = 0, size = 0;
  for (const n of collectSubtree(node.id)) {
    if (n.id === node.id) { if (n.type === 'file') { files++; size += Number(n.size) || 0; } continue; }
    if (n.type === 'folder') folders++; else { files++; size += Number(n.size) || 0; }
  }
  return { files, folders, size };
}

export function resolvePath(input, cwdId = null) {
  if (input === null || input === undefined) return nodes.get(cwdId);
  let raw = String(input).trim();
  if (!raw) return nodes.get(cwdId);
  raw = raw.replace(/\//g, '\\');
  if (raw === '~') raw = pathOf(homeId());
  else if (raw.startsWith('~\\')) raw = pathOf(homeId()) + raw.slice(1);
  let cur;
  let rest;
  const driveMatch = raw.match(/^([a-zA-Z]):(.*)$/);
  if (driveMatch) {
    if (driveMatch[1].toUpperCase() !== 'C') return null;
    cur = nodes.get('C:');
    rest = driveMatch[2];
    if (rest.startsWith('\\')) rest = rest.slice(1);
  } else if (raw.startsWith('\\')) {
    cur = nodes.get('C:');
    rest = raw.replace(/^\\+/, '');
  } else {
    cur = nodes.get(cwdId) || getSpecial('Desktop') || nodes.get(homeId());
    if (!cur) return null;
    rest = raw;
  }
  const parts = rest.split('\\').filter(p => p !== '' && p !== '.');
  for (const part of parts) {
    if (part === '..') {
      if (cur.parentId) cur = nodes.get(cur.parentId);
      continue;
    }
    const next = findChildByName(cur.id, part);
    if (!next && part.toLowerCase() === 'c:' && cur.id === 'C:') continue;
    if (!next) return null;
    cur = next;
  }
  return cur || null;
}

export function nameError(name, parentId = null, excludeId = null, type = 'file') {
  const n = String(name ?? '').trim();
  if (!n) return 'The file name cannot be empty.';
  if (/[\\/:*?"<>|]/.test(n)) return 'A file name cannot contain any of the following characters: \\ / : * ? " < > |';
  if (/[. ]$/.test(n)) return 'A file name cannot end with a space or a period.';
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i.test(n)) return 'This file name is reserved by Windows. Choose another name.';
  if (n.length > 255) return 'The file name is too long.';
  if (/^\.+$/.test(n)) return 'A file name cannot be only periods.';
  if (parentId && findChildByName(parentId, n, excludeId)) return 'There is already an item with this name in this folder.';
  return null;
}

export function uniqueName(parentId, desired) {
  const trimmed = String(desired || 'New folder').trim();
  if (!findChildByName(parentId, trimmed)) return trimmed;
  const ext = extOf(trimmed);
  const base = ext ? trimmed.slice(0, -(ext.length + 1)) : trimmed;
  for (let i = 2; i < 10000; i++) {
    const candidate = ext ? `${base} (${i}).${ext}` : `${base} (${i})`;
    if (!findChildByName(parentId, candidate)) return candidate;
  }
  return `${base} (${Date.now()})${ext ? '.' + ext : ''}`;
}

export function kindForName(name) {
  const ext = extOf(name);
  if (['txt', 'md', 'log', 'ini', 'json', 'xml', 'js', 'css', 'html'].includes(ext)) return 'text';
  if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp'].includes(ext)) return 'image';
  return 'file';
}

export function getTypeName(node) {
  if (!node) return '';
  if (node.type === 'folder') {
    if (node.special === 'drive') return 'Local Disk';
    return 'File folder';
  }
  if (node.kind === 'word' || node.ext === 'docx') return 'Microsoft Word Document';
  if (node.kind === 'excel' || ['xlsx', 'xls', 'csv'].includes(node.ext)) return node.ext === 'csv' ? 'Microsoft Excel Comma Separated Values File' : 'Microsoft Excel Worksheet';
  if (node.kind === 'powerpoint' || node.ext === 'pptx') return 'Microsoft PowerPoint Presentation';
  if (node.kind === 'onenote' || node.ext === 'one') return 'OneNote Notebook';
  if (node.kind === 'text') return 'Text Document';
  if (node.kind === 'image') {
    const e = (node.ext || 'jpg').toUpperCase();
    return `${e === 'JPG' ? 'JPG' : e} Image`;
  }
  if (['zip', 'rar', '7z'].includes(node.ext)) return 'Compressed (zipped) Folder';
  if (['exe', 'msi', 'bat', 'cmd'].includes(node.ext)) return 'Application';
  if (node.ext) return `${node.ext.toUpperCase()} File`;
  return 'File';
}

export function getImageSrc(node) {
  if (!node) return '';
  if (typeof node.content === 'string' && node.content.startsWith('data:image')) return node.content;
  if (node.src) return node.src;
  if (typeof node.content === 'string' && node.content.startsWith('assets/')) return node.content;
  return '';
}

export function iconFor(node) {
  if (!node) return 'assets/icons/files-generic.png';
  if (node.type === 'folder') {
    if (node.special === 'drive') return 'assets/icons/devices-drives-drive.png';
    if (node.icon) return `assets/icons/${node.icon}.png`;
    if (node.special) {
      const map = {
        home: 'folders-user', Desktop: 'folders-desktop', Documents: 'folders-documents', Downloads: 'folders-downloads',
        Music: 'folders-music', Pictures: 'folders-pictures', Videos: 'folders-videos',
      };
      if (map[node.special]) return `assets/icons/${map[node.special]}.png`;
    }
    return 'assets/icons/folders-folder.png';
  }
  if (node.kind === 'word') return 'assets/icons/applications-word.png';
  if (node.kind === 'excel') return 'assets/icons/applications-excel.png';
  if (node.kind === 'powerpoint') return 'assets/icons/applications-powerpoint.png';
  if (node.kind === 'onenote') return 'assets/icons/applications-onenote.png';
  const ext = node.ext || extOf(node.name);
  if (['docx', 'doc', 'rtf'].includes(ext)) return 'assets/icons/applications-word.png';
  if (['xlsx', 'xls', 'csv'].includes(ext)) return 'assets/icons/applications-excel.png';
  if (['pptx', 'ppt'].includes(ext)) return 'assets/icons/applications-powerpoint.png';
  if (['one', 'onepkg'].includes(ext)) return 'assets/icons/applications-onenote.png';
  if (node.kind === 'image') return 'assets/icons/files-image.png';
  if (node.kind === 'text') return 'assets/icons/files-text.png';
  if (['zip', 'rar', '7z'].includes(ext)) return 'assets/icons/folders-zip.png';
  if (['exe', 'msi', 'bat', 'cmd'].includes(ext)) return 'assets/icons/files-windowprogram.png';
  return 'assets/icons/files-generic.png';
}

// ---------------------------------------------------------------------------
// Write-side helpers
// ---------------------------------------------------------------------------
export async function createNode(parentId, { name, type = 'file', kind = null, content = '', ext = null, src = null, owner = null, system = false, readonly = false, size = null, special = null, icon = null, id = null, createdAt = null, modifiedAt = null }) {
  const parent = nodes.get(parentId);
  if (!parent || parent.type !== 'folder') throw new Error('The destination folder does not exist.');
  if (deletedRootOf(parentId)) throw new Error('The destination folder is in the Recycle Bin.');
  let finalName = String(name || (type === 'folder' ? 'New folder' : 'New Text Document.txt')).trim();
  finalName = uniqueName(parentId, finalName);
  const t = Date.now();
  const extName = ext ?? extOf(finalName);
  const finalKind = kind ?? (type === 'folder' ? 'folder' : kindForName(finalName));
  let finalSize = size;
  if (finalSize === null || finalSize === undefined) {
    finalSize = type === 'file' ? (content ? new Blob([content]).size : 0) : 0;
  }
  const node = {
    id: id || uid('n'), owner: owner || currentOwner() || '*', parentId, name: finalName, type, kind: finalKind, ext: type === 'folder' ? '' : extName,
    content: type === 'file' ? content : '', src: type === 'file' ? src : null, size: finalSize,
    createdAt: createdAt || t, modifiedAt: modifiedAt || t, deletedAt: null, originalParentId: null,
    system: !!system, readonly: !!readonly, favorite: false, special, icon,
  };
  await putRaw(node);
  emit('create', { ids: [node.id], parentId });
  return node;
}

export async function createFolder(parentId, base = 'New folder') {
  return createNode(parentId, { name: base, type: 'folder' });
}
export async function createTextFile(parentId, name = 'New Text Document.txt', content = '') {
  return createNode(parentId, { name, type: 'file', kind: 'text', content, ext: extOf(name) || 'txt' });
}

export async function renameNode(id, newName) {
  const node = nodes.get(id);
  if (!node) return { ok: false, error: 'The item no longer exists.' };
  if (node.system) return { ok: false, error: 'This system item cannot be renamed.' };
  const trimmed = String(newName || '').trim();
  const err = nameError(trimmed, node.parentId, node.id, node.type);
  if (err) return { ok: false, error: err };
  const oldName = node.name;
  node.name = trimmed;
  if (node.type === 'file') {
    node.ext = extOf(trimmed);
    const oldKind = node.kind;
    const newKind = kindForName(trimmed);
    const officeExts = ['docx', 'xlsx', 'xls', 'csv', 'pptx', 'ppt', 'one'];
    if (newKind !== 'file') node.kind = newKind;
    else if (!(officeExts.includes(node.ext) && ['word', 'excel', 'powerpoint', 'onenote'].includes(oldKind))) node.kind = 'file';
  }
  node.modifiedAt = Date.now();
  await putRaw(node);
  emit('rename', { ids: [id], oldName, newName: trimmed });
  return { ok: true, node };
}

export async function updateContent(id, content) {
  const node = nodes.get(id);
  if (!node) return { ok: false, error: 'The file no longer exists.' };
  if (node.readonly) return { ok: false, error: 'This file is read-only.' };
  node.content = content;
  if (typeof content === 'string' && content.startsWith('data:image')) node.src = null;
  node.size = new Blob([content]).size;
  node.modifiedAt = Date.now();
  await putRaw(node);
  emit('update', { ids: [id] });
  return { ok: true, node };
}

export async function toggleFavorite(id) {
  const node = nodes.get(id);
  if (!node) return null;
  node.favorite = !node.favorite;
  await putRaw(node);
  emit('favorite', { ids: [id] });
  return node;
}

export async function deleteNodes(ids) {
  let count = 0;
  const now = Date.now();
  for (const id of ids) {
    const node = nodes.get(id);
    if (!node || node.system || node.id === 'C:') continue;
    if (node.deletedAt) continue;
    node.originalParentId = node.parentId;
    node.deletedAt = now;
    node.modifiedAt = now;
    await putRaw(node);
    count++;
  }
  if (count) emit('delete', { ids: ids.slice(), parentId: null });
  return count;
}

export async function deletePermanently(ids) {
  const remove = new Set();
  for (const id of ids) {
    const node = nodes.get(id);
    if (!node || node.system) continue;
    for (const n of collectSubtree(id)) remove.add(n.id);
  }
  for (const id of remove) {
    nodes.delete(id);
    await idbDelete('fs', id);
  }
  if (remove.size) emit('purge', { ids: Array.from(remove) });
  return remove.size;
}

export function recycleItems(owner = currentOwner()) {
  const out = [];
  for (const n of nodes.values()) {
    if (n.owner !== owner) continue;
    if (!n.deletedAt) continue;
    const parent = n.parentId ? nodes.get(n.parentId) : null;
    if (parent && parent.deletedAt) continue; // only show top-level deleted items
    out.push(n);
  }
  return out.sort((a, b) => (b.deletedAt || 0) - (a.deletedAt || 0));
}
export function recycleCount(owner = currentOwner()) { return recycleItems(owner).length; }

export async function restoreNodes(ids) {
  let count = 0;
  for (const id of ids) {
    const node = nodes.get(id);
    if (!node || !node.deletedAt) continue;
    let target = node.originalParentId ? nodes.get(node.originalParentId) : null;
    if (!target || target.type !== 'folder' || deletedRootOf(target.id)) target = getSpecial('Desktop', node.owner) || nodes.get(homeId(node.owner));
    if (!target) continue;
    node.parentId = target.id;
    node.name = uniqueName(target.id, node.name);
    node.deletedAt = null;
    node.originalParentId = null;
    node.modifiedAt = Date.now();
    await putRaw(node);
    count++;
  }
  if (count) emit('restore', { ids });
  return count;
}

export async function emptyRecycleBin(owner = currentOwner()) {
  const tops = recycleItems(owner);
  if (!tops.length) return 0;
  return deletePermanently(tops.map(n => n.id));
}

export async function copyNodeTree(id, targetParentId, overrideName = null) {
  const src = nodes.get(id);
  if (!src) return null;
  if (deletedRootOf(id)) return null;
  const parent = nodes.get(targetParentId);
  if (!parent || parent.type !== 'folder' || deletedRootOf(targetParentId)) return null;
  if (overrideName) {
    const copy = await createNode(targetParentId, {
      name: overrideName, type: src.type, kind: src.kind, content: src.content, ext: src.ext, src: src.src,
      owner: currentOwner(), size: src.size, readonly: src.readonly,
    });
    if (src.type === 'folder') {
      for (const child of rawChildren(src.id)) await copyNodeTree(child.id, copy.id);
    }
    return copy;
  }
  const copy = await createNode(targetParentId, {
    name: uniqueName(targetParentId, src.name), type: src.type, kind: src.kind, content: src.content, ext: src.ext, src: src.src,
    owner: currentOwner(), size: src.size, readonly: src.readonly,
  });
  if (src.type === 'folder') {
    for (const child of rawChildren(src.id)) await copyNodeTree(child.id, copy.id);
  }
  return copy;
}

export async function copyNodes(ids, targetParentId) {
  const created = [];
  for (const id of ids) {
    const src = nodes.get(id);
    if (!src) continue;
    let name = src.name;
    if (src.type === 'file') {
      const ext = extOf(src.name);
      const base = ext ? stripExt(src.name) : src.name;
      name = uniqueName(targetParentId, ext ? `${base} - Copy.${ext}` : `${base} - Copy`);
      const c = await createNode(targetParentId, {
        name, type: 'file', kind: src.kind, content: src.content, ext: src.ext, src: src.src, size: src.size,
        owner: currentOwner(),
      });
      created.push(c);
    } else {
      // Create folder with unique name and clone contents.
      const createCopy = async (srcFolder, parentId, desired) => {
        const folder = await createNode(parentId, { name: desired, type: 'folder', kind: 'folder', owner: currentOwner() });
        for (const ch of rawChildren(srcFolder.id)) {
          if (ch.type === 'folder') await createCopy(ch, folder.id, ch.name);
          else await createNode(folder.id, { name: ch.name, type: 'file', kind: ch.kind, content: ch.content, ext: ch.ext, src: ch.src, size: ch.size, owner: currentOwner() });
        }
        return folder;
      };
      created.push(await createCopy(src, targetParentId, `${src.name} - Copy`));
    }
  }
  if (created.length) emit('copy', { ids: created.map(n => n.id) });
  return created;
}

export async function moveNodes(ids, targetParentId) {
  const target = nodes.get(targetParentId);
  if (!target || target.type !== 'folder' || deletedRootOf(targetParentId)) return { moved: 0, error: 'The destination folder is not available.' };
  let moved = 0;
  for (const id of ids) {
    const node = nodes.get(id);
    if (!node || node.system || node.id === 'C:') continue;
    if (isDescendantOf(target.id, node.id)) continue; // cannot move a folder into itself
    if (node.parentId === target.id) continue;
    node.parentId = target.id;
    node.name = uniqueName(target.id, node.name);
    node.modifiedAt = Date.now();
    await putRaw(node);
    moved++;
  }
  if (moved) emit('move', { ids });
  return { moved };
}

// --------------------------- clipboard -------------------------------------
export function setClipboard(mode, ids) {
  clipboard = { mode, ids: ids.filter(id => { const n = nodes.get(id); return n && !n.system; }) };
  emit('clipboard', { clipboard: { ...clipboard } });
}
export function getClipboard() { return { ...clipboard, ids: [...clipboard.ids] }; }
export function clearClipboard() { clipboard = { mode: null, ids: [] }; emit('clipboard', {}); }

export async function pasteInto(targetParentId) {
  const target = nodes.get(targetParentId);
  if (!target || target.type !== 'folder') return { pasted: [], error: 'Choose a folder first.' };
  if (!clipboard.mode || !clipboard.ids.length) return { pasted: [] };
  let pasted = [];
  if (clipboard.mode === 'cut') {
    const valid = clipboard.ids.filter(id => {
      const n = nodes.get(id);
      return n && !n.system && nodes.get(n.parentId) && !deletedRootOf(n.parentId) && !isDescendantOf(target.id, id) && n.parentId !== target.id;
    });
    // If pasting inside the same folder only, no-op.
    if (valid.length) {
      const res = await moveNodes(valid, targetParentId);
      if (res.moved) { pasted = valid.map(getNode).filter(Boolean); clearClipboard(); }
    }
  } else if (clipboard.mode === 'copy') {
    const valid = clipboard.ids.filter(id => nodes.get(id) && !deletedRootOf(id));
    pasted = await copyNodes(valid, targetParentId);
  }
  return { pasted };
}

// --------------------------- recent files ----------------------------------
export async function loadRecent(owner) {
  recentIds = (await getKv('recent:' + owner, [])) || [];
  recentIds = recentIds.filter(id => {
    const n = nodes.get(id);
    return n && n.type === 'file' && !deletedRootOf(id) && n.owner === owner;
  });
  return recentIds;
}
export async function markRecent(id) {
  const n = nodes.get(id);
  const owner = currentOwner();
  if (!n || !owner || n.type !== 'file') return;
  const key = owner + ':' + id;
  recentIds = recentIds.filter(x => x !== id);
  recentIds.unshift(id);
  recentIds = recentIds.slice(0, 12);
  await setKv('recent:' + owner, recentIds);
  emit('recent', { ids: recentIds });
}
export function getRecentFiles(limit = 8) {
  return recentIds.map(id => nodes.get(id)).filter(n => n && !deletedRootOf(n.id) && n.type === 'file').slice(0, limit);
}
export function getFavoriteFiles() {
  return Array.from(nodes.values()).filter(n => n.type === 'file' && n.favorite && !deletedRootOf(n.id) && n.owner === currentOwner());
}

// --------------------------- search ----------------------------------------
export function searchNodes(query, scopeId = 'C:', { owner = null, filesOnly = false, limit = 40 } = {}) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return [];
  const root = nodes.get(scopeId);
  if (!root) return [];
  const out = [];
  for (const n of collectSubtree(scopeId)) {
    if (n.id === scopeId) continue;
    if (deletedRootOf(n.id)) continue;
    if (filesOnly && n.type !== 'file') continue;
    if (owner && n.owner !== owner && n.owner !== '*') continue;
    if (n.type === 'folder' && n.system) continue;
    let hit = n.name.toLowerCase().includes(q);
    if (!hit && n.type === 'file' && n.kind === 'text' && typeof n.content === 'string') {
      hit = n.content.toLowerCase().includes(q);
    }
    if (hit) out.push(n);
    if (out.length >= limit * 3) break;
  }
  return sortNodes(out).slice(0, limit);
}

export function getFilesOfKind(predicate, owner = currentOwner()) {
  return Array.from(nodes.values()).filter(n => n.type === 'file' && n.owner === owner && !deletedRootOf(n.id) && predicate(n));
}

export function describeNode(node) {
  if (!node) return '';
  return `${getTypeName(node)} · ${formatBytes(nodeSize(node))} · Modified ${fmtDateTime(node.modifiedAt)}`;
}

export function folderItemsForPicker(owner = currentOwner()) {
  const out = [];
  for (const n of nodes.values()) {
    if (n.type !== 'folder' || deletedRootOf(n.id) || n.id === 'C:') continue;
    if (n.owner !== owner && n.owner !== '*') continue;
    if (n.system && !['Desktop', 'Documents', 'Downloads', 'Pictures', 'home'].includes(n.special)) continue;
    out.push({ node: n, path: pathOf(n) });
  }
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

export function ownerNodes(owner = currentOwner()) {
  return Array.from(nodes.values()).filter(n => n.owner === owner && !deletedRootOf(n.id));
}

// Debug helper used by the browser tests.
export function _debugDump() {
  return Array.from(nodes.values()).map(n => ({ id: n.id, name: n.name, parentId: n.parentId, type: n.type, deletedAt: n.deletedAt }));
}
