// angr management web port — browser UI controller.
// Runs the real angr 9.2.99 inside a Web Worker (Pyodide + WebAssembly) and
// renders disassembly, decompiler output, hex, strings, call graph, symbolic
// execution results and a Python console, styled after angr-management.

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const esc = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const hex0x = (addr) => "0x" + Number(addr).toString(16);
const hex8 = (addr) => Number(addr).toString(16).padStart(8, "0");
const fmtBytes = (n) => {
  n = Number(n) || 0;
  if (n < 1024) return n + " B";
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + " KiB";
  return (n / 1048576).toFixed(2) + " MiB";
};

function lastLine(message) {
  const lines = String(message || "").split("\n").map((s) => s.trim()).filter(Boolean);
  let line = lines[lines.length - 1] || "Unknown error";
  line = line.replace(/^[A-Za-z_][\w.]*(Error|Exception|Exit):\s*/, "");
  return line;
}

function parseHexInput(text) {
  const s = String(text || "").trim().replace(/^0x/i, "");
  if (!/^[0-9a-fA-F]{1,16}$/.test(s)) return null;
  const v = Number.parseInt(s, 16);
  return Number.isSafeInteger(v) ? v : null;
}

// ------------------------------------------------------------------ state

const state = {
  info: null,
  cfg: null,
  functions: [],
  funcByAddr: new Map(),
  strings: [],
  stringCount: 0,
  callgraph: null,
  currentFunc: null,
  tab: "disasm",
  hexAddr: null,
  disasmCache: new Map(),
  decompCache: new Map(),
  hexCache: new Map(),
  graph: null,
  viewToken: 0,
  loadToken: 0,
  lastDecompText: "",
  sym: { funcAddr: null, argBytes: 8, nonzero: true, printable: true, result: null, running: false, token: 0 },
  consoleHistory: [],
  consoleHistoryIndex: -1,
  consoleRunning: false,
  busy: false,
  bootDone: false,
  filter: "",
};

// ------------------------------------------------------------------ worker RPC

let worker = null;
let rpcSeq = 0;
const pending = new Map();

function startWorker() {
  worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
  worker.addEventListener("message", onWorkerMessage);
  worker.addEventListener("error", (ev) => {
    const message = ev.message || "The analysis worker crashed";
    if (!state.bootDone) bootFailed(new Error(message));
    else showError("Worker error: " + message);
  });
}

function rpc(cmd, args = {}, transfer = []) {
  return new Promise((resolve, reject) => {
    const id = ++rpcSeq;
    pending.set(id, { resolve, reject });
    worker.postMessage({ id, cmd, args }, transfer);
  });
}

function onWorkerMessage(ev) {
  const m = ev.data;
  if (!m || typeof m !== "object") return;
  if (m.type === "progress") {
    if (!state.bootDone) {
      updateBootProgress(m.stage, m.message);
    } else if (["project", "cfg", "decompile", "symexec"].includes(m.stage)) {
      addLog(m.message, m.stage);
    }
    return;
  }
  if (m.type === "ready") {
    const p = pending.get(m.id);
    pending.delete(m.id);
    finishBoot();
    if (p) p.resolve(m.result || {});
    return;
  }
  if (m.type === "result") {
    const p = pending.get(m.id);
    pending.delete(m.id);
    if (!p) return;
    try {
      p.resolve(JSON.parse(m.json));
    } catch (err) {
      p.reject(new Error("Invalid response from worker: " + err.message));
    }
    return;
  }
  if (m.type === "error") {
    const p = pending.get(m.id);
    pending.delete(m.id);
    const err = new Error(m.message || "Worker command failed");
    err.cmd = m.cmd;
    if (m.cmd === "init") bootFailed(err);
    if (p) p.reject(err);
  }
}

// ------------------------------------------------------------------ boot screen

const BOOT_STEPS = [
  { key: "runtime", label: "Pyodide 314 runtime (CPython 3.14 → WebAssembly)" },
  { key: "wheels", label: "Pinned wheels — angr, claripy, cle, pyvex, capstone, z3-solver…" },
  { key: "packages", label: "Pyodide packages — numpy, cffi, protobuf, bitstring" },
  { key: "python", label: "Install wheels with micropip and import angr 9.2.99" },
];

function renderBootSteps() {
  const list = $("#bootSteps");
  if (!list) return;
  list.innerHTML = BOOT_STEPS.map((s) => `<li data-step="${s.key}">${esc(s.label)}</li>`).join("");
}

function updateBootProgress(stage, message) {
  const stageEl = $("#bootStage");
  const pctEl = $("#bootPct");
  const bar = $("#bootBar");
  if (stageEl) stageEl.textContent = message;
  const idx = BOOT_STEPS.findIndex((s) => s.key === stage);
  if (idx >= 0) {
    let pct = [7, 20, 58, 74][idx];
    if (stage === "wheels") {
      const m = /(\d+)\/(\d+)/.exec(message);
      if (m) pct = 20 + (Number(m[1]) / Math.max(1, Number(m[2]))) * 34;
    }
    if (bar) bar.style.width = pct.toFixed(0) + "%";
    if (pctEl) pctEl.textContent = pct.toFixed(0) + "%";
    $$("#bootSteps li").forEach((li, i) => {
      li.classList.toggle("is-done", i < idx);
      li.classList.toggle("is-active", i === idx);
    });
  }
}

function bootFailed(err) {
  const stageEl = $("#bootStage");
  const msg = "Startup failed: " + lastLine(err.message);
  if (stageEl) stageEl.textContent = msg;
  const active = $("#bootSteps li.is-active");
  if (active) {
    active.classList.remove("is-active");
    active.classList.add("is-error");
  }
  const pill = $("#pillRuntime");
  const pillText = $("#pillRuntimeText");
  if (pill) pill.classList.add("is-error");
  if (pillText) pillText.textContent = "startup failed";
  console.error("angr web port failed to start:", err);
}

function finishBoot() {
  if (state.bootDone) return;
  state.bootDone = true;
  const bar = $("#bootBar");
  const pct = $("#bootPct");
  if (bar) bar.style.width = "100%";
  if (pct) pct.textContent = "100%";
  $$("#bootSteps li").forEach((li) => {
    li.classList.remove("is-active");
    li.classList.add("is-done");
  });
  const pill = $("#pillRuntime");
  const pillText = $("#pillRuntimeText");
  if (pill) pill.classList.add("is-ready");
  if (pillText) pillText.textContent = "Pyodide 314 · ready";
  const boot = $("#boot");
  const app = $("#app");
  setTimeout(() => {
    if (boot) {
      boot.classList.add("is-fading");
      setTimeout(() => boot.classList.add("is-hidden"), 380);
    }
    if (app) app.classList.remove("is-hidden");
    addLog("Pyodide 314.0.8 (CPython 3.14, WebAssembly) ready.", "runtime", "ok");
    addLog("angr 9.2.99 · claripy 9.2.99 · cle 9.2.99 · pyvex 9.2.99 · capstone 5.0 · z3 5.3.3 — loaded from local wheels.", "angr", "ok");
    // Load the bundled sample automatically so the workbench opens with real data.
    loadSample();
  }, 260);
}

// ------------------------------------------------------------------ log

function addLog(message, source = "angr", kind = "info") {
  const time = new Date().toTimeString().slice(0, 8);
  const entry = { time, source, kind, message: String(message) };
  const list = $("#logList");
  if (!list) return;
  const div = document.createElement("div");
  div.className = "log-entry kind-" + kind;
  div.innerHTML = `<span class="log-time">${time}</span><span class="log-src" title="${esc(source)}">${esc(source)}</span><span class="log-msg">${esc(entry.message)}</span>`;
  list.appendChild(div);
  while (list.children.length > 500) list.removeChild(list.firstChild);
  const dockView = $("#dock-log");
  if (dockView && dockView.classList.contains("is-active")) list.scrollTop = list.scrollHeight;
}

