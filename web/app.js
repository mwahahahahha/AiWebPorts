/*
 * RetDec Web front-end.
 *
 * Reads the selected binary and options, starts one fresh Web Worker per
 * decompilation, shows the live RetDec log, and renders/downloads the files
 * produced inside the worker's Emscripten virtual filesystem.
 */
(function () {
  'use strict';

  var MAX_INPUT_BYTES = 64 * 1024 * 1024;
  var MAX_PREVIEW_CHARS = 1000000;
  var MAX_LOG_LINES = 5000;

  function $(id) {
    return document.getElementById(id);
  }

  var els = {
    enginePill: $('enginePill'),
    enginePillText: $('enginePillText'),
    fileMeta: $('fileMeta'),
    dropZone: $('dropZone'),
    fileInput: $('fileInput'),
    selectedFile: $('selectedFile'),
    selectedFileName: $('selectedFileName'),
    selectedFileSize: $('selectedFileSize'),
    clearFileBtn: $('clearFileBtn'),
    rawFields: $('rawFields'),
    arch: $('arch'),
    endian: $('endian'),
    bits: $('bits'),
    rawSectionVma: $('rawSectionVma'),
    rawEntryPoint: $('rawEntryPoint'),
    outputFormat: $('outputFormat'),
    keepUnreachable: $('keepUnreachable'),
    verboseLog: $('verboseLog'),
    selectFunctions: $('selectFunctions'),
    selectRanges: $('selectRanges'),
    selectDecodeOnly: $('selectDecodeOnly'),
    backendVarRenamer: $('backendVarRenamer'),
    backendCallInfoObtainer: $('backendCallInfoObtainer'),
    keepLibraryFuncs: $('keepLibraryFuncs'),
    noVarRenaming: $('noVarRenaming'),
    noCompoundOperators: $('noCompoundOperators'),
    noSymbolicNames: $('noSymbolicNames'),
    noTimeVaryingInfo: $('noTimeVaryingInfo'),
    noOpts: $('noOpts'),
    emitCfg: $('emitCfg'),
    emitCg: $('emitCg'),
    backendDisabledOpts: $('backendDisabledOpts'),
    backendEnabledOpts: $('backendEnabledOpts'),
    arIndex: $('arIndex'),
    arName: $('arName'),
    disableStaticCodeDetection: $('disableStaticCodeDetection'),
    timeoutSeconds: $('timeoutSeconds'),
    decompileBtn: $('decompileBtn'),
    decompileBtnLabel: $('decompileBtnLabel'),
    cancelBtn: $('cancelBtn'),
    statusDetail: $('statusDetail'),
    elapsedLabel: $('elapsedLabel'),
    messageBox: $('messageBox'),
    messageText: $('messageText'),
    progressWrap: $('progressWrap'),
    progressBar: $('progressBar'),
    progressLabel: $('progressLabel'),
    emptyState: $('emptyState'),
    resultArea: $('resultArea'),
    tabs: $('tabs'),
    panels: $('panels'),
    resultSummary: $('resultSummary')
  };

  var state = {
    input: null, // { name, bytes: Uint8Array }
    running: false,
    worker: null,
    runId: 0,
    startedAt: 0,
    elapsedTimer: null,
    timeoutTimer: null,
    logs: [],
    result: null,
    outputs: [],
    panels: [],
    activePanelId: 'log',
    lastFormat: 'plain',
    lastArgs: []
  };

  function formatBytes(n) {
    if (n === null || n === undefined || isNaN(n)) {
      return '';
    }
    if (n < 1024) {
      return n + ' B';
    }
    if (n < 1024 * 1024) {
      return (n / 1024).toFixed(n < 10240 ? 1 : 0) + ' KB';
    }
    return (n / (1024 * 1024)).toFixed(2) + ' MB';
  }

  function setPill(kind, text) {
    els.enginePill.className = 'pill pill-' + kind;
    els.enginePillText.textContent = text;
  }

  function setStatus(text) {
    els.statusDetail.textContent = text;
  }

  function showMessage(text, type) {
    els.messageText.textContent = text;
    els.messageBox.classList.toggle('info', type === 'info');
    els.messageBox.classList.remove('hidden');
  }

  function clearMessage() {
    els.messageBox.classList.add('hidden');
    els.messageBox.classList.remove('info');
    els.messageText.textContent = '';
  }

  function showProgress(percent, label, indeterminate) {
    els.progressWrap.classList.remove('hidden');
    var track = els.progressWrap.querySelector('.progress-track');
    if (indeterminate || percent === null || percent === undefined || isNaN(percent)) {
      track.classList.add('indeterminate');
      els.progressBar.style.width = '';
    } else {
      track.classList.remove('indeterminate');
      els.progressBar.style.width = Math.max(0, Math.min(100, percent)) + '%';
    }
    els.progressLabel.textContent = label || '';
  }

  function hideProgress() {
    els.progressWrap.classList.add('hidden');
    var track = els.progressWrap.querySelector('.progress-track');
    track.classList.remove('indeterminate');
    els.progressBar.style.width = '0%';
    els.progressLabel.textContent = '';
  }

  function getSelectedMode() {
    var checked = document.querySelector('input[name="mode"]:checked');
    return checked ? checked.value : 'bin';
  }

  function refreshModeFields() {
    var raw = getSelectedMode() === 'raw';
    els.rawFields.classList.toggle('hidden', !raw);
    refreshButtons();
  }

  function refreshButtons() {
    els.decompileBtn.disabled = state.running || !state.input;
    els.cancelBtn.hidden = !state.running;
    var spinner = els.decompileBtn.querySelector('.btn-spinner');
    if (spinner) {
      spinner.classList.toggle('hidden', !state.running);
    }
    if (state.running) {
      els.decompileBtnLabel.textContent = 'Decompiling\u2026';
    } else if (getSelectedMode() === 'raw') {
      els.decompileBtnLabel.textContent = 'Decompile raw binary';
    } else {
      els.decompileBtnLabel.textContent = 'Decompile binary';
    }
  }

  function resetResult() {
    state.result = null;
    state.outputs = [];
    state.panels = [];
    state.logs = [];
    state.activePanelId = null;
    els.resultArea.classList.add('hidden');
    els.emptyState.classList.remove('hidden');
    els.tabs.replaceChildren();
    els.panels.replaceChildren();
    els.resultSummary.textContent = '';
    els.elapsedLabel.textContent = '';
    setPill('idle', 'Engine idle');
    setStatus('Choose a binary and press Decompile.');
  }

  function setInput(name, bytes) {
    state.input = { name: name, bytes: bytes };
    els.fileMeta.textContent = formatBytes(bytes.length);
    els.selectedFileName.textContent = name;
    els.selectedFileSize.textContent = formatBytes(bytes.length);
    els.selectedFile.classList.remove('hidden');
    resetResult();
    clearMessage();
    refreshButtons();
  }

  function clearInput() {
    state.input = null;
    els.fileInput.value = '';
    els.selectedFile.classList.add('hidden');
    els.fileMeta.textContent = 'No file selected';
    resetResult();
    clearMessage();
    refreshButtons();
  }

  async function loadFileObject(file) {
    if (!file) {
      return;
    }
    if (state.running) {
      showMessage('Wait for the current decompilation to finish, or cancel it first.', 'error');
      return;
    }
    if (file.size === 0) {
      showMessage('The selected file is empty.', 'error');
      return;
    }
    if (file.size > MAX_INPUT_BYTES) {
      showMessage(
        'This file is ' + formatBytes(file.size) +
        '. The browser build accepts files up to ' + formatBytes(MAX_INPUT_BYTES) + '.',
        'error'
      );
      return;
    }
    try {
      var buffer = await file.arrayBuffer();
      setInput(file.name || 'input.bin', new Uint8Array(buffer));
    } catch (e) {
      showMessage('Could not read the selected file: ' + (e && e.message ? e.message : e), 'error');
    }
  }

  async function loadSample(url, name) {
    if (state.running) {
      return;
    }
    try {
      clearMessage();
      showMessage('Loading sample ' + name + '\u2026', 'info');
      var response = await fetch(url, { cache: 'force-cache' });
      if (!response.ok) {
        throw new Error('HTTP ' + response.status);
      }
      var buffer = await response.arrayBuffer();
      setInput(name || url.split('/').pop(), new Uint8Array(buffer));
    } catch (e) {
      showMessage('Could not load sample ' + (name || url) + ': ' + (e && e.message ? e.message : e), 'error');
    }
  }

  function appendLogLine(line) {
    var text = line === null || line === undefined ? '' : String(line);
    state.logs.push(text);
    if (state.logs.length > MAX_LOG_LINES) {
      state.logs.splice(0, state.logs.length - MAX_LOG_LINES);
    }
    if (state.activePanelId === 'log') {
      var pre = $('logPre');
      if (pre) {
        pre.classList.remove('log-empty');
        pre.textContent = state.logs.join('\n');
        pre.scrollTop = pre.scrollHeight;
      }
    }
  }

  function shellQuote(arg) {
    var s = String(arg);
    if (/^[A-Za-z0-9_./:=+-]+$/.test(s)) {
      return s;
    }
    return "'" + s.replace(/'/g, "'\\''") + "'";
  }

  function collectOptions() {
    var raw = getSelectedMode() === 'raw';
    var opts = {
      mode: raw ? 'raw' : 'bin',
      outputFormat: els.outputFormat.value,
      silent: !els.verboseLog.checked,
      keepUnreachable: els.keepUnreachable.checked,
      disableStaticCodeDetection: els.disableStaticCodeDetection.checked,
      selectFunctions: els.selectFunctions.value.trim(),
      selectRanges: els.selectRanges.value.trim(),
      selectDecodeOnly: els.selectDecodeOnly.checked,
      backendVarRenamer: els.backendVarRenamer.value,
      backendCallInfoObtainer: els.backendCallInfoObtainer.value,
      keepLibraryFuncs: els.keepLibraryFuncs.checked,
      noVarRenaming: els.noVarRenaming.checked,
      noCompoundOperators: els.noCompoundOperators.checked,
      noSymbolicNames: els.noSymbolicNames.checked,
      noTimeVaryingInfo: els.noTimeVaryingInfo.checked,
      noOpts: els.noOpts.checked,
      emitCfg: els.emitCfg.checked,
      emitCg: els.emitCg.checked,
      backendDisabledOpts: els.backendDisabledOpts.value.trim(),
      backendEnabledOpts: els.backendEnabledOpts.value.trim(),
      arIndex: els.arIndex.value.trim(),
      arName: els.arName.value.trim()
    };
    if (raw) {
      opts.arch = els.arch.value;
      opts.endian = els.endian.value;
      opts.bits = els.bits.value;
      opts.rawSectionVma = els.rawSectionVma.value.trim();
      opts.rawEntryPoint = els.rawEntryPoint.value.trim();
    }
    return opts;
  }

  function validateOptions(opts) {
    if (opts.mode === 'raw') {
      if (!opts.arch) {
        throw new Error('Raw mode requires an architecture.');
      }
      if (!opts.endian) {
        throw new Error('Raw mode requires an endianness.');
      }
      if (!opts.bits) {
        throw new Error('Raw mode requires a bit size.');
      }
      if (!/^(0x[0-9a-fA-F]+|[0-9]+)$/.test(opts.rawSectionVma)) {
        throw new Error('Section VMA is required in raw mode. Use a decimal or 0x-prefixed hexadecimal address.');
      }
      if (!/^(0x[0-9a-fA-F]+|[0-9]+)$/.test(opts.rawEntryPoint)) {
        throw new Error('Entry point is required in raw mode. Use a decimal or 0x-prefixed hexadecimal address.');
      }
    }
    if (opts.arIndex !== '' && opts.arName !== '') {
      throw new Error('Archive member index and archive member name are mutually exclusive.');
    }
    if (opts.arIndex !== '' && !/^[0-9]+$/.test(opts.arIndex)) {
      throw new Error('Archive member index must be a non-negative integer.');
    }
    var timeoutText = els.timeoutSeconds.value.trim();
    if (timeoutText !== '' && (!/^[0-9]+$/.test(timeoutText) || Number(timeoutText) < 0)) {
      throw new Error('Timeout must be a non-negative number of seconds (0 = no timeout).');
    }
  }

  function getTimeoutSeconds() {
    var text = els.timeoutSeconds.value.trim();
    if (!text) {
      return 0;
    }
    var n = Number(text);
    if (!isFinite(n) || n <= 0) {
      return 0;
    }
    // setTimeout overflows above 2^31-1 ms; cap at 24 hours.
    return Math.min(n, 86400);
  }

  function updateElapsed() {
    if (!state.running) {
      return;
    }
    var seconds = (performance.now() - state.startedAt) / 1000;
    els.elapsedLabel.textContent = seconds.toFixed(1) + ' s elapsed';
  }

  function baseNameOf(fileName) {
    var name = String(fileName || 'input.bin').replace(/^.*[\\/]/, '');
    var dot = name.lastIndexOf('.');
    if (dot > 0) {
      name = name.slice(0, dot);
    }
    return name || 'output';
  }

  function mapOutputName(rel, base, format) {
    if (rel === 'output') {
      return base + (format === 'plain' ? '.c' : '.c.json');
    }
    if (rel.indexOf('output.') === 0 || rel.indexOf('output-') === 0 || rel.indexOf('output_') === 0) {
      return base + rel.slice('output'.length);
    }
    return rel;
  }

  function describeFile(name) {
    var lower = name.toLowerCase();
    if (lower.slice(-2) === '.c') { return 'C source'; }
    if (lower.slice(-3) === '.ll') { return 'LLVM IR'; }
    if (lower.slice(-4) === '.dsm') { return 'Disassembly'; }
    if (lower.slice(-5) === '.json') { return 'JSON'; }
    if (lower.slice(-3) === '.bc') { return 'LLVM bitcode'; }
    if (lower.slice(-4) === '.dot') { return 'Graphviz DOT'; }
    if (lower.indexOf('-unpacked') !== -1) { return 'Unpacked binary'; }
    if (lower.indexOf('-extracted') !== -1) { return 'Extracted file'; }
    return 'Output file';
  }

  function decodeText(bytes) {
    return new TextDecoder('utf-8').decode(bytes);
  }

  function looksBinary(rel, bytes) {
    var lower = rel.toLowerCase();
    if (/\.(bc|o|obj|exe|dll|so|bin)$/.test(lower)) {
      return true;
    }
    if (lower.indexOf('-unpacked') !== -1 || lower.indexOf('-extracted') !== -1) {
      return true;
    }
    var limit = Math.min(bytes.length, 4096);
    var suspicious = 0;
    for (var i = 0; i < limit; i++) {
      var b = bytes[i];
      if (b === 0) {
        return true;
      }
      if (b < 7 || (b > 13 && b < 32 && b !== 27)) {
        suspicious++;
      }
    }
    return limit > 0 && suspicious / limit > 0.1;
  }

  function mimeFor(name) {
    var lower = name.toLowerCase();
    if (lower.slice(-5) === '.json') { return 'application/json;charset=utf-8'; }
    if (lower.slice(-3) === '.bc') { return 'application/octet-stream'; }
    if (lower.slice(-4) === '.dot') { return 'text/vnd.graphviz;charset=utf-8'; }
    if (lower.slice(-2) === '.c') { return 'text/x-csrc;charset=utf-8'; }
    return 'text/plain;charset=utf-8';
  }

  function triggerDownload(filename, bytesOrText, mime) {
    var blob = bytesOrText instanceof Blob
      ? bytesOrText
      : new Blob([bytesOrText], { type: mime || 'application/octet-stream' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 2000);
  }

  function fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    ta.style.top = '0';
    document.body.appendChild(ta);
    ta.select();
    var ok = false;
    try {
      ok = document.execCommand('copy');
    } catch (e) {
      ok = false;
    }
    ta.remove();
    return ok;
  }

  async function copyText(text, button) {
    var ok = false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        ok = true;
      }
    } catch (e) {
      ok = false;
    }
    if (!ok) {
      ok = fallbackCopy(text);
    }
    if (button) {
      var original = button.dataset.label || button.textContent;
      button.dataset.label = original;
      button.textContent = ok ? 'Copied' : 'Copy failed';
      setTimeout(function () {
        button.textContent = original;
      }, 1400);
    }
  }

  function panelButton(label, title, onClick) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn-small btn';
    btn.textContent = label;
    if (title) {
      btn.title = title;
    }
    btn.addEventListener('click', onClick);
    return btn;
  }

  function makePanelShell(panel) {
    var wrap = document.createElement('div');
    wrap.className = 'panel';
    wrap.id = 'panel-content';
    wrap.setAttribute('role', 'tabpanel');
    wrap.setAttribute('aria-labelledby', 'tab-' + panel.id);
    return wrap;
  }

  function makeToolbar(panel, opts) {
    opts = opts || {};
    var bar = document.createElement('div');
    bar.className = 'panel-toolbar';
    var info = document.createElement('div');
    info.className = 'panel-fileinfo';
    var fname = document.createElement('span');
    fname.className = 'panel-filename';
    fname.textContent = panel.filename;
    info.appendChild(fname);
    var sizeText = opts.sizeText !== undefined ? opts.sizeText : formatBytes(panel.bytes ? panel.bytes.length : 0);
    if (sizeText) {
      var size = document.createElement('span');
      size.className = 'panel-filesize';
      size.textContent = sizeText;
      info.appendChild(size);
    }
    bar.appendChild(info);

    var buttons = document.createElement('div');
    buttons.className = 'panel-buttons';
    if (opts.copy) {
      buttons.appendChild(panelButton('Copy', 'Copy to clipboard', function (ev) {
        copyText(opts.copy(), ev.currentTarget);
      }));
    }
    if (opts.download) {
      buttons.appendChild(panelButton('Download', 'Download file', opts.download));
    }
    bar.appendChild(buttons);
    return bar;
  }

  function renderActivePanel() {
    var panel = null;
    for (var i = 0; i < state.panels.length; i++) {
      if (state.panels[i].id === state.activePanelId) {
        panel = state.panels[i];
        break;
      }
    }
    if (!panel) {
      panel = state.panels[0];
      if (panel) {
        state.activePanelId = panel.id;
      }
    }
    els.panels.replaceChildren();
    if (!panel) {
      return;
    }

    var wrap = makePanelShell(panel);

    if (panel.kind === 'log') {
      wrap.appendChild(makeToolbar(panel, {
        sizeText: state.logs.length + ' lines',
        copy: function () { return state.logs.join('\n'); },
        download: function () {
          triggerDownload('retdec.log', state.logs.join('\n') + '\n', 'text/plain;charset=utf-8');
        }
      }));
      var pre = document.createElement('pre');
      pre.id = 'logPre';
      pre.className = 'code-view log-view';
      if (state.logs.length === 0) {
        pre.textContent = 'No log output yet.';
        pre.classList.add('log-empty');
      } else {
        pre.textContent = state.logs.join('\n');
      }
      wrap.appendChild(pre);
      els.panels.appendChild(wrap);
      pre.scrollTop = pre.scrollHeight;
      return;
    }

    if (panel.kind === 'files') {
      var filesBar = document.createElement('div');
      filesBar.className = 'panel-toolbar';
      var filesInfo = document.createElement('div');
      filesInfo.className = 'panel-fileinfo';
      var filesName = document.createElement('span');
      filesName.className = 'panel-filename';
      filesName.textContent = state.outputs.length + ' generated file' + (state.outputs.length === 1 ? '' : 's');
      filesInfo.appendChild(filesName);
      filesBar.appendChild(filesInfo);
      wrap.appendChild(filesBar);

      var list = document.createElement('div');
      list.className = 'files-list';
      state.outputs.forEach(function (out) {
        var row = document.createElement('div');
        row.className = 'file-row';
        var main = document.createElement('div');
        main.className = 'file-row-main';
        var nameEl = document.createElement('span');
        nameEl.className = 'file-row-name';
        nameEl.textContent = out.displayName;
        var metaEl = document.createElement('span');
        metaEl.className = 'file-row-meta';
        metaEl.textContent = formatBytes(out.bytes.length) + ' \u00b7 ' + out.kindLabel;
        main.appendChild(nameEl);
        main.appendChild(metaEl);
        row.appendChild(main);

        var kind = document.createElement('span');
        kind.className = 'file-kind';
        kind.textContent = out.kindLabel;
        row.appendChild(kind);

        row.appendChild(panelButton('Download', 'Download ' + out.displayName, function () {
          triggerDownload(out.displayName, out.bytes, out.isBinary ? 'application/octet-stream' : mimeFor(out.displayName));
        }));
        list.appendChild(row);
      });
      wrap.appendChild(list);
      els.panels.appendChild(wrap);
      return;
    }

    if (panel.kind === 'binary') {
      wrap.appendChild(makeToolbar(panel, {
        download: function () {
          triggerDownload(panel.filename, panel.bytes, 'application/octet-stream');
        }
      }));
      var bin = document.createElement('div');
      bin.className = 'binary-preview';
      var binTitle = document.createElement('strong');
      binTitle.textContent = panel.kindLabel || 'Binary file';
      var binText = document.createElement('span');
      binText.textContent = formatBytes(panel.bytes.length) + ' \u00b7 binary data cannot be shown as text. Use Download to save it.';
      bin.appendChild(binTitle);
      bin.appendChild(binText);
      wrap.appendChild(bin);
      els.panels.appendChild(wrap);
      return;
    }

    // Text panel (primary source, LLVM IR, disassembly, config JSON).
    wrap.appendChild(makeToolbar(panel, {
      copy: function () {
        if (panel.fullText !== null) {
          return panel.fullText;
        }
        return decodeText(panel.bytes);
      },
      download: function () {
        triggerDownload(panel.filename, panel.bytes, mimeFor(panel.filename));
      }
    }));
    if (panel.truncated) {
      var notice = document.createElement('div');
      notice.className = 'panel-notice';
      notice.textContent = 'Preview limited to ' + MAX_PREVIEW_CHARS.toLocaleString() +
        ' characters. Copy and Download still use the full file.';
      wrap.appendChild(notice);
    }
    var code = document.createElement('pre');
    code.className = 'code-view' + (panel.wrap ? ' wrap' : '');
    code.textContent = panel.text;
    wrap.appendChild(code);
    els.panels.appendChild(wrap);
  }

  function renderTabs() {
    els.tabs.replaceChildren();
    state.panels.forEach(function (panel) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tab';
      btn.id = 'tab-' + panel.id;
      btn.setAttribute('role', 'tab');
      btn.dataset.panelId = panel.id;
      var selected = panel.id === state.activePanelId;
      btn.setAttribute('aria-selected', selected ? 'true' : 'false');
      btn.setAttribute('aria-controls', 'panel-content');
      btn.tabIndex = selected ? 0 : -1;
      btn.textContent = panel.label;
      btn.addEventListener('click', function () {
        setActivePanel(panel.id);
      });
      btn.addEventListener('keydown', function (ev) {
        var idx = state.panels.indexOf(panel);
        var next = null;
        if (ev.key === 'ArrowRight') {
          next = state.panels[(idx + 1) % state.panels.length];
        } else if (ev.key === 'ArrowLeft') {
          next = state.panels[(idx - 1 + state.panels.length) % state.panels.length];
        } else if (ev.key === 'Home') {
          next = state.panels[0];
        } else if (ev.key === 'End') {
          next = state.panels[state.panels.length - 1];
        }
        if (next) {
          ev.preventDefault();
          setActivePanel(next.id);
          var nextBtn = $('tab-' + next.id);
          if (nextBtn) {
            nextBtn.focus();
          }
        }
      });
      els.tabs.appendChild(btn);
    });
  }

  function setActivePanel(id) {
    state.activePanelId = id;
    var tabs = els.tabs.querySelectorAll('.tab');
    for (var i = 0; i < tabs.length; i++) {
      var selected = tabs[i].dataset.panelId === id;
      tabs[i].setAttribute('aria-selected', selected ? 'true' : 'false');
      tabs[i].tabIndex = selected ? 0 : -1;
    }
    renderActivePanel();
  }

  function showLogOnly(logPlaceholder) {
    state.panels = [{
      id: 'log',
      label: 'Log',
      kind: 'log',
      filename: 'retdec.log'
    }];
    state.activePanelId = 'log';
    renderTabs();
    renderActivePanel();
    if (logPlaceholder && state.logs.length === 0) {
      appendLogLine('[web] ' + logPlaceholder);
    }
  }

  function buildPanelsFromResult(data) {
    var base = baseNameOf(state.runInputName || (state.input ? state.input.name : 'input.bin'));
    var format = state.lastFormat || 'plain';
    var rawOutputs = data.outputs || [];
    var outputs = rawOutputs.map(function (raw) {
      var bytes = new Uint8Array(raw.bytes);
      var displayName = mapOutputName(raw.rel, base, format);
      var isBinary = looksBinary(raw.rel, bytes);
      return {
        rel: raw.rel,
        displayName: displayName,
        bytes: bytes,
        isBinary: isBinary,
        kindLabel: describeFile(displayName)
      };
    });

    function findRel(rel) {
      for (var i = 0; i < outputs.length; i++) {
        if (outputs[i].rel === rel) {
          return outputs[i];
        }
      }
      return null;
    }

    function makeTextPanel(id, label, out, wrap) {
      var text;
      var fullText = null;
      var truncated = false;
      var decoded = decodeText(out.bytes);
      if (decoded.length > MAX_PREVIEW_CHARS) {
        text = decoded.slice(0, MAX_PREVIEW_CHARS);
        truncated = true;
      } else {
        text = decoded;
        fullText = decoded;
      }
      return {
        id: id,
        label: label,
        kind: 'text',
        filename: out.displayName,
        bytes: out.bytes,
        text: text,
        fullText: fullText,
        truncated: truncated,
        wrap: !!wrap
      };
    }

    var panels = [];
    var primaryRel = 'output';
    if (data.outputPath && data.outputPath.indexOf('/work/') === 0) {
      primaryRel = data.outputPath.slice('/work/'.length);
    }
    var primaryOut = findRel(primaryRel) || outputs[0] || null;
    var primaryLabel = format === 'plain' ? 'C source' : (format === 'json-human' ? 'JSON (human)' : 'JSON');
    if (primaryOut) {
      panels.push(makeTextPanel('primary', primaryLabel, primaryOut, format !== 'plain'));
    }
    var ll = findRel('output.ll');
    if (ll) {
      panels.push(makeTextPanel('ll', 'LLVM IR', ll, false));
    }
    var dsm = findRel('output.dsm');
    if (dsm) {
      panels.push(makeTextPanel('dsm', 'Disassembly', dsm, false));
    }
    var cfg = findRel('output.config.json');
    if (cfg) {
      panels.push(makeTextPanel('config', 'Config JSON', cfg, true));
    }
    if (outputs.length > 0) {
      panels.push({
        id: 'files',
        label: 'Files (' + outputs.length + ')',
        kind: 'files'
      });
    }
    panels.push({
      id: 'log',
      label: 'Log',
      kind: 'log',
      filename: 'retdec.log'
    });

    state.outputs = outputs;
    state.panels = panels;
    return panels;
  }

  function cleanupAfterRun() {
    if (state.elapsedTimer) {
      clearInterval(state.elapsedTimer);
      state.elapsedTimer = null;
    }
    if (state.timeoutTimer) {
      clearTimeout(state.timeoutTimer);
      state.timeoutTimer = null;
    }
    if (state.worker) {
      try {
        state.worker.terminate();
      } catch (e) {
        // Ignore.
      }
      state.worker = null;
    }
    state.running = false;
    // Invalidate late worker events (for example an importScripts error raised
    // while a timed-out or cancelled worker is being terminated).
    state.runId += 1;
    hideProgress();
    refreshButtons();
  }

  function elapsedSeconds() {
    return (performance.now() - state.startedAt) / 1000;
  }

  function handleWorkerFailure(id, message, cancelled) {
    if (id !== state.runId) {
      return;
    }
    var elapsed = elapsedSeconds();
    state.logs.push('[web] ' + (cancelled ? 'Cancelled' : 'Error') + ': ' + message);
    cleanupAfterRun();
    els.elapsedLabel.textContent = elapsed.toFixed(2) + ' s';
    setPill(cancelled ? 'idle' : 'error', cancelled ? 'Cancelled' : 'Error');
    setStatus(cancelled ? 'Decompilation cancelled.' : 'Decompilation failed.');
    if (state.activePanelId !== 'log' || state.panels.length === 0) {
      showLogOnly(null);
    } else {
      renderActivePanel();
    }
    showMessage(message, cancelled ? 'info' : 'error');
    updateResultSummary();
  }

  function updateResultSummary() {
    if (!state.outputs.length) {
      els.resultSummary.textContent = '';
      return;
    }
    var total = 0;
    state.outputs.forEach(function (o) {
      total += o.bytes.length;
    });
    els.resultSummary.textContent = state.outputs.length + ' files \u00b7 ' + formatBytes(total);
  }

  function handleWorkerResult(id, data) {
    if (id !== state.runId) {
      return;
    }
    var elapsed = elapsedSeconds();
    if (state.logs.length === 0 && data.log && data.log.length) {
      data.log.forEach(function (line) {
        state.logs.push(line);
      });
    }
    state.logs.push('[web] RetDec exited with code ' + data.exitCode + ' in ' + elapsed.toFixed(2) + ' s');
    cleanupAfterRun();
    state.result = data;
    buildPanelsFromResult(data);
    els.elapsedLabel.textContent = elapsed.toFixed(2) + ' s';
    updateResultSummary();

    if (data.ok && state.panels.some(function (p) { return p.id === 'primary'; })) {
      state.activePanelId = 'primary';
      renderTabs();
      renderActivePanel();
      setPill('ok', 'Ready');
      setStatus('Decompiled ' + (state.runInputName || (state.input ? state.input.name : 'input')) + ' successfully in ' + elapsed.toFixed(2) + ' s.');
      clearMessage();
    } else if (data.ok) {
      state.activePanelId = 'files';
      renderTabs();
      renderActivePanel();
      setPill('ok', 'Ready');
      setStatus('Decompilation finished in ' + elapsed.toFixed(2) + ' s, but no primary C/JSON output was produced.');
      showMessage('RetDec finished without producing a primary output file. Check the Files and Log tabs.', 'error');
    } else {
      state.activePanelId = 'log';
      renderTabs();
      renderActivePanel();
      setPill('error', 'Error');
      setStatus('RetDec exited with code ' + data.exitCode + ' after ' + elapsed.toFixed(2) + ' s. See the Log tab for details.');
      showMessage('Decompilation failed (RetDec exit code ' + data.exitCode + '). See the Log tab for the engine messages.', 'error');
    }
  }

  function handleWorkerMessage(id, data) {
    if (!data || id !== state.runId) {
      return;
    }
    switch (data.type) {
      case 'status': {
        var phase = data.phase;
        var message = data.message || '';
        appendLogLine('[web] ' + message);
        setStatus(message);
        if (phase === 'engine') {
          setPill('busy', 'Loading engine');
          showProgress(null, 'Downloading and instantiating retdec.wasm\u2026', true);
        } else if (phase === 'support') {
          setPill('busy', 'Loading support');
          showProgress(null, 'Fetching support.tar.gz\u2026', true);
        } else if (phase === 'unpack') {
          setPill('busy', 'Preparing engine');
          showProgress(null, 'Unpacking support data into the virtual filesystem\u2026', true);
        } else if (phase === 'decompiling') {
          setPill('busy', 'Decompiling');
          showProgress(null, 'Running the RetDec pipeline in WebAssembly\u2026', true);
        }
        break;
      }
      case 'progress': {
        if (data.phase === 'support-download') {
          var label = 'Downloading support data';
          var pct = null;
          if (data.total > 0) {
            pct = (data.loaded / data.total) * 100;
            label += ': ' + formatBytes(data.loaded) + ' / ' + formatBytes(data.total);
          } else {
            label += ': ' + formatBytes(data.loaded);
          }
          showProgress(pct, label, pct === null);
        }
        break;
      }
      case 'args': {
        state.lastArgs = data.args || [];
        appendLogLine('[web] retdec-decompiler ' + state.lastArgs.map(shellQuote).join(' '));
        if (data.supportFiles) {
          appendLogLine('[web] support archive unpacked: ' + data.supportFiles + ' files');
        }
        break;
      }
      case 'log': {
        appendLogLine(data.line);
        break;
      }
      case 'result': {
        handleWorkerResult(id, data);
        break;
      }
      case 'error': {
        var extra = data.exitCode !== null && data.exitCode !== undefined && data.exitCode !== 0
          ? ' (exit code ' + data.exitCode + ')'
          : '';
        handleWorkerFailure(id, (data.message || 'Unknown worker error') + extra, false);
        break;
      }
      default:
        break;
    }
  }

  function startDecompile() {
    if (state.running) {
      return;
    }
    if (!state.input) {
      showMessage('Choose a binary file first.', 'error');
      return;
    }
    var options;
    try {
      options = collectOptions();
      validateOptions(options);
    } catch (e) {
      showMessage(e && e.message ? e.message : String(e), 'error');
      return;
    }

    clearMessage();
    state.running = true;
    state.runId += 1;
    var id = state.runId;
    state.startedAt = performance.now();
    state.result = null;
    state.outputs = [];
    state.panels = [];
    state.logs = [];
    state.lastFormat = options.outputFormat;
    state.lastArgs = [];
    state.runInputName = state.input.name;

    els.emptyState.classList.add('hidden');
    els.resultArea.classList.remove('hidden');
    els.elapsedLabel.textContent = '0.0 s elapsed';
    setPill('busy', 'Starting engine');
    setStatus('Starting RetDec engine\u2026');
    refreshButtons();
    showLogOnly('Starting RetDec engine\u2026');

    var worker;
    try {
      worker = new Worker('worker.js');
    } catch (e) {
      handleWorkerFailure(id, 'Could not start the Web Worker: ' + (e && e.message ? e.message : e), false);
      return;
    }
    state.worker = worker;
    worker.onmessage = function (event) {
      if (state.worker !== worker) {
        return;
      }
      handleWorkerMessage(id, event.data);
    };
    worker.onerror = function (event) {
      if (state.worker !== worker) {
        return;
      }
      if (event && typeof event.preventDefault === 'function') {
        event.preventDefault();
      }
      var msg = event && event.message ? event.message : 'Failed to load the engine worker script.';
      handleWorkerFailure(id, 'Engine worker error: ' + msg, false);
    };
    worker.onmessageerror = function () {
      if (state.worker !== worker) {
        return;
      }
      handleWorkerFailure(id, 'Could not deserialize a message from the engine worker.', false);
    };

    var inputCopy = state.input.bytes.slice();
    try {
      worker.postMessage({
        type: 'decompile',
        id: id,
        fileName: state.input.name,
        input: inputCopy.buffer,
        options: options
      }, [inputCopy.buffer]);
    } catch (e) {
      handleWorkerFailure(id, 'Could not send the input to the engine worker: ' + (e && e.message ? e.message : e), false);
      return;
    }

    state.elapsedTimer = setInterval(updateElapsed, 100);
    var timeoutSeconds = getTimeoutSeconds();
    if (timeoutSeconds > 0) {
      state.timeoutTimer = setTimeout(function () {
        if (state.running && state.runId === id && state.worker === worker) {
          handleWorkerFailure(
            id,
            'Decompilation timed out after ' + timeoutSeconds + ' seconds. The Web Worker was terminated.',
            false
          );
        }
      }, timeoutSeconds * 1000);
    }
  }

  function cancelDecompile() {
    if (!state.running) {
      return;
    }
    handleWorkerFailure(state.runId, 'Decompilation was cancelled by the user.', true);
  }

  function init() {
    els.fileInput.addEventListener('change', function () {
      var files = els.fileInput.files;
      if (files && files.length) {
        loadFileObject(files[0]);
      }
      els.fileInput.value = '';
    });

    els.dropZone.addEventListener('click', function (ev) {
      if (ev.target === els.clearFileBtn || els.clearFileBtn.contains(ev.target)) {
        return;
      }
      if (state.running) {
        showMessage('Wait for the current decompilation to finish, or cancel it first.', 'error');
        return;
      }
      els.fileInput.click();
    });
    els.dropZone.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        if (state.running) {
          showMessage('Wait for the current decompilation to finish, or cancel it first.', 'error');
          return;
        }
        els.fileInput.click();
      }
    });
    els.dropZone.addEventListener('dragover', function (ev) {
      ev.preventDefault();
      els.dropZone.classList.add('drag-over');
    });
    els.dropZone.addEventListener('dragleave', function (ev) {
      if (!els.dropZone.contains(ev.relatedTarget)) {
        els.dropZone.classList.remove('drag-over');
      }
    });
    els.dropZone.addEventListener('drop', function (ev) {
      ev.preventDefault();
      els.dropZone.classList.remove('drag-over');
      if (state.running) {
        showMessage('Wait for the current decompilation to finish, or cancel it first.', 'error');
        return;
      }
      var dt = ev.dataTransfer;
      if (dt && dt.files && dt.files.length) {
        loadFileObject(dt.files[0]);
      }
    });
    window.addEventListener('dragover', function (ev) {
      ev.preventDefault();
    });
    window.addEventListener('drop', function (ev) {
      ev.preventDefault();
    });

    els.clearFileBtn.addEventListener('click', function (ev) {
      ev.stopPropagation();
      if (state.running) {
        return;
      }
      clearInput();
    });

    var sampleButtons = document.querySelectorAll('[data-sample]');
    for (var i = 0; i < sampleButtons.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          if (state.running) {
            return;
          }
          loadSample(btn.dataset.sample, btn.dataset.name);
        });
      })(sampleButtons[i]);
    }

    var modeRadios = document.querySelectorAll('input[name="mode"]');
    for (var j = 0; j < modeRadios.length; j++) {
      modeRadios[j].addEventListener('change', refreshModeFields);
    }

    els.decompileBtn.addEventListener('click', startDecompile);
    els.cancelBtn.addEventListener('click', cancelDecompile);

    window.addEventListener('beforeunload', function () {
      if (state.worker) {
        state.worker.terminate();
      }
    });

    refreshModeFields();
    refreshButtons();
    updateResultSummary();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
