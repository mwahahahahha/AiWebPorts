// Rendering for the PE/CLI metadata explorer, metadata tables and reference details.
import { escapeHtml, formatBytes, formatCount, formatDate, hexToken, copyText } from './util.js';
import { iconStackHtml } from './icons.js';

const HEAP_LABELS = {
  '#Strings': 'String Heap',
  '#US': 'UserString Heap',
  '#GUID': 'Guid Heap',
  '#Blob': 'Blob Heap'
};

function kvRow(label, value, mono = false) {
  if (value === undefined || value === null || value === '') return '';
  return `<tr><th>${escapeHtml(label)}</th><td${mono ? ' class="mono"' : ''}>${escapeHtml(String(value))}</td></tr>`;
}

function kvTable(rows) {
  return `<table class="kv-table"><tbody>${rows.join('')}</tbody></table>`;
}

function section(id, title, body, focusedId) {
  const cls = focusedId === id ? 'meta-section focused-section' : 'meta-section';
  return `<section class="${cls}" data-section="${id}"><h3>${escapeHtml(title)}</h3>${body}</section>`;
}

function timestampText(hex) {
  const n = Number.parseInt(String(hex || ''), 16);
  if (!Number.isFinite(n) || n === 0) return hex || '';
  const date = formatDate(n >>> 0);
  return date ? `${hex} (${date})` : String(hex);
}

function focusSectionId(focus) {
  if (!focus) return null;
  if (focus.nodeKind === 'header') {
    return {
      dos: 'dos', coff: 'coff', optional: 'optional', directories: 'directories', debug: 'debug'
    }[focus.header] || null;
  }
  if (focus.nodeKind === 'heap') return 'heaps';
  if (focus.nodeKind === 'debugFolder' || focus.nodeKind === 'debugEntry') return 'debug';
  return null;
}

export function focusLabel(focus) {
  if (!focus) return 'Metadata';
  if (focus.nodeKind === 'header') return focus.label || focus.header || 'Header';
  if (focus.nodeKind === 'heap') return focus.heapLabel || HEAP_LABELS[focus.heap] || 'Heap';
  if (focus.nodeKind === 'debugFolder') return 'Debug Directory';
  if (focus.nodeKind === 'debugEntry') return `Debug Directory — ${focus.entry?.type || 'Entry'}`;
  return focus.label || 'Metadata';
}