let toastTimer = null;
function showError(message) {
  const toast = $("#toast");
  if (!toast) return;
  toast.textContent = String(message);
  toast.classList.remove("is-hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.add("is-hidden"), 7000);
}

// ------------------------------------------------------------------ loading binaries

function setButtonsDisabled(disabled) {
  for (const id of ["btnOpen", "btnSample"]) {
    const el = document.getElementById(id);
    if (el) el.disabled = disabled;
  }
}

async function loadSample() {
  if (state.busy || !state.bootDone) return;
  try {
    const res = await fetch(new URL("../samples/crackme", import.meta.url));
    if (!res.ok) throw new Error("Cannot fetch samples/crackme (HTTP " + res.status + ")");
    const buf = await res.arrayBuffer();
    await loadBinary("crackme", buf);
  } catch (err) {
    showError("Could not load the sample: " + lastLine(err.message));
    addLog("Could not load the sample: " + err.message, "angr", "err");
  }
}

function resetProjectState(info) {
  state.info = info;
  state.cfg = null;
  state.functions = [];
  state.funcByAddr = new Map();
  state.callgraph = null;
  state.strings = info.strings || [];
  state.stringCount = info.string_count || state.strings.length;
  state.currentFunc = null;
  state.hexAddr = info.entry;
  state.disasmCache.clear();
  state.decompCache.clear();
  state.hexCache.clear();
  state.graph = null;
  state.lastDecompText = "";
  state.sym = { funcAddr: null, argBytes: 8, nonzero: true, printable: true, result: null, running: false, token: state.sym.token + 1 };
}

async function loadBinary(name, buffer) {
  if (state.busy) return;
  state.busy = true;
  setButtonsDisabled(true);
  const token = ++state.loadToken;
  try {
    addLog(`Loading ${name} (${fmtBytes(buffer.byteLength)}) with cle…`, "cle");
    const info = await rpc("load", { name, buffer }, [buffer]);
    if (token !== state.loadToken) return;
    resetProjectState(info);
    renderBinaryBar("Running CFGFast…");
    renderFunctionList();
    renderStrings();
    addLog(
      `cle loaded ${info.filename}: ${info.arch} ${info.bits}-bit, entry ${hex0x(info.entry)}, base ${hex0x(info.base)}${info.pic ? " (PIE)" : ""}, ${info.objects.length} object(s) in ${info.elapsed}s`,
      "cle",
      "ok",
    );
    addLog('Job "CFGFast" started', "angr", "job");

    const cfg = await rpc("cfg");
    if (token !== state.loadToken) return;
    state.cfg = cfg;
    state.functions = cfg.functions;
    state.funcByAddr = new Map(cfg.functions.map((f) => [f.addr, f]));
    state.callgraph = cfg.callgraph;
    state.strings = cfg.strings;
    state.stringCount = cfg.string_count;
    renderBinaryBar();
    renderFunctionList();
    renderStrings();
    addLog(
      `Job "CFGFast" completed after ${cfg.stats.elapsed} seconds — ${cfg.stats.functions} functions, ${cfg.stats.call_edges} call edges, ${cfg.stats.blocks} basic blocks, ${cfg.string_count} strings`,
      "angr",
      "ok",
    );

    const def = pickDefaultFunction();
    if (def) {
      await selectFunction(def.addr, { force: true });
      addLog(`Selected ${def.name} at ${hex0x(def.addr)}`, "angr");
    } else {
      addLog("CFGFast did not find any functions in this binary.", "angr", "err");
      refreshCurrentView();
    }
    if (state.tab === "graph") activateGraph();
    if (state.tab === "symexec") renderSymexec();
  } catch (err) {
    if (token === state.loadToken) {
      addLog("Load failed: " + err.message, "angr", "err");
      showError("Load failed: " + lastLine(err.message));
    }
  } finally {
    if (token === state.loadToken) {
      state.busy = false;
      setButtonsDisabled(false);
    }
  }
}

function pickDefaultFunction() {
  const funcs = state.functions;
  if (!funcs.length) return null;
  const real = funcs.filter((f) => !f.is_simprocedure && !f.is_plt && !f.is_library);
  return (
    funcs.find((f) => f.name === "main") ||
    funcs.find((f) => f.name === "verify") ||
    real.find((f) => !f.name.startsWith("_")) ||
    real[0] ||
    funcs[0]
  );
}

// ------------------------------------------------------------------ binary bar

function renderBinaryBar(busyText = null) {
  const bar = $("#binaryBar");
  if (!bar) return;
  const info = state.info;
  if (!info) {
    bar.classList.add("is-hidden");
    bar.innerHTML = "";
    return;
  }
  bar.classList.remove("is-hidden");
  const s = state.cfg ? state.cfg.stats : null;
  const parts = [];
  parts.push(`<span class="bb-file" title="${esc(info.filename)}">${esc(info.filename)}</span>`);
  parts.push(`<span class="bb-chip"><b>${esc(info.arch)}</b> ${info.bits}-bit ${esc(info.endian)}${info.pic ? " · PIE" : ""}</span>`);
  parts.push(`<span class="bb-chip">entry<b>${hex0x(info.entry)}</b></span>`);
  parts.push(`<span class="bb-chip optional">base<b>${hex0x(info.base)}</b></span>`);
  parts.push(`<span class="bb-chip optional">size<b>${fmtBytes(info.size)}</b></span>`);
  if (busyText) {
    parts.push(`<span class="bb-chip accent"><span class="spinner" style="width:10px;height:10px;border-width:1.5px"></span>${esc(busyText)}</span>`);
  } else if (s) {
    parts.push(`<span class="bb-chip">functions<b>${s.functions}</b></span>`);
    parts.push(`<span class="bb-chip optional">call edges<b>${s.call_edges}</b></span>`);
    parts.push(`<span class="bb-chip">strings<b>${s.strings}</b></span>`);
    parts.push(`<span class="bb-chip accent">CFG<b>${s.elapsed}s</b></span>`);
  }
  parts.push(`<span class="bb-spacer"></span><span class="bb-sha" title="SHA-256: ${esc(info.sha256)}">sha256 ${esc(info.sha256.slice(0, 16))}…</span>`);
  bar.innerHTML = parts.join("");
}

// ------------------------------------------------------------------ function list

function renderFunctionList() {
  const list = $("#funcList");
  const count = $("#funcCount");
  if (!list) return;
  const total = state.functions.length;
  if (count) count.textContent = String(total);
  if (!total) {
    list.innerHTML = `<div class="list-note">${state.info ? (state.cfg ? "CFGFast found no functions." : "Running CFGFast…") : "Load a binary to list its functions."}</div>`;
    return;
  }
  const q = state.filter;
  const frag = document.createDocumentFragment();
  const MAX = 900;
  let shown = 0;
  for (const f of state.functions) {
    if (q) {
      const addrText = hex0x(f.addr);
      if (!f.name.toLowerCase().includes(q) && !addrText.includes(q) && !hex8(f.addr).includes(q)) continue;
    }
    if (shown >= MAX) break;
    const lib = f.is_simprocedure || f.is_plt || f.is_library;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "func-item" + (f.addr === state.currentFunc ? " is-selected" : "") + (lib ? " is-lib" : "");
    btn.dataset.addr = String(f.addr);
    btn.setAttribute("role", "option");
    btn.title = `${f.name} — ${hex0x(f.addr)} · ${f.size} bytes · ${f.blocks} block(s)`;
    btn.innerHTML =
      `<span class="fi-addr">${hex8(f.addr)}</span>` +
      `<span class="fi-name">${esc(f.name)}</span>` +
      (f.is_simprocedure || f.is_plt ? '<span class="fi-tag">lib</span>' : "");
    frag.appendChild(btn);
    shown += 1;
  }
  list.replaceChildren(frag);
  if (!shown) {
    list.innerHTML = `<div class="list-note">No function matches “${esc(state.filter)}”.</div>`;
  } else if (total > shown) {
    const more = document.createElement("div");
    more.className = "func-more";
    more.textContent = `Showing ${shown} of ${total} functions — type to filter.`;
    list.appendChild(more);
  }
}

function highlightFuncList() {
  const items = $$("#funcList .func-item");
  let selectedEl = null;
  for (const el of items) {
    const on = Number(el.dataset.addr) === state.currentFunc;
    el.classList.toggle("is-selected", on);
    if (on) selectedEl = el;
  }
  if (selectedEl && selectedEl.scrollIntoView) selectedEl.scrollIntoView({ block: "nearest" });
}

// ------------------------------------------------------------------ selection + tabs

async function selectFunction(addr, opts = {}) {
  addr = Number(addr);
  if (!state.funcByAddr.has(addr)) return;
  state.currentFunc = addr;
  if (opts.hex !== false) state.hexAddr = addr;
  highlightFuncList();
  if (state.tab === "graph") {
    drawGraph(state.graph);
  } else {
    await refreshCurrentView();
  }
}

function setTab(tab) {
  state.tab = tab;
  for (const btn of $$("#tabs .tab")) {
    const on = btn.dataset.tab === tab;
    btn.classList.toggle("is-active", on);
    btn.setAttribute("aria-selected", on ? "true" : "false");
  }
  for (const view of $$(".views .view")) {
    view.classList.toggle("is-active", view.id === "view-" + tab);
  }
  refreshCurrentView();
}

async function refreshCurrentView() {
  switch (state.tab) {
    case "disasm":
      await showDisasm();
      break;
    case "decompiler":
      await showDecompiler();
      break;
    case "hex":
      await showHex(state.hexAddr ?? state.info?.entry ?? 0);
      break;
    case "strings":
      renderStrings();
      break;
    case "graph":
      activateGraph();
      break;
    case "symexec":
      renderSymexec();
      break;
  }
}

// ------------------------------------------------------------------ shared view fragments

function emptyStateHtml(title, textHtml) {
  return `<div class="empty-state"><img src="assets/angr_64x64.png" width="56" height="56" alt=""><h3>${esc(title)}</h3><p>${textHtml}</p></div>`;
}

function loadingHtml(text) {
  return `<div class="loading"><span class="spinner"></span><span>${esc(text)}</span></div>`;
}

function errorCardHtml(title, message) {
  return `<div class="error-card"><b>${esc(title)}</b><code>${esc(lastLine(message))}</code></div>`;
}

// ------------------------------------------------------------------ disassembly

async function showDisasm() {
  const view = $("#view-disasm");
  const addr = state.currentFunc;
  if (addr == null) {
    view.innerHTML = emptyStateHtml("No binary loaded", "Open a binary or load the bundled <code>crackme</code> sample to start exploring with angr.");
    return;
  }
  const token = ++state.viewToken;
  let data = state.disasmCache.get(addr);
  if (!data) {
    const f = state.funcByAddr.get(addr);
    view.innerHTML = loadingHtml(`Disassembling ${f ? f.name : hex0x(addr)} with Capstone 5.0 (WebAssembly)…`);
    try {
      data = await rpc("function", { addr });
      state.disasmCache.set(addr, data);
    } catch (err) {
      if (token === state.viewToken) view.innerHTML = errorCardHtml("Disassembly failed", err.message);
      return;
    }
  }
  if (token !== state.viewToken) return;
  renderDisasm(view, data);
}

function mnemonicClass(mnemonic) {
  const m = mnemonic || "";
  if (m === "call" || m.startsWith("call")) return "mnem-call";
  if (m === "jmp" || m.startsWith("j")) return "mnem-jump";
  if (m.startsWith("ret") || m === "iret" || m === "syscall" || m === "leave") return "mnem-ret";
  if (m === "nop" || m === "endbr64" || m === "endbr32" || m === "int3" || m === "hlt") return "mnem-nop";
  return "";
}

function funcLinks(addrs) {
  const names = (addrs || []).map((a) => state.funcByAddr.get(a)).filter(Boolean);
  if (!names.length) return "<span>—</span>";
  const shown = names.slice(0, 7).map((f) => `<span class="ref ref-function" data-ref-type="function" data-ref-addr="${f.addr}">${esc(f.name)}</span>`);
  if (names.length > 7) shown.push(`<span>+${names.length - 7}</span>`);
  return shown.join(", ");
}

function renderDisasm(view, data) {
  const fn = data.function;
  const func = state.funcByAddr.get(fn.addr) || fn;
  const callers = func.callers || [];
  const callees = func.callees || [];
  const kindNote = func.is_simprocedure
    ? "SimProcedure (angr's model of a library function)"
    : func.is_plt
      ? "PLT stub"
      : "";
  let html = `<div class="disasm-wrap">`;
  html += `<div class="view-head"><div class="vh-main">`;
  html += `<div class="vh-title">${esc(fn.name)}<span class="addr">${hex0x(fn.addr)}</span></div>`;
  html += `<div class="vh-sub">`;
  html += `<span><b>${fn.size}</b> bytes</span><span class="sep">·</span>`;
  html += `<span><b>${fn.blocks}</b> basic block${fn.blocks === 1 ? "" : "s"}</span><span class="sep">·</span>`;
  html += `<span><b>${data.insn_count}</b> instructions</span>`;
  if (kindNote) html += `<span class="sep">·</span><span>${esc(kindNote)}</span>`;
  html += `<span class="sep">·</span><span>callers: ${funcLinks(callers)}</span>`;
  html += `<span class="sep">·</span><span>callees: ${funcLinks(callees)}</span>`;
  html += `</div></div><div class="vh-actions">`;
  html += `<button class="btn btn-small" data-action="goto-decompile" title="Decompile this function with angr's AIL decompiler">Decompile</button>`;
  html += `<button class="btn btn-small" data-action="goto-hex" title="View this function's bytes in the hex view">Hex</button>`;
  html += `</div></div>`;

  for (const block of data.blocks) {
    html += `<div class="block-head" id="blk-${hex8(block.addr)}">loc_${hex0x(block.addr)}:`;
    html += `<span style="color:var(--faint);font-weight:400">${block.size} bytes</span></div>`;
    for (const insn of block.insns) {
      const mcls = mnemonicClass(insn.mnemonic);
      let comment = "";
      if (insn.ref) {
        let title = "Go to block";
        if (insn.ref.type === "string") title = "Show string in hex view";
        else if (insn.ref.type === "function") title = "Open function";
        comment = ` <span class="insn-comment">; <span class="ref ref-${esc(insn.ref.type)}" data-ref-type="${esc(insn.ref.type)}" data-ref-addr="${insn.ref.addr}" title="${title}">${esc(insn.comment)}</span></span>`;
      }
      html += `<div class="insn-row" data-insn="${insn.addr}">`;
      html += `<span class="insn-addr">${hex8(insn.addr)}</span>`;
      const rawBytes = String(insn.bytes || "");
      const shownBytes = rawBytes.length > 16 ? rawBytes.slice(0, 16) + "…" : rawBytes;
      html += `<span class="insn-bytes" title="${esc(rawBytes)}">${esc(shownBytes)}</span>`;
      html += `<span class="insn-mnem ${mcls}">${esc(insn.mnemonic)}</span>`;
      html += `<span class="insn-rest"><span class="insn-op">${esc(insn.op_str)}</span>${comment}</span>`;
      html += `</div>`;
    }
  }
  if (data.truncated) html += `<div class="disasm-note">… disassembly truncated at 4000 instructions for this view.</div>`;
  html += `</div>`;
  view.innerHTML = html;
  view.scrollTop = 0;
}

// ------------------------------------------------------------------ decompiler

const C_KEYWORDS = new Set(
  ("if else for while do switch case default break continue return goto typedef struct union enum sizeof volatile const register static extern inline " +
    "unsigned signed int char short long float double void bool _Bool restrict _Atomic __int128 _Complex").split(" "),
);

function highlightC(text) {
  const re =
    /(\/\*[\s\S]*?\*\/|\/\/[^\n]*)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|(\b0x[0-9a-fA-F]+\b|\b\d+\b)|([A-Za-z_][A-Za-z0-9_]*)/g;
  let out = "";
  let last = 0;
  let m;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) out += esc(text.slice(last, m.index));
    const tok = m[0];
    if (m[1]) out += `<span class="tok-com">${esc(tok)}</span>`;
    else if (m[2]) out += `<span class="tok-str">${esc(tok)}</span>`;
    else if (m[3]) out += `<span class="tok-num">${esc(tok)}</span>`;
    else if (m[4]) {
      if (C_KEYWORDS.has(tok)) out += `<span class="tok-kw">${esc(tok)}</span>`;
      else if (/^\s*\(/.test(text.slice(re.lastIndex, re.lastIndex + 8))) out += `<span class="tok-fn">${esc(tok)}</span>`;
      else out += esc(tok);
    }
    last = re.lastIndex;
  }
  if (last < text.length) out += esc(text.slice(last));
  return out;
}

