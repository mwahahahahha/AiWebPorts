// Modal dialogs, toast notifications and default settings for the ILSpy web UI.
import { escapeHtml, downloadBytes, formatBytes, nextPaint, cleanError, sanitizeFilename } from './util.js';
import { iconStackHtml, glyphs, iconUrl } from './icons.js';

export const CSHARP_VERSIONS = [
  { value: 'Latest', label: 'Latest' },
  { value: 'CSharp14_0', label: 'C# 14.0' },
  { value: 'CSharp13_0', label: 'C# 13.0' },
  { value: 'CSharp12_0', label: 'C# 12.0' },
  { value: 'CSharp11_0', label: 'C# 11.0' },
  { value: 'CSharp10_0', label: 'C# 10.0' },
  { value: 'CSharp9_0', label: 'C# 9.0' },
  { value: 'CSharp8_0', label: 'C# 8.0' },
  { value: 'CSharp7_3', label: 'C# 7.3' },
  { value: 'CSharp7_2', label: 'C# 7.2' },
  { value: 'CSharp7_1', label: 'C# 7.1' },
  { value: 'CSharp7', label: 'C# 7.0' },
  { value: 'CSharp6', label: 'C# 6.0' },
  { value: 'CSharp5', label: 'C# 5.0' },
  { value: 'CSharp4', label: 'C# 4.0' },
  { value: 'CSharp3', label: 'C# 3.0' },
  { value: 'CSharp2', label: 'C# 2.0' },
  { value: 'CSharp1', label: 'C# 1.0' }
];

export const DEFAULT_DECOMPILER_OPTIONS = {
  decompileAnonymousMethodsLambdas: true,
  decompileAsyncMethods: true,
  decompileEnumeratorsYieldReturn: true,
  decompileExpressionTrees: true,
  decompileAutomaticProperties: true,
  decompileAutomaticEvents: true,
  alwaysShowEnumMemberValues: false,
  foldBraces: false,
  expandMemberDefinitions: false,
  showDebugInfo: false,
  expandUsingDeclarations: false,
  removeDeadCode: false,
  removeDeadStores: false,
  // ILSpy's desktop default is false; the web port defaults to SDK-style projects
  // because they are smaller and easier to build from the browser download.
  useSdkStyleProjectFormat: true,
  useNestedDirectoriesForNamespaces: false
};

export function defaultSettings() {
  return {
    theme: 'light',
    language: 'CSharp',
    fontSize: 13,
    editorFont: 'mono',
    wordWrap: false,
    csharpVersion: 'Latest',
    decompiler: { ...DEFAULT_DECOMPILER_OPTIONS }
  };
}

export function normalizeSettings(raw) {
  const base = defaultSettings();
  if (!raw || typeof raw !== 'object') return base;
  const out = { ...base };
  if (raw.theme === 'dark' || raw.theme === 'light') out.theme = raw.theme;
  if (raw.language === 'IL' || raw.language === 'CSharp') out.language = raw.language;
  const fs = Number(raw.fontSize);
  if (Number.isFinite(fs) && fs >= 8 && fs <= 32) out.fontSize = Math.round(fs);
  if (['mono', 'consolas', 'courier', 'system'].includes(raw.editorFont)) out.editorFont = raw.editorFont;
  out.wordWrap = !!raw.wordWrap;
  if (CSHARP_VERSIONS.some(v => v.value === raw.csharpVersion)) out.csharpVersion = raw.csharpVersion;
  if (raw.decompiler && typeof raw.decompiler === 'object') {
    for (const key of Object.keys(DEFAULT_DECOMPILER_OPTIONS)) {
      if (typeof raw.decompiler[key] === 'boolean') out.decompiler[key] = raw.decompiler[key];
    }
  }
  return out;
}

export function decompilerOptionsFromSettings(settings) {
  return { csharpVersion: settings.csharpVersion, ...settings.decompiler };
}

