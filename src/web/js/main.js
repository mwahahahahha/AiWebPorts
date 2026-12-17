// Main application controller for the ILSpy web port.
import * as engine from './engine.js';
import { AssemblyTree, keyFor, HEADER_ROWS, tableLabel } from './tree.js';
import { createCodeView } from './codeview.js';
import { SearchPane } from './search.js';
import { renderMetadataOverview, renderMetadataTable, renderReferenceInfo, focusLabel } from './metadata.js';
import {
  openAboutDialog, openOptionsDialog, openExportDialog, openShortcutsDialog,
  normalizeSettings, defaultSettings, decompilerOptionsFromSettings,
  closeModal, isModalOpen, toast, CSHARP_VERSIONS
} from './dialogs.js';
import { iconStackHtml, iconHtml, glyphs } from './icons.js';
import {
  $, $$, escapeHtml, formatBytes, formatCount, nextPaint, cleanError,
  sanitizeFilename, downloadBytes, copyText, hexToken
} from './util.js';

const STORAGE_KEY = 'ilspy-web-settings-v1';
const LEFT_WIDTH_KEY = 'ilspy-web-left-width';
const DEFAULT_LEFT_WIDTH = 300;

const FONT_STACKS = {
  mono: "'Cascadia Mono', 'Cascadia Code', 'JetBrains Mono', Consolas, 'Courier New', monospace",
  consolas: "Consolas, 'Cascadia Mono', 'Courier New', monospace",
  courier: "'Courier New', Courier, monospace",
  system: "system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"
};

const HEAP_LABELS = {
  '#Strings': 'String Heap',
  '#US': 'UserString Heap',
  '#GUID': 'Guid Heap',
  '#Blob': 'Blob Heap'
};

let settings = defaultSettings();
let tree = null;
let codeView = null;
let searchPane = null;
let tabs = [];
let activeTabId = null;
let nextTabId = 1;
let contextMenuEl = null;
let dragDepth = 0;
const navHistory = { items: [], index: -1 };

// ---------------------------------------------------------------------------
// Settings & display
// ---------------------------------------------------------------------------

function loadSettings() {
  try {
    return normalizeSettings(JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null'));
  } catch {
    return defaultSettings();
  }
}

function saveSettings() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(settings)); } catch { /* storage disabled */ }
}

function decompilerOpts() {
  return decompilerOptionsFromSettings(settings);
}

function applyDisplaySettings() {
  const app = $('#app');
  const root = document.documentElement;
  root.dataset.theme = settings.theme;
  root.style.setProperty('--editor-font-size', `${settings.fontSize}px`);
  root.style.setProperty('--editor-font', FONT_STACKS[settings.editorFont] || FONT_STACKS.mono);
  if (app) app.dataset.theme = settings.theme;
  updateThemeUi();
}

function updateThemeUi() {
  const btn = $('#tb-theme');
  if (btn) {
    btn.innerHTML = settings.theme === 'light' ? glyphs.moon : glyphs.sun;
    btn.title = settings.theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme';
    btn.setAttribute('aria-label', btn.title);
  }
}

function activeTabLanguage() {
  const tab = getActiveTab();
  if (tab && tab.kind === 'code') return tab.language === 'IL' ? 'IL' : 'CSharp';
  return settings.language;
}

function syncToolbarSelects() {
  const lang = $('#tb-language');
  if (lang) lang.value = activeTabLanguage();
  const ver = $('#tb-version');
  if (ver) ver.value = settings.csharpVersion;
}

// ---------------------------------------------------------------------------
// Boot screen
// ---------------------------------------------------------------------------

function updateBoot(fraction, message, detail = '') {
  const fill = $('#boot-progress-fill');
  if (fill) fill.style.width = `${Math.max(0, Math.min(100, Math.round(fraction * 100)))}%`;
  const status = $('#boot-status');
  if (status) status.textContent = message;
  const detailEl = $('#boot-detail');
  if (detailEl) detailEl.textContent = detail;
}

function showBootError(error) {
  console.error('ILSpy boot failed:', error);
  const overlay = $('#boot-overlay');
  if (!overlay) return;
  const errorEl = $('#boot-error');
  if (errorEl) {
    errorEl.hidden = false;
    errorEl.innerHTML = `<div class="boot-error-title">ILSpy could not start</div><div class="boot-error-text">${escapeHtml(cleanError(error))}</div><div class="boot-error-hint">Serve the site over HTTP(S) with WebAssembly enabled. The engine needs <code>_framework/</code>, <code>refs/net11.0.pack</code> and <code>samples/</code> next to <code>index.html</code>.</div><button type="button" class="btn btn-primary" id="boot-retry">Retry</button>`;
    errorEl.querySelector('#boot-retry')?.addEventListener('click', () => location.reload());
  }
  updateBoot(0, 'Startup failed', '');
  const bar = overlay.querySelector('.boot-progress');
  if (bar) bar.classList.add('error');
}

function finishBoot() {
  const overlay = $('#boot-overlay');
  if (!overlay) return;
  overlay.classList.add('hide');
  setTimeout(() => overlay.remove(), 520);
  requestAnimationFrame(() => codeView?.refresh());
}

async function startupLoad() {
  updateBoot(0.86, 'Loading the HelloDecompiler.dll sample…');
  try {
    const sample = engine.SAMPLES[0];
    const { fileName, bytes } = await engine.fetchSample(sample);
    updateBoot(0.94, 'Decompiling Program…');
    await nextPaint();
    const { info } = await addAssemblyBytes(fileName, bytes);
    const program = info.types.find(t => t.name === 'Program' && !t.nested)
      || info.types.find(t => (t.fullName || '').endsWith('.Program'));
    if (program) {
      const desc = { asmId: info.id, nodeKind: 'type', typeToken: program.token, type: program };
      await openDescriptor(desc, { addHistory: false, source: 'startup' });
    } else {
      await openDescriptor({ asmId: info.id, nodeKind: 'assembly' }, { addHistory: false, source: 'startup' });
    }
    updateBoot(1, 'Ready');
    setStatus(`Ready — loaded ${info.name} (${formatCount(info.types.length)} types)`);
  } catch (error) {
    console.error(error);
    toast('Could not auto-load the sample assembly: ' + cleanError(error), 'error', 5000);
    setStatus('Ready — open an assembly to begin');
  }
}

// ---------------------------------------------------------------------------
// Assemblies
// ---------------------------------------------------------------------------

async function addAssemblyBytes(fileName, bytes) {
  // Opening the same file again just selects the assembly that is already loaded.
  const lower = String(fileName || '').toLowerCase();
  const existing = tree.records.find(r => String(r.info.fileName || '').toLowerCase() === lower);
  if (existing) return { info: existing.info, record: existing, alreadyLoaded: true };
  const result = await engine.loadAssembly(fileName, bytes);
  if (!result || result.ok === false) {
    throw new Error(cleanError(result?.error || 'The file could not be loaded as a .NET assembly.'));
  }
  const info = result.assembly;
  const record = tree.addAssembly(info);
  tree.render();
  searchPane?.updateScope();
  refreshChrome();
  return { info, record, alreadyLoaded: false };
}

function updateAssemblyUi() {
  const n = tree?.records?.length || 0;
  const el = $('#status-assemblies');
  if (el) el.textContent = `${n} assembl${n === 1 ? 'y' : 'ies'}`;
}

async function loadSampleByIndex(index) {
  const sample = engine.SAMPLES[index];
  if (!sample) return;
  setStatus(`Loading ${sample.label}…`);
  toast(`Loading ${sample.label}…`, 'info', 1600);
  try {
    await nextPaint();
    const { fileName, bytes } = await engine.fetchSample(sample);
    setStatus(`Loading ${sample.label}…`);
    await nextPaint();
    const { info, alreadyLoaded } = await addAssemblyBytes(fileName, bytes);
    if (alreadyLoaded) {
      await tree.revealAssembly(info.id);
      toast(`${info.name} is already loaded.`, 'info');
      setStatus(`${info.name} is already loaded`);
      return;
    }
    toast(`Loaded ${info.name} (${formatCount(info.types.length)} types, ${formatBytes(bytes.length)})`, 'success');
    await openDescriptor({ asmId: info.id, nodeKind: 'assembly' }, { addHistory: true, source: 'sample' });
  } catch (error) {
    toast(cleanError(error), 'error', 5000);
    setStatus(`Could not load ${sample.label}`);
  }
}

async function handleFiles(fileList) {
  const files = Array.from(fileList || []);
  if (files.length === 0) return;
  let firstLoaded = null;
  for (const file of files) {
    const name = file.name || 'assembly.dll';
    if (file.size === 0) {
      toast(`${name} is empty.`, 'warning');
      continue;
    }
    if (file.size > 160 * 1024 * 1024) {
      toast(`${name} is too large (limit 160 MB).`, 'warning', 4200);
      continue;
    }
    setStatus(`Loading ${name}…`);
    await nextPaint();
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const { info, alreadyLoaded } = await addAssemblyBytes(name, bytes);
      if (alreadyLoaded) {
        toast(`${info.name} is already loaded.`, 'info');
        continue;
      }
      toast(`Loaded ${info.name} (${formatCount(info.types.length)} types, ${formatBytes(bytes.length)})`, 'success');
      if (!firstLoaded) firstLoaded = info;
    } catch (error) {
      toast(`${name}: ${cleanError(error)}`, 'error', 5500);
      setStatus(`Could not load ${name}`);
    }
  }
  if (firstLoaded) {
    await openDescriptor({ asmId: firstLoaded.id, nodeKind: 'assembly' }, { addHistory: true, source: 'file' });
  }
}

function openFilePicker() {
  const input = $('#file-input');
  if (!input) return;
  input.value = '';
  input.click();
}

function cleanupTab(tab) {
  tab.requestId = (tab.requestId || 0) + 1;
  if (tab.imageUrl) {
    try { URL.revokeObjectURL(tab.imageUrl); } catch { /* ignore */ }
    tab.imageUrl = null;
  }
}

