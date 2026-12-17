#!/usr/bin/env node
/*
 * Automated regression tests for the RetDec WebAssembly engine.
 *
 * Each test runs the real browser engine (web/engine/retdec.js + retdec.wasm +
 * support.tar.gz) in Node.js with a fresh Emscripten module, then checks the
 * generated files against outputs produced by the stock RetDec v5.0 Linux
 * release (tests/expected/). If a stock binary is available (default
 * /tmp/retdec-stock/bin/retdec-decompiler, or RETDEC_STOCK_BIN), the test also
 * runs it live and compares the primary output byte-for-byte.
 *
 * Usage:
 *   node tests/engine-tests.js
 *   RETDEC_STOCK_BIN=/path/to/retdec-decompiler node tests/engine-tests.js
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const ENGINE_DIR = path.join(ROOT, 'web', 'engine');
const SUPPORT_PATH = path.join(ENGINE_DIR, 'support.tar.gz');
const STOCK_BIN = process.env.RETDEC_STOCK_BIN || '/tmp/retdec-stock/bin/retdec-decompiler';
const core = require(path.join(ROOT, 'web', 'retdec-core.js'));
const createRetDec = require(path.join(ENGINE_DIR, 'retdec.js'));

const supportBytes = new Uint8Array(fs.readFileSync(SUPPORT_PATH));
const hasStock = fs.existsSync(STOCK_BIN);

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel));
}

async function runWasm(inputBytes, options) {
  const logs = [];
  const Module = await createRetDec({
    locateFile: (p) => path.join(ENGINE_DIR, p),
    print: (line) => logs.push(String(line)),
    printErr: (line) => logs.push(String(line))
  });
  await core.unpackSupport(Module.FS, supportBytes);
  core.setInputFile(Module.FS, inputBytes);
  const built = core.buildArgs(options);
  const rc = core.runMain(Module, built.args);
  const outputs = core.collectOutputs(Module.FS);
  const map = {};
  for (const o of outputs) {
    map[o.rel] = Buffer.from(o.bytes);
  }
  return { rc, outputs: map, logs, args: built.args };
}

function runStock(inputBytes, options) {
  if (!hasStock) {
    return null;
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'retdec-stock-test-'));
  const inputPath = path.join(dir, 'input.bin');
  const outputPath = path.join(dir, 'output');
  fs.writeFileSync(inputPath, inputBytes);
  const built = core.buildArgs(options);
  const args = built.args.map((a) => {
    if (a === '/work/input.bin') return inputPath;
    if (a === '/work/output') return outputPath;
    return a;
  });
  const res = spawnSync(STOCK_BIN, args, {
    encoding: 'utf8',
    timeout: 120000,
    maxBuffer: 32 * 1024 * 1024
  });
  const outputs = {};
  for (const name of fs.readdirSync(dir)) {
    if (name === 'input.bin') continue;
    const full = path.join(dir, name);
    if (fs.statSync(full).isFile()) {
      outputs[name] = fs.readFileSync(full);
    }
  }
  fs.rmSync(dir, { recursive: true, force: true });
  return { rc: res.status, outputs, stdout: res.stdout, stderr: res.stderr };
}

const cases = [
  {
    name: 'ELF x86-64 -O0 plain C (verbose log)',
    input: read('testdata/crackme_O0.elf'),
    options: { outputFormat: 'plain', silent: false },
    expected: {
      output: 'tests/expected/crackme_O0.c',
      'output.ll': 'tests/expected/crackme_O0.ll'
    },
    extraCheck(result) {
      if (!result.outputs['output.bc']) throw new Error('missing output.bc');
      if (!result.outputs['output.dsm']) throw new Error('missing output.dsm');
      if (!result.outputs['output.config.json']) throw new Error('missing output.config.json');
      if (!result.logs.some((l) => l.includes('Running phase:'))) {
        throw new Error('verbose log did not contain RetDec phase lines');
      }
    }
  },
  {
    name: 'ELF x86-64 -O2 plain C',
    input: read('testdata/crackme_O2.elf'),
    options: { outputFormat: 'plain', silent: true },
    expected: {
      output: 'tests/expected/crackme_O2.c',
      'output.ll': 'tests/expected/crackme_O2.ll'
    }
  },
  {
    name: 'ELF x86-64 -O0 JSON output',
    input: read('testdata/crackme_O0.elf'),
    options: { outputFormat: 'json', silent: true },
    expected: {
      output: 'tests/expected/crackme_O0.c.json'
    },
    extraCheck(result) {
      const parsed = JSON.parse(result.outputs.output.toString('utf8'));
      if (!parsed || !Array.isArray(parsed.tokens) || parsed.tokens.length === 0) {
        throw new Error('JSON output does not contain a non-empty tokens array');
      }
    }
  },
  {
    name: 'Raw x86-64 (mov eax, 42; ret)',
    input: read('tests/fixtures/tiny_x64.bin'),
    options: {
      mode: 'raw', arch: 'x86-64', endian: 'little', bits: '64',
      rawSectionVma: '0x1000', rawEntryPoint: '0x1000',
      outputFormat: 'plain', silent: true
    },
    expected: {
      output: 'tests/expected/tiny_x64.c'
    }
  },
  {
    name: 'Raw ARM64 (mov w0, #42; ret)',
    input: read('tests/fixtures/tiny_arm64.bin'),
    options: {
      mode: 'raw', arch: 'arm64', endian: 'little', bits: '64',
      rawSectionVma: '0x1000', rawEntryPoint: '0x1000',
      outputFormat: 'plain', silent: true
    },
    expected: {
      output: 'tests/expected/tiny_arm64.c'
    }
  },
  {
    name: 'Selective decompilation (--select-functions main)',
    input: read('testdata/crackme_O0.elf'),
    options: { selectFunctions: 'main', outputFormat: 'plain', silent: true },
    expected: {
      output: 'tests/expected/crackme_O0_main.c'
    }
  },
  {
    name: 'Invalid input fails cleanly',
    input: Buffer.from('this is not an executable file\n'),
    options: { outputFormat: 'plain', silent: true },
    expectFailure: true,
    extraCheck(result) {
      if (result.outputs.output) {
        throw new Error('invalid input unexpectedly produced a primary output');
      }
      const allLogs = result.logs.join('\n');
      if (!/unknown format|Failed to load input file/i.test(allLogs)) {
        throw new Error('error log did not explain the invalid input');
      }
    }
  }
];

function compareBuffers(label, actual, expected) {
  if (!actual) {
    throw new Error(label + ': missing output');
  }
  if (!actual.equals(expected)) {
    const a = actual.toString('utf8');
    const e = expected.toString('utf8');
    const al = a.split('\n');
    const el = e.split('\n');
    let line = 0;
    while (line < al.length && line < el.length && al[line] === el[line]) line++;
    throw new Error(
      label + ': output differs from expected at line ' + (line + 1) +
      '\n  expected: ' + JSON.stringify((el[line] || '').slice(0, 160)) +
      '\n  actual:   ' + JSON.stringify((al[line] || '').slice(0, 160))
    );
  }
}

async function main() {
  console.log('RetDec WebAssembly engine tests');
  console.log('  engine: ' + path.join(ENGINE_DIR, 'retdec.wasm'));
  console.log('  stock oracle: ' + (hasStock ? STOCK_BIN : '(not found; expected files only)'));
  console.log('');

  let passed = 0;
  let failed = 0;
  for (const testCase of cases) {
    const started = Date.now();
    try {
      const result = await runWasm(testCase.input, testCase.options);
      const elapsed = Date.now() - started;

      if (testCase.expectFailure) {
        if (result.rc === 0) {
          throw new Error('expected a non-zero exit code, got 0');
        }
      } else {
        if (result.rc !== 0) {
          throw new Error('exit code ' + result.rc + '\n' + result.logs.slice(-12).join('\n'));
        }
        for (const [rel, expectedPath] of Object.entries(testCase.expected || {})) {
          compareBuffers(rel, result.outputs[rel], read(expectedPath));
        }
      }
      if (testCase.extraCheck) {
        testCase.extraCheck(result);
      }

      let stockNote = '';
      if (hasStock) {
        const stock = runStock(testCase.input, testCase.options);
        if (testCase.expectFailure) {
          if (stock.rc === 0) {
            throw new Error('stock RetDec unexpectedly succeeded on invalid input');
          }
          stockNote = 'stock exit=' + stock.rc;
        } else {
          if (stock.rc !== 0) {
            throw new Error('stock RetDec failed with exit code ' + stock.rc + ': ' + stock.stderr);
          }
          compareBuffers('stock output', stock.outputs.output, result.outputs.output);
          stockNote = 'stock output identical';
        }
      }

      passed++;
      console.log('PASS  ' + testCase.name + '  (' + elapsed + ' ms' + (stockNote ? ', ' + stockNote : '') + ')');
    } catch (e) {
      failed++;
      console.log('FAIL  ' + testCase.name);
      console.log('      ' + String(e && e.stack ? e.stack : e).split('\n').join('\n      '));
    }
  }

  console.log('');
  console.log(passed + ' passed, ' + failed + ' failed');
  if (failed > 0) {
    process.exit(1);
  }
}

main().catch((e) => {
  console.error(e && e.stack ? e.stack : e);
  process.exit(1);
});
