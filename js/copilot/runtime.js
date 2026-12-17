// Copilot runtime: model prefs, WebLLM installs, agent.md memory refresh and turns.
import { state, getKv, setKv } from '../state.js';
import { ALL_APPS, appMeta } from '../data.js';
import * as WM from '../wm.js';
import {
  DEFAULT_PREFS, RAM_OPTIONS, getModel, findVariantById, defaultVariant,
  activeModelInfo, variantRam, ratingText,
} from './catalog.js';
import { executeTool, TOOL_SPECS, readAgentMd } from './tools.js';
import { runAgentCore, resetAgentContext } from './agent.js';
import { getBranchCatalog } from '../branch-apps.js';

const PREFS_KEY = 'copilot:prefs';
const WEBLLM_URLS = [
  'https://cdn.jsdelivr.net/npm/@mlc-ai/web-llm@0.2.89/+esm',
  'https://esm.run/@mlc-ai/web-llm@0.2.89',
];

let prefs = { ...DEFAULT_PREFS, installed: {}, variantChoice: {} };
let prefsLoaded = false;
let prefsLoading = null;

let webllmMod = null;
let webllmPromise = null;
let engine = null;
let engineModelId = null;
let loadingPromise = null;
let loadingModelId = null;

export function getPrefs() { return prefs; }

export async function initPrefs() {
  if (prefsLoaded) return prefs;
  if (prefsLoading) return prefsLoading;
  prefsLoading = (async () => {
    let saved = null;
    try { saved = await getKv(PREFS_KEY, null); } catch (_) {}
    const next = { ...DEFAULT_PREFS, installed: {}, variantChoice: {} };
    if (saved && typeof saved === 'object') {
      next.ram = RAM_OPTIONS.some(r => r.gb === Number(saved.ram)) ? Number(saved.ram) : DEFAULT_PREFS.ram;
      next.temperature = Number.isFinite(Number(saved.temperature)) ? Math.max(0, Math.min(1.5, Number(saved.temperature))) : DEFAULT_PREFS.temperature;
      next.maxTokens = Number.isFinite(Number(saved.maxTokens)) ? Math.max(128, Math.min(4096, Number(saved.maxTokens))) : DEFAULT_PREFS.maxTokens;
      next.installed = saved.installed && typeof saved.installed === 'object' ? { ...saved.installed } : {};
      next.variantChoice = saved.variantChoice && typeof saved.variantChoice === 'object' ? { ...saved.variantChoice } : {};
      if (typeof saved.active === 'string' && (saved.active === 'agent-core' || (saved.installed && saved.installed[saved.active]))) {
        next.active = saved.active;
        next.activeBase = saved.active === 'agent-core' ? 'agent-core' : (saved.activeBase || findVariantById(saved.active)?.model.id || 'agent-core');
      }
    }
    // Drop installed entries that are no longer in the catalog.
    for (const id of Object.keys(next.installed)) {
      if (!findVariantById(id)) delete next.installed[id];
    }
    if (next.active !== 'agent-core' && !next.installed[next.active]) { next.active = 'agent-core'; next.activeBase = 'agent-core'; }
    // A lowered RAM limit must not keep an over-limit neural model active.
    const activeFound = next.active !== 'agent-core' ? findVariantById(next.active) : null;
    if (activeFound && variantRam(activeFound.variant) > next.ram) { next.active = 'agent-core'; next.activeBase = 'agent-core'; }
    prefs = next;
    prefsLoaded = true;
    return prefs;
  })();
  try { return await prefsLoading; } finally { prefsLoading = null; }
}

function copyPrefs() {
  return JSON.parse(JSON.stringify(prefs));
}

export async function savePrefs(patch = {}) {
  prefs = { ...prefs, ...patch };
  try { await setKv(PREFS_KEY, copyPrefs()); } catch (err) { console.warn('Could not save Copilot prefs', err); }
  return prefs;
}

