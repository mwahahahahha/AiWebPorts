import { computed, reactive } from 'vue';
import { EngineClient, type EngineEvent } from './engine/client';
import type {
  CompleteField,
  FrameDetail,
  FrameRow,
  FramesResult,
  LoadResult,
  LoadSummary,
  SelectedField,
  TreeNode,
} from './types';
import { base64ToBytes, type TimeFormat } from './utils/format';
import { assetUrl } from './utils/icons';
import {
  clearRecent,
  getRecent,
  listRecent,
  removeRecent,
  saveRecent,
  type RecentMeta,
} from './utils/recent';

export type ThemeMode = 'light' | 'dark' | 'system';
export type LayoutId = 1 | 2 | 3 | 4;
export type DialogType =
  | 'fileProperties'
  | 'conversations'
  | 'endpoints'
  | 'exportObjects'
  | 'follow'
  | 'iograph'
  | 'exportDissections'
  | 'protocols'
  | 'preferences'
  | 'find'
  | 'goto'
  | 'about'
  | 'shortcuts'
  | 'lua';

export interface DialogState {
  type: DialogType;
  props?: Record<string, unknown>;
}

export interface Toast {
  id: number;
  text: string;
  kind: 'info' | 'success' | 'error';
}

export interface SampleCapture {
  id: string;
  file: string;
  title: string;
  description: string;
  packets: number;
  size: string;
  protocols: { label: string; color: string }[];
}

export const SAMPLE_CAPTURES: SampleCapture[] = [
  {
    id: 'http',
    file: 'samples/http.cap',
    title: 'HTTP web session',
    description: 'A browser fetching a page over TCP: handshake, HTTP request and response, images and DNS lookups.',
    packets: 43,
    size: '26 kB',
    protocols: [
      { label: 'HTTP', color: '#2e7d32' },
      { label: 'TCP', color: '#6a1b9a' },
      { label: 'DNS', color: '#1565c0' },
    ],
  },
  {
    id: 'dns',
    file: 'samples/dns_port.pcap',
    title: 'DNS on a non-standard port',
    description: 'Two DNS messages on UDP port 5000, a classic example of decode-as and display filters.',
    packets: 2,
    size: '671 B',
    protocols: [
      { label: 'DNS', color: '#1565c0' },
      { label: 'UDP', color: '#00838f' },
    ],
  },
  {
    id: 'dhcp',
    file: 'samples/dhcp.pcap',
    title: 'DHCP lease',
    description: 'Discover, offer, request and acknowledge: a complete IPv4 address lease exchange.',
    packets: 4,
    size: '1.4 kB',
    protocols: [
      { label: 'DHCP', color: '#ef6c00' },
      { label: 'UDP', color: '#00838f' },
    ],
  },
  {
    id: 'tftp',
    file: 'samples/tftp_rrq.pcap',
    title: 'TFTP read request',
    description: 'A 99-packet UDP exchange with lock-step acknowledgements and exported file data.',
    packets: 99,
    size: '31 kB',
    protocols: [
      { label: 'TFTP', color: '#ad1457' },
      { label: 'UDP', color: '#00838f' },
    ],
  },
  {
    id: 'tls',
    file: 'samples/http2-16-ssl.pcapng',
    title: 'TLS 1.2 handshake',
    description: 'A pcapng capture of a modern HTTPS connection: TCP handshake, TLS negotiation and encrypted records.',
    packets: 24,
    size: '5.1 kB',
    protocols: [
      { label: 'TLS', color: '#4527a0' },
      { label: 'TCP', color: '#6a1b9a' },
    ],
  },
];

export const MAX_FETCH_ROWS = 50000;
const PAGE_SIZE = 4000;
const PREFS_KEY = 'wireshark-web-prefs-v1';
const HISTORY_KEY = 'wireshark-web-filter-history-v1';

interface StoredPrefs {
  theme?: ThemeMode;
  fontSize?: number;
  colorize?: boolean;
  timeFormat?: TimeFormat;
  layout?: LayoutId;
  columnWidths?: number[];
}

export interface CaptureState {
  name: string;
  size: number;
  bytes: Uint8Array | null;
  summary: LoadSummary | null;
  loaded: boolean;
  loading: boolean;
  loadingName: string;
  error: string;
  truncated: boolean;
  capped: boolean;
}

