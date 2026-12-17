// Automated regression test for the Python/WebAssembly side of the angr web port.
//
// Runs the same angr_runner.py and web/wheels that the browser loads, inside
// Pyodide for Node.js (no browser needed).  Every check is asserted against
// values verified with native angr 9.2.99 on testdata/crackme.c.
//
// Usage:
//   cd tests && npm install && npm test

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadPyodide } from "pyodide";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.join(HERE, "..", "web");
const manifest = JSON.parse(fs.readFileSync(path.join(WEB, "wheels/packages.json"), "utf8"));

function djb2xor(bytes) {
  // Same hash as checksum() in testdata/crackme.c, computed independently in JS.
  let h = 5381;
  for (const c of bytes) h = ((h << 5) + h) ^ c;
  return h >>> 0;
}

function check(name, fn) {
  const t0 = Date.now();
  try {
    fn();
    console.log(`PASS ${name} (${Date.now() - t0} ms)`);
  } catch (err) {
    console.error(`FAIL ${name}`);
    throw err;
  }
}

const t0 = Date.now();
const py = await loadPyodide();
try {
  py.FS.mkdirTree("/wheels");
  py.FS.mkdirTree("/work");
  for (const w of manifest.wheels) {
    py.FS.writeFile("/wheels/" + w, fs.readFileSync(path.join(WEB, "wheels", w)));
  }
  py.FS.writeFile("/wheels/packages.json", JSON.stringify(manifest));
  py.FS.writeFile("/work/crackme", fs.readFileSync(path.join(WEB, "samples/crackme")));
  py.FS.writeFile("/work/angr_runner.py", fs.readFileSync(path.join(WEB, "py/angr_runner.py")));
  py.FS.writeFile("/work/not-a-binary.txt", "this is not an executable\n");
  for (const pkg of manifest.pyodidePackages) await py.loadPackage(pkg);
  await py.runPythonAsync(`
import json, sys, warnings
warnings.filterwarnings("ignore")
sys.path.insert(0, "/work")
import micropip
manifest = json.load(open("/wheels/packages.json"))
await micropip.install(["emfs:/wheels/" + w for w in manifest["wheels"]], deps=False)
import angr_runner
angr_runner.setup()
`);
  const call = async (fn) => JSON.parse(await py.runPythonAsync(fn));

  const versions = await call(`__import__("json").dumps({"angr": angr_runner.angr.__version__, "pyodide": __import__("sys").version.split()[0]})`);
  check("angr 9.2.99 imports under Pyodide", () => {
    assert.equal(versions.angr, "9.2.99");
    assert.match(versions.pyodide, /^3\.14/);
  });

  const info = await call(`angr_runner.load_path("/work/crackme", "crackme")`);
  check("cle loads the crackme ELF64 PIE", () => {
    assert.equal(info.filename, "crackme");
    assert.equal(info.arch, "AMD64");
    assert.equal(info.bits, 64);
    assert.equal(info.endian, "little");
    assert.equal(info.entry, 0x401060);
    assert.equal(info.base, 0x400000);
    assert.equal(info.pic, true);
    assert.equal(info.size, 17600);
    assert.equal(info.sha256, "5bf473ff8d8cc7231367093e52377d4d8bb30b92bb9a2e40f1304f03d12e9188");
  });
  check("strings view lists 13 clean strings including OK and Nope", () => {
    const texts = info.strings.map((s) => s.text);
    assert.equal(info.strings.length, 13);
    assert.ok(texts.includes("OK"));
    assert.ok(texts.includes("Nope"));
    assert.ok(texts.includes("/lib64/ld-linux-x86-64.so.2"));
    assert.ok(!texts.includes("td"));
  });

  const cfg = await call(`angr_runner.run_cfg()`);
  check("CFGFast finds 24 functions, 17 call edges, 49 blocks", () => {
    assert.equal(cfg.stats.functions, 24);
    assert.equal(cfg.stats.call_edges, 17);
    assert.equal(cfg.stats.blocks, 49);
    assert.equal(cfg.stats.strings, 13);
    assert.equal(cfg.stats.graph_truncated, false);
    assert.equal(cfg.callgraph.nodes.length, 24);
    assert.equal(cfg.callgraph.edges.length, 17);
    const names = cfg.functions.map((f) => f.name);
    for (const n of ["main", "verify", "checksum", "puts", "_start"]) assert.ok(names.includes(n), "missing " + n);
    const main = cfg.functions.find((f) => f.name === "main");
    assert.equal(main.addr, 0x4011bc);
    assert.equal(main.size, 87);
    assert.equal(main.blocks, 7);
    assert.ok(main.callees.includes(cfg.functions.find((f) => f.name === "verify").addr));
  });

  const mainAddr = cfg.functions.find((f) => f.name === "main").addr;
  const verifyAddr = cfg.functions.find((f) => f.name === "verify").addr;
  const mainDis = await call(`angr_runner.get_function(${mainAddr})`);
  check("disassembly matches Capstone and decodes references", () => {
    assert.equal(mainDis.function.name, "main");
    assert.equal(mainDis.insn_count, 25);
    assert.equal(mainDis.blocks.length, 7);
    const all = mainDis.blocks.flatMap((b) => b.insns);
    assert.equal(all[0].mnemonic, "endbr64");
    assert.equal(all[0].addr, 0x4011bc);
    assert.equal(all[1].bytes, "55");
    assert.equal(all[1].mnemonic, "push");
    const refs = all.filter((i) => i.ref).map((i) => [i.ref.type, i.ref.addr, i.comment]);
    assert.ok(refs.some((r) => r[0] === "function" && r[1] === verifyAddr && r[2] === "verify"));
    assert.ok(refs.some((r) => r[0] === "string" && r[1] === 0x402004 && r[2] === '"OK"'));
    assert.ok(refs.some((r) => r[0] === "string" && r[1] === 0x402007 && r[2] === '"Nope"'));
    assert.ok(refs.some((r) => r[0] === "local" && r[1] === 0x4011fd));
  });

  const decomp = await call(`angr_runner.decompile_func(${mainAddr})`);
  check("AIL decompiler output matches native angr 9.2.99", () => {
    assert.equal(decomp.name, "main");
    assert.equal(decomp.lines, 15);
    for (const needle of [
      "int main(unsigned long a0, struct_0 *a1)",
      "if ((unsigned int)a0 > 1 && verify(a1->field_8))",
      'puts("OK");',
      'puts("Nope");',
      "return 0;",
    ]) {
      assert.ok(decomp.text.includes(needle), "missing: " + needle);
    }
  });

  const hex = await call(`angr_runner.get_hex(${0x402004}, 16)`);
  check("hex view reads rodata bytes", () => {
    const bytes = hex.bytes.map((b) => (b === null ? null : Number(b)));
    assert.deepEqual(bytes.slice(0, 8), [0x4f, 0x4b, 0x00, 0x4e, 0x6f, 0x70, 0x65, 0x00]); // "OK\0Nope\0"
  });

  const sym = await call(`angr_runner.symexec_func(${verifyAddr}, 8, True, True, 80)`);
  check("symbolic execution finds a printable key accepted by verify()", () => {
    assert.equal(sym.found, true);
    assert.equal(sym.solution_hex.length, 16);
    assert.equal(sym.ret_value, 1);
    assert.equal(sym.printable, true);
    const key = Buffer.from(sym.solution_hex, "hex");
    for (const b of key) assert.ok(b >= 0x20 && b <= 0x7e, "byte not printable: " + b);
    assert.equal(djb2xor(key), 0x1a2b3c4d); // checksum() == target -> crackme prints OK
  });

  const pyres = await call(`angr_runner.run_python("print(p.arch.name, hex(p.entry), len(cfg.kb.functions))")`);
  check("Python console shares p / cfg and captures stdout", () => {
    assert.equal(pyres.ok, true);
    assert.match(pyres.stdout, /AMD64 0x401060 26/);
  });

  let badError = "";
  try {
    await call(`angr_runner.load_path("/work/not-a-binary.txt", "not-a-binary.txt")`);
  } catch (err) {
    badError = String(err).slice(-600);
  }
  const afterBad = await call(`angr_runner.run_cfg()`).catch((e) => ({ error: String(e) }));
  check("invalid input fails cleanly and keeps the loaded project", () => {
    assert.match(badError, /loader|Error|Traceback/i);
    assert.equal(afterBad.stats.functions, 24);
  });

  console.log(`\nAll runner regression checks passed in ${((Date.now() - t0) / 1000).toFixed(1)} s.`);
} catch (err) {
  console.error("TEST FAILURE:", err && err.stack ? err.stack : err);
  process.exitCode = 1;
}
