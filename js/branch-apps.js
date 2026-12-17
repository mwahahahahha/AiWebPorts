// Branch apps: catalog synced from GitHub on start, service-worker proxy control
// and the optional offline cache switch.
import { state, setSetting, getKv, setKv } from './state.js';

const REPO = 'mwahahahahha/AiWebPorts';
const CATALOG_URL = `https://raw.githubusercontent.com/${REPO}/main/branches.json`;

export const FALLBACK_BRANCH_APPS = [
  {
    id: 'retdec', name: 'RetDec', branch: 'RetDec', repoPath: 'web', entry: 'index.html', source: 'github',
    branchUrl: `https://github.com/${REPO}/tree/RetDec`,
    description: 'RetDec v5.0 machine-code decompiler. Original C++/LLVM engine compiled to WebAssembly. Runs locally in a Web Worker.',
    license: 'MIT', sizeHint: '~34 MB',
  },
  {
    id: 'rizin', name: 'Rizin', branch: 'Rizin', repoPath: 'src', entry: 'index.html', source: 'live',
    liveUrl: 'https://rizin.pages.dev/', branchUrl: `https://github.com/${REPO}/tree/Rizin`,
    description: 'RzWeb browser UI for the Rizin reverse-engineering framework (WebAssembly). The branch holds the React/TypeScript source; this app opens the live build.',
    license: 'LGPL-3.0-only', sizeHint: 'Live app',
  },
  {
    id: 'angr', name: 'angr', branch: 'angr', repoPath: 'web', entry: 'index.html', source: 'github',
    fallbackUrl: 'https://angr-9-2-99-web-port-kukctc-preview.freebuff.site/', branchUrl: `https://github.com/${REPO}/tree/angr`,
    description: 'angr 9.2.99 binary analysis platform. Runs in a Web Worker on Pyodide with 37 local wheels, disassembly, decompiler, call graph and symbolic execution.',
    license: 'BSD-2-Clause / GPL-2.0', sizeHint: '~25 MB + Pyodide CDN',
  },
  {
    id: 'ghidra', name: 'Ghidra', branch: 'ghidra', repoPath: 'web', entry: 'index.html', source: 'live',
    liveUrl: 'https://ghidra-12-2-web-port-c2vnup.freebuff.site/', branchUrl: `https://github.com/${REPO}/tree/ghidra`,
    description: 'Ghidra 12.2 software reverse-engineering suite on CheerpJ 5.0 (browser JVM). The branch holds the launcher and web shell; the live site serves the generated runtime.',
    license: 'Apache-2.0', sizeHint: '~100 MB on first start',
  },
  {
    id: 'mindustry', name: 'Mindustry', branch: 'mindustry', repoPath: 'site', entry: 'index.html', source: 'github',
    branchUrl: `https://github.com/${REPO}/tree/mindustry`,
    description: 'Mindustry v160.7 factory tower-defense RTS. Campaign, sandbox and local saves. TeaVM engine with WebGL 2 and WebAssembly audio.',
    license: 'GPL-3.0', sizeHint: '~98 MB',
  },
  {
    id: 'frida', name: 'Frida', branch: 'frida', repoPath: 'web', entry: 'index.html', source: 'github',
    branchUrl: `https://github.com/${REPO}/tree/frida`,
    description: 'Frida 17.32.1 dynamic instrumentation toolkit ported to the browser. IDE, Frida CLI/REPL terminal and live Browser Lab targets, plus real remote frida-server support over WebSocket.',
    license: 'MIT (port) / LGPL-2.0+ with WxWindows exception (Frida)', sizeHint: '~3 MB',
  },
  {
    id: 'binwalk', name: 'Binwalk', branch: 'binwalk', repoPath: 'web', entry: 'index.html', source: 'github',
    fallbackUrl: 'https://binwalk-3-1-1-web-port-jh43gm-preview.freebuff.site/', branchUrl: `https://github.com/${REPO}/tree/binwalk`,
    description: 'Binwalk 3.1.1 firmware analysis tool. Original Rust engine compiled to WebAssembly: 111 signatures, 40 built-in extractors, recursive extraction, carving, entropy graphs and JSON logs. Runs fully in a Web Worker.',
    license: 'MIT', sizeHint: '~1.3 MB',
  },
  {
    id: 'wireshark', name: 'Wireshark', branch: 'Wireshark', repoPath: 'web', entry: 'index.html', source: 'github',
    branchUrl: `https://github.com/${REPO}/tree/Wireshark`,
    description: 'Wireshark 5.0.0 network protocol analyzer running in the browser on the real Wireshark engine compiled to WebAssembly. Open or capture packet files, apply display filters, inspect dissections, follow streams, export objects and graph traffic with 3,154 protocols.',
    license: 'GPL-2.0-or-later', sizeHint: '~22 MB',
  },
  {
    id: 'jadx', name: 'JADX', branch: 'Jadx', repoPath: 'web', entry: 'index.html', source: 'github',
    branchUrl: `https://github.com/${REPO}/tree/Jadx`,
    description: 'JADX — Dex to Java decompiler. Original JADX Swing GUI on CheerpJ 5.0 (browser JVM): open APK, DEX, JAR, AAB, XAPK and Smali files, browse decompiled code and export sources as ZIP.',
    license: 'Apache-2.0', sizeHint: '~66 MB + CheerpJ 5.0 runtime',
  },
  {
    id: 'ilspy', name: 'ILSpy', branch: 'ILSpy', repoPath: 'site', entry: 'index.html', source: 'github',
    branchUrl: `https://github.com/${REPO}/tree/ILSpy`,
    description: 'ILSpy 11.3 .NET assembly browser and decompiler. Real ICSharpCode.Decompiler engine compiled to WebAssembly. Open .NET assemblies and DLLs, browse types, metadata tables, heaps and resources, decompile to C# or IL, and export projects as ZIP.',
    license: 'MIT', sizeHint: '~24 MB',
  },
];

