<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import Modal from './Modal.vue';
import { closeDialog, getClient, gotoPacket, state, toast } from '../store';
import type { DownloadResult, ExportObject, TapResult } from '../types';
import { base64ToBytes, downloadBlob, formatBytes, formatCount } from '../utils/format';
import { iconUrl } from '../utils/icons';

const props = defineProps<{ initialTab?: string }>();

const TABS = ['HTTP', 'TFTP', 'SMB', 'DICOM', 'IMF'];
const activeTab = ref(props.initialTab && TABS.includes(props.initialTab.toUpperCase()) ? props.initialTab.toUpperCase() : 'HTTP');
const limitToFilter = ref(false);
const loading = ref(false);
const error = ref('');
const objects = ref<ExportObject[]>([]);
const search = ref('');
const selectedToken = ref('');
const savingTokens = ref<Set<string>>(new Set());
const sortKey = ref<'pkt' | 'hostname' | 'type' | 'filename' | 'len'>('pkt');
const sortDir = ref<1 | -1>(1);
let loadEpoch = 0;

const appliedFilter = computed(() => state.appliedFilter.trim());

const sortedObjects = computed(() => {
  const q = search.value.trim().toLowerCase();
  const list = objects.value.filter((o) => {
    if (!q) return true;
    return `${o.pkt} ${o.hostname} ${o.type} ${o.filename}`.toLowerCase().includes(q);
  });
  return [...list].sort((a, b) => {
    const key = sortKey.value;
    if (key === 'pkt' || key === 'len') return (Number(a[key]) - Number(b[key])) * sortDir.value;
    return String(a[key]).localeCompare(String(b[key]), undefined, { numeric: true }) * sortDir.value;
  });
});

const totalBytes = computed(() => objects.value.reduce((s, o) => s + (Number(o.len) || 0), 0));
const selected = computed(() => sortedObjects.value.find((o) => o._download === selectedToken.value) ?? null);

function toggleSort(key: typeof sortKey.value) {
  if (sortKey.value === key) sortDir.value = sortDir.value === 1 ? -1 : 1;
  else {
    sortKey.value = key;
    sortDir.value = key === 'pkt' ? 1 : -1;
  }
}

async function load() {
  const epoch = ++loadEpoch;
  loading.value = true;
  error.value = '';
  try {
    const req: Record<string, string> = { tap0: `eo:${activeTab.value.toLowerCase()}` };
    if (limitToFilter.value && appliedFilter.value) req.filter0 = appliedFilter.value;
    const result = await getClient().call<TapResult>('tap', req);
    if (epoch !== loadEpoch) return;
    if (result.error) {
      error.value = result.error;
      objects.value = [];
    } else {
      objects.value = result.taps[0]?.objects ?? [];
    }
    if (!sortedObjects.value.some((o) => o._download === selectedToken.value)) {
      selectedToken.value = '';
    }
  } catch (err) {
    if (epoch !== loadEpoch) return;
    error.value = err instanceof Error ? err.message : String(err);
    objects.value = [];
  } finally {
    if (epoch === loadEpoch) loading.value = false;
  }
}

function safeFileName(name: string): string {
  const clean = String(name || 'object.bin')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
    .replace(/^\.+/, '_')
    .trim()
    .slice(0, 160);
  return clean || 'object.bin';
}

async function fetchObject(obj: ExportObject): Promise<{ bytes: Uint8Array; name: string; mime: string } | null> {
  if (savingTokens.value.has(obj._download)) return null;
  savingTokens.value.add(obj._download);
  try {
    const res = await getClient().call<DownloadResult>('download', obj._download);
    if (res.error) {
      toast(`Could not export ${obj.filename}: ${res.error}`, 'error');
      return null;
    }
    const bytes = base64ToBytes(res.download?.data ?? '');
    const name = safeFileName(res.download?.file || obj.filename || `object-${obj._download}`);
    const mime = res.download?.mime || obj.type || 'application/octet-stream';
    return { bytes, name, mime };
  } catch (err) {
    toast(err instanceof Error ? err.message : String(err), 'error');
    return null;
  } finally {
    savingTokens.value.delete(obj._download);
  }
}

async function saveObject(obj: ExportObject | null) {
  if (!obj) return;
  const file = await fetchObject(obj);
  if (!file) return;
  downloadBlob(file.bytes, file.name, file.mime);
  toast(`Saved ${file.name} (${formatBytes(file.bytes.byteLength)}).`, 'success', 2600);
}

async function saveAll() {
  if (!sortedObjects.value.length) return;
  toast(`Saving ${sortedObjects.value.length} objects…`, 'info', 2200);
  const list = [...sortedObjects.value];
  for (const obj of list) {
    const file = await fetchObject(obj);
    if (file) {
      downloadBlob(file.bytes, file.name, file.mime);
      await new Promise((resolve) => setTimeout(resolve, 180));
    }
  }
}

function goToPacket(obj: ExportObject | null) {
  if (!obj) return;
  closeDialog();
  void gotoPacket(obj.pkt);
}

function onRowClick(obj: ExportObject) {
  selectedToken.value = obj._download;
}

function onRowDoubleClick(obj: ExportObject) {
  selectedToken.value = obj._download;
  goToPacket(obj);
}

