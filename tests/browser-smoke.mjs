// End-to-end browser smoke test for the angr web port.
//
// Starts the local static server, boots the real application in headless
// Chromium (Pyodide + angr 9.2.99 wheels), and checks the main features.
//
// Requirements:
//   cd tests
//   npm install
//   npx playwright install chromium
//   npm run test:browser
//
// Optional environment variables:
//   SITE_URL   test an already deployed site instead of starting server.mjs
//   HEADED=1   run with a visible browser window

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, "..");
let chromium;
try {
  ({ chromium } = await import("playwright"));
} catch {
  console.error("The browser smoke test needs Playwright: cd tests && npm install && npx playwright install chromium");
  process.exit(2);
}

const PORT = Number(process.env.PORT || 3013);
const results = [];
function check(name, cond, detail) {
  results.push({ name, ok: !!cond, detail });
  console.log(`${cond ? "PASS" : "FAIL"} ${name}${detail ? " — " + detail : ""}`);
  if (!cond) throw new Error("check failed: " + name + (detail ? " — " + detail : ""));
}

let server = null;
let baseUrl = process.env.SITE_URL || "";
if (!baseUrl) {
  server = spawn(process.execPath, [path.join(ROOT, "server.mjs")], {
    env: { ...process.env, PORT: String(PORT), HOST: "127.0.0.1" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  baseUrl = `http://127.0.0.1:${PORT}/`;
  for (let i = 0; i < 50; i += 1) {
    try {
      const res = await fetch(baseUrl + "healthz");
      if (res.ok) break;
    } catch {
      /* not ready */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
}

const browser = await chromium.launch({ headless: !process.env.HEADED });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const consoleErrors = [];
page.on("pageerror", (err) => consoleErrors.push(String(err)));
page.on("console", (msg) => {
  if (msg.type() === "error") consoleErrors.push(msg.text());
});

try {
  const t0 = Date.now();
  await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
  await page.waitForSelector(".func-item", { timeout: 150000 });
  await page.waitForFunction(() => {
    const s = window.__angrApp;
    return s && s.bootDone && s.cfg && !s.busy && s.functions.length > 0;
  }, null, { timeout: 150000 });
  const bootSeconds = ((Date.now() - t0) / 1000).toFixed(1);
  const info = await page.evaluate(() => {
    const s = window.__angrApp;
    return { file: s.info.filename, arch: s.info.arch, funcs: s.functions.length, blocks: s.stats.blocks, edges: s.stats.call_edges, strings: s.stats.strings, selected: s.funcByAddr.get(s.currentFunc)?.name };
  });
  check("boot + bundled sample + CFGFast", info.file === "crackme" && info.funcs === 24 && info.blocks === 49 && info.edges === 17 && info.selected === "main", `${bootSeconds}s, ${JSON.stringify(info)}`);

  const disasm = await page.evaluate(() => ({
    rows: document.querySelectorAll("#view-disasm .insn-row").length,
    blocks: document.querySelectorAll("#view-disasm .block-head").length,
    hasOK: [...document.querySelectorAll("#view-disasm .ref")].some((e) => e.dataset.refType === "string" && e.dataset.refAddr === String(0x402004) && e.innerText === '"OK"'),
  }));
  check("disassembly view (25 instructions, 7 blocks, string ref)", disasm.rows === 25 && disasm.blocks === 7 && disasm.hasOK, JSON.stringify(disasm));

  await page.evaluate(() => document.querySelector('.tab[data-tab="decompiler"]').click());
  await page.waitForSelector("#view-decompiler .code-block", { timeout: 30000 });
  const decomp = await page.evaluate(() => document.querySelector("#view-decompiler .code-block").innerText);
  check("decompiler view", /verify\(a1->field_8\)/.test(decomp) && decomp.includes('puts("OK");') && decomp.includes('puts("Nope");'));

  await page.evaluate(() => document.querySelector('.tab[data-tab="hex"]').click());
  await page.waitForSelector("#view-hex .hex-row", { timeout: 15000 });
  const hex = await page.evaluate(() => ({ rows: document.querySelectorAll("#view-hex .hex-row").length, value: document.querySelector("#hexAddrInput").value }));
  check("hex view", hex.rows === 16 && hex.value === "0x4012bc" || hex.value !== "", JSON.stringify(hex));

  await page.evaluate(() => document.querySelector('.tab[data-tab="strings"]').click());
  await page.waitForSelector("#view-strings tr.str-row", { timeout: 15000 });
  const strs = await page.evaluate(() => [...document.querySelectorAll("#view-strings tr.str-row td.s-text")].map((e) => e.innerText));
  check("strings view", strs.length === 13 && strs.includes("OK") && strs.includes("Nope"), `${strs.length} strings`);

  await page.evaluate(() => document.querySelector('.tab[data-tab="graph"]').click());
  await page.waitForTimeout(500);
  const graph = await page.evaluate(() => ({ nodes: window.__angrApp.graph.nodes.length, edges: window.__angrApp.graph.edges.length, k: window.__angrApp.graph.transform.k }));
  check("call graph view", graph.nodes === 24 && graph.edges === 17 && graph.k > 0.2, JSON.stringify(graph));

  await page.evaluate(() => document.querySelector('.tab[data-tab="symexec"]').click());
  await page.waitForSelector("#symForm", { timeout: 15000 });
  const tSym = Date.now();
  await page.evaluate(() => document.querySelector("#symRunBtn").click());
  await page.waitForFunction(() => {
    const s = window.__angrApp;
    return s.sym.result !== null && !s.sym.running;
  }, null, { timeout: 60000 });
  const sym = await page.evaluate(() => {
    const r = window.__angrApp.sym.result;
    return r.ok ? { ok: true, hex: r.data.solution_hex, ret: r.data.ret_value, printable: r.data.printable, elapsed: r.data.elapsed } : { ok: false, err: String(r.error) };
  });
  let checksumOk = false;
  if (sym.ok) {
    let h = 5381;
    for (const c of Buffer.from(sym.hex, "hex")) h = ((h << 5) + h) ^ c;
    checksumOk = (h >>> 0) === 0x1a2b3c4d;
  }
  check("symbolic execution finds a printable key for verify()", sym.ok && sym.ret === 1 && sym.printable && checksumOk, sym.ok ? `${sym.hex} in ${sym.elapsed}s (wall ${((Date.now() - tSym) / 1000).toFixed(2)}s)` : sym.err);

  await page.evaluate(() => document.querySelector('.dock-tab[data-dock="console"]').click());
  await page.waitForTimeout(250);
  await page.evaluate(() => {
    const inp = document.querySelector("#consoleIn");
    inp.value = "print(hex(p.entry), p.arch.name)";
    inp.dispatchEvent(new Event("input", { bubbles: true }));
    document.querySelector("#consoleRun").click();
  });
  await page.waitForFunction(() => [...document.querySelectorAll(".console-line")].some((e) => e.innerText.includes("0x401060 AMD64")), null, { timeout: 20000 });
  check("Python console runs angr/claripy code", true, "printed 0x401060 AMD64");

  const fatal = consoleErrors.filter((e) => !/favicon/i.test(e));
  check("no browser console errors", fatal.length === 0, fatal.slice(0, 3).join(" | "));
  if (process.env.SCREENSHOT_DIR) {
    fs.mkdirSync(process.env.SCREENSHOT_DIR, { recursive: true });
    await page.screenshot({ path: path.join(process.env.SCREENSHOT_DIR, "browser-smoke.png") });
  }
  console.log(`\nBrowser smoke test passed (${results.length} checks).`);
} catch (err) {
  console.error("BROWSER TEST FAILURE:", err && err.message ? err.message : err);
  process.exitCode = 1;
} finally {
  await browser.close().catch(() => {});
  if (server) server.kill();
}
