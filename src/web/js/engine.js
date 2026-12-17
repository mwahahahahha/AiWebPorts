// Bridge to the .NET WebAssembly engine (src/ILSpy.WebEngine).
import { cleanError, parseJsonSafe, toUint8Array } from './util.js';

export const MAIN_ASSEMBLY = 'ILSpy.WebEngine';
export const REFS_PACK_URL = 'refs/net11.0.pack';

export const SAMPLES = [
  {
    file: 'HelloDecompiler.dll',
    label: 'HelloDecompiler.dll',
    description: 'Sample assembly with generics, records, async, iterators and resources (56 KB)'
  },
  {
    file: 'ICSharpCode.Decompiler.dll',
    label: 'ICSharpCode.Decompiler.dll',
    description: "ILSpy's own decompiler engine, compiled from upstream source (3.1 MB)"
  }
];

let runtime = null;
let exportsObject = null;
let appInfo = null;
let initPromise = null;

function call(name, ...args) {
  if (!exportsObject) throw new Error('The decompiler engine is not ready yet.');
  const fn = exportsObject.Program?.[name];
  if (typeof fn !== 'function') throw new Error(`Engine export ${name} is not available.`);
  try {
    return fn(...args);
  } catch (error) {
    throw new Error(cleanError(error));
  }
}

function callJson(name, ...args) {
  const raw = call(name, ...args);
  const parsed = parseJsonSafe(raw, null);
  if (parsed === null) throw new Error(`Engine export ${name} returned invalid JSON.`);
  return parsed;
}

async function fetchBytes(url, onProgress) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not load ${url} (HTTP ${response.status}).`);
  const total = Number(response.headers.get('content-length')) || 0;
  if (!response.body || !total) {
    const buffer = await response.arrayBuffer();
    onProgress?.(buffer.byteLength, total || buffer.byteLength);
    return new Uint8Array(buffer);
  }
  const reader = response.body.getReader();
  const chunks = [];
  let loaded = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.byteLength;
    onProgress?.(loaded, total);
  }
  const out = new Uint8Array(loaded);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

/**
 * Loads the .NET WebAssembly runtime, obtains the [JSExport] table and registers the
 * bundled .NET reference assemblies. Progress is reported through onProgress(step).
 */
export function initEngine(onProgress) {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    const report = (fraction, message, detail = '') => onProgress?.({ fraction, message, detail });
    report(0.04, 'Starting the .NET WebAssembly runtime…');
    const dotnetUrl = new URL('_framework/dotnet.js', document.baseURI).href;
    let dotnetModule;
    try {
      dotnetModule = await import(/* webpackIgnore: true */ dotnetUrl);
    } catch (error) {
      throw new Error('Could not load _framework/dotnet.js. Serve the built site/ folder over HTTP and make sure WebAssembly is enabled. ' + cleanError(error));
    }
    const { dotnet } = dotnetModule;
    if (!dotnet) throw new Error('The .NET WebAssembly loader did not export "dotnet".');
    runtime = await dotnet.create();
    const config = runtime.getConfig ? runtime.getConfig() : dotnet.getConfig?.();
    const mainName = config?.mainAssemblyName || MAIN_ASSEMBLY;
    report(0.18, 'Loading the ILSpy decompiler engine…');
    exportsObject = await runtime.getAssemblyExports(mainName);
    if (!exportsObject?.Program) throw new Error('The engine assembly did not expose its Program exports.');
    appInfo = callJson('GetAppInfo');

    report(0.28, 'Loading .NET reference assemblies…', '0%');
    const pack = await fetchBytes(REFS_PACK_URL, (loaded, total) => {
      const ratio = total ? Math.min(1, loaded / total) : 0;
      report(0.28 + ratio * 0.42, 'Loading .NET reference assemblies…', `${Math.round(ratio * 100)}%`);
    });
    const reg = callJson('RegisterReferencePack', pack);
    if (!reg.ok) throw new Error(reg.error || 'Could not register the .NET reference assemblies.');

    report(0.82, 'Loading assembly metadata tables…');
    appInfo = callJson('GetAppInfo');
    report(1, 'Ready.');
    return appInfo;
  })();
  initPromise.catch(() => {
    initPromise = null;
  });
  return initPromise;
}

export function getAppInfo() {
  return appInfo;
}

export function isEngineReady() {
  return !!exportsObject;
}

export async function fetchSample(sample, onProgress) {
  const bytes = await fetchBytes('samples/' + sample.file, onProgress);
  return { fileName: sample.file, bytes };
}

export async function loadAssembly(fileName, bytes) {
  const data = toUint8Array(bytes);
  const result = callJson('LoadAssembly', fileName, data);
  return result;
}

export async function removeAssembly(id) {
  return callJson('RemoveAssembly', id);
}

export async function clearAssemblies() {
  return callJson('ClearAssemblies');
}

export async function getTypeMembers(id, token) {
  const raw = call('GetTypeMembers', id, token);
  return parseJsonSafe(raw, { error: 'Invalid response from GetTypeMembers.' });
}

export async function decompile(id, kind, key, language, options) {
  return call('Decompile', id, kind, String(key ?? ''), language, JSON.stringify(options || {}));
}

export async function search(query, mode, assemblyIds, options) {
  const raw = call('Search', query, mode, assemblyIds || '', JSON.stringify(options || {}));
  return parseJsonSafe(raw, { results: [], total: 0, error: 'Invalid response from Search.' });
}

export async function getMetadata(id) {
  return callJson('GetMetadata', id);
}

export async function dumpMetadataTable(id, tableName) {
  const raw = call('DumpMetadataTable', id, tableName);
  return parseJsonSafe(raw, { error: 'Invalid response from DumpMetadataTable.' });
}

export async function getResourceText(id, token) {
  return call('GetResourceText', id, token);
}

export async function extractResource(id, token) {
  return toUint8Array(call('ExtractResource', id, token));
}

export async function exportProject(id, options) {
  return toUint8Array(call('ExportProject', id, JSON.stringify(options || {})));
}
