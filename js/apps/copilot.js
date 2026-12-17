// Copilot — optional AI companion with installable local models, agent.md memory
// and deep tool access to apps, files, Terminal, settings and GitHub branch apps.
import { G } from '../data.js';
import { state, setSetting, getKv, setKv } from '../state.js';
import { esc, fmtDateTime, formatBytes } from '../util.js';
import { showToast } from '../ui.js';
import * as WM from '../wm.js';
import * as VFS from '../vfs.js';
import {
  MODELS, RAM_OPTIONS, RATING_KEYS, findVariantById, defaultVariant,
  variantRam, variantDownloadGB, formatGB, variantRatings, activeModelInfo,
} from '../copilot/catalog.js';
import {
  initPrefs, getPrefs, runCopilotTurn, quickAsk, setRam, chooseVariant, selectedVariantFor,
  installVariant, activateVariant, removeVariant, getWebGPUInfo, checkMemory, getMemoryState,
  savePrefs, resetMemorySession,
} from '../copilot/runtime.js';
import { readAgentMd, writeAgentMd, getAgentMdTemplate, AGENT_MD_NAME } from '../copilot/tools.js';
import { getBranchCacheStatus, setBranchCacheEnabled, clearBranchCache } from '../branch-apps.js';

const SUGGESTIONS = [
  'List apps',
  'Open Notepad and write Hello world',
  'Create notes.txt on the desktop with milk and eggs',
  'Run dir in the terminal',
  'Remember that I like short answers',
  'Open Mindustry',
  'Switch to dark mode',
  'List branch apps',
];