export function renderMetadataOverview(host, meta, asm, focus, ctx = {}) {
  const pe = meta?.pe || {};
  const cli = pe.cli || {};
  const dos = pe.dos || {};
  const focusedId = focusSectionId(focus);
  const sections = [];

  // ---- Dos Header ----
  const dosRows = [
    kvRow('Magic', dos.magic, true),
    kvRow('Bytes on last page', dos.bytesOnLastPage),
    kvRow('Pages in file', dos.pagesInFile),
    kvRow('Relocations', dos.relocations),
    kvRow('Header size in paragraphs', dos.headerSizeInParagraphs),
    kvRow('Min extra paragraphs', dos.minExtraParagraphs),
    kvRow('Max extra paragraphs', dos.maxExtraParagraphs),
    kvRow('Initial SS', dos.initialSS, true),
    kvRow('Initial SP', dos.initialSP, true),
    kvRow('Checksum', dos.checksum, true),
    kvRow('Initial IP', dos.initialIP, true),
    kvRow('Initial CS', dos.initialCS, true),
    kvRow('Relocation table offset', dos.relocationTableOffset, true),
    kvRow('Overlay number', dos.overlayNumber),
    kvRow('OEM ID', dos.oemId),
    kvRow('OEM info', dos.oemInfo),
    kvRow('PE header offset (e_lfanew)', dos.peHeaderOffset, true)
  ].filter(Boolean);
  if (dosRows.length) sections.push(section('dos', 'Dos Header', kvTable(dosRows), focusedId));

  // ---- Coff Header ----
  const coffRows = [
    kvRow('Machine', pe.machine, true),
    kvRow('Machine display', pe.machineDisplay),
    kvRow('Characteristics', pe.characteristics),
    kvRow('Characteristics (hex)', pe.characteristicsHex, true),
    kvRow('Time date stamp', timestampText(pe.timeDateStamp), true),
    kvRow('Number of sections', pe.numberOfSections),
    kvRow('Size of optional header', pe.sizeOfOptionalHeader),
    kvRow('COFF header offset', pe.coffHeaderStartOffset != null ? '0x' + Number(pe.coffHeaderStartOffset).toString(16).toUpperCase().padStart(8, '0') : '', true),
    kvRow('PE header offset', pe.peHeaderStartOffset != null ? '0x' + Number(pe.peHeaderStartOffset).toString(16).toUpperCase().padStart(8, '0') : '', true),
    kvRow('Section header offset', pe.sectionHeaderStartOffset != null ? '0x' + Number(pe.sectionHeaderStartOffset).toString(16).toUpperCase().padStart(8, '0') : '', true),
    kvRow('CLI header offset', pe.corHeaderStartOffset != null ? '0x' + Number(pe.corHeaderStartOffset).toString(16).toUpperCase().padStart(8, '0') : '', true),
    kvRow('COFF only', pe.isCoffOnly ? 'Yes' : 'No')
  ].filter(Boolean);
  sections.push(section('coff', 'Coff Header', kvTable(coffRows), focusedId));

  // ---- Optional Header ----
  const optRows = [
    kvRow('Magic', pe.magic, true),
    kvRow('Linker version', pe.linkerVersion),
    kvRow('Image base', pe.imageBase, true),
    kvRow('Section alignment', pe.sectionAlignment, true),
    kvRow('File alignment', pe.fileAlignment, true),
    kvRow('Entry point RVA', pe.entryPointRva, true),
    kvRow('Size of image', pe.sizeOfImage != null ? formatBytes(pe.sizeOfImage) + ` (${formatCount(pe.sizeOfImage)} bytes)` : ''),
    kvRow('Size of headers', pe.sizeOfHeaders != null ? formatBytes(pe.sizeOfHeaders) + ` (${formatCount(pe.sizeOfHeaders)} bytes)` : ''),
    kvRow('Subsystem', pe.subsystem),
    kvRow('DLL characteristics', pe.dllCharacteristics),
    kvRow('DLL characteristics (hex)', pe.dllCharacteristicsHex, true),
    kvRow('Checksum', pe.checksum, true)
  ].filter(Boolean);
  if (optRows.length) sections.push(section('optional', 'Optional Header', kvTable(optRows), focusedId));

  // ---- CLI Header ----
  const cliRows = [
    kvRow('Flags', cli.flags),
    kvRow('Flags (hex)', cli.flagsHex, true),
    kvRow('Entry point token', cli.entryPointToken, true),
    kvRow('Runtime version', cli.majorRuntimeVersion != null ? `${cli.majorRuntimeVersion}.${cli.minorRuntimeVersion ?? 0}` : ''),
    kvRow('Metadata directory', cli.metadataDirectoryRva ? `${cli.metadataDirectoryRva} (${formatBytes(cli.metadataDirectorySize || 0)})` : '', true),
    kvRow('Resources directory', cli.resourcesDirectoryRva ? `${cli.resourcesDirectoryRva} (${formatBytes(cli.resourcesDirectorySize || 0)})` : '', true),
    kvRow('Strong name signature', cli.strongNameSignatureRva ? `${cli.strongNameSignatureRva} (${formatBytes(cli.strongNameSignatureSize || 0)})` : '', true),
    kvRow('IL only', cli.ilOnly ? 'Yes' : 'No'),
    kvRow('Requires 32-bit', cli.requires32Bit ? 'Yes' : 'No'),
    kvRow('Prefers 32-bit', cli.prefers32Bit ? 'Yes' : 'No'),
    kvRow('Strong name signed', cli.strongNameSigned ? 'Yes' : 'No'),
    kvRow('Metadata version', pe.metadataVersion, true),
    kvRow('Metadata kind', pe.metadataKind),
    kvRow('Metadata offset', pe.metadataStartOffset != null ? '0x' + Number(pe.metadataStartOffset).toString(16).toUpperCase().padStart(8, '0') : '', true),
    kvRow('Metadata size', pe.metadataSize != null ? `${formatCount(pe.metadataSize)} bytes` : ''),
    kvRow('MVID', pe.mvid, true),
    kvRow('Is assembly', pe.isAssembly ? 'Yes' : 'No')
  ].filter(Boolean);
  if (cliRows.length) sections.push(section('cli', 'CLI Header', kvTable(cliRows), focusedId));

  // ---- Data Directories ----
  const dirs = pe.dataDirectories || [];
  if (dirs.length) {
    const rows = dirs.map(d => {
      const empty = (!d.virtualAddress || /^0x0+$/i.test(d.virtualAddress)) && !d.size;
      return `<tr class="${empty ? 'zero-row' : ''}"><td>${d.index}</td><td>${escapeHtml(d.name || '')}</td><td class="mono">${escapeHtml(d.virtualAddress || '')}</td><td class="mono">${formatCount(d.size || 0)}</td></tr>`;
    }).join('');
    sections.push(section('directories', 'Data Directories',
      `<div class="grid-scroll"><table class="metadata-grid compact"><thead><tr><th>#</th><th>Directory</th><th>Virtual address</th><th>Size (bytes)</th></tr></thead><tbody>${rows}</tbody></table></div>`,
      focusedId));
  }

  // ---- Sections ----
  const peSections = pe.sections || [];
  if (peSections.length) {
    const rows = peSections.map(s => `<tr><td>${escapeHtml(s.name || '')}</td><td class="mono">${escapeHtml(s.virtualAddress || '')}</td><td class="mono">${formatCount(s.virtualSize || 0)}</td><td class="mono">${escapeHtml(s.rawPointer || '')}</td><td class="mono">${formatCount(s.rawSize || 0)}</td><td class="mono">${escapeHtml(s.characteristics || '')}</td></tr>`).join('');
    sections.push(section('sections', 'Sections',
      `<div class="grid-scroll"><table class="metadata-grid compact"><thead><tr><th>Name</th><th>Virtual address</th><th>Virtual size</th><th>Raw pointer</th><th>Raw size</th><th>Characteristics</th></tr></thead><tbody>${rows}</tbody></table></div>`,
      null));
  }

  // ---- Debug Directory ----
  const debugEntries = pe.debugDirectory || [];
  {
    const focusIndex = focus?.nodeKind === 'debugEntry' ? focus.index : -1;
    let body;
    if (debugEntries.length === 0) {
      body = '<p class="meta-note">This file has no debug directory entries.</p>';
    } else {
      const rows = debugEntries.map((d, i) => {
        const cls = i === focusIndex ? ' class="focused-row"' : '';
        return `<tr${cls}><td>${escapeHtml(d.type || '')}</td><td class="mono">${escapeHtml(d.majorVersion ?? '')}.${escapeHtml(d.minorVersion ?? '')}</td><td class="mono">${escapeHtml(d.stamp || '')}</td><td class="mono">${formatCount(d.dataSize || 0)}</td><td class="mono">${escapeHtml(d.dataRva || '')}</td></tr>`;
      }).join('');
      body = `<div class="grid-scroll"><table class="metadata-grid compact"><thead><tr><th>Type</th><th>Version</th><th>Stamp</th><th>Data size</th><th>Data RVA</th></tr></thead><tbody>${rows}</tbody></table></div>`;
    }
    sections.push(section('debug', 'Debug Directory', body, focusedId));
  }

  // ---- Heaps ----
  const heaps = meta?.heaps || [];
  if (heaps.length) {
    const focusHeap = focus?.nodeKind === 'heap' ? focus.heap : null;
    const rows = heaps.map(h => {
      const cls = h.name === focusHeap ? ' class="focused-row"' : '';
      return `<tr${cls}><td>${escapeHtml(HEAP_LABELS[h.name] || h.name)}</td><td class="mono">${escapeHtml(h.name)}</td><td class="mono">${h.size >= 0 ? formatBytes(h.size) + ` (${formatCount(h.size)} bytes)` : '—'}</td></tr>`;
    }).join('');
    sections.push(section('heaps', 'Heaps',
      `<div class="grid-scroll"><table class="metadata-grid compact"><thead><tr><th>Heap</th><th>Stream</th><th>Size</th></tr></thead><tbody>${rows}</tbody></table></div>`,
      focusedId));
  }

  // ---- Tables ----
  const tables = (meta?.tables || []).filter(t => (t.rows || 0) > 0);
  if (tables.length) {
    const rows = tables.map(t => {
      const label = t.name;
      return `<tr><td class="mono">${escapeHtml(String(t.hex || '').replace(/^0x/i, '').padStart(2, '0').toUpperCase())}</td><td><button type="button" class="link-button" data-open-table="${escapeHtml(t.name)}">${escapeHtml(label)}</button></td><td class="mono">${formatCount(t.rows || 0)}</td><td class="mono">${escapeHtml(t.tokenPrefix || '')}</td><td>${t.isDebug ? 'Portable PDB' : 'CLI'}</td></tr>`;
    }).join('');
    sections.push(section('tables', 'Tables',
      `<div class="grid-scroll"><table class="metadata-grid compact"><thead><tr><th>#</th><th>Table</th><th>Rows</th><th>Token prefix</th><th>Kind</th></tr></thead><tbody>${rows}</tbody></table></div>`,
      null));
  }

  const title = focusLabel(focus);
  const subtitle = [asm?.fileName || meta?.fileName, meta?.fileSize ? formatBytes(meta.fileSize) : ''].filter(Boolean).join(' • ');
  host.innerHTML = `
    <div class="info-panel metadata-panel">
      <div class="info-header">
        ${iconStackHtml('Metadata', [], 24)}
        <div>
          <div class="info-title">${escapeHtml(title)}</div>
          <div class="info-subtitle">${escapeHtml(subtitle)}</div>
        </div>
      </div>
      <div class="info-body">
        ${sections.join('')}
      </div>
    </div>`;

  host.querySelectorAll('[data-open-table]').forEach(btn => {
    btn.addEventListener('click', () => {
      ctx.onOpenTable?.(btn.dataset.openTable);
    });
  });

  if (focusedId) {
    const target = host.querySelector('.focused-section');
    if (target) {
      requestAnimationFrame(() => {
        target.scrollIntoView({ block: 'start', inline: 'nearest' });
      });
    }
  }
}

