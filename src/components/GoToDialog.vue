<script setup lang="ts">
import { nextTick, onMounted, ref } from 'vue';
import Modal from './Modal.vue';
import { closeDialog, gotoPacket, state } from '../store';

const value = ref('');
const inputEl = ref<HTMLInputElement | null>(null);
const error = ref('');

async function submit() {
  const n = Number.parseInt(value.value, 10);
  const total = state.capture.summary?.packet_count ?? 0;
  if (!Number.isFinite(n) || n < 1) {
    error.value = 'Enter a packet number of 1 or more.';
    return;
  }
  if (total && n > total) {
    error.value = `This capture has ${total.toLocaleString()} packets.`;
    return;
  }
  closeDialog();
  await gotoPacket(n);
}

onMounted(() => nextTick(() => inputEl.value?.focus()));
</script>

<template>
  <Modal title="Go to Packet" subtitle="Jump to a packet by its frame number" icon="nav-goto" width="430px" compact @close="closeDialog">
    <form class="goto-form" @submit.prevent="submit">
      <label for="goto-number">Packet number</label>
      <input
        id="goto-number"
        ref="inputEl"
        v-model="value"
        type="number"
        min="1"
        :max="state.capture.summary?.packet_count || undefined"
        inputmode="numeric"
        class="field-input mono"
        placeholder="1"
        autocomplete="off"
      />
      <p v-if="error" class="form-error">{{ error }}</p>
      <p class="form-hint">
        Range: 1 – {{ (state.capture.summary?.packet_count ?? 0).toLocaleString() }}
      </p>
    </form>
    <template #footer>
      <span class="foot-spacer"></span>
      <button type="button" class="btn" @click="closeDialog">Cancel</button>
      <button type="button" class="btn primary" @click="submit">Go to Packet</button>
    </template>
  </Modal>
</template>
