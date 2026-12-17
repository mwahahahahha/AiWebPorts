// Copilot Agent Core: built-in tool-using agent. It parses natural-language
// requests and acts on the real desktop through the tool layer.
import { executeTool, findApp, readAgentMd, resolveFolder, resolveNodePath } from './tools.js';
import { state } from '../state.js';
import { ALL_APPS, appMeta, WALLPAPERS } from '../data.js';
import { ratingText, getModel } from './catalog.js';
import { getBranchCatalog, getBranchApp } from '../branch-apps.js';
import { formatBytes } from '../util.js';
import * as VFS from '../vfs.js';
import * as WM from '../wm.js';

const CTX = { lastApp: null, lastFile: null, lastFolder: null };

export function resetAgentContext() {
  CTX.lastApp = null; CTX.lastFile = null; CTX.lastFolder = null;
}

function clean(v) {
  let s = String(v ?? '').trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'")) || (s.startsWith('`') && s.endsWith('`'))) s = s.slice(1, -1);
  return s.trim();
}
function unquoteIfWrapped(s) {
  const t = String(s ?? '').trim();
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'")) || (t.startsWith('`') && t.endsWith('`'))) return t.slice(1, -1);
  return t;
}
function norm(s) { return String(s || '').toLowerCase().replace(/[\s_]+/g, ' ').trim(); }
function stripPunct(s) { return String(s || '').trim().replace(/^[,\s]+|[.!?\s]+$/g, '').trim(); }

function splitSegments(text) {
  const segments = [];
  let cur = '';
  let quote = null;
  const s = String(text || '');
  const verbs = /^(?:open|close|launch|start|run|create|make|write|type|save|read|show|list|set|switch|turn|play|add|delete|remove|rename|move|copy|remember|forget|minimize|maximize|restore|snap|focus|mute|unmute|enable|disable|cache|clear|inspect|go|append|put|enter|change|use|find|search)\b/i;
  const push = () => { const t = cur.trim(); if (t) segments.push(t); cur = ''; };
  outer: for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quote) {
      cur += ch;
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') { quote = ch; cur += ch; continue; }
    if (ch === ';' || ch === '\n') { push(); continue; }
    const rest = s.slice(i).toLowerCase();
    for (const conn of [' and then ', ' then ', ', then ']) {
      if (rest.startsWith(conn)) { push(); i += conn.length - 1; continue outer; }
    }
    if (rest.startsWith(' and ')) {
      const after = s.slice(i + 5);
      const m = after.match(verbs);
      if (m && cur.trim()) {
        // Do not split "and go ..." unless it is "and go to <url>" or edge is involved.
        if (/^go\b/i.test(after) && !/^go\s+to\s+\S+/i.test(after)) { /* keep */ }
        else { push(); i += 4; continue; }
      }
    }
    cur += ch;
  }
  push();
  if (!segments.length && s.trim()) segments.push(s.trim());
  return segments;
}