function onKeyDown(event: KeyboardEvent) {
  if (!sortedObjects.value.length) return;
  const idx = sortedObjects.value.findIndex((o) => o._download === selectedToken.value);
  if (event.key === 'ArrowDown') {
    event.preventDefault();
    selectedToken.value = sortedObjects.value[Math.min(sortedObjects.value.length - 1, idx + 1)]?._download ?? '';
  } else if (event.key === 'ArrowUp') {
    event.preventDefault();
    selectedToken.value = sortedObjects.value[Math.max(0, idx - 1)]?._download ?? '';
  } else if (event.key === 'Enter' && selected.value) {
    void saveObject(selected.value);
  }
}

watch([activeTab, limitToFilter], () => {
  selectedToken.value = '';
  void load();
});

onMounted(load);
</script>

<template>
  <Modal
    title="Export Objects"
    :subtitle="`Reconstructed ${activeTab} objects from Wireshark's export-object tap`"
    icon="file-save"
    width="1080px"
    height="82vh"
    @close="closeDialog"
  >
    <div class="objects-dialog">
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
          <input v-model="search" type="search" placeholder="Filter by host, type or filename…" aria-label="Filter exported objects" />
        </div>
        <label class="check-label" :title="appliedFilter ? 'Apply the current display filter to this tap' : 'Apply a display filter first to limit the objects'">
          <input v-model="limitToFilter" type="checkbox" :disabled="!appliedFilter" />
          Limit to display filter
        </label>
        <span class="stats-summary">
          {{ formatCount(objects.length) }} objects · {{ formatBytes(totalBytes, 2) }}
        </span>
        <button type="button" class="icon-text-btn" title="Reload objects" @click="load">
          <img :src="iconUrl('file-reload')" alt="" />
          Refresh
        </button>
      </div>

      <div v-if="loading" class="dialog-loading"><span class="mini-spinner" aria-hidden="true"></span> Reconstructing {{ activeTab }} objects…</div>
      <div v-else-if="error" class="dialog-empty error">{{ error }}</div>
      <div v-else class="stats-table-wrap" tabindex="0" @keydown="onKeyDown">
        <table class="stats-table objects-table">
          <thead>
            <tr>
              <th :class="{ sorted: sortKey === 'pkt', numeric: true }" scope="col" @click="toggleSort('pkt')">
                <span>Packet</span><span v-if="sortKey === 'pkt'" class="sort-mark">{{ sortDir === 1 ? '▲' : '▼' }}</span>
              </th>
              <th :class="{ sorted: sortKey === 'hostname', wide: true }" scope="col" @click="toggleSort('hostname')">
                <span>Hostname</span><span v-if="sortKey === 'hostname'" class="sort-mark">{{ sortDir === 1 ? '▲' : '▼' }}</span>
              </th>
              <th :class="{ sorted: sortKey === 'type' }" scope="col" @click="toggleSort('type')">
                <span>Content Type</span><span v-if="sortKey === 'type'" class="sort-mark">{{ sortDir === 1 ? '▲' : '▼' }}</span>
              </th>
              <th :class="{ sorted: sortKey === 'filename', wide: true }" scope="col" @click="toggleSort('filename')">
                <span>Filename</span><span v-if="sortKey === 'filename'" class="sort-mark">{{ sortDir === 1 ? '▲' : '▼' }}</span>
              </th>
              <th :class="{ sorted: sortKey === 'len', numeric: true }" scope="col" @click="toggleSort('len')">
                <span>Size</span><span v-if="sortKey === 'len'" class="sort-mark">{{ sortDir === 1 ? '▲' : '▼' }}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-if="!sortedObjects.length">
              <td colspan="5" class="stats-none">
                {{ search ? 'No objects match the table filter.' : `No ${activeTab} objects were found${limitToFilter && appliedFilter ? ' with the current display filter' : ''}.` }}
              </td>
            </tr>
            <tr
              v-for="obj in sortedObjects"
              :key="obj._download"
              :class="{ selected: obj._download === selectedToken }"
              @click="onRowClick(obj)"
              @dblclick="onRowDoubleClick(obj)"
            >
              <td class="numeric mono">{{ obj.pkt }}</td>
              <td class="mono wide" :title="obj.hostname">{{ obj.hostname }}</td>
              <td :title="obj.type">{{ obj.type }}</td>
              <td class="wide mono" :title="obj.filename">{{ obj.filename }}</td>
              <td class="numeric" :title="`${formatCount(obj.len)} bytes`">{{ formatBytes(obj.len) }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="stats-filter-row">
        <span class="stats-filter-label">Packet</span>
        <input class="field-input mono stats-filter-input" readonly :value="selected ? `Frame ${selected.pkt} · ${selected.hostname} · ${selected.filename}` : ''" placeholder="Select an object to inspect it" aria-label="Selected exported object" />
        <span class="stats-hint">Double-click an object to go to its packet.</span>
      </div>
    </div>

    <template #footer>
      <button type="button" class="btn" :disabled="!selected" @click="goToPacket(selected)">Go to Packet</button>
      <span class="foot-spacer"></span>
      <button type="button" class="btn" :disabled="!selected" @click="saveObject(selected)">Save</button>
      <button type="button" class="btn" :disabled="!sortedObjects.length" @click="saveAll">Save All</button>
      <button type="button" class="btn primary" @click="closeDialog">Close</button>
    </template>
  </Modal>
</template>
