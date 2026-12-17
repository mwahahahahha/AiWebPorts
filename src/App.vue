<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import AppMenu from './components/AppMenu.vue';
import ContextMenu from './components/ContextMenu.vue';
import Toolbar from './components/Toolbar.vue';
import FilterBar from './components/FilterBar.vue';
import WelcomeView from './components/WelcomeView.vue';
import PacketList from './components/PacketList.vue';
import PacketDetails from './components/PacketDetails.vue';
import PacketBytes from './components/PacketBytes.vue';
import StatusBar from './components/StatusBar.vue';
import FilePropertiesDialog from './components/FilePropertiesDialog.vue';
import GoToDialog from './components/GoToDialog.vue';
import AboutDialog from './components/AboutDialog.vue';
import ShortcutsDialog from './components/ShortcutsDialog.vue';
import FollowStreamDialog from './components/FollowStreamDialog.vue';
import StatsDialog from './components/StatsDialog.vue';
import ExportObjectsDialog from './components/ExportObjectsDialog.vue';
import IoGraphDialog from './components/IoGraphDialog.vue';
import EnabledProtocolsDialog from './components/EnabledProtocolsDialog.vue';
import PreferencesDialog from './components/PreferencesDialog.vue';
import FindPacketDialog from './components/FindPacketDialog.vue';
import ExportDissectionsDialog from './components/ExportDissectionsDialog.vue';
import {
  SAMPLE_CAPTURES,
  applyAsFilterExpression,
  clearRecentCaptures,
  closeCapture,
  collapseAllNodes,
  dismissToast,
  expandAllNodes,
  followCandidates,
  gotoPacket,
  ignoreSelected,
  initEngine,
  loadPrefs,
  markSelected,
  openDialog,
  openFile,
  openRecentCapture,
  openSample,
  prepareAsFilterExpression,
  refreshRecents,
  reloadCapture,
  selectFirstPacket,
  selectLastPacket,
  setLayout,
  setTheme,
  setTimeFormat,
  state,
  stepSelection,
  toast,
  toggleColorize,
  toggleNode,
  toggleTimeReference,
  zoomFont,
} from './store';
import type { MenuDef, MenuItemDef } from './menu-types';
import type { FrameRow, TreeNode } from './types';
import { detailsToText } from './utils/exporters';
import { repeatLastFind } from './utils/find';
import {
  base64ToBytes,
  bytesToLatin1,
  downloadBlob,
  formatBytes,
  formatCount,
  splitInfoAddress,
  type TimeFormat,
} from './utils/format';
import { assetUrl, iconUrl } from './utils/icons';
import { pickCaptureFile } from './utils/filePicker';

const workspaceRef = ref<HTMLElement | null>(null);
const bottomRef = ref<HTMLElement | null>(null);
const topRatio = ref(0.46);
const bottomRatio = ref(0.56);
const ctxMenu = ref<{ x: number; y: number; items: MenuItemDef[] } | null>(null);
const dragActive = ref(false);
let dragDepth = 0;

const PANE_KEY = 'wireshark-web-pane-layout-v1';

const loaded = computed(() => state.capture.loaded);
const busy = computed(() => state.capture.loading);
const showWelcome = computed(() => !state.capture.loaded && !state.capture.loading);
const canOpenFile = computed(() => !busy.value && state.engine.status !== 'error');
const dialogType = computed(() => state.dialog?.type ?? null);
const dialogProps = computed<Record<string, unknown>>(() => state.dialog?.props ?? {});
const dialogInitialTab = computed(() => (typeof dialogProps.value.initialTab === 'string' ? dialogProps.value.initialTab : undefined));
const followName = computed(() => String(dialogProps.value.name ?? ''));
const followFilter = computed(() => String(dialogProps.value.filter ?? ''));
const prefInitialModule = computed(() => (typeof dialogProps.value.module === 'string' ? dialogProps.value.module : undefined));

// ---------------------------------------------------------------------------
// File actions
// ---------------------------------------------------------------------------

function loadPanePrefs() {
  try {
    const raw = localStorage.getItem(PANE_KEY);
    if (!raw) return;
    const data = JSON.parse(raw) as { topRatio?: number; bottomRatio?: number };
    if (typeof data.topRatio === 'number' && Number.isFinite(data.topRatio)) topRatio.value = Math.min(0.82, Math.max(0.18, data.topRatio));
    if (typeof data.bottomRatio === 'number' && Number.isFinite(data.bottomRatio)) bottomRatio.value = Math.min(0.8, Math.max(0.22, data.bottomRatio));
  } catch {
    /* ignore */
  }
}

function savePanePrefs() {
  try {
    localStorage.setItem(PANE_KEY, JSON.stringify({ topRatio: topRatio.value, bottomRatio: bottomRatio.value }));
  } catch {
    /* ignore */
  }
}

async function openPicker() {
  if (busy.value) return;
  const file = await pickCaptureFile();
  if (file) await openFile(file);
}

function reloadCurrent() {
  if (state.capture.loaded && !state.capture.loading) void reloadCapture(true);
}

function saveCaptureAs() {
  if (!state.capture.loaded || !state.capture.bytes) return;
  const name = state.capture.name || 'capture.pcap';
  downloadBlob(new Uint8Array(state.capture.bytes), name, 'application/octet-stream');
  toast(`Saved ${name} to your downloads folder.`, 'success', 2600);
}