let catalog = FALLBACK_BRANCH_APPS.map(a => ({ ...a }));
let catalogSource = 'local';
let swState = { supported: false, ready: false, error: null, registration: null };
let swListenersAttached = false;
let initPromise = null;
const listeners = new Set();

function emitChange() {
  window.dispatchEvent(new CustomEvent('branches-change', { detail: { source: catalogSource, sw: { ...swState, registration: undefined } } }));
  for (const fn of listeners) { try { fn(); } catch (_) {} }
}

export function onBranchesChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getBranchCatalog() {
  return catalog.map(a => ({ ...a }));
}

export function getBranchCatalogSource() {
  return catalogSource;
}

export function getBranchApp(id) {
  return catalog.find(a => a.id === String(id || '').toLowerCase()) || null;
}

export function getBranchServiceWorkerState() {
  return { supported: swState.supported, ready: swState.ready, error: swState.error, controlled: !!(navigator.serviceWorker && navigator.serviceWorker.controller) };
}

function normalizeCatalog(data) {
  if (!data || !Array.isArray(data.apps)) return null;
  const map = new Map(FALLBACK_BRANCH_APPS.map(a => [a.id, a]));
  const out = [];
  for (const raw of data.apps) {
    if (!raw || !raw.id) continue;
    const base = map.get(raw.id) || {};
    const app = { ...base, ...raw, id: String(raw.id).toLowerCase() };
    if (!app.name || !app.branch || !app.description) continue;
    if (!app.entry) app.entry = 'index.html';
    if (!['github', 'live'].includes(app.source)) app.source = base.source || 'live';
    app.branchUrl = app.branchUrl || `https://github.com/${REPO}/tree/${app.branch}`;
    out.push(app);
  }
  return out.length ? out : null;
}

