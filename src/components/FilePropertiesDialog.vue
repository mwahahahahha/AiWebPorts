<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import Modal from './Modal.vue';
import { closeDialog, state, toast } from '../store';
import { formatBytes, formatCount, formatDuration, formatEpoch } from '../utils/format';

const sha256 = ref('Computing…');

const summary = computed(() => state.capture.summary);
const avgSize = computed(() => {
  const s = summary.value;
  if (!s || !s.packet_count) return '—';
  return `${(s.file_length / s.packet_count).toFixed(1)} bytes`;
});
const avgRate = computed(() => {
  const s = summary.value;
  if (!s || !s.elapsed_time) return '—';
  return `${(s.packet_count / s.elapsed_time).toFixed(1)} packets/s`;
});
const bitsPerSecond = computed(() => {
  const s = summary.value;
  if (!s || !s.elapsed_time) return '—';
  return `${((s.file_length * 8) / s.elapsed_time / 1000).toFixed(1)} kbps`;
});

const rows = computed(() => {
  const s = summary.value;
  if (!s) return [];
  return [
    ['File name', state.capture.name],
    ['Location', 'Opened locally in this browser tab (not uploaded)'],
    ['File type', s.file_type || 'Unknown'],
    ['File size', `${formatBytes(s.file_length, 2)} (${formatCount(s.file_length)} bytes)`],
    ['Encapsulation type', s.file_encap_type || 'Unknown'],
    ['Packet count', formatCount(s.packet_count)],
    ['First packet', formatEpoch(s.start_time)],
    ['Last packet', formatEpoch(s.stop_time)],
    ['Capture duration', formatDuration(s.elapsed_time)],
    ['Average packet size', avgSize.value],
    ['Average packet rate', avgRate.value],
    ['Average data rate', bitsPerSecond.value],
    ['SHA-256 hash', sha256.value],
  ];
});

async function copySummary() {
  try {
    await navigator.clipboard.writeText(rows.value.map(([k, v]) => `${k}: ${v}`).join('\n'));
    toast('Capture file properties copied to the clipboard.', 'success');
  } catch {
    toast('The browser blocked clipboard access.', 'error');
  }
}

onMounted(async () => {
  const bytes = state.capture.bytes;
  if (!bytes?.byteLength) {
    sha256.value = '—';
    return;
  }
  try {
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    sha256.value = Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    sha256.value = 'Unavailable';
  }
});
</script>

<template>
  <Modal title="Capture File Properties" subtitle="Summary of the loaded capture file" icon="text-x-generic" width="720px" @close="closeDialog">
    <div v-if="!summary" class="dialog-empty">No capture file is loaded.</div>
    <div v-else class="props-dialog">
      <table class="props-table">
        <tbody>
          <tr v-for="[label, value] in rows" :key="label">
            <th scope="row">{{ label }}</th>
            <td :class="{ mono: label === 'SHA-256 hash' || label.startsWith('File size') }">{{ value }}</td>
          </tr>
        </tbody>
      </table>
      <p class="props-note">
        Wireshark Web runs the Wireshark {{ state.engine.version || '5.0.0' }} dissection engine in a Web Worker. The
        capture file and every packet remain on this device.
      </p>
    </div>
    <template #footer>
      <button type="button" class="btn" @click="copySummary">Copy summary</button>
      <span class="foot-spacer"></span>
      <button type="button" class="btn primary" @click="closeDialog">Close</button>
    </template>
  </Modal>
</template>