function openFind() {
  if (state.capture.loaded) openDialog('find');
}

function openGoto() {
  if (state.capture.loaded) openDialog('goto');
}

function focusFilter() {
  if (state.capture.loaded) state.filterFocusTick++;
}

function followSelectedStream() {
  if (!followCandidates.value.length) {
    toast('Select a packet with a followable stream first.', 'info');
    return;
  }
  const [name, filter] = followCandidates.value[0];
  openDialog('follow', { name, filter });
}

// ---------------------------------------------------------------------------
// Menus
// ---------------------------------------------------------------------------

function recentMenuItems(): MenuItemDef[] {
  if (!state.recents.length) return [{ label: 'No recent captures', disabled: true }];
  const items: MenuItemDef[] = state.recents.map((r) => ({
    label: r.name,
    accel: r.packetCount ? `${formatCount(r.packetCount)} pkts` : undefined,
    action: () => void openRecentCapture(r.id),
  }));
  items.push({ separator: true }, { label: 'Clear Recent Captures', action: () => void clearRecentCaptures() });
  return items;
}

function sampleMenuItems(): MenuItemDef[] {
  return SAMPLE_CAPTURES.map((sample) => ({
    label: sample.title,
    accel: `${sample.packets} pkts`,
    action: () => void openSample(sample),
  }));
}

function exportObjectsItems(): MenuItemDef[] {
  return ['HTTP', 'TFTP', 'SMB', 'DICOM', 'IMF'].map((tab) => ({
    label: tab,
    action: () => openDialog('exportObjects', { initialTab: tab }),
  }));
}

function followMenuItems(): MenuItemDef[] {
  if (!state.capture.loaded || !state.detail) return [{ label: 'Load and select a packet first', disabled: true }];
  if (!followCandidates.value.length) return [{ label: 'No followable stream in this packet', disabled: true }];
  return followCandidates.value.map(([name, filter]) => ({
    label: name,
    action: () => openDialog('follow', { name, filter }),
  }));
}

function timeFormatItems(): MenuItemDef[] {
  const options: [TimeFormat, string][] = [
    ['relative', 'Seconds Since Beginning of Capture'],
    ['delta', 'Seconds Since Previous Displayed Packet'],
    ['utc', 'UTC Time'],
    ['local', 'Local Time'],
  ];
  return options.map(([value, label]) => ({
    label,
    checked: state.timeFormat === value,
    action: () => setTimeFormat(value),
  }));
}

function layoutItems(): MenuItemDef[] {
  const options: [1 | 2 | 3 | 4, string][] = [
    [1, '1 — Packet List Only'],
    [2, '2 — Packet List, Details and Bytes'],
    [3, '3 — Packet List and Details'],
    [4, '4 — Packet List and Bytes'],
  ];
  return options.map(([value, label]) => ({
    label,
    checked: state.layout === value,
    action: () => setLayout(value),
  }));
}

function zoomItems(): MenuItemDef[] {
  return [
    { label: 'Zoom In', accel: 'Ctrl++', action: () => zoomFont(1) },
    { label: 'Zoom Out', accel: 'Ctrl+-', action: () => zoomFont(-1) },
    { label: 'Reset Zoom', accel: 'Ctrl+0', action: () => zoomFont(100 - state.fontSize) },
  ];
}

function themeItems(): MenuItemDef[] {
  const options: ['light' | 'dark' | 'system', string][] = [
    ['light', 'Light'],
    ['dark', 'Dark'],
    ['system', 'Follow System'],
  ];
  return options.map(([value, label]) => ({
    label,
    checked: state.theme === value,
    action: () => setTheme(value),
  }));
}

function applyMenuItems(expr: string): MenuItemDef[] {
  return [
    { label: 'Selected', action: () => applyAsFilterExpression(expr, 'selected') },
    { label: 'Not Selected', action: () => applyAsFilterExpression(expr, 'not') },
    { separator: true },
    { label: '... and Selected', action: () => applyAsFilterExpression(expr, 'and') },
    { label: '... or Selected', action: () => applyAsFilterExpression(expr, 'or') },
  ];
}

function prepareMenuItems(expr: string): MenuItemDef[] {
  return [
    { label: 'Selected', action: () => prepareAsFilterExpression(expr, 'selected') },
    { label: '... and Selected', action: () => prepareAsFilterExpression(expr, 'and') },
    { label: '... or Selected', action: () => prepareAsFilterExpression(expr, 'or') },
  ];
}

