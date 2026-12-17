<script setup lang="ts">
import { computed } from 'vue';
import {
  SAMPLE_CAPTURES,
  clearRecentCaptures,
  openFile,
  openRecentCapture,
  openSample,
  removeRecentCapture,
  retryEngine,
  state,
} from '../store';
import { pickCaptureFile } from '../utils/filePicker';
import { assetUrl, iconUrl } from '../utils/icons';
import { formatBytes, formatCount } from '../utils/format';

const canOpen = computed(() => !state.capture.loading && state.engine.status !== 'error' && !state.capture.loading);
const loading = computed(() => state.capture.loading || state.engine.status === 'loading');

async function openPicker() {
  if (state.capture.loading || state.engine.status === 'error') return;
  const file = await pickCaptureFile();
  if (file) await openFile(file);
}

async function openRecent(id: string) {
  if (state.capture.loading || state.engine.status === 'error') return;
  await openRecentCapture(id);
}

async function retry() {
  try {
    await retryEngine();
  } catch {
    /* error state is shown in the welcome panel */
  }
}

function openedLabel(ts: number): string {
  const diff = Date.now() - ts;
  if (diff < 60000) return 'just now';
  if (diff < 3600000) return `${Math.floor(diff / 60000)} min ago`;
  if (diff < 86400000) return `${Math.floor(diff / 3600000)} h ago`;
  return new Date(ts).toLocaleDateString();
}
</script>

