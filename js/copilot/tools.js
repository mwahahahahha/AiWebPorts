// Copilot tools: deep access to the OS (apps, windows, VFS, Terminal, settings,
// DOM interaction, agent.md memory and GitHub branch apps).
import * as VFS from '../vfs.js';
import * as WM from '../wm.js';
import { state, setSetting } from '../state.js';
import { ALL_APPS, APPS, appMeta, WALLPAPERS, ACCENTS } from '../data.js';
import { esc, formatBytes, extOf } from '../util.js';
import {
  getBranchCatalog, getBranchCatalogSource, getBranchApp, getBranchServiceWorkerState, getBranchCacheStatus,
  setBranchCacheEnabled, clearBranchCache, branchAppUrl, branchAppSourceText,
} from '../branch-apps.js';
import { runTerminalCommand } from '../apps/terminal.js';

const SPECIALS = ['Desktop', 'Documents', 'Downloads', 'Pictures', 'Music', 'Videos'];
const FOLDER_ALIASES = {
  desktop: 'Desktop', 'the desktop': 'Desktop', 'my desktop': 'Desktop',
  documents: 'Documents', docs: 'Documents', 'my documents': 'Documents',
  downloads: 'Downloads', 'my downloads': 'Downloads',
  pictures: 'Pictures', photos: 'Pictures', images: 'Pictures',
  music: 'Music', videos: 'Videos', movies: 'Videos',
  home: 'home', 'user folder': 'home', 'home folder': 'home', 'my files': 'home',
  'this pc': 'C:', 'my pc': 'C:', 'local disk': 'C:', 'local disk (c:)': 'C:', 'c:': 'C:', 'c:\\': 'C:', computer: 'C:',
};

function ok(summary, data = {}) { return { ok: true, summary, ...data }; }
function fail(summary, error) { return { ok: false, summary, error: error || summary }; }
function cleanInput(v) {
  let s = String(v ?? '').trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) s = s.slice(1, -1);
  return s.trim();
}
function norm(s) { return String(s || '').toLowerCase().replace(/[\s_]+/g, ' ').trim(); }

function baseFolder() {
  return VFS.getSpecial('Desktop') || VFS.getNode(VFS.homeId());
}

function folderById(id) {
  const n = VFS.getNode(id);
  return n && n.type === 'folder' && !VFS.isEffectivelyDeleted(n.id) ? n : null;
}