async function showDecompiler() {
  const view = $("#view-decompiler");
  const addr = state.currentFunc;
  if (addr == null) {
    view.innerHTML = emptyStateHtml("No binary loaded", "Load a binary and select a function to decompile it.");
    return;
  }
  const token = ++state.viewToken;
  const func = state.funcByAddr.get(addr);
  let entry = state.decompCache.get(addr);
  if (!entry) {
    view.innerHTML = loadingHtml(`Decompiling ${func ? func.name : hex0x(addr)} with angr's AIL decompiler…`);
    try {
      const data = await rpc("decompile", { addr });
      entry = { ok: true, data };
    } catch (err) {
      entry = { ok: false, error: err.message };
    }
    state.decompCache.set(addr, entry);
    addLog(
      entry.ok
        ? `Decompiled ${func ? func.name : hex0x(addr)} (${entry.data.lines} lines, ${entry.data.elapsed}s)`
        : `Decompiler could not handle ${func ? func.name : hex0x(addr)}: ${lastLine(entry.error)}`,
      "decompile",
      entry.ok ? "info" : "err",
    );
  }
  if (token !== state.viewToken) return;
  renderDecompiler(view, addr, func, entry);
}

function renderDecompiler(view, addr, func, entry) {
  const name = (entry.ok && entry.data.name) || (func && func.name) || hex0x(addr);
  let html = `<div class="decomp-body" style="padding:0">`;
  html += `<div class="view-head"><div class="vh-main">`;
  html += `<div class="vh-title">${esc(name)}<span class="addr">${hex0x(addr)}</span></div>`;
  html += `<div class="vh-sub">`;
  if (entry.ok) {
    html += `<span><b>${entry.data.lines}</b> lines</span><span class="sep">·</span><span>decompiled in <b>${entry.data.elapsed}s</b></span><span class="sep">·</span><span>angr 9.2.99 AIL decompiler → C</span>`;
  } else {
    html += `<span>decompilation not available for this function</span>`;
  }
  html += `</div></div><div class="vh-actions">`;
  if (entry.ok) html += `<button class="btn btn-small" data-action="copy-decomp" title="Copy pseudocode">Copy</button>`;
  html += `<button class="btn btn-small" data-action="goto-disasm" title="Show disassembly">Disassembly</button>`;
  html += `</div></div>`;

  if (entry.ok) {
    state.lastDecompText = entry.data.text;
    html += `<div style="padding:14px 18px 30px"><pre class="code-block">${highlightC(entry.data.text)}</pre>`;
    html += `<div class="decomp-foot">Pseudocode produced by angr's decompiler (Clinic → AIL → structurer → C codegen) running in WebAssembly. Variable names such as <code>a0</code>/<code>a1</code> are generated by angr's variable recovery; use the Python console to inspect the AIL graph or variables.</div></div>`;
  } else {
    html += errorCardHtml("This function has no decompilable body", entry.error);
    html += `<div class="decomp-foot" style="padding:0 18px">PLT stubs, SimProcedures and external library functions have no machine-code body that angr can lift and structure. Select a recovered function such as <code>main</code>, <code>verify</code> or <code>checksum</code> to see pseudocode.</div>`;
  }
  html += `</div>`;
  view.innerHTML = html;
  view.scrollTop = 0;
}

