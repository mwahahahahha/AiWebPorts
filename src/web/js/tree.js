// ILSpy-style assembly explorer tree. Rows are rendered flat with a depth variable so
// keyboard navigation and scrolling stay simple; children load lazily from the engine.
import { iconStackHtml, glyphs } from './icons.js';
import { escapeHtml, collator, cleanError, formatCount, formatBytes } from './util.js';
import * as engine from './engine.js';

export const keyFor = {
  assembly: id => `a:${id}`,
  metadataFolder: id => `mf:${id}`,
  peOverview: id => `pe:${id}`,
  header: (id, name) => `hdr:${id}:${name}`,
  debugFolder: id => `dbg:${id}`,
  debugEntry: (id, index) => `dbg:${id}:${index}`,
  tablesFolder: id => `mtf:${id}`,
  table: (id, name) => `mt:${id}:${name}`,
  heap: (id, name) => `heap:${id}:${name}`,
  refsFolder: id => `rf:${id}`,
  reference: (id, index) => `ref:${id}:${index}`,
  resourcesFolder: id => `rsf:${id}`,
  resource: (id, token) => `res:${id}:${token}`,
  namespace: (id, ns) => `ns:${id}:${ns}`,
  type: (id, token) => `t:${id}:${token}`,
  member: (id, token) => `m:${id}:${token}`
};

export const HEADER_ROWS = [
  { name: 'dos', label: 'Dos Header', icon: 'Header' },
  { name: 'coff', label: 'Coff Header', icon: 'Header' },
  { name: 'optional', label: 'Optional Header', icon: 'Header' },
  { name: 'directories', label: 'Data Directories', icon: 'ListFolder' },
  { name: 'debug', label: 'Debug Directory', icon: 'ListFolder' }
];

export const HEAP_ROWS = [
  { name: '#Strings', label: 'String Heap' },
  { name: '#US', label: 'UserString Heap' },
  { name: '#GUID', label: 'Guid Heap' },
  { name: '#Blob', label: 'Blob Heap' }
];

export function tableLabel(table) {
  if (!table) return 'Table';
  const hex = String(table.hex || ('0x' + Number(table.number ?? 0).toString(16).padStart(2, '0').toUpperCase())).replace(/^0x/i, '');
  return `${hex.padStart(2, '0')} ${table.name} (${table.rows ?? 0})`;
}

const FOLDER_KINDS = new Set(['metadataFolder', 'tablesFolder', 'debugFolder', 'refsFolder', 'resourcesFolder']);
const EXPANDABLE_KINDS = new Set(['assembly', 'namespace', 'type', ...FOLDER_KINDS]);
const TYPE_KIND_LABEL = {
  class: 'class', interface: 'interface', struct: 'struct', enum: 'enum', delegate: 'delegate'
};
const MEMBER_KIND_LABEL = {
  field: 'field', property: 'property', event: 'event', method: 'method'
};

function namespaceDisplay(ns) {
  return ns && ns.length ? ns : '-';
}

function memberKeyLabel(key) {
  return String(key ?? '');
}

export class AssemblyTree {
  constructor(container, handlers = {}) {
    this.container = container;
    this.handlers = handlers;
    this.records = [];
    this.selectedKey = null;
    this.nodeMap = new Map();
    this.pendingScrollKey = null;
    this.container.tabIndex = 0;
    this.container.setAttribute('role', 'tree');
    this.container.setAttribute('aria-label', 'Assemblies');
    this.container.addEventListener('click', e => this.handleClick(e));
    this.container.addEventListener('dblclick', e => this.handleDoubleClick(e));
    this.container.addEventListener('contextmenu', e => this.handleContextMenu(e));
    this.container.addEventListener('keydown', e => this.handleKeyDown(e));
  }

  getRecord(id) {
    return this.records.find(r => r.id === id);
  }

  getSelectedDescriptor() {
    return this.selectedKey ? this.nodeMap.get(this.selectedKey) || null : null;
  }

  // ------------------------------------------------------------------
  // Adding / removing assemblies
  // ------------------------------------------------------------------