async function closeAssembly(asmId) {
  const record = tree.getRecord(asmId);
  if (!record) return;
  try {
    await engine.removeAssembly(asmId);
  } catch (error) {
    toast(cleanError(error), 'error');
    return;
  }
  const wasActiveRemoved = tabs.some(t => t.id === activeTabId && t.asmId === asmId);
  const activeIdx = tabs.findIndex(t => t.id === activeTabId);
  const removed = tabs.filter(t => t.asmId === asmId);
  for (const t of removed) cleanupTab(t);
  tabs = tabs.filter(t => t.asmId !== asmId);
  tree.removeRecord(asmId);
  // Remove history entries for the closed assembly.
  const currentStored = navHistory.index >= 0 ? navHistory.items[navHistory.index] : null;
  const currentId = currentStored ? currentHistoryId(currentStored) : null;
  navHistory.items = navHistory.items.filter(it => it.asmId !== asmId);
  if (currentId) {
    const idx = navHistory.items.findIndex(it => currentHistoryId(it) === currentId);
    navHistory.index = idx >= 0 ? idx : Math.min(navHistory.index - 1, navHistory.items.length - 1);
  } else {
    navHistory.index = Math.min(navHistory.index, navHistory.items.length - 1);
  }
  if (navHistory.items.length === 0) navHistory.index = -1;
  searchPane?.updateScope();
  if (wasActiveRemoved) {
    const next = tabs[Math.min(Math.max(activeIdx, 0), tabs.length - 1)] || null;
    activeTabId = null;
    await activateTab(next ? next.id : null, { skipSave: true });
  } else {
    renderTabs();
    refreshChrome();
  }
  toast(`Closed ${record.info.name}`, 'info');
}

async function closeAllAssemblies() {
  if (tree.records.length === 0) return;
  try { await engine.clearAssemblies(); } catch { /* ignore */ }
  for (const t of tabs) cleanupTab(t);
  tabs = [];
  activeTabId = null;
  tree.clear();
  navHistory.items = [];
  navHistory.index = -1;
  searchPane?.updateScope();
  renderTabs();
  renderActiveTab();
  refreshChrome();
  setStatus('All assemblies closed');
}

function closeCurrentAssembly() {
  const id = getActiveTab()?.asmId ?? tree.getSelectedDescriptor()?.asmId ?? tree.records[tree.records.length - 1]?.id;
  if (id == null) { toast('No assembly is loaded.', 'info'); return; }
  closeAssembly(id);
}

// ---------------------------------------------------------------------------
// Tabs
// ---------------------------------------------------------------------------

function getActiveTab() {
  return tabs.find(t => t.id === activeTabId) || null;
}

function saveActiveCodeState() {
  const tab = getActiveTab();
  if (tab && tab.kind === 'code' && tab.codeState && !tab.loading && !tab.error) {
    tab.codeState = codeView.getState();
    tab.scrollTop = codeView.getScrollTop();
  }
}