// ---------------------------------------------------------------------------
// Toast notifications
// ---------------------------------------------------------------------------

export function toast(message, kind = 'info', duration = 3200) {
  let host = document.getElementById('toast-host');
  if (!host) {
    host = document.createElement('div');
    host.id = 'toast-host';
    host.setAttribute('aria-live', 'polite');
    document.body.appendChild(host);
  }
  const el = document.createElement('div');
  el.className = `toast toast-${kind}`;
  el.innerHTML = `<span class="toast-dot"></span><span class="toast-text">${escapeHtml(message)}</span>`;
  host.appendChild(el);
  requestAnimationFrame(() => el.classList.add('show'));
  const remove = () => {
    el.classList.remove('show');
    setTimeout(() => el.remove(), 220);
  };
  const timer = setTimeout(remove, Math.max(1200, duration));
  el.addEventListener('click', () => { clearTimeout(timer); remove(); });
  return el;
}

// ---------------------------------------------------------------------------
// Modal infrastructure
// ---------------------------------------------------------------------------

let activeModal = null;

export function isModalOpen() {
  return !!activeModal;
}

export function closeModal() {
  if (!activeModal) return;
  const modal = activeModal;
  activeModal = null;
  document.removeEventListener('keydown', modal.keyHandler, true);
  modal.overlay.classList.remove('show');
  setTimeout(() => modal.overlay.remove(), 150);
  modal.onClose?.();
}

function focusableElements(root) {
  return Array.from(root.querySelectorAll(
    'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
  )).filter(el => el.offsetParent !== null);
}

/**
 * Opens a modal dialog. buttons: [{ label, variant, id, autofocus, onClick }].
 * If an onClick handler returns a Promise, the button is disabled until it settles;
 * returning false keeps the dialog open.
 */
export function openModal(options) {
  if (activeModal) closeModal();
  const {
    title, iconHtml = '', bodyHtml = '', buttons = [], width = '540px', className = '',
    dismissible = true, onMount, onClose
  } = options;

  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.innerHTML = `
    <div class="modal ${escapeHtml(className)}" role="dialog" aria-modal="true" aria-label="${escapeHtml(title)}" style="width:${escapeHtml(width)}">
      <div class="modal-header">
        <div class="modal-title-wrap">${iconHtml}<span class="modal-title">${escapeHtml(title)}</span></div>
        <button type="button" class="icon-btn modal-close" title="Close" aria-label="Close">${glyphs.close}</button>
      </div>
      <div class="modal-body">${bodyHtml}</div>
      <div class="modal-footer"></div>
    </div>`;
  const dialog = overlay.querySelector('.modal');
  const footer = overlay.querySelector('.modal-footer');
  const body = overlay.querySelector('.modal-body');

  for (const b of buttons) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `btn ${b.variant ? 'btn-' + b.variant : ''}`.trim();
    if (b.id) btn.id = b.id;
    btn.innerHTML = b.label;
    btn.addEventListener('click', async () => {
      if (btn.disabled) return;
      const original = btn.innerHTML;
      try {
        if (b.onClick) {
          btn.disabled = true;
          const result = await b.onClick({ dialog, body, close: closeModal });
          if (result === false) { btn.disabled = false; btn.innerHTML = original; return; }
          closeModal();
        } else {
          closeModal();
        }
      } catch (error) {
        btn.disabled = false;
        btn.innerHTML = original;
        const errBox = body.querySelector('.dialog-error');
        if (errBox) {
          errBox.textContent = cleanError(error);
          errBox.hidden = false;
        }
      }
    });
    if (b.autofocus) btn.setAttribute('data-autofocus', 'true');
    footer.appendChild(btn);
  }
  if (buttons.length === 0) footer.hidden = true;

  const keyHandler = e => {
    if (e.key === 'Escape' && dismissible) {
      e.preventDefault();
      e.stopPropagation();
      closeModal();
      return;
    }
    if (e.key === 'Tab') {
      const items = focusableElements(dialog);
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  };
  document.addEventListener('keydown', keyHandler, true);

  overlay.addEventListener('mousedown', e => {
    if (e.target === overlay && dismissible) closeModal();
  });
  overlay.querySelector('.modal-close').addEventListener('click', () => {
    if (dismissible) closeModal();
  });

  document.body.appendChild(overlay);
  activeModal = { overlay, dialog, body, keyHandler, onClose };
  requestAnimationFrame(() => {
    overlay.classList.add('show');
    const auto = dialog.querySelector('[data-autofocus]') || focusableElements(dialog)[0];
    auto?.focus();
  });
  onMount?.({ dialog, body, overlay, close: closeModal });
  return { overlay, dialog, body, close: closeModal };
}