  addAssembly(info) {
    const existing = this.getRecord(info.id);
    if (existing) this.removeRecord(info.id);
    const types = Array.isArray(info.types) ? info.types : [];
    const record = {
      id: info.id,
      info,
      removed: false,
      types,
      typeByToken: new Map(),
      childTypes: new Map(),
      nsTypes: new Map(),
      namespaces: [],
      expanded: new Set([keyFor.assembly(info.id)]),
      members: new Map(),
      membersLoaded: new Set(),
      membersLoading: new Set(),
      memberErrors: new Map(),
      memberPromises: new Map(),
      metadata: null,
      metadataError: null,
      metadataLoading: false,
      metadataPromise: null,
      references: (Array.isArray(info.references) ? info.references : [])
        .map((ref, index) => ({ ...ref, index }))
        .sort((a, b) => collator.compare(a.name || a.fullName || '', b.name || b.fullName || '')),
      resources: (Array.isArray(info.resources) ? info.resources : [])
        .slice()
        .sort((a, b) => collator.compare(a.name || '', b.name || ''))
    };
    for (const t of types) record.typeByToken.set(t.token, t);
    for (const t of types) {
      let parent = null;
      if (t.nested && t.declaringToken && record.typeByToken.has(t.declaringToken)) {
        parent = t.declaringToken;
      }
      const pkey = parent || 0;
      if (!record.childTypes.has(pkey)) record.childTypes.set(pkey, []);
      record.childTypes.get(pkey).push(t);
      if (!parent) {
        const ns = t.ns || '';
        if (!record.nsTypes.has(ns)) record.nsTypes.set(ns, []);
        record.nsTypes.get(ns).push(t);
      }
    }
    for (const list of record.childTypes.values()) {
      list.sort((a, b) => collator.compare(a.fullName || a.label || a.name || '', b.fullName || b.label || b.name || ''));
    }
    record.namespaces = Array.from(record.nsTypes.keys()).sort((a, b) => collator.compare(namespaceDisplay(a), namespaceDisplay(b)));
    this.records.push(record);
    return record;
  }

  removeRecord(id) {
    const idx = this.records.findIndex(r => r.id === id);
    if (idx < 0) return false;
    const record = this.records[idx];
    record.removed = true;
    this.records.splice(idx, 1);
    const belongs = this.selectedKey && new RegExp(`^[a-z]+:${id}(?::|$)`).test(this.selectedKey);
    if (belongs) this.selectedKey = null;
    this.render();
    return true;
  }

  clear() {
    for (const r of this.records) r.removed = true;
    this.records = [];
    this.selectedKey = null;
    this.nodeMap.clear();
    this.render();
  }

  collapseAll() {
    for (const r of this.records) r.expanded.clear();
    this.render();
  }

  // ------------------------------------------------------------------
  // Async data loading
  // ------------------------------------------------------------------

  ensureMetadata(record) {
    if (record.metadataLoaded || record.metadataLoading) return record.metadataPromise || Promise.resolve();
    record.metadataLoading = true;
    record.metadataError = null;
    record.metadataPromise = engine.getMetadata(record.id).then(result => {
      if (record.removed) return;
      if (!result || result.ok === false) throw new Error(result?.error || 'Metadata could not be loaded.');
      record.metadata = result;
      record.metadataLoaded = true;
    }).catch(error => {
      if (record.removed) return;
      record.metadataError = cleanError(error);
    }).finally(() => {
      record.metadataLoading = false;
      record.metadataPromise = null;
      if (!record.removed) this.render();
    });
    return record.metadataPromise;
  }

  ensureMembers(record, typeToken) {
    if (record.membersLoaded.has(typeToken)) return Promise.resolve();
    if (record.membersLoading.has(typeToken)) return record.memberPromises.get(typeToken) || Promise.resolve();
    record.membersLoading.add(typeToken);
    const promise = engine.getTypeMembers(record.id, typeToken).then(result => {
      if (record.removed) return;
      if (!Array.isArray(result)) throw new Error(result?.error || 'Members could not be loaded.');
      record.members.set(typeToken, result);
      record.membersLoaded.add(typeToken);
      record.memberErrors.delete(typeToken);
    }).catch(error => {
      if (record.removed) return;
      record.memberErrors.set(typeToken, cleanError(error));
      record.members.set(typeToken, []);
      record.membersLoaded.add(typeToken);
    }).finally(() => {
      record.membersLoading.delete(typeToken);
      record.memberPromises.delete(typeToken);
      if (!record.removed) this.render();
    });
    record.memberPromises.set(typeToken, promise);
    return promise;
  }

  // ------------------------------------------------------------------
  // Rendering
  // ------------------------------------------------------------------