async function copyDecompText() {
  const text = state.lastDecompText || "";
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    addLog("Copied pseudocode to the clipboard.", "ui", "ok");
  } catch (err) {
    showError("Clipboard access was denied by the browser.");
  }
}

// ------------------------------------------------------------------ hex view

async function showHex(addr) {
  const view = $("#view-hex");
  if (!state.info) {
    view.innerHTML = emptyStateHtml("No binary loaded", "Load a binary to inspect its memory in the hex view.");
    return;
  }
  let target = Number(addr);
  if (!Number.isFinite(target) || target < 0) target = state.info.entry;
  state.hexAddr = target;
  const start = Math.floor(target / 16) * 16;
  const token = ++state.viewToken;
  let data = state.hexCache.get(start);
  if (!data) {
    view.innerHTML = loadingHtml(`Reading 256 bytes at ${hex0x(start)} with cle…`);
    try {
      data = await rpc("hex", { addr: start, length: 256 });
      state.hexCache.set(start, data);
    } catch (err) {
      if (token === state.viewToken) view.innerHTML = errorCardHtml("Hex view failed", err.message);
      return;
    }
  }
  if (token !== state.viewToken) return;
  renderHex(view, data, target);
}

function renderHex(view, data, target) {
  const bytes = data.bytes || [];
  const start = data.addr;
  const rows = Math.ceil(bytes.length / 16);
  let html = `<div class="view-head"><div class="vh-main">`;
  html += `<div class="vh-title">Hex view<span class="addr">${hex0x(target)}</span></div>`;
  html += `<div class="vh-sub"><span>256 bytes starting at <b>${hex0x(start)}</b></span><span class="sep">·</span><span>virtual memory as mapped by angr / cle</span></div>`;
  html += `</div></div>`;
  html += `<div class="hex-toolbar">`;
  html += `<button class="btn btn-small" data-action="hex-prev" title="Previous 256 bytes">← Prev</button>`;
  html += `<button class="btn btn-small" data-action="hex-next" title="Next 256 bytes">Next →</button>`;
  html += `<label>Address <input id="hexAddrInput" type="text" value="${hex0x(target)}" spellcheck="false" autocomplete="off" aria-label="Hex address"></label>`;
  html += `<button class="btn btn-small" data-action="hex-go">Go</button>`;
  html += `<span>Bytes are coloured by column; the byte at your current address is outlined in orange.</span>`;
  html += `</div>`;
  html += `<div class="hex-table">`;
  for (let r = 0; r < rows; r++) {
    const rowAddr = start + r * 16;
    let hexCells = "";
    let ascii = "";
    for (let c = 0; c < 16; c++) {
      const idx = r * 16 + c;
      if (idx >= bytes.length) break;
      const b = bytes[idx];
      const isSel = rowAddr + c === target;
      if (b === null || b === undefined) {
        hexCells += `<span class="hb hb-null${isSel ? " hb-sel" : ""}">--</span>`;
        ascii += `<span class="${isSel ? "ha-sel" : "ha-dot"}">.</span>`;
      } else {
        const cls = "hb-" + ((c + r) % 6);
        hexCells += `<span class="hb ${cls}${isSel ? " hb-sel" : ""}">${b.toString(16).padStart(2, "0")}</span>`;
        if (b >= 0x20 && b <= 0x7e) {
          ascii += `<span class="${isSel ? "ha-sel" : "ha-print"}">${esc(String.fromCharCode(b))}</span>`;
        } else {
          ascii += `<span class="${isSel ? "ha-sel" : "ha-dot"}">.</span>`;
        }
      }
    }
    html += `<div class="hex-row"><span class="hex-addr">${hex8(rowAddr)}</span><span class="hex-bytes">${hexCells}</span><span class="hex-ascii">${ascii}</span></div>`;
  }
  html += `</div><div class="hex-legend">Missing bytes are shown as <code>--</code> (address not mapped by any loaded object). Use the form above to read any other virtual address.</div>`;
  view.innerHTML = html;
  view.scrollTop = 0;
}

function goHexFromInput() {
  const input = $("#hexAddrInput");
  if (!input) return;
  const addr = parseHexInput(input.value);
  if (addr === null) {
    showError("Enter a hexadecimal address such as 0x401193.");
    return;
  }
  state.hexAddr = addr;
  showHex(addr);
}

// ------------------------------------------------------------------ strings

function renderStrings() {
  const view = $("#view-strings");
  if (!state.info) {
    view.innerHTML = emptyStateHtml("No binary loaded", "Load a binary to list its strings.");
    return;
  }
  if (!state.cfg) {
    view.innerHTML = loadingHtml("Extracting strings while CFGFast runs…");
    return;
  }
  const strings = state.strings || [];
  let html = `<div class="view-head"><div class="vh-main">`;
  html += `<div class="vh-title">Strings<span class="addr">${state.stringCount} found</span></div>`;
  html += `<div class="vh-sub"><span>Printable ASCII runs from string-bearing sections (4+ characters, plus short uppercase runs such as OK)</span><span class="sep">·</span><span>click a row to inspect it in the hex view</span></div>`;
  html += `</div></div>`;
  html += `<div class="str-toolbar"><input id="strFilter" type="search" placeholder="Filter strings…" spellcheck="false" autocomplete="off" aria-label="Filter strings"><span class="muted" id="strShown">${strings.length} shown</span>`;
  if (state.stringCount > strings.length) {
    html += `<span class="muted">first ${strings.length} of ${state.stringCount} strings</span>`;
  }
  html += `</div>`;
  if (!strings.length) {
    html += `<div class="empty-state" style="height:auto;padding:40px"><h3>No strings found</h3><p>This binary has no printable ASCII runs in its non-executable sections.</p></div>`;
  } else {
    html += `<table class="str-table"><thead><tr><th>Address</th><th style="text-align:right">Length</th><th>String</th></tr></thead><tbody>`;
    for (const s of strings) {
      html += `<tr class="str-row" data-addr="${s.addr}" data-hex="${hex8(s.addr)}" data-text="${esc(s.text.toLowerCase())}" tabindex="0">`;
      html += `<td class="s-addr">${hex8(s.addr)}</td><td class="s-len">${s.length}</td><td class="s-text">${esc(s.text)}</td></tr>`;
    }
    html += `</tbody></table>`;
  }
  view.innerHTML = html;
  view.scrollTop = 0;
}

function filterStrings(q) {
  q = String(q || "").trim().toLowerCase();
  const rows = $$("#view-strings tr.str-row");
  let shown = 0;
  for (const tr of rows) {
    const on = !q || (tr.dataset.text || "").includes(q) || (tr.dataset.hex || "").includes(q);
    tr.classList.toggle("is-filtered", !on);
    if (on) shown += 1;
  }
  const el = $("#strShown");
  if (el) el.textContent = `${shown} shown`;
}

// ------------------------------------------------------------------ call graph

function graphTextWidth(text, bold) {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  ctx.font = `${bold ? 700 : 500} 12px "Source Code Pro", monospace`;
  return ctx.measureText(text).width;
}

function fitText(ctx, text, maxWidth) {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let s = text;
  while (s.length > 2 && ctx.measureText(s + "…").width > maxWidth) s = s.slice(0, -1);
  return s + "…";
}