// ---------------------------------------------------------------------------
// About dialog
// ---------------------------------------------------------------------------

const textCache = new Map();
async function loadTextAsset(path) {
  if (textCache.has(path)) return textCache.get(path);
  try {
    const res = await fetch(path);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    textCache.set(path, text);
    return text;
  } catch (error) {
    return `Could not load ${path}: ${cleanError(error)}`;
  }
}

export function openAboutDialog(appInfo) {
  const info = appInfo || {};
  const bodyHtml = `
    <div class="about-top">
      <img class="about-logo" src="assets/ilspy-256.png" alt="ILSpy logo" width="72" height="72">
      <div>
        <div class="about-name">ILSpy <span class="about-version">${escapeHtml(info.version || '11.3')}</span> <span class="about-pill">Web Port ${escapeHtml(info.portVersion || '1.0.0')}</span></div>
        <div class="about-tagline">The open-source .NET assembly browser and decompiler, running directly in your browser.</div>
        <div class="about-links">
          <a href="https://github.com/icsharpcode/ILSpy" target="_blank" rel="noopener noreferrer">ILSpy on GitHub ${glyphs.external}</a>
          <a href="https://github.com/mwahahahahha/AiWebPorts/tree/ILSpy" target="_blank" rel="noopener noreferrer">Port source on GitHub ${glyphs.external}</a>
        </div>
      </div>
    </div>
    <table class="kv-table about-grid"><tbody>
      <tr><th>Decompiler engine</th><td class="mono">ICSharpCode.Decompiler ${escapeHtml(info.engineVersion || '11.3.0.0')}</td></tr>
      <tr><th>Metadata engine</th><td class="mono">ICSharpCode.ILSpyX ${escapeHtml(info.ilspyXVersion || '11.3.0.0')}</td></tr>
      <tr><th>.NET runtime</th><td class="mono">.NET ${escapeHtml(info.runtimeVersion || '11')} WebAssembly</td></tr>
      <tr><th>Upstream commit</th><td class="mono">${escapeHtml(info.upstreamCommit || 'fd8145aba2898f53241ee4551a0f557bc4ce6b70')}</td></tr>
      <tr><th>Bundled references</th><td>${escapeHtml(info.referenceCount ?? '—')} .NET reference assemblies</td></tr>
      <tr><th>License</th><td>MIT (ILSpy and this port)</td></tr>
    </tbody></table>
    <div class="dialog-tabs" role="tablist">
      <button type="button" class="dialog-tab active" data-about-tab="about">About</button>
      <button type="button" class="dialog-tab" data-about-tab="license">License</button>
      <button type="button" class="dialog-tab" data-about-tab="notices">Third-party notices</button>
    </div>
    <pre class="text-view" id="about-text">Loading…</pre>
    <p class="about-footnote">The decompiler engine and bundled assets come from the upstream ILSpy repository (MIT). The browser shell, WebAssembly bridge and project export are part of this port. <a href="assets/THIRD-PARTY-JS-LICENSES.txt" target="_blank" rel="noopener noreferrer">Bundled JavaScript licenses</a></p>
  `;

  openModal({
    title: 'About ILSpy',
    iconHtml: iconStackHtml('Assembly', [], 16),
    bodyHtml,
    width: '760px',
    buttons: [{ label: 'Close', variant: 'primary', autofocus: true }],
    onMount: ({ body }) => {
      const pre = body.querySelector('#about-text');
      const tabs = Array.from(body.querySelectorAll('[data-about-tab]'));
      const sources = {
        about: 'assets/ilspy-about.txt',
        license: 'assets/ILSpy-LICENSE.txt',
        notices: 'assets/third-party-notices.txt'
      };
      let showSeq = 0;
      const show = async key => {
        const seq = ++showSeq;
        tabs.forEach(t => t.classList.toggle('active', t.dataset.aboutTab === key));
        pre.textContent = 'Loading…';
        const text = await loadTextAsset(sources[key]);
        // Ignore late responses from a tab that is no longer selected.
        if (seq === showSeq && pre.isConnected) {
          pre.textContent = text;
          pre.scrollTop = 0;
        }
      };
      tabs.forEach(t => t.addEventListener('click', () => show(t.dataset.aboutTab)));
      show('about');
    }
  });
}