  render() {
    const scrollTop = this.container.scrollTop;
    const parts = [];
    const previousMap = this.nodeMap;
    this.nodeMap = new Map();
    try {
      if (this.records.length === 0) {
        parts.push(
          '<div class="tree-empty">',
          '<div class="tree-empty-icon">' + iconStackHtml('Assembly', [], 32) + '</div>',
          '<div class="tree-empty-title">No assemblies loaded</div>',
          '<div class="tree-empty-text">Use <b>File → Open…</b> or drop a managed<br>.dll / .exe file onto this window.</div>',
          '</div>'
        );
      } else {
        for (const record of this.records) this.renderAssembly(record, parts);
      }
      this.container.innerHTML = parts.join('');
    } catch (error) {
      // Keep the last good row index if a render fails, so the tree stays clickable.
      this.nodeMap = previousMap;
      throw error;
    }
    this.container.scrollTop = scrollTop;
    if (this.pendingScrollKey) {
      const key = this.pendingScrollKey;
      this.pendingScrollKey = null;
      this.scrollToKey(key);
    }
  }

  pushRow(parts, opts) {
    const {
      depth, key, descriptor, icon, overlays = [], label, meta = '', hasChildren = false,
      expanded = false, tooltip = '', rowClass = ''
    } = opts;
    if (key && descriptor) {
      descriptor.key = key;
      descriptor.parentKey = opts.parentKey ?? null;
      descriptor.asmId = opts.asmId;
      this.nodeMap.set(key, descriptor);
    }
    const selected = key && key === this.selectedKey;
    const classes = ['tree-row'];
    if (selected) classes.push('selected');
    if (rowClass) classes.push(rowClass);
    const twisty = hasChildren
      ? `<span class="tree-twisty ${expanded ? 'expanded' : 'collapsed'}" aria-hidden="true">${expanded ? glyphs.chevronDown : glyphs.chevronRight}</span>`
      : '<span class="tree-twisty leaf" aria-hidden="true"></span>';
    parts.push(
      `<div class="${classes.join(' ')}" role="treeitem" style="--depth:${depth}"`,
      key ? ` data-key="${escapeHtml(key)}"` : '',
      hasChildren ? ` aria-expanded="${expanded ? 'true' : 'false'}"` : '',
      selected ? ' aria-selected="true"' : '',
      tooltip ? ` title="${escapeHtml(tooltip)}"` : '',
      '>',
      twisty,
      iconStackHtml(icon, overlays, 16),
      `<span class="tree-label">${escapeHtml(label)}</span>`,
      meta ? `<span class="tree-meta">${escapeHtml(meta)}</span>` : '',
      '</div>'
    );
  }

  pushPlaceholder(parts, depth, text) {
    parts.push(
      `<div class="tree-row tree-placeholder" style="--depth:${depth}" aria-disabled="true">`,
      '<span class="tree-twisty leaf"></span>',
      '<span class="tree-spinner" aria-hidden="true"></span>',
      `<span class="tree-label">${escapeHtml(text)}</span>`,
      '</div>'
    );
  }

