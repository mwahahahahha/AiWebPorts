<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import Modal from './Modal.vue';
import {
  applyAsFilterExpression,
  closeDialog,
  getClient,
  openDialog,
  prepareAsFilterExpression,
  state,
  toast,
} from '../store';
import type { Conversation, FrameDetail, FramesResult, Host, TapResult } from '../types';
import { formatBytes, formatCount, formatDuration, formatEpoch } from '../utils/format';
import { iconUrl } from '../utils/icons';

const props = defineProps<{ mode: 'conversations' | 'endpoints'; initialTab?: string }>();

const TABS = ['Ethernet', 'IPv4', 'IPv6', 'TCP', 'UDP'];
const activeTab = ref(props.initialTab && TABS.includes(props.initialTab) ? props.initialTab : 'TCP');
const limitToFilter = ref(false);
const loading = ref(false);
const error = ref('');
const search = ref('');
const convs = ref<Conversation[]>([]);
const hosts = ref<Host[]>([]);
const selectedId = ref('');
const sortKey = ref('bytes');
const sortDir = ref<1 | -1>(-1);
let loadEpoch = 0;

const isConv = computed(() => props.mode === 'conversations');
const hasPorts = computed(() => activeTab.value === 'TCP' || activeTab.value === 'UDP');
const title = computed(() => (isConv.value ? 'Conversations' : 'Endpoints'));
const appliedFilter = computed(() => state.appliedFilter.trim());

interface DisplayRow {
  id: string;
  filter: string;
  addressA: string;
  portA: string;
  addressB: string;
  portB: string;
  packets: number;
  bytes: number;
  packetsAB: number;
  bytesAB: number;
  packetsBA: number;
  bytesBA: number;
  duration: number;
  start: number;
  startText: string;
  raw: Conversation | Host;
}

const rows = computed<DisplayRow[]>(() => {
  if (isConv.value) {
    return convs.value.map((c) => ({
      id: `c-${c.conv_id}-${c.filter}`,
      filter: c.filter,
      addressA: c.saddr,
      portA: c.sport,
      addressB: c.daddr,
      portB: c.dport,
      packets: c.txf + c.rxf,
      bytes: c.txb + c.rxb,
      packetsAB: c.txf,
      bytesAB: c.txb,
      packetsBA: c.rxf,
      bytesBA: c.rxb,
      duration: c.stop - c.start,
      start: c.start_abs_time,
      startText: formatEpoch(c.start_abs_time),
      raw: c,
    }));
  }
  return hosts.value.map((h) => ({
    id: `h-${h.host}-${h.port}`,
    filter: h.filter,
    addressA: h.host,
    portA: h.port,
    addressB: '',
    portB: '',
    packets: h.txf + h.rxf,
    bytes: h.txb + h.rxb,
    packetsAB: h.txf,
    bytesAB: h.txb,
    packetsBA: h.rxf,
    bytesBA: h.rxb,
    duration: 0,
    start: 0,
    startText: '',
    raw: h,
  }));
});

interface ColumnDef {
  key: keyof DisplayRow;
  label: string;
  numeric?: boolean;
  wide?: boolean;
  onlyConv?: boolean;
  onlyPorts?: boolean;
}

const columns = computed<ColumnDef[]>(() => {
  const cols: ColumnDef[] = [{ key: 'addressA', label: 'Address', wide: true }];
  if (hasPorts.value) cols.push({ key: 'portA', label: 'Port', numeric: true });
  if (isConv.value) {
    cols.push({ key: 'addressB', label: 'Address', wide: true });
    if (hasPorts.value) cols.push({ key: 'portB', label: 'Port', numeric: true });
  }
  cols.push({ key: 'packets', label: 'Packets', numeric: true }, { key: 'bytes', label: 'Bytes', numeric: true });
  if (isConv.value) {
    cols.push(
      { key: 'packetsAB', label: 'Packets A→B', numeric: true },
      { key: 'bytesAB', label: 'Bytes A→B', numeric: true },
      { key: 'packetsBA', label: 'Packets B→A', numeric: true },
      { key: 'bytesBA', label: 'Bytes B→A', numeric: true },
      { key: 'duration', label: 'Duration', numeric: true },
      { key: 'start', label: 'Start', numeric: true }
    );
  } else {
    cols.push(
      { key: 'packetsAB', label: 'Packets Tx', numeric: true },
      { key: 'bytesAB', label: 'Bytes Tx', numeric: true },
      { key: 'packetsBA', label: 'Packets Rx', numeric: true },
      { key: 'bytesBA', label: 'Bytes Rx', numeric: true }
    );
  }
  return cols;
});