export const state = reactive({
  ready: false,
  theme: 'light' as ThemeMode,
  effectiveTheme: 'light' as 'light' | 'dark',
  fontSize: 12,
  colorize: true,
  timeFormat: 'relative' as TimeFormat,
  layout: 2 as LayoutId,
  engine: {
    status: 'loading' as 'loading' | 'ready' | 'error',
    message: 'Starting Wireshark engine…',
    error: '',
    version: '',
    protocolCount: 0,
    columns: ['No.', 'Time', 'Source', 'Destination', 'Protocol', 'Length', 'Info'] as string[],
  },
  capture: {
    name: '',
    size: 0,
    bytes: null,
    summary: null,
    loaded: false,
    loading: false,
    loadingName: '',
    error: '',
    truncated: false,
    capped: false,
  } as CaptureState,
  rows: [] as FrameRow[],
  totalMatched: 0,
  framesComplete: false,
  filterInput: '',
  appliedFilter: '',
  filterError: '',
  filterValid: true,
  filterHistory: [] as string[],
  selectedFrame: 0,
  scrollTick: 0,
  detail: null as FrameDetail | null,
  detailBytes: [] as Uint8Array[],
  detailLoading: false,
  detailError: '',
  selectedField: null as SelectedField | null,
  expandedNodes: new Set<string>(),
  bytesSource: 0,
  bytesView: 'hexascii' as 'hexascii' | 'hex' | 'ascii' | 'carray',
  marked: new Set<number>(),
  ignored: new Set<number>(),
  timeRefFrame: null as number | null,
  timeRefSeconds: null as number | null,
  sort: { key: -1, dir: 1 as 1 | -1 },
  columnWidths: [62, 112, 190, 190, 96, 76, 620] as number[],
  recents: [] as RecentMeta[],
  dialog: null as DialogState | null,
  toasts: [] as Toast[],
  statusText: 'Starting Wireshark engine…',
  filterFocusTick: 0,
  loadingMessage: '',
});

let client: EngineClient | null = null;
let enginePromise: Promise<void> | null = null;
let framesEpoch = 0;
let detailEpoch = 0;
let toastSeq = 0;
let validateTimer: ReturnType<typeof setTimeout> | null = null;
let validateEpoch = 0;

export function getClient(): EngineClient {
  if (!client) client = new EngineClient();
  return client;
}

// ---------------------------------------------------------------------------
// Appearance, layout and preferences persistence
// ---------------------------------------------------------------------------

function applyDocumentPrefs() {
  if (typeof document === 'undefined') return;
  const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
  state.effectiveTheme = state.theme === 'system' ? (prefersDark ? 'dark' : 'light') : state.theme;
  document.documentElement.dataset.theme = state.effectiveTheme;
  document.documentElement.style.setProperty('--ws-font-size', `${state.fontSize}px`);
}

export function savePrefs() {
  try {
    const data: StoredPrefs = {
      theme: state.theme,
      fontSize: state.fontSize,
      colorize: state.colorize,
      timeFormat: state.timeFormat,
      layout: state.layout,
      columnWidths: [...state.columnWidths],
    };
    localStorage.setItem(PREFS_KEY, JSON.stringify(data));
    localStorage.setItem(HISTORY_KEY, JSON.stringify(state.filterHistory.slice(0, 15)));
  } catch {
    /* private mode / storage disabled */
  }
}

export function loadPrefs() {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (raw) {
      const data = JSON.parse(raw) as StoredPrefs;
      if (data.theme === 'light' || data.theme === 'dark' || data.theme === 'system') state.theme = data.theme;
      if (Number.isFinite(data.fontSize)) state.fontSize = Math.min(18, Math.max(10, Number(data.fontSize)));
      if (typeof data.colorize === 'boolean') state.colorize = data.colorize;
      if (data.timeFormat && ['relative', 'delta', 'utc', 'local'].includes(data.timeFormat)) state.timeFormat = data.timeFormat;
      if (data.layout && [1, 2, 3, 4].includes(data.layout)) state.layout = data.layout;
      if (Array.isArray(data.columnWidths) && data.columnWidths.length === 7) {
        state.columnWidths = data.columnWidths.map((w, i) => Math.min(i === 6 ? 1400 : 520, Math.max(i === 0 ? 44 : 56, Number(w) || 80)));
      }
    }
    const hist = localStorage.getItem(HISTORY_KEY);
    if (hist) {
      const parsed = JSON.parse(hist);
      if (Array.isArray(parsed)) state.filterHistory = parsed.filter((x) => typeof x === 'string').slice(0, 15);
    }
  } catch {
    /* ignore corrupted preferences */
  }
  applyDocumentPrefs();
  window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', () => {
    if (state.theme === 'system') applyDocumentPrefs();
  });
}