// ---------------------------------------------------------------------------
// Options dialog
// ---------------------------------------------------------------------------

const DECOMPILER_TOGGLES = [
  ['decompileAnonymousMethodsLambdas', 'Decompile anonymous methods and lambdas', 'Reconstruct lambdas and anonymous methods from compiler-generated classes.'],
  ['decompileAsyncMethods', 'Decompile async methods', 'Reconstruct async/await state machines.'],
  ['decompileEnumeratorsYieldReturn', 'Decompile enumerators (yield return)', 'Reconstruct iterator methods and yield return.'],
  ['decompileExpressionTrees', 'Decompile expression trees', 'Reconstruct expression tree lambdas.'],
  ['decompileAutomaticProperties', 'Decompile automatic properties', 'Show auto-properties instead of backing fields.'],
  ['decompileAutomaticEvents', 'Decompile automatic events', 'Show field-like events instead of add/remove accessors.'],
  ['alwaysShowEnumMemberValues', 'Always show enum member values', 'Show numeric values on every enum member.'],
  ['foldBraces', 'Fold braces', 'Use folded brace blocks when decompiling.'],
  ['expandMemberDefinitions', 'Expand member definitions', 'Expand auto-properties and similar member definitions.'],
  ['showDebugInfo', 'Show debug info', 'Emit #line directives and debug information comments.'],
  ['expandUsingDeclarations', 'Expand using declarations', 'Expand using declarations into using blocks.'],
  ['removeDeadCode', 'Remove dead code', 'Remove code that can never execute.'],
  ['removeDeadStores', 'Remove dead stores', 'Remove assignments whose value is never used.']
];

const PROJECT_TOGGLES = [
  ['useSdkStyleProjectFormat', 'Use SDK-style project format', 'Generate an SDK-style .csproj for exported projects.'],
  ['useNestedDirectoriesForNamespaces', 'Use nested directories for namespaces', 'Store exported .cs files in folders matching their namespace.']
];

function checkboxHtml(id, key, label, hint, checked) {
  return `<label class="option-check" for="${id}-${key}">
    <input type="checkbox" id="${id}-${key}" data-opt="${key}" ${checked ? 'checked' : ''}>
    <span><span class="option-label">${escapeHtml(label)}</span><span class="option-hint">${escapeHtml(hint)}</span></span>
  </label>`;
}

