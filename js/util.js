// Small shared helpers.

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
export function attr(value) { return esc(value).replace(/`/g, '&#96;'); }

export function uid(prefix = 'n') {
  const rnd = (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));
  return `${prefix}_${rnd}`;
}

export function clamp(n, min, max) { return Math.max(min, Math.min(max, n)); }
export function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }
export function debounce(fn, wait = 150) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), wait); };
}

export function extOf(name) {
  const i = String(name).lastIndexOf('.');
  return i > 0 ? String(name).slice(i + 1).toLowerCase() : '';
}
export function stripExt(name) {
  const i = String(name).lastIndexOf('.');
  return i > 0 ? String(name).slice(0, i) : String(name);
}

export function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n <= 0) return '0 bytes';
  if (n < 1024) return `${n} byte${n === 1 ? '' : 's'}`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = n / 1024, i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  const digits = v >= 100 ? 0 : v >= 10 ? 1 : 2;
  return `${v.toFixed(digits).replace(/\.0+$/, '')} ${units[i]}`;
}

const DATE_FMT = new Intl.DateTimeFormat('en-US', { month: 'numeric', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' });
const DATE_FMT_SHORT = new Intl.DateTimeFormat('en-US', { month: 'numeric', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const TIME_FMT = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' });
const TIME_FMT_SEC = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', second: '2-digit' });
const LONG_DATE = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
const LONG_DATE_YEAR = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
const SHORT_DATE = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });
const SHORT_DATE_YEAR = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

export const fmtDateTime = ts => DATE_FMT.format(new Date(ts || Date.now()));
export const fmtDateTimeShort = ts => DATE_FMT_SHORT.format(new Date(ts || Date.now()));
export const fmtTime = (d = new Date()) => TIME_FMT.format(d);
export const fmtTimeSec = (d = new Date()) => TIME_FMT_SEC.format(d);
export const fmtLongDate = (d = new Date()) => LONG_DATE.format(d);
export const fmtLongDateYear = (d = new Date()) => LONG_DATE_YEAR.format(d);
export const fmtShortDate = (d = new Date()) => SHORT_DATE.format(d);
export const fmtShortDateYear = (d = new Date()) => SHORT_DATE_YEAR.format(d);
export function fmtBytesTime(ts) {
  const d = new Date(ts || Date.now());
  return `${d.toLocaleDateString('en-US')} ${TIME_FMT.format(d)}`;
}

export function parseArgs(search = location.search) {
  const p = new URLSearchParams(search);
  return { fast: p.get('fast') === '1', reset: p.get('reset') === '1', boot: p.get('boot') };
}

export function shuffle(a) { return a.map(v => [Math.random(), v]).sort((x, y) => x[0] - y[0]).map(x => x[1]); }

export function isEditableTarget(target) {
  if (!target) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

export function focusWithoutScroll(el) {
  if (!el) return;
  try { el.focus({ preventScroll: true }); } catch (_) { el.focus(); }
}

export function initialsOf(name) {
  const parts = String(name || '?').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return (parts[0][0] + (parts[1]?.[0] || '')).toUpperCase();
}

export function hueFromString(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) % 360;
  return h;
}

export function copyText(text) {
  if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text).catch(() => {});
  try {
    const ta = document.createElement('textarea');
    ta.value = text; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
  } catch (_) {}
  return Promise.resolve();
}

export function downloadDataUrl(url, filename) {
  const a = document.createElement('a');
  a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
}