export function setTheme(theme: ThemeMode) {
  state.theme = theme;
  applyDocumentPrefs();
  savePrefs();
}

export function setFontSize(size: number) {
  state.fontSize = Math.min(18, Math.max(10, Math.round(size)));
  applyDocumentPrefs();
  savePrefs();
}

export function zoomFont(delta: number) {
  setFontSize(state.fontSize + delta);
}

export function setTimeFormat(format: TimeFormat) {
  state.timeFormat = format;
  savePrefs();
}

export function setLayout(layout: LayoutId) {
  state.layout = layout;
  savePrefs();
}

export function toggleColorize() {
  state.colorize = !state.colorize;
  savePrefs();
}

export function setColumnWidth(index: number, width: number) {
  const min = index === 0 ? 44 : 56;
  const max = index === 6 ? 1400 : 520;
  state.columnWidths[index] = Math.round(Math.min(max, Math.max(min, width)));
  savePrefs();
}

// ---------------------------------------------------------------------------
// Toast + dialogs
// ---------------------------------------------------------------------------

export function toast(text: string, kind: Toast['kind'] = 'info', ms = 3400) {
  const id = ++toastSeq;
  state.toasts.push({ id, text, kind });
  setTimeout(() => {
    const i = state.toasts.findIndex((t) => t.id === id);
    if (i >= 0) state.toasts.splice(i, 1);
  }, ms);
}

export function dismissToast(id: number) {
  const i = state.toasts.findIndex((t) => t.id === id);
  if (i >= 0) state.toasts.splice(i, 1);
}

export function openDialog(type: DialogType, props?: Record<string, unknown>) {
  state.dialog = { type, props };
}

export function closeDialog() {
  state.dialog = null;
}

// ---------------------------------------------------------------------------
// Engine startup
// ---------------------------------------------------------------------------

function handleEngineEvent(event: EngineEvent) {
  if (event.event === 'status') {
    if (state.engine.status === 'loading') {
      state.engine.message = event.message;
      state.statusText = event.message;
    }
  } else if (event.event === 'ready') {
    state.engine.status = 'ready';
    state.engine.version = event.version;
    state.engine.protocolCount = event.protocolCount || state.engine.protocolCount;
    state.engine.message = 'Engine ready';
    if (event.columns?.length) state.engine.columns = event.columns;
  } else if (event.event === 'error') {
    state.engine.status = 'error';
    state.engine.error = event.message;
    state.engine.message = 'Engine failed to load';
    state.statusText = 'Wireshark engine failed to load';
  }
}

export function initEngine(): Promise<void> {
  if (enginePromise) return enginePromise;
  const engine = getClient();
  engine.onEvent(handleEngineEvent);
  state.engine.status = 'loading';
  state.engine.message = 'Downloading Wireshark engine…';
  state.engine.error = '';
  state.statusText = 'Downloading Wireshark engine…';
  enginePromise = engine
    .init(new URL('engine/', document.baseURI).href)
    .then((info) => {
      state.ready = true;
      state.engine.status = 'ready';
      state.engine.version = info.version || state.engine.version || '5.0.0';
      state.engine.protocolCount = info.protocolCount || state.engine.protocolCount;
      state.engine.message = 'Engine ready';
      if (info.columns?.length) state.engine.columns = info.columns;
      state.statusText = 'Ready';
      if (state.capture.loaded) state.statusText = 'Ready';
    })
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      state.ready = false;
      state.engine.status = 'error';
      state.engine.error = message;
      state.engine.message = 'Engine failed to load';
      state.statusText = 'Wireshark engine failed to load';
      enginePromise = null;
      throw error;
    });
  return enginePromise;
}

export function retryEngine() {
  enginePromise = null;
  state.engine.status = 'loading';
  state.engine.error = '';
  return initEngine();
}

// ---------------------------------------------------------------------------
// Capture lifecycle
// ---------------------------------------------------------------------------

