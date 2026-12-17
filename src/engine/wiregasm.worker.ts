// Wireshark engine worker. Runs @goodtools/wiregasm (Wireshark 5.0.0 compiled to
// WebAssembly) off the main thread. Every embind vector is converted to a plain
// JS value and freed before crossing the worker boundary.
import { Wiregasm } from '@goodtools/wiregasm';
import loadWiregasm from '@goodtools/wiregasm/dist/wiregasm.js';
import type {
  CompleteField,
  DataSource,
  DownloadResult,
  FindRequest,
  FindResponse,
  FrameDetail,
  FramesResult,
  FollowResult,
  IoGraphResult,
  LoadResult,
  LoadSummary,
  Pref,
  PrefModule,
  ProtocolInfo,
  TapResult,
  TreeNode,
} from '../types';

const ctx = globalThis as unknown as {
  postMessage(message: unknown): void;
  onmessage: ((event: MessageEvent) => void) | null;
  location: Location;
  caches?: CacheStorage;
};

const ENGINE_CACHE = 'wireshark-web-engine-wiregasm-2.1.0';
const wg = new Wiregasm();
let readyPromise: Promise<void> | null = null;
const statusSeen = new Set<string>();

const post = (message: unknown) => ctx.postMessage(message);
const emitStatus = (message: string) => post({ event: 'status', message });

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
}

/** Copies an embind vector to a JS array and frees the embind handle. */
function vec<T = unknown>(value: unknown): T[] {
  if (!value) return [];
  if (Array.isArray(value)) return value as T[];
  const v = value as { size?: () => number; get?: (i: number) => T; delete?: () => void };
  if (typeof v.size !== 'function' || typeof v.get !== 'function') return [];
  const n = v.size();
  const out: T[] = new Array(n);
  for (let i = 0; i < n; i++) out[i] = v.get(i);
  try {
    v.delete?.();
  } catch {
    /* already freed */
  }
  return out;
}

function engineStatus(_type: number, message: string) {
  const text = String(message || '').trim();
  if (!text || text.length > 120 || statusSeen.has(text)) return;
  statusSeen.add(text);
  emitStatus(text);
}

async function inflateIfGzip(buffer: ArrayBuffer): Promise<ArrayBuffer> {
  const head = new Uint8Array(buffer, 0, Math.min(buffer.byteLength, 2));
  if (head.length < 2 || head[0] !== 0x1f || head[1] !== 0x8b) return buffer;
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('This browser cannot unpack gzip data. Use a current version of Chrome, Edge, Firefox or Safari.');
  }
  const stream = new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}

async function fetchEngineAsset(url: string, label: string): Promise<ArrayBuffer> {
  let cache: Cache | null = null;
  try {
    if (ctx.caches) cache = await ctx.caches.open(ENGINE_CACHE);
  } catch {
    cache = null;
  }
  let response: Response | undefined;
  if (cache) {
    try {
      response = await cache.match(url);
    } catch {
      response = undefined;
    }
  }
  if (!response) {
    response = await fetch(url, { credentials: 'same-origin' });
    if (!response.ok) {
      throw new Error(`Could not download ${label} (HTTP ${response.status}). Check the connection and reload.`);
    }
    if (cache) {
      try {
        await cache.put(url, response.clone());
      } catch {
        /* quota or private mode: caching is optional */
      }
    }
  }
  return inflateIfGzip(await response.arrayBuffer());
}

function startEngine(engineBase: string): Promise<void> {
  if (!readyPromise) {
    readyPromise = (async () => {
      emitStatus('Downloading Wireshark engine…');
      const wasmUrl = new URL('wiregasm.wasm.gz', engineBase).href;
      const dataUrl = new URL('wiregasm.data.gz', engineBase).href;
      const [wasmBinary, data] = await Promise.all([
        fetchEngineAsset(wasmUrl, 'the WebAssembly engine'),
        fetchEngineAsset(dataUrl, 'the Wireshark data files'),
      ]);
      emitStatus('Initializing Wireshark dissectors…');
      await wg.init(
        loadWiregasm as never,
        {
          wasmBinary,
          getPreloadedPackage: () => data,
          handleStatus: engineStatus,
          print: () => undefined,
          printErr: () => undefined,
        } as never
      );
      const version = wg.lib.wiresharkVersion();
      let columns: string[] = [];
      let protocolCount = 0;
      try {
        columns = wg.columns();
      } catch {
        columns = [];
      }
      try {
        protocolCount = wg.listProtocols().length;
      } catch {
        protocolCount = 0;
      }
      post({ event: 'ready', version, columns, protocolCount });
    })().catch((error) => {
      const message = errorText(error);
      post({ event: 'error', message });
      readyPromise = null;
      throw error;
    });
  }
  return readyPromise;
}

