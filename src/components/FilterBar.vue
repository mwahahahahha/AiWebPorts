<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import {
  applyFilter,
  clearFilter,
  clearFilterHistory,
  completeFilter,
  onFilterInput,
  removeFilterHistoryItem,
  savePrefs,
  state,
  toast,
} from '../store';
import type { CompleteField } from '../types';
import { iconUrl } from '../utils/icons';

const wrapEl = ref<HTMLElement | null>(null);
const inputEl = ref<HTMLInputElement | null>(null);
const historyOpen = ref(false);
const acOpen = ref(false);
const acItems = ref<CompleteField[]>([]);
const acIndex = ref(0);
let acTimer: ReturnType<typeof setTimeout> | null = null;
let acEpoch = 0;
let acRange = { start: 0, end: 0 };

const disabled = computed(() => !state.capture.loaded);
const showError = computed(() => state.capture.loaded && !!state.filterInput.trim() && !state.filterValid && !!state.filterError);
const wrapClass = computed(() => ({
  invalid: state.capture.loaded && !!state.filterInput.trim() && !state.filterValid,
  'not-loaded': !state.capture.loaded,
}));

function closeAc() {
  acOpen.value = false;
  acItems.value = [];
  acIndex.value = 0;
  if (acTimer) {
    clearTimeout(acTimer);
    acTimer = null;
  }
  acEpoch++;
}

function closeHistory() {
  historyOpen.value = false;
}

function currentToken(text: string, caret: number): { token: string; start: number; end: number } | null {
  const before = text.slice(0, caret);
  const match = before.match(/([A-Za-z0-9_.-]+)$/);
  if (!match) return null;
  return { token: match[1], start: caret - match[1].length, end: caret };
}

function scheduleAutocomplete(text: string, caret: number) {
  if (acTimer) clearTimeout(acTimer);
  const found = currentToken(text, caret);
  if (!found || found.token.length < 2 || !/[a-z0-9_]/i.test(found.token)) {
    closeAc();
    return;
  }
  const epoch = ++acEpoch;
  acTimer = setTimeout(async () => {
    const fields = await completeFilter(found.token);
    if (epoch !== acEpoch) return;
    const lower = found.token.toLowerCase();
    const filtered = fields
      .filter((f) => f.field && f.field.toLowerCase().startsWith(lower) && f.field.toLowerCase() !== lower)
      .slice(0, 12);
    if (!filtered.length) {
      acOpen.value = false;
      acItems.value = [];
      return;
    }
    acRange = { start: found.start, end: found.end };
    acItems.value = filtered;
    acIndex.value = 0;
    acOpen.value = true;
  }, 110);
}

function handleInput(event: Event) {
  const el = event.target as HTMLInputElement;
  const value = el.value;
  onFilterInput(value);
  historyOpen.value = false;
  scheduleAutocomplete(value, el.selectionStart ?? value.length);
}

function acceptAutocomplete(item?: CompleteField) {
  const choice = item ?? acItems.value[acIndex.value];
  const el = inputEl.value;
  if (!choice || !el) {
    closeAc();
    return;
  }
  const value = el.value;
  const next = `${value.slice(0, acRange.start)}${choice.field}${value.slice(acRange.end)}`;
  onFilterInput(next);
  closeAc();
  nextTick(() => {
    el.focus();
    const caret = acRange.start + choice.field.length;
    el.setSelectionRange(caret, caret);
  });
}

function onKeyDown(event: KeyboardEvent) {
  if (acOpen.value && acItems.value.length) {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      acIndex.value = (acIndex.value + 1) % acItems.value.length;
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      acIndex.value = (acIndex.value - 1 + acItems.value.length) % acItems.value.length;
      return;
    }
    if (event.key === 'Tab') {
      event.preventDefault();
      acceptAutocomplete();
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeAc();
      return;
    }
  }
  if (event.key === 'Enter') {
    event.preventDefault();
    closeAc();
    closeHistory();
    void runApply();
    return;
  }
  if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    if (historyOpen.value) closeHistory();
    else inputEl.value?.blur();
    return;
  }
  if (event.key === 'ArrowDown' && !state.filterInput.trim()) {
    event.preventDefault();
    historyOpen.value = !historyOpen.value;
  }
}

async function runApply(filter?: string) {
  if (disabled.value) return;
  closeAc();
  closeHistory();
  await applyFilter(filter);
}

function runClear() {
  closeAc();
  closeHistory();
  void clearFilter();
  nextTick(() => inputEl.value?.focus());
}

function toggleHistory() {
  if (disabled.value) return;
  closeAc();
  historyOpen.value = !historyOpen.value;
}

function pickHistory(text: string) {
  onFilterInput(text);
  closeHistory();
  nextTick(() => {
    inputEl.value?.focus();
    void runApply(text);
  });
}

function removeHistory(text: string) {
  removeFilterHistoryItem(text);
}

function bookmarkFilter() {
  const text = state.filterInput.trim();
  if (disabled.value) return;
  if (!text) {
    toast('Type a display filter first, then save it to the history list.', 'info');
    return;
  }
  onFilterInput(text);
  state.filterHistory = [text, ...state.filterHistory.filter((x) => x !== text)].slice(0, 15);
  savePrefs();
  toast('Display filter saved to the history list.', 'success', 2000);
}

