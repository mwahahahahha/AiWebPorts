// Paint — canvas drawing app with tools, shapes, fill, palette, undo/redo and PNG save.
import { G, appMeta } from '../data.js';
import * as VFS from '../vfs.js';
import { esc, clamp, extOf } from '../util.js';
import { openContextMenuAt, showDialog, showAlert, showPrompt, showToast, chooseSaveLocation, pickVfsFile } from '../ui.js';

const PALETTE = [
  '#000000', '#7f7f7f', '#880015', '#ed1c24', '#ff7f27', '#fff200', '#22b14c', '#00a2e8', '#3f48cc', '#a349a4',
  '#ffffff', '#c3c3c3', '#b97a57', '#ffaec9', '#ffc90e', '#efe4b0', '#b5e61d', '#99d9ea', '#7092be', '#c8bfe7',
];

const TOOL_SVG = {
  pencil: '<svg viewBox="0 0 24 24"><path d="M4 20l1-4L16.5 4.5a2.1 2.1 0 013 3L8 19l-4 1z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M14.5 6.5l3 3" stroke="currentColor" stroke-width="1.7"/></svg>',
  fill: '<svg viewBox="0 0 24 24"><path d="M5 11l7-7 7 7-7 7-7-7z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M19 14c1.2 1.8 2 3 2 4a2 2 0 11-4 0c0-1 .8-2.2 2-4z" fill="currentColor"/></svg>',
  text: '<svg viewBox="0 0 24 24"><path d="M5 5h14M12 5v14M9 19h6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  eraser: '<svg viewBox="0 0 24 24"><path d="M8 19l-4-4 9-9 6 6-7 7H8z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M9 10l6 6M10 19h9" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
  picker: '<svg viewBox="0 0 24 24"><path d="M14 5l5 5M12 7l5 5-8 8H5v-4l7-7z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M17 3l4 4-2 2-4-4 2-2z" fill="currentColor"/></svg>',
  brush: '<svg viewBox="0 0 24 24"><path d="M18 4c1.5 1.5 1.5 3.5 0 5l-7 7-3-3 7-7c1.5-1.5 3-1.5 3-2z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M8 13c-2 0-3 1.5-3 3 0 1.5-1 2-2 2 1 2 3 2 4 2 2 0 4-1.5 4-4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
  line: '<svg viewBox="0 0 24 24"><path d="M4 20L20 4" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>',
  rect: '<svg viewBox="0 0 24 24"><rect x="4" y="6" width="16" height="12" rx="1" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>',
  ellipse: '<svg viewBox="0 0 24 24"><ellipse cx="12" cy="12" rx="8" ry="6.5" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>',
};

