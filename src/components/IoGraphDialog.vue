<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import Modal from './Modal.vue';
import { closeDialog, getClient, state, toast } from '../store';
import type { IoGraphResult } from '../types';
import { downloadBlob, formatBytes, formatCount, formatDuration } from '../utils/format';
import { iconUrl } from '../utils/icons';

type YAxis = 'packets' | 'bytes' | 'bits';
type GraphStyle = 'line' | 'bar';

interface SeriesConfig {
  id: number;
  enabled: boolean;
  color: string;
  filter: string;
  yAxis: YAxis;
  style: GraphStyle;
  values: number[];
}

const PALETTE = ['#1f8a70', '#2f6fd6', '#d9534f', '#e08a00'];
const INTERVALS = [
  { label: '10 ms', value: 10 },
  { label: '100 ms', value: 100 },
  { label: '1 s', value: 1000 },
  { label: '10 s', value: 10000 },
  { label: '1 min', value: 60000 },
];
const CHART_H = 318;
const PAD = { left: 64, right: 20, top: 18, bottom: 36 };
const MAX_SERIES = 4;

let nextId = 1;
const series = ref<SeriesConfig[]>([
  { id: nextId++, enabled: true, color: PALETTE[0], filter: '', yAxis: 'packets', style: 'line', values: [] },
]);
const intervalMs = ref(1000);
const limitToFilter = ref(false);
const loading = ref(false);
const error = ref('');
const hasPlotted = ref(false);
const chartWrap = ref<HTMLElement | null>(null);
const svgEl = ref<SVGSVGElement | null>(null);
const chartW = ref(860);
const hoverIndex = ref<number | null>(null);
let loadTimer: ReturnType<typeof setTimeout> | null = null;
let loadEpoch = 0;
let resizeObserver: ResizeObserver | null = null;

const appliedFilter = computed(() => state.appliedFilter.trim());
const enabledSeries = computed(() => series.value.filter((s) => s.enabled));

const count = computed(() => {
  let max = 0;
  for (const s of enabledSeries.value) max = Math.max(max, s.values.length);
  return max;
});

const maxValue = computed(() => {
  let max = 0;
  for (const s of enabledSeries.value) for (const v of s.values) if (v > max) max = v;
  return max;
});

function niceMax(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 1;
  const exponent = Math.floor(Math.log10(value));
  const fraction = value / 10 ** exponent;
  const niceFraction = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 2.5 ? 2.5 : fraction <= 5 ? 5 : 10;
  return niceFraction * 10 ** exponent;
}

const plot = computed(() => {
  const width = Math.max(480, chartW.value);
  const height = CHART_H;
  const left = PAD.left;
  const right = PAD.right;
  const top = PAD.top;
  const bottom = PAD.bottom;
  const plotW = Math.max(10, width - left - right);
  const plotH = Math.max(10, height - top - bottom);
  const n = Math.max(0, count.value);
  const yMax = niceMax(maxValue.value);
  const band = n > 0 ? plotW / n : plotW;
  const xCenter = (i: number) => left + (i + 0.5) * band;
  const y = (v: number) => top + plotH - (Math.max(0, v) / yMax) * plotH;
  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => {
    const value = yMax * f;
    return { value, y: top + plotH - f * plotH, label: compactNumber(value) };
  });
  const xTickCount = n > 0 ? Math.min(6, n) : 0;
  const xTicks: { i: number; x: number; label: string }[] = [];
  for (let t = 0; t < xTickCount; t++) {
    const i = xTickCount === 1 ? 0 : Math.round((t / (xTickCount - 1)) * (n - 1));
    xTicks.push({ i, x: xCenter(i), label: axisTime(i * intervalMs.value / 1000) });
  }
  const paths = enabledSeries.value.map((s, si) => {
    const pts = Array.from({ length: n }, (_, i) => {
      const v = s.values[i] ?? 0;
      return { x: xCenter(i), y: y(v), v };
    });
    const d = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' ');
    const bars = s.style === 'bar' && n > 0
      ? pts.map((p, i) => {
          const inset = si * Math.min(3, band * 0.12);
          const bw = Math.max(1.5, (band * 0.72) / Math.max(1, enabledSeries.value.filter((x) => x.style === 'bar').length) - 1);
          return { x: left + i * band + inset + 1, y: p.y, w: bw, h: Math.max(0, top + plotH - p.y), v: p.v };
        })
      : [];
    return { id: s.id, color: s.color, style: s.style, d, pts, bars };
  });
  return { width, height, left, top, plotW, plotH, n, yMax, band, xCenter, y, yTicks, xTicks, paths };
});