const menus = computed<MenuDef[]>(() => {
  const hasCap = state.capture.loaded;
  const isBusy = state.capture.loading;
  const row = state.rows.find((r) => r.number === state.selectedFrame);
  const frameExpr = state.selectedFrame ? `frame.number == ${state.selectedFrame}` : '';
  return [
    {
      id: 'file',
      label: 'File',
      items: [
        { label: 'Open…', accel: 'Ctrl+O', disabled: !canOpenFile.value, action: () => void openPicker() },
        { label: 'Open Recent', disabled: isBusy, submenu: recentMenuItems() },
        { label: 'Open Sample Capture', disabled: isBusy, submenu: sampleMenuItems() },
        { separator: true },
        { label: 'Save As…', accel: 'Ctrl+S', disabled: !hasCap || isBusy, action: saveCaptureAs },
        { label: 'Export Packet Dissections…', disabled: !hasCap || isBusy, action: () => openDialog('exportDissections') },
        { label: 'Export Objects', disabled: !hasCap || isBusy, submenu: exportObjectsItems() },
        { separator: true },
        { label: 'Capture File Properties', accel: 'Ctrl+Alt+Shift+P', disabled: !hasCap, action: () => openDialog('fileProperties') },
        { separator: true },
        { label: 'Close', accel: 'Ctrl+W', disabled: !hasCap || isBusy, action: closeCapture },
      ],
    },
    {
      id: 'edit',
      label: 'Edit',
      items: [
        { label: 'Find Packet…', accel: 'Ctrl+F', disabled: !hasCap, action: openFind },
        { label: 'Find Next', accel: 'Ctrl+N', disabled: !hasCap, action: () => void repeatLastFind(1) },
        { label: 'Find Previous', accel: 'Ctrl+B', disabled: !hasCap, action: () => void repeatLastFind(-1) },
        { separator: true },
        {
          label: state.marked.has(state.selectedFrame) ? 'Unmark Packet' : 'Mark Packet',
          accel: 'Ctrl+M',
          checked: state.marked.has(state.selectedFrame),
          disabled: !hasCap || !state.selectedFrame,
          action: markSelected,
        },
        {
          label: state.ignored.has(state.selectedFrame) ? 'Unignore Packet' : 'Ignore Packet',
          accel: 'Ctrl+Shift+I',
          checked: state.ignored.has(state.selectedFrame),
          disabled: !hasCap || !state.selectedFrame,
          action: ignoreSelected,
        },
        {
          label: state.timeRefFrame === state.selectedFrame ? 'Unset Time Reference' : 'Set Time Reference',
          accel: 'Ctrl+T',
          checked: state.timeRefFrame === state.selectedFrame && !!state.selectedFrame,
          disabled: !hasCap || !state.selectedFrame,
          action: toggleTimeReference,
        },
        { separator: true },
        { label: 'Preferences…', accel: 'Ctrl+Shift+P', action: () => openDialog('preferences') },
      ],
    },
    {
      id: 'view',
      label: 'View',
      items: [
        { label: 'Colorize Packet List', checked: state.colorize, action: toggleColorize },
        { separator: true },
        { label: 'Time Display Format', submenu: timeFormatItems() },
        { label: 'Layout', submenu: layoutItems() },
        { label: 'Zoom', submenu: zoomItems() },
        { separator: true },
        { label: 'Expand All', accel: 'Ctrl+E', disabled: !hasCap || !state.detail, action: expandAllNodes },
        { label: 'Collapse All', accel: 'Ctrl+Shift+E', disabled: !hasCap || !state.detail, action: collapseAllNodes },
        { separator: true },
        { label: 'Theme', submenu: themeItems() },
      ],
    },
    {
      id: 'go',
      label: 'Go',
      items: [
        { label: 'Go to Packet…', accel: 'Ctrl+G', disabled: !hasCap, action: openGoto },
        { separator: true },
        { label: 'First Packet', accel: 'Ctrl+Home', disabled: !hasCap, action: selectFirstPacket },
        { label: 'Last Packet', accel: 'Ctrl+End', disabled: !hasCap, action: selectLastPacket },
        { label: 'Next Packet', accel: 'Ctrl+Down', disabled: !hasCap, action: () => stepSelection(1) },
        { label: 'Previous Packet', accel: 'Ctrl+Up', disabled: !hasCap, action: () => stepSelection(-1) },
        ...(row ? [{ separator: true }, { label: `Selected: Packet ${row.number}`, disabled: true }] : []),
      ],
    },
    {
      id: 'capture',
      label: 'Capture',
      items: [
        { header: 'Live capture needs native OS capture drivers' },
        { label: 'Start Capture', disabled: true },
        { label: 'Stop Capture', disabled: true },
        { label: 'Restart Capture', disabled: true },
        { label: 'Capture Options', disabled: true },
        { separator: true },
        { label: 'Capture Filters', disabled: true },
        { label: 'Refresh Interfaces', disabled: true },
        { separator: true },
        { label: 'Open Capture File…', accel: 'Ctrl+O', disabled: !canOpenFile.value, action: () => void openPicker() },
      ],
    },
    {
      id: 'analyze',
      label: 'Analyze',
      items: [
        { label: 'Focus Display Filter', accel: 'Ctrl+/', disabled: !hasCap, action: focusFilter },
        { separator: true },
        { label: 'Enabled Protocols…', disabled: state.engine.status !== 'ready' || isBusy, action: () => openDialog('protocols') },
        { label: 'Follow', disabled: !hasCap, submenu: followMenuItems() },
        { separator: true },
        { label: 'Conversations', disabled: !hasCap, action: () => openDialog('conversations') },
        { label: 'Endpoints', disabled: !hasCap, action: () => openDialog('endpoints') },
        { label: 'I/O Graph', disabled: !hasCap, action: () => openDialog('iograph') },
        ...(frameExpr
          ? [
              { separator: true },
              { label: 'Apply as Filter', disabled: !hasCap, submenu: applyMenuItems(frameExpr) },
              { label: 'Prepare as Filter', disabled: !hasCap, submenu: prepareMenuItems(frameExpr) },
            ]
          : []),
      ],
    },
    {
      id: 'statistics',
      label: 'Statistics',
      items: [
        { label: 'Conversations', disabled: !hasCap, action: () => openDialog('conversations') },
        { label: 'Endpoints', disabled: !hasCap, action: () => openDialog('endpoints') },
        { label: 'I/O Graph', disabled: !hasCap, action: () => openDialog('iograph') },
        { separator: true },
        { label: 'Export Objects', disabled: !hasCap || isBusy, submenu: exportObjectsItems() },
      ],
    },
    {
      id: 'help',
      label: 'Help',
      items: [
        { label: 'Keyboard Shortcuts', action: () => openDialog('shortcuts') },
        { label: 'About Wireshark Web', action: () => openDialog('about') },
        { separator: true },
        { label: "Wireshark User's Guide", action: () => window.open('https://www.wireshark.org/docs/wsug_html_chunked/', '_blank', 'noopener,noreferrer') },
        { label: 'Display Filter Reference', action: () => window.open('https://www.wireshark.org/docs/dfref/', '_blank', 'noopener,noreferrer') },
        { separator: true },
        { header: `Wireshark ${state.engine.version || '5.0.0'} engine · Wiregasm 2.1.0` },
      ],
    },
  ];
});

