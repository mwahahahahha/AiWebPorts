// Boot -> lock screen -> sign-in / first-run account setup -> welcome -> desktop.
import { getUsers, createUser, verifyUser, resetUserPassword, touchLastLogin, normalizeUsername } from './db.js';
import { getKv, setKv, state } from './state.js';
import { WALLPAPERS, G } from './data.js';
import { esc, fmtTime, fmtLongDate, sleep, clamp } from './util.js';
import { showDialog } from './ui.js';

const FAST = new URLSearchParams(location.search).get('fast') === '1';
const BOOT_MS = FAST ? 700 : 3200;
const WELCOME_MS = FAST ? 550 : 1900;
const SCREEN_FADE_MS = FAST ? 80 : 560;

let opts = {};
let lockOrigin = 'boot'; // boot | desktop | signout
let flowToken = 0;
let bootTimer = null;
let bootSkipArmed = false;
let unlocking = false;
let clockTimer = null;
let hintTimer1 = null, hintTimer2 = null;
let selectedUser = null;
let initialUsers = [];

const el = id => document.getElementById(id);
let bootEl, lockEl, signinEl, welcomeEl, shutdownEl, signinContent, switchBtn, lockTime, lockDate, lockHint;

function initDom() {
  bootEl = el('boot-screen');
  lockEl = el('lockscreen');
  signinEl = el('signin-screen');
  welcomeEl = el('welcome-screen');
  shutdownEl = el('shutdown-screen');
  signinContent = el('signin-content');
  switchBtn = el('signin-switch');
  lockTime = el('lock-time');
  lockDate = el('lock-date');
  lockHint = el('lock-hint');
}

function clearAuthTimer() { if (bootTimer) { clearTimeout(bootTimer); bootTimer = null; } }

function showOnly(name) {
  for (const id of ['boot-screen', 'lockscreen', 'signin-screen', 'welcome-screen', 'shutdown-screen']) {
    const node = el(id);
    if (node) node.classList.toggle('active', id === name);
  }
}
function clearScreens() {
  for (const id of ['boot-screen', 'lockscreen', 'signin-screen', 'welcome-screen', 'shutdown-screen']) {
    const node = el(id);
    if (node) node.classList.remove('active', 'working', 'off');
  }
  detachUnlock();
  detachBootSkip();
}

// ---------------------------------------------------------------------------
// Unlock handlers on lock screen
// ---------------------------------------------------------------------------
function armUnlock() {
  detachUnlock();
  lockEl.addEventListener('click', onLockActivate);
  window.addEventListener('keydown', onLockKey, true);
}
function detachUnlock() {
  if (!lockEl) return;
  lockEl.removeEventListener('click', onLockActivate);
  window.removeEventListener('keydown', onLockKey, true);
}
function onLockActivate(e) {
  e.preventDefault();
  unlockToSignIn();
}
function onLockKey(e) {
  if (e.key === 'F5' || e.key === 'F11' || e.key === 'F12' || e.ctrlKey || e.altKey || e.metaKey) return;
  if (['Shift', 'Tab', 'CapsLock', 'Escape'].includes(e.key)) return;
  e.preventDefault();
  unlockToSignIn();
}

function updateLockClock() {
  const now = new Date();
  if (lockTime) lockTime.textContent = fmtTime(now);
  if (lockDate) lockDate.textContent = fmtLongDate(now);
}