export function renderMetadataTable(host, dump, tableInfo, ctx = {}) {
  if (!dump || dump.error) {
    host.innerHTML = `<div class="info-panel"><div class="panel-error">${escapeHtml(dump?.error || 'The metadata table could not be dumped.')}</div></div>`;
    return;
  }
  const rows = Array.isArray(dump.rows) ? dump.rows : [];
  const columns = [];
  const seen = new Set();
  for (const row of rows.slice(0, 50)) {
    for (const key of Object.keys(row)) {
      if (!seen.has(key)) { seen.add(key); columns.push(key); }
    }
  }
  if (rows.length === 0) {
    host.innerHTML = `<div class="info-panel"><div class="info-header">${iconStackHtml('MetadataTable', [], 24)}<div><div class="info-title">${escapeHtml(tableInfo?.name || dump.table || 'Table')}</div><div class="info-subtitle">No rows</div></div></div><div class="info-body"><p class="meta-note">This table has no rows.</p></div></div>`;
    return;
  }
  const header = columns.map(c => `<th>${escapeHtml(c)}</th>`).join('');
  const body = rows.map((row, i) => {
    const cells = columns.map(c => {
      const val = row[c];
      const cls = /token|offset|address|rva|hex|signature|blob|bytes/i.test(c) ? ' class="mono"' : '';
      return `<td${cls}>${escapeHtml(val === undefined || val === null ? '' : String(val))}</td>`;
    }).join('');
    return `<tr data-row-index="${i}">${cells}</tr>`;
  }).join('');
  const rowCount = dump.rowCount ?? rows.length;
  host.innerHTML = `
    <div class="info-panel metadata-table-panel">
      <div class="info-header">
        ${iconStackHtml('MetadataTable', [], 24)}
        <div class="growth">
          <div class="info-title">${escapeHtml(dump.table || tableInfo?.name || 'Table')}</div>
          <div class="info-subtitle">${escapeHtml(dump.assembly || '')} • ${formatCount(rowCount)} rows • ${columns.length} columns</div>
        </div>
        <div class="panel-toolbar inline">
          <input type="search" id="table-filter" class="small-input" placeholder="Filter rows…" spellcheck="false">
          <button type="button" class="btn small" id="table-copy">Copy TSV</button>
        </div>
      </div>
      <div class="grid-scroll table-grid-host">
        <table class="metadata-grid" id="metadata-rows">
          <thead><tr>${header}</tr></thead>
          <tbody>${body}</tbody>
        </table>
        <div class="grid-empty" id="table-no-matches" hidden>No rows match the filter.</div>
      </div>
      <div class="table-status" id="table-status">Showing ${formatCount(rows.length)} of ${formatCount(rowCount)} rows</div>
    </div>`;

  const filterInput = host.querySelector('#table-filter');
  const statusEl = host.querySelector('#table-status');
  const noMatches = host.querySelector('#table-no-matches');
  const tbody = host.querySelector('#metadata-rows tbody');
  filterInput?.addEventListener('input', () => {
    const needle = filterInput.value.trim().toLowerCase();
    let shown = 0;
    for (const tr of tbody.rows) {
      const match = !needle || tr.textContent.toLowerCase().includes(needle);
      tr.hidden = !match;
      if (match) shown++;
    }
    statusEl.textContent = `Showing ${formatCount(shown)} of ${formatCount(rows.length)} rows`;
    noMatches.hidden = shown > 0;
  });
  host.querySelector('#table-copy')?.addEventListener('click', async () => {
    const tsv = [columns.join('\t'), ...rows.map(r => columns.map(c => {
      const v = r[c];
      return String(v === undefined || v === null ? '' : v).replace(/[\t\r\n]+/g, ' ');
    }).join('\t'))].join('\n');
    const ok = await copyText(tsv);
    ctx.toast?.(ok ? `Copied ${formatCount(rows.length)} rows as TSV` : 'Copy failed', ok ? 'info' : 'error');
  });
}