export function openOptionsDialog(settings, onApply) {
  const s = normalizeSettings(settings);
  const versionOptions = CSHARP_VERSIONS.map(v => `<option value="${escapeHtml(v.value)}" ${v.value === s.csharpVersion ? 'selected' : ''}>${escapeHtml(v.label)}</option>`).join('');
  const bodyHtml = `
    <div class="dialog-tabs" role="tablist">
      <button type="button" class="dialog-tab active" data-opt-tab="decompiler">Decompiler</button>
      <button type="button" class="dialog-tab" data-opt-tab="display">Display</button>
    </div>
    <div class="opt-tab-panel" data-opt-panel="decompiler">
      <div class="opt-row">
        <label class="opt-label" for="opt-csharp-version">C# language version</label>
        <select id="opt-csharp-version" class="select">${versionOptions}</select>
      </div>
      <p class="opt-description">Controls the C# syntax produced by the decompiler. “Latest” uses the newest version supported by the bundled ICSharpCode.Decompiler engine.</p>
      <h4 class="opt-heading">Decompilation</h4>
      <div class="option-grid">
        ${DECOMPILER_TOGGLES.map(([key, label, hint]) => checkboxHtml('opt', key, label, hint, s.decompiler[key])).join('')}
      </div>
      <h4 class="opt-heading">Project export</h4>
      <div class="option-grid">
        ${PROJECT_TOGGLES.map(([key, label, hint]) => checkboxHtml('opt', key, label, hint, s.decompiler[key])).join('')}
      </div>
      <div class="dialog-error" hidden></div>
    </div>
    <div class="opt-tab-panel" data-opt-panel="display" hidden>
      <div class="opt-row">
        <label class="opt-label" for="opt-theme">Theme</label>
        <select id="opt-theme" class="select">
          <option value="light" ${s.theme === 'light' ? 'selected' : ''}>Light</option>
          <option value="dark" ${s.theme === 'dark' ? 'selected' : ''}>Dark</option>
        </select>
      </div>
      <div class="opt-row">
        <label class="opt-label" for="opt-font">Editor font</label>
        <select id="opt-font" class="select">
          <option value="mono" ${s.editorFont === 'mono' ? 'selected' : ''}>Monospace (default)</option>
          <option value="consolas" ${s.editorFont === 'consolas' ? 'selected' : ''}>Consolas</option>
          <option value="courier" ${s.editorFont === 'courier' ? 'selected' : ''}>Courier New</option>
          <option value="system" ${s.editorFont === 'system' ? 'selected' : ''}>System UI (proportional)</option>
        </select>
      </div>
      <div class="opt-row">
        <label class="opt-label" for="opt-font-size">Font size</label>
        <div class="opt-inline"><input id="opt-font-size" class="small-input" type="number" min="9" max="28" step="1" value="${s.fontSize}"><span class="opt-unit">px</span></div>
      </div>
      <label class="option-check opt-inline-check" for="opt-word-wrap">
        <input type="checkbox" id="opt-word-wrap" ${s.wordWrap ? 'checked' : ''}>
        <span><span class="option-label">Word wrap</span><span class="option-hint">Wrap long lines in the decompiled code view.</span></span>
      </label>
      <p class="opt-description">Theme, font and word wrap apply immediately. Decompiler options apply when you refresh or open code tabs.</p>
      <div class="dialog-error" hidden></div>
    </div>
  `;

  const collect = body => {
    const next = normalizeSettings(s);
    const getChecked = key => !!body.querySelector(`[data-opt="${key}"]`)?.checked;
    next.csharpVersion = body.querySelector('#opt-csharp-version')?.value || s.csharpVersion;
    for (const key of Object.keys(DEFAULT_DECOMPILER_OPTIONS)) {
      if (body.querySelector(`[data-opt="${key}"]`)) next.decompiler[key] = getChecked(key);
    }
    next.theme = body.querySelector('#opt-theme')?.value || s.theme;
    next.editorFont = body.querySelector('#opt-font')?.value || s.editorFont;
    const fs = Number(body.querySelector('#opt-font-size')?.value);
    next.fontSize = Number.isFinite(fs) ? Math.max(8, Math.min(32, Math.round(fs))) : s.fontSize;
    next.wordWrap = !!body.querySelector('#opt-word-wrap')?.checked;
    return next;
  };

  const fill = (body, next) => {
    body.querySelector('#opt-csharp-version').value = next.csharpVersion;
    for (const key of Object.keys(DEFAULT_DECOMPILER_OPTIONS)) {
      const cb = body.querySelector(`[data-opt="${key}"]`);
      if (cb) cb.checked = !!next.decompiler[key];
    }
    body.querySelector('#opt-theme').value = next.theme;
    body.querySelector('#opt-font').value = next.editorFont;
    body.querySelector('#opt-font-size').value = next.fontSize;
    body.querySelector('#opt-word-wrap').checked = next.wordWrap;
  };

  openModal({
    title: 'Options',
    iconHtml: glyphs.gear,
    bodyHtml,
    width: '700px',
    buttons: [
      {
        label: 'Reset Defaults', variant: 'secondary', id: 'options-reset',
        onClick: ({ body }) => {
          fill(body, defaultSettings());
          return false;
        }
      },
      { label: 'Cancel' },
      {
        label: 'Apply', variant: 'primary',
        onClick: ({ body }) => {
          const next = collect(body);
          onApply(next);
        }
      }
    ],
    onMount: ({ body }) => {
      const tabs = Array.from(body.querySelectorAll('[data-opt-tab]'));
      const panels = Array.from(body.querySelectorAll('[data-opt-panel]'));
      tabs.forEach(tab => tab.addEventListener('click', () => {
        tabs.forEach(t => t.classList.toggle('active', t === tab));
        panels.forEach(p => { p.hidden = p.dataset.optPanel !== tab.dataset.optTab; });
      }));
    }
  });
}