function resetLockHint() {
  if (!lockHint) return;
  clearTimeout(hintTimer1); clearTimeout(hintTimer2);
  lockHint.classList.remove('fade', 'gone');
  hintTimer1 = setTimeout(() => lockHint.classList.add('fade'), 3600);
  hintTimer2 = setTimeout(() => lockHint.classList.add('gone'), 6500);
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------
function detachBootSkip() {
  if (!bootSkipArmed) return;
  bootSkipArmed = false;
  bootEl.removeEventListener('click', onBootSkipClick);
  window.removeEventListener('keydown', onBootSkipKey, true);
}
function armBootSkip() {
  detachBootSkip();
  bootSkipArmed = true;
  bootEl.addEventListener('click', onBootSkipClick);
  window.addEventListener('keydown', onBootSkipKey, true);
}
function onBootSkipClick(e) {
  if (e.target.closest('.boot-skip')) return;
  finishBoot();
}
function onBootSkipKey(e) {
  if (e.key === 'F5' || e.key === 'F11' || e.key === 'F12' || e.key === 'Tab') return;
  e.preventDefault();
  finishBoot();
}

function prepareBootDom() {
  const center = bootEl.querySelector('.boot-center');
  center.innerHTML = `
    <div class="boot-logo" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
    <div class="boot-spinner" aria-hidden="true"><span></span><span></span><span></span><span></span><span></span></div>`;
}

export function startBoot() {
  flowToken++;
  clearAuthTimer();
  detachUnlock();
  detachBootSkip();
  unlocking = false;
  clearScreens();
  prepareBootDom();
  bootEl.classList.add('active');
  bootTimer = setTimeout(finishBoot, BOOT_MS);
  setTimeout(() => { if (bootEl.classList.contains('active')) armBootSkip(); }, 200);
}

function finishBoot() {
  if (!bootEl.classList.contains('active')) return;
  clearAuthTimer();
  detachBootSkip();
  flowToken++;
  // Show the lock screen underneath, then fade the boot screen away.
  lockOrigin = 'boot';
  signinEl.classList.remove('active');
  welcomeEl.classList.remove('active');
  lockEl.classList.add('active');
  bootEl.classList.remove('active');
  updateLockClock();
  resetLockHint();
  armUnlock();
}

// ---------------------------------------------------------------------------
// Lock -> sign-in
// ---------------------------------------------------------------------------
async function unlockToSignIn() {
  if (unlocking) return;
  if (!lockEl.classList.contains('active')) return;
  if (signinEl.classList.contains('active') && !lockEl.classList.contains('active')) return;
  unlocking = true;
  detachUnlock();
  const token = ++flowToken;
  resetLockHint();
  try {
    await renderSignIn({ preferred: null });
  } catch (err) {
    console.error(err);
  }
  if (token !== flowToken) { unlocking = false; return; }
  signinEl.classList.add('active');
  // The sign-in screen sits behind the lock screen; fading the lock reveals it with a cross-fade.
  requestAnimationFrame(() => {
    if (token === flowToken) lockEl.classList.remove('active');
  });
  unlocking = false;
}

// ---------------------------------------------------------------------------
// Sign-in rendering
// ---------------------------------------------------------------------------
function clearSwitch() {
  switchBtn.innerHTML = '';
  switchBtn.onclick = null;
}
function setSwitch(html, handler) {
  switchBtn.innerHTML = html;
  switchBtn.onclick = handler;
}

function setFooterSwitchForUsers(users, current = null) {
  if (!users.length) { clearSwitch(); return; }
  setSwitch(`${G.people ? `<span class="glyph">${G.people}</span>` : ''} Not you? Switch user`, () => renderAccountPicker(users));
}

async function renderSignIn({ preferred = null, message = '' } = {}) {
  const users = await getUsers();
  initialUsers = users;
  if (!users.length) {
    await renderSetup({ first: true, back: false });
    return;
  }
  const last = await getKv('lastUser', null);
  const pref = normalizeUsername(preferred);
  const user = users.find(u => u.username === pref) || users.find(u => u.username === last) || users[users.length - 1];
  selectedUser = user;

  signinContent.innerHTML = `
    <div class="signin-card">
      <div class="signin-avatar" aria-hidden="true"><span class="glyph">${G.person}</span></div>
      <div class="signin-name">${esc(user.displayName)}</div>
      <form class="signin-form" novalidate autocomplete="off">
        <div class="password-box">
          <input type="password" id="signin-password" placeholder="Password" aria-label="Password" autocomplete="off" spellcheck="false">
          <button type="submit" class="signin-submit" id="signin-submit" aria-label="Sign in"><span class="glyph">${G.forward}</span></button>
        </div>
        <div class="signin-error" id="signin-error" role="alert">${esc(message)}</div>
        <div class="signin-links">
          <button type="button" class="signin-link-btn" id="link-forgot">I forgot my password</button>
          <button type="button" class="signin-link-btn" id="link-options">Sign-in options</button>
        </div>
        <div class="signin-hint hidden" id="signin-hint"></div>
      </form>
    </div>`;

  setFooterSwitchForUsers(users, user);

  const form = signinContent.querySelector('.signin-form');
  const input = signinContent.querySelector('#signin-password');
  const box = signinContent.querySelector('.password-box');
  const errorEl = signinContent.querySelector('#signin-error');
  const hintEl = signinContent.querySelector('#signin-hint');
  const submitBtn = signinContent.querySelector('#signin-submit');
  let busy = false;

  const showError = text => { errorEl.textContent = text; };
  const shake = () => { box.classList.remove('shake'); void box.offsetWidth; box.classList.add('shake'); };

  setTimeout(() => { try { input.focus({ preventScroll: true }); } catch (_) { input.focus(); } }, FAST ? 30 : 380);

  form.addEventListener('submit', async e => {
    e.preventDefault();
    if (busy) return;
    const password = input.value;
    if (!password) { showError('Enter your password.'); shake(); input.focus(); return; }
    busy = true;
    submitBtn.classList.add('loading');
    submitBtn.innerHTML = `<span class="glyph">${G.refresh}</span>`;
    showError('');
    let res;
    try {
      res = await verifyUser(user.username, password);
    } catch (err) {
      console.error(err);
      res = { ok: false, reason: 'error' };
    }
    if (res.ok) {
      hintEl.classList.add('hidden');
      await completeSignIn(res.user, false);
      return;
    }
    busy = false;
    submitBtn.classList.remove('loading');
    submitBtn.innerHTML = `<span class="glyph">${G.forward}</span>`;
    showError('The password is incorrect. Try again.');
    if (res.user && res.user.hint) {
      hintEl.innerHTML = `Password hint: <b>${esc(res.user.hint)}</b>`;
      hintEl.classList.remove('hidden');
    } else if (res.user && !res.user.hint) {
      hintEl.textContent = 'This account has no password hint.';
      hintEl.classList.remove('hidden');
    }
    input.value = '';
    shake();
    input.focus();
  });

  input.addEventListener('input', () => { if (errorEl.textContent) showError(''); });

  signinContent.querySelector('#link-forgot').addEventListener('click', () => renderForgot(user));
  signinContent.querySelector('#link-options').addEventListener('click', () => {
    showDialog({
      title: 'Sign-in options', width: 440,
      body: `<div class="alert-message" style="font-weight:600">Password</div>
        <div class="alert-detail">This is a local account. Your password is checked against a salted hash stored in IndexedDB (database <b>win11-replica</b>, store <b>users</b>).<br><br>To add more sign-in choices or change your password, sign in and open <b>Settings › Accounts › Sign-in options</b>.</div>`,
      buttons: [{ label: 'OK', value: true, primary: true }],
    });
  });
}

async function renderAccountPicker(users) {
  if (!users || !users.length) users = await getUsers();
  if (!users.length) return renderSetup({ first: true, back: false });
  signinContent.innerHTML = `
    <div class="account-picker">
      <div class="account-picker-title">Choose an account</div>
      <div class="account-list">
        ${users.map(u => `<button type="button" class="account-pick" data-user="${esc(u.username)}">
          <span class="account-pick-avatar glyph">${G.person}</span>
          <span class="account-pick-meta"><span class="account-pick-name">${esc(u.displayName)}</span><span class="account-pick-user">${esc(u.username)} · Local account</span></span>
        </button>`).join('')}
        <button type="button" class="account-pick add" id="pick-add"><span class="glyph">${G.add}</span> Add account</button>
      </div>
    </div>`;
  signinContent.querySelectorAll('.account-pick[data-user]').forEach(btn => {
    btn.addEventListener('click', () => renderSignIn({ preferred: btn.dataset.user }));
  });
  signinContent.querySelector('#pick-add').addEventListener('click', () => renderSetup({ first: false, back: true }));
  setSwitch(`<span class="glyph">${G.back}</span> Back to sign in`, () => renderSignIn({ preferred: selectedUser?.username || null }));
}

// ---------------------------------------------------------------------------
// First-run setup / add account
// ---------------------------------------------------------------------------
async function renderSetup({ first = true, back = false } = {}) {
  const users = await getUsers();
  const canBack = back && users.length > 0;
  signinContent.innerHTML = `
    <div class="setup-card">
      <div class="setup-badge"><span class="glyph">${G.lock}</span> Local account · stored in IndexedDB</div>
      <h1 class="setup-title">${first ? 'Hi! Let’s set up your account' : 'Add an account'}</h1>
      <p class="setup-sub">${first ? 'Create the local account you will use to sign in to this PC. There is no online sign-in — everything stays in this browser.' : 'Create another local account. You can switch between accounts on the sign-in screen.'}</p>
      <form class="setup-form" novalidate autocomplete="off">
        <div class="full">
          <label class="field-label" for="su-name">Your name</label>
          <input class="text-field" id="su-name" type="text" placeholder="e.g. Alex Rivera" maxlength="40" spellcheck="false" autocomplete="off">
        </div>
        <div class="full">
          <label class="field-label" for="su-username">Username <small>2–20 characters</small></label>
          <input class="text-field" id="su-username" type="text" placeholder="e.g. alex" maxlength="20" spellcheck="false" autocomplete="off" autocapitalize="none">
        </div>
        <div>
          <label class="field-label" for="su-pass">Password</label>
          <input class="text-field" id="su-pass" type="password" placeholder="At least 4 characters" autocomplete="new-password">
        </div>
        <div>
          <label class="field-label" for="su-pass2">Confirm password</label>
          <input class="text-field" id="su-pass2" type="password" placeholder="Type it again" autocomplete="new-password">
        </div>
        <div class="full">
          <label class="field-label" for="su-hint">Password hint <small>optional</small></label>
          <input class="text-field" id="su-hint" type="text" placeholder="A clue that only you will understand" maxlength="80" autocomplete="off">
        </div>
        <div class="full setup-error" id="su-error" role="alert"></div>
        <div class="full setup-actions">
          <span></span>
          <button class="btn primary" id="su-submit" type="submit">${first ? 'Create account' : 'Add account'}</button>
        </div>
      </form>
      <div class="setup-note"><span class="glyph">${G.shield}</span><span>Your password is salted, hashed with PBKDF2-SHA256 and saved in the IndexedDB <b>users</b> store. No plain-text password is stored.</span></div>
    </div>`;

  if (canBack) setSwitch(`<span class="glyph">${G.back}</span> Back to sign in`, () => renderSignIn({ preferred: null }));
  else clearSwitch();

  const form = signinContent.querySelector('.setup-form');
  const nameI = signinContent.querySelector('#su-name');
  const userI = signinContent.querySelector('#su-username');
  const passI = signinContent.querySelector('#su-pass');
  const pass2I = signinContent.querySelector('#su-pass2');
  const hintI = signinContent.querySelector('#su-hint');
  const errEl = signinContent.querySelector('#su-error');
  const submitBtn = signinContent.querySelector('#su-submit');
  let autoUser = true;

  setTimeout(() => { try { nameI.focus({ preventScroll: true }); } catch (_) { nameI.focus(); } }, FAST ? 30 : 260);

  nameI.addEventListener('input', () => {
    if (!autoUser) return;
    const suggestion = nameI.value.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '').slice(0, 20);
    userI.value = suggestion;
  });
  userI.addEventListener('input', () => { autoUser = userI.value.trim() === ''; });
  [nameI, userI, passI, pass2I, hintI].forEach(inp => inp.addEventListener('input', () => {
    inp.classList.remove('invalid'); if (errEl.textContent) errEl.textContent = '';
  }));

  const fail = (msg, focusEl) => {
    errEl.textContent = msg;
    focusEl && focusEl.classList.add('invalid');
    focusEl && focusEl.focus();
  };

  let busy = false;
  form.addEventListener('submit', async e => {
    e.preventDefault();
    if (busy) return;
    const displayName = nameI.value.trim();
    const username = userI.value.trim();
    const password = passI.value;
    const confirm = pass2I.value;
    const hint = hintI.value.trim();
    if (!displayName) return fail('Enter your name.', nameI);
    if (displayName.length > 40) return fail('Your name must be 40 characters or fewer.', nameI);
    if (!/^[a-zA-Z0-9._-]{2,20}$/.test(username)) return fail('Username must be 2–20 characters using letters, numbers, dots, dashes or underscores.', userI);
    if (password.length < 4) return fail('Password must have at least 4 characters.', passI);
    if (password !== confirm) return fail('The passwords do not match.', pass2I);
    busy = true;
    submitBtn.disabled = true;
    submitBtn.textContent = 'Creating account…';
    try {
      const record = await createUser({ username, displayName, password, hint });
      await setKv('lastUser', record.username);
      await touchLastLogin(record.username);
      await completeSignIn(record, true);
    } catch (err) {
      busy = false;
      submitBtn.disabled = false;
      submitBtn.textContent = first ? 'Create account' : 'Add account';
      if (err && err.code === 'USERNAME_TAKEN') fail('That username is already in use. Pick another one.', userI);
      else fail('Could not create the account. Please try again.', userI);
    }
  });
}

