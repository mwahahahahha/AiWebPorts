// Binwalk browser port — UI controller.
// Talks to worker.js (Wasm engine) and renders scans, extracted files,
// entropy graphs and raw/log output. Everything runs locally in the browser.

const $ = (id) => document.getElementById(id);
const enc = new TextEncoder();
const dec = new TextDecoder("utf-8");

const MAX_FILE_BYTES = 128 * 1024 * 1024;
const WASM_DOWNLOAD_MB = 0.8;

const SAMPLES = [
  { id: "demo-firmware", file: "demo-firmware.bin", label: "Demo firmware", size: "55 KB", feature: true },
  { id: "gzip", file: "gzip.bin", label: "gzip.bin", size: "109 B", core: true },
  { id: "bzip2", file: "bzip2.bin", label: "bzip2.bin", size: "43 KB", core: true },
  { id: "romfs", file: "romfs.bin", label: "romfs.bin", size: "1 KB", core: true },
  { id: "squashfs", file: "squashfs.bin", label: "squashfs.bin", size: "4 KB", core: true },
  { id: "jpeg", file: "jpeg.bin", label: "jpeg.bin", size: "101 KB" },
  { id: "mbr", file: "mbr.bin", label: "mbr.bin", size: "5 KB" },
  { id: "qcow", file: "qcow.bin", label: "qcow.bin", size: "512 B" },
  { id: "png_malformed", file: "png_malformed.bin", label: "png_malformed.bin", size: "854 B" },
  { id: "matter_ota", file: "matter_ota.bin", label: "matter_ota.bin", size: "96 B" },
  { id: "csman_decompression_bomb", file: "csman_decompression_bomb.bin", label: "csman bomb · guard test", size: "119 KB" },
];

const state = {
  file: null, // { name, size, bytes: Uint8Array, sha256, sampleId }
  mode: "scan",
  options: {
    extract: true, recursive: true, carve: false, searchAll: false, verbose: false, quiet: false,
    outDir: "extractions", include: [], exclude: [],
  },
  running: false,
  result: null,
  activeTab: "signatures",
  signatures: [],
  signatureMeta: { total: 0, extractable: 0 },
  signaturesLoaded: false,
  picker: { kind: null, selected: new Set(), filter: "" },
  elapsedTimer: null,
  runStartedAt: 0,
  sigBrowserRendered: false,
  entropyPngUrl: null,
  previewObjectUrl: null,
  previewFile: null,
  toastTimer: null,
  dragDepth: 0,
  jsonDisplay: { text: "", truncated: false },
  samplesExpanded: false,
};

const chart = { hover: -1, raf: 0, observer: null };

/* ============================================================
 * Small helpers
 * ============================================================ */

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]
  ));
}

function formatBytes(n) {
  n = Number(n) || 0;
  if (n < 1024) return `${n} B`;
  const units = ["KB", "MB", "GB"];
  let value = n;
  let idx = -1;
  do { value /= 1024; idx += 1; } while (value >= 1024 && idx < units.length - 1);
  return `${value >= 100 ? value.toFixed(0) : value >= 10 ? value.toFixed(1) : value.toFixed(2)} ${units[idx]}`;
}

function formatDuration(ms) {
  ms = Number(ms) || 0;
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

function formatEngineTime(ms) {
  ms = Number(ms) || 0;
  if (ms < 1) return `${ms.toFixed(2)} ms`;
  if (ms < 1000) return `${ms.toFixed(1)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

function quoteShell(value) {
  return /^[A-Za-z0-9_@%+=:,./-]+$/.test(value) ? value : `"${value.replace(/(["\\$`])/g, "\\$1")}"`;
}

function safeBaseName(name) {
  const base = String(name || "file").replace(/\.[^./\\]+$/, "") || "file";
  return base.replace(/[^A-Za-z0-9._-]+/g, "_").slice(0, 80) || "file";
}

function sanitizeOutDir(raw) {
  const parts = String(raw || "").trim().replace(/\\/g, "/").split("/").filter(Boolean);
  let value = parts.length ? parts[parts.length - 1] : "extractions";
  value = value.replace(/[^A-Za-z0-9._ -]/g, "_").replace(/^\.+/, "").trim();
  if (!value) value = "extractions";
  return value.slice(0, 60);
}

function showToast(message) {
  const toast = $("toast");
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => { toast.hidden = true; }, 3200);
}

async function copyText(text, okMessage) {
  try {
    await navigator.clipboard.writeText(text);
    showToast(okMessage || "Copied to clipboard.");
  } catch (_) {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      showToast(ok ? (okMessage || "Copied to clipboard.") : "Could not copy. Select the text manually.");
    } catch (_) {
      showToast("Could not copy. Select the text manually.");
    }
  }
}

function downloadBlob(name, blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 8000);
}

function downloadBytes(name, bytes, type) {
  downloadBlob(name, new Blob([bytes], { type: type || "application/octet-stream" }));
}

function mimeForExtension(name, fallback = "application/octet-stream") {
  const ext = (name.split(".").pop() || "").toLowerCase();
  return {
    png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", bmp: "image/bmp",
    txt: "text/plain;charset=utf-8", json: "application/json", bin: "application/octet-stream", raw: "application/octet-stream",
    gz: "application/gzip", xml: "application/xml", html: "text/html", htm: "text/html", css: "text/css", js: "text/javascript",
    pdf: "application/pdf", zip: "application/zip",
  }[ext] || fallback;
}

/* ============================================================
 * Wasm worker RPC
 * ============================================================ */

let worker = null;
let nextRequestId = 1;
const pending = new Map();

function ensureWorker() {
  if (worker) return worker;
  worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
  worker.onmessage = (event) => {
    const msg = event.data || {};
    const entry = pending.get(msg.id);
    if (!entry) return;
    pending.delete(msg.id);
    if (msg.ok === false) entry.reject(new Error(msg.error || "Engine error"));
    else entry.resolve(msg);
  };
  worker.onerror = (event) => {
    const err = new Error(event && event.message ? event.message : "The analysis worker failed to start.");
    for (const [, entry] of pending) entry.reject(err);
    pending.clear();
    if (worker) { worker.terminate(); worker = null; }
    setEngineStatus("error", "Engine failed");
  };
  return worker;
}

function callWorker(message, transfer = []) {
  const w = ensureWorker();
  const id = nextRequestId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    w.postMessage({ ...message, id }, transfer);
  });
}

function cancelWorker() {
  if (worker) { worker.terminate(); worker = null; }
  for (const [, entry] of pending) {
    entry.reject(Object.assign(new Error("cancelled"), { cancelled: true }));
  }
  pending.clear();
}

function setEngineStatus(kind, text) {
  $("engine-status").className = `status-pill status-${kind}`;
  $("engine-status-text").textContent = text;
}

/* ============================================================
 * Signature list (-L)
 * ============================================================ */

function parseSignatureList(text) {
  const rows = [];
  let total = 0;
  let extractable = 0;
  for (const line of String(text || "").replace(/\r/g, "").split("\n")) {
    let m = line.match(/^Total signatures:\s*(\d+)/);
    if (m) { total = Number(m[1]); continue; }
    m = line.match(/^Extractable signatures:\s*(\d+)/);
    if (m) { extractable = Number(m[1]); continue; }
    if (line.length < 70) continue;
    if (line.startsWith("---") || line.startsWith("Signature Description")) continue;
    const desc = line.slice(0, 35).trim();
    const name = line.slice(35, 70).trim();
    const utility = line.slice(70).trim();
    if (!name) continue;
    rows.push({ desc, name, utility, builtin: /^built-in$/i.test(utility) });
  }
  return { rows, meta: { total: total || rows.length, extractable } };
}

async function loadSignatureList() {
  try {
    setEngineStatus("loading", "Loading engine…");
    const res = await callWorker({ cmd: "list" });
    const parsed = parseSignatureList(res.list || "");
    state.signatures = parsed.rows;
    state.signatureMeta = parsed.meta;
    state.signaturesLoaded = true;
    $("btn-signatures").textContent = `Signatures · ${parsed.rows.length}`;
    setEngineStatus("ready", `Engine ready · ~${WASM_DOWNLOAD_MB.toFixed(1)} MB`);
    if (!$("modal-signatures").hidden) renderSignatureBrowser();
    if (!$("modal-picker").hidden) renderPickerList();
  } catch (err) {
    setEngineStatus("error", "Engine error");
    showToast(`Could not load the binwalk engine: ${err.message}`);
  }
}

/* ============================================================
 * File selection
 * ============================================================ */

async function sha256Hex(bytes) {
  try {
    if (!(globalThis.crypto && crypto.subtle)) return null;
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  } catch (_) {
    return null;
  }
}

async function handleFile(file) {
  if (state.running) { showToast("Wait for the current analysis to finish, or cancel it."); return; }
  if (!file) return;
  if (file.size === 0) { showToast("This file is empty. Choose a non-empty file."); return; }
  if (file.size > MAX_FILE_BYTES) {
    showToast(`${file.name} is ${formatBytes(file.size)}. The browser build accepts files up to ${formatBytes(MAX_FILE_BYTES)}.`);
    return;
  }
  try {
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    const sha256 = await sha256Hex(bytes);
    setFile({ name: file.name || "input.bin", size: bytes.length, bytes, sha256, sampleId: null });
  } catch (err) {
    showToast(`Could not read ${file.name}: ${err.message}`);
  }
}

