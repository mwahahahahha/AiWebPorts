/* Mindustry Web — page host.
 * Runs the TeaVM game engine (assets/engine/mindustry.js) with the wasmga host protocol,
 * keeps player files in IndexedDB, and provides loading, backup and offline-cache controls.
 */
(() => {
  'use strict';

  const GAME_VERSION = '160.7';
  const CACHE_NAME = 'mindustry-web-v160.7-4';
  const DB_NAME = 'mindustry-web';
  const DB_VERSION = 1;
  const STORE = 'files';
  const MUTE_KEY = 'mindustry-web-muted';
  const CORE_PATH = 'assets/paks/mindustry-core.pak';
  const MUSIC_PATH = 'assets/paks/mindustry-music.pak';
  const ENGINE_BASE = new URL('assets/engine/', document.baseURI).href;
  const CORE_BYTES = 41995534;
  const OFFLINE_FILES = [
    'index.html',
    'about.html',
    'styles.css',
    'app.js',
    'manifest.webmanifest',
    'README.md',
    'TESTING.md',
    'COMPATIBILITY.md',
    'NOTICE.md',
    'ASSET-LICENSES.md',
    'LICENSE',
    'assets/brand/logo.png',
    'assets/brand/icon.png',
    'assets/brand/hero.png',
    'assets/engine/arc-natives.js',
    'assets/engine/arc-natives.wasm',
    'assets/engine/mindustry.js',
    'assets/engine/mindustry-host.js',
    'assets/paks/mindustry-core.pak',
    'assets/paks/mindustry-music.pak'
  ];

  const $ = (id) => document.getElementById(id);
  const ui = {};
  const state = {
    phase: 'splash',
    busy: false,
    db: null,
    dbError: null,
    dbReady: null,
    savedRecords: [],
    meta: new Map(),
    host: null,
    hostVersionSeen: 0,
    pendingWrites: new Set(),
    pendingDeletes: new Set(),
    syncing: null,
    syncAgain: false,
    flushTimer: 0,
    pollTimer: 0,
    pollCount: 0,
    lastSavedAt: 0,
    saveStatus: 'idle',
    saveError: null,
    saveErrorShown: false,
    muted: readMuted(),
    blockingSync: false,
    offlineCaching: false,
    swReady: false,
    offlineReady: false,
    logs: [],
    readyFired: false,
    readyResolve: null,
    readyReject: null,
    readyTimer: 0,
    crashMessage: '',
    fatalShown: false,
    exiting: false,
    lifecycleAttached: false
  };

  /* ───────────────────────────── Small helpers ───────────────────────────── */

  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function readMuted() {
    try {
      return localStorage.getItem(MUTE_KEY) === '1';
    } catch (err) {
      return false;
    }
  }

  function writeMuted(muted) {
    try {
      localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
    } catch (err) {
      /* private mode or blocked storage: the setting lasts for this tab only */
    }
  }

  function humanBytes(bytes) {
    const n = Number(bytes) || 0;
    if (n < 1024) return `${Math.round(n)} B`;
    const units = ['KB', 'MB', 'GB'];
    let value = n;
    let unit = -1;
    do {
      value /= 1024;
      unit++;
    } while (value >= 1024 && unit < units.length - 1);
    return `${value.toFixed(value >= 100 ? 0 : value >= 10 ? 1 : 2)} ${units[unit]}`;
  }

  function formatTime(timestamp) {
    try {
      return new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch (err) {
      return '';
    }
  }

  function fileTimestamp() {
    const d = new Date();
    const p = (v) => String(v).padStart(2, '0');
    return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
  }

  function isUserPath(path) {
    return typeof path === 'string' && path.startsWith('/data/');
  }

  function asBytes(data) {
    if (data instanceof Uint8Array) return data;
    if (data instanceof Int8Array) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    if (data instanceof ArrayBuffer) return new Uint8Array(data);
    if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    if (Array.isArray(data)) return Uint8Array.from(data);
    throw new TypeError('Unknown file data');
  }

  function asInt8(data) {
    const bytes = asBytes(data);
    return new Int8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  function bytesToBase64(bytes) {
    const chunk = 0x8000;
    let binary = '';
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  function base64ToBytes(text) {
    const binary = atob(text);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
    return out;
  }

  function toast(message, kind = 'info', ms = 3800) {
    if (!ui.toasts) return;
    const el = document.createElement('div');
    el.className = 'toast';
    el.dataset.kind = kind;
    el.textContent = message;
    ui.toasts.appendChild(el);
    while (ui.toasts.children.length > 3) ui.toasts.firstElementChild.remove();
    setTimeout(() => {
      el.classList.add('is-out');
      setTimeout(() => el.remove(), 240);
    }, ms);
  }

  function rememberLog(message) {
    const text = String(message == null ? '' : message);
    const stamp = new Date().toLocaleTimeString([], { hour12: false });
    state.logs.push(`[${stamp}] ${text}`);
    if (state.logs.length > 120) state.logs.splice(0, state.logs.length - 120);
    if (/\[(ERROR|WARN)\]/i.test(text)) console.warn('[mindustry]', text);
  }

  function recentLogs() {
    return state.logs.slice(-35).join('\n');
  }

  /* ───────────────────────────── IndexedDB storage ───────────────────────────── */

  function openDatabase() {
    return new Promise((resolve, reject) => {
      let request;
      try {
        request = indexedDB.open(DB_NAME, DB_VERSION);
      } catch (err) {
        reject(err);
        return;
      }
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'path' });
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          try { db.close(); } catch (err) { /* ignore */ }
        };
        resolve(db);
      };
      request.onerror = () => reject(request.error || new Error('Could not open browser storage.'));
      request.onblocked = () => reject(new Error('Browser storage is blocked by another tab or window.'));
    });
  }

  function transactionDone(tx) {
    return new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Storage write failed.'));
      tx.onabort = () => reject(tx.error || new Error('Storage write was stopped.'));
    });
  }

  function readAllFiles(db) {
    return new Promise((resolve, reject) => {
      let rows = [];
      let tx;
      try {
        tx = db.transaction(STORE, 'readonly');
      } catch (err) {
        reject(err);
        return;
      }
      const request = tx.objectStore(STORE).getAll();
      request.onsuccess = () => { rows = request.result || []; };
      tx.oncomplete = () => resolve(rows);
      tx.onerror = () => reject(tx.error || new Error('Could not read local saves.'));
      tx.onabort = () => reject(tx.error || new Error('Could not read local saves.'));
    });
  }

  function writeFiles(db, entries, deletes) {
    if ((!entries || !entries.length) && (!deletes || !deletes.length)) return Promise.resolve();
    let tx;
    try {
      tx = db.transaction(STORE, 'readwrite');
    } catch (err) {
      return Promise.reject(err);
    }
    const store = tx.objectStore(STORE);
    for (const entry of entries) store.put(entry);
    for (const path of deletes) store.delete(path);
    return transactionDone(tx);
  }

  function clearFiles(db) {
    let tx;
    try {
      tx = db.transaction(STORE, 'readwrite');
    } catch (err) {
      return Promise.reject(err);
    }
    tx.objectStore(STORE).clear();
    return transactionDone(tx);
  }

  function normalizeStoredRecord(record) {
    if (!record || !isUserPath(record.path)) return null;
    try {
      return {
        path: record.path,
        data: asBytes(record.data),
        modified: Number(record.modified) || 0
      };
    } catch (err) {
      return null;
    }
  }

  function initDatabase() {
    const opening = (async () => {
      if (!('indexedDB' in window)) throw new Error('IndexedDB is not supported by this browser.');
      state.db = await openDatabase();
      const rows = await readAllFiles(state.db);
      const records = rows.map(normalizeStoredRecord).filter(Boolean);
      state.savedRecords = records;
      state.meta = new Map(records.map((r) => [r.path, { modified: r.modified, size: r.data.byteLength }]));
    })();
    state.dbReady = opening.catch((err) => {
      state.dbError = err;
      state.db = null;
      state.savedRecords = [];
      state.meta = new Map();
      state.dbReady = null;
      console.warn('[mindustry-web] Local storage is unavailable:', err);
    }).then(() => {
      updateSavedHint();
      updateSaveState();
    });
    return state.dbReady;
  }

  function updateSavedHint() {
    if (!ui.savedHint) return;
    ui.savedHint.classList.remove('is-warn', 'is-saved');
    if (state.dbError) {
      ui.savedHint.textContent = 'Browser storage is unavailable here. You can play, but saves are lost when this tab closes.';
      ui.savedHint.classList.add('is-warn');
      return;
    }
    if (!state.db) {
      ui.savedHint.textContent = 'Checking local saves…';
      return;
    }
    const count = state.savedRecords.length;
    if (count > 0) {
      const saves = state.savedRecords.filter((r) => /\/saves\/[^/]+\.msav$/i.test(r.path) && !/-backup\.msav$/i.test(r.path)).length;
      ui.savedHint.textContent = saves > 0
        ? `Welcome back — ${saves} campaign save${saves === 1 ? '' : 's'} and ${count} stored file${count === 1 ? '' : 's'} found in this browser.`
        : `${count} stored file${count === 1 ? '' : 's'} found in this browser. Your setup is restored automatically.`;
      ui.savedHint.classList.add('is-saved');
    } else {
      ui.savedHint.textContent = 'Single-player saves stay in this browser. No account needed.';
    }
    const playLabel = ui.btnPlay && ui.btnPlay.querySelector('span');
    if (playLabel) playLabel.textContent = count > 0 ? 'Continue' : 'Play now';
  }

  /* ───────────────────────────── Save sync ───────────────────────────── */

  function updateSaveState(next) {
    if (next) state.saveStatus = next;
    let attr;
    let label;
    let title;
    if (state.dbError || !('indexedDB' in window)) {
      attr = 'unavailable';
      label = 'Not saved';
      title = 'Browser storage is unavailable. Saves last only for this tab.';
    } else if (state.saveStatus === 'error') {
      attr = 'error';
      label = 'Storage issue';
      title = 'Local saves could not be written. Open the port menu to export a backup.';
    } else if (state.phase === 'running') {
      const pending = state.pendingWrites.size > 0 || state.pendingDeletes.size > 0 || state.syncing || state.saveStatus === 'saving';
      if (pending) {
        attr = 'saving';
        label = 'Saving…';
        title = 'Writing your files to this browser.';
      } else if (state.lastSavedAt) {
        attr = 'saved';
        label = 'Saved';
        title = `All local files are saved (last write ${formatTime(state.lastSavedAt)}). Open the port menu.`;
      } else {
        attr = 'idle';
        label = 'Saves on';
        title = 'Saves are stored in this browser. Open the port menu.';
      }
    } else {
      attr = 'idle';
      label = 'Saves on';
      title = 'Local save status';
    }
    if (!ui.savePill) return;
    ui.savePill.dataset.state = attr;
    ui.saveLabel.textContent = label;
    ui.savePill.title = title;
    ui.savePill.setAttribute('aria-label', `Local save status: ${title}`);
  }

  function showSaveError(err) {
    if (state.saveErrorShown) return;
    state.saveErrorShown = true;
    const quota = err && (err.name === 'QuotaExceededError' || /quota/i.test(err.message || ''));
    toast(
      quota
        ? 'Browser storage is full. Export a backup from the port menu, then free some space.'
        : 'Could not write local saves. Open the port menu to export a backup.',
      'error',
      7000
    );
  }

  function queueWrite(path) {
    if (!isUserPath(path)) return;
    state.pendingDeletes.delete(path);
    state.pendingWrites.add(path);
    scheduleFlush(180);
  }

  function queueDelete(path) {
    if (!isUserPath(path)) return;
    state.pendingWrites.delete(path);
    state.pendingDeletes.add(path);
    scheduleFlush(180);
  }

  function scheduleFlush(ms = 180) {
    if (state.blockingSync) return;
    if (!state.db) {
      updateSaveState();
      return;
    }
    clearTimeout(state.flushTimer);
    state.flushTimer = setTimeout(() => {
      state.flushTimer = 0;
      flushSaves();
    }, ms);
    updateSaveState();
  }

  function flushSaves() {
    if (!state.db) {
      updateSaveState();
      return Promise.resolve();
    }
    if (state.blockingSync) return Promise.resolve();
    if (state.syncing) {
      state.syncAgain = true;
      return state.syncing;
    }
    clearTimeout(state.flushTimer);
    state.flushTimer = 0;
    let entries = [];
    let deleted = [];

    state.syncing = (async () => {
      let wrote = false;
      try {
        do {
          state.syncAgain = false;
          const writes = [...state.pendingWrites];
          state.pendingWrites.clear();
          const deletes = new Set(state.pendingDeletes);
          state.pendingDeletes.clear();
          entries = [];
          for (const path of writes) {
            const file = state.host && state.host.files.get(path);
            if (!file) {
              deletes.add(path);
              continue;
            }
            let bytes;
            try {
              bytes = asBytes(file.data);
            } catch (err) {
              continue;
            }
            entries.push({
              path,
              data: bytes.slice(),
              modified: Number(file.modified) || Date.now()
            });
          }
          for (const path of state.pendingWrites) deletes.delete(path);
          deleted = [...deletes];
          if (state.blockingSync) break;
          if (entries.length || deleted.length) {
            await writeFiles(state.db, entries, deleted);
            for (const entry of entries) {
              state.meta.set(entry.path, { modified: entry.modified, size: entry.data.byteLength });
            }
            for (const path of deleted) state.meta.delete(path);
            state.lastSavedAt = Date.now();
            wrote = true;
          }
          if (state.pendingWrites.size || state.pendingDeletes.size || state.syncAgain) state.syncAgain = true;
        } while (state.syncAgain && !state.blockingSync);

        state.saveError = null;
        state.saveErrorShown = false;
        updateSaveState(wrote ? 'saved' : 'idle');
        if (wrote) updateStorageInfo();
      } catch (err) {
        console.warn('[mindustry-web] Could not write local saves:', err);
        state.saveError = err;
        for (const entry of entries) state.pendingWrites.add(entry.path);
        for (const path of deleted) state.pendingDeletes.add(path);
        updateSaveState('error');
        showSaveError(err);
        scheduleFlush(6000);
      } finally {
        state.syncing = null;
        updateSaveState();
        // A write can be queued in the short window after the loop above exits but before
        // syncing is cleared. Its scheduled flush would then see syncing and do nothing, so
        // pick up any remaining work here instead of leaving the pill on "Saving…" forever.
        if (!state.blockingSync && (state.pendingWrites.size || state.pendingDeletes.size || state.syncAgain)) {
          state.syncAgain = false;
          scheduleFlush(180);
        }
      }
    })();
    return state.syncing;
  }

  function reconcileHost() {
    if (!state.host || state.blockingSync) return false;
    let changed = false;
    const version = state.host.version();
    if (version !== state.hostVersionSeen) {
      state.hostVersionSeen = version;
      changed = true;
    }
    state.pollCount++;
    if (!changed && state.pollCount % 8 !== 0) return false;

    for (const [path, file] of state.host.files) {
      if (!isUserPath(path)) continue;
      let size;
      try { size = asBytes(file.data).byteLength; } catch (err) { continue; }
      const known = state.meta.get(path);
      const modified = Number(file.modified) || 0;
      if (!known || known.modified !== modified || known.size !== size) {
        queueWrite(path);
        changed = true;
      }
    }
    for (const path of [...state.meta.keys()]) {
      if (!state.host.files.has(path)) {
        queueDelete(path);
        changed = true;
      }
    }
    return changed;
  }

  function hookHost(host) {
    state.hostVersionSeen = host.version();
    const originalStore = host.store.bind(host);
    const originalRemove = host.remove.bind(host);
    host.store = function (path, data, modified) {
      originalStore(path, data, modified);
      if (isUserPath(path)) queueWrite(path);
    };
    host.remove = function (path) {
      originalRemove(path);
      if (isUserPath(path)) queueDelete(path);
    };
    state.pollTimer = setInterval(() => {
      try { reconcileHost(); } catch (err) { console.warn('[mindustry-web] Save check failed:', err); }
    }, 1000);
  }

  async function updateStorageInfo() {
    if (!ui.drawer) return;
    if (state.dbError || !state.db) {
      ui.storageSummary.textContent = 'Browser storage is unavailable';
      ui.storageTime.textContent = 'You can play, but saves last only for this tab.';
      ui.storageQuota.textContent = '';
      return;
    }
    let count = 0;
    let bytes = 0;
    const files = state.host
      ? state.host.files
      : new Map(state.savedRecords.map((r) => [r.path, r]));
    for (const [path, file] of files) {
      if (!isUserPath(path)) continue;
      count++;
      try { bytes += asBytes(file.data).byteLength; } catch (err) { /* ignore unreadable temp view */ }
    }
    ui.storageSummary.textContent = `${count} file${count === 1 ? '' : 's'} · ${humanBytes(bytes)} kept in this browser`;
    if (state.lastSavedAt) {
      ui.storageTime.textContent = `Last file change saved at ${formatTime(state.lastSavedAt)}. Saves write automatically.`;
    } else if (state.phase === 'running') {
      ui.storageTime.textContent = 'Saves write to this browser automatically while you play.';
    } else {
      ui.storageTime.textContent = 'Saves write to this browser automatically when you play.';
    }
    let quotaLine = '';
    try {
      if (navigator.storage && typeof navigator.storage.estimate === 'function') {
        const estimate = await navigator.storage.estimate();
        if (estimate && estimate.quota) {
          quotaLine = `Browser storage used: ${humanBytes(estimate.usage || 0)} of ${humanBytes(estimate.quota)} available.`;
        }
      }
    } catch (err) { /* estimate is optional */ }
    ui.storageQuota.textContent = quotaLine;
  }

  async function requestPersistentStorage() {
    try {
      if (navigator.storage && typeof navigator.storage.persist === 'function') {
        const already = typeof navigator.storage.persisted === 'function' ? await navigator.storage.persisted() : false;
        if (!already) await navigator.storage.persist();
      }
    } catch (err) { /* optional */ }
  }

  /* ───────────────────────────── Backup, import, reset ───────────────────────────── */

  async function manualSync() {
    if (state.phase !== 'running' || !state.host) {
      toast('Start the game before syncing local files.', 'warn');
      return;
    }
    if (state.dbError || !state.db) {
      toast('Browser storage is unavailable in this session.', 'warn');
      return;
    }
    ui.btnSync.disabled = true;
    try {
      reconcileHost();
      await flushSaves();
      if (state.saveError) {
        toast(`Storage error: ${state.saveError.message || state.saveError.name}`, 'error', 6500);
      } else {
        updateStorageInfo();
        toast('Local files are saved in this browser.', 'ok', 2600);
      }
    } catch (err) {
      toast('Sync failed: ' + (err.message || err), 'error', 6000);
    } finally {
      ui.btnSync.disabled = false;
    }
  }

  async function exportBackup() {
    if (state.phase !== 'running' || !state.host) {
      toast('Start the game first. A backup is made from your live game files.', 'warn');
      return;
    }
    ui.btnExport.disabled = true;
    try {
      reconcileHost();
      await flushSaves();
      const files = {};
      let bytes = 0;
      let count = 0;
      for (const [path, file] of state.host.files) {
        if (!isUserPath(path)) continue;
        const data = asBytes(file.data);
        files[path] = { modified: Number(file.modified) || Date.now(), data: bytesToBase64(data) };
        bytes += data.byteLength;
        count++;
      }
      const payload = {
        app: 'mindustry-web',
        format: 1,
        gameVersion: GAME_VERSION,
        exportedAt: new Date().toISOString(),
        files
      };
      const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `mindustry-web-backup-${fileTimestamp()}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      toast(`Backup exported: ${count} file${count === 1 ? '' : 's'} (${humanBytes(bytes)}).`, 'ok', 4500);
    } catch (err) {
      console.warn('[mindustry-web] Export failed:', err);
      toast('Could not export a backup: ' + (err.message || err), 'error', 6500);
    } finally {
      ui.btnExport.disabled = false;
    }
  }

  async function handleImportFile() {
    const file = ui.importFile.files && ui.importFile.files[0];
    ui.importFile.value = '';
    if (!file) return;
    if (!state.db) {
      toast('Browser storage is unavailable, so a backup cannot be imported.', 'error');
      return;
    }
    try {
      if (file.size > 90 * 1024 * 1024) throw new Error('This backup file is too large (limit 90 MB).');
      let payload;
      try {
        payload = JSON.parse(await file.text());
      } catch (err) {
        throw new Error('This file is not valid JSON.');
      }
      if (!payload || payload.app !== 'mindustry-web' || payload.format !== 1 ||
          !payload.files || typeof payload.files !== 'object' || Array.isArray(payload.files)) {
        throw new Error('This is not a Mindustry Web backup file.');
      }
      const entries = [];
      let bytes = 0;
      for (const [path, record] of Object.entries(payload.files)) {
        if (!isUserPath(path) || path.includes('..') || path.includes('\\')) {
          throw new Error('The backup contains an invalid file path.');
        }
        if (!record || typeof record.data !== 'string') {
          throw new Error('The backup contains an invalid file entry.');
        }
        let data;
        try {
          data = base64ToBytes(record.data);
        } catch (err) {
          throw new Error('The backup contains damaged file data.');
        }
        entries.push({ path, data, modified: Number(record.modified) || Date.now() });
        bytes += data.byteLength;
      }
      const label = `${entries.length} file${entries.length === 1 ? '' : 's'} (${humanBytes(bytes)})`;
      const ok = window.confirm(
        `Replace all Mindustry data in this browser with ${label} from this backup?\n\n` +
        'Current local saves, settings, schematics and maps will be overwritten. The game will reload.'
      );
      if (!ok) return;

      state.blockingSync = true;
      clearTimeout(state.flushTimer);
      state.pendingWrites.clear();
      state.pendingDeletes.clear();
      clearInterval(state.pollTimer);
      await clearFiles(state.db);
      await writeFiles(state.db, entries, []);
      toast('Backup imported. Reloading…', 'ok', 1500);
      setTimeout(() => location.reload(), 350);
    } catch (err) {
      console.warn('[mindustry-web] Import failed:', err);
      toast('Import failed: ' + (err.message || err), 'error', 6500);
    }
  }

  async function resetLocalData() {
    if (!state.db) {
      toast('Browser storage is unavailable; there is no local data to erase.', 'warn');
      return;
    }
    const ok = window.confirm(
      'Erase all Mindustry data saved in this browser?\n\n' +
      'This permanently deletes campaign saves, settings, schematics and maps stored by the web port. ' +
      'Exported backup files are not affected.'
    );
    if (!ok) return;
    try {
      state.blockingSync = true;
      clearTimeout(state.flushTimer);
      state.pendingWrites.clear();
      state.pendingDeletes.clear();
      clearInterval(state.pollTimer);
      await clearFiles(state.db);
      state.meta.clear();
      state.savedRecords = [];
      toast('Local data erased. Reloading…', 'ok', 1500);
      setTimeout(() => location.reload(), 350);
    } catch (err) {
      state.blockingSync = false;
      console.warn('[mindustry-web] Reset failed:', err);
      toast('Could not erase local data: ' + (err.message || err), 'error', 6500);
    }
  }

  function reloadGame() {
    const ok = window.confirm('Reload the game?\n\nProgress since your last in-game save will be lost. Local saves stay in this browser.');
    if (!ok) return;
    state.blockingSync = true;
    try {
      reconcileHost();
      flushSaves();
    } catch (err) { /* flush is best effort here */ }
    location.reload();
  }

  /* ───────────────────────────── Service worker / offline cache ───────────────────────────── */

  function offlineSupported() {
    if (!('serviceWorker' in navigator) || !('caches' in window)) return false;
    return location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  }

  async function registerServiceWorker() {
    if (!offlineSupported()) {
      state.swReady = false;
      updateOfflineInfo();
      return;
    }
    try {
      await navigator.serviceWorker.register('sw.js', { scope: './' });
      await navigator.serviceWorker.ready;
      state.swReady = true;
      updateOfflineInfo();
    } catch (err) {
      console.warn('[mindustry-web] Offline cache is unavailable:', err);
      state.swReady = false;
      updateOfflineInfo();
    }
  }

  async function updateOfflineInfo() {
    if (!ui.offlineSummary) return;
    if (state.offlineCaching) return;
    if (!state.swReady || !('caches' in window)) {
      state.offlineReady = false;
      ui.offlineSummary.textContent = 'Offline cache is unavailable here (it needs HTTPS or localhost).';
      ui.btnOffline.textContent = 'Cache for offline play';
      ui.btnOffline.disabled = true;
      return;
    }
    try {
      const cache = await caches.open(CACHE_NAME);
      let missing = 0;
      for (const path of OFFLINE_FILES) {
        const hit = await cache.match(new URL(path, document.baseURI).href);
        if (!hit) missing++;
      }
      state.offlineReady = missing === 0;
      if (state.offlineReady) {
        ui.offlineSummary.textContent = 'Ready — the game is cached for offline play.';
      } else if (missing === OFFLINE_FILES.length) {
        ui.offlineSummary.textContent = 'Not cached yet.';
      } else {
        ui.offlineSummary.textContent = `Partly cached — ${missing} file${missing === 1 ? '' : 's'} still to fetch.`;
      }
      ui.btnOffline.textContent = state.offlineReady ? 'Refresh offline cache' : 'Cache for offline play';
      ui.btnOffline.disabled = false;
    } catch (err) {
      console.warn('[mindustry-web] Could not read offline cache:', err);
      ui.offlineSummary.textContent = 'Could not read the offline cache.';
      ui.btnOffline.disabled = true;
    }
  }

  async function cacheForOffline() {
    if (!state.swReady) {
      toast('Offline caching needs HTTPS (or localhost) and service worker support.', 'warn');
      return;
    }
    if (state.offlineCaching) return;
    state.offlineCaching = true;
    ui.btnOffline.disabled = true;
    let fetched = 0;
    try {
      const cache = await caches.open(CACHE_NAME);
      const urls = OFFLINE_FILES.map((path) => new URL(path, document.baseURI).href);
      const missing = [];
      for (const url of urls) {
        if (!(await cache.match(url))) missing.push(url);
      }
      for (let i = 0; i < missing.length; i++) {
        const url = missing[i];
        let name = url.split('/').pop() || 'file';
        try { name = decodeURIComponent(name); } catch (err) { /* keep raw */ }
        ui.btnOffline.textContent = `Caching ${i + 1}/${missing.length}…`;
        ui.offlineSummary.textContent = `Downloading ${name}…`;
        const res = await fetch(url, { cache: 'no-cache' });
        if (!res.ok) throw new Error(`HTTP ${res.status} for ${name}`);
        // Read the body first: putting a large streaming response straight into the cache can
        // race with the service worker's own background cache write and fail with a network error.
        const buffer = await res.arrayBuffer();
        const type = res.headers.get('content-type') || 'application/octet-stream';
        await cache.put(url, new Response(buffer, { headers: { 'Content-Type': type } }));
        fetched++;
      }
      state.offlineReady = true;
      toast(
        missing.length
          ? `Cached ${missing.length} file${missing.length === 1 ? '' : 's'} for offline play.`
          : 'The offline cache was already complete.',
        'ok',
        4000
      );
    } catch (err) {
      console.warn('[mindustry-web] Offline caching failed:', err);
      toast('Offline caching failed: ' + (err.message || err), 'error', 6500);
    } finally {
      state.offlineCaching = false;
      await updateOfflineInfo();
    }
  }

  /* ───────────────────────────── Game startup ───────────────────────────── */

  function checkSupport() {
    if (!('WebAssembly' in window)) {
      return 'This browser does not support WebAssembly. Use a current version of Chrome, Edge, Firefox or Safari.';
    }
    if (typeof WebGL2RenderingContext === 'undefined') {
      return 'This browser does not support WebGL 2. Use a current browser with hardware acceleration enabled.';
    }
    let gl = null;
    try {
      const probe = document.createElement('canvas');
      gl = probe.getContext('webgl2');
    } catch (err) {
      gl = null;
    }
    if (!gl) {
      return 'WebGL 2 could not start. Enable hardware acceleration (or another browser), then reload this page.';
    }
    try {
      const ext = gl.getExtension('WEBGL_lose_context');
      if (ext) ext.loseContext();
    } catch (err) { /* ignore */ }
    return null;
  }

  function setProgress(fraction, title, detail, percentOverride) {
    const pct = Math.max(0, Math.min(100, Math.round(fraction * 100)));
    ui.loadTitle.textContent = title;
    ui.loadDetail.textContent = detail;
    ui.loadBar.style.width = `${pct}%`;
    ui.loadPercent.textContent = percentOverride != null ? percentOverride : `${pct}%`;
    const bar = ui.loadBar.parentElement;
    bar.setAttribute('aria-valuenow', String(pct));
    bar.setAttribute('aria-valuetext', `${title} — ${pct}%`);
  }

  async function fetchBytesWithProgress(url, onProgress) {
    let res;
    try {
      res = await fetch(url);
    } catch (err) {
      throw new Error('Could not download the game data. Check your connection and reload the page.');
    }
    if (!res.ok) throw new Error(`Could not download the game data (HTTP ${res.status}). Reload the page to try again.`);
    const total = Number(res.headers.get('content-length')) || 0;
    if (!res.body || typeof res.body.getReader !== 'function') {
      const buffer = new Uint8Array(await res.arrayBuffer());
      onProgress(buffer.byteLength, total || buffer.byteLength);
      return buffer;
    }
    const reader = res.body.getReader();
    let out = new Uint8Array(total > 0 ? total : 1 << 20);
    let length = 0;
    try {
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        const value = chunk.value;
        if (length + value.byteLength > out.byteLength) {
          const grown = new Uint8Array(Math.max(out.byteLength * 2, length + value.byteLength));
          grown.set(out.subarray(0, length));
          out = grown;
        }
        out.set(value, length);
        length += value.byteLength;
        onProgress(length, total || CORE_BYTES);
      }
    } catch (err) {
      try { await reader.cancel(); } catch (cancelErr) { /* ignore */ }
      throw new Error('The game data download was interrupted. Check your connection and reload the page.');
    }
    if (total && length !== total) {
      throw new Error('The game data download was incomplete. Reload the page to try again.');
    }
    return length === out.byteLength ? out : out.subarray(0, length);
  }

  function waitForReady(timeoutMs) {
    return new Promise((resolve, reject) => {
      state.readyResolve = resolve;
      state.readyReject = reject;
      state.readyTimer = setTimeout(() => {
        state.readyResolve = null;
        state.readyReject = null;
        reject(new Error('The engine did not finish starting in time. Reload the page to try again.'));
      }, timeoutMs);
    });
  }

  function finishStart() {
    if (state.phase === 'running') return;
    state.phase = 'running';
    state.busy = false;
    document.body.dataset.phase = 'running';
    setProgress(1, 'Ready', 'Starting the factory…', '100%');
    ui.loading.hidden = true;
    ui.topbar.classList.add('is-visible');
    ui.topbar.setAttribute('aria-hidden', 'false');
    updateSaveState(state.db && !state.dbError ? 'idle' : 'unavailable');
    updateSavedHint();
    try { reconcileHost(); } catch (err) { /* ignore */ }
    requestPersistentStorage();
    focusGame();
    if (!state.lifecycleAttached) {
      state.lifecycleAttached = true;
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
          if (state.phase === 'running') {
            try { reconcileHost(); } catch (err) { /* ignore */ }
            flushSaves();
          }
        } else {
          updateStorageInfo();
        }
      });
      const flushOnLeave = () => {
        if (state.phase !== 'running' || state.blockingSync) return;
        try { reconcileHost(); } catch (err) { /* ignore */ }
        flushSaves();
      };
      window.addEventListener('pagehide', flushOnLeave);
      window.addEventListener('beforeunload', flushOnLeave);
    }
  }

  function showFatal(title, message, details) {
    if (state.fatalShown) return;
    state.fatalShown = true;
    state.phase = 'error';
    state.busy = false;
    document.body.dataset.phase = 'error';
    clearTimeout(state.readyTimer);
    clearInterval(state.pollTimer);
    closePanel(false);
    closeHelp();
    ui.loading.hidden = true;
    ui.splash.hidden = true;
    ui.fatalTitle.textContent = title;
    ui.fatalMessage.textContent = message;
    ui.fatalDetails.textContent = details || 'No extra technical details were reported.';
    ui.fatal.hidden = false;
    try { ui.btnFatalReload.focus({ preventScroll: true }); } catch (err) { /* ignore */ }
  }

  function handleStartFailure(err) {
    if (state.fatalShown) return;
    const error = err instanceof Error ? err : new Error(String(err));
    const parts = [];
    parts.push(error.stack || `${error.name}: ${error.message}`);
    if (state.crashMessage) parts.push('\n--- engine report ---\n' + state.crashMessage);
    if (state.logs.length) parts.push('\n--- recent engine log ---\n' + recentLogs());
    const hint = 'Check that WebGL 2 and hardware acceleration are enabled and that the page can load its assets, then reload. If you are offline, reconnect or clear the site data.';
    const message = error.message && error.message.length < 360 ? `${error.message}\n\n${hint}` : `The game could not start.\n\n${hint}`;
    showFatal('Mindustry could not start', message, parts.join('\n'));
  }

  function handleCrash(message) {
    const text = String(message == null ? 'Unknown engine error.' : message);
    state.crashMessage = text;
    if (state.phase === 'loading' || state.busy || state.phase === 'error') {
      if (state.readyReject) {
        const reject = state.readyReject;
        state.readyResolve = null;
        state.readyReject = null;
        clearTimeout(state.readyTimer);
        reject(new Error('The engine reported a fatal error during startup.'));
      }
      return;
    }
    const details = text + (state.logs.length ? '\n\n--- recent engine log ---\n' + recentLogs() : '');
    showFatal(
      'Mindustry stopped',
      'The game hit an unexpected error. Your local saves are kept in this browser. Reload the page to try again.',
      details
    );
  }

  async function handleExit() {
    if (state.exiting) return;
    state.exiting = true;
    try {
      reconcileHost();
      await flushSaves();
    } catch (err) { /* reload is more important than a failed last flush */ }
    location.reload();
  }

  async function startGame() {
    if (state.busy || state.phase === 'running') return;
    state.busy = true;
    const supportError = checkSupport();
    if (supportError) {
      showFatal('Mindustry could not start', supportError + '\n\nUse a current browser with WebGL 2 and hardware acceleration enabled.', 'Support check failed: ' + supportError);
      return;
    }
    if (typeof window.startMindustry !== 'function') {
      handleStartFailure(new Error('The host script assets/engine/mindustry-host.js did not load.'));
      return;
    }

    ui.btnPlay.disabled = true;
    document.body.dataset.phase = 'loading';
    ui.splash.classList.add('is-leaving');
    await delay(150);
    ui.splash.hidden = true;
    ui.loading.hidden = false;
    setProgress(0.01, 'Loading game data', 'Fetching the original textures, sounds, maps and bundles (42 MB)…');

    try {
      if (state.dbReady) await state.dbReady;
      updateSavedHint();

      const coreUrl = new URL(CORE_PATH, document.baseURI).href;
      const core = await fetchBytesWithProgress(coreUrl, (received, total) => {
        const fraction = total > 0 ? Math.min(1, received / total) : 0;
        setProgress(
          0.02 + fraction * 0.76,
          'Loading game data',
          `${humanBytes(received)} of ${humanBytes(total || CORE_BYTES)} · textures, sounds, maps and bundles`
        );
      });

      const savedCount = state.savedRecords.length;
      setProgress(
        0.8,
        'Restoring local data',
        savedCount > 0
          ? `Restoring ${savedCount} stored file${savedCount === 1 ? '' : 's'} from this browser…`
          : 'No local saves yet. Starting with a clean profile…'
      );
      const saved = state.savedRecords.map((record) => ({
        path: record.path,
        data: asInt8(record.data),
        modified: Number(record.modified) || Date.now()
      }));

      setProgress(0.84, 'Starting the engine', 'Loading the TeaVM engine, WebAssembly modules and FreeType…');
      state.crashMessage = '';
      state.readyFired = false;

      const host = await window.startMindustry({
        canvas: ui.canvas,
        base: ENGINE_BASE,
        packs: [new Int8Array(core.buffer, core.byteOffset, core.byteLength)],
        saved,
        music: new URL(MUSIC_PATH, document.baseURI).href,
        muted: state.muted,
        onReady: () => {
          state.readyFired = true;
          if (state.readyResolve) {
            const resolve = state.readyResolve;
            state.readyResolve = null;
            state.readyReject = null;
            clearTimeout(state.readyTimer);
            resolve();
          }
        },
        onCrash: handleCrash,
        onLog: rememberLog,
        onExit: () => { handleExit(); }
      });

      state.host = host;
      hookHost(host);
      if (state.crashMessage) throw new Error('The engine reported a fatal error during startup.');
      setProgress(0.92, 'Building the factory', 'Waking up blocks, items, maps and the main menu…');
      if (!state.readyFired) await waitForReady(90000);
      if (state.crashMessage) throw new Error('The engine reported a fatal error during startup.');

      setProgress(1, 'Ready', 'Starting the factory…', '100%');
      await delay(160);
      finishStart();
    } catch (err) {
      console.warn('[mindustry-web] Startup failed:', err);
      handleStartFailure(err);
    }
  }

  /* ───────────────────────────── UI controls ───────────────────────────── */

  function focusGame() {
    if (state.phase !== 'running' || !ui.canvas) return;
    if (!ui.drawer.hidden || ui.helpDialog.open) return;
    try { ui.canvas.focus({ preventScroll: true }); } catch (err) { try { ui.canvas.focus(); } catch (err2) { /* ignore */ } }
  }

  function applyMuteUi() {
    if (!ui.btnSound) return;
    const muted = state.muted;
    const on = ui.btnSound.querySelector('.icon-on');
    const off = ui.btnSound.querySelector('.icon-off');
    if (on) on.hidden = muted;
    if (off) off.hidden = !muted;
    ui.btnSound.setAttribute('aria-pressed', String(muted));
    ui.btnSound.setAttribute('aria-label', muted ? 'Unmute sound' : 'Mute sound');
    ui.btnSound.title = muted ? 'Unmute sound' : 'Mute sound';
  }

  function toggleMuted() {
    state.muted = !state.muted;
    writeMuted(state.muted);
    applyMuteUi();
    if (state.host && typeof state.host.setMuted === 'function') {
      try { state.host.setMuted(state.muted); } catch (err) { console.warn('[mindustry-web] Could not change sound:', err); }
    }
    toast(state.muted ? 'Sound muted.' : 'Sound on.', 'info', 1800);
  }

  function updateFullscreenUi() {
    if (!ui.btnFullscreen) return;
    const active = !!document.fullscreenElement;
    ui.btnFullscreen.setAttribute('aria-label', active ? 'Exit fullscreen' : 'Enter fullscreen');
    ui.btnFullscreen.title = active ? 'Exit fullscreen' : 'Enter fullscreen';
  }

  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await document.documentElement.requestFullscreen();
      }
    } catch (err) {
      toast('Fullscreen was blocked by the browser.', 'warn');
    }
  }

  function openPanel() {
    if (state.phase !== 'running') return;
    closeHelp();
    ui.drawer.hidden = false;
    ui.drawerBackdrop.hidden = false;
    ui.btnMenu.setAttribute('aria-expanded', 'true');
    updateSaveState();
    updateStorageInfo();
    updateOfflineInfo();
    try { ui.btnDrawerClose.focus({ preventScroll: true }); } catch (err) { /* ignore */ }
  }

  function closePanel(restoreFocus = true) {
    if (!ui.drawer || ui.drawer.hidden) return;
    ui.drawer.hidden = true;
    ui.drawerBackdrop.hidden = true;
    ui.btnMenu.setAttribute('aria-expanded', 'false');
    if (restoreFocus) focusGame();
  }

  function openHelp() {
    if (!ui.helpDialog) return;
    closePanel(false);
    if (ui.helpDialog.open) return;
    if (typeof ui.helpDialog.showModal === 'function') {
      ui.helpDialog.showModal();
    } else {
      ui.helpDialog.setAttribute('open', '');
    }
  }

  function closeHelp() {
    if (!ui.helpDialog || !ui.helpDialog.open) return;
    if (typeof ui.helpDialog.close === 'function') {
      ui.helpDialog.close();
    } else {
      ui.helpDialog.removeAttribute('open');
      onHelpClosed();
    }
  }

  function onHelpClosed() {
    if (state.phase !== 'running') return;
    if (!ui.drawer.hidden) {
      try { ui.btnHelp.focus({ preventScroll: true }); } catch (err) { /* ignore */ }
    } else {
      focusGame();
    }
  }

  async function copyFatalDetails() {
    const text = ui.fatalDetails.textContent || '';
    try {
      await navigator.clipboard.writeText(text);
      toast('Technical details copied.', 'ok', 2200);
      return;
    } catch (err) { /* fall through to legacy copy */ }
    try {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand('copy');
      area.remove();
      toast(ok ? 'Technical details copied.' : 'Could not copy automatically. Select the text above and copy it.', ok ? 'ok' : 'warn', 3500);
    } catch (err) {
      toast('Could not copy automatically. Select the text above and copy it.', 'warn', 3500);
    }
  }

  function cacheDom() {
    const ids = [
      'stage', 'topbar', 'savePill', 'saveLabel', 'btnSound', 'btnFullscreen', 'btnMenu', 'viewport', 'canvas',
      'splash', 'btnPlay', 'btnControls', 'btnImportLanding', 'savedHint', 'loading', 'loadTitle', 'loadPercent', 'loadBar',
      'loadDetail', 'drawerBackdrop', 'drawer', 'btnDrawerClose', 'storageSummary', 'storageTime',
      'storageQuota', 'btnSync', 'btnExport', 'btnImport', 'btnReload', 'btnReset', 'offlineSummary',
      'btnOffline', 'btnHelp', 'btnAbout', 'helpDialog', 'btnHelpClose', 'fatal', 'fatalTitle',
      'fatalMessage', 'fatalDetails', 'btnFatalReload', 'btnFatalCopy', 'importFile', 'toasts'
    ];
    for (const id of ids) ui[id] = $(id);
  }

  function bindUi() {
    ui.btnPlay.addEventListener('click', startGame);
    ui.btnControls.addEventListener('click', openHelp);
    if (ui.btnImportLanding) ui.btnImportLanding.addEventListener('click', () => ui.importFile.click());
    ui.btnSound.addEventListener('click', toggleMuted);
    if (typeof document.documentElement.requestFullscreen !== 'function') {
      ui.btnFullscreen.hidden = true;
    } else {
      ui.btnFullscreen.addEventListener('click', toggleFullscreen);
      document.addEventListener('fullscreenchange', updateFullscreenUi);
    }
    ui.btnMenu.addEventListener('click', () => {
      if (ui.drawer.hidden) openPanel(); else closePanel();
    });
    ui.savePill.addEventListener('click', openPanel);
    ui.btnDrawerClose.addEventListener('click', () => closePanel());
    ui.drawerBackdrop.addEventListener('click', () => closePanel());
    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      if (ui.helpDialog.open) return;
      if (!ui.drawer.hidden) {
        event.preventDefault();
        closePanel();
      }
    });

    ui.btnSync.addEventListener('click', manualSync);
    ui.btnExport.addEventListener('click', exportBackup);
    ui.btnImport.addEventListener('click', () => {
      if (!state.db) {
        toast('Browser storage is unavailable, so a backup cannot be imported.', 'warn');
        return;
      }
      ui.importFile.click();
    });
    ui.importFile.addEventListener('change', handleImportFile);
    ui.btnReset.addEventListener('click', resetLocalData);
    ui.btnReload.addEventListener('click', reloadGame);
    ui.btnOffline.addEventListener('click', cacheForOffline);

    ui.btnHelp.addEventListener('click', openHelp);
    ui.btnHelpClose.addEventListener('click', closeHelp);
    ui.helpDialog.addEventListener('close', onHelpClosed);
    ui.helpDialog.addEventListener('click', (event) => {
      if (event.target === ui.helpDialog) closeHelp();
    });

    ui.btnFatalReload.addEventListener('click', () => location.reload());
    ui.btnFatalCopy.addEventListener('click', copyFatalDetails);

    window.addEventListener('error', (event) => {
      if (event && event.message) rememberLog(`Page error: ${event.message}`);
    });
    window.addEventListener('unhandledrejection', (event) => {
      const reason = event && event.reason;
      rememberLog(`Unhandled error: ${reason && (reason.stack || reason.message) || reason}`);
    });
  }

  function init() {
    cacheDom();
    bindUi();
    applyMuteUi();
    updateFullscreenUi();
    updateSavedHint();
    initDatabase();
    registerServiceWorker();
    // When the cached hero art is missing (for example on a minimal rebuild), keep the CSS fallback.
    const probe = new Image();
    probe.onerror = () => { if (ui.splash) ui.splash.classList.remove('has-art'); };
    probe.src = 'assets/brand/hero.png';
  }

  init();
})();