function plainSummary(summary: Partial<LoadSummary> | undefined): LoadSummary {
  return {
    filename: String(summary?.filename ?? ''),
    file_type: String(summary?.file_type ?? ''),
    file_length: Number(summary?.file_length ?? 0),
    file_encap_type: String(summary?.file_encap_type ?? ''),
    packet_count: Number(summary?.packet_count ?? 0),
    start_time: Number(summary?.start_time ?? 0),
    stop_time: Number(summary?.stop_time ?? 0),
    elapsed_time: Number(summary?.elapsed_time ?? 0),
  };
}

function plainLoad(response: { code: number; error: string; summary?: Partial<LoadSummary> }): LoadResult {
  return {
    code: Number(response?.code ?? 1),
    error: String(response?.error ?? ''),
    summary: plainSummary(response?.summary),
  };
}

function plainNode(node: Record<string, unknown>): TreeNode {
  const type = (node.type === 'proto' || node.type === 'url' || node.type === 'framenum' ? node.type : '') as TreeNode['type'];
  const children = vec<Record<string, unknown>>(node.tree).map(plainNode);
  return {
    label: String(node.label ?? ''),
    filter: String(node.filter ?? ''),
    start: Number(node.start ?? 0),
    length: Number(node.length ?? 0),
    data_source_idx: Number(node.data_source_idx ?? 0),
    type,
    url: node.url ? String(node.url) : undefined,
    fnum: type === 'framenum' ? Number(node.fnum) : undefined,
    tree: children,
  };
}

function plainFrames(filter: string, skip: number, limit: number): FramesResult {
  const response = wg.frames(filter, skip, limit);
  const frames = vec<Record<string, unknown>>(response.frames).map((fm) => ({
    number: Number(fm.number ?? 0),
    columns: vec<string>(fm.columns).map(String),
    bg: Number(fm.bg ?? 0) >>> 0,
    fg: Number(fm.fg ?? 0) >>> 0,
    marked: Boolean(fm.marked),
    ignored: Boolean(fm.ignored),
    comments: vec<string>(fm.comments).map(String),
  }));
  return { frames, matched: Number(response.matched ?? 0) };
}

function plainFrame(number: number): FrameDetail {
  const frame = wg.frame(number) as unknown as Record<string, unknown>;
  const sources: DataSource[] = vec<Record<string, unknown>>(frame.data_sources).map((ds) => ({
    name: String(ds.name ?? ''),
    data: String(ds.data ?? ''),
  }));
  const tree = vec<Record<string, unknown>>(frame.tree).map(plainNode);
  const follow = vec<unknown>(frame.follow).map((pair) => {
    const p = vec<string>(pair);
    return [String(p[0] ?? ''), String(p[1] ?? '')] as [string, string];
  });
  return {
    number: Number(frame.number ?? number),
    comments: vec<string>(frame.comments).map(String),
    data_sources: sources,
    tree,
    follow,
  };
}

function plainFollow(followName: string, filter: string): FollowResult {
  const f = wg.follow(followName, filter) as unknown as Record<string, unknown>;
  const payloads = vec<Record<string, unknown>>(f.payloads).map((p) => ({
    number: Number(p.number ?? 0),
    server: Number(p.server ?? 0),
    data: String(p.data ?? ''),
  }));
  return {
    shost: String(f.shost ?? ''),
    sport: String(f.sport ?? ''),
    sbytes: Number(f.sbytes ?? 0),
    chost: String(f.chost ?? ''),
    cport: String(f.cport ?? ''),
    cbytes: Number(f.cbytes ?? 0),
    payloads,
  };
}