<template>
  <section class="welcome" aria-label="Wireshark start page">
    <div class="welcome-inner">
      <div class="welcome-hero">
        <img class="welcome-logo" :src="assetUrl('logo/wslogo-outlined.svg')" alt="Wireshark" width="301" height="94" />
        <p class="welcome-tagline">The world's foremost network protocol analyzer — running locally in your browser.</p>
        <div class="welcome-actions">
          <button type="button" class="btn primary big" :disabled="state.capture.loading || state.engine.status === 'error'" @click="openPicker">
            <img :src="iconUrl('document-open')" alt="" />
            Open capture file
            <kbd>Ctrl O</kbd>
          </button>
          <button type="button" class="btn big" :disabled="state.capture.loading || state.engine.status === 'error'" @click="openSample(SAMPLE_CAPTURES[0])">
            <img :src="iconUrl('capture-start')" alt="" />
            Open a sample capture
          </button>
        </div>

        <div class="engine-state" :class="state.engine.status" role="status">
          <template v-if="state.engine.status === 'loading'">
            <span class="mini-spinner" aria-hidden="true"></span>
            <span>{{ state.engine.message }}</span>
            <span class="engine-size">one-time download · about 22 MB</span>
          </template>
          <template v-else-if="state.engine.status === 'ready'">
            <span class="engine-dot ok" aria-hidden="true"></span>
            <span>Wireshark {{ state.engine.version }} dissection engine ready</span>
            <span v-if="state.engine.protocolCount" class="engine-size">{{ formatCount(state.engine.protocolCount) }} protocols loaded</span>
          </template>
          <template v-else>
            <span class="engine-dot err" aria-hidden="true"></span>
            <span>Engine failed to load: {{ state.engine.error || 'unknown error' }}</span>
            <button type="button" class="link-btn" @click="retry">Retry</button>
          </template>
        </div>
        <div v-if="state.engine.status === 'loading'" class="engine-progress" aria-hidden="true"><span></span></div>
        <div v-if="state.capture.error" class="welcome-error" role="alert">
          <img :src="iconUrl('filter-invalid')" alt="" />
          <span>{{ state.capture.error }}</span>
        </div>
      </div>

      <button type="button" class="welcome-drop" :disabled="state.capture.loading || state.engine.status === 'error'" @click="openPicker">
        <span class="drop-icon"><img :src="iconUrl('folder')" alt="" /></span>
        <span class="drop-text">
          <strong>Drop a capture file anywhere on this page</strong>
          <span>Supports PCAP, PCAPNG, CAP and the other formats Wireshark reads. Nothing is uploaded.</span>
        </span>
        <span class="drop-or">or <u>browse files</u></span>
      </button>

      <div class="welcome-columns">
        <section class="samples" aria-labelledby="samples-title">
          <div class="section-head">
            <h2 id="samples-title">Sample captures</h2>
            <span>Real captures, dissected by Wireshark in your browser</span>
          </div>
          <div class="sample-grid">
            <button
              v-for="(sample, i) in SAMPLE_CAPTURES"
              :key="sample.id"
              type="button"
              class="sample-card"
              :class="{ featured: i === 0 }"
              :disabled="state.capture.loading || state.engine.status === 'error'"
              @click="openSample(sample)"
            >
              <span class="sample-icon" aria-hidden="true">
                <img :src="iconUrl(i === 0 ? 'capture-start' : 'text-x-generic')" alt="" />
              </span>
              <span class="sample-main">
                <span class="sample-title">{{ sample.title }}</span>
                <span class="sample-desc">{{ sample.description }}</span>
                <span class="sample-foot">
                  <span class="sample-chips">
                    <span v-for="p in sample.protocols" :key="p.label" class="proto-chip" :style="{ '--chip': p.color }">{{ p.label }}</span>
                  </span>
                  <span class="sample-meta">{{ formatCount(sample.packets) }} packets · {{ sample.size }}</span>
                </span>
              </span>
              <span class="sample-open">Open <span aria-hidden="true">→</span></span>
            </button>
          </div>
        </section>

        <aside class="welcome-side">
          <section v-if="state.recents.length" class="side-card recents" aria-labelledby="recent-title">
            <div class="side-head">
              <h2 id="recent-title">Recent captures</h2>
              <button type="button" class="link-btn subtle" @click="clearRecentCaptures">Clear</button>
            </div>
            <ul class="recent-list">
              <li v-for="item in state.recents" :key="item.id">
                <button type="button" class="recent-open" :title="item.name" @click="openRecent(item.id)">
                  <img :src="iconUrl('text-x-generic')" alt="" />
                  <span class="recent-meta">
                    <span class="recent-name">{{ item.name }}</span>
                    <span class="recent-sub">{{ formatBytes(item.size) }} · {{ item.packetCount ? formatCount(item.packetCount) + ' packets' : 'capture' }} · {{ openedLabel(item.openedAt) }}</span>
                  </span>
                </button>
                <button type="button" class="recent-remove" title="Remove from recent captures" aria-label="Remove from recent captures" @click="removeRecentCapture(item.id)">
                  ×
                </button>
              </li>
            </ul>
          </section>

          <section class="side-card local-card">
            <div class="local-badge"><img :src="iconUrl('lock-closed')" alt="" /> Private by design</div>
            <h2>Your packets stay here</h2>
            <p>Captures are dissected inside a WebAssembly sandbox in this tab. No capture data is sent to a server.</p>
            <ul class="feature-list">
              <li><strong>Real Wireshark engine</strong><span>Display filters, protocol trees, streams and export objects.</span></li>
              <li><strong>Wireshark desktop layout</strong><span>Packet list, details and bytes panes with original icons.</span></li>
              <li><strong>Statistics built in</strong><span>Conversations, endpoints, I/O graph and protocol tools.</span></li>
            </ul>
          </section>

          <section class="side-card shortcuts-card">
            <h2>Quick shortcuts</h2>
            <dl>
              <div><dt>Open capture</dt><dd><kbd>Ctrl</kbd> <kbd>O</kbd></dd></div>
              <div><dt>Display filter</dt><dd><kbd>Ctrl</kbd> <kbd>/</kbd></dd></div>
              <div><dt>Find packet</dt><dd><kbd>Ctrl</kbd> <kbd>F</kbd></dd></div>
              <div><dt>Go to packet</dt><dd><kbd>Ctrl</kbd> <kbd>G</kbd></dd></div>
            </dl>
          </section>
        </aside>
      </div>

      <footer class="welcome-foot">
        <span>Powered by the <a href="https://www.wireshark.org/" target="_blank" rel="noopener">Wireshark</a> {{ state.engine.version || '5.0.0' }} dissection engine via <a href="https://github.com/good-tools/wiregasm" target="_blank" rel="noopener">Wiregasm</a> WebAssembly.</span>
        <span>Wireshark Web is free software under the GPL-2.0-or-later. Not affiliated with the Wireshark Foundation.</span>
      </footer>
    </div>
  </section>
</template>
