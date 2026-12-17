<script setup lang="ts">
import { computed, ref } from 'vue';
import Modal from './Modal.vue';
import { closeDialog, state, toast } from '../store';
import { runExport, type ExportFormat, type ExportRange } from '../utils/exporters';
import { downloadBlob, formatCount } from '../utils/format';

const format = ref<ExportFormat>('text');
const range = ref<ExportRange>('all');
const includeCsvHeader = ref(true);
const exporting = ref(false);
const error = ref('');
const progressDone = ref(0);
const progressTotal = ref(0);

const allCount = computed(() => state.capture.summary?.packet_count ?? state.rows.length);
const displayedCount = computed(() => state.totalMatched || state.rows.length);
const hasSelection = computed(() => state.selectedFrame > 0);
const allCapped = computed(() => state.capture.capped || allCount.value > 50000);
const progressPercent = computed(() =>
  progressTotal.value > 0 ? Math.min(100, Math.round((progressDone.value / progressTotal.value) * 100)) : 0
);

function close() {
  if (!exporting.value) closeDialog();
}

async function run() {
  if (exporting.value) return;
  exporting.value = true;
  error.value = '';
  progressDone.value = 0;
  progressTotal.value = 0;
  try {
    const result = await runExport({
      format: format.value,
      range: range.value,
      includeCsvHeader: includeCsvHeader.value,
      onProgress: (done, total) => {
        progressDone.value = done;
        progressTotal.value = total;
      },
    });
    downloadBlob(result.text, result.filename, result.mime);
    closeDialog();
    toast(
      `Exported ${formatCount(result.packetCount)} packet${result.packetCount === 1 ? '' : 's'} to ${result.filename}${result.capped ? ' (limited to the first 50,000 packets)' : ''}.`,
      'success',
      4600
    );
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err);
  } finally {
    exporting.value = false;
  }
}
</script>

<template>
  <Modal
    title="Export Packet Dissections"
    subtitle="Save packet details or the packet list as a file in your Downloads folder"
    icon="document-save"
    width="660px"
    @close="close"
  >
    <div class="export-dialog">
      <fieldset class="option-group" :disabled="exporting">
        <legend>Format</legend>
        <label class="option-card" :class="{ active: format === 'text' }">
          <input v-model="format" type="radio" value="text" />
          <span class="option-main">
            <strong>Plain text <code>.txt</code></strong>
            <span>The protocol tree as indented text, the same details shown in the packet details pane.</span>
          </span>
        </label>
        <label class="option-card" :class="{ active: format === 'json' }">
          <input v-model="format" type="radio" value="json" />
          <span class="option-main">
            <strong>JSON <code>.json</code></strong>
            <span>Protocol fields grouped by layer in tshark-style objects (<code>_source.layers</code>), plus packet list columns.</span>
          </span>
        </label>
        <label class="option-card" :class="{ active: format === 'csv' }">
          <input v-model="format" type="radio" value="csv" />
          <span class="option-main">
            <strong>CSV <code>.csv</code></strong>
            <span>One row per packet with the packet list columns, including the current time format.</span>
          </span>
        </label>
      </fieldset>

      <fieldset class="option-group" :disabled="exporting">
        <legend>Packet range</legend>
        <label class="option-line" :class="{ active: range === 'all' }">
          <input v-model="range" type="radio" value="all" />
          <span>All packets</span>
          <span class="option-count">{{ formatCount(allCount) }}</span>
        </label>
        <label class="option-line" :class="{ active: range === 'displayed' }">
          <input v-model="range" type="radio" value="displayed" />
          <span>Displayed packets{{ state.appliedFilter ? ` (${state.appliedFilter})` : '' }}</span>
          <span class="option-count">{{ formatCount(displayedCount) }}</span>
        </label>
        <label class="option-line" :class="{ active: range === 'selected', disabled: !hasSelection }">
          <input v-model="range" type="radio" value="selected" :disabled="!hasSelection" />
          <span>Selected packet</span>
          <span class="option-count">{{ hasSelection ? `#${state.selectedFrame}` : 'none selected' }}</span>
        </label>
      </fieldset>

      <label v-if="format === 'csv'" class="check-label export-check">
        <input v-model="includeCsvHeader" type="checkbox" :disabled="exporting" />
        Include column headers as the first row
      </label>

      <p v-if="range === 'all' && allCapped" class="export-note">
        This capture has more than 50,000 packets. The export includes the first 50,000; apply a display filter and
        export “Displayed packets” to save other ranges.
      </p>
      <p v-if="format !== 'csv'" class="export-note">
        Text and JSON exports dissect each packet again with the Wireshark engine. Large exports can take a few seconds.
      </p>

      <div v-if="exporting" class="export-progress" role="status">
        <div class="export-progress-head">
          <span v-if="progressTotal > 0">Dissecting packet {{ formatCount(progressDone) }} of {{ formatCount(progressTotal) }}…</span>
          <span v-else>Preparing export…</span>
          <span>{{ progressPercent }}%</span>
        </div>
        <div class="export-progress-bar"><span :style="{ width: `${progressPercent}%` }"></span></div>
      </div>

      <div v-if="error" class="io-error" role="alert">{{ error }}</div>
    </div>

    <template #footer>
      <span class="foot-spacer"></span>
      <button type="button" class="btn" :disabled="exporting" @click="close">Cancel</button>
      <button type="button" class="btn primary" :disabled="exporting || !displayedCount" @click="run">
        {{ exporting ? 'Exporting…' : 'Export' }}
      </button>
    </template>
  </Modal>
</template>
