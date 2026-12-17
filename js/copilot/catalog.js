// Copilot model catalog: RAM tiers, quantizations, ratings and install metadata.
// Neural models use WebLLM (MLC) prebuilt IDs; all run locally in the browser.

export const RAM_OPTIONS = [
  { gb: 2, label: '2 GB', hint: 'Light chat' },
  { gb: 4, label: '4 GB', hint: 'Everyday' },
  { gb: 8, label: '8 GB', hint: 'Smart models' },
  { gb: 16, label: '16 GB', hint: 'Large models' },
];

export const RATING_KEYS = [
  { key: 'writing', label: 'Writing' },
  { key: 'coding', label: 'Coding' },
  { key: 'thinking', label: 'Thinking' },
  { key: 'reasoning', label: 'Reasoning' },
  { key: 'tool', label: 'Tool use' },
  { key: 'speed', label: 'Speed' },
];

export const DEFAULT_PREFS = {
  ram: 4,
  active: 'agent-core',          // 'agent-core' or variant ID (e.g. Llama-3.2-1B-Instruct-q4f16_1-MLC)
  activeBase: 'agent-core',
  installed: {},                 // { [variantId]: { baseId, quant, installedAt } }
  variantChoice: {},             // { [baseId]: variantId }
  temperature: 0.4,
  maxTokens: 768,
};

const slider = {
  writing: 3, coding: 3, thinking: 4, reasoning: 4, tool: 10, speed: 10,
};

function variant(id, quant, bits, vramMB, note, extra = {}) {
  return {
    id, quant, bits, vramMB,
    label: `${quant} · ${vramMB >= 1000 ? (vramMB / 1024).toFixed(1) + ' GB' : Math.round(vramMB) + ' MB'} GPU`,
    note, qualityDelta: 0,
    speedDelta: quant === 'Q4F32_1' ? -1 : quant === 'Q0F16' ? -1 : 0,
    ratingDelta: null,
    ...extra,
  };
}