function plainModule(module: Record<string, unknown>): PrefModule {
  return {
    name: String(module.name ?? ''),
    title: String(module.title ?? ''),
    description: String(module.description ?? ''),
    submodules: vec<Record<string, unknown>>(module.submodules).map(plainModule),
  };
}

function plainPref(pref: Record<string, unknown>): Pref {
  return {
    name: String(pref.name ?? ''),
    title: String(pref.title ?? ''),
    description: String(pref.description ?? ''),
    type: Number(pref.type ?? 0),
    uint_value: Number(pref.uint_value ?? 0),
    uint_base_value: Number(pref.uint_base_value ?? 0),
    bool_value: Boolean(pref.bool_value),
    string_value: String(pref.string_value ?? ''),
    range_value: String(pref.range_value ?? ''),
    enum_value: pref.enum_value
      ? vec<Record<string, unknown>>(pref.enum_value).map((option) => ({
          name: String(option.name ?? ''),
          description: String(option.description ?? ''),
          value: Number(option.value ?? 0),
          selected: Boolean(option.selected),
        }))
      : [],
  };
}

// --- Find Packet (string / regex / hex) -------------------------------------

function decodeBase64Bytes(text: string): Uint8Array {
  const binary = atob(text || '');
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

function latin1FromBytes(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    out += String.fromCharCode(...bytes.subarray(i, Math.min(bytes.length, i + 0x8000)));
  }
  return out;
}

