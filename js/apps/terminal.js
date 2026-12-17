// Terminal — tabbed PowerShell / Command Prompt with a working VFS command set.
import { G, appMeta } from '../data.js';
import { state as appState } from '../state.js';
import * as VFS from '../vfs.js';
import { esc, uid, formatBytes, fmtDateTimeShort, fmtTime, fmtShortDate } from '../util.js';
import { openContextMenuAt, requestOpenNode } from '../ui.js';

const APP_COMMANDS = ['explorer', 'notepad', 'calculator', 'calc', 'settings', 'paint', 'photos', 'edge', 'store', 'clock', 'terminal', 'word', 'excel', 'powerpoint', 'outlook', 'onenote', 'xbox', 'solitaire', 'copilot', 'linkedin', 'wireshark', 'frida', 'retdec', 'rizin', 'angr', 'ghidra', 'mindustry', 'binwalk'];

// Live controllers for every open Terminal window, used by Copilot tools.
const liveControllers = new Map();

function pickLiveController() {
  for (const [winId, ctrl] of liveControllers) {
    const el = document.querySelector(`.window[data-win-id="${winId}"]`);
    if (el && el.classList.contains('active')) return ctrl;
  }
  const all = Array.from(liveControllers.values());
  return all[all.length - 1] || null;
}

export async function runTerminalCommand(raw, { cwdId = null } = {}) {
  const waitFor = async (ms) => {
    const start = Date.now();
    while (!pickLiveController() && Date.now() - start < ms) await new Promise(r => setTimeout(r, 40));
  };
  let ctrl = pickLiveController();
  if (!ctrl) {
    await waitFor(120);
    ctrl = pickLiveController();
    if (!ctrl && window.__win11 && typeof window.__win11.openApp === 'function') {
      let hasWindow = false;
      try { hasWindow = window.__win11.WM.getWindows().some(w => w.appId === 'terminal'); } catch (_) {}
      if (!hasWindow) {
        try { await window.__win11.openApp('terminal', cwdId ? { cwd: cwdId } : {}); } catch (_) {}
      }
      await waitFor(2000);
      ctrl = pickLiveController();
    }
  }
  if (!ctrl) return { output: '', lines: [], cwd: '', error: 'Terminal window is not available.' };
  return ctrl.exec(raw, { cwdId });
}

