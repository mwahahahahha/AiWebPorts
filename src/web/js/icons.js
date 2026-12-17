// Icons come from ILSpy's original Assets/Icons folder (see docs/asset-license-report.md).
import { escapeHtml } from './util.js';

export function iconUrl(name) {
  return `icons/${name}.svg`;
}

export function iconHtml(name, size = 16, className = '') {
  return `<img class="icon ${className}" src="${iconUrl(name)}" width="${size}" height="${size}" alt="" draggable="false">`;
}

export function overlayFile(overlay) {
  return overlay === 'Reference' ? 'ReferenceOverlay' : `Overlay${overlay}`;
}

/**
 * Composes an icon exactly like ILSpy's LayeredImage: when overlays are present the
 * base icon is scaled to 80% at the top-left and overlays draw over the full 16x16 box.
 */
export function iconStackHtml(icon, overlays = [], size = 16, className = '') {
  const list = Array.isArray(overlays) ? overlays.filter(Boolean) : [];
  const hasOverlays = list.length > 0;
  const parts = [
    `<span class="icon-stack ${className}" style="width:${size}px;height:${size}px" aria-hidden="true">`,
    `<img class="icon-base${hasOverlays ? ' scaled' : ''}" src="${iconUrl(icon)}" alt="" draggable="false">`
  ];
  for (const overlay of list) {
    parts.push(`<img class="icon-overlay ov-${escapeHtml(String(overlay).toLowerCase())}" src="${iconUrl(overlayFile(overlay))}" alt="" draggable="false">`);
  }
  parts.push('</span>');
  return parts.join('');
}

// Minimal inline glyphs for browser-only chrome (ILSpy's icon set has no gear/moon/info/close).
export const glyphs = {
  chevronRight: '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  chevronDown: '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M3.5 6 8 10.5 12.5 6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  caretDown: '<svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true"><path d="M1 3h8L5 7.6z" fill="currentColor"/></svg>',
  close: '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
  gear: '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M6.7 1.5h2.6l.4 1.7c.4.1.8.3 1.2.6l1.6-.7 1.8 1.8-.7 1.6c.3.4.5.8.6 1.2l1.7.4v2.6l-1.7.4c-.1.4-.3.8-.6 1.2l.7 1.6-1.8 1.8-1.6-.7c-.4.3-.8.5-1.2.6l-.4 1.7H6.7l-.4-1.7c-.4-.1-.8-.3-1.2-.6l-1.6.7L1.7 13l.7-1.6c-.3-.4-.5-.8-.6-1.2L.1 9.8V7.2l1.7-.4c.1-.4.3-.8.6-1.2L1.7 4l1.8-1.8 1.6.7c.4-.3.8-.5 1.2-.6zM8 5.3A2.7 2.7 0 1 0 8 10.7 2.7 2.7 0 0 0 8 5.3z" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/></svg>',
  moon: '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M13.2 9.6A5.7 5.7 0 0 1 6.4 2.8 5.8 5.8 0 1 0 13.2 9.6z" fill="currentColor"/></svg>',
  sun: '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><circle cx="8" cy="8" r="3" fill="currentColor"/><g stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><path d="M8 1v2M8 13v2M1 8h2M13 8h2M3 3l1.4 1.4M11.6 11.6 13 13M13 3l-1.4 1.4M4.4 11.6 3 13"/></g></svg>',
  info: '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><circle cx="8" cy="8" r="6.3" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M8 7.2v4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><circle cx="8" cy="4.8" r="1" fill="currentColor"/></svg>',
  check: '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M3 8.4 6.4 11.7 13 4.6" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  search: '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><circle cx="7" cy="7" r="4.3" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="m10.3 10.3 3.7 3.7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
  external: '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M9 2.5h4.5V7M13.2 2.8 7.6 8.4M7 3.5H3.6a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V9" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>'
};
