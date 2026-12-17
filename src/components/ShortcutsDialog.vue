<script setup lang="ts">
import Modal from './Modal.vue';
import { closeDialog } from '../store';

const groups = [
  {
    title: 'File & capture',
    items: [
      ['Open capture file', 'Ctrl + O'],
      ['Save capture file as…', 'Ctrl + S'],
      ['Close capture file', 'Ctrl + W'],
      ['Reload capture file', 'Ctrl + R'],
      ['Capture file properties', 'Ctrl + Alt + Shift + P'],
    ],
  },
  {
    title: 'Find & filter',
    items: [
      ['Focus the display filter', 'Ctrl + /'],
      ['Apply the display filter', 'Enter (in filter bar)'],
      ['Find a packet', 'Ctrl + F'],
      ['Find next / previous', 'Ctrl + N / Ctrl + B'],
      ['Go to packet number', 'Ctrl + G'],
    ],
  },
  {
    title: 'Packets',
    items: [
      ['Select next / previous packet', '↓ / ↑'],
      ['First / last packet', 'Ctrl + Home / Ctrl + End'],
      ['Mark or unmark packet', 'Ctrl + M'],
      ['Ignore or unignore packet', 'Ctrl + Shift + I'],
      ['Set or remove time reference', 'Ctrl + T'],
      ['Expand / collapse protocol tree row', '→ / ←'],
      ['Expand all / collapse all fields', 'Ctrl + E / Ctrl + Shift + E'],
    ],
  },
  {
    title: 'View & analysis',
    items: [
      ['Conversations / Endpoints', 'Ctrl + Alt + C / Ctrl + Alt + E'],
      ['Follow the selected stream', 'Ctrl + Alt + Shift + F'],
      ['Zoom in / out / reset', 'Ctrl + + / Ctrl + − / Ctrl + 0'],
      ['Close menu, dialog or popup', 'Esc'],
    ],
  },
];
</script>

<template>
  <Modal title="Keyboard Shortcuts" subtitle="The shortcuts that work in Wireshark Web" icon="find-menu" width="760px" @close="closeDialog">
    <div class="shortcuts-dialog">
      <section v-for="group in groups" :key="group.title" class="shortcut-group">
        <h3>{{ group.title }}</h3>
        <dl>
          <div v-for="[label, keys] in group.items" :key="label">
            <dt>{{ label }}</dt>
            <dd>
              <kbd v-for="part in keys.split(' + ')" :key="part">{{ part }}</kbd>
            </dd>
          </div>
        </dl>
      </section>
    </div>
    <template #footer>
      <span class="foot-spacer"></span>
      <button type="button" class="btn primary" @click="closeDialog">Close</button>
    </template>
  </Modal>
</template>