export async function mountPaint(ctx) {
  const root = ctx.root;
  ctx.setChromeClass('paint-window');
  const S = {
    tool: 'pencil', color: '#000000', color2: '#ffffff', size: 3, zoom: 100,
    fileId: null, title: 'Untitled', dirty: false, undo: [], redo: [], drawing: false,
    last: null, snapshot: null, start: null, tab: 'home',
  };

  root.innerHTML = `<div class="paint-app">
    <div class="paint-top">
      <button type="button" class="paint-tab ${S.tab === 'file' ? 'active' : ''}" data-ptab="file">File</button>
      <button type="button" class="paint-tab ${S.tab === 'home' ? 'active' : ''}" data-ptab="home">Home</button>
      <button type="button" class="paint-tab ${S.tab === 'view' ? 'active' : ''}" data-ptab="view">View</button>
      <div class="paint-top-spacer"></div>
      <button type="button" class="paint-qbtn" data-paint="save" title="Save (Ctrl+S)"><span class="glyph">${G.save}</span><span>Save</span></button>
      <button type="button" class="paint-qbtn" data-paint="undo" title="Undo (Ctrl+Z)" id="paint-undo"><span class="glyph">${G.undo}</span></button>
      <button type="button" class="paint-qbtn" data-paint="redo" title="Redo (Ctrl+Y)" id="paint-redo"><span class="glyph">${G.redo}</span></button>
    </div>
    <div class="paint-ribbon" id="paint-ribbon"></div>
    <div class="paint-stage" id="paint-stage"><div class="paint-canvas-wrap" id="paint-wrap"><canvas id="paint-canvas" width="800" height="500"></canvas></div></div>
    <div class="paint-status"><span id="paint-pos">0, 0 px</span><span id="paint-dim">800 × 500 px</span><div class="paint-zoom"><button type="button" data-paint="zoom-out" aria-label="Zoom out">−</button><span id="paint-zoom">100%</span><button type="button" data-paint="zoom-in" aria-label="Zoom in">+</button></div></div>
  </div>`;

  const canvas = root.querySelector('#paint-canvas');
  const c = canvas.getContext('2d', { willReadFrequently: true });
  const ribbon = root.querySelector('#paint-ribbon');
  const stage = root.querySelector('#paint-stage');
  const wrap = root.querySelector('#paint-wrap');
  const posEl = root.querySelector('#paint-pos');
  const dimEl = root.querySelector('#paint-dim');
  const zoomEl = root.querySelector('#paint-zoom');

  function updateTitle() {
    ctx.setTitle(`${S.title}${S.dirty ? ' *' : ''} - Paint`);
  }
  function updateUndoBtns() {
    root.querySelector('#paint-undo').disabled = !S.undo.length;
    root.querySelector('#paint-redo').disabled = !S.redo.length;
  }
  function renderRibbon() {
    if (S.tab === 'file') {
      ribbon.innerHTML = `<div class="paint-filebar">
        <button type="button" class="paint-file-btn" data-paint="new"><span class="glyph">${G.add}</span>New</button>
        <button type="button" class="paint-file-btn" data-paint="open"><span class="glyph">${G.folder}</span>Open</button>
        <button type="button" class="paint-file-btn" data-paint="save"><span class="glyph">${G.save}</span>Save</button>
        <button type="button" class="paint-file-btn" data-paint="save-as"><span class="glyph">${G.save}</span>Save as</button>
        <button type="button" class="paint-file-btn" data-paint="close"><span class="glyph">${G.closeSmall}</span>Close</button>
      </div>`;
      return;
    }
    if (S.tab === 'view') {
      ribbon.innerHTML = `<div class="paint-viewbar">
        <button type="button" class="paint-file-btn" data-paint="zoom-out"><span class="glyph">${G.zoomOut}</span>Zoom out</button>
        <button type="button" class="paint-file-btn" data-paint="zoom-in"><span class="glyph">${G.zoomIn}</span>Zoom in</button>
        <button type="button" class="paint-file-btn" data-paint="zoom-100">100%</button>
        <button type="button" class="paint-file-btn" data-paint="fit">Fit to window</button>
        <span class="paint-view-note">Canvas: ${canvas.width} × ${canvas.height} px</span>
      </div>`;
      return;
    }
    const tools = [['pencil', 'Pencil'], ['fill', 'Fill with color'], ['text', 'Text'], ['eraser', 'Eraser'], ['picker', 'Color picker'], ['brush', 'Brushes']];
    const shapes = [['line', 'Line'], ['rect', 'Rectangle'], ['ellipse', 'Oval']];
    ribbon.innerHTML = `
      <div class="paint-group"><div class="paint-group-tools">${tools.map(([id, label]) => `<button type="button" class="paint-tool ${S.tool === id ? 'active' : ''}" data-tool="${id}" title="${label}" aria-label="${label}">${TOOL_SVG[id]}</button>`).join('')}</div><div class="paint-group-label">Tools</div></div>
      <div class="paint-group"><div class="paint-group-tools">${shapes.map(([id, label]) => `<button type="button" class="paint-tool ${S.tool === id ? 'active' : ''}" data-tool="${id}" title="${label}" aria-label="${label}">${TOOL_SVG[id]}</button>`).join('')}</div><div class="paint-group-label">Shapes</div></div>
      <div class="paint-group"><div class="paint-sizes">${[1, 3, 5, 8, 12, 18].map(n => `<button type="button" class="paint-size ${S.size === n ? 'active' : ''}" data-size="${n}" title="${n} px"><span style="width:${Math.min(n, 14)}px;height:${Math.min(n, 14)}px"></span></button>`).join('')}</div><div class="paint-group-label">Size</div></div>
      <div class="paint-group paint-colors"><div class="paint-current"><span class="paint-swatch primary" style="background:${S.color}" title="Color 1"></span><span class="paint-swatch secondary" style="background:${S.color2}" title="Color 2"></span></div><div class="paint-palette">${PALETTE.map(col => `<button type="button" class="paint-pal ${S.color === col ? 'active' : ''}" data-color="${col}" style="background:${col}" title="${col}" aria-label="Color ${col}"></button>`).join('')}</div></div>
      <div class="paint-group paint-edit-colors"><button type="button" class="paint-file-btn" data-paint="edit-colors"><span class="glyph">${G.brush}</span>Edit colors</button></div>`;
  }
  function applyZoom() {
    wrap.style.width = `${canvas.width * S.zoom / 100}px`;
    wrap.style.height = `${canvas.height * S.zoom / 100}px`;
    zoomEl.textContent = `${S.zoom}%`;
    dimEl.textContent = `${canvas.width} × ${canvas.height} px`;
  }
  function pushUndo() {
    S.undo.push(canvas.toDataURL('image/png'));
    if (S.undo.length > 20) S.undo.shift();
    S.redo = [];
    updateUndoBtns();
  }
  function markDirty() { S.dirty = true; updateTitle(); }
  function clearCanvas(w = 800, h = 500, white = true) {
    canvas.width = w; canvas.height = h;
    c.fillStyle = '#ffffff'; c.fillRect(0, 0, w, h);
    applyZoom();
  }
  function loadImageSrc(src, cb) {
    const img = new Image();
    img.onload = () => {
      const maxW = 1400, maxH = 900;
      let w = img.naturalWidth || 800, h = img.naturalHeight || 500;
      const scale = Math.min(1, maxW / w, maxH / h);
      w = Math.max(1, Math.round(w * scale)); h = Math.max(1, Math.round(h * scale));
      canvas.width = w; canvas.height = h;
      c.fillStyle = '#ffffff'; c.fillRect(0, 0, w, h);
      c.drawImage(img, 0, 0, w, h);
      applyZoom();
      if (cb) cb();
    };
    img.onerror = () => { if (cb) cb(new Error('load failed')); };
    img.src = src;
  }

  async function confirmDiscard() {
    if (!S.dirty) return true;
    const ok = await showDialog({ title: 'Paint', width: 430, body: `<div class="alert-message">Do you want to save changes to ${esc(S.title)}?</div>`, buttons: [{ label: 'Cancel', value: 'cancel' }, { label: "Don't save", value: 'discard' }, { label: 'Save', value: 'save', primary: true }] });
    if (ok === 'cancel' || ok == null) return false;
    if (ok === 'save') return await save(false);
    return true;
  }
  async function newCanvas() {
    if (!await confirmDiscard()) return;
    S.fileId = null; S.title = 'Untitled'; S.dirty = false; S.undo = []; S.redo = [];
    clearCanvas(800, 500, true);
    updateTitle(); updateUndoBtns();
  }
  async function openImage() {
    if (!await confirmDiscard()) return;
    const node = await pickVfsFile({ title: 'Open', filter: n => n.kind === 'image' && !!VFS.getImageSrc(n) });
    if (!node) return;
    const src = VFS.getImageSrc(node);
    loadImageSrc(src, err => {
      if (err) { showAlert({ title: 'Paint', message: 'This picture could not be opened.' }); return; }
      S.fileId = node.id; S.title = node.name; S.dirty = false; S.undo = []; S.redo = [];
      updateTitle(); updateUndoBtns();
    });
  }
  async function save(forceDialog = false) {
    const dataUrl = canvas.toDataURL('image/png');
    if (S.fileId && !forceDialog) {
      const res = await VFS.updateContent(S.fileId, dataUrl);
      if (!res.ok) { await showAlert({ title: 'Paint', message: 'The picture could not be saved.', detail: res.error }); return false; }
      S.dirty = false; updateTitle();
      return true;
    }
    const res = await chooseSaveLocation({ title: 'Save As', fileName: S.title === 'Untitled' ? 'Untitled.png' : S.title, typeLabel: 'PNG Picture', ext: 'png' });
    if (!res) return false;
    const node = await VFS.createNode(res.folderId, { name: res.name, type: 'file', kind: 'image', content: dataUrl, ext: extOf(res.name) || 'png' });
    S.fileId = node.id; S.title = node.name; S.dirty = false; updateTitle();
    return true;
  }
  function undo() {
    if (!S.undo.length) return;
    S.redo.push(canvas.toDataURL('image/png'));
    const prev = S.undo.pop();
    loadImageSrc(prev, () => { markDirty(); updateUndoBtns(); });
  }
  function redo() {
    if (!S.redo.length) return;
    S.undo.push(canvas.toDataURL('image/png'));
    const next = S.redo.pop();
    loadImageSrc(next, () => { markDirty(); updateUndoBtns(); });
  }

  function pos(e) {
    const r = canvas.getBoundingClientRect();
    return {
      x: clamp(Math.round((e.clientX - r.left) * canvas.width / r.width), 0, canvas.width - 1),
      y: clamp(Math.round((e.clientY - r.top) * canvas.height / r.height), 0, canvas.height - 1),
    };
  }
  function strokeStyleFor(e) { return e.button === 2 ? S.color2 : S.color; }
  function drawShape(a, b, color) {
    c.save();
    c.strokeStyle = color; c.fillStyle = color; c.lineWidth = S.size; c.lineCap = 'round'; c.lineJoin = 'round';
    if (S.tool === 'line') { c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke(); }
    else if (S.tool === 'rect') { c.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y); }
    else if (S.tool === 'ellipse') { c.beginPath(); c.ellipse((a.x + b.x) / 2, (a.y + b.y) / 2, Math.abs(b.x - a.x) / 2, Math.abs(b.y - a.y) / 2, 0, 0, Math.PI * 2); c.stroke(); }
    c.restore();
  }
  function floodFill(x, y, hex) {
    const w = canvas.width, h = canvas.height;
    const img = c.getImageData(0, 0, w, h);
    const data = img.data;
    const idx = (y * w + x) * 4;
    const target = [data[idx], data[idx + 1], data[idx + 2], data[idx + 3]];
    const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
    if (!m) return;
    const fill = [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16), 255];
    if (target[0] === fill[0] && target[1] === fill[1] && target[2] === fill[2] && target[3] === fill[3]) return;
    const stack = [[x, y]];
    const match = i => Math.abs(data[i] - target[0]) <= 24 && Math.abs(data[i + 1] - target[1]) <= 24 && Math.abs(data[i + 2] - target[2]) <= 24 && Math.abs(data[i + 3] - target[3]) <= 24;
    while (stack.length) {
      const [px, py] = stack.pop();
      if (px < 0 || py < 0 || px >= w || py >= h) continue;
      let i = (py * w + px) * 4;
      if (!match(i)) continue;
      let left = px, right = px;
      while (left > 0 && match(((py * w + left - 1) * 4))) left--;
      while (right < w - 1 && match(((py * w + right + 1) * 4))) right++;
      for (let xx = left; xx <= right; xx++) {
        const j = (py * w + xx) * 4;
        data[j] = fill[0]; data[j + 1] = fill[1]; data[j + 2] = fill[2]; data[j + 3] = 255;
        if (py > 0 && match(((py - 1) * w + xx) * 4)) stack.push([xx, py - 1]);
        if (py < h - 1 && match(((py + 1) * w + xx) * 4)) stack.push([xx, py + 1]);
      }
    }
    c.putImageData(img, 0, 0);
  }

  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('pointerdown', async e => {
    if (e.button !== 0 && e.button !== 2) return;
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    const p = pos(e);
    const color = strokeStyleFor(e);
    if (S.tool === 'picker') {
      const d = c.getImageData(p.x, p.y, 1, 1).data;
      const hex = '#' + [d[0], d[1], d[2]].map(v => v.toString(16).padStart(2, '0')).join('');
      if (e.button === 2) S.color2 = hex; else S.color = hex;
      renderRibbon();
      return;
    }
    if (S.tool === 'fill') { pushUndo(); floodFill(p.x, p.y, color); markDirty(); return; }
    if (S.tool === 'text') {
      const text = await showPrompt({ title: 'Text', label: 'Enter text to add to the picture', value: '', confirmText: 'Add text' });
      if (text) {
        pushUndo();
        c.save(); c.fillStyle = color; c.font = `${Math.max(14, S.size * 5)}px "Segoe UI", sans-serif`; c.textBaseline = 'top';
        c.fillText(text, p.x, p.y);
        c.restore(); markDirty();
      }
      return;
    }
    pushUndo();
    S.drawing = true; S.last = p; S.start = p;
    if (['line', 'rect', 'ellipse'].includes(S.tool)) {
      S.snapshot = c.getImageData(0, 0, canvas.width, canvas.height);
    } else {
      c.save();
      c.lineCap = 'round'; c.lineJoin = 'round';
      c.strokeStyle = S.tool === 'eraser' ? '#ffffff' : color;
      c.fillStyle = c.strokeStyle;
      c.lineWidth = S.tool === 'pencil' ? 1 : S.tool === 'eraser' ? S.size * 2 : S.size;
      c.beginPath(); c.arc(p.x, p.y, c.lineWidth / 2, 0, Math.PI * 2); c.fill();
      c.restore();
      markDirty();
    }
  });
  canvas.addEventListener('pointermove', e => {
    const p = pos(e);
    posEl.textContent = `${p.x}, ${p.y} px`;
    if (!S.drawing) return;
    const color = strokeStyleFor(e);
    if (['line', 'rect', 'ellipse'].includes(S.tool)) {
      if (S.snapshot) c.putImageData(S.snapshot, 0, 0);
      drawShape(S.start, p, color);
    } else {
      c.save();
      c.lineCap = 'round'; c.lineJoin = 'round';
      c.strokeStyle = S.tool === 'eraser' ? '#ffffff' : color;
      c.lineWidth = S.tool === 'pencil' ? 1 : S.tool === 'eraser' ? S.size * 2 : S.size;
      c.beginPath(); c.moveTo(S.last.x, S.last.y); c.lineTo(p.x, p.y); c.stroke();
      c.restore();
      S.last = p;
    }
    markDirty();
  });
  const endDraw = e => {
    if (!S.drawing) return;
    S.drawing = false; S.snapshot = null; S.last = null; S.start = null;
    try { canvas.releasePointerCapture(e.pointerId); } catch (_) {}
  };
  canvas.addEventListener('pointerup', endDraw);
  canvas.addEventListener('pointercancel', endDraw);

  root.addEventListener('click', async e => {
    const t = e.target;
    const ptab = t.closest('[data-ptab]');
    if (ptab) { S.tab = ptab.dataset.ptab; root.querySelectorAll('[data-ptab]').forEach(b => b.classList.toggle('active', b === ptab)); renderRibbon(); return; }
    const tool = t.closest('[data-tool]');
    if (tool) { S.tool = tool.dataset.tool; renderRibbon(); return; }
    const size = t.closest('[data-size]');
    if (size) { S.size = parseInt(size.dataset.size, 10) || 3; renderRibbon(); return; }
    const col = t.closest('[data-color]');
    if (col) { S.color = col.dataset.color; renderRibbon(); return; }
    const act = t.closest('[data-paint]');
    if (!act) return;
    const a = act.dataset.paint;
    if (a === 'save') await save(false);
    else if (a === 'save-as') await save(true);
    else if (a === 'new') await newCanvas();
    else if (a === 'open') await openImage();
    else if (a === 'close') ctx.close();
    else if (a === 'undo') undo();
    else if (a === 'redo') redo();
    else if (a === 'zoom-in') { S.zoom = clamp(S.zoom + 25, 25, 400); applyZoom(); }
    else if (a === 'zoom-out') { S.zoom = clamp(S.zoom - 25, 25, 400); applyZoom(); }
    else if (a === 'zoom-100') { S.zoom = 100; applyZoom(); }
    else if (a === 'fit') {
      const r = stage.getBoundingClientRect();
      S.zoom = clamp(Math.floor(Math.min((r.width - 40) / canvas.width, (r.height - 40) / canvas.height) * 100), 25, 200);
      applyZoom();
    } else if (a === 'edit-colors') {
      const val = await showPrompt({ title: 'Edit colors', label: 'Color 1 (hex)', value: S.color, hint: 'Use a hex color such as #0078d4.' });
      if (val && /^#[0-9a-f]{6}$/i.test(val.trim())) { S.color = val.trim().toLowerCase(); renderRibbon(); }
    }
  });
  root.addEventListener('contextmenu', e => {
    const col = e.target.closest('[data-color]');
    if (col) { e.preventDefault(); S.color2 = col.dataset.color; renderRibbon(); }
  });

  const onKey = e => {
    if (!ctx.isActive()) return;
    if (e.target.closest('input, textarea')) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(e.shiftKey); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
  };
  window.addEventListener('keydown', onKey);

  // Init
  clearCanvas(800, 500, true);
  renderRibbon();
  updateTitle();
  updateUndoBtns();
  if (ctx.args?.fileId) {
    const node = VFS.getNode(ctx.args.fileId);
    if (node && node.kind === 'image' && VFS.getImageSrc(node)) {
      loadImageSrc(VFS.getImageSrc(node), err => {
        if (!err) { S.fileId = node.id; S.title = node.name; S.dirty = false; updateTitle(); }
      });
    }
  }

  return {
    async onArgs(args) {
      if (args?.fileId) {
        const node = VFS.getNode(args.fileId);
        if (node && node.kind === 'image' && VFS.getImageSrc(node) && node.id !== S.fileId) {
          if (!await confirmDiscard()) return;
          loadImageSrc(VFS.getImageSrc(node), err => { if (!err) { S.fileId = node.id; S.title = node.name; S.dirty = false; S.undo = []; S.redo = []; updateTitle(); updateUndoBtns(); } });
        }
      }
    },
    async onBeforeClose() {
      if (!S.dirty) return true;
      const choice = await showDialog({ title: 'Paint', width: 440, body: `<div class="alert-message">Do you want to save changes to ${esc(S.title)}?</div>`, buttons: [{ label: 'Cancel', value: 'cancel' }, { label: "Don't save", value: 'discard' }, { label: 'Save', value: 'save', primary: true }] });
      if (choice === 'cancel' || choice == null) return false;
      if (choice === 'discard') return true;
      return await save(false);
    },
    onClose() { window.removeEventListener('keydown', onKey); },
  };
}