// ---------------------------------------------------------------------------
// Forgot password (uses the stored hint)
// ---------------------------------------------------------------------------
async function renderForgot(user) {
  const hint = user.hint || '';
  signinContent.innerHTML = `
    <div class="setup-card narrow">
      <div class="setup-badge"><span class="glyph">${G.lock}</span> ${esc(user.displayName)} · ${esc(user.username)}</div>
      <h1 class="setup-title">Reset your password</h1>
      ${hint
        ? `<p class="setup-sub">Enter your password hint and choose a new password for this local account.</p>
           <div class="setup-forgot-hint">Password hint: <b>${esc(hint)}</b></div>
           <form class="setup-form" novalidate autocomplete="off">
             <div class="full"><label class="field-label" for="fg-hint">Hint answer</label><input class="text-field" id="fg-hint" type="text" placeholder="Type your hint" autocomplete="off" spellcheck="false"></div>
             <div><label class="field-label" for="fg-pass">New password</label><input class="text-field" id="fg-pass" type="password" placeholder="At least 4 characters" autocomplete="new-password"></div>
             <div><label class="field-label" for="fg-pass2">Confirm password</label><input class="text-field" id="fg-pass2" type="password" placeholder="Type it again" autocomplete="new-password"></div>
             <div class="full setup-error" id="fg-error" role="alert"></div>
             <div class="full setup-actions"><span></span><button class="btn primary" type="submit">Reset password</button></div>
           </form>`
        : `<p class="setup-sub">This account does not have a password hint, so it cannot be reset from the sign-in screen.</p>
           <div class="setup-note" style="border-top:0;margin-top:0;padding-top:0"><span class="glyph">${G.info}</span><span>Sign in with another account on this PC, then open Settings › Accounts › Other users to reset this password.</span></div>`}
    </div>`;
  setSwitch(`<span class="glyph">${G.back}</span> Back to sign in`, () => renderSignIn({ preferred: user.username }));

  const form = signinContent.querySelector('.setup-form');
  if (!form) return;
  const hintI = signinContent.querySelector('#fg-hint');
  const passI = signinContent.querySelector('#fg-pass');
  const pass2I = signinContent.querySelector('#fg-pass2');
  const errEl = signinContent.querySelector('#fg-error');
  const btn = form.querySelector('.btn.primary');
  setTimeout(() => hintI.focus(), 80);
  form.addEventListener('submit', async e => {
    e.preventDefault();
    errEl.textContent = '';
    if (hintI.value.trim().toLowerCase() !== hint.trim().toLowerCase()) {
      errEl.textContent = 'The hint answer does not match. Check the hint and try again.';
      hintI.focus(); return;
    }
    const p1 = passI.value, p2 = pass2I.value;
    if (p1.length < 4) { errEl.textContent = 'Password must have at least 4 characters.'; passI.focus(); return; }
    if (p1 !== p2) { errEl.textContent = 'The passwords do not match.'; pass2I.focus(); return; }
    btn.disabled = true; btn.textContent = 'Resetting…';
    const res = await resetUserPassword(user.username, p1);
    if (res.ok) await renderSignIn({ preferred: user.username, message: 'Password updated. Sign in with your new password.' });
    else { btn.disabled = false; btn.textContent = 'Reset password'; errEl.textContent = 'Could not reset the password. Try again.'; }
  });
}

