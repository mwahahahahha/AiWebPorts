// Microsoft Edge — tabbed browser shell with a built-in start page, search and local sites.
import { G, NEWS, appMeta } from '../data.js';
import { state as appState } from '../state.js';
import { esc, uid, initialsOf } from '../util.js';
import { openContextMenuAt, showToast } from '../ui.js';

const QUICK_LINKS = [
  { name: 'Microsoft', url: 'https://www.microsoft.com', color: '#0078d4', letter: 'M' },
  { name: 'Windows', url: 'https://www.microsoft.com/windows', color: '#0067b8', letter: 'W' },
  { name: 'Bing', url: 'https://www.bing.com', color: '#008373', letter: 'b' },
  { name: 'Wikipedia', url: 'https://en.wikipedia.org/wiki/Windows_11', color: '#333', letter: 'W' },
  { name: 'GitHub', url: 'https://github.com', color: '#24292f', letter: 'G' },
  { name: 'Outlook', url: 'app:outlook', color: '#0f6cbd', letter: 'O' },
  { name: 'Xbox', url: 'app:xbox', color: '#107c10', letter: 'X' },
  { name: 'Store', url: 'app:store', color: '#0078d4', letter: 'S' },
];

const SEARCH_INDEX = [
  { title: 'Windows 11 — Official site', url: 'https://www.microsoft.com/windows', snippet: 'Discover Windows 11, the latest version of Windows. See new features, system requirements, and how to get the update.' },
  { title: 'Windows 11 - Wikipedia', url: 'https://en.wikipedia.org/wiki/Windows_11', snippet: 'Windows 11 is the latest major release of Microsoft Windows, released on October 5, 2021. It brings a redesigned Start menu, Snap layouts and widgets.' },
  { title: 'Microsoft Copilot', url: 'https://www.microsoft.com/copilot', snippet: 'Microsoft Copilot is your AI companion. Get answers, create content and stay organized with AI.' },
  { title: 'Microsoft 365', url: 'https://www.microsoft.com/microsoft-365', snippet: 'Create, collaborate and share with Word, Excel, PowerPoint, Outlook and OneNote.' },
  { title: 'Microsoft Store', url: 'https://www.microsoft.com/store', snippet: 'Shop apps, games, devices and more at Microsoft Store. Free shipping and returns.' },
  { title: 'Xbox', url: 'https://www.xbox.com', snippet: 'Play hundreds of high-quality games with Xbox Game Pass. Play together with friends on console, PC and cloud.' },
  { title: 'GitHub', url: 'https://github.com', snippet: 'GitHub is where over 100 million developers shape the future of software, together.' },
];