export async function mountCopilot(ctx) {
  const root = ctx.root;
  ctx.setChromeClass('copilot-window');
  await initPrefs();
  const ownerId = 'copilot_' + Date.now();
  const username = state.user?.username || 'guest';
  const CHAT_KEY = 'copilot:chat:' + username;
  const S = {
    tab: 'chat',
    messages: [],
    busy: false,
    prefs: getPrefs(),
    install: null,
    activating: null,
    webgpu: null,
    branchStatus: null,
    memoryDraft: null,
    memoryDirty: false,
    closed: false,
    renderQueued: false,
    tabEls: null,
  };
  let typingMsg = null;

  try {
    const saved = await getKv(CHAT_KEY, []);
    if (Array.isArray(saved)) {
      S.messages = saved.filter(m => m && (m.role === 'user' || m.role === 'assistant') && typeof m.text === 'string' && !m.typing).slice(-40);
    }
  } catch (_) {}

  const isEnabled = () => state.settings.copilotEnabled !== false;
  const activeInfo = () => activeModelInfo(S.prefs);
  const modelShort = () => {
    const a = activeInfo();
    if (a.builtin) return 'Agent Core';
    return `${a.model.name} · ${a.variant.quant}${a.variant.context ? ' ' + a.variant.context : ''}`;
  };

  async function saveChat() {
    try {
      const data = S.messages.filter(m => !m.typing).slice(-40).map(m => ({
        role: m.role, text: m.text, engine: m.engine || '', ts: m.ts || Date.now(),
        tools: (m.tools || []).map(t => ({ name: t.name, ok: t.ok, summary: t.summary, error: t.error || '' })),
        memory: (m.memory || []).map(x => ({ exists: x.exists, bytes: x.bytes, turn: x.turn, every: x.every, path: x.path || '' })),
        error: m.error || '',
      }));
      await setKv(CHAT_KEY, data);
    } catch (_) {}
  }

  // ------------------------------------------------------------------ shell
  function offScreenHtml() {
    return `<div class="cp-app cp-off">
      <div class="cp-off-card">
        <img src="assets/icons/app-copilot.svg" width="64" height="64" alt="">
        <div class="cp-off-title">Copilot is off</div>
        <div class="cp-off-text">Copilot is optional. Turn it on to chat, install local models and let it control apps, files, Terminal and settings.</div>
        <button type="button" class="btn primary" data-cp="enable">Turn on Copilot</button>
        <div class="cp-off-note">No model download is needed. The built-in Agent Core works offline on every PC.</div>
      </div>
    </div>`;
  }

  function shellHtml() {
    return `<div class="cp-app">
      <header class="cp-head">
        <div class="cp-brand"><img src="assets/icons/app-copilot.svg" width="26" height="26" alt=""><div class="cp-brand-text"><span>Copilot</span><small data-head-sub></small></div></div>
        <div class="cp-head-actions">
          <button type="button" class="cp-model-chip" data-cp-tab="models" title="Models, RAM, quantization and install"><span class="cp-model-dot"></span><span data-model-chip>Agent Core</span><span class="glyph">${G.chevronDown}</span></button>
          <button type="button" class="cp-icon-btn" data-cp="new" title="New chat" aria-label="New chat"><span class="glyph">${G.add}</span></button>
          <button type="button" class="cp-icon-btn" data-cp="clear" title="Clear chat" aria-label="Clear chat"><span class="glyph">${G.delete}</span></button>
        </div>
      </header>
      <nav class="cp-tabs" role="tablist" aria-label="Copilot sections">
        <button type="button" class="cp-tab" data-cp-tab="chat" role="tab">Chat</button>
        <button type="button" class="cp-tab" data-cp-tab="models" role="tab">Models <span class="cp-tab-badge" data-model-count></span></button>
        <button type="button" class="cp-tab" data-cp-tab="memory" role="tab">Memory</button>
        <button type="button" class="cp-tab" data-cp-tab="options" role="tab">Options</button>
      </nav>
      <div class="cp-panes">
        <section class="cp-pane cp-chat-pane" data-pane="chat">
          <div class="cp-messages" id="cp-messages"></div>
          <div class="cp-compose">
            <div class="cp-suggest" id="cp-suggest"></div>
            <form class="cp-form" id="cp-form">
              <textarea id="cp-input" rows="1" placeholder="Ask Copilot or tell it what to do…" spellcheck="false" aria-label="Message Copilot"></textarea>
              <button type="submit" class="cp-send" id="cp-send" aria-label="Send"><span class="glyph">${G.send}</span></button>
            </form>
            <div class="cp-disclaimer" data-disclaimer></div>
          </div>
        </section>
        <section class="cp-pane" data-pane="models" hidden><div class="cp-pane-scroll" id="cp-models"></div></section>
        <section class="cp-pane" data-pane="memory" hidden><div class="cp-pane-scroll" id="cp-memory"></div></section>
        <section class="cp-pane" data-pane="options" hidden><div class="cp-pane-scroll" id="cp-options"></div></section>
      </div>
    </div>`;
  }

  function build() {
    if (S.closed) return;
    syncBridge();
    if (!isEnabled()) {
      root.innerHTML = offScreenHtml();
      ctx.setTitle('Copilot (off)');
      return;
    }
    root.innerHTML = shellHtml();
    bindChat();
    applyTabVisibility();
    updateHeader();
    if (S.tab === 'chat') renderChat();
    else if (S.tab === 'models') renderModels();
    else if (S.tab === 'memory') renderMemory();
    else if (S.tab === 'options') renderOptions();
    ctx.setTitle('Copilot');
  }

  function bindChat() {
    const form = root.querySelector('#cp-form');
    const input = root.querySelector('#cp-input');
    if (!form || !input) return;
    form.addEventListener('submit', e => { e.preventDefault(); send(input.value); });
    input.addEventListener('input', () => { autoGrow(); updateComposer(); });
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(input.value); }
    });
    updateComposer();
  }

  function autoGrow() {
    const input = root.querySelector('#cp-input');
    if (!input) return;
    input.style.height = 'auto';
    input.style.height = Math.min(110, input.scrollHeight) + 'px';
  }

  function updateComposer() {
    const input = root.querySelector('#cp-input');
    const sendBtn = root.querySelector('#cp-send');
    if (input && sendBtn) sendBtn.disabled = S.busy || !input.value.trim();
    const disc = root.querySelector('[data-disclaimer]');
    if (disc) {
      const a = activeInfo();
      const every = Number(state.settings.copilotMemoryEvery) || 4;
      const memOn = state.settings.copilotMemory !== false;
      disc.textContent = a.builtin
        ? `Built-in Agent Core works offline. Models and agent.md memory are optional${memOn ? ` (memory read every ${every} messages)` : ''}.`
        : `${a.name} runs locally on WebGPU. ${memOn ? `agent.md memory is read every ${every} messages.` : 'agent.md memory is off.'}`;
    }
  }

  function updateHeader() {
    if (S.closed) return;
    S.prefs = getPrefs();
    const chip = root.querySelector('[data-model-chip]');
    if (chip) chip.textContent = modelShort();
    const sub = root.querySelector('[data-head-sub]');
    if (sub) sub.textContent = activeInfo().builtin ? 'Built-in agent · optional AI' : 'Local model · WebGPU';
    const count = root.querySelector('[data-model-count]');
    if (count) {
      const n = Object.keys(S.prefs.installed || {}).length;
      count.textContent = n ? String(n) : '';
    }
    root.querySelectorAll('.cp-tab').forEach(b => {
      const active = b.dataset.cpTab === S.tab;
      b.classList.toggle('active', active);
      b.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    updateComposer();
  }

  function applyTabVisibility() {
    root.querySelectorAll('.cp-pane').forEach(p => { p.hidden = p.dataset.pane !== S.tab; });
    updateHeader();
  }

  function switchTab(tab) {
    if (!isEnabled()) return;
    if (!['chat', 'models', 'memory', 'options'].includes(tab)) return;
    S.tab = tab;
    applyTabVisibility();
    if (tab === 'chat') renderChat();
    else if (tab === 'models') renderModels();
    else if (tab === 'memory') { S.memoryDraft = null; S.memoryDirty = false; renderMemory(); }
    else if (tab === 'options') { S.branchStatus = null; renderOptions(); }
  }

  // ------------------------------------------------------------------ chat
  function toolChipsHtml(m) {
    const mem = (m.memory || []).map(ev => `<span class="cp-event memory" title="agent.md memory refresh"><span class="glyph">${G.file}</span>${ev.exists ? `agent.md read · ${formatBytes(ev.bytes || 0)}` : 'agent.md not found'}${ev.every ? ` · every ${ev.every}` : ''}</span>`).join('');
    const tools = (m.tools || []).map(t => `<span class="cp-event tool ${t.ok ? 'ok' : 'bad'}" title="${esc(t.error || t.name || '')}"><span class="glyph">${t.ok ? G.check : G.warning}</span>${esc(t.summary || t.name || 'tool')}</span>`).join('');
    return (mem || tools) ? `<div class="cp-events">${mem}${tools}</div>` : '';
  }

  function messageHtml(m) {
    if (m.role === 'user') {
      return `<div class="cp-msg user"><div class="cp-bubble">${esc(m.text)}</div></div>`;
    }
    const chips = toolChipsHtml(m);
    let body;
    if (m.typing) {
      if (m.progress) {
        const pct = Math.round(Math.max(0, Math.min(1, Number(m.progress.value) || 0)) * 100);
        body = `<div class="cp-progress"><div class="cp-progress-bar"><i style="width:${pct}%"></i></div><div class="cp-progress-text">${pct}% · ${esc(m.progress.text || 'Loading model…')}</div></div>`;
      } else {
        body = `<div class="cp-typing"><i></i><i></i><i></i></div>${m.status ? `<div class="cp-typing-status">${esc(m.status)}</div>` : ''}`;
      }
    } else {
      body = esc(m.text || '');
    }
    const foot = (!m.typing && m.engine) ? `<div class="cp-msg-foot">${esc(m.engine)}${m.ts ? ' · ' + new Date(m.ts).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : ''}</div>` : '';
    return `<div class="cp-msg bot"><img class="cp-msg-avatar" src="assets/icons/app-copilot.svg" width="24" height="24" alt=""><div class="cp-msg-body">${chips}<div class="cp-bubble ${m.error ? 'cp-error' : ''}">${body}</div>${foot}</div></div>`;
  }

  function renderChat() {
    if (S.closed) return;
    const msgEl = root.querySelector('#cp-messages');
    if (!msgEl) return;
    const a = activeInfo();
    if (!S.messages.length) {
      const memOn = state.settings.copilotMemory !== false;
      msgEl.innerHTML = `<div class="cp-welcome">
        <img src="assets/icons/app-copilot.svg" width="56" height="56" alt="">
        <div class="cp-welcome-title">Hi, I’m Copilot</div>
        <div class="cp-welcome-sub">${a.builtin
          ? 'I can open apps, manage files, run Terminal commands, change settings and remember things in agent.md. I work offline with no download.'
          : `${esc(a.name)} is installed and runs locally with WebGPU. I can use tools on this PC and follow your agent.md memory.`}</div>
        <div class="cp-welcome-badges"><span>${a.builtin ? 'Agent Core' : esc(a.variant.quant)}</span><span>${Number(S.prefs.ram) || 4} GB PC</span><span>${memOn ? 'agent.md on' : 'memory off'}</span></div>
      </div>`;
    } else {
      msgEl.innerHTML = S.messages.map(messageHtml).join('');
    }
    const suggestEl = root.querySelector('#cp-suggest');
    if (suggestEl) {
      if (!S.messages.length) suggestEl.innerHTML = SUGGESTIONS.map(s => `<button type="button" class="cp-chip" data-suggest="${esc(s)}">${esc(s)}</button>`).join('');
      else suggestEl.innerHTML = '';
    }
    msgEl.scrollTop = msgEl.scrollHeight;
    updateComposer();
  }

  function scheduleChatRender() {
    if (S.renderQueued || S.closed) return;
    S.renderQueued = true;
    requestAnimationFrame(() => {
      S.renderQueued = false;
      if (S.tab === 'chat') renderChat();
    });
  }

  async function send(text) {
    const value = String(text || '').trim();
    if (!value || S.busy || S.closed) return;
    if (!isEnabled()) { build(); return; }
    const input = root.querySelector('#cp-input');
    if (input) { input.value = ''; autoGrow(); }
    S.messages.push({ role: 'user', text: value, ts: Date.now() });
    typingMsg = { role: 'assistant', text: '', typing: true, tools: [], memory: [], ts: Date.now(), status: activeInfo().builtin ? 'Thinking…' : 'Preparing model…' };
    S.messages.push(typingMsg);
    S.busy = true;
    renderChat();
    const history = S.messages.slice(0, -2).filter(m => !m.typing && m.text).map(m => ({ role: m.role === 'user' ? 'user' : 'assistant', text: m.text })).slice(-10);
    const onTool = entry => {
      if (!typingMsg) return;
      typingMsg.tools.push({ name: entry.name, ok: entry.ok, summary: entry.summary, error: entry.error || '' });
      typingMsg.status = entry.summary || 'Working…';
      scheduleChatRender();
    };
    const onEvent = ev => {
      if (!typingMsg || !ev) return;
      if (ev.kind === 'memory') {
        typingMsg.memory.push({ exists: !!ev.exists, bytes: ev.bytes || 0, turn: ev.turn, every: ev.every, path: ev.path || '' });
        scheduleChatRender();
      } else if (ev.kind === 'progress') {
        typingMsg.progress = { value: ev.progress, text: ev.text || 'Loading model…', done: !!ev.done };
        scheduleChatRender();
      }
    };
    try {
      const res = await runCopilotTurn({ text: value, history, onTool, onEvent });
      typingMsg.typing = false;
      typingMsg.text = res.text || 'Done.';
      typingMsg.tools = res.tools || typingMsg.tools;
      typingMsg.engine = res.engine || (activeInfo().builtin ? 'Copilot Agent Core' : activeInfo().name);
      typingMsg.error = res.error || '';
      delete typingMsg.progress;
      if (res.memoryEvent && !typingMsg.memory.length) {
        const ev = res.memoryEvent;
        typingMsg.memory.push({ exists: !!ev.exists, bytes: ev.bytes || 0, turn: ev.turn, every: ev.every, path: ev.path || '' });
      }
    } catch (err) {
      typingMsg.typing = false;
      typingMsg.text = 'Something went wrong: ' + String(err && err.message || err);
      typingMsg.error = String(err && err.message || err);
    }
    typingMsg = null;
    S.busy = false;
    S.prefs = getPrefs();
    await saveChat();
    if (S.closed) return;
    renderChat();
    updateHeader();
    const inp = root.querySelector('#cp-input');
    if (inp) inp.focus();
  }

  // ------------------------------------------------------------------ models
  function ratingsHtml(model, variant) {
    const r = variantRatings(model, variant);
    return `<div class="cp-ratings">${RATING_KEYS.map(k => `<div class="cp-rating" title="${k.label}: ${r[k.key]}/10"><span class="cp-rating-label">${k.label}</span><span class="cp-rating-bar"><i style="width:${Math.max(0, Math.min(100, (r[k.key] || 0) * 10))}%"></i></span><span class="cp-rating-val">${r[k.key] ?? 0}/10</span></div>`).join('')}</div>`;
  }

  function webgpuHtml() {
    if (S.webgpu === null || S.webgpu === 'checking') return `<div class="cp-banner"><span class="cp-spinner-dot"></span>Checking WebGPU for local neural models…</div>`;
    if (S.webgpu.available) return S.webgpu.f16
      ? `<div class="cp-banner ok"><span class="glyph">${G.check}</span>WebGPU is ready · shader-f16 supported. Neural models can run locally in this browser.</div>`
      : `<div class="cp-banner warn"><span class="glyph">${G.warning}</span>WebGPU is ready, but this browser rejects f16 shaders, so many local models will fail to start. Agent Core always works. If you try a Q4F32_1 model and the reply stalls, switch back to Agent Core.</div>`;
    return `<div class="cp-banner warn"><span class="glyph">${G.warning}</span>WebGPU is not ready: ${esc(S.webgpu.reason || 'not available')}. Agent Core still works. Use Chrome or Edge with hardware acceleration for neural models.</div>`;
  }

  function ensureWebGpu() {
    if (S.webgpu !== null) return;
    S.webgpu = 'checking';
    getWebGPUInfo().then(g => {
      S.webgpu = g;
      if (S.tab === 'models' && !S.closed) renderModels();
    }).catch(err => {
      S.webgpu = { available: false, reason: String(err && err.message || err) };
      if (S.tab === 'models' && !S.closed) renderModels();
    });
  }

  function modelCardHtml(model) {
    const a = activeInfo();
    if (model.builtin) {
      const isActive = a.builtin;
      return `<section class="cp-card cp-model-card ${isActive ? 'cp-active' : ''}" data-model-card="${model.id}">
        <div class="cp-model-head">
          <div><div class="cp-model-name">${esc(model.name)} <span class="cp-badge">Built in</span></div>
          <div class="cp-model-family">${esc(model.family)} · ${esc(model.paramsLabel)} · 0 MB download · runs on 2 GB+</div></div>
          <div class="cp-model-actions">${isActive ? '<span class="cp-status-pill ok">Active</span>' : `<button type="button" class="btn primary cp-btn-sm" data-use="agent-core">Use</button>`}</div>
        </div>
        <p class="cp-model-desc">${esc(model.desc)}</p>
        ${ratingsHtml(model, null)}
      </section>`;
    }
    const sel = selectedVariantFor(model.id) || defaultVariant(model);
    const needRam = variantRam(sel);
    const fits = needRam <= Number(S.prefs.ram);
    const activeThis = S.prefs.active === sel.id;
    const installedThis = !!S.prefs.installed[sel.id];
    const gpuOk = S.webgpu === 'checking' || !S.webgpu || S.webgpu.available;
    const installError = S.install && S.install.error ? S.install : null;
    const installingAny = !!(S.install && !S.install.error);
    const installingThis = !!(S.install && !S.install.error && S.install.variantId === sel.id);
    const errorThis = !!(installError && installError.variantId === sel.id);
    const busyThis = S.activating === sel.id;
    const download = variantDownloadGB(model, sel);
    const installedList = Object.entries(S.prefs.installed || {})
      .filter(([, info]) => info && info.baseId === model.id)
      .map(([id]) => findVariantById(id)).filter(Boolean);
    let actions = '';
    if (installedThis) {
      const overRam = !fits;
      actions += activeThis
        ? '<span class="cp-status-pill ok">Active</span>'
        : `<button type="button" class="btn primary cp-btn-sm" data-use="${esc(sel.id)}" ${busyThis || installingAny || overRam ? 'disabled' : ''} title="${overRam ? `Needs ${needRam} GB RAM. Pick ${needRam} GB above first.` : ''}">${busyThis ? 'Loading…' : overRam ? `Needs ${needRam} GB` : 'Use'}</button>`;
      actions += `<button type="button" class="btn cp-btn-sm" data-uninstall="${esc(sel.id)}" ${installingAny ? 'disabled' : ''}>Uninstall</button>`;
    } else {
      const disabled = !fits || installingAny || !gpuOk;
      const title = !fits ? `Needs ${needRam} GB RAM. Pick ${needRam} GB above first.` : !gpuOk ? 'WebGPU is not available.' : installingAny ? 'Wait for the current install to finish.' : '';
      actions += `<button type="button" class="btn primary cp-btn-sm" data-install="${esc(sel.id)}" ${disabled ? 'disabled' : ''} title="${esc(title)}">${installingThis ? 'Installing…' : !fits ? `Needs ${needRam} GB` : errorThis ? 'Retry' : `Install`}</button>`;
    }
    const installedLine = installedList.length ? `<div class="cp-installed"><span>Installed versions:</span>${installedList.map(x => `<button type="button" class="cp-installed-pill ${S.prefs.active === x.variant.id ? 'active' : ''}" data-use="${esc(x.variant.id)}" ${installingAny || variantRam(x.variant) > Number(S.prefs.ram) ? 'disabled' : ''} title="${variantRam(x.variant) > Number(S.prefs.ram) ? `Needs ${variantRam(x.variant)} GB RAM` : ''}">${esc(x.variant.quant)}${x.variant.context ? ' ' + esc(x.variant.context) : ''}${S.prefs.active === x.variant.id ? ' · active' : ''}</button>`).join('')}</div>` : '';
    const progressHtml = installingThis ? `<div class="cp-install-progress" data-progress-variant="${esc(sel.id)}">
        <div class="cp-progress-bar"><i style="width:${Math.round((S.install.progress || 0) * 100)}%"></i></div>
        <div class="cp-progress-text">${Math.round((S.install.progress || 0) * 100)}% · ${esc(S.install.text || 'Loading model…')}</div>
      </div>` : '';
    const errorHtml = errorThis ? `<div class="cp-install-error"><span class="glyph">${G.warning}</span>${esc(installError.error)}</div>` : '';
    return `<section class="cp-card cp-model-card ${activeThis ? 'cp-active' : ''}" data-model-card="${model.id}">
      <div class="cp-model-head">
        <div><div class="cp-model-name">${esc(model.name)} <span class="cp-badge">${esc(model.badge || model.family)}</span></div>
        <div class="cp-model-family">${esc(model.family)} · ${esc(model.paramsLabel)} params · download ≈ ${formatGB(download)}</div></div>
        <div class="cp-model-actions">${actions}</div>
      </div>
      <p class="cp-model-desc">${esc(model.desc)}</p>
      <div class="cp-model-meta">
        <label class="cp-quant">Quantization
          <select data-quant="${esc(model.id)}" aria-label="Quantization for ${esc(model.name)}">
            ${model.variants.map(v => `<option value="${esc(v.id)}" ${v.id === sel.id ? 'selected' : ''}>${esc(v.quant)}${v.context ? ' · ' + esc(v.context) : ''} — ${v.vramMB >= 1000 ? (v.vramMB / 1024).toFixed(1) + ' GB' : Math.round(v.vramMB) + ' MB'} GPU</option>`).join('')}
          </select>
        </label>
        <span class="cp-needs ${fits ? 'ok' : 'bad'}">${fits ? `Fits ${S.prefs.ram} GB PC · needs ${needRam} GB` : `Needs ${needRam} GB RAM (PC set to ${S.prefs.ram} GB)`}</span>
      </div>
      <div class="cp-quant-note">${esc(sel.note)} · ${esc(sel.quant)}</div>
      ${ratingsHtml(model, sel)}
      ${installedLine}
      ${progressHtml}
      ${errorHtml}
    </section>`;
  }

  function renderModels() {
    if (S.closed) return;
    const host = root.querySelector('#cp-models');
    if (!host) return;
    ensureWebGpu();
    S.prefs = getPrefs();
    const ram = Number(S.prefs.ram) || 4;
    const ramHtml = `<section class="cp-card cp-ram-card">
      <div class="cp-card-title">Memory on this PC</div>
      <div class="cp-card-sub">Choose the amount of RAM local models may use. Models that need more RAM show a warning and cannot be installed until you pick a larger amount.</div>
      <div class="cp-ram-options">${RAM_OPTIONS.map(o => `<button type="button" class="cp-ram-btn ${ram === o.gb ? 'active' : ''}" data-ram="${o.gb}"><b>${esc(o.label)}</b><span>${esc(o.hint)}</span></button>`).join('')}</div>
      <div class="cp-ram-foot">Selected: <b>${ram} GB</b>. Quantization changes quality, size and RAM need below.</div>
    </section>`;
    const intro = `<div class="cp-models-intro">
      <div><b>Local models, installed on demand.</b> Weights download once from Hugging Face and stay in this browser. Chat runs on your own GPU; nothing is sent to a cloud AI.</div>
      <div class="cp-hint-line">Quantization: <b>Q4</b> is 4-bit (small, fast). <b>Q0F16</b> is 16-bit and <b>Q0F32</b> is 32-bit: higher quality, much larger. Ratings are /10 and update with the selected quantization.</div>
    </div>`;
    const cards = MODELS.map(modelCardHtml).join('');
    const foot = `<div class="cp-models-foot">${Object.keys(S.prefs.installed || {}).length} neural model${Object.keys(S.prefs.installed || {}).length === 1 ? '' : 's'} installed. Built-in Agent Core is always available. File counts and apps are read by tools when you ask.</div>`;
    host.innerHTML = ramHtml + webgpuHtml() + intro + cards + foot;
  }

  function onInstallProgress(variantId, p) {
    if (!S.install || S.install.variantId !== variantId) return;
    const prog = Number(p && p.progress);
    S.install.progress = Number.isFinite(prog) ? Math.max(0, Math.min(1, prog)) : 0;
    S.install.text = (p && p.text) || 'Loading model…';
    if (S.tab !== 'models' || S.closed) return;
    const box = root.querySelector(`[data-progress-variant="${variantId}"]`);
    if (box) {
      const pct = Math.round(S.install.progress * 100);
      const bar = box.querySelector('.cp-progress-bar i');
      const txt = box.querySelector('.cp-progress-text');
      if (bar) bar.style.width = pct + '%';
      if (txt) txt.textContent = `${pct}% · ${S.install.text}`;
    } else {
      renderModels();
    }
  }

  async function startInstall(baseId, variantId) {
    if (S.install && !S.install.error) return;
    const found = findVariantById(variantId);
    if (!found) return;
    S.install = { baseId, variantId, progress: 0, text: 'Checking WebGPU…', error: null };
    if (S.tab === 'models') renderModels();
    try {
      await installVariant(baseId, variantId, p => onInstallProgress(variantId, p));
      S.install = null;
      S.prefs = getPrefs();
      updateHeader();
      if (S.tab === 'models') renderModels();
      renderChat();
      showToast({ title: 'Copilot model installed', body: `${found.model.name} (${found.variant.quant}) is ready and active. It runs locally on WebGPU.` });
    } catch (err) {
      const msg = String(err && err.message || err);
      S.install = { baseId, variantId, progress: 0, text: '', error: msg };
      if (S.tab === 'models') renderModels();
      showToast({ title: 'Install failed', body: msg });
    }
  }

  async function startUse(variantId) {
    if (S.activating) return;
    if (variantId !== 'agent-core' && !S.prefs.installed[variantId]) {
      showToast({ title: 'Model not installed', body: 'Install this version first.' });
      return;
    }
    S.activating = variantId;
    if (S.tab === 'models') renderModels();
    try {
      await activateVariant(variantId);
      S.prefs = getPrefs();
      if (variantId === 'agent-core') resetMemorySession();
      updateHeader();
      if (S.tab === 'models') renderModels();
      renderChat();
      const a = activeInfo();
      showToast({ title: 'Copilot model', body: a.builtin ? 'Agent Core is active.' : `${a.name} is active.` });
    } catch (err) {
      showToast({ title: 'Could not load model', body: String(err && err.message || err) });
    }
    S.activating = null;
    if (S.tab === 'models') renderModels();
  }

  async function startUninstall(variantId) {
    try {
      await removeVariant(variantId);
      S.prefs = getPrefs();
      updateHeader();
      if (S.tab === 'models') renderModels();
      renderChat();
      showToast({ title: 'Model removed', body: 'The model was removed from Copilot. You can install it again later.' });
    } catch (err) {
      showToast({ title: 'Could not remove model', body: String(err && err.message || err) });
    }
  }

  // ------------------------------------------------------------------ memory
  function renderMemory() {
    if (S.closed) return;
    const host = root.querySelector('#cp-memory');
    if (!host) return;
    const mem = readAgentMd();
    if (S.memoryDraft === null) S.memoryDraft = mem.exists ? mem.content : '';
    const ms = getMemoryState();
    const every = Number(state.settings.copilotMemoryEvery) || 4;
    const enabled = state.settings.copilotMemory !== false;
    const fallbackPath = `C:\\Users\\${VFS.currentOwner() || 'user'}\\Documents\\${AGENT_MD_NAME}`;
    const statusLine = mem.exists
      ? `${esc(mem.path)} · ${formatBytes(mem.size)} · modified ${esc(fmtDateTime(mem.modifiedAt))}`
      : `Not created yet. Saving creates ${esc(fallbackPath)}.`;
    const dirty = S.memoryDraft !== (mem.exists ? mem.content : '');
    host.innerHTML = `<div class="cp-mem">
      <div class="cp-mem-head">
        <div><div class="cp-pane-title">agent.md memory</div>
        <div class="cp-pane-sub">Copilot reads this file every few messages and keeps it in mind for Agent Core and installed neural models. Edit it here or open it in Notepad.</div></div>
        <div class="cp-mem-icon glyph">${G.file}</div>
      </div>
      <section class="cp-card">
        <div class="cp-mem-status"><span class="glyph">${G.file}</span><span>${mem.exists ? 'File' : 'No file yet'} · ${statusLine}</span></div>
        <div class="cp-mem-status subtle"><span class="glyph">${G.refresh}</span><span>Memory: ${enabled ? 'on' : 'off'} · read every ${ms.every} message${ms.every === 1 ? '' : 's'} · last refresh ${ms.lastInjectTurn >= 0 ? `was message ${ms.lastInjectTurn}` : 'not yet'} (session turn ${ms.turn})</span></div>
        <div class="cp-mem-controls">
          <label class="cp-check"><input type="checkbox" data-setting="copilotMemory" ${enabled ? 'checked' : ''}><span class="cp-check-box"></span><span>Read agent.md automatically</span></label>
          <label class="cp-select-label">Refresh every
            <select data-setting="copilotMemoryEvery">${[1, 2, 4, 8, 12].map(n => `<option value="${n}" ${every === n ? 'selected' : ''}>${n} message${n === 1 ? '' : 's'}</option>`).join('')}</select>
          </label>
        </div>
      </section>
      <section class="cp-card">
        <div class="cp-mem-editor-head"><span class="cp-card-title">Edit agent.md</span>${dirty ? '<span class="cp-dirty-pill">Unsaved changes</span>' : '<span class="cp-saved-pill">Saved</span>'}</div>
        <textarea id="cp-memory-editor" class="cp-memory-editor" rows="14" spellcheck="false" placeholder="# agent.md — Copilot memory&#10;&#10;Write facts and preferences here. For example:&#10;- My name is Sam.&#10;- I prefer short answers.&#10;- My project is called Nova.">${esc(S.memoryDraft)}</textarea>
        <div class="cp-mem-actions">
          <button type="button" class="btn primary cp-btn-sm" data-mem="save" ${!dirty ? 'disabled' : ''}>Save agent.md</button>
          <button type="button" class="btn cp-btn-sm" data-mem="template">${mem.exists ? 'Copy template into editor' : 'Use starter template'}</button>
          <button type="button" class="btn cp-btn-sm" data-mem="open" ${!mem.exists ? 'disabled' : ''}>Open in Notepad</button>
          <button type="button" class="btn cp-btn-sm" data-mem="refresh">Refresh memory now</button>
        </div>
        <div class="cp-mem-hint">The file is stored in your virtual file system (Documents folder). You can also create or edit agent.md in Notepad. Unsaved edits are only in this editor until you press Save.</div>
      </section>
    </div>`;
  }

  async function saveMemoryFromEditor() {
    const editor = root.querySelector('#cp-memory-editor');
    const content = editor ? editor.value : (S.memoryDraft || '');
    try {
      const res = await writeAgentMd(content);
      S.memoryDraft = null;
      S.memoryDirty = false;
      window.dispatchEvent(new CustomEvent('copilot-memory-change', { detail: { path: res.path } }));
      showToast({ title: 'agent.md saved', body: res.path });
      if (S.tab === 'memory') renderMemory();
    } catch (err) {
      showToast({ title: 'Could not save agent.md', body: String(err && err.message || err) });
    }
  }

  // ------------------------------------------------------------------ options
  function renderOptions() {
    if (S.closed) return;
    const host = root.querySelector('#cp-options');
    if (!host) return;
    S.prefs = getPrefs();
    const a = activeInfo();
    const s = state.settings;
    const enabled = s.copilotEnabled !== false;
    const every = Number(s.copilotMemoryEvery) || 4;
    if (S.branchStatus === null) {
      S.branchStatus = { loading: true };
      getBranchCacheStatus().then(st => {
        S.branchStatus = st || { ok: false, entries: 0, bytes: 0 };
        updateBranchStatusDom();
      }).catch(() => { S.branchStatus = { ok: false, entries: 0, bytes: 0 }; updateBranchStatusDom(); });
    }
    const branchOn = !!s.branchCache;
    const bst = S.branchStatus && !S.branchStatus.loading ? S.branchStatus : null;
    const branchInfo = S.branchStatus === null || S.branchStatus.loading
      ? 'Checking cache…'
      : `${bst && bst.entries ? `${bst.entries} file${bst.entries === 1 ? '' : 's'} saved (${formatBytes(bst.bytes || 0)})` : 'No saved files yet'}`;
    host.innerHTML = `<div class="cp-opts">
      <div class="cp-pane-title">Copilot options</div>
      <div class="cp-pane-sub">Copilot is optional. Turn it off here at any time; the rest of Windows 11 keeps working.</div>

      <section class="cp-card">
        <div class="cp-card-title">Copilot</div>
        <div class="cp-opt-row"><div><div class="cp-opt-title">Enable Copilot</div><div class="cp-opt-sub">Show Copilot on the taskbar and allow chat. Off = optional feature disabled.</div></div>
          <label class="toggle"><input type="checkbox" data-setting="copilotEnabled" ${enabled ? 'checked' : ''} aria-label="Enable Copilot"><span class="toggle-track"></span></label></div>
        <div class="cp-opt-row"><div><div class="cp-opt-title">Let Copilot control apps, files and Terminal</div><div class="cp-opt-sub">Tool calls can open apps, write files, run Terminal commands and change settings. Off = read-only chat.</div></div>
          <label class="toggle"><input type="checkbox" data-setting="copilotControl" ${s.copilotControl !== false ? 'checked' : ''} aria-label="Let Copilot control apps"><span class="toggle-track"></span></label></div>
        <div class="cp-opt-row"><div><div class="cp-opt-title">Use agent.md memory</div><div class="cp-opt-sub">Read agent.md again every few messages and include it with AI requests.</div></div>
          <label class="toggle"><input type="checkbox" data-setting="copilotMemory" ${s.copilotMemory !== false ? 'checked' : ''} aria-label="Use agent.md memory"><span class="toggle-track"></span></label></div>
        <div class="cp-opt-row"><div><div class="cp-opt-title">Refresh agent.md every</div><div class="cp-opt-sub">How often the memory file is re-read and sent to the model.</div></div>
          <select class="cp-select" data-setting="copilotMemoryEvery">${[1, 2, 4, 8, 12].map(n => `<option value="${n}" ${every === n ? 'selected' : ''}>${n} message${n === 1 ? '' : 's'}</option>`).join('')}</select></div>
      </section>

      <section class="cp-card">
        <div class="cp-card-title">Local model options</div>
        <div class="cp-opt-row"><div><div class="cp-opt-title">Temperature</div><div class="cp-opt-sub">Low = focused and exact. High = more creative. Used by neural models.</div></div>
          <div class="cp-range-wrap"><input type="range" min="0" max="1.2" step="0.1" value="${Number(S.prefs.temperature).toFixed(1)}" data-pref="temperature" aria-label="Temperature"><output data-temp-out>${Number(S.prefs.temperature).toFixed(1)}</output></div></div>
        <div class="cp-opt-row"><div><div class="cp-opt-title">Max reply length</div><div class="cp-opt-sub">Maximum tokens in one neural model reply.</div></div>
          <select class="cp-select" data-pref="maxTokens">${[256, 512, 768, 1024, 2048].map(n => `<option value="${n}" ${Number(S.prefs.maxTokens) === n ? 'selected' : ''}>${n} tokens</option>`).join('')}</select></div>
        <div class="cp-opt-row"><div><div class="cp-opt-title">Active model</div><div class="cp-opt-sub">${esc(a.name)} · ${Number(S.prefs.ram) || 4} GB RAM selected · ${Object.keys(S.prefs.installed || {}).length} installed</div></div>
          <button type="button" class="btn cp-btn-sm" data-cp-tab="models">Manage models</button></div>
      </section>

      <section class="cp-card">
        <div class="cp-card-title">GitHub branch apps</div>
        <div class="cp-opt-row"><div><div class="cp-opt-title">Cache branch apps for offline use</div><div class="cp-opt-sub" data-branch-cache-info>${esc(branchInfo)}</div></div>
          <label class="toggle"><input type="checkbox" data-branch-cache ${branchOn ? 'checked' : ''} aria-label="Cache GitHub branch apps"><span class="toggle-track"></span></label></div>
        <div class="cp-opt-row"><div><div class="cp-opt-title">Saved GitHub app files</div><div class="cp-opt-sub">RetDec, angr and Mindustry load from raw.githubusercontent.com. Cache keeps the files in this browser.</div></div>
          <button type="button" class="btn cp-btn-sm" data-cp="clear-branch-cache">Clear cache</button></div>
      </section>

      <section class="cp-card">
        <div class="cp-card-title">Chat history</div>
        <div class="cp-opt-row"><div><div class="cp-opt-title">Clear chat history</div><div class="cp-opt-sub">Chats are saved locally for ${esc(username)} only. Models and agent.md are not removed.</div></div>
          <button type="button" class="btn cp-btn-sm" data-cp="clear">Clear chat</button></div>
      </section>

      <div class="cp-models-foot">Everything runs in this browser. Only model downloads use the internet (Hugging Face) and GitHub apps use GitHub. Copilot never requires a cloud account.</div>
    </div>`;
  }

  function updateBranchStatusDom() {
    const el = root.querySelector('[data-branch-cache-info]');
    if (!el) return;
    const bst = S.branchStatus && !S.branchStatus.loading ? S.branchStatus : null;
    el.textContent = S.branchStatus && S.branchStatus.loading
      ? 'Checking cache…'
      : `${bst && bst.entries ? `${bst.entries} file${bst.entries === 1 ? '' : 's'} saved (${formatBytes(bst.bytes || 0)})` : 'No saved files yet'}`;
  }

  // ------------------------------------------------------------------ events
  async function refreshBranchStatus() {
    S.branchStatus = { loading: true };
    updateBranchStatusDom();
    try { S.branchStatus = await getBranchCacheStatus() || { ok: false, entries: 0, bytes: 0 }; }
    catch (_) { S.branchStatus = { ok: false, entries: 0, bytes: 0 }; }
    updateBranchStatusDom();
  }

  root.addEventListener('click', async e => {
    if (S.closed) return;
    const tabBtn = e.target.closest('[data-cp-tab]');
    if (tabBtn) { switchTab(tabBtn.dataset.cpTab); return; }
    const suggest = e.target.closest('[data-suggest]');
    if (suggest) { switchTab('chat'); send(suggest.dataset.suggest); return; }
    const cp = e.target.closest('[data-cp]');
    if (cp) {
      const act = cp.dataset.cp;
      if (act === 'enable') {
        await setSetting('copilotEnabled', true);
        build();
        return;
      }
      if (act === 'new') {
        S.messages = []; typingMsg = null; S.busy = false; resetMemorySession(); await saveChat();
        switchTab('chat'); renderChat();
        return;
      }
      if (act === 'clear') {
        S.messages = []; typingMsg = null; S.busy = false; resetMemorySession(); await saveChat();
        if (S.tab === 'chat') renderChat(); else if (S.tab === 'options') renderOptions();
        showToast({ title: 'Copilot', body: 'Chat cleared.' });
        return;
      }
      if (act === 'clear-branch-cache') {
        const res = await clearBranchCache();
        await refreshBranchStatus();
        showToast({ title: 'Branch app cache', body: res && res.ok ? 'Saved GitHub app files were cleared.' : 'Could not clear the cache. The service worker is not ready.' });
        return;
      }
    }
    const ramBtn = e.target.closest('[data-ram]');
    if (ramBtn) {
      await setRam(Number(ramBtn.dataset.ram));
      S.prefs = getPrefs();
      renderModels();
      return;
    }
    const instBtn = e.target.closest('[data-install]');
    if (instBtn) {
      const variantId = instBtn.dataset.install;
      const found = findVariantById(variantId);
      if (!found) return;
      const need = variantRam(found.variant);
      if (need > Number(S.prefs.ram)) {
        showToast({ title: 'More RAM needed', body: `Select ${need} GB RAM first, then install this model.` });
        return;
      }
      if (S.webgpu && S.webgpu !== 'checking' && !S.webgpu.available) {
        showToast({ title: 'WebGPU needed', body: S.webgpu.reason || 'Neural models need WebGPU.' });
        return;
      }
      startInstall(found.model.id, variantId);
      return;
    }
    const useBtn = e.target.closest('[data-use]');
    if (useBtn) { startUse(useBtn.dataset.use); return; }
    const unBtn = e.target.closest('[data-uninstall]');
    if (unBtn) { startUninstall(unBtn.dataset.uninstall); return; }
    const memBtn = e.target.closest('[data-mem]');
    if (memBtn) {
      const act = memBtn.dataset.mem;
      if (act === 'save') await saveMemoryFromEditor();
      else if (act === 'template') {
        const editor = root.querySelector('#cp-memory-editor');
        const tpl = getAgentMdTemplate();
        if (editor) {
          editor.value = tpl;
          S.memoryDraft = tpl;
          S.memoryDirty = true;
          renderMemory();
        }
      } else if (act === 'open') {
        const mem = readAgentMd();
        if (mem.exists && mem.node) await WM.openApp('notepad', { fileId: mem.node.id });
        else showToast({ title: 'agent.md', body: 'Save agent.md first.' });
      } else if (act === 'refresh') {
        const ev = checkMemory({ force: true });
        showToast({ title: 'agent.md memory', body: ev.exists ? `Refreshed (${formatBytes(new Blob([ev.content || '']).size)}). It will be sent with your next message.` : 'No agent.md file yet. Create one in the editor.' });
        renderMemory();
      }
      return;
    }
  });

  root.addEventListener('change', async e => {
    if (S.closed) return;
    const quantSel = e.target.closest('[data-quant]');
    if (quantSel) {
      await chooseVariant(quantSel.dataset.quant, quantSel.value);
      S.prefs = getPrefs();
      renderModels();
      return;
    }
    const settingEl = e.target.closest('[data-setting]');
    if (settingEl) {
      const key = settingEl.dataset.setting;
      const val = settingEl.type === 'checkbox' ? settingEl.checked : (key === 'copilotMemoryEvery' ? Number(settingEl.value) : settingEl.value);
      await setSetting(key, val);
      if (S.tab === 'options') renderOptions();
      if (key === 'copilotEnabled' && !isEnabled()) build();
      return;
    }
    const branchToggle = e.target.closest('[data-branch-cache]');
    if (branchToggle) {
      await setBranchCacheEnabled(branchToggle.checked);
      await refreshBranchStatus();
      if (S.tab === 'options') renderOptions();
      showToast({ title: 'Branch app cache', body: branchToggle.checked ? 'On — files loaded from GitHub are saved for offline use.' : 'Off — GitHub apps load fresh each time.' });
      return;
    }
    const prefEl = e.target.closest('[data-pref]');
    if (prefEl) {
      const key = prefEl.dataset.pref;
      if (key === 'temperature') await savePrefs({ temperature: Number(prefEl.value) });
      else if (key === 'maxTokens') await savePrefs({ maxTokens: Number(prefEl.value) });
      S.prefs = getPrefs();
      return;
    }
  });

  root.addEventListener('input', e => {
    if (S.closed) return;
    if (e.target.id === 'cp-memory-editor') {
      S.memoryDraft = e.target.value;
      S.memoryDirty = true;
      const head = root.querySelector('.cp-mem-editor-head');
      if (head) {
        const was = head.querySelector('.cp-saved-pill');
        if (was) {
          was.className = 'cp-dirty-pill';
          was.textContent = 'Unsaved changes';
          const btn = root.querySelector('[data-mem="save"]');
          if (btn) btn.disabled = false;
        }
      }
    } else if (e.target.dataset && e.target.dataset.pref === 'temperature') {
      const out = root.querySelector('[data-temp-out]');
      if (out) out.textContent = Number(e.target.value).toFixed(1);
    }
  });

  // React to settings changes from other apps (or Copilot tools turning itself off).
  const onSettings = e => {
    if (S.closed) return;
    const key = e.detail?.key || '*';
    if (!isEnabled()) { if (!root.querySelector('.cp-off')) build(); return; }
    if (root.querySelector('.cp-off')) { build(); return; }
    S.prefs = getPrefs();
    if (key === 'copilotEnabled' && S.tab === 'options') renderOptions();
    if (S.tab === 'options' && (key === 'branchCache' || key === '*' || key === 'copilotControl' || key === 'copilotMemory' || key === 'copilotMemoryEvery')) renderOptions();
    if (S.tab === 'memory' && (key === 'copilotMemory' || key === 'copilotMemoryEvery')) renderMemory();
    if (S.tab === 'models' && key === 'branchCache') renderModels();
    updateHeader();
  };
  window.addEventListener('settings-change', onSettings);

  // Bridge used by the Terminal `ai` command. Removed while Copilot is off.
  function syncBridge() {
    if (isEnabled()) {
      window.__win11Copilot = {
        owner: ownerId,
        ask: async prompt => quickAsk(prompt),
        open: prompt => ctx.openApp('copilot', prompt ? { prompt } : {}),
      };
    } else if (window.__win11Copilot && window.__win11Copilot.owner === ownerId) {
      delete window.__win11Copilot;
    }
  }

  build();

  return {
    onArgs(args) {
      if (args?.tab) switchTab(args.tab);
      if (args?.prompt) { switchTab('chat'); send(args.prompt); }
    },
    onClose() {
      S.closed = true;
      window.removeEventListener('settings-change', onSettings);
      if (window.__win11Copilot && window.__win11Copilot.owner === ownerId) delete window.__win11Copilot;
      try { if (typeof ctx.onClose === 'function') ctx.onClose(); } catch (_) {}
    },
  };
}