function resetCaptureView() {
  framesEpoch++;
  detailEpoch++;
  state.rows = [];
  state.totalMatched = 0;
  state.framesComplete = false;
  state.filterInput = '';
  state.appliedFilter = '';
  state.filterError = '';
  state.filterValid = true;
  state.selectedFrame = 0;
  state.detail = null;
  state.detailBytes = [];
  state.detailLoading = false;
  state.detailError = '';
  state.selectedField = null;
  state.expandedNodes.clear();
  state.bytesSource = 0;
  state.marked.clear();
  state.ignored.clear();
  state.timeRefFrame = null;
  state.timeRefSeconds = null;
  state.sort.key = -1;
  state.sort.dir = 1;
}

function sanitizeFileName(name: string): string {
  const base = String(name || 'capture.pcap').replace(/[\\/]/g, '_').replace(/[\u0000-\u001f]/g, '').trim();
  return (base || 'capture.pcap').slice(0, 180);
}

export async function refreshRecents() {
  state.recents = await listRecent();
}

export async function openRecentCapture(id: string) {
  const record = await getRecent(id);
  if (!record) {
    toast('That recent capture is no longer stored in this browser.', 'error');
    await refreshRecents();
    return;
  }
  const bytes = record.bytes instanceof Uint8Array ? record.bytes : new Uint8Array(record.bytes as ArrayBuffer);
  await loadCapture(record.name, bytes, true);
}

export async function removeRecentCapture(id: string) {
  await removeRecent(id);
  await refreshRecents();
}

export async function clearRecentCaptures() {
  await clearRecent();
  await refreshRecents();
}

export async function loadCapture(name: string, bytes: Uint8Array, reopened = false): Promise<boolean> {
  if (state.capture.loading) return false;
  if (!state.ready) {
    if (state.engine.status === 'error') {
      toast('The Wireshark engine is not ready. Reload the page to try again.', 'error');
      return false;
    }
    try {
      await initEngine();
    } catch {
      toast('The Wireshark engine could not start.', 'error');
      return false;
    }
  }
  if (!bytes || bytes.byteLength === 0) {
    toast('The selected file is empty.', 'error');
    return false;
  }
  const displayName = String(name || 'capture.pcap');
  const engineName = sanitizeFileName(displayName);
  state.capture.loading = true;
  state.capture.loadingName = displayName;
  state.capture.error = '';
  state.capture.loaded = false;
  state.loadingMessage = `Dissecting ${displayName}…`;
  resetCaptureView();
  state.detail = null;
  state.capture.bytes = null;
  state.capture.summary = null;
  try {
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    const result = await getClient().call<LoadResult>('load', engineName, buffer);
    if (result.code !== 0 && result.code !== -12) {
      const message = result.error || `Wireshark could not read this file (code ${result.code}).`;
      state.capture.error = message;
      state.capture.loaded = false;
      state.statusText = 'Ready';
      toast(message, 'error', 5200);
      return false;
    }
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    state.capture.name = displayName;
    state.capture.size = copy.byteLength;
    state.capture.bytes = copy;
    state.capture.summary = result.summary;
    state.capture.loaded = true;
    state.capture.truncated = result.code === -12;
    state.capture.capped = false;
    state.statusText = result.code === -12 ? 'Capture file is truncated; showing readable packets' : 'Ready';
    if (result.code === -12) toast('The capture file appears to be truncated. Packets before the truncation are shown.', 'info', 5200);
    await loadFrames('', {});
    void saveRecent(displayName, copy, state.totalMatched).then(() => refreshRecents());
    if (reopened) {
      /* updated openedAt via saveRecent */
    }
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    state.capture.error = message;
    state.capture.loaded = false;
    state.statusText = 'Ready';
    toast(message, 'error', 5200);
    return false;
  } finally {
    state.capture.loading = false;
    state.loadingMessage = '';
    state.capture.loadingName = '';
  }
}

export async function openFile(file: File) {
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
  } catch (error) {
    toast(`Could not read ${file.name}: ${error instanceof Error ? error.message : String(error)}`, 'error');
    return;
  }
  await loadCapture(file.name, bytes);
}

export async function openSample(sample: SampleCapture) {
  if (state.capture.loading) return;
  try {
    const url = assetUrl(sample.file);
    const response = await fetch(url);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    await loadCapture(sample.file.split('/').pop() || sample.file, bytes);
  } catch (error) {
    toast(`Could not load the sample capture: ${error instanceof Error ? error.message : String(error)}`, 'error');
  }
}