function normalizeUrl(input) {
  let s = String(input || '').trim();
  if (!s) return 'about:start';
  if (s.startsWith('app:')) return s;
  if (/^(about|edge):/i.test(s)) return 'about:start';
  if (/^https?:\/\//i.test(s)) return s;
  const looksLikeUrl = /^[\w-]+(\.[\w-]+)+(\/.*)?$/.test(s) || /^localhost(:\d+)?/.test(s);
  if (looksLikeUrl) return 'https://' + s;
  return 'https://www.bing.com/search?q=' + encodeURIComponent(s);
}

function resolveView(url) {
  if (url === 'about:start') return { type: 'start', title: 'New tab' };
  if (url.startsWith('app:')) return { type: 'app', appId: url.slice(4), title: 'App' };
  let u;
  try { u = new URL(url); } catch (_) { return { type: 'error', title: 'Hmm… can’t reach this page', url }; }
  const host = u.hostname.replace(/^www\./, '').toLowerCase();
  if (host === 'bing.com' && u.pathname.startsWith('/search')) {
    const q = u.searchParams.get('q') || '';
    return { type: 'search', query: q, title: q ? `${q} - Search` : 'Bing' };
  }
  if (host === 'bing.com') return { type: 'page', page: 'bing', title: 'Bing' };
  if (host === 'microsoft.com' && u.pathname.toLowerCase().includes('windows')) return { type: 'page', page: 'windows', title: 'Windows 11 | Microsoft' };
  if (host === 'microsoft.com' && u.pathname.toLowerCase().includes('copilot')) return { type: 'page', page: 'copilot', title: 'Microsoft Copilot' };
  if (host === 'microsoft.com') return { type: 'page', page: 'microsoft', title: 'Microsoft — Official Site' };
  if (host === 'en.wikipedia.org' && u.pathname.toLowerCase().includes('windows_11')) return { type: 'page', page: 'wikipedia', title: 'Windows 11 - Wikipedia' };
  if (host === 'github.com') return { type: 'page', page: 'github', title: 'GitHub' };
  if (host === 'example.com') return { type: 'page', page: 'example', title: 'Example Domain' };
  return { type: 'error', title: 'Hmm… can’t reach this page', url };
}

export async function mountEdge(ctx) {
  const root = ctx.root;
  ctx.setChromeClass('edge-window');
  const S = { tabs: [], activeId: null, favorites: new Set() };

  root.innerHTML = `<div class="edge-app">
    <div class="edge-tabs" id="edge-tabs"></div>
    <div class="edge-toolbar">
      <div class="edge-navbtns">
        <button type="button" class="edge-navbtn" data-edge="back" title="Back" aria-label="Back"><span class="glyph">${G.back}</span></button>
        <button type="button" class="edge-navbtn" data-edge="forward" title="Forward" aria-label="Forward"><span class="glyph">${G.forward}</span></button>
        <button type="button" class="edge-navbtn" data-edge="refresh" title="Refresh" aria-label="Refresh"><span class="glyph">${G.refresh}</span></button>
        <button type="button" class="edge-navbtn" data-edge="home" title="Home" aria-label="Home"><span class="glyph">${G.home}</span></button>
      </div>
      <div class="edge-address-wrap"><span class="edge-lock glyph" id="edge-lock">${G.lock}</span><input class="edge-address" id="edge-address" type="text" spellcheck="false" autocomplete="off" aria-label="Address and search bar"></div>
      <div class="edge-tools">
        <button type="button" class="edge-toolbtn" data-edge="favorite" title="Add this page to favorites" aria-label="Favorites"><span class="glyph" id="edge-star">${G.star}</span></button>
        <button type="button" class="edge-toolbtn" data-edge="profile" title="Profile" aria-label="Profile"><span class="avatar edge-avatar" id="edge-avatar"></span></button>
        <button type="button" class="edge-toolbtn" data-edge="menu" title="Settings and more" aria-label="Menu"><span class="glyph">${G.more}</span></button>
      </div>
    </div>
    <div class="edge-content" id="edge-content"></div>
  </div>`;

  const tabsEl = root.querySelector('#edge-tabs');
  const addressEl = root.querySelector('#edge-address');
  const contentEl = root.querySelector('#edge-content');
  const lockEl = root.querySelector('#edge-lock');
  const starEl = root.querySelector('#edge-star');
  const avatarEl = root.querySelector('#edge-avatar');
  const active = () => S.tabs.find(t => t.id === S.activeId) || null;

  function makeTab(url = 'about:start') {
    const tab = { id: uid('edge'), url: 'about:start', title: 'New tab', view: { type: 'start' }, history: [], histIdx: -1 };
    applyUrl(tab, url, true);
    return tab;
  }
  function applyUrl(tab, url, push = true) {
    tab.url = url;
    tab.view = resolveView(url);
    tab.title = tab.view.title;
    if (push) {
      tab.history = tab.history.slice(0, tab.histIdx + 1);
      tab.history.push(url);
      tab.histIdx = tab.history.length - 1;
    }
  }
  function navigate(url, { push = true } = {}) {
    const tab = active();
    if (!tab) return;
    const norm = normalizeUrl(url);
    if (norm.startsWith('app:')) {
      const appId = norm.slice(4);
      if (appId === 'outlook' || appId === 'xbox' || appId === 'store') { ctx.openApp(appId); return; }
    }
    applyUrl(tab, norm, push);
    renderAll();
  }
  function newTab(url = 'about:start') {
    const tab = makeTab(url);
    S.tabs.push(tab);
    S.activeId = tab.id;
    renderAll();
    addressEl.focus(); addressEl.select();
  }
  function closeTab(id) {
    const idx = S.tabs.findIndex(t => t.id === id);
    if (idx < 0) return;
    S.tabs.splice(idx, 1);
    if (!S.tabs.length) { ctx.close(); return; }
    if (S.activeId === id) S.activeId = S.tabs[Math.min(idx, S.tabs.length - 1)].id;
    renderAll();
  }
  function switchTab(id) {
    S.activeId = id;
    renderAll();
  }
  function goBack() { const t = active(); if (t && t.histIdx > 0) { t.histIdx--; applyUrl(t, t.history[t.histIdx], false); renderAll(); } }
  function goForward() { const t = active(); if (t && t.histIdx < t.history.length - 1) { t.histIdx++; applyUrl(t, t.history[t.histIdx], false); renderAll(); } }
  function refresh() { const t = active(); if (t) { applyUrl(t, t.url, false); renderAll(); } }

  function renderTabs() {
    tabsEl.innerHTML = S.tabs.map(t => `<div class="edge-tab ${t.id === S.activeId ? 'active' : ''}" data-tab="${t.id}" title="${esc(t.title)}">
        <span class="edge-tab-favicon">${faviconFor(t)}</span>
        <span class="edge-tab-title">${esc(t.title)}</span>
        <button type="button" class="edge-tab-close" data-close-tab="${t.id}" title="Close tab" aria-label="Close tab"><span class="glyph">${G.closeSmall}</span></button>
      </div>`).join('') + `<button type="button" class="edge-newtab" data-edge="new-tab" title="New tab" aria-label="New tab"><span class="glyph">${G.add}</span></button>`;
  }
  function faviconFor(tab) {
    if (tab.view.type === 'start') return `<span class="glyph">${G.globe}</span>`;
    if (tab.view.type === 'search') return `<span class="edge-fav bing">b</span>`;
    if (tab.view.type === 'page' && tab.view.page === 'microsoft') return `<span class="edge-fav ms">M</span>`;
    if (tab.view.type === 'page' && tab.view.page === 'windows') return `<span class="edge-fav win">W</span>`;
    if (tab.view.type === 'page' && tab.view.page === 'github') return `<span class="edge-fav gh">G</span>`;
    if (tab.view.type === 'page' && tab.view.page === 'wikipedia') return `<span class="edge-fav wiki">W</span>`;
    return `<span class="glyph">${G.globe}</span>`;
  }

  function renderToolbar() {
    const tab = active();
    if (!tab) return;
    const isStart = tab.view.type === 'start';
    addressEl.value = isStart ? '' : tab.url;
    addressEl.placeholder = 'Search or enter web address';
    lockEl.innerHTML = isStart ? `<span class="glyph">${G.search}</span>` : (tab.url.startsWith('https://') ? `<span class="glyph">${G.lock}</span>` : `<span class="glyph">${G.info}</span>`);
    const back = root.querySelector('[data-edge="back"]'), fwd = root.querySelector('[data-edge="forward"]');
    back.disabled = tab.histIdx <= 0;
    fwd.disabled = tab.histIdx >= tab.history.length - 1;
    starEl.textContent = S.favorites.has(tab.url) ? G.starFill : G.star;
    const u = appState.user;
    avatarEl.style.setProperty('--hue', u?.avatarHue ?? 210);
    avatarEl.textContent = initialsOf(u?.displayName || u?.username || 'U');
  }

  function startPage() {
    const hour = new Date().getHours();
    const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
    const name = appState.user?.displayName || 'there';
    return `<div class="edge-start">
      <div class="edge-start-inner">
        <div class="edge-logo"><span class="edge-logo-mark"></span><span>Microsoft Edge</span></div>
        <div class="edge-greeting">${esc(greeting)}, ${esc(name)}</div>
        <form class="edge-search-big" id="edge-search-form"><span class="glyph">${G.search}</span><input id="edge-search-input" type="text" placeholder="Search the web" spellcheck="false" autocomplete="off" aria-label="Search the web"><button type="submit" class="edge-search-go" aria-label="Search"><span class="glyph">${G.forward}</span></button></form>
        <div class="edge-quick">${QUICK_LINKS.map(q => `<button type="button" class="edge-quick-item" data-url="${esc(q.url)}"><span class="edge-quick-icon" style="--c:${q.color}">${esc(q.letter)}</span><span>${esc(q.name)}</span></button>`).join('')}</div>
        <div class="edge-news"><div class="edge-news-head"><span>My Feed</span><button type="button" class="edge-link" data-edge="refresh">Refresh</button></div><div class="edge-news-grid">${NEWS.slice(0, 6).map(n => `<button type="button" class="edge-news-card" data-search="${esc(n.title)}"><span class="edge-news-img" style="--c:${n.color || '#0078d4'}">${esc(n.source || 'News')}</span><span class="edge-news-body"><span class="edge-news-src">${esc(n.source || 'Microsoft News')}</span><span class="edge-news-title">${esc(n.title)}</span></span></button>`).join('')}</div></div>
      </div>
    </div>`;
  }

  function searchPage(view) {
    const q = view.query || '';
    const ql = q.toLowerCase();
    const scored = SEARCH_INDEX.map(r => ({ ...r, score: (r.title + ' ' + r.snippet).toLowerCase().includes(ql) ? 2 : 0 })).sort((a, b) => b.score - a.score);
    const results = scored.slice(0, 6);
    const resultsHtml = results.map(r => `<div class="edge-result"><div class="edge-result-url"><span class="edge-result-fav">${esc(r.url.replace(/^https?:\/\/(www\.)?/, '').split('/')[0])}</span><span>${esc(r.url)}</span></div><button type="button" class="edge-result-title" data-url="${esc(r.url)}">${esc(r.title)}</button><div class="edge-result-snippet">${esc(r.snippet)}</div></div>`).join('');
    return `<div class="edge-bing">
      <div class="edge-bing-head"><button type="button" class="edge-bing-logo" data-edge="home">b</button><form class="edge-bing-search" id="edge-search-form"><input id="edge-search-input" type="text" value="${esc(q)}" spellcheck="false" autocomplete="off" aria-label="Search"><button type="submit" aria-label="Search"><span class="glyph">${G.search}</span></button></form></div>
      <div class="edge-bing-body">
        <div class="edge-bing-count">About ${(1200000 + q.length * 37311).toLocaleString('en-US')} results for “${esc(q)}”</div>
        <div class="edge-bing-results">${resultsHtml}</div>
        <div class="edge-bing-note"><span class="glyph">${G.info}</span><span>This is a built-in demo search page. Real web pages are not loaded inside the app.</span><button type="button" class="btn" data-external="https://www.bing.com/search?q=${encodeURIComponent(q)}">Search on real Bing</button></div>
      </div>
    </div>`;
  }

  function pageMicrosoft() {
    return `<div class="edge-site edge-ms">
      <header class="edge-ms-nav"><span class="edge-ms-logo"><span class="ms-grid"><i></i><i></i><i></i><i></i></span>Microsoft</span><nav><button type="button" data-url="https://www.microsoft.com/windows">Windows</button><button type="button" data-url="https://www.microsoft.com/copilot">Copilot</button><button type="button" data-url="https://www.microsoft.com/microsoft-365">Microsoft 365</button><button type="button" data-url="https://www.xbox.com">Xbox</button></nav></header>
      <section class="edge-ms-hero"><div class="edge-ms-hero-text"><h1>Windows 11</h1><p>A calmer, more efficient design. Snap layouts, widgets and Microsoft Copilot help you get things done.</p><div class="edge-ms-actions"><button type="button" class="btn primary" data-url="https://www.microsoft.com/windows">Explore Windows 11</button><button type="button" class="btn" data-edge="open-settings">Open Settings</button></div></div></section>
      <section class="edge-ms-cards">
        <button type="button" class="edge-ms-card" data-url="https://www.microsoft.com/copilot"><span class="glyph">${G.chat}</span><b>Microsoft Copilot</b><span>Your AI companion for answers and ideas.</span></button>
        <button type="button" class="edge-ms-card" data-url="https://www.microsoft.com/microsoft-365"><span class="glyph">${G.library}</span><b>Microsoft 365</b><span>Word, Excel, PowerPoint and Outlook in one place.</span></button>
        <button type="button" class="edge-ms-card" data-url="https://www.xbox.com"><span class="glyph">${G.game}</span><b>Xbox</b><span>Play together with Game Pass.</span></button>
        <button type="button" class="edge-ms-card" data-url="https://www.microsoft.com/store"><span class="glyph">${G.bag}</span><b>Microsoft Store</b><span>Apps, games and devices.</span></button>
      </section>
    </div>`;
  }

  function pageWindows() {
    return `<div class="edge-site edge-win">
      <div class="edge-win-hero" style="background-image:url('assets/wallpapers/bloom-light.jpg')">
        <div class="edge-win-hero-inner"><span class="edge-win-badge">Windows 11 · Version 24H2</span><h1>Windows 11</h1><p>The Windows you know, redesigned for what’s next.</p><div class="edge-ms-actions"><button type="button" class="btn primary" data-edge="open-settings">Personalize your PC</button><button type="button" class="btn" data-edge="open-explorer">Open File Explorer</button></div></div>
      </div>
      <div class="edge-win-features">
        <div class="edge-win-feature"><span class="glyph">${G.views}</span><b>Snap layouts</b><p>Arrange windows in a grid. Hover over the maximize button to choose a layout.</p></div>
        <div class="edge-win-feature"><span class="glyph">${G.library}</span><b>Widgets</b><p>See weather, calendar, tasks and news at a glance from the taskbar.</p></div>
        <div class="edge-win-feature"><span class="glyph">${G.chat}</span><b>Copilot</b><p>Ask questions, summarize and create with your AI companion.</p></div>
        <div class="edge-win-feature"><span class="glyph">${G.home}</span><b>Centered Start</b><p>Your apps, recent files and recommendations are always close at hand.</p></div>
      </div>
    </div>`;
  }

  function pageWikipedia() {
    return `<div class="edge-site edge-wiki">
      <div class="edge-wiki-head"><span class="edge-wiki-logo">W</span><span>WIKIPEDIA</span><span class="edge-wiki-sub">The Free Encyclopedia</span></div>
      <article class="edge-wiki-article">
        <h1>Windows 11</h1><div class="edge-wiki-from">From Wikipedia, the free encyclopedia</div>
        <p><b>Windows 11</b> is a major release of the Windows NT operating system developed by Microsoft. It was announced on June 24, 2021, and released on October 5, 2021. It is the successor to Windows 10.</p>
        <p>Windows 11 introduced a redesigned Start menu, a centered taskbar, Snap layouts, Widgets, rounded window corners and a new Fluent Design language. Version 24H2 added improvements to File Explorer, taskbar customization and Copilot integration.</p>
        <h2>Key features</h2>
        <ul><li>Redesigned Start menu with pinned apps and recommendations</li><li>Snap layouts and Snap groups for multitasking</li><li>Widgets board with weather, calendar, tasks and news</li><li>Microsoft Teams and Copilot integration</li><li>DirectStorage and Auto HDR for gaming</li></ul>
        <h2>Editions</h2>
        <p>Windows 11 is available in Home, Pro, Enterprise and Education editions. This browser demo runs a recreation of Windows 11 Pro, version 24H2.</p>
        <div class="edge-wiki-note"><span class="glyph">${G.info}</span> This is a built-in summary page for the offline demo. <button type="button" class="btn" data-external="https://en.wikipedia.org/wiki/Windows_11">Open real Wikipedia</button></div>
      </article>
    </div>`;
  }

  function pageGithub() {
    return `<div class="edge-site edge-gh"><div class="edge-gh-card"><span class="edge-gh-mark glyph">${G.library}</span><h1>GitHub</h1><p>GitHub is where over 100 million developers shape the future of software, together. This demo does not load live web pages inside the app.</p><button type="button" class="btn primary" data-external="https://github.com">Open github.com in a new browser tab</button></div></div>`;
  }
  function pageExample() {
    return `<div class="edge-site edge-example"><h1>Example Domain</h1><p>This domain is for use in illustrative examples in documents. You may use this domain in literature without prior coordination or asking for permission.</p><p><button type="button" class="btn" data-external="https://example.com">Open real example.com</button></p></div>`;
  }
  function pageCopilot() {
    return `<div class="edge-site edge-ms"><header class="edge-ms-nav"><span class="edge-ms-logo"><span class="ms-grid"><i></i><i></i><i></i><i></i></span>Microsoft</span><nav><button type="button" data-url="https://www.microsoft.com">Microsoft</button><button type="button" data-url="https://www.microsoft.com/windows">Windows</button></nav></header><section class="edge-ms-hero edge-copilot-hero"><div class="edge-ms-hero-text"><h1>Microsoft Copilot</h1><p>Your AI companion. Ask questions, draft content and get help with everyday tasks.</p><div class="edge-ms-actions"><button type="button" class="btn primary" data-edge="open-copilot">Open Copilot app</button></div></div></section></div>`;
  }
  function pageBing() {
    return searchPage({ query: '' });
  }

  function errorPage(view) {
    return `<div class="edge-error"><div class="edge-error-icon glyph">${G.globe}</div><h1>Hmm… can’t reach this page</h1><div class="edge-error-url">${esc(view.url || '')}</div><p>The site may be offline, or this demo does not load live web pages inside the app window.</p><div class="edge-error-actions"><button type="button" class="btn primary" data-edge="retry">Try again</button><button type="button" class="btn" data-external="${esc(view.url || 'https://www.bing.com')}">Open in a real browser tab</button><button type="button" class="btn" data-edge="home">Go to start page</button></div></div>`;
  }

  function renderContent() {
    const tab = active();
    if (!tab) return;
    const v = tab.view;
    if (v.type === 'start') contentEl.innerHTML = startPage();
    else if (v.type === 'search') contentEl.innerHTML = searchPage(v);
    else if (v.type === 'error') contentEl.innerHTML = errorPage(v);
    else if (v.type === 'page') {
      if (v.page === 'microsoft') contentEl.innerHTML = pageMicrosoft();
      else if (v.page === 'windows') contentEl.innerHTML = pageWindows();
      else if (v.page === 'wikipedia') contentEl.innerHTML = pageWikipedia();
      else if (v.page === 'github') contentEl.innerHTML = pageGithub();
      else if (v.page === 'example') contentEl.innerHTML = pageExample();
      else if (v.page === 'copilot') contentEl.innerHTML = pageCopilot();
      else contentEl.innerHTML = pageBing();
    } else contentEl.innerHTML = startPage();
    contentEl.scrollTop = 0;
  }
  function renderAll() {
    renderTabs(); renderToolbar(); renderContent();
    const tab = active();
    ctx.setTitle(tab ? `${tab.title} - Microsoft Edge` : 'Microsoft Edge');
  }

  function openMenu(anchor) {
    const tab = active();
    openContextMenuAt([
      { label: 'New tab', glyph: G.add, shortcut: 'Ctrl+T', action: () => newTab() },
      { label: 'New window', glyph: G.add, action: () => ctx.openApp('edge', {}, { forceNew: true }) },
      { sep: true },
      { label: 'History', glyph: G.recent, action: () => showToast({ title: 'History', body: 'Browsing history is cleared when you close the app in this demo.' }) },
      { label: 'Downloads', glyph: G.download, action: () => showToast({ title: 'Downloads', body: 'No downloads yet.' }) },
      { label: 'Favorites', glyph: G.star, action: () => showToast({ title: 'Favorites', body: S.favorites.size ? `${S.favorites.size} page${S.favorites.size === 1 ? '' : 's'} saved in this session.` : 'No favorites yet. Use the star button to add this page.' }) },
      { sep: true },
      { label: 'Open in real browser tab', glyph: G.openExternal, disabled: !tab || tab.view.type === 'start', action: () => { if (tab) window.open(tab.url, '_blank', 'noopener'); } },
      { label: 'Settings', glyph: G.settings, action: () => showToast({ title: 'Edge settings', body: 'This is a built-in browser demo. Settings are not available.' }) },
    ], anchor, { minWidth: 240 });
  }

  // Events
  tabsEl.addEventListener('click', e => {
    const close = e.target.closest('[data-close-tab]');
    if (close) { e.stopPropagation(); closeTab(close.dataset.closeTab); return; }
    if (e.target.closest('[data-edge="new-tab"]')) { newTab(); return; }
    const tabEl = e.target.closest('[data-tab]');
    if (tabEl && tabEl.dataset.tab !== S.activeId) switchTab(tabEl.dataset.tab);
  });
  tabsEl.addEventListener('auxclick', e => {
    if (e.button !== 1) return;
    const tabEl = e.target.closest('[data-tab]');
    if (tabEl) { e.preventDefault(); closeTab(tabEl.dataset.tab); }
  });
  root.querySelector('.edge-toolbar').addEventListener('click', e => {
    const btn = e.target.closest('[data-edge]');
    if (!btn) return;
    const a = btn.dataset.edge;
    if (a === 'back') goBack();
    else if (a === 'forward') goForward();
    else if (a === 'refresh') refresh();
    else if (a === 'home') navigate('about:start');
    else if (a === 'favorite') {
      const tab = active();
      if (!tab || tab.view.type === 'start') return;
      if (S.favorites.has(tab.url)) { S.favorites.delete(tab.url); showToast({ title: 'Removed from favorites', body: tab.title }); }
      else { S.favorites.add(tab.url); showToast({ title: 'Added to favorites', body: tab.title }); }
      renderToolbar();
    } else if (a === 'profile') {
      const u = appState.user;
      showToast({ title: u?.displayName || 'Profile', body: `${u?.username || 'user'}@local · Signed in` });
    } else if (a === 'menu') openMenu(btn);
  });
  addressEl.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); navigate(addressEl.value); addressEl.blur(); }
    else if (e.key === 'Escape') { const t = active(); addressEl.value = t && t.view.type !== 'start' ? t.url : ''; addressEl.blur(); }
  });
  addressEl.addEventListener('focus', () => addressEl.select());

  contentEl.addEventListener('click', e => {
    const ext = e.target.closest('[data-external]');
    if (ext) { window.open(ext.dataset.external, '_blank', 'noopener'); return; }
    const urlBtn = e.target.closest('[data-url]');
    if (urlBtn) { navigate(urlBtn.dataset.url); return; }
    const searchBtn = e.target.closest('[data-search]');
    if (searchBtn) { navigate('https://www.bing.com/search?q=' + encodeURIComponent(searchBtn.dataset.search)); return; }
    const edgeBtn = e.target.closest('[data-edge]');
    if (edgeBtn) {
      const a = edgeBtn.dataset.edge;
      if (a === 'home') navigate('about:start');
      else if (a === 'refresh') refresh();
      else if (a === 'retry') refresh();
      else if (a === 'open-settings') ctx.openApp('settings', { page: 'personalization' });
      else if (a === 'open-explorer') ctx.openApp('explorer', { view: 'home' });
      else if (a === 'open-copilot') ctx.openApp('copilot');
    }
  });
  contentEl.addEventListener('submit', e => {
    const form = e.target.closest('#edge-search-form');
    if (!form) return;
    e.preventDefault();
    const inp = form.querySelector('#edge-search-input');
    const q = (inp?.value || '').trim();
    if (q) navigate('https://www.bing.com/search?q=' + encodeURIComponent(q));
  });

  const onKey = e => {
    if (!ctx.isActive()) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'l') { e.preventDefault(); addressEl.focus(); addressEl.select(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 't') { e.preventDefault(); newTab(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'w') { e.preventDefault(); if (active()) closeTab(S.activeId); }
    else if (e.altKey && e.key === 'ArrowLeft') { e.preventDefault(); goBack(); }
    else if (e.altKey && e.key === 'ArrowRight') { e.preventDefault(); goForward(); }
    else if (e.key === 'F5') { e.preventDefault(); refresh(); }
  };
  window.addEventListener('keydown', onKey);

  newTab(ctx.args?.url || 'about:start');

  return {
    onArgs(args) { if (args?.url) navigate(args.url); },
    onClose() { window.removeEventListener('keydown', onKey); },
  };
}