// ---------------------------------------------------------------------------
// Welcome + session hand-off
// ---------------------------------------------------------------------------
async function completeSignIn(user, newAccount = false) {
  flowToken++;
  const myToken = flowToken;
  detachUnlock();
  clearAuthTimer();
  const unlock = lockOrigin === 'desktop';
  try { await touchLastLogin(user.username); } catch (_) {}
  try { await setKv('lastUser', user.username); } catch (_) {}
  selectedUser = user;

  const welcomeName = el('welcome-name');
  const welcomeStatus = el('welcome-status');
  const welcomeBg = welcomeEl.querySelector('.welcome-bg');
  if (welcomeName) welcomeName.textContent = user.displayName;
  if (welcomeStatus) welcomeStatus.textContent = unlock ? 'Welcome back' : 'Welcome';
  const wp = WALLPAPERS.find(w => w.id === state.settings.wallpaper) || WALLPAPERS[0];
  if (welcomeBg) welcomeBg.style.backgroundImage = `url('${wp.file}')`;

  for (const id of ['boot-screen', 'lockscreen', 'signin-screen', 'shutdown-screen']) el(id)?.classList.remove('active');
  welcomeEl.classList.add('active');

  const t0 = performance.now();
  try {
    await opts.onSignedIn(user, { unlock, newAccount });
  } catch (err) {
    console.error('onSignedIn failed', err);
  }
  if (myToken !== flowToken) return;
  const min = FAST ? 450 : (unlock ? 800 : WELCOME_MS);
  const elapsed = performance.now() - t0;
  if (elapsed < min) await sleep(min - elapsed);
  if (myToken !== flowToken) return;
  welcomeEl.classList.remove('active');
  setTimeout(() => {
    if (!welcomeEl.classList.contains('active')) clearScreens();
  }, SCREEN_FADE_MS + 120);
}

