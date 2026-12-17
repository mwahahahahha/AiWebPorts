<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import Modal from './Modal.vue';
import { closeDialog, getClient, state, toast } from '../store';
import type { FollowResult } from '../types';
import { base64ToBytes, bytesToLatin1, downloadBlob, formatBytes } from '../utils/format';

type FollowView = 'ascii' | 'hex' | 'carray' | 'raw';

const props = defineProps<{ name: string; filter: string }>();

const loading = ref(true);
const error = ref('');
const result = ref<FollowResult | null>(null);
const view = ref<FollowView>('ascii');
const MAX_ROWS = 20000;

const payloads = computed(() => {
  const res = result.value;
  if (!res) return [];
  return res.payloads.map((p) => ({ ...p, bytes: base64ToBytes(p.data) }));
});
const clientBytes = computed(() => payloads.value.filter((p) => p.server !== 1).reduce((sum, p) => sum + p.bytes.byteLength, 0));
const serverBytes = computed(() => payloads.value.filter((p) => p.server === 1).reduce((sum, p) => sum + p.bytes.byteLength, 0));

function asciiEscape(bytes: Uint8Array, dropCr = true): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if (b === 13) {
      if (!dropCr) out += '\\r';
    } else if (b === 10) out += '\n';
    else if (b === 9) out += '\t';
    else if (b >= 32 && b <= 126) out += String.fromCharCode(b);
    else out += `\\x${b.toString(16).padStart(2, '0')}`;
  }
  return out;
}

const asciiChunks = computed(() => {
  const out: { server: number; number: number; text: string; bytes: number }[] = [];
  let prevDir: number | null = null;
  let endedWithNewline = true;
  for (const p of payloads.value) {
    if (!p.bytes.byteLength) continue;
    let text = asciiEscape(p.bytes, true);
    if (prevDir !== null && prevDir !== p.server && !endedWithNewline) text = `\n${text}`;
    out.push({ server: p.server, number: p.number, text, bytes: p.bytes.byteLength });
    prevDir = p.server;
    endedWithNewline = text.endsWith('\n');
  }
  return out;
});

interface HexDisplayRow {
  kind: 'sep' | 'row';
  server?: number;
  packet?: number;
  bytesLen?: number;
  offset?: number;
  hex?: string;
  ascii?: string;
  text?: string;
  dir?: 'c' | 's';
}

const hexRows = computed<{ rows: HexDisplayRow[]; cut: boolean }>(() => {
  const rows: HexDisplayRow[] = [];
  let offset = 0;
  let cut = false;
  outer: for (const p of payloads.value) {
    const dir = p.server === 1 ? 's' : 'c';
    rows.push({ kind: 'sep', server: p.server, packet: p.number, bytesLen: p.bytes.byteLength });
    for (let i = 0; i < p.bytes.byteLength; i += 16) {
      if (rows.length >= MAX_ROWS) {
        cut = true;
        break outer;
      }
      const chunk = p.bytes.subarray(i, i + 16);
      const hexParts: string[] = [];
      for (let j = 0; j < 16; j++) hexParts.push(j < chunk.length ? chunk[j].toString(16).padStart(2, '0') : '  ');
      let ascii = '';
      for (let j = 0; j < chunk.length; j++) ascii += chunk[j] >= 32 && chunk[j] <= 126 ? String.fromCharCode(chunk[j]) : '.';
      rows.push({ kind: 'row', dir, offset, hex: `${hexParts.slice(0, 8).join(' ')}  ${hexParts.slice(8).join(' ')}`, ascii });
      offset += chunk.length;
    }
  }
  return { rows, cut };
});

