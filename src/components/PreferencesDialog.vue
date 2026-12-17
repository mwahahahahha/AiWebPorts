<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import Modal from './Modal.vue';
import {
  closeDialog,
  getClient,
  reloadCapture,
  setFontSize,
  setLayout,
  setTheme,
  setTimeFormat,
  state,
  toast,
  toggleColorize,
} from '../store';
import type { LayoutId, ThemeMode } from '../store';
import type { Pref, PrefModule } from '../types';
import type { TimeFormat } from '../utils/format';
import { pickCaptureFile } from '../utils/filePicker';
import { iconUrl } from '../utils/icons';

interface ModuleNode {
  name: string;
  title: string;
  description: string;
}

interface PendingChange {
  module: string;
  name: string;
  value: string;
  original: string;
}

const props = defineProps<{ initialModule?: string }>();

const T_UINT = 1;
const T_BOOL = 2;
const T_ENUM = 4;
const T_STRING = 8;
const T_RANGE = 16;
const T_SAVE_FILENAME = 1 << 7;
const T_DIRNAME = 1 << 11;
const T_OPEN_FILENAME = 1 << 14;
const T_PASSWORD = 1 << 15;

type PrefKind = 'bool' | 'enum' | 'uint' | 'text' | 'range' | 'password' | 'file' | 'unsupported';

const modules = ref<PrefModule[]>([]);
const modulesLoading = ref(true);
const modulesError = ref('');
const filter = ref('');
const protocolsExpanded = ref(false);
const selected = ref<{ kind: 'appearance' } | { kind: 'engine'; module: ModuleNode }>({ kind: 'appearance' });
const prefs = ref<Pref[]>([]);
const prefsLoading = ref(false);
const prefsError = ref('');
const changes = reactive<Record<string, PendingChange>>({});
const applying = ref(false);
const applyError = ref('');
const prefCache = new Map<string, Pref[]>();
let prefsEpoch = 0;

const groups = computed<ModuleNode[]>(() => {
  const out: ModuleNode[] = [];
  for (const m of modules.value) {
    if (m.name === 'protocols') continue;
    if (m.submodules.length) {
      for (const sub of m.submodules) {
        out.push({ name: sub.name, title: `${m.title}: ${sub.title || sub.name}`, description: sub.description });
      }
    } else {
      out.push({ name: m.name, title: m.title || m.name, description: m.description });
    }
  }
  return out.sort((a, b) => a.title.localeCompare(b.title));
});

const protocols = computed<ModuleNode[]>(() => {
  const group = modules.value.find((m) => m.name === 'protocols');
  return [...(group?.submodules ?? [])]
    .map((p) => ({ name: p.name, title: p.title || p.name, description: p.description }))
    .sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }) || a.name.localeCompare(b.name));
});

const query = computed(() => filter.value.trim().toLowerCase());
const matchingGroups = computed(() => {
  const q = query.value;
  if (!q) return groups.value;
  return groups.value.filter((g) => `${g.title} ${g.name} ${g.description}`.toLowerCase().includes(q));
});
const matchingProtocols = computed(() => {
  const q = query.value;
  if (!q) return protocols.value;
  return protocols.value.filter((p) => `${p.title} ${p.name} ${p.description}`.toLowerCase().includes(q));
});
const showProtocolList = computed(() => !!query.value || protocolsExpanded.value);
const appearanceMatches = computed(() => {
  const q = query.value;
  if (!q) return true;
  for (const word of ['appearance', 'theme', 'font', 'size', 'color', 'colour', 'colorize', 'time', 'display', 'layout', 'layout']) {
    if (word.includes(q)) return true;
  }
  return false;
});

const editablePrefs = computed(() => prefs.value.filter((p) => prefKind(p) !== 'unsupported'));
const dirtyCount = computed(() => Object.keys(changes).length);

function keyFor(moduleName: string, prefName: string): string {
  return `${moduleName}::${prefName}`;
}

function prefKind(p: Pref): PrefKind {
  switch (p.type) {
    case T_BOOL:
      return 'bool';
    case T_ENUM:
      return 'enum';
    case T_UINT:
      return 'uint';
    case T_STRING:
    case T_DIRNAME:
      return 'text';
    case T_RANGE:
      return 'range';
    case T_PASSWORD:
      return 'password';
    case T_OPEN_FILENAME:
      return 'file';
    case T_SAVE_FILENAME:
      return 'unsupported';
    default:
      return 'unsupported';
  }
}