export function closeCapture() {
  if (state.capture.loading) return;
  framesEpoch++;
  detailEpoch++;
  state.capture.loaded = false;
  state.capture.name = '';
  state.capture.size = 0;
  state.capture.bytes = null;
  state.capture.summary = null;
  state.capture.error = '';
  state.capture.truncated = false;
  state.capture.capped = false;
  resetCaptureView();
  state.statusText = 'Ready';
}

export async function reloadCapture(keepFilter = true): Promise<boolean> {
  if (!state.capture.loaded || state.capture.loading) return false;
  const savedFilter = keepFilter ? state.appliedFilter : '';
  const selected = state.selectedFrame;
  state.capture.loading = true;
  state.loadingMessage = 'Reloading capture…';
  try {
    const result = await getClient().call<LoadResult | null>('reload');
    if (!result) {
      toast('There is no loaded capture to reload.', 'error');
      return false;
    }
    if (result.code !== 0 && result.code !== -12) {
      toast(result.error || `Wireshark could not reload the capture (code ${result.code}).`, 'error');
      return false;
    }
    state.capture.summary = result.summary;
    state.capture.truncated = result.code === -12;
    state.filterInput = savedFilter;
    state.appliedFilter = savedFilter;
    state.sort.key = -1;
    await loadFrames(savedFilter, { preferFrame: selected });
    state.statusText = 'Capture reloaded';
    return true;
  } catch (error) {
    toast(error instanceof Error ? error.message : String(error), 'error');
    return false;
  } finally {
    state.capture.loading = false;
    state.loadingMessage = '';
  }
}

// ---------------------------------------------------------------------------
// Frame list, display filters and selection
// ---------------------------------------------------------------------------

export const sortedRows = computed<FrameRow[]>(() => {
  if (state.sort.key < 0 || state.rows.length < 2) return state.rows;
  const key = state.sort.key;
  const dir = state.sort.dir;
  const numeric = key === 0 || key === 1 || key === 5;
  return [...state.rows].sort((a, b) => {
    if (numeric) {
      const av = Number.parseFloat(a.columns[key] ?? '0') || 0;
      const bv = Number.parseFloat(b.columns[key] ?? '0') || 0;
      return (av - bv) * dir;
    }
    const av = String(a.columns[key] ?? '');
    const bv = String(b.columns[key] ?? '');
    return av.localeCompare(bv, undefined, { numeric: true, sensitivity: 'base' }) * dir;
  });
});

export const selectedIndex = computed(() => sortedRows.value.findIndex((r) => r.number === state.selectedFrame));

export const headerLabels = computed(() => {
  const labels = state.engine.columns.length === 7 ? [...state.engine.columns] : ['No.', 'Time', 'Source', 'Destination', 'Protocol', 'Length', 'Info'];
  labels[1] =
    state.timeFormat === 'delta'
      ? 'Time (delta)'
      : state.timeFormat === 'utc'
        ? 'Time (UTC)'
        : state.timeFormat === 'local'
          ? 'Time (local)'
          : 'Time';
  return labels;
});

export const followCandidates = computed<[string, string][]>(() => {
  const out: [string, string][] = [];
  const seen = new Set<string>();
  for (const pair of state.detail?.follow ?? []) {
    if (!pair?.[0] || seen.has(pair[0])) continue;
    seen.add(pair[0]);
    out.push(pair);
  }
  return out;
});

