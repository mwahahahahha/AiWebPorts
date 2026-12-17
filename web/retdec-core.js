/*
 * RetDec Web core runtime helpers.
 *
 * Shared by the browser Web Worker (worker.js) and the Node.js engine tests.
 * It knows how to:
 *   - decompress and unpack support.tar.gz into Emscripten's MEMFS,
 *   - build retdec-decompiler CLI arguments,
 *   - run the original RetDec main() through Emscripten's callMain(),
 *   - collect the generated files from MEMFS.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.RetDecCore = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var ENGINE_ROOT = '/retdec';
  var ENGINE_BIN_DIR = '/retdec/bin';
  var SUPPORT_DIR = '/retdec/share/retdec';
  var WORK_DIR = '/work';
  var INPUT_PATH = '/work/input.bin';
  var OUTPUT_PATH = '/work/output';

  function ensureDir(FS, path) {
    if (!path || path === '/') {
      return;
    }
    if (typeof FS.mkdirTree === 'function') {
      FS.mkdirTree(path);
      return;
    }
    var parts = path.split('/').filter(Boolean);
    var cur = '';
    for (var i = 0; i < parts.length; i++) {
      cur += '/' + parts[i];
      try {
        var st = FS.stat(cur);
        if (!FS.isDir(st.mode)) {
          throw new Error('Not a directory: ' + cur);
        }
      } catch (e) {
        try {
          FS.mkdir(cur);
        } catch (e2) {
          var st2 = FS.stat(cur);
          if (!FS.isDir(st2.mode)) {
            throw e2;
          }
        }
      }
    }
  }

  function readCString(bytes, start, length, decoder) {
    var end = start;
    var max = start + length;
    while (end < max && bytes[end] !== 0) {
      end++;
    }
    return decoder.decode(bytes.subarray(start, end));
  }

  function readOctal(bytes, start, length) {
    var s = '';
    for (var i = start; i < start + length; i++) {
      var b = bytes[i];
      if (b === 0) {
        break;
      }
      s += String.fromCharCode(b);
    }
    s = s.replace(/^[\s\u0000]+|[\s\u0000]+$/g, '');
    if (!s) {
      return 0;
    }
    if (!/^[0-7]+$/.test(s)) {
      throw new Error('Invalid octal field in tar header: "' + s + '"');
    }
    return parseInt(s, 8);
  }

  function isZeroBlock(bytes, offset, length) {
    for (var i = 0; i < length; i++) {
      if (bytes[offset + i] !== 0) {
        return false;
      }
    }
    return true;
  }

  function verifyTarHeader(header) {
    var stored = readOctal(header, 148, 8);
    var sum = 0;
    for (var i = 0; i < 512; i++) {
      sum += (i >= 148 && i < 156) ? 32 : header[i];
    }
    if (stored !== sum) {
      throw new Error('Invalid tar header checksum');
    }
  }

  function safeTarPath(rel) {
    var cleaned = rel.replace(/^\.\//, '').replace(/\/+$/, '');
    if (!cleaned || cleaned.charAt(0) === '/' || cleaned.indexOf('\\') !== -1) {
      throw new Error('Unsafe tar path: ' + rel);
    }
    var parts = cleaned.split('/');
    for (var i = 0; i < parts.length; i++) {
      if (parts[i] === '' || parts[i] === '.' || parts[i] === '..') {
        throw new Error('Unsafe tar path: ' + rel);
      }
    }
    return cleaned;
  }

  /**
   * Unpack an uncompressed USTAR archive into the Emscripten filesystem.
   * Only regular files and directories are supported (the support pack uses
   * regular files only).
   */
  function unpackTarIntoFs(FS, tarBytes, destDir) {
    var decoder = new TextDecoder('utf-8');
    ensureDir(FS, destDir);
    var offset = 0;
    var fileCount = 0;
    var totalBytes = 0;
    var dirCount = 0;

    while (offset + 512 <= tarBytes.length) {
      var header = tarBytes.subarray(offset, offset + 512);
      if (isZeroBlock(tarBytes, offset, 512)) {
        break;
      }
      verifyTarHeader(header);
      var name = readCString(header, 0, 100, decoder);
      var prefix = readCString(header, 345, 155, decoder);
      var fullName = prefix ? prefix + '/' + name : name;
      var size = readOctal(header, 124, 12);
      var type = String.fromCharCode(header[156] || 48);
      offset += 512;

      if (offset + size > tarBytes.length) {
        throw new Error('Truncated tar archive at ' + fullName);
      }

      if (type === '0' || type === '\u0000' || type === '7') {
        var rel = safeTarPath(fullName);
        var target = destDir + '/' + rel;
        var slash = target.lastIndexOf('/');
        if (slash > 0) {
          ensureDir(FS, target.slice(0, slash));
        }
        FS.writeFile(target, tarBytes.subarray(offset, offset + size));
        fileCount++;
        totalBytes += size;
      } else if (type === '5') {
        if (!isZeroBlock(tarBytes, 0, 0)) {
          ensureDir(FS, destDir + '/' + safeTarPath(fullName));
          dirCount++;
        }
      } else {
        throw new Error('Unsupported tar entry type "' + type + '" for ' + fullName);
      }

      offset += Math.ceil(size / 512) * 512;
    }

    if (fileCount === 0) {
      throw new Error('Support archive contained no files');
    }
    return { fileCount: fileCount, dirCount: dirCount, totalBytes: totalBytes };
  }

  async function decompressGzip(compressed) {
    if (typeof DecompressionStream !== 'function') {
      throw new Error(
        'This browser does not support DecompressionStream (gzip). ' +
        'Use a current version of Chrome, Edge, Firefox, or Safari.'
      );
    }
    var source = new Blob([compressed]).stream();
    var decompressed = source.pipeThrough(new DecompressionStream('gzip'));
    var arrayBuffer = await new Response(decompressed).arrayBuffer();
    return new Uint8Array(arrayBuffer);
  }

  /**
   * Unpack the gzip-compressed support.tar.gz into /retdec/share/retdec.
   */
  async function unpackSupport(FS, compressedBytes) {
    ensureDir(FS, ENGINE_BIN_DIR);
    ensureDir(FS, SUPPORT_DIR);
    var tarBytes = await decompressGzip(compressedBytes);
    var stats = unpackTarIntoFs(FS, tarBytes, SUPPORT_DIR);
    return stats;
  }

  function normalizeAddress(value, label) {
    var s = String(value == null ? '' : value).trim();
    if (!s) {
      throw new Error(label + ' is required in raw mode');
    }
    if (/^0x[0-9a-fA-F]+$/.test(s) || /^[0-9]+$/.test(s)) {
      return s;
    }
    throw new Error(label + ' must be a decimal or 0x-prefixed hexadecimal address');
  }

  /**
   * Translate UI options into retdec-decompiler CLI arguments. Do not include
   * a program name: Emscripten prepends argv[0] (`./this.program`) itself.
   */
  function buildArgs(options) {
    var opts = options || {};
    var args = [];

    // Verbose is the upstream default (no -s). -s silences phase progress.
    if (opts.silent === true) {
      args.push('-s');
    }

    var format = opts.outputFormat || 'plain';
    if (['plain', 'json', 'json-human'].indexOf(format) === -1) {
      throw new Error('Unsupported output format: ' + format);
    }
    if (format !== 'plain') {
      args.push('-f', format);
    }
    args.push('-o', OUTPUT_PATH);

    var mode = opts.mode || 'bin';
    if (mode === 'raw') {
      var arch = opts.arch || '';
      var endian = opts.endian || '';
      var bits = String(opts.bits || '');
      if (!arch) {
        throw new Error('Architecture is required in raw mode');
      }
      if (['little', 'big'].indexOf(endian) === -1) {
        throw new Error('Endianness must be little or big in raw mode');
      }
      if (['16', '32', '64'].indexOf(bits) === -1) {
        throw new Error('Bit size must be 16, 32, or 64 in raw mode');
      }
      args.push('-m', 'raw', '-a', arch, '-e', endian, '-b', bits);
      args.push(
        '--raw-section-vma',
        normalizeAddress(opts.rawSectionVma, 'Section VMA'),
        '--raw-entry-point',
        normalizeAddress(opts.rawEntryPoint, 'Entry point')
      );
    } else if (mode !== 'bin') {
      throw new Error('Unsupported mode: ' + mode);
    }

    if (opts.keepUnreachable) {
      args.push('-k');
    }
    if (opts.disableStaticCodeDetection) {
      args.push('--disable-static-code-detection');
    }
    if (opts.selectRanges) {
      args.push('--select-ranges', String(opts.selectRanges).trim());
    }
    if (opts.selectFunctions) {
      args.push('--select-functions', String(opts.selectFunctions).trim());
    }
    if (opts.selectDecodeOnly) {
      args.push('--select-decode-only');
    }
    if (opts.arIndex !== undefined && opts.arIndex !== null && String(opts.arIndex).trim() !== '') {
      args.push('--ar-index', String(opts.arIndex).trim());
    }
    if (opts.arName && String(opts.arName).trim() !== '') {
      if (opts.arIndex !== undefined && opts.arIndex !== null && String(opts.arIndex).trim() !== '') {
        throw new Error('Archive index and archive name are mutually exclusive');
      }
      args.push('--ar-name', String(opts.arName).trim());
    }

    if (opts.backendVarRenamer) {
      args.push('--backend-var-renamer', String(opts.backendVarRenamer));
    }
    if (opts.backendCallInfoObtainer) {
      args.push('--backend-call-info-obtainer', String(opts.backendCallInfoObtainer));
    }
    if (opts.backendDisabledOpts) {
      args.push('--backend-disabled-opts', String(opts.backendDisabledOpts).trim());
    }
    if (opts.backendEnabledOpts) {
      args.push('--backend-enabled-opts', String(opts.backendEnabledOpts).trim());
    }
    if (opts.noOpts) {
      args.push('--backend-no-opts');
    }
    if (opts.emitCfg) {
      args.push('--backend-emit-cfg');
    }
    if (opts.emitCg) {
      args.push('--backend-emit-cg');
    }
    if (opts.keepAllBrackets) {
      args.push('--backend-keep-all-brackets');
    }
    if (opts.keepLibraryFuncs) {
      args.push('--backend-keep-library-funcs');
    }
    if (opts.noTimeVaryingInfo) {
      args.push('--backend-no-time-varying-info');
    }
    if (opts.noVarRenaming) {
      args.push('--backend-no-var-renaming');
    }
    if (opts.noCompoundOperators) {
      args.push('--backend-no-compound-operators');
    }
    if (opts.noSymbolicNames) {
      args.push('--backend-no-symbolic-names');
    }

    if (opts.extraArgs && opts.extraArgs.length) {
      throw new Error('extraArgs is not supported');
    }

    args.push(INPUT_PATH);
    return {
      args: args,
      inputPath: INPUT_PATH,
      outputPath: OUTPUT_PATH,
      outputBase: OUTPUT_PATH
    };
  }

  function listFilesRecursive(FS, dir, relPrefix, results) {
    var names = FS.readdir(dir).slice().sort();
    for (var i = 0; i < names.length; i++) {
      var name = names[i];
      if (name === '.' || name === '..') {
        continue;
      }
      var full = dir + '/' + name;
      var st = FS.stat(full);
      var rel = relPrefix ? relPrefix + '/' + name : name;
      if (FS.isDir(st.mode)) {
        listFilesRecursive(FS, full, rel, results);
      } else if (FS.isFile(st.mode)) {
        results.push({ path: full, rel: rel });
      }
    }
  }

  /**
   * Collect every generated file under /work except the uploaded input file.
   */
  function collectOutputs(FS) {
    ensureDir(FS, WORK_DIR);
    var entries = [];
    listFilesRecursive(FS, WORK_DIR, '', entries);
    var outputs = [];
    for (var i = 0; i < entries.length; i++) {
      var entry = entries[i];
      if (entry.path === INPUT_PATH) {
        continue;
      }
      var data = FS.readFile(entry.path);
      outputs.push({
        rel: entry.rel,
        path: entry.path,
        bytes: new Uint8Array(data)
      });
    }
    return outputs;
  }

  function setInputFile(FS, inputBytes) {
    ensureDir(FS, WORK_DIR);
    ensureDir(FS, ENGINE_BIN_DIR);
    ensureDir(FS, SUPPORT_DIR);
    try {
      FS.unlink(INPUT_PATH);
    } catch (e) {
      // Not present.
    }
    FS.writeFile(INPUT_PATH, new Uint8Array(inputBytes));
    FS.chdir(WORK_DIR);
  }

  function runMain(Module, args) {
    var ret;
    var thrown = null;
    try {
      ret = Module.callMain(args);
    } catch (e) {
      if (e && (e.name === 'ExitStatus' || e.name === 'ProgramTerminated')) {
        ret = typeof e.status === 'number' ? e.status : 1;
      } else {
        thrown = e;
      }
    }
    if (thrown) {
      throw thrown;
    }
    if (typeof ret !== 'number') {
      ret = 0;
    }
    // Emscripten's Node quit_() sets process.exitCode as a side effect of
    // exitJS() even when main() returns normally. The caller uses the returned
    // exit code instead, so clear the side effect.
    if (typeof process !== 'undefined' && process.versions && process.versions.node) {
      process.exitCode = 0;
    }
    return ret;
  }

  return {
    ENGINE_ROOT: ENGINE_ROOT,
    ENGINE_BIN_DIR: ENGINE_BIN_DIR,
    SUPPORT_DIR: SUPPORT_DIR,
    WORK_DIR: WORK_DIR,
    INPUT_PATH: INPUT_PATH,
    OUTPUT_PATH: OUTPUT_PATH,
    ensureDir: ensureDir,
    unpackTarIntoFs: unpackTarIntoFs,
    decompressGzip: decompressGzip,
    unpackSupport: unpackSupport,
    buildArgs: buildArgs,
    collectOutputs: collectOutputs,
    setInputFile: setInputFile,
    runMain: runMain
  };
});