export async function setRam(gb) {
  const value = Number(gb);
  const ram = RAM_OPTIONS.some(r => r.gb === value) ? value : DEFAULT_PREFS.ram;
  const activeFound = prefs.active !== 'agent-core' ? findVariantById(prefs.active) : null;
  if (activeFound && variantRam(activeFound.variant) > ram) {
    // Switch back to Agent Core when the active model no longer fits the chosen RAM.
    await savePrefs({ ram, active: 'agent-core', activeBase: 'agent-core' });
    resetAgentContext();
  } else {
    await savePrefs({ ram });
  }
  return prefs;
}

export function selectedVariantFor(modelId) {
  const model = getModel(modelId);
  if (!model || !model.variants.length) return null;
  const chosen = prefs.variantChoice[modelId];
  return model.variants.find(v => v.id === chosen) || defaultVariant(model);
}

export async function chooseVariant(modelId, variantId) {
  const found = findVariantById(variantId);
  if (!found || found.model.id !== modelId) return null;
  await savePrefs({ variantChoice: { ...prefs.variantChoice, [modelId]: variantId } });
  return found.variant;
}

// ---------------------------------------------------------------------------
// WebGPU / WebLLM
// ---------------------------------------------------------------------------
export async function getWebGPUInfo() {
  if (!('gpu' in navigator)) return { available: false, reason: 'This browser does not support WebGPU.' };
  try {
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) return { available: false, reason: 'WebGPU is available, but no graphics adapter was found.' };
    const features = adapter.features ? Array.from(adapter.features) : [];
    let f16 = features.includes('shader-f16');
    if (f16) {
      // Some WebGPU drivers list shader-f16 but reject WGSL f16 shaders. Check for real.
      let device = null;
      try {
        device = await adapter.requestDevice({ requiredFeatures: ['shader-f16'] });
        const mod = device.createShaderModule({ code: 'enable f16;\n@compute @workgroup_size(1) fn main() { let x: f16 = f16(1.0); }' });
        const info = await mod.getCompilationInfo();
        f16 = !info.messages.some(m => m.type === 'error');
      } catch (_) { f16 = false; }
      finally { try { device?.destroy?.(); } catch (_) {} }
    }
    return { available: true, features, f16 };
  } catch (err) {
    return { available: false, reason: String(err && err.message || err) };
  }
}

async function getWebLLM(onStatus) {
  if (webllmMod) return webllmMod;
  if (webllmPromise) return webllmPromise;
  webllmPromise = (async () => {
    let lastErr = null;
    for (const url of WEBLLM_URLS) {
      try {
        onStatus?.('Loading WebLLM engine library…');
        const mod = await import(/* webpackIgnore: true */ url);
        if (!mod || !mod.CreateMLCEngine) throw new Error('WebLLM module is missing CreateMLCEngine.');
        webllmMod = mod;
        return mod;
      } catch (err) { lastErr = err; }
    }
    throw new Error('Could not load the WebLLM library from the CDN. Check your internet connection. ' + String(lastErr && lastErr.message || lastErr || ''));
  })();
  try { return await webllmPromise; } finally { webllmPromise = null; }
}

export function getLoadedModelId() { return engineModelId; }
export function isModelLoaded(variantId) { return engineModelId === variantId; }

