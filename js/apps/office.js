// Office apps: Word, Excel, PowerPoint, Outlook and OneNote.
import { G, appMeta } from '../data.js';
import { state as appState } from '../state.js';
import * as VFS from '../vfs.js';
import { esc, uid, extOf, fmtTime, fmtShortDate, formatBytes } from '../util.js';
import { openContextMenuAt, showDialog, showAlert, showToast, chooseSaveLocation, pickVfsFile } from '../ui.js';

async function confirmUnsaved(title, name) {
  const choice = await showDialog({
    title, width: 440,
    body: `<div class="alert-message">Do you want to save changes to ${esc(name)}?</div>`,
    buttons: [{ label: 'Cancel', value: 'cancel' }, { label: "Don't save", value: 'discard' }, { label: 'Save', value: 'save', primary: true }],
  });
  return choice;
}

// ============================================================================
// Word
// ============================================================================
export async function mountWord(ctx) {
  const root = ctx.root;
  ctx.setChromeClass('word-window');
  const S = { fileId: null, title: 'Document1', dirty: false, zoom: 100 };

  root.innerHTML = `<div class="word-app office-app">
    <div class="of-topbar">
      <button type="button" class="of-file-btn" data-word="file"><span class="glyph">${G.menu}</span>File</button>
      <div class="of-quick"><button type="button" class="of-qbtn" data-word="save" title="Save (Ctrl+S)"><span class="glyph">${G.save}</span></button><button type="button" class="of-qbtn" data-word="undo" title="Undo"><span class="glyph">${G.undo}</span></button><button type="button" class="of-qbtn" data-word="redo" title="Redo"><span class="glyph">${G.redo}</span></button></div>
      <div class="of-title" id="word-title">Document1 - Word</div>
      <div class="of-top-right"><span class="of-saved" id="word-saved">Saved</span></div>
    </div>
    <div class="of-ribbon word-ribbon">
      <div class="of-rgroup"><select class="of-select" id="word-block" title="Style"><option value="p">Normal</option><option value="h1">Heading 1</option><option value="h2">Heading 2</option><option value="h3">Heading 3</option></select></div>
      <div class="of-rgroup"><select class="of-select" id="word-size" title="Font size"><option>10</option><option>11</option><option selected>12</option><option>14</option><option>16</option><option>18</option><option>24</option><option>32</option></select></div>
      <div class="of-rgroup"><button type="button" class="of-rbtn bold" data-cmd="bold" title="Bold (Ctrl+B)">B</button><button type="button" class="of-rbtn italic" data-cmd="italic" title="Italic (Ctrl+I)">I</button><button type="button" class="of-rbtn underline" data-cmd="underline" title="Underline (Ctrl+U)">U</button></div>
      <div class="of-rgroup"><button type="button" class="of-rbtn" data-cmd="justifyLeft" title="Align left"><span class="glyph">${G.list}</span></button><button type="button" class="of-rbtn" data-cmd="justifyCenter" title="Center">≡</button><button type="button" class="of-rbtn" data-cmd="justifyRight" title="Align right">≡</button></div>
      <div class="of-rgroup"><button type="button" class="of-rbtn" data-cmd="insertUnorderedList" title="Bulleted list">• List</button><button type="button" class="of-rbtn" data-cmd="insertOrderedList" title="Numbered list">1. List</button></div>
      <div class="of-rgroup"><button type="button" class="of-rbtn" data-word="insert-table" title="Insert table">Table</button><button type="button" class="of-rbtn" data-word="insert-hr" title="Insert line">—</button></div>
    </div>
    <div class="word-stage" id="word-stage"><div class="word-page" id="word-page" contenteditable="true" spellcheck="false" style="zoom:${S.zoom}%"></div></div>
    <div class="of-status"><span id="word-count">0 words</span><span id="word-zoom">100%</span><span>English (United States)</span></div>
  </div>`;

  const page = root.querySelector('#word-page');
  const titleEl = root.querySelector('#word-title');
  const savedEl = root.querySelector('#word-saved');
  const countEl = root.querySelector('#word-count');

  function updateTitle() {
    titleEl.textContent = `${S.title}${S.dirty ? ' *' : ''} - Word`;
    savedEl.textContent = S.dirty ? 'Saving…' : 'Saved';
    ctx.setTitle(`${S.title}${S.dirty ? ' *' : ''} - Word`);
  }
  function updateCount() {
    const text = page.innerText.trim();
    const words = text ? text.split(/\s+/).length : 0;
    countEl.textContent = `${words} word${words === 1 ? '' : 's'}`;
  }
  function markDirty() { S.dirty = true; updateTitle(); updateCount(); }
  function loadContent(content) {
    if (!content) { page.innerHTML = '<h1>Untitled document</h1><p>Start typing here…</p>'; return; }
    if (/<[a-z][\s\S]*>/i.test(content)) page.innerHTML = content;
    else page.innerHTML = content.split(/\n{2,}/).map(p => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
  }
  async function save(forceDialog = false) {
    const html = page.innerHTML;
    if (S.fileId && !forceDialog) {
      const res = await VFS.updateContent(S.fileId, html);
      if (!res.ok) { await showAlert({ title: 'Word', message: 'The document could not be saved.', detail: res.error }); return false; }
      S.dirty = false; updateTitle(); return true;
    }
    const res = await chooseSaveLocation({ title: 'Save As', fileName: S.title === 'Document1' ? 'Document1.docx' : S.title, typeLabel: 'Word Document', ext: 'docx' });
    if (!res) return false;
    const node = await VFS.createNode(res.folderId, { name: res.name, type: 'file', kind: 'word', content: html, ext: extOf(res.name) || 'docx' });
    S.fileId = node.id; S.title = node.name; S.dirty = false; updateTitle(); return true;
  }
  async function newDoc() {
    if (S.dirty) { const c = await confirmUnsaved('Word', S.title); if (c === 'cancel' || c == null) return; if (c === 'save') { if (!await save(false)) return; } }
    S.fileId = null; S.title = 'Document1'; S.dirty = false; loadContent(''); updateTitle(); updateCount();
  }
  async function openDoc() {
    if (S.dirty) { const c = await confirmUnsaved('Word', S.title); if (c === 'cancel' || c == null) return; if (c === 'save') { if (!await save(false)) return; } }
    const node = await pickVfsFile({ title: 'Open', filter: n => n.kind === 'word' || ['docx', 'doc', 'rtf'].includes((n.ext || '').toLowerCase()) });
    if (!node) return;
    S.fileId = node.id; S.title = node.name; S.dirty = false; loadContent(node.content || ''); updateTitle(); updateCount();
  }
  function fileMenu(anchor) {
    openContextMenuAt([
      { label: 'New', glyph: G.add, action: newDoc },
      { label: 'Open…', glyph: G.folder, action: openDoc },
      { sep: true },
      { label: 'Save', glyph: G.save, shortcut: 'Ctrl+S', action: () => save(false) },
      { label: 'Save as…', glyph: G.save, action: () => save(true) },
      { sep: true },
      { label: 'Close', glyph: G.closeSmall, action: () => ctx.close() },
    ], anchor, { minWidth: 210 });
  }
  function exec(cmd, val = null) {
    page.focus();
    try { document.execCommand('styleWithCSS', false, true); document.execCommand(cmd, false, val); } catch (_) {}
    markDirty();
  }

  root.addEventListener('click', e => {
    const t = e.target;
    const cmd = t.closest('[data-cmd]');
    if (cmd) { exec(cmd.dataset.cmd); return; }
    const btn = t.closest('[data-word]');
    if (!btn) return;
    const a = btn.dataset.word;
    if (a === 'file') fileMenu(btn);
    else if (a === 'save') save(false);
    else if (a === 'undo') exec('undo');
    else if (a === 'redo') exec('redo');
    else if (a === 'insert-table') exec('insertHTML', '<table style="border-collapse:collapse;width:100%"><tr><td style="border:1px solid #bbb;padding:6px">&nbsp;</td><td style="border:1px solid #bbb;padding:6px">&nbsp;</td></tr><tr><td style="border:1px solid #bbb;padding:6px">&nbsp;</td><td style="border:1px solid #bbb;padding:6px">&nbsp;</td></tr></table><p><br></p>');
    else if (a === 'insert-hr') exec('insertHTML', '<hr><p><br></p>');
  });
  root.querySelector('#word-block').addEventListener('change', e => { exec('formatBlock', e.target.value); });
  root.querySelector('#word-size').addEventListener('change', e => {
    page.focus();
    try { document.execCommand('styleWithCSS', false, true); document.execCommand('fontSize', false, '7'); page.querySelectorAll('font[size="7"]').forEach(f => { f.removeAttribute('size'); f.style.fontSize = e.target.value + 'pt'; }); } catch (_) {}
    markDirty();
  });
  page.addEventListener('input', markDirty);
  page.addEventListener('keyup', updateCount);
  page.addEventListener('mouseup', updateCount);
  root.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(e.shiftKey); }
  });

  loadContent('');
  updateTitle(); updateCount();
  if (ctx.args?.fileId) {
    const node = VFS.getNode(ctx.args.fileId);
    if (node) { S.fileId = node.id; S.title = node.name; loadContent(node.content || ''); updateTitle(); updateCount(); }
  }

  return {
    async onArgs(args) {
      if (args?.fileId) {
        const node = VFS.getNode(args.fileId);
        if (!node || node.id === S.fileId) return;
        if (S.dirty) {
          const c = await confirmUnsaved('Word', S.title);
          if (c === 'cancel' || c == null) return;
          if (c === 'save') { if (!await save(false)) return; }
        }
        S.fileId = node.id; S.title = node.name; S.dirty = false; loadContent(node.content || ''); updateTitle(); updateCount();
      }
    },
    async onBeforeClose() {
      if (!S.dirty) return true;
      const c = await confirmUnsaved('Word', S.title);
      if (c === 'cancel' || c == null) return false;
      if (c === 'discard') return true;
      return await save(false);
    },
  };
}

