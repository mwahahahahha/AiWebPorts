/* JADX web port — browser wrapper around the original JADX Swing GUI running on CheerpJ 5.0. */
(function () {
  'use strict';

  var JAR_FILE = 'jadx-gui-all.jar';
  var SAMPLE_URL = 'sample/small.apk';
  var COMMAND_PATH = '/str/jadx-web-command.json';
  var params = new URLSearchParams(window.location.search);

  var els = {
    display: document.getElementById('display'),
    boot: document.getElementById('boot'),
    bootTitle: document.getElementById('boot-title'),
    bootDetail: document.getElementById('boot-detail'),
    status: document.getElementById('status'),
    statusText: document.getElementById('status-text'),
    btnOpen: document.getElementById('btn-open'),
    btnSample: document.getElementById('btn-sample'),
    btnExport: document.getElementById('btn-export'),
    btnExportLabel: document.getElementById('btn-export-label'),
    picker: document.getElementById('file-picker'),
    toasts: document.getElementById('toasts'),
    dropOverlay: document.getElementById('drop-overlay')
  };

  var state = {
    runtimeReady: false,
    jadxReady: false,
    transfer: false,
    loading: false,
    exporting: false,
    hasProject: false,
    sampleBusy: false,
    pickerMode: 'open',
    seq: 0,
    demoRequested: false,
    progressTimer: null
  };

  var queue = [];
  var processing = false;
  var ackWaiters = new Map();

  /* ---------------- status + UI ---------------- */

  function setStatus(text, tone) {
    els.statusText.textContent = text;
    els.status.setAttribute('data-tone', tone || 'busy');
  }

  function updateUi() {
    var busyCore = !state.runtimeReady || !state.jadxReady || state.transfer;
    els.btnOpen.disabled = busyCore || state.exporting;
    els.btnSample.disabled = busyCore || state.exporting || state.sampleBusy;
    els.btnExport.disabled = busyCore || state.exporting || !state.hasProject || state.loading;
    els.btnExport.classList.toggle('is-busy', state.exporting);
    els.btnExportLabel.textContent = state.exporting ? 'Exporting…' : 'Export ZIP';
  }

  function setBootTitle(text) {
    els.bootTitle.textContent = text;
  }

  function setBootDetail(text) {
    els.bootDetail.textContent = text;
  }

  function showFatal(message) {
    els.boot.hidden = false;
    els.boot.classList.remove('is-hidden');
    els.boot.classList.add('is-error');
    setBootTitle('JADX could not start in this browser.');
    setBootDetail(message);
    setStatus('Unavailable', 'error');
    updateUi();
    els.btnOpen.disabled = true;
    els.btnSample.disabled = true;
    els.btnExport.disabled = true;
  }

  function hideBoot() {
    if (state.progressTimer) {
      clearTimeout(state.progressTimer);
      state.progressTimer = null;
    }
    els.boot.classList.add('is-hidden');
    setTimeout(function () {
      if (els.boot.classList.contains('is-hidden')) {
        els.boot.hidden = true;
      }
    }, 380);
  }

  function formatBytes(bytes) {
    if (typeof bytes !== 'number' || !isFinite(bytes) || bytes < 0) {
      return '';
    }
    if (bytes < 1024) {
      return bytes + ' B';
    }
    var units = ['KB', 'MB', 'GB'];
    var value = bytes / 1024;
    var i = 0;
    while (value >= 1024 && i < units.length - 1) {
      value /= 1024;
      i++;
    }
    return (value >= 10 ? value.toFixed(0) : value.toFixed(1)) + ' ' + units[i];
  }

  /* ---------------- toasts ---------------- */

  function toast(kind, title, message, opts) {
    opts = opts || {};
    var icons = { success: '✓', error: '!', info: 'i' };
    var el = document.createElement('div');
    el.className = 'toast toast-' + kind;
    el.setAttribute('role', kind === 'error' ? 'alert' : 'status');

    var icon = document.createElement('span');
    icon.className = 'toast-icon';
    icon.textContent = icons[kind] || 'i';
    icon.setAttribute('aria-hidden', 'true');

    var body = document.createElement('div');
    body.className = 'toast-body';

    var titleEl = document.createElement('div');
    titleEl.className = 'toast-title';
    titleEl.textContent = title;
    body.appendChild(titleEl);

    if (message) {
      var msgEl = document.createElement('div');
      msgEl.className = 'toast-msg';
      msgEl.textContent = message;
      body.appendChild(msgEl);
    }

    if (opts.actionLabel && typeof opts.onAction === 'function') {
      var actionBtn = document.createElement('button');
      actionBtn.type = 'button';
      actionBtn.className = 'toast-action';
      actionBtn.textContent = opts.actionLabel;
      actionBtn.addEventListener('click', function () {
        opts.onAction();
      });
      body.appendChild(actionBtn);
    }

    var closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'toast-close';
    closeBtn.setAttribute('aria-label', 'Dismiss notification');
    closeBtn.textContent = '×';

    el.appendChild(icon);
    el.appendChild(body);
    el.appendChild(closeBtn);

    var dismissed = false;
    var timer = null;
    function dismiss() {
      if (dismissed) {
        return;
      }
      dismissed = true;
      if (timer) {
        clearTimeout(timer);
      }
      el.classList.remove('show');
      setTimeout(function () {
        if (el.parentNode) {
          el.parentNode.removeChild(el);
        }
      }, 220);
    }
    closeBtn.addEventListener('click', dismiss);

    while (els.toasts.children.length >= 4) {
      els.toasts.removeChild(els.toasts.firstElementChild);
    }
    els.toasts.appendChild(el);
    requestAnimationFrame(function () {
      el.classList.add('show');
    });

    var timeout = opts.timeout;
    if (typeof timeout !== 'number') {
      timeout = kind === 'error' ? 9000 : 5500;
    }
    if (timeout > 0) {
      timer = setTimeout(dismiss, timeout);
    }
    return dismiss;
  }

  /* ---------------- acknowledgements + native bridge ---------------- */

  function waitForAck(id, timeoutMs) {
    return new Promise(function (resolve, reject) {
      var timer = setTimeout(function () {
        ackWaiters.delete(id);
        reject(new Error('JADX did not respond in time. The browser JVM may still be busy.'));
      }, timeoutMs);
      ackWaiters.set(id, function () {
        clearTimeout(timer);
        resolve();
      });
    });
  }

  function nextId(prefix) {
    state.seq += 1;
    return prefix + '-' + Date.now().toString(36) + '-' + state.seq;
  }

  window.Java_jadx_gui_web_WebBridge_notifyBrowser = async function (lib, eventName, dataStr) {
    var evt = String(eventName);
    var data = {};
    try {
      data = JSON.parse(String(dataStr || '{}')) || {};
    } catch (err) {
      data = {};
    }
    /* Do not call back into Java synchronously from a native method. */
    setTimeout(function () {
      handleNativeEvent(evt, data);
    }, 0);
  };

  function handleNativeEvent(evt, data) {
    console.info('[jadx-web] native event:', evt, data);
    switch (evt) {
      case 'ready': {
        state.jadxReady = true;
        setStatus('Ready', 'ok');
        hideBoot();
        updateUi();
        flushQueue();
        if (params.has('demo') && !state.demoRequested) {
          state.demoRequested = true;
          loadSample();
        }
        break;
      }
      case 'ack': {
        var resolve = ackWaiters.get(data.id);
        if (resolve) {
          ackWaiters.delete(data.id);
          resolve();
        }
        break;
      }
      case 'open-picker': {
        state.pickerMode = data.mode === 'add' ? 'add' : 'open';
        if (!els.picker.disabled) {
          els.picker.value = '';
          els.picker.click();
        }
        break;
      }
      case 'opening': {
        if (data.mode === 'add') {
          setStatus('Adding files…', 'busy');
        } else {
          state.loading = true;
          setStatus('Loading in JADX…', 'busy');
        }
        updateUi();
        break;
      }
      case 'loaded': {
        state.loading = false;
        state.hasProject = true;
        setStatus('Ready', 'ok');
        updateUi();
        break;
      }
      case 'export-start': {
        state.exporting = true;
        setStatus('Exporting ZIP…', 'busy');
        updateUi();
        break;
      }
      case 'exported': {
        state.exporting = false;
        state.hasProject = true;
        setStatus('Ready', 'ok');
        updateUi();
        showExportToast(data);
        break;
      }
      case 'project-saved': {
        showProjectSavedToast(data);
        break;
      }
      case 'error': {
        var id = String(data.id || '');
        var message = data.message || 'Unknown error';
        if (id === 'project-save') {
          toast('error', 'Project save failed', message);
          break;
        }
        if (id === 'load') {
          state.loading = false;
        } else if (id.indexOf('e-') === 0 || id.indexOf('gui-') === 0) {
          state.exporting = false;
        } else {
          state.transfer = false;
          state.loading = false;
        }
        if (state.jadxReady) {
          setStatus('Ready', 'ok');
        }
        updateUi();
        toast('error', 'JADX reported an error', message);
        break;
      }
      default:
        break;
    }
  }

  /* ---------------- file queue: JS -> CheerpJ /str -> Java bridge ---------------- */

  function enqueueOpen(files, action) {
    if (!files || !files.length) {
      return;
    }
    queue.push({ action: action === 'add' ? 'add' : 'open', files: Array.prototype.slice.call(files) });
    if (!state.jadxReady) {
      setBootTitle('Your file is queued');
      setBootDetail('JADX is still starting. Your file will open automatically as soon as it is ready.');
      setStatus('Starting JVM…', 'busy');
    }
    flushQueue();
  }

  async function flushQueue() {
    if (processing || !state.runtimeReady || !state.jadxReady) {
      return;
    }
    processing = true;
    try {
      while (queue.length) {
        var item = queue.shift();
        if (item.action === 'export') {
          await runExport();
        } else {
          await runOpen(item.action, item.files);
        }
      }
    } finally {
      processing = false;
      updateUi();
    }
  }

  async function runOpen(action, files) {
    var id = nextId('c') + '-' + action;
    state.transfer = true;
    setStatus(action === 'add' ? 'Uploading files…' : 'Opening files…', 'busy');
    updateUi();
    try {
      var staged = [];
      for (var i = 0; i < files.length; i++) {
        var file = files[i];
        var buffer = await file.arrayBuffer();
        var memPath = '/str/jadx-web-inbox-' + id + '-' + i + '.bin';
        cheerpOSAddStringFile(memPath, new Uint8Array(buffer));
        staged.push({ name: file.name || ('input-' + (i + 1)), path: memPath });
      }
      var ack = waitForAck(id, 30000);
      cheerpOSAddStringFile(COMMAND_PATH, JSON.stringify({ id: id, action: action, files: staged }));
      await ack;
      state.transfer = false;
      updateUi();
    } catch (err) {
      state.transfer = false;
      state.loading = false;
      if (state.jadxReady) {
        setStatus('Ready', 'ok');
      }
      updateUi();
      toast('error', 'Could not open file', String((err && err.message) || err));
    }
  }

  async function runExport() {
    if (state.exporting) {
      return;
    }
    state.exporting = true;
    setStatus('Preparing export…', 'busy');
    updateUi();
    var id = nextId('e');
    try {
      var ack = waitForAck(id, 15000);
      cheerpOSAddStringFile(COMMAND_PATH, JSON.stringify({ id: id, action: 'export' }));
      await ack;
    } catch (err) {
      state.exporting = false;
      setStatus('Ready', 'ok');
      updateUi();
      toast('error', 'Export failed', String((err && err.message) || err));
    }
  }

  function downloadAgain(fileName, filePath) {
    cjFileBlob(filePath || ('/files/downloads/' + fileName)).then(function (blob) {
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () {
        URL.revokeObjectURL(url);
      }, 60000);
    }).catch(function (err) {
      toast('error', 'Download failed', String((err && err.message) || err));
    });
  }

  function showFileToast(title, message, data, fallbackName) {
    var name = (data && data.file) || fallbackName;
    var size = formatBytes(data && data.size);
    var detail = size ? name + ' (' + size + ')' : name;
    toast('success', title, detail + ' ' + message, {
      timeout: 16000,
      actionLabel: 'Download again',
      onAction: function () {
        downloadAgain(name, data && data.path);
      }
    });
  }

  function showExportToast(data) {
    showFileToast('Export ready', 'was saved to your browser downloads.', data, 'jadx-export.zip');
  }

  function showProjectSavedToast(data) {
    showFileToast('Project saved', 'was saved to your browser downloads.', data, 'project.jadx');
  }

  /* ---------------- sample ---------------- */

  async function loadSample() {
    if (state.sampleBusy) {
      return;
    }
    state.sampleBusy = true;
    updateUi();
    try {
      var response = await fetch(SAMPLE_URL, { cache: 'no-cache' });
      if (!response.ok) {
        throw new Error('HTTP ' + response.status + ' while loading ' + SAMPLE_URL);
      }
      var blob = await response.blob();
      var file = new File([blob], 'small.apk', { type: 'application/vnd.android.package-archive' });
      enqueueOpen([file], 'open');
    } catch (err) {
      toast('error', 'Sample unavailable', String((err && err.message) || err));
    } finally {
      state.sampleBusy = false;
      updateUi();
    }
  }

  /* ---------------- event wiring ---------------- */

  els.btnOpen.addEventListener('click', function () {
    state.pickerMode = 'open';
    els.picker.value = '';
    els.picker.click();
  });

  els.btnSample.addEventListener('click', function () {
    loadSample();
  });

  els.btnExport.addEventListener('click', function () {
    if (els.btnExport.disabled) {
      return;
    }
    queue.push({ action: 'export' });
    setStatus('Preparing export…', 'busy');
    updateUi();
    flushQueue();
  });

  els.picker.addEventListener('change', function () {
    var files = Array.prototype.slice.call(els.picker.files || []);
    var mode = state.pickerMode;
    els.picker.value = '';
    if (files.length) {
      if (state.jadxReady && state.runtimeReady) {
        setStatus('Uploading files…', 'busy');
        updateUi();
      }
      enqueueOpen(files, mode);
    }
  });

  var dragDepth = 0;
  function hasFiles(event) {
    var dt = event.dataTransfer;
    if (!dt) {
      return false;
    }
    var types = Array.prototype.slice.call(dt.types || []);
    return types.indexOf('Files') !== -1;
  }
  window.addEventListener('dragenter', function (event) {
    if (!hasFiles(event)) {
      return;
    }
    event.preventDefault();
    dragDepth += 1;
    els.dropOverlay.hidden = false;
  });
  window.addEventListener('dragover', function (event) {
    if (!hasFiles(event)) {
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    els.dropOverlay.hidden = false;
  });
  window.addEventListener('dragleave', function (event) {
    if (!hasFiles(event)) {
      return;
    }
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) {
      els.dropOverlay.hidden = true;
    }
  });
  window.addEventListener('drop', function (event) {
    if (!hasFiles(event)) {
      return;
    }
    event.preventDefault();
    dragDepth = 0;
    els.dropOverlay.hidden = true;
    var files = Array.prototype.slice.call(event.dataTransfer.files || []);
    if (files.length) {
      enqueueOpen(files, 'open');
    }
  });

  window.addEventListener('error', function (event) {
    console.error('Page error:', event.message || event.error);
  });
  window.addEventListener('unhandledrejection', function (event) {
    console.error('Unhandled rejection:', event.reason);
  });

  /* ---------------- boot ---------------- */

  function jarVirtualPath() {
    /* CheerpJ maps Java /app/ to the web origin root, so keep the full URL pathname. */
    return '/app' + new URL(JAR_FILE, document.baseURI).pathname;
  }

  async function boot() {
    updateUi();
    setStatus('Starting JVM…', 'busy');

    if (typeof window.cheerpjInit !== 'function') {
      showFatal('The CheerpJ loader script could not be loaded from cjrtnc.leaningtech.com. Check your network connection or content blocker, then reload the page.');
      return;
    }

    try {
      await cheerpjInit({
        version: 17,
        status: 'none',
        disableScaling: true,
        clipboardMode: 'system',
        javaProperties: ['jadx.web=true'],
        natives: {
          Java_jadx_gui_web_WebBridge_notifyBrowser: window.Java_jadx_gui_web_WebBridge_notifyBrowser
        },
        overrideShortcuts: function (event) {
          var mod = event.ctrlKey || event.metaKey;
          if (!mod || event.altKey) {
            return false;
          }
          var key = String(event.key || '').toLowerCase();
          /* Let JADX handle shortcuts the browser would otherwise take (open, find, search, save, export). */
          if (event.shiftKey) {
            return key === 'o' || key === 'f' || key === 'e' || key === 'p' || key === 'l';
          }
          return key === 'o' || key === 'f' || key === 's' || key === 'j' || key === 'e';
        }
      });
    } catch (err) {
      console.error('cheerpjInit failed', err);
      showFatal('The Java runtime could not start: ' + String((err && err.message) || err) + '. Reload the page to try again.');
      return;
    }

    state.runtimeReady = true;
    setBootTitle('Starting JADX…');
    setBootDetail('Launching the original JADX graphical interface. The first start can take up to a minute while the browser JVM compiles runtime code.');
    setStatus('Starting JADX…', 'busy');

    try {
      cheerpjCreateDisplay(-1, -1, els.display);
    } catch (err) {
      console.error('cheerpjCreateDisplay failed', err);
      showFatal('The browser could not create the graphical display: ' + String((err && err.message) || err));
      return;
    }

    state.progressTimer = setTimeout(function () {
      if (!state.jadxReady) {
        setBootDetail('Still starting… On a slow connection this can take a little longer. The first launch is the slowest; the browser caches runtime files for later visits.');
      }
    }, 45000);

    try {
      var runPromise = cheerpjRunMain('jadx.gui.JadxGUI', jarVirtualPath());
      if (runPromise && typeof runPromise.then === 'function') {
        runPromise.then(
          function (code) {
            console.info('JADX main returned with code', code);
          },
          function (err) {
            console.error('JADX main failed', err);
            showFatal('JADX stopped unexpectedly: ' + String((err && err.message) || err));
          }
        );
      }
    } catch (err) {
      console.error('cheerpjRunMain failed', err);
      showFatal('JADX could not be launched: ' + String((err && err.message) || err));
      return;
    }

    updateUi();
  }

  boot();
})();
