// Bottom-docked search pane backed by the engine's ILSpy-compatible search implementation.
import { iconStackHtml, iconUrl, glyphs } from './icons.js';
import { escapeHtml, formatCount, cleanError, nextPaint } from './util.js';
import * as engine from './engine.js';

export const SEARCH_MODES = [
  { value: 'TM', label: 'Type and Member Search' },
  { value: 'T', label: 'Type Search' },
  { value: 'M', label: 'Member Search' },
  { value: 'MD', label: 'Method Search' },
  { value: 'F', label: 'Field Search' },
  { value: 'P', label: 'Property Search' },
  { value: 'E', label: 'Event Search' },
  { value: 'N', label: 'Namespace Search' },
  { value: '@', label: 'Metadata Token Search' },
  { value: 'A', label: 'Assembly Search' },
  { value: 'R', label: 'Resource Search' },
  { value: 'C', label: 'Constant Search (not supported)' }
];

const MODE_LABELS = Object.fromEntries(SEARCH_MODES.map(m => [m.value, m.label]));

export class SearchPane {
  constructor(handlers = {}) {
    this.handlers = handlers;
    this.pane = document.getElementById('search-pane');
    this.input = document.getElementById('search-input');
    this.modeSelect = document.getElementById('search-mode');
    this.scopeSelect = document.getElementById('search-scope');
    this.searchBtn = document.getElementById('search-button');
    this.closeBtn = document.getElementById('search-close');
    this.resultsEl = document.getElementById('search-results');
    this.summaryEl = document.getElementById('search-summary');
    this.results = [];
    this.selectedIndex = -1;
    this.searchToken = 0;
    this.visible = false;

    if (this.modeSelect) {
      this.modeSelect.innerHTML = SEARCH_MODES.map(m => `<option value="${escapeHtml(m.value)}">${escapeHtml(m.label)}</option>`).join('');
      this.modeSelect.value = 'TM';
    }
    this.setHint('Enter a query to search loaded assemblies.');

    this.input?.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        this.runSearch();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        this.hide();
      } else if (e.key === 'ArrowDown' && (e.ctrlKey || e.altKey)) {
        e.preventDefault();
        this.moveSelection(1, true);
      }
    });
    this.searchBtn?.addEventListener('click', () => this.runSearch());
    this.closeBtn?.addEventListener('click', () => this.hide());
    this.scopeSelect?.addEventListener('change', () => {
      if (this.input?.value.trim()) this.runSearch();
    });
    this.modeSelect?.addEventListener('change', () => {
      if (this.input?.value.trim()) this.runSearch();
    });
    this.resultsEl?.addEventListener('click', e => {
      const row = e.target.closest('.search-row');
      if (!row) return;
      const index = Number(row.dataset.index);
      if (!Number.isFinite(index)) return;
      this.selectResult(index, true);
      this.handlers.onReveal?.(this.results[index], { source: 'search' });
    });
    this.resultsEl?.addEventListener('dblclick', e => {
      const row = e.target.closest('.search-row');
      if (!row) return;
      const index = Number(row.dataset.index);
      if (Number.isFinite(index) && this.results[index]) {
        this.handlers.onReveal?.(this.results[index], { source: 'search', activate: true });
      }
    });
    this.resultsEl?.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown') { e.preventDefault(); this.moveSelection(1, true); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); this.moveSelection(-1, true); }
      else if (e.key === 'Enter') {
        e.preventDefault();
        if (this.selectedIndex >= 0 && this.results[this.selectedIndex]) {
          this.handlers.onReveal?.(this.results[this.selectedIndex], { source: 'search', activate: true });
        }
      } else if (e.key === 'Escape') {
        e.preventDefault();
        this.input?.focus();
      }
    });
    this.updateScope();
  }

  isVisible() {
    return this.visible;
  }

  show({ focus = true } = {}) {
    if (!this.pane) return;
    this.pane.hidden = false;
    this.visible = true;
    this.updateScope();
    this.handlers.onVisibilityChange?.(true);
    if (focus) {
      requestAnimationFrame(() => {
        this.input?.focus();
        this.input?.select();
      });
    }
  }

  hide() {
    if (!this.pane) return;
    this.pane.hidden = true;
    this.visible = false;
    this.handlers.onVisibilityChange?.(false);
  }

  toggle() {
    if (this.visible) this.hide();
    else this.show();
  }

  updateScope() {
    if (!this.scopeSelect) return;
    const assemblies = this.handlers.getAssemblies?.() || [];
    const current = this.scopeSelect.value;
    const options = ['<option value="">All loaded assemblies</option>'];
    for (const a of assemblies) {
      options.push(`<option value="${a.id}">${escapeHtml(a.name || a.fileName || 'Assembly')}</option>`);
    }
    this.scopeSelect.innerHTML = options.join('');
    if (assemblies.some(a => String(a.id) === current)) this.scopeSelect.value = current;
    this.scopeSelect.disabled = assemblies.length === 0;
  }

  setHint(text) {
    if (this.summaryEl) this.summaryEl.textContent = text;
  }

  clearResults(message) {
    this.results = [];
    this.selectedIndex = -1;
    if (this.resultsEl) {
      this.resultsEl.innerHTML = message
        ? `<div class="search-empty">${escapeHtml(message)}</div>`
        : '';
    }
  }

  async runSearch() {
    const query = this.input?.value.trim() || '';
    if (!query) {
      this.clearResults('');
      this.setHint('Enter a query to search loaded assemblies.');
      this.input?.focus();
      return;
    }
    const assemblies = this.handlers.getAssemblies?.() || [];
    if (assemblies.length === 0) {
      this.clearResults('Load an assembly before searching.');
      this.setHint('No assemblies loaded.');
      return;
    }
    const mode = this.modeSelect?.value || 'TM';
    const scope = this.scopeSelect?.value || '';
    const token = ++this.searchToken;
    this.setHint('Searching…');
    this.clearResults('');
    if (this.resultsEl) this.resultsEl.innerHTML = '<div class="search-empty"><span class="spinner"></span> Searching…</div>';
    if (this.searchBtn) this.searchBtn.disabled = true;
    if (this.input) this.input.disabled = true;
    await nextPaint();
    let result;
    try {
      result = await engine.search(query, mode, scope, {});
    } catch (error) {
      result = { error: cleanError(error), results: [], total: 0, mode };
    }
    if (token !== this.searchToken) return;
    if (this.searchBtn) this.searchBtn.disabled = false;
    if (this.input) this.input.disabled = false;
    if (result.error) {
      this.clearResults('');
      this.setHint(result.error);
      if (this.summaryEl) this.summaryEl.classList.add('error-text');
      return;
    }
    if (this.summaryEl) this.summaryEl.classList.remove('error-text');
    this.results = Array.isArray(result.results) ? result.results : [];
    this.selectedIndex = -1;
    this.renderResults(result, query);
  }

  renderResults(result, query) {
    const items = this.results;
    const total = result.total ?? items.length;
    const truncated = result.truncated || items.length < result.total;
    const modeLabel = MODE_LABELS[result.mode] || result.mode || '';
    this.setHint(`${formatCount(total)} result${total === 1 ? '' : 's'} for “${query}”${modeLabel ? ' • ' + modeLabel : ''}${result.truncated ? ' • showing first ' + formatCount(items.length) : ''}`);
    if (!this.resultsEl) return;
    if (items.length === 0) {
      this.resultsEl.innerHTML = '<div class="search-empty">No results found. Check the query syntax or search mode.</div>';
      return;
    }
    const html = items.map((r, i) => {
      const icon = r.icon || (r.resultKind === 'namespace' ? 'Namespace' : r.resultKind === 'resource' ? 'Resource' : r.resultKind === 'assembly' ? 'Assembly' : r.resultKind === 'type' ? 'Class' : 'Method');
      const overlays = Array.isArray(r.overlays) ? r.overlays : [];
      const asmName = this.handlers.getAssemblyName?.(r.asmId) || '';
      const parent = r.parent && r.parent !== asmName ? r.parent : '';
      const kindClass = r.resultKind === 'namespace' ? 'Namespace' : r.kind || '';
      return `<div class="search-row" role="option" data-index="${i}" title="${escapeHtml((r.fullName || r.label || '') + (asmName ? ' — ' + asmName : ''))}">
        ${iconStackHtml(icon, overlays, 16)}
        <span class="search-label">${escapeHtml(r.label || r.name || '(unknown)')}</span>
        ${parent ? `<span class="search-parent">${escapeHtml(parent)}</span>` : ''}
        <span class="search-asm">${escapeHtml(asmName)}</span>
        <span class="search-kind kind-${escapeHtml(kindClass)}">${escapeHtml(r.kind || r.resultKind || '')}</span>
      </div>`;
    }).join('');
    this.resultsEl.innerHTML = html;
  }

  selectResult(index, scroll = true) {
    if (index < 0 || index >= this.results.length) return;
    this.selectedIndex = index;
    const rows = this.resultsEl?.querySelectorAll('.search-row') || [];
    rows.forEach((row, i) => {
      row.classList.toggle('selected', i === index);
      row.setAttribute('aria-selected', i === index ? 'true' : 'false');
    });
    if (scroll) rows[index]?.scrollIntoView({ block: 'nearest' });
  }

  moveSelection(delta, reveal = false) {
    if (this.results.length === 0) return;
    let next = this.selectedIndex + delta;
    if (next < 0) next = 0;
    if (next >= this.results.length) next = this.results.length - 1;
    if (this.selectedIndex === -1 && delta > 0) next = 0;
    this.selectResult(next, true);
    this.resultsEl?.focus({ preventScroll: true });
    if (reveal && this.results[next]) {
      this.handlers.onReveal?.(this.results[next], { source: 'search' });
    }
  }
}