// ============================================================================
// Excel
// ============================================================================
const XL_COLS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'];
const XL_ROWS = 24;

export async function mountExcel(ctx) {
  const root = ctx.root;
  ctx.setChromeClass('excel-window');
  const S = { fileId: null, title: 'Workbook1', dirty: false, cells: {}, sel: 'A1', editing: null };

  root.innerHTML = `<div class="excel-app office-app">
    <div class="of-topbar">
      <button type="button" class="of-file-btn" data-xl="file"><span class="glyph">${G.menu}</span>File</button>
      <div class="of-quick"><button type="button" class="of-qbtn" data-xl="save" title="Save (Ctrl+S)"><span class="glyph">${G.save}</span></button><button type="button" class="of-qbtn" data-xl="undo" title="Undo"><span class="glyph">${G.undo}</span></button></div>
      <div class="of-title" id="xl-title">Workbook1 - Excel</div>
      <div class="of-top-right"><span class="of-saved" id="xl-saved">Saved</span></div>
    </div>
    <div class="of-ribbon xl-ribbon">
      <button type="button" class="of-rbtn" data-xl="sum">AutoSum</button>
      <button type="button" class="of-rbtn" data-xl="clear">Clear</button>
      <button type="button" class="of-rbtn" data-xl="bold">Bold</button>
      <span class="xl-ribbon-hint">Try formulas like =SUM(A1:A5) or =B1*2</span>
    </div>
    <div class="xl-formula">
      <span class="xl-namebox" id="xl-name">A1</span>
      <span class="xl-fx">fx</span>
      <input class="xl-formulainput" id="xl-formula" type="text" spellcheck="false" autocomplete="off" aria-label="Formula bar">
    </div>
    <div class="xl-grid-wrap" id="xl-grid-wrap"><table class="xl-grid" id="xl-grid"></table></div>
    <div class="of-status"><span id="xl-status">Ready</span><span>Sheet1</span><span>100%</span></div>
  </div>`;

  const grid = root.querySelector('#xl-grid');
  const nameEl = root.querySelector('#xl-name');
  const formulaEl = root.querySelector('#xl-formula');
  const titleEl = root.querySelector('#xl-title');
  const savedEl = root.querySelector('#xl-saved');
  const statusEl = root.querySelector('#xl-status');

  function updateTitle() {
    titleEl.textContent = `${S.title}${S.dirty ? ' *' : ''} - Excel`;
    savedEl.textContent = S.dirty ? 'Saving…' : 'Saved';
    ctx.setTitle(`${S.title}${S.dirty ? ' *' : ''} - Excel`);
  }
  function raw(ref) { return S.cells[ref] !== undefined ? String(S.cells[ref]) : ''; }
  function num(ref, seen) {
    const v = evalCell(ref, seen);
    const n = parseFloat(String(v).replace(/,/g, ''));
    return isFinite(n) ? n : 0;
  }
  function expandRange(a, b) {
    const ma = /^([A-J])(\d+)$/.exec(a), mb = /^([A-J])(\d+)$/.exec(b);
    if (!ma || !mb) return [];
    const c1 = XL_COLS.indexOf(ma[1]), c2 = XL_COLS.indexOf(mb[1]);
    const r1 = parseInt(ma[2], 10), r2 = parseInt(mb[2], 10);
    const out = [];
    for (let r = Math.min(r1, r2); r <= Math.max(r1, r2); r++) for (let c = Math.min(c1, c2); c <= Math.max(c1, c2); c++) out.push(XL_COLS[c] + r);
    return out;
  }
  function evalCell(ref, seen = new Set()) {
    const v = raw(ref);
    if (!v.startsWith('=')) return v;
    if (seen.has(ref)) return '#REF!';
    seen.add(ref);
    try {
      let expr = v.slice(1).trim();
      const fnRe = /(SUM|AVERAGE|AVG|MIN|MAX|COUNT)\(([^()]+)\)/gi;
      expr = expr.replace(fnRe, (_, fn, args) => {
        const refs = [];
        args.split(',').forEach(part => {
          const p = part.trim();
          if (p.includes(':')) { const [a, b] = p.split(':'); refs.push(...expandRange(a.trim(), b.trim())); }
          else if (/^[A-J]\d+$/i.test(p)) refs.push(p.toUpperCase());
        });
        const vals = refs.map(r => num(r, new Set(seen)));
        const nums = vals.filter((_, i) => raw(refs[i]).trim() !== '');
        switch (fn.toUpperCase()) {
          case 'SUM': return String(vals.reduce((a, b) => a + b, 0));
          case 'AVERAGE': case 'AVG': return String(nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : 0);
          case 'MIN': return String(nums.length ? Math.min(...nums) : 0);
          case 'MAX': return String(nums.length ? Math.max(...nums) : 0);
          case 'COUNT': return String(nums.length);
          default: return '0';
        }
      });
      expr = expr.replace(/\b([A-J])(\d+)\b/g, (_, c, r) => String(num(c + r, new Set(seen))));
      if (!/^[0-9+\-*/().\s]+$/.test(expr)) return '#ERROR!';
      const val = Function('"use strict"; return (' + expr + ')')();
      if (typeof val !== 'number' || !isFinite(val)) return '#DIV/0!';
      return String(Math.round(val * 1e10) / 1e10);
    } catch (_) { return '#ERROR!'; }
  }
  function display(ref) {
    const v = evalCell(ref);
    if (v === '') return '';
    const n = Number(v);
    if (v !== '' && isFinite(n) && /^-?\d+(\.\d+)?$/.test(v)) return n.toLocaleString('en-US', { maximumFractionDigits: 6 });
    return v;
  }
  function renderGrid() {
    let html = '<thead><tr><th class="xl-corner"></th>' + XL_COLS.map(c => `<th class="xl-colhead">${c}</th>`).join('') + '</tr></thead><tbody>';
    for (let r = 1; r <= XL_ROWS; r++) {
      html += `<tr><th class="xl-rowhead">${r}</th>`;
      for (const c of XL_COLS) {
        const ref = c + r;
        const sel = S.sel === ref;
        const editing = S.editing === ref;
        const val = display(ref);
        const isErr = val.startsWith('#');
        html += `<td class="xl-cell ${sel ? 'selected' : ''} ${isErr ? 'err' : ''}" data-ref="${ref}" tabindex="${sel ? '0' : '-1'}">${editing ? `<input class="xl-edit" type="text" value="${esc(raw(ref))}" spellcheck="false">` : esc(val)}</td>`;
      }
      html += '</tr>';
    }
    html += '</tbody>';
    grid.innerHTML = html;
    nameEl.textContent = S.sel;
    if (document.activeElement !== formulaEl) formulaEl.value = raw(S.sel);
    if (S.editing) {
      const focusEdit = () => {
        const inp = grid.querySelector('.xl-edit');
        if (inp) { inp.focus(); inp.select(); }
      };
      focusEdit();
      setTimeout(() => {
        if (!S.editing) return;
        const inp = grid.querySelector('.xl-edit');
        if (inp && document.activeElement !== inp) focusEdit();
      }, 0);
    }
  }
  function selectCell(ref, focus = true) {
    if (!/^[A-J]([1-9]|1\d|2[0-4])$/.test(ref)) return;
    S.sel = ref; S.editing = null;
    renderGrid();
    if (focus) {
      const focusCell = () => { const td = grid.querySelector(`[data-ref="${ref}"]`); if (td) td.focus({ preventScroll: false }); };
      focusCell();
      setTimeout(() => { if (S.sel === ref && !S.editing && document.activeElement !== formulaEl) focusCell(); }, 0);
    }
  }
  function setCell(ref, value) {
    const v = String(value);
    if (v === '') delete S.cells[ref]; else S.cells[ref] = v;
    S.dirty = true; updateTitle();
  }
  function commitEdit(value, move = 'down') {
    const ref = S.editing || S.sel;
    setCell(ref, value);
    S.editing = null;
    const col = ref[0], row = parseInt(ref.slice(1), 10);
    let next = ref;
    if (move === 'down' && row < XL_ROWS) next = col + (row + 1);
    else if (move === 'right' && XL_COLS.indexOf(col) < XL_COLS.length - 1) next = XL_COLS[XL_COLS.indexOf(col) + 1] + row;
    S.sel = next;
    renderGrid();
    const td = grid.querySelector(`[data-ref="${next}"]`); if (td) td.focus();
  }
  function serialize() { return JSON.stringify({ cells: S.cells }); }
  function deserialize(content) {
    S.cells = {};
    if (!content) return;
    try {
      const data = JSON.parse(content);
      if (data && data.cells) { S.cells = { ...data.cells }; return; }
    } catch (_) {}
    // CSV fallback
    content.split(/\r?\n/).forEach((line, r) => {
      if (r >= XL_ROWS) return;
      line.split(',').forEach((val, c) => { if (c < XL_COLS.length && val !== '') S.cells[XL_COLS[c] + (r + 1)] = val; });
    });
  }
  async function save(forceDialog = false) {
    const content = serialize();
    if (S.fileId && !forceDialog) {
      const res = await VFS.updateContent(S.fileId, content);
      if (!res.ok) { await showAlert({ title: 'Excel', message: 'The workbook could not be saved.', detail: res.error }); return false; }
      S.dirty = false; updateTitle(); return true;
    }
    const res = await chooseSaveLocation({ title: 'Save As', fileName: S.title === 'Workbook1' ? 'Workbook1.xlsx' : S.title, typeLabel: 'Excel Workbook', ext: 'xlsx' });
    if (!res) return false;
    const node = await VFS.createNode(res.folderId, { name: res.name, type: 'file', kind: 'excel', content, ext: extOf(res.name) || 'xlsx' });
    S.fileId = node.id; S.title = node.name; S.dirty = false; updateTitle(); return true;
  }
  async function newBook() {
    if (S.dirty) { const c = await confirmUnsaved('Excel', S.title); if (c === 'cancel' || c == null) return; if (c === 'save') { if (!await save(false)) return; } }
    S.fileId = null; S.title = 'Workbook1'; S.dirty = false; S.cells = {}; S.sel = 'A1'; S.editing = null; renderGrid(); updateTitle();
  }
  async function openBook() {
    if (S.dirty) { const c = await confirmUnsaved('Excel', S.title); if (c === 'cancel' || c == null) return; if (c === 'save') { if (!await save(false)) return; } }
    const node = await pickVfsFile({ title: 'Open', filter: n => n.kind === 'excel' || ['xlsx', 'xls', 'csv'].includes((n.ext || '').toLowerCase()) });
    if (!node) return;
    S.fileId = node.id; S.title = node.name; S.dirty = false; deserialize(node.content || ''); S.sel = 'A1'; S.editing = null; renderGrid(); updateTitle();
  }
  function fileMenu(anchor) {
    openContextMenuAt([
      { label: 'New', glyph: G.add, action: newBook },
      { label: 'Open…', glyph: G.folder, action: openBook },
      { sep: true },
      { label: 'Save', glyph: G.save, shortcut: 'Ctrl+S', action: () => save(false) },
      { label: 'Save as…', glyph: G.save, action: () => save(true) },
      { sep: true },
      { label: 'Close', glyph: G.closeSmall, action: () => ctx.close() },
    ], anchor, { minWidth: 210 });
  }

  grid.addEventListener('mousedown', e => {
    const td = e.target.closest('.xl-cell');
    if (!td) return;
    if (e.target.closest('.xl-edit')) return;
    e.preventDefault();
    if (S.editing && S.editing !== td.dataset.ref) { commitEdit(grid.querySelector('.xl-edit')?.value ?? raw(S.editing)); return; }
    if (S.sel === td.dataset.ref && !S.editing) { S.editing = td.dataset.ref; renderGrid(); return; }
    selectCell(td.dataset.ref, true);
  });
  grid.addEventListener('dblclick', e => {
    const td = e.target.closest('.xl-cell');
    if (td) { S.sel = td.dataset.ref; S.editing = td.dataset.ref; renderGrid(); }
  });
  grid.addEventListener('input', e => {
    if (e.target.classList.contains('xl-edit')) { formulaEl.value = e.target.value; }
  });
  grid.addEventListener('keydown', e => {
    const inp = e.target.closest('.xl-edit');
    if (inp) {
      if (e.key === 'Enter') { e.preventDefault(); commitEdit(inp.value, 'down'); }
      else if (e.key === 'Tab') { e.preventDefault(); commitEdit(inp.value, 'right'); }
      else if (e.key === 'Escape') { e.preventDefault(); S.editing = null; renderGrid(); }
      return;
    }
    const td = e.target.closest('.xl-cell');
    if (!td) return;
    const ref = td.dataset.ref, col = ref[0], row = parseInt(ref.slice(1), 10);
    const ci = XL_COLS.indexOf(col);
    if (e.key === 'ArrowDown') { e.preventDefault(); if (row < XL_ROWS) selectCell(col + (row + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); if (row > 1) selectCell(col + (row - 1)); }
    else if (e.key === 'ArrowRight' || e.key === 'Tab') { e.preventDefault(); if (ci < XL_COLS.length - 1) selectCell(XL_COLS[ci + 1] + row); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); if (ci > 0) selectCell(XL_COLS[ci - 1] + row); }
    else if (e.key === 'Enter' || e.key === 'F2') { e.preventDefault(); S.editing = ref; renderGrid(); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); setCell(ref, ''); renderGrid(); }
    else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); S.editing = ref; setCell(ref, e.key); renderGrid(); const inp2 = grid.querySelector('.xl-edit'); if (inp2) { inp2.value = e.key; inp2.setSelectionRange(1, 1); } }
  });
  formulaEl.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); setCell(S.sel, formulaEl.value); renderGrid(); grid.querySelector(`[data-ref="${S.sel}"]`)?.focus(); }
    else if (e.key === 'Escape') { formulaEl.value = raw(S.sel); formulaEl.blur(); }
  });
  formulaEl.addEventListener('blur', () => { if (formulaEl.value !== raw(S.sel)) { setCell(S.sel, formulaEl.value); renderGrid(); } });

  root.addEventListener('click', e => {
    const btn = e.target.closest('[data-xl]');
    if (!btn) return;
    const a = btn.dataset.xl;
    if (a === 'file') fileMenu(btn);
    else if (a === 'save') save(false);
    else if (a === 'undo') { S.dirty = true; updateTitle(); showToast({ title: 'Excel', body: 'Undo history is limited in this demo.' }); }
    else if (a === 'clear') { setCell(S.sel, ''); renderGrid(); }
    else if (a === 'sum') {
      const col = S.sel[0], row = parseInt(S.sel.slice(1), 10);
      if (row > 1) { setCell(S.sel, `=SUM(${col}1:${col}${row - 1})`); renderGrid(); }
    } else if (a === 'bold') showToast({ title: 'Excel', body: 'Cell formatting is not available in this demo.' });
  });
  root.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(e.shiftKey); }
  });

  renderGrid(); updateTitle();
  if (ctx.args?.fileId) {
    const node = VFS.getNode(ctx.args.fileId);
    if (node) { S.fileId = node.id; S.title = node.name; deserialize(node.content || ''); renderGrid(); updateTitle(); }
  }

  return {
    async onArgs(args) {
      if (args?.fileId) {
        const node = VFS.getNode(args.fileId);
        if (!node || node.id === S.fileId) return;
        if (S.dirty) {
          const c = await confirmUnsaved('Excel', S.title);
          if (c === 'cancel' || c == null) return;
          if (c === 'save') { if (!await save(false)) return; }
        }
        S.fileId = node.id; S.title = node.name; S.dirty = false; deserialize(node.content || ''); S.sel = 'A1'; renderGrid(); updateTitle();
      }
    },
    async onBeforeClose() {
      if (!S.dirty) return true;
      const c = await confirmUnsaved('Excel', S.title);
      if (c === 'cancel' || c == null) return false;
      if (c === 'discard') return true;
      return await save(false);
    },
  };
}