function compactNumber(v: number): string {
  if (v === 0) return '0';
  if (v >= 1e9) return `${(v / 1e9).toFixed(v % 1e9 === 0 ? 0 : 1)}G`;
  if (v >= 1e6) return `${(v / 1e6).toFixed(v % 1e6 === 0 ? 0 : 1)}M`;
  if (v >= 1e3) return `${(v / 1e3).toFixed(v % 1e3 === 0 ? 0 : 1)}k`;
  if (v < 1) return v.toFixed(2);
  if (!Number.isInteger(v)) return v.toFixed(1);
  return String(v);
}

function axisTime(seconds: number): string {
  if (seconds < 60) return `${seconds < 1 ? seconds.toFixed(2) : seconds.toFixed(seconds % 1 === 0 ? 0 : 1)}s`;
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function unitLabel(axis: YAxis): string {
  return axis === 'packets' ? 'Packets' : axis === 'bytes' ? 'Bytes' : 'Bits';
}

function formatValue(axis: YAxis, value: number): string {
  if (axis === 'packets') return `${formatCount(value)} packets`;
  if (axis === 'bytes') return formatBytes(value, 2);
  const v = Number(value) || 0;
  if (v >= 1e9) return `${(v / 1e9).toFixed(2)} Gb`;
  if (v >= 1e6) return `${(v / 1e6).toFixed(2)} Mb`;
  if (v >= 1e3) return `${(v / 1e3).toFixed(2)} kb`;
  return `${v.toFixed(0)} b`;
}

function seriesLabel(s: SeriesConfig): string {
  return `${unitLabel(s.yAxis)}${s.filter.trim() ? ` · ${s.filter.trim()}` : ' · all packets'}`;
}

async function load() {
  const epoch = ++loadEpoch;
  error.value = '';
  const active = series.value.filter((s) => s.enabled);
  if (!active.length) {
    for (const s of series.value) s.values = [];
    hasPlotted.value = true;
    loading.value = false;
    return;
  }
  loading.value = true;
  try {
    const client = getClient();
    const req: Record<string, string> = { interval: String(intervalMs.value) };
    const globalFilter = limitToFilter.value ? appliedFilter.value : '';
    for (let i = 0; i < active.length; i++) {
      const parts: string[] = [];
      if (globalFilter) parts.push(`(${globalFilter})`);
      if (active[i].filter.trim()) parts.push(`(${active[i].filter.trim()})`);
      const filter = parts.join(' && ');
      if (filter) {
        const check = await client.call<{ ok: boolean; error: string }>('checkFilter', filter);
        if (epoch !== loadEpoch) return;
        if (!check.ok) {
          error.value = `Series ${i + 1}: ${check.error || 'invalid display filter'}`;
          loading.value = false;
          return;
        }
      }
      req[`graph${i}`] = active[i].yAxis;
      req[`filter${i}`] = filter;
    }
    const result = await client.call<IoGraphResult>('iograph', req);
    if (epoch !== loadEpoch) return;
    if (result.error) {
      error.value = result.error;
      loading.value = false;
      return;
    }
    for (const s of series.value) s.values = [];
    active.forEach((s, i) => {
      s.values = result.iograph[i]?.items ?? [];
    });
    hasPlotted.value = true;
  } catch (err) {
    if (epoch !== loadEpoch) return;
    error.value = err instanceof Error ? err.message : String(err);
  } finally {
    if (epoch === loadEpoch) loading.value = false;
  }
}

function scheduleLoad(delay = 350) {
  if (loadTimer) clearTimeout(loadTimer);
  loadTimer = setTimeout(() => {
    loadTimer = null;
    void load();
  }, delay);
}

function addSeries() {
  if (series.value.length >= MAX_SERIES) return;
  const color = PALETTE[series.value.length % PALETTE.length];
  series.value.push({ id: nextId++, enabled: true, color, filter: '', yAxis: 'packets', style: 'line', values: [] });
}

function removeSeries(id: number) {
  if (series.value.length <= 1) return;
  series.value = series.value.filter((s) => s.id !== id);
}

function onChartMove(event: PointerEvent) {
  const el = chartWrap.value;
  if (!el || !plot.value.n) return;
  const rect = el.getBoundingClientRect();
  const x = event.clientX - rect.left;
  const idx = Math.floor((x - plot.value.left) / plot.value.band);
  hoverIndex.value = Math.max(0, Math.min(plot.value.n - 1, idx));
}

function hoverTime(): { start: string; end: string } {
  const i = hoverIndex.value ?? 0;
  const start = (i * intervalMs.value) / 1000;
  const end = ((i + 1) * intervalMs.value) / 1000;
  return { start: `${start.toFixed(start % 1 === 0 ? 0 : 2)} s`, end: `${end.toFixed(end % 1 === 0 ? 0 : 2)} s` };
}

const hoverX = computed(() => (hoverIndex.value === null ? 0 : plot.value.xCenter(hoverIndex.value)));
const tooltipStyle = computed(() => {
  const x = Math.min(Math.max(12, hoverX.value + 14), plot.value.width - 250);
  return { left: `${x}px`, top: '14px' };
});

function exportSvg() {
  const svg = svgEl.value;
  if (!svg) return;
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.querySelectorAll('.chart-hover').forEach((el) => el.remove());
  const source = new XMLSerializer().serializeToString(clone);
  downloadBlob(`<?xml version="1.0" encoding="UTF-8"?>\n${source}`, `${(state.capture.name || 'capture').replace(/\.[^.]+$/, '')}-io-graph.svg`, 'image/svg+xml');
}

function copyCsv() {
  const n = count.value;
  const active = enabledSeries.value;
  const header = ['interval_start_s', 'interval_end_s', ...active.map((s) => seriesLabel(s))].join(',');
  const rows: string[] = [header];
  for (let i = 0; i < n; i++) {
    const start = (i * intervalMs.value) / 1000;
    const end = ((i + 1) * intervalMs.value) / 1000;
    rows.push([start, end, ...active.map((s) => s.values[i] ?? 0)].join(','));
  }
  navigator.clipboard
    .writeText(rows.join('\n'))
    .then(() => {
      error.value = '';
      toast('I/O graph data copied as CSV.', 'success');
    })
    .catch(() => {
      error.value = 'The browser blocked clipboard access.';
    });
}

const chartColors = computed(() => {
  const dark = state.effectiveTheme === 'dark';
  return {
    bg: dark ? '#1f2329' : '#ffffff',
    grid: dark ? '#39414c' : '#dfe4ea',
    axis: dark ? '#8f9aa8' : '#657080',
    text: dark ? '#e7eaee' : '#1d232b',
    guide: dark ? '#7f8b9b' : '#8792a2',
  };
});

const themeStyle = computed(() => ({
  '--chart-bg': chartColors.value.bg,
}));

watch(
  () => [JSON.stringify(series.value.map((s) => ({ enabled: s.enabled, filter: s.filter, yAxis: s.yAxis, style: s.style }))), intervalMs.value, limitToFilter.value],
  () => scheduleLoad(350)
);

onMounted(() => {
  const measure = () => {
    if (chartWrap.value) chartW.value = Math.max(480, chartWrap.value.clientWidth);
  };
  nextTick(() => {
    measure();
    if (typeof ResizeObserver !== 'undefined' && chartWrap.value) {
      resizeObserver = new ResizeObserver(measure);
      resizeObserver.observe(chartWrap.value);
    }
  });
  void load();
});

onBeforeUnmount(() => {
  if (loadTimer) clearTimeout(loadTimer);
  resizeObserver?.disconnect();
});
</script>

<template>
  <Modal
    title="I/O Graph"
    subtitle="Packets, bytes and bits over time from Wireshark's IO graph tap"
    icon="view-aggregation"
    width="1060px"
    height="88vh"
    @close="closeDialog"
  >
    <div class="iograph-dialog">
      <div ref="chartWrap" class="iograph-chart" :style="themeStyle" @pointermove="onChartMove" @pointerleave="hoverIndex = null">
        <svg
          ref="svgEl"
          :width="plot.width"
          :height="plot.height"
          :viewBox="`0 0 ${plot.width} ${plot.height}`"
          role="img"
          :aria-label="`I/O graph with ${enabledSeries.length} series over ${count} intervals`"
          xmlns="http://www.w3.org/2000/svg"
        >
          <rect x="0" y="0" :width="plot.width" :height="plot.height" :fill="chartColors.bg" />
          <g class="chart-grid">
            <template v-for="tick in plot.yTicks" :key="tick.label + tick.y">
              <line :x1="plot.left" :x2="plot.left + plot.plotW" :y1="tick.y" :y2="tick.y" :stroke="chartColors.grid" stroke-width="1" stroke-dasharray="3 3" />
              <text :x="plot.left - 8" :y="tick.y + 4" text-anchor="end" :fill="chartColors.axis" font-size="11" font-family="Segoe UI, system-ui, sans-serif">{{ tick.label }}</text>
            </template>
          </g>
          <line :x1="plot.left" :x2="plot.left" :y1="plot.top" :y2="plot.top + plot.plotH" :stroke="chartColors.axis" stroke-width="1" />
          <line :x1="plot.left" :x2="plot.left + plot.plotW" :y1="plot.top + plot.plotH" :y2="plot.top + plot.plotH" :stroke="chartColors.axis" stroke-width="1" />
          <g class="chart-x">
            <template v-for="tick in plot.xTicks" :key="tick.i">
              <line :x1="tick.x" :x2="tick.x" :y1="plot.top + plot.plotH" :y2="plot.top + plot.plotH + 4" :stroke="chartColors.axis" stroke-width="1" />
              <text :x="tick.x" :y="plot.top + plot.plotH + 19" text-anchor="middle" :fill="chartColors.axis" font-size="11" font-family="Segoe UI, system-ui, sans-serif">{{ tick.label }}</text>
            </template>
          </g>

          <g v-for="path in plot.paths" :key="path.id">
            <template v-if="path.style === 'line'">
              <path :d="path.d" fill="none" :stroke="path.color" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />
              <circle v-for="(p, i) in path.pts" v-if="plot.n <= 28" :key="i" :cx="p.x" :cy="p.y" r="2.6" :fill="path.color" :stroke="chartColors.bg" stroke-width="1" />
            </template>
            <template v-else>
              <rect v-for="(b, i) in path.bars" :key="i" :x="b.x" :y="b.y" :width="b.w" :height="b.h" :fill="path.color" fill-opacity="0.72" :stroke="path.color" stroke-width="0.6" />
            </template>
          </g>

          <g v-if="hoverIndex !== null && plot.n > 0" class="chart-hover">
            <line :x1="hoverX" :x2="hoverX" :y1="plot.top" :y2="plot.top + plot.plotH" :stroke="chartColors.guide" stroke-width="1" stroke-dasharray="2 3" />
            <template v-for="s in enabledSeries" :key="s.id">
              <circle
                v-if="plot.n > 0"
                :cx="hoverX"
                :cy="plot.y(s.values[hoverIndex] ?? 0)"
                r="3.8"
                :fill="s.color"
                :stroke="chartColors.bg"
                stroke-width="1.5"
              />
            </template>
          </g>

          <text :x="plot.left" :y="12" :fill="chartColors.axis" font-size="10.5" font-family="Segoe UI, system-ui, sans-serif">packets / bytes / bits</text>
        </svg>

        <div class="iograph-legend" v-if="enabledSeries.length">
          <span v-for="s in enabledSeries" :key="s.id" class="legend-item">
            <i :style="{ background: s.color }"></i>{{ seriesLabel(s) }}
          </span>
        </div>

        <div v-if="loading" class="iograph-loading"><span class="mini-spinner" aria-hidden="true"></span> Computing graph…</div>
        <div v-else-if="!enabledSeries.length" class="iograph-empty">Enable at least one series to draw a graph.</div>
        <div v-else-if="hasPlotted && count === 0 && !error" class="iograph-empty">No data to plot. Try a wider time capture or a different filter.</div>

        <div v-if="hoverIndex !== null && count > 0" class="iograph-tooltip" :style="tooltipStyle">
          <div class="tt-time">{{ hoverTime().start }} – {{ hoverTime().end }}</div>
          <div v-for="s in enabledSeries" :key="s.id" class="tt-row">
            <i :style="{ background: s.color }"></i>
            <span class="tt-label">{{ seriesLabel(s) }}</span>
            <strong>{{ formatValue(s.yAxis, s.values[hoverIndex] ?? 0) }}</strong>
          </div>
        </div>
      </div>

      <div class="iograph-controls">
        <div class="io-series-head">
          <span>Series</span>
          <span>Display filter</span>
          <span>Y axis</span>
          <span>Style</span>
          <span></span>
        </div>
        <div v-for="(s, i) in series" :key="s.id" class="io-series-row" :class="{ disabled: !s.enabled }">
          <label class="io-enable" :title="s.enabled ? 'Hide this series' : 'Show this series'">
            <input v-model="s.enabled" type="checkbox" />
            <span class="io-dot" :style="{ background: s.color }"></span>
            <span class="io-num">{{ i + 1 }}</span>
          </label>
          <input v-model="s.filter" type="text" class="field-input mono" placeholder="All packets (empty = no filter)" aria-label="Display filter for series {{ i + 1 }}" spellcheck="false" />
          <select v-model="s.yAxis" class="field-select" :aria-label="`Y axis for series ${i + 1}`">
            <option value="packets">Packets</option>
            <option value="bytes">Bytes</option>
            <option value="bits">Bits</option>
          </select>
          <select v-model="s.style" class="field-select" :aria-label="`Style for series ${i + 1}`">
            <option value="line">Line</option>
            <option value="bar">Bar</option>
          </select>
          <button type="button" class="io-remove" :disabled="series.length <= 1" title="Remove this series" aria-label="Remove series" @click="removeSeries(s.id)">×</button>
        </div>
        <div class="io-controls-foot">
          <button type="button" class="icon-text-btn" :disabled="series.length >= MAX_SERIES" title="Add a graph series (up to 4)" @click="addSeries">
            <img :src="iconUrl('list-add')" alt="" />
            Add series
          </button>
          <label class="io-inline">
            <span>Interval</span>
            <select v-model.number="intervalMs" class="field-select">
              <option v-for="opt in INTERVALS" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
            </select>
          </label>
          <label class="check-label" :title="appliedFilter ? 'Only count packets that pass the current display filter' : 'Apply a display filter first to limit the graph'">
            <input v-model="limitToFilter" type="checkbox" :disabled="!appliedFilter" />
            Limit to display filter
          </label>
          <span class="foot-spacer"></span>
          <span v-if="state.capture.summary" class="io-duration">Capture duration {{ formatDuration(state.capture.summary.elapsed_time) }}</span>
          <button type="button" class="icon-text-btn" :disabled="loading" @click="load">Refresh</button>
        </div>
        <div v-if="error" class="io-error" role="alert">{{ error }}</div>
      </div>
    </div>

    <template #footer>
      <button type="button" class="btn" :disabled="!count" @click="copyCsv">Copy CSV</button>
      <button type="button" class="btn" :disabled="!count" @click="exportSvg">Save graph as SVG</button>
      <span class="foot-spacer"></span>
      <button type="button" class="btn primary" @click="closeDialog">Close</button>
    </template>
  </Modal>
</template>