export async function loadNeuralModel(variantId, onProgress) {
  if (engine && engineModelId === variantId) {
    onProgress?.({ progress: 1, text: 'Model is already loaded.', done: true });
    return engine;
  }
  if (loadingPromise) {
    if (loadingModelId === variantId) return loadingPromise;
    try { await loadingPromise; } catch (_) {}
  }
  loadingModelId = variantId;
  loadingPromise = (async () => {
    const gpu = await getWebGPUInfo();
    if (!gpu.available) throw new Error(gpu.reason + ' Neural models need WebGPU in Chrome or Edge.');
    const mod = await getWebLLM(msg => onProgress?.({ progress: 0, text: msg }));
    const found = findVariantById(variantId);
    if (!found) throw new Error('This model is not in the catalog: ' + variantId);
    try {
      if (engine) { try { await engine.unload?.(); } catch (_) {} engine = null; engineModelId = null; }
      let last = { progress: 0, text: 'Preparing model files…' };
      const callback = p => {
        let progress = Number(p && p.progress);
        if (!Number.isFinite(progress)) progress = 0;
        last = { progress: Math.max(0, Math.min(1, progress)), text: (p && p.text) || 'Loading model…', timeElapsed: (p && p.timeElapsed) || 0 };
        try { onProgress?.(last); } catch (_) {}
      };
      const eng = await mod.CreateMLCEngine(variantId, { initProgressCallback: callback });
      engine = eng;
      engineModelId = variantId;
      onProgress?.({ progress: 1, text: 'Model ready.', done: true });
      return eng;
    } catch (err) {
      engine = null;
      engineModelId = null;
      let msg = String(err && err.message || err);
      if (/Invalid ShaderModule|f16 is not allowed/i.test(msg)) {
        msg = 'This browser rejected the model\'s WebGPU shader. Pick a Q4F32_1 version if the model has one, update your browser or GPU driver, or use Agent Core. Details: ' + msg;
      }
      throw new Error('The model could not start: ' + msg);
    }
  })();
  try { return await loadingPromise; } finally { loadingPromise = null; loadingModelId = null; }
}

export async function installVariant(baseId, variantId, onProgress) {
  const found = findVariantById(variantId);
  if (!found) throw new Error('Unknown model.');
  if (variantRam(found.variant) > prefs.ram) {
    throw new Error(`This model needs ${variantRam(found.variant)} GB RAM. Select ${variantRam(found.variant)} GB or more first.`);
  }
  onProgress?.({ progress: 0, text: 'Checking WebGPU…' });
  await loadNeuralModel(variantId, onProgress);
  prefs.installed = { ...prefs.installed, [variantId]: { baseId: found.model.id, quant: found.variant.quant, installedAt: Date.now() } };
  prefs.active = variantId;
  prefs.activeBase = found.model.id;
  prefs.variantChoice = { ...prefs.variantChoice, [found.model.id]: variantId };
  await savePrefs({});
  return prefs;
}

export async function activateVariant(variantId) {
  if (variantId === 'agent-core') {
    await savePrefs({ active: 'agent-core', activeBase: 'agent-core' });
    resetAgentContext();
    return prefs;
  }
  const found = findVariantById(variantId);
  if (!found) throw new Error('Unknown model.');
  if (!prefs.installed[variantId]) throw new Error('Install this model first.');
  const needRam = variantRam(found.variant);
  if (needRam > prefs.ram) throw new Error(`This model needs ${needRam} GB RAM, but this PC is set to ${prefs.ram} GB. Raise the RAM setting first.`);
  await loadNeuralModel(variantId);
  await savePrefs({ active: variantId, activeBase: found.model.id, variantChoice: { ...prefs.variantChoice, [found.model.id]: variantId } });
  resetAgentContext();
  return prefs;
}

export async function removeVariant(variantId) {
  const found = findVariantById(variantId);
  if (!found || !prefs.installed[variantId]) return prefs;
  if (engineModelId === variantId) {
    try { await engine.unload?.(); } catch (_) {}
    engine = null; engineModelId = null;
  }
  try {
    const mod = await getWebLLM();
    if (typeof mod.deleteModelAllInfoInCache === 'function') {
      try { await mod.deleteModelAllInfoInCache(variantId, mod.prebuiltAppConfig); }
      catch (_) { try { await mod.deleteModelAllInfoInCache(variantId); } catch (_) {} }
    }
  } catch (_) { /* cache cleanup is best effort */ }
  const installed = { ...prefs.installed };
  delete installed[variantId];
  const patch = { installed };
  if (prefs.active === variantId) { patch.active = 'agent-core'; patch.activeBase = 'agent-core'; }
  await savePrefs(patch);
  return prefs;
}

// ---------------------------------------------------------------------------
// agent.md memory refresh (periodic, configurable)
// ---------------------------------------------------------------------------
const MEM = { turn: 0, lastHash: null, lastInjectTurn: -999, content: '', exists: false, path: '', lastEvent: null };

