// Photos — collection gallery and full viewer with zoom, rotate, slideshow and filmstrip.
import { G, appMeta } from '../data.js';
import * as VFS from '../vfs.js';
import { esc, fmtDateTimeShort, clamp } from '../util.js';
import { openContextMenuAt, showConfirm, showProperties, showToast } from '../ui.js';

export async function mountPhotos(ctx) {
  const root = ctx.root;
  ctx.setChromeClass('photos-window');
  const S = { currentId: null, zoom: 1, rotate: 0, slideshow: false, slideTimer: null };

  root.innerHTML = `<div class="photos-app">
    <header class="ph-header">
      <button type="button" class="ph-back" id="ph-back" aria-label="Back to collection"><span class="glyph">${G.back}</span></button>
      <div class="ph-title-wrap"><div class="ph-title" id="ph-title">Photos</div><div class="ph-sub" id="ph-sub"></div></div>
      <div class="ph-actions" id="ph-actions"></div>
    </header>
    <div class="ph-main" id="ph-main"></div>
    <div class="ph-filmstrip" id="ph-film"></div>
  </div>`;

  const titleEl = root.querySelector('#ph-title');
  const subEl = root.querySelector('#ph-sub');
  const actionsEl = root.querySelector('#ph-actions');
  const mainEl = root.querySelector('#ph-main');
  const filmEl = root.querySelector('#ph-film');
  const backBtn = root.querySelector('#ph-back');

  function images() {
    return VFS.getFilesOfKind(n => n.kind === 'image' && !!VFS.getImageSrc(n))
      .sort((a, b) => (b.modifiedAt || 0) - (a.modifiedAt || 0));
  }
  function current() { return S.currentId ? VFS.getNode(S.currentId) : null; }

  function stopSlideshow() {
    S.slideshow = false;
    if (S.slideTimer) { clearInterval(S.slideTimer); S.slideTimer = null; }
  }
  function startSlideshow() {
    const list = images();
    if (list.length < 2) { showToast({ title: 'Slideshow', body: 'Add more pictures to start a slideshow.' }); return; }
    S.slideshow = true;
    S.slideTimer = setInterval(() => step(1), 3000);
    render();
  }
  function step(dir) {
    const list = images();
    if (!list.length) return;
    const idx = list.findIndex(n => n.id === S.currentId);
    const next = list[(idx + dir + list.length) % list.length];
    openImage(next.id);
  }
  function openImage(id) {
    const node = VFS.getNode(id);
    if (!node) return;
    S.currentId = id; S.zoom = 1; S.rotate = 0;
    render();
  }
  function goCollection() {
    stopSlideshow();
    S.currentId = null;
    render();
  }
  function render() {
    const node = current();
    if (node) renderViewer(node); else renderGallery();
  }

  function renderGallery() {
    const list = images();
    backBtn.style.display = 'none';
    titleEl.textContent = 'Photos';
    subEl.textContent = list.length ? `${list.length} item${list.length === 1 ? '' : 's'} · Collection` : 'Collection';
    actionsEl.innerHTML = `<button type="button" class="ph-btn" data-ph="refresh" title="Refresh"><span class="glyph">${G.refresh}</span></button>`;
    filmEl.style.display = 'none';
    filmEl.innerHTML = '';
    if (!list.length) {
      mainEl.innerHTML = `<div class="ph-empty"><img src="assets/icons/applications-photos.png" width="84" height="84" alt=""><div class="ph-empty-title">No photos yet</div><div class="ph-empty-sub">Pictures you save in Paint or add to the Pictures folder will appear here.</div><button type="button" class="btn primary" data-ph="open-paint">Open Paint</button></div>`;
      ctx.setTitle('Photos');
      return;
    }
    mainEl.innerHTML = `<div class="ph-gallery">${list.map(n => `<button type="button" class="ph-card" data-photo="${esc(n.id)}">
      <span class="ph-card-img"><img src="${esc(VFS.getImageSrc(n))}" alt="${esc(n.name)}" draggable="false"></span>
      <span class="ph-card-meta"><span class="ph-card-name">${esc(n.name)}</span><span class="ph-card-date">${esc(fmtDateTimeShort(n.modifiedAt))}</span></span>
    </button>`).join('')}</div>`;
    ctx.setTitle('Photos');
  }

  function renderViewer(node) {
    const list = images();
    const idx = list.findIndex(n => n.id === node.id);
    const src = VFS.getImageSrc(node);
    backBtn.style.display = '';
    titleEl.textContent = node.name;
    subEl.textContent = `${idx + 1} of ${list.length} · ${fmtDateTimeShort(node.modifiedAt)}`;
    actionsEl.innerHTML = `
      <button type="button" class="ph-btn ${node.favorite ? 'active' : ''}" data-ph="fav" title="${node.favorite ? 'Remove from favorites' : 'Add to favorites'}"><span class="glyph">${node.favorite ? G.starFill : G.star}</span></button>
      <button type="button" class="ph-btn" data-ph="edit" title="Edit with Paint"><span class="glyph">${G.brush}</span></button>
      <button type="button" class="ph-btn" data-ph="info" title="File info"><span class="glyph">${G.info}</span></button>
      <button type="button" class="ph-btn" data-ph="delete" title="Delete"><span class="glyph">${G.delete}</span></button>
      <button type="button" class="ph-btn" data-ph="more" title="More"><span class="glyph">${G.more}</span></button>`;
    mainEl.innerHTML = `<div class="ph-viewer">
      <button type="button" class="ph-nav prev" data-ph="prev" aria-label="Previous" ${list.length < 2 ? 'disabled' : ''}><span class="glyph">${G.chevronLeft}</span></button>
      <div class="ph-stage"><img class="ph-image" id="ph-image" src="${esc(src)}" alt="${esc(node.name)}" draggable="false" style="transform:scale(${S.zoom}) rotate(${S.rotate}deg)"></div>
      <button type="button" class="ph-nav next" data-ph="next" aria-label="Next" ${list.length < 2 ? 'disabled' : ''}><span class="glyph">${G.chevronRight}</span></button>
      <div class="ph-toolbar">
        <button type="button" class="ph-tool" data-ph="zoom-out" title="Zoom out"><span class="glyph">${G.zoomOut}</span></button>
        <span class="ph-zoom-label">${Math.round(S.zoom * 100)}%</span>
        <button type="button" class="ph-tool" data-ph="zoom-in" title="Zoom in"><span class="glyph">${G.zoomIn}</span></button>
        <span class="ph-tool-sep"></span>
        <button type="button" class="ph-tool" data-ph="rotate" title="Rotate"><span class="glyph">${G.rotate}</span></button>
        <button type="button" class="ph-tool" data-ph="slideshow" title="Slideshow"><span class="glyph">${S.slideshow ? G.pause : G.play}</span></button>
        <button type="button" class="ph-tool" data-ph="fullscreen" title="Full screen"><span class="glyph">${G.maximize}</span></button>
      </div>
    </div>`;
    filmEl.style.display = '';
    filmEl.innerHTML = list.map(n => `<button type="button" class="ph-thumb ${n.id === node.id ? 'active' : ''}" data-photo="${esc(n.id)}" title="${esc(n.name)}"><img src="${esc(VFS.getImageSrc(n))}" alt="" draggable="false"></button>`).join('');
    const activeThumb = filmEl.querySelector('.ph-thumb.active');
    if (activeThumb) activeThumb.scrollIntoView({ block: 'nearest', inline: 'center' });
    ctx.setTitle(`${node.name} - Photos`);
  }

  function applyTransform() {
    const img = root.querySelector('#ph-image');
    if (img) img.style.transform = `scale(${S.zoom}) rotate(${S.rotate}deg)`;
    const lbl = root.querySelector('.ph-zoom-label');
    if (lbl) lbl.textContent = `${Math.round(S.zoom * 100)}%`;
  }
  function zoomBy(delta) {
    S.zoom = clamp(+(S.zoom + delta).toFixed(2), 0.25, 4);
    applyTransform();
  }
  async function deleteCurrent() {
    const node = current();
    if (!node) return;
    const list = images();
    const idx = list.findIndex(n => n.id === node.id);
    await VFS.deleteNodes([node.id]);
    showToast({ title: 'Deleted', body: `${node.name} was moved to the Recycle Bin.`, icon: appMeta('photos').icon });
    const rest = images();
    if (!rest.length) goCollection();
    else openImage(rest[Math.min(idx, rest.length - 1)].id);
  }
  function openMore(anchor) {
    const node = current();
    if (!node) return;
    openContextMenuAt([
      { label: S.slideshow ? 'Stop slideshow' : 'Start slideshow', glyph: S.slideshow ? G.pause : G.play, action: () => { if (S.slideshow) { stopSlideshow(); render(); } else startSlideshow(); } },
      { label: 'Set as desktop background', glyph: G.display, action: () => showToast({ title: 'Background', body: 'Custom picture backgrounds are not supported in this demo. Choose a wallpaper in Settings.' }) },
      { label: 'Open in Paint', glyph: G.brush, action: () => ctx.openApp('paint', { fileId: node.id }) },
      { sep: true },
      { label: 'Copy', glyph: G.copy, action: () => { VFS.setClipboard('copy', [node.id]); showToast({ title: 'Copied', body: 'Picture copied to the clipboard.' }); } },
      { label: 'Properties', glyph: G.info, action: () => showProperties(node) },
    ], anchor, { minWidth: 240 });
  }

  root.addEventListener('click', async e => {
    const t = e.target;
    const photo = t.closest('[data-photo]');
    if (photo) { openImage(photo.dataset.photo); return; }
    if (t.closest('#ph-back')) { goCollection(); return; }
    const btn = t.closest('[data-ph]');
    if (!btn) return;
    const act = btn.dataset.ph;
    const node = current();
    switch (act) {
      case 'refresh': render(); break;
      case 'open-paint': ctx.openApp('paint'); break;
      case 'prev': stopSlideshow(); step(-1); break;
      case 'next': stopSlideshow(); step(1); break;
      case 'zoom-in': zoomBy(0.25); break;
      case 'zoom-out': zoomBy(-0.25); break;
      case 'rotate': S.rotate = (S.rotate + 90) % 360; applyTransform(); break;
      case 'slideshow': if (S.slideshow) { stopSlideshow(); render(); } else startSlideshow(); break;
      case 'fullscreen': {
        const el = root.closest('.window') || root;
        try { if (document.fullscreenElement) await document.exitFullscreen(); else await el.requestFullscreen(); } catch (_) { showToast({ title: 'Full screen', body: 'Full screen is not available in this browser.' }); }
        break;
      }
      case 'fav': if (node) { await VFS.toggleFavorite(node.id); render(); } break;
      case 'edit': if (node) ctx.openApp('paint', { fileId: node.id }); break;
      case 'info': if (node) showProperties(node); break;
      case 'delete': await deleteCurrent(); break;
      case 'more': openMore(btn); break;
      default: break;
    }
  });

  root.addEventListener('dblclick', e => {
    if (e.target.closest('#ph-image')) {
      if (S.zoom === 1) { S.zoom = 2; applyTransform(); } else { S.zoom = 1; applyTransform(); }
    }
  });

  const onKey = e => {
    if (!ctx.isActive()) return;
    if (e.target.closest('input, textarea')) return;
    if (!current()) return;
    if (e.key === 'ArrowLeft') { stopSlideshow(); step(-1); e.preventDefault(); }
    else if (e.key === 'ArrowRight') { stopSlideshow(); step(1); e.preventDefault(); }
    else if (e.key === 'Escape') { if (S.slideshow) { stopSlideshow(); render(); } else goCollection(); }
    else if (e.key === '+' || e.key === '=') { zoomBy(0.25); e.preventDefault(); }
    else if (e.key === '-') { zoomBy(-0.25); e.preventDefault(); }
  };
  window.addEventListener('keydown', onKey);

  const offFs = VFS.onFsChange(() => {
    if (S.currentId) {
      const n = VFS.getNode(S.currentId);
      if (!n || VFS.isEffectivelyDeleted(S.currentId)) {
        const list = images();
        if (list.length) S.currentId = list[0].id; else { S.currentId = null; stopSlideshow(); }
      }
    }
    render();
  });

  if (ctx.args?.fileId) openImage(ctx.args.fileId); else render();

  return {
    onArgs(args) { if (args?.fileId) openImage(args.fileId); },
    onClose() { stopSlideshow(); window.removeEventListener('keydown', onKey); offFs(); },
  };
}