async function loadFrames(filter: string, options: { preferFrame?: number }) {
  const epoch = ++framesEpoch;
  state.framesComplete = false;
  state.rows = [];
  state.totalMatched = 0;
  state.capture.capped = false;
  try {
    const first = await getClient().call<FramesResult>('frames', filter, 0, PAGE_SIZE);
    if (epoch !== framesEpoch) return;
    state.rows = first.frames;
    state.totalMatched = first.matched;
    state.framesComplete = first.frames.length >= first.matched;
    if (state.rows.length > 0) {
      const preferred = options.preferFrame && state.rows.some((r) => r.number === options.preferFrame)
        ? options.preferFrame
        : state.rows[0].number;
      const row = state.rows.find((r) => r.number === preferred) ?? state.rows[0];
      state.selectedFrame = row.number;
      state.scrollTick++;
      void loadFrameDetail(row.number);
    } else {
      state.selectedFrame = 0;
      state.detail = null;
      state.detailBytes = [];
      state.selectedField = null;
    }
    if (first.matched > MAX_FETCH_ROWS) {
      state.capture.capped = true;
      toast(`This view shows the first ${MAX_FETCH_ROWS.toLocaleString()} of ${first.matched.toLocaleString()} matching packets. Add a display filter to narrow it.`, 'info', 5200);
      return;
    }
    // Continue in the background so the first page appears immediately.
    void (async () => {
      while (epoch === framesEpoch && state.rows.length < first.matched) {
        const next = await getClient().call<FramesResult>('frames', filter, state.rows.length, PAGE_SIZE);
        if (epoch !== framesEpoch) return;
        if (!next.frames.length) break;
        state.rows.push(...next.frames);
        if (state.rows.length >= first.matched) break;
      }
      if (epoch === framesEpoch) state.framesComplete = state.rows.length >= first.matched;
    })().catch((error) => {
      if (epoch === framesEpoch) console.error('frame paging failed', error);
    });
  } catch (error) {
    if (epoch !== framesEpoch) return;
    const message = error instanceof Error ? error.message : String(error);
    toast(`Could not read packets: ${message}`, 'error', 5200);
    state.rows = [];
    state.totalMatched = 0;
    state.framesComplete = true;
  }
}

export function onFilterInput(text: string) {
  state.filterInput = text;
  if (validateTimer) clearTimeout(validateTimer);
  const trimmed = text.trim();
  if (!trimmed) {
    state.filterValid = true;
    state.filterError = '';
    validateEpoch++;
    return;
  }
  if (!state.capture.loaded) {
    state.filterValid = true;
    state.filterError = '';
    return;
  }
  const pendingEpoch = ++validateEpoch;
  validateTimer = setTimeout(async () => {
    try {
      const result = await getClient().call<{ ok: boolean; error: string }>('checkFilter', trimmed);
      if (pendingEpoch !== validateEpoch) return;
      state.filterValid = result.ok;
      state.filterError = result.ok ? '' : result.error || 'Invalid display filter';
    } catch {
      /* engine busy: keep the previous validation state */
    }
  }, 160);
}

export function setFilterText(text: string, focus = true) {
  state.filterInput = text;
  onFilterInput(text);
  if (focus) state.filterFocusTick++;
}

export async function applyFilter(filterOverride?: string): Promise<boolean> {
  const text = (filterOverride ?? state.filterInput).trim();
  if (!state.capture.loaded) return false;
  if (validateTimer) clearTimeout(validateTimer);
  validateEpoch++;
  if (text !== '') {
    try {
      const check = await getClient().call<{ ok: boolean; error: string }>('checkFilter', text);
      if (!check.ok) {
        state.filterValid = false;
        state.filterError = check.error || 'Invalid display filter';
        state.statusText = 'Invalid display filter';
        return false;
      }
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error), 'error');
      return false;
    }
  }
  state.appliedFilter = text;
  state.filterInput = text;
  state.filterValid = true;
  state.filterError = '';
  state.sort.key = -1;
  if (text) {
    state.filterHistory = [text, ...state.filterHistory.filter((x) => x !== text)].slice(0, 15);
  }
  savePrefs();
  state.statusText = text ? 'Display filter applied' : 'Display filter cleared';
  const prefer = state.selectedFrame;
  await loadFrames(text, { preferFrame: prefer });
  return true;
}

export async function clearFilter() {
  state.filterInput = '';
  state.filterError = '';
  state.filterValid = true;
  validateEpoch++;
  if (state.appliedFilter) await applyFilter('');
}

export function removeFilterHistoryItem(text: string) {
  state.filterHistory = state.filterHistory.filter((x) => x !== text);
  savePrefs();
}

export function clearFilterHistory() {
  state.filterHistory = [];
  savePrefs();
}

export async function completeFilter(text: string): Promise<CompleteField[]> {
  if (!state.ready) return [];
  try {
    const result = await getClient().call<{ fields: CompleteField[] }>('completeFilter', text);
    return result.fields ?? [];
  } catch {
    return [];
  }
}

export function toggleSort(key: number) {
  if (state.sort.key !== key) {
    state.sort.key = key;
    state.sort.dir = 1;
  } else if (state.sort.dir === 1) {
    state.sort.dir = -1;
  } else {
    state.sort.key = -1;
    state.sort.dir = 1;
  }
}