export function resetMemorySession() {
  MEM.turn = 0; MEM.lastHash = null; MEM.lastInjectTurn = -999; MEM.content = ''; MEM.exists = false; MEM.path = ''; MEM.lastEvent = null;
  resetAgentContext();
}

function hashText(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16);
}

export function checkMemory({ force = false } = {}) {
  const enabled = state.settings.copilotMemory !== false;
  const every = Math.max(1, Math.min(20, Number(state.settings.copilotMemoryEvery) || 4));
  const mem = readAgentMd();
  const content = mem.exists ? String(mem.content || '') : '';
  const hash = hashText(content);
  const changed = hash !== MEM.lastHash;
  MEM.turn += 1;
  let refreshed = false;
  if (enabled) {
    const due = force || changed || MEM.lastInjectTurn < 0 || (MEM.turn - MEM.lastInjectTurn) >= every;
    if (due) {
      MEM.content = content;
      MEM.exists = mem.exists;
      MEM.path = mem.exists ? mem.path : '';
      MEM.lastHash = hash;
      MEM.lastInjectTurn = MEM.turn;
      refreshed = true;
    }
  } else {
    // Still track changes so enabling memory later refreshes right away.
    MEM.lastHash = hash;
  }
  const event = refreshed ? {
    kind: 'memory', refreshed: true, exists: mem.exists, path: mem.exists ? mem.path : '',
    bytes: mem.exists ? new Blob([content]).size : 0, changed, turn: MEM.turn, every, preview: content.slice(0, 120),
  } : null;
  MEM.lastEvent = event;
  return {
    enabled, exists: MEM.exists, path: MEM.path, content: MEM.content,
    promptContent: enabled ? MEM.content : '', refreshed, event, every, turn: MEM.turn,
  };
}

export function getMemoryState() {
  return { enabled: state.settings.copilotMemory !== false, every: Number(state.settings.copilotMemoryEvery) || 4, turn: MEM.turn, lastInjectTurn: MEM.lastInjectTurn, content: MEM.content, exists: MEM.exists, path: MEM.path };
}

// ---------------------------------------------------------------------------
// Turns
// ---------------------------------------------------------------------------
function shrinkResult(res) {
  try {
    const out = { ok: !!res.ok, summary: res.summary || '' };
    if (res.error) out.error = res.error;
    for (const k of ['content', 'output', 'text', 'items', 'apps', 'windows', 'matches', 'interactive', 'path', 'name', 'value', 'exists', 'folder', 'settings', 'price']) {
      if (res[k] !== undefined) out[k] = res[k];
    }
    if (res.note) out.note = res.note;
    let s = JSON.stringify(out);
    if (s.length > 6500) return { ok: out.ok, summary: (out.summary || '').slice(0, 2000), cut: s.slice(0, 6000) + '…[cut]' };
    return JSON.parse(s);
  } catch (_) { return { ok: !!res.ok, summary: res.summary || '', error: res.error || '' }; }
}

function buildSystemPrompt(active, memory) {
  const u = state.user || {};
  const appLines = ALL_APPS.map(a => `- ${a.name} (id: ${a.id})${a.desc ? ': ' + a.desc : ''}`).join('\n');
  const branch = getBranchCatalog().map(a => `- ${a.name} (id: ${a.id}, from ${a.source === 'github' ? 'GitHub branch ' + a.branch : 'live build'})`).join('\n');
  const wins = WM.getWindows().map(w => `${appMeta(w.appId).name}: "${w.title}"`).join('; ') || 'none';
  const now = new Date().toLocaleString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const memBlock = state.settings.copilotMemory !== false && memory.promptContent
    ? `\nUser memory file agent.md (user-written facts and preferences — follow them):\n<<<AGENT_MD\n${memory.promptContent.slice(0, 8000)}\nAGENT_MD>>>\n`
    : '';
  return `You are Copilot inside a Windows 11 web recreation. You can control the desktop with tools.
User: ${u.displayName || u.username || 'User'} (${u.username || 'user'}). Now: ${now}.
Open windows: ${wins}.
Model: ${active.name} (${active.builtin ? 'built-in tool agent' : ratingText({ ...active.model.ratings })}).
Apps:
${appLines}
GitHub branch apps:
${branch}
${memBlock}
Rules:
- Use the tools to inspect and act. Never claim you opened, changed, created or read something unless a tool result says it worked.
- For app/file/terminal/settings tasks, call the right tool instead of guessing. Read a tool result before the next step.
- If the user asks about an open app screen, call ui_inspect first, then ui_action to click or fill elements.
- Respect agent.md memory when present. Keep answers short, clear and in the user's language. Use plain text, not tables.
- When a request is done, summarize what changed in 1-3 short sentences.`;
}