// ---------------------------------------------------------------------------
// Context menus
// ---------------------------------------------------------------------------

async function writeClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through to the legacy path */
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    area.setAttribute('aria-hidden', 'true');
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

async function copyText(text: string, what: string) {
  const ok = await writeClipboard(text);
  if (ok) toast(`${what} copied to the clipboard.`, 'success', 1900);
  else toast('The browser blocked clipboard access.', 'error', 2800);
}

function showMenu(event: MouseEvent, items: MenuItemDef[]) {
  event.preventDefault();
  event.stopPropagation();
  ctxMenu.value = { x: event.clientX, y: event.clientY, items };
}

function firstFilterPrefix(nodes: TreeNode[]): string {
  for (const node of nodes) {
    const token = (node.filter || '').trim().split(/\s+/)[0] ?? '';
    if (token) {
      const prefix = token.split('.')[0].toLowerCase();
      if (prefix && prefix !== '_ws') return prefix;
    }
    const deeper = firstFilterPrefix(node.tree);
    if (deeper) return deeper;
  }
  return '';
}

const PREF_MODULES = new Set(['http', 'http2', 'tcp', 'udp', 'ip', 'ipv6', 'tls', 'dns', 'dhcp', 'tftp', 'eth', 'arp', 'icmp']);

function protocolPrefsSubmenu(): MenuItemDef[] {
  const detail = state.detail;
  const out: MenuItemDef[] = [];
  const seen = new Set<string>();
  if (detail) {
    for (const root of detail.tree) {
      let key = firstFilterPrefix([root]);
      if (!key) key = firstFilterPrefix(root.tree);
      if (key === 'ssl') key = 'tls';
      if (!key || !PREF_MODULES.has(key) || seen.has(key)) continue;
      seen.add(key);
      const label = (root.label.split(':')[0] || key).trim().slice(0, 34);
      out.push({ label, action: () => openDialog('preferences', { module: key }) });
      if (out.length >= 6) break;
    }
  }
  return out.length ? out : [{ label: 'No editable protocol preferences for this packet', disabled: true }];
}

function conversationFilterForRow(row: FrameRow): string {
  const a = splitInfoAddress(row.columns[2] ?? '');
  const b = splitInfoAddress(row.columns[3] ?? '');
  const proto = (row.columns[4] ?? '').toLowerCase();
  const ipv4 = /^\d{1,3}(\.\d{1,3}){3}$/;
  const mac = /^([0-9a-f]{2}:){5}[0-9a-f]{2}$/i;
  const isIPv6 = (host: string) => host.includes(':') && !mac.test(host) && /^[0-9a-fA-F:.]+$/.test(host);
  const aIp = ipv4.test(a.host) || isIPv6(a.host);
  const bIp = ipv4.test(b.host) || isIPv6(b.host);
  if (!aIp || !bIp) return '';
  const l3 = isIPv6(a.host) || isIPv6(b.host) ? 'ipv6' : 'ip';
  const transport = proto.includes('udp')
    ? 'udp'
    : proto.includes('tcp') || proto.includes('http') || proto.includes('tls') || proto.includes('ssl')
      ? 'tcp'
      : '';
  const parts = [`${l3}.addr == ${a.host}`, `${l3}.addr == ${b.host}`];
  if (transport && /^\d+$/.test(a.port) && /^\d+$/.test(b.port)) {
    parts.push(`${transport}.port == ${a.port}`, `${transport}.port == ${b.port}`);
  }
  return parts.join(' && ');
}

function hexDump(bytes: Uint8Array): string {
  const lines: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += 16) {
    const chunk = bytes.subarray(offset, Math.min(bytes.length, offset + 16));
    const hexPart: string[] = Array.from(chunk, (b) => b.toString(16).padStart(2, '0'));
    while (hexPart.length < 16) hexPart.push('  ');
    const ascii = Array.from(chunk, (b) => (b >= 32 && b <= 126 ? String.fromCharCode(b) : '.')).join('');
    lines.push(`${offset.toString(16).padStart(8, '0')}  ${hexPart.slice(0, 8).join(' ')}  ${hexPart.slice(8).join(' ')}  ${ascii}`);
  }
  return lines.join('\n');
}