export async function loadFrameDetail(frameNumber: number, force = false) {
  if (!state.capture.loaded || frameNumber <= 0) return;
  if (!force && state.detail?.number === frameNumber) return;
  const epoch = ++detailEpoch;
  state.detailLoading = true;
  state.detailError = '';
  state.detail = null;
  state.detailBytes = [];
  state.selectedField = null;
  state.expandedNodes.clear();
  state.bytesSource = 0;
  try {
    const detail = await getClient().call<FrameDetail>('frame', frameNumber);
    if (epoch !== detailEpoch || state.selectedFrame !== frameNumber) return;
    state.detail = detail;
    state.detailBytes = detail.data_sources.map((ds) => base64ToBytes(ds.data));
    state.bytesSource = 0;
  } catch (error) {
    if (epoch !== detailEpoch) return;
    state.detailError = error instanceof Error ? error.message : String(error);
  } finally {
    if (epoch === detailEpoch) state.detailLoading = false;
  }
}

export function selectFrame(row: FrameRow) {
  if (!row) return;
  state.selectedFrame = row.number;
  state.scrollTick++;
  void loadFrameDetail(row.number);
}

export function stepSelection(delta: number) {
  const rows = sortedRows.value;
  if (!rows.length) return;
  const idx = rows.findIndex((r) => r.number === state.selectedFrame);
  let next = idx < 0 ? 0 : idx + delta;
  next = Math.max(0, Math.min(rows.length - 1, next));
  if (next !== idx) selectFrame(rows[next]);
  else state.scrollTick++;
}

export function selectFirstPacket() {
  const row = sortedRows.value[0];
  if (row) selectFrame(row);
}

export function selectLastPacket() {
  const rows = sortedRows.value;
  const row = rows[rows.length - 1];
  if (!row) return;
  if (!state.framesComplete) toast('Still loading packets; going to the last loaded packet.', 'info', 2000);
  selectFrame(row);
}

export async function gotoPacket(number: number) {
  if (!state.capture.loaded) return;
  const n = Math.floor(Number(number));
  if (!Number.isFinite(n) || n < 1) {
    toast('Enter a packet number of 1 or more.', 'error');
    return;
  }
  let row = sortedRows.value.find((r) => r.number === n);
  if (!row && state.appliedFilter) {
    state.filterInput = '';
    await applyFilter('');
    row = sortedRows.value.find((r) => r.number === n);
  }
  if (!row && state.rows.length < state.totalMatched && !state.framesComplete) {
    // wait briefly for background paging to include the packet
    for (let attempt = 0; attempt < 12 && !row; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 60));
      row = sortedRows.value.find((r) => r.number === n);
    }
  }
  if (!row) {
    const total = state.capture.summary?.packet_count ?? 0;
    toast(total && n > total ? `The capture has only ${total.toLocaleString()} packets.` : `Packet ${n} is not in the current view.`, 'error');
    return;
  }
  selectFrame(row);
}

export async function jumpToFrame(frameNumber: number) {
  await gotoPacket(frameNumber);
}

export function markSelected() {
  if (!state.selectedFrame) return;
  const n = state.selectedFrame;
  if (state.marked.has(n)) {
    state.marked.delete(n);
    state.statusText = `Unmarked packet ${n}`;
  } else {
    state.marked.add(n);
    state.ignored.delete(n);
    state.statusText = `Marked packet ${n}`;
  }
}

export function ignoreSelected() {
  if (!state.selectedFrame) return;
  const n = state.selectedFrame;
  if (state.ignored.has(n)) {
    state.ignored.delete(n);
    state.statusText = `Unignored packet ${n}`;
  } else {
    state.ignored.add(n);
    state.marked.delete(n);
    state.statusText = `Ignored packet ${n}`;
  }
}

export function toggleTimeReference() {
  if (!state.selectedFrame) return;
  const row = state.rows.find((r) => r.number === state.selectedFrame);
  if (state.timeRefFrame === state.selectedFrame) {
    state.timeRefFrame = null;
    state.timeRefSeconds = null;
    state.statusText = 'Time reference removed';
  } else {
    state.timeRefFrame = state.selectedFrame;
    state.timeRefSeconds = row ? Number.parseFloat(row.columns[1] ?? '0') || 0 : 0;
    state.statusText = `Packet ${state.selectedFrame} set as time reference`;
  }
}

// ---------------------------------------------------------------------------
// Packet details selection and helpers
// ---------------------------------------------------------------------------