// Public entry points used by the shell / main
export function lockFromDesktop() {
  if (!state.user) return;
  flowToken++;
  unlocking = false;
  clearAuthTimer();
  detachUnlock();
  signinEl.classList.remove('active');
  welcomeEl.classList.remove('active');
  shutdownEl.classList.remove('active', 'working', 'off');
  lockOrigin = 'desktop';
  updateLockClock();
  resetLockHint();
  lockEl.classList.add('active');
  armUnlock();
}

export async function signOutToSignIn(username = null) {
  flowToken++;
  unlocking = false;
  clearAuthTimer();
  detachUnlock();
  clearScreens();
  lockOrigin = 'signout';
  await renderSignIn({ preferred: username });
  signinEl.classList.add('active');
}

export async function showAccountPicker() {
  flowToken++;
  unlocking = false;
  clearAuthTimer();
  detachUnlock();
  clearScreens();
  lockOrigin = 'signout';
  const users = await getUsers();
  if (!users.length) await renderSetup({ first: true, back: false });
  else await renderAccountPicker(users);
  signinEl.classList.add('active');
}

export async function signInAnotherUser(username = null) {
  flowToken++;
  unlocking = false;
  clearAuthTimer();
  detachUnlock();
  clearScreens();
  lockOrigin = 'signout';
  await renderSignIn({ preferred: username });
  signinEl.classList.add('active');
}