async function loadSample(sample) {
  if (state.running) { showToast("Wait for the current analysis to finish, or cancel it."); return; }
  const buttons = [...document.querySelectorAll(".sample-btn")];
  buttons.forEach((b) => { b.disabled = true; });
  try {
    const res = await fetch(new URL(`./samples/${sample.file}`, import.meta.url));
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    const sha256 = await sha256Hex(bytes);
    setFile({ name: sample.file, size: bytes.length, bytes, sha256, sampleId: sample.id });
  } catch (err) {
    showToast(`Could not load sample ${sample.label}: ${err.message}`);
  } finally {
    buttons.forEach((b) => { b.disabled = false; });
    markActiveSample();
  }
}

function setFile(file) {
  state.file = file;
  markActiveSample();
  renderFileCard();
  updateRunUi();
}

function markActiveSample() {
  const activeId = state.file ? state.file.sampleId : null;
  for (const btn of document.querySelectorAll(".sample-btn")) {
    btn.classList.toggle("is-active", btn.dataset.sample === activeId);
  }
}

function renderFileCard() {
  const file = state.file;
  if (!file) {
    $("file-card").hidden = true;
    $("dropzone").hidden = false;
    return;
  }
  $("dropzone").hidden = true;
  $("file-card").hidden = false;
  $("file-name").textContent = file.name;
  $("file-name").title = file.name;
  $("file-size").textContent = `${formatBytes(file.size)} · ${file.size.toLocaleString("en-US")} bytes`;
  const hashEl = $("file-hash");
  if (file.sha256) {
    hashEl.textContent = `SHA-256 ${file.sha256.slice(0, 16)}…${file.sha256.slice(-4)}`;
    hashEl.title = `SHA-256: ${file.sha256}`;
  } else {
    hashEl.textContent = "SHA-256 unavailable (not a secure context)";
    hashEl.title = "";
  }
}

/* ============================================================
 * Options / command preview
 * ============================================================ */

function readOptionsFromUi() {
  const extract = $("opt-extract").checked;
  const recursiveBox = $("opt-recursive");
  recursiveBox.disabled = !extract;
  $("recursive-option").classList.toggle("is-disabled", !extract);
  const opts = state.options;
  opts.extract = extract;
  opts.recursive = recursiveBox.checked && extract;
  opts.carve = $("opt-carve").checked;
  opts.searchAll = $("opt-search-all").checked;
  opts.verbose = $("opt-verbose").checked;
  opts.quiet = $("opt-quiet").checked;
  const rawDir = $("opt-outdir").value;
  const cleanDir = sanitizeOutDir(rawDir);
  if (cleanDir !== rawDir) $("opt-outdir").classList.toggle("is-invalid", rawDir.trim() !== cleanDir && rawDir.trim() !== "");
  else $("opt-outdir").classList.remove("is-invalid");
  opts.outDir = cleanDir;
}

function buildGuestInvocation() {
  const opts = state.options;
  if (state.mode === "entropy") {
    return {
      mode: "entropy",
      args: ["-E", "-l", "/work/entropy.json", "-p", "/work/entropy.png", "/work/input.bin"],
      dirs: [],
      outDir: null,
    };
  }
  const args = [];
  if (opts.searchAll) args.push("-a");
  if (opts.verbose) args.push("-v");
  if (opts.quiet) args.push("-q");
  if (opts.extract) args.push("-e");
  if (opts.recursive) args.push("-M");
  if (opts.carve) args.push("-c");
  if (opts.include.length) args.push("-y", opts.include.join(","));
  else if (opts.exclude.length) args.push("-x", opts.exclude.join(","));
  args.push("-l", "/work/log.json");
  const dirs = [];
  if (opts.extract || opts.carve) {
    args.push("-d", `/work/${opts.outDir}`);
    dirs.push(opts.outDir);
  }
  args.push("/work/input.bin");
  return { mode: "scan", args, dirs, outDir: dirs[0] || null };
}

function displayArgsFor(args, file) {
  return args.map((arg) => {
    if (arg === "/work/input.bin") return quoteShell(file ? file.name : "input.bin");
    if (arg.startsWith("/work/")) return quoteShell(arg.slice("/work/".length));
    return quoteShell(arg);
  }).join(" ");
}

function updateRunUi() {
  const file = state.file;
  const running = state.running;
  const invocation = buildGuestInvocation();
  const cmd = `binwalk ${displayArgsFor(invocation.args, file)}`;
  $("cmd-preview").textContent = cmd;
  $("cmd-preview").parentElement.title = cmd;

  if (running) {
    $("run-btn").hidden = true;
    $("cancel-btn").hidden = false;
    $("cancel-btn").disabled = false;
    $("run-note").textContent = "Analyzing in your browser…";
    $("run-note").classList.remove("is-error");
    return;
  }
  $("run-btn").hidden = false;
  $("cancel-btn").hidden = true;
  $("run-btn").disabled = !file;
  $("run-btn").textContent = state.mode === "entropy" ? "Graph entropy" : "Run analysis";

  const note = $("run-note");
  note.classList.remove("is-error");
  if (!file) {
    note.textContent = "Pick a file or sample to start.";
    return;
  }
  if (state.mode === "entropy") {
    note.textContent = `Ready: entropy graph for ${formatBytes(file.size)} (binwalk -E).`;
    return;
  }
  const opts = state.options;
  const parts = [];
  if (opts.extract) parts.push(opts.recursive ? "extract + recursive scan" : "extract");
  if (opts.carve) parts.push("carve");
  if (!parts.length) parts.push("signature scan only");
  let text = `Ready: ${parts.join(" + ")} · ${formatBytes(file.size)}`;
  if (opts.include.length) text += ` · only ${opts.include.length} signature${opts.include.length === 1 ? "" : "s"}`;
  else if (opts.exclude.length) text += ` · skipping ${opts.exclude.length} signature${opts.exclude.length === 1 ? "" : "s"}`;
  note.textContent = `${text}.`;
}

function setMode(mode) {
  if (state.running) { showToast("Wait for the current analysis to finish, or cancel it."); return; }
  state.mode = mode;
  for (const btn of document.querySelectorAll(".seg-btn")) {
    const active = btn.dataset.mode === mode;
    btn.classList.toggle("is-active", active);
    btn.setAttribute("aria-selected", String(active));
  }
  $("scan-options").hidden = mode !== "scan";
  $("entropy-options").hidden = mode !== "entropy";
  $("filters-panel").hidden = mode !== "scan";
  $("advanced-panel").hidden = mode !== "scan";
  updateRunUi();
}

/* ---------- Signature filters ---------- */

function renderChipList(container, names, kind, emptyText) {
  if (!names.length) {
    container.innerHTML = `<span class="chips-empty">${esc(emptyText)}</span>`;
    return;
  }
  container.innerHTML = names.map((name) => (
    `<span class="chip ${kind === "exclude" ? "chip-exclude" : ""}" title="${esc(name)}">${esc(name)}<button type="button" data-remove-kind="${kind}" data-remove-name="${esc(name)}" aria-label="Remove ${esc(name)}">×</button></span>`
  )).join("");
}

function renderFilters() {
  const inc = state.options.include;
  const exc = state.options.exclude;
  renderChipList($("include-chips"), inc, "include", "All signatures are searched.");
  renderChipList($("exclude-chips"), exc, "exclude", "Nothing is excluded.");
  const incBtn = $("include-add");
  const excBtn = $("exclude-add");
  incBtn.disabled = exc.length > 0;
  excBtn.disabled = inc.length > 0;
  incBtn.title = exc.length ? "Remove the excluded signatures first. Include and exclude cannot be combined." : "Choose signatures to include";
  excBtn.title = inc.length ? "Remove the included signatures first. Include and exclude cannot be combined." : "Choose signatures to exclude";
  const badge = $("filter-badge");
  const parts = [];
  if (inc.length) parts.push(`+${inc.length}`);
  if (exc.length) parts.push(`−${exc.length}`);
  badge.hidden = parts.length === 0;
  badge.textContent = parts.join(" ");
  updateRunUi();
}

function openPicker(kind) {
  if (!state.signaturesLoaded) { showToast("The signature list is still loading. Try again in a moment."); return; }
  if (kind === "include" && state.options.exclude.length) return;
  if (kind === "exclude" && state.options.include.length) return;
  state.picker.kind = kind;
  state.picker.selected = new Set(kind === "include" ? state.options.include : state.options.exclude);
  state.picker.filter = "";
  $("picker-title").textContent = kind === "include" ? "Only include signatures (-y)" : "Exclude signatures (-x)";
  $("picker-sub").textContent = kind === "include"
    ? "Binwalk searches only the signatures you tick here. Pair with -a to search inside other data."
    : "Binwalk skips the signatures you tick here.";
  $("picker-apply").textContent = kind === "include" ? "Include selected" : "Exclude selected";
  $("picker-filter").value = "";
  renderPickerList();
  openModal("modal-picker");
  $("picker-filter").focus();
}

function renderPickerList() {
  const list = $("picker-list");
  if (!state.signaturesLoaded) {
    list.innerHTML = `<div class="tab-empty" style="border:0">Loading signatures…</div>`;
    $("picker-count").textContent = "";
    return;
  }
  const query = state.picker.filter.trim().toLowerCase();
  const rows = state.signatures.filter((s) => (
    !query || s.name.toLowerCase().includes(query) || s.desc.toLowerCase().includes(query) || s.utility.toLowerCase().includes(query)
  ));
  if (!rows.length) {
    list.innerHTML = `<div class="tab-empty" style="border:0">No signatures match “${esc(state.picker.filter.trim())}”.</div>`;
  } else {
    list.innerHTML = rows.map((s) => {
      const utilityText = s.builtin ? "Built-in" : s.utility;
      const title = s.builtin ? "Built-in extractor (available in the browser)" : (s.utility.toLowerCase() === "none" ? "No extractor for this signature" : `Needs external tool: ${s.utility} (unavailable in the browser build)`);
      return `<label class="picker-row">
        <input type="checkbox" data-sig="${esc(s.name)}" ${state.picker.selected.has(s.name) ? "checked" : ""}>
        <span class="picker-text"><span class="picker-desc">${esc(s.desc)}</span><span class="picker-name">${esc(s.name)}</span></span>
        <span class="picker-util ${s.builtin ? "builtin" : ""}" title="${esc(title)}">${esc(utilityText)}</span>
      </label>`;
    }).join("");
  }
  $("picker-count").textContent = `${state.picker.selected.size} selected`;
}