// ---------------------------------------------------------------------------
// Export project dialog
// ---------------------------------------------------------------------------

export function openExportDialog({ assemblies, defaultAsmId, settings, onExport }) {
  if (!assemblies || assemblies.length === 0) {
    toast('Load an assembly before exporting a project.', 'warning');
    return;
  }
  const preselect = assemblies.some(a => a.id === defaultAsmId) ? defaultAsmId : assemblies[0].id;
  const asmOptions = assemblies.map(a => `<option value="${a.id}" ${a.id === preselect ? 'selected' : ''}>${escapeHtml(a.name || a.fileName)}</option>`).join('');
  const bodyHtml = `
    <p class="dialog-text">Decompile an assembly into a C# project (<code>.csproj</code> and <code>.cs</code> files) with ILSpy's WholeProjectDecompiler, then download it as a ZIP archive.</p>
    <div class="opt-row">
      <label class="opt-label" for="export-assembly">Assembly</label>
      <select id="export-assembly" class="select">${asmOptions}</select>
    </div>
    <div class="option-grid export-options">
      ${checkboxHtml('export', 'useSdkStyleProjectFormat', 'Use SDK-style project format', 'Generate an SDK-style .csproj (recommended; no HintPaths for bundled framework references).', settings.decompiler.useSdkStyleProjectFormat)}
      ${checkboxHtml('export', 'useNestedDirectoriesForNamespaces', 'Use nested directories for namespaces', 'Place generated .cs files in folders that mirror their namespaces.', settings.decompiler.useNestedDirectoriesForNamespaces)}
    </div>
    <p class="opt-description">The export uses the current C# language version and decompiler options from Options. Framework references are emitted as normal references because the browser has no access to the local GAC.</p>
    <div class="dialog-error" hidden></div>
    <div class="export-progress" id="export-progress" hidden><span class="spinner"></span><span id="export-progress-text">Decompiling project…</span></div>
  `;

  openModal({
    title: 'Export to Project',
    iconHtml: iconStackHtml('ExportOverlay', [], 16),
    bodyHtml,
    width: '560px',
    buttons: [
      { label: 'Cancel' },
      {
        label: 'Export ZIP', variant: 'primary', id: 'export-go',
        onClick: async ({ body, dialog }) => {
          const asmId = Number(body.querySelector('#export-assembly').value);
          const asm = assemblies.find(a => a.id === asmId);
          const options = {
            ...decompilerOptionsFromSettings(settings),
            useSdkStyleProjectFormat: !!body.querySelector('[data-opt="useSdkStyleProjectFormat"]')?.checked,
            useNestedDirectoriesForNamespaces: !!body.querySelector('[data-opt="useNestedDirectoriesForNamespaces"]')?.checked
          };
          const errorBox = body.querySelector('.dialog-error');
          errorBox.hidden = true;
          const progress = body.querySelector('#export-progress');
          const progressText = body.querySelector('#export-progress-text');
          const go = dialog?.querySelector('#export-go') || document.getElementById('export-go');
          const controls = (body || dialog).querySelectorAll('select, input');
          progress.hidden = false;
          if (go) { go.disabled = true; go.textContent = 'Exporting…'; }
          controls.forEach(el => { el.disabled = true; });
          progressText.textContent = 'Decompiling project to C#…';
          await nextPaint();
          try {
            const result = await onExport(asmId, options);
            progressText.textContent = 'Packaging ZIP archive…';
            await nextPaint();
            const bytes = result.bytes;
            const zipName = sanitizeFilename(result.fileName || (asm?.name || 'Project'), 'Project') + '.zip';
            downloadBytes(bytes, zipName, 'application/zip');
            toast(`Exported ${zipName} (${formatBytes(bytes.length)})`, 'success', 4200);
            return true;
          } catch (error) {
            progress.hidden = true;
            if (go) { go.disabled = false; go.textContent = 'Export ZIP'; }
            controls.forEach(el => { el.disabled = false; });
            errorBox.textContent = cleanError(error);
            errorBox.hidden = false;
            return false;
          }
        }
      }
    ],
    onMount: ({ body }) => {
      const mode = body.querySelector('#export-assembly');
      mode?.focus();
    }
  });
}