  renderAssembly(record, parts) {
    const info = record.info;
    const id = record.id;
    const asmKey = keyFor.assembly(id);
    const asmExpanded = record.expanded.has(asmKey);
    const displayName = info.name || info.fileName || 'Assembly';
    const asmTooltip = `${info.fullName || displayName}\n${info.fileName || ''} • ${info.fileSize ? formatCount(info.fileSize) + ' bytes' : ''}`.trim();
    this.pushRow(parts, {
      depth: 0, key: asmKey, asmId: id,
      descriptor: { nodeKind: 'assembly' },
      icon: 'Assembly', overlays: [], label: displayName,
      hasChildren: true, expanded: asmExpanded, tooltip: asmTooltip, parentKey: null
    });
    if (!asmExpanded) return;

    // ---- Metadata folder ----
    const mfKey = keyFor.metadataFolder(id);
    const mfExpanded = record.expanded.has(mfKey);
    this.pushRow(parts, {
      depth: 1, key: mfKey, asmId: id, descriptor: { nodeKind: 'metadataFolder' },
      icon: 'Metadata', label: 'Metadata', hasChildren: true, expanded: mfExpanded,
      tooltip: 'PE/COFF headers and .NET metadata tables', parentKey: asmKey
    });
    if (mfExpanded) {
      this.pushRow(parts, {
        depth: 2, key: keyFor.peOverview(id), asmId: id, descriptor: { nodeKind: 'peOverview' },
        icon: 'Header', label: 'PE Headers', hasChildren: false,
        tooltip: 'PE/COFF, CLI header and assembly metadata overview', parentKey: mfKey
      });
      for (const header of HEADER_ROWS) {
        const hKey = keyFor.header(id, header.name);
        if (header.name === 'debug') {
          const dbgKey = keyFor.debugFolder(id);
          const debugEntries = record.metadata?.pe?.debugDirectory || [];
          const dbgExpanded = record.expanded.has(dbgKey);
          this.pushRow(parts, {
            depth: 2, key: dbgKey, asmId: id,
            descriptor: { nodeKind: 'debugFolder' },
            icon: dbgExpanded ? 'ListFolderOpen' : 'ListFolder', label: header.label,
            hasChildren: debugEntries.length > 0, expanded: dbgExpanded,
            tooltip: 'Debug directory entries', parentKey: mfKey
          });
          if (dbgExpanded) {
            if (!record.metadata && !record.metadataError) {
              this.pushPlaceholder(parts, 3, 'Loading debug directory…');
              queueMicrotask(() => this.ensureMetadata(record));
            } else if (debugEntries.length === 0) {
              this.pushPlaceholder(parts, 3, 'No debug directory entries');
            } else {
              debugEntries.forEach((entry, index) => {
                this.pushRow(parts, {
                  depth: 3, key: keyFor.debugEntry(id, index), asmId: id,
                  descriptor: { nodeKind: 'debugEntry', entry, index },
                  icon: 'MetadataTable', label: `${entry.type} (${entry.dataSize} bytes)`,
                  hasChildren: false, tooltip: `Debug directory entry: ${entry.type}`, parentKey: dbgKey
                });
              });
            }
          }
          continue;
        }
        this.pushRow(parts, {
          depth: 2, key: hKey, asmId: id,
          descriptor: { nodeKind: 'header', header: header.name, label: header.label },
          icon: header.icon, label: header.label, hasChildren: false,
          tooltip: header.label + ' — PE/COFF metadata overview', parentKey: mfKey
        });
      }
      if (!record.metadata && !record.metadataError) {
        this.pushPlaceholder(parts, 2, 'Loading metadata…');
        queueMicrotask(() => this.ensureMetadata(record));
      } else if (record.metadataError) {
        this.pushPlaceholder(parts, 2, 'Metadata error: ' + record.metadataError);
      } else {
        const tables = (record.metadata.tables || []).filter(t => (t.rows || 0) > 0);
        const tfKey = keyFor.tablesFolder(id);
        const tfExpanded = record.expanded.has(tfKey);
        this.pushRow(parts, {
          depth: 2, key: tfKey, asmId: id, descriptor: { nodeKind: 'tablesFolder' },
          icon: 'MetadataTableGroup', label: 'Tables', hasChildren: true, expanded: tfExpanded,
          tooltip: 'Non-empty metadata tables', parentKey: mfKey
        });
        if (tfExpanded) {
          if (tables.length === 0) {
            this.pushPlaceholder(parts, 3, 'No metadata tables');
          } else {
            for (const table of tables) {
              const tlabel = tableLabel(table);
              this.pushRow(parts, {
                depth: 3, key: keyFor.table(id, table.name), asmId: id,
                descriptor: { nodeKind: 'metadataTable', tableName: table.name, table, tabTitle: tlabel },
                icon: 'MetadataTable', label: tlabel,
                hasChildren: false, tooltip: `Metadata table ${table.name} — ${table.rows ?? 0} rows`,
                parentKey: tfKey
              });
            }
          }
        }
        const heapsByName = new Map((record.metadata.heaps || []).map(h => [h.name, h]));
        for (const heapRow of HEAP_ROWS) {
          const heap = heapsByName.get(heapRow.name) || { name: heapRow.name, size: -1 };
          this.pushRow(parts, {
            depth: 2, key: keyFor.heap(id, heapRow.name), asmId: id,
            descriptor: { nodeKind: 'heap', heap: heapRow.name, heapLabel: heapRow.label, heapInfo: heap },
            icon: 'Heap', label: heapRow.label,
            meta: heap.size >= 0 ? formatBytes(heap.size) : '',
            hasChildren: false, tooltip: `${heapRow.label} (${heapRow.name})`, parentKey: mfKey
          });
        }
      }
    }

    // ---- References folder ----
    const rfKey = keyFor.refsFolder(id);
    const rfExpanded = record.expanded.has(rfKey);
    this.pushRow(parts, {
      depth: 1, key: rfKey, asmId: id, descriptor: { nodeKind: 'refsFolder' },
      icon: 'ReferenceFolder', label: 'References', meta: record.references.length ? String(record.references.length) : '',
      hasChildren: record.references.length > 0, expanded: rfExpanded, tooltip: 'Assembly references',
      parentKey: asmKey
    });
    if (rfExpanded) {
      if (record.references.length === 0) {
        this.pushPlaceholder(parts, 2, 'No assembly references');
      } else {
        for (const ref of record.references) {
          const resolved = !!ref.resolved;
          this.pushRow(parts, {
            depth: 2, key: keyFor.reference(id, ref.index), asmId: id,
            descriptor: { nodeKind: 'reference', reference: ref },
            icon: resolved ? 'Assembly' : 'AssemblyWarning', overlays: resolved ? ['Reference'] : [],
            label: ref.name || ref.fullName || 'Reference', hasChildren: false,
            tooltip: (ref.fullName || ref.name || '') + (resolved ? '' : ' (not resolved)'),
            rowClass: resolved ? '' : 'unresolved', parentKey: rfKey
          });
        }
      }
    }

    // ---- Resources folder ----
    if (record.resources.length > 0) {
      const rsfKey = keyFor.resourcesFolder(id);
      const rsfExpanded = record.expanded.has(rsfKey);
      this.pushRow(parts, {
        depth: 1, key: rsfKey, asmId: id, descriptor: { nodeKind: 'resourcesFolder' },
        icon: rsfExpanded ? 'FolderOpen' : 'FolderClosed', label: 'Resources',
        meta: String(record.resources.length), hasChildren: true, expanded: rsfExpanded,
        tooltip: 'Manifest resources', parentKey: asmKey
      });
      if (rsfExpanded) {
        for (const res of record.resources) {
          this.pushRow(parts, {
            depth: 2, key: keyFor.resource(id, res.token), asmId: id,
            descriptor: { nodeKind: 'resource', resource: res },
            icon: res.icon || 'Resource', label: res.name || '(unnamed resource)',
            hasChildren: false, tooltip: `${res.name || ''} — ${formatCount(res.size)} bytes, ${res.type || 'Embedded'}`,
            parentKey: rsfKey
          });
        }
      }
    }

    // ---- Namespaces and types ----
    for (const ns of record.namespaces) {
      const nsKey = keyFor.namespace(id, ns);
      const nsExpanded = record.expanded.has(nsKey);
      const types = record.nsTypes.get(ns) || [];
      this.pushRow(parts, {
        depth: 1, key: nsKey, asmId: id, descriptor: { nodeKind: 'namespace', ns },
        icon: 'Namespace', label: namespaceDisplay(ns), hasChildren: types.length > 0,
        expanded: nsExpanded, tooltip: ns ? `Namespace ${ns}` : 'Global namespace', parentKey: asmKey
      });
      if (nsExpanded) {
        for (const type of types) this.renderType(record, type, 2, nsKey, parts);
      }
    }
  }