function applyPicker() {
  const kind = state.picker.kind;
  if (!kind) return;
  const names = state.signatures.map((s) => s.name).filter((name) => state.picker.selected.has(name));
  if (kind === "include") state.options.include = names; else state.options.exclude = names;
  closeModal("modal-picker");
  renderFilters();
}

/* ---------- Signature browser ---------- */

function renderSignatureBrowser() {
  const tableHost = $("sig-browser-table");
  const sub = $("sig-modal-sub");
  if (!state.signaturesLoaded) {
    sub.textContent = "Loading from the browser engine…";
    tableHost.innerHTML = `<div class="tab-empty" style="border:0">Loading signatures…</div>`;
    $("sig-browser-count").textContent = "";
    return;
  }
  const builtinCount = state.signatures.filter((s) => s.builtin).length;
  sub.textContent = `${state.signatureMeta.total} signatures · ${state.signatureMeta.extractable} extractable · ${builtinCount} built-in extractors in this port`;
  const query = $("sig-browser-filter").value.trim().toLowerCase();
  const rows = state.signatures.filter((s) => (
    !query || s.name.toLowerCase().includes(query) || s.desc.toLowerCase().includes(query) || s.utility.toLowerCase().includes(query)
  ));
  $("sig-browser-count").textContent = `${rows.length} of ${state.signatures.length}`;
  if (!rows.length) {
    tableHost.innerHTML = `<div class="tab-empty" style="border:0">No signatures match that search.</div>`;
    return;
  }
  tableHost.innerHTML = `<table class="sig-table">
    <thead><tr><th>Description</th><th>Signature name</th><th>Extractor / utility</th></tr></thead>
    <tbody>${rows.map((s) => {
      let util;
      if (s.builtin) util = `<span class="badge conf-high" title="Built-in extractor; works in the browser">Built-in</span>`;
      else if (s.utility.toLowerCase() === "none") util = `<span class="badge conf-low">None</span>`;
      else util = `<span class="badge conf-low" title="External CLI tool; not available in the browser build">${esc(s.utility)} · external</span>`;
      return `<tr><td class="col-desc">${esc(s.desc)}</td><td class="col-name">${esc(s.name)}</td><td>${util}</td></tr>`;
    }).join("")}</tbody>
  </table>`;
}

/* ============================================================
 * Running the engine
 * ============================================================ */

async function runAnalysis() {
  if (state.running || !state.file) return;
  readOptionsFromUi();
  const invocation = buildGuestInvocation();
  const file = state.file;
  const startedAt = performance.now();

  state.running = true;
  state.runStartedAt = startedAt;
  state.activeTab = invocation.mode === "entropy" ? "entropy" : "signatures";
  state.jsonDisplay = { text: "", truncated: false };
  $("sig-filter").value = "";
  showRunningState(file, invocation);
  updateRunUi();

  clearInterval(state.elapsedTimer);
  state.elapsedTimer = setInterval(() => {
    const secs = (performance.now() - state.runStartedAt) / 1000;
    $("run-timer").textContent = `${secs.toFixed(1)} s`;
  }, 100);

  try {
    const inputCopy = file.bytes.slice();
    const res = await callWorker(
      { cmd: "run", args: invocation.args, dirs: invocation.dirs, files: { "input.bin": inputCopy.buffer } },
      [inputCopy.buffer]
    );
    if (res.fatal) {
      throw Object.assign(new Error(res.fatal), { detail: [res.stderr, res.stdout].filter(Boolean).join("\n") });
    }
    readOptionsFromUi();
    const result = invocation.mode === "entropy"
      ? buildEntropyResult(res, invocation, file, startedAt)
      : buildScanResult(res, invocation, file, startedAt);
    if (res.exitCode !== 0 || !result.hasExpectedOutput) {
      const detailParts = [];
      detailParts.push(`exit code: ${res.exitCode}`);
      if (res.stderr && res.stderr.trim()) detailParts.push(res.stderr.trim());
      if (res.stdout && res.stdout.trim()) detailParts.push(res.stdout.trim());
      showErrorState(`binwalk exited with code ${res.exitCode} and did not produce a complete result.`, detailParts.join("\n\n"));
      if (state.result) { /* keep the previous result in memory for retry, but show the error */ }
      return;
    }
    state.result = result;
    renderResults(result);
    showState("results");
  } catch (err) {
    if (err && err.cancelled) {
      showToast("Analysis cancelled.");
      showState(state.result ? "results" : "empty");
    } else {
      const detail = [err && err.detail, err && err.message].filter(Boolean).join("\n\n");
      showErrorState("The engine could not complete this run.", detail);
    }
  } finally {
    clearInterval(state.elapsedTimer);
    state.elapsedTimer = null;
    state.running = false;
    updateRunUi();
  }
}

function showRunningState(file, invocation) {
  $("run-file").textContent = file.name;
  $("run-timer").textContent = "0.0 s";
  let label;
  if (invocation.mode === "entropy") {
    label = "Entropy analysis (binwalk -E)";
  } else {
    const bits = [];
    if (state.options.extract) bits.push("extract -e");
    if (state.options.recursive) bits.push("recursive -M");
    if (state.options.carve) bits.push("carve -c");
    label = bits.length ? `Signature scan with ${bits.join(", ")}` : "Signature scan";
  }
  $("run-mode-label").textContent = label;
  showState("running");
}

function showState(name) {
  $("empty-state").hidden = name !== "empty";
  $("running-state").hidden = name !== "running";
  $("error-state").hidden = name !== "error";
  $("results").hidden = name !== "results";
  if (name !== "results") {
    // hide tooltips tied to result views
    $("entropy-tooltip").hidden = true;
  }
}

function showErrorState(message, detail) {
  $("error-text").textContent = message;
  const detailEl = $("error-detail");
  if (detail && detail.trim()) {
    detailEl.textContent = detail.trim();
    detailEl.hidden = false;
  } else {
    detailEl.hidden = true;
    detailEl.textContent = "";
  }
  showState("error");
}

/* ============================================================
 * Log parsing and result models
 * ============================================================ */