function parseHexBytes(pattern: string): Uint8Array {
  const cleaned = pattern.replace(/0x/gi, '').replace(/[\s:,;_\-]/g, '');
  if (!cleaned) throw new Error('Enter a hex value to search for, for example: 47 45 54');
  if (!/^[0-9a-fA-F]+$/.test(cleaned)) throw new Error('The hex value contains characters that are not hexadecimal digits.');
  if (cleaned.length % 2 !== 0) throw new Error('The hex value needs an even number of digits (two digits per byte).');
  const out = new Uint8Array(cleaned.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = Number.parseInt(cleaned.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function asciiLower(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    out[i] = b >= 65 && b <= 90 ? b + 32 : b;
  }
  return out;
}

function findBytes(hay: Uint8Array, needle: Uint8Array): boolean {
  if (!needle.length || needle.length > hay.length) return false;
  const end = hay.length - needle.length;
  outer: for (let i = 0; i <= end; i++) {
    for (let j = 0; j < needle.length; j++) {
      if (hay[i + j] !== needle[j]) continue outer;
    }
    return true;
  }
  return false;
}

function findInTreeLabels(nodes: TreeNode[], test: (text: string) => boolean): boolean {
  for (const node of nodes) {
    if (test(node.label)) return true;
    if (node.tree.length && findInTreeLabels(node.tree, test)) return true;
  }
  return false;
}

function buildSearchOrder(total: number, from: number, direction: 1 | -1): { order: number[]; wrapAt: number } {
  if (total <= 0) return { order: [], wrapAt: 0 };
  const start = Math.min(Math.max(1, Math.floor(from) || 1), total);
  const order: number[] = [];
  if (direction > 0) {
    for (let n = start + 1; n <= total; n++) order.push(n);
    const wrapAt = order.length;
    for (let n = 1; n <= start; n++) order.push(n);
    return { order, wrapAt };
  }
  for (let n = start - 1; n >= 1; n--) order.push(n);
  const wrapAt = order.length;
  for (let n = total; n >= start; n--) order.push(n);
  return { order, wrapAt };
}

function makeTextTest(kind: 'string' | 'regex', pattern: string, caseSensitive: boolean): (text: string) => boolean {
  if (kind === 'regex') {
    let re: RegExp;
    try {
      re = new RegExp(pattern, caseSensitive ? '' : 'i');
    } catch (error) {
      const message = errorText(error);
      throw new Error(/^Invalid regular expression/i.test(message) ? message : `Invalid regular expression: ${message}`);
    }
    return (text: string) => re.test(text);
  }
  if (!pattern) throw new Error('Enter the text to search for.');
  const needle = caseSensitive ? pattern : pattern.toLowerCase();
  return (text: string) => (caseSensitive ? text.includes(needle) : text.toLowerCase().includes(needle));
}

function makeByteTest(
  kind: 'string' | 'regex',
  pattern: string,
  caseSensitive: boolean
): (bytes: Uint8Array) => boolean {
  if (kind === 'regex') {
    const testText = makeTextTest('regex', pattern, caseSensitive);
    return (bytes: Uint8Array) => testText(latin1FromBytes(bytes));
  }
  if (!pattern) throw new Error('Enter the text to search for.');
  const encoded = new TextEncoder().encode(pattern);
  const needle = caseSensitive ? encoded : asciiLower(encoded);
  return (bytes: Uint8Array) => findBytes(caseSensitive ? bytes : asciiLower(bytes), needle);
}

function searchFind(raw: FindRequest): FindResponse {
  const kind = raw?.kind;
  const scope = raw?.scope;
  const pattern = String(raw?.pattern ?? '');
  const caseSensitive = Boolean(raw?.caseSensitive);
  const direction: 1 | -1 = raw?.direction === -1 ? -1 : 1;
  const from = Number(raw?.from) || 1;
  if (kind !== 'hex' && kind !== 'string' && kind !== 'regex') throw new Error('Unsupported search type.');

  const total = plainFrames('', 0, 1).matched;
  if (!total) return { found: null, wrapped: false, packetsSearched: 0 };

  // Hex values are always searched in the raw packet bytes.
  if (kind === 'hex') {
    const needle = parseHexBytes(pattern);
    const { order, wrapAt } = buildSearchOrder(total, from, direction);
    const started = performance.now();
    for (let i = 0; i < order.length; i++) {
      if (performance.now() - started > 15000) throw new Error('Search stopped after 15 seconds. Apply a display filter to narrow the capture.');
      const detail = plainFrame(order[i]);
      const hit = detail.data_sources.some((ds) => findBytes(decodeBase64Bytes(ds.data), needle));
      if (hit) return { found: order[i], wrapped: i >= wrapAt, packetsSearched: i + 1 };
    }
    return { found: null, wrapped: false, packetsSearched: order.length };
  }

  // Packet-list text searches read the packet list columns in pages.
  if (scope === 'list') {
    const testText = makeTextTest(kind, pattern, caseSensitive);
    const limit = Math.min(total, 50000);
    const { order, wrapAt } = buildSearchOrder(limit, from, direction);
    const pages = new Map<number, Map<number, string>>();
    for (let i = 0; i < order.length; i++) {
      const n = order[i];
      const pageStart = Math.floor((n - 1) / 4000) * 4000;
      let page = pages.get(pageStart);
      if (!page) {
        const res = plainFrames('', pageStart, 4000);
        page = new Map(res.frames.map((f) => [f.number, f.columns.join('  ')]));
        pages.set(pageStart, page);
      }
      if (testText(page.get(n) ?? '')) return { found: n, wrapped: i >= wrapAt, packetsSearched: i + 1 };
    }
    return { found: null, wrapped: false, packetsSearched: order.length };
  }

  // Packet-details and packet-bytes searches dissect packets one by one.
  const testText = scope === 'details' ? makeTextTest(kind, pattern, caseSensitive) : null;
  const testBytes = scope === 'bytes' ? makeByteTest(kind, pattern, caseSensitive) : null;
  const { order, wrapAt } = buildSearchOrder(total, from, direction);
  const started = performance.now();
  for (let i = 0; i < order.length; i++) {
    if (performance.now() - started > 15000) throw new Error('Search stopped after 15 seconds. Apply a display filter to narrow the capture.');
    const detail = plainFrame(order[i]);
    let hit = false;
    if (testText) hit = findInTreeLabels(detail.tree, testText);
    else if (testBytes) hit = detail.data_sources.some((ds) => testBytes(decodeBase64Bytes(ds.data)));
    if (hit) return { found: order[i], wrapped: i >= wrapAt, packetsSearched: i + 1 };
  }
  return { found: null, wrapped: false, packetsSearched: order.length };
}

async function dispatch(method: string, args: unknown[]): Promise<unknown> {
  switch (method) {
    case 'init': {
      await startEngine(String(args[0] ?? ''));
      let protocolCount = 0;
      try {
        protocolCount = wg.listProtocols().length;
      } catch {
        protocolCount = 0;
      }
      return { version: wg.lib.wiresharkVersion(), columns: wg.columns(), protocolCount };
    }
    case 'load': {
      const response = wg.load(String(args[0] ?? 'capture.pcap'), new Uint8Array(args[1] as ArrayBuffer));
      return plainLoad(response as never);
    }
    case 'reload': {
      if (!wg.session) return null;
      return plainLoad(wg.session.load() as never);
    }
    case 'frames':
      return plainFrames(String(args[0] ?? ''), Number(args[1] ?? 0), Number(args[2] ?? 0));
    case 'frame':
      return plainFrame(Number(args[0] ?? 0));
    case 'follow':
      return plainFollow(String(args[0] ?? ''), String(args[1] ?? ''));
    case 'tap':
      return wg.tap((args[0] ?? {}) as Record<string, string>) as TapResult;
    case 'iograph':
      return wg.iograph((args[0] ?? {}) as Record<string, string>) as IoGraphResult;
    case 'download':
      return wg.download(String(args[0] ?? '')) as DownloadResult;
    case 'findPacket':
      return searchFind((args[0] ?? {}) as FindRequest);
    case 'checkFilter':
      return wg.lib.checkFilter(String(args[0] ?? ''));
    case 'completeFilter': {
      const result = wg.completeFilter(String(args[0] ?? ''));
      return { fields: (result.fields ?? []) as CompleteField[] };
    }
    case 'listProtocols':
      return wg.listProtocols() as ProtocolInfo[];
    case 'setProtocolEnabled':
      return wg.setProtocolEnabled(Number(args[0] ?? 0), Boolean(args[1]));
    case 'setProtocolEnabledByName':
      return wg.setProtocolEnabledByName(String(args[0] ?? ''), Boolean(args[1]));
    case 'listModules':
      return vec<Record<string, unknown>>(wg.listModules() as never).map(plainModule);
    case 'listPrefs':
      return vec<Record<string, unknown>>(wg.listPrefs(String(args[0] ?? '')) as never).map(plainPref);
    case 'setPref':
      wg.setPref(String(args[0] ?? ''), String(args[1] ?? ''), String(args[2] ?? ''));
      return true;
    case 'applyPrefs':
      wg.applyPrefs();
      return true;
    case 'getPref': {
      const pref = wg.getPref(String(args[0] ?? ''), String(args[1] ?? ''));
      return plainPref(pref as unknown as Record<string, unknown>);
    }
    case 'uploadFile': {
      const filename = String(args[0] ?? 'upload.bin').replace(/[\\/]/g, '_').slice(0, 120) || 'upload.bin';
      const path = `${wg.uploadDir}/${filename}`;
      wg.lib.FS.writeFile(path, new Uint8Array(args[1] as ArrayBuffer));
      return path;
    }
    case 'addPlugin':
      wg.addPlugin(String(args[0] ?? 'dissector.lua'), String(args[1] ?? ''));
      return true;
    case 'reloadLuaPlugins':
      return wg.reloadLuaPlugins();
    case 'ping':
      return 'pong';
    default:
      throw new Error(`Unknown engine method: ${method}`);
  }
}

ctx.onmessage = async (event: MessageEvent) => {
  const data = event.data as { id?: number; method?: string; args?: unknown[] } | null;
  if (!data || typeof data.id !== 'number' || typeof data.method !== 'string') return;
  const { id, method } = data;
  const args = Array.isArray(data.args) ? data.args : [];
  try {
    if (method !== 'init') {
      if (!readyPromise) throw new Error('The Wireshark engine is not started.');
      await readyPromise;
    }
    const result = await dispatch(method, args);
    post({ id, result });
  } catch (error) {
    post({ id, error: errorText(error) });
  }
};