function escapeCsv(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

function copyDetailText() {
  const detail = state.detail;
  if (!detail) {
    toast('Select a packet first.', 'info', 2000);
    return;
  }
  void copyText(detailsToText([detail]).trimEnd(), 'Packet details');
}

function copyDetailCsv() {
  const detail = state.detail;
  if (!detail) {
    toast('Select a packet first.', 'info', 2000);
    return;
  }
  const lines = ['Level,Field,Value'];
  const walk = (nodes: TreeNode[], depth: number) => {
    for (const node of nodes) {
      const label = node.label;
      const idx = label.indexOf(': ');
      const field = idx >= 0 ? label.slice(0, idx) : '';
      const value = idx >= 0 ? label.slice(idx + 2) : label;
      lines.push(`${depth},${escapeCsv(field)},${escapeCsv(value)}`);
      if (node.tree.length) walk(node.tree, depth + 1);
    }
  };
  walk(detail.tree, 0);
  void copyText(lines.join('\r\n'), 'Packet details CSV');
}

function copyPacketHex() {
  const bytes = state.detailBytes[0] ?? new Uint8Array(0);
  if (!bytes.byteLength) {
    toast('Select a packet with bytes first.', 'info', 2000);
    return;
  }
  void copyText(hexDump(bytes), 'Packet bytes');
}

function openRowMenu({ event, row }: { event: MouseEvent; row: FrameRow }) {
  const n = row.number;
  const frameExpr = `frame.number == ${n}`;
  const convFilter = conversationFilterForRow(row);
  const detailReady = state.detail?.number === n;
  const followItems: MenuItemDef[] = detailReady && followCandidates.value.length
    ? followCandidates.value.map(([name, filter]) => ({ label: name, action: () => openDialog('follow', { name, filter }) }))
    : [{ label: detailReady ? 'No followable stream in this packet' : 'Packet details are loading…', disabled: true }];
  const items: MenuItemDef[] = [
    { header: `Packet ${n} — ${row.columns[4] ?? ''}` },
    {
      label: state.marked.has(n) ? 'Unmark Packet' : 'Mark Packet',
      accel: 'Ctrl+M',
      checked: state.marked.has(n),
      action: markSelected,
    },
    {
      label: state.ignored.has(n) ? 'Unignore Packet' : 'Ignore Packet',
      accel: 'Ctrl+Shift+I',
      checked: state.ignored.has(n),
      action: ignoreSelected,
    },
    {
      label: state.timeRefFrame === n ? 'Unset Time Reference' : 'Set Time Reference',
      accel: 'Ctrl+T',
      checked: state.timeRefFrame === n,
      action: toggleTimeReference,
    },
    { separator: true },
    { label: 'Apply as Filter', submenu: applyMenuItems(frameExpr) },
    { label: 'Prepare as Filter', submenu: prepareMenuItems(frameExpr) },
    ...(convFilter
      ? [
          {
            label: 'Conversation Filter',
            submenu: [
              { label: 'Selected', action: () => applyAsFilterExpression(convFilter, 'selected') },
              { label: 'Not Selected', action: () => applyAsFilterExpression(convFilter, 'not') },
              { separator: true },
              { label: 'Prepare as Filter', action: () => prepareAsFilterExpression(convFilter, 'selected') },
            ] as MenuItemDef[],
          },
        ]
      : []),
    { label: 'Follow', submenu: followItems },
    { separator: true },
    {
      label: 'Copy',
      submenu: [
        { label: 'Packet Summary as Text', action: () => void copyText(row.columns.join('\t'), 'Packet summary') },
        { label: 'Packet Details as Text', action: copyDetailText },
        { label: 'Packet Details as CSV', action: copyDetailCsv },
        { label: 'Packet Bytes as Hex Dump', action: copyPacketHex },
      ],
    },
    { label: 'Protocol Preferences', submenu: protocolPrefsSubmenu() },
  ];
  showMenu(event, items);
}

function openDetailMenu(payload: { event: MouseEvent; node: TreeNode; key: string; hasChildren: boolean; expanded: boolean }) {
  const { event, node, key, hasChildren, expanded } = payload;
  const expr = (node.filter || '').trim() || (node.type === 'framenum' && node.fnum ? `frame.number == ${node.fnum}` : '');
  const fieldName = (node.filter || '').trim().split(/\s+/)[0] ?? '';
  const label = node.label;
  const sep = label.indexOf(': ');
  const value = sep >= 0 ? label.slice(sep + 2) : label;
  const items: MenuItemDef[] = [
    { header: label.length > 74 ? `${label.slice(0, 71)}…` : label },
    {
      label: 'Copy',
      submenu: [
        { label: 'Field Value', action: () => void copyText(value, 'Field value') },
        { label: 'Field Name', disabled: !fieldName, action: () => void copyText(fieldName, 'Field name') },
        { label: 'Full Label', action: () => void copyText(label, 'Field label') },
        { label: 'As Filter', disabled: !expr, action: () => void copyText(expr, 'Field filter') },
      ],
    },
    ...(expr
      ? [
          { label: 'Apply as Filter', submenu: applyMenuItems(expr) },
          { label: 'Prepare as Filter', submenu: prepareMenuItems(expr) },
        ]
      : []),
    { separator: true },
    ...(node.type === 'framenum' && node.fnum
      ? [{ label: `Go to Frame ${node.fnum}`, action: () => void gotoPacket(node.fnum as number) }]
      : []),
    ...(node.type === 'url' && node.url && /^https?:\/\//i.test(node.url)
      ? [{ label: 'Open URL in New Tab', action: () => window.open(node.url as string, '_blank', 'noopener,noreferrer') }]
      : []),
    ...(node.type === 'framenum' || node.type === 'url' ? [{ separator: true }] : []),
    ...(hasChildren ? [{ label: expanded ? 'Collapse This Field' : 'Expand This Field', action: () => toggleNode(key) }] : []),
    { label: 'Expand All Fields', accel: 'Ctrl+E', action: expandAllNodes },
    { label: 'Collapse All Fields', accel: 'Ctrl+Shift+E', action: collapseAllNodes },
    { separator: true },
    { label: 'Protocol Preferences', submenu: protocolPrefsSubmenu() },
  ];
  showMenu(event, items);
}

function openBytesMenu(payload: { event: MouseEvent; sourceIndex: number; offset: number | null }) {
  const { event, sourceIndex, offset } = payload;
  const detail = state.detail;
  const source = detail?.data_sources[sourceIndex];
  if (!detail || !source) return;
  const bytes = state.detailBytes[sourceIndex] ?? base64ToBytes(source.data);
  const sourceName = source.name || `Data source ${sourceIndex + 1}`;
  const items: MenuItemDef[] = [
    { header: sourceName },
    {
      label: offset !== null ? `Copy Selected Byte — 0x${(bytes[offset] ?? 0).toString(16).padStart(2, '0')} (offset ${offset})` : 'Copy Selected Byte',
      disabled: offset === null,
      action: () => {
        if (offset !== null) void copyText((bytes[offset] ?? 0).toString(16).padStart(2, '0'), 'Byte value');
      },
    },
    { label: 'Copy All Bytes as Hex Dump', action: () => void copyText(hexDump(bytes), 'Packet bytes') },
    {
      label: 'Copy All Bytes as Hex String',
      action: () => void copyText(Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' '), 'Packet bytes'),
    },
    { label: 'Copy Data Source as Text', action: () => void copyText(bytesToLatin1(bytes), 'Data source text') },
    { label: 'Copy Data Source as Base64', action: () => void copyText(source.data, 'Data source') },
    { separator: true },
    { label: 'Protocol Preferences', submenu: protocolPrefsSubmenu() },
  ];
  showMenu(event, items);
}

