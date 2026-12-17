<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch, type CSSProperties } from 'vue';
import {
  clearFilter,
  headerLabels,
  selectFirstPacket,
  selectFrame,
  selectLastPacket,
  setColumnWidth,
  sortedRows,
  state,
  stepSelection,
  toggleSort,
} from '../store';
import type { FrameRow } from '../types';
import { formatTimeColumn, hexColor } from '../utils/format';
import { iconUrl } from '../utils/icons';

const emit = defineEmits<{ (e: 'context-menu', payload: { event: MouseEvent; row: FrameRow }): void }>();

const ROW_H = 21;
const HEADER_H = 25;
const OVERSCAN = 8;

const scroller = ref<HTMLDivElement | null>(null);
const viewportH = ref(360);
const viewportW = ref(900);
const scrollTop = ref(0);

const rows = computed(() => sortedRows.value);
const first6Width = computed(() => state.columnWidths.slice(0, 6).reduce((sum, w) => sum + w, 0));
const innerWidth = computed(() => Math.max(viewportW.value, first6Width.value + state.columnWidths[6]));
const infoWidth = computed(() => Math.max(140, innerWidth.value - first6Width.value));
const widths = computed(() => [...state.columnWidths.slice(0, 6), infoWidth.value]);
const totalHeight = computed(() => rows.value.length * ROW_H);

const startIndex = computed(() => Math.max(0, Math.floor((scrollTop.value - HEADER_H) / ROW_H) - OVERSCAN));
const endIndex = computed(() =>
  Math.min(rows.value.length, Math.ceil((scrollTop.value - HEADER_H + viewportH.value) / ROW_H) + OVERSCAN)
);
const visible = computed(() => {
  const out: { row: FrameRow; index: number; top: number }[] = [];
  for (let i = startIndex.value; i < endIndex.value; i++) {
    const row = rows.value[i];
    if (row) out.push({ row, index: i, top: i * ROW_H });
  }
  return out;
});

function onScroll() {
  const el = scroller.value;
  if (el) scrollTop.value = el.scrollTop;
}

let resizeObserver: ResizeObserver | null = null;

function measure() {
  const el = scroller.value;
  if (!el) return;
  viewportH.value = el.clientHeight;
  viewportW.value = el.clientWidth;
}

function cellText(row: FrameRow, viewIndex: number, col: number): string {
  if (col === 1) {
    const raw = Number.parseFloat(row.columns[1] ?? '0') || 0;
    const prevRaw = viewIndex > 0 ? Number.parseFloat(rows.value[viewIndex - 1]?.columns[1] ?? '0') || 0 : 0;
    let text = formatTimeColumn(
      raw,
      prevRaw,
      state.capture.summary?.start_time ?? 0,
      state.timeFormat,
      state.timeRefSeconds
    );
    if (state.timeRefFrame === row.number && state.timeFormat === 'relative') text = `${text} *`;
    return text;
  }
  return row.columns[col] ?? '';
}

function rowStyle(row: FrameRow, selected: boolean): CSSProperties | undefined {
  if (selected) return undefined;
  if (state.marked.has(row.number)) return { backgroundColor: '#141414', color: '#ffffff' };
  if (state.ignored.has(row.number)) return undefined;
  if (!state.colorize) return undefined;
  if (!row.bg && !row.fg) return undefined;
  const bg = hexColor(row.bg);
  const fg = hexColor(row.fg);
  if (state.effectiveTheme === 'dark') {
    return {
      backgroundColor: `color-mix(in srgb, ${bg} 26%, var(--panel))`,
      color: 'var(--text)',
    };
  }
  return { backgroundColor: row.bg ? bg : undefined, color: row.fg ? fg : undefined };
}

function clickRow(row: FrameRow) {
  scroller.value?.focus({ preventScroll: true });
  selectFrame(row);
}

function contextRow(row: FrameRow, event: MouseEvent) {
  selectFrame(row);
  emit('context-menu', { event, row });
}

let drag: { index: number; startX: number; startWidth: number } | null = null;

function onDragMove(event: PointerEvent) {
  if (!drag) return;
  const dx = event.clientX - drag.startX;
  if (drag.index === 6) {
    setColumnWidth(6, Math.max(140, drag.startWidth + dx));
  } else {
    setColumnWidth(drag.index, drag.startWidth + dx);
  }
}

function endDrag() {
  if (!drag) return;
  drag = null;
  document.body.classList.remove('col-resizing');
  window.removeEventListener('pointermove', onDragMove);
  window.removeEventListener('pointerup', endDrag);
}

function startResize(index: number, event: PointerEvent) {
  event.preventDefault();
  event.stopPropagation();
  drag = { index, startX: event.clientX, startWidth: widths.value[index] };
  document.body.classList.add('col-resizing');
  window.addEventListener('pointermove', onDragMove);
  window.addEventListener('pointerup', endDrag);
}