function parseToolJson(content) {
  if (!content) return null;
  let txt = String(content).trim();
  const fence = txt.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) txt = fence[1].trim();
  if (!txt.startsWith('{')) {
    const start = txt.indexOf('{'); const end = txt.lastIndexOf('}');
    if (start >= 0 && end > start) txt = txt.slice(start, end + 1); else return null;
  }
  try {
    const obj = JSON.parse(txt);
    const name = obj.tool || obj.name || obj.action?.tool;
    const args = obj.args || obj.arguments || obj.parameters || {};
    if (typeof name === 'string' && TOOL_SPECS.some(t => t.name === name)) return { name, args: args && typeof args === 'object' ? args : {} };
  } catch (_) {}
  return null;
}

function modelRequestWithWatchdog(eng, req, ms = 120000) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(async () => {
      try { await eng.interruptGenerate?.(); } catch (_) {}
      reject(new Error(`The model did not answer within ${Math.round(ms / 1000)} seconds and was stopped. Try a shorter request, a smaller model, or switch to Agent Core.`));
    }, ms);
  });
  return Promise.race([eng.chat.completions.create(req), timeout]).finally(() => clearTimeout(timer));
}

async function runNeuralModel({ active, prefs: p, text, history, memory, onTool, onEvent }) {
  const toolsLog = [];
  const doTool = async (name, args) => {
    if (state.settings.copilotControl === false) {
      const denied = { ok: false, summary: 'App control is turned off', error: 'Copilot app control is disabled in Options. The user must turn it on.' };
      const entry = { name, ok: false, summary: denied.summary, error: denied.error };
      toolsLog.push(entry); onTool?.(entry); onEvent?.({ kind: 'tool', ...entry });
      return denied;
    }
    const res = await executeTool(name, args);
    const entry = { name, ok: !!res.ok, summary: res.summary || name, error: res.error || '' };
    toolsLog.push(entry); onTool?.(entry); onEvent?.({ kind: 'tool', ...entry });
    return res;
  };

  const engineInstance = await loadNeuralModel(active.variant.id, progress => {
    onEvent?.({ kind: 'progress', modelId: active.variant.id, ...progress });
  });
  const basePrompt = buildSystemPrompt(active, memory);
  const jsonNote = `\n\nTool calling fallback: if native function calling is not available, reply ONLY with one JSON object like {"tool":"list_files","args":{"path":"Desktop"}} and wait for the tool result. Do not wrap it in text. When done, reply with normal text.`;
  let nativeTools = true;
  const messages = [
    { role: 'system', content: basePrompt },
    ...history.filter(m => m && (m.role === 'user' || m.role === 'assistant') && m.text).slice(-10).map(m => ({ role: m.role, content: String(m.text).slice(0, 3000) })),
    { role: 'user', content: text },
  ];
  const toolDefs = TOOL_SPECS.map(t => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } }));

  for (let round = 0; round < 7; round++) {
    let resp = null;
    const req = {
      messages,
      temperature: Number.isFinite(p.temperature) ? p.temperature : 0.4,
      max_tokens: p.maxTokens || 768,
    };
    if (nativeTools) { req.tools = toolDefs; req.tool_choice = 'auto'; }
    try {
      resp = await modelRequestWithWatchdog(engineInstance, req, 120000);
    } catch (err) {
      const msg = String(err && err.message || err);
      if (nativeTools && !/did not answer within/i.test(msg)) {
        nativeTools = false;
        messages[0] = { role: 'system', content: basePrompt + jsonNote };
        continue;
      }
      throw new Error('The model call failed: ' + msg);
    }
    const msg = resp?.choices?.[0]?.message || {};
    const calls = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];
    if (calls.length) {
      messages.push({ role: 'assistant', content: msg.content || '', tool_calls: calls });
      for (const call of calls) {
        let args = {};
        try { args = JSON.parse(call.function?.arguments || '{}'); } catch (_) { args = {}; }
        const name = call.function?.name || '';
        const result = await doTool(name, args);
        messages.push({ role: 'tool', tool_call_id: call.id || name, content: JSON.stringify(shrinkResult(result)) });
      }
      continue;
    }
    const embedded = parseToolJson(msg.content || '');
    if (embedded) {
      messages.push({ role: 'assistant', content: msg.content || '' });
      const result = await doTool(embedded.name, embedded.args);
      messages.push({ role: 'user', content: `Tool result for ${embedded.name}: ${JSON.stringify(shrinkResult(result))}` });
      continue;
    }
    const final = String(msg.content || '').trim();
    if (final) return { text: final, tools: toolsLog, engine: active.name };
    if (!calls.length) break;
  }
  return {
    text: toolsLog.length
      ? 'I ran the tools but did not get a final reply from the model. Check the tool results above, or try a smaller model or Agent Core.'
      : 'The model returned an empty reply. Try again, or switch to Agent Core in the Models tab.',
    tools: toolsLog, engine: active.name,
  };
}