// ---------------------------------------------------------------------------
// Pane splitters
// ---------------------------------------------------------------------------

function startHSplit(event: PointerEvent) {
  if (event.button !== 0) return;
  event.preventDefault();
  const area = workspaceRef.value;
  if (!area) return;
  const rect = area.getBoundingClientRect();
  if (rect.height < 10) return;
  document.body.classList.add('is-row-resizing');
  const move = (ev: PointerEvent) => {
    const ratio = (ev.clientY - rect.top) / rect.height;
    topRatio.value = Math.min(0.82, Math.max(0.18, ratio));
  };
  const stop = () => {
    document.body.classList.remove('is-row-resizing');
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', stop);
    window.removeEventListener('pointercancel', stop);
    savePanePrefs();
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', stop);
  window.addEventListener('pointercancel', stop);
}

function startVSplit(event: PointerEvent) {
  if (event.button !== 0) return;
  event.preventDefault();
  const container = bottomRef.value;
  if (!container) return;
  const rect = container.getBoundingClientRect();
  if (rect.width < 10) return;
  document.body.classList.add('is-col-resizing');
  const move = (ev: PointerEvent) => {
    const ratio = (ev.clientX - rect.left) / rect.width;
    bottomRatio.value = Math.min(0.8, Math.max(0.22, ratio));
  };
  const stop = () => {
    document.body.classList.remove('is-col-resizing');
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', stop);
    window.removeEventListener('pointercancel', stop);
    savePanePrefs();
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', stop);
  window.addEventListener('pointercancel', stop);
}

// ---------------------------------------------------------------------------
// Drag and drop
// ---------------------------------------------------------------------------

function hasFiles(event: DragEvent): boolean {
  const types = event.dataTransfer?.types;
  if (!types) return false;
  for (let i = 0; i < types.length; i++) if (types[i] === 'Files') return true;
  return false;
}

function onDragEnter(event: DragEvent) {
  if (!hasFiles(event)) return;
  event.preventDefault();
  dragDepth++;
  dragActive.value = true;
}

function onDragOver(event: DragEvent) {
  if (!hasFiles(event)) return;
  event.preventDefault();
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
}

function onDragLeave(event: DragEvent) {
  if (!hasFiles(event)) return;
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) dragActive.value = false;
}

async function onDrop(event: DragEvent) {
  if (!hasFiles(event)) return;
  event.preventDefault();
  dragDepth = 0;
  dragActive.value = false;
  const files = Array.from(event.dataTransfer?.files ?? []);
  if (!files.length) return;
  if (busy.value) {
    toast('Wait for the current capture to finish loading.', 'info', 2400);
    return;
  }
  const file = files[0];
  if (files.length > 1) toast(`Opening the first dropped file: ${file.name}`, 'info', 2400);
  await openFile(file);
}

// ---------------------------------------------------------------------------
// Keyboard shortcuts
// ---------------------------------------------------------------------------

function isEditableTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || !el.tagName) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

