<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import Modal from './Modal.vue';
import { closeDialog, getClient, reloadCapture, state, toast } from '../store';
import type { ProtocolInfo } from '../types';
import { formatCount } from '../utils/format';
import { iconUrl } from '../utils/icons';

const ROW_H = 26;
const OVERSCAN = 8;

const loading = ref(true);
const applying = ref(false);
const error = ref('');
const protocols = ref<ProtocolInfo[]>([]);
const original = new Map<number, boolean>();
const search = ref('');
const onlyEnabled = ref(false);
const onlyChanged = ref(false);
const scroller = ref<HTMLElement | null>(null);
const viewportH = ref(420);
const scrollTop = ref(0);
let resizeObserver: ResizeObserver | null = null;

const dirtyIds = computed(() => {
  const set = new Set<number>();
  for (const p of protocols.value) {
    if (original.get(p.id) !== p.enabled) set.add(p.id);
  }
  return set;
});

const filtered = computed(() => {
  const q = search.value.trim().toLowerCase();
  return protocols.value.filter((p) => {
    if (onlyEnabled.value && !p.enabled) return false;
    if (onlyChanged.value && !dirtyIds.value.has(p.id)) return false;
    if (!q) return true;
    return p.name.toLowerCase().includes(q) || p.long_name.toLowerCase().includes(q);
  });
});

const startIndex = computed(() => Math.max(0, Math.floor(scrollTop.value / ROW_H) - OVERSCAN));
const endIndex = computed(() => Math.min(filtered.value.length, Math.ceil((scrollTop.value + viewportH.value) / ROW_H) + OVERSCAN));
const visibleRows = computed(() => {
  const out: { p: ProtocolInfo; index: number; top: number }[] = [];
  for (let i = startIndex.value; i < endIndex.value; i++) {
    const p = filtered.value[i];
    if (p) out.push({ p, index: i, top: i * ROW_H });
  }
  return out;
});

function onScroll() {
  if (scroller.value) scrollTop.value = scroller.value.scrollTop;
}

function measure() {
  if (scroller.value) viewportH.value = scroller.value.clientHeight;
}

function toggle(p: ProtocolInfo, event: Event) {
  if (!p.can_toggle) return;
  p.enabled = (event.target as HTMLInputElement).checked;
}

function enableAll() {
  for (const p of protocols.value) if (p.can_toggle) p.enabled = true;
}

function disableAll() {
  for (const p of protocols.value) if (p.can_toggle) p.enabled = false;
}

function revert() {
  for (const p of protocols.value) {
    const orig = original.get(p.id);
    if (orig !== undefined) p.enabled = orig;
  }
}

async function apply() {
  if (!dirtyIds.value.size || applying.value) return;
  applying.value = true;
  error.value = '';
  const client = getClient();
  const changed = protocols.value.filter((p) => dirtyIds.value.has(p.id));
  const failed: string[] = [];
  let appliedCount = 0;
  for (const p of changed) {
    try {
      const ok = await client.call<boolean>('setProtocolEnabled', p.id, p.enabled);
      if (ok) {
        original.set(p.id, p.enabled);
        appliedCount++;
      } else {
        failed.push(p.name);
      }
    } catch {
      failed.push(p.name);
    }
  }
  if (appliedCount > 0) {
    if (failed.length === 0) {
      closeDialog();
      toast(`${appliedCount} protocol setting${appliedCount === 1 ? '' : 's'} applied. Reloading capture…`, 'success');
      void reloadCapture(true);
    } else {
      toast(`${appliedCount} protocol settings applied; ${failed.length} could not be changed.`, 'info', 4200);
      await reloadCapture(true);
    }
  }
  if (failed.length) {
    error.value = `The engine did not allow changing: ${failed.slice(0, 6).join(', ')}${failed.length > 6 ? '…' : ''}`;
  }
  applying.value = false;
}

watch([search, onlyEnabled, onlyChanged], () => {
  nextTick(() => {
    if (scroller.value) scroller.value.scrollTop = 0;
    scrollTop.value = 0;
  });
});