function onKeyDown(event: KeyboardEvent) {
  if (event.target !== scroller.value) return;
  const page = Math.max(1, Math.floor((viewportH.value - HEADER_H) / ROW_H) - 1);
  switch (event.key) {
    case 'ArrowDown':
      event.preventDefault();
      stepSelection(1);
      break;
    case 'ArrowUp':
      event.preventDefault();
      stepSelection(-1);
      break;
    case 'PageDown':
      event.preventDefault();
      stepSelection(page);
      break;
    case 'PageUp':
      event.preventDefault();
      stepSelection(-page);
      break;
    case 'Home':
      event.preventDefault();
      selectFirstPacket();
      break;
    case 'End':
      event.preventDefault();
      selectLastPacket();
      break;
  }
}

function scrollSelectedIntoView() {
  const el = scroller.value;
  if (!el) return;
  const idx = rows.value.findIndex((r) => r.number === state.selectedFrame);
  if (idx < 0) return;
  const top = HEADER_H + idx * ROW_H;
  const visibleTop = el.scrollTop + HEADER_H;
  const visibleBottom = el.scrollTop + el.clientHeight;
  if (top < visibleTop) el.scrollTop = Math.max(0, top - HEADER_H);
  else if (top + ROW_H > visibleBottom) el.scrollTop = top + ROW_H - el.clientHeight;
}

watch(
  () => [state.selectedFrame, state.scrollTick, state.sort.key, state.sort.dir],
  () => nextTick(scrollSelectedIntoView)
);

onMounted(() => {
  measure();
  if (typeof ResizeObserver !== 'undefined' && scroller.value) {
    resizeObserver = new ResizeObserver(measure);
    resizeObserver.observe(scroller.value);
  }
  window.addEventListener('resize', measure);
});

onBeforeUnmount(() => {
  resizeObserver?.disconnect();
  window.removeEventListener('resize', measure);
  endDrag();
});
</script>

<template>
  <div class="packet-list" :class="{ 'no-color': !state.colorize }">
    <div
      ref="scroller"
      class="pl-scroll"
      tabindex="0"
      role="grid"
      aria-label="Packet list. Use the arrow keys to select packets."
      @scroll.passive="onScroll"
      @keydown="onKeyDown"
    >
      <div class="pl-inner" :style="{ width: `${innerWidth}px`, minHeight: '100%' }">
        <div class="pl-header" role="row" :style="{ height: `${HEADER_H}px` }">
          <div
            v-for="(label, i) in headerLabels"
            :key="i"
            class="pl-th"
            :class="{ right: i === 0 || i === 1 || i === 5, sorted: state.sort.key === i }"
            :style="{ width: `${widths[i]}px` }"
            role="columnheader"
            :title="`Click to sort by ${label}. Drag the edge to resize.`"
            @click="toggleSort(i)"
          >
            <span class="pl-th-label">{{ label }}</span>
            <span v-if="state.sort.key === i" class="pl-sort" aria-hidden="true">{{ state.sort.dir === 1 ? '▲' : '▼' }}</span>
            <span
              class="pl-resizer"
              aria-hidden="true"
              @pointerdown="startResize(i, $event)"
              @click.stop
            ></span>
          </div>
        </div>
        <div class="pl-body" role="rowgroup" :style="{ height: `${totalHeight}px` }">
          <div
            v-for="v in visible"
            :key="v.row.number"
            class="pl-row"
            :class="{
              selected: v.row.number === state.selectedFrame,
              marked: state.marked.has(v.row.number),
              ignored: state.ignored.has(v.row.number),
            }"
            :style="[{ transform: `translateY(${v.top}px)`, height: `${ROW_H}px` }, rowStyle(v.row, v.row.number === state.selectedFrame)]"
            role="row"
            :aria-selected="v.row.number === state.selectedFrame"
            @click="clickRow(v.row)"
            @contextmenu.prevent="contextRow(v.row, $event)"
          >
            <span
              v-for="(_, i) in widths"
              :key="i"
              class="pl-cell"
              :class="{ right: i === 0 || i === 1 || i === 5, info: i === 6 }"
              :style="{ width: `${widths[i]}px` }"
              role="gridcell"
            >{{ cellText(v.row, v.index, i) }}</span>
          </div>
        </div>
      </div>
    </div>

    <div v-if="rows.length === 0" class="pl-empty">
      <template v-if="state.appliedFilter">
        <img :src="iconUrl('filter-dropdown')" alt="" />
        <div class="pl-empty-title">No packets match this display filter</div>
        <code class="pl-empty-filter">{{ state.appliedFilter }}</code>
        <button type="button" class="btn" @click="clearFilter">Clear display filter</button>
      </template>
      <template v-else>
        <img :src="iconUrl('text-x-generic')" alt="" />
        <div class="pl-empty-title">This capture has no packets</div>
        <div class="pl-empty-sub">The file loaded, but Wireshark found no packet records in it.</div>
      </template>
    </div>
  </div>
</template>