export async function initBranchApps() {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    // Optional cached snapshot from a previous GitHub sync.
    try {
      if (state.ready) {
        const snap = await getKv('branches:catalog', null);
        if (snap && snap.apps) {
          const normalized = normalizeCatalog(snap);
          if (normalized) { catalog = normalized; catalogSource = snap.source === 'github' ? 'github-cache' : catalogSource; }
        }
      }
    } catch (_) {}

    await registerServiceWorker();
    await notifyCacheMode(!!state.settings.branchCache);
    if (!swListenersAttached) {
      swListenersAttached = true;
      window.addEventListener('settings-change', e => {
        const key = e.detail?.key || '*';
        if (key === '*' || key === 'branchCache') notifyCacheMode(!!state.settings.branchCache);
      });
    }

    // Read the live branch catalog from GitHub in the background.
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 9000);
      const res = await fetch(CATALOG_URL + '?t=' + Date.now(), { cache: 'no-store', signal: ctrl.signal });
      clearTimeout(timer);
      if (res.ok) {
        const data = await res.json();
        const normalized = normalizeCatalog(data);
        if (normalized) {
          catalog = normalized;
          catalogSource = 'github';
          if (state.settings.branchCache) {
            try { await setKv('branches:catalog', { source: 'github', fetchedAt: Date.now(), apps: catalog }); } catch (_) {}
          }
          emitChange();
        }
      }
    } catch (_) { /* offline or blocked: baked catalog stays active */ }
    emitChange();
  })();
  return initPromise;
}

async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) { swState = { supported: false, ready: false, error: 'Service workers are not supported in this browser.', registration: null }; return; }
  if (!window.isSecureContext) { swState = { supported: false, ready: false, error: 'GitHub branch apps need HTTPS or localhost.', registration: null }; return; }
  swState.supported = true;
  try {
    const registration = await navigator.serviceWorker.register('sw.js');
    swState.registration = registration;
    await Promise.race([
      navigator.serviceWorker.ready,
      new Promise((_, reject) => setTimeout(() => reject(new Error('Service worker start timed out.')), 6000)),
    ]);
    swState.ready = true;
    swState.error = null;
    if (!swState.bound) {
      swState.bound = true;
      navigator.serviceWorker.addEventListener('controllerchange', () => { notifyCacheMode(!!state.settings.branchCache); emitChange(); });
    }
  } catch (err) {
    swState.ready = false;
    swState.error = String(err && err.message || err);
  }
}

function swTarget() {
  if (!('serviceWorker' in navigator)) return null;
  return navigator.serviceWorker.controller || swState.registration?.active || null;
}

export async function notifyCacheMode(enabled) {
  const target = swTarget();
  if (!target) return { ok: false, pending: true };
  return postMessageToSw({ type: 'branch-cache-mode', enabled: !!enabled }, target);
}

function postMessageToSw(message, target = swTarget(), timeoutMs = 4000) {
  return new Promise(resolve => {
    if (!target) { resolve(null); return; }
    try {
      const channel = new MessageChannel();
      let done = false;
      const finish = val => { if (!done) { done = true; clearTimeout(timer); resolve(val); } };
      const timer = setTimeout(() => finish(null), timeoutMs);
      channel.port1.onmessage = e => finish(e.data);
      target.postMessage(message, [channel.port2]);
    } catch (_) { resolve(null); }
  });
}

export async function setBranchCacheEnabled(enabled) {
  const value = !!enabled;
  await setSetting('branchCache', value);
  await notifyCacheMode(value);
  emitChange();
  return value;
}

export async function getBranchCacheStatus() {
  const target = swTarget();
  if (!target) return { ok: false, enabled: !!state.settings.branchCache, entries: 0, bytes: 0, pending: true };
  const res = await postMessageToSw({ type: 'branch-cache-status' }, target);
  return res || { ok: false, enabled: !!state.settings.branchCache, entries: 0, bytes: 0 };
}

export async function clearBranchCache() {
  const res = await postMessageToSw({ type: 'clear-branch-cache' });
  emitChange();
  return res || { ok: false };
}

export function branchAppUrl(app) {
  if (!app) return 'about:blank';
  if (app.source === 'github') {
    const entry = String(app.entry || 'index.html').replace(/^\/+/, '');
    return new URL(`webapps/${app.id}/${entry}`, document.baseURI).href;
  }
  return app.liveUrl || 'about:blank';
}

export function branchAppSourceText(app) {
  if (!app) return '';
  if (app.source === 'github') return `GitHub branch · ${app.branch}/${app.repoPath}`;
  return `Live build · ${app.branch} branch source`;
}
