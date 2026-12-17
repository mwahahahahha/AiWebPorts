<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import Modal from './Modal.vue';
import { applyFilter, closeDialog, gotoPacket, state, toast } from '../store';
import {
  loadFindSettings,
  loadLastFind,
  performFind,
  saveFindSettings,
  saveLastFind,
  type FindKind,
  type FindScope,
  type LastFind,
} from '../utils/find';

const kind = ref<FindKind>('display');
const scope = ref<FindScope>('list');
const searchText = ref('');
const caseSensitive = ref(false);
const direction = ref<1 | -1>(1);
const searching = ref(false);
const error = ref('');
const inputEl = ref<HTMLInputElement | null>(null);

function loadInitial() {
  const last = loadLastFind();
  const saved: Partial<LastFind> = last ?? loadFindSettings();
  if (saved.kind) kind.value = saved.kind;
  if (saved.scope) scope.value = saved.scope;
  if (typeof saved.caseSensitive === 'boolean') caseSensitive.value = saved.caseSensitive;
  if (saved.direction === 1 || saved.direction === -1) direction.value = saved.direction;
  if (last?.pattern) searchText.value = last.pattern;
  if (kind.value === 'hex') scope.value = 'bytes';
  if (kind.value === 'display') scope.value = 'list';
}

const scopeDisabled = computed(() => kind.value === 'display' || kind.value === 'hex');
const caseDisabled = computed(() => kind.value === 'display' || kind.value === 'hex');
const inputLabel = computed(() => ({ display: 'Display filter', hex: 'Hex value', string: 'Search text', regex: 'Regular expression' })[kind.value]);
const placeholder = computed(
  () =>
    ({
      display: 'e.g. http.request.method == "GET"  or  tcp.port == 80',
      hex: 'e.g. 47 45 54  or  0x474554',
      string: 'Text to find, e.g. GET /download',
      regex: 'e.g. GET /[^ ]+ HTTP/1\\.[01]',
    })[kind.value]
);
const hint = computed(() => {
  if (kind.value === 'display') return 'The filter is applied. The next matching packet in the chosen direction is selected.';
  if (kind.value === 'hex') return 'Hex bytes are matched against the raw bytes of every packet, across all data sources.';
  if (scope.value === 'details') return 'Searches protocol tree labels, starting after the current packet. Wraps around the capture.';
  if (scope.value === 'bytes') return 'Searches raw packet bytes and reassembled data sources. Wraps around the capture.';
  return 'Searches packet list columns, starting after the current packet. Wraps around the capture.';
});

watch(kind, (value) => {
  error.value = '';
  if (value === 'hex') scope.value = 'bytes';
  else if (value === 'display') scope.value = 'list';
  else if (scope.value === 'bytes') scope.value = 'list';
  nextTick(() => inputEl.value?.focus());
});

async function submit() {
  if (searching.value) return;
  error.value = '';
  const pattern = searchText.value;
  if (kind.value === 'display' && !pattern.trim()) {
    error.value = 'Enter a display filter to search with.';
    return;
  }
  if (kind.value === 'regex' && pattern === '') {
    error.value = 'Enter a regular expression.';
    return;
  }
  if (kind.value === 'string' && pattern === '') {
    error.value = 'Enter the text to search for.';
    return;
  }
  if (kind.value === 'hex' && !pattern.trim()) {
    error.value = 'Enter a hex value, for example: 47 45 54';
    return;
  }
  searching.value = true;
  const last: LastFind = {
    kind: kind.value,
    scope: kind.value === 'hex' ? 'bytes' : scope.value,
    caseSensitive: caseSensitive.value,
    direction: direction.value,
    pattern: kind.value === 'hex' ? pattern.trim() : pattern,
  };
  try {
    const outcome = await performFind(last, state.selectedFrame || 1);
    if (outcome.found === null) {
      error.value =
        kind.value === 'display'
          ? `No packets match the display filter: ${pattern.trim()}`
          : `No match found. Searched ${outcome.searched.toLocaleString()} packet${outcome.searched === 1 ? '' : 's'}.`;
      return;
    }
    saveFindSettings({ kind: last.kind, scope: last.scope, caseSensitive: last.caseSensitive, direction: last.direction });
    saveLastFind(last);
    closeDialog();
    if (kind.value === 'display') {
      state.filterInput = pattern.trim();
      await applyFilter(pattern.trim());
      await gotoPacket(outcome.found);
    } else {
      await gotoPacket(outcome.found);
    }
    toast(
      outcome.wrapped
        ? `Search wrapped around. Match found in packet ${outcome.found}.`
        : `Match found in packet ${outcome.found}.`,
      'success',
      2300
    );
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err);
  } finally {
    searching.value = false;
  }
}

onMounted(() => {
  loadInitial();
  nextTick(() => inputEl.value?.focus());
});
</script>

<template>
  <Modal
    title="Find Packet"
    subtitle="Search with a display filter, hex bytes, text or a regular expression"
    icon="find"
    width="600px"
    @close="closeDialog"
  >
    <form class="find-form" @submit.prevent="submit">
      <div class="form-row">
        <label for="find-kind">Find</label>
        <select id="find-kind" v-model="kind" class="field-select" :disabled="searching">
          <option value="display">Display filter</option>
          <option value="hex">Hex value</option>
          <option value="string">String</option>
          <option value="regex">Regular expression</option>
        </select>
      </div>

      <div class="form-row">
        <label for="find-scope">Search in</label>
        <select id="find-scope" v-model="scope" class="field-select" :disabled="scopeDisabled || searching">
          <option value="list">Packet list</option>
          <option value="details">Packet details</option>
          <option value="bytes">Packet bytes</option>
        </select>
      </div>

      <div class="form-row">
        <label for="find-text">{{ inputLabel }}</label>
        <input
          id="find-text"
          ref="inputEl"
          v-model="searchText"
          type="text"
          class="field-input mono find-input"
          :placeholder="placeholder"
          autocomplete="off"
          autocapitalize="off"
          spellcheck="false"
          :disabled="searching"
        />
      </div>

      <div class="form-inline-row">
        <fieldset class="find-direction" :disabled="searching">
          <legend>Direction</legend>
          <label class="radio-label"><input v-model="direction" type="radio" :value="1" /> Down</label>
          <label class="radio-label"><input v-model="direction" type="radio" :value="-1" /> Up</label>
        </fieldset>
        <label class="check-label find-case" :class="{ dim: caseDisabled }">
          <input v-model="caseSensitive" type="checkbox" :disabled="caseDisabled || searching" />
          Case sensitive
        </label>
      </div>

      <p class="find-hint">{{ hint }}</p>
      <div v-if="error" class="form-error find-error" role="alert">{{ error }}</div>
      <div v-if="searching" class="find-progress"><span class="mini-spinner" aria-hidden="true"></span> Searching packets…</div>
    </form>

    <template #footer>
      <span class="foot-spacer"></span>
      <button type="button" class="btn" :disabled="searching" @click="closeDialog">Cancel</button>
      <button type="button" class="btn primary" :disabled="searching" @click="submit">
        {{ searching ? 'Searching…' : 'Find' }}
      </button>
    </template>
  </Modal>
</template>