// ---------------------------------------------------------------------------
// Keyboard shortcuts dialog
// ---------------------------------------------------------------------------

export function openShortcutsDialog() {
  const rows = [
    ['Ctrl + O', 'Open an assembly file'],
    ['Ctrl + S', 'Export the selected assembly to a project'],
    ['Ctrl + W', 'Close the active tab'],
    ['Ctrl + Shift + W', 'Close all tabs'],
    ['Ctrl + Tab / Ctrl + Shift + Tab', 'Next / previous tab'],
    ['Ctrl + F', 'Find in the decompiled code view'],
    ['Ctrl + Shift + F', 'Show or hide the Search pane'],
    ['Ctrl + C', 'Copy selected text (or whole document when nothing is selected)'],
    ['Ctrl + A', 'Select all text in the code view'],
    ['Ctrl + + / Ctrl + −', 'Increase / decrease editor font size'],
    ['Ctrl + 0', 'Reset editor font size'],
    ['F5', 'Refresh (re-decompile) the active node'],
    ['Alt + ← / Alt + →', 'Navigate backward / forward in history'],
    ['↑ / ↓', 'Move through tree nodes or search results'],
    ['→ / ←', 'Expand / collapse tree nodes'],
    ['Enter', 'Open the selected tree node or search result'],
    ['Esc', 'Close a dialog, menu or the search panel']
  ];
  const html = `<table class="shortcut-table"><thead><tr><th>Shortcut</th><th>Action</th></tr></thead><tbody>${rows.map(([k, v]) => `<tr><td><kbd>${escapeHtml(k)}</kbd></td><td>${escapeHtml(v)}</td></tr>`).join('')}</tbody></table>
    <p class="opt-description">On macOS, use ⌘ in place of Ctrl. CodeMirror's built-in search panel opens with Ctrl + F inside the code view.</p>`;
  openModal({
    title: 'Keyboard Shortcuts',
    iconHtml: iconStackHtml('Method', [], 16),
    bodyHtml: html,
    width: '620px',
    buttons: [{ label: 'Close', variant: 'primary', autofocus: true }]
  });
}