function renderTabs() {
  const bar = $('#tabs-bar');
  if (!bar) return;
  const scrollLeft = bar.scrollLeft;
  bar.innerHTML = tabs.map(tab => `
    <div class="tab${tab.id === activeTabId ? ' active' : ''}${tab.loading ? ' loading' : ''}" role="tab" aria-selected="${tab.id === activeTabId ? 'true' : 'false'}" data-tab-id="${tab.id}" title="${escapeHtml(tab.title)}">
      <span class="tab-icon">${iconStackHtml(tab.icon || 'Class', tab.overlays || [], 16)}</span>
      <span class="tab-title">${escapeHtml(tab.title)}</span>
      ${tab.loading ? '<span class="tab-spinner" aria-hidden="true"></span>' : ''}
      <button type="button" class="tab-close" data-close-tab="${tab.id}" title="Close tab" aria-label="Close ${escapeHtml(tab.title)}">${glyphs.close}</button>
    </div>`).join('');
  bar.scrollLeft = scrollLeft;
  const activeEl = bar.querySelector('.tab.active');
  if (activeEl) activeEl.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function updateOmnibar() {
  const bar = $('#omnibar');
  const crumbsEl = $('#omnibar-crumbs');
  const actionsEl = $('#omnibar-actions');
  if (!bar || !crumbsEl || !actionsEl) return;
  const tab = getActiveTab();
  if (!tab) {
    bar.hidden = true;
    crumbsEl.innerHTML = '';
    actionsEl.innerHTML = '';
    return;
  }
  bar.hidden = false;
  const crumbs = tab.crumbs || [];
  crumbsEl.innerHTML = crumbs.map((c, i) => {
    const last = i === crumbs.length - 1;
    const sep = i > 0 ? '<span class="crumb-sep" aria-hidden="true">›</span>' : '';
    if (!last && c.descriptor) {
      return `${sep}<button type="button" class="crumb" data-crumb-index="${i}" title="${escapeHtml(c.title || c.label)}">${escapeHtml(c.label)}</button>`;
    }
    return `${sep}<span class="crumb current" title="${escapeHtml(c.title || c.label)}">${escapeHtml(c.label)}</span>`;
  }).join('');
  if (tab.kind === 'code') {
    actionsEl.innerHTML = `<span class="lang-badge" title="Decompilation language">${tab.language === 'IL' ? 'IL' : 'C#'}</span><button type="button" class="btn tiny" id="omnibar-copy" title="Copy selection or whole document">${iconHtml('Copy', 14)}<span>Copy</span></button>`;
  } else {
    actionsEl.innerHTML = '';
  }
}

function activateTab(id, { skipSave = false } = {}) {
  if (!skipSave) saveActiveCodeState();
  const tab = tabs.find(t => t.id === id) || null;
  activeTabId = tab ? tab.id : null;
  renderTabs();
  renderActiveTab();
  syncTreeSelectionFromActiveTab();
  refreshChrome();
}

function syncTreeSelectionFromActiveTab() {
  const tab = getActiveTab();
  const key = tab?.descriptor?.key;
  if (key && tree.nodeMap.has(key)) tree.selectKey(key);
}

async function loadTabContent(tab, { refresh = false } = {}) {
  if (!tab || !tabs.includes(tab)) return;
  const reqId = (tab.requestId || 0) + 1;
  tab.requestId = reqId;
  tab.loading = true;
  tab.error = null;
  const keepScroll = tab.kind === 'code' ? (refresh ? tab.scrollTop || 0 : 0) : 0;
  if (tab.kind === 'code') {
    tab.codeState = null;
    tab.docText = null;
    tab.scrollTop = keepScroll;
  } else if (tab.kind === 'metadataOverview') {
    tab.meta = null;
  } else if (tab.kind === 'metadataTable') {
    tab.dump = null;
  } else if (tab.kind === 'resource') {
    tab.resourceData = null;
    if (tab.imageUrl) {
      try { URL.revokeObjectURL(tab.imageUrl); } catch { /* ignore */ }
      tab.imageUrl = null;
    }
  }
  renderTabs();
  if (activeTabId === tab.id) renderActiveTab();
  refreshChrome();
  setStatus(`${refresh ? 'Refreshing' : 'Loading'} ${tab.title}…`);
  await nextPaint();
  if (!tabs.includes(tab) || tab.requestId !== reqId) return;
  try {
    if (tab.kind === 'code') {
      const desc = tab.descriptor;
      const target = descriptorToEngineTarget(desc);
      const start = performance.now();
      const text = await engine.decompile(tab.asmId, target.kind, target.key, tab.language, decompilerOpts());
      if (!tabs.includes(tab) || tab.requestId !== reqId) return;
      tab.docText = String(text ?? '');
      tab.codeState = codeView.createState(tab.docText, tab.language);
      tab.scrollTop = keepScroll;
      tab.loading = false;
      tab.error = null;
      const ms = Math.max(0, Math.round(performance.now() - start));
      tab.loadMs = ms;
      if (activeTabId === tab.id) {
        renderActiveTab();
        setStatus(`Decompiled ${tab.title} in ${ms} ms (${formatCount(tab.docText.length)} characters)`);
      }
    } else if (tab.kind === 'metadataOverview') {
      const meta = await engine.getMetadata(tab.asmId);
      if (!tabs.includes(tab) || tab.requestId !== reqId) return;
      if (!meta || meta.ok === false) throw new Error(meta?.error || 'Metadata could not be loaded.');
      tab.meta = meta;
      tab.loading = false;
      tab.error = null;
      if (activeTabId === tab.id) {
        renderActivePanel(tab);
        setStatus(`Loaded metadata for ${tab.fileName || tab.title}`);
      }
    } else if (tab.kind === 'metadataTable') {
      const dump = await engine.dumpMetadataTable(tab.asmId, tab.tableName);
      if (!tabs.includes(tab) || tab.requestId !== reqId) return;
      if (!dump || dump.error) throw new Error(dump?.error || `Metadata table ${tab.tableName} could not be dumped.`);
      tab.dump = dump;
      const record = tree.getRecord(tab.asmId);
      const table = record?.metadata?.tables?.find(t => t.name === tab.tableName);
      if (table) {
        tab.tableInfo = table;
        tab.title = tableLabel(table);
      }
      tab.loading = false;
      tab.error = null;
      if (activeTabId === tab.id) {
        renderActivePanel(tab);
        setStatus(`Dumped metadata table ${tab.tableName} (${formatCount(dump.rowCount ?? dump.rows?.length ?? 0)} rows)`);
      }
    } else if (tab.kind === 'resource') {
      let text = await engine.getResourceText(tab.asmId, tab.resourceToken);
      if (!tabs.includes(tab) || tab.requestId !== reqId) return;
      let isImage = /\.(png|jpe?g|gif|webp|bmp|ico)$/i.test(tab.title || '');
      let imageUrl = null;
      let extractedSize = null;
      if (isImage) {
        try {
          const bytes = await engine.extractResource(tab.asmId, tab.resourceToken);
          if (!tabs.includes(tab) || tab.requestId !== reqId) return;
          extractedSize = bytes.length;
          const copy = new Uint8Array(bytes.length);
          copy.set(bytes);
          imageUrl = URL.createObjectURL(new Blob([copy], { type: imageMimeFor(tab.title) }));
          tab.imageUrl = imageUrl;
        } catch (error) {
          isImage = false;
          text = `// Image preview failed: ${cleanError(error)}\n\n` + String(text ?? '');
        }
      }
      tab.resourceData = { text: String(text ?? ''), isImage, imageUrl, extractedSize };
      tab.loading = false;
      tab.error = null;
      if (activeTabId === tab.id) {
        renderActivePanel(tab);
        setStatus(`Loaded resource ${tab.title}${extractedSize != null ? ` (${formatBytes(extractedSize)})` : ''}`);
      }
    } else if (tab.kind === 'reference') {
      tab.loading = false;
      if (activeTabId === tab.id) renderActivePanel(tab);
    }
    if (tab.kind !== 'code' && tab.loading === false && tab.error === null) {
      // Non-code panel loaded; ensure tab strip spinner is gone.
      renderTabs();
    }
  } catch (error) {
    if (!tabs.includes(tab) || tab.requestId !== reqId) return;
    tab.loading = false;
    tab.error = cleanError(error);
    if (activeTabId === tab.id) {
      renderActiveTab();
      setStatus(`Failed to load ${tab.title}: ${tab.error}`);
    }
  } finally {
    if (tabs.includes(tab)) {
      renderTabs();
      refreshChrome();
    }
  }
}

function descriptorToEngineTarget(desc) {
  switch (desc.nodeKind) {
    case 'assembly': return { kind: 'assembly', key: '' };
    case 'namespace': return { kind: 'namespace', key: desc.ns || '' };
    case 'type': return { kind: 'type', key: String(desc.typeToken) };
    case 'member': return { kind: 'member', key: String(desc.memberToken) };
    default: throw new Error('This node cannot be decompiled.');
  }
}

function imageMimeFor(name) {
  const lower = String(name || '').toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.bmp')) return 'image/bmp';
  if (lower.endsWith('.ico')) return 'image/x-icon';
  return 'application/octet-stream';
}

function renderActiveTab() {
  const tab = getActiveTab();
  const editorHost = $('#editor-host');
  const panelHost = $('#panel-host');
  const loadingEl = $('#editor-loading');
  const emptyEl = $('#empty-state');
  updateOmnibar();
  updateStatusBar();
  refreshToolbarAndMenus();
  if (!tab) {
    editorHost.hidden = true;
    panelHost.hidden = true;
    loadingEl.hidden = true;
    emptyEl.hidden = false;
    const caret = $('#status-caret');
    if (caret) caret.textContent = '';
    return;
  }
  emptyEl.hidden = true;
  const caret = $('#status-caret');
  if (caret) caret.textContent = '';
  if (tab.kind === 'code') {
    panelHost.hidden = true;
    if (tab.loading) {
      editorHost.hidden = true;
      loadingEl.hidden = false;
      loadingEl.classList.remove('error');
      loadingEl.innerHTML = `<span class="spinner"></span><span>Decompiling ${escapeHtml(tab.title)}…</span>`;
    } else if (tab.error) {
      editorHost.hidden = true;
      loadingEl.hidden = false;
      loadingEl.classList.add('error');
      loadingEl.innerHTML = `<span class="load-error-icon">${iconHtml('Warning', 24)}</span><div class="load-error-title">Decompilation failed</div><div class="load-error-text">${escapeHtml(tab.error)}</div><button type="button" class="btn small" id="tab-retry">Retry</button>`;
      loadingEl.querySelector('#tab-retry')?.addEventListener('click', () => { saveActiveCodeState(); loadTabContent(tab, { refresh: true }); });
    } else if (tab.codeState) {
      loadingEl.hidden = true;
      editorHost.hidden = false;
      codeView.showState(tab.codeState, tab.scrollTop || 0);
      requestAnimationFrame(() => codeView.refresh());
    } else {
      editorHost.hidden = true;
      loadingEl.hidden = false;
      loadingEl.classList.remove('error');
      loadingEl.innerHTML = '<span class="spinner"></span><span>Loading…</span>';
      queueMicrotask(() => loadTabContent(tab));
    }
  } else {
    editorHost.hidden = true;
    loadingEl.hidden = true;
    panelHost.hidden = false;
    renderActivePanel(tab);
    const caret = $('#status-caret');
    if (caret) caret.textContent = '';
  }
}

function renderActivePanel(tab) {
  const host = $('#panel-host');
  if (!host) return;
  if (tab.loading) {
    host.innerHTML = `<div class="panel-center"><span class="spinner"></span><span>${escapeHtml(tab.loadingText || `Loading ${tab.title}…`)}</span></div>`;
    return;
  }
  if (tab.error) {
    host.innerHTML = `<div class="panel-center error-panel">${iconHtml('Warning', 28)}<div class="load-error-title">Could not load ${escapeHtml(tab.title)}</div><div class="load-error-text">${escapeHtml(tab.error)}</div><button type="button" class="btn small" id="panel-retry">Retry</button></div>`;
    host.querySelector('#panel-retry')?.addEventListener('click', () => loadTabContent(tab, { refresh: true }));
    return;
  }
  const record = tree.getRecord(tab.asmId);
  if (tab.kind === 'metadataOverview') {
    if (!tab.meta) {
      host.innerHTML = '<div class="panel-center"><span class="spinner"></span><span>Loading metadata…</span></div>';
      queueMicrotask(() => loadTabContent(tab));
      return;
    }
    renderMetadataOverview(host, tab.meta, record?.info || { id: tab.asmId, fileName: tab.fileName }, tab.focus, {
      onOpenTable: name => {
        openDescriptor(
          { asmId: tab.asmId, nodeKind: 'metadataTable', tableName: name },
          { addHistory: true, source: 'metadata-link' }
        ).catch(error => toast(cleanError(error), 'error'));
      }
    });
  } else if (tab.kind === 'metadataTable') {
    if (!tab.dump) {
      host.innerHTML = '<div class="panel-center"><span class="spinner"></span><span>Dumping table…</span></div>';
      queueMicrotask(() => loadTabContent(tab));
      return;
    }
    renderMetadataTable(host, tab.dump, tab.tableInfo, { toast });
  } else if (tab.kind === 'reference') {
    const ref = tab.reference || record?.references.find(r => r.index === tab.referenceIndex) || { name: tab.title, resolved: false };
    renderReferenceInfo(host, record?.info, ref, {
      isLoaded: name => tree.records.some(r => (r.info.name || '').toLowerCase() === String(name || '').toLowerCase()),
      onOpenLoaded: name => openLoadedAssemblyByName(name),
      toast
    });
  } else if (tab.kind === 'resource') {
    renderResourcePanel(host, tab, record);
  }
}

function renderResourcePanel(host, tab, record) {
  const data = tab.resourceData;
  if (!data) {
    host.innerHTML = '<div class="panel-center"><span class="spinner"></span><span>Reading resource…</span></div>';
    queueMicrotask(() => loadTabContent(tab));
    return;
  }
  const asmName = record?.info?.fileName || tab.fileName || '';
  const resType = tab.resource?.type || 'Embedded';
  const size = data.extractedSize ?? tab.resourceSize ?? tab.resource?.size ?? null;
  const isImage = data.isImage && data.imageUrl;
  host.innerHTML = `
    <div class="info-panel resource-panel">
      <div class="info-header">
        ${iconStackHtml(tab.icon || 'Resource', [], 24)}
        <div class="growth">
          <div class="info-title">${escapeHtml(tab.title)}</div>
          <div class="info-subtitle">${escapeHtml(asmName)} • ${escapeHtml(resType)}${size != null ? ' • ' + formatBytes(size) : ''}</div>
        </div>
        <div class="panel-toolbar inline">
          <button type="button" class="btn small" id="resource-extract">Extract…</button>
          ${isImage ? '' : '<button type="button" class="btn small" id="resource-copy">Copy text</button>'}
        </div>
      </div>
      <div class="resource-body">
        ${isImage
          ? `<div class="resource-image-wrap"><img id="resource-image" src="${data.imageUrl}" alt="${escapeHtml(tab.title)}"></div><div class="resource-image-note" id="resource-image-note">Embedded image resource • ${formatBytes(data.extractedSize || 0)}</div>`
          : `<pre class="resource-text" tabindex="0">${escapeHtml(data.text || '')}</pre>`}
      </div>
    </div>`;

  host.querySelector('#resource-extract')?.addEventListener('click', async () => {
    try {
      const bytes = await engine.extractResource(tab.asmId, tab.resourceToken);
      const fileName = sanitizeFilename(tab.title || 'resource', 'resource');
      downloadBytes(bytes, fileName, 'application/octet-stream');
      toast(`Extracted ${fileName} (${formatBytes(bytes.length)})`, 'success');
    } catch (error) {
      toast(cleanError(error), 'error', 5000);
    }
  });
  host.querySelector('#resource-copy')?.addEventListener('click', async () => {
    const ok = await copyText(data.text || '');
    toast(ok ? 'Copied resource text' : 'Copy failed', ok ? 'info' : 'error');
  });
  const img = host.querySelector('#resource-image');
  img?.addEventListener('error', () => {
    const wrap = host.querySelector('.resource-image-wrap');
    const note = host.querySelector('#resource-image-note');
    if (wrap) wrap.innerHTML = '<div class="resource-image-error">This image could not be previewed in the browser. Use Extract to save the original bytes.</div>';
    if (note) note.textContent = 'Image preview unavailable';
  });
}

function buildCrumbsForType(record, type, asmDesc) {
  const chain = [];
  const guard = new Set();
  let cur = type;
  while (cur && !guard.has(cur.token)) {
    guard.add(cur.token);
    chain.unshift(cur);
    if (cur.nested && cur.declaringToken && record.typeByToken.has(cur.declaringToken)) {
      cur = record.typeByToken.get(cur.declaringToken);
    } else {
      break;
    }
  }
  const info = record.info;
  const crumbs = [{ label: info.name || info.fileName, descriptor: asmDesc }];
  const ns = type.ns || '';
  crumbs.push({
    label: ns || '-',
    descriptor: { asmId: record.id, nodeKind: 'namespace', ns, key: keyFor.namespace(record.id, ns) }
  });
  for (const t of chain) {
    crumbs.push({
      label: t.label || t.name,
      title: t.fullName || t.name,
      descriptor: { asmId: record.id, nodeKind: 'type', typeToken: t.token, type: t, key: keyFor.type(record.id, t.token) }
    });
  }
  return crumbs;
}

function buildCodeTabSpec(record, desc, language) {
  const id = record.id;
  const info = record.info;
  const asmDesc = { asmId: id, nodeKind: 'assembly', key: keyFor.assembly(id) };
  let title, icon, overlays, crumbs, compileKind, compileKey, descriptor;
  if (desc.nodeKind === 'assembly') {
    title = info.name || info.fileName || 'Assembly';
    icon = 'Assembly';
    overlays = [];
    crumbs = [{ label: title }];
    compileKind = 'assembly';
    compileKey = '';
    descriptor = { asmId: id, nodeKind: 'assembly', key: keyFor.assembly(id) };
  } else if (desc.nodeKind === 'namespace') {
    const ns = desc.ns || '';
    title = ns || '-';
    icon = 'Namespace';
    overlays = [];
    crumbs = [
      { label: info.name || info.fileName, descriptor: asmDesc },
      { label: title, title: ns ? `Namespace ${ns}` : 'Global namespace' }
    ];
    compileKind = 'namespace';
    compileKey = ns;
    descriptor = { asmId: id, nodeKind: 'namespace', ns, key: keyFor.namespace(id, ns) };
  } else if (desc.nodeKind === 'type') {
    const type = desc.type || record.typeByToken.get(desc.typeToken);
    if (!type) throw new Error('The selected type is no longer available.');
    title = type.label || type.name || '(type)';
    icon = type.icon || 'Class';
    overlays = type.overlays || [];
    crumbs = buildCrumbsForType(record, type, asmDesc);
    compileKind = 'type';
    compileKey = String(type.token);
    descriptor = { asmId: id, nodeKind: 'type', typeToken: type.token, type, key: keyFor.type(id, type.token) };
  } else if (desc.nodeKind === 'member') {
    const type = desc.type || record.typeByToken.get(desc.typeToken);
    let member = desc.member;
    if (!member) {
      member = (record.members.get(desc.typeToken) || []).find(m => m.token === desc.memberToken);
    }
    if (!member && desc.label) {
      member = { token: desc.memberToken, label: desc.label, name: desc.label, icon: 'Method', overlays: [] };
    }
    if (!type || !member) throw new Error('The selected member is no longer available.');
    title = member.label || member.name || '(member)';
    icon = member.icon || 'Method';
    overlays = member.overlays || [];
    const typeCrumbs = buildCrumbsForType(record, type, asmDesc);
    crumbs = [
      ...typeCrumbs,
      { label: title, title: member.label || member.name || '' }
    ];
    compileKind = 'member';
    compileKey = String(member.token);
    descriptor = { asmId: id, nodeKind: 'member', typeToken: type.token, memberToken: member.token, member, type, key: keyFor.member(id, member.token), label: title };
  } else {
    throw new Error('Unsupported code node.');
  }
  const contentKey = `code:${id}:${compileKind}:${compileKey}:${language}`;
  return {
    contentKey, title, icon, overlays, kind: 'code', asmId: id, descriptor, crumbs,
    language, compileKind, compileKey
  };
}

async function openCodeTab(record, desc, languageOverride = null) {
  const language = languageOverride || settings.language;
  const spec = buildCodeTabSpec(record, desc, language);
  const existing = tabs.find(t => t.contentKey === spec.contentKey);
  if (existing) {
    await activateTab(existing.id);
    return existing;
  }
  const tab = {
    id: nextTabId++, ...spec, loading: true, error: null, codeState: null,
    scrollTop: 0, docText: null, requestId: 0
  };
  tabs.push(tab);
  activateTab(tab.id);
  await loadTabContent(tab);
  return tab;
}

function metadataTabVisual(record, desc, tableName, table) {
  const id = record.id;
  const info = record.info;
  const asmDesc = { asmId: id, nodeKind: 'assembly', key: keyFor.assembly(id) };
  const metaCrumb = { label: 'Metadata' };
  if (desc.kindType === 'table') {
    const label = table ? tableLabel(table) : (desc.tabTitle || tableName);
    return {
      title: label,
      icon: 'MetadataTable',
      crumbs: [
        { label: info.name || info.fileName, descriptor: asmDesc },
        metaCrumb,
        { label: 'Tables' },
        { label, title: label }
      ]
    };
  }
  const title = focusLabel(desc.focus);
  let icon = 'Header';
  const extraCrumbs = [];
  if (desc.focus.nodeKind === 'heap') {
    icon = 'Heap';
  } else if (desc.focus.nodeKind === 'debugEntry') {
    icon = 'MetadataTable';
    extraCrumbs.push({ label: 'Debug Directory' });
  } else if (desc.focus.nodeKind === 'debugFolder') {
    icon = 'ListFolder';
  } else if (desc.focus.nodeKind === 'header') {
    const header = HEADER_ROWS.find(h => h.name === desc.focus.header);
    icon = header?.icon || 'Header';
  }
  return {
    title,
    icon,
    crumbs: [
      { label: info.name || info.fileName, descriptor: asmDesc },
      metaCrumb,
      ...extraCrumbs,
      { label: title, title }
    ]
  };
}

async function openMetadataTable(record, tableName, descOverride = null, overrideOptions = {}) {
  const id = record.id;
  const table = record.metadata?.tables?.find(t => t.name === tableName) || descOverride?.table || null;
  const label = table ? tableLabel(table) : (descOverride?.tabTitle || tableName);
  const contentKey = `meta:${id}:table:${tableName}`;
  const existing = tabs.find(t => t.contentKey === contentKey);
  if (existing) { await activateTab(existing.id); return existing; }
  const spec = metadataTabVisual(record, {
    kindType: 'table', tabTitle: label, tableName
  }, tableName, table);
  const descriptor = {
    asmId: id, nodeKind: 'metadataTable', tableName,
    table: table || undefined, tabTitle: label,
    key: keyFor.table(id, tableName)
  };
  const tab = {
    id: nextTabId++, contentKey, title: spec.title, icon: spec.icon, overlays: [],
    kind: 'metadataTable', asmId: id, descriptor, crumbs: spec.crumbs,
    tableName, tableInfo: table, loading: true, error: null, dump: null,
    fileName: record.info.fileName, requestId: 0
  };
  tabs.push(tab);
  activateTab(tab.id);
  await loadTabContent(tab);
  if (!tabs.includes(tab)) return tab;
  return tab;
}

async function openMetadataOverviewTab(record, desc, focus, focusKey) {
  const id = record.id;
  const contentKey = `meta:${id}:${focusKey}`;
  const existing = tabs.find(t => t.contentKey === contentKey);
  if (existing) { await activateTab(existing.id); return existing; }
  const spec = metadataTabVisual(record, { kindType: 'overview', focus }, null, null);
  const descriptor = { ...serializeDescriptor({ ...desc, asmId: id }), asmId: id, key: desc.key || keyFor.assembly(id) };
  const tab = {
    id: nextTabId++, contentKey, title: spec.title, icon: spec.icon, overlays: [],
    kind: 'metadataOverview', asmId: id, descriptor, crumbs: spec.crumbs, focus,
    loading: true, error: null, meta: null, fileName: record.info.fileName, requestId: 0
  };
  tabs.push(tab);
  activateTab(tab.id);
  await loadTabContent(tab);
  return tab;
}

async function openResourceTab(record, desc, resource) {
  const id = record.id;
  const token = resource.token;
  const contentKey = `res:${id}:${token}`;
  const existing = tabs.find(t => t.contentKey === contentKey);
  if (existing) { await activateTab(existing.id); return existing; }
  const info = record.info;
  const asmDesc = { asmId: id, nodeKind: 'assembly', key: keyFor.assembly(id) };
  const title = resource.name || '(unnamed resource)';
  const descriptor = {
    asmId: id, nodeKind: 'resource', resourceToken: token, resource,
    key: keyFor.resource(id, token), label: title
  };
  const tab = {
    id: nextTabId++, contentKey, title, icon: resource.icon || 'Resource', overlays: [],
    kind: 'resource', asmId: id, descriptor, resource, resourceToken: token,
    resourceSize: resource.size, loading: true, error: null, resourceData: null,
    fileName: info.fileName,
    crumbs: [
      { label: info.name || info.fileName, descriptor: asmDesc },
      { label: 'Resources' },
      { label: title, title }
    ],
    requestId: 0
  };
  tabs.push(tab);
  activateTab(tab.id);
  await loadTabContent(tab);
  return tab;
}

async function openReferenceTab(record, desc, index) {
  const id = record.id;
  const reference = desc.reference || record.references.find(r => r.index === index) || record.references[index];
  if (!reference) throw new Error('The assembly reference is no longer available.');
  const contentKey = `ref:${id}:${index}`;
  const existing = tabs.find(t => t.contentKey === contentKey);
  if (existing) { await activateTab(existing.id); return existing; }
  const info = record.info;
  const asmDesc = { asmId: id, nodeKind: 'assembly', key: keyFor.assembly(id) };
  const title = reference.name || reference.fullName || 'Reference';
  const resolved = !!reference.resolved;
  const descriptor = {
    asmId: id, nodeKind: 'reference', referenceIndex: index, reference,
    key: keyFor.reference(id, index), label: title
  };
  const tab = {
    id: nextTabId++, contentKey, title,
    icon: resolved ? 'Assembly' : 'AssemblyWarning',
    overlays: resolved ? ['Reference'] : [],
    kind: 'reference', asmId: id, descriptor, referenceIndex: index, reference,
    loading: false, error: null,
    crumbs: [
      { label: info.name || info.fileName, descriptor: asmDesc },
      { label: 'References' },
      { label: title, title: reference.fullName || title }
    ],
    requestId: 0
  };
  tabs.push(tab);
  activateTab(tab.id);
  return tab;
}

function openLoadedAssemblyByName(name) {
  const record = tree.records.find(r => (r.info.name || '').toLowerCase() === String(name || '').toLowerCase());
  if (!record) { toast(`${name} is not loaded in the workspace.`, 'warning'); return; }
  openDescriptor({ asmId: record.id, nodeKind: 'assembly' }, { addHistory: true, source: 'reference' }).catch(error => toast(cleanError(error), 'error'));
}

// ---------------------------------------------------------------------------
// Node navigation & history
// ---------------------------------------------------------------------------

function serializeDescriptor(desc) {
  return {
    asmId: desc.asmId,
    nodeKind: desc.nodeKind,
    key: desc.key,
    typeToken: desc.typeToken,
    memberToken: desc.memberToken,
    ns: desc.ns,
    resourceToken: desc.resourceToken,
    referenceIndex: desc.referenceIndex ?? desc.reference?.index,
    tableName: desc.tableName,
    tabTitle: desc.tabTitle,
    header: desc.header,
    heap: desc.heap,
    heapLabel: desc.heapLabel,
    index: desc.index,
    label: desc.label,
    entry: desc.entry ? { type: desc.entry.type, dataSize: desc.entry.dataSize } : undefined
  };
}

function currentHistoryId(desc) {
  if (!desc) return '';
  return [
    desc.asmId, desc.nodeKind,
    desc.key || desc.typeToken || desc.memberToken || desc.tableName ||
    desc.header || desc.heap || desc.index || desc.ns || ''
  ].join('|');
}

function pushNavHistory(desc) {
  if (!desc) return;
  const stored = serializeDescriptor(desc);
  const id = currentHistoryId(stored);
  if (navHistory.index >= 0) {
    const current = navHistory.items[navHistory.index];
    if (current && currentHistoryId(current) === id) return;
  }
  navHistory.items = navHistory.items.slice(0, navHistory.index + 1);
  navHistory.items.push(stored);
  if (navHistory.items.length > 120) navHistory.items.shift();
  navHistory.index = navHistory.items.length - 1;
  updateNavUi();
}

function updateNavUi() {
  const back = $('#tb-back');
  const fwd = $('#tb-forward');
  if (back) back.disabled = navHistory.index <= 0;
  if (fwd) fwd.disabled = navHistory.index >= navHistory.items.length - 1;
}

async function resolveStoredDescriptor(stored) {
  const record = tree.getRecord(stored.asmId);
  if (!record) return null;
  const id = stored.asmId;
  switch (stored.nodeKind) {
    case 'assembly':
      return { asmId: id, nodeKind: 'assembly', key: keyFor.assembly(id) };
    case 'namespace': {
      const ns = stored.ns ?? '';
      return { asmId: id, nodeKind: 'namespace', ns, key: keyFor.namespace(id, ns) };
    }
    case 'type': {
      const type = record.typeByToken.get(stored.typeToken);
      if (!type) return null;
      return { asmId: id, nodeKind: 'type', typeToken: type.token, type, key: keyFor.type(id, type.token) };
    }
    case 'member': {
      const type = record.typeByToken.get(stored.typeToken);
      if (!type) return null;
      if (!record.membersLoaded.has(type.token) && !record.membersLoading.has(type.token)) {
        await tree.ensureMembers(record, type.token);
      }
      let member = (record.members.get(type.token) || []).find(m => m.token === stored.memberToken);
      if (!member) {
        // The member might have been an accessor or not listed; fall back to its type.
        return { asmId: id, nodeKind: 'type', typeToken: type.token, type, key: keyFor.type(id, type.token) };
      }
      return { asmId: id, nodeKind: 'member', typeToken: type.token, type, memberToken: member.token, member, key: keyFor.member(id, member.token) };
    }
    case 'reference': {
      const index = stored.referenceIndex ?? 0;
      const reference = record.references.find(r => r.index === index) || record.references[index] || { name: stored.label || 'Reference', index, resolved: false };
      return { asmId: id, nodeKind: 'reference', referenceIndex: index, reference, key: keyFor.reference(id, index), label: reference.name || stored.label };
    }
    case 'resource': {
      const token = stored.resourceToken;
      const resource = record.resources.find(r => r.token === token)
        || { token, name: stored.label || 'Resource', icon: 'Resource', size: 0, type: 'Embedded' };
      return { asmId: id, nodeKind: 'resource', resourceToken: token, resource, key: keyFor.resource(id, token), label: resource.name };
    }
    case 'metadataTable': {
      const table = record.metadata?.tables?.find(t => t.name === stored.tableName);
      return {
        asmId: id, nodeKind: 'metadataTable', tableName: stored.tableName, table,
        tabTitle: table ? tableLabel(table) : (stored.tabTitle || stored.label || stored.tableName),
        key: keyFor.table(id, stored.tableName)
      };
    }
    case 'header':
      return { asmId: id, nodeKind: 'header', header: stored.header, label: stored.label, key: keyFor.header(id, stored.header) };
    case 'heap':
      return { asmId: id, nodeKind: 'heap', heap: stored.heap, heapLabel: stored.heapLabel, key: keyFor.heap(id, stored.heap) };
    case 'debugFolder':
      return { asmId: id, nodeKind: 'debugFolder', key: keyFor.debugFolder(id) };
    case 'debugEntry': {
      const entries = record.metadata?.pe?.debugDirectory || [];
      const index = stored.index ?? 0;
      const entry = entries[index] || { type: stored.entry?.type || stored.label || 'Entry', dataSize: stored.entry?.dataSize || 0 };
      return { asmId: id, nodeKind: 'debugEntry', index, entry, key: keyFor.debugEntry(id, index), label: stored.label };
    }
    default:
      return null;
  }
}

async function openDescriptor(desc, { addHistory = true, source = 'tree', languageOverride = null } = {}) {
  if (!desc) return;
  const record = tree.getRecord(desc.asmId);
  if (!record) {
    toast('The assembly for this node is no longer loaded.', 'warning');
    return;
  }
  const recordWithId = { ...desc, asmId: desc.asmId };
  if (addHistory && source !== 'history') pushNavHistory(recordWithId);
  switch (desc.nodeKind) {
    case 'assembly': {
      await tree.revealAssembly(desc.asmId);
      const d = { asmId: desc.asmId, nodeKind: 'assembly', key: keyFor.assembly(desc.asmId) };
      await openCodeTab(record, d, languageOverride);
      break;
    }
    case 'namespace': {
      const ns = desc.ns || '';
      await tree.revealNamespace(desc.asmId, ns);
      const d = { asmId: desc.asmId, nodeKind: 'namespace', ns, key: keyFor.namespace(desc.asmId, ns) };
      await openCodeTab(record, d, languageOverride);
      break;
    }
    case 'type': {
      const type = record.typeByToken.get(desc.typeToken) || desc.type;
      if (!type) { toast('The selected type could not be found.', 'warning'); return; }
      await tree.revealType(desc.asmId, type.token);
      const d = { asmId: desc.asmId, nodeKind: 'type', typeToken: type.token, type, key: keyFor.type(desc.asmId, type.token) };
      await openCodeTab(record, d, languageOverride);
      break;
    }
    case 'member': {
      const type = record.typeByToken.get(desc.typeToken);
      if (!type) { toast('The declaring type could not be found.', 'warning'); return; }
      const found = await tree.revealMember(desc.asmId, desc.typeToken, desc.memberToken);
      const loaded = (record.members.get(desc.typeToken) || []).find(m => m.token === desc.memberToken);
      const member = loaded || desc.member;
      const d = { asmId: desc.asmId, nodeKind: 'member', typeToken: desc.typeToken, type, memberToken: desc.memberToken, member, key: keyFor.member(desc.asmId, desc.memberToken) };
      if (!found) {
        if (!member) { toast('The selected member could not be found.', 'warning'); return; }
        // If reveal couldn't locate the member in the tree (unusual), still decompile it.
      }
      await openCodeTab(record, d, languageOverride);
      break;
    }
    case 'reference': {
      const index = desc.referenceIndex ?? desc.reference?.index ?? 0;
      await tree.revealReference(desc.asmId, index);
      await openReferenceTab(record, desc, index);
      break;
    }
    case 'resource': {
      const token = desc.resourceToken ?? desc.resource?.token;
      const resource = desc.resource || record.resources.find(r => r.token === token);
      if (!resource) { toast('The resource could not be found.', 'warning'); return; }
      await tree.revealResource(desc.asmId, token);
      await openResourceTab(record, { ...desc, asmId: desc.asmId, resourceToken: token, resource }, resource);
      break;
    }
    case 'metadataTable': {
      const tableName = desc.tableName || desc.table?.name;
      if (!tableName) return;
      const table = record.metadata?.tables?.find(t => t.name === tableName) || desc.table || null;
      await tree.revealMetadataTable(desc.asmId, tableName);
      await openMetadataTable(record, tableName, { table, tabTitle: table ? tableLabel(table) : desc.tabTitle });
      break;
    }
    case 'header': {
      const label = desc.label || HEADER_ROWS.find(h => h.name === desc.header)?.label || 'Header';
      await tree.revealMetadataHeader(desc.asmId, desc.header);
      await openMetadataOverviewTab(record, { ...desc, asmId: desc.asmId, nodeKind: 'header', header: desc.header, label }, { nodeKind: 'header', header: desc.header, label }, `hdr:${desc.header}`);
      break;
    }
    case 'heap': {
      const heapLabel = desc.heapLabel || HEAP_LABELS[desc.heap] || 'Heap';
      await tree.revealHeap(desc.asmId, desc.heap);
      await openMetadataOverviewTab(record, { ...desc, asmId: desc.asmId, nodeKind: 'heap', heap: desc.heap, heapLabel }, { nodeKind: 'heap', heap: desc.heap, heapLabel }, `heap:${desc.heap}`);
      break;
    }
    case 'debugFolder': {
      record.expanded.add(keyFor.assembly(desc.asmId));
      record.expanded.add(keyFor.metadataFolder(desc.asmId));
      record.expanded.add(keyFor.debugFolder(desc.asmId));
      tree.selectedKey = keyFor.debugFolder(desc.asmId);
      tree.render();
      await openMetadataOverviewTab(record, { ...desc, asmId: desc.asmId, nodeKind: 'debugFolder' }, { nodeKind: 'debugFolder' }, 'debug');
      break;
    }
    case 'debugEntry': {
      const index = desc.index ?? 0;
      await tree.revealDebugEntry(desc.asmId, index);
      const entry = record.metadata?.pe?.debugDirectory?.[index] || desc.entry || { type: 'Entry', dataSize: 0 };
      await openMetadataOverviewTab(
        record,
        { ...desc, asmId: desc.asmId, nodeKind: 'debugEntry', index, entry },
        { nodeKind: 'debugEntry', index, entry },
        `dbg:${index}`
      );
      break;
    }
    default:
      break;
  }
}

async function navigateHistory(delta) {
  let idx = navHistory.index + delta;
  while (idx >= 0 && idx < navHistory.items.length) {
    const stored = navHistory.items[idx];
    const desc = await resolveStoredDescriptor(stored);
    if (desc) {
      navHistory.index = idx;
      updateNavUi();
      await openDescriptor(desc, { addHistory: false, source: 'history' });
      return;
    }
    idx += delta;
  }
  updateNavUi();
}

function descriptorFromSearchResult(r) {
  const record = tree.getRecord(r.asmId);
  if (!record) return null;
  const kind = r.resultKind || r.kind;
  if (kind === 'type') {
    const type = record.typeByToken.get(r.token);
    return { asmId: r.asmId, nodeKind: 'type', typeToken: r.token, type, key: keyFor.type(r.asmId, r.token) };
  }
  if (kind === 'member' || ['method', 'field', 'property', 'event'].includes(kind)) {
    if (!r.typeToken) return null;
    return {
      asmId: r.asmId, nodeKind: 'member', typeToken: r.typeToken, memberToken: r.token,
      member: {
        token: r.token, name: r.name, label: r.label, kind: r.kind,
        icon: r.icon, overlays: r.overlays || []
      },
      key: keyFor.member(r.asmId, r.token), label: r.label
    };
  }
  if (kind === 'namespace') {
    const ns = r.ns ?? r.name ?? '';
    return { asmId: r.asmId, nodeKind: 'namespace', ns, key: keyFor.namespace(r.asmId, ns) };
  }
  if (kind === 'resource') {
    const resource = record.resources.find(x => x.token === r.token)
      || { token: r.token, name: r.name || r.label || 'Resource', icon: r.icon || 'Resource', size: 0, type: 'Embedded' };
    return { asmId: r.asmId, nodeKind: 'resource', resourceToken: resource.token, resource, key: keyFor.resource(r.asmId, resource.token) };
  }
  if (kind === 'assembly') {
    return { asmId: r.asmId, nodeKind: 'assembly', key: keyFor.assembly(r.asmId) };
  }
  return null;
}

async function revealSearchResult(result) {
  const desc = descriptorFromSearchResult(result);
  if (!desc) {
    toast('This search result could not be found in the loaded workspace.', 'warning');
    return;
  }
  try {
    await openDescriptor(desc, { addHistory: true, source: 'search' });
  } catch (error) {
    toast(cleanError(error), 'error');
  }
}

// ---------------------------------------------------------------------------
// Tabs actions
// ---------------------------------------------------------------------------

function closeTab(id) {
  const idx = tabs.findIndex(t => t.id === id);
  if (idx < 0) return;
  const wasActive = activeTabId === id;
  if (wasActive) saveActiveCodeState();
  cleanupTab(tabs[idx]);
  tabs.splice(idx, 1);
  if (wasActive) {
    const next = tabs[Math.min(idx, tabs.length - 1)] || null;
    activeTabId = null;
    activateTab(next ? next.id : null, { skipSave: true });
  } else {
    renderTabs();
    refreshChrome();
  }
}

function closeActiveTab() {
  if (activeTabId == null) return;
  closeTab(activeTabId);
}

function closeAllTabs() {
  if (tabs.length === 0) return;
  for (const t of tabs) cleanupTab(t);
  tabs = [];
  activeTabId = null;
  renderTabs();
  renderActiveTab();
  refreshChrome();
}

function cycleTabs(delta) {
  if (tabs.length === 0) return;
  const idx = tabs.findIndex(t => t.id === activeTabId);
  const next = ((idx < 0 ? 0 : idx + delta) % tabs.length + tabs.length) % tabs.length;
  activateTab(tabs[next].id);
}

async function refreshActiveTab() {
  const tab = getActiveTab();
  if (!tab) { setStatus('No active tab to refresh.'); return; }
  if (tab.kind === 'reference') {
    renderActivePanel(tab);
    setStatus(`Refreshed ${tab.title}`);
    return;
  }
  saveActiveCodeState();
  await loadTabContent(tab, { refresh: true });
}

async function copyActiveCode() {
  const tab = getActiveTab();
  if (!tab || tab.kind !== 'code' || !tab.codeState) { toast('No decompiled code is active.', 'info'); return; }
  const count = await codeView.copyAllOrSelection();
  toast(count > 0 ? `Copied ${formatCount(count)} characters` : 'Nothing to copy', count > 0 ? 'info' : 'warning');
}

// ---------------------------------------------------------------------------
// Language, options, theme, fonts
// ---------------------------------------------------------------------------

async function setLanguage(lang) {
  if (lang !== 'CSharp' && lang !== 'IL') return;
  const tab = getActiveTab();
  const settingsChanged = settings.language !== lang;
  const tabNeedsChange = !!(tab && tab.kind === 'code' && tab.language !== lang);
  if (!settingsChanged && !tabNeedsChange) {
    syncToolbarSelects();
    return;
  }
  if (settingsChanged) {
    settings.language = lang;
    saveSettings();
    applyCheckStates();
    setStatus(`Language set to ${lang === 'IL' ? 'IL' : 'C#'}`);
  }
  if (tab && tab.kind === 'code') {
    const record = tree.getRecord(tab.asmId);
    const desc = tab.descriptor;
    if (record && desc) {
      saveActiveCodeState();
      try {
        const spec = buildCodeTabSpec(record, desc, lang);
        const existing = tabs.find(t => t.contentKey === spec.contentKey && t.id !== tab.id);
        if (existing) {
          await activateTab(existing.id);
        } else {
          tab.language = lang;
          tab.contentKey = spec.contentKey;
          tab.compileKind = spec.compileKind;
          tab.compileKey = spec.compileKey;
          tab.descriptor = spec.descriptor;
          tab.crumbs = spec.crumbs;
          await loadTabContent(tab, { refresh: true });
        }
      } catch (error) {
        toast(cleanError(error), 'error');
      }
    }
  }
  syncToolbarSelects();
  refreshChrome();
}

async function setCSharpVersion(value) {
  if (!CSHARP_VERSIONS.some(v => v.value === value) || settings.csharpVersion === value) {
    syncToolbarSelects();
    return;
  }
  settings.csharpVersion = value;
  saveSettings();
  syncToolbarSelects();
  const label = CSHARP_VERSIONS.find(v => v.value === value)?.label || value;
  setStatus(`C# version set to ${label}`);
  const tab = getActiveTab();
  if (tab && tab.kind === 'code' && tab.language === 'CSharp') {
    saveActiveCodeState();
    await loadTabContent(tab, { refresh: true });
  }
  refreshChrome();
}

async function applyNewSettings(next) {
  const old = settings;
  settings = normalizeSettings(next);
  saveSettings();
  applyDisplaySettings();
  applyCheckStates();
  codeView.setWordWrap(settings.wordWrap);
  syncToolbarSelects();
  const decompChanged = old.csharpVersion !== settings.csharpVersion ||
    JSON.stringify(old.decompiler) !== JSON.stringify(settings.decompiler);
  refreshChrome();
  setStatus('Options updated');
  toast('Settings applied', 'success');
  if (decompChanged) {
    const tab = getActiveTab();
    if (tab && ((tab.kind === 'code' && tab.language === 'CSharp') || tab.kind === 'metadataOverview' || tab.kind === 'metadataTable')) {
      saveActiveCodeState();
      await loadTabContent(tab, { refresh: true });
    }
  }
}

function setTheme(theme) {
  if (theme !== 'light' && theme !== 'dark') return;
  settings.theme = theme;
  saveSettings();
  applyDisplaySettings();
  applyCheckStates();
  refreshChrome();
  codeView?.refresh();
  setStatus(`Theme: ${theme === 'dark' ? 'Dark' : 'Light'}`);
}

function setFontSize(size) {
  const next = Math.max(9, Math.min(28, Math.round(Number(size) || 13)));
  settings.fontSize = next;
  saveSettings();
  document.documentElement.style.setProperty('--editor-font-size', `${next}px`);
  codeView?.refresh();
  setStatus(`Editor font size: ${next}px`);
}

function adjustFontSize(delta) {
  setFontSize(settings.fontSize + delta);
}

function toggleWordWrap() {
  settings.wordWrap = !settings.wordWrap;
  saveSettings();
  codeView?.setWordWrap(settings.wordWrap);
  applyCheckStates();
  refreshChrome();
  setStatus(`Word wrap ${settings.wordWrap ? 'enabled' : 'disabled'}`);
}

function collapseAll() {
  tree?.collapseAll();
  setStatus('Collapsed all tree nodes');
}

function openExportDialogForActive(asmIdOverride = null) {
  if (tree.records.length === 0) { toast('Load an assembly before exporting a project.', 'warning'); return; }
  const assemblies = tree.records.map(r => ({ id: r.id, name: r.info.name, fileName: r.info.fileName }));
  const defaultAsmId = asmIdOverride
    ?? getActiveTab()?.asmId
    ?? tree.getSelectedDescriptor()?.asmId
    ?? assemblies[assemblies.length - 1]?.id;
  openExportDialog({
    assemblies,
    defaultAsmId,
    settings: normalizeSettings(settings),
    onExport: async (asmId, options) => {
      const record = tree.getRecord(asmId);
      setStatus(`Exporting ${record?.info?.name || 'assembly'} to a C# project…`);
      const bytes = await engine.exportProject(asmId, options);
      setStatus(`Exported ${record?.info?.name || 'assembly'} (${formatBytes(bytes.length)} ZIP)`);
      return { bytes, fileName: record?.info?.name || 'Project' };
    }
  });
}

// ---------------------------------------------------------------------------
// Menus, toolbar, chrome
// ---------------------------------------------------------------------------

function closeMenus() {
  for (const menu of $$('#menu-bar .menu.open')) {
    menu.classList.remove('open');
    menu.querySelector('.menu-button')?.setAttribute('aria-expanded', 'false');
  }
}

function applyCheckStates() {
  const set = (key, on) => {
    const el = document.querySelector(`#menu-bar [data-check="${key}"]`);
    if (el) el.innerHTML = on ? glyphs.check : '';
  };
  const effectiveLang = activeTabLanguage();
  set('theme-light', settings.theme === 'light');
  set('theme-dark', settings.theme === 'dark');
  set('lang-csharp', effectiveLang === 'CSharp');
  set('lang-il', effectiveLang === 'IL');
  set('word-wrap', settings.wordWrap);
  set('search-visible', searchPane?.isVisible());
}

function updateToolbarState() {
  const hasAssemblies = tree.records.length > 0;
  const active = getActiveTab();
  const exportBtn = $('#tb-export');
  if (exportBtn) exportBtn.disabled = !hasAssemblies;
  const refreshBtn = $('#tb-refresh');
  if (refreshBtn) refreshBtn.disabled = !active;
  const collapseBtn = $('#tb-collapse');
  if (collapseBtn) collapseBtn.disabled = !hasAssemblies;
  const searchBtn = $('#tb-search');
  if (searchBtn) {
    const visible = searchPane?.isVisible();
    searchBtn.classList.toggle('active', !!visible);
    searchBtn.setAttribute('aria-pressed', visible ? 'true' : 'false');
  }
  const verSelect = $('#tb-version');
  if (verSelect) verSelect.disabled = !!(active && active.kind === 'code' && active.language === 'IL');
  updateNavUi();
}

function updateMenus() {
  applyCheckStates();
  const hasAssemblies = tree.records.length > 0;
  const active = getActiveTab();
  for (const item of $$('#menu-bar .menu-item')) {
    const need = item.dataset.needs;
    if (!need) continue;
    let disabled = false;
    if (need === 'assemblies') disabled = !hasAssemblies;
    else if (need === 'active-tab') disabled = !active;
    else if (need === 'code-tab') disabled = !active || active.kind !== 'code';
    item.disabled = disabled;
  }
}

function refreshToolbarAndMenus() {
  updateToolbarState();
  updateMenus();
}

function updateStatusBar() {
  updateAssemblyUi();
  const info = engine.getAppInfo();
  const engineEl = $('#status-engine');
  if (engineEl) engineEl.textContent = info
    ? `ILSpy ${info.version} Web • .NET ${info.runtimeVersion} WASM`
    : 'ILSpy Web';
  const langEl = $('#status-language');
  if (langEl) {
    const tab = getActiveTab();
    let label = settings.language === 'IL' ? 'IL' : 'C#';
    if (tab) {
      if (tab.kind === 'code') label = tab.language === 'IL' ? 'IL' : 'C#';
      else if (tab.kind === 'metadataTable' || tab.kind === 'metadataOverview') label = 'Metadata';
      else if (tab.kind === 'resource') label = 'Resource';
      else if (tab.kind === 'reference') label = 'Reference';
    }
    langEl.textContent = label;
  }
}

function refreshChrome() {
  syncToolbarSelects();
  updateToolbarState();
  updateMenus();
  updateStatusBar();
  const searchBtn = $('#tb-search');
  if (searchBtn) {
    const visible = searchPane?.isVisible();
    searchBtn.classList.toggle('active', !!visible);
    searchBtn.setAttribute('aria-pressed', visible ? 'true' : 'false');
  }
}

function updateSearchUi(visible) {
  const btn = $('#tb-search');
  if (btn) {
    btn.classList.toggle('active', !!visible);
    btn.setAttribute('aria-pressed', visible ? 'true' : 'false');
  }
  applyCheckStates();
}

function updateCaret(info) {
  const el = $('#status-caret');
  if (!el) return;
  const tab = getActiveTab();
  if (!tab || tab.kind !== 'code' || tab.loading || !tab.codeState) {
    el.textContent = '';
    return;
  }
  el.textContent = info.selected > 0
    ? `Ln ${info.line}, Col ${info.column} (${formatCount(info.selected)} selected)`
    : `Ln ${info.line}, Col ${info.column}`;
}

function setStatus(text) {
  const el = $('#status-message');
  if (!el) return;
  el.textContent = text;
  el.title = text;
}

async function handleAction(action) {
  switch (action) {
    case 'open-assembly': openFilePicker(); break;
    case 'open-sample-hello': loadSampleByIndex(0); break;
    case 'open-sample-decompiler': loadSampleByIndex(1); break;
    case 'export-project': openExportDialogForActive(); break;
    case 'close-assembly': closeCurrentAssembly(); break;
    case 'close-all-assemblies': closeAllAssemblies(); break;
    case 'close-tab': closeActiveTab(); break;
    case 'close-all-tabs': closeAllTabs(); break;
    case 'toggle-search': searchPane?.toggle(); break;
    case 'toggle-word-wrap': toggleWordWrap(); break;
    case 'theme-light': setTheme('light'); break;
    case 'theme-dark': setTheme('dark'); break;
    case 'font-increase': adjustFontSize(1); break;
    case 'font-decrease': adjustFontSize(-1); break;
    case 'font-reset': setFontSize(13); break;
    case 'collapse-all': collapseAll(); break;
    case 'options': openOptionsDialog(normalizeSettings(settings), applyNewSettings); break;
    case 'lang-csharp': setLanguage('CSharp'); break;
    case 'lang-il': setLanguage('IL'); break;
    case 'refresh': refreshActiveTab(); break;
    case 'about': openAboutDialog(engine.getAppInfo() || {}); break;
    case 'shortcuts': openShortcutsDialog(); break;
    case 'open-github': window.open('https://github.com/icsharpcode/ILSpy', '_blank', 'noopener,noreferrer'); break;
    case 'open-port-github': window.open('https://github.com/mwahahahahha/AiWebPorts/tree/ILSpy', '_blank', 'noopener,noreferrer'); break;
    default: break;
  }
}

// ---------------------------------------------------------------------------
// Context menu
// ---------------------------------------------------------------------------

function ensureContextMenu() {
  if (contextMenuEl) return contextMenuEl;
  contextMenuEl = document.createElement('div');
  contextMenuEl.id = 'context-menu';
  contextMenuEl.className = 'context-menu';
  contextMenuEl.hidden = true;
  document.body.appendChild(contextMenuEl);
  return contextMenuEl;
}

function hideContextMenu() {
  if (contextMenuEl) contextMenuEl.hidden = true;
}

function showContextMenu(desc, event) {
  const record = tree.getRecord(desc.asmId);
  if (!record) return;
  const menu = ensureContextMenu();
  const items = [];
  const asmId = desc.asmId;
  const openWithLang = (lang) => () => openDescriptor(desc, { addHistory: true, source: 'context', languageOverride: lang }).catch(e => toast(cleanError(e), 'error'));
  const openDefault = () => openDescriptor(desc, { addHistory: true, source: 'context' }).catch(e => toast(cleanError(e), 'error'));
  const exportAction = () => openExportDialogForActive(asmId);
  const copyValue = async (label, value) => {
    const ok = await copyText(value || '');
    toast(ok ? `Copied ${label}` : 'Copy failed', ok ? 'info' : 'error');
  };

  switch (desc.nodeKind) {
    case 'assembly': {
      items.push({ label: 'Open', action: openDefault });
      items.push({ label: 'Decompile as C#', action: openWithLang('CSharp') });
      items.push({ label: 'Decompile as IL', action: openWithLang('IL') });
      items.push({ separator: true });
      items.push({ label: 'Export to Project…', action: exportAction });
      items.push({ separator: true });
      items.push({ label: 'Copy Assembly Name', action: () => copyValue('assembly name', record.info.name) });
      items.push({ label: 'Copy Full Name', action: () => copyValue('full name', record.info.fullName) });
      items.push({ separator: true });
      items.push({ label: 'Close Assembly', action: () => closeAssembly(asmId) });
      break;
    }
    case 'type': {
      const type = record.typeByToken.get(desc.typeToken) || desc.type;
      items.push({ label: 'Open', action: openDefault });
      items.push({ label: 'Decompile as C#', action: openWithLang('CSharp') });
      items.push({ label: 'Decompile as IL', action: openWithLang('IL') });
      items.push({ separator: true });
      items.push({ label: 'Copy Full Name', action: () => copyValue('full name', type?.fullName || type?.name) });
      items.push({ label: 'Copy Name', action: () => copyValue('name', type?.name) });
      items.push({ separator: true });
      items.push({ label: 'Export to Project…', action: exportAction });
      break;
    }
    case 'member': {
      const type = record.typeByToken.get(desc.typeToken);
      const member = (record.members.get(desc.typeToken) || []).find(m => m.token === desc.memberToken) || desc.member;
      const label = member?.label || member?.name || 'member';
      items.push({ label: 'Open', action: openDefault });
      items.push({ label: 'Decompile as C#', action: openWithLang('CSharp') });
      items.push({ label: 'Decompile as IL', action: openWithLang('IL') });
      items.push({ separator: true });
      items.push({ label: 'Copy Signature', action: () => copyValue('signature', label) });
      items.push({ label: 'Copy Name', action: () => copyValue('name', member?.name || label) });
      if (type?.fullName) items.push({ label: 'Copy Declaring Type', action: () => copyValue('declaring type', type.fullName) });
      items.push({ separator: true });
      items.push({ label: 'Export to Project…', action: exportAction });
      break;
    }
    case 'namespace': {
      items.push({ label: 'Open', action: openDefault });
      items.push({ separator: true });
      items.push({ label: 'Copy Namespace', action: () => copyValue('namespace', desc.ns || '-') });
      items.push({ separator: true });
      items.push({ label: 'Export to Project…', action: exportAction });
      break;
    }
    case 'resource': {
      const token = desc.resource?.token ?? desc.resourceToken;
      const resource = desc.resource || record.resources.find(r => r.token === token);
      items.push({ label: 'Open', action: openDefault });
      items.push({
        label: 'Extract…',
        action: async () => {
          try {
            const bytes = await engine.extractResource(asmId, token);
            const fileName = sanitizeFilename(resource?.name || 'resource', 'resource');
            downloadBytes(bytes, fileName, 'application/octet-stream');
            toast(`Extracted ${fileName} (${formatBytes(bytes.length)})`, 'success');
          } catch (error) { toast(cleanError(error), 'error', 5000); }
        }
      });
      items.push({ separator: true });
      items.push({ label: 'Copy Resource Name', action: () => copyValue('resource name', resource?.name) });
      break;
    }
    case 'reference': {
      const index = desc.referenceIndex ?? desc.reference?.index ?? 0;
      const ref = desc.reference || record.references.find(r => r.index === index);
      const loaded = ref && tree.records.find(r => (r.info.name || '').toLowerCase() === String(ref.name || '').toLowerCase());
      items.push({ label: 'Open', action: openDefault });
      if (loaded) items.push({ label: 'Open Loaded Assembly', action: () => openLoadedAssemblyByName(ref.name) });
      items.push({ separator: true });
      items.push({ label: 'Copy Full Name', action: () => copyValue('full name', ref?.fullName || ref?.name) });
      break;
    }
    case 'metadataTable': {
      const tableName = desc.tableName || desc.table?.name;
      items.push({ label: 'Open', action: openDefault });
      items.push({ separator: true });
      items.push({ label: 'Copy Table Name', action: () => copyValue('table name', tableName) });
      break;
    }
    case 'header':
    case 'heap':
    case 'debugEntry':
    case 'debugFolder': {
      items.push({ label: 'Open', action: openDefault });
      items.push({ separator: true });
      const labelName = desc.label || focusLabel(desc);
      items.push({ label: 'Copy Name', action: () => copyValue('name', labelName) });
      break;
    }
    default:
      return;
  }

  menu.innerHTML = '';
  for (const item of items) {
    if (item.separator) {
      const sep = document.createElement('div');
      sep.className = 'context-sep';
      menu.appendChild(sep);
      continue;
    }
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'context-item';
    btn.innerHTML = `<span class="context-label">${escapeHtml(item.label)}</span>`;
    btn.addEventListener('click', async () => {
      hideContextMenu();
      try { await item.action(); } catch (error) { toast(cleanError(error), 'error', 5000); }
    });
    menu.appendChild(btn);
  }
  menu.hidden = false;
  const rect = menu.getBoundingClientRect();
  const left = Math.max(4, Math.min(event.clientX, window.innerWidth - rect.width - 6));
  const top = Math.max(4, Math.min(event.clientY, window.innerHeight - rect.height - 6));
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;
}

// ---------------------------------------------------------------------------
// Event wiring
// ---------------------------------------------------------------------------

function setupMenus() {
  const bar = $('#menu-bar');
  if (!bar) return;
  const buttons = $$('.menu-button', bar);
  for (const btn of buttons) {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const menu = btn.closest('.menu');
      const wasOpen = menu.classList.contains('open');
      closeMenus();
      if (!wasOpen) {
        menu.classList.add('open');
        btn.setAttribute('aria-expanded', 'true');
        updateMenus();
      }
    });
    btn.addEventListener('mouseenter', () => {
      if (!bar.querySelector('.menu.open')) return;
      const menu = btn.closest('.menu');
      if (menu.classList.contains('open')) return;
      closeMenus();
      menu.classList.add('open');
      btn.setAttribute('aria-expanded', 'true');
      updateMenus();
    });
  }
  bar.addEventListener('click', e => {
    const item = e.target.closest('.menu-item');
    if (!item || item.disabled) return;
    e.preventDefault();
    closeMenus();
    const action = item.dataset.action;
    handleAction(action).catch(error => toast(cleanError(error), 'error', 5000));
  });
  document.addEventListener('click', e => {
    if (!e.target.closest('#menu-bar')) closeMenus();
  });
}