// ============================================================================
// PowerPoint
// ============================================================================
export async function mountPowerPoint(ctx) {
  const root = ctx.root;
  ctx.setChromeClass('ppt-window');
  const S = { fileId: null, title: 'Presentation1', dirty: false, slides: [], sel: 0, show: false, showIdx: 0 };

  root.innerHTML = `<div class="ppt-app office-app">
    <div class="of-topbar">
      <button type="button" class="of-file-btn" data-ppt="file"><span class="glyph">${G.menu}</span>File</button>
      <div class="of-quick"><button type="button" class="of-qbtn" data-ppt="save" title="Save (Ctrl+S)"><span class="glyph">${G.save}</span></button><button type="button" class="of-qbtn" data-ppt="add-slide" title="New slide"><span class="glyph">${G.add}</span></button></div>
      <div class="of-title" id="ppt-title">Presentation1 - PowerPoint</div>
      <div class="of-top-right"><button type="button" class="of-play-btn" data-ppt="play"><span class="glyph">${G.play}</span>Slideshow</button></div>
    </div>
    <div class="of-ribbon ppt-ribbon">
      <button type="button" class="of-rbtn" data-ppt="add-slide">+ New slide</button>
      <button type="button" class="of-rbtn" data-ppt="delete-slide">Delete slide</button>
      <button type="button" class="of-rbtn" data-ppt="layout-title">Title slide</button>
      <button type="button" class="of-rbtn" data-ppt="layout-content">Title and content</button>
      <span class="xl-ribbon-hint">Click the title or body text to edit the slide.</span>
    </div>
    <div class="ppt-main">
      <aside class="ppt-thumbs" id="ppt-thumbs"></aside>
      <div class="ppt-stage-wrap"><div class="ppt-stage" id="ppt-stage"><div class="ppt-slide" id="ppt-slide"><div class="ppt-slide-title" contenteditable="true" spellcheck="false" data-field="title"></div><div class="ppt-slide-body" contenteditable="true" spellcheck="false" data-field="body"></div></div></div></div>
    </div>
    <div class="of-status"><span id="ppt-status">Slide 1 of 1</span><span>English (United States)</span></div>
    <div class="ppt-show" id="ppt-show"><div class="ppt-show-slide" id="ppt-show-slide"></div><div class="ppt-show-hint">Click or press → for next slide · Esc to exit</div></div>
  </div>`;

  const thumbsEl = root.querySelector('#ppt-thumbs');
  const slideEl = root.querySelector('#ppt-slide');
  const titleEl = root.querySelector('#ppt-title');
  const statusEl = root.querySelector('#ppt-status');
  const showEl = root.querySelector('#ppt-show');
  const showSlideEl = root.querySelector('#ppt-show-slide');

  function updateTitle() {
    titleEl.textContent = `${S.title}${S.dirty ? ' *' : ''} - PowerPoint`;
    ctx.setTitle(`${S.title}${S.dirty ? ' *' : ''} - PowerPoint`);
  }
  function markDirty() { S.dirty = true; updateTitle(); }
  function renderThumbs() {
    thumbsEl.innerHTML = S.slides.map((s, i) => `<button type="button" class="ppt-thumb ${i === S.sel ? 'active' : ''}" data-slide="${i}"><span class="ppt-thumb-num">${i + 1}</span><span class="ppt-thumb-prev"><b>${esc(s.title || 'Untitled')}</b><i>${esc((s.body || '').slice(0, 60))}</i></span></button>`).join('') + `<button type="button" class="ppt-add-thumb" data-ppt="add-slide"><span class="glyph">${G.add}</span>New slide</button>`;
  }
  function renderSlide() {
    const s = S.slides[S.sel];
    if (!s) return;
    const t = slideEl.querySelector('[data-field="title"]');
    const b = slideEl.querySelector('[data-field="body"]');
    if (t.textContent !== (s.title || '')) t.textContent = s.title || '';
    if (b.innerText !== (s.body || '')) b.innerText = s.body || '';
    slideEl.classList.toggle('layout-title', s.layout === 'title');
    statusEl.textContent = `Slide ${S.sel + 1} of ${S.slides.length}`;
    renderThumbs();
  }
  function renderAll() { renderSlide(); updateTitle(); }
  function addSlide(layout = 'content') {
    S.slides.push({ id: uid('sl'), title: layout === 'title' ? 'Presentation title' : 'Slide title', body: layout === 'title' ? 'Subtitle' : 'Click to add text', layout });
    S.sel = S.slides.length - 1; markDirty(); renderAll();
  }
  function deleteSlide() {
    if (S.slides.length <= 1) { showToast({ title: 'PowerPoint', body: 'A presentation needs at least one slide.' }); return; }
    S.slides.splice(S.sel, 1);
    S.sel = Math.min(S.sel, S.slides.length - 1);
    markDirty(); renderAll();
  }
  function serialize() { return JSON.stringify({ slides: S.slides }); }
  function deserialize(content) {
    S.slides = [];
    if (content) {
      try { const d = JSON.parse(content); if (Array.isArray(d.slides) && d.slides.length) { S.slides = d.slides; return; } } catch (_) {}
      S.slides = [{ id: uid('sl'), title: 'Imported presentation', body: content.slice(0, 400), layout: 'content' }];
    }
    if (!S.slides.length) S.slides = [{ id: uid('sl'), title: 'Windows 11', body: 'A modern, calm and efficient desktop', layout: 'title' }];
  }
  async function save(forceDialog = false) {
    const content = serialize();
    if (S.fileId && !forceDialog) {
      const res = await VFS.updateContent(S.fileId, content);
      if (!res.ok) { await showAlert({ title: 'PowerPoint', message: 'The presentation could not be saved.', detail: res.error }); return false; }
      S.dirty = false; updateTitle(); return true;
    }
    const res = await chooseSaveLocation({ title: 'Save As', fileName: S.title === 'Presentation1' ? 'Presentation1.pptx' : S.title, typeLabel: 'PowerPoint Presentation', ext: 'pptx' });
    if (!res) return false;
    const node = await VFS.createNode(res.folderId, { name: res.name, type: 'file', kind: 'powerpoint', content, ext: extOf(res.name) || 'pptx' });
    S.fileId = node.id; S.title = node.name; S.dirty = false; updateTitle(); return true;
  }
  async function newDeck() {
    if (S.dirty) { const c = await confirmUnsaved('PowerPoint', S.title); if (c === 'cancel' || c == null) return; if (c === 'save') { if (!await save(false)) return; } }
    S.fileId = null; S.title = 'Presentation1'; S.dirty = false; S.sel = 0; deserialize(''); renderAll();
  }
  async function openDeck() {
    if (S.dirty) { const c = await confirmUnsaved('PowerPoint', S.title); if (c === 'cancel' || c == null) return; if (c === 'save') { if (!await save(false)) return; } }
    const node = await pickVfsFile({ title: 'Open', filter: n => n.kind === 'powerpoint' || ['pptx', 'ppt'].includes((n.ext || '').toLowerCase()) });
    if (!node) return;
    S.fileId = node.id; S.title = node.name; S.dirty = false; S.sel = 0; deserialize(node.content || ''); renderAll();
  }
  function fileMenu(anchor) {
    openContextMenuAt([
      { label: 'New', glyph: G.add, action: newDeck },
      { label: 'Open…', glyph: G.folder, action: openDeck },
      { sep: true },
      { label: 'Save', glyph: G.save, shortcut: 'Ctrl+S', action: () => save(false) },
      { label: 'Save as…', glyph: G.save, action: () => save(true) },
      { sep: true },
      { label: 'Close', glyph: G.closeSmall, action: () => ctx.close() },
    ], anchor, { minWidth: 210 });
  }
  function startShow() {
    S.show = true; S.showIdx = S.sel;
    renderShow(); showEl.classList.add('open');
  }
  function renderShow() {
    const s = S.slides[S.showIdx];
    if (!s) return;
    showSlideEl.innerHTML = `<div class="ppt-show-inner ${s.layout === 'title' ? 'layout-title' : ''}"><h1>${esc(s.title || '')}</h1><div class="ppt-show-body">${esc(s.body || '').replace(/\n/g, '<br>')}</div></div>`;
  }
  function stopShow() { S.show = false; showEl.classList.remove('open'); }
  function showStep(dir) {
    S.showIdx = Math.max(0, Math.min(S.slides.length - 1, S.showIdx + dir));
    renderShow();
  }

  slideEl.addEventListener('input', e => {
    const field = e.target.closest('[data-field]');
    if (!field) return;
    const s = S.slides[S.sel];
    if (!s) return;
    if (field.dataset.field === 'title') s.title = field.textContent; else s.body = field.innerText;
    markDirty();
    const th = thumbsEl.querySelector(`[data-slide="${S.sel}"] .ppt-thumb-prev`);
    if (th) th.innerHTML = `<b>${esc(s.title || 'Untitled')}</b><i>${esc((s.body || '').slice(0, 60))}</i>`;
  });
  root.addEventListener('click', e => {
    const t = e.target;
    if (S.show) {
      if (t.closest('.ppt-show-hint')) return;
      if (S.showIdx < S.slides.length - 1) showStep(1); else stopShow();
      return;
    }
    const th = t.closest('[data-slide]');
    if (th) { S.sel = parseInt(th.dataset.slide, 10); renderSlide(); return; }
    const btn = t.closest('[data-ppt]');
    if (!btn) return;
    const a = btn.dataset.ppt;
    if (a === 'file') fileMenu(btn);
    else if (a === 'save') save(false);
    else if (a === 'add-slide') addSlide('content');
    else if (a === 'delete-slide') deleteSlide();
    else if (a === 'layout-title') { S.slides[S.sel].layout = 'title'; markDirty(); renderSlide(); }
    else if (a === 'layout-content') { S.slides[S.sel].layout = 'content'; markDirty(); renderSlide(); }
    else if (a === 'play') startShow();
  });
  const onKey = e => {
    if (!ctx.isActive()) return;
    if (S.show) {
      if (e.key === 'Escape') { stopShow(); e.preventDefault(); }
      else if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'Enter') { showStep(1); e.preventDefault(); }
      else if (e.key === 'ArrowLeft') { showStep(-1); e.preventDefault(); }
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(e.shiftKey); }
  };
  window.addEventListener('keydown', onKey);

  deserialize('');
  renderAll();
  if (ctx.args?.fileId) {
    const node = VFS.getNode(ctx.args.fileId);
    if (node) { S.fileId = node.id; S.title = node.name; deserialize(node.content || ''); S.sel = 0; renderAll(); }
  }

  return {
    async onArgs(args) {
      if (args?.fileId) {
        const node = VFS.getNode(args.fileId);
        if (!node || node.id === S.fileId) return;
        if (S.dirty) {
          const c = await confirmUnsaved('PowerPoint', S.title);
          if (c === 'cancel' || c == null) return;
          if (c === 'save') { if (!await save(false)) return; }
        }
        S.fileId = node.id; S.title = node.name; S.dirty = false; S.sel = 0; deserialize(node.content || ''); renderAll();
      }
    },
    async onBeforeClose() {
      if (!S.dirty) return true;
      const c = await confirmUnsaved('PowerPoint', S.title);
      if (c === 'cancel' || c == null) return false;
      if (c === 'discard') return true;
      return await save(false);
    },
    onClose() { window.removeEventListener('keydown', onKey); },
  };
}