export async function runCopilotTurn({ text, history = [], onTool, onEvent } = {}) {
  await initPrefs();
  const active = activeModelInfo(prefs);
  if (state.settings.copilotEnabled === false) {
    return { text: 'Copilot is turned off. Turn it on from Start > Copilot or in Copilot Options.', tools: [], engine: 'Copilot', error: 'disabled' };
  }
  if (!active.builtin && active.variant && variantRam(active.variant) > prefs.ram) {
    return {
      text: `${active.name} needs ${variantRam(active.variant)} GB RAM, but this PC is set to ${prefs.ram} GB. Raise the RAM setting in the Models tab, pick a smaller model, or switch to Agent Core.`,
      tools: [], engine: active.name, error: 'ram',
    };
  }
  const memory = checkMemory({ force: /agent\.md|remember|memory|forget/i.test(String(text || '')) });
  if (memory.event) onEvent?.({ ...memory.event });
  if (active.builtin) {
    const res = await runAgentCore({ text, history, memory, prefs, active, onTool, onEvent });
    return { ...res, engine: active.name, memoryEvent: memory.event };
  }
  try {
    const res = await runNeuralModel({ active, prefs, text, history, memory, onTool, onEvent });
    return { ...res, memoryEvent: memory.event };
  } catch (err) {
    const message = String(err && err.message || err);
    onEvent?.({ kind: 'error', message });
    return {
      text: `I could not run ${active.name}.\n${message}\n\nYou can try again, pick another installed model, or switch to Agent Core in the Models tab.`,
      tools: [], engine: active.name, error: message, memoryEvent: memory.event,
    };
  }
}

export async function quickAsk(prompt) {
  await initPrefs();
  if (state.settings.copilotEnabled === false) throw new Error('Copilot is turned off. Turn it on from Start > Copilot or in Copilot Options.');
  const active = activeModelInfo(prefs);
  if (!active.builtin && active.variant && variantRam(active.variant) > prefs.ram) {
    throw new Error(`${active.name} needs ${variantRam(active.variant)} GB RAM, but this PC is set to ${prefs.ram} GB. Raise the RAM setting in Copilot Models or switch to Agent Core.`);
  }
  const memory = checkMemory({ force: false });
  if (active.builtin) {
    const res = await runAgentCore({ text: prompt, history: [], memory, prefs, active });
    return res.text;
  }
  const res = await runNeuralModel({ active, prefs, text: prompt, history: [], memory });
  return res.text;
}
