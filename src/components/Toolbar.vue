<script setup lang="ts">
import { computed } from 'vue';
import { savePrefs, selectFirstPacket, selectLastPacket, setColumnWidth, state, stepSelection, toggleColorize, zoomFont } from '../store';
import { iconUrl } from '../utils/icons';

const emit = defineEmits<{
  (e: 'open'): void;
  (e: 'save'): void;
  (e: 'close'): void;
  (e: 'reload'): void;
  (e: 'find'): void;
  (e: 'goto'): void;
}>();

const loaded = computed(() => state.capture.loaded);
const busy = computed(() => state.capture.loading);

function resetColumns() {
  const defaults = [62, 112, 190, 190, 96, 76, 620];
  defaults.forEach((w, i) => setColumnWidth(i, w));
  savePrefs();
}
</script>

<template>
  <div class="toolbar" role="toolbar" aria-label="Main toolbar">
    <button type="button" class="tb-btn disabled-capture" disabled title="Start capture — live capture needs native OS capture drivers and is not available in the browser port">
      <img :src="iconUrl('capture-start-normal')" alt="Start capture (unavailable in browser)" />
    </button>
    <button type="button" class="tb-btn disabled-capture" disabled title="Stop capture — live capture is not available in the browser port">
      <img :src="iconUrl('capture-stop')" alt="Stop capture (unavailable in browser)" />
    </button>
    <button type="button" class="tb-btn disabled-capture" disabled title="Restart capture — live capture is not available in the browser port">
      <img :src="iconUrl('capture-restart')" alt="Restart capture (unavailable in browser)" />
    </button>
    <button type="button" class="tb-btn disabled-capture" disabled title="Capture options — live capture is not available in the browser port">
      <img :src="iconUrl('capture-options')" alt="Capture options (unavailable in browser)" />
    </button>

    <span class="tb-sep" aria-hidden="true"></span>

    <button type="button" class="tb-btn" title="Open a capture file (Ctrl+O)" aria-label="Open capture file" :disabled="busy" @click="emit('open')">
      <img :src="iconUrl('document-open')" alt="" />
    </button>
    <button type="button" class="tb-btn" title="Save the capture file as… (Ctrl+S)" aria-label="Save capture file as" :disabled="!loaded || busy" @click="emit('save')">
      <img :src="iconUrl('file-save')" alt="" />
    </button>
    <button type="button" class="tb-btn" title="Close the capture file (Ctrl+W)" aria-label="Close capture file" :disabled="!loaded || busy" @click="emit('close')">
      <img :src="iconUrl('file-close')" alt="" />
    </button>
    <button type="button" class="tb-btn" title="Reload the capture file (Ctrl+R)" aria-label="Reload capture file" :disabled="!loaded || busy" @click="emit('reload')">
      <img :src="iconUrl('file-reload')" alt="" />
    </button>

    <span class="tb-sep" aria-hidden="true"></span>

    <button type="button" class="tb-btn" title="Find a packet (Ctrl+F)" aria-label="Find packet" :disabled="!loaded" @click="emit('find')">
      <img :src="iconUrl('find')" alt="" />
    </button>
    <button type="button" class="tb-btn" title="Go to packet number (Ctrl+G)" aria-label="Go to packet" :disabled="!loaded" @click="emit('goto')">
      <img :src="iconUrl('nav-goto')" alt="" />
    </button>

    <span class="tb-sep" aria-hidden="true"></span>

    <button type="button" class="tb-btn" title="First packet (Ctrl+Home)" aria-label="First packet" :disabled="!loaded" @click="selectFirstPacket">
      <img :src="iconUrl('nav-first')" alt="" />
    </button>
    <button type="button" class="tb-btn" title="Previous packet (Ctrl+Up)" aria-label="Previous packet" :disabled="!loaded" @click="stepSelection(-1)">
      <img :src="iconUrl('nav-previous')" alt="" />
    </button>
    <button type="button" class="tb-btn" title="Next packet (Ctrl+Down)" aria-label="Next packet" :disabled="!loaded" @click="stepSelection(1)">
      <img :src="iconUrl('nav-next')" alt="" />
    </button>
    <button type="button" class="tb-btn" title="Last packet (Ctrl+End)" aria-label="Last packet" :disabled="!loaded" @click="selectLastPacket">
      <img :src="iconUrl('nav-last')" alt="" />
    </button>

    <span class="tb-sep" aria-hidden="true"></span>

    <button type="button" class="tb-btn" title="Zoom out packet list and trees (Ctrl+-)" aria-label="Zoom out" @click="zoomFont(-1)">
      <img :src="iconUrl('zoom-out')" alt="" />
    </button>
    <button type="button" class="tb-btn" title="Zoom in packet list and trees (Ctrl++)" aria-label="Zoom in" @click="zoomFont(1)">
      <img :src="iconUrl('zoom-in')" alt="" />
    </button>
    <button type="button" class="tb-btn" title="Reset zoom to 100% (Ctrl+0)" aria-label="Reset zoom" @click="zoomFont(100 - state.fontSize)">
      <img :src="iconUrl('zoom-reset')" alt="" />
    </button>

    <span class="tb-sep" aria-hidden="true"></span>

    <button type="button" class="tb-btn" :class="{ active: state.colorize }" :title="state.colorize ? 'Colour packets using Wireshark colouring rules (on)' : 'Colour packets using Wireshark colouring rules (off)'" aria-label="Toggle packet colouring" :aria-pressed="state.colorize" @click="toggleColorize">
      <img :src="iconUrl('view-colorize')" alt="" />
    </button>
    <button type="button" class="tb-btn" title="Reset column widths" aria-label="Reset column widths" @click="resetColumns">
      <img :src="iconUrl('view-resize-columns')" alt="" />
    </button>
    <span class="tb-spacer"></span>
    <span class="tb-engine" :title="`Wireshark ${state.engine.version || ''} dissection engine running in a Web Worker`">
      <span class="engine-dot" :class="state.engine.status" aria-hidden="true"></span>
      <span>Wireshark {{ state.engine.version || 'engine' }}</span>
    </span>
  </div>
</template>
