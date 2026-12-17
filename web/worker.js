/*
 * RetDec Web Worker.
 *
 * One fresh worker runs one decompilation:
 *   1. load the Emscripten module (the original RetDec v5.0 CLI compiled to Wasm),
 *   2. fetch and unpack support.tar.gz into MEMFS at /retdec/share/retdec,
 *   3. write the uploaded binary to /work/input.bin,
 *   4. call the original RetDec main() with CLI arguments,
 *   5. return every generated output file to the page.
 */
'use strict';

importScripts('retdec-core.js', 'engine/retdec.js');

var core = self.RetDecCore;
var currentId = null;
var logLines = [];

function post(message, transfer) {
  self.postMessage(message, transfer || []);
}

function pushLog(line) {
  var text = String(line == null ? '' : line);
  // RetDec emits ANSI color codes when it thinks stderr is a terminal.
  text = text.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '');
  var parts = text.split(/\r?\n/);
  for (var i = 0; i < parts.length; i++) {
    if (parts[i] === '' && parts.length > 1) {
      continue;
    }
    logLines.push(parts[i]);
    if (logLines.length > 4000) {
      logLines.splice(0, logLines.length - 4000);
    }
    post({ type: 'log', id: currentId, line: parts[i] });
  }
}

function postError(error, exitCode) {
  var message;
  if (error && error.message) {
    message = error.message;
  } else {
    message = String(error);
  }
  post({
    type: 'error',
    id: currentId,
    message: message,
    stack: error && error.stack ? String(error.stack) : '',
    exitCode: typeof exitCode === 'number' ? exitCode : null,
    log: logLines.slice()
  });
}

async function fetchBytesWithProgress(url, phase, label) {
  var response = await fetch(url, { cache: 'default' });
  if (!response.ok) {
    throw new Error('Failed to fetch ' + url + ' (HTTP ' + response.status + ')');
  }
  var total = parseInt(response.headers.get('Content-Length') || '0', 10) || 0;
  if (!response.body || typeof response.body.getReader !== 'function') {
    var all = new Uint8Array(await response.arrayBuffer());
    post({
      type: 'progress', id: currentId, phase: phase, label: label,
      loaded: all.byteLength, total: total || all.byteLength
    });
    return all;
  }
  var reader = response.body.getReader();
  var chunks = [];
  var received = 0;
  var lastPost = 0;
  for (;;) {
    var step = await reader.read();
    if (step.done) {
      break;
    }
    chunks.push(step.value);
    received += step.value.byteLength;
    var now = Date.now();
    if (now - lastPost > 100) {
      lastPost = now;
      post({
        type: 'progress', id: currentId, phase: phase, label: label,
        loaded: received, total: total
      });
    }
  }
  var out = new Uint8Array(received);
  var offset = 0;
  for (var i = 0; i < chunks.length; i++) {
    out.set(chunks[i], offset);
    offset += chunks[i].byteLength;
  }
  post({
    type: 'progress', id: currentId, phase: phase, label: label,
    loaded: received, total: total || received
  });
  return out;
}

async function runDecompile(message) {
  var startedAt = Date.now();
  post({
    type: 'status', id: currentId, phase: 'engine',
    message: 'Loading RetDec engine (WebAssembly)…'
  });

  var factory = self.createRetDec;
  if (typeof factory !== 'function') {
    throw new Error('RetDec engine script did not define createRetDec');
  }
  var engineBase = new URL('engine/', self.location.href);
  var Module = await factory({
    locateFile: function (path) {
      return new URL(path, engineBase).href;
    },
    print: function (line) {
      pushLog(line);
    },
    printErr: function (line) {
      pushLog(line);
    },
    noInitialRun: true
  });

  post({
    type: 'status', id: currentId, phase: 'support',
    message: 'Loading RetDec support data (8.4 MB)…'
  });
  var supportUrl = new URL('engine/support.tar.gz', self.location.href).href;
  var supportBytes = await fetchBytesWithProgress(
    supportUrl, 'support-download', 'Downloading support data'
  );

  post({
    type: 'status', id: currentId, phase: 'unpack',
    message: 'Unpacking support data into the virtual filesystem…'
  });
  var supportStats = await core.unpackSupport(Module.FS, supportBytes);
  post({
    type: 'status', id: currentId, phase: 'decompiling',
    message: 'Decompiling ' + (message.fileName || 'input') + '…'
  });

  core.setInputFile(Module.FS, message.input);
  var built = core.buildArgs(message.options || {});
  post({
    type: 'args', id: currentId, args: built.args,
    supportFiles: supportStats.fileCount
  });

  var exitCode = core.runMain(Module, built.args);
  var outputs = core.collectOutputs(Module.FS);
  var elapsedMs = Date.now() - startedAt;
  var transfer = outputs.map(function (o) {
    return o.bytes.buffer;
  });
  post({
    type: 'result',
    id: currentId,
    ok: exitCode === 0,
    exitCode: exitCode,
    outputs: outputs,
    outputPath: built.outputPath,
    outputBase: built.outputBase,
    args: built.args,
    log: logLines.slice(),
    elapsedMs: elapsedMs,
    supportFiles: supportStats.fileCount
  }, transfer);

  setTimeout(function () {
    self.close();
  }, 50);
}

self.onmessage = function (event) {
  var message = event.data || {};
  if (message.type !== 'decompile') {
    return;
  }
  currentId = message.id;
  logLines = [];
  runDecompile(message).catch(function (error) {
    postError(error);
  });
};