function setupToolbar() {
  $('#tb-open')?.addEventListener('click', openFilePicker);
  $('#tb-export')?.addEventListener('click', () => openExportDialogForActive());
  $('#tb-refresh')?.addEventListener('click', () => refreshActiveTab().catch(error => toast(cleanError(error), 'error')));
  $('#tb-back')?.addEventListener('click', () => navigateHistory(-1).catch(error => toast(cleanError(error), 'error')));
  $('#tb-forward')?.addEventListener('click', () => navigateHistory(1).catch(error => toast(cleanError(error), 'error')));
  $('#tb-search')?.addEventListener('click', () => searchPane?.toggle());
  $('#tb-collapse')?.addEventListener('click', collapseAll);
  $('#tb-options')?.addEventListener('click', () => openOptionsDialog(normalizeSettings(settings), applyNewSettings));
  $('#tb-theme')?.addEventListener('click', () => setTheme(settings.theme === 'light' ? 'dark' : 'light'));
  $('#tb-about')?.addEventListener('click', () => openAboutDialog(engine.getAppInfo() || {}));
  $('#tree-collapse')?.addEventListener('click', collapseAll);
  const langSelect = $('#tb-language');
  if (langSelect) langSelect.addEventListener('change', () => setLanguage(langSelect.value).catch(error => toast(cleanError(error), 'error')));
  const verSelect = $('#tb-version');
  if (verSelect) {
    verSelect.innerHTML = CSHARP_VERSIONS.map(v => `<option value="${escapeHtml(v.value)}">${escapeHtml(v.label)}</option>`).join('');
    verSelect.value = settings.csharpVersion;
    verSelect.addEventListener('change', () => setCSharpVersion(verSelect.value).catch(error => toast(cleanError(error), 'error')));
  }
}