export function renderReferenceInfo(host, asm, reference, ctx = {}) {
  const resolved = !!reference.resolved;
  const version = reference.version || (reference.fullName || '').match(/Version=([^,]+)/)?.[1] || '';
  const culture = reference.culture || (reference.fullName || '').match(/Culture=([^,]+)/)?.[1] || '';
  const pkt = reference.publicKeyToken || (reference.fullName || '').match(/PublicKeyToken=([^,\s]+)/)?.[1] || '';
  const rows = [
    kvRow('Name', reference.name || '', true),
    kvRow('Version', version, true),
    kvRow('Culture', culture, true),
    kvRow('Public key token', pkt, true),
    kvRow('Full name', reference.fullName || reference.name || '', true),
    kvRow('Resolved', resolved ? 'Yes' : 'No'),
    kvRow('Loaded in workspace', ctx.isLoaded?.(reference.name) ? 'Yes' : 'No')
  ].filter(Boolean);
  host.innerHTML = `
    <div class="info-panel">
      <div class="info-header">
        ${iconStackHtml(resolved ? 'Assembly' : 'AssemblyWarning', resolved ? ['Reference'] : [], 24)}
        <div>
          <div class="info-title">${escapeHtml(reference.name || 'Reference')}</div>
          <div class="info-subtitle">${escapeHtml(asm?.fileName || '')} • Assembly reference</div>
        </div>
      </div>
      <div class="info-body">
        <section class="meta-section">${kvTable(rows)}</section>
        <p class="meta-note">${resolved
          ? 'The reference matched the bundled .NET reference assemblies or another loaded assembly, so decompilation resolves its types.'
          : 'The reference was not found in the bundled .NET 11 reference assemblies or in the loaded workspace. Decompiled output falls back to metadata names for this reference.'}</p>
        <div class="panel-toolbar">
          <button type="button" class="btn small" id="ref-copy">Copy full name</button>
          ${ctx.isLoaded?.(reference.name) ? '<button type="button" class="btn small" id="ref-open">Open loaded assembly</button>' : ''}
        </div>
      </div>
    </div>`;
  host.querySelector('#ref-copy')?.addEventListener('click', async () => {
    const ok = await copyText(reference.fullName || reference.name || '');
    ctx.toast?.(ok ? 'Copied reference full name' : 'Copy failed', ok ? 'info' : 'error');
  });
  host.querySelector('#ref-open')?.addEventListener('click', () => ctx.onOpenLoaded?.(reference.name));
}

export { hexToken };