function ensureGraphData() {
  if (state.graph) return state.graph;
  const cg = state.callgraph;
  if (!cg || !cg.nodes.length) return null;
  const nodes = cg.nodes.map((n) => ({
    addr: n.addr,
    name: n.name,
    library: !!n.library,
    size: n.size || 0,
    w: Math.min(228, Math.max(108, graphTextWidth(n.name, false) + 30)),
    h: 34,
    x: 0,
    y: 0,
    layer: 0,
  }));
  const byAddr = new Map(nodes.map((n) => [n.addr, n]));
  const edges = [];
  const seen = new Set();
  for (const [u, v] of cg.edges || []) {
    if (!byAddr.has(u) || !byAddr.has(v) || u === v) continue;
    const key = u + ":" + v;
    if (seen.has(key)) continue;
    seen.add(key);
    edges.push({ u, v });
  }
  layoutGraph(nodes, edges, byAddr);
  state.graph = {
    nodes,
    byAddr,
    edges,
    transform: { k: 1, x: 0, y: 0 },
    width: 0,
    height: 0,
    dpr: 1,
    ctx: null,
    canvas: null,
    wrap: null,
    fitted: false,
    eventsAttached: false,
    truncated: !!cg.total_nodes && cg.total_nodes > nodes.length,
  };
  return state.graph;
}

function layoutGraph(nodes, edges, byAddr) {
  const out = new Map(nodes.map((n) => [n.addr, []]));
  const inn = new Map(nodes.map((n) => [n.addr, []]));
  for (const e of edges) {
    out.get(e.u).push(e.v);
    inn.get(e.v).push(e.u);
  }
  const indeg = new Map(nodes.map((n) => [n.addr, inn.get(n.addr).length]));
  const layer = new Map(nodes.map((n) => [n.addr, 0]));
  const queue = nodes.filter((n) => indeg.get(n.addr) === 0).map((n) => n.addr);
  while (queue.length) {
    const u = queue.shift();
    for (const v of out.get(u)) {
      layer.set(v, Math.max(layer.get(v), layer.get(u) + 1));
      indeg.set(v, indeg.get(v) - 1);
      if (indeg.get(v) === 0) queue.push(v);
    }
  }
  let maxLayer = 0;
  for (const n of nodes) {
    n.layer = layer.get(n.addr);
    if (n.layer > maxLayer) maxLayer = n.layer;
  }
  const layers = Array.from({ length: maxLayer + 1 }, () => []);
  for (const n of nodes) layers[n.layer].push(n);
  for (const L of layers) L.sort((a, b) => a.addr - b.addr);

  const orderIndex = new Map();
  const setIndex = () => layers.forEach((L) => L.forEach((n, i) => orderIndex.set(n.addr, i)));
  setIndex();
  for (let sweep = 0; sweep < 4; sweep += 1) {
    const down = sweep % 2 === 0;
    const indices = Array.from(layers.keys());
    if (!down) indices.reverse();
    for (const li of indices) {
      if (down && li === 0) continue;
      if (!down && li === layers.length - 1) continue;
      const L = layers[li];
      const bary = new Map();
      for (const n of L) {
        const ns = down ? inn.get(n.addr) : out.get(n.addr);
        const vals = ns.filter((x) => orderIndex.has(x)).map((x) => orderIndex.get(x));
        bary.set(n.addr, vals.length ? vals.reduce((s, x) => s + x, 0) / vals.length : orderIndex.get(n.addr) ?? 0);
      }
      L.sort((a, b) => bary.get(a.addr) - bary.get(b.addr) || a.addr - b.addr);
      L.forEach((n, i) => orderIndex.set(n.addr, i));
    }
  }

  const gapX = 28;
  const gapY = 76;
  const rowGapY = 20;
  const maxRowW = 1750;
  let y = 0;
  for (const L of layers) {
    if (!L.length) continue;
    // Wide layers are wrapped into several rows so large call graphs keep a
    // usable aspect ratio instead of one extremely long horizontal strip.
    const rows = [];
    let row = [];
    let rowW = 0;
    for (const n of L) {
      const add = row.length ? gapX + n.w : n.w;
      if (row.length && rowW + add > maxRowW) {
        rows.push({ items: row, w: rowW });
        row = [n];
        rowW = n.w;
      } else {
        row.push(n);
        rowW += add;
      }
    }
    if (row.length) rows.push({ items: row, w: rowW });
    for (const r of rows) {
      let x = -r.w / 2;
      for (const n of r.items) {
        n.x = x;
        n.y = y;
        x += n.w + gapX;
      }
      y += 34 + rowGapY;
    }
    y += gapY - rowGapY;
  }
}

function roundRectPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function resizeGraphCanvas(g) {
  const wrap = g.wrap || $("#graphWrap");
  const canvas = g.canvas || $("#graphCanvas");
  if (!wrap || !canvas) return;
  g.wrap = wrap;
  g.canvas = canvas;
  const rect = wrap.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(60, Math.floor(rect.width));
  const h = Math.max(60, Math.floor(rect.height));
  if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
  }
  g.width = w;
  g.height = h;
  g.dpr = dpr;
  g.ctx = canvas.getContext("2d");
}

function graphBounds(g) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const n of g.nodes) {
    if (n.x < minX) minX = n.x;
    if (n.y < minY) minY = n.y;
    if (n.x + n.w > maxX) maxX = n.x + n.w;
    if (n.y + n.h > maxY) maxY = n.y + n.h;
  }
  return { minX, minY, maxX, maxY, w: maxX - minX, h: maxY - minY };
}

function fitGraph(g) {
  if (!g || !g.nodes.length || !g.width) return;
  const b = graphBounds(g);
  const topPad = 62;
  const bottomPad = 44;
  const sidePad = 44;
  const usableW = Math.max(80, g.width - sidePad * 2);
  const usableH = Math.max(80, g.height - topPad - bottomPad);
  let k = Math.min(usableW / Math.max(1, b.w), usableH / Math.max(1, b.h), 1.2);
  k = Math.max(0.12, Math.min(k, 1.6));
  g.transform.k = k;
  g.transform.x = sidePad + (usableW - b.w * k) / 2 - b.minX * k;
  g.transform.y = topPad + (usableH - b.h * k) / 2 - b.minY * k;
}

function centerGraphOnSelection(g) {
  if (!g || !state.currentFunc) {
    fitGraph(g);
    return;
  }
  const n = g.byAddr.get(state.currentFunc);
  if (!n) {
    fitGraph(g);
    return;
  }
  const k = Math.max(g.transform.k, 0.9);
  g.transform.k = k;
  g.transform.x = g.width / 2 - (n.x + n.w / 2) * k;
  g.transform.y = g.height / 2 - (n.y + n.h / 2) * k;
}

function drawArrow(ctx, x, y, active) {
  ctx.fillStyle = active ? "rgba(247,147,30,0.95)" : "rgba(126,140,156,0.6)";
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x - 4.5, y - 7.5);
  ctx.lineTo(x + 4.5, y - 7.5);
  ctx.closePath();
  ctx.fill();
}

function drawGraph(g) {
  if (!g || !g.ctx) return;
  const ctx = g.ctx;
  const dpr = g.dpr || 1;
  const t = g.transform;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, g.width, g.height);
  ctx.save();
  ctx.translate(t.x, t.y);
  ctx.scale(t.k, t.k);

  // Edges
  for (const e of g.edges) {
    const a = g.byAddr.get(e.u);
    const b = g.byAddr.get(e.v);
    if (!a || !b) continue;
    const active = state.currentFunc === e.u || state.currentFunc === e.v;
    const x1 = a.x + a.w / 2;
    const y1 = a.y + a.h;
    const x2 = b.x + b.w / 2;
    const y2 = b.y;
    ctx.strokeStyle = active ? "rgba(247,147,30,0.85)" : "rgba(126,140,156,0.4)";
    ctx.lineWidth = active ? 1.8 : 1.2;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    if (y2 >= y1) {
      const dy = Math.max(26, Math.min(90, (y2 - y1) * 0.48));
      ctx.bezierCurveTo(x1, y1 + dy, x2, y2 - dy, x2, y2 - 2);
    } else {
      const bend = a.w * 0.5 + 26;
      const dir = x2 >= x1 ? 1 : -1;
      ctx.bezierCurveTo(x1 + dir * bend, y1 + 46, x2 - dir * 26, y2 - 56, x2, y2 - 2);
    }
    ctx.stroke();
    drawArrow(ctx, x2, y2, active);
  }

  // Nodes
  for (const n of g.nodes) {
    const selected = state.currentFunc === n.addr;
    roundRectPath(ctx, n.x, n.y, n.w, n.h, 6);
    ctx.fillStyle = selected ? "rgba(247,147,30,0.2)" : n.library ? "#1e2329" : "#262d35";
    ctx.fill();
    ctx.lineWidth = selected ? 1.8 : 1;
    ctx.strokeStyle = selected ? "#f7931e" : n.library ? "#3b444f" : "#47535f";
    if (n.library) ctx.setLineDash([4, 3]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = selected ? "#f7931e" : n.library ? "#56616e" : "#4ec9a8";
    ctx.fillRect(n.x + 1.5, n.y + 7, 2.5, n.h - 14);
    ctx.font = `${selected ? 700 : 500} 12px "Source Code Pro", monospace`;
    ctx.fillStyle = selected ? "#ffffff" : n.library ? "#95a2af" : "#d8dee6";
    ctx.textBaseline = "middle";
    ctx.fillText(fitText(ctx, n.name, n.w - 24), n.x + 12, n.y + n.h / 2 + 0.5);
  }
  ctx.restore();
}