function setupTabsAndOmnibar() {
  const bar = $('#tabs-bar');
  bar?.addEventListener('click', e => {
    const closeBtn = e.target.closest('[data-close-tab]');
    if (closeBtn) {
      e.stopPropagation();
      closeTab(Number(closeBtn.dataset.closeTab));
      return;
    }
    const tabEl = e.target.closest('.tab');
    if (!tabEl) return;
    const id = Number(tabEl.dataset.tabId);
    if (id !== activeTabId) activateTab(id);
    else codeView?.focus();
  });
  bar?.addEventListener('auxclick', e => {
    if (e.button !== 1) return;
    const tabEl = e.target.closest('.tab');
    if (tabEl) {
      e.preventDefault();
      closeTab(Number(tabEl.dataset.tabId));
    }
  });
  bar?.addEventListener('mousedown', e => { if (e.button === 1) e.preventDefault(); });

  $('#omnibar')?.addEventListener('click', e => {
    const crumb = e.target.closest('.crumb[data-crumb-index]');
    if (crumb) {
      const tab = getActiveTab();
      const c = tab?.crumbs?.[Number(crumb.dataset.crumbIndex)];
      if (c?.descriptor) {
        openDescriptor(c.descriptor, { addHistory: true, source: 'omni' }).catch(error => toast(cleanError(error), 'error'));
      }
      return;
    }
    if (e.target.closest('#omnibar-copy')) copyActiveCode();
  });
}