const sortedRows = computed(() => {
  const q = search.value.trim().toLowerCase();
  let list = rows.value.filter((r) => {
    if (!q) return true;
    return `${r.addressA} ${r.portA} ${r.addressB} ${r.portB} ${r.filter}`.toLowerCase().includes(q);
  });
  const key = sortKey.value as keyof DisplayRow;
  const dir = sortDir.value;
  list = [...list].sort((a, b) => {
    const av = a[key];
    const bv = b[key];
    if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * dir;
    return String(av ?? '').localeCompare(String(bv ?? ''), undefined, { numeric: true }) * dir;
  });
  return list;
});

const selectedRow = computed(() => sortedRows.value.find((r) => r.id === selectedId.value) ?? null);
const totals = computed(() => {
  const packets = rows.value.reduce((s, r) => s + r.packets, 0);
  const bytes = rows.value.reduce((s, r) => s + r.bytes, 0);
  return { packets, bytes };
});

function toggleSort(key: keyof DisplayRow) {
  if (sortKey.value === key) sortDir.value = sortDir.value === 1 ? -1 : 1;
  else {
    sortKey.value = key;
    sortDir.value = key === 'addressA' || key === 'addressB' ? 1 : -1;
  }
}

function cellText(row: DisplayRow, col: ColumnDef): string {
  switch (col.key) {
    case 'bytes':
    case 'bytesAB':
    case 'bytesBA':
      return `${formatBytes(Number(row[col.key]), 2)} (${formatCount(Number(row[col.key]))})`;
    case 'packets':
    case 'packetsAB':
    case 'packetsBA':
    case 'portA':
    case 'portB':
      return String(row[col.key] ?? '');
    case 'duration':
      return formatDuration(row.duration);
    case 'start':
      return row.startText || '—';
    default:
      return String(row[col.key] ?? '');
  }
}

async function load() {
  const epoch = ++loadEpoch;
  loading.value = true;
  error.value = '';
  try {
    const req: Record<string, string> = {
      tap0: `${isConv.value ? 'conv' : 'endpt'}:${activeTab.value}`,
    };
    const filter = appliedFilter.value;
    if (limitToFilter.value && filter) req.filter0 = filter;
    const result = await getClient().call<TapResult>('tap', req);
    if (epoch !== loadEpoch) return;
    if (result.error) {
      error.value = result.error;
      convs.value = [];
      hosts.value = [];
    } else {
      const tap = result.taps[0];
      convs.value = tap?.convs ?? [];
      hosts.value = tap?.hosts ?? [];
    }
    if (!sortedRows.value.some((r) => r.id === selectedId.value)) {
      selectedId.value = sortedRows.value[0]?.id ?? '';
    }
  } catch (err) {
    if (epoch !== loadEpoch) return;
    error.value = err instanceof Error ? err.message : String(err);
    convs.value = [];
    hosts.value = [];
  } finally {
    if (epoch === loadEpoch) loading.value = false;
  }
}

function selectRow(row: DisplayRow) {
  selectedId.value = row.id;
}

function applyRow(row: DisplayRow | null, prepare = false) {
  if (!row) return;
  if (prepare) prepareAsFilterExpression(row.filter, 'selected');
  else applyAsFilterExpression(row.filter, 'selected');
  closeDialog();
}

function onRowDoubleClick(row: DisplayRow) {
  applyRow(row, false);
}

async function followSelected() {
  const row = selectedRow.value;
  if (!row || !isConv.value || !hasPorts.value) return;
  toast('Finding the stream for this conversation…', 'info', 1600);
  try {
    const frames = await getClient().call<FramesResult>('frames', row.filter, 0, 1);
    if (!frames.frames.length) {
      toast('No packet was found for this conversation.', 'info');
      return;
    }
    const detail = await getClient().call<FrameDetail>('frame', frames.frames[0].number);
    const wanted = activeTab.value.toUpperCase();
    const candidate = detail.follow.find(([n]) => n.toUpperCase() === wanted) ?? detail.follow.find(([n]) => n.toUpperCase() === 'TCP' || n.toUpperCase() === 'UDP') ?? detail.follow[0];
    if (!candidate) {
      toast(`Packet ${detail.number} has no followable ${activeTab.value} stream.`, 'info');
      return;
    }
    openDialog('follow', { name: candidate[0], filter: candidate[1] });
  } catch (err) {
    toast(err instanceof Error ? err.message : String(err), 'error');
  }
}

function onKeyDown(event: KeyboardEvent) {
  if (!sortedRows.value.length) return;
  const idx = sortedRows.value.findIndex((r) => r.id === selectedId.value);
  if (event.key === 'ArrowDown') {
    event.preventDefault();
    selectedId.value = sortedRows.value[Math.min(sortedRows.value.length - 1, idx + 1)]?.id ?? selectedId.value;
  } else if (event.key === 'ArrowUp') {
    event.preventDefault();
    selectedId.value = sortedRows.value[Math.max(0, idx - 1)]?.id ?? selectedId.value;
  } else if (event.key === 'Enter' && selectedRow.value) {
    event.preventDefault();
    applyRow(selectedRow.value);
  }
}