export async function restartSystem() {
  flowToken++;
  unlocking = false;
  clearAuthTimer();
  detachUnlock();
  detachBootSkip();
  const myToken = flowToken;
  try { await opts.onReset && opts.onReset(); } catch (e) { console.error(e); }
  clearScreens();
  el('shutdown-text').textContent = 'Restarting';
  shutdownEl.classList.add('active', 'working');
  await sleep(FAST ? 450 : 1700);
  if (myToken !== flowToken) return;
  shutdownEl.classList.remove('working');
  startBoot();
}

export async function shutdownSystem() {
  flowToken++;
  unlocking = false;
  clearAuthTimer();
  detachUnlock();
  detachBootSkip();
  try { await opts.onReset && opts.onReset(); } catch (e) { console.error(e); }
  clearScreens();
  el('shutdown-text').textContent = 'Shutting down';
  shutdownEl.classList.add('active', 'working');
  await sleep(FAST ? 450 : 1900);
  shutdownEl.classList.remove('working');
  shutdownEl.classList.add('off');
}

export async function sleepSystem() {
  lockFromDesktop();
}

export function initAuth(options = {}) {
  opts = options;
  initDom();
  updateLockClock();
  if (clockTimer) clearInterval(clockTimer);
  clockTimer = setInterval(updateLockClock, 1000);
  el('boot-skip')?.addEventListener('click', e => { e.stopPropagation(); finishBoot(); });
  el('power-on')?.addEventListener('click', () => {
    if (!shutdownEl.classList.contains('off')) return;
    shutdownEl.classList.remove('off', 'active');
    startBoot();
  });
  // Lock screen icon buttons should not open sign-in on their own; clicking anywhere does.
  lockEl.querySelectorAll('.lock-icon-btn').forEach(b => b.addEventListener('click', e => e.stopPropagation()));
  signinEl.querySelectorAll('.lock-icon-btn').forEach(b => b.addEventListener('click', e => e.stopPropagation()));
}