function setupGlobalKeys() {
  document.addEventListener('keydown', e => {
    if (isModalOpen()) {
      if (e.key === 'Escape') closeModal();
      return;
    }
    if (e.key === 'Escape') {
      if (document.querySelector('#menu-bar .menu.open')) { closeMenus(); return; }
      if (contextMenuEl && !contextMenuEl.hidden) { hideContextMenu(); return; }
      if (searchPane?.isVisible() && document.activeElement !== $('#search-input')) {
        searchPane.hide();
        return;
      }
    }
    const ctrl = e.ctrlKey || e.metaKey;
    const targetTag = (e.target?.tagName || '').toLowerCase();
    const inField = targetTag === 'input' || targetTag === 'textarea' || targetTag === 'select' || e.target?.isContentEditable;
    if (e.key === 'F5') {
      e.preventDefault();
      refreshActiveTab().catch(error => toast(cleanError(error), 'error'));
      return;
    }
    if (ctrl && e.altKey) return;
    if (ctrl && e.key.toLowerCase() === 'o') {
      e.preventDefault();
      openFilePicker();
      return;
    }
    if (ctrl && e.key.toLowerCase() === 's') {
      e.preventDefault();
      openExportDialogForActive();
      return;
    }
    if (ctrl && e.key.toLowerCase() === 'w') {
      e.preventDefault();
      if (e.shiftKey) closeAllTabs();
      else closeActiveTab();
      return;
    }
    if (ctrl && e.key === 'Tab') {
      e.preventDefault();
      cycleTabs(e.shiftKey ? -1 : 1);
      return;
    }
    if (ctrl && e.shiftKey && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      searchPane?.toggle();
      return;
    }
    if (ctrl && !e.shiftKey && e.key.toLowerCase() === 'f') {
      const inEditor = !!e.target.closest?.('.cm-editor');
      if (!inEditor) {
        const tab = getActiveTab();
        if (tab && tab.kind === 'code' && tab.codeState) {
          e.preventDefault();
          codeView.focus();
          codeView.openSearch();
        }
      }
      return;
    }
    if (ctrl && (e.key === '=' || e.key === '+')) {
      e.preventDefault();
      adjustFontSize(1);
      return;
    }
    if (ctrl && (e.key === '-' || e.key === '_')) {
      e.preventDefault();
      adjustFontSize(-1);
      return;
    }
    if (ctrl && e.key === '0') {
      e.preventDefault();
      setFontSize(13);
      return;
    }
    if (e.altKey && !inField && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault();
      navigateHistory(e.key === 'ArrowLeft' ? -1 : 1).catch(error => toast(cleanError(error), 'error'));
      return;
    }
  });
}

