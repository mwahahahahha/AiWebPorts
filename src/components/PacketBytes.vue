<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { selectFieldForByte, setBytesView, setSelectedBytesSource, state } from '../store';

const emit = defineEmits<{
  (e: 'context-menu', payload: { event: MouseEvent; sourceIndex: number; offset: number | null }): void;
}>();

const ROW_H = 19;
const OVERSCAN = 6;

const scroller = ref<HTMLDivElement | null>(null);
const viewportH = ref(240);
const scrollTop = ref(0);
const selectedByte = ref<number | null>(null);

const sourceIdx = computed(() => {
  const max = Math.max(0, state.detailBytes.length - 1);
  return Math.min(Math.max(0, state.bytesSource), max);
});
const bytes = computed<Uint8Array>(() => state.detailBytes[sourceIdx.value] ?? new Uint8Array(0));
const totalLength = computed(() => bytes.value.byteLength);
const bytesPerRow = computed(() => (state.bytesView === 'carray' ? 12 : 16));
const rowCount = computed(() => Math.ceil(totalLength.value / bytesPerRow.value));
const offsetWidth = computed(() => (totalLength.value > 0x10000 ? 86 : 68));
const fieldRange = computed(() => {
  const node = state.selectedField?.node;
  if (!node || node.length <= 0 || node.data_source_idx !== sourceIdx.value) return null;
  const start = Math.max(0, node.start);
  const end = Math.min(totalLength.value, node.start + node.length);
  if (end <= start) return null;
  return { start, end };
});

const startRow = computed(() => Math.max(0, Math.floor(scrollTop.value / ROW_H) - OVERSCAN));
const endRow = computed(() => Math.min(rowCount.value, Math.ceil((scrollTop.value + viewportH.value) / ROW_H) + OVERSCAN));
const visibleRows = computed(() => {
  const out: { index: number; top: number; positions: number[] }[] = [];
  const size = bytesPerRow.value;
  const len = totalLength.value;
  for (let r = startRow.value; r < endRow.value; r++) {
    const first = r * size;
    const positions: number[] = [];
    for (let p = first; p < Math.min(first + size, len); p++) positions.push(p);
    out.push({ index: r, top: r * ROW_H, positions });
  }
  return out;
});

function formatOffset(offset: number): string {
  return offset.toString(16).padStart(totalLength.value > 0x10000 ? 8 : 4, '0');
}

function hexByte(value: number | undefined): string {
  return (value ?? 0).toString(16).padStart(2, '0');
}

function asciiByte(value: number | undefined): string {
  if (value === undefined) return '';
  return value >= 32 && value <= 126 ? String.fromCharCode(value) : '.';
}

function byteClass(pos: number): string {
  const inField = !!fieldRange.value && pos >= fieldRange.value.start && pos < fieldRange.value.end;
  const isSelected = selectedByte.value === pos;
  if (inField && isSelected) return 'b-byte hl-field hl-selected';
  if (inField) return 'b-byte hl-field';
  if (isSelected) return 'b-byte hl-selected';
  return 'b-byte';
}

function clickByte(pos: number, event?: MouseEvent) {
  if (event) event.stopPropagation();
  selectedByte.value = pos;
  selectFieldForByte(sourceIdx.value, pos);
}

function onScroll() {
  const el = scroller.value;
  if (el) scrollTop.value = el.scrollTop;
}

function measure() {
  if (scroller.value) viewportH.value = scroller.value.clientHeight;
}

let resizeObserver: ResizeObserver | null = null;

function onViewChange(event: Event) {
  const value = (event.target as HTMLSelectElement).value as typeof state.bytesView;
  setBytesView(value);
  selectedByte.value = null;
  nextTick(() => {
    if (scroller.value) scroller.value.scrollTop = 0;
    scrollTop.value = 0;
  });
}

function selectSource(index: number) {
  setSelectedBytesSource(index);
}

function onSourceLabelContext(event: MouseEvent) {
  emit('context-menu', { event, sourceIndex: sourceIdx.value, offset: selectedByte.value });
}