  renderType(record, type, depth, parentKey, parts) {
    const id = record.id;
    const tKey = keyFor.type(id, type.token);
    const expanded = record.expanded.has(tKey);
    const nested = record.childTypes.get(type.token) || [];
    const kindLabel = TYPE_KIND_LABEL[type.kind] || type.kind || 'type';
    this.pushRow(parts, {
      depth, key: tKey, asmId: id,
      descriptor: { nodeKind: 'type', typeToken: type.token, type },
      icon: type.icon || 'Class', overlays: type.overlays || [],
      label: type.label || type.name || '(type)',
      hasChildren: true, expanded,
      tooltip: `${type.fullName || type.name || ''}\n${type.access || ''} ${type.static ? 'static ' : ''}${kindLabel}`,
      parentKey
    });
    if (!expanded) return;

    for (const child of nested) this.renderType(record, child, depth + 1, tKey, parts);

    if (record.membersLoaded.has(type.token)) {
      const members = record.members.get(type.token) || [];
      const error = record.memberErrors.get(type.token);
      if (error) {
        this.pushPlaceholder(parts, depth + 1, 'Members error: ' + error);
      } else if (members.length === 0 && nested.length === 0) {
        this.pushPlaceholder(parts, depth + 1, 'No members');
      } else {
        for (const member of members) {
          const mKey = keyFor.member(id, member.token);
          const mKind = MEMBER_KIND_LABEL[member.kind] || member.kind || 'member';
          this.pushRow(parts, {
            depth: depth + 1, key: mKey, asmId: id,
            descriptor: { nodeKind: 'member', typeToken: type.token, memberToken: member.token, member, type },
            icon: member.icon || 'Method', overlays: member.overlays || [],
            label: member.label || member.name || memberKeyLabel(member.name),
            hasChildren: false,
            tooltip: `${member.label || member.name || ''}\n${member.access || ''} ${mKind}`,
            parentKey: tKey
          });
        }
      }
    } else if (record.membersLoading.has(type.token)) {
      this.pushPlaceholder(parts, depth + 1, 'Loading members…');
    } else {
      this.pushPlaceholder(parts, depth + 1, 'Loading members…');
      queueMicrotask(() => this.ensureMembers(record, type.token));
    }
  }

