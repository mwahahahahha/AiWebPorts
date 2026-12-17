// Shared small helpers for the ILSpy web frontend.

export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

export const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
export const numberFormatter = new Intl.NumberFormat('en-US');

export function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function formatBytes(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n < 0) return '—';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

export function formatCount(n) {
  const v = Number(n);
  return Number.isFinite(v) ? numberFormatter.format(v) : String(n ?? '');
}

export function sanitizeFilename(name, fallback = 'file', extension = '') {
  let base = String(name ?? '')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+|\.+$/g, '');
  if (!base) base = fallback;
  if (base.length > 110) base = base.slice(0, 110);
  if (extension) {
    const ext = extension.startsWith('.') ? extension : '.' + extension;
    if (!base.toLowerCase().endsWith(ext.toLowerCase())) base += ext;
  }
  return base;
}

export function toUint8Array(value) {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  if (Array.isArray(value)) return Uint8Array.from(value);
  if (value && typeof value.length === 'number') return Uint8Array.from(value);
  throw new Error('The engine returned an unexpected binary value.');
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export function downloadBytes(bytes, filename, mime = 'application/octet-stream') {
  const data = toUint8Array(bytes);
  // Copy into a fresh ArrayBuffer so the Blob does not pin the WASM heap view.
  const copy = new Uint8Array(data.length);
  copy.set(data);
  downloadBlob(new Blob([copy], { type: mime }), filename);
}

export function downloadText(text, filename, mime = 'text/plain;charset=utf-8') {
  downloadBlob(new Blob([text], { type: mime }), filename);
}

export function nextPaint() {
  return new Promise(resolve => {
    requestAnimationFrame(() => setTimeout(resolve, 0));
  });
}

export function debounce(fn, delayMs) {
  let timer = 0;
  const wrapped = (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delayMs);
  };
  wrapped.cancel = () => clearTimeout(timer);
  return wrapped;
}

export function cleanError(error) {
  if (!error) return 'Unknown error';
  let message = typeof error === 'string' ? error : (error.message || String(error));
  message = message.replace(/^\s*(System\.[A-Za-z0-9_.]+Exception|Error):\s*/u, '');
  // Keep the first few lines; drop native WASM stack frames.
  const lines = message.split('\n').map(l => l.trim()).filter(Boolean);
  return (lines.slice(0, 4).join(' ') || message).slice(0, 700);
}

export function parseJsonSafe(text, fallback = null) {
  try {
    return JSON.parse(text);
  } catch {
    return fallback;
  }
}

export function isMacPlatform() {
  return /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '');
}

export function modKeyLabel() {
  return isMacPlatform() ? '⌘' : 'Ctrl';
}

export function formatDate(unixSeconds) {
  const d = new Date(unixSeconds * 1000);
  if (Number.isNaN(d.getTime()) || d.getUTCFullYear() < 1980 || d.getUTCFullYear() > 2200) return '';
  return d.toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC');
}

export function hexToken(token) {
  const n = Number(token) >>> 0;
  return '0x' + n.toString(16).toUpperCase().padStart(8, '0');
}

export async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to the legacy path
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}
