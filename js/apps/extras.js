// Secondary apps: Xbox, Solitaire (playable Klondike), LinkedIn and Get Started.
import { G, appMeta } from '../data.js';
import { state as appState } from '../state.js';
import { esc, uid, fmtTime, initialsOf } from '../util.js';
import { showDialog, showToast, showAlert } from '../ui.js';

// ============================================================================
// Xbox
// ============================================================================
const XBOX_GAMES = [
  { title: 'Halo Infinite', genre: 'Shooter', color: 'linear-gradient(135deg,#1b3a2d,#0d5c3a)', glyph: 'H', rating: 4.6 },
  { title: 'Forza Horizon 5', genre: 'Racing', color: 'linear-gradient(135deg,#b03a8c,#5b1f8a)', glyph: 'F', rating: 4.8 },
  { title: 'Minecraft', genre: 'Sandbox', color: 'linear-gradient(135deg,#5a8f3a,#2f5a1f)', glyph: 'M', rating: 4.7 },
  { title: 'Sea of Thieves', genre: 'Adventure', color: 'linear-gradient(135deg,#1d5f7a,#0e2f45)', glyph: 'S', rating: 4.4 },
  { title: 'Microsoft Flight Simulator', genre: 'Simulation', color: 'linear-gradient(135deg,#2a6fb0,#12365c)', glyph: '✈', rating: 4.5 },
  { title: 'Age of Empires IV', genre: 'Strategy', color: 'linear-gradient(135deg,#8a5a1f,#4a2c0c)', glyph: 'A', rating: 4.6 },
];

export async function mountXbox(ctx) {
  const root = ctx.root;
  ctx.setChromeClass('xbox-window');
  const S = { tab: 'home', query: '' };
  root.innerHTML = `<div class="xbox-app">
    <header class="xb-head"><div class="xb-brand"><img src="assets/icons/app-xbox.svg" width="26" height="26" alt=""><span>Xbox</span></div><div class="xb-search"><span class="glyph">${G.search}</span><input id="xb-search" type="text" placeholder="Search games" spellcheck="false"></div><span class="avatar xb-avatar" id="xb-avatar"></span></header>
    <nav class="xb-nav" id="xb-nav"></nav>
    <div class="xb-content" id="xb-content"></div>
  </div>`;
  const navEl = root.querySelector('#xb-nav');
  const contentEl = root.querySelector('#xb-content');
  const searchEl = root.querySelector('#xb-search');
  const u = appState.user;
  const av = root.querySelector('#xb-avatar');
  av.style.setProperty('--hue', u?.avatarHue ?? 210); av.textContent = initialsOf(u?.displayName || 'G');

  function games() {
    const q = S.query.trim().toLowerCase();
    return q ? XBOX_GAMES.filter(g => (g.title + ' ' + g.genre).toLowerCase().includes(q)) : XBOX_GAMES;
  }
  function renderNav() {
    navEl.innerHTML = [['home', 'Home', G.home], ['gamepass', 'Game Pass', G.star], ['cloud', 'Cloud Gaming', G.cloud], ['social', 'Social', G.people]].map(([id, label, g]) => `<button type="button" class="xb-nav-btn ${S.tab === id ? 'active' : ''}" data-xbtab="${id}"><span class="glyph">${g}</span>${label}</button>`).join('');
  }
  function gameCard(g) {
    return `<div class="xb-game"><span class="xb-game-art" style="background:${g.color}">${esc(g.glyph)}</span><div class="xb-game-info"><b>${esc(g.title)}</b><span>${esc(g.genre)} · ★ ${g.rating}</span></div><button type="button" class="btn primary xb-play" data-play="${esc(g.title)}"><span class="glyph">${G.play}</span>Play</button></div>`;
  }
  function renderContent() {
    renderNav();
    if (S.tab === 'social') {
      contentEl.innerHTML = `<div class="xb-pane"><h2>Friends</h2><div class="xb-friends">${[['Alex Morgan', 'Online · Playing Forza Horizon 5', '#0078d4'], ['Priya Shah', 'Online', '#8764b8'], ['Sam Rivera', 'Last seen 2h ago', '#107c10'], ['Jordan Lee', 'Offline', '#ca5010']].map(([n, s, c]) => `<div class="xb-friend"><span class="xb-friend-av" style="background:${c}">${esc(n.split(' ').map(x => x[0]).join(''))}</span><div><b>${esc(n)}</b><span>${esc(s)}</span></div><button type="button" class="btn" data-xb="invite">Invite</button></div>`).join('')}</div></div>`;
    } else if (S.tab === 'cloud') {
      contentEl.innerHTML = `<div class="xb-pane"><div class="xb-cloud-hero"><span class="glyph">${G.cloud}</span><h2>Play with Cloud Gaming</h2><p>Stream games to your PC with Xbox Game Pass Ultimate. Cloud gaming is not available in this offline demo.</p><button type="button" class="btn primary" data-xb="solitaire">Play Solitaire instead</button></div></div>`;
    } else {
      const list = games();
      contentEl.innerHTML = `<div class="xb-pane">
        ${S.tab === 'home' && !S.query.trim() ? `<div class="xb-hero"><div><span class="xb-tag">Xbox Game Pass Ultimate</span><h1>Hundreds of games. One low price.</h1><p>Play new games on day one, plus classics from Xbox and PC.</p><button type="button" class="btn primary" data-xbtab="gamepass">Explore Game Pass</button></div></div>` : ''}
        <div class="xb-section-head"><h2>${S.query.trim() ? `Results for “${esc(S.query.trim())}”` : S.tab === 'gamepass' ? 'Game Pass library' : 'Featured games'}</h2><span>${list.length} games</span></div>
        ${list.length ? `<div class="xb-games">${list.map(gameCard).join('')}</div>` : '<div class="xb-empty">No games match your search.</div>'}
      </div>`;
    }
    ctx.setTitle('Xbox');
  }
  root.addEventListener('click', async e => {
    const t = e.target;
    const tab = t.closest('[data-xbtab]');
    if (tab) { S.tab = tab.dataset.xbtab; renderContent(); return; }
    const play = t.closest('[data-play]');
    if (play) {
      const res = await showDialog({ title: 'Xbox', width: 430, body: `<div class="alert-message">${esc(play.dataset.play)} is not installed on this PC.</div><div class="alert-detail">Cloud gaming is not available in this offline demo. You can play Solitaire instead.</div>`, buttons: [{ label: 'Close', value: null }, { label: 'Play Solitaire', value: 'sol', primary: true }] });
      if (res === 'sol') ctx.openApp('solitaire');
      return;
    }
    const btn = t.closest('[data-xb]');
    if (btn) {
      if (btn.dataset.xb === 'solitaire') ctx.openApp('solitaire');
      else if (btn.dataset.xb === 'invite') showToast({ title: 'Xbox', body: 'Invitation sent.' });
    }
  });
  searchEl.addEventListener('input', () => { S.query = searchEl.value; if (S.tab === 'social' || S.tab === 'cloud') S.tab = 'home'; renderContent(); });
  renderContent();
  return {};
}