export const MODELS = [
  {
    id: 'agent-core',
    name: 'Copilot Agent Core',
    family: 'Built-in',
    paramsLabel: 'Rules + tools',
    params: 0,
    builtin: true,
    ram: 2,
    sizeLabel: '0 MB — built in',
    badge: 'Built in',
    desc: 'No download. This agent can control apps, files, Terminal, settings and read agent.md. It works offline on every PC.',
    ratings: slider,
    variants: [],
  },
  {
    id: 'smollm2-360m',
    name: 'SmolLM2 360M Instruct',
    family: 'Hugging Face SmolLM2',
    paramsLabel: '360M',
    params: 0.36,
    badge: 'Tiny',
    desc: 'Very small chat model. Fast on light PCs. Good for simple questions and tests.',
    ratings: { writing: 3, coding: 2, thinking: 3, reasoning: 2, tool: 3, speed: 10 },
    variants: [
      variant('SmolLM2-360M-Instruct-q4f16_1-MLC', 'Q4F16_1', 4.5, 376.06, '4-bit weights · f16 · 4K context'),
      variant('SmolLM2-360M-Instruct-q4f32_1-MLC', 'Q4F32_1', 4.5, 579.61, '4-bit weights · f32 · more GPU support'),
    ],
  },
  {
    id: 'qwen2.5-0.5b',
    name: 'Qwen2.5 0.5B Instruct',
    family: 'Alibaba Qwen2.5',
    paramsLabel: '0.5B',
    params: 0.5,
    badge: 'Light',
    desc: 'Small multilingual model. Fits a 2 GB PC at 4-bit.',
    ratings: { writing: 4, coding: 4, thinking: 4, reasoning: 4, tool: 4, speed: 9 },
    variants: [
      variant('Qwen2.5-0.5B-Instruct-q4f16_1-MLC', 'Q4F16_1', 4.5, 944.62, '4-bit weights · f16 · 4K context'),
      variant('Qwen2.5-0.5B-Instruct-q4f32_1-MLC', 'Q4F32_1', 4.5, 1060.2, '4-bit weights · f32 · more GPU support'),
      variant('Qwen2.5-0.5B-Instruct-q0f16-MLC', 'Q0F16', 16, 1624.12, '16-bit weights · higher quality', { qualityDelta: 1 }),
      variant('Qwen2.5-0.5B-Instruct-q0f32-MLC', 'Q0F32', 32, 2654.75, '32-bit weights · full precision', { qualityDelta: 1, speedDelta: -2 }),
    ],
  },
  {
    id: 'llama-3.2-1b',
    name: 'Llama 3.2 1B Instruct',
    family: 'Meta Llama',
    paramsLabel: '1B',
    params: 1.0,
    badge: 'Recommended',
    desc: 'Balanced small model. Good writing and answers, and works well with agent tools.',
    ratings: { writing: 6, coding: 5, thinking: 5, reasoning: 5, tool: 6, speed: 8 },
    variants: [
      variant('Llama-3.2-1B-Instruct-q4f16_1-MLC', 'Q4F16_1', 4.5, 879.04, '4-bit weights · f16 · 4K context'),
      variant('Llama-3.2-1B-Instruct-q4f32_1-MLC', 'Q4F32_1', 4.5, 1128.82, '4-bit weights · f32 · more GPU support'),
      variant('Llama-3.2-1B-Instruct-q0f16-MLC', 'Q0F16', 16, 2573.13, '16-bit weights · higher quality', { qualityDelta: 1 }),
      variant('Llama-3.2-1B-Instruct-q0f32-MLC', 'Q0F32', 32, 5106.26, '32-bit weights · full precision', { qualityDelta: 1, speedDelta: -2 }),
    ],
  },
  {
    id: 'qwen2.5-1.5b',
    name: 'Qwen2.5 1.5B Instruct',
    family: 'Alibaba Qwen2.5',
    paramsLabel: '1.5B',
    params: 1.5,
    badge: 'Light',
    desc: 'Good multilingual writing and coding basics for 4 GB PCs.',
    ratings: { writing: 6, coding: 6, thinking: 6, reasoning: 6, tool: 6, speed: 7 },
    variants: [
      variant('Qwen2.5-1.5B-Instruct-q4f16_1-MLC', 'Q4F16_1', 4.5, 1629.75, '4-bit weights · f16 · 4K context'),
      variant('Qwen2.5-1.5B-Instruct-q4f32_1-MLC', 'Q4F32_1', 4.5, 1888.97, '4-bit weights · f32 · more GPU support'),
    ],
  },
  {
    id: 'llama-3.2-3b',
    name: 'Llama 3.2 3B Instruct',
    family: 'Meta Llama',
    paramsLabel: '3B',
    params: 3.0,
    badge: 'Smart',
    desc: 'Strong small assistant for writing and everyday tasks.',
    ratings: { writing: 7, coding: 6, thinking: 6, reasoning: 6, tool: 7, speed: 6 },
    variants: [
      variant('Llama-3.2-3B-Instruct-q4f16_1-MLC', 'Q4F16_1', 4.5, 2263.69, '4-bit weights · f16 · 4K context'),
      variant('Llama-3.2-3B-Instruct-q4f32_1-MLC', 'Q4F32_1', 4.5, 2951.51, '4-bit weights · f32 · more GPU support'),
    ],
  },
  {
    id: 'qwen2.5-3b',
    name: 'Qwen2.5 3B Instruct',
    family: 'Alibaba Qwen2.5',
    paramsLabel: '3B',
    params: 3.0,
    badge: 'Smart',
    desc: 'Strong coding, math and reasoning for its size.',
    ratings: { writing: 7, coding: 7, thinking: 7, reasoning: 7, tool: 7, speed: 5 },
    variants: [
      variant('Qwen2.5-3B-Instruct-q4f16_1-MLC', 'Q4F16_1', 4.5, 2504.76, '4-bit weights · f16 · 4K context'),
      variant('Qwen2.5-3B-Instruct-q4f32_1-MLC', 'Q4F32_1', 4.5, 2893.64, '4-bit weights · f32 · more GPU support'),
    ],
  },
  {
    id: 'phi-3.5-mini',
    name: 'Phi-3.5 Mini Instruct',
    family: 'Microsoft Phi',
    paramsLabel: '3.8B',
    params: 3.8,
    badge: 'Reasoning',
    desc: 'Good instruction following and reasoning. The 1K variant fits 4 GB PCs.',
    ratings: { writing: 7, coding: 7, thinking: 7, reasoning: 7, tool: 6, speed: 5 },
    variants: [
      variant('Phi-3.5-mini-instruct-q4f16_1-MLC-1k', 'Q4F16_1', 4.5, 2520.07, '4-bit weights · f16 · 1K context', { ratingDelta: { thinking: -1, reasoning: -1 }, context: '1K' }),
      variant('Phi-3.5-mini-instruct-q4f16_1-MLC', 'Q4F16_1', 4.5, 3672.07, '4-bit weights · f16 · 4K context'),
      variant('Phi-3.5-mini-instruct-q4f32_1-MLC', 'Q4F32_1', 4.5, 5483.12, '4-bit weights · f32 · more GPU support'),
    ],
  },
  {
    id: 'qwen2.5-7b',
    name: 'Qwen2.5 7B Instruct',
    family: 'Alibaba Qwen2.5',
    paramsLabel: '7B',
    params: 7.0,
    badge: 'Powerful',
    desc: 'Best all-round open model here for writing, coding and reasoning.',
    ratings: { writing: 8, coding: 8, thinking: 8, reasoning: 8, tool: 8, speed: 3 },
    variants: [
      variant('Qwen2.5-7B-Instruct-q4f16_1-MLC', 'Q4F16_1', 4.5, 5106.67, '4-bit weights · f16 · 4K context'),
      variant('Qwen2.5-7B-Instruct-q4f32_1-MLC', 'Q4F32_1', 4.5, 5900.09, '4-bit weights · f32 · 16 GB recommended'),
    ],
  },
  {
    id: 'mistral-7b',
    name: 'Mistral 7B Instruct v0.3',
    family: 'Mistral AI',
    paramsLabel: '7B',
    params: 7.0,
    badge: 'Powerful',
    desc: 'Popular 7B model with strong writing and instruction following.',
    ratings: { writing: 8, coding: 7, thinking: 7, reasoning: 8, tool: 7, speed: 3 },
    variants: [
      variant('Mistral-7B-Instruct-v0.3-q4f16_1-MLC', 'Q4F16_1', 4.5, 4573.39, '4-bit weights · f16 · 4K context'),
      variant('Mistral-7B-Instruct-v0.3-q4f32_1-MLC', 'Q4F32_1', 4.5, 5619.27, '4-bit weights · f32 · 16 GB recommended'),
    ],
  },
  {
    id: 'llama-3.1-8b',
    name: 'Llama 3.1 8B Instruct',
    family: 'Meta Llama',
    paramsLabel: '8B',
    params: 8.0,
    badge: 'Powerful',
    desc: 'Large assistant for deep writing, coding and analysis. 1K variants save memory.',
    ratings: { writing: 8, coding: 8, thinking: 8, reasoning: 8, tool: 8, speed: 3 },
    variants: [
      variant('Llama-3.1-8B-Instruct-q4f16_1-MLC-1k', 'Q4F16_1', 4.5, 4598.34, '4-bit weights · f16 · 1K context', { ratingDelta: { thinking: -1, reasoning: -1 }, context: '1K' }),
      variant('Llama-3.1-8B-Instruct-q4f32_1-MLC-1k', 'Q4F32_1', 4.5, 5295.7, '4-bit weights · f32 · 1K context', { ratingDelta: { thinking: -1, reasoning: -1 }, context: '1K' }),
      variant('Llama-3.1-8B-Instruct-q4f16_1-MLC', 'Q4F16_1', 4.5, 5001.0, '4-bit weights · f16 · 4K context'),
      variant('Llama-3.1-8B-Instruct-q4f32_1-MLC', 'Q4F32_1', 4.5, 6101.01, '4-bit weights · f32 · 16 GB recommended'),
    ],
  },
  {
    id: 'hermes-3-8b',
    name: 'Hermes 3 Llama 3.1 8B',
    family: 'Nous Research',
    paramsLabel: '8B',
    params: 8.0,
    badge: 'Agent',
    desc: 'Tuned for tool use, structured output and agent tasks.',
    ratings: { writing: 8, coding: 8, thinking: 7, reasoning: 8, tool: 9, speed: 3 },
    variants: [
      variant('Hermes-3-Llama-3.1-8B-q4f16_1-MLC', 'Q4F16_1', 4.5, 4876.13, '4-bit weights · f16 · 4K context'),
      variant('Hermes-3-Llama-3.1-8B-q4f32_1-MLC', 'Q4F32_1', 4.5, 5779.27, '4-bit weights · f32 · 16 GB recommended'),
    ],
  },
  {
    id: 'gemma-2-9b',
    name: 'Gemma 2 9B Instruct',
    family: 'Google Gemma',
    paramsLabel: '9B',
    params: 9.0,
    badge: 'Powerful',
    desc: 'Large model with strong writing and reasoning. Needs a 16 GB PC.',
    ratings: { writing: 8, coding: 7, thinking: 8, reasoning: 8, tool: 7, speed: 2 },
    variants: [
      variant('gemma-2-9b-it-q4f16_1-MLC', 'Q4F16_1', 4.5, 6422.01, '4-bit weights · f16 · 4K context'),
      variant('gemma-2-9b-it-q4f32_1-MLC', 'Q4F32_1', 4.5, 8383.33, '4-bit weights · f32 · 16 GB recommended'),
    ],
  },
];