function hitTestGraph(g, clientX, clientY) {
  if (!g || !g.canvas) return null;
  const rect = g.canvas.getBoundingClientRect();
  const mx = clientX - rect.left;
  const my = clientY - rect.top;
  const wx = (mx - g.transform.x) / g.transform.k;
  const wy = (my - g.transform.y) / g.transform.k;
  for (let i = g.nodes.length - 1; i >= 0; i -= 1) {
    const n = g.nodes[i];
    if (wx >= n.x && wx <= n.x + n.w && wy >= n.y && wy <= n.y + n.h) return n;
  }
  return null;
}

function attachGraphEvents(g, wrap, canvas) {
  let drag = null;
  canvas.addEventListener("wheel", (ev) => {
    ev.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const mx = ev.clientX - rect.left;
    const my = ev.clientY - rect.top;
    const t = g.transform;
    const factor = Math.exp(-ev.deltaY * 0.0013);
    const k2 = Math.max(0.12, Math.min(4, t.k * factor));
    t.x = mx - (mx - t.x) * (k2 / t.k);
    t.y = my - (my - t.y) * (k2 / t.k);
    t.k = k2;
    drawGraph(g);
  }, { passive: false });

  canvas.addEventListener("pointerdown", (ev) => {
    if (ev.button !== 0) return;
    drag = { id: ev.pointerId, sx: ev.clientX, sy: ev.clientY, tx: g.transform.x, ty: g.transform.y, moved: false };
    try { canvas.setPointerCapture(ev.pointerId); } catch { /* ignore */ }
    canvas.classList.add("is-dragging");
  });
  canvas.addEventListener("pointermove", (ev) => {
    if (!drag || ev.pointerId !== drag.id) {
      const hit = hitTestGraph(g, ev.clientX, ev.clientY);
      canvas.style.cursor = "";
      if (hit) canvas.style.cursor = "pointer";
      return;
    }
    const dx = ev.clientX - drag.sx;
    const dy = ev.clientY - drag.sy;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) drag.moved = true;
    g.transform.x = drag.tx + dx;
    g.transform.y = drag.ty + dy;
    drawGraph(g);
  });
  const endDrag = (ev) => {
    if (!drag || ev.pointerId !== drag.id) return;
    const wasClick = !drag.moved;
    drag = null;
    canvas.classList.remove("is-dragging");
    try { canvas.releasePointerCapture(ev.pointerId); } catch { /* ignore */ }
    if (wasClick) {
      const hit = hitTestGraph(g, ev.clientX, ev.clientY);
      if (hit) selectFunction(hit.addr, { hex: false });
    }
  };
  canvas.addEventListener("pointerup", endDrag);
  canvas.addEventListener("pointercancel", () => {
    drag = null;
    canvas.classList.remove("is-dragging");
  });
  canvas.addEventListener("dblclick", (ev) => {
    const hit = hitTestGraph(g, ev.clientX, ev.clientY);
    if (hit) {
      selectFunction(hit.addr);
      setTab("disasm");
    }
  });
}

function activateGraph() {
  const wrap = $("#graphWrap");
  const view = $("#view-graph");
  if (!wrap) return;
  let empty = $("#graphEmpty");
  if (!empty) {
    empty = document.createElement("div");
    empty.id = "graphEmpty";
    empty.className = "empty-state graph-empty";
    wrap.appendChild(empty);
  }
  const g = ensureGraphData();
  const tools = wrap.querySelector(".graph-tools");
  const legend = wrap.querySelector(".graph-legend");
  const canvas = $("#graphCanvas");
  if (!g) {
    empty.innerHTML = `<img src="assets/angr_64x64.png" width="56" height="56" alt=""><h3>No call graph yet</h3><p>Load a binary and let CFGFast finish to see how its functions call each other.</p>`;
    empty.classList.remove("is-hidden");
    if (tools) tools.classList.add("is-hidden");
    if (legend) legend.classList.add("is-hidden");
    if (canvas) canvas.style.visibility = "hidden";
    return;
  }
  empty.classList.add("is-hidden");
  if (tools) tools.classList.remove("is-hidden");
  if (legend) legend.classList.remove("is-hidden");
  if (canvas) canvas.style.visibility = "visible";

  g.wrap = wrap;
  g.canvas = canvas;
  if (!g.eventsAttached) {
    attachGraphEvents(g, wrap, canvas);
    g.eventsAttached = true;
  }
  resizeGraphCanvas(g);
  if (!g.fitted) {
    fitGraph(g);
    g.fitted = true;
  } else if (g.lastWidth && (Math.abs(g.lastWidth - g.width) > 2 || Math.abs(g.lastHeight - g.height) > 2)) {
    fitGraph(g);
  }
  g.lastWidth = g.width;
  g.lastHeight = g.height;
  drawGraph(g);
}

// ------------------------------------------------------------------ symbolic execution

function ensureSymDefaults() {
  if (state.sym.funcAddr != null && state.funcByAddr.has(state.sym.funcAddr)) return;
  const cands = state.functions.filter((f) => !f.is_simprocedure && !f.is_plt);
  const pick =
    cands.find((f) => f.name === "verify") ||
    cands.find((f) => f.name === "main") ||
    cands.find((f) => f.addr === state.currentFunc) ||
    cands[0];
  state.sym.funcAddr = pick ? pick.addr : null;
}

function symScriptText() {
  const f = state.funcByAddr.get(state.sym.funcAddr);
  const name = f ? f.name : "verify";
  const n = state.sym.argBytes;
  const nonzero = state.sym.nonzero;
  const printable = state.sym.printable;
  let constraints = "";
  if (printable || nonzero) {
    constraints = `\nfor i in range(${n}):`;
    if (printable) constraints += `\n    state.solver.add(arg.get_byte(i) >= 0x20, arg.get_byte(i) <= 0x7e)  # printable ASCII`;
    if (nonzero) constraints += `\n    state.solver.add(arg.get_byte(i) != 0)`;
  }
  return `import angr, claripy

p = angr.Project("${state.info ? state.info.filename : "crackme"}", auto_load_libs=False)
cfg = p.analyses.CFGFast(normalize=True)
func = p.loader.find_symbol("${name}")
RET, BUF = 0x40000000, 0x50000000
arg = claripy.BVS("arg", ${n * 8})          # ${n} symbolic byte(s)
state = p.factory.call_state(func.rebased_addr, BUF, ret_addr=RET)
state.memory.store(BUF, arg)
state.memory.store(BUF + ${n}, claripy.BVV(0, 8))${constraints}

simgr = p.factory.simulation_manager(state)
simgr.explore(find=RET, num_find=2)
for s in simgr.found:
    if s.solver.satisfiable(extra_constraints=[s.regs.eax != 0]):
        key = s.solver.eval(arg, extra_constraints=[s.regs.eax != 0], cast_to=bytes)
        print(key.hex(), repr(key))      # ${n}-byte input with eax != 0
`;
}

function updateSymScript() {
  const el = $("#symScriptCode");
  if (el) el.textContent = symScriptText();
}

function updateSymRunning(running) {
  const btn = $("#symRunBtn");
  if (!btn) return;
  btn.disabled = running;
  btn.innerHTML = running ? '<span class="spinner" style="width:12px;height:12px;border-width:1.5px"></span> Exploring…' : "Explore with angr";
}