function parseJsonLog(text) {
  const trimmed = String(text || "").trim();
  if (!trimmed) return [];
  try {
    const parsed = JSON.parse(trimmed);
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch (_) {
    // Fallback for logs that fail strict parsing: scan for balanced top-level objects.
    const out = [];
    let depth = 0;
    let start = -1;
    let inStr = false;
    let escaped = false;
    for (let i = 0; i < trimmed.length; i += 1) {
      const ch = trimmed[i];
      if (inStr) {
        if (escaped) escaped = false;
        else if (ch === "\\") escaped = true;
        else if (ch === '"') inStr = false;
        continue;
      }
      if (ch === '"') { inStr = true; continue; }
      if (ch === "{") { if (depth === 0) start = i; depth += 1; }
      else if (ch === "}") {
        depth -= 1;
        if (depth === 0 && start >= 0) {
          try { out.push(JSON.parse(trimmed.slice(start, i + 1))); } catch (_) { /* skip */ }
          start = -1;
        }
      }
    }
    return out;
  }
}

function normalizeGuestPath(p, outDir, fileName) {
  let s = String(p || "").replace(/\\/g, "/");
  if (s === "/work/input.bin") return fileName;
  if (outDir && s.startsWith(`/work/${outDir}/`)) return s.slice(`/work/${outDir}/`.length);
  if (s.startsWith("/work/")) return s.slice("/work/".length);
  return s;
}

function classifyResultFiles(files, outDir) {
  const extracted = [];
  const carved = [];
  const copies = [];
  let logBytes = null;
  let entropyJson = null;
  let entropyPng = null;
  const prefix = outDir ? `${outDir}/` : null;
  for (const f of files || []) {
    const bytes = f.bytes instanceof Uint8Array ? f.bytes : new Uint8Array(f.bytes);
    if (f.path === "log.json") { logBytes = bytes; continue; }
    if (f.path === "entropy.json") { entropyJson = bytes; continue; }
    if (f.path === "entropy.png") { entropyPng = bytes; continue; }
    let rel = f.path;
    if (prefix && rel.startsWith(prefix)) rel = rel.slice(prefix.length);
    if (!rel || rel === "log.json" || rel === "entropy.json" || rel === "entropy.png") continue;
    const entry = { path: f.path, rel, bytes, size: bytes.length };
    if (rel === "input.bin") { copies.push({ ...entry, kind: "copy" }); continue; }
    if (/_\d+_[^/]+\.raw$/.test(rel)) carved.push({ ...entry, kind: "carved" });
    else extracted.push({ ...entry, kind: "extracted" });
  }
  return { extracted, carved, copies, logBytes, entropyJson, entropyPng };
}

function buildSignatureRows(analyses, outDir, fileName) {
  const rows = [];
  const withFindings = analyses.filter((a) => (a.file_map || []).length > 0);
  const multi = withFindings.length > 1;
  for (const a of analyses) {
    const map = a.file_map || [];
    if (!map.length) continue;
    const displayPath = normalizeGuestPath(a.file_path, outDir, fileName);
    if (multi) rows.push({ group: displayPath });
    for (const item of map) {
      const extraction = a.extractions ? a.extractions[item.id] : null;
      const extRel = extraction ? normalizeGuestPath(extraction.output_directory, outDir, fileName) : null;
      rows.push({
        file: displayPath,
        offset: Number(item.offset),
        hex: `0x${Number(item.offset).toString(16).toUpperCase()}`,
        name: item.name,
        description: item.description,
        size: item.size != null ? Number(item.size) : null,
        confidence: Number(item.confidence) || 0,
        declined: !!item.extraction_declined,
        extraction: extraction || null,
        extRel,
      });
    }
  }
  return rows;
}

function buildScanResult(res, invocation, file, startedAt) {
  const files = classifyResultFiles(res.files || [], invocation.outDir);
  const logText = files.logBytes ? dec.decode(files.logBytes) : "";
  const parsed = parseJsonLog(logText);
  const analyses = parsed
    .filter((entry) => entry && entry.Analysis)
    .map((entry) => ({ ...entry.Analysis, extractions: entry.Analysis.extractions || {} }));
  const rows = buildSignatureRows(analyses, invocation.outDir, file.name);
  const stdout = res.stdout || "";
  const stderr = res.stderr || "";
  const m = stdout.match(/Analyzed\s+(\d+)\s+files?\s+for\s+(\d+)\s+file signatures\s+\((\d+)\s+magic patterns\)\s+in\s+([\d.]+)\s+(milliseconds|seconds|ms)/);
  const engine = m
    ? { files: Number(m[1]), signatures: Number(m[2]), patterns: Number(m[3]), time: m[5].startsWith("second") ? Number(m[4]) * 1000 : Number(m[4]) }
    : null;
  const displayArgs = displayArgsFor(invocation.args, file);
  const result = {
    mode: "scan",
    file,
    outDir: invocation.outDir,
    args: invocation.args,
    displayArgs,
    exitCode: res.exitCode,
    stdout,
    stderr,
    durationMs: res.durationMs,
    totalMs: Math.round(performance.now() - startedAt),
    engine,
    files,
    logBytes: files.logBytes || new Uint8Array(),
    logText,
    parsed,
    analyses,
    rows,
    hasExpectedOutput: !!files.logBytes && parsed.length > 0,
    downloadBase: safeBaseName(file.name),
  };
  prepareJsonDisplay(result, logText, parsed);
  return result;
}

function buildEntropyResult(res, invocation, file, startedAt) {
  const files = classifyResultFiles(res.files || [], null);
  const jsonBytes = files.entropyJson || new Uint8Array();
  const jsonText = jsonBytes.length ? dec.decode(jsonBytes) : "";
  const parsed = parseJsonLog(jsonText);
  const entropyEntry = parsed.find((entry) => entry && entry.Entropy);
  const entropy = entropyEntry ? entropyEntry.Entropy : null;
  const blocks = entropy && Array.isArray(entropy.blocks) ? entropy.blocks.map((b) => ({ start: Number(b.start), end: Number(b.end), entropy: Number(b.entropy) })) : [];
  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  let uniform = blocks.length > 0;
  const firstLen = blocks.length ? blocks[0].end - blocks[0].start : 0;
  for (const b of blocks) {
    if (b.entropy < min) min = b.entropy;
    if (b.entropy > max) max = b.entropy;
    sum += b.entropy;
    if (b.end - b.start !== firstLen) uniform = false;
  }
  const entropyStats = blocks.length
    ? { min, max, mean: sum / blocks.length, blockSize: uniform ? firstLen : 0 }
    : { min: 0, max: 0, mean: 0, blockSize: 0 };
  const displayArgs = displayArgsFor(invocation.args, file);
  const result = {
    mode: "entropy",
    file,
    outDir: null,
    args: invocation.args,
    displayArgs,
    exitCode: res.exitCode,
    stdout: res.stdout || "",
    stderr: res.stderr || "",
    durationMs: res.durationMs,
    totalMs: Math.round(performance.now() - startedAt),
    engine: null,
    files,
    blocks,
    entropyStats,
    entropyJsonBytes: jsonBytes,
    parsed,
    rows: [],
    analyses: [],
    hasExpectedOutput: !!files.entropyJson && blocks.length > 0,
    downloadBase: safeBaseName(file.name),
  };
  prepareJsonDisplay(result, jsonText, parsed);
  return result;
}

function prepareJsonDisplay(result, rawText, parsed) {
  const rawLen = rawText.length;
  if (rawLen > 1500000) {
    state.jsonDisplay = { text: "", truncated: true, bytes: rawLen };
    return;
  }
  let text;
  try { text = JSON.stringify(parsed, null, 2); } catch (_) { text = rawText; }
  state.jsonDisplay = { text, truncated: false, bytes: rawLen };
}

/* ============================================================
 * Result rendering
 * ============================================================ */

function statHtml(item) {
  return `<div class="stat ${item.cls || ""}"><div class="stat-label">${esc(item.label)}</div><div class="stat-value">${item.valueHtml || esc(item.value)}</div></div>`;
}

function renderResults(result) {
  $("result-file").textContent = result.file.name;
  $("result-file").title = result.file.name;
  const meta = [];
  meta.push(`<span class="meta-item"><span class="mode-tag">${result.mode === "entropy" ? "Entropy analysis" : "Signature scan"}</span></span>`);
  meta.push(`<span class="meta-dot">·</span>`);
  meta.push(`<span class="meta-item">${esc(formatBytes(result.file.size))} · ${result.file.size.toLocaleString("en-US")} bytes</span>`);
  if (result.file.sha256) {
    meta.push(`<span class="meta-dot">·</span><span class="meta-item" title="SHA-256: ${esc(result.file.sha256)}">SHA-256 ${esc(result.file.sha256.slice(0, 12))}…</span>`);
  }
  meta.push(`<span class="meta-dot">·</span><span class="meta-item">exit code ${result.exitCode}</span>`);
  $("result-meta").innerHTML = meta.join("");

  if (result.mode === "entropy") {
    const entropyItems = [
      { label: "File size", value: formatBytes(result.file.size) },
      { label: "Entropy blocks", value: String(result.blocks.length), cls: "info" },
      { label: "Wall time", value: formatDuration(result.totalMs) },
    ];
    $("result-stats").innerHTML = entropyItems.map(statHtml).join("");
  } else {
    const sigCount = result.rows.filter((r) => !r.group).length;
    const items = [
      { label: "Files analyzed", value: result.engine ? String(result.engine.files) : String(result.analyses.length) },
      { label: "Signatures found", value: String(sigCount), cls: "info" },
      { label: "Extracted files", value: String(result.files.extracted.length), cls: "accent" },
    ];
    if (result.files.carved.length || state.options.carve) items.push({ label: "Carved blocks", value: String(result.files.carved.length) });
    items.push({ label: "Engine time", value: result.engine ? formatEngineTime(result.engine.time) : "—" });
    items.push({ label: "Wall time", value: formatDuration(result.totalMs) });
    $("result-stats").innerHTML = items.map(statHtml).join("");
  }

  renderTabs(result);
  if (result.mode === "entropy") {
    renderEntropy(result);
  } else {
    renderSignatureTable(result);
    renderExtractTree(result);
  }
  renderRawPanel(result);
  renderJsonPanel(result);

  const preferred = result.mode === "entropy" ? "entropy" : (state.activeTab || "signatures");
  switchTab(preferred, true);
}

function tabsForResult(result) {
  if (result.mode === "entropy") {
    return [
      { id: "entropy", label: "Entropy graph" },
      { id: "raw", label: "Raw output" },
      { id: "json", label: "JSON data" },
    ];
  }
  const extractedCount = result.files.extracted.length;
  const carvedCount = result.files.carved.length;
  const filesLabel = extractedCount && carvedCount
    ? "Extracted + carved"
    : carvedCount && !extractedCount ? "Carved files" : "Extracted files";
  return [
    { id: "signatures", label: "Signatures", count: result.rows.filter((r) => !r.group).length },
    { id: "extracted", label: filesLabel, count: extractedCount + carvedCount },
    { id: "raw", label: "Raw output" },
    { id: "json", label: "JSON log" },
  ];
}

function renderTabs(result) {
  const tabs = tabsForResult(result);
  $("tabs").innerHTML = tabs.map((tab) => (
    `<button type="button" class="tab-btn" role="tab" data-tab="${tab.id}" aria-selected="false">${esc(tab.label)}${tab.count != null ? `<span class="tab-count">${tab.count}</span>` : ""}</button>`
  )).join("");
}

function switchTab(tabId, initial) {
  const result = state.result;
  if (!result) return;
  const tabs = tabsForResult(result);
  if (!tabs.some((t) => t.id === tabId)) tabId = tabs[0].id;
  state.activeTab = tabId;
  for (const btn of $("tabs").querySelectorAll(".tab-btn")) {
    const active = btn.dataset.tab === tabId;
    btn.classList.toggle("is-active", active);
    btn.setAttribute("aria-selected", String(active));
  }
  for (const panel of document.querySelectorAll("#tab-panels .tab-panel")) {
    panel.hidden = panel.dataset.panel !== tabId;
  }
  if (tabId === "entropy" && result.mode === "entropy") {
    requestAnimationFrame(() => scheduleChartDraw(0));
  }
}

/* ---------- Signatures table ---------- */

function confidenceBadge(value) {
  if (value >= 250) return `<span class="badge conf-high" title="Confidence ${value} (high)">High</span>`;
  if (value >= 128) return `<span class="badge conf-medium" title="Confidence ${value} (medium)">Medium</span>`;
  return `<span class="badge conf-low" title="Confidence ${value} (low)">Low</span>`;
}

function extractionBadge(row) {
  const ext = row.extraction;
  if (ext) {
    const tool = ext.extractor || "extractor";
    if (ext.success) {
      return `<button type="button" class="badge ext-ok ext-badge" data-extract-dir="${esc(row.extRel || "")}" title="Extracted with ${esc(tool)}. Click to open the extracted files.">Extracted</button>`;
    }
    const sig = state.signatures.find((s) => s.name === row.name);
    const externalTool = sig && !sig.builtin && sig.utility.toLowerCase() !== "none" ? sig.utility : null;
    if (externalTool) {
      return `<span class="badge ext-external" title="Extraction needs the external tool ${esc(externalTool)}, which is not available in the browser build. The signature table still shows the match.">Needs ${esc(externalTool)}</span>`;
    }
    return `<span class="badge ext-failed" title="Extraction with ${esc(tool)} failed">Failed</span>`;
  }
  if (row.declined) return `<span class="badge ext-declined" title="Extractor declined this data (safety limit, for example a decompression bomb)">Declined</span>`;
  return `<span class="badge ext-none" title="${state.options.extract || state.options.carve ? "No extractor ran for this signature" : "Extraction was not requested"}">—</span>`;
}

function renderSignatureTable(result) {
  const query = $("sig-filter").value.trim().toLowerCase();
  const entries = [];
  let shown = 0;
  let pendingGroup = null;
  let groupRows = 0;
  const flushGroup = () => {
    if (pendingGroup && groupRows > 0) entries.push(`<tr class="file-group-row"><td colspan="6"><span class="group-arrow">↳</span>${esc(pendingGroup)}</td></tr>`);
    pendingGroup = null;
    groupRows = 0;
  };
  for (const row of result.rows) {
    if (row.group) {
      flushGroup();
      pendingGroup = row.group;
      groupRows = 0;
      continue;
    }
    const haystack = `${row.name} ${row.description} ${row.hex} ${row.offset} ${row.file}`.toLowerCase();
    if (query && !haystack.includes(query)) continue;
    if (pendingGroup && groupRows === 0) {
      entries.push(`<tr class="file-group-row"><td colspan="6"><span class="group-arrow">↳</span>${esc(pendingGroup)}</td></tr>`);
    }
    if (pendingGroup) groupRows += 1;
    shown += 1;
    entries.push(`<tr>
      <td class="col-offset"><div class="offset-dec">${row.offset.toLocaleString("en-US")}</div><div class="offset-hex">${esc(row.hex)}</div></td>
      <td class="col-name">${esc(row.name)}</td>
      <td class="col-desc">${esc(row.description)}</td>
      <td class="col-size" title="${row.size != null ? `${row.size.toLocaleString("en-US")} bytes` : ""}">${row.size != null ? esc(formatBytes(row.size)) : "—"}</td>
      <td class="col-conf">${confidenceBadge(row.confidence)}</td>
      <td class="col-extract">${extractionBadge(row)}</td>
    </tr>`);
  }
  flushGroup();
  const total = result.rows.filter((r) => !r.group).length;
  $("sig-count-label").textContent = query ? `${shown} of ${total} shown` : `${total} signature${total === 1 ? "" : "s"}`;
  if (!total) {
    $("sig-table-wrap").innerHTML = `<div class="tab-empty" style="border:0;border-radius:0">No file signatures matched. Try turning on <strong>Search every offset (-a)</strong>, widening the signature filters, or checking that the data is not compressed or encrypted.</div>`;
    return;
  }
  if (!shown) {
    $("sig-table-wrap").innerHTML = `<div class="tab-empty" style="border:0;border-radius:0">No results match “${esc($("sig-filter").value.trim())}”.</div>`;
    return;
  }
  $("sig-table-wrap").innerHTML = `<table class="sig-table">
    <thead><tr>
      <th>Offset</th><th>Signature</th><th>Description</th>
      <th class="num">Size</th><th>Confidence</th><th>Extraction</th>
    </tr></thead>
    <tbody>${entries.join("")}</tbody>
  </table>`;
}

/* ---------- Extracted files tree ---------- */

function renderExtractTree(result) {
  const host = $("extract-tree");
  const items = [...result.files.extracted, ...result.files.carved, ...result.files.copies];
  result.treeFiles = [];
  if (!items.length) {
    const freeText = result.outDir ? result.outDir : "extractions";
    $("extract-summary").textContent = "No extracted or carved files";
    host.innerHTML = `<div class="tree-empty">No files were extracted. Turn on <strong>Extract (-e)</strong> to unpack recognised formats, or <strong>Carve (-c)</strong> to write raw blocks, then run again.<br>Extraction folder: <code>${esc(freeText)}/</code></div>`;
    return;
  }
  items.sort((a, b) => a.rel.localeCompare(b.rel));
  const root = { name: "", dirs: new Map(), files: [] };
  for (const item of items) {
    const parts = item.rel.split("/").filter(Boolean);
    if (!parts.length) continue;
    let node = root;
    for (let i = 0; i < parts.length - 1; i += 1) {
      const seg = parts[i];
      if (!node.dirs.has(seg)) node.dirs.set(seg, { name: seg, dirs: new Map(), files: [] });
      node = node.dirs.get(seg);
    }
    const entry = { ...item, displayName: parts[parts.length - 1], index: result.treeFiles.length };
    result.treeFiles.push(entry);
    node.files.push(entry);
  }

  const hasRealContent = (node) => node.files.some((f) => f.kind !== "copy") || [...node.dirs.values()].some(hasRealContent);
  const fileSvg = `<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5Zm0 0v5h5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const renderNode = (node) => {
    const dirsHtml = [...node.dirs.values()].map((dir) => (
      `<details class="tree-folder" ${hasRealContent(dir) ? "open" : ""}><summary><span>${esc(dir.name)}/</span></summary><div class="tree-children">${renderNode(dir)}</div></details>`
    )).join("");
    const filesHtml = node.files.map((f) => {
      const kindLabel = f.kind === "extracted" ? "Extracted" : f.kind === "carved" ? "Carved" : "Copy";
      const kindTitle = f.kind === "extracted"
        ? "File produced by a binwalk extractor"
        : f.kind === "carved"
          ? "Raw data block written by binwalk -c"
          : "Convenience copy of the input file that binwalk places in the extraction folder";
      return `<div class="tree-row" data-file-index="${f.index}">
        <span class="tree-file-icon" title="${esc(kindTitle)}">${fileSvg}</span>
        <button type="button" class="tree-name" data-preview-index="${f.index}" title="Preview ${esc(f.rel)}">${esc(f.displayName)}</button>
        <span class="tree-kind kind-${f.kind}" title="${esc(kindTitle)}">${kindLabel}</span>
        <span class="tree-size" title="${f.size.toLocaleString("en-US")} bytes">${esc(formatBytes(f.size))}</span>
        <button type="button" class="btn btn-small tree-download" data-download-index="${f.index}">Download</button>
      </div>`;
    }).join("");
    return dirsHtml + filesHtml;
  };

  const extractedBytes = result.files.extracted.reduce((sum, f) => sum + f.size, 0);
  const carvedBytes = result.files.carved.reduce((sum, f) => sum + f.size, 0);
  const parts = [];
  parts.push(`${result.files.extracted.length} extracted (${formatBytes(extractedBytes)})`);
  if (result.files.carved.length) parts.push(`${result.files.carved.length} carved (${formatBytes(carvedBytes)})`);
  if (result.files.copies.length) parts.push(`1 input copy`);
  $("extract-summary").textContent = `${parts.join(" · ")}${result.outDir ? ` · folder ${result.outDir}/` : ""}`;
  host.innerHTML = renderNode(root) || `<div class="tree-empty">No files to show.</div>`;
}

function openPreview(file) {
  if (!file) return;
  state.previewFile = file;
  $("preview-title").textContent = file.rel.split("/").pop();
  const kindLabel = file.kind === "extracted" ? "Extracted file" : file.kind === "carved" ? "Carved block" : "Convenience copy of input";
  $("preview-sub").textContent = `${kindLabel} · ${formatBytes(file.size)} · ${file.rel}`;
  const body = $("preview-body");
  body.innerHTML = "";
  if (state.previewObjectUrl) { URL.revokeObjectURL(state.previewObjectUrl); state.previewObjectUrl = null; }
  const bytes = file.bytes;
  let note = "";
  const imageMime = detectImageMime(bytes);
  if (imageMime && bytes.length <= 8 * 1024 * 1024) {
    state.previewObjectUrl = URL.createObjectURL(new Blob([bytes], { type: imageMime }));
    const img = document.createElement("img");
    img.src = state.previewObjectUrl;
    img.alt = file.rel;
    body.appendChild(img);
    note = `Image preview · ${imageMime}`;
  } else if (bytes.length <= 256 * 1024 && isProbablyText(bytes)) {
    const pre = document.createElement("pre");
    pre.textContent = dec.decode(bytes);
    body.appendChild(pre);
    note = "Text preview · UTF-8";
  } else {
    const hex = document.createElement("div");
    hex.className = "hex-view";
    hex.innerHTML = hexDumpHtml(bytes, 1024);
    body.appendChild(hex);
    note = bytes.length > 1024 ? `Hex preview · first 1,024 of ${formatBytes(bytes.length)}` : "Hex preview";
  }
  $("preview-note").textContent = note;
  openModal("modal-preview");
}

function detectImageMime(bytes) {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 6 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return "image/gif";
  if (bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return "image/webp";
  if (bytes.length >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4d) return "image/bmp";
  return null;
}

function isProbablyText(bytes) {
  if (!bytes.length) return true;
  const sample = bytes.subarray(0, Math.min(bytes.length, 8192));
  let printable = 0;
  for (let i = 0; i < sample.length; i += 1) {
    const b = sample[i];
    if (b === 0) return false;
    if (b === 9 || b === 10 || b === 13 || (b >= 32 && b <= 126) || b >= 128) printable += 1;
  }
  return printable / sample.length >= 0.9;
}

function hexDumpHtml(bytes, limit) {
  const len = Math.min(bytes.length, limit);
  let out = "";
  for (let off = 0; off < len; off += 16) {
    const row = bytes.subarray(off, Math.min(len, off + 16));
    const hex = Array.from(row, (b) => b.toString(16).padStart(2, "0")).join(" ").padEnd(47, " ");
    let ascii = "";
    for (const b of row) ascii += b >= 32 && b <= 126 ? String.fromCharCode(b) : ".";
    out += `<span class="hex-addr">${off.toString(16).padStart(8, "0")}</span>  <span class="hex-bytes">${hex}</span>  <span class="hex-ascii">${esc(ascii)}</span>\n`;
  }
  return out;
}

/* ---------- Raw output & JSON panels ---------- */

function rawTextOf(result) {
  let text = result.stdout || "";
  if ((result.stderr || "").trim()) {
    if (text && !text.endsWith("\n")) text += "\n";
    text += result.stderr;
  }
  return text;
}

function renderRawPanel(result) {
  const stdout = (result.stdout || "").trimEnd();
  const stderr = (result.stderr || "").trimEnd();
  let html = `<span class="term-label">stdout</span>\n${stdout ? esc(stdout) : '<span class="term-placeholder">(no stdout output)</span>'}`;
  if (stderr) html += `\n<span class="term-label">stderr</span>\n<span class="term-stderr">${esc(stderr)}</span>`;
  html += `\n<span class="term-exit ${result.exitCode ? "is-bad" : ""}">exit code ${result.exitCode} · wall ${formatDuration(result.totalMs)}${result.engine ? ` · engine ${formatEngineTime(result.engine.time)}` : ""}\n$ binwalk ${esc(result.displayArgs)}</span>`;
  $("raw-output").innerHTML = html;
  $("raw-meta").textContent = `binwalk ${result.displayArgs}`;
}

function renderJsonPanel(result) {
  const display = state.jsonDisplay;
  const host = $("json-output");
  if (display.truncated) {
    host.textContent = `The log is too large to preview here (${formatBytes(display.bytes)}). Use "Download JSON" in the repo bundle instead.`;
  } else {
    host.textContent = display.text || "(empty)";
  }
  const records = result.mode === "entropy" ? `${result.blocks.length} entropy blocks` : `${result.analyses.length} analysis record${result.analyses.length === 1 ? "" : "s"}`;
  $("json-meta").textContent = `${records} · ${formatBytes(display.bytes || 0)}`;
}

/* ---------- Entropy panel & chart ---------- */

function renderEntropy(result) {
  const blocks = result.blocks || [];
  const empty = $("entropy-empty");
  const view = $("entropy-view");
  if (!blocks.length) {
    empty.hidden = false;
    view.hidden = true;
    empty.innerHTML = "No entropy blocks were returned for this file.";
    return;
  }
  empty.hidden = true;
  view.hidden = false;
  const stats = result.entropyStats;
  const items = [
    { label: "Min entropy", value: stats.min.toFixed(2), cls: "info" },
    { label: "Max entropy", value: stats.max.toFixed(2), cls: "warn" },
    { label: "Mean entropy", value: stats.mean.toFixed(2), cls: "accent" },
    { label: "Blocks", value: String(blocks.length) },
    { label: "Block size", value: stats.blockSize ? `${stats.blockSize} B` : "variable" },
    { label: "PNG (binwalk -p)", value: result.files.entropyPng ? formatBytes(result.files.entropyPng.length) : "—" },
  ];
  $("entropy-stats").innerHTML = items.map(statHtml).join("");
  const img = $("entropy-png-preview");
  if (state.entropyPngUrl) { URL.revokeObjectURL(state.entropyPngUrl); state.entropyPngUrl = null; }
  if (result.files.entropyPng) {
    state.entropyPngUrl = URL.createObjectURL(new Blob([result.files.entropyPng], { type: "image/png" }));
    img.src = state.entropyPngUrl;
    img.hidden = false;
  } else {
    img.removeAttribute("src");
    img.hidden = true;
  }
  chart.hover = -1;
  $("entropy-tooltip").hidden = true;
}

function formatAxisOffset(v) {
  if (v === 0) return "0";
  if (v >= 1024 * 1024) return `${(v / (1024 * 1024)).toFixed(v >= 10 * 1024 * 1024 ? 0 : 2)} MB`;
  if (v >= 1024) return `${(v / 1024).toFixed(v >= 10 * 1024 ? 0 : 1)} KB`;
  return String(Math.round(v));
}

function scheduleChartDraw(delayRaf = 1) {
  if (chart.raf) return;
  const run = () => { chart.raf = 0; drawEntropyChart(); };
  if (delayRaf) chart.raf = requestAnimationFrame(run);
  else run();
}

function drawEntropyChart() {
  const result = state.result;
  if (!result || result.mode !== "entropy" || state.activeTab !== "entropy") return;
  const wrap = $("chart-wrap");
  const canvas = $("entropy-canvas");
  const rect = wrap.getBoundingClientRect();
  if (rect.width < 30 || rect.height < 30) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const W = Math.max(260, Math.floor(rect.width));
  const H = Math.max(160, Math.floor(rect.height));
  if (canvas.width !== Math.floor(W * dpr) || canvas.height !== Math.floor(H * dpr)) {
    canvas.width = Math.floor(W * dpr);
    canvas.height = Math.floor(H * dpr);
  }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);

  const blocks = result.blocks;
  if (!blocks.length) return;
  const padL = 46;
  const padR = 14;
  const padT = 16;
  const padB = 34;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  if (plotW < 40 || plotH < 40) return;
  const lastEnd = blocks[blocks.length - 1].end || blocks[blocks.length - 1].start || 1;
  const fileSize = Math.max(1, result.file.size, lastEnd);
  const xOf = (offset) => padL + (Math.max(0, Math.min(fileSize, offset)) / fileSize) * plotW;
  const yOf = (entropy) => padT + (1 - Math.max(0, Math.min(8, entropy)) / 8) * plotH;
  const font = '10px "Segoe UI", system-ui, -apple-system, sans-serif';

  // plot background
  ctx.fillStyle = "rgba(8, 17, 32, 0.75)";
  ctx.beginPath();
  ctx.roundRect ? ctx.roundRect(padL, padT, plotW, plotH, 7) : ctx.rect(padL, padT, plotW, plotH);
  ctx.fill();

  // horizontal grid + y labels
  ctx.font = font;
  ctx.textBaseline = "middle";
  ctx.textAlign = "right";
  for (let e = 0; e <= 8; e += 2) {
    const y = Math.round(yOf(e)) + 0.5;
    ctx.strokeStyle = e === 0 ? "rgba(148,163,184,0.3)" : "rgba(148,163,184,0.13)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(padL + plotW, y);
    ctx.stroke();
    ctx.fillStyle = "#8fa3bf";
    ctx.fillText(String(e), padL - 8, y);
  }
  // vertical grid + x labels
  const xTicks = 4;
  ctx.textBaseline = "top";
  for (let i = 0; i <= xTicks; i += 1) {
    const value = (fileSize * i) / xTicks;
    const x = Math.round(padL + (plotW * i) / xTicks) + 0.5;
    ctx.strokeStyle = "rgba(148,163,184,0.1)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, padT);
    ctx.lineTo(x, padT + plotH);
    ctx.stroke();
    ctx.fillStyle = "#8fa3bf";
    if (i === 0) { ctx.textAlign = "left"; ctx.fillText(formatAxisOffset(0), padL, padT + plotH + 7); }
    else if (i === xTicks) { ctx.textAlign = "right"; ctx.fillText(formatAxisOffset(value), padL + plotW, padT + plotH + 7); }
    else { ctx.textAlign = "center"; ctx.fillText(formatAxisOffset(value), x, padT + plotH + 7); }
  }
  // axis captions
  ctx.fillStyle = "#64748b";
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillText("entropy · bits/byte", padL, 2);
  ctx.textAlign = "right";
  ctx.fillText("file offset", padL + plotW, padT + plotH + 21);

  // sampled points
  const MAX_POINTS = 2400;
  const stride = Math.max(1, Math.ceil(blocks.length / MAX_POINTS));
  const points = [];
  for (let i = 0; i < blocks.length; i += stride) {
    const b = blocks[i];
    points.push([xOf((b.start + b.end) / 2), yOf(b.entropy)]);
  }
  if (stride > 1) {
    const b = blocks[blocks.length - 1];
    points.push([xOf((b.start + b.end) / 2), yOf(b.entropy)]);
  }
  if (!points.length) return;

  // area fill
  const grad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
  grad.addColorStop(0, "rgba(34, 211, 238, 0.30)");
  grad.addColorStop(0.6, "rgba(34, 211, 238, 0.08)");
  grad.addColorStop(1, "rgba(34, 211, 238, 0.01)");
  ctx.save();
  ctx.beginPath();
  ctx.rect(padL, padT, plotW, plotH);
  ctx.clip();
  ctx.beginPath();
  ctx.moveTo(points[0][0], padT + plotH);
  for (const [px, py] of points) ctx.lineTo(px, py);
  ctx.lineTo(points[points.length - 1][0], padT + plotH);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();

  // line
  const stroke = ctx.createLinearGradient(padL, 0, padL + plotW, 0);
  stroke.addColorStop(0, "#22d3ee");
  stroke.addColorStop(1, "#34d399");
  ctx.beginPath();
  points.forEach(([px, py], idx) => { if (idx === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py); });
  ctx.lineWidth = 1.7;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.strokeStyle = stroke;
  ctx.stroke();

  // hover marker
  if (chart.hover >= 0 && chart.hover < blocks.length) {
    const b = blocks[chart.hover];
    const hx = xOf((b.start + b.end) / 2);
    const hy = yOf(b.entropy);
    ctx.strokeStyle = "rgba(34, 211, 238, 0.45)";
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(hx, padT);
    ctx.lineTo(hx, padT + plotH);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(hx, hy, 4, 0, Math.PI * 2);
    ctx.fillStyle = "#22d3ee";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#06131f";
    ctx.stroke();
  }
  ctx.restore();
}

function findBlockAt(blocks, offset) {
  if (!blocks.length) return -1;
  let lo = 0;
  let hi = blocks.length - 1;
  let best = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const b = blocks[mid];
    if (offset >= b.start && offset < b.end) return mid;
    if (offset < b.start) hi = mid - 1;
    else { best = mid; lo = mid + 1; }
  }
  if (best < 0) best = 0;
  return Math.min(best, blocks.length - 1);
}

function onChartMove(ev) {
  const result = state.result;
  if (!result || result.mode !== "entropy" || !result.blocks.length) return;
  const canvas = $("entropy-canvas");
  const rect = canvas.getBoundingClientRect();
  const x = ev.clientX - rect.left;
  const y = ev.clientY - rect.top;
  const padL = 46;
  const padR = 14;
  const padT = 16;
  const padB = 34;
  const plotW = rect.width - padL - padR;
  const plotH = rect.height - padT - padB;
  const tip = $("entropy-tooltip");
  if (x < padL || x > padL + plotW || y < padT || y > padT + plotH) {
    tip.hidden = true;
    if (chart.hover !== -1) { chart.hover = -1; scheduleChartDraw(); }
    return;
  }
  const frac = (x - padL) / plotW;
  const offset = Math.max(0, Math.min(result.file.size - 1, Math.floor(frac * result.file.size)));
  const idx = findBlockAt(result.blocks, offset);
  if (idx < 0) return;
  const b = result.blocks[idx];
  chart.hover = idx;
  tip.innerHTML = `<div><b>${b.entropy.toFixed(4)}</b> bits/byte</div><div>offset ${b.start.toLocaleString("en-US")} · 0x${b.start.toString(16).toUpperCase()}</div><div>block ${b.start.toLocaleString("en-US")} – ${b.end.toLocaleString("en-US")} · ${b.end - b.start} B</div>`;
  tip.hidden = false;
  const tw = tip.offsetWidth;
  const th = tip.offsetHeight;
  let left = x + 14;
  if (left + tw > rect.width - 6) left = x - tw - 14;
  left = Math.max(6, Math.min(rect.width - tw - 6, left));
  const top = Math.max(6, Math.min(rect.height - th - 6, y - th - 12));
  tip.style.left = `${left}px`;
  tip.style.top = `${top}px`;
  scheduleChartDraw();
}

function onChartLeave() {
  $("entropy-tooltip").hidden = true;
  if (chart.hover !== -1) { chart.hover = -1; scheduleChartDraw(); }
}

/* ============================================================
 * Downloads: ZIP bundle, JSON, PNG, preview
 * ============================================================ */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function buildZip(entries) {
  const now = new Date();
  const time = ((now.getHours() & 31) << 11) | ((now.getMinutes() & 63) << 5) | ((now.getSeconds() >> 1) & 31);
  const date = (((Math.max(1980, now.getFullYear()) - 1980) & 127) << 9) | (((now.getMonth() + 1) & 15) << 5) | (now.getDate() & 31);
  const chunks = [];
  const central = [];
  let offset = 0;
  for (const entry of entries) {
    const nameBytes = enc.encode(entry.name);
    const data = entry.bytes;
    const crc = crc32(data);
    const size = data.length;
    const local = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 0, true);
    lv.setUint16(10, time, true);
    lv.setUint16(12, date, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    local.set(nameBytes, 30);
    chunks.push(local, data);

    const cd = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cd.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, time, true);
    cv.setUint16(14, date, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    cd.set(nameBytes, 46);
    central.push(cd);
    offset += local.length + size;
  }
  const centralSize = central.reduce((sum, c) => sum + c.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);
  return new Blob([...chunks, ...central, eocd], { type: "application/zip" });
}

function buildReportText(result) {
  const lines = [];
  lines.push(`binwalk ${result.displayArgs}`);
  lines.push(`file: ${result.file.name}`);
  lines.push(`size: ${result.file.size} bytes`);
  lines.push(`sha256: ${result.file.sha256 || "unavailable"}`);
  lines.push(`mode: ${result.mode === "entropy" ? "entropy analysis" : "signature scan"}`);
  lines.push(`exit code: ${result.exitCode}`);
  lines.push(`wall time: ${result.totalMs} ms (worker ${result.durationMs} ms)`);
  if (result.engine) lines.push(`engine: ${result.engine.files} files, ${result.engine.signatures} signatures (${result.engine.patterns} magic patterns), ${formatEngineTime(result.engine.time)}`);
  lines.push("");
  lines.push("===== stdout =====");
  lines.push((result.stdout || "").trimEnd());
  lines.push("");
  lines.push("===== stderr =====");
  lines.push((result.stderr || "").trimEnd());
  lines.push("");
  lines.push("===== files =====");
  if (result.mode === "entropy") {
    lines.push(result.files.entropyJson ? `entropy.json (${result.files.entropyJson.length} bytes)` : "entropy.json (not produced)");
    lines.push(result.files.entropyPng ? `entropy.png (${result.files.entropyPng.length} bytes)` : "entropy.png (not produced)");
  } else {
    for (const f of [...result.files.extracted, ...result.files.carved]) lines.push(`${f.rel} (${f.size} bytes, ${f.kind})`);
    for (const f of result.files.copies) lines.push(`${f.rel} (${f.size} bytes, copy of input)`);
    if (!result.files.extracted.length && !result.files.carved.length) lines.push("(no extracted or carved files)");
  }
  return `${lines.join("\n")}\n`;
}

function downloadZipBundle() {
  const result = state.result;
  if (!result) return;
  try {
    const entries = [];
    entries.push({ name: "report.txt", bytes: enc.encode(buildReportText(result)) });
    if (result.mode === "scan") {
      entries.push({ name: "log.json", bytes: result.logBytes });
    } else if (result.files.entropyJson) {
      entries.push({ name: "entropy.json", bytes: result.files.entropyJson });
    }
    if (result.files.entropyPng) entries.push({ name: "entropy.png", bytes: result.files.entropyPng });
    if (result.mode === "scan") {
      const prefix = result.outDir ? `${result.outDir}/` : "";
      for (const f of [...result.files.extracted, ...result.files.carved]) {
        entries.push({ name: prefix + f.rel, bytes: f.bytes });
      }
    }
    const zip = buildZip(entries);
    downloadBlob(`${result.downloadBase}.binwalk.zip`, zip);
    showToast("ZIP bundle prepared for download.");
  } catch (err) {
    showToast(`Could not build the ZIP bundle: ${err.message}`);
  }
}

function downloadJsonLog() {
  const result = state.result;
  if (!result) return;
  if (result.mode === "entropy") {
    if (!result.files.entropyJson) { showToast("No entropy JSON was produced."); return; }
    downloadBytes(`${result.downloadBase}.entropy.json`, result.files.entropyJson, "application/json");
  } else {
    downloadBytes(`${result.downloadBase}.binwalk.log.json`, result.logBytes, "application/json");
  }
}

function downloadEntropyPng() {
  const result = state.result;
  if (!result || result.mode !== "entropy" || !result.files.entropyPng) { showToast("No PNG was produced."); return; }
  downloadBytes(`${result.downloadBase}.entropy.png`, result.files.entropyPng, "image/png");
}

/* ============================================================
 * Modals
 * ============================================================ */

const MODAL_IDS = ["modal-picker", "modal-signatures", "modal-about", "modal-preview"];

function openModal(id) {
  $(id).hidden = false;
}

function closeModal(id) {
  $(id).hidden = true;
  if (id === "modal-preview") {
    if (state.previewObjectUrl) { URL.revokeObjectURL(state.previewObjectUrl); state.previewObjectUrl = null; }
    state.previewFile = null;
    $("preview-body").innerHTML = "";
  }
  if (id === "modal-signatures") {
    $("sig-browser-filter").value = "";
  }
}

function closeTopModal() {
  for (let i = MODAL_IDS.length - 1; i >= 0; i -= 1) {
    const id = MODAL_IDS[i];
    if (!$(id).hidden) { closeModal(id); return true; }
  }
  return false;
}

/* ============================================================
 * Event wiring
 * ============================================================ */

function renderSamples() {
  const visible = state.samplesExpanded ? SAMPLES : SAMPLES.filter((s) => s.feature || s.core);
  $("sample-list").innerHTML = visible.map((s) => (
    `<button type="button" class="sample-btn ${s.feature ? "sample-feature" : ""}" data-sample="${esc(s.id)}" title="Load ${esc(s.file)} from the bundled upstream test inputs">
      <span class="sample-name">${esc(s.label)}</span><span class="sample-size">${esc(s.size)}</span>
    </button>`
  )).join("");
  const hiddenCount = SAMPLES.length - visible.length;
  const more = $("sample-more");
  if (state.samplesExpanded) more.textContent = "Show fewer samples";
  else more.textContent = `Show ${hiddenCount} more sample${hiddenCount === 1 ? "" : "s"}`;
  more.hidden = hiddenCount === 0 && !state.samplesExpanded;
}

function wireEvents() {
  // File selection
  $("dropzone").addEventListener("click", () => $("file-input").click());
  $("dropzone").addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); $("file-input").click(); }
  });
  $("file-input").addEventListener("change", (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (file) handleFile(file);
  });
  $("file-remove").addEventListener("click", () => {
    if (state.running) { showToast("Wait for the current analysis to finish, or cancel it."); return; }
    setFile(null);
  });

  // Samples
  $("sample-list").addEventListener("click", (e) => {
    const btn = e.target.closest(".sample-btn");
    if (!btn || btn.disabled) return;
    const sample = SAMPLES.find((s) => s.id === btn.dataset.sample);
    if (sample) loadSample(sample);
  });
  $("sample-more").addEventListener("click", () => {
    state.samplesExpanded = !state.samplesExpanded;
    renderSamples();
    markActiveSample();
  });

  // Drag and drop anywhere
  const hasFiles = (e) => e.dataTransfer && Array.from(e.dataTransfer.types || []).includes("Files");
  window.addEventListener("dragenter", (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    state.dragDepth += 1;
    $("drag-overlay").hidden = false;
  });
  window.addEventListener("dragover", (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  });
  window.addEventListener("dragleave", (e) => {
    if (!hasFiles(e)) return;
    state.dragDepth = Math.max(0, state.dragDepth - 1);
    if (state.dragDepth === 0) $("drag-overlay").hidden = true;
  });
  window.addEventListener("drop", (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    state.dragDepth = 0;
    $("drag-overlay").hidden = true;
    const files = e.dataTransfer.files;
    if (!files || !files.length) return;
    if (files.length > 1) showToast("Multiple files were dropped. Analyzing the first one.");
    handleFile(files[0]);
  });

  // Mode switch
  for (const btn of document.querySelectorAll(".seg-btn")) {
    btn.addEventListener("click", () => setMode(btn.dataset.mode));
  }

  // Scan options
  for (const id of ["opt-extract", "opt-recursive", "opt-carve", "opt-search-all", "opt-verbose", "opt-quiet"]) {
    $(id).addEventListener("change", () => { readOptionsFromUi(); updateRunUi(); });
  }
  $("opt-outdir").addEventListener("input", () => { readOptionsFromUi(); updateRunUi(); });
  $("opt-outdir").addEventListener("blur", () => {
    readOptionsFromUi();
    $("opt-outdir").value = state.options.outDir;
    $("opt-outdir").classList.remove("is-invalid");
    updateRunUi();
  });
  $("opt-outdir").addEventListener("keydown", (e) => { if (e.key === "Enter") $("opt-outdir").blur(); });

  // Signature filters
  $("include-add").addEventListener("click", () => openPicker("include"));
  $("exclude-add").addEventListener("click", () => openPicker("exclude"));
  for (const containerId of ["include-chips", "exclude-chips"]) {
    $(containerId).addEventListener("click", (e) => {
      const btn = e.target.closest("[data-remove-kind]");
      if (!btn) return;
      const kind = btn.dataset.removeKind;
      const name = btn.dataset.removeName;
      if (kind === "include") state.options.include = state.options.include.filter((n) => n !== name);
      else state.options.exclude = state.options.exclude.filter((n) => n !== name);
      renderFilters();
    });
  }
  $("picker-filter").addEventListener("input", () => { state.picker.filter = $("picker-filter").value; renderPickerList(); });
  $("picker-list").addEventListener("change", (e) => {
    const box = e.target.closest("input[data-sig]");
    if (!box) return;
    if (box.checked) state.picker.selected.add(box.dataset.sig);
    else state.picker.selected.delete(box.dataset.sig);
    $("picker-count").textContent = `${state.picker.selected.size} selected`;
  });
  $("picker-clear").addEventListener("click", () => {
    state.picker.selected.clear();
    renderPickerList();
  });
  $("picker-apply").addEventListener("click", applyPicker);

  // Run / cancel
  $("run-btn").addEventListener("click", runAnalysis);
  $("cancel-btn").addEventListener("click", () => {
    if (!state.running) return;
    $("cancel-btn").disabled = true;
    cancelWorker();
  });

  // Results header actions
  $("btn-copy-cmd").addEventListener("click", () => {
    if (state.result) copyText(`binwalk ${state.result.displayArgs}`, "Command copied to clipboard.");
  });
  $("btn-download-zip").addEventListener("click", downloadZipBundle);
  $("btn-extract-zip").addEventListener("click", downloadZipBundle);

  // Tabs
  $("tabs").addEventListener("click", (e) => {
    const btn = e.target.closest(".tab-btn");
    if (!btn) return;
    switchTab(btn.dataset.tab);
  });

  // Signature filter + table listeners
  $("sig-filter").addEventListener("input", () => { if (state.result && state.result.mode === "scan") renderSignatureTable(state.result); });
  $("sig-table-wrap").addEventListener("click", (e) => {
    const badge = e.target.closest("[data-extract-dir]");
    if (!badge || !state.result) return;
    switchTab("extracted");
    const dir = badge.dataset.extractDir;
    for (const folder of $("extract-tree").querySelectorAll(".tree-folder")) {
      if (dir && folder.querySelector("summary") && dir.endsWith(folder.querySelector("summary").textContent.replace(/\/$/, ""))) folder.open = true;
    }
  });

  // Extracted tree listeners
  $("extract-tree").addEventListener("click", (e) => {
    const prev = e.target.closest("[data-preview-index]");
    if (prev && state.result && state.result.treeFiles) {
      openPreview(state.result.treeFiles[Number(prev.dataset.previewIndex)]);
      return;
    }
    const dl = e.target.closest("[data-download-index]");
    if (dl && state.result && state.result.treeFiles) {
      const file = state.result.treeFiles[Number(dl.dataset.downloadIndex)];
      if (!file) return;
      downloadBytes(file.rel.split("/").pop(), file.bytes, mimeForExtension(file.rel));
      showToast(`Downloading ${file.rel.split("/").pop()} (${formatBytes(file.size)}).`);
    }
  });

  // Raw / JSON actions
  $("btn-copy-raw").addEventListener("click", () => {
    if (state.result) copyText(rawTextOf(state.result), "Raw output copied.");
  });
  $("btn-copy-json").addEventListener("click", () => {
    if (!state.result) return;
    copyText(state.jsonDisplay.truncated ? rawTextOfJson(state.result) : state.jsonDisplay.text, "JSON copied.");
  });
  $("btn-download-json").addEventListener("click", downloadJsonLog);

  // Entropy actions + hover
  $("btn-entropy-png").addEventListener("click", downloadEntropyPng);
  $("btn-entropy-json").addEventListener("click", () => {
    const result = state.result;
    if (!result || result.mode !== "entropy" || !result.files.entropyJson) { showToast("No entropy JSON was produced."); return; }
    downloadBytes(`${result.downloadBase}.entropy.json`, result.files.entropyJson, "application/json");
  });
  $("entropy-canvas").addEventListener("mousemove", onChartMove);
  $("entropy-canvas").addEventListener("mouseleave", onChartLeave);

  // Topbar
  $("btn-signatures").addEventListener("click", () => {
    renderSignatureBrowser();
    openModal("modal-signatures");
    $("sig-browser-filter").focus();
  });
  $("btn-about").addEventListener("click", () => openModal("modal-about"));
  $("sig-browser-filter").addEventListener("input", renderSignatureBrowser);

  // Modals: close buttons, backdrop, Escape
  document.addEventListener("click", (e) => {
    const closeBtn = e.target.closest("[data-close]");
    if (closeBtn) { closeModal(closeBtn.dataset.close); return; }
    if (e.target.classList && e.target.classList.contains("modal")) closeModal(e.target.id);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (!closeTopModal()) $("drag-overlay").hidden = true;
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      if (!state.running && state.file) runAnalysis();
    }
  });

  // Preview modal download
  $("preview-download").addEventListener("click", () => {
    const file = state.previewFile;
    if (!file) return;
    downloadBytes(file.rel.split("/").pop(), file.bytes, mimeForExtension(file.rel));
  });

  // Chart observer for responsive redraws
  if (typeof ResizeObserver !== "undefined") {
    chart.observer = new ResizeObserver(() => {
      if (state.result && state.result.mode === "entropy" && state.activeTab === "entropy") scheduleChartDraw();
    });
    chart.observer.observe($("chart-wrap"));
  }
  window.addEventListener("resize", () => {
    if (state.result && state.result.mode === "entropy" && state.activeTab === "entropy") scheduleChartDraw();
  });
}

function rawTextOfJson(result) {
  if (result.mode === "entropy") return result.files && result.files.entropyJson ? dec.decode(result.files.entropyJson) : "";
  return result.logText || "";
}

/* ============================================================
 * Boot
 * ============================================================ */

function init() {
  renderSamples();
  renderFilters();
  wireEvents();
  syncInitialUi();
  updateRunUi();
  loadSignatureList();
}

function syncInitialUi() {
  readOptionsFromUi();
  $("opt-recursive").disabled = !$("opt-extract").checked;
  $("recursive-option").classList.toggle("is-disabled", !$("opt-extract").checked);
  setMode("scan");
  renderFileCard();
  renderFilters();
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
else init();