export function selectDetailNode(node: TreeNode, key: string) {
  state.selectedField = { node, path: key };
  if (node.data_source_idx >= 0 && node.data_source_idx < state.detailBytes.length) {
    state.bytesSource = node.data_source_idx;
  }
}

export function findNodeByPath(nodes: TreeNode[], path: string): TreeNode | null {
  const parts = path.split('.').filter(Boolean).map(Number);
  let list = nodes;
  let current: TreeNode | null = null;
  for (const part of parts) {
    current = list[part] ?? null;
    if (!current) return null;
    list = current.tree;
  }
  return current;
}

function findSmallestField(
  nodes: TreeNode[],
  sourceIdx: number,
  offset: number,
  prefix: string,
  best: { node: TreeNode; path: string; length: number } | null
): { node: TreeNode; path: string; length: number } | null {
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    const path = prefix ? `${prefix}.${i}` : String(i);
    if (node.data_source_idx === sourceIdx && node.length > 0 && offset >= node.start && offset < node.start + node.length) {
      if (!best || node.length < best.length) best = { node, path, length: node.length };
    }
    best = findSmallestField(node.tree, sourceIdx, offset, path, best);
  }
  return best;
}

export function selectFieldForByte(sourceIdx: number, offset: number) {
  const detail = state.detail;
  if (!detail) return;
  const best = findSmallestField(detail.tree, sourceIdx, offset, '', null);
  if (!best) {
    state.selectedField = null;
    return;
  }
  // Expand ancestors so the selected field is visible in the details pane.
  const parts = best.path.split('.');
  let prefix = '';
  for (let i = 0; i < parts.length - 1; i++) {
    prefix = prefix ? `${prefix}.${parts[i]}` : parts[i];
    state.expandedNodes.add(prefix);
  }
  state.selectedField = { node: best.node, path: best.path };
}

export function toggleNode(key: string) {
  if (state.expandedNodes.has(key)) state.expandedNodes.delete(key);
  else state.expandedNodes.add(key);
}

export function expandAllNodes() {
  const detail = state.detail;
  if (!detail) return;
  const walk = (nodes: TreeNode[], prefix: string) => {
    for (let i = 0; i < nodes.length; i++) {
      const path = prefix ? `${prefix}.${i}` : String(i);
      if (nodes[i].tree.length) {
        state.expandedNodes.add(path);
        walk(nodes[i].tree, path);
      }
    }
  };
  walk(detail.tree, '');
}

export function collapseAllNodes() {
  state.expandedNodes.clear();
}

export function applyAsFilterExpression(expression: string, mode: 'selected' | 'not' | 'and' | 'or' = 'selected') {
  const expr = expression.trim();
  if (!expr) return;
  const current = state.appliedFilter.trim();
  let next = expr;
  if (mode === 'not') next = `!(${expr})`;
  else if (mode === 'and') next = current ? `(${current}) && (${expr})` : expr;
  else if (mode === 'or') next = current ? `(${current}) || (${expr})` : expr;
  state.filterInput = next;
  void applyFilter(next);
}

export function prepareAsFilterExpression(expression: string, mode: 'selected' | 'and' | 'or' = 'selected') {
  const expr = expression.trim();
  if (!expr) return;
  const current = state.filterInput.trim();
  let next = expr;
  if (mode === 'and') next = current ? `(${current}) && (${expr})` : expr;
  else if (mode === 'or') next = current ? `(${current}) || (${expr})` : expr;
  setFilterText(next, true);
}

export function selectedFieldFilter(): string {
  return state.selectedField?.node.filter ?? '';
}

export function openFollowByName(name: string) {
  const candidate = followCandidates.value.find(([n]) => n.toLowerCase() === name.toLowerCase()) ?? followCandidates.value[0];
  if (!candidate) {
    toast('Select a packet that belongs to a followable stream first.', 'info');
    return;
  }
  openDialog('follow', { name: candidate[0], filter: candidate[1] });
}

// ---------------------------------------------------------------------------
// Misc state helpers
// ---------------------------------------------------------------------------

export function setSelectedBytesSource(index: number) {
  if (index >= 0 && index < state.detailBytes.length) state.bytesSource = index;
}

export function setBytesView(view: typeof state.bytesView) {
  state.bytesView = view;
}

export function fieldLabelType(node: TreeNode): string {
  return node.type || '';
}