function renderSymexec() {
  const view = $("#view-symexec");
  if (!state.info) {
    view.innerHTML = emptyStateHtml("No binary loaded", "Load a binary to run angr's symbolic executor on one of its functions.");
    return;
  }
  if (!state.cfg) {
    view.innerHTML = loadingHtml("Waiting for CFGFast to finish…");
    return;
  }
  ensureSymDefaults();
  const cands = state.functions.filter((f) => !f.is_simprocedure && !f.is_plt);
  const options = cands
    .map((f) => `<option value="${f.addr}"${f.addr === state.sym.funcAddr ? " selected" : ""}>${esc(f.name)} · ${hex0x(f.addr)} (${f.size} B)</option>`)
    .join("");
  const cur = state.funcByAddr.get(state.sym.funcAddr);
  const sampleNote =
    state.info.filename === "crackme"
      ? ` For the bundled <code>crackme</code> sample, select <code>verify</code>: the solver finds an 8-byte\n        printable key for which <code>verify</code> returns non-zero — the same key that makes the program print <code>OK</code>\n        when passed as <code>argv[1]</code>.`
      : ` The bundled <code>crackme</code> sample demonstrates this on <code>verify</code>: the solver finds an 8-byte printable key that makes the program print <code>OK</code>.`;
  view.innerHTML = `
    <div class="sym-wrap">
      <h2>Symbolic execution</h2>
      <p class="lead">
        angr executes a function with a <em>symbolic</em> argument buffer instead of concrete bytes. Every branch becomes a
        constraint for claripy/z3 (compiled to WebAssembly), and the solver searches for an input that drives execution to a
        chosen outcome.${sampleNote}
      </p>
      <div class="card">
        <form id="symForm" class="sym-form" autocomplete="off">
          <div class="sym-row">
            <div class="field">
              <label for="symFunc">Function to execute</label>
              <select id="symFunc">${options}</select>
            </div>
            <div class="field">
              <label for="symBytes">Symbolic argument length (bytes)</label>
              <input id="symBytes" type="number" min="1" max="64" step="1" value="${state.sym.argBytes}">
            </div>
          </div>
          <label class="check"><input id="symPrintable" type="checkbox"${state.sym.printable ? " checked" : ""}> Restrict input to printable ASCII (0x20–0x7e) — gives a key you can type into the binary</label>
          <label class="check"><input id="symNonzero" type="checkbox"${state.sym.nonzero ? " checked" : ""}> Require every input byte to be non-zero (stops loops from exiting early on a zero byte)</label>
          <div class="sym-actions">
            <button id="symRunBtn" type="submit" class="btn btn-primary">Explore with angr</button>
            <span class="hint">${cur ? `Running <code>${esc(cur.name)}</code> at ${hex0x(cur.addr)} · return address ${hex0x(0x40000000)}, buffer at ${hex0x(0x50000000)}` : "Select a function"}</span>
          </div>
        </form>
      </div>
      <div id="symResult" class="sym-result"></div>
      <details class="card sym-script">
        <summary>Equivalent angr Python script (runs as-is in the console below)</summary>
        <pre id="symScriptCode"></pre>
      </details>
    </div>`;
  updateSymScript();
  renderSymResult();
}

function renderSymResult() {
  const el = $("#symResult");
  if (!el) return;
  if (state.sym.running) {
    el.innerHTML = `<div class="card"><div class="loading" style="padding:6px 0"><span class="spinner"></span><span>Running angr's symbolic executor and z3 (WebAssembly)…</span></div></div>`;
    return;
  }
  const res = state.sym.result;
  if (!res) {
    el.innerHTML = "";
    return;
  }
  if (!res.ok) {
    el.innerHTML = `<div class="card"><div class="sym-status err">Symbolic execution failed</div><div class="sym-msg">${esc(lastLine(res.error))}</div></div>`;
    return;
  }
  const d = res.data;
  const stats = `
    <div class="stat-grid">
      <div class="stat"><div class="k">Function</div><div class="v">${esc(d.function.name)} @ ${hex0x(d.function.addr)}</div></div>
      <div class="stat"><div class="k">Steps</div><div class="v">${d.steps}</div></div>
      <div class="stat"><div class="k">Found states</div><div class="v">${d.found ? d.found_states : 0}</div></div>
      <div class="stat"><div class="k">Time</div><div class="v">${d.elapsed}s</div></div>
    </div>`;
  if (!d.found) {
    el.innerHTML = `<div class="card"><div class="sym-status fail">No result</div><div class="sym-msg">${esc(d.message || "No state reached the return address.")}</div>${stats}</div>`;
    return;
  }
  if (!d.solution_hex) {
    el.innerHTML = `<div class="card"><div class="sym-status fail">No satisfying input</div><div class="sym-msg">${esc(d.message || "No input satisfies the return-value constraint.")}</div>${stats}</div>`;
    return;
  }
  el.innerHTML = `
    <div class="card">
      <div class="sym-status ok">Solution found</div>
      <div class="sym-msg">${esc(d.message)}</div>
      <div class="sol-box">
        <span class="sol-label">${d.arg_bytes}-byte input</span>
        <span class="sol-hex">${esc(d.solution_hex)}</span>
        <span class="sol-ascii">“${esc(d.solution_ascii)}”</span>
      </div>
      ${stats}
      <div class="decomp-foot">The solver chose a buffer satisfying ${symConstraintSummary(d)} and <code>${esc(d.return_reg)} != 0</code>. Many inputs satisfy the constraints — run again or add constraints in the Python console to explore others.</div>
    </div>`;
}

function symConstraintSummary(d) {
  const parts = [];
  if (d.printable) parts.push("0x20 <= arg[i] <= 0x7e");
  if (d.nonzero) parts.push("arg[i] != 0");
  if (!parts.length) return "no per-byte constraints";
  return parts.map((c) => `<code>${esc(c)}</code>`).join(" and ");
}

async function runSymexec() {
  if (state.sym.running || !state.cfg) return;
  const funcSel = $("#symFunc");
  const bytesInput = $("#symBytes");
  const nonzeroInput = $("#symNonzero");
  const printableInput = $("#symPrintable");
  if (!funcSel) return;
  const funcAddr = Number(funcSel.value);
  const argBytes = Math.max(1, Math.min(64, Number(bytesInput ? bytesInput.value : 8) || 8));
  const nonzero = nonzeroInput ? nonzeroInput.checked : true;
  const printable = printableInput ? printableInput.checked : true;
  state.sym.funcAddr = funcAddr;
  state.sym.argBytes = argBytes;
  state.sym.nonzero = nonzero;
  state.sym.printable = printable;
  state.sym.running = true;
  state.sym.result = null;
  const token = ++state.sym.token;
  updateSymRunning(true);
  renderSymResult();
  const f = state.funcByAddr.get(funcAddr);
  addLog(`Job "Symbolic execution" started — ${f ? f.name : hex0x(funcAddr)}, ${argBytes} symbolic byte(s)`, "symexec", "job");
  try {
    const result = await rpc("symexec", { addr: funcAddr, argBytes, nonzero, printable, maxSteps: 80 });
    if (token !== state.sym.token) return;
    state.sym.result = { ok: true, data: result };
    addLog(
      `Job "Symbolic execution" completed after ${result.elapsed} seconds — ${result.message}`,
      "symexec",
      result.solution_hex ? "ok" : "job",
    );
  } catch (err) {
    if (token !== state.sym.token) return;
    state.sym.result = { ok: false, error: err.message };
    addLog("Symbolic execution failed: " + lastLine(err.message), "symexec", "err");
  } finally {
    if (token === state.sym.token) {
      state.sym.running = false;
      updateSymRunning(false);
      renderSymResult();
    }
  }
}

// ------------------------------------------------------------------ dock: log + console

function switchDock(tab) {
  for (const btn of $$(".dock-tab")) btn.classList.toggle("is-active", btn.dataset.dock === tab);
  for (const view of $$(".dock-view")) view.classList.toggle("is-active", view.id === "dock-" + tab);
  const dock = $("#dock");
  if (dock && dock.classList.contains("is-collapsed")) {
    dock.classList.remove("is-collapsed");
    const toggle = $("#dockToggle");
    if (toggle) toggle.textContent = "▾";
  }
  if (tab === "log") {
    const list = $("#logList");
    if (list) list.scrollTop = list.scrollHeight;
  } else if (tab === "console") {
    setTimeout(() => $("#consoleIn")?.focus(), 0);
  }
}

function appendConsole(html) {
  const out = $("#consoleOut");
  if (!out) return;
  const line = document.createElement("div");
  line.className = "console-line";
  line.innerHTML = html;
  out.appendChild(line);
  while (out.children.length > 300) out.removeChild(out.firstChild);
  out.scrollTop = out.scrollHeight;
}

function setConsoleEnabled(enabled) {
  const btn = $("#consoleRun");
  const input = $("#consoleIn");
  if (btn) btn.disabled = !enabled;
  if (input) input.disabled = !enabled;
}

async function runConsole(code) {
  const src = String(code ?? "").trim();
  if (!src || state.consoleRunning || !state.bootDone) return;
  state.consoleRunning = true;
  setConsoleEnabled(false);
  state.consoleHistory.push(src);
  state.consoleHistoryIndex = state.consoleHistory.length;
  appendConsole(`<span class="c-cmd">&gt;&gt;&gt; ${esc(src)}</span>`);
  try {
    const res = await rpc("python", { code: src });
    if (res.stdout) appendConsole(`<span class="c-out">${esc(res.stdout)}</span>`);
    if (res.stderr) appendConsole(`<span class="${res.ok ? "c-meta" : "c-err"}">${esc(res.stderr)}</span>`);
    if (!res.stdout && !res.stderr) appendConsole(`<span class="c-meta">(${res.elapsed}s, no output)</span>`);
  } catch (err) {
    appendConsole(`<span class="c-err">${esc(err.message)}</span>`);
  } finally {
    state.consoleRunning = false;
    setConsoleEnabled(true);
    const input = $("#consoleIn");
    if (input) input.focus();
  }
}