function originalValue(p: Pref): string {
  switch (prefKind(p)) {
    case 'bool':
      return String(!!p.bool_value);
    case 'enum': {
      const opts = p.enum_value ?? [];
      const chosen = opts.find((o) => o.selected) ?? opts[0];
      return chosen ? chosen.name : '';
    }
    case 'uint':
      return String(p.uint_value ?? 0);
    case 'range':
      return p.range_value ?? '';
    default:
      return p.string_value ?? '';
  }
}

function currentValue(moduleName: string, p: Pref): string {
  const change = changes[keyFor(moduleName, p.name)];
  return change ? change.value : originalValue(p);
}

function currentBool(moduleName: string, p: Pref): boolean {
  return currentValue(moduleName, p) === 'true';
}

function setPending(moduleName: string, p: Pref, value: string) {
  const key = keyFor(moduleName, p.name);
  const original = originalValue(p);
  if (value === original) {
    delete changes[key];
    return;
  }
  changes[key] = { module: moduleName, name: p.name, value, original };
}

function onBoolChange(moduleName: string, p: Pref, event: Event) {
  setPending(moduleName, p, String((event.target as HTMLInputElement).checked));
}

function onTextChange(moduleName: string, p: Pref, event: Event) {
  setPending(moduleName, p, (event.target as HTMLInputElement | HTMLSelectElement).value);
}

function blurOnEnter(event: KeyboardEvent) {
  (event.target as HTMLInputElement).blur();
}

function selectAppearance() {
  selected.value = { kind: 'appearance' };
  prefsEpoch++;
  prefsLoading.value = false;
  prefsError.value = '';
}

async function selectModule(mod: ModuleNode) {
  selected.value = { kind: 'engine', module: mod };
  applyError.value = '';
  const epoch = ++prefsEpoch;
  if (prefCache.has(mod.name)) {
    prefs.value = prefCache.get(mod.name)!;
    prefsLoading.value = false;
    prefsError.value = '';
    return;
  }
  prefsLoading.value = true;
  prefsError.value = '';
  prefs.value = [];
  try {
    const list = await getClient().call<Pref[]>('listPrefs', mod.name);
    prefCache.set(mod.name, list);
    if (epoch === prefsEpoch) prefs.value = list;
  } catch (err) {
    if (epoch === prefsEpoch) prefsError.value = err instanceof Error ? err.message : String(err);
  } finally {
    if (epoch === prefsEpoch) prefsLoading.value = false;
  }
}

async function browseFile(p: Pref) {
  if (selected.value.kind !== 'engine') return;
  const moduleName = selected.value.module.name;
  const file = await pickCaptureFile();
  if (!file) return;
  prefsError.value = '';
  try {
    const buffer = await file.arrayBuffer();
    const path = await getClient().call<string>('uploadFile', file.name, buffer);
    setPending(moduleName, p, path);
    toast(`Uploaded ${file.name} into the engine. Click Apply to use it.`, 'success', 2800);
  } catch (err) {
    prefsError.value = err instanceof Error ? err.message : String(err);
  }
}

function revertAll() {
  for (const key of Object.keys(changes)) delete changes[key];
  applyError.value = '';
}

async function applyChanges() {
  if (applying.value || !dirtyCount.value) return;
  applying.value = true;
  applyError.value = '';
  const list = Object.values(changes);
  try {
    const client = getClient();
    for (const change of list) {
      await client.call('setPref', change.module, change.name, change.value);
    }
    await client.call('applyPrefs');
    for (const key of Object.keys(changes)) delete changes[key];
    closeDialog();
    toast(`${list.length} preference${list.length === 1 ? '' : 's'} applied.${state.capture.loaded ? ' Reloading the capture…' : ''}`, 'success');
    if (state.capture.loaded) void reloadCapture(true);
  } catch (err) {
    applyError.value = err instanceof Error ? err.message : String(err);
  } finally {
    applying.value = false;
  }
}

function onFontInput(event: Event) {
  setFontSize(Number((event.target as HTMLInputElement).value));
}

