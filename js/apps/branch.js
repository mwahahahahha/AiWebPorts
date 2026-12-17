// GitHub branch apps: RetDec, Rizin, angr, Ghidra, Mindustry, Frida and Binwalk and Wireshark in OS windows.
import { G } from '../data.js';
import { state } from '../state.js';
import { esc, formatBytes } from '../util.js';
import { showToast } from '../ui.js';
import {
  getBranchApp, getBranchServiceWorkerState, getBranchCatalogSource, branchAppUrl, branchAppSourceText,
  setBranchCacheEnabled, getBranchCacheStatus, clearBranchCache, onBranchesChange,
} from '../branch-apps.js';

export async function mountBranchApp(ctx, appId) {
  const root = ctx.root;
  ctx.setChromeClass('branch-window');
  const app = getBranchApp(appId) || { id: appId, name: appId, source: 'live', branch: appId, repoPath: 'web', entry: 'index.html' };
  const S = { loaded: false, usingFallback: false, cache: null, slowTimer: null };
  const sw = getBranchServiceWorkerState();

  root.innerHTML = `<div class="branch-app">
    <header class="branch-bar">
      <div class="branch-id">
        <img src="${esc(ctx.meta.icon)}" width="28" height="28" alt="">
        <div class="branch-id-text">
          <div class="branch-name">${esc(app.name)} <span class="branch-tag" data-branch-tag></span></div>
          <div class="branch-sub" data-branch-sub></div>
        </div>
      </div>
      <div class="branch-actions">
        <span class="branch-status" data-branch-status>Connecting…</span>
        <button type="button" class="branch-btn branch-cache-btn" data-branch="cache" title="Save branch app files in the browser cache for offline use"></button>
        <button type="button" class="branch-btn" data-branch="reload" title="Reload app"><span class="glyph">${G.refresh}</span><span>Reload</span></button>
        <a class="branch-btn" data-branch="popout" target="_blank" rel="noopener" title="Open in a new browser tab"><span class="glyph">${G.openExternal}</span><span>New tab</span></a>
      </div>
    </header>
    <div class="branch-stage">
      <iframe class="branch-frame" title="${esc(app.name)}" allow="clipboard-read; clipboard-write; fullscreen" allowfullscreen></iframe>
      <div class="branch-loading" data-branch-loading>
        <div class="branch-spinner" aria-hidden="true"></div>
        <div class="branch-loading-title">Starting ${esc(app.name)}…</div>
        <div class="branch-loading-text" data-branch-loading-text></div>
        <div class="branch-loading-hint" data-branch-hint></div>
      </div>
      <div class="branch-error" data-branch-error hidden>
        <div class="glyph">${G.warning}</div>
        <div class="branch-error-title">Could not start ${esc(app.name)}</div>
        <div class="branch-error-text" data-branch-error-text></div>
        <div class="branch-error-actions">
          <button type="button" class="btn primary" data-branch="retry">Try again</button>
          <a class="btn" data-branch="branch-link" target="_blank" rel="noopener">Open branch on GitHub</a>
        </div>
      </div>
    </div>
  </div>`;

  const frame = root.querySelector('.branch-frame');
  const loadingEl = root.querySelector('[data-branch-loading]');
  const errorEl = root.querySelector('[data-branch-error]');
  const statusEl = root.querySelector('[data-branch-status]');
  const tagEl = root.querySelector('[data-branch-tag]');
  const subEl = root.querySelector('[data-branch-sub]');
  const cacheBtn = root.querySelector('[data-branch="cache"]');
  const popoutEl = root.querySelector('[data-branch="popout"]');
  const branchLink = root.querySelector('[data-branch="branch-link"]');
  const loadingText = root.querySelector('[data-branch-loading-text]');
  const hintEl = root.querySelector('[data-branch-hint]');
  const errorText = root.querySelector('[data-branch-error-text]');

  branchLink.href = app.branchUrl || '#';

  function currentUrl() {
    if (S.usingFallback && app.fallbackUrl) return app.fallbackUrl;
    return branchAppUrl(app);
  }

  async function refreshCacheUi() {
    const fromGitHub = app.source === 'github' && !S.usingFallback;
    const cacheAvailable = app.source === 'github';
    cacheBtn.hidden = !cacheAvailable;
    const on = cacheAvailable && !S.usingFallback && !!state.settings.branchCache;
    cacheBtn.classList.toggle('on', on);
    cacheBtn.textContent = on ? 'Cache: On' : 'Cache: Off';
    cacheBtn.title = on ? 'Branch app files are saved to the browser cache. Click to turn off.' : 'Click to save branch app files to the browser cache for offline use.';
    tagEl.textContent = app.source === 'github'
      ? (S.usingFallback ? 'Live fallback' : (on ? 'GitHub · cached' : 'GitHub live'))
      : 'Live build';
    subEl.textContent = `${branchAppSourceText(app)} · ${app.license || ''}`;
    if (fromGitHub) {
      let info = '';
      if (on) {
        const st = await getBranchCacheStatus();
        if (st && st.ok && st.entries) info = ` · ${st.entries} cached file${st.entries === 1 ? '' : 's'} (${formatBytes(st.bytes || 0)})`;
      }
      statusEl.textContent = S.loaded ? (on ? 'Saved to cache' : 'Loaded from GitHub') + info : 'Loading from GitHub…';
    } else {
      statusEl.textContent = S.loaded ? 'Live site' : 'Connecting…';
    }
  }

  function showError(message) {
    errorEl.hidden = false;
    loadingEl.classList.add('hide');
    errorText.textContent = message;
    statusEl.textContent = 'Unavailable';
  }

  function start() {
    S.loaded = false;
    S.usingFallback = false;
    if (S.slowTimer) clearTimeout(S.slowTimer);
    errorEl.hidden = true;
    loadingEl.classList.remove('hide');
    const info = getBranchServiceWorkerState();
    if (app.source === 'github') {
      if (!info.ready) {
        if (app.fallbackUrl) {
          S.usingFallback = true;
          loadingText.textContent = 'GitHub proxy is not ready. Loading the live deployment instead…';
          hintEl.textContent = app.fallbackUrl;
        } else {
          const reason = info.error || 'Service workers need HTTPS or localhost.';
          showError(`This app is read from the ${app.branch} branch on GitHub through a service worker. ${reason} Open it over HTTPS or localhost to use it.`);
          return;
        }
      } else {
        loadingText.textContent = `Reading files from GitHub branch ${app.branch}/${app.repoPath}…`;
        hintEl.textContent = state.settings.branchCache
          ? 'Cache is on: files loaded now are saved for offline use.'
          : 'Optional: turn on Cache to save these files for offline use.';
      }
      const url = currentUrl();
      popoutEl.href = url;
      try { if (frame.dataset.loaded === '1') { frame.src = 'about:blank'; awaitTick(() => { frame.src = url; }); } else { frame.src = url; } } catch (_) { frame.src = url; }
      S.slowTimer = setTimeout(() => {
        if (!S.loaded) hintEl.textContent = 'Still loading. Big engine files can take a while on the first start.';
      }, 9000);
    } else {
      const url = app.liveUrl || '';
      if (!url) { showError('No live URL is set for this app in branches.json.'); return; }
      loadingText.textContent = `Connecting to the live ${app.name} deployment…`;
      hintEl.textContent = app.sizeHint ? `First start: ${app.sizeHint}. Later starts use the browser cache.` : '';
      popoutEl.href = url;
      frame.dataset.loaded = '0';
      frame.src = url;
      S.slowTimer = setTimeout(() => {
        if (!S.loaded) hintEl.textContent = 'Still loading. The browser JVM or runtime can take up to a minute on the first start.';
      }, 10000);
    }
    refreshCacheUi();
  }

  function awaitTick(fn) { setTimeout(fn, 60); }

  frame.addEventListener('load', () => {
    if (!frame.src || frame.src === 'about:blank') return;
    S.loaded = true;
    frame.dataset.loaded = '1';
    if (S.slowTimer) clearTimeout(S.slowTimer);
    // Same-origin proxied apps can be checked for proxy errors.
    if (!S.usingFallback && app.source === 'github') {
      try {
        const doc = frame.contentDocument;
        const text = (doc && doc.body ? doc.body.textContent || '' : '').trim();
        if (text.startsWith('GitHub returned HTTP') || text.startsWith('Could not reach GitHub') || text.startsWith('Unknown branch app')) {
          S.loaded = false;
          showError(text);
          refreshCacheUi();
          return;
        }
      } catch (_) {}
    }
    loadingEl.classList.add('hide');
    refreshCacheUi();
  });
  frame.addEventListener('error', () => {
    if (app.fallbackUrl && !S.usingFallback) { S.usingFallback = true; frame.src = app.fallbackUrl; refreshCacheUi(); return; }
    showError('The page could not be loaded. Check your connection and try again.');
  });

  root.addEventListener('click', async e => {
    const btn = e.target.closest('[data-branch]');
    if (!btn) return;
    const action = btn.dataset.branch;
    if (action === 'reload') {
      if (app.source === 'live' || S.usingFallback) { start(); }
      else { start(); }
    } else if (action === 'retry') {
      start();
    } else if (action === 'cache') {
      if (app.source !== 'github') {
        showToast({ title: app.name, body: 'This app runs from its live deployment. The cache switch applies to apps read from GitHub.' });
        return;
      }
      const next = !state.settings.branchCache;
      await setBranchCacheEnabled(next);
      await refreshCacheUi();
      showToast({ title: 'Branch app cache', body: next ? 'Cache is on. Files loaded from GitHub are saved for offline use.' : 'Cache is off. Files load from GitHub each time.' });
    }
  });

  const offBranches = onBranchesChange(() => refreshCacheUi());
  const onSettings = e => {
    const key = e.detail?.key || '*';
    if (key === '*' || key === 'branchCache') refreshCacheUi();
  };
  window.addEventListener('settings-change', onSettings);

  ctx.setTitle(`${app.name} (${app.source === 'github' ? 'GitHub' : 'Live'})`);
  refreshCacheUi();
  start();

  return {
    onArgs(args) { if (args?.reload) start(); },
    onClose() {
      offBranches();
      window.removeEventListener('settings-change', onSettings);
      if (S.slowTimer) clearTimeout(S.slowTimer);
      try { frame.src = 'about:blank'; } catch (_) {}
    },
  };
}

export const mountRetDec = ctx => mountBranchApp(ctx, 'retdec');
export const mountRizin = ctx => mountBranchApp(ctx, 'rizin');
export const mountAngr = ctx => mountBranchApp(ctx, 'angr');
export const mountGhidra = ctx => mountBranchApp(ctx, 'ghidra');
export const mountMindustry = ctx => mountBranchApp(ctx, 'mindustry');
export const mountFrida = ctx => mountBranchApp(ctx, 'frida');
export const mountBinwalk = ctx => mountBranchApp(ctx, 'binwalk');
export const mountWireshark = ctx => mountBranchApp(ctx, 'wireshark');
export const mountIlspy = ctx => mountBranchApp(ctx, 'ilspy');