const carrayRows = computed<{ rows: HexDisplayRow[]; cut: boolean }>(() => {
  const rows: HexDisplayRow[] = [];
  let cut = false;
  let offset = 0;
  outer: for (const p of payloads.value) {
    rows.push({ kind: 'sep', server: p.server, packet: p.number, bytesLen: p.bytes.byteLength });
    for (let i = 0; i < p.bytes.byteLength; i += 12) {
      if (rows.length >= MAX_ROWS) {
        cut = true;
        break outer;
      }
      const chunk = p.bytes.subarray(i, i + 12);
      let text = '';
      for (let j = 0; j < chunk.length; j++) text += `0x${chunk[j].toString(16).padStart(2, '0')}, `;
      rows.push({ kind: 'row', dir: p.server === 1 ? 's' : 'c', offset, text: text.trimEnd() });
      offset += chunk.length;
    }
  }
  return { rows, cut };
});

const rawChunks = computed(() =>
  payloads.value
    .filter((p) => p.bytes.byteLength)
    .map((p) => ({ server: p.server, number: p.number, bytes: p.bytes.byteLength, text: asciiEscape(p.bytes, false) }))
);

const viewText = computed(() => {
  if (!result.value) return '';
  if (view.value === 'ascii') return asciiChunks.value.map((c) => c.text).join('');
  if (view.value === 'raw') {
    return rawChunks.value.map((c) => `# Packet ${c.number} · ${c.server ? 'server → client' : 'client → server'} · ${c.bytes} bytes\n${c.text}`).join('\n\n');
  }
  if (view.value === 'carray') {
    return carrayRows.value.rows.map((r) => (r.kind === 'sep' ? `/* Packet ${r.packet} · ${r.server ? 'server → client' : 'client → server'} · ${r.bytesLen} bytes */` : r.text)).join('\n');
  }
  return hexRows.value.rows
    .map((r) => (r.kind === 'sep' ? `# Packet ${r.packet} · ${r.server ? 'server → client' : 'client → server'} · ${r.bytesLen} bytes` : `${r.offset!.toString(16).padStart(8, '0')}  ${r.hex}  ${r.ascii}`))
    .join('\n');
});

const saveExtension = computed(() => (view.value === 'carray' ? 'c' : 'txt'));

async function copyText() {
  try {
    await navigator.clipboard.writeText(viewText.value);
    toast('Stream contents copied to the clipboard.', 'success');
  } catch {
    toast('The browser blocked clipboard access.', 'error');
  }
}

function saveView() {
  const base = (state.capture.name || 'capture').replace(/\.[^.]+$/, '');
  downloadBlob(viewText.value, `${base}-${props.name}-stream.${saveExtension.value}`, 'text/plain;charset=utf-8');
}

onMounted(async () => {
  try {
    const res = await getClient().call<FollowResult>('follow', props.name, props.filter);
    result.value = res;
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err);
  } finally {
    loading.value = false;
  }
});

function dirName(server: number | undefined): string {
  return server === 1 ? 'server → client' : 'client → server';
}
</script>

