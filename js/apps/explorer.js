// File Explorer — Home, folders, This PC, Gallery, Recycle Bin and live search.
import { G, appMeta } from '../data.js';
import { state as appState } from '../state.js';
import * as VFS from '../vfs.js';
import {
  esc, formatBytes, fmtDateTimeShort, fmtDateTime, clamp, debounce, stripExt, extOf,
} from '../util.js';
import {
  glyph, openContextMenu, openContextMenuAt, closeContextMenus, showAlert, showConfirm, showProperties,
  showToast, requestOpenNode, showDialog,
} from '../ui.js';

const QUICK = [
  ['Desktop', 'folders-desktop'], ['Downloads', 'folders-downloads'], ['Documents', 'folders-documents'],
  ['Pictures', 'folders-pictures'], ['Music', 'folders-music'], ['Videos', 'folders-videos'],
];

export async function mountExplorer(ctx) {
  const root = ctx.root;
  ctx.setChromeClass('explorer-window');
  const S = {
    view: 'home', folderId: null, history: [], histIndex: -1,
    selected: new Set(), anchorId: null, sortBy: 'name', sortDir: 'asc',
    viewMode: 'details', filterKind: 'all', searchQuery: '', searchScopeId: null, searchScopeEntry: null,
    renamingId: null, homeTab: 'recent', detailsPane: false, quickCollapsed: false,
    dragIds: [],
  };
  let searchDebounce = null;

  root.innerHTML = `<div class="explorer">
    <div class="exp-tabbar">
      <div class="exp-tab active" id="exp-tab">
        <span class="exp-tab-icon" id="exp-tab-icon"></span>
        <span class="exp-tab-title" id="exp-tab-title">Home</span>
        <button type="button" class="exp-tab-close" data-cmd="close-window" title="Close tab" aria-label="Close tab"><span class="glyph">${G.closeSmall}</span></button>
      </div>
      <button type="button" class="exp-newtab" data-cmd="new-tab" title="New tab" aria-label="New tab"><span class="glyph">${G.add}</span></button>
    </div>
    <div class="exp-navbar">
      <div class="exp-navbtns">
        <button type="button" class="exp-navbtn" id="exp-back" data-navbtn="back" title="Back" aria-label="Back"><span class="glyph">${G.back}</span></button>
        <button type="button" class="exp-navbtn" id="exp-forward" data-navbtn="forward" title="Forward" aria-label="Forward"><span class="glyph">${G.forward}</span></button>
        <button type="button" class="exp-navbtn" id="exp-up" data-navbtn="up" title="Up" aria-label="Up"><span class="glyph">${G.up}</span></button>
        <button type="button" class="exp-navbtn" data-navbtn="refresh" title="Refresh" aria-label="Refresh"><span class="glyph">${G.refresh}</span></button>
      </div>
      <div class="exp-address" id="exp-address" aria-label="Address bar"></div>
      <div class="exp-searchbox"><input id="exp-search" type="text" placeholder="Search Home" spellcheck="false" autocomplete="off" aria-label="Search"><span class="glyph">${G.search}</span></div>
    </div>
    <div class="exp-cmdbar" id="exp-cmdbar"></div>
    <div class="exp-main">
      <aside class="exp-sidebar" id="exp-sidebar"></aside>
      <div class="exp-content-wrap">
        <div class="exp-content" id="exp-content"></div>
        <aside class="exp-details-pane" id="exp-details"></aside>
      </div>
    </div>
    <div class="exp-statusbar"><span id="exp-status-left"></span><div class="exp-status-right" id="exp-status-right"></div></div>
  </div>`;

  const $id = id => root.querySelector('#' + id);
  const contentEl = $id('exp-content');
  const sidebarEl = $id('exp-sidebar');
  const addressEl = $id('exp-address');
  const cmdEl = $id('exp-cmdbar');
  const searchEl = $id('exp-search');
  const detailsEl = $id('exp-details');

  // ------------------------------------------------------------------ helpers
  function currentEntry() {
    return { type: S.view, folderId: S.folderId, query: S.searchQuery, scopeId: S.searchScopeId, scopeEntry: S.searchScopeEntry };
  }
  function entryKey(e) { return JSON.stringify(e || {}); }
  function scopeIdForEntry(entry) {
    if (!entry) return VFS.homeId();
    if (entry.type === 'folder') return entry.folderId;
    if (entry.type === 'thispc') return 'C:';
    if (entry.type === 'recycle') return null;
    if (entry.type === 'search') return entry.scopeId || VFS.homeId();
    return VFS.homeId();
  }
  function titleForEntry(entry = currentEntry()) {
    if (entry.type === 'home') return 'Home';
    if (entry.type === 'gallery') return 'Gallery';
    if (entry.type === 'onedrive') return 'OneDrive';
    if (entry.type === 'thispc') return 'This PC';
    if (entry.type === 'recycle') return 'Recycle Bin';
    if (entry.type === 'search') return 'Search Results';
    const n = VFS.getNode(entry.folderId);
    return n ? n.name : 'File Explorer';
  }
  function searchPlaceholder() {
    if (S.view === 'search' && S.searchScopeEntry) return 'Search ' + titleForEntry(S.searchScopeEntry);
    if (S.view === 'folder') { const n = VFS.getNode(S.folderId); return 'Search ' + (n ? n.name : ''); }
    return 'Search ' + titleForEntry();
  }
  function selectedNodes() { return [...S.selected].map(id => VFS.getNode(id)).filter(Boolean); }
  function selectedModifiable() { return selectedNodes().filter(n => !n.system); }

  function filterByKind(items) {
    if (S.filterKind === 'all') return items;
    if (S.filterKind === 'folders') return items.filter(n => n.type === 'folder');
    if (S.filterKind === 'images') return items.filter(n => n.type === 'file' && n.kind === 'image');
    if (S.filterKind === 'documents') return items.filter(n => n.type === 'file' && ['text', 'word', 'excel', 'powerpoint', 'onenote'].includes(n.kind));
    return items;
  }

  function getDisplayedItems() {
    if (S.view === 'folder') {
      const items = filterByKind(VFS.children(S.folderId));
      return VFS.sortNodes(items, S.sortBy, S.sortDir);
    }
    if (S.view === 'search') {
      const q = S.searchQuery.trim();
      if (!q) return [];
      let items;
      if (S.searchScopeEntry?.type === 'recycle') {
        items = VFS.recycleItems().filter(n => n.name.toLowerCase().includes(q.toLowerCase()));
      } else {
        const owner = VFS.currentOwner();
        items = VFS.searchNodes(q, S.searchScopeId || VFS.homeId(), { filesOnly: false, limit: 80 })
          .filter(n => (n.owner === owner || n.owner === '*') && !(n.type === 'folder' && n.system));
      }
      items = filterByKind(items);
      return VFS.sortNodes(items, S.sortBy === 'deleted' ? 'name' : S.sortBy, S.sortDir);
    }
    if (S.view === 'recycle') {
      let items = filterByKind(VFS.recycleItems());
      const by = S.sortBy === 'deleted' ? 'modified' : S.sortBy;
      if (S.sortBy === 'deleted') items = items.slice().sort((a, b) => S.sortDir === 'desc' ? (b.deletedAt || 0) - (a.deletedAt || 0) : (a.deletedAt || 0) - (b.deletedAt || 0));
      else items = VFS.sortNodes(items, by, S.sortDir);
      return items;
    }
    return [];
  }

  // ------------------------------------------------------------------ navigation
  function normalizeEntry(entry) {
    if (!entry) return { type: 'home' };
    if (entry.type === 'folder') {
      const n = VFS.getNode(entry.folderId);
      if (!n || n.type !== 'folder' || VFS.isEffectivelyDeleted(n.id)) return { type: 'home' };
    }
    return entry;
  }
  function applyEntry(entry) {
    S.view = entry.type;
    S.folderId = entry.type === 'folder' ? entry.folderId : null;
    S.searchQuery = entry.type === 'search' ? (entry.query || '') : '';
    S.searchScopeId = entry.type === 'search' ? entry.scopeId : null;
    S.searchScopeEntry = entry.type === 'search' ? entry.scopeEntry : null;
    S.selected.clear(); S.anchorId = null; S.renamingId = null; S.filterKind = 'all';
    if (entry.type === 'folder') {
      const n = VFS.getNode(entry.folderId);
      S.viewMode = n && n.special === 'Pictures' ? 'icons' : 'details';
      S.sortBy = 'name'; S.sortDir = 'asc';
    } else if (entry.type === 'recycle') {
      S.sortBy = 'deleted'; S.sortDir = 'desc'; S.viewMode = 'details';
    } else if (entry.type === 'search') {
      S.viewMode = 'details';
    }
    if (searchEl) searchEl.value = S.searchQuery || '';
    renderAll(true);
  }
  function navigate(entry, { push = true } = {}) {
    const target = normalizeEntry(entry);
    if (push) {
      const cur = S.history[S.histIndex];
      if (!cur || entryKey(cur) !== entryKey(target)) {
        S.history = S.history.slice(0, S.histIndex + 1);
        S.history.push(target);
        S.histIndex = S.history.length - 1;
      }
    }
    applyEntry(target);
  }
  function goBack() { if (S.histIndex > 0) { S.histIndex--; applyEntry(S.history[S.histIndex]); } }
  function goForward() { if (S.histIndex < S.history.length - 1) { S.histIndex++; applyEntry(S.history[S.histIndex]); } }
  function goUp() {
    if (S.view === 'folder') {
      const n = VFS.getNode(S.folderId);
      if (!n) return;
      if (n.id === 'C:') { navigate({ type: 'thispc' }); return; }
      const parent = n.parentId ? VFS.getNode(n.parentId) : null;
      if (parent && parent.type === 'folder') navigate({ type: 'folder', folderId: parent.id });
      else navigate({ type: 'thispc' });
    } else if (S.view === 'search' && S.searchScopeEntry) {
      navigate(S.searchScopeEntry, { push: false });
    } else if (['gallery', 'onedrive', 'recycle'].includes(S.view)) {
      navigate({ type: 'home' });
    }
  }
  function refresh() {
    const sc = contentEl.scrollTop;
    renderAll(false);
    contentEl.scrollTop = sc;
  }

  // ------------------------------------------------------------------ rendering
  function renderTab() {
    const title = titleForEntry();
    $id('exp-tab-title').textContent = title;
    let iconHtml;
    if (S.view === 'folder') { const n = VFS.getNode(S.folderId); iconHtml = `<img src="${esc(VFS.iconFor(n))}" width="16" height="16" alt="">`; }
    else if (S.view === 'home') iconHtml = `<span class="glyph exp-home-glyph">${G.home}</span>`;
    else if (S.view === 'thispc') iconHtml = `<img src="assets/icons/devices-monitors-monitor.png" width="16" height="16" alt="">`;
    else if (S.view === 'recycle') iconHtml = `<img src="assets/icons/objects-recyclebinempty.png" width="16" height="16" alt="">`;
    else if (S.view === 'search') iconHtml = `<span class="glyph">${G.search}</span>`;
    else if (S.view === 'gallery') iconHtml = `<span class="glyph">${G.gallery}</span>`;
    else iconHtml = `<img src="assets/icons/folders-onedrive.png" width="16" height="16" alt="">`;
    $id('exp-tab-icon').innerHTML = iconHtml;
    ctx.setTitle(title);
  }

  function renderNavButtons() {
    $id('exp-back').disabled = S.histIndex <= 0;
    $id('exp-forward').disabled = S.histIndex >= S.history.length - 1;
    const up = $id('exp-up');
    up.disabled = S.view === 'home' || S.view === 'thispc' || S.view === 'recycle' || (S.view === 'folder' && S.folderId === 'C:');
  }

  function renderAddress() {
    let html = '';
    if (S.view === 'folder') {
      const chain = [];
      let cur = VFS.getNode(S.folderId);
      let guard = 0;
      while (cur && guard++ < 50) { chain.unshift(cur); if (cur.id === 'C:') break; cur = cur.parentId ? VFS.getNode(cur.parentId) : null; }
      html += `<button type="button" class="exp-crumb" data-crumb-view="thispc"><img src="assets/icons/devices-monitors-monitor.png" width="16" height="16" alt=""><span>This PC</span></button>`;
      for (const n of chain) {
        html += `<span class="exp-crumb-sep glyph">${G.chevronRight}</span>`;
        const icon = n.id === 'C:' ? `<img src="assets/icons/devices-drives-drive.png" width="16" height="16" alt="">` : `<img src="${esc(VFS.iconFor(n))}" width="16" height="16" alt="">`;
        html += `<button type="button" class="exp-crumb" data-crumb-id="${esc(n.id)}">${icon}<span>${esc(n.name)}</span></button>`;
      }
    } else if (S.view === 'search') {
      const scope = S.searchScopeEntry ? titleForEntry(S.searchScopeEntry) : 'Home';
      html += `<span class="exp-crumb static"><span class="glyph">${G.search}</span><span>Search results in ${esc(scope)}</span></span>`;
    } else if (S.view === 'home') {
      html += `<span class="exp-crumb static"><span class="glyph exp-home-glyph">${G.home}</span><span>Home</span></span><span class="exp-crumb-sep glyph">${G.chevronRight}</span>`;
    } else if (S.view === 'thispc') {
      html += `<span class="exp-crumb static"><img src="assets/icons/devices-monitors-monitor.png" width="16" height="16" alt=""><span>This PC</span></span>`;
    } else if (S.view === 'recycle') {
      html += `<span class="exp-crumb static"><img src="assets/icons/objects-recyclebinempty.png" width="16" height="16" alt=""><span>Recycle Bin</span></span>`;
    } else if (S.view === 'gallery') {
      html += `<span class="exp-crumb static"><span class="glyph">${G.gallery}</span><span>Gallery</span></span>`;
    } else if (S.view === 'onedrive') {
      html += `<span class="exp-crumb static"><img src="assets/icons/folders-onedrive.png" width="16" height="16" alt=""><span>OneDrive</span></span>`;
    }
    addressEl.innerHTML = html;
  }

  function renderSidebar() {
    const activeSpecial = S.view === 'folder' ? (VFS.getNode(S.folderId)?.special || null) : null;
    const item = (nav, iconHtml, label, extra = '') => `<button type="button" class="exp-side-item ${extra}" data-nav="${nav}">${iconHtml}<span class="exp-side-label">${esc(label)}</span></button>`;
    const folderItem = (special, icon, label) => {
      const active = activeSpecial === special;
      return `<button type="button" class="exp-side-item ${active ? 'active' : ''}" data-nav="special:${special}"><img src="assets/icons/${icon}.png" width="18" height="18" alt=""><span class="exp-side-label">${esc(label)}</span><span class="exp-side-pin glyph">${G.pin}</span></button>`;
    };
    sidebarEl.innerHTML = `
      <div class="exp-side-group">
        ${item('home', `<span class="glyph exp-side-glyph">${G.home}</span>`, 'Home', S.view === 'home' ? 'active' : '')}
        ${item('gallery', `<span class="glyph exp-side-glyph">${G.gallery}</span>`, 'Gallery', S.view === 'gallery' ? 'active' : '')}
        ${item('onedrive', `<img src="assets/icons/folders-onedrive.png" width="18" height="18" alt=""><span class="exp-side-chev glyph">${G.chevronRight}</span>`, 'OneDrive', S.view === 'onedrive' ? 'active' : '')}
      </div>
      <div class="exp-side-sep"></div>
      <div class="exp-side-group">
        ${QUICK.map(([name, icon]) => folderItem(name, icon, name)).join('')}
      </div>
      <div class="exp-side-sep"></div>
      <div class="exp-side-group">
        ${item('thispc', `<span class="exp-side-chev glyph">${G.chevronRight}</span><img src="assets/icons/devices-monitors-monitor.png" width="18" height="18" alt="">`, 'This PC', (S.view === 'thispc' || (S.view === 'folder' && S.folderId === 'C:')) ? 'active' : '')}
        ${item('network', `<span class="exp-side-chev glyph">${G.chevronRight}</span><img src="assets/icons/folders-network.png" width="18" height="18" alt="">`, 'Network')}
      </div>`;
  }

  function renderCommandBar() {
    if (S.view === 'recycle') {
      const count = VFS.recycleCount();
      const sel = selectedNodes();
      cmdEl.innerHTML = `<div class="exp-cmd-group">
          <button type="button" class="exp-cmd" data-cmd="empty-recycle" ${count ? '' : 'disabled'}><span class="glyph">${G.delete}</span><span>Empty Recycle Bin</span></button>
          <button type="button" class="exp-cmd" data-cmd="restore-all" ${count ? '' : 'disabled'}><span class="glyph">${G.refresh}</span><span>Restore all items</span></button>
          <span class="exp-cmd-sep"></span>
          <button type="button" class="exp-cmd icon-only" data-cmd="properties" title="Properties" ${sel.length === 1 ? '' : 'disabled'}><span class="glyph">${G.info}</span></button>
        </div>
        <div class="exp-cmd-group exp-cmd-right"><button type="button" class="exp-cmd ${S.detailsPane ? 'active' : ''}" data-cmd="details"><span class="glyph">${G.sidebar}</span><span>Details</span></button></div>`;
      return;
    }
    const sel = selectedNodes();
    const mod = selectedModifiable();
    const hasSel = sel.length > 0;
    const canModify = mod.length > 0;
    const singleMod = sel.length === 1 && !sel[0].system;
    const clip = VFS.getClipboard();
    const canPaste = S.view === 'folder' && !!clip.mode && clip.ids.length > 0;
    const canNew = S.view === 'folder';
    const dis = b => b ? '' : 'disabled';
    cmdEl.innerHTML = `<div class="exp-cmd-group">
        <button type="button" class="exp-cmd" data-cmd="new" ${dis(canNew)}><span class="glyph">${G.add}</span><span>New</span><span class="glyph exp-caret">${G.chevronDown}</span></button>
        <span class="exp-cmd-sep"></span>
        <button type="button" class="exp-cmd icon-only" data-cmd="cut" title="Cut" ${dis(canModify)}><span class="glyph">${G.cut}</span></button>
        <button type="button" class="exp-cmd icon-only" data-cmd="copy" title="Copy" ${dis(canModify)}><span class="glyph">${G.copy}</span></button>
        <button type="button" class="exp-cmd icon-only" data-cmd="paste" title="Paste" ${dis(canPaste)}><span class="glyph">${G.paste}</span></button>
        <button type="button" class="exp-cmd icon-only" data-cmd="rename" title="Rename" ${dis(singleMod)}><span class="glyph">${G.rename}</span></button>
        <button type="button" class="exp-cmd icon-only" data-cmd="share" title="Share" ${dis(hasSel)}><span class="glyph">${G.share}</span></button>
        <button type="button" class="exp-cmd icon-only" data-cmd="delete" title="Delete" ${dis(canModify)}><span class="glyph">${G.delete}</span></button>
        <span class="exp-cmd-sep"></span>
        <button type="button" class="exp-cmd" data-cmd="sort"><span class="glyph">${G.sort}</span><span>Sort</span><span class="glyph exp-caret">${G.chevronDown}</span></button>
        <button type="button" class="exp-cmd" data-cmd="view"><span class="glyph">${G.views}</span><span>View</span><span class="glyph exp-caret">${G.chevronDown}</span></button>
        <button type="button" class="exp-cmd" data-cmd="filter"><span class="glyph">${G.filter}</span><span>Filter</span><span class="glyph exp-caret">${G.chevronDown}</span></button>
        <button type="button" class="exp-cmd icon-only" data-cmd="more" title="See more"><span class="glyph">${G.more}</span></button>
      </div>
      <div class="exp-cmd-group exp-cmd-right"><button type="button" class="exp-cmd ${S.detailsPane ? 'active' : ''}" data-cmd="details"><span class="glyph">${G.sidebar}</span><span>Details</span></button></div>`;
  }

  function iconHtmlFor(node, size = 20, thumbClass = '') {
    if (node.type === 'file' && node.kind === 'image' && VFS.getImageSrc(node)) {
      return `<img class="exp-thumb ${thumbClass}" src="${esc(VFS.getImageSrc(node))}" width="${size}" height="${size}" alt="" draggable="false">`;
    }
    return `<img src="${esc(VFS.iconFor(node))}" width="${size}" height="${size}" alt="" draggable="false">`;
  }

  function emptyState(iconHtml, title, sub = '', actionHtml = '') {
    return `<div class="exp-empty"><div class="exp-empty-art">${iconHtml}</div><div class="exp-empty-title">${esc(title)}</div>${sub ? `<div class="exp-empty-sub">${esc(sub)}</div>` : ''}${actionHtml}</div>`;
  }

  function homeEmptyArt() {
    return `<div class="home-illus"><span class="illus-paper back"></span><span class="illus-paper front"></span><span class="illus-clock glyph">${G.recent}</span></div>`;
  }

  function renderHome() {
    const cards = QUICK.map(([name, icon]) => {
      const node = VFS.getSpecial(name);
      return `<button type="button" class="exp-quick-card" data-quick="${name}">
        <img src="assets/icons/${icon}.png" width="48" height="48" alt="" draggable="false">
        <span class="exp-quick-meta"><span class="exp-quick-name">${esc(name)}</span><span class="exp-quick-sub">Stored locally</span><span class="exp-pin glyph">${G.pin}</span></span>
      </button>`;
    }).join('');
    let tabContent = '';
    if (S.homeTab === 'recent') {
      const recents = VFS.getRecentFiles(8);
      if (recents.length) {
        tabContent = `<div class="exp-recent-list">${recents.map(n => `<button type="button" class="exp-recent-row" data-recent-id="${esc(n.id)}">${iconHtmlFor(n, 32)}<span class="exp-recent-meta"><span class="exp-recent-name">${esc(n.name)}</span><span class="exp-recent-loc">${esc(VFS.pathOf(VFS.getNode(n.parentId) || n))}</span></span><span class="exp-recent-date">${esc(fmtDateTimeShort(n.modifiedAt))}</span></button>`).join('')}</div>`;
      } else {
        tabContent = `<div class="exp-empty home-empty">${homeEmptyArt()}<div class="exp-empty-title">Your recent activity will show here</div><div class="exp-empty-sub">You’ll get quick access to your recently used files here.</div></div>`;
      }
    } else if (S.homeTab === 'favorites') {
      const favs = VFS.getFavoriteFiles();
      tabContent = favs.length
        ? `<div class="exp-recent-list">${favs.map(n => `<button type="button" class="exp-recent-row" data-recent-id="${esc(n.id)}">${iconHtmlFor(n, 32)}<span class="exp-recent-meta"><span class="exp-recent-name">${esc(n.name)}</span><span class="exp-recent-loc">${esc(VFS.pathOf(VFS.getNode(n.parentId) || n))}</span></span><span class="exp-recent-date">${esc(fmtDateTimeShort(n.modifiedAt))}</span></button>`).join('')}</div>`
        : `<div class="exp-empty home-empty">${homeEmptyArt()}<div class="exp-empty-title">Your favorites will show here</div><div class="exp-empty-sub">Right-click a file and choose “Add to favorites” to pin it here.</div></div>`;
    } else {
      tabContent = `<div class="exp-empty home-empty">${homeEmptyArt()}<div class="exp-empty-title">Nothing shared yet</div><div class="exp-empty-sub">Files you share with other people will show up here.</div></div>`;
    }
    return `<div class="exp-home">
      <div class="exp-home-section">
        <button type="button" class="exp-section-toggle" data-home-toggle="quick"><span class="glyph">${S.quickCollapsed ? G.chevronRight : G.chevronDown}</span><span>Quick access</span></button>
        ${S.quickCollapsed ? '' : `<div class="exp-quick-grid">${cards}</div>`}
      </div>
      <div class="exp-home-section exp-home-recent">
        <button type="button" class="exp-section-toggle" data-home-toggle="recent"><span class="glyph">${G.chevronDown}</span><span class="sr-only"></span></button>
        <div class="exp-home-tabs">
          <button type="button" class="exp-pill ${S.homeTab === 'recent' ? 'active' : ''}" data-home-tab="recent"><span class="glyph">${G.recent}</span>Recent</button>
          <button type="button" class="exp-pill ${S.homeTab === 'favorites' ? 'active' : ''}" data-home-tab="favorites"><span class="glyph">${G.star}</span>Favorites</button>
          <button type="button" class="exp-pill ${S.homeTab === 'shared' ? 'active' : ''}" data-home-tab="shared"><span class="glyph">${G.people}</span>Shared</button>
        </div>
        ${tabContent}
      </div>
    </div>`;
  }

  function renderGallery() {
    const images = VFS.getFilesOfKind(n => n.kind === 'image').filter(n => VFS.getImageSrc(n));
    if (!images.length) return emptyState(`<span class="glyph">${G.gallery}</span>`, 'No pictures yet', 'Save a painting in Paint or add images to Pictures to see them here.');
    return `<div class="exp-gallery"><div class="exp-gallery-head">Gallery <span>${images.length} item${images.length === 1 ? '' : 's'}</span></div><div class="exp-gallery-grid">${images.map(n => `<button type="button" class="exp-gallery-item" data-gallery-id="${esc(n.id)}"><img src="${esc(VFS.getImageSrc(n))}" alt="${esc(n.name)}" draggable="false"><span>${esc(n.name)}</span></button>`).join('')}</div></div>`;
  }

  function renderOneDrive() {
    return `<div class="exp-onedrive"><img src="assets/icons/folders-onedrive.png" width="72" height="72" alt=""><div class="exp-onedrive-title">OneDrive</div><div class="exp-onedrive-sub">Your personal files are stored locally on this PC and kept in sync.</div><div class="exp-onedrive-actions"><button type="button" class="btn primary" data-empty-action="documents">Open Documents</button><button type="button" class="btn" data-empty-action="pictures">Open Pictures</button></div></div>`;
  }

  function renderThisPC() {
    const folderCards = QUICK.map(([name, icon]) => `<button type="button" class="exp-pc-card" data-quick="${name}"><img src="assets/icons/${icon}.png" width="44" height="44" alt=""><span><span class="exp-pc-name">${esc(name)}</span><span class="exp-pc-sub">${esc(VFS.pathOf(VFS.getSpecial(name) || { id: '', name }))}</span></span></button>`).join('');
    const drive = VFS.getNode('C:');
    const total = drive?.total || 512 * 1024 ** 3, free = drive?.free || 326 * 1024 ** 3;
    const usedPct = clamp(100 - (free / total * 100), 0, 100);
    return `<div class="exp-thispc">
      <div class="exp-group-title"><span class="glyph">${G.chevronDown}</span>Folders</div>
      <div class="exp-pc-grid">${folderCards}</div>
      <div class="exp-group-title"><span class="glyph">${G.chevronDown}</span>Devices and drives</div>
      <div class="exp-drive-list">
        <button type="button" class="exp-drive-card" data-open-drive="C:">
          <img src="assets/icons/devices-drives-drive.png" width="48" height="48" alt="">
          <span class="exp-drive-meta"><span class="exp-drive-name">Local Disk (C:)</span><span class="exp-drive-bar"><span style="width:${usedPct.toFixed(1)}%"></span></span><span class="exp-drive-sub">${formatBytes(free)} free of ${formatBytes(total)}</span></span>
        </button>
      </div>
    </div>`;
  }

  function renderRecycle() {
    const items = getDisplayedItems();
    if (!items.length) {
      return emptyState(`<img src="assets/icons/objects-recyclebinempty.png" width="96" height="96" alt="">`, 'Recycle Bin is empty', 'Deleted files and folders will appear here so you can restore them.');
    }
    return renderDetails(items, 'recycle');
  }

  function renderDetails(items, mode) {
    const arrow = key => S.sortBy === key ? `<span class="exp-sort-arrow glyph">${S.sortDir === 'asc' ? G.chevronUp : G.chevronDown}</span>` : '';
    const cols = mode === 'recycle'
      ? [['name', 'Name'], ['deleted', 'Original location'], ['deleted', 'Date deleted'], ['size', 'Size']]
      : [['name', 'Name'], ['modified', 'Date modified'], ['type', 'Type'], ['size', 'Size']];
    const head = mode === 'recycle'
      ? `<div class="exp-col-head"><button type="button" class="exp-col exp-col-name" data-sort="name">Name${arrow('name')}</button><button type="button" class="exp-col" data-sort="name">Original location</button><button type="button" class="exp-col" data-sort="deleted">Date deleted${arrow('deleted')}</button><button type="button" class="exp-col exp-col-size" data-sort="size">Size${arrow('size')}</button></div>`
      : `<div class="exp-col-head"><button type="button" class="exp-col exp-col-name" data-sort="name">Name${arrow('name')}</button><button type="button" class="exp-col" data-sort="modified">Date modified${arrow('modified')}</button><button type="button" class="exp-col" data-sort="type">Type${arrow('type')}</button><button type="button" class="exp-col exp-col-size" data-sort="size">Size${arrow('size')}</button></div>`;
    const rows = items.map(n => {
      const selected = S.selected.has(n.id);
      const isRenaming = S.renamingId === n.id;
      const nameHtml = isRenaming
        ? `<input class="exp-rename-input" type="text" value="${esc(n.name)}" spellcheck="false" autocomplete="off" aria-label="Rename">`
        : `<span class="exp-name-text">${esc(n.name)}</span>`;
      const parent = n.parentId ? VFS.getNode(n.parentId) : null;
      const originalLoc = mode === 'recycle' ? (parent ? VFS.pathOf(parent) : 'This PC') : '';
      const date = mode === 'recycle' ? fmtDateTime(n.deletedAt) : fmtDateTimeShort(n.modifiedAt);
      const size = n.type === 'folder' ? '' : formatBytes(VFS.nodeSize(n));
      return `<div class="exp-row ${selected ? 'selected' : ''} ${n.type === 'folder' ? 'is-folder' : ''}" data-id="${esc(n.id)}" data-folder="${n.type === 'folder' ? '1' : '0'}" draggable="${n.system ? 'false' : 'true'}" role="option" aria-selected="${selected}">
        <div class="exp-cell exp-name-cell"><span class="exp-icon-wrap">${iconHtmlFor(n, 20)}</span>${nameHtml}</div>
        ${mode === 'recycle'
          ? `<div class="exp-cell exp-muted">${esc(originalLoc)}</div><div class="exp-cell exp-muted">${esc(date)}</div><div class="exp-cell exp-size">${esc(size)}</div>`
          : `<div class="exp-cell exp-muted">${esc(date)}</div><div class="exp-cell exp-muted">${esc(VFS.getTypeName(n))}</div><div class="exp-cell exp-size">${esc(size)}</div>`}
      </div>`;
    }).join('');
    return `<div class="exp-details" role="listbox" aria-label="Files">${head}<div class="exp-rows">${rows}</div></div>`;
  }

  function renderIcons(items) {
    const tiles = items.map(n => {
      const selected = S.selected.has(n.id);
      const isRenaming = S.renamingId === n.id;
      const isImage = n.type === 'file' && n.kind === 'image' && VFS.getImageSrc(n);
      const art = isImage
        ? `<img class="exp-tile-thumb" src="${esc(VFS.getImageSrc(n))}" alt="" draggable="false">`
        : `<img src="${esc(VFS.iconFor(n))}" width="64" height="64" alt="" draggable="false">`;
      return `<button type="button" class="exp-tile ${selected ? 'selected' : ''}" data-id="${esc(n.id)}" data-folder="${n.type === 'folder' ? '1' : '0'}" draggable="${n.system ? 'false' : 'true'}" role="option" aria-selected="${selected}">
        <span class="exp-tile-art">${art}</span>
        ${isRenaming ? `<input class="exp-rename-input tile-input" type="text" value="${esc(n.name)}" spellcheck="false" autocomplete="off" aria-label="Rename">` : `<span class="exp-tile-label">${esc(n.name)}</span>`}
      </button>`;
    }).join('');
    return `<div class="exp-grid" role="listbox" aria-label="Files">${tiles}</div>`;
  }

  function renderFolder() {
    const folder = VFS.getNode(S.folderId);
    if (!folder) return emptyState(`<span class="glyph">${G.warning}</span>`, 'This folder is not available');
    const items = getDisplayedItems();
    if (!items.length) {
      const filtered = S.filterKind !== 'all';
      return emptyState(`<img src="assets/icons/folders-folder.png" width="80" height="80" alt="">`, filtered ? 'No items match the current filter' : 'This folder is empty', filtered ? 'Try a different filter from the Filter menu.' : 'Drag files here or use New to create something.');
    }
    return S.viewMode === 'icons' ? renderIcons(items) : renderDetails(items, 'folder');
  }

  function renderSearch() {
    const items = getDisplayedItems();
    if (!S.searchQuery.trim()) return emptyState(`<span class="glyph">${G.search}</span>`, 'Type in the search box to find files', 'Search looks at names and contents in the current location.');
    if (!items.length) return emptyState(`<span class="glyph">${G.search}</span>`, `No items match your search for “${S.searchQuery.trim()}”`, 'Check the spelling or try searching in a different location.');
    return renderDetails(items, 'folder');
  }

  function renderDetailsPane() {
    if (!S.detailsPane) { detailsEl.classList.remove('show'); detailsEl.innerHTML = ''; return; }
    detailsEl.classList.add('show');
    const sel = selectedNodes();
    const node = sel.length === 1 ? sel[0] : (S.view === 'folder' ? VFS.getNode(S.folderId) : null);
    if (!node) {
      detailsEl.innerHTML = `<div class="exp-details-head">Details</div><div class="exp-details-empty">Select a file to see its details.</div>`;
      return;
    }
    const isImage = node.type === 'file' && node.kind === 'image' && VFS.getImageSrc(node);
    detailsEl.innerHTML = `<div class="exp-details-head">Details</div>
      ${isImage ? `<img class="exp-details-preview" src="${esc(VFS.getImageSrc(node))}" alt="">` : `<img class="exp-details-icon" src="${esc(VFS.iconFor(node))}" width="64" height="64" alt="">`}
      <div class="exp-details-name">${esc(node.name)}</div>
      <div class="exp-details-type">${esc(VFS.getTypeName(node))}</div>
      <div class="exp-details-rows">
        <div><span>Location</span><b>${esc(node.id === 'C:' ? 'This PC' : VFS.pathOf(VFS.getNode(node.parentId) || node))}</b></div>
        <div><span>Size</span><b>${esc(formatBytes(VFS.nodeSize(node)))}</b></div>
        <div><span>Modified</span><b>${esc(fmtDateTime(node.modifiedAt))}</b></div>
        <div><span>Created</span><b>${esc(fmtDateTime(node.createdAt))}</b></div>
      </div>
      <div class="exp-details-actions"><button type="button" class="btn primary" data-details-open="${esc(node.id)}">Open</button><button type="button" class="btn" data-details-props="${esc(node.id)}">Properties</button></div>`;
  }

  function renderContent(resetScroll = false) {
    const prevScroll = contentEl.scrollTop;
    let html = '';
    if (S.view === 'home') html = renderHome();
    else if (S.view === 'gallery') html = renderGallery();
    else if (S.view === 'onedrive') html = renderOneDrive();
    else if (S.view === 'thispc') html = renderThisPC();
    else if (S.view === 'recycle') html = renderRecycle();
    else if (S.view === 'search') html = renderSearch();
    else html = renderFolder();
    contentEl.innerHTML = html;
    contentEl.classList.toggle('view-home', S.view === 'home');
    contentEl.classList.toggle('view-icons', S.viewMode === 'icons' && S.view === 'folder');
    contentEl.scrollTop = resetScroll ? 0 : prevScroll;
    renderDetailsPane();
    if (S.renamingId) focusRenameInput();
  }

  function focusRenameInput() {
    const inp = contentEl.querySelector('.exp-rename-input');
    if (!inp) return;
    const id = S.renamingId;
    const node = VFS.getNode(id);
    const dot = inp.value.lastIndexOf('.');
    try { inp.focus({ preventScroll: true }); inp.setSelectionRange(0, dot > 0 ? dot : inp.value.length); } catch (_) {}
    let finished = false;
    const finish = async commit => {
      if (finished) return; finished = true;
      if (S.renamingId !== id) return;
      S.renamingId = null;
      const val = inp.value.trim();
      if (commit && node && val && val !== node.name) {
        const res = await VFS.renameNode(id, val);
        if (!res.ok) await showAlert({ title: 'Rename', message: 'The item could not be renamed.', detail: res.error });
      }
      renderAll(false);
    };
    inp.addEventListener('keydown', ev => {
      ev.stopPropagation();
      if (ev.key === 'Enter') { ev.preventDefault(); finish(true); }
      else if (ev.key === 'Escape') { ev.preventDefault(); finish(false); }
    });
    inp.addEventListener('blur', () => finish(true));
    inp.addEventListener('pointerdown', ev => ev.stopPropagation());
    inp.addEventListener('dblclick', ev => ev.stopPropagation());
  }

  function updateStatus() {
    const left = $id('exp-status-left');
    const right = $id('exp-status-right');
    let count = 0;
    if (S.view === 'home') count = QUICK.length;
    else if (S.view === 'thispc') count = QUICK.length + 1;
    else if (S.view === 'gallery') count = VFS.getFilesOfKind(n => n.kind === 'image' && VFS.getImageSrc(n)).length;
    else if (S.view === 'onedrive') count = 0;
    else count = getDisplayedItems().length;
    const sel = selectedNodes();
    if (sel.length) {
      const size = sel.reduce((a, n) => a + VFS.nodeSize(n), 0);
      left.textContent = `${sel.length} item${sel.length === 1 ? '' : 's'} selected${size ? ' ' + formatBytes(size) : ''}`;
    } else {
      left.textContent = `${count} item${count === 1 ? '' : 's'}`;
    }
    right.innerHTML = `<button type="button" class="exp-viewbtn ${S.viewMode === 'details' ? 'active' : ''}" data-set-view="details" title="Details view" aria-label="Details view"><span class="glyph">${G.list}</span></button><button type="button" class="exp-viewbtn ${S.viewMode === 'icons' ? 'active' : ''}" data-set-view="icons" title="Large icons" aria-label="Large icons"><span class="glyph">${G.views}</span></button>`;
  }

  function renderAll(resetScroll = false) {
    renderTab();
    renderNavButtons();
    renderAddress();
    renderSidebar();
    renderCommandBar();
    renderContent(resetScroll);
    updateStatus();
    if (searchEl) { searchEl.placeholder = searchPlaceholder(); if (S.view !== 'search' && document.activeElement !== searchEl) searchEl.value = ''; }
  }

  function updateSelectionUi() {
    contentEl.querySelectorAll('[data-id]').forEach(el => {
      const id = el.dataset.id;
      el.classList.toggle('selected', S.selected.has(id));
      el.setAttribute('aria-selected', String(S.selected.has(id)));
    });
    renderCommandBar();
    updateStatus();
    renderDetailsPane();
  }

  // ------------------------------------------------------------------ actions
  function openItem(id) {
    const node = VFS.getNode(id);
    if (!node) return;
    if (S.view === 'recycle') { showProperties(node); return; }
    if (node.type === 'folder') { navigate({ type: 'folder', folderId: node.id }); return; }
    requestOpenNode(node.id);
  }
  function selectItem(id, e) {
    const items = getDisplayedItems();
    const ids = items.map(n => n.id);
    if (e && (e.ctrlKey || e.metaKey)) {
      if (S.selected.has(id)) S.selected.delete(id); else S.selected.add(id);
      S.anchorId = id;
    } else if (e && e.shiftKey && S.anchorId && ids.includes(S.anchorId)) {
      const a = ids.indexOf(S.anchorId), b = ids.indexOf(id);
      const [lo, hi] = a < b ? [a, b] : [b, a];
      S.selected = new Set(ids.slice(lo, hi + 1));
    } else {
      S.selected = new Set([id]);
      S.anchorId = id;
    }
    updateSelectionUi();
  }
  function startRename(id) {
    const node = VFS.getNode(id);
    if (!node || node.system) return;
    S.renamingId = id;
    renderContent(false);
  }
  async function createNew(kind) {
    if (S.view !== 'folder') return;
    let node;
    if (kind === 'folder') node = await VFS.createFolder(S.folderId, 'New folder');
    else node = await VFS.createTextFile(S.folderId, 'New Text Document.txt', '');
    S.selected = new Set([node.id]);
    startRename(node.id);
  }
  async function doDelete() {
    const sel = selectedNodes();
    if (!sel.length) return;
    if (S.view === 'recycle') {
      const ok = await showConfirm({ title: 'Delete File', message: `Are you sure you want to permanently delete ${sel.length === 1 ? `“${sel[0].name}”` : `these ${sel.length} items`}?`, confirmText: 'Yes', cancelText: 'No', danger: true });
      if (!ok) return;
      await VFS.deletePermanently(sel.map(n => n.id));
    } else {
      const ids = sel.filter(n => !n.system).map(n => n.id);
      if (!ids.length) return;
      await VFS.deleteNodes(ids);
    }
    S.selected.clear();
    updateSelectionUi();
  }
  async function doPaste() {
    if (S.view !== 'folder') return;
    const res = await VFS.pasteInto(S.folderId);
    if (res.error) { await showAlert({ title: 'Paste', message: res.error }); return; }
    if (res.pasted && res.pasted.length) {
      S.selected = new Set(res.pasted.map(n => n.id));
      updateSelectionUi();
    }
  }
  function doCopy(cut = false) {
    const ids = selectedModifiable().map(n => n.id);
    if (!ids.length) return;
    VFS.setClipboard(cut ? 'cut' : 'copy', ids);
    updateSelectionUi();
  }
  function selectAll() {
    const ids = getDisplayedItems().map(n => n.id);
    S.selected = new Set(ids);
    updateSelectionUi();
  }
  function invertSelection() {
    const ids = getDisplayedItems().map(n => n.id);
    S.selected = new Set(ids.filter(id => !S.selected.has(id)));
    updateSelectionUi();
  }

  function openSortMenu(anchor) {
    const items = [
      { label: 'Name', checked: S.sortBy === 'name', action: () => { S.sortBy = 'name'; renderContent(false); renderCommandBar(); updateStatus(); } },
      { label: 'Date modified', checked: S.sortBy === 'modified', action: () => { S.sortBy = 'modified'; renderContent(false); renderCommandBar(); updateStatus(); } },
      { label: 'Type', checked: S.sortBy === 'type', action: () => { S.sortBy = 'type'; renderContent(false); renderCommandBar(); updateStatus(); } },
      { label: 'Size', checked: S.sortBy === 'size', action: () => { S.sortBy = 'size'; renderContent(false); renderCommandBar(); updateStatus(); } },
      { sep: true },
      { label: 'Ascending', checked: S.sortDir === 'asc', action: () => { S.sortDir = 'asc'; renderContent(false); renderCommandBar(); updateStatus(); } },
      { label: 'Descending', checked: S.sortDir === 'desc', action: () => { S.sortDir = 'desc'; renderContent(false); renderCommandBar(); updateStatus(); } },
    ];
    openContextMenuAt(items, anchor, { minWidth: 200 });
  }
  function openViewMenu(anchor) {
    openContextMenuAt([
      { label: 'Large icons', glyph: G.views, checked: S.viewMode === 'icons', action: () => { S.viewMode = 'icons'; renderContent(false); renderCommandBar(); updateStatus(); } },
      { label: 'Details', glyph: G.list, checked: S.viewMode === 'details', action: () => { S.viewMode = 'details'; renderContent(false); renderCommandBar(); updateStatus(); } },
    ], anchor, { minWidth: 190 });
  }
  function openFilterMenu(anchor) {
    const set = k => { S.filterKind = k; renderContent(false); renderCommandBar(); updateStatus(); };
    openContextMenuAt([
      { label: 'All files', checked: S.filterKind === 'all', action: () => set('all') },
      { label: 'Documents', checked: S.filterKind === 'documents', action: () => set('documents') },
      { label: 'Images', checked: S.filterKind === 'images', action: () => set('images') },
      { label: 'Folders', checked: S.filterKind === 'folders', action: () => set('folders') },
    ], anchor, { minWidth: 190 });
  }
  function openNewMenu(anchor) {
    openContextMenuAt([
      { label: 'Folder', glyph: G.folder, action: () => createNew('folder') },
      { label: 'Text Document', glyph: G.file, action: () => createNew('text') },
      { sep: true },
      { label: 'New window', glyph: G.add, action: () => ctx.openApp('explorer', { view: 'home' }, { forceNew: true }) },
    ], anchor, { minWidth: 200 });
  }
  function openMoreMenu(anchor) {
    const sel = selectedNodes();
    openContextMenuAt([
      { label: 'Select all', shortcut: 'Ctrl+A', action: selectAll },
      { label: 'Invert selection', action: invertSelection },
      { label: 'Refresh', glyph: G.refresh, action: refresh },
      { sep: true },
      { label: 'Properties', glyph: G.info, disabled: sel.length !== 1, action: () => sel[0] && showProperties(sel[0]) },
      { label: 'Open in Terminal', glyph: G.list, disabled: S.view !== 'folder', action: () => ctx.openApp('terminal', { cwd: S.folderId }) },
    ], anchor, { minWidth: 220 });
  }

  function handleCommand(cmd, btn, e) {
    switch (cmd) {
      case 'close-window': ctx.close(); break;
      case 'new-tab': ctx.openApp('explorer', { view: 'home' }, { forceNew: true }); break;
      case 'new': openNewMenu(btn); break;
      case 'cut': doCopy(true); break;
      case 'copy': doCopy(false); break;
      case 'paste': doPaste(); break;
      case 'rename': { const sel = selectedNodes(); if (sel.length === 1) startRename(sel[0].id); break; }
      case 'share': showToast({ title: 'Share', body: 'Sharing is not available for local files in this demo.' }); break;
      case 'delete': doDelete(); break;
      case 'sort': openSortMenu(btn); break;
      case 'view': openViewMenu(btn); break;
      case 'filter': openFilterMenu(btn); break;
      case 'more': openMoreMenu(btn); break;
      case 'details': S.detailsPane = !S.detailsPane; renderCommandBar(); renderDetailsPane(); break;
      case 'empty-recycle': {
        const count = VFS.recycleCount();
        if (!count) break;
        showConfirm({ title: 'Delete Multiple Items', message: `Are you sure you want to permanently delete these ${count} items?`, confirmText: 'Yes', cancelText: 'No', danger: true }).then(async ok => {
          if (ok) { await VFS.emptyRecycleBin(); S.selected.clear(); updateSelectionUi(); }
        });
        break;
      }
      case 'restore-all': {
        const ids = VFS.recycleItems().map(n => n.id);
        if (ids.length) VFS.restoreNodes(ids).then(() => { S.selected.clear(); updateSelectionUi(); });
        break;
      }
      case 'properties': {
        const sel = selectedNodes();
        if (sel.length === 1) showProperties(sel[0]);
        else if (S.view === 'folder') showProperties(VFS.getNode(S.folderId));
        break;
      }
      default: break;
    }
  }

  // ------------------------------------------------------------------ context menus
  function itemMenu(node, x, y) {
    if (S.view === 'recycle') {
      openContextMenu([
        { label: 'Restore', glyph: G.refresh, action: async () => { await VFS.restoreNodes([node.id]); S.selected.delete(node.id); updateSelectionUi(); } },
        { label: 'Delete permanently', glyph: G.delete, danger: true, action: async () => {
          const ok = await showConfirm({ title: 'Delete File', message: `Are you sure you want to permanently delete “${node.name}”?`, confirmText: 'Yes', cancelText: 'No', danger: true });
          if (ok) { await VFS.deletePermanently([node.id]); S.selected.delete(node.id); updateSelectionUi(); }
        } },
        { sep: true },
        { label: 'Properties', glyph: G.info, action: () => showProperties(node) },
      ], x, y, { minWidth: 220 });
      return;
    }
    const sys = !!node.system;
    const iconBar = [
      { glyph: G.cut, label: 'Cut', disabled: sys, action: () => VFS.setClipboard('cut', [node.id]) },
      { glyph: G.copy, label: 'Copy', disabled: sys, action: () => VFS.setClipboard('copy', [node.id]) },
      { glyph: G.rename, label: 'Rename', disabled: sys, action: () => startRename(node.id) },
      { glyph: G.share, label: 'Share', action: () => showToast({ title: 'Share', body: 'Sharing is not available for local files in this demo.' }) },
      { glyph: G.delete, label: 'Delete', disabled: sys, action: () => { VFS.deleteNodes([node.id]); S.selected.delete(node.id); updateSelectionUi(); } },
    ];
    const openWith = [];
    if (node.type === 'file') {
      if (node.kind === 'text') openWith.push({ label: 'Notepad', icon: appMeta('notepad').icon, action: () => ctx.openApp('notepad', { fileId: node.id }) });
      if (node.kind === 'image') {
        openWith.push({ label: 'Photos', icon: appMeta('photos').icon, action: () => ctx.openApp('photos', { fileId: node.id }) });
        openWith.push({ label: 'Paint', icon: appMeta('paint').icon, action: () => ctx.openApp('paint', { fileId: node.id }) });
      }
      if (node.kind === 'word') openWith.push({ label: 'Word', icon: appMeta('word').icon, action: () => ctx.openApp('word', { fileId: node.id }) });
      if (node.kind === 'excel') openWith.push({ label: 'Excel', icon: appMeta('excel').icon, action: () => ctx.openApp('excel', { fileId: node.id }) });
      if (node.kind === 'powerpoint') openWith.push({ label: 'PowerPoint', icon: appMeta('powerpoint').icon, action: () => ctx.openApp('powerpoint', { fileId: node.id }) });
      if (node.kind === 'onenote') openWith.push({ label: 'OneNote', icon: appMeta('onenote').icon, action: () => ctx.openApp('onenote', { fileId: node.id }) });
      if (!openWith.length) openWith.push({ label: 'Notepad', icon: appMeta('notepad').icon, action: () => ctx.openApp('notepad', { fileId: node.id }) });
      openWith.push({ sep: true }, { label: 'Choose another app', glyph: G.link, action: () => showToast({ title: 'Open with', body: 'This file type is not associated with another app in this demo.' }) });
    }
    const items = [
      { label: 'Open', glyph: node.type === 'folder' ? G.folder : G.file, action: () => openItem(node.id) },
      ...(node.type === 'file' ? [{ label: 'Open with', glyph: G.openExternal, submenu: openWith }] : []),
      ...(S.view === 'search' ? [{ label: 'Open file location', glyph: G.folder, action: () => { const p = VFS.getNode(node.parentId); if (p) navigate({ type: 'folder', folderId: p.id }); } }] : []),
      { sep: true },
      { label: 'Cut', glyph: G.cut, shortcut: 'Ctrl+X', disabled: sys, action: () => VFS.setClipboard('cut', [node.id]) },
      { label: 'Copy', glyph: G.copy, shortcut: 'Ctrl+C', disabled: sys, action: () => VFS.setClipboard('copy', [node.id]) },
      { sep: true },
      { label: 'Rename', glyph: G.rename, shortcut: 'F2', disabled: sys, action: () => startRename(node.id) },
      { label: 'Delete', glyph: G.delete, shortcut: 'Del', disabled: sys, action: () => { VFS.deleteNodes([node.id]); S.selected.delete(node.id); updateSelectionUi(); } },
      { sep: true },
      { label: 'Properties', glyph: G.info, shortcut: 'Alt+Enter', action: () => showProperties(node) },
    ];
    openContextMenu(items, x, y, { iconBar, minWidth: 250 });
  }

  function backgroundMenu(x, y) {
    const clip = VFS.getClipboard();
    const canPaste = S.view === 'folder' && clip.mode && clip.ids.length;
    const items = [
      { label: 'View', glyph: G.views, submenu: [
        { label: 'Large icons', checked: S.viewMode === 'icons', action: () => { S.viewMode = 'icons'; renderContent(false); renderCommandBar(); updateStatus(); } },
        { label: 'Details', checked: S.viewMode === 'details', action: () => { S.viewMode = 'details'; renderContent(false); renderCommandBar(); updateStatus(); } },
      ] },
      { label: 'Sort by', glyph: G.sort, submenu: [
        { label: 'Name', checked: S.sortBy === 'name', action: () => { S.sortBy = 'name'; renderContent(false); renderCommandBar(); updateStatus(); } },
        { label: 'Date modified', checked: S.sortBy === 'modified', action: () => { S.sortBy = 'modified'; renderContent(false); renderCommandBar(); updateStatus(); } },
        { label: 'Type', checked: S.sortBy === 'type', action: () => { S.sortBy = 'type'; renderContent(false); renderCommandBar(); updateStatus(); } },
        { label: 'Size', checked: S.sortBy === 'size', action: () => { S.sortBy = 'size'; renderContent(false); renderCommandBar(); updateStatus(); } },
      ] },
      { label: 'Refresh', glyph: G.refresh, action: refresh },
      { sep: true },
      { label: 'Paste', glyph: G.paste, shortcut: 'Ctrl+V', disabled: !canPaste, action: doPaste },
      { sep: true },
      { label: 'New', glyph: G.add, disabled: S.view !== 'folder', submenu: [
        { label: 'Folder', glyph: G.folder, action: () => createNew('folder') },
        { label: 'Text Document', glyph: G.file, action: () => createNew('text') },
      ] },
      { sep: true },
      { label: 'Open in Terminal', glyph: G.list, disabled: S.view !== 'folder', action: () => ctx.openApp('terminal', { cwd: S.folderId }) },
      { label: 'Properties', glyph: G.info, disabled: S.view !== 'folder', action: () => showProperties(VFS.getNode(S.folderId)) },
    ];
    openContextMenu(items, x, y, { minWidth: 230 });
  }

  // ------------------------------------------------------------------ events
  root.addEventListener('click', e => {
    const t = e.target;
    const cmdBtn = t.closest('[data-cmd]');
    if (cmdBtn) { if (!cmdBtn.disabled) handleCommand(cmdBtn.dataset.cmd, cmdBtn, e); return; }
    const navBtn = t.closest('[data-navbtn]');
    if (navBtn) {
      if (navBtn.disabled) return;
      const a = navBtn.dataset.navbtn;
      if (a === 'back') goBack(); else if (a === 'forward') goForward(); else if (a === 'up') goUp(); else if (a === 'refresh') refresh();
      return;
    }
    const crumb = t.closest('[data-crumb-id], [data-crumb-view]');
    if (crumb) {
      if (crumb.dataset.crumbView === 'thispc') navigate({ type: 'thispc' });
      else navigate({ type: 'folder', folderId: crumb.dataset.crumbId });
      return;
    }
    const nav = t.closest('[data-nav]');
    if (nav) {
      const val = nav.dataset.nav;
      if (val === 'home') navigate({ type: 'home' });
      else if (val === 'gallery') navigate({ type: 'gallery' });
      else if (val === 'onedrive') navigate({ type: 'onedrive' });
      else if (val === 'thispc') navigate({ type: 'thispc' });
      else if (val === 'network') showToast({ title: 'Network', body: 'No other devices were found on this network.' });
      else if (val.startsWith('special:')) {
        const node = VFS.getSpecial(val.slice(8));
        if (node) navigate({ type: 'folder', folderId: node.id });
      }
      return;
    }
    const quick = t.closest('[data-quick]');
    if (quick) { const node = VFS.getSpecial(quick.dataset.quick); if (node) navigate({ type: 'folder', folderId: node.id }); return; }
    const drive = t.closest('[data-open-drive]');
    if (drive) { navigate({ type: 'folder', folderId: drive.dataset.openDrive }); return; }
    const homeTab = t.closest('[data-home-tab]');
    if (homeTab) { S.homeTab = homeTab.dataset.homeTab; renderContent(false); return; }
    const homeToggle = t.closest('[data-home-toggle]');
    if (homeToggle) { if (homeToggle.dataset.homeToggle === 'quick') { S.quickCollapsed = !S.quickCollapsed; renderContent(false); } return; }
    const recent = t.closest('[data-recent-id]');
    if (recent) { requestOpenNode(recent.dataset.recentId); return; }
    const galleryItem = t.closest('[data-gallery-id]');
    if (galleryItem) { requestOpenNode(galleryItem.dataset.galleryId); return; }
    const emptyAction = t.closest('[data-empty-action]');
    if (emptyAction) {
      const map = { documents: 'Documents', pictures: 'Pictures' };
      const node = VFS.getSpecial(map[emptyAction.dataset.emptyAction] || 'Documents');
      if (node) navigate({ type: 'folder', folderId: node.id });
      return;
    }
    const sortBtn = t.closest('[data-sort]');
    if (sortBtn) {
      const key = sortBtn.dataset.sort;
      if (S.sortBy === key) S.sortDir = S.sortDir === 'asc' ? 'desc' : 'asc';
      else { S.sortBy = key; S.sortDir = key === 'name' || key === 'type' ? 'asc' : 'desc'; }
      renderContent(false); renderCommandBar(); updateStatus(); return;
    }
    const setView = t.closest('[data-set-view]');
    if (setView) { S.viewMode = setView.dataset.setView; renderContent(false); renderCommandBar(); updateStatus(); return; }
    const dOpen = t.closest('[data-details-open]');
    if (dOpen) { openItem(dOpen.dataset.detailsOpen); return; }
    const dProps = t.closest('[data-details-props]');
    if (dProps) { const n = VFS.getNode(dProps.dataset.detailsProps); if (n) showProperties(n); return; }
    if (t.closest('.exp-rename-input')) return;
    const itemEl = t.closest('.exp-row[data-id], .exp-tile[data-id]');
    if (itemEl) { selectItem(itemEl.dataset.id, e); return; }
  });

  root.addEventListener('dblclick', e => {
    if (e.target.closest('.exp-rename-input')) return;
    const itemEl = e.target.closest('.exp-row[data-id], .exp-tile[data-id]');
    if (itemEl) { openItem(itemEl.dataset.id); }
  });

  root.addEventListener('contextmenu', e => {
    if (e.target.closest('input, textarea')) return;
    e.preventDefault();
    const itemEl = e.target.closest('.exp-row[data-id], .exp-tile[data-id]');
    if (itemEl) {
      const id = itemEl.dataset.id;
      if (!S.selected.has(id)) { S.selected = new Set([id]); S.anchorId = id; updateSelectionUi(); }
      const node = VFS.getNode(id);
      if (node) itemMenu(node, e.clientX, e.clientY);
      return;
    }
    const recent = e.target.closest('[data-recent-id]');
    if (recent) {
      const node = VFS.getNode(recent.dataset.recentId);
      if (node) openContextMenu([
        { label: 'Open', glyph: G.file, action: () => requestOpenNode(node.id) },
        { label: 'Open file location', glyph: G.folder, action: () => { const p = VFS.getNode(node.parentId); if (p) navigate({ type: 'folder', folderId: p.id }); } },
        { sep: true },
        { label: 'Properties', glyph: G.info, action: () => showProperties(node) },
      ], e.clientX, e.clientY, { minWidth: 210 });
      return;
    }
    const quick = e.target.closest('[data-quick]');
    if (quick) {
      const node = VFS.getSpecial(quick.dataset.quick);
      if (node) openContextMenu([
        { label: 'Open', glyph: G.folder, action: () => navigate({ type: 'folder', folderId: node.id }) },
        { label: 'Open in new window', glyph: G.add, action: () => ctx.openApp('explorer', { folderId: node.id }, { forceNew: true }) },
      ], e.clientX, e.clientY, { minWidth: 200 });
      return;
    }
    const side = e.target.closest('.exp-side-item');
    if (side) {
      const val = side.dataset.nav;
      openContextMenu([
        { label: 'Open', glyph: G.folder, action: () => side.click() },
        ...(val.startsWith('special:') ? [{ label: 'Open in new window', glyph: G.add, action: () => { const n = VFS.getSpecial(val.slice(8)); if (n) ctx.openApp('explorer', { folderId: n.id }, { forceNew: true }); } }] : []),
      ], e.clientX, e.clientY, { minWidth: 200 });
      return;
    }
    if (e.target.closest('.exp-cmdbar, .exp-navbar, .exp-tabbar')) return;
    backgroundMenu(e.clientX, e.clientY);
  });

  // Search box
  searchEl.addEventListener('input', () => {
    clearTimeout(searchDebounce);
    searchDebounce = setTimeout(() => {
      const q = searchEl.value.trim();
      if (!q) {
        if (S.view === 'search') {
          const back = S.searchScopeEntry || { type: 'home' };
          if (S.history[S.histIndex]?.type === 'search') {
            S.history.splice(S.histIndex, 1);
            S.histIndex = Math.max(0, S.histIndex - 1);
            if (!S.history.length) { S.history = [back]; S.histIndex = 0; }
          }
          applyEntry(back);
        }
        return;
      }
      if (S.view !== 'search') {
        const scopeEntry = currentEntry();
        const scopeId = scopeIdForEntry(scopeEntry);
        const entry = { type: 'search', query: q, scopeId, scopeEntry };
        S.history = S.history.slice(0, S.histIndex + 1);
        S.history.push(entry);
        S.histIndex = S.history.length - 1;
        S.view = 'search'; S.searchQuery = q; S.searchScopeId = scopeId; S.searchScopeEntry = scopeEntry;
        S.selected.clear(); S.renamingId = null; S.filterKind = 'all';
      } else {
        S.searchQuery = q;
        const cur = S.history[S.histIndex];
        if (cur && cur.type === 'search') cur.query = q;
      }
      renderTab(); renderNavButtons(); renderAddress(); renderSidebar(); renderCommandBar(); renderContent(true); updateStatus();
    }, 140);
  });
  searchEl.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      if (searchEl.value) { searchEl.value = ''; searchEl.dispatchEvent(new Event('input')); }
    } else if (e.key === 'Enter') {
      const first = contentEl.querySelector('.exp-row[data-id], .exp-tile[data-id]');
      if (first) { e.preventDefault(); openItem(first.dataset.id); }
    }
  });

  // Drag & drop
  root.addEventListener('dragstart', e => {
    const itemEl = e.target.closest('.exp-row[data-id], .exp-tile[data-id]');
    if (!itemEl) return;
    const id = itemEl.dataset.id;
    const node = VFS.getNode(id);
    if (!node || node.system) { e.preventDefault(); return; }
    S.dragIds = S.selected.has(id) ? [...S.selected].filter(x => { const n = VFS.getNode(x); return n && !n.system; }) : [id];
    try { e.dataTransfer.setData('text/plain', JSON.stringify(S.dragIds)); e.dataTransfer.effectAllowed = 'move'; } catch (_) {}
    itemEl.classList.add('dragging-item');
  });
  root.addEventListener('dragend', () => {
    S.dragIds = [];
    root.querySelectorAll('.dragging-item, .drop-target').forEach(el => el.classList.remove('dragging-item', 'drop-target'));
  });
  root.addEventListener('dragover', e => {
    const target = e.target.closest('.exp-row[data-folder="1"], .exp-tile[data-folder="1"]');
    if (!target || !S.dragIds.length) return;
    const id = target.dataset.id;
    if (S.dragIds.includes(id)) return;
    e.preventDefault();
    try { e.dataTransfer.dropEffect = 'move'; } catch (_) {}
    root.querySelectorAll('.drop-target').forEach(el => { if (el !== target) el.classList.remove('drop-target'); });
    target.classList.add('drop-target');
  });
  root.addEventListener('drop', async e => {
    const target = e.target.closest('.exp-row[data-folder="1"], .exp-tile[data-folder="1"]');
    root.querySelectorAll('.drop-target').forEach(el => el.classList.remove('drop-target'));
    if (!target) return;
    e.preventDefault();
    let ids = S.dragIds;
    if (!ids.length) { try { ids = JSON.parse(e.dataTransfer.getData('text/plain') || '[]'); } catch (_) { ids = []; } }
    if (!ids.length) return;
    const targetId = target.dataset.id;
    if (ids.includes(targetId)) return;
    const res = await VFS.moveNodes(ids, targetId);
    if (res.error) showAlert({ title: 'Move', message: res.error });
    S.dragIds = [];
  });

  // VFS updates from any window
  const offFs = VFS.onFsChange(() => {
    if (S.renamingId) return;
    if (S.view === 'folder') {
      const n = VFS.getNode(S.folderId);
      if (!n || VFS.isEffectivelyDeleted(n.id)) { navigate({ type: 'home' }, { push: false }); return; }
    }
    // Drop selected ids that no longer exist.
    for (const id of [...S.selected]) if (!VFS.getNode(id)) S.selected.delete(id);
    const sc = contentEl.scrollTop;
    renderAll(false);
    contentEl.scrollTop = sc;
  });

  // Initial navigation
  const startEntry = ctx.args?.folderId ? { type: 'folder', folderId: ctx.args.folderId }
    : ctx.args?.view ? { type: ctx.args.view }
    : { type: 'home' };
  navigate(startEntry);

  return {
    onArgs(args) {
      if (!args) return;
      if (args.folderId) navigate({ type: 'folder', folderId: args.folderId });
      else if (args.view) navigate({ type: args.view });
    },
    onClose() { offFs(); clearTimeout(searchDebounce); },
  };
}
