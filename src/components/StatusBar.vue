<script setup lang="ts">
import { computed } from 'vue';
import { state } from '../store';
import { formatCount } from '../utils/format';

const counts = computed(() => {
  if (!state.capture.loaded) return '';
  const total = state.capture.summary?.packet_count ?? state.totalMatched;
  const displayed = state.totalMatched;
  const pct = total > 0 ? (Math.min(100, (displayed / total) * 100)).toFixed(1) : '0.0';
  return `Packets: ${formatCount(total)} · Displayed: ${formatCount(displayed)} (${pct}%)${state.capture.capped ? ' · list capped' : ''}`;
});

const fieldDescription = computed(() => {
  const node = state.selectedField?.node;
  if (!node) return '';
  const filter = node.filter || '';
  const len = node.length > 0 ? ` · ${node.length} byte${node.length === 1 ? '' : 's'}` : '';
  if (!filter) return '';
  const short = filter.length > 105 ? `${filter.slice(0, 102)}…` : filter;
  return `${short}${len}`;
});
</script>

<template>
  <footer class="statusbar" role="status">
    <span class="status-left" :title="state.statusText">{{ state.statusText }}</span>
    <span class="status-field" :title="fieldDescription">{{ fieldDescription }}</span>
    <span class="status-right">
      <span v-if="counts" class="status-counts">{{ counts }}</span>
      <span class="status-profile">Profile: <strong>Default</strong></span>
    </span>
  </footer>
</template>
