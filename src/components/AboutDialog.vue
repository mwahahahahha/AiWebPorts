<script setup lang="ts">
import Modal from './Modal.vue';
import { closeDialog, state } from '../store';
import { assetUrl } from '../utils/icons';

const appVersion = '1.0.0';
</script>

<template>
  <Modal title="About Wireshark Web" width="660px" @close="closeDialog">
    <div class="about-dialog">
      <img class="about-logo" :src="assetUrl('logo/wslogo.svg')" alt="Wireshark" width="240" height="75" />
      <div class="about-version">
        <strong>Wireshark Web {{ appVersion }}</strong>
        <span>Browser port of the Wireshark network protocol analyzer</span>
      </div>
      <table class="props-table about-table">
        <tbody>
          <tr><th scope="row">Dissection engine</th><td>Wireshark {{ state.engine.version || '5.0.0' }} (C, compiled to WebAssembly)</td></tr>
          <tr><th scope="row">Engine bridge</th><td>Wiregasm 2.1.0 (@goodtools/wiregasm)</td></tr>
          <tr><th scope="row">Protocols reported</th><td>{{ state.engine.protocolCount ? state.engine.protocolCount.toLocaleString() : '—' }}</td></tr>
          <tr><th scope="row">User interface</th><td>Browser-native recreation of the Wireshark Qt desktop layout</td></tr>
          <tr><th scope="row">Original icons &amp; logo</th><td>From wireshark/wireshark resources (GPL-2.0-or-later)</td></tr>
          <tr><th scope="row">Runtime</th><td>Web Worker + WebAssembly, runs entirely in this browser tab</td></tr>
          <tr><th scope="row">License</th><td>GNU General Public License v2.0 or later</td></tr>
        </tbody>
      </table>
      <p class="about-text">
        This port reuses the real Wireshark protocol dissection engine and the original Wireshark visual assets.
        The desktop capture drivers, Qt windowing, Lua command line, and native file system dialogs cannot run in a
        browser; live capture is therefore not available. Every other analysis feature here calls Wireshark's own
        dissectors and taps.
      </p>
      <p class="about-links">
        <a href="https://www.wireshark.org/" target="_blank" rel="noopener">wireshark.org</a>
        <span>·</span>
        <a href="https://github.com/wireshark/wireshark" target="_blank" rel="noopener">Wireshark source</a>
        <span>·</span>
        <a href="https://github.com/good-tools/wiregasm" target="_blank" rel="noopener">Wiregasm</a>
        <span>·</span>
        <a href="https://www.gnu.org/licenses/old-licenses/gpl-2.0.html" target="_blank" rel="noopener">GPL-2.0</a>
      </p>
      <p class="about-credit">
        Wireshark is a registered trademark of the Wireshark Foundation. This browser port is an independent
        derivative work and is not endorsed by the Wireshark Foundation.
      </p>
    </div>
    <template #footer>
      <span class="foot-spacer"></span>
      <button type="button" class="btn primary" @click="closeDialog">Close</button>
    </template>
  </Modal>
</template>