  // ------------------------------------------------------------------
  // Selection, expansion and reveal
  // ------------------------------------------------------------------

  selectKey(key, rerender = false) {
    this.selectedKey = key;
    if (rerender) {
      this.render();
      return;
    }
    const prev = this.container.querySelector('.tree-row.selected');
    if (prev) {
      prev.classList.remove('selected');
      prev.removeAttribute('aria-selected');
    }
    if (!key) return;
    const row = this.findRow(key);
    if (row) {
      row.classList.add('selected');
      row.setAttribute('aria-selected', 'true');
    }
  }

  findRow(key) {
    for (const row of this.container.querySelectorAll('.tree-row[data-key]')) {
      if (row.dataset.key === key) return row;
    }
    return null;
  }

  scrollToKey(key, align = 'nearest') {
    const row = this.findRow(key);
    if (row) row.scrollIntoView({ block: align, inline: 'nearest' });
  }

  toggleKey(key) {
    let desc = this.nodeMap.get(key);
    if (!desc) return;
    // Folders that have no children should not toggle.
    const record = this.getRecord(desc.asmId);
    if (!record) return;
    if (record.expanded.has(key)) record.expanded.delete(key);
    else record.expanded.add(key);
    this.render();
    if (this.selectedKey === key) this.findRow(key)?.classList.add('selected');
  }

  expandKey(key) {
    const desc = this.nodeMap.get(key);
    if (!desc) return;
    const record = this.getRecord(desc.asmId);
    if (!record) return;
    if (!record.expanded.has(key)) {
      record.expanded.add(key);
      this.render();
    }
  }

  collapseKey(key) {
    const desc = this.nodeMap.get(key);
    if (!desc) return;
    const record = this.getRecord(desc.asmId);
    if (!record) return;
    if (record.expanded.has(key)) {
      record.expanded.delete(key);
      this.render();
    }
  }

  expandPathForType(record, type) {
    record.expanded.add(keyFor.assembly(record.id));
    let cur = type;
    const guard = new Set();
    while (cur && !guard.has(cur.token)) {
      guard.add(cur.token);
      record.expanded.add(keyFor.type(record.id, cur.token));
      if (cur.nested && cur.declaringToken && record.typeByToken.has(cur.declaringToken)) {
        cur = record.typeByToken.get(cur.declaringToken);
      } else {
        record.expanded.add(keyFor.namespace(record.id, cur.ns || ''));
        break;
      }
    }
  }

  async revealAssembly(asmId) {
    const record = this.getRecord(asmId);
    if (!record) return false;
    record.expanded.add(keyFor.assembly(asmId));
    const key = keyFor.assembly(asmId);
    this.selectedKey = key;
    this.pendingScrollKey = key;
    this.render();
    return true;
  }

  async revealNamespace(asmId, ns) {
    const record = this.getRecord(asmId);
    if (!record) return false;
    const key = keyFor.namespace(asmId, ns || '');
    record.expanded.add(keyFor.assembly(asmId));
    record.expanded.add(key);
    this.selectedKey = key;
    this.pendingScrollKey = key;
    this.render();
    return true;
  }

  async revealType(asmId, typeToken, options = {}) {
    const record = this.getRecord(asmId);
    if (!record) return false;
    let type = record.typeByToken.get(typeToken);
    if (!type) {
      const info = record.info.types.find(t => t.fullName === options.fullName || t.name === options.name);
      if (info) type = info;
    }
    if (!type) return false;
    this.expandPathForType(record, type);
    const key = keyFor.type(asmId, type.token);
    this.selectedKey = key;
    if (options.scroll !== false) this.pendingScrollKey = key;
    this.render();
    return true;
  }