onMounted(async () => {
  measure();
  if (typeof ResizeObserver !== 'undefined' && scroller.value) {
    resizeObserver = new ResizeObserver(measure);
    resizeObserver.observe(scroller.value);
  }
  try {
    const list = await getClient().call<ProtocolInfo[]>('listProtocols');
    const sorted = [...list].sort((a, b) => a.name.localeCompare(b.name) || a.long_name.localeCompare(b.long_name));
    for (const p of sorted) original.set(p.id, p.enabled);
    protocols.value = sorted;
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err);
  } finally {
    loading.value = false;
  }
});

onBeforeUnmount(() => resizeObserver?.disconnect());
</script>

<template>
  <Modal
    title="Enabled Protocols"
    subtitle="Turn protocol dissectors on or off. Applying reloads the current capture."
    icon="view-aggregation"
    width="920px"
    height="84vh"
    @close="closeDialog"
  >
    <div class="protocols-dialog">
      <div class="stats-toolbar protocols-toolbar">
        <div class="stats-search">
          <img :src="iconUrl('find')" alt="" />
          <input v-model="search" type="search" placeholder="Search name or description…" aria-label="Search protocols" />
        </div>
        <label class="check-label"><input v-model="onlyEnabled" type="checkbox" /> Enabled only</label>
        <label class="check-label"><input v-model="onlyChanged" type="checkbox" /> Changed only</label>
        <span class="stats-summary">
          {{ formatCount(filtered.length) }} of {{ formatCount(protocols.length) }} protocols
          <template v-if="dirtyIds.size"> · <strong>{{ dirtyIds.size }} changed</strong></template>
        </span>
      </div>

      <div class="proto-list-head">
        <span class="proto-col-check">On</span>
        <span class="proto-col-name">Protocol</span>
        <span class="proto-col-desc">Description</span>
      </div>

      <div v-if="loading" class="dialog-loading"><span class="mini-spinner" aria-hidden="true"></span> Reading protocol table from Wireshark…</div>
      <div v-else class="proto-scroll" ref="scroller" @scroll.passive="onScroll">
        <div class="proto-inner" :style="{ height: `${filtered.length * ROW_H}px` }">
          <label
            v-for="row in visibleRows"
            :key="row.p.id"
            class="proto-row"
            :class="{ changed: dirtyIds.has(row.p.id), off: !row.p.enabled, locked: !row.p.can_toggle }"
            :style="{ transform: `translateY(${row.top}px)`, height: `${ROW_H}px` }"
            :title="row.p.can_toggle ? (row.p.enabled ? 'Click to disable this protocol' : 'Click to enable this protocol') : 'This protocol cannot be disabled'"
          >
            <span class="proto-col-check">
              <input
                type="checkbox"
                :checked="row.p.enabled"
                :disabled="!row.p.can_toggle || applying"
                :aria-label="`Enable ${row.p.long_name || row.p.name}`"
                @change="toggle(row.p, $event)"
              />
            </span>
            <span class="proto-col-name mono">{{ row.p.name }}</span>
            <span class="proto-col-desc" :title="row.p.long_name">{{ row.p.long_name }}</span>
            <span v-if="dirtyIds.has(row.p.id)" class="proto-dirty">modified</span>
          </label>
          <div v-if="!filtered.length" class="proto-empty">No protocols match these filters.</div>
        </div>
      </div>
      <div v-if="error" class="io-error" role="alert">{{ error }}</div>
    </div>

    <template #footer>
      <button type="button" class="btn" :disabled="loading || applying || !protocols.length" @click="enableAll">Enable All</button>
      <button type="button" class="btn" :disabled="loading || applying || !protocols.length" @click="disableAll">Disable All</button>
      <button type="button" class="btn" :disabled="!dirtyIds.size || applying" @click="revert">Revert</button>
      <span class="foot-spacer"></span>
      <button type="button" class="btn" :disabled="applying" @click="closeDialog">Cancel</button>
      <button type="button" class="btn primary" :disabled="!dirtyIds.size || applying" @click="apply">
        {{ applying ? 'Applying…' : `Apply${dirtyIds.size ? ` (${dirtyIds.size})` : ''}` }}
      </button>
    </template>
  </Modal>
</template>