// Parse "notes.txt on the desktop" or "Documents\notes.txt" into a path spec.
function parseTargetPhrase(phrase, { defaultFolder = 'Desktop', addExt = '.txt' } = {}) {
  let s = clean(phrase);
  let folder = defaultFolder;
  if (!s) return `${defaultFolder}\\Untitled${addExt || ''}`;
  // Explicit path with a drive, tilde, or backslash.
  if (/^(?:[a-zA-Z]:|~)/.test(s) || /[\\/]/.test(s)) {
    if (/[\\/]/.test(s) && !/^(?:[a-zA-Z]:|~)/.test(s)) {
      // "desktop\notes.txt" -> let resolveFolder expand the first segment.
      const parts = s.replace(/\//g, '\\').split('\\').filter(Boolean);
      const last = parts.pop();
      let name = clean(last);
      if (addExt && !/\.[a-z0-9]{1,8}$/i.test(name)) name += addExt;
      const parent = parts.join('\\');
      if (parent && resolveFolder(parent)) return `${parent}\\${name}`;
      return name;
    }
    let out = s.replace(/\//g, '\\');
    if (addExt) {
      const bits = out.split('\\');
      const last = bits.pop();
      if (!/\.[a-z0-9]{1,8}$/i.test(last)) bits.push(last + addExt); else bits.push(last);
      out = bits.join('\\');
    }
    return out;
  }
  // Trailing location: "on the desktop", "in Documents", "in my downloads folder".
  const locRe = /^(.*?)\s+(?:on|in|into|inside|to)\s+(?:the\s+|my\s+)?(desktop|documents?|downloads?|pictures?|photos?|music|videos?)(?:\s+folder)?\s*$/i;
  const lm = s.match(locRe);
  if (lm && lm[1].trim()) {
    const key = norm(lm[2]);
    folder = key.startsWith('desktop') ? 'Desktop' : key.startsWith('document') ? 'Documents' : key.startsWith('download') ? 'Downloads' : key.startsWith('picture') || key.startsWith('photo') ? 'Pictures' : key === 'music' ? 'Music' : 'Videos';
    s = lm[1].trim();
  } else {
    const genRe = /^(.*?)\s+(?:in|into|inside)\s+(?:the\s+|my\s+)?([A-Za-z0-9 _.()-]+?)(?:\s+folder)?\s*$/i;
    const gm = s.match(genRe);
    if (gm && gm[1].trim() && resolveFolder(gm[2])) { folder = gm[2].trim(); s = gm[1].trim(); }
  }
  s = s.replace(/^(?:named|called)\s+/i, '').trim();
  s = unquoteIfWrapped(s || 'Untitled');
  if (addExt && !/\.[a-z0-9]{1,8}$/i.test(s)) s += addExt;
  return `${folder}\\${s}`;
}

// Parse "notes.txt on desktop with milk and eggs" into { namePart, content }.
function parseFileCreation(phrase) {
  let s = String(phrase || '').trim();
  const markers = [
    /\s+with\s+(?:the\s+)?(?:content|contents|text)\s*:?\s*/i,
    /\s+containing\s+/i,
    /\s+that\s+says\s+/i,
    /\s+saying\s+/i,
    /\s+with\s+/i,
  ];
  let best = null;
  for (const re of markers) {
    const m = s.match(re);
    if (m && (!best || m.index < best.index)) best = { index: m.index, len: m[0].length };
  }
  let content = null;
  if (best) {
    content = unquoteIfWrapped(s.slice(best.index + best.len).trim());
    s = s.slice(0, best.index).trim();
  }
  s = s.replace(/^(?:a|an|the)\s+/i, '').replace(/^(?:new\s+)?(?:text\s+)?(?:file|document)\s+/i, '').replace(/^(?:named|called)\s+/i, '');
  if (!s) s = 'Untitled.txt';
  return { namePart: s.trim(), content };
}

function listReply(res) {
  if (!res.ok) return res.error || 'Could not list that folder.';
  const { folder, items } = res;
  if (!items.length) return `${folder.path || folder} is empty.`;
  const lines = items.map(n => n.type === 'folder' ? `[Folder] ${n.name}` : `${n.name} (${formatBytes(n.size)})`);
  return `${folder.path || folder} (${items.length} item${items.length === 1 ? '' : 's'}):\n${lines.join('\n')}`;
}

function windowsReply(res) {
  if (!res.ok) return 'Could not list windows.';
  if (!res.windows.length) return 'No windows are open.';
  return 'Open windows:\n' + res.windows.map(w => `• ${w.appName} — ${w.title}${w.minimized ? ' (minimized)' : ''}${w.active ? ' (active)' : ''}`).join('\n');
}

function appsReply(res) {
  if (!res.ok) return 'Could not list apps.';
  const groups = new Map();
  for (const a of res.apps) {
    if (!groups.has(a.category)) groups.set(a.category, []);
    groups.get(a.category).push(a.name + (a.running ? ' (open)' : ''));
  }
  const lines = [];
  for (const [cat, names] of groups) lines.push(`${cat}: ${names.join(', ')}`);
  return `${res.apps.length} apps are available:\n${lines.join('\n')}`;
}

const APP_FEATURE_KEYS = [
  [/(?:branch|github|offline)\s*(?:app\s*)?cache|^cache$/, 'branchCache'],
  [/app\s*control|control\s*apps?|tool\s*control/, 'copilotControl'],
  [/agent\s*memory|memory\s*(?:refresh|file)?|agent\.md/, 'copilotMemory'],
  [/\bcopilot\b|\bai\b/, 'copilotEnabled'],
  [/wi-?fi|wireless/, 'wifi'],
  [/bluetooth/, 'bluetooth'],
  [/airplane(?:\s+mode)?|flight\s+mode/, 'airplane'],
  [/night\s*light/, 'nightLight'],
  [/notifications?/, 'notifications'],
  [/focus\s*assist|do\s+not\s+disturb/, 'focusAssist'],
  [/animations?/, 'animations'],
  [/transparency/, 'transparency'],
];

async function handleSettings(seg, { call }) {
  const s = stripPunct(seg);
  let m;
  // Theme
  if (/\b(?:dark|light)\s*(?:mode|theme)\b/i.test(s) || /^(?:make it|go)\s+(?:dark|light)$/i.test(s) || /^toggle (?:the )?(?:theme|dark mode)$/i.test(s) || /^(?:dark|light)\s+mode$/i.test(s)) {
    let mode = null;
    if (/toggle/i.test(s)) mode = 'toggle';
    else {
      const dark = /dark/i.test(s);
      const neg = /\b(?:turn off|disable|stop|exit|off)\b/i.test(s);
      mode = dark ? (neg ? 'light' : 'dark') : (neg ? 'dark' : 'light');
    }
    const res = await call('set_setting', { key: 'theme', value: mode });
    return res.ok ? `Theme changed to ${res.value} mode.` : res.error;
  }
  // Wallpaper
  m = s.match(/^(?:change|set|switch|use|put)\b.*?\bwallpaper\b(?:\s+(?:to|as))?\s*(.*)$/i) || s.match(/^wallpaper\s+(?:to\s+)?(.+)$/i);
  if (m) {
    const val = clean(m[1]);
    if (!val) {
      const wp = WALLPAPERS.map(w => w.label).join(', ');
      return `Which wallpaper? Available: ${wp}.`;
    }
    const res = await call('set_setting', { key: 'wallpaper', value: val });
    if (!res.ok) return `${res.error} Available: ${WALLPAPERS.map(w => w.label).join(', ')}.`;
    return `Wallpaper set to ${res.name}.`;
  }
  // Accent color
  m = s.match(/^(?:change|set)\b.*?\baccent(?:\s+colou?r)?\b(?:\s+to)?\s+(.+)$/i);
  if (m) {
    const res = await call('set_setting', { key: 'accent', value: clean(m[1]) });
    return res.ok ? `Accent color set to ${res.name}.` : res.error;
  }
  // Volume / brightness
  m = s.match(/^(?:set\s+)?volume(?:\s+to)?\s+(\d{1,3})\s*%?$/i);
  if (m) {
    const res = await call('set_setting', { key: 'volume', value: Number(m[1]) });
    return res.ok ? `Volume set to ${res.value}%.` : res.error;
  }
  if (/^(?:turn\s+)?volume\s+(up|down)$/i.test(s) || /^(?:turn\s+)?(?:up|down)\s+(?:the\s+)?volume$/i.test(s)) {
    const dir = /down/i.test(s) ? -10 : 10;
    const cur = state.settings.volume ?? 64;
    const res = await call('set_setting', { key: 'volume', value: cur + dir });
    return res.ok ? `Volume set to ${res.value}%.` : res.error;
  }
  m = s.match(/^(?:set\s+)?brightness(?:\s+to)?\s+(\d{1,3})\s*%?$/i);
  if (m) {
    const res = await call('set_setting', { key: 'brightness', value: Number(m[1]) });
    return res.ok ? `Brightness set to ${res.value}%.` : res.error;
  }
  if (/^(?:mute|silence)(?:\s+(?:the\s+)?(?:sound|audio|volume|pc))?$/i.test(s)) {
    await call('set_setting', { key: 'muted', value: true });
    return 'Sound is muted.';
  }
  if (/^unmute(?:\s+(?:the\s+)?(?:sound|audio|volume|pc))?$/i.test(s)) {
    await call('set_setting', { key: 'muted', value: false });
    return 'Sound is on.';
  }
  // Memory refresh interval
  m = s.match(/(?:agent\.md|memory|remember).*?every\s+(\d{1,2})\s+messages?/i) || s.match(/refresh\s+agent\.md\s+every\s+(\d{1,2})/i);
  if (m) {
    const res = await call('set_setting', { key: 'copilotMemoryEvery', value: Number(m[1]) });
    return res.ok ? `agent.md will be read again every ${res.value} message${res.value === 1 ? '' : 's'}.` : res.error;
  }
  // On/off features
  m = s.match(/^(?:please\s+)?(turn|switch|set)\s+(on|off)\s+(.+)$/i) || s.match(/^(enable|disable|activate|deactivate)\s+(.+)$/i);
  if (m) {
    let on, featureRaw;
    if (m.length >= 4) { on = norm(m[2]) === 'on'; featureRaw = m[3]; }
    else { on = /^(enable|activate)$/i.test(m[1]); featureRaw = m[2]; }
    const found = APP_FEATURE_KEYS.find(([re]) => re.test(featureRaw));
    if (found) {
      const key = found[1];
      const res = await call('set_setting', { key, value: on });
      if (!res.ok) return res.error;
      if (key === 'branchCache') {
        if (on) {
          const st = await call('branch_apps', { action: 'status' });
          return `Branch app cache is on. Files loaded from GitHub are saved for offline use${st.entries ? ` (${st.entries} files, ${formatBytes(st.bytes || 0)})` : ''}.`;
        }
        return 'Branch app cache is off. GitHub apps load fresh each time.';
      }
      const label = key === 'copilotEnabled' ? 'Copilot' : key === 'copilotControl' ? 'Copilot app control' : key === 'copilotMemory' ? 'agent.md memory' : key === 'nightLight' ? 'Night light' : key[0].toUpperCase() + key.slice(1);
      return `${label} is now ${res.value ? 'on' : 'off'}.`;
    }
  }
  return null;
}

async function handleFiles(seg, { call }) {
  const s = stripPunct(seg);
  let m;
  // List folders / "what is in Documents"
  m = s.match(/^(?:list|show)\s+(?:the\s+|my\s+)?(?:files|contents|folders)(?:\s+(?:in|on|of|inside))?\s*(.*)$/i)
    || s.match(/^(?:what(?:'s| is)?|what files are)\s+(?:in|inside|on)\s+(?:the\s+|my\s+)?(.+?)(?:\s+folder)?$/i)
    || s.match(/^(?:ls|dir)\s*(.*)$/i);
  if (m) {
    let folderArg = clean(m[1] || '');
    folderArg = folderArg.replace(/\s+folder$/i, '').trim();
    if (!folderArg || /^(?:my\s+)?files$/i.test(folderArg) || folderArg === 'desktop' && !m[0].toLowerCase().includes('desktop')) folderArg = folderArg || 'Desktop';
    const res = await call('list_files', { path: folderArg || 'Desktop' });
    if (res.ok) CTX.lastFolder = res.folder.path;
    return listReply(res);
  }
  // Search
  m = s.match(/^(?:search|find|look for)\s+(?:for\s+)?(?:my\s+)?(?:files?\s+)?(?:(?:named|called|containing)\s+)?(.+)$/i);
  if (m) {
    let q = clean(m[1]);
    let scope = 'C:';
    const inM = q.match(/^(.+?)\s+in\s+(?:the\s+|my\s+)?(desktop|documents?|downloads?|pictures?|music|videos?)$/i);
    if (inM) { q = clean(inM[1]); scope = inM[2]; }
    // If the query resolves to an app name, do not treat as a file search unless it says file.
    const res = await call('search_files', { query: q.replace(/^files?\s+/i, ''), scope });
    if (!res.ok) return res.error;
    if (!res.matches.length) return `No files or folders match "${res.query}".`;
    return `Found ${res.matches.length} match${res.matches.length === 1 ? '' : 'es'} for "${res.query}":\n` + res.matches.map(n => `• ${n.name}${n.type === 'folder' ? ' [Folder]' : ''} — ${n.path}`).join('\n');
  }
  // Where is X
  m = s.match(/^where is\s+(.+?)\??$/i);
  if (m) {
    const node = resolveNodePath(clean(m[1]));
    if (!node) return `I could not find "${clean(m[1])}" in your files.`;
    return `${node.name} is at ${VFS.pathOf(node)}${node.type === 'folder' ? ' (folder)' : ` (${formatBytes(VFS.nodeSize(node))})`}.`;
  }
  // Create folder
  m = s.match(/^(?:create|make|add|new)\s+(?:a\s+|an\s+)?(?:new\s+)?(?:folder|directory)\s+(.+)$/i);
  if (m) {
    const path = parseTargetPhrase(m[1], { defaultFolder: 'Desktop', addExt: null });
    const res = await call('create_folder', { path });
    if (!res.ok) return res.error;
    CTX.lastFolder = res.path;
    return res.existed ? `That folder already exists: ${res.path}.` : `Created folder ${res.path}.`;
  }
  // Create file (with optional content)
  m = s.match(/^(?:create|make|add|new|write)\s+(?:a\s+|an\s+)?(?:new\s+)?(?:text\s+)?(?:file|document)\s+(.+)$/i);
  if (m) {
    const parsed = parseFileCreation(m[1]);
    const path = parseTargetPhrase(parsed.namePart, { defaultFolder: 'Desktop', addExt: '.txt' });
    const res = await call('write_file', { path, content: parsed.content ?? '' });
    if (!res.ok) return res.error;
    CTX.lastFile = res.path;
    return `Created ${res.path}${parsed.content ? ` with ${parsed.content.length} character${parsed.content.length === 1 ? '' : 's'}` : ''}.`;
  }
  // "create notes.txt on desktop with ..." without the word "file"
  m = s.match(/^(?:create|make|write)\s+(.+\.(?:txt|md|log|csv|json|html|js|css|xml|ini))\s+(.+)$/i)
    || s.match(/^(?:create|make)\s+(.+\.(?:txt|md|log|csv|json|html|js|css|xml|ini))\s*$/i);
  if (m) {
    const parsed = parseFileCreation(m[1] + (m[2] ? ' ' + m[2] : ''));
    const path = parseTargetPhrase(parsed.namePart, { defaultFolder: 'Desktop', addExt: '.txt' });
    const res = await call('write_file', { path, content: parsed.content ?? '' });
    if (!res.ok) return res.error;
    CTX.lastFile = res.path;
    return `Saved ${res.path}.`;
  }
  // Append content to file: "append X to Y" / "add X to Y"
  m = s.match(/^(append|add)\s+(.+?)\s+to\s+(.+)$/i);
  if (m) {
    const existing = resolveNodePath(clean(m[3]));
    if (existing) {
      const content = (existing.content || '').replace(/\s+$/, '') + '\n' + clean(m[2]) + '\n';
      const res = await call('write_file', { path: VFS.pathOf(existing), content });
      if (!res.ok) return res.error;
      CTX.lastFile = res.path;
      return `Appended to ${res.path}.`;
    }
  }
  // Write content to file: "write <content> to <target>"
  m = s.match(/^(write|save)\s+(.+?)\s+(?:to|into|in)\s+(.+)$/i);
  if (m) {
    const content = unquoteIfWrapped(m[2]);
    const target = parseTargetPhrase(m[3], { defaultFolder: 'Desktop', addExt: '.txt' });
    const res = await call('write_file', { path: target, content });
    if (!res.ok) return res.error;
    CTX.lastFile = res.path;
    return `Saved text to ${res.path}.`;
  }
  // Read file
  m = s.match(/^(?:read|cat|show(?: me)?(?: the)?(?: contents of)?)\s+(.+?)(?:\s+file)?$/i) || s.match(/^what does\s+(.+?)\s+say\??$/i);
  if (m) {
    const candidate = clean(m[1]);
    if (!/^[a-z]+\s+[a-z]+$/i.test(candidate) || resolveNodePath(candidate)) {
      const node = resolveNodePath(candidate);
      if (node) {
        if (node.type === 'folder') {
          const res = await call('list_files', { path: VFS.pathOf(node) });
          return listReply(res);
        }
        const res = await call('read_file', { path: VFS.pathOf(node) });
        if (!res.ok) return res.error;
        CTX.lastFile = res.path;
        if (res.binary) return `${res.name} is not a text file${res.kind ? ` (${res.kind})` : ''}.`;
        const body = res.content ? res.content.slice(0, 3000) + (res.content.length > 3000 ? '\n…[cut]' : '') : '(the file is empty)';
        return `${res.name} (${res.path}):\n${body}`;
      }
    }
  }
  // Delete
  m = s.match(/^(?:delete|remove|trash)\s+(.+?)(\s+permanently)?$/i);
  if (m) {
    let targetPhrase = clean(m[1]).replace(/^the\s+/i, '');
    const permanent = !!m[2] || /\bpermanently\b/i.test(m[2] || '');
    targetPhrase = targetPhrase.replace(/\s+permanently$/i, '');
    const node = resolveNodePath(targetPhrase);
    if (!node) {
      const app = findApp(targetPhrase);
      if (app) return 'Copilot cannot uninstall apps. You can close its window: say "close ' + appMeta(app).name + '".';
      return `I could not find "${targetPhrase}" in your files.`;
    }
    const res = await call('delete_file', { path: VFS.pathOf(node), permanent });
    if (!res.ok) return res.error;
    return res.summary + '.';
  }
  // Rename
  m = s.match(/^rename\s+(.+?)\s+to\s+(.+)$/i);
  if (m) {
    const node = resolveNodePath(clean(m[1]));
    if (!node) return `I could not find "${clean(m[1])}" in your files.`;
    const res = await call('rename_file', { path: VFS.pathOf(node), newName: clean(m[2]) });
    return res.ok ? `Renamed ${node.name} to ${res.path.split('\\').pop()}.` : res.error;
  }
  // Move
  m = s.match(/^move\s+(.+?)\s+to\s+(.+)$/i);
  if (m) {
    const node = resolveNodePath(clean(m[1]));
    if (!node) return `I could not find "${clean(m[1])}" in your files.`;
    const dest = resolveFolder(clean(m[2]));
    if (!dest) return `I could not find the folder "${clean(m[2])}".`;
    const res = await call('move_file', { path: VFS.pathOf(node), destination: VFS.pathOf(dest) });
    return res.ok ? `Moved ${node.name} to ${VFS.pathOf(dest)}.` : res.error;
  }
  return null;
}

async function handleNotepad(seg, { call }) {
  const s = stripPunct(seg);
  let m;
  // "write X in notepad" / "type X into notepad"
  m = s.match(/^(write|type|put|enter|append|add)\s+(.+?)\s+(?:in|into|to)\s+(?:the\s+)?notepad(?:\s+window|\s+app)?$/i)
    || s.match(/^notepad[:,]?\s+(write|type|put|enter|append)\s+(.+)$/i);
  let text = null, mode = 'write';
  if (m) {
    if (/^notepad/i.test(s)) { mode = m[1].toLowerCase(); text = unquoteIfWrapped(m[2]); }
    else { mode = m[1].toLowerCase(); text = unquoteIfWrapped(m[2]); }
  } else if (CTX.lastApp === 'notepad') {
    // Leave "write X to notes.txt" for the file handler.
    const toFile = s.match(/^(?:write|save|append|add)\s+.+?\s+(?:to|into)\s+(\S+)$/i);
    const isFileTarget = toFile && (/\.[a-z0-9]{1,8}$/i.test(toFile[1]) || resolveNodePath(clean(toFile[1])));
    m = s.match(/^(write|type|put|enter|append|add)\s+(.+)$/i);
    if (m && !isFileTarget && !/\b(to|into)\s+(?:desktop|documents|downloads|pictures)\b/i.test(s)) {
      mode = m[1].toLowerCase(); text = unquoteIfWrapped(m[2]);
    }
  }
  if (text !== null) {
    if (!WM.isAppRunning('notepad')) await call('open_app', { app: 'notepad' });
    const insp = await call('ui_inspect', { app: 'notepad' });
    let current = '';
    if (insp.ok && Array.isArray(insp.interactive)) {
      const ed = insp.interactive.find(e => e.selector === '#np-editor');
      if (ed) current = ed.value || '';
    }
    const appendMode = ['append', 'add', 'type'].includes(mode);
    const next = appendMode && current ? current + '\n' + text : text;
    const res = await call('ui_action', { action: 'fill', selector: '#np-editor', value: next, app: 'notepad' });
    CTX.lastApp = 'notepad';
    if (!res.ok) return res.error;
    return appendMode && current ? `Added text to Notepad.` : `Wrote text in Notepad.`;
  }
  // Save notepad text
  m = s.match(/^save\s+(?:the\s+)?notepad(?:\s+(?:text|content|document|file))?\s+(?:as|to)\s+(.+)$/i)
    || s.match(/^save\s+(?:it|this|that)(?:\s+(?:notepad|file|text|document))?\s+(?:as|to)\s+(.+)$/i);
  if (m && (CTX.lastApp === 'notepad' || /notepad/i.test(s))) {
    if (!WM.isAppRunning('notepad')) return 'Notepad is not open, so there is nothing to save.';
    const insp = await call('ui_inspect', { app: 'notepad' });
    let content = '';
    if (insp.ok && Array.isArray(insp.interactive)) {
      const ed = insp.interactive.find(e => e.selector === '#np-editor');
      if (ed) content = ed.value || '';
    }
    const path = parseTargetPhrase(m[1], { defaultFolder: 'Documents', addExt: '.txt' });
    const res = await call('write_file', { path, content });
    if (!res.ok) return res.error;
    CTX.lastFile = res.path;
    return `Saved the Notepad text to ${res.path}.`;
  }
  return null;
}

async function handleOffice(seg, { call }) {
  const s = stripPunct(seg);
  let m = s.match(/^(write|type|put|enter|append|add)\s+(.+?)\s+(?:in|into|to)\s+(?:the\s+)?(word|microsoft word|onenote|microsoft onenote)(?:\s+(?:document|page|notebook))?$/i);
  let appId = null, text = null, mode = 'write';
  if (m) {
    appId = /word/i.test(m[3]) ? 'word' : 'onenote';
    mode = m[1].toLowerCase();
    text = unquoteIfWrapped(m[2]);
  } else if (CTX.lastApp === 'word' || CTX.lastApp === 'onenote') {
    m = s.match(/^(write|type|put|enter|append|add)\s+(.+)$/i);
    if (m) { appId = CTX.lastApp; mode = m[1].toLowerCase(); text = unquoteIfWrapped(m[2]); }
  }
  if (!text) return null;
  if (!WM.isAppRunning(appId)) await call('open_app', { app: appId });
  const selector = appId === 'word' ? '#word-page' : '#on-page-body';
  const insp = await call('ui_inspect', { app: appId });
  let current = '';
  if (insp.ok && Array.isArray(insp.interactive)) {
    const ed = insp.interactive.find(e => e.selector === selector);
    if (ed) current = ed.value || '';
  }
  const appendMode = ['append', 'add', 'type'].includes(mode);
  const next = appendMode && current ? current + '\n' + text : text;
  const res = await call('ui_action', { action: 'fill', selector, value: next, app: appId });
  CTX.lastApp = appId;
  if (!res.ok) return res.error;
  return `Wrote text in ${appId === 'word' ? 'Word' : 'OneNote'}.`;
}

async function handleAppsAndWindows(seg, { call }) {
  const s = stripPunct(seg);
  let m;
  // List apps
  if (/^(?:list|show)\s+(?:all\s+)?(?:the\s+)?apps(?:\s+(?:installed|available|on (?:this|the) pc))?$/i.test(s)
    || /^what apps\s+(?:do i have|are installed|are there|can i open|are on this pc)\??$/i.test(s)
    || /^which apps\s+(?:do i have|are installed|are there)\??$/i.test(s)) {
    const res = await call('list_apps', {});
    return appsReply(res);
  }
  // List windows
  if (/^(?:list|show)\s+(?:all\s+)?(?:open\s+)?windows$/i.test(s) || /^what(?:'s| is| are)\s+(?:open|running)\??$/i.test(s) || /^what windows are open\??$/i.test(s)) {
    const res = await call('list_windows', {});
    return windowsReply(res);
  }
  // Inspect app screen
  m = s.match(/^(?:inspect|look at|describe)\s+(?:the\s+)?(.+?)(?:\s+window|\s+screen)?$/i);
  if (m && (findApp(m[1]) || /^(?:active|current|desktop|shell)$/i.test(m[1]))) {
    const arg = /^(?:active|current)$/i.test(m[1]) ? {} : /^(?:desktop|shell)$/i.test(m[1]) ? { scope: 'shell' } : { app: findApp(m[1]) };
    const res = await call('ui_inspect', arg);
    if (!res.ok) return res.error;
    const el = res.interactive.slice(0, 12).map(e => `• ${e.selector} — ${e.label || e.tag}${e.value ? ` = "${e.value.slice(0, 40)}"` : ''}`).join('\n');
    return `${res.label}:\n${res.text ? res.text.slice(0, 700) + '\n' : ''}${el ? `\nControls found:\n${el}` : ''}`;
  }
  // Edge URL directly
  m = s.match(/^open\s+(?:microsoft\s+)?edge\s+(?:and\s+)?(?:go to|navigate to|visit|to)\s+(.+)$/i);
  if (m) {
    const url = clean(m[1]);
    const res = await call('open_app', { app: 'edge', url });
    if (!res.ok) return res.error;
    CTX.lastApp = 'edge';
    return `Opened Microsoft Edge at ${url}.`;
  }
  if (/^(?:go to|navigate to|visit|browse to)\s+(.+)$/i.test(s)) {
    m = s.match(/^(?:go to|navigate to|visit|browse to)\s+(.+)$/i);
    const url = clean(m[1]);
    const res = await call('open_app', { app: 'edge', url });
    if (!res.ok) return res.error;
    CTX.lastApp = 'edge';
    return `Opened ${url} in Microsoft Edge.`;
  }
  // Open file in a specific app
  m = s.match(/^open\s+(.+?)\s+in\s+(notepad|word|excel|powerpoint|onenote|photos|paint|explorer)$/i);
  if (m) {
    const node = resolveNodePath(clean(m[1]));
    const appId = m[2].toLowerCase();
    if (!node) return `I could not find "${clean(m[1])}" in your files.`;
    const res = await call('open_app', { app: appId, ...(appId === 'explorer' ? { folderId: node.id } : { fileId: node.id }) });
    if (!res.ok) return res.error;
    CTX.lastApp = appId; CTX.lastFile = VFS.pathOf(node);
    return `Opened ${node.name} in ${appMeta(appId).name}.`;
  }
  // Close all windows
  if (/^close\s+all(?:\s+(?:windows|apps))?$/i.test(s)) {
    const wins = WM.getWindows();
    for (const w of wins) await call('control_window', { action: 'close', windowId: w.id });
    CTX.lastApp = null;
    return 'Closed all open windows.';
  }
  if (/^(?:minimize all(?: windows)?|show desktop)$/i.test(s)) {
    const res = await call('control_window', { action: 'minimize_all' });
    return res.ok ? 'Minimized all windows.' : res.error;
  }
  if (/^restore all(?: windows)?$/i.test(s)) {
    const res = await call('control_window', { action: 'restore_all' });
    return res.ok ? 'Restored minimized windows.' : res.error;
  }
  // Close app/window
  m = s.match(/^(?:close|exit|quit|shut down)\s+(.+)$/i);
  if (m) {
    let target = clean(m[1]).replace(/\s+(?:window|app)$/i, '').replace(/^(?:the|my)\s+/i, '');
    let appId = (target === 'it' || target === 'this' || target === 'that' || target === 'window') ? (CTX.lastApp || WM.activeAppId()) : findApp(target);
    if (!appId) {
      const node = resolveNodePath(target);
      if (node) return 'To remove a file, say "delete ' + node.name + '".';
      return `I could not find an open app called "${target}".`;
    }
    if (appId === 'copilot') return 'Copilot cannot close itself. Use the window close button, or say "turn off Copilot" to disable it.';
    const res = await call('control_window', { action: 'close', app: appId });
    if (res.ok && CTX.lastApp === appId) CTX.lastApp = null;
    return res.ok ? `Closed ${appMeta(appId).name}.` : res.error;
  }
  // Minimize / maximize / restore / focus
  m = s.match(/^(minimize|maximize|restore|focus on|focus|switch to|switch)\s+(.+)$/i);
  if (m) {
    const actRaw = norm(m[1]);
    let target = clean(m[2]).replace(/\s+(?:window|app)$/i, '').replace(/^(?:the|my)\s+/i, '');
    if (target === 'all windows' || target === 'all') {
      const action = actRaw.startsWith('min') ? 'minimize_all' : 'restore_all';
      const res = await call('control_window', { action });
      return res.ok ? res.summary + '.' : res.error;
    }
    let appId = /^(?:it|this|that|window)$/i.test(target) ? (CTX.lastApp || WM.activeAppId()) : findApp(target);
    if (!appId) return `I could not find an open app called "${target}".`;
    const action = actRaw.startsWith('min') ? 'minimize' : actRaw.startsWith('max') ? 'maximize' : actRaw.startsWith('rest') ? 'restore' : 'focus';
    const res = await call('control_window', { action, app: appId });
    return res.ok ? `${res.summary}.` : res.error;
  }
  // Snap
  m = s.match(/^snap\s+(.+?)\s+(?:to\s+)?(left half|right half|left two thirds|right two thirds|left third|right third|left top|right top|left bottom|right bottom|left|right)$/i);
  if (m) {
    const target = clean(m[1]).replace(/^(?:the|my)\s+/i, '');
    const appId = /^(?:it|this|that|window)$/i.test(target) ? (CTX.lastApp || WM.activeAppId()) : findApp(target);
    if (!appId) return `I could not find an open app called "${target}".`;
    const res = await call('control_window', { action: 'snap', app: appId, snap: m[2] });
    return res.ok ? res.summary + '.' : res.error;
  }
  // Open / launch / play app or file
  m = s.match(/^(?:please\s+)?(?:open|launch|start|run|show|bring up|play)\s+(.+?)(?:\s+please)?$/i);
  if (m) {
    const raw = clean(m[1]);
    const candidate = raw.replace(/^(?:the|my)\s+/i, '').replace(/\s+(?:app|application)$/i, '');
    const fileLike = /\.[a-z0-9]{1,8}$/i.test(candidate) || /[\\/]/.test(candidate);
    const openResolvedFile = async (node) => {
      const res = await call('open_file', { path: VFS.pathOf(node) });
      if (!res.ok) return res.error;
      CTX.lastFile = VFS.pathOf(node);
      if (node.type === 'file') {
        const ext = (node.ext || '').toLowerCase();
        if (['txt', 'md', 'log', 'ini', 'json', 'xml', 'js', 'css', 'html'].includes(ext)) CTX.lastApp = 'notepad';
        else if (['docx', 'doc'].includes(ext)) CTX.lastApp = 'word';
        else if (['xlsx', 'xls', 'csv'].includes(ext)) CTX.lastApp = 'excel';
        else if (['pptx', 'ppt'].includes(ext)) CTX.lastApp = 'powerpoint';
        else if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp'].includes(ext)) CTX.lastApp = 'photos';
        else CTX.lastApp = 'explorer';
      } else CTX.lastApp = 'explorer';
      return `Opened ${node.name}.`;
    };
    if (fileLike) {
      const node = resolveNodePath(candidate);
      if (node) return openResolvedFile(node);
    }
    const appId = findApp(candidate);
    if (appId && !fileLike) {
      if (appId === 'copilot') {
        const enabled = state.settings.copilotEnabled !== false;
        return enabled ? 'Copilot is already open here.' : 'Copilot is turned off. Open Copilot from the Start menu and turn it on.';
      }
      const res = await call('open_app', { app: appId });
      if (!res.ok) return res.error;
      CTX.lastApp = appId;
      const branch = getBranchApp(appId);
      if (branch) return `Opened ${appMeta(appId).name}. It is loaded from the ${branch.branch} GitHub branch${branch.source === 'live' ? ' live build' : ''}.`;
      return `Opened ${appMeta(appId).name}.`;
    }
    if (/^(?:https?:\/\/|www\.|[\w-]+\.[a-z]{2,})(?:\/\S*)?$/i.test(candidate)) {
      const res = await call('open_app', { app: 'edge', url: candidate });
      if (!res.ok) return res.error;
      CTX.lastApp = 'edge';
      return `Opened ${candidate} in Microsoft Edge.`;
    }
    const node = resolveNodePath(candidate);
    if (node) return openResolvedFile(node);
    // "run dir" etc. falls through to terminal below; other unknown names fail here.
    if (/^(?:run|execute)\b/i.test(seg)) return null;
    return `I could not find an app or file called "${raw}". Say "list apps" to see all apps.`;
  }
  return null;
}

async function handleTerminal(seg, { call }) {
  const s = stripPunct(seg);
  let m, command = null;
  if ((m = s.match(/^(?:run|execute|type)\s+(.+?)\s+(?:in|on)\s+(?:the\s+)?(?:terminal|powershell|cmd|command prompt)$/i))) command = clean(m[1]);
  else if ((m = s.match(/^(?:in\s+(?:the\s+)?(?:terminal|powershell|cmd)[:,]?\s*)(.+)$/i))) command = clean(m[1]);
  else if ((m = s.match(/^(?:terminal|powershell|cmd)[:,]?\s+(?:run\s+)?(.+)$/i))) command = clean(m[1]);
  else if (CTX.lastApp === 'terminal' && (m = s.match(/^(?:run|execute|type)\s+(.+)$/i))) command = clean(m[1]);
  else if ((m = s.match(/^(?:run|execute)\s+(.+)$/i))) {
    const cand = clean(m[1]);
    if (!findApp(cand) && !resolveNodePath(cand) && !/^open\b/i.test(cand)) {
      if (/^dir\b|^ls\b|^cd\b|^echo\b|^type\b|^cat\b|^mkdir\b|^md\b|^touch\b|^del\b|^rm\b|^copy\b|^move\b|^rename\b|^tree\b|^pwd\b|^whoami\b|^hostname\b|^ver\b|^date\b|^time\b|^ipconfig\b|^ping\b|^start\b|^cls\b|^clear\b|^help\b|^history\b/i.test(cand)) command = cand;
    }
  }
  if (!command) return null;
  const res = await call('run_terminal', { command });
  CTX.lastApp = 'terminal';
  if (!res.ok) return `Terminal: ${res.error}`;
  if (res.error) return `Terminal: ${res.error}`;
  const out = res.output || '';
  const clipped = out.length > 1800 ? out.slice(0, 1800) + '\n…[more output in Terminal]' : out;
  return `Ran in Terminal (${res.cwd || 'terminal'}):\n${clipped || '(no output)'}`;
}

async function handleMemory(seg, { call }) {
  const s = stripPunct(seg);
  let m;
  // Create agent.md
  if (/^(?:create|make|setup|set up|add)\s+(?:an?\s+|my\s+)?agent\.md(?:\s+file)?$/i.test(s)) {
    const mem = readAgentMd();
    if (mem.exists) return `agent.md already exists at ${mem.path}. Say "write X to agent.md" or edit it in the Memory tab.`;
    const res = await call('update_agent_md', { template: true });
    return res.ok ? `Created ${res.path} with a starter template. Open the Memory tab in Copilot to edit it.` : res.error;
  }
  // Show / read agent.md
  if (/^(?:show|read|display|open|view)\s+(?:me\s+)?(?:my\s+)?(?:agent\.md|memory)(?:\s+file)?$/i.test(s)
    || /^what (?:do you remember|is in agent\.md|is in my memory)\??$/i.test(s)
    || /^what(?:'s| is) in (?:agent\.md|my memory)\??$/i.test(s)) {
    const res = await call('read_agent_md', {});
    if (!res.exists) return 'There is no agent.md yet. Say "create agent.md" and I will make one in Documents.';
    if (/\bopen\b/i.test(s)) await call('open_file', { path: res.path });
    return `agent.md at ${res.path}:\n${res.content ? res.content.slice(0, 3000) + (res.content.length > 3000 ? '\n…[cut]' : '') : '(empty)'}`;
  }
  // Clear memory
  if (/^(?:forget everything|forget all|clear agent\.md|clear (?:your )?memory|reset agent\.md)$/i.test(s)) {
    const res = await call('update_agent_md', { content: '# agent.md — Copilot memory\n' });
    return res.ok ? 'Cleared agent.md. Copilot will start with a fresh memory.' : res.error;
  }
  // Forget one fact
  m = s.match(/^forget\s+(?:that\s+)?(.+)$/i);
  if (m) {
    const mem = readAgentMd();
    if (!mem.exists) return 'There is no agent.md memory to change yet.';
    const needle = clean(m[1]).toLowerCase();
    const lines = mem.content.split(/\r?\n/);
    const kept = lines.filter(l => !l.toLowerCase().includes(needle));
    const removed = lines.length - kept.length;
    if (!removed) return `I could not find "${clean(m[1])}" in agent.md.`;
    const res = await call('update_agent_md', { content: kept.join('\n') });
    return res.ok ? `Removed ${removed} line${removed === 1 ? '' : 's'} about "${clean(m[1])}" from agent.md.` : res.error;
  }
  // Remember a fact
  m = s.match(/^(?:please\s+)?remember(?:\s+that)?(?:\s*:\s*|\s+)(.+)$/i);
  if (m) {
    const fact = clean(m[1]);
    if (!fact) return 'What should I remember?';
    const mem = readAgentMd();
    if (!mem.exists) {
      const content = `# agent.md — Copilot memory\n\n## Remembered\n- ${fact}\n`;
      const res = await call('update_agent_md', { content });
      return res.ok ? `Saved to agent.md at ${res.path}: “${fact}”\nI will read agent.md again every few messages so I keep it in mind.` : res.error;
    }
    if (mem.content.toLowerCase().includes(fact.toLowerCase())) return `I already have that in agent.md: “${fact}”.`;
    const res = await call('update_agent_md', { content: `- ${fact}\n`, append: true });
    return res.ok ? `Saved to agent.md: “${fact}”\nI will keep it in mind and refresh my memory from agent.md every few messages.` : res.error;
  }
  return null;
}

async function handleBranchApps(seg, { call }) {
  const s = stripPunct(seg);
  if (/^(?:list|show)\s+(?:the\s+)?(?:github|branch|repo|repository)\s+apps?$/i.test(s)
    || /^what\s+(?:github|branch)\s+apps\s+(?:do i have|are there|are available)\??$/i.test(s)) {
    const res = await call('branch_apps', { action: 'list' });
    if (!res.ok) return res.error;
    const lines = res.apps.map(a => `• ${a.name} — ${a.sourceText}${a.sizeHint ? `, ${a.sizeHint}` : ''}${a.running ? ' (open)' : ''}\n  ${a.description}`);
    return `GitHub branch apps (${res.apps.length}):\n${lines.join('\n')}\nSay "open <name>" to start one.`;
  }
  if (/^(?:is|check)\s+(?:the\s+)?(?:branch|github|offline)\s*(?:app\s*)?cache\s+(?:on|enabled|status)?\??$/i.test(s) || /^(?:branch|github)\s+cache\s+status\??$/i.test(s)) {
    const res = await call('branch_apps', { action: 'status' });
    return res.ok ? `Branch app cache is ${res.enabled ? 'on' : 'off'}${res.entries ? ` with ${res.entries} saved file${res.entries === 1 ? '' : 's'} (${formatBytes(res.bytes || 0)})` : ''}. ${res.serviceWorker?.ready ? 'Service worker is ready.' : 'Service worker is not ready.'}` : res.error;
  }
  if (/^(?:cache|save)\s+(?:the\s+)?(?:branch|github)\s+apps?(?:\s+(?:to|in|into)\s+cache|\s+for offline(?: use)?)?$/i.test(s)
    || /^(?:turn on|enable|start)\s+(?:the\s+)?(?:branch|github|offline)\s*(?:app\s*)?cache$/i.test(s)) {
    const res = await call('branch_apps', { action: 'set_cache', enabled: true });
    if (!res.ok) return res.error;
    const st = await call('branch_apps', { action: 'status' });
    return `Branch app cache is on. Files loaded from GitHub are saved for offline use${st.entries ? ` (${st.entries} saved files, ${formatBytes(st.bytes || 0)})` : ''}.`;
  }
  if (/^(?:turn off|disable|stop)\s+(?:the\s+)?(?:branch|github|offline)\s*(?:app\s*)?cache$/i.test(s)) {
    const res = await call('branch_apps', { action: 'set_cache', enabled: false });
    return res.ok ? 'Branch app cache is off. GitHub apps load fresh each time.' : res.error;
  }
  if (/^(?:clear|empty|wipe|delete)\s+(?:the\s+)?(?:branch|github|offline)\s*(?:app\s*)?cache$/i.test(s)) {
    const res = await call('branch_apps', { action: 'clear_cache' });
    return res.ok ? 'Cleared the branch app cache.' : res.error;
  }
  return null;
}

function memoryName(memory) {
  if (memory && memory.promptContent) {
    const m = memory.promptContent.match(/(?:^|\n)\s*(?:[-*]\s*)?name\s*[:=-]\s*(.+)/i);
    if (m && m[1].trim()) return m[1].trim().replace(/[.。]+$/, '');
  }
  return state.user?.displayName || state.user?.username || 'there';
}

function safeMathExpr(src) {
  let s = String(src || '').trim().replace(/,/g, '').replace(/\^/g, '**').replace(/[×x]/gi, '*').replace(/÷/g, '/');
  if (!/^[0-9+\-*/().%\s**]+$/.test(s)) return null;
  if (!/[0-9]/.test(s) || !/[+\-*/%]/.test(s)) return null;
  try {
    // Only digits, operators, parentheses and whitespace reach this point.
    const val = Function('"use strict"; return (' + s + ');')();
    if (typeof val === 'number' && Number.isFinite(val)) return { expr: s, val };
  } catch (_) {}
  return null;
}

function defaultFallback(text, active) {
  return `I’m the built-in Copilot Agent Core (${active?.name || 'Agent Core'}). I can open apps, manage files, run Terminal commands, change settings, inspect app windows and remember things in agent.md.\n\nI did not match “${text.trim().slice(0, 120)}” to a desktop action. Try a command like:\n• Open Notepad and write Hello world\n• Create notes.txt on the desktop with milk and eggs\n• Run dir in the terminal\n• Inspect screen or click 7 in calculator\n• Remember that I prefer short answers\n• Switch to dark mode\n• Open Mindustry\n\nFor open-ended writing, coding or thinking help, open the Models tab and install a local neural model (for example Llama 3.2 1B for a 2 GB PC).`;
}

function formatInspectResult(res) {
  const lines = [`Inspected ${res.label || 'active window'}.`];
  if (res.text) lines.push(`Text: ${res.text.slice(0, 700)}${res.text.length >= 700 ? '…' : ''}`);
  const controls = (res.interactive || []).slice(0, 14);
  if (controls.length) lines.push('Controls:\n' + controls.map(c => `• ${c.label || c.tag} — ${c.selector}`).join('\n'));
  return lines.join('\n');
}

async function handleUi(seg, { call }) {
  const s = stripPunct(seg);
  let m;
  // Inspect the active window
  if (/^(?:what(?:'s| is)\s+(?:on\s+)?(?:the\s+)?(?:screen|active window|current window)|inspect\s+(?:the\s+)?(?:screen|active window|current window)|show\s+(?:me\s+)?(?:the\s+)?(?:screen|active window|current window))$/i.test(s)) {
    const res = await call('ui_inspect', { scope: 'app' });
    if (!res.ok) return res.error || 'No window to inspect. Open an app first.';
    return formatInspectResult(res);
  }
  // Inspect the desktop shell / taskbar
  if (/^(?:inspect|read|show)\s+(?:the\s+)?(?:desktop|shell|taskbar)(?:\s+(?:ui|controls|elements|content))?$/i.test(s)) {
    const res = await call('ui_inspect', { scope: 'shell' });
    if (!res.ok) return res.error;
    return formatInspectResult(res);
  }
  // Inspect a named app window
  m = s.match(/^(?:inspect|look at)\s+(?:the\s+)?(.+?)(?:\s+(?:window|app|ui|screen))?$/i);
  if (m) {
    const target = clean(m[1]);
    if (target) {
      const appId = findApp(target);
      if (appId) {
        const res = await call('ui_inspect', { app: appId });
        if (!res.ok) return res.error || `No open window for ${appMeta(appId).name}. Open it first.`;
        CTX.lastApp = appId;
        return formatInspectResult(res);
      }
    }
  }
  // Click a visible button/link/control by text (optionally inside a named app)
  m = s.match(/^(?:click|tap)\s+(?:the\s+)?(.+?)(?:\s+in\s+(?:the\s+)?(.+?)(?:\s+(?:window|app))?)?$/i);
  if (m) {
    let target = clean(m[1]);
    let appId = null;
    if (m[2]) {
      appId = findApp(clean(m[2]));
      if (!appId) return `I could not find an app called "${clean(m[2])}".`;
    }
    target = target.replace(/\s+(?:button|tab|link|option|checkbox|toggle)$/i, '').trim();
    if (target) {
      const res = await call('ui_action', { action: 'click', text: target, ...(appId ? { app: appId } : {}) });
      if (appId) CTX.lastApp = appId;
      return res.ok ? `${res.summary}.` : (res.error || res.summary);
    }
  }
  // Fill a visible field/box by label or placeholder
  m = s.match(/^(?:type|enter|fill)\s+(.+?)\s+(?:in|into|on)\s+(?:the\s+)?(.+?)(?:\s+(?:field|box|input|area))?$/i);
  if (m) {
    const valueText = clean(m[1]);
    const field = clean(m[2]).replace(/\s+(?:field|box|input|area)$/i, '');
    if (valueText && field) {
      const res = await call('ui_action', { action: 'fill', text: field, value: valueText });
      return res.ok ? `${res.summary}.` : (res.error || res.summary);
    }
  }
  return null;
}

async function handleSegment(segRaw, ctx) {
  const seg = stripPunct(segRaw);
  if (!seg) return null;
  const { call, memory, active } = ctx;
  let out;

  // 1. agent.md memory
  out = await handleMemory(seg, ctx);
  if (out !== null) return out;

  // 2. Settings toggles and appearance
  out = await handleSettings(seg, ctx);
  if (out !== null) return out;

  // 3. Notepad / Word / OneNote interactions
  out = await handleNotepad(seg, ctx);
  if (out !== null) return out;
  out = await handleOffice(seg, ctx);
  if (out !== null) return out;

  // 4. GitHub branch apps
  out = await handleBranchApps(seg, ctx);
  if (out !== null) return out;

  // 5. Terminal commands
  out = await handleTerminal(seg, ctx);
  if (out !== null) return out;

  // 6. Apps, windows and opening items
  out = await handleAppsAndWindows(seg, ctx);
  if (out !== null) return out;

  // 7. Generic UI control (inspect, click, type) for any app window
  out = await handleUi(seg, ctx);
  if (out !== null) return out;

  // 8. File operations
  out = await handleFiles(seg, ctx);
  if (out !== null) return out;

  // 8. Small talk, help, identity, math, system info
  const s = seg;
  let m;
  if (/^(?:hi|hello|hey|hiya|yo|good (?:morning|afternoon|evening))\b[.!]*$/i.test(s)) {
    return `Hello, ${memoryName(memory)}! I’m Copilot. I can control apps, files, Terminal, settings and read agent.md memory. What would you like to do?`;
  }
  if (/^how are you\??$/i.test(s)) return 'I am ready to help. What should we do on this PC?';
  if (/^(?:thanks|thank you|thx|cheers)\b/i.test(s)) return 'You’re welcome! Let me know if you need anything else.';
  if (/^(?:help|what can you do\??|commands|show (?:me )?commands|how do i use (?:you|copilot)\??|what are your (?:features|skills)\??)$/i.test(s)) {
    return `I’m Copilot. I work directly with this Windows 11 desktop:\n• Apps: “open notepad”, “open mindustry”, “list apps”, “close paint”, “snap edge left”\n• Files: “list files in documents”, “create notes.txt on the desktop with milk”, “read Welcome.txt”, “search files for meeting”\n• Apps: “open notepad and write Hello”, “save it as note.txt”, “write Hello in Word”\n• Terminal: “run ipconfig in the terminal”, “run dir”\n• Screen: “inspect screen”, “inspect notepad”, “click 7 in calculator”, “type hello into search”\n• Settings: “switch to dark mode”, “set wallpaper to Spotlight”, “mute”, “turn off wifi”, “set volume to 30”\n• GitHub apps: “list branch apps”, “cache branch apps”, “is branch cache on”\n• Memory: “create agent.md”, “remember that I like tea”, “what do you remember”\n\nAgent Core is built in. For open writing, coding and reasoning, install a local model in the Models tab.`;
  }
  if (/^(?:who are you|what are you|what model(?: are you using| is this)?|which model)\??$/i.test(s)) {
    const info = active && active.model ? active.model : getModel('agent-core');
    const ratings = active && active.variant ? ratingText(info.ratings) : ratingText(info.ratings);
    return `I’m ${active?.name || 'Copilot Agent Core'}. ${active?.variant ? `It is an installed local model running in your browser on WebGPU.` : 'I am the built-in tool agent. I run offline and need no download.'}\nRatings — ${ratings}\nOpen the Models tab to see RAM needs, quantizations and other models.`;
  }
  if (/^what (?:is|are) (?:my )?(?:username|account|user)\??$/i.test(s) || /^(?:system info|pc info|show system info)$/i.test(s)) {
    const res = await call('get_system_info', {});
    if (!res.ok) return res.error;
    return `User: ${res.user.displayName} (${res.user.username})\nTime: ${res.now}\nTheme: ${res.settings.theme} · Wallpaper: ${res.settings.wallpaper}\nFiles: ${res.fileCount} · Folders: ${res.folderCount} · Apps: ${res.appCount} · Windows open: ${res.openWindows.length}`;
  }
  if (/^(?:how many files|how many (?:files|folders|apps)(?: do i have)?|how many apps(?: are there)?)\??$/i.test(s)) {
    const res = await call('get_system_info', {});
    return res.ok ? `You have ${res.fileCount} files and ${res.folderCount} folders. There are ${res.appCount} apps available.` : res.error;
  }
  if (/^what time is it\??$/i.test(s) || /^what(?:'s| is) the time\??$/i.test(s) || /^time$/i.test(s)) {
    return `It is ${new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}.`;
  }
  if (/^what(?:'s| is) (?:the )?date(?: today)?\??$/i.test(s) || /^what day is it\??$/i.test(s) || /^today'?s date\??$/i.test(s)) {
    return `Today is ${new Date().toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}.`;
  }
  if (/^(?:tell me a joke|joke)$/i.test(s)) {
    const jokes = [
      'Why did the computer go to the doctor? It had a virus!',
      'Why do Windows users love the beach? Because they like to surf without pop-ups.',
      'What did the taskbar say to the window? “You’re really snapping into place today.”',
      'Why was the file so calm? It had everything under control… Z.',
    ];
    return jokes[Math.floor(Math.random() * jokes.length)];
  }
  if (/\b(?:windows 11 )?(?:tips?|shortcuts?)\b/i.test(s) && !/\b(agent\.md|memory)\b/i.test(s)) {
    return 'Windows 11 tips:\n• Win + E opens File Explorer.\n• Win + Tab opens Task View.\n• Drag a window to a screen edge to snap it.\n• Win + L locks the PC.\n• Right-click the desktop to change wallpaper or create a folder.\n• Use the Models tab in Copilot to install a local AI model.';
  }
  if (/^what(?:'s| is) the weather\??$/i.test(s)) {
    const unit = state.settings.weatherUnit === 'celsius';
    return `The desktop widget shows Sunny, ${unit ? '14°C' : '57°F'}.`;
  }
  if (/^what is agent\.md\??$/i.test(s) || /^what is copilot memory\??$/i.test(s)) {
    return 'agent.md is your memory file for Copilot. Write facts and preferences in it (for example your name, language and projects). Copilot reads it again every few messages and keeps it in mind for both Agent Core and installed neural models. Open the Memory tab to edit it, or say "remember that…".';
  }
  // "what is <app>" info
  m = s.match(/^(?:what is|tell me about|describe)\s+(.+?)\??$/i);
  if (m) {
    const appId = findApp(m[1]);
    if (appId) {
      const meta = appMeta(appId);
      const branch = getBranchApp(appId);
      return `${meta.name}: ${meta.desc || meta.category}.${branch ? ` Source: ${branch.source === 'github' ? `GitHub branch ${branch.branch}` : 'live build'}. ${branch.description}` : ''}${appId === 'copilot' ? ' Copilot is optional and can be turned off in its Options.' : ''}`;
    }
  }
  // Math
  m = s.match(/^(?:calculate|compute|what is|what's|how much is)?\s*([-+*/().,\d\s^×÷x%]+?)\s*(?:\?|=)?$/i);
  if (m) {
    const calc = safeMathExpr(m[1]);
    if (calc) return `${calc.expr} = ${calc.val}`;
  }
  // If a neural model is active, don't send open-ended questions to Agent Core fallback
  return null;
}

export async function runAgentCore({ text, history = [], memory, prefs, active, onTool, onEvent }) {
  const toolsLog = [];
  const call = async (name, args = {}) => {
    if (state.settings.copilotControl === false && name !== 'read_agent_md' && name !== 'get_system_info' && name !== 'branch_apps') {
      const denied = { ok: false, summary: 'App control is turned off', error: 'App control is turned off in Copilot Options. Turn it on to let Copilot act on apps and files.' };
      const entry = { name, ok: false, summary: denied.summary, error: denied.error };
      toolsLog.push(entry); onTool?.(entry); onEvent?.({ kind: 'tool', ...entry });
      return denied;
    }
    const res = await executeTool(name, args);
    const entry = { name, ok: !!res.ok, summary: res.summary || name, error: res.error || '' };
    toolsLog.push(entry);
    onTool?.(entry);
    onEvent?.({ kind: 'tool', ...entry });
    return res;
  };
  const segments = splitSegments(text);
  const answers = [];
  let unmatched = 0;
  for (const seg of segments) {
    const res = await handleSegment(seg, { call, memory, active, prefs });
    if (res === null) unmatched += 1;
    else if (res) answers.push(res);
  }
  let reply = answers.join('\n\n');
  if (!reply) reply = defaultFallback(text, active);
  else if (unmatched > 0) reply += `\n\n(I did not understand ${unmatched === 1 ? 'one part' : unmatched + ' parts'} of that request.)`;
  return { text: reply, tools: toolsLog, engine: 'agent-core' };
}