  async revealMember(asmId, typeToken, memberToken) {
    const record = this.getRecord(asmId);
    if (!record) return false;
    const type = record.typeByToken.get(typeToken);
    if (!type) return false;
    this.expandPathForType(record, type);
    const typeKey = keyFor.type(asmId, typeToken);
    const memberKey = keyFor.member(asmId, memberToken);
    if (!record.membersLoaded.has(typeToken)) {
      this.selectedKey = typeKey;
      this.pendingScrollKey = typeKey;
      this.render();
      await this.ensureMembers(record, typeToken);
    }
    const members = record.members.get(typeToken) || [];
    if (members.some(m => m.token === memberToken)) {
      this.selectedKey = memberKey;
      this.pendingScrollKey = memberKey;
      this.render();
      return true;
    }
    // The member might be an accessor or otherwise not listed; select its type instead.
    this.selectedKey = typeKey;
    this.pendingScrollKey = typeKey;
    this.render();
    return false;
  }

  async revealReference(asmId, refIndex) {
    const record = this.getRecord(asmId);
    if (!record) return false;
    record.expanded.add(keyFor.assembly(asmId));
    record.expanded.add(keyFor.refsFolder(asmId));
    const key = keyFor.reference(asmId, refIndex);
    this.selectedKey = key;
    this.pendingScrollKey = key;
    this.render();
    return true;
  }

  async revealResource(asmId, token) {
    const record = this.getRecord(asmId);
    if (!record) return false;
    record.expanded.add(keyFor.assembly(asmId));
    record.expanded.add(keyFor.resourcesFolder(asmId));
    const key = keyFor.resource(asmId, token);
    this.selectedKey = key;
    this.pendingScrollKey = key;
    this.render();
    return true;
  }

  async revealMetadataTable(asmId, tableName) {
    const record = this.getRecord(asmId);
    if (!record) return false;
    record.expanded.add(keyFor.assembly(asmId));
    record.expanded.add(keyFor.metadataFolder(asmId));
    record.expanded.add(keyFor.tablesFolder(asmId));
    const key = keyFor.table(asmId, tableName);
    this.selectedKey = key;
    this.pendingScrollKey = key;
    this.render();
    await this.ensureMetadata(record);
    if (record.metadata) {
      this.selectedKey = key;
      this.pendingScrollKey = key;
      this.render();
    }
    return true;
  }

  async revealMetadataHeader(asmId, headerName) {
    const record = this.getRecord(asmId);
    if (!record) return false;
    record.expanded.add(keyFor.assembly(asmId));
    record.expanded.add(keyFor.metadataFolder(asmId));
    const key = keyFor.header(asmId, headerName);
    this.selectedKey = key;
    this.pendingScrollKey = key;
    this.render();
    await this.ensureMetadata(record);
    if (record.metadata) {
      this.selectedKey = key;
      this.pendingScrollKey = key;
      this.render();
    }
    return true;
  }

  async revealDebugEntry(asmId, index) {
    const record = this.getRecord(asmId);
    if (!record) return false;
    record.expanded.add(keyFor.assembly(asmId));
    record.expanded.add(keyFor.metadataFolder(asmId));
    record.expanded.add(keyFor.debugFolder(asmId));
    const key = keyFor.debugEntry(asmId, index);
    this.selectedKey = key;
    this.pendingScrollKey = key;
    this.render();
    await this.ensureMetadata(record);
    if (record.metadata) {
      this.selectedKey = key;
      this.pendingScrollKey = key;
      this.render();
    }
    return true;
  }

  async revealHeap(asmId, heapName) {
    const record = this.getRecord(asmId);
    if (!record) return false;
    record.expanded.add(keyFor.assembly(asmId));
    record.expanded.add(keyFor.metadataFolder(asmId));
    const key = keyFor.heap(asmId, heapName);
    this.selectedKey = key;
    this.pendingScrollKey = key;
    this.render();
    await this.ensureMetadata(record);
    if (record.metadata) {
      this.selectedKey = key;
      this.pendingScrollKey = key;
      this.render();
    }
    return true;
  }

  // ------------------------------------------------------------------
  // Events
  // ------------------------------------------------------------------