export function resolveFolder(input) {
  let raw = cleanInput(input);
  if (!raw) return baseFolder();
  const low = norm(raw).replace(/[\\/]+$/, '');
  if (FOLDER_ALIASES[low]) {
    const key = FOLDER_ALIASES[low];
    if (key === 'C:') return VFS.getNode('C:');
    if (key === 'home') return VFS.getNode(VFS.homeId());
    return VFS.getSpecial(key);
  }
  // Collapse C:\Users\<owner>\... to home-relative paths.
  const userPrefix = new RegExp('^c:\\\\users\\\\' + (VFS.currentOwner() || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(\\\\|$)', 'i');
  if (userPrefix.test(raw)) raw = '~' + raw.replace(userPrefix, '\\');
  if (/^c:\\?$/i.test(raw)) return VFS.getNode('C:');
  let node = VFS.resolvePath(raw, baseFolder()?.id);
  if (node && node.type === 'folder' && !VFS.isEffectivelyDeleted(node.id)) return node;
  // Try C:\ root for "Users\..." style paths.
  if (/^(users|windows|program files)/i.test(raw)) {
    node = VFS.resolvePath('C:\\' + raw, null);
    if (node && node.type === 'folder' && !VFS.isEffectivelyDeleted(node.id)) return node;
  }
  // Try the user's home and common folders by name (e.g. "Projects").
  const home = VFS.getNode(VFS.homeId());
  if (home) {
    const direct = childIn(home.id, raw);
    if (direct && direct.type === 'folder') return direct;
  }
  for (const sp of SPECIALS) {
    const f = VFS.getSpecial(sp);
    if (!f) continue;
    const found = childIn(f.id, raw);
    if (found && found.type === 'folder') return found;
  }
  for (const n of VFS.ownerNodes()) {
    if (n.type === 'folder' && !n.system && n.name.toLowerCase() === raw.toLowerCase()) return n;
  }
  return null;
}

function childIn(folderId, name) {
  const want = String(name || '').trim().toLowerCase();
  if (!want) return null;
  for (const n of VFS.children(folderId)) {
    if (n.name.trim().toLowerCase() === want) return n;
  }
  return null;
}

export function resolveNodePath(input, { base = null } = {}) {
  const raw = cleanInput(input);
  if (!raw) return null;
  const start = base ? folderById(base) : baseFolder();
  if (raw.includes('\\') || raw.includes('/') || /^[a-zA-Z]:/.test(raw) || raw.startsWith('~')) {
    let normalized = raw.replace(/\//g, '\\');
    const userPrefix = new RegExp('^c:\\\\users\\\\' + (VFS.currentOwner() || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(\\\\|$)', 'i');
    if (userPrefix.test(normalized)) normalized = '~' + normalized.replace(userPrefix, '\\');
    let node = VFS.resolvePath(normalized, start?.id);
    if (node && !VFS.isEffectivelyDeleted(node.id)) return node;
    // Split parent / leaf and resolve the parent via folder aliases.
    const parts = normalized.split('\\').filter(Boolean);
    if (parts.length >= 2) {
      const leaf = cleanInput(parts.pop());
      const parentFolder = resolveFolder(parts.join('\\'));
      if (parentFolder) {
        const child = childIn(parentFolder.id, leaf);
        if (child && !VFS.isEffectivelyDeleted(child.id)) return child;
      }
    }
    return null;
  }
  // Bare name: check the base folder, then home/special folders, then all owned files.
  const direct = childIn(start?.id, raw);
  if (direct && !VFS.isEffectivelyDeleted(direct.id)) return direct;
  const specialsToTry = ['Documents', 'Desktop', 'Downloads', 'Pictures', 'Music', 'Videos'];
  for (const sp of specialsToTry) {
    const f = VFS.getSpecial(sp);
    if (!f) continue;
    const hit = childIn(f.id, raw);
    if (hit && !VFS.isEffectivelyDeleted(hit.id)) return hit;
  }
  const home = VFS.getNode(VFS.homeId());
  if (home) {
    const hit = childIn(home.id, raw);
    if (hit && !VFS.isEffectivelyDeleted(hit.id)) return hit;
  }
  const owner = VFS.currentOwner();
  const matches = VFS.ownerNodes(owner).filter(n => n.name.toLowerCase() === raw.toLowerCase());
  if (matches.length) {
    matches.sort((a, b) => (b.modifiedAt || 0) - (a.modifiedAt || 0));
    return matches[0];
  }
  return null;
}

function splitPathSpec(pathSpec) {
  const raw = cleanInput(pathSpec).replace(/\//g, '\\');
  const idx = raw.lastIndexOf('\\');
  if (idx === -1) return { folder: null, name: raw };
  return { folder: raw.slice(0, idx), name: raw.slice(idx + 1) };
}

// ---------------------------------------------------------------------------
// agent.md memory file
// ---------------------------------------------------------------------------
export const AGENT_MD_NAME = 'agent.md';

export function findAgentMdNode() {
  const owner = VFS.currentOwner();
  if (!owner) return null;
  const all = VFS.allNodes().filter(n =>
    n.type === 'file' && n.owner === owner && n.name.toLowerCase() === AGENT_MD_NAME && !VFS.isEffectivelyDeleted(n.id));
  if (!all.length) return null;
  const rank = n => {
    if (n.parentId === VFS.getSpecial('Documents')?.id) return 0;
    if (n.parentId === VFS.getSpecial('Desktop')?.id) return 1;
    if (n.parentId === VFS.homeId(owner)) return 2;
    return 3;
  };
  all.sort((a, b) => rank(a) - rank(b) || (b.modifiedAt || 0) - (a.modifiedAt || 0));
  return all[0];
}

export function readAgentMd() {
  const node = findAgentMdNode();
  if (!node) return { exists: false, path: '', content: '', modifiedAt: null };
  return { exists: true, node, path: VFS.pathOf(node), content: String(node.content || ''), modifiedAt: node.modifiedAt, size: VFS.nodeSize(node) };
}

export async function writeAgentMd(content, { append = false } = {}) {
  let node = findAgentMdNode();
  let text = String(content ?? '');
  if (append && node) {
    const old = String(node.content || '').replace(/\s+$/, '');
    text = old ? old + '\n' + text.replace(/^\s+/, '') : text;
  }
  if (node) {
    const res = await VFS.updateContent(node.id, text);
    if (!res.ok) throw new Error(res.error || 'Could not save agent.md.');
    return { created: false, node: VFS.getNode(node.id), path: VFS.pathOf(node.id) };
  }
  const docs = VFS.getSpecial('Documents') || VFS.getNode(VFS.homeId());
  if (!docs) throw new Error('The Documents folder is not available.');
  node = await VFS.createNode(docs.id, { name: AGENT_MD_NAME, type: 'file', kind: 'text', content: text, ext: 'md' });
  return { created: true, node, path: VFS.pathOf(node.id) };
}

const AGENT_MD_TEMPLATE = `# agent.md — Copilot memory

Copilot reads this file every few messages and keeps it in mind.

## About me
- Name:
- Preferred language:
- Time zone:

## Preferences
- Keep answers short and clear.
- Ask before deleting files.

## Projects and notes
- Add facts here that Copilot should remember.
`;

// ---------------------------------------------------------------------------
// App + window helpers
// ---------------------------------------------------------------------------
const APP_ALIASES = {
  wireshark: 'wireshark', 'wireshark web': 'wireshark', 'network analyzer': 'wireshark',
  calc: 'calculator', 'file explorer': 'explorer', files: 'explorer', 'file manager': 'explorer',
  browser: 'edge', 'microsoft edge': 'edge', msedge: 'edge',
  powershell: 'terminal', cmd: 'terminal', 'command prompt': 'terminal', console: 'terminal',
  'microsoft store': 'store', 'ms store': 'store', shop: 'store',
  'notepad++': 'notepad', text: 'notepad', notes: 'notepad',
  settings: 'settings', 'control panel': 'settings',
  'microsoft word': 'word', docs: 'word', 'microsoft excel': 'excel', spreadsheets: 'excel',
  'microsoft powerpoint': 'powerpoint', slides: 'powerpoint', 'microsoft outlook': 'outlook', mail: 'outlook', email: 'outlook',
  'microsoft onenote': 'onenote', notebook: 'onenote',
  'microsoft photos': 'photos', gallery: 'photos', 'microsoft paint': 'paint', 'ms paint': 'paint',
  rzweb: 'rizin', retdec: 'retdec', 'retdec web': 'retdec', ghidra: 'ghidra', 'ghidra web': 'ghidra',
  mindustry: 'mindustry', 'mindustry web': 'mindustry', angr: 'angr', 'angr management': 'angr',
  frida: 'frida', 'frida web': 'frida', 'frida cli': 'frida',
  binwalk: 'binwalk', 'binwalk web': 'binwalk', firmware: 'binwalk', 'firmware analysis': 'binwalk',
  'get started': 'getstarted', tips: 'getstarted', 'microsoft solitaire': 'solitaire', cards: 'solitaire',
};

export function findApp(query) {
  const raw = cleanInput(query);
  const q = norm(raw);
  if (!q) return null;
  if (APPS[q]) return q;
  if (APP_ALIASES[q] && APPS[APP_ALIASES[q]]) return APP_ALIASES[q];
  // Remove leading words like "the", "app", "microsoft".
  let best = null;
  for (const [id, meta] of Object.entries(APPS)) {
    if (meta.hidden) continue;
    const name = norm(meta.name);
    const keywords = norm(meta.keywords || '').split(' ');
    let score = 0;
    if (name === q || id === q) score = 100;
    else if (name.startsWith(q) || q.startsWith(name)) score = 80;
    else if (name.includes(q) || (q.length >= 3 && id.includes(q))) score = 65;
    else if (keywords.includes(q)) score = 55;
    else if (q.length >= 4 && keywords.some(k => k.length >= 4 && q.includes(k))) score = 40;
    if (score && (!best || score > best.score)) best = { id, score };
  }
  return best ? best.id : null;
}

function findWindow({ app, windowId } = {}) {
  const wins = WM.getWindows();
  if (windowId) return wins.find(w => w.id === windowId) || null;
  const appId = app ? (APPS[app] ? app : findApp(app)) : null;
  if (appId) {
    const list = wins.filter(w => w.appId === appId).sort((a, b) => (b.active ? 1 : 0) - (a.active ? 1 : 0));
    return list[0] || null;
  }
  return wins.find(w => w.active) || wins[wins.length - 1] || null;
}

function windowEl(win) {
  if (!win) return null;
  return document.querySelector(`.window[data-win-id="${win.id}"]`);
}

function windowSummary(win) {
  return {
    id: win.id, appId: win.appId, appName: appMeta(win.appId).name, title: win.title,
    active: !!win.active, minimized: !!win.minimized, state: win.state, snap: win.snap,
    bounds: { x: win.x, y: win.y, w: win.w, h: win.h },
  };
}

// ---------------------------------------------------------------------------
// DOM inspection helpers
// ---------------------------------------------------------------------------
function cssEscape(v) {
  if (window.CSS && CSS.escape) return CSS.escape(v);
  return String(v).replace(/["\\]/g, '\\$&');
}

function selectorFor(el, root) {
  if (el.id) return '#' + cssEscape(el.id);
  for (const attr of Array.from(el.attributes || [])) {
    if (attr.name.startsWith('data-') && attr.name !== 'data-win-id' && attr.value) {
      return `[${attr.name}="${cssEscape(attr.value)}"]`;
    }
  }
  if (el.getAttribute && el.getAttribute('aria-label')) return `[aria-label="${cssEscape(el.getAttribute('aria-label'))}"]`;
  if (el.name) return `${el.tagName.toLowerCase()}[name="${cssEscape(el.name)}"]`;
  if (el.classList && el.classList.length) {
    const cls = Array.from(el.classList).filter(c => !/^(active|opening|hover|focus)$/.test(c)).slice(0, 2);
    if (cls.length) return '.' + cls.map(cssEscape).join('.');
  }
  const parts = [];
  let cur = el;
  while (cur && cur !== root && cur.nodeType === 1 && parts.length < 5) {
    let nth = 1;
    let sib = cur.previousElementSibling;
    while (sib) { if (sib.tagName === cur.tagName) nth++; sib = sib.previousElementSibling; }
    parts.unshift(`${cur.tagName.toLowerCase()}:nth-of-type(${nth})`);
    cur = cur.parentElement;
  }
  return parts.join(' > ');
}

function getScopeRoot({ app, windowId, scope = 'app' } = {}) {
  if (scope === 'shell' || scope === 'desktop') {
    const desktop = document.querySelector('#desktop');
    return { root: desktop || document.body, label: 'Desktop shell', win: null };
  }
  const win = findWindow({ app, windowId });
  if (!win) return { root: null, label: '', win: null };
  const el = windowEl(win);
  let root = el ? el.querySelector('.win-body') : null;
  let label = win.title || appMeta(win.appId).name;
  // For same-origin branch apps, inspect the embedded document.
  const frame = root ? root.querySelector('iframe.branch-frame') : null;
  if (frame) {
    try {
      if (frame.contentDocument && frame.contentDocument.body) {
        root = frame.contentDocument.body;
        label = `${label} (embedded page)`;
      }
    } catch (_) { /* cross-origin live app */ }
  }
  return { root, label, win };
}

function elementInfo(el, root) {
  const tag = el.tagName.toLowerCase();
  const text = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 90);
  const label = el.getAttribute('aria-label') || el.getAttribute('title') || el.getAttribute('placeholder') || '';
  let value = '';
  if (tag === 'input' || tag === 'textarea' || tag === 'select') value = String(el.value || '').slice(0, 5000);
  else if (el.isContentEditable) value = String(el.textContent || '').trim().slice(0, 5000);
  return {
    selector: selectorFor(el, root), tag,
    type: el.getAttribute('type') || (tag === 'button' ? 'button' : tag),
    label: (label || text || el.name || '').slice(0, 90),
    text: text || label,
    value,
    checked: tag === 'input' ? !!el.checked : undefined,
    disabled: !!el.disabled,
  };
}

function findElementByText(root, phrase) {
  const q = norm(phrase);
  if (!q) return null;
  const els = Array.from(root.querySelectorAll('button, a[href], input, textarea, select, [role="button"], [role="tab"], [contenteditable="true"], label'));
  let exact = null, partial = null;
  for (const el of els) {
    const rect = el.getBoundingClientRect ? el.getBoundingClientRect() : { width: 1, height: 1 };
    if (!rect.width && !rect.height && !el.isContentEditable) continue;
    const tag = el.tagName.toLowerCase();
    const raw = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
    const label = el.getAttribute('aria-label') || el.getAttribute('title') || el.getAttribute('placeholder') || '';
    const value = (tag === 'input' || tag === 'textarea' || tag === 'select') ? String(el.value || '') : '';
    const candidates = [raw, label, value].map(norm).filter(Boolean);
    if (!candidates.length) continue;
    if (candidates.includes(q)) { if (!exact) exact = el; }
    else if (!partial && candidates.some(c => c.includes(q))) partial = el;
  }
  return exact || partial;
}

// ---------------------------------------------------------------------------
// Tool implementations
// ---------------------------------------------------------------------------
const handlers = {
  get_system_info() {
    const u = state.user || {};
    const files = VFS.ownerNodes().filter(n => n.type === 'file').length;
    const folders = VFS.ownerNodes().filter(n => n.type === 'folder').length;
    const wins = WM.getWindows().map(windowSummary);
    const s = state.settings;
    return ok('Read system information', {
      user: { displayName: u.displayName || u.username || 'User', username: u.username || '' },
      now: new Date().toLocaleString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' }),
      settings: {
        theme: s.theme, wallpaper: s.wallpaper, accent: s.accent, accentName: s.accentName,
        volume: s.volume, muted: s.muted, wifi: s.wifi, bluetooth: s.bluetooth, airplane: s.airplane,
        nightLight: s.nightLight, notifications: s.notifications, focusAssist: s.focusAssist,
        copilotEnabled: s.copilotEnabled !== false, copilotControl: s.copilotControl !== false,
        copilotMemory: s.copilotMemory !== false, copilotMemoryEvery: s.copilotMemoryEvery || 4,
        branchCache: !!s.branchCache,
      },
      fileCount: files, folderCount: folders, appCount: ALL_APPS.length, openWindows: wins,
      branchApps: getBranchCatalog().map(a => a.name),
    });
  },

  list_apps({ filter = '' } = {}) {
    const q = norm(filter);
    const apps = ALL_APPS.map(a => {
      const b = getBranchApp(a.id);
      return {
        id: a.id, name: a.name, category: a.category, desc: a.desc,
        running: WM.isAppRunning(a.id),
        source: b ? (b.source === 'github' ? `GitHub branch ${b.branch}` : `Live build ${b.name}`) : 'built in',
      };
    }).filter(a => !q || norm(`${a.id} ${a.name} ${a.category} ${a.desc}`).includes(q));
    return ok(`Found ${apps.length} app${apps.length === 1 ? '' : 's'}`, { apps });
  },

  list_windows() {
    const wins = WM.getWindows().map(windowSummary);
    return ok(wins.length ? `${wins.length} open window${wins.length === 1 ? '' : 's'}` : 'No open windows', { windows: wins });
  },

  async open_app({ app, url = '', fileId = null, folderId = null } = {}) {
    const id = app && APPS[app] ? app : findApp(app);
    if (!id) return fail(`Could not find an app named "${app}"`, `No app matches "${app}".`);
    const meta = appMeta(id);
    const args = {};
    if (id === 'edge' && url) args.url = url;
    if (fileId && ['notepad', 'word', 'excel', 'powerpoint', 'onenote', 'photos', 'paint'].includes(id)) args.fileId = fileId;
    if (id === 'explorer' && folderId) args.folderId = folderId;
    await WM.openApp(id, args);
    const wins = WM.getWindows().filter(w => w.appId === id);
    const info = wins.length ? windowSummary(wins[wins.length - 1]) : null;
    return ok(`Opened ${meta.name}`, { appId: id, appName: meta.name, window: info });
  },

  async control_window({ action = 'focus', app = '', windowId = '', snap = '' } = {}) {
    const act = String(action || '').toLowerCase();
    if (act === 'minimize_all' || act === 'show_desktop') {
      const wins = WM.getWindows().filter(w => !w.minimized);
      for (const w of wins) WM.minimizeWindow(w.id);
      return ok(`Minimized ${wins.length} window${wins.length === 1 ? '' : 's'}`, { count: wins.length });
    }
    if (act === 'restore_all') {
      const wins = WM.getWindows().filter(w => w.minimized);
      for (const w of wins) WM.restoreMinimizedWindow(w.id);
      return ok(`Restored ${wins.length} window${wins.length === 1 ? '' : 's'}`, { count: wins.length });
    }
    const win = findWindow({ app, windowId });
    if (!win) return fail('No matching window', app ? `No open window for "${app}".` : 'There are no open windows.');
    const id = win.id;
    if (act === 'close') { await WM.closeWindow(id); return ok(`Closed ${win.title || appMeta(win.appId).name}`, { windowId: id }); }
    if (act === 'minimize') { WM.minimizeWindow(id); return ok(`Minimized ${win.title}`, { windowId: id }); }
    if (act === 'maximize') { WM.maximizeWindow(id); WM.focusWindow(id); return ok(`Maximized ${win.title}`, { windowId: id }); }
    if (act === 'restore') { WM.restoreWindow(id); WM.focusWindow(id); return ok(`Restored ${win.title}`, { windowId: id }); }
    if (act === 'focus' || act === 'switch') {
      if (win.minimized) WM.restoreMinimizedWindow(id); else WM.focusWindow(id);
      return ok(`Focused ${win.title}`, { windowId: id });
    }
    if (act === 'snap') {
      const map = { left: 'left-half', right: 'right-half', 'left half': 'left-half', 'right half': 'right-half', 'left third': 'left-third', 'right third': 'right-third', 'left two thirds': 'left-two-thirds', 'right two thirds': 'right-two-thirds', 'left top': 'left-top', 'right top': 'right-top', 'left bottom': 'left-bottom', 'right bottom': 'right-bottom', max: 'max', maximize: 'max' };
      const snapId = map[norm(snap)] || snap;
      const allowed = ['left-half', 'right-half', 'left-two-thirds', 'right-third', 'left-third', 'right-two-thirds', 'left-top', 'right-top', 'left-bottom', 'right-bottom', 'max'];
      if (!allowed.includes(snapId)) return fail('Unknown snap position', `Use one of: left, right, left-top, right-top, left-bottom, right-bottom, left-third, right-third.`);
      WM.snapWindow(id, snapId);
      WM.focusWindow(id);
      return ok(`Snapped ${win.title} to ${snapId}`, { windowId: id, snap: snapId });
    }
    return fail(`Unknown window action: ${action}`);
  },

  list_files({ path = '' } = {}) {
    const folder = resolveFolder(path || 'Desktop');
    if (!folder) return fail(`Folder not found: ${path}`, `The folder "${path}" does not exist.`);
    const items = VFS.children(folder.id).map(n => ({
      id: n.id, name: n.name, type: n.type, kind: n.kind, ext: n.ext || '',
      size: VFS.nodeSize(n), path: VFS.pathOf(n), modifiedAt: n.modifiedAt,
    }));
    return ok(`Listed ${items.length} item${items.length === 1 ? '' : 's'} in ${VFS.pathOf(folder)}`, {
      folder: { id: folder.id, path: VFS.pathOf(folder) }, items,
    });
  },

  search_files({ query = '', scope = 'C:' } = {}) {
    const q = cleanInput(query);
    if (!q) return fail('Search query is empty', 'Give a file name or text to search for.');
    let scopeId = 'C:';
    if (scope && scope !== 'C:' && scope !== 'this pc') {
      const f = resolveFolder(scope);
      if (!f) return fail(`Folder not found: ${scope}`, `The folder "${scope}" does not exist.`);
      scopeId = f.id;
    }
    const matches = VFS.searchNodes(q, scopeId, { owner: VFS.currentOwner(), limit: 30 }).map(n => ({
      id: n.id, name: n.name, type: n.type, kind: n.kind, path: VFS.pathOf(n), size: VFS.nodeSize(n), modifiedAt: n.modifiedAt,
    }));
    return ok(`Found ${matches.length} match${matches.length === 1 ? '' : 'es'} for "${q}"`, { query: q, matches });
  },

  read_file({ path = '' } = {}) {
    const node = resolveNodePath(path);
    if (!node) return fail(`File not found: ${path}`, `Could not find "${path}" in your files.`);
    if (node.type === 'folder') return fail(`"${path}" is a folder`, `"${VFS.pathOf(node)}" is a folder. Use list_files to see its contents.`);
    const ext = (node.ext || extOf(node.name) || '').toLowerCase();
    const isText = node.kind === 'text' || ['txt', 'md', 'log', 'ini', 'json', 'xml', 'js', 'css', 'html', 'csv'].includes(ext);
    if (!isText) {
      return ok(`Read info for ${node.name}`, { name: node.name, path: VFS.pathOf(node), size: VFS.nodeSize(node), kind: node.kind, binary: true, content: '', note: 'This is not a text file.' });
    }
    const full = String(node.content || '');
    const truncated = full.length > 30000;
    return ok(`Read ${node.name} (${formatBytes(VFS.nodeSize(node))})`, {
      name: node.name, path: VFS.pathOf(node), size: VFS.nodeSize(node), binary: false,
      content: truncated ? full.slice(0, 30000) + '\n…[truncated]' : full, truncated,
    });
  },

  async write_file({ path = '', folder = '', name = '', content = '', append = false } = {}) {
    let targetFolder = null;
    let fileName = cleanInput(name);
    if (path) {
      const existing = resolveNodePath(path);
      if (existing) {
        if (existing.type === 'folder') return fail(`"${path}" is a folder`, 'Give a file name, not a folder name.');
        if (existing.readonly) return fail(`${existing.name} is read-only`, 'This file cannot be changed.');
        const oldText = String(existing.content || '');
        const next = append ? oldText + String(content ?? '') : String(content ?? '');
        const res = await VFS.updateContent(existing.id, next);
        if (!res.ok) return fail(`Could not save ${existing.name}`, res.error);
        return ok(`${append ? 'Appended to' : 'Updated'} ${existing.name} (${formatBytes(VFS.nodeSize(VFS.getNode(existing.id)))})`, {
          id: existing.id, name: existing.name, path: VFS.pathOf(existing.id), updated: true,
        });
      }
      const split = splitPathSpec(path);
      fileName = split.name || fileName;
      targetFolder = split.folder ? resolveFolder(split.folder) : resolveFolder(folder || 'Desktop');
    } else {
      targetFolder = resolveFolder(folder || 'Desktop');
    }
    if (!targetFolder) return fail('Folder not found', `The folder "${folder || path}" does not exist.`);
    if (!fileName) return fail('File name is empty', 'Give the new file a name.');
    if (!/\.[a-z0-9]{1,8}$/i.test(fileName)) fileName += '.txt';
    const existing = childIn(targetFolder.id, fileName);
    if (existing) {
      if (existing.type === 'folder') return fail(`"${fileName}" is a folder`, 'Choose another name.');
      if (existing.readonly) return fail(`${fileName} is read-only`, 'This file cannot be changed.');
      const next = append ? String(existing.content || '') + String(content ?? '') : String(content ?? '');
      const res = await VFS.updateContent(existing.id, next);
      if (!res.ok) return fail(`Could not save ${fileName}`, res.error);
      return ok(`${append ? 'Appended to' : 'Updated'} ${fileName} in ${VFS.pathOf(targetFolder)}`, {
        id: existing.id, name: existing.name, path: VFS.pathOf(existing.id), updated: true,
      });
    }
    const err = VFS.nameError(fileName, targetFolder.id, null, 'file');
    if (err) return fail(`Invalid file name: ${fileName}`, err);
    const node = await VFS.createNode(targetFolder.id, {
      name: fileName, type: 'file', kind: VFS.kindForName(fileName), content: String(content ?? ''), ext: extOf(fileName) || 'txt',
    });
    return ok(`Created ${node.name} in ${VFS.pathOf(targetFolder)} (${formatBytes(VFS.nodeSize(node))})`, {
      id: node.id, name: node.name, path: VFS.pathOf(node.id), created: true,
    });
  },

  async create_folder({ path = '', folder = '', name = '' } = {}) {
    let parent = null;
    let folderName = cleanInput(name);
    if (path) {
      const existing = resolveNodePath(path);
      if (existing) {
        if (existing.type === 'folder') return ok(`Folder already exists: ${VFS.pathOf(existing)}`, { id: existing.id, path: VFS.pathOf(existing), existed: true });
        return fail(`"${path}" is a file`, `A file named "${existing.name}" already exists.`);
      }
      const split = splitPathSpec(path);
      folderName = split.name || folderName;
      parent = split.folder ? resolveFolder(split.folder) : resolveFolder(folder || 'Desktop');
    } else {
      parent = resolveFolder(folder || 'Desktop');
    }
    if (!parent) return fail('Folder not found', `The folder "${folder || path}" does not exist.`);
    if (!folderName) return fail('Folder name is empty', 'Give the new folder a name.');
    const err = VFS.nameError(folderName, parent.id, null, 'folder');
    if (err) return fail(`Invalid folder name: ${folderName}`, err);
    const node = await VFS.createFolder(parent.id, folderName);
    return ok(`Created folder ${VFS.pathOf(node)}`, { id: node.id, name: node.name, path: VFS.pathOf(node.id), created: true });
  },

  async delete_file({ path = '', permanent = false } = {}) {
    const node = resolveNodePath(path);
    if (!node) return fail(`File not found: ${path}`, `Could not find "${path}" in your files.`);
    if (node.system || node.id === 'C:') return fail(`${node.name} is protected`, 'System items cannot be deleted.');
    if (permanent) {
      await VFS.deletePermanently([node.id]);
      return ok(`Deleted ${node.name} permanently`, { name: node.name, path: VFS.pathOf(node) });
    }
    const count = await VFS.deleteNodes([node.id]);
    if (!count) return fail(`Could not delete ${node.name}`, 'The item was not deleted.');
    return ok(`Moved ${node.name} to the Recycle Bin`, { name: node.name, path: VFS.pathOf(node) });
  },

  async rename_file({ path = '', newName = '' } = {}) {
    const node = resolveNodePath(path);
    if (!node) return fail(`File not found: ${path}`, `Could not find "${path}" in your files.`);
    const res = await VFS.renameNode(node.id, cleanInput(newName));
    if (!res.ok) return fail(`Could not rename ${node.name}`, res.error);
    return ok(`Renamed ${node.name} to ${res.node.name}`, { id: res.node.id, path: VFS.pathOf(res.node) });
  },

  async move_file({ path = '', destination = '' } = {}) {
    const node = resolveNodePath(path);
    if (!node) return fail(`File not found: ${path}`, `Could not find "${path}" in your files.`);
    const dest = resolveFolder(destination);
    if (!dest) return fail(`Folder not found: ${destination}`, `The folder "${destination}" does not exist.`);
    const res = await VFS.moveNodes([node.id], dest.id);
    if (res.error) return fail(`Could not move ${node.name}`, res.error);
    return ok(`Moved ${node.name} to ${VFS.pathOf(dest)}`, { path: VFS.pathOf(node.id) });
  },

  async open_file({ path = '' } = {}) {
    const node = resolveNodePath(path);
    if (!node) return fail(`File not found: ${path}`, `Could not find "${path}" in your files.`);
    if (window.__win11 && typeof window.__win11.openFileNode === 'function') await window.__win11.openFileNode(node.id);
    else window.dispatchEvent(new CustomEvent('win11:open-node', { detail: { id: node.id } }));
    return ok(`Opened ${node.name}`, { id: node.id, name: node.name, path: VFS.pathOf(node) });
  },

  async run_terminal({ command = '', cwd = '' } = {}) {
    const cmd = String(command || '').trim();
    if (!cmd) return fail('Terminal command is empty', 'Give a command to run.');
    let cwdNode = null;
    if (cwd) {
      cwdNode = resolveFolder(cwd);
      if (!cwdNode) return fail(`Folder not found: ${cwd}`, `The folder "${cwd}" does not exist.`);
    }
    if (!WM.isAppRunning('terminal')) await WM.openApp('terminal', cwdNode ? { cwd: cwdNode.id } : {});
    const res = await runTerminalCommand(cmd, { cwdId: cwdNode?.id || null });
    const output = String(res?.output || '').trim();
    return ok(`Ran "${cmd}" in Terminal`, { command: cmd, cwd: res?.cwd || '', output, lines: res?.lines || [] });
  },

  get_settings() {
    const s = state.settings;
    return ok('Read settings', {
      settings: {
        theme: s.theme, wallpaper: s.wallpaper, accent: s.accent, accentName: s.accentName,
        volume: s.volume, muted: s.muted, wifi: s.wifi, bluetooth: s.bluetooth, airplane: s.airplane,
        nightLight: s.nightLight, notifications: s.notifications, focusAssist: s.focusAssist,
        brightness: s.brightness, taskbarAlign: s.taskbarAlign, transparency: s.transparency, animations: s.animations,
        copilotEnabled: s.copilotEnabled !== false, copilotControl: s.copilotControl !== false,
        copilotMemory: s.copilotMemory !== false, copilotMemoryEvery: s.copilotMemoryEvery || 4,
        branchCache: !!s.branchCache,
      },
      wallpapers: WALLPAPERS.map(w => ({ id: w.id, name: w.name, label: w.label, mode: w.mode })),
      accents: ACCENTS,
    });
  },

  async set_setting({ key = '', value } = {}) {
    const k = String(key || '').trim();
    const parseBool = v => v === true || ['1', 'true', 'on', 'yes', 'enabled'].includes(norm(v));
    const boolKeys = ['muted', 'wifi', 'bluetooth', 'airplane', 'nightLight', 'notifications', 'focusAssist', 'transparency', 'animations', 'copilotEnabled', 'copilotControl', 'copilotMemory', 'branchCache'];
    if (boolKeys.includes(k)) {
      const next = typeof value === 'string' && ['toggle', 'switch'].includes(norm(value))
        ? !(k === 'branchCache' ? !!state.settings.branchCache : state.settings[k] !== false && state.settings[k])
        : parseBool(value);
      await setSetting(k, next);
      return ok(`${k} is now ${next ? 'on' : 'off'}`, { key: k, value: next });
    }
    if (k === 'theme') {
      let next = norm(value);
      if (['toggle', 'switch'].includes(next)) next = state.settings.theme === 'dark' ? 'light' : 'dark';
      if (!['dark', 'light'].includes(next)) return fail('Theme must be dark or light', 'Use "dark" or "light".');
      await setSetting('theme', next);
      return ok(`Theme set to ${next}`, { key: k, value: next });
    }
    if (k === 'wallpaper') {
      const q = norm(value).replace(/\.(jpg|jpeg|png)$/i, '');
      let wp = WALLPAPERS.find(w => w.id === q || norm(w.name) === q || norm(w.label) === q);
      if (!wp) wp = WALLPAPERS.find(w => norm(w.name).includes(q) || norm(w.label).includes(q) || q.includes(norm(w.name)));
      if (!wp && q.includes('bloom')) wp = WALLPAPERS.find(w => w.id === 'bloom-dark') || WALLPAPERS[0];
      if (!wp && q.includes('spotlight')) wp = WALLPAPERS.find(w => w.id === 'spotlight');
      if (!wp) return fail(`Unknown wallpaper: ${value}`, 'Use Bloom, Bloom Dark or Spotlight.');
      await setSetting('wallpaper', wp.id);
      return ok(`Wallpaper set to ${wp.name}`, { key: k, value: wp.id, name: wp.label });
    }
    if (k === 'accent') {
      const raw = cleanInput(value);
      let acc = ACCENTS.find(a => a.value.toLowerCase() === raw.toLowerCase() || norm(a.name) === norm(raw));
      if (!acc && /^#[0-9a-f]{6}$/i.test(raw)) acc = { name: 'Custom', value: raw };
      if (!acc) return fail(`Unknown accent color: ${value}`, `Use a name like Windows blue, Teal, Green, Purple or a #rrggbb color.`);
      await setSetting('accent', acc.value);
      await setSetting('accentName', acc.name);
      return ok(`Accent color set to ${acc.name}`, { key: k, value: acc.value, name: acc.name });
    }
    if (k === 'volume' || k === 'brightness') {
      const n = Math.max(0, Math.min(100, Math.round(Number(value))));
      if (!Number.isFinite(n)) return fail('Value must be a number', 'Use a number from 0 to 100.');
      await setSetting(k, n);
      return ok(`${k} set to ${n}%`, { key: k, value: n });
    }
    if (k === 'copilotMemoryEvery') {
      const n = Math.max(1, Math.min(20, Math.round(Number(value))));
      if (!Number.isFinite(n)) return fail('Value must be a number', 'Use a number from 1 to 20.');
      await setSetting(k, n);
      return ok(`agent.md is refreshed every ${n} message${n === 1 ? '' : 's'}`, { key: k, value: n });
    }
    if (k === 'taskbarAlign') {
      const next = norm(value) === 'left' ? 'left' : norm(value) === 'center' ? 'center' : null;
      if (!next) return fail('Taskbar alignment must be center or left', 'Use "center" or "left".');
      await setSetting(k, next);
      return ok(`Taskbar aligned to ${next}`, { key: k, value: next });
    }
    return fail(`Unknown setting: ${key}`, 'This setting cannot be changed by Copilot.');
  },

  read_agent_md() {
    const mem = readAgentMd();
    if (!mem.exists) return ok('No agent.md memory file yet', { exists: false, content: '', path: '' });
    const truncated = mem.content.length > 20000;
    return ok(`Read agent.md (${formatBytes(mem.size)})`, {
      exists: true, path: mem.path, content: truncated ? mem.content.slice(0, 20000) + '\n…[truncated]' : mem.content, truncated,
    });
  },

  async update_agent_md({ content = '', append = false, template = false } = {}) {
    const text = template ? AGENT_MD_TEMPLATE : String(content ?? '');
    const res = await writeAgentMd(text, { append: !!append });
    window.dispatchEvent(new CustomEvent('copilot-memory-change', { detail: { path: res.path } }));
    return ok(`${res.created ? 'Created' : 'Updated'} agent.md at ${res.path}`, { path: res.path, created: res.created });
  },

  get_agent_md_template() {
    return ok('Created agent.md template', { content: AGENT_MD_TEMPLATE });
  },

  ui_inspect({ app = '', windowId = '', scope = 'app', includeHtml = false } = {}) {
    const { root, label, win } = getScopeRoot({ app, windowId, scope });
    if (!root) {
      return fail('No window to inspect', app ? `No open window for "${app}".` : 'Open an app first, or use scope "shell".');
    }
    const text = String(root.innerText || root.textContent || '').replace(/\s+/g, ' ').trim();
    const nodes = root.querySelectorAll('button, input, textarea, select, a[href], [contenteditable="true"], [role="button"], [role="tab"]');
    const interactive = [];
    const seen = new Set();
    for (const el of nodes) {
      if (interactive.length >= 70) break;
      const rect = el.getBoundingClientRect ? el.getBoundingClientRect() : { width: 1, height: 1 };
      if (!rect.width && !rect.height && !el.isContentEditable) continue;
      const info = elementInfo(el, root);
      if (seen.has(info.selector)) continue;
      seen.add(info.selector);
      interactive.push(info);
    }
    return ok(`Inspected ${label || 'active window'}`, {
      window: win ? windowSummary(win) : null, label: label || 'Desktop shell',
      text: text.slice(0, 4000), truncated: text.length > 4000,
      interactive, html: includeHtml ? String(root.innerHTML || '').slice(0, 8000) : undefined,
    });
  },

  async ui_action({ action = 'click', selector = '', text = '', value = '', app = '', windowId = '', scope = 'app' } = {}) {
    const { root, label } = getScopeRoot({ app, windowId, scope });
    if (!root) return fail('No window to control', 'Open the app first.');
    const act = String(action || '').toLowerCase();
    if (!selector && !text) return fail('Selector or text is required', 'Use ui_inspect to find an element selector, or pass text.');
    let targetName = selector;
    let el = null;
    if (selector) {
      try { el = root.querySelector(selector); } catch (_) { el = null; }
      targetName = selector;
    } else if (text) {
      el = findElementByText(root, text);
      targetName = text;
    }
    if (!el) return fail(`Element not found: ${targetName}`, `No element matches "${targetName}" in ${label || 'the window'}. Use ui_inspect to see selectors.`);
    if (act === 'click') {
      el.click();
      return ok(`Clicked ${elementInfo(el, root).text || targetName} in ${label}`, { selector: targetName, tag: el.tagName.toLowerCase() });
    }
    if (act === 'fill' || act === 'set_value' || act === 'type') {
      const tag = el.tagName.toLowerCase();
      if (tag === 'input' || tag === 'textarea') {
        const proto = tag === 'textarea' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
        if (setter) setter.call(el, String(value)); else el.value = String(value);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      } else if (tag === 'select') {
        el.value = String(value);
        el.dispatchEvent(new Event('change', { bubbles: true }));
      } else if (el.isContentEditable) {
        el.focus();
        el.textContent = String(value);
        try {
          const range = document.createRange(); range.selectNodeContents(el); range.collapse(false);
          const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(range);
        } catch (_) {}
        el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: String(value) }));
      } else {
        return fail('Element cannot take text', `"${selector}" is not an input, text area, select or editable area.`);
      }
      return ok(`Filled ${targetName} in ${label}`, { selector: targetName, value: String(value).slice(0, 200) });
    }
    if (act === 'key' || act === 'press') {
      const key = String(value || selector || 'Enter');
      const target = el === root ? (root.querySelector('input, textarea, [contenteditable="true"]') || root) : el;
      target.focus?.();
      const opts = { key, code: key.length === 1 ? 'Key' + key.toUpperCase() : key, bubbles: true, cancelable: true };
      target.dispatchEvent(new KeyboardEvent('keydown', opts));
      target.dispatchEvent(new KeyboardEvent('keypress', opts));
      target.dispatchEvent(new KeyboardEvent('keyup', opts));
      return ok(`Pressed ${key} in ${label}`, { key });
    }
    if (act === 'focus') {
      el.focus?.();
      return ok(`Focused ${targetName} in ${label}`, { selector: targetName });
    }
    return fail(`Unknown UI action: ${action}`, 'Use click, fill or key.');
  },

  async branch_apps({ action = 'list', app = '', enabled = true } = {}) {
    const act = String(action || 'list').toLowerCase();
    if (act === 'list') {
      const apps = getBranchCatalog().map(a => ({
        id: a.id, name: a.name, branch: a.branch, source: a.source, url: branchAppUrl(a),
        sourceText: branchAppSourceText(a), license: a.license, sizeHint: a.sizeHint,
        description: a.description, running: WM.isAppRunning(a.id),
      }));
      return ok(`${apps.length} GitHub branch apps available`, { apps, catalogSource: getBranchCatalogSource() });
    }
    if (act === 'status') {
      const st = await getBranchCacheStatus();
      const info = getBranchServiceWorkerState();
      return ok(`Branch cache is ${st.enabled ? 'on' : 'off'}`, {
        enabled: !!st.enabled, entries: st.entries || 0, bytes: st.bytes || 0,
        formattedBytes: formatBytes(st.bytes || 0), serviceWorker: info,
      });
    }
    if (act === 'set_cache' || act === 'enable_cache' || act === 'disable_cache') {
      const want = act === 'enable_cache' ? true : act === 'disable_cache' ? false : !!enabled;
      await setBranchCacheEnabled(want);
      const st = await getBranchCacheStatus();
      return ok(`Branch app cache ${want ? 'turned on' : 'turned off'}`, { enabled: want, entries: st.entries || 0, bytes: st.bytes || 0 });
    }
    if (act === 'clear_cache') {
      const res = await clearBranchCache();
      if (!res || !res.ok) return fail('Could not clear branch cache', 'The service worker did not reply.');
      return ok('Cleared the branch app cache', { cleared: true });
    }
    if (act === 'open') {
      const found = getBranchApp(app) || getBranchCatalog().find(a => norm(a.name) === norm(app));
      if (!found) return fail(`Unknown branch app: ${app}`, 'Use action "list" to see branch apps.');
      return handlers.open_app({ app: found.id });
    }
    return fail(`Unknown branch_apps action: ${action}`, 'Use list, status, set_cache or clear_cache.');
  },
};

// Tool schema list used by the WebLLM function-calling loop.
export const TOOL_SPECS = [
  { name: 'get_system_info', description: 'Get user, date/time, settings, counts, open windows and branch apps.', parameters: { type: 'object', properties: {} } },
  { name: 'list_apps', description: 'List installed apps with ids, names, categories and running state.', parameters: { type: 'object', properties: { filter: { type: 'string' } } } },
  { name: 'list_windows', description: 'List all open windows.', parameters: { type: 'object', properties: {} } },
  { name: 'open_app', description: 'Open an app by id or name. Optionally pass url for Edge, fileId for Notepad or folderId for Explorer.', parameters: { type: 'object', properties: { app: { type: 'string' }, url: { type: 'string' }, fileId: { type: 'string' }, folderId: { type: 'string' } }, required: ['app'] } },
  { name: 'control_window', description: 'Focus, minimize, maximize, restore, snap or close an app window. Actions: focus, minimize, maximize, restore, close, snap, minimize_all, restore_all.', parameters: { type: 'object', properties: { action: { type: 'string' }, app: { type: 'string' }, windowId: { type: 'string' }, snap: { type: 'string' } }, required: ['action'] } },
  { name: 'list_files', description: 'List files and folders in Desktop, Documents, Downloads or another folder path.', parameters: { type: 'object', properties: { path: { type: 'string' } } } },
  { name: 'search_files', description: 'Search file names and text file contents.', parameters: { type: 'object', properties: { query: { type: 'string' }, scope: { type: 'string' } }, required: ['query'] } },
  { name: 'read_file', description: 'Read a text file from the virtual file system.', parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] } },
  { name: 'write_file', description: 'Create or overwrite a text file. path can be "Desktop\\notes.txt" or a bare name; folder defaults to Desktop. Use append=true to add text.', parameters: { type: 'object', properties: { path: { type: 'string' }, folder: { type: 'string' }, name: { type: 'string' }, content: { type: 'string' }, append: { type: 'boolean' } } } },
  { name: 'create_folder', description: 'Create a folder in the file system.', parameters: { type: 'object', properties: { path: { type: 'string' }, folder: { type: 'string' }, name: { type: 'string' } } } },
  { name: 'delete_file', description: 'Delete a file or folder. Moves it to the Recycle Bin unless permanent=true.', parameters: { type: 'object', properties: { path: { type: 'string' }, permanent: { type: 'boolean' } }, required: ['path'] } },
  { name: 'rename_file', description: 'Rename a file or folder.', parameters: { type: 'object', properties: { path: { type: 'string' }, newName: { type: 'string' } }, required: ['path', 'newName'] } },
  { name: 'move_file', description: 'Move a file or folder into another folder.', parameters: { type: 'object', properties: { path: { type: 'string' }, destination: { type: 'string' } }, required: ['path', 'destination'] } },
  { name: 'open_file', description: 'Open a file or folder in its app (Notepad, Photos, Explorer, etc.).', parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] } },
  { name: 'run_terminal', description: 'Run a command in the Windows Terminal app and return its output. Commands: dir, cd, type, echo, mkdir, touch, del, copy, move, rename, tree, ipconfig, ping, start, etc.', parameters: { type: 'object', properties: { command: { type: 'string' }, cwd: { type: 'string' } }, required: ['command'] } },
  { name: 'get_settings', description: 'Read Windows settings and available wallpapers and accents.', parameters: { type: 'object', properties: {} } },
  { name: 'set_setting', description: 'Change a setting. Keys: theme (dark/light), wallpaper, accent, volume, brightness, muted, wifi, bluetooth, airplane, nightLight, notifications, focusAssist, copilotEnabled, copilotControl, copilotMemory, copilotMemoryEvery, branchCache, taskbarAlign.', parameters: { type: 'object', properties: { key: { type: 'string' }, value: {} }, required: ['key', 'value'] } },
  { name: 'read_agent_md', description: 'Read the agent.md memory file.', parameters: { type: 'object', properties: {} } },
  { name: 'update_agent_md', description: 'Create or update agent.md memory. Use append=true to add text.', parameters: { type: 'object', properties: { content: { type: 'string' }, append: { type: 'boolean' } }, required: ['content'] } },
  { name: 'ui_inspect', description: 'Inspect the active or named app window (or scope "shell"): visible text and interactive elements with selectors.', parameters: { type: 'object', properties: { app: { type: 'string' }, windowId: { type: 'string' }, scope: { type: 'string' }, includeHtml: { type: 'boolean' } } } },
  { name: 'ui_action', description: 'Interact with any app UI. action: click, fill (or set_value/type), key, focus. Pass a CSS selector or visible text (for buttons/links/fields), plus value for fill.', parameters: { type: 'object', properties: { action: { type: 'string' }, selector: { type: 'string' }, text: { type: 'string' }, value: { type: 'string' }, app: { type: 'string' }, scope: { type: 'string' } }, required: ['action'] } },
  { name: 'branch_apps', description: 'Manage GitHub branch apps. action: list, status, set_cache (enabled=true/false), clear_cache, open (app=id).', parameters: { type: 'object', properties: { action: { type: 'string' }, app: { type: 'string' }, enabled: { type: 'boolean' } } } },
];

export async function executeTool(name, args = {}) {
  const fn = handlers[name];
  if (!fn) return fail(`Unknown tool: ${name}`, `The tool "${name}" does not exist.`);
  try {
    const res = await fn(args && typeof args === 'object' ? args : {});
    return res && typeof res === 'object' ? res : ok('Done', { result: res });
  } catch (err) {
    return fail(`${name} failed`, String(err && err.message || err));
  }
}

export function getAgentMdTemplate() { return AGENT_MD_TEMPLATE; }
export { windowSummary, findWindow };