function setupDragAndDrop() {
  const overlay = $('#drop-overlay');
  if (!overlay) return;
  const isFileDrag = e => Array.from(e.dataTransfer?.types || []).includes('Files');
  window.addEventListener('dragenter', e => {
    if (!isFileDrag(e)) return;
    e.preventDefault();
    dragDepth++;
    overlay.hidden = false;
  });
  window.addEventListener('dragover', e => {
    if (!isFileDrag(e)) return;
    e.preventDefault();
    try { e.dataTransfer.dropEffect = 'copy'; } catch { /* ignore */ }
  });
  window.addEventListener('dragleave', e => {
    if (!isFileDrag(e)) return;
    if (!e.relatedTarget) { dragDepth = 0; overlay.hidden = true; return; }
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) overlay.hidden = true;
  });
  window.addEventListener('drop', e => {
    if (!isFileDrag(e)) return;
    e.preventDefault();
    dragDepth = 0;
    overlay.hidden = true;
    handleFiles(e.dataTransfer.files).catch(error => toast(cleanError(error), 'error', 5000));
  });
  window.addEventListener('dragend', () => { dragDepth = 0; overlay.hidden = true; });
}

function setupResizer() {
  const resizer = $('#left-resizer');
  const left = $('#left-pane');
  const app = $('#app');
  if (!resizer || !left || !app) return;
  try {
    const saved = Number(localStorage.getItem(LEFT_WIDTH_KEY));
    if (Number.isFinite(saved) && saved >= 180 && saved <= 640) app.style.setProperty('--left-width', `${saved}px`);
  } catch { /* ignore */ }
  let dragging = false;
  let startX = 0;
  let startWidth = 0;
  resizer.addEventListener('pointerdown', e => {
    e.preventDefault();
    dragging = true;
    startX = e.clientX;
    startWidth = left.getBoundingClientRect().width;
    try { resizer.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    document.body.classList.add('resizing');
  });
  resizer.addEventListener('pointermove', e => {
    if (!dragging) return;
    const width = Math.max(180, Math.min(640, Math.round(startWidth + (e.clientX - startX))));
    app.style.setProperty('--left-width', `${width}px`);
  });
  const endDrag = e => {
    if (!dragging) return;
    dragging = false;
    document.body.classList.remove('resizing');
    try { resizer.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
    try { localStorage.setItem(LEFT_WIDTH_KEY, app.style.getPropertyValue('--left-width') || `${DEFAULT_LEFT_WIDTH}px`); } catch { /* ignore */ }
    codeView?.refresh();
  };
  resizer.addEventListener('pointerup', endDrag);
  resizer.addEventListener('pointercancel', endDrag);
  resizer.addEventListener('dblclick', () => {
    app.style.setProperty('--left-width', `${DEFAULT_LEFT_WIDTH}px`);
    try { localStorage.setItem(LEFT_WIDTH_KEY, `${DEFAULT_LEFT_WIDTH}px`); } catch { /* ignore */ }
    codeView?.refresh();
  });
}

function setupContextDismiss() {
  document.addEventListener('pointerdown', e => {
    if (contextMenuEl && !contextMenuEl.hidden && !e.target.closest('#context-menu')) hideContextMenu();
  }, true);
  window.addEventListener('scroll', () => hideContextMenu(), true);
  window.addEventListener('blur', () => hideContextMenu());
  window.addEventListener('resize', () => hideContextMenu());
}

function setupEmptyState() {
  $('#empty-open')?.addEventListener('click', openFilePicker);
  $('#empty-sample-hello')?.addEventListener('click', () => loadSampleByIndex(0));
  $('#empty-sample-decompiler')?.addEventListener('click', () => loadSampleByIndex(1));
  $('#empty-shortcuts')?.addEventListener('click', openShortcutsDialog);
}

function setupSearchUi() {
  updateSearchUi(false);
}

// ---------------------------------------------------------------------------
// Initialization
// ---------------------------------------------------------------------------

async function init() {
  settings = loadSettings();
  applyDisplaySettings();
  setupEmptyState();
  setupMenus();
  setupToolbar();
  setupTabsAndOmnibar();
  setupGlobalKeys();
  setupDragAndDrop();
  setupResizer();
  setupContextDismiss();

  tree = new AssemblyTree($('#tree-scroll'), {
    onOpen: desc => {
      openDescriptor(desc, { addHistory: true, source: 'tree' }).catch(error => toast(cleanError(error), 'error', 5000));
    },
    onContextMenu: (desc, event) => showContextMenu(desc, event)
  });
  codeView = createCodeView($('#editor-host'), {
    wordWrap: settings.wordWrap,
    onCursor: info => updateCaret(info)
  });
  searchPane = new SearchPane({
    getAssemblies: () => tree.records.map(r => ({ id: r.id, name: r.info.name || r.info.fileName, fileName: r.info.fileName })),
    getAssemblyName: id => tree.getRecord(id)?.info?.name || '',
    onReveal: result => { revealSearchResult(result); },
    onVisibilityChange: visible => updateSearchUi(visible)
  });
  setupSearchUi();
  const fileInput = $('#file-input');
  fileInput?.addEventListener('change', () => {
    const files = fileInput.files;
    if (files && files.length) handleFiles(files).catch(error => toast(cleanError(error), 'error', 5000));
    fileInput.value = '';
  });
  applyCheckStates();
  syncToolbarSelects();
  renderTabs();
  renderActiveTab();
  refreshChrome();

  try {
    const info = await engine.initEngine(progress => updateBoot(progress.fraction, progress.message, progress.detail));
    setStatus('Engine ready');
    updateStatusBar();
    $('#boot-detail').textContent = `.NET ${info.runtimeVersion} • ${info.referenceCount} reference assemblies • ${info.engineVersion}`;
    await startupLoad();
    updateStatusBar();
    finishBoot();
  } catch (error) {
    showBootError(error);
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => { init(); });
} else {
  init();
}