// ------------------------------------------------------------------ delegated events

function wireUi() {
  // Top bar
  $("#btnOpen")?.addEventListener("click", () => $("#fileInput")?.click());
  $("#fileInput")?.addEventListener("change", async (ev) => {
    const file = ev.target.files && ev.target.files[0];
    ev.target.value = "";
    if (!file) return;
    try {
      if (file.size > 64 * 1024 * 1024) {
        showError("This file is larger than 64 MiB. Loading it would likely exhaust browser memory.");
        return;
      }
      const buf = await file.arrayBuffer();
      await loadBinary(file.name, buf);
    } catch (err) {
      showError("Could not read the file: " + lastLine(err.message));
    }
  });
  $("#btnSample")?.addEventListener("click", () => loadSample());

  // Tabs
  $("#tabs")?.addEventListener("click", (ev) => {
    const btn = ev.target.closest(".tab");
    if (btn) setTab(btn.dataset.tab);
  });

  // Functions sidebar
  $("#funcList")?.addEventListener("click", (ev) => {
    const item = ev.target.closest(".func-item");
    if (item) selectFunction(Number(item.dataset.addr));
  });
  $("#funcSearch")?.addEventListener("input", (ev) => {
    state.filter = ev.target.value.trim().toLowerCase();
    renderFunctionList();
  });

  // Dock
  for (const btn of $$(".dock-tab")) btn.addEventListener("click", () => switchDock(btn.dataset.dock));
  $("#dockToggle")?.addEventListener("click", () => {
    const dock = $("#dock");
    if (!dock) return;
    const collapsed = dock.classList.toggle("is-collapsed");
    const toggle = $("#dockToggle");
    if (toggle) toggle.textContent = collapsed ? "▸" : "▾";
    toggle?.setAttribute("aria-expanded", collapsed ? "false" : "true");
  });

  // Console
  $("#consoleRun")?.addEventListener("click", () => {
    const input = $("#consoleIn");
    if (!input) return;
    const code = input.value;
    input.value = "";
    runConsole(code);
  });
  $("#consoleIn")?.addEventListener("keydown", (ev) => {
    const input = ev.target;
    if ((ev.ctrlKey || ev.metaKey) && ev.key === "Enter") {
      ev.preventDefault();
      const code = input.value;
      if (code.trim()) {
        input.value = "";
        runConsole(code);
      }
      return;
    }
    if (ev.key === "ArrowUp" && !input.value.includes("\n")) {
      if (state.consoleHistoryIndex > 0) {
        state.consoleHistoryIndex -= 1;
        input.value = state.consoleHistory[state.consoleHistoryIndex] || "";
        ev.preventDefault();
      }
    } else if (ev.key === "ArrowDown" && !input.value.includes("\n")) {
      if (state.consoleHistoryIndex < state.consoleHistory.length - 1) {
        state.consoleHistoryIndex += 1;
        input.value = state.consoleHistory[state.consoleHistoryIndex] || "";
      } else {
        state.consoleHistoryIndex = state.consoleHistory.length;
        input.value = "";
      }
      ev.preventDefault();
    }
  });

  // Form submit (symbolic execution)
  document.addEventListener("submit", (ev) => {
    if (ev.target && ev.target.id === "symForm") {
      ev.preventDefault();
      runSymexec();
    }
  });

  // Input / change delegation
  document.addEventListener("input", (ev) => {
    if (ev.target && ev.target.id === "strFilter") filterStrings(ev.target.value);
  });
  document.addEventListener("change", (ev) => {
    const t = ev.target;
    if (!t) return;
    if (t.id === "symFunc") {
      state.sym.funcAddr = Number(t.value);
      const cur = state.funcByAddr.get(state.sym.funcAddr);
      const hint = t.closest("form")?.querySelector(".sym-actions .hint");
      if (hint && cur) hint.innerHTML = `Running <code>${esc(cur.name)}</code> at ${hex0x(cur.addr)} · return address ${hex0x(0x40000000)}, buffer at ${hex0x(0x50000000)}`;
      updateSymScript();
    } else if (t.id === "symBytes") {
      state.sym.argBytes = Math.max(1, Math.min(64, Number(t.value) || 8));
      updateSymScript();
    } else if (t.id === "symNonzero") {
      state.sym.nonzero = !!t.checked;
      updateSymScript();
    } else if (t.id === "symPrintable") {
      state.sym.printable = !!t.checked;
      updateSymScript();
    }
  });

  // Keydown delegation
  document.addEventListener("keydown", (ev) => {
    const t = ev.target;
    if (!t) return;
    if (t.id === "hexAddrInput" && ev.key === "Enter") {
      ev.preventDefault();
      goHexFromInput();
      return;
    }
    if (t.classList && t.classList.contains("str-row") && (ev.key === "Enter" || ev.key === " ")) {
      ev.preventDefault();
      t.click();
      return;
    }
  });

  // Click delegation: refs, string rows, data-action buttons
  document.addEventListener("click", (ev) => {
    const target = ev.target instanceof Element ? ev.target : null;
    if (!target) return;

    const refEl = target.closest(".ref");
    if (refEl) {
      ev.preventDefault();
      const type = refEl.dataset.refType;
      const addr = Number(refEl.dataset.refAddr);
      if (type === "function") {
        selectFunction(addr);
        setTab("disasm");
      } else if (type === "string") {
        state.hexAddr = addr;
        setTab("hex");
      } else if (type === "local") {
        const el = document.getElementById("blk-" + hex8(addr));
        if (el) el.scrollIntoView({ block: "start", behavior: "smooth" });
      }
      return;
    }

    const strRow = target.closest("tr.str-row");
    if (strRow) {
      state.hexAddr = Number(strRow.dataset.addr);
      setTab("hex");
      return;
    }

    const actionEl = target.closest("[data-action]");
    if (!actionEl) return;
    const action = actionEl.dataset.action;
    switch (action) {
      case "goto-disasm":
        setTab("disasm");
        break;
      case "goto-decompile":
        setTab("decompiler");
        break;
      case "goto-hex":
        state.hexAddr = state.currentFunc ?? state.info?.entry ?? 0;
        setTab("hex");
        break;
      case "copy-decomp":
        copyDecompText();
        break;
      case "hex-prev":
        showHex(Math.max(0, (state.hexAddr || 0) - 256));
        break;
      case "hex-next":
        showHex((state.hexAddr || 0) + 256);
        break;
      case "hex-go":
        goHexFromInput();
        break;
      case "goto-func":
        selectFunction(Number(actionEl.dataset.addr));
        setTab("disasm");
        break;
      case "graph-fit":
        if (state.graph) {
          fitGraph(state.graph);
          drawGraph(state.graph);
        }
        break;
      case "graph-center":
        if (state.graph) {
          centerGraphOnSelection(state.graph);
          drawGraph(state.graph);
        }
        break;
      case "console-preset": {
        switchDock("console");
        const input = $("#consoleIn");
        if (input) input.value = actionEl.dataset.code || "";
        runConsole(actionEl.dataset.code || "");
        break;
      }
    }
  });

  // Drag and drop binaries onto the window
  window.addEventListener("dragover", (ev) => {
    if (ev.dataTransfer && Array.from(ev.dataTransfer.types || []).includes("Files")) ev.preventDefault();
  });
  window.addEventListener("drop", async (ev) => {
    if (!ev.dataTransfer || !ev.dataTransfer.files || !ev.dataTransfer.files.length) return;
    ev.preventDefault();
    if (!state.bootDone || state.busy) return;
    const file = ev.dataTransfer.files[0];
    try {
      const buf = await file.arrayBuffer();
      await loadBinary(file.name, buf);
    } catch (err) {
      showError("Could not read the dropped file: " + lastLine(err.message));
    }
  });

  // Keep the call graph canvas sized to its panel
  if (typeof ResizeObserver !== "undefined") {
    const wrap = $("#graphWrap");
    if (wrap) {
      const ro = new ResizeObserver(() => {
        if (state.tab === "graph" && state.graph && state.graph.ctx) {
          resizeGraphCanvas(state.graph);
          drawGraph(state.graph);
        }
      });
      ro.observe(wrap);
    }
  }

  // Welcome console text
  appendConsole(
    `<span class="c-welcome">angr ${"9.2.99"} Python console — runs in your browser via Pyodide (WebAssembly). Type angr/claripy code; <b>p</b>, <b>proj</b> and <b>cfg</b> point at the loaded project. Ctrl+Enter runs a snippet.</span>`,
  );
}

// ------------------------------------------------------------------ startup

function init() {
  wireUi();
  renderBootSteps();
  startWorker();
  rpc("init").catch((err) => {
    console.error("init failed", err);
  });
}

init();

// Exposed for debugging and automated browser tests (read-only use).
window.__angrApp = state;