// ============================================================================
// Outlook
// ============================================================================
const SEED_MAIL = [
  { id: 'm1', folder: 'inbox', from: 'Microsoft Account Team', email: 'account@microsoft.com', subject: 'Welcome to Windows 11', preview: 'Get started with your new PC', body: 'Hello,\n\nWelcome to Windows 11! Your PC is ready. Here are a few tips to get started:\n\n• Press Win + E to open File Explorer.\n• Use Snap layouts to arrange windows.\n• Open Settings > Personalization to change your wallpaper and colors.\n\n— The Microsoft Account Team', time: '9:41 AM', read: false, color: '#0078d4' },
  { id: 'm2', folder: 'inbox', from: 'LinkedIn', email: 'messages-noreply@linkedin.com', subject: 'You have 3 new connection requests', preview: 'People you may know are waiting', body: 'Hi there,\n\nYou have 3 new connection requests and 5 new messages waiting for you.\n\nOpen the LinkedIn app to see who wants to connect.\n\nThe LinkedIn Team', time: '8:15 AM', read: false, color: '#0a66c2' },
  { id: 'm3', folder: 'inbox', from: 'GitHub', email: 'noreply@github.com', subject: '[windows-web] New issue: Snap layouts on narrow screens', preview: 'A new issue was opened in your repository', body: 'A new issue was opened in windows-web.\n\nTitle: Snap layouts on narrow screens\nAuthor: alex-dev\n\n“When the window is narrower than 700px, the snap flyout can overlap the taskbar. Can we clamp the position?”\n\nView it on GitHub.', time: 'Yesterday', read: false, color: '#24292f' },
  { id: 'm4', folder: 'inbox', from: 'Contoso Travel', email: 'bookings@contoso.com', subject: 'Your itinerary for Seattle', preview: 'Flight confirmation and hotel details', body: 'Your trip to Seattle is confirmed.\n\nFlight: CO 218 · Dec 22 · 8:30 AM\nHotel: Contoso Grand Downtown · 3 nights\n\nHave a great trip!\nContoso Travel', time: 'Yesterday', read: true, color: '#ca5010' },
  { id: 'm5', folder: 'inbox', from: 'Xbox', email: 'xbox@microsoft.com', subject: 'Your Game Pass Ultimate perks are ready', preview: 'Claim your monthly perks', body: 'Your monthly Game Pass Ultimate perks are ready to claim.\n\nThis month: in-game content for three popular titles.\n\nOpen the Xbox app to claim them.', time: 'Mon', read: true, color: '#107c10' },
  { id: 'm6', folder: 'sent', from: 'Me', email: 'me@local', subject: 'Project Plan review', preview: 'Attached the updated plan', body: 'Hi team,\n\nI attached the updated project plan. Please review the milestones before Friday.\n\nThanks!', time: 'Mon', read: true, color: '#8764b8' },
  { id: 'm7', folder: 'drafts', from: 'Me', email: 'me@local', subject: 'Weekend plans', preview: 'Draft', body: 'Hey,\n\nAre we still on for Saturday?', time: 'Sun', read: true, color: '#8764b8' },
];
const OUTLOOK_EVENTS = [
  { day: 17, time: '10:00 AM', title: 'Team standup' }, { day: 17, time: '2:00 PM', title: 'Design review' },
  { day: 19, time: '11:30 AM', title: 'Project Plan sync' }, { day: 22, time: '8:30 AM', title: 'Flight to Seattle' },
  { day: 24, time: '4:00 PM', title: '1:1 with manager' },
];