export function getModel(baseId) {
  return MODELS.find(m => m.id === baseId) || null;
}

export function findVariantById(variantId) {
  for (const model of MODELS) {
    const v = model.variants.find(x => x.id === variantId);
    if (v) return { model, variant: v };
  }
  return null;
}

export function defaultVariant(model) {
  if (!model || !model.variants.length) return null;
  const preferred = model.variants.find(v => v.quant === 'Q4F16_1' && !v.context) || model.variants.find(v => v.quant === 'Q4F16_1') || model.variants[0];
  return preferred;
}

export function ramForVram(vramMB) {
  if (vramMB <= 1250) return 2;
  if (vramMB <= 3000) return 4;
  if (vramMB <= 5500) return 8;
  return 16;
}

export function variantRam(v) {
  return v ? ramForVram(v.vramMB) : 2;
}

export function variantDownloadGB(model, v) {
  if (!v || !model || !model.params) return 0;
  return Math.max(0.1, (model.params * v.bits / 8) * 1.15);
}

export function formatGB(n) {
  if (n >= 1) return `${n.toFixed(1)} GB`;
  return `${Math.round(n * 1024)} MB`;
}

export function variantRatings(model, v) {
  const out = { ...model.ratings };
  if (v) {
    const q = v.qualityDelta || 0;
    for (const k of ['writing', 'coding', 'thinking', 'reasoning', 'tool']) out[k] = Math.min(10, (out[k] || 0) + q);
    if (v.speedDelta) out.speed = Math.min(10, (out.speed || 0) + v.speedDelta);
    if (v.ratingDelta) for (const [k, d] of Object.entries(v.ratingDelta)) out[k] = Math.max(1, Math.min(10, (out[k] || 0) + d));
    if (v.context === '1K') out.speed = Math.max(1, Math.min(10, (out.speed || 0) + 1));
  }
  return out;
}

export function activeModelInfo(prefs) {
  if (!prefs || prefs.active === 'agent-core' || !prefs.active) {
    return { builtin: true, baseId: 'agent-core', model: getModel('agent-core'), variant: null, name: 'Copilot Agent Core' };
  }
  const found = findVariantById(prefs.active);
  if (!found) return { builtin: true, baseId: 'agent-core', model: getModel('agent-core'), variant: null, name: 'Copilot Agent Core' };
  return { builtin: false, baseId: found.model.id, model: found.model, variant: found.variant, name: `${found.model.name} · ${found.variant.quant}${found.variant.context ? ' ' + found.variant.context : ''}` };
}

export function ratingText(ratings) {
  return RATING_KEYS.map(r => `${r.label}: ${ratings[r.key] ?? 0}/10`).join(' · ');
}