function onGlobalKeyDown(event: KeyboardEvent) {
  if (state.dialog || ctxMenu.value) return;
  const ctrl = event.ctrlKey || event.metaKey;
  const key = event.key.toLowerCase();
  const hasCap = state.capture.loaded;
  const editable = isEditableTarget(event.target);

  if (ctrl && event.altKey && event.shiftKey) {
    if (key === 'p') {
      event.preventDefault();
      if (hasCap) openDialog('fileProperties');
      return;
    }
    if (key === 'f') {
      event.preventDefault();
      if (hasCap) followSelectedStream();
      return;
    }
  }
  if (ctrl && event.altKey && !event.shiftKey) {
    if (key === 'c') {
      event.preventDefault();
      if (hasCap) openDialog('conversations');
      return;
    }
    if (key === 'e') {
      event.preventDefault();
      if (hasCap) openDialog('endpoints');
      return;
    }
  }
  if (ctrl && event.shiftKey && !event.altKey) {
    if (key === 'p') {
      event.preventDefault();
      openDialog('preferences');
      return;
    }
    if (key === 'i') {
      event.preventDefault();
      if (hasCap) ignoreSelected();
      return;
    }
    if (key === 'e') {
      event.preventDefault();
      if (hasCap && state.detail) collapseAllNodes();
      return;
    }
  }
  if (!ctrl) return;
  if (editable && !['o', 's', 'f', 'g', 'n', 'b', '/'].includes(key)) return;

  switch (key) {
    case 'o':
      event.preventDefault();
      if (canOpenFile.value) void openPicker();
      break;
    case 's':
      event.preventDefault();
      if (hasCap && !busy.value) saveCaptureAs();
      break;
    case 'w':
      if (hasCap && !busy.value) {
        event.preventDefault();
        closeCapture();
      }
      break;
    case 'r':
      if (hasCap && !busy.value) {
        event.preventDefault();
        void reloadCapture(true);
      }
      break;
    case 'f':
      event.preventDefault();
      if (hasCap) openDialog('find');
      break;
    case 'g':
      event.preventDefault();
      if (hasCap) openDialog('goto');
      break;
    case 'n':
      event.preventDefault();
      if (hasCap) void repeatLastFind(1);
      break;
    case 'b':
      event.preventDefault();
      if (hasCap) void repeatLastFind(-1);
      break;
    case 'm':
      event.preventDefault();
      if (hasCap) markSelected();
      break;
    case 't':
      event.preventDefault();
      if (hasCap) toggleTimeReference();
      break;
    case 'e':
      event.preventDefault();
      if (hasCap && state.detail) expandAllNodes();
      break;
    case '/':
      event.preventDefault();
      if (hasCap) focusFilter();
      break;
    case '=':
    case '+':
      event.preventDefault();
      zoomFont(1);
      break;
    case '-':
      event.preventDefault();
      zoomFont(-1);
      break;
    case '0':
      event.preventDefault();
      zoomFont(100 - state.fontSize);
      break;
    case 'home':
      if (hasCap) {
        event.preventDefault();
        selectFirstPacket();
      }
      break;
    case 'end':
      if (hasCap) {
        event.preventDefault();
        selectLastPacket();
      }
      break;
    case 'arrowdown':
      if (hasCap) {
        event.preventDefault();
        stepSelection(1);
      }
      break;
    case 'arrowup':
      if (hasCap) {
        event.preventDefault();
        stepSelection(-1);
      }
      break;
    default:
      break;
  }
}

watch(
  () => [state.capture.name, state.capture.loaded] as const,
  () => {
    document.title =
      state.capture.loaded && state.capture.name
        ? `${state.capture.name} — Wireshark Web`
        : 'Wireshark Web — The Wireshark Network Analyzer';
  },
  { immediate: true }
);

onMounted(() => {
  loadPrefs();
  loadPanePrefs();
  void refreshRecents();
  initEngine().catch(() => {
    /* error state is rendered by WelcomeView */
  });
  window.addEventListener('keydown', onGlobalKeyDown);
  window.addEventListener('dragenter', onDragEnter);
  window.addEventListener('dragover', onDragOver);
  window.addEventListener('dragleave', onDragLeave);
  window.addEventListener('drop', onDrop);
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onGlobalKeyDown);
  window.removeEventListener('dragenter', onDragEnter);
  window.removeEventListener('dragover', onDragOver);
  window.removeEventListener('dragleave', onDragLeave);
  window.removeEventListener('drop', onDrop);
});
</script>

