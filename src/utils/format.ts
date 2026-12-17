export function formatBytes(bytes: number, decimals = 1): string {
  const n = Number(bytes) || 0;
  if (n < 1000) return `${n} B`;
  const units = ['kB', 'MB', 'GB', 'TB'];
  let value = n;
  let unit = -1;
  do {
    value /= 1000;
    unit++;
  } while (value >= 1000 && unit < units.length - 1);
  return `${value.toFixed(value >= 100 ? 0 : decimals)} ${units[unit]}`;
}

export function formatCount(n: number): string {
  return (Number(n) || 0).toLocaleString('en-US');
}

export function hexColor(value: number): string {
  return `#${(Number(value) >>> 0).toString(16).padStart(6, '0').slice(-6)}`;
}

export function base64ToBytes(base64: string): Uint8Array {
  if (!base64) return new Uint8Array(0);
  const binary = atob(base64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

export function bytesToLatin1(bytes: Uint8Array): string {
  const chunk = 0x8000;
  let out = '';
  for (let i = 0; i < bytes.length; i += chunk) {
    out += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return out;
}

export function bytesToBase64(bytes: Uint8Array): string {
  return btoa(bytesToLatin1(bytes));
}

export function downloadBlob(data: BlobPart, filename: string, mime = 'application/octet-stream') {
  const blob = data instanceof Blob ? data : new Blob([data], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function formatEpoch(seconds: number, style: 'utc' | 'local' = 'local'): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '—';
  const date = new Date(seconds * 1000);
  if (style === 'utc') {
    const iso = date.toISOString();
    return `${iso.slice(0, 10)} ${iso.slice(11, 23)} UTC`;
  }
  const pad = (n: number, w = 2) => String(n).padStart(w, '0');
  const offset = -date.getTimezoneOffset();
  const sign = offset >= 0 ? '+' : '-';
  const abs = Math.abs(offset);
  const tz = `UTC${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
  const ms = String(date.getMilliseconds()).padStart(3, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${ms} ${tz}`;
}

export type TimeFormat = 'relative' | 'delta' | 'utc' | 'local';

function formatEpochMicro(epochSeconds: number, local: boolean): string {
  const whole = Math.floor(epochSeconds);
  const micros = Math.round((epochSeconds - whole) * 1e6);
  const carry = micros >= 1e6 ? 1 : 0;
  const date = new Date((whole + carry) * 1000);
  const pad = (n: number, w = 2) => String(n).padStart(w, '0');
  let y: number, mo: number, d: number, h: number, mi: number, s: number;
  if (local) {
    y = date.getFullYear();
    mo = date.getMonth() + 1;
    d = date.getDate();
    h = date.getHours();
    mi = date.getMinutes();
    s = date.getSeconds();
  } else {
    y = date.getUTCFullYear();
    mo = date.getUTCMonth() + 1;
    d = date.getUTCDate();
    h = date.getUTCHours();
    mi = date.getUTCMinutes();
    s = date.getUTCSeconds();
  }
  return `${y}-${pad(mo)}-${pad(d)} ${pad(h)}:${pad(mi)}:${pad(s)}.${pad(micros % 1e6, 6)}`;
}

/** Formats the capture-relative time from the engine's Time column. */
export function formatTimeColumn(
  timeSeconds: number,
  previousSeconds: number,
  startEpoch: number,
  mode: TimeFormat,
  referenceSeconds: number | null
): string {
  const t = Number(timeSeconds) || 0;
  switch (mode) {
    case 'delta':
      return Math.max(0, t - (Number(previousSeconds) || 0)).toFixed(6);
    case 'utc':
      return formatEpochMicro((startEpoch || 0) + t, false);
    case 'local':
      return formatEpochMicro((startEpoch || 0) + t, true);
    default:
      return referenceSeconds === null ? t.toFixed(6) : (t - referenceSeconds).toFixed(6);
  }
}

export function formatDuration(seconds: number): string {
  const s = Number(seconds) || 0;
  if (s < 1) return `${(s * 1000).toFixed(3)} ms`;
  if (s < 60) return `${s.toFixed(6)} s`;
  const mins = Math.floor(s / 60);
  const rem = s - mins * 60;
  if (mins < 60) return `${mins} min ${rem.toFixed(3)} s`;
  const hours = Math.floor(mins / 60);
  return `${hours} h ${mins % 60} min ${rem.toFixed(3)} s`;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function shorten(text: string, max = 56): string {
  if (text.length <= max) return text;
  const head = Math.ceil((max - 1) / 2);
  const tail = Math.floor((max - 1) / 2);
  return `${text.slice(0, head)}…${text.slice(text.length - tail)}`;
}

export function splitInfoAddress(address: string): { host: string; port: string } {
  const text = String(address || '');
  if (text.startsWith('[')) {
    const end = text.indexOf(']');
    if (end > 0) {
      const rest = text.slice(end + 1);
      return { host: text.slice(1, end), port: rest.startsWith(':') ? rest.slice(1) : '' };
    }
  }
  const first = text.indexOf(':');
  const last = text.lastIndexOf(':');
  if (first > 0 && first === last) {
    const maybePort = text.slice(last + 1);
    if (/^\d+$/.test(maybePort) || maybePort === 'http' || maybePort === 'https') {
      return { host: text.slice(0, last), port: maybePort };
    }
  }
  return { host: text, port: '' };
}