  handleClick(event) {
    const twisty = event.target.closest('.tree-twisty');
    const row = event.target.closest('.tree-row');
    if (!row || !row.dataset.key) return;
    const key = row.dataset.key;
    const desc = this.nodeMap.get(key);
    this.container.focus({ preventScroll: true });
    if (twisty) {
      if (!twisty.classList.contains('leaf')) {
        this.selectKey(key);
        this.toggleKey(key);
      }
      return;
    }
    this.selectKey(key);
    if (!desc) return;
    if (FOLDER_KINDS.has(desc.nodeKind)) {
      const record = this.getRecord(desc.asmId);
      if (desc.nodeKind === 'debugFolder' && record?.metadata && !(record.metadata.pe?.debugDirectory?.length)) {
        this.handlers.onOpen?.(desc, { source: 'tree', addHistory: true });
        return;
      }
      this.toggleKey(key);
      return;
    }
    this.handlers.onOpen?.(desc, { source: 'tree', addHistory: true });
  }

  handleDoubleClick(event) {
    if (event.target.closest('.tree-twisty')) return;
    const row = event.target.closest('.tree-row');
    if (!row || !row.dataset.key) return;
    const key = row.dataset.key;
    const desc = this.nodeMap.get(key);
    if (!desc) return;
    if (desc.nodeKind === 'namespace' || desc.nodeKind === 'type' || desc.nodeKind === 'assembly' || FOLDER_KINDS.has(desc.nodeKind)) {
      event.preventDefault();
      this.toggleKey(key);
    }
  }

  handleContextMenu(event) {
    const row = event.target.closest('.tree-row');
    if (!row || !row.dataset.key) return;
    event.preventDefault();
    const key = row.dataset.key;
    this.selectKey(key);
    const desc = this.nodeMap.get(key);
    if (desc) this.handlers.onContextMenu?.(desc, event);
  }

  activateRow(row, options = {}) {
    if (!row) return;
    const key = row.dataset.key;
    const desc = this.nodeMap.get(key);
    if (!desc) return;
    this.selectKey(key);
    if (FOLDER_KINDS.has(desc.nodeKind) || desc.nodeKind === 'namespace') {
      if (options.toggle) this.toggleKey(key);
      return;
    }
    this.handlers.onOpen?.(desc, { source: 'tree', addHistory: options.addHistory ?? false });
  }

  handleKeyDown(event) {
    const rows = Array.from(this.container.querySelectorAll('.tree-row[data-key]'));
    if (rows.length === 0) return;
    let index = rows.findIndex(r => r.dataset.key === this.selectedKey);
    if (index < 0) index = 0;
    const current = rows[index];
    const currentDesc = current ? this.nodeMap.get(current.dataset.key) : null;
    switch (event.key) {
      case 'ArrowDown': {
        event.preventDefault();
        const next = rows[Math.min(rows.length - 1, index + 1)];
        this.activateRow(next);
        break;
      }
      case 'ArrowUp': {
        event.preventDefault();
        const prev = rows[Math.max(0, index - 1)];
        this.activateRow(prev);
        break;
      }
      case 'ArrowRight': {
        event.preventDefault();
        if (!currentDesc) break;
        const key = current.dataset.key;
        const record = this.getRecord(currentDesc.asmId);
        if (!record) break;
        if (record.expanded.has(key)) {
          const child = rows[index + 1];
          if (child && this.nodeMap.get(child.dataset.key)?.parentKey === key) this.activateRow(child);
        } else if (EXPANDABLE_KINDS.has(currentDesc.nodeKind)) {
          record.expanded.add(key);
          this.render();
        }
        break;
      }
      case 'ArrowLeft': {
        event.preventDefault();
        if (!currentDesc) break;
        const key = current.dataset.key;
        const record = this.getRecord(currentDesc.asmId);
        if (record && record.expanded.has(key)) {
          record.expanded.delete(key);
          this.render();
        } else if (currentDesc.parentKey) {
          const parentRow = rows.find(r => r.dataset.key === currentDesc.parentKey) || this.findRow(currentDesc.parentKey);
          if (parentRow) {
            this.selectKey(currentDesc.parentKey);
            parentRow.scrollIntoView({ block: 'nearest' });
          }
        }
        break;
      }
      case 'Enter': {
        event.preventDefault();
        this.activateRow(current, { toggle: true, addHistory: true });
        break;
      }
      case 'Home': {
        event.preventDefault();
        this.activateRow(rows[0]);
        break;
      }
      case 'End': {
        event.preventDefault();
        this.activateRow(rows[rows.length - 1]);
        break;
      }
      case ' ': {
        event.preventDefault();
        if (current) {
          const key = current.dataset.key;
          this.selectKey(key);
          this.toggleKey(key);
        }
        break;
      }
      default:
        break;
    }
  }
}