function onTimeFormatChange(event: Event) {
  setTimeFormat((event.target as HTMLSelectElement).value as TimeFormat);
}

function onLayoutChange(event: Event) {
  setLayout(Number((event.target as HTMLSelectElement).value) as LayoutId);
}

const themeOptions: { value: ThemeMode; label: string; icon: string }[] = [
  { value: 'light', label: 'Light', icon: 'appearance-light' },
  { value: 'dark', label: 'Dark', icon: 'appearance-dark' },
  { value: 'system', label: 'System', icon: 'appearance-system' },
];

onMounted(async () => {
  try {
    modules.value = await getClient().call<PrefModule[]>('listModules');
    const wanted = props.initialModule?.toLowerCase();
    if (wanted) {
      const target =
        protocols.value.find((p) => p.name.toLowerCase() === wanted) ??
        groups.value.find((g) => g.name.toLowerCase() === wanted);
      if (target) {
        if (protocols.value.includes(target)) protocolsExpanded.value = true;
        await selectModule(target);
      }
    }
  } catch (err) {
    modulesError.value = err instanceof Error ? err.message : String(err);
  } finally {
    modulesLoading.value = false;
  }
});
</script>

<template>
  <Modal
    title="Wireshark Preferences"
    subtitle="Appearance settings apply immediately. Protocol preferences apply and reload the capture."
    icon="capture-options"
    width="1060px"
    height="86vh"
    @close="closeDialog"
  >
    <div class="prefs-dialog">
      <aside class="pref-nav">
        <div class="pref-search">
          <img :src="iconUrl('find')" alt="" />
          <input v-model="filter" type="search" placeholder="Search preferences (e.g. tls, http)" aria-label="Search preference modules" />
        </div>
        <div class="pref-tree" role="listbox" aria-label="Preference pages">
          <button v-if="!query || appearanceMatches" type="button" class="pref-tree-item special" :class="{ active: selected.kind === 'appearance' }" role="option" :aria-selected="selected.kind === 'appearance'" @click="selectAppearance">
            <img :src="iconUrl('appearance-light')" alt="" />
            <span>Appearance</span>
          </button>

          <template v-if="!query">
            <div class="pref-tree-sep"></div>
            <div class="pref-tree-heading">Engine settings</div>
          </template>
          <div v-else class="pref-tree-heading">Search results</div>

          <div v-if="modulesLoading" class="pref-tree-loading"><span class="mini-spinner" aria-hidden="true"></span> Loading modules…</div>
          <div v-else-if="modulesError" class="pref-tree-empty">{{ modulesError }}</div>
          <template v-else>
            <button
              v-for="g in matchingGroups"
              :key="g.name"
              type="button"
              class="pref-tree-item"
              :class="{ active: selected.kind === 'engine' && selected.module.name === g.name }"
              role="option"
              :aria-selected="selected.kind === 'engine' && selected.module.name === g.name"
              :title="g.description"
              @click="selectModule(g)"
            >
              <span>{{ g.title }}</span>
              <span class="pref-tree-key">{{ g.name }}</span>
            </button>

            <div class="pref-tree-sep"></div>
            <button v-if="!query" type="button" class="pref-tree-item group-toggle" :aria-expanded="protocolsExpanded" @click="protocolsExpanded = !protocolsExpanded">
              <img :src="iconUrl(protocolsExpanded ? 'section-expanded' : 'section-collapsed')" alt="" />
              <span>Protocols</span>
              <span class="pref-count">{{ protocols.length }}</span>
            </button>
            <div v-else class="pref-tree-heading">Protocols <span class="pref-count">{{ matchingProtocols.length }}</span></div>

            <template v-if="showProtocolList">
              <button
                v-for="p in query ? matchingProtocols : protocols"
                :key="p.name"
                type="button"
                class="pref-tree-item protocol"
                :class="{ active: selected.kind === 'engine' && selected.module.name === p.name }"
                role="option"
                :aria-selected="selected.kind === 'engine' && selected.module.name === p.name"
                :title="p.description"
                @click="selectModule(p)"
              >
                <span>{{ p.title }}</span>
                <span class="pref-tree-key">{{ p.name }}</span>
              </button>
            </template>

            <div v-if="query && !matchingGroups.length && !matchingProtocols.length" class="pref-tree-empty">No preferences match “{{ filter.trim() }}”.</div>
          </template>
        </div>
      </aside>

      <section class="pref-content">
        <template v-if="selected.kind === 'appearance'">
          <header class="pref-content-head">
            <div>
              <h3>Appearance</h3>
              <p>Configure how Wireshark Web looks and how packet times are shown. These settings are saved in this browser.</p>
            </div>
          </header>
          <div class="pref-list appearance-list">
            <div class="pref-row static">
              <div class="pref-text">
                <span class="pref-title">Theme</span>
                <p class="pref-desc">Choose a light or dark interface, or follow the operating system setting.</p>
              </div>
              <div class="pref-control">
                <div class="seg-control theme-seg" role="group" aria-label="Theme">
                  <button v-for="opt in themeOptions" :key="opt.value" type="button" :class="{ active: state.theme === opt.value }" :aria-pressed="state.theme === opt.value" @click="setTheme(opt.value)">
                    <img :src="iconUrl(opt.icon)" alt="" />{{ opt.label }}
                  </button>
                </div>
              </div>
            </div>

            <div class="pref-row static">
              <div class="pref-text">
                <span class="pref-title">Font size</span>
                <p class="pref-desc">Text size for the packet list, protocol tree, byte pane and dialogs.</p>
              </div>
              <div class="pref-control">
                <div class="font-size-control">
                  <button type="button" class="btn small" aria-label="Smaller font" @click="setFontSize(state.fontSize - 1)">−</button>
                  <input type="range" min="10" max="18" step="1" :value="state.fontSize" aria-label="Font size" @input="onFontInput" />
                  <button type="button" class="btn small" aria-label="Larger font" @click="setFontSize(state.fontSize + 1)">+</button>
                  <span class="font-size-value">{{ state.fontSize }} px</span>
                </div>
              </div>
            </div>

            <div class="pref-row static">
              <div class="pref-text">
                <span class="pref-title">Colorize Packet List</span>
                <p class="pref-desc">Use Wireshark's packet coloring rules returned by the engine (HTTP green, TCP handshakes, errors, and so on).</p>
              </div>
              <div class="pref-control">
                <label class="check-label"><input type="checkbox" :checked="state.colorize" @change="toggleColorize" /> Colorize packets</label>
              </div>
            </div>

            <div class="pref-row static">
              <div class="pref-text">
                <span class="pref-title">Time display format</span>
                <p class="pref-desc">Format of the Time column in the packet list, like View → Time Display Format.</p>
              </div>
              <div class="pref-control">
                <select class="field-select pref-select" :value="state.timeFormat" aria-label="Time display format" @change="onTimeFormatChange">
                  <option value="relative">Seconds since beginning of capture</option>
                  <option value="delta">Seconds since previous displayed packet</option>
                  <option value="utc">UTC time</option>
                  <option value="local">Local time</option>
                </select>
              </div>
            </div>

            <div class="pref-row static">
              <div class="pref-text">
                <span class="pref-title">Pane layout</span>
                <p class="pref-desc">Choose which panes are visible, like View → Layout. You can also drag the splitters.</p>
              </div>
              <div class="pref-control">
                <select class="field-select pref-select" :value="state.layout" aria-label="Pane layout" @change="onLayoutChange">
                  <option :value="1">1 — Packet List only</option>
                  <option :value="2">2 — Packet List, Details and Bytes</option>
                  <option :value="3">3 — Packet List and Details</option>
                  <option :value="4">4 — Packet List and Bytes</option>
                </select>
              </div>
            </div>
          </div>
          <p class="pref-note">
            Enabled Protocols is in the Analyze menu. Protocol-specific settings are listed on the left when you expand
            Protocols or search for a name such as <code>tcp</code>, <code>http</code> or <code>tls</code>.
          </p>
        </template>

        <template v-else>
          <header class="pref-content-head">
            <div>
              <h3>{{ selected.module.title }}</h3>
              <p>{{ selected.module.description || `Preferences for the ${selected.module.title} protocol.` }}</p>
            </div>
            <code class="pref-module-name">{{ selected.module.name }}</code>
          </header>

          <div v-if="prefsLoading" class="dialog-loading"><span class="mini-spinner" aria-hidden="true"></span> Reading {{ selected.module.title }} preferences from Wireshark…</div>
          <div v-else-if="prefsError" class="dialog-empty error">{{ prefsError }}</div>
          <div v-else-if="!editablePrefs.length" class="pref-none">
            <strong>This module has no preferences that can be edited here.</strong>
            <span v-if="prefs.length">The engine reports {{ prefs.length }} advanced preference{{ prefs.length === 1 ? '' : 's' }} of a type the browser UI does not edit.</span>
            <span v-else>The engine reports no preferences for this protocol/module.</span>
          </div>
          <div v-else class="pref-list">
            <div
              v-for="p in editablePrefs"
              :key="p.name"
              class="pref-row"
              :class="{ modified: !!changes[keyFor(selected.module.name, p.name)] }"
            >
              <div class="pref-text">
                <label :for="`pref-${selected.module.name}-${p.name}`" class="pref-title">
                  {{ p.title || p.name }}
                  <span v-if="changes[keyFor(selected.module.name, p.name)]" class="pref-modified">modified</span>
                </label>
                <p class="pref-desc">{{ p.description || 'No description.' }}</p>
                <code class="pref-key">{{ p.name }}</code>
              </div>
              <div class="pref-control">
                <template v-if="prefKind(p) === 'bool'">
                  <label class="check-label">
                    <input
                      :id="`pref-${selected.module.name}-${p.name}`"
                      type="checkbox"
                      :checked="currentBool(selected.module.name, p)"
                      @change="onBoolChange(selected.module.name, p, $event)"
                    />
                    {{ currentBool(selected.module.name, p) ? 'Enabled' : 'Disabled' }}
                  </label>
                </template>

                <template v-else-if="prefKind(p) === 'enum'">
                  <select
                    :id="`pref-${selected.module.name}-${p.name}`"
                    class="field-select pref-select"
                    :value="currentValue(selected.module.name, p)"
                    @change="onTextChange(selected.module.name, p, $event)"
                  >
                    <option v-for="opt in p.enum_value" :key="opt.name" :value="opt.name" :title="opt.description">{{ opt.name }}</option>
                  </select>
                </template>

                <template v-else-if="prefKind(p) === 'file'">
                  <div class="pref-file">
                    <input
                      :id="`pref-${selected.module.name}-${p.name}`"
                      class="field-input mono"
                      readonly
                      :value="currentValue(selected.module.name, p)"
                      placeholder="No file selected"
                      :title="currentValue(selected.module.name, p)"
                    />
                    <button type="button" class="btn small" @click="browseFile(p)">Browse…</button>
                    <button v-if="currentValue(selected.module.name, p)" type="button" class="btn small" title="Remove the selected file" @click="setPending(selected.module.name, p, '')">Clear</button>
                  </div>
                  <p class="pref-control-hint">The file is copied into the in-browser Wireshark file system.</p>
                </template>

                <template v-else>
                  <input
                    :id="`pref-${selected.module.name}-${p.name}`"
                    class="field-input mono pref-input"
                    :type="prefKind(p) === 'password' ? 'password' : 'text'"
                    :inputmode="prefKind(p) === 'uint' ? 'numeric' : undefined"
                    :value="currentValue(selected.module.name, p)"
                    spellcheck="false"
                    autocomplete="off"
                    @change="onTextChange(selected.module.name, p, $event)"
                    @keydown.enter.prevent="blurOnEnter"
                  />
                </template>
              </div>
            </div>
          </div>
        </template>

        <div v-if="applyError" class="io-error pref-apply-error" role="alert">{{ applyError }}</div>
      </section>
    </div>

    <template #footer>
      <span class="pref-dirty" :class="{ on: dirtyCount > 0 }">
        {{ dirtyCount ? `${dirtyCount} protocol preference${dirtyCount === 1 ? '' : 's'} pending` : 'No pending protocol preference changes' }}
      </span>
      <button type="button" class="btn" :disabled="!dirtyCount || applying" @click="revertAll">Revert</button>
      <span class="foot-spacer"></span>
      <button type="button" class="btn" :disabled="applying" @click="closeDialog">Cancel</button>
      <button type="button" class="btn primary" :disabled="!dirtyCount || applying" @click="applyChanges">
        {{ applying ? 'Applying…' : 'Apply' }}
      </button>
    </template>
  </Modal>
</template>