watch([activeTab, limitToFilter], () => {
  selectedId.value = '';
  void load();
});

onMounted(load);
</script>

<template>
  <Modal
    :title="title"
    :subtitle="`Wireshark ${props.mode} statistics · ${activeTab}`"
    icon="view-aggregation"
    width="1120px"
    height="82vh"
    @close="closeDialog"
  >
    <div class="stats-dialog">
      <div class="stats-tabs" role="tablist" aria-label="Protocol">
        <button
          v-for="tab in TABS"
          :key="tab"
          type="button"
          class="stats-tab"
          :class="{ active: activeTab === tab }"
          role="tab"
          :aria-selected="activeTab === tab"
          @click="activeTab = tab"
        >
          {{ tab }}
        </button>
      </div>

      <div class="stats-toolbar">
        <div class="stats-search">
          <img :src="iconUrl('find')" alt="" />
          <input v-model="search" type="search" placeholder="Filter addresses or ports…" aria-label="Filter statistic rows" />
        </div>
        <label class="check-label" :title="appliedFilter ? 'Apply the current display filter to this tap' : 'Apply a display filter first to limit the statistics'">
          <input v-model="limitToFilter" type="checkbox" :disabled="!appliedFilter" />
          Limit to display filter
        </label>
        <span class="stats-summary">
          {{ formatCount(rows.length) }} {{ isConv ? 'conversations' : 'endpoints' }} ·
          {{ formatCount(totals.packets) }} packets · {{ formatBytes(totals.bytes, 2) }}
        </span>
        <button type="button" class="icon-text-btn" title="Reload statistics" @click="load">
          <img :src="iconUrl('file-reload')" alt="" />
          Refresh
        </button>
      </div>

      <div v-if="loading" class="dialog-loading"><span class="mini-spinner" aria-hidden="true"></span> Running Wireshark's {{ activeTab }} {{ props.mode }} tap…</div>
      <div v-else-if="error" class="dialog-empty error">{{ error }}</div>
      <div v-else class="stats-table-wrap" tabindex="0" @keydown="onKeyDown">
        <table class="stats-table">
          <thead>
            <tr>
              <th
                v-for="col in columns"
                :key="col.key"
                :class="{ numeric: col.numeric, sorted: sortKey === col.key, wide: col.wide }"
                scope="col"
                @click="toggleSort(col.key)"
              >
                <span>{{ col.label }}</span>
                <span v-if="sortKey === col.key" class="sort-mark">{{ sortDir === 1 ? '▲' : '▼' }}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-if="!sortedRows.length">
              <td :colspan="columns.length" class="stats-none">
                {{ search ? 'No rows match the table filter.' : `No ${props.mode} were found for ${activeTab}${limitToFilter && appliedFilter ? ' with the current display filter' : ''}.` }}
              </td>
            </tr>
            <tr
              v-for="row in sortedRows"
              :key="row.id"
              :class="{ selected: row.id === selectedId }"
              @click="selectRow(row)"
              @dblclick="onRowDoubleClick(row)"
            >
              <td
                v-for="col in columns"
                :key="col.key"
                :class="{ numeric: col.numeric, wide: col.wide, mono: col.key === 'addressA' || col.key === 'addressB' || col.key === 'portA' || col.key === 'portB' }"
                :title="cellText(row, col)"
              >
                {{ cellText(row, col) }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="stats-filter-row">
        <span class="stats-filter-label">Display filter</span>
        <input class="field-input mono stats-filter-input" readonly :value="selectedRow?.filter ?? ''" placeholder="Select a row to see its display filter" aria-label="Display filter for the selected row" />
        <span class="stats-hint">Double-click a row to apply its filter.</span>
      </div>
    </div>

    <template #footer>
      <button type="button" class="btn" :disabled="!selectedRow" @click="applyRow(selectedRow, true)">Prepare as Filter</button>
      <button type="button" class="btn" :disabled="!selectedRow" @click="applyRow(selectedRow, false)">Apply as Filter</button>
      <button
        v-if="isConv"
        type="button"
        class="btn"
        :disabled="!selectedRow || !hasPorts"
        :title="hasPorts ? 'Follow this TCP or UDP stream' : 'Follow Stream is available for TCP and UDP conversations'"
        @click="followSelected"
      >
        Follow Stream
      </button>
      <span class="foot-spacer"></span>
      <button type="button" class="btn primary" @click="closeDialog">Close</button>
    </template>
  </Modal>
</template>