export async function mountOutlook(ctx) {
  const root = ctx.root;
  ctx.setChromeClass('outlook-window');
  const S = { tab: 'mail', folder: 'inbox', selId: null, query: '', compose: null, mails: SEED_MAIL.map(m => ({ ...m })), month: new Date() };

  root.innerHTML = `<div class="outlook-app">
    <header class="ol-head">
      <div class="ol-brand"><img src="assets/icons/applications-outlook.png" width="24" height="24" alt=""><span>Outlook</span></div>
      <div class="ol-search"><span class="glyph">${G.search}</span><input id="ol-search" type="text" placeholder="Search" spellcheck="false" autocomplete="off" aria-label="Search mail"></div>
      <div class="ol-head-right"><span class="avatar ol-avatar" id="ol-avatar"></span></div>
    </header>
    <div class="ol-body">
      <nav class="ol-rail" id="ol-rail"></nav>
      <aside class="ol-folders" id="ol-folders"></aside>
      <section class="ol-list-col" id="ol-list-col"></section>
      <section class="ol-read" id="ol-read"></section>
    </div>
  </div>`;

  const railEl = root.querySelector('#ol-rail');
  const foldersEl = root.querySelector('#ol-folders');
  const listCol = root.querySelector('#ol-list-col');
  const readEl = root.querySelector('#ol-read');
  const searchEl = root.querySelector('#ol-search');
  const avatarEl = root.querySelector('#ol-avatar');
  const u = appState.user;
  avatarEl.style.setProperty('--hue', u?.avatarHue ?? 210);
  avatarEl.textContent = (u?.displayName || 'U').slice(0, 1).toUpperCase();

  function renderRail() {
    railEl.innerHTML = [['mail', 'Mail', G.mail], ['calendar', 'Calendar', G.calendar], ['people', 'People', G.people]].map(([id, label, g]) => `<button type="button" class="ol-rail-btn ${S.tab === id ? 'active' : ''}" data-oltab="${id}" title="${label}"><span class="glyph">${g}</span><span>${label}</span></button>`).join('');
  }
  function folderCount(f) { return S.mails.filter(m => m.folder === f && (f !== 'inbox' || !m.read)).length; }
  function renderFolders() {
    if (S.tab !== 'mail') { foldersEl.style.display = 'none'; return; }
    foldersEl.style.display = '';
    const folders = [['inbox', 'Inbox', G.mail], ['drafts', 'Drafts', G.edit], ['sent', 'Sent Items', G.send], ['deleted', 'Deleted Items', G.delete]];
    foldersEl.innerHTML = `<button type="button" class="btn primary ol-new-btn" data-ol="compose"><span class="glyph">${G.add}</span>New mail</button><div class="ol-folder-list">${folders.map(([id, label, g]) => `<button type="button" class="ol-folder ${S.folder === id ? 'active' : ''}" data-folder="${id}"><span class="glyph">${g}</span><span>${label}</span>${folderCount(id) ? `<span class="ol-count">${folderCount(id)}</span>` : ''}</button>`).join('')}</div>`;
  }
  function filteredMails() {
    const q = S.query.trim().toLowerCase();
    return S.mails.filter(m => m.folder === S.folder && (!q || (m.from + ' ' + m.subject + ' ' + m.body).toLowerCase().includes(q))).sort((a, b) => (a.id < b.id ? -1 : 1));
  }
  function renderList() {
    if (S.tab !== 'mail') { listCol.style.display = 'none'; return; }
    listCol.style.display = '';
    const list = filteredMails();
    listCol.innerHTML = `<div class="ol-list-head"><b>${S.folder === 'inbox' ? 'Inbox' : S.folder === 'sent' ? 'Sent Items' : S.folder === 'drafts' ? 'Drafts' : 'Deleted Items'}</b><span>${list.length} item${list.length === 1 ? '' : 's'}</span></div><div class="ol-list">${list.length ? list.map(m => `<button type="button" class="ol-mail ${S.selId === m.id ? 'selected' : ''} ${m.read ? '' : 'unread'}" data-mail="${m.id}"><span class="ol-mail-avatar" style="background:${m.color}">${esc((m.from || '?').slice(0, 1))}</span><span class="ol-mail-main"><span class="ol-mail-top"><b>${esc(m.from)}</b><span>${esc(m.time)}</span></span><span class="ol-mail-subject">${esc(m.subject)}</span><span class="ol-mail-preview">${esc(m.preview)}</span></span></button>`).join('') : '<div class="ol-empty">No messages here.</div>'}</div>`;
  }
  function renderRead() {
    if (S.tab !== 'mail') { readEl.style.display = 'none'; return; }
    readEl.style.display = '';
    if (S.compose) {
      const c = S.compose;
      readEl.innerHTML = `<div class="ol-compose"><div class="ol-compose-head"><b>New message</b><button type="button" class="ol-icon-btn" data-ol="close-compose" title="Close"><span class="glyph">${G.closeSmall}</span></button></div>
        <label class="ol-field"><span>To</span><input id="ol-to" type="text" value="${esc(c.to)}" placeholder="name@example.com"></label>
        <label class="ol-field"><span>Subject</span><input id="ol-subject" type="text" value="${esc(c.subject)}" placeholder="Add a subject"></label>
        <textarea id="ol-body" class="ol-compose-body" placeholder="Write a message…">${esc(c.body)}</textarea>
        <div class="ol-compose-actions"><button type="button" class="btn primary" data-ol="send"><span class="glyph">${G.send}</span>Send</button><button type="button" class="btn" data-ol="close-compose">Discard</button></div></div>`;
      return;
    }
    const m = S.mails.find(x => x.id === S.selId);
    if (!m) { readEl.innerHTML = `<div class="ol-read-empty"><span class="glyph">${G.mail}</span><div>Select an item to read</div></div>`; return; }
    readEl.innerHTML = `<div class="ol-read-head"><div class="ol-read-subject">${esc(m.subject)}</div><div class="ol-read-actions"><button type="button" class="btn" data-ol="reply"><span class="glyph">${G.back}</span>Reply</button><button type="button" class="btn" data-ol="delete"><span class="glyph">${G.delete}</span>Delete</button></div></div>
      <div class="ol-read-meta"><span class="ol-mail-avatar" style="background:${m.color}">${esc((m.from || '?').slice(0, 1))}</span><div><b>${esc(m.from)}</b><span>&lt;${esc(m.email)}&gt;</span><div class="ol-read-time">To: ${esc(u?.displayName || 'You')} · ${esc(m.time)}</div></div></div>
      <div class="ol-read-body">${esc(m.body).replace(/\n/g, '<br>')}</div>`;
  }
  function renderCalendar() {
    foldersEl.style.display = 'none'; listCol.style.display = 'none'; readEl.style.display = '';
    const now = new Date();
    const y = S.month.getFullYear(), mo = S.month.getMonth();
    const first = new Date(y, mo, 1);
    const startDay = first.getDay();
    const daysInMonth = new Date(y, mo + 1, 0).getDate();
    const cells = [];
    for (let i = 0; i < startDay; i++) cells.push('<div class="ol-cal-cell muted"></div>');
    for (let d = 1; d <= daysInMonth; d++) {
      const isToday = d === now.getDate() && mo === now.getMonth() && y === now.getFullYear();
      const evs = OUTLOOK_EVENTS.filter(e => e.day === d);
      cells.push(`<div class="ol-cal-cell ${isToday ? 'today' : ''}"><span class="ol-cal-num">${d}</span>${evs.map(e => `<div class="ol-cal-ev" title="${esc(e.time + ' ' + e.title)}">${esc(e.time)} ${esc(e.title)}</div>`).join('')}</div>`);
    }
    readEl.innerHTML = `<div class="ol-cal"><div class="ol-cal-head"><button type="button" class="ol-icon-btn" data-ol="prev-month"><span class="glyph">${G.chevronLeft}</span></button><h2>${S.month.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</h2><button type="button" class="ol-icon-btn" data-ol="next-month"><span class="glyph">${G.chevronRight}</span></button></div><div class="ol-cal-week">${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(d => `<span>${d}</span>`).join('')}</div><div class="ol-cal-grid">${cells.join('')}</div></div>`;
  }
  function renderPeople() {
    foldersEl.style.display = 'none'; listCol.style.display = 'none'; readEl.style.display = '';
    const people = [
      { name: 'Alex Morgan', email: 'alex.morgan@contoso.com', role: 'Design Lead', color: '#0078d4' },
      { name: 'Priya Shah', email: 'priya.shah@contoso.com', role: 'Program Manager', color: '#8764b8' },
      { name: 'Sam Rivera', email: 'sam.rivera@contoso.com', role: 'Developer', color: '#107c10' },
      { name: 'Jordan Lee', email: 'jordan.lee@contoso.com', role: 'Marketing', color: '#ca5010' },
    ];
    readEl.innerHTML = `<div class="ol-people"><h2>People</h2><div class="ol-people-grid">${people.map(p => `<div class="ol-person"><span class="ol-person-avatar" style="background:${p.color}">${esc(p.name.split(' ').map(x => x[0]).join(''))}</span><div><b>${esc(p.name)}</b><span>${esc(p.role)}</span><span>${esc(p.email)}</span></div><button type="button" class="btn" data-ol="mailto" data-email="${esc(p.email)}">Email</button></div>`).join('')}</div></div>`;
  }
  function renderAll() {
    renderRail(); renderFolders(); renderList(); renderRead();
    if (S.tab === 'calendar') renderCalendar();
    else if (S.tab === 'people') renderPeople();
    ctx.setTitle('Outlook');
  }
  function openMail(id) {
    const m = S.mails.find(x => x.id === id);
    if (!m) return;
    m.read = true; S.selId = id; S.compose = null;
    renderFolders(); renderList(); renderRead();
  }
  function sendCompose() {
    const to = root.querySelector('#ol-to')?.value.trim() || '';
    const subject = root.querySelector('#ol-subject')?.value.trim() || '(no subject)';
    const body = root.querySelector('#ol-body')?.value || '';
    if (!to) { showToast({ title: 'Outlook', body: 'Add at least one recipient.' }); return; }
    S.mails.unshift({ id: uid('m'), folder: 'sent', from: 'Me', email: 'me@local', subject, preview: body.slice(0, 80), body: `To: ${to}\n\n${body}`, time: fmtTime(), read: true, color: '#8764b8' });
    S.compose = null; S.folder = 'sent'; S.selId = S.mails[0].id;
    showToast({ title: 'Message sent', body: `Your message to ${to} was sent.`, icon: appMeta('outlook').icon });
    renderAll();
  }

  root.addEventListener('click', e => {
    const t = e.target;
    const tab = t.closest('[data-oltab]');
    if (tab) { S.tab = tab.dataset.oltab; S.compose = null; renderAll(); return; }
    const folder = t.closest('[data-folder]');
    if (folder) { S.folder = folder.dataset.folder; S.selId = null; S.compose = null; renderFolders(); renderList(); renderRead(); return; }
    const mail = t.closest('[data-mail]');
    if (mail) { openMail(mail.dataset.mail); return; }
    const btn = t.closest('[data-ol]');
    if (!btn) return;
    const a = btn.dataset.ol;
    if (a === 'compose') { S.compose = { to: '', subject: '', body: '' }; S.selId = null; renderList(); renderRead(); root.querySelector('#ol-to')?.focus(); }
    else if (a === 'close-compose') { S.compose = null; renderRead(); }
    else if (a === 'send') sendCompose();
    else if (a === 'reply') {
      const m = S.mails.find(x => x.id === S.selId);
      if (m) { S.compose = { to: m.email, subject: 'Re: ' + m.subject, body: `\n\n--- Original message ---\n${m.body}` }; renderRead(); root.querySelector('#ol-body')?.focus(); }
    } else if (a === 'delete') {
      const m = S.mails.find(x => x.id === S.selId);
      if (m) { m.folder = 'deleted'; S.selId = null; renderFolders(); renderList(); renderRead(); showToast({ title: 'Outlook', body: 'Message moved to Deleted Items.' }); }
    } else if (a === 'prev-month') { S.month = new Date(S.month.getFullYear(), S.month.getMonth() - 1, 1); renderCalendar(); }
    else if (a === 'next-month') { S.month = new Date(S.month.getFullYear(), S.month.getMonth() + 1, 1); renderCalendar(); }
    else if (a === 'mailto') { S.tab = 'mail'; S.compose = { to: btn.dataset.email, subject: '', body: '' }; renderAll(); }
  });
  searchEl.addEventListener('input', () => { S.query = searchEl.value; if (S.tab === 'mail') renderList(); });

  renderAll();
  return {};
}