<template>
  <div class="app-shell">
    <header class="app-top">
      <div class="menubar-row">
        <div class="app-brand" title="Wireshark Web">
          <img :src="assetUrl('logo/wsicon32.png')" alt="" width="18" height="18" />
          <span class="app-title">Wireshark Web</span>
        </div>
        <AppMenu :menus="menus" />
        <div class="title-area">
          <span v-if="state.capture.loaded" class="title-file" :title="state.capture.name">
            {{ state.capture.name }}
            <span class="title-meta">{{ formatBytes(state.capture.size) }} · {{ formatCount(state.capture.summary?.packet_count ?? 0) }} packets</span>
          </span>
          <span v-else class="title-hint">The Wireshark Network Analyzer</span>
        </div>
      </div>
      <Toolbar
        @open="openPicker"
        @save="saveCaptureAs"
        @close="closeCapture"
        @reload="reloadCurrent"
        @find="openFind"
        @goto="openGoto"
      />
      <FilterBar />
    </header>

    <main ref="workspaceRef" class="main-area">
      <WelcomeView v-if="showWelcome" />

      <div v-else-if="state.capture.loaded" class="workspace" :class="`layout-${state.layout}`">
        <div class="pane pane-top" :style="state.layout === 1 ? undefined : { flexGrow: topRatio, flexBasis: 0 }">
          <PacketList @context-menu="openRowMenu" />
        </div>

        <template v-if="state.layout !== 1">
          <div
            class="splitter splitter-h"
            role="separator"
            aria-orientation="horizontal"
            title="Drag to resize panes"
            @pointerdown="startHSplit"
          ></div>

          <div
            v-if="state.layout === 2"
            ref="bottomRef"
            class="pane pane-bottom pane-split"
            :style="{ flexGrow: 1 - topRatio, flexBasis: 0 }"
          >
            <div class="pane pane-details" :style="{ flexGrow: bottomRatio, flexBasis: 0 }">
              <PacketDetails @context-menu="openDetailMenu" />
            </div>
            <div
              class="splitter splitter-v"
              role="separator"
              aria-orientation="vertical"
              title="Drag to resize panes"
              @pointerdown="startVSplit"
            ></div>
            <div class="pane pane-bytes" :style="{ flexGrow: 1 - bottomRatio, flexBasis: 0 }">
              <PacketBytes @context-menu="openBytesMenu" />
            </div>
          </div>

          <div
            v-else-if="state.layout === 3"
            class="pane pane-bottom"
            :style="{ flexGrow: 1 - topRatio, flexBasis: 0 }"
          >
            <PacketDetails @context-menu="openDetailMenu" />
          </div>

          <div
            v-else-if="state.layout === 4"
            class="pane pane-bottom"
            :style="{ flexGrow: 1 - topRatio, flexBasis: 0 }"
          >
            <PacketBytes @context-menu="openBytesMenu" />
          </div>
        </template>
      </div>

      <div v-if="state.capture.loading" class="loading-overlay" role="status" aria-live="polite">
        <div class="loading-card">
          <span class="big-spinner" aria-hidden="true"></span>
          <strong>{{ state.loadingMessage || 'Loading capture…' }}</strong>
          <span v-if="state.capture.loadingName" class="loading-name">{{ state.capture.loadingName }}</span>
          <span class="loading-sub">Wireshark is dissecting packets in this tab. Nothing leaves your browser.</span>
        </div>
      </div>
    </main>

    <StatusBar />

    <FilePropertiesDialog v-if="dialogType === 'fileProperties'" />
    <StatsDialog
      v-else-if="dialogType === 'conversations' || dialogType === 'endpoints'"
      :mode="dialogType === 'conversations' ? 'conversations' : 'endpoints'"
      :initial-tab="dialogInitialTab"
    />
    <ExportObjectsDialog v-else-if="dialogType === 'exportObjects'" :initial-tab="dialogInitialTab" />
    <FollowStreamDialog v-else-if="dialogType === 'follow'" :name="followName" :filter="followFilter" />
    <IoGraphDialog v-else-if="dialogType === 'iograph'" />
    <EnabledProtocolsDialog v-else-if="dialogType === 'protocols'" />
    <PreferencesDialog v-else-if="dialogType === 'preferences'" :initial-module="prefInitialModule" />
    <FindPacketDialog v-else-if="dialogType === 'find'" />
    <ExportDissectionsDialog v-else-if="dialogType === 'exportDissections'" />
    <GoToDialog v-else-if="dialogType === 'goto'" />
    <AboutDialog v-else-if="dialogType === 'about'" />
    <ShortcutsDialog v-else-if="dialogType === 'shortcuts'" />

    <div class="toast-stack" aria-live="polite" aria-atomic="false">
      <div v-for="t in state.toasts" :key="t.id" class="toast" :class="t.kind" role="status">
        <span class="toast-icon" aria-hidden="true">{{ t.kind === 'success' ? '✓' : t.kind === 'error' ? '!' : 'i' }}</span>
        <span class="toast-text">{{ t.text }}</span>
        <button type="button" class="toast-close" aria-label="Dismiss notification" @click="dismissToast(t.id)">×</button>
      </div>
    </div>

    <div v-if="dragActive" class="drop-overlay" aria-hidden="true">
      <div class="drop-card">
        <img :src="iconUrl('folder')" alt="" />
        <strong>Drop capture file to open</strong>
        <span>PCAP, PCAPNG, CAP and other formats Wireshark reads</span>
      </div>
    </div>

    <ContextMenu v-if="ctxMenu" :x="ctxMenu.x" :y="ctxMenu.y" :items="ctxMenu.items" @close="ctxMenu = null" />
  </div>
</template>