<template>
  <Modal
    :title="`Follow ${props.name} Stream`"
    :subtitle="props.filter"
    icon="find-in-packet"
    width="960px"
    height="84vh"
    @close="closeDialog"
  >
    <div class="follow-dialog">
      <div v-if="loading" class="dialog-loading"><span class="mini-spinner" aria-hidden="true"></span> Reassembling {{ props.name }} stream…</div>
      <div v-else-if="error" class="dialog-empty error">{{ error }}</div>
      <template v-else-if="result">
        <div class="follow-peers">
          <div class="peer client">
            <span class="peer-role">Client</span>
            <strong>{{ result.chost || 'unknown' }}<span v-if="result.cport">:{{ result.cport }}</span></strong>
            <span class="peer-bytes">{{ formatBytes(clientBytes, 2) }} sent to server</span>
          </div>
          <div class="peer-arrow" aria-hidden="true">→<span>stream</span></div>
          <div class="peer server">
            <span class="peer-role">Server</span>
            <strong>{{ result.shost || 'unknown' }}<span v-if="result.sport">:{{ result.sport }}</span></strong>
            <span class="peer-bytes">{{ formatBytes(serverBytes, 2) }} sent to client</span>
          </div>
        </div>

        <div class="follow-view" :class="`view-${view}`" tabindex="0">
          <div v-if="!payloads.length" class="follow-empty">No payload data was found in this stream.</div>

          <template v-if="view === 'ascii'">
            <div class="follow-ascii"><span v-for="(chunk, i) in asciiChunks" :key="i" :class="chunk.server === 1 ? 'srv' : 'cli'">{{ chunk.text }}</span></div>
          </template>

          <template v-else-if="view === 'raw'">
            <div v-for="(chunk, i) in rawChunks" :key="i" class="follow-raw-chunk">
              <div class="follow-raw-head" :class="chunk.server === 1 ? 'srv' : 'cli'">
                Packet {{ chunk.number }} · {{ chunk.server === 1 ? 'server → client' : 'client → server' }} · {{ chunk.bytes }} bytes
              </div>
              <pre class="follow-raw-text" :class="chunk.server === 1 ? 'srv' : 'cli'">{{ chunk.text }}</pre>
            </div>
          </template>

          <template v-else-if="view === 'hex'">
            <div class="follow-hex">
              <template v-for="(row, i) in hexRows.rows" :key="i">
                <div v-if="row.kind === 'sep'" class="follow-hex-sep" :class="row.server === 1 ? 'srv' : 'cli'">
                  Packet {{ row.packet }} · {{ dirName(row.server) }} · {{ row.bytesLen }} bytes
                </div>
                <div v-else class="follow-hex-row" :class="row.dir === 's' ? 'srv' : 'cli'">
                  <span class="fh-off">{{ row.offset!.toString(16).padStart(8, '0') }}</span>
                  <span class="fh-hex">{{ row.hex }}</span>
                  <span class="fh-ascii">{{ row.ascii }}</span>
                </div>
              </template>
              <div v-if="hexRows.cut" class="follow-cut">Display is limited to the first {{ MAX_ROWS.toLocaleString() }} rows. Use Copy or Save view as… for the whole stream.</div>
            </div>
          </template>

          <template v-else>
            <div class="follow-hex">
              <template v-for="(row, i) in carrayRows.rows" :key="i">
                <div v-if="row.kind === 'sep'" class="follow-hex-sep" :class="row.server === 1 ? 'srv' : 'cli'">
                  /* Packet {{ row.packet }} · {{ dirName(row.server) }} · {{ row.bytesLen }} bytes */
                </div>
                <div v-else class="follow-carray-row" :class="row.dir === 's' ? 'srv' : 'cli'">
                  <span class="fh-off">{{ row.offset!.toString(16).padStart(8, '0') }}</span>
                  <span>{{ row.text }}</span>
                </div>
              </template>
              <div v-if="carrayRows.cut" class="follow-cut">Display is limited to the first {{ MAX_ROWS.toLocaleString() }} rows. Use Copy or Save view as… for the whole stream.</div>
            </div>
          </template>
        </div>
      </template>
    </div>

    <template #footer>
      <div class="seg-control" role="tablist" aria-label="Stream view">
        <button type="button" :class="{ active: view === 'ascii' }" role="tab" :aria-selected="view === 'ascii'" @click="view = 'ascii'">ASCII</button>
        <button type="button" :class="{ active: view === 'hex' }" role="tab" :aria-selected="view === 'hex'" @click="view = 'hex'">Hex Dump</button>
        <button type="button" :class="{ active: view === 'carray' }" role="tab" :aria-selected="view === 'carray'" @click="view = 'carray'">C Array</button>
        <button type="button" :class="{ active: view === 'raw' }" role="tab" :aria-selected="view === 'raw'" @click="view = 'raw'">Raw</button>
      </div>
      <span class="foot-spacer"></span>
      <button type="button" class="btn" :disabled="!result" title="Copy the stream in the current view" @click="copyText">Copy</button>
      <button type="button" class="btn" :disabled="!result" title="Save the stream in the current view" @click="saveView">Save view as…</button>
      <button type="button" class="btn primary" @click="closeDialog">Close</button>
    </template>
  </Modal>
</template>