function scrollFieldIntoView() {
  const range = fieldRange.value;
  const el = scroller.value;
  if (!range || !el) return;
  const top = Math.floor(range.start / bytesPerRow.value) * ROW_H;
  const visibleTop = el.scrollTop;
  const visibleBottom = el.scrollTop + el.clientHeight;
  if (top < visibleTop || top + ROW_H > visibleBottom) {
    el.scrollTop = Math.max(0, top - Math.floor(el.clientHeight / 2 / ROW_H) * ROW_H);
  }
}

watch(
  () => state.detail?.number,
  () => {
    selectedByte.value = null;
    scrollTop.value = 0;
    nextTick(() => {
      if (scroller.value) scroller.value.scrollTop = 0;
      measure();
    });
  }
);

watch(sourceIdx, () => {
  selectedByte.value = null;
  nextTick(scrollFieldIntoView);
});

watch(
  () => state.selectedField?.path,
  () => nextTick(scrollFieldIntoView)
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
});
</script>

<template>
  <div class="bytes-pane" aria-label="Packet bytes">
    <div class="bytes-tabs" role="tablist" aria-label="Packet data sources">
      <div class="bytes-tab-list">
        <button
          v-for="(source, i) in state.detail?.data_sources ?? []"
          :key="i"
          type="button"
          role="tab"
          class="bytes-tab"
          :class="{ active: i === sourceIdx }"
          :aria-selected="i === sourceIdx"
          :title="source.name"
          @click="selectSource(i)"
        >
          {{ source.name || `Data source ${i + 1}` }}
        </button>
        <span v-if="!state.detail?.data_sources?.length" class="bytes-tab placeholder">Packet Bytes</span>
      </div>
      <label class="bytes-view" title="Choose how packet bytes are shown">
        <span>View</span>
        <select :value="state.bytesView" aria-label="Byte view format" @change="onViewChange">
          <option value="hexascii">Hex + ASCII</option>
          <option value="hex">Hex Dump</option>
          <option value="ascii">ASCII</option>
          <option value="carray">C Array</option>
        </select>
      </label>
    </div>

    <div v-if="!state.detail" class="pane-message">
      <div>
        <strong>Packet bytes</strong>
        <span>Byte contents of the selected packet will appear here.</span>
      </div>
    </div>
    <div v-else-if="totalLength === 0" class="pane-message">
      <div>
        <strong>No packet data</strong>
        <span>This data source is empty.</span>
      </div>
    </div>
    <div
      v-else
      ref="scroller"
      class="bytes-scroll"
      tabindex="0"
      :aria-label="`Packet bytes, ${totalLength} bytes`"
      @scroll.passive="onScroll"
      @contextmenu.prevent="emit('context-menu', { event: $event, sourceIndex: sourceIdx, offset: selectedByte })"
    >
      <div class="bytes-inner" :style="{ height: `${rowCount * ROW_H}px` }">
        <div
          v-for="row in visibleRows"
          :key="row.index"
          class="b-row"
          :style="{ transform: `translateY(${row.top}px)`, height: `${ROW_H}px` }"
        >
          <span class="b-off" :style="{ width: `${offsetWidth}px` }">{{ formatOffset(row.index * bytesPerRow) }}</span>

          <span v-if="state.bytesView === 'hexascii' || state.bytesView === 'hex'" class="b-hex" aria-hidden="true">
            <template v-for="(pos, i) in row.positions" :key="pos">
              <span v-if="i === 8" class="b-gap"></span>
              <span :class="byteClass(pos)" @click="clickByte(pos, $event)">{{ hexByte(bytes[pos]) }}</span>
            </template>
          </span>

          <span v-if="state.bytesView === 'hexascii' || state.bytesView === 'ascii'" class="b-ascii" aria-hidden="true">
            <span v-for="pos in row.positions" :key="pos" :class="[byteClass(pos), 'b-ascii-byte']" @click="clickByte(pos, $event)">{{ asciiByte(bytes[pos]) }}</span>
          </span>

          <span v-if="state.bytesView === 'carray'" class="b-carray" aria-hidden="true">
            <span v-for="pos in row.positions" :key="pos" :class="[byteClass(pos), 'b-cbyte']" @click="clickByte(pos, $event)">0x{{ hexByte(bytes[pos]) }},</span>
          </span>
        </div>
      </div>
    </div>
  </div>
</template>
