// Microsoft Store — browse apps, view details and simulate installs.
import { G, STORE_APPS, APPS, appMeta } from '../data.js';
import { state as appState, getKv, setKv } from '../state.js';
import { esc } from '../util.js';
import { showDialog, showToast } from '../ui.js';

const NAV = [
  { id: 'home', label: 'Home', glyph: G.home },
  { id: 'apps', label: 'Apps', glyph: G.bag },
  { id: 'gaming', label: 'Gaming', glyph: G.game },
  { id: 'movies', label: 'Movies & TV', glyph: G.video },
  { id: 'library', label: 'Library', glyph: G.library },
];

export async function mountStore(ctx) {
  const root = ctx.root;
  ctx.setChromeClass('store-window');
  const S = { page: 'home', query: '', installed: new Set(), installing: new Map() };
  const timers = new Set();
  const storeKey = 'store:installed:' + (appState.user?.username || 'guest');

  root.innerHTML = `<div class="store-app">
    <aside class="store-side">
      <div class="store-brand"><img src="assets/icons/applications-store3.png" width="24" height="24" alt=""><span>Microsoft Store</span></div>
      <nav class="store-nav" id="store-nav"></nav>
      <div class="store-side-foot"><button type="button" class="store-side-link" data-store="help"><span class="glyph">${G.info}</span>Help</button></div>
    </aside>
    <main class="store-main">
      <header class="store-head"><div class="store-search"><span class="glyph">${G.search}</span><input id="store-search" type="text" placeholder="Search apps, games, movies and more" spellcheck="false" autocomplete="off" aria-label="Search Store"></div><span class="avatar store-avatar" id="store-avatar"></span></header>
      <div class="store-content" id="store-content"></div>
    </main>
  </div>`;

  const navEl = root.querySelector('#store-nav');
  const contentEl = root.querySelector('#store-content');
  const searchEl = root.querySelector('#store-search');

  function renderNav() {
    navEl.innerHTML = NAV.map(n => `<button type="button" class="store-nav-item ${S.page === n.id ? 'active' : ''}" data-page="${n.id}"><span class="glyph">${n.glyph}</span><span>${n.label}</span>${n.id === 'library' && S.installed.size ? `<span class="store-badge">${S.installed.size}</span>` : ''}</button>`).join('');
  }
  function appCard(a) {
    const inst = S.installed.has(a.id);
    const busy = S.installing.has(a.id);
    return `<div class="store-card" data-app="${a.id}">
      <span class="store-card-icon" style="background:${a.bg}">${esc(a.glyph)}</span>
      <span class="store-card-name">${esc(a.name)}</span>
      <span class="store-card-cat">${esc(a.category)} · ★ ${a.rating}</span>
      <button type="button" class="btn ${inst ? '' : 'primary'} store-card-btn" data-install="${a.id}" ${busy ? 'disabled' : ''}>${busy ? 'Installing…' : inst ? 'Open' : a.price}</button>
    </div>`;
  }
  function builtinCard(id) {
    const a = appMeta(id);
    return `<div class="store-card" data-app="${id}">
      <img class="store-card-img" src="${esc(a.icon)}" width="56" height="56" alt="">
      <span class="store-card-name">${esc(a.name)}</span>
      <span class="store-card-cat">${esc(a.category)} · Installed</span>
      <button type="button" class="btn store-card-btn" data-open-builtin="${id}">Open</button>
    </div>`;
  }
  function filtered() {
    const q = S.query.trim().toLowerCase();
    if (!q) return STORE_APPS;
    return STORE_APPS.filter(a => (a.name + ' ' + a.category + ' ' + a.desc).toLowerCase().includes(q));
  }

  function renderHome() {
    const list = filtered();
    const featured = STORE_APPS[0];
    return `<div class="store-home">
      ${S.query.trim() ? '' : `<section class="store-hero"><div class="store-hero-text"><span class="store-hero-tag">Featured app</span><h1>${esc(featured.name)}</h1><p>${esc(featured.desc)}. Rated ${featured.rating} by thousands of people.</p><button type="button" class="btn primary" data-app-open="${featured.id}">View details</button></div><span class="store-hero-art" style="background:${featured.bg}">${esc(featured.glyph)}</span></section>`}
      <section class="store-section"><div class="store-section-head"><h2>${S.query.trim() ? `Results for “${esc(S.query.trim())}”` : 'Top free apps'}</h2><span>${list.length} item${list.length === 1 ? '' : 's'}</span></div>
        ${list.length ? `<div class="store-grid">${list.map(appCard).join('')}</div>` : `<div class="store-empty"><span class="glyph">${G.search}</span><div>No apps match your search.</div><button type="button" class="btn" data-store="clear-search">Clear search</button></div>`}
      </section>
      ${S.query.trim() ? '' : `<section class="store-section"><div class="store-section-head"><h2>Built-in Windows apps</h2><span>Included with Windows 11</span></div><div class="store-grid">${['edge', 'word', 'excel', 'powerpoint', 'outlook', 'onenote', 'photos', 'paint', 'notepad', 'calculator', 'clock', 'xbox'].map(builtinCard).join('')}</div></section>`}
    </div>`;
  }
  function renderApps() {
    const list = filtered();
    return `<div class="store-home"><section class="store-section"><div class="store-section-head"><h2>Apps</h2><span>${list.length} item${list.length === 1 ? '' : 's'}</span></div><div class="store-grid">${list.map(appCard).join('')}</div></section></div>`;
  }
  function renderGaming() {
    const games = STORE_APPS.filter(a => a.category === 'Games' || a.id === 'discord');
    return `<div class="store-home"><section class="store-section"><div class="store-section-head"><h2>Gaming</h2><span>Play and connect</span></div><div class="store-grid">${games.map(appCard).join('')}</div></section>
      <section class="store-section"><div class="store-section-head"><h2>Xbox Game Pass</h2></div><div class="store-banner"><img src="assets/icons/app-xbox.svg" width="56" height="56" alt=""><div><b>Hundreds of games with Xbox Game Pass</b><p>Play on PC, console and cloud. Open the Xbox app to see your games.</p></div><button type="button" class="btn primary" data-open-builtin="xbox">Open Xbox</button></div></section></div>`;
  }
  function renderMovies() {
    return `<div class="store-home"><section class="store-section"><div class="store-section-head"><h2>Movies & TV</h2><span>Rent or buy</span></div><div class="store-empty store-empty-tall"><span class="glyph">${G.video}</span><div>Movies & TV is not available in this offline demo.</div><div class="store-empty-sub">Your purchased movies and shows would appear here.</div></div></section></div>`;
  }
  function renderLibrary() {
    const list = STORE_APPS.filter(a => S.installed.has(a.id));
    return `<div class="store-home"><section class="store-section"><div class="store-section-head"><h2>Library</h2><span>${list.length} installed</span></div>
      ${list.length ? `<div class="store-grid">${list.map(appCard).join('')}</div>` : `<div class="store-empty store-empty-tall"><span class="glyph">${G.library}</span><div>Your library is empty</div><div class="store-empty-sub">Apps and games you install will appear here.</div><button type="button" class="btn primary" data-page="home">Browse apps</button></div>`}
    </section></div>`;
  }
  function renderContent() {
    if (S.page === 'apps') contentEl.innerHTML = renderApps();
    else if (S.page === 'gaming') contentEl.innerHTML = renderGaming();
    else if (S.page === 'movies') contentEl.innerHTML = renderMovies();
    else if (S.page === 'library') contentEl.innerHTML = renderLibrary();
    else contentEl.innerHTML = renderHome();
    contentEl.scrollTop = 0;
    renderNav();
    ctx.setTitle('Microsoft Store');
  }

  async function openDetails(id) {
    const a = STORE_APPS.find(x => x.id === id);
    if (!a) return;
    const inst = S.installed.has(a.id);
    const res = await showDialog({
      title: 'Microsoft Store', width: 520,
      body: `<div class="store-detail"><span class="store-detail-icon" style="background:${a.bg}">${esc(a.glyph)}</span><div class="store-detail-info"><div class="store-detail-name">${esc(a.name)}</div><div class="store-detail-meta">${esc(a.category)} · ★ ${a.rating} · ${esc(a.price)}</div><div class="store-detail-desc">${esc(a.desc)}</div><div class="store-detail-note">This app is a demo listing. Installing it adds it to your library but does not download real software.</div></div></div>`,
      buttons: [
        { label: 'Close', value: null },
        { label: inst ? 'Open' : 'Install', primary: true, value: inst ? 'open' : 'install' },
      ],
    });
    if (res === 'install') installApp(a.id);
    else if (res === 'open') openStoreApp(a.id);
  }
  function installApp(id) {
    if (S.installed.has(id) || S.installing.has(id)) return;
    const a = STORE_APPS.find(x => x.id === id);
    S.installing.set(id, 0);
    renderContent();
    const timer = setInterval(async () => {
      const pct = (S.installing.get(id) || 0) + 25;
      if (pct >= 100) {
        clearInterval(timer);
        timers.delete(timer);
        S.installing.delete(id);
        S.installed.add(id);
        await setKv(storeKey, [...S.installed]);
        renderContent();
        showToast({ title: 'Installed', body: `${a ? a.name : 'App'} was added to your library.`, icon: appMeta('store').icon });
      } else {
        S.installing.set(id, pct);
        renderContent();
      }
    }, 320);
    timers.add(timer);
  }
  function openStoreApp(id) {
    if (APPS[id]) { ctx.openApp(id); return; }
    const a = STORE_APPS.find(x => x.id === id);
    showToast({ title: a ? a.name : 'App', body: 'This demo app is not available to open. It is a Store listing only.' });
  }

  root.addEventListener('click', e => {
    const t = e.target;
    const page = t.closest('[data-page]');
    if (page) { S.page = page.dataset.page; renderContent(); return; }
    const inst = t.closest('[data-install]');
    if (inst) {
      const id = inst.dataset.install;
      if (S.installed.has(id)) openStoreApp(id); else installApp(id);
      return;
    }
    const builtin = t.closest('[data-open-builtin]');
    if (builtin) { ctx.openApp(builtin.dataset.openBuiltin); return; }
    const openDet = t.closest('[data-app-open]');
    if (openDet) { openDetails(openDet.dataset.appOpen); return; }
    const card = t.closest('.store-card');
    if (card && !t.closest('button')) { openDetails(card.dataset.app); return; }
    const act = t.closest('[data-store]');
    if (act) {
      const a = act.dataset.store;
      if (a === 'help') showToast({ title: 'Microsoft Store Help', body: 'Browse apps, open a listing and choose Install. Built-in apps open directly.' });
      else if (a === 'clear-search') { S.query = ''; searchEl.value = ''; renderContent(); }
    }
  });
  searchEl.addEventListener('input', () => {
    S.query = searchEl.value;
    if (S.page !== 'home' && S.page !== 'apps') S.page = 'home';
    renderContent();
  });

  const savedInstalled = await getKv(storeKey, []);
  if (Array.isArray(savedInstalled)) S.installed = new Set(savedInstalled);
  renderContent();

  return {
    onArgs(args) { if (args?.appId) openDetails(args.appId); },
    onClose() { for (const t of timers) clearInterval(t); timers.clear(); },
  };
}