export async function mountTerminal(ctx) {
  const root = ctx.root;
  ctx.setChromeClass('terminal-window');
  const S = { tabs: [], activeId: null };

  root.innerHTML = `<div class="term-app">
    <div class="term-tabs" id="term-tabs"></div>
    <div class="term-body" id="term-body">
      <div class="term-output" id="term-output"></div>
      <div class="term-input-row"><span class="term-prompt" id="term-prompt"></span><input class="term-input" id="term-input" type="text" spellcheck="false" autocomplete="off" autocapitalize="off" aria-label="Terminal input"></div>
    </div>
  </div>`;

  const tabsEl = root.querySelector('#term-tabs');
  const bodyEl = root.querySelector('#term-body');
  const outputEl = root.querySelector('#term-output');
  const promptEl = root.querySelector('#term-prompt');
  const inputEl = root.querySelector('#term-input');

  const active = () => S.tabs.find(t => t.id === S.activeId) || null;
  const cwdPath = tab => { const n = VFS.getNode(tab.cwd); return n ? VFS.pathOf(n) : 'C:\\'; };
  const promptText = tab => tab.shell === 'cmd' ? `${cwdPath(tab)}>` : `PS ${cwdPath(tab)}>`;

  function makeTab(shell = 'powershell', cwd = null) {
    const startCwd = cwd && VFS.getNode(cwd)?.type === 'folder' ? cwd : (VFS.getSpecial('Desktop')?.id || VFS.homeId());
    const tab = { id: uid('term'), shell, cwd: startCwd, lines: [], history: [], histIdx: -1, draft: '' };
    if (shell === 'cmd') {
      tab.lines.push({ text: 'Microsoft Windows [Version 10.0.26100.2894]', cls: 'dim' });
      tab.lines.push({ text: '(c) Microsoft Corporation. All rights reserved.', cls: 'dim' });
      tab.lines.push({ text: '' });
    } else {
      tab.lines.push({ text: 'Windows PowerShell', cls: 'dim' });
      tab.lines.push({ text: 'Copyright (C) Microsoft Corporation. All rights reserved.', cls: 'dim' });
      tab.lines.push({ text: '' });
      tab.lines.push({ text: 'Install the latest PowerShell for new features and improvements! https://aka.ms/PSWindows', cls: 'dim' });
      tab.lines.push({ text: '' });
    }
    return tab;
  }
  function renderTabs() {
    tabsEl.innerHTML = S.tabs.map(t => `<div class="term-tab ${t.id === S.activeId ? 'active' : ''}" data-tab="${t.id}">
        <span class="term-tab-icon glyph">${t.shell === 'cmd' ? G.list : G.terminal || G.list}</span>
        <span class="term-tab-title">${t.shell === 'cmd' ? 'Command Prompt' : 'Windows PowerShell'}</span>
        <button type="button" class="term-tab-close" data-close-tab="${t.id}" title="Close tab" aria-label="Close tab"><span class="glyph">${G.closeSmall}</span></button>
      </div>`).join('') + `<button type="button" class="term-newtab" data-term="new-tab" title="Open a new tab" aria-label="New tab"><span class="glyph">${G.add}</span></button>`;
  }
  function renderOutput() {
    const tab = active();
    if (!tab) return;
    outputEl.innerHTML = tab.lines.map(l => `<div class="term-line ${l.cls || ''}">${esc(l.text) || '&nbsp;'}</div>`).join('');
    bodyEl.scrollTop = bodyEl.scrollHeight;
  }
  function renderPrompt() {
    const tab = active();
    if (!tab) return;
    promptEl.textContent = promptText(tab);
    inputEl.value = tab.draft || '';
  }
  function renderAll() {
    renderTabs(); renderOutput(); renderPrompt();
    const tab = active();
    ctx.setTitle(tab ? (tab.shell === 'cmd' ? 'Command Prompt' : 'Windows PowerShell') : 'Terminal');
  }
  function switchTab(id) {
    const cur = active();
    if (cur) cur.draft = inputEl.value;
    S.activeId = id;
    renderAll();
    inputEl.focus();
  }
  function newTab(shell = 'powershell', cwd = null) {
    const cur = active();
    if (cur) cur.draft = inputEl.value;
    const tab = makeTab(shell, cwd || (cur ? cur.cwd : null));
    S.tabs.push(tab);
    S.activeId = tab.id;
    renderAll();
    inputEl.focus();
  }
  function closeTab(id) {
    const idx = S.tabs.findIndex(t => t.id === id);
    if (idx < 0) return;
    S.tabs.splice(idx, 1);
    if (!S.tabs.length) { ctx.close(); return; }
    if (S.activeId === id) S.activeId = S.tabs[Math.min(idx, S.tabs.length - 1)].id;
    renderAll();
  }
  function print(tab, text, cls = '') {
    String(text).split('\n').forEach(line => tab.lines.push({ text: line, cls }));
  }
  function resolve(tab, p) {
    const node = VFS.resolvePath(p, tab.cwd);
    if (!node || VFS.isEffectivelyDeleted(node.id)) return null;
    return node;
  }
  function parseArgs(str) {
    const out = []; let cur = ''; let quote = null;
    for (const ch of str) {
      if (quote) { if (ch === quote) quote = null; else cur += ch; }
      else if (ch === '"' || ch === "'") quote = ch;
      else if (/\s/.test(ch)) { if (cur) { out.push(cur); cur = ''; } }
      else cur += ch;
    }
    if (cur) out.push(cur);
    return out;
  }

  async function runCommand(tab, raw) {
    const input = raw.trim();
    print(tab, `${promptText(tab)}${raw}`);
    if (!input) return;
    tab.history.unshift(raw); tab.histIdx = -1;
    const parts = parseArgs(input);
    const cmd = (parts[0] || '').toLowerCase();
    const args = parts.slice(1);
    const argStr = input.slice(parts[0].length).trim();

    // echo with redirection
    if (cmd === 'echo') {
      const m = argStr.match(/^(.*?)\s*(>>?)\s*("[^"]+"|'[^']+'|\S+)\s*$/);
      if (m) {
        const text = m[1].replace(/^["']|["']$/g, '');
        const target = resolve(tab, m[3].replace(/^["']|["']$/g, ''));
        if (m[2] === '>>') {
          if (!target) { print(tab, 'The system cannot find the file specified.', 'err'); return; }
          if (target.type !== 'file') { print(tab, 'Access is denied.', 'err'); return; }
          const res = await VFS.updateContent(target.id, (target.content || '') + text + '\r\n');
          if (!res.ok) print(tab, res.error, 'err');
        } else {
          if (target) {
            if (target.type !== 'file') { print(tab, 'Access is denied.', 'err'); return; }
            const res = await VFS.updateContent(target.id, text + '\r\n');
            if (!res.ok) print(tab, res.error, 'err');
          } else {
            const name = m[3].replace(/^["']|["']$/g, '');
            const err = VFS.nameError(name, tab.cwd, null, 'file');
            if (err) { print(tab, err, 'err'); return; }
            await VFS.createTextFile(tab.cwd, name, text + '\r\n');
          }
        }
        return;
      }
      print(tab, argStr.replace(/^["']|["']$/g, ''));
      return;
    }

    switch (cmd) {
      case 'help': {
        print(tab, 'Available commands:', 'accent');
        const rows = [
          ['dir, ls [path]', 'List files and folders'], ['cd [path]', 'Change the current folder'], ['pwd', 'Show the current folder'],
          ['type, cat <file>', 'Show the contents of a text file'], ['echo <text> [> file]', 'Print text or write it to a file'],
          ['mkdir, md <name>', 'Create a folder'], ['touch, ni <name>', 'Create an empty text file'], ['del, rm <name>', 'Move an item to the Recycle Bin'],
          ['copy, cp <src> <folder>', 'Copy an item to a folder'], ['move, mv <src> <folder>', 'Move an item to a folder'], ['rename, ren <old> <new>', 'Rename an item'],
          ['tree', 'Show the folder tree'], ['cls, clear', 'Clear the screen'], ['whoami, hostname, ver, date, time, ipconfig, ping', 'System information'],
          ['start <app|file|.>', 'Open an app, file or folder'], ['ai, ask <question>', 'Ask Copilot'], ['exit', 'Close the terminal'],
        ];
        rows.forEach(([c, d]) => print(tab, `  ${c.padEnd(30)} ${d}`));
        return;
      }
      case 'cls': case 'clear': tab.lines = []; return;
      case 'pwd': print(tab, cwdPath(tab)); return;
      case 'whoami': print(tab, `desktop-bloom11\\${appState.user?.username || 'user'}`); return;
      case 'hostname': print(tab, 'DESKTOP-BLOOM11'); return;
      case 'ver': print(tab, 'Microsoft Windows [Version 10.0.26100.2894]'); return;
      case 'date': print(tab, `Current date: ${fmtShortDate()}`); return;
      case 'time': print(tab, `Current time: ${fmtTime()}`); return;
      case 'ipconfig': {
        print(tab, 'Windows IP Configuration\n');
        print(tab, 'Ethernet adapter Ethernet:\n   Connection-specific DNS Suffix  . : localdomain\n   IPv4 Address. . . . . . . . . . . : 192.168.1.42\n   Subnet Mask . . . . . . . . . . . : 255.255.255.0\n   Default Gateway . . . . . . . . . : 192.168.1.1');
        return;
      }
      case 'ping': {
        const host = args[0] || 'localhost';
        print(tab, `\nPinging ${host} [142.250.72.14] with 32 bytes of data:`);
        for (let i = 0; i < 4; i++) print(tab, `Reply from 142.250.72.14: bytes=32 time=${10 + i * 2}ms TTL=117`);
        print(tab, `\nPing statistics for 142.250.72.14:\n    Packets: Sent = 4, Received = 4, Lost = 0 (0% loss),`);
        return;
      }
      case 'cd': case 'chdir': {
        if (!args.length) { print(tab, cwdPath(tab)); return; }
        const target = resolve(tab, args.join(' '));
        if (!target) { print(tab, 'The system cannot find the path specified.', 'err'); return; }
        if (target.type !== 'folder') { print(tab, 'The directory name is invalid.', 'err'); return; }
        tab.cwd = target.id;
        return;
      }
      case 'dir': case 'ls': {
        const target = args.length ? resolve(tab, args.join(' ')) : VFS.getNode(tab.cwd);
        if (!target) { print(tab, 'The system cannot find the path specified.', 'err'); return; }
        if (target.type === 'file') { print(tab, `${fmtDateTimeShort(target.modifiedAt)}  ${String(formatBytes(VFS.nodeSize(target))).padStart(10)}  ${target.name}`); return; }
        const items = VFS.sortNodes(VFS.children(target.id));
        print(tab, `\n    Directory: ${VFS.pathOf(target)}\n`);
        print(tab, 'Mode                 LastWriteTime         Length Name', 'dim');
        print(tab, '----                 -------------         ------ ----', 'dim');
        for (const n of items) {
          const mode = n.type === 'folder' ? 'd-----' : '-a----';
          const len = n.type === 'folder' ? '' : formatBytes(VFS.nodeSize(n));
          print(tab, `${mode}          ${fmtDateTimeShort(n.modifiedAt).padEnd(20)} ${String(len).padStart(9)} ${n.name}`, n.type === 'folder' ? 'dir' : '');
        }
        return;
      }
      case 'type': case 'cat': {
        if (!args.length) { print(tab, 'The syntax of the command is incorrect.', 'err'); return; }
        const target = resolve(tab, args.join(' '));
        if (!target) { print(tab, 'The system cannot find the file specified.', 'err'); return; }
        if (target.type === 'folder') { print(tab, 'Access is denied.', 'err'); return; }
        if (typeof target.content === 'string' && target.content.length) print(tab, target.content.replace(/\r\n/g, '\n').replace(/\n$/, ''));
        else print(tab, '(This file has no text content.)', 'dim');
        return;
      }
      case 'mkdir': case 'md': {
        if (!args.length) { print(tab, 'The syntax of the command is incorrect.', 'err'); return; }
        const name = args.join(' ');
        const err = VFS.nameError(name, tab.cwd, null, 'folder');
        if (err) { print(tab, err, 'err'); return; }
        await VFS.createFolder(tab.cwd, name);
        return;
      }
      case 'touch': case 'ni': case 'new-item': {
        if (!args.length) { print(tab, 'The syntax of the command is incorrect.', 'err'); return; }
        const name = args.join(' ');
        const err = VFS.nameError(name, tab.cwd, null, 'file');
        if (err) { print(tab, err, 'err'); return; }
        await VFS.createTextFile(tab.cwd, name, '');
        return;
      }
      case 'del': case 'rm': case 'erase': case 'rmdir': case 'rd': {
        if (!args.length) { print(tab, 'The syntax of the command is incorrect.', 'err'); return; }
        const target = resolve(tab, args.join(' '));
        if (!target) { print(tab, 'Could not find the item.', 'err'); return; }
        if (target.system) { print(tab, 'Access is denied.', 'err'); return; }
        await VFS.deleteNodes([target.id]);
        print(tab, `Moved “${target.name}” to the Recycle Bin.`, 'dim');
        return;
      }
      case 'copy': case 'cp': {
        if (args.length < 2) { print(tab, 'The syntax of the command is incorrect.', 'err'); return; }
        const src = resolve(tab, args[0]);
        const dest = resolve(tab, args[1]);
        if (!src) { print(tab, 'The system cannot find the file specified.', 'err'); return; }
        if (!dest || dest.type !== 'folder') { print(tab, 'The destination folder was not found.', 'err'); return; }
        if (src.system) { print(tab, 'Access is denied.', 'err'); return; }
        const created = await VFS.copyNodes([src.id], dest.id);
        print(tab, `Copied ${created.length} item${created.length === 1 ? '' : 's'}.`, 'dim');
        return;
      }
      case 'move': case 'mv': {
        if (args.length < 2) { print(tab, 'The syntax of the command is incorrect.', 'err'); return; }
        const src = resolve(tab, args[0]);
        const dest = resolve(tab, args[1]);
        if (!src) { print(tab, 'The system cannot find the file specified.', 'err'); return; }
        if (!dest || dest.type !== 'folder') { print(tab, 'The destination folder was not found.', 'err'); return; }
        const res = await VFS.moveNodes([src.id], dest.id);
        if (res.error) print(tab, res.error, 'err'); else print(tab, `Moved ${res.moved} item${res.moved === 1 ? '' : 's'}.`, 'dim');
        return;
      }
      case 'rename': case 'ren': {
        if (args.length < 2) { print(tab, 'The syntax of the command is incorrect.', 'err'); return; }
        const src = resolve(tab, args[0]);
        if (!src) { print(tab, 'The system cannot find the file specified.', 'err'); return; }
        const res = await VFS.renameNode(src.id, args.slice(1).join(' '));
        if (!res.ok) print(tab, res.error, 'err');
        return;
      }
      case 'tree': {
        const walk = (id, prefix) => {
          const kids = VFS.sortNodes(VFS.children(id).filter(n => n.type === 'folder'));
          kids.forEach((n, i) => {
            const last = i === kids.length - 1;
            print(tab, `${prefix}${last ? '└── ' : '├── '}${n.name}`, 'dir');
            walk(n.id, prefix + (last ? '    ' : '│   '));
          });
        };
        print(tab, VFS.pathOf(VFS.getNode(tab.cwd)));
        walk(tab.cwd, '');
        return;
      }
      case 'history': tab.history.slice().reverse().forEach((h, i) => print(tab, `${String(i + 1).padStart(4)}  ${h}`)); return;
      case 'start': case 'open': {
        const target = args[0];
        if (!target || target === '.') { ctx.openApp('explorer', { folderId: tab.cwd }); return; }
        const low = target.toLowerCase();
        if (APP_COMMANDS.includes(low)) { ctx.openApp(low === 'calc' ? 'calculator' : low); return; }
        const node = resolve(tab, args.join(' '));
        if (node) { if (node.type === 'folder') ctx.openApp('explorer', { folderId: node.id }); else requestOpenNode(node.id); return; }
        print(tab, `Windows cannot find '${target}'. Make sure you typed the name correctly, and then try again.`, 'err');
        return;
      }
      case 'ai': case 'ask': {
        if (!argStr) { print(tab, 'Usage: ai <question>', 'dim'); return; }
        if (window.__win11?.state?.settings?.copilotEnabled === false) {
          print(tab, 'Copilot is turned off. Turn it on from Start > Copilot or in Copilot Options.', 'err');
          return;
        }
        if ((!window.__win11Copilot || typeof window.__win11Copilot.ask !== 'function') && window.__win11?.state?.settings?.copilotEnabled !== false) {
          print(tab, 'Starting Copilot…', 'dim');
          renderOutput();
          try { ctx.openApp('copilot'); } catch (_) { try { window.__win11?.openApp?.('copilot'); } catch (_) {} }
          for (let i = 0; i < 40 && !(window.__win11Copilot && window.__win11Copilot.ask); i++) {
            await new Promise(r => setTimeout(r, 100));
          }
        }
        if (!window.__win11Copilot || typeof window.__win11Copilot.ask !== 'function') {
          print(tab, window.__win11?.state?.settings?.copilotEnabled === false ? 'Copilot is turned off. Turn it on from Start > Copilot or the taskbar settings.' : 'Copilot is not available right now.', 'err');
          return;
        }
        print(tab, 'Copilot is thinking…', 'dim');
        const thinkingLine = tab.lines[tab.lines.length - 1];
        renderOutput();
        try {
          const answer = await window.__win11Copilot.ask(argStr);
          const idx = tab.lines.indexOf(thinkingLine);
          if (idx >= 0) tab.lines.splice(idx, 1);
          print(tab, String(answer || '(no answer)'));
        } catch (err) {
          const idx = tab.lines.indexOf(thinkingLine);
          if (idx >= 0) tab.lines.splice(idx, 1);
          print(tab, 'Copilot error: ' + (err && err.message || err), 'err');
        }
        renderOutput();
        return;
      }
      case 'exit': ctx.close(); return;
      default:
        if (APP_COMMANDS.includes(cmd)) { ctx.openApp(cmd === 'calc' ? 'calculator' : cmd); return; }
        print(tab, `'${parts[0]}' is not recognized as an internal or external command, operable program or batch file.`, 'err');
    }
  }

  async function submit() {
    const tab = active();
    if (!tab) return;
    const raw = inputEl.value;
    tab.draft = '';
    inputEl.value = '';
    await runCommand(tab, raw);
    renderOutput();
    renderPrompt();
    inputEl.focus();
  }

  // Run a command for automation (Copilot tools) and return its output lines.
  async function exec(raw, { cwdId = null, silent = false } = {}) {
    const tab = active();
    if (!tab) return { output: '', lines: [], cwd: 'C:\\' };
    if (cwdId) {
      const n = VFS.getNode(cwdId);
      if (n && n.type === 'folder' && !VFS.isEffectivelyDeleted(n.id)) tab.cwd = n.id;
    }
    const startIdx = tab.lines.length;
    await runCommand(tab, raw);
    const added = tab.lines.slice(startIdx);
    if (silent) tab.lines.splice(startIdx);
    const outLines = added.slice(1).map(l => l.text);
    while (outLines.length && outLines[outLines.length - 1] === '') outLines.pop();
    renderOutput();
    renderPrompt();
    if (!silent) inputEl.focus();
    return { output: outLines.join('\n'), lines: outLines, cwd: cwdPath(tab) };
  }

  // Events
  tabsEl.addEventListener('click', e => {
    const close = e.target.closest('[data-close-tab]');
    if (close) { e.stopPropagation(); closeTab(close.dataset.closeTab); return; }
    const nt = e.target.closest('[data-term="new-tab"]');
    if (nt) {
      openContextMenuAt([
        { label: 'Windows PowerShell', icon: appMeta('terminal').icon, action: () => newTab('powershell') },
        { label: 'Command Prompt', glyph: G.list, action: () => newTab('cmd') },
      ], nt, { minWidth: 210 });
      return;
    }
    const tabEl = e.target.closest('[data-tab]');
    if (tabEl && tabEl.dataset.tab !== S.activeId) switchTab(tabEl.dataset.tab);
  });
  tabsEl.addEventListener('contextmenu', e => {
    const tabEl = e.target.closest('[data-tab]');
    if (!tabEl) return;
    e.preventDefault();
    openContextMenuAt([
      { label: 'Close tab', glyph: G.closeSmall, action: () => closeTab(tabEl.dataset.tab) },
      { label: 'Close other tabs', action: () => { S.tabs = S.tabs.filter(t => t.id === tabEl.dataset.tab); S.activeId = tabEl.dataset.tab; renderAll(); } },
      { sep: true },
      { label: 'New window', glyph: G.add, action: () => ctx.openApp('terminal', { cwd: active()?.cwd }, { forceNew: true }) },
    ], e.clientX, e.clientY, { minWidth: 200 });
  });
  bodyEl.addEventListener('click', e => {
    if (window.getSelection()?.toString()) return;
    if (e.target.closest('.term-tab')) return;
    inputEl.focus();
  });
  inputEl.addEventListener('keydown', e => {
    const tab = active();
    if (!tab) return;
    if (e.key === 'Enter') { e.preventDefault(); submit(); }
    else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (tab.history.length && tab.histIdx < tab.history.length - 1) { tab.histIdx++; inputEl.value = tab.history[tab.histIdx]; }
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (tab.histIdx > 0) { tab.histIdx--; inputEl.value = tab.history[tab.histIdx]; }
      else { tab.histIdx = -1; inputEl.value = ''; }
    } else if (e.key === 'l' && e.ctrlKey) {
      e.preventDefault(); tab.lines = []; renderOutput();
    } else if (e.key === 'c' && e.ctrlKey && !window.getSelection()?.toString()) {
      e.preventDefault(); print(tab, `${promptText(tab)}${inputEl.value}^C`); inputEl.value = ''; renderOutput();
    }
  });
  inputEl.addEventListener('input', () => { const tab = active(); if (tab) tab.draft = inputEl.value; });

  const offFs = VFS.onFsChange(() => {
    for (const tab of S.tabs) {
      const n = VFS.getNode(tab.cwd);
      if (!n || VFS.isEffectivelyDeleted(tab.cwd)) tab.cwd = VFS.getSpecial('Desktop')?.id || VFS.homeId();
    }
    renderPrompt();
  });

  newTab('powershell', ctx.args?.cwd || null);
  inputEl.focus();
  const controller = { winId: ctx.winId, exec };
  liveControllers.set(ctx.winId, controller);

  return {
    onArgs(args) {
      if (args?.cwd) {
        const tab = active();
        const n = VFS.getNode(args.cwd);
        if (tab && n && n.type === 'folder') { tab.cwd = n.id; renderPrompt(); }
      }
    },
    onClose() { offFs(); liveControllers.delete(ctx.winId); },
  };
}