function onPointerDown(event: PointerEvent) {
  if (!wrapEl.value) return;
  if (!wrapEl.value.contains(event.target as Node)) {
    closeAc();
    closeHistory();
  }
}

watch(
  () => state.filterFocusTick,
  () => {
    nextTick(() => {
      inputEl.value?.focus();
      inputEl.value?.select();
    });
  }
);

watch(
  () => state.capture.loaded,
  (loaded) => {
    if (!loaded) {
      closeAc();
      closeHistory();
    }
  }
);

onMounted(() => document.addEventListener('pointerdown', onPointerDown, true));
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onPointerDown, true);
  if (acTimer) clearTimeout(acTimer);
});
</script>

<template>
  <div class="filter-area">
    <div class="filterbar" role="search" aria-label="Display filter">
      <button
        type="button"
        class="filter-btn bookmark-btn"
        :disabled="disabled"
        :title="disabled ? 'Load a capture to use display filters' : 'Save this display filter to the history list'"
        aria-label="Save display filter to history"
        @click="bookmarkFilter"
      >
        <img :src="iconUrl('bookmark-display')" alt="" />
      </button>

      <div ref="wrapEl" class="filter-input-wrap" :class="wrapClass">
        <input
          ref="inputEl"
          class="filter-input"
          type="text"
          role="combobox"
          aria-label="Apply a display filter"
          :aria-expanded="acOpen || historyOpen"
          aria-autocomplete="list"
          autocomplete="off"
          autocapitalize="off"
          spellcheck="false"
          :disabled="disabled"
          :placeholder="disabled ? 'Load a capture file to apply display filters' : 'Apply a display filter ... <Ctrl-/>'"
          :title="showError ? state.filterError : 'Example: http.request.method == &quot;GET&quot;  ·  tcp.port == 80  ·  ip.addr == 10.0.0.1'"
          :value="state.filterInput"
          @input="handleInput"
          @keydown="onKeyDown"
          @click="closeHistory()"
        />
        <button
          type="button"
          class="filter-inline-btn"
          :disabled="disabled"
          title="Display filter history"
          aria-label="Show display filter history"
          @click.stop="toggleHistory"
        >
          <img :src="iconUrl('filter-dropdown')" alt="" />
        </button>

        <div v-if="acOpen && acItems.length" class="filter-popup ac-popup" role="listbox" aria-label="Display filter completions">
          <button
            v-for="(item, i) in acItems"
            :key="item.field"
            type="button"
            class="ac-item"
            :class="{ active: i === acIndex }"
            role="option"
            :aria-selected="i === acIndex"
            @mousedown.prevent="acceptAutocomplete(item)"
            @mouseenter="acIndex = i"
          >
            <code>{{ item.field }}</code>
            <span class="ac-name">{{ item.name }}</span>
          </button>
          <div class="ac-hint"><kbd>↑</kbd><kbd>↓</kbd> choose · <kbd>Tab</kbd> complete · <kbd>Enter</kbd> apply</div>
        </div>

        <div v-if="historyOpen" class="filter-popup history-popup" role="menu" aria-label="Display filter history">
          <div class="history-head">
            <span>Display filter history</span>
            <button v-if="state.filterHistory.length" type="button" class="link-btn subtle" @click="clearFilterHistory">Clear all</button>
          </div>
          <div v-if="!state.filterHistory.length" class="history-empty">No saved filters yet. Applied filters are added here automatically.</div>
          <div v-for="entry in state.filterHistory" :key="entry" class="history-row">
            <button type="button" class="history-entry" :title="entry" @click="pickHistory(entry)">
              <img :src="iconUrl('filter-history')" alt="" />
              <code>{{ entry }}</code>
            </button>
            <button type="button" class="history-remove" title="Remove from history" aria-label="Remove from history" @click.stop="removeHistory(entry)">×</button>
          </div>
        </div>
      </div>

      <button
        type="button"
        class="filter-btn apply-btn"
        :disabled="disabled"
        title="Apply this display filter (Enter)"
        aria-label="Apply display filter"
        @mousedown.prevent
        @click="runApply()"
      >
        <img :src="iconUrl('filter-apply')" alt="" />
      </button>
      <button
        type="button"
        class="filter-btn"
        :disabled="disabled || !state.filterInput"
        title="Remove the display filter"
        aria-label="Clear display filter"
        @click="runClear"
      >
        <img :src="iconUrl('filter-clear')" alt="" />
      </button>
      <button
        type="button"
        class="filter-btn"
        :disabled="disabled"
        title="Display filter history"
        aria-label="Display filter history"
        @click="toggleHistory"
      >
        <img :src="iconUrl('filter-history')" alt="" />
      </button>
      <span class="filter-hint" aria-hidden="true">Display Filter</span>
    </div>
    <div v-if="showError" class="filter-error-bar" role="alert">
      <img :src="iconUrl('filter-invalid')" alt="" />
      <span>{{ state.filterError }}</span>
    </div>
  </div>
</template>