// ============================================================================
// Solitaire (Klondike, click to move)
// ============================================================================
const SUITS = ['♠', '♥', '♦', '♣'];
const RANKS = ['', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const isRed = s => s === '♥' || s === '♦';

export async function mountSolitaire(ctx) {
  const root = ctx.root;
  ctx.setChromeClass('solitaire-window');
  const S = { stock: [], waste: [], foundations: [[], [], [], []], tableau: [[], [], [], [], [], [], []], sel: null, moves: 0, score: 0, startAt: Date.now(), elapsed: 0, won: false, undoStack: [], timer: null };

  root.innerHTML = `<div class="sol-app">
    <header class="sol-head">
      <div class="sol-brand"><img src="assets/icons/applications-solitaire.png" width="24" height="24" alt=""><span>Solitaire</span></div>
      <div class="sol-stats"><span>Score <b id="sol-score">0</b></span><span>Moves <b id="sol-moves">0</b></span><span>Time <b id="sol-time">00:00</b></span></div>
      <div class="sol-actions"><button type="button" class="btn" data-sol="undo" id="sol-undo"><span class="glyph">${G.undo}</span>Undo</button><button type="button" class="btn primary" data-sol="new">New game</button></div>
    </header>
    <div class="sol-board" id="sol-board"></div>
    <div class="sol-foot">Click the deck to draw. Click a card, then click a pile to move it. Double-click a card to send it to the foundation.</div>
  </div>`;
  const boardEl = root.querySelector('#sol-board');
  const scoreEl = root.querySelector('#sol-score');
  const movesEl = root.querySelector('#sol-moves');
  const timeEl = root.querySelector('#sol-time');
  const undoBtn = root.querySelector('#sol-undo');

  function snapshot() { return JSON.stringify({ stock: S.stock, waste: S.waste, foundations: S.foundations, tableau: S.tableau, moves: S.moves, score: S.score }); }
  function pushUndo() { S.undoStack.push(snapshot()); if (S.undoStack.length > 40) S.undoStack.shift(); }
  function newGame() {
    const deck = [];
    for (const s of SUITS) for (let r = 1; r <= 13; r++) deck.push({ suit: s, rank: r, up: false, id: uid('c') });
    for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
    S.stock = []; S.waste = []; S.foundations = [[], [], [], []]; S.tableau = [[], [], [], [], [], [], []];
    S.sel = null; S.moves = 0; S.score = 0; S.won = false; S.undoStack = []; S.startAt = Date.now(); S.elapsed = 0;
    for (let col = 0; col < 7; col++) {
      for (let k = 0; k <= col; k++) {
        const card = deck.pop(); card.up = k === col; S.tableau[col].push(card);
      }
    }
    S.stock = deck;
    render();
  }
  function cardHtml(card, faceUp, extra = '') {
    if (!faceUp) return `<div class="sol-card back ${extra}"></div>`;
    return `<div class="sol-card ${isRed(card.suit) ? 'red' : 'black'} ${extra}"><span class="sol-corner tl"><b>${RANKS[card.rank]}</b><i>${card.suit}</i></span><span class="sol-pip">${card.suit}</span><span class="sol-corner br"><b>${RANKS[card.rank]}</b><i>${card.suit}</i></span></div>`;
  }
  function render() {
    const stockHtml = S.stock.length ? `<div class="sol-slot" data-pile="stock"><div class="sol-card back"></div><span class="sol-count">${S.stock.length}</span></div>` : `<div class="sol-slot empty" data-pile="stock"><span class="glyph">${G.refresh}</span></div>`;
    const wasteTop = S.waste[S.waste.length - 1];
    const wasteHtml = `<div class="sol-slot ${wasteTop ? '' : 'empty'}" data-pile="waste">${wasteTop ? cardHtml(wasteTop, true, S.sel && S.sel.pile === 'waste' ? 'selected' : '') : ''}</div>`;
    const foundHtml = S.foundations.map((f, i) => `<div class="sol-slot ${f.length ? '' : 'empty'} sol-found" data-pile="foundation" data-index="${i}">${f.length ? cardHtml(f[f.length - 1], true, S.sel && S.sel.pile === 'foundation' && S.sel.index === i ? 'selected' : '') : `<span class="sol-found-suit">${SUITS[i]}</span>`}</div>`).join('');
    const tabHtml = S.tableau.map((pile, ci) => `<div class="sol-col" data-pile="tableau" data-index="${ci}">${pile.map((c, i) => {
      const selected = S.sel && S.sel.pile === 'tableau' && S.sel.index === ci && i >= S.sel.cardIndex;
      return `<div class="sol-stack-card" style="top:${c.up ? i * 26 : i * 14}px" data-card="${c.id}" data-pile="tableau" data-index="${ci}" data-card-index="${i}">${cardHtml(c, c.up, selected ? 'selected' : '')}</div>`;
    }).join('') || '<div class="sol-slot empty"></div>'}</div>`).join('');
    boardEl.innerHTML = `<div class="sol-toprow">${stockHtml}${wasteHtml}<div class="sol-spacer"></div>${foundHtml}</div><div class="sol-tableau">${tabHtml}</div>`;
    scoreEl.textContent = S.score; movesEl.textContent = S.moves;
    undoBtn.disabled = !S.undoStack.length;
    updateTime();
  }
  function updateTime() {
    if (S.won) return;
    S.elapsed = Math.floor((Date.now() - S.startAt) / 1000);
    const m = Math.floor(S.elapsed / 60), s = S.elapsed % 60;
    timeEl.textContent = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  function canStack(card, target) {
    if (!target) return card.rank === 13;
    return isRed(card.suit) !== isRed(target.suit) && card.rank === target.rank - 1;
  }
  function canFound(card, pile) {
    if (!pile.length) return card.rank === 1;
    const top = pile[pile.length - 1];
    return top.suit === card.suit && card.rank === top.rank + 1;
  }
  function flipTop(ci) {
    const pile = S.tableau[ci];
    if (pile.length && !pile[pile.length - 1].up) { pile[pile.length - 1].up = true; S.score += 5; }
  }
  function checkWin() {
    if (S.foundations.every(f => f.length === 13)) {
      S.won = true;
      showToast({ title: 'You win!', body: `You finished in ${S.moves} moves and ${S.elapsed}s.`, icon: appMeta('solitaire').icon, duration: 6000 });
    }
  }
  function drawStock() {
    if (S.won) return;
    pushUndo();
    if (S.stock.length) {
      const c = S.stock.pop(); c.up = true; S.waste.push(c);
    } else if (S.waste.length) {
      while (S.waste.length) { const c = S.waste.pop(); c.up = false; S.stock.push(c); }
      S.score = Math.max(0, S.score - 20);
    }
    S.sel = null; S.moves++; render();
  }
  function tryMoveToFoundation(card, fromPile, fromIndex, cardIndex) {
    for (let fi = 0; fi < 4; fi++) {
      if (canFound(card, S.foundations[fi])) {
        pushUndo();
        if (fromPile === 'waste') S.waste.pop();
        else if (fromPile === 'tableau') { S.tableau[fromIndex].splice(cardIndex, 1); flipTop(fromIndex); }
        else if (fromPile === 'foundation') S.foundations[fromIndex].pop();
        S.foundations[fi].push(card);
        S.score += 10; S.moves++; S.sel = null;
        render(); checkWin();
        return true;
      }
    }
    return false;
  }
  function handleClick(target) {
    if (S.won) return;
    const pileEl = target.closest('[data-pile]');
    if (!pileEl) { S.sel = null; render(); return; }
    const pile = pileEl.dataset.pile;
    if (pile === 'stock') { drawStock(); return; }
    if (pile === 'waste') {
      if (!S.waste.length) return;
      if (S.sel) { tryMoveSelectedTo('waste', 0); return; }
      S.sel = { pile: 'waste', index: 0, cardIndex: S.waste.length - 1 }; render(); return;
    }
    if (pile === 'foundation') {
      const fi = parseInt(pileEl.dataset.index, 10);
      if (S.sel) { tryMoveSelectedTo('foundation', fi); return; }
      if (S.foundations[fi].length) { S.sel = { pile: 'foundation', index: fi, cardIndex: S.foundations[fi].length - 1 }; render(); }
      return;
    }
    if (pile === 'tableau') {
      const ci = parseInt(pileEl.dataset.index, 10);
      const cardEl = target.closest('[data-card]');
      const col = S.tableau[ci];
      if (S.sel) {
        // Clicking the same selected column cancels selection.
        if (S.sel.pile === 'tableau' && S.sel.index === ci) { S.sel = null; render(); return; }
        if (tryMoveSelectedTo('tableau', ci)) return;
        // Otherwise fall through to select a card in the clicked column.
      }
      if (!col.length) { S.sel = null; render(); return; }
      if (!cardEl) { S.sel = null; render(); return; }
      const idx = parseInt(cardEl.dataset.cardIndex, 10);
      const card = col[idx];
      if (!card.up) {
        if (idx === col.length - 1) { pushUndo(); card.up = true; S.score += 5; S.moves++; render(); }
        return;
      }
      // Only allow selecting a valid descending alternating sequence.
      let valid = true;
      for (let k = idx; k < col.length - 1; k++) {
        if (!canStack(col[k + 1], col[k])) { valid = false; break; }
      }
      if (!valid) { S.sel = null; render(); return; }
      S.sel = { pile: 'tableau', index: ci, cardIndex: idx };
      render();
    }
  }
  function tryMoveSelectedTo(destPile, destIndex) {
    if (!S.sel) return false;
    let cards = [];
    if (S.sel.pile === 'waste') cards = [S.waste[S.waste.length - 1]];
    else if (S.sel.pile === 'foundation') cards = [S.foundations[S.sel.index][S.foundations[S.sel.index].length - 1]];
    else if (S.sel.pile === 'tableau') cards = S.tableau[S.sel.index].slice(S.sel.cardIndex);
    if (!cards.length) { S.sel = null; render(); return false; }
    const first = cards[0];
    if (destPile === 'foundation') {
      if (cards.length !== 1) { S.sel = null; render(); return false; }
      if (S.sel.pile === 'foundation' && S.sel.index === destIndex) { S.sel = null; render(); return false; }
      if (!canFound(first, S.foundations[destIndex])) { S.sel = null; render(); return false; }
      pushUndo();
      removeSelected();
      S.foundations[destIndex].push(first);
      S.score += 10; S.moves++; S.sel = null; render(); checkWin(); return true;
    }
    if (destPile === 'tableau') {
      const target = S.tableau[destIndex];
      const top = target[target.length - 1];
      if (S.sel.pile === 'tableau' && S.sel.index === destIndex) { S.sel = null; render(); return false; }
      if (!canStack(first, top)) { S.sel = null; render(); return false; }
      pushUndo();
      removeSelected();
      target.push(...cards);
      if (S.sel.pile === 'tableau') flipTop(S.sel.index);
      S.score += 3; S.moves++; S.sel = null; render(); return true;
    }
    S.sel = null; render(); return false;
  }
  function removeSelected() {
    if (!S.sel) return;
    if (S.sel.pile === 'waste') S.waste.pop();
    else if (S.sel.pile === 'foundation') S.foundations[S.sel.index].pop();
    else if (S.sel.pile === 'tableau') S.tableau[S.sel.index].splice(S.sel.cardIndex);
  }
  function autoMove(cardEl) {
    if (S.won || !cardEl) return;
    const ci = parseInt(cardEl.dataset.index, 10), idx = parseInt(cardEl.dataset.cardIndex, 10);
    const col = S.tableau[ci];
    if (!col || idx !== col.length - 1 || !col[idx].up) return;
    tryMoveToFoundation(col[idx], 'tableau', ci, idx);
  }
  function undo() {
    if (!S.undoStack.length) return;
    const snap = JSON.parse(S.undoStack.pop());
    S.stock = snap.stock; S.waste = snap.waste; S.foundations = snap.foundations; S.tableau = snap.tableau; S.moves = snap.moves; S.score = snap.score; S.sel = null; S.won = false;
    render();
  }

  boardEl.addEventListener('click', e => handleClick(e.target));
  boardEl.addEventListener('dblclick', e => {
    const cardEl = e.target.closest('[data-card]');
    if (cardEl) { e.stopPropagation(); autoMove(cardEl); return; }
    const waste = e.target.closest('[data-pile="waste"]');
    if (waste && S.waste.length) tryMoveToFoundation(S.waste[S.waste.length - 1], 'waste', 0, S.waste.length - 1);
  });
  root.addEventListener('click', e => {
    const btn = e.target.closest('[data-sol]');
    if (!btn) return;
    if (btn.dataset.sol === 'new') newGame();
    else if (btn.dataset.sol === 'undo') undo();
  });

  newGame();
  S.timer = setInterval(updateTime, 1000);
  ctx.setTitle('Solitaire');
  return { onClose() { clearInterval(S.timer); } };
}

// ============================================================================
// LinkedIn
// ============================================================================
const LI_POSTS = [
  { id: 'l1', name: 'Alex Morgan', role: 'Design Lead at Contoso', time: '2h', color: '#0078d4', text: 'Just shipped a new Fluent Design system for our Windows app. Rounded corners, Mica backgrounds and calm motion make a huge difference. What is your favorite Windows 11 design detail?', likes: 128, comments: 24, liked: false },
  { id: 'l2', name: 'Priya Shah', role: 'Program Manager at Contoso', time: '5h', color: '#8764b8', text: 'Tip for the week: use Snap layouts to keep your notes next to your calendar. Hover over the maximize button in any window to try it.', likes: 86, comments: 12, liked: false },
  { id: 'l3', name: 'Sam Rivera', role: 'Software Engineer', time: '1d', color: '#107c10', text: 'I rebuilt my portfolio as a single HTML file with a working file system in IndexedDB. Browsers are capable of more than people think.', likes: 214, comments: 41, liked: false },
];
const LI_JOBS = [
  { title: 'Frontend Engineer', company: 'Contoso', loc: 'Remote · United States', type: 'Full-time', color: '#0078d4' },
  { title: 'Product Designer', company: 'Fabrikam', loc: 'Seattle, WA · Hybrid', type: 'Full-time', color: '#8764b8' },
  { title: 'Program Manager', company: 'Northwind', loc: 'New York, NY · On-site', type: 'Full-time', color: '#107c10' },
  { title: 'UX Researcher', company: 'Adventure Works', loc: 'Remote · United States', type: 'Contract', color: '#ca5010' },
];

export async function mountLinkedIn(ctx) {
  const root = ctx.root;
  ctx.setChromeClass('linkedin-window');
  const u = appState.user || { displayName: 'You', username: 'you', avatarHue: 210 };
  const S = { tab: 'home', posts: LI_POSTS.map(p => ({ ...p })), connections: {}, applied: {}, draft: '' };

  root.innerHTML = `<div class="li-app">
    <header class="li-head">
      <div class="li-brand"><span class="li-logo">in</span><div class="li-search"><span class="glyph">${G.search}</span><input id="li-search" type="text" placeholder="Search" spellcheck="false"></div></div>
      <nav class="li-nav" id="li-nav"></nav>
    </header>
    <div class="li-body" id="li-body"></div>
  </div>`;
  const navEl = root.querySelector('#li-nav');
  const bodyEl = root.querySelector('#li-body');
  const searchEl = root.querySelector('#li-search');

  function avatar(name, color, cls = '') { return `<span class="li-avatar ${cls}" style="background:${color}">${esc(initialsOf(name))}</span>`; }
  function renderNav() {
    const items = [['home', 'Home', G.home], ['network', 'My Network', G.people], ['jobs', 'Jobs', G.bag], ['messaging', 'Messaging', G.chat], ['notifications', 'Notifications', G.bell], ['me', 'Me', G.person]];
    navEl.innerHTML = items.map(([id, label, g]) => `<button type="button" class="li-nav-btn ${S.tab === id ? 'active' : ''}" data-litab="${id}"><span class="glyph">${g}</span><span>${label}</span></button>`).join('');
  }
  function profileCard() {
    return `<aside class="li-side"><div class="li-card li-profile"><div class="li-cover"></div>${avatar(u.displayName || 'You', `hsl(${u.avatarHue ?? 210} 60% 45%)`, 'li-profile-av')}<div class="li-profile-name">${esc(u.displayName || 'You')}</div><div class="li-profile-role">Windows 11 Enthusiast · ${esc(u.username || 'you')}@local</div><div class="li-profile-stats"><div><b>500+</b><span>Connections</span></div><div><b>128</b><span>Posts</span></div></div><button type="button" class="btn primary li-wide-btn" data-li="edit-profile">Edit profile</button></div>
      <div class="li-card li-premium"><b>Try Premium for $0</b><span>See who viewed your profile and get InMail credits.</span></div></aside>`;
  }
  function renderHome() {
    const feed = S.posts.map(p => `<article class="li-card li-post" data-post="${p.id}">
      <div class="li-post-head">${avatar(p.name, p.color)}<div><b>${esc(p.name)}</b><span>${esc(p.role)} · ${esc(p.time)}</span></div><button type="button" class="li-more glyph" data-li="post-more">${G.more}</button></div>
      <div class="li-post-text">${esc(p.text)}</div>
      <div class="li-post-stats"><span>${p.likes} reactions</span><span>${p.comments} comments</span></div>
      <div class="li-post-actions"><button type="button" class="li-action ${p.liked ? 'active' : ''}" data-like="${p.id}"><span class="glyph">${p.liked ? G.starFill : G.star}</span>Like</button><button type="button" class="li-action" data-li="comment"><span class="glyph">${G.chat}</span>Comment</button><button type="button" class="li-action" data-li="repost"><span class="glyph">${G.share}</span>Repost</button><button type="button" class="li-action" data-li="send"><span class="glyph">${G.send}</span>Send</button></div>
    </article>`).join('');
    bodyEl.innerHTML = `<div class="li-layout">${profileCard()}<main class="li-feed"><div class="li-card li-compose">${avatar(u.displayName || 'You', `hsl(${u.avatarHue ?? 210} 60% 45%)`)}<textarea id="li-draft" rows="1" placeholder="Start a post">${esc(S.draft)}</textarea><button type="button" class="btn primary" data-li="post" ${S.draft.trim() ? '' : 'disabled'}>Post</button></div>${feed}</main>
      <aside class="li-side"><div class="li-card"><b>LinkedIn News</b><ul class="li-news"><li><b>Windows 11 adoption reaches new high</b><span>2h · Technology</span></li><li><b>Fluent Design turns five</b><span>4h · Design</span></li><li><b>Hybrid work: what changed in 2026</b><span>1d · Work</span></li><li><b>How to build a calm desktop</b><span>2d · Productivity</span></li></ul></div><div class="li-card li-ad"><b>Get the LinkedIn app</b><span>Find jobs, connect with people and stay up to date.</span></div></aside></div>`;
  }
  function renderNetwork() {
    const people = [['Alex Morgan', 'Design Lead at Contoso', '#0078d4'], ['Priya Shah', 'Program Manager at Contoso', '#8764b8'], ['Sam Rivera', 'Software Engineer', '#107c10'], ['Jordan Lee', 'Marketing Manager', '#ca5010'], ['Taylor Kim', 'Product Designer', '#038387'], ['Casey Brooks', 'Data Analyst', '#986f0b']];
    bodyEl.innerHTML = `<div class="li-layout">${profileCard()}<main class="li-feed"><div class="li-card li-pad"><h2>People you may know</h2><div class="li-people">${people.map(([n, r, c]) => `<div class="li-person">${avatar(n, c, 'li-person-av')}<b>${esc(n)}</b><span>${esc(r)}</span><button type="button" class="btn ${S.connections[n] ? '' : 'primary'}" data-connect="${esc(n)}">${S.connections[n] ? 'Pending' : '+ Connect'}</button></div>`).join('')}</div></div></main><aside class="li-side"></aside></div>`;
  }
  function renderJobs() {
    bodyEl.innerHTML = `<div class="li-layout">${profileCard()}<main class="li-feed"><div class="li-card li-pad"><h2>Recommended jobs</h2><div class="li-jobs">${LI_JOBS.map((j, i) => `<div class="li-job"><span class="li-job-logo" style="background:${j.color}">${esc(j.company[0])}</span><div class="li-job-info"><b>${esc(j.title)}</b><span>${esc(j.company)} · ${esc(j.loc)}</span><span class="li-job-type">${esc(j.type)}</span></div><button type="button" class="btn ${S.applied[i] ? '' : 'primary'}" data-apply="${i}">${S.applied[i] ? 'Applied' : 'Apply'}</button></div>`).join('')}</div></div></main><aside class="li-side"></aside></div>`;
  }
  function renderMessaging() {
    const convos = [['Alex Morgan', 'Sounds good! Talk soon.', '2h', '#0078d4'], ['Priya Shah', 'Can you review the plan?', '5h', '#8764b8'], ['Sam Rivera', 'Thanks for the feedback!', '1d', '#107c10']];
    bodyEl.innerHTML = `<div class="li-layout">${profileCard()}<main class="li-feed"><div class="li-card li-pad"><h2>Messaging</h2><div class="li-convos">${convos.map(([n, msg, t, c]) => `<div class="li-convo">${avatar(n, c)}<div><b>${esc(n)}</b><span>${esc(msg)}</span></div><time>${esc(t)}</time></div>`).join('')}</div></div></main><aside class="li-side"></aside></div>`;
  }
  function renderNotifications() {
    const notes = [['Alex Morgan liked your post', '2h'], ['Priya Shah started following you', '5h'], ['You have 3 new connection requests', '1d'], ['A job you saved is hiring', '2d']];
    bodyEl.innerHTML = `<div class="li-layout">${profileCard()}<main class="li-feed"><div class="li-card li-pad"><h2>Notifications</h2><div class="li-notes">${notes.map(([t, time]) => `<div class="li-note"><span class="li-note-dot"></span><span>${esc(t)}</span><time>${esc(time)}</time></div>`).join('')}</div></div></main><aside class="li-side"></aside></div>`;
  }
  function renderMe() {
    bodyEl.innerHTML = `<div class="li-layout">${profileCard()}<main class="li-feed"><div class="li-card li-pad"><h2>Account</h2><p class="li-muted">Signed in as ${esc(u.displayName || 'You')} (${esc(u.username || 'you')}@local).</p><div class="li-me-actions"><button type="button" class="btn" data-li="open-settings">Account settings</button><button type="button" class="btn" data-li="signout">Sign out</button></div></div></main><aside class="li-side"></aside></div>`;
  }
  function render() {
    renderNav();
    if (S.tab === 'network') renderNetwork();
    else if (S.tab === 'jobs') renderJobs();
    else if (S.tab === 'messaging') renderMessaging();
    else if (S.tab === 'notifications') renderNotifications();
    else if (S.tab === 'me') renderMe();
    else renderHome();
    ctx.setTitle('LinkedIn');
  }
  function publish() {
    const text = S.draft.trim();
    if (!text) return;
    S.posts.unshift({ id: uid('l'), name: u.displayName || 'You', role: 'Windows 11 Enthusiast', time: 'now', color: `hsl(${u.avatarHue ?? 210} 60% 45%)`, text, likes: 0, comments: 0, liked: false });
    S.draft = '';
    render();
    showToast({ title: 'Post shared', body: 'Your post is now visible to your network.' });
  }

  root.addEventListener('click', e => {
    const t = e.target;
    const tab = t.closest('[data-litab]');
    if (tab) { S.tab = tab.dataset.litab; render(); return; }
    const like = t.closest('[data-like]');
    if (like) {
      const p = S.posts.find(x => x.id === like.dataset.like);
      if (p) { p.liked = !p.liked; p.likes += p.liked ? 1 : -1; render(); }
      return;
    }
    const conn = t.closest('[data-connect]');
    if (conn) { const n = conn.dataset.connect; S.connections[n] = !S.connections[n]; render(); return; }
    const apply = t.closest('[data-apply]');
    if (apply) { const i = apply.dataset.apply; S.applied[i] = true; render(); showToast({ title: 'Application saved', body: 'Your application was submitted in this demo.' }); return; }
    const btn = t.closest('[data-li]');
    if (!btn) return;
    const a = btn.dataset.li;
    if (a === 'post') publish();
    else if (a === 'edit-profile') showToast({ title: 'Edit profile', body: 'Profile editing is not available in this demo.' });
    else if (a === 'post-more') showToast({ title: 'Post options', body: 'Save, copy link or hide this post.' });
    else if (a === 'comment') showToast({ title: 'Comments', body: 'Comments are read-only in this demo.' });
    else if (a === 'repost') showToast({ title: 'Repost', body: 'Reposted to your network.' });
    else if (a === 'send') showToast({ title: 'Send', body: 'Post sent to a connection.' });
    else if (a === 'open-settings') ctx.openApp('settings', { page: 'accounts' });
    else if (a === 'signout') window.dispatchEvent(new CustomEvent('win11:signout'));
  });
  bodyEl.addEventListener('input', e => {
    if (e.target.id === 'li-draft') {
      S.draft = e.target.value;
      const btn = bodyEl.querySelector('[data-li="post"]');
      if (btn) btn.disabled = !S.draft.trim();
    }
  });
  searchEl.addEventListener('input', () => { if (S.tab !== 'home') { S.tab = 'home'; render(); } });
  render();
  return {};
}

// ============================================================================
// Get Started (Tips)
// ============================================================================
const TIPS = [
  { id: 'welcome', title: 'Welcome to Windows 11', glyph: G.home, color: '#0078d4', body: 'Windows 11 has a calm, centered design that helps you focus on what matters.\n\nThis recreation includes a working Start menu, taskbar, File Explorer, Settings, Notepad, Paint, Photos, Calculator, Terminal, Edge, Store, Office apps and more.\n\nUse the tips on the left to explore key features.', action: null },
  { id: 'start', title: 'Start menu', glyph: G.home, color: '#0078d4', body: 'The Start menu is centered on the taskbar. Open it with the Windows key or the Start button.\n\n• Pinned apps are at the top. Right-click a tile to unpin it.\n• Recommended shows your recent files.\n• All apps lists every app on your PC.\n• The power button lets you sleep, restart or shut down.', action: { label: 'Open Start', type: 'start' } },
  { id: 'snap', title: 'Snap layouts', glyph: G.views, color: '#8764b8', body: 'Arrange windows side by side without dragging edges.\n\nHover over the maximize button of any window to see Snap layouts. Pick a layout to snap the window into place.\n\nYou can also drag a window to the left or right edge of the screen to snap it.', action: { label: 'Open two apps', type: 'apps' } },
  { id: 'widgets', title: 'Widgets', glyph: G.library, color: '#038387', body: 'Widgets keep you close to the things you care about.\n\nOpen Widgets from the taskbar to see weather, calendar, To Do tasks, photos, news and markets. Add tasks to your To Do list and they are saved for your account.', action: { label: 'Open Widgets', type: 'widgets' } },
  { id: 'explorer', title: 'File Explorer', glyph: G.folder, color: '#ca5010', body: 'File Explorer has tabs, a modern command bar and Quick access.\n\n• Create folders and text documents.\n• Copy, cut, paste, rename and delete files.\n• Deleted items go to the Recycle Bin and can be restored.\n• Search for files by name or content.\n\nAll files are stored in IndexedDB for your account.', action: { label: 'Open File Explorer', type: 'explorer' } },
  { id: 'personalize', title: 'Personalize your PC', glyph: G.brush, color: '#c239b3', body: 'Make Windows yours.\n\nOpen Settings > Personalization to change the wallpaper, switch between light and dark mode, pick an accent color and move the taskbar to the left.', action: { label: 'Open Personalization', type: 'settings' } },
  { id: 'shortcuts', title: 'Keyboard shortcuts', glyph: G.keyboard, color: '#107c10', body: 'Work faster with these shortcuts:\n\n• Win — Open or close Start\n• Win + E — File Explorer\n• Win + I — Settings\n• Win + L — Lock your PC\n• Win + A — Quick Settings\n• Win + D — Show the desktop\n• Win + Tab — Task View\n• Alt + F4 — Close the active window\n• F2 — Rename the selected file', action: null },
  { id: 'accounts', title: 'Accounts and passwords', glyph: G.person, color: '#4a6b8a', body: 'Your account is stored on this device in IndexedDB.\n\nPasswords are never saved as plain text. Each password is hashed with PBKDF2-SHA256 and a random salt.\n\nYou can add more accounts, switch users, change your password and use a password hint if you forget it.', action: { label: 'Open Accounts', type: 'accounts' } },
];

export async function mountGetStarted(ctx) {
  const root = ctx.root;
  ctx.setChromeClass('tips-window');
  const S = { sel: 'welcome' };
  root.innerHTML = `<div class="tips-app">
    <header class="tips-head"><div class="tips-brand"><img src="assets/icons/applications-tips.png" width="26" height="26" alt=""><span>Get Started</span></div><span class="tips-head-sub">Tips for Windows 11</span></header>
    <div class="tips-body"><nav class="tips-nav" id="tips-nav"></nav><main class="tips-main" id="tips-main"></main></div>
  </div>`;
  const navEl = root.querySelector('#tips-nav');
  const mainEl = root.querySelector('#tips-main');
  function render() {
    navEl.innerHTML = TIPS.map(t => `<button type="button" class="tips-nav-item ${S.sel === t.id ? 'active' : ''}" data-tip="${t.id}"><span class="tips-nav-icon" style="background:${t.color}"><span class="glyph">${t.glyph}</span></span><span>${esc(t.title)}</span></button>`).join('');
    const tip = TIPS.find(t => t.id === S.sel) || TIPS[0];
    mainEl.innerHTML = `<div class="tips-card"><div class="tips-hero" style="--c:${tip.color}"><span class="tips-hero-icon glyph">${tip.glyph}</span><h1>${esc(tip.title)}</h1></div><div class="tips-text">${esc(tip.body).split('\n').map(p => p ? `<p>${esc(p)}</p>` : '<br>').join('')}</div>${tip.action ? `<button type="button" class="btn primary tips-action" data-tip-action="${tip.action.type}">${esc(tip.action.label)}</button>` : ''}<div class="tips-pager"><button type="button" class="btn" data-tip-step="-1" ${TIPS.findIndex(t => t.id === tip.id) === 0 ? 'disabled' : ''}>Back</button><span>${TIPS.findIndex(t => t.id === tip.id) + 1} of ${TIPS.length}</span><button type="button" class="btn" data-tip-step="1" ${TIPS.findIndex(t => t.id === tip.id) === TIPS.length - 1 ? 'disabled' : ''}>Next</button></div></div>`;
    ctx.setTitle('Get Started');
  }
  root.addEventListener('click', e => {
    const t = e.target;
    const nav = t.closest('[data-tip]');
    if (nav) { S.sel = nav.dataset.tip; render(); return; }
    const step = t.closest('[data-tip-step]');
    if (step) {
      const i = TIPS.findIndex(x => x.id === S.sel);
      const ni = Math.max(0, Math.min(TIPS.length - 1, i + parseInt(step.dataset.tipStep, 10)));
      S.sel = TIPS[ni].id; render(); return;
    }
    const act = t.closest('[data-tip-action]');
    if (act) {
      const a = act.dataset.tipAction;
      if (a === 'start') document.getElementById('start-btn')?.click();
      else if (a === 'widgets') document.getElementById('weather-btn')?.click();
      else if (a === 'explorer') ctx.openApp('explorer', { view: 'home' });
      else if (a === 'settings') ctx.openApp('settings', { page: 'personalization' });
      else if (a === 'accounts') ctx.openApp('settings', { page: 'accounts' });
      else if (a === 'apps') { ctx.openApp('notepad'); setTimeout(() => ctx.openApp('calculator'), 200); }
    }
  });
  render();
  return {};
}