// ============================================================================
// OneNote
// ============================================================================
const ONENOTE_SEED = [
  { id: 'p1', section: 'Quick Notes', title: 'Welcome to OneNote', body: 'OneNote is your digital notebook.\n\nUse sections on the left to organize notes, and pages in the middle to keep each idea separate.\n\n• Click a page to open it.\n• Click + Page to add a new page.\n• Press Ctrl+S to save this notebook to your Documents folder.' },
  { id: 'p2', section: 'Quick Notes', title: 'Meeting notes', body: 'Project sync — December 17\n\nAttendees: Alex, Priya, Sam\n\nAgenda\n1. Review the project plan\n2. Confirm the release date\n3. Assign follow-up tasks\n\nAction items\n• Alex: update the design mockups\n• Sam: finish the file system tests' },
  { id: 'p3', section: 'Personal', title: 'Weekend ideas', body: '• Visit the new coffee shop downtown\n• Finish reading the design book\n• Take a walk in the park\n• Try the pasta recipe' },
  { id: 'p4', section: 'Work', title: 'Project ideas', body: 'Ideas for the next sprint:\n\n• Add snap layouts to more apps\n• Improve search speed\n• Add keyboard shortcuts for the Start menu\n• Polish dark mode colors' },
];

export async function mountOneNote(ctx) {
  const root = ctx.root;
  ctx.setChromeClass('onenote-window');
  const S = { fileId: null, title: 'Notebook1', dirty: false, pages: [], section: 'Quick Notes', pageId: null };

  root.innerHTML = `<div class="onenote-app office-app">
    <div class="of-topbar">
      <button type="button" class="of-file-btn" data-on="file"><span class="glyph">${G.menu}</span>File</button>
      <div class="of-quick"><button type="button" class="of-qbtn" data-on="save" title="Save (Ctrl+S)"><span class="glyph">${G.save}</span></button><button type="button" class="of-qbtn" data-on="add-page" title="Add page"><span class="glyph">${G.add}</span></button></div>
      <div class="of-title" id="on-title">Notebook1 - OneNote</div>
      <div class="of-top-right"><span class="of-saved" id="on-saved">Saved</span></div>
    </div>
    <div class="on-main">
      <aside class="on-sections" id="on-sections"></aside>
      <aside class="on-pages" id="on-pages"></aside>
      <section class="on-editor"><input class="on-page-title" id="on-page-title" type="text" placeholder="Page title" spellcheck="false"><div class="on-page-body" id="on-page-body" contenteditable="true" spellcheck="false"></div></section>
    </div>
    <div class="of-status"><span id="on-status">Ready</span><span>English (United States)</span></div>
  </div>`;

  const sectionsEl = root.querySelector('#on-sections');
  const pagesEl = root.querySelector('#on-pages');
  const titleInput = root.querySelector('#on-page-title');
  const bodyEl = root.querySelector('#on-page-body');
  const titleEl = root.querySelector('#on-title');
  const savedEl = root.querySelector('#on-saved');

  function updateTitle() {
    titleEl.textContent = `${S.title}${S.dirty ? ' *' : ''} - OneNote`;
    savedEl.textContent = S.dirty ? 'Saving…' : 'Saved';
    ctx.setTitle(`${S.title}${S.dirty ? ' *' : ''} - OneNote`);
  }
  function markDirty() { S.dirty = true; updateTitle(); }
  function sections() { return [...new Set(S.pages.map(p => p.section || 'Quick Notes'))]; }
  function pagesInSection() { return S.pages.filter(p => (p.section || 'Quick Notes') === S.section); }
  function currentPage() { return S.pages.find(p => p.id === S.pageId) || null; }
  function renderSections() {
    sectionsEl.innerHTML = `<div class="on-sections-head">Notebook</div>${sections().map(s => `<button type="button" class="on-section ${S.section === s ? 'active' : ''}" data-section="${esc(s)}"><span class="on-section-color" style="background:${s === 'Quick Notes' ? '#8764b8' : s === 'Personal' ? '#038387' : '#ca5010'}"></span>${esc(s)}</button>`).join('')}`;
  }
  function renderPages() {
    const list = pagesInSection();
    pagesEl.innerHTML = `<button type="button" class="on-add-page" data-on="add-page"><span class="glyph">${G.add}</span>Add page</button>${list.map(p => `<button type="button" class="on-page-item ${p.id === S.pageId ? 'active' : ''}" data-page="${esc(p.id)}"><b>${esc(p.title || 'Untitled page')}</b><span>${esc((p.body || '').split('\n')[0].slice(0, 42))}</span></button>`).join('')}`;
  }
  function renderEditor() {
    const p = currentPage();
    if (!p) { titleInput.value = ''; bodyEl.innerText = ''; return; }
    if (titleInput.value !== (p.title || '')) titleInput.value = p.title || '';
    if (bodyEl.innerText !== (p.body || '')) bodyEl.innerText = p.body || '';
  }
  function renderAll() { renderSections(); renderPages(); renderEditor(); updateTitle(); }
  function addPage() {
    const p = { id: uid('pg'), section: S.section, title: 'Untitled page', body: '' };
    S.pages.unshift(p); S.pageId = p.id; markDirty(); renderAll(); titleInput.focus(); titleInput.select();
  }
  function serialize() { return JSON.stringify({ pages: S.pages }); }
  function deserialize(content) {
    S.pages = [];
    if (content) {
      try { const d = JSON.parse(content); if (Array.isArray(d.pages) && d.pages.length) S.pages = d.pages; } catch (_) { S.pages = [{ id: uid('pg'), section: 'Quick Notes', title: 'Imported note', body: content }]; }
    }
    if (!S.pages.length) S.pages = ONENOTE_SEED.map(p => ({ ...p }));
    S.section = S.pages[0].section || 'Quick Notes';
    S.pageId = S.pages[0].id;
  }
  async function save(forceDialog = false) {
    const content = serialize();
    if (S.fileId && !forceDialog) {
      const res = await VFS.updateContent(S.fileId, content);
      if (!res.ok) { await showAlert({ title: 'OneNote', message: 'The notebook could not be saved.', detail: res.error }); return false; }
      S.dirty = false; updateTitle(); return true;
    }
    const res = await chooseSaveLocation({ title: 'Save As', fileName: S.title === 'Notebook1' ? 'Notebook1.one' : S.title, typeLabel: 'OneNote Notebook', ext: 'one' });
    if (!res) return false;
    const node = await VFS.createNode(res.folderId, { name: res.name, type: 'file', kind: 'onenote', content, ext: extOf(res.name) || 'one' });
    S.fileId = node.id; S.title = node.name; S.dirty = false; updateTitle(); return true;
  }
  async function newBook() {
    if (S.dirty) { const c = await confirmUnsaved('OneNote', S.title); if (c === 'cancel' || c == null) return; if (c === 'save') { if (!await save(false)) return; } }
    S.fileId = null; S.title = 'Notebook1'; S.dirty = false; deserialize(''); renderAll();
  }
  async function openBook() {
    if (S.dirty) { const c = await confirmUnsaved('OneNote', S.title); if (c === 'cancel' || c == null) return; if (c === 'save') { if (!await save(false)) return; } }
    const node = await pickVfsFile({ title: 'Open', filter: n => n.kind === 'onenote' || (n.ext || '').toLowerCase() === 'one' });
    if (!node) return;
    S.fileId = node.id; S.title = node.name; S.dirty = false; deserialize(node.content || ''); renderAll();
  }
  function fileMenu(anchor) {
    openContextMenuAt([
      { label: 'New', glyph: G.add, action: newBook },
      { label: 'Open…', glyph: G.folder, action: openBook },
      { sep: true },
      { label: 'Save', glyph: G.save, shortcut: 'Ctrl+S', action: () => save(false) },
      { label: 'Save as…', glyph: G.save, action: () => save(true) },
      { sep: true },
      { label: 'Close', glyph: G.closeSmall, action: () => ctx.close() },
    ], anchor, { minWidth: 210 });
  }

  titleInput.addEventListener('input', () => {
    const p = currentPage(); if (!p) return;
    p.title = titleInput.value; markDirty();
    const item = pagesEl.querySelector(`[data-page="${p.id}"] b`); if (item) item.textContent = p.title || 'Untitled page';
  });
  bodyEl.addEventListener('input', () => {
    const p = currentPage(); if (!p) return;
    p.body = bodyEl.innerText; markDirty();
    const item = pagesEl.querySelector(`[data-page="${p.id}"] span`); if (item) item.textContent = (p.body || '').split('\n')[0].slice(0, 42);
  });
  root.addEventListener('click', e => {
    const t = e.target;
    const sec = t.closest('[data-section]');
    if (sec) {
      S.section = sec.dataset.section;
      const list = pagesInSection();
      S.pageId = list[0]?.id || null;
      renderAll(); return;
    }
    const pg = t.closest('[data-page]');
    if (pg) { S.pageId = pg.dataset.page; renderPages(); renderEditor(); return; }
    const btn = t.closest('[data-on]');
    if (!btn) return;
    const a = btn.dataset.on;
    if (a === 'file') fileMenu(btn);
    else if (a === 'save') save(false);
    else if (a === 'add-page') addPage();
  });
  root.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(e.shiftKey); }
  });

  deserialize('');
  renderAll();
  if (ctx.args?.fileId) {
    const node = VFS.getNode(ctx.args.fileId);
    if (node) { S.fileId = node.id; S.title = node.name; deserialize(node.content || ''); renderAll(); }
  }

  return {
    async onArgs(args) {
      if (args?.fileId) {
        const node = VFS.getNode(args.fileId);
        if (!node || node.id === S.fileId) return;
        if (S.dirty) {
          const c = await confirmUnsaved('OneNote', S.title);
          if (c === 'cancel' || c == null) return;
          if (c === 'save') { if (!await save(false)) return; }
        }
        S.fileId = node.id; S.title = node.name; S.dirty = false; deserialize(node.content || ''); renderAll();
      }
    },
    async onBeforeClose() {
      if (!S.dirty) return true;
      const c = await confirmUnsaved('OneNote', S.title);
      if (c === 'cancel' || c == null) return false;
      if (c === 'discard') return true;
      return await save(false);
    },
  };
}
