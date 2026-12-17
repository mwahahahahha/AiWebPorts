// Settings — Windows 11 style hub with working personalization, accounts and system pages.
import { G, WALLPAPERS, ACCENTS, APPS, appMeta } from '../data.js';
import { state as appState, setSetting, setManySettings } from '../state.js';
import * as VFS from '../vfs.js';
import { changeUserPassword, resetUserPassword, updateUserProfile, getUsers } from '../db.js';
import { esc, formatBytes, fmtDateTime, fmtTime, fmtLongDateYear, initialsOf, clamp } from '../util.js';
import { showDialog, showAlert, showToast, showConfirm } from '../ui.js';

const PAGES = [
  { id: 'home', label: 'Home', glyph: G.home },
  { id: 'system', label: 'System', glyph: G.display },
  { id: 'bluetooth', label: 'Bluetooth & devices', glyph: G.bluetooth },
  { id: 'network', label: 'Network & internet', glyph: G.wifi },
  { id: 'personalization', label: 'Personalization', glyph: G.brush },
  { id: 'apps', label: 'Apps', glyph: G.bag },
  { id: 'accounts', label: 'Accounts', glyph: G.person },
  { id: 'time', label: 'Time & language', glyph: G.time },
  { id: 'gaming', label: 'Gaming', glyph: G.game },
  { id: 'accessibility', label: 'Accessibility', glyph: G.accessibility },
  { id: 'privacy', label: 'Privacy & security', glyph: G.shield },
  { id: 'update', label: 'Windows Update', glyph: G.refresh },
];

const DEVICES = [
  { id: 'headphones', name: 'Surface Headphones 2', type: 'Audio', icon: 'assets/icons/files-audio.png', connected: true, battery: 82 },
  { id: 'controller', name: 'Xbox Wireless Controller', type: 'Bluetooth', icon: 'assets/icons/app-xbox.svg', connected: false, battery: 64 },
  { id: 'mouse', name: 'Logitech MX Master 3', type: 'Bluetooth', icon: 'assets/icons/devices-monitors-personalization.png', connected: true, battery: 91 },
];

export async function mountSettings(ctx) {
  const root = ctx.root;
  ctx.setChromeClass('settings-window');
  const S = { page: 'home', query: '', devices: DEVICES.map(d => ({ ...d })), updateState: 'idle', lastChecked: Date.now() - 86400000 * 2, textScale: 100 };
  const user = () => appState.user || { displayName: 'User', username: 'user', avatarHue: 210 };
  const st = () => appState.settings;

  root.innerHTML = `<div class="settings-app">
    <aside class="set-side">
      <div class="set-user"><span class="avatar set-avatar" id="set-avatar"></span><div class="set-user-meta"><div class="set-user-name" id="set-user-name"></div><div class="set-user-mail" id="set-user-mail"></div></div></div>
      <div class="set-search"><span class="glyph">${G.search}</span><input id="set-search" type="text" placeholder="Find a setting" spellcheck="false" autocomplete="off" aria-label="Find a setting"></div>
      <nav class="set-nav" id="set-nav" aria-label="Settings categories"></nav>
    </aside>
    <main class="set-main">
      <header class="set-header"><button type="button" class="set-back" id="set-back" aria-label="Back"><span class="glyph">${G.back}</span></button><h1 id="set-title">Settings</h1></header>
      <div class="set-content" id="set-content"></div>
    </main>
  </div>`;

  const $ = sel => root.querySelector(sel);
  const content = $('#set-content');

  function avatarHtml(u, cls = '') {
    return `<span class="avatar ${cls}" style="--hue:${u.avatarHue ?? 210}">${esc(initialsOf(u.displayName || u.username))}</span>`;
  }
  function renderUser() {
    const u = user();
    const av = $('#set-avatar');
    if (av) { av.className = 'avatar set-avatar'; av.style.setProperty('--hue', u.avatarHue ?? 210); av.textContent = initialsOf(u.displayName || u.username); }
    $('#set-user-name').textContent = u.displayName || u.username;
    $('#set-user-mail').textContent = `${u.username}@local`;
  }
  function renderNav() {
    const q = S.query.trim().toLowerCase();
    const list = PAGES.filter(p => !q || p.label.toLowerCase().includes(q) || p.id.includes(q));
    $('#set-nav').innerHTML = list.map(p => `<button type="button" class="set-nav-item ${S.page === p.id ? 'active' : ''}" data-page="${p.id}"><span class="glyph">${p.glyph}</span><span>${esc(p.label)}</span></button>`).join('') || `<div class="set-nav-empty">No settings found</div>`;
  }

  // ---------------------------------------------------------------- building blocks
  const toggle = (key, checked) => `<label class="toggle"><input type="checkbox" data-toggle="${key}" ${checked ? 'checked' : ''} aria-label="${key}"><span class="toggle-track"></span></label>`;
  function row(title, sub, control, extra = '') {
    return `<div class="set-row ${extra}"><div class="set-row-text"><div class="set-row-title">${title}</div>${sub ? `<div class="set-row-sub">${sub}</div>` : ''}</div><div class="set-row-control">${control}</div></div>`;
  }
  function card(title, sub, inner, cls = '') {
    return `<section class="set-card ${cls}">${title ? `<div class="set-card-head"><div class="set-card-title">${title}</div>${sub ? `<div class="set-card-sub">${sub}</div>` : ''}</div>` : ''}${inner}</section>`;
  }
  function linkRow(title, sub, action, value = '') {
    return `<button type="button" class="set-link-row" data-action="${action}"><span class="set-link-icon glyph">${G.chevronRight}</span><span class="set-link-text"><span class="set-row-title">${title}</span>${sub ? `<span class="set-row-sub">${sub}</span>` : ''}</span>${value ? `<span class="set-link-value">${value}</span>` : ''}</button>`;
  }
  function slider(key, value, min = 0, max = 100, step = 1) {
    return `<div class="set-slider"><input type="range" min="${min}" max="${max}" step="${step}" value="${value}" data-range="${key}" aria-label="${key}"><span class="set-slider-val" data-val="${key}">${value}</span></div>`;
  }

  // ---------------------------------------------------------------- pages
  function pageHome() {
    const u = user();
    const s = st();
    const drive = VFS.getNode('C:');
    const total = drive?.total || 512 * 1024 ** 3, free = drive?.free || 326 * 1024 ** 3;
    const usedPct = clamp(100 - free / total * 100, 0, 100);
    const wp = WALLPAPERS.find(w => w.id === s.wallpaper) || WALLPAPERS[0];
    return `<div class="set-home">
      <div class="set-home-hero">
        ${card('', '', `<div class="set-hero-user">${avatarHtml(u, 'set-hero-avatar')}<div><div class="set-hero-name">${esc(u.displayName || u.username)}</div><div class="set-hero-sub">${esc(u.username)}@local · Local account</div></div></div><button type="button" class="btn" data-action="accounts">Manage account</button>`, 'set-hero-card')}
      </div>
      <div class="set-home-grid">
        ${card('', '', `<div class="set-mini-head"><span class="set-mini-icon" style="background-image:url('${esc(wp.thumb)}')"></span><div><div class="set-mini-title">Personalization</div><div class="set-mini-sub">${esc(wp.label)} · ${s.theme === 'dark' ? 'Dark' : 'Light'} mode</div></div></div><button type="button" class="btn" data-page="personalization">Personalize</button>`, 'set-mini-card')}
        ${card('', '', `<div class="set-mini-head"><span class="set-mini-glyph glyph" style="color:#0078d4">${G.wifi}</span><div><div class="set-mini-title">Network & internet</div><div class="set-mini-sub">${s.wifi ? 'Bloom-5G · Connected' : 'Wi-Fi is off'}</div></div></div><button type="button" class="btn" data-page="network">View</button>`, 'set-mini-card')}
        ${card('', '', `<div class="set-mini-head"><span class="set-mini-glyph glyph" style="color:#107c10">${G.refresh}</span><div><div class="set-mini-title">Windows Update</div><div class="set-mini-sub">${S.updateState === 'checking' ? 'Checking for updates…' : 'You’re up to date'}</div></div></div><button type="button" class="btn" data-page="update">Check</button>`, 'set-mini-card')}
        ${card('', '', `<div class="set-mini-head"><span class="set-mini-glyph glyph" style="color:#8764b8">${G.bluetooth}</span><div><div class="set-mini-title">Bluetooth & devices</div><div class="set-mini-sub">${s.bluetooth ? S.devices.filter(d => d.connected).length + ' connected' : 'Bluetooth is off'}</div></div></div><button type="button" class="btn" data-page="bluetooth">View</button>`, 'set-mini-card')}
        ${card('', '', `<div class="set-mini-head"><span class="set-mini-glyph glyph" style="color:#ca5010">${G.display}</span><div><div class="set-mini-title">Display</div><div class="set-mini-sub">Brightness ${s.brightness}% · Night light ${s.nightLight ? 'on' : 'off'}</div></div></div><button type="button" class="btn" data-page="system">View</button>`, 'set-mini-card')}
        ${card('', '', `<div class="set-mini-head"><span class="set-mini-glyph glyph" style="color:#038387">${G.devices}</span><div><div class="set-mini-title">Storage</div><div class="set-mini-sub">${formatBytes(free)} free of ${formatBytes(total)}</div></div></div><div class="set-mini-bar"><span style="width:${usedPct.toFixed(1)}%"></span></div>`, 'set-mini-card')}
      </div>
      ${card('Devices', '', `<div class="set-device-strip">${S.devices.map(d => `<div class="set-device-chip"><img src="${esc(d.icon)}" width="28" height="28" alt=""><div><div class="set-row-title">${esc(d.name)}</div><div class="set-row-sub">${d.connected ? 'Connected' : 'Paired'}</div></div></div>`).join('')}</div>`)}
    </div>`;
  }

  function pageSystem() {
    const s = st();
    const drive = VFS.getNode('C:');
    const total = drive?.total || 512 * 1024 ** 3, free = drive?.free || 326 * 1024 ** 3;
    const usedPct = clamp(100 - free / total * 100, 0, 100);
    return `<div class="set-page">
      ${card('Display', 'Brightness, night light and scale', `
        ${row('Brightness', 'Adjust the brightness of the built-in display', slider('brightness', s.brightness))}
        ${row('Night light', 'Use warmer colors to help you sleep', toggle('nightLight', s.nightLight))}
        ${row('Scale', 'Change the size of text, apps and other items', `<select class="text-field set-select" data-select="scale"><option value="100" ${S.textScale === 100 ? 'selected' : ''}>100% (Recommended)</option><option value="125" ${S.textScale === 125 ? 'selected' : ''}>125%</option><option value="150" ${S.textScale === 150 ? 'selected' : ''}>150%</option></select>`)}
      `)}
      ${card('Sound', 'Volume and output', `
        ${row('Volume', 'Adjust the system volume', slider('volume', s.volume))}
        ${row('Mute', 'Silence all system sounds', toggle('muted', s.muted))}
        ${row('Output device', 'Choose where sound plays', `<span class="set-value">Speakers (Realtek Audio)</span>`)}
      `)}
      ${card('Power & battery', 'Battery level and power mode', `
        ${row('Battery level', 'Estimated 6 hours 20 minutes remaining', `<div class="set-battery"><span class="glyph">${G.battery || G.devices}</span><b>87%</b></div>`)}
        ${row('Battery saver', 'Limit background activity to save power', toggle('batterySaver', s.batterySaver))}
      `)}
      ${card('Storage', 'Local Disk (C:)', `
        <div class="set-storage"><div class="set-storage-bar"><span style="width:${usedPct.toFixed(1)}%"></span></div><div class="set-storage-legend"><span>${formatBytes(total - free)} used</span><span>${formatBytes(free)} free</span></div></div>
        ${linkRow('Storage sense', 'Automatically free up space', 'storage-sense')}
        ${linkRow('Temporary files', 'Clean up temporary files', 'temp-files')}
      `)}
      ${card('About', 'Device and Windows specifications', `
        <div class="set-about-grid">
          <div><span>Device name</span><b>DESKTOP-BLOOM11</b></div>
          <div><span>Processor</span><b>Intel Core i7-13700K @ 3.40 GHz</b></div>
          <div><span>Installed RAM</span><b>32.0 GB</b></div>
          <div><span>Edition</span><b>Windows 11 Pro</b></div>
          <div><span>Version</span><b>24H2</b></div>
          <div><span>OS build</span><b>26100.2894</b></div>
          <div><span>System type</span><b>64-bit operating system, x64-based processor</b></div>
          <div><span>Computer name</span><b>DESKTOP-BLOOM11</b></div>
        </div>
      `)}
    </div>`;
  }

  function pageBluetooth() {
    const s = st();
    return `<div class="set-page">
      ${card('', '', row('Bluetooth', 'Discover and connect to nearby devices', toggle('bluetooth', s.bluetooth)))}
      ${card('Devices', `${S.devices.length} devices`, `<div class="set-device-list">${S.devices.map(d => `<div class="set-device-row"><img src="${esc(d.icon)}" width="36" height="36" alt=""><div class="set-device-info"><div class="set-row-title">${esc(d.name)}</div><div class="set-row-sub">${d.connected ? 'Connected' : 'Paired'} · Battery ${d.battery}%</div></div><button type="button" class="btn" data-device="${d.id}" ${s.bluetooth ? '' : 'disabled'}>${d.connected ? 'Disconnect' : 'Connect'}</button></div>`).join('')}</div>`)}
      ${card('', '', `<button type="button" class="btn primary" data-action="add-device"><span class="glyph">${G.add}</span>Add device</button>`)}
    </div>`;
  }

  function pageNetwork() {
    const s = st();
    return `<div class="set-page">
      ${card('', '', `
        ${row('Wi-Fi', s.wifi ? 'Connected to Bloom-5G' : 'Wi-Fi is off', toggle('wifi', s.wifi))}
        ${row('Ethernet', 'Connected · 1 Gbps', `<span class="set-status-dot on"></span><span class="set-value">Connected</span>`)}
        ${row('Airplane mode', 'Stop all wireless communication', toggle('airplane', s.airplane))}
      `)}
      ${card('Wi-Fi', 'Known networks', `<div class="set-network-row"><span class="set-wifi-icon glyph">${G.wifi}</span><div class="set-device-info"><div class="set-row-title">Bloom-5G</div><div class="set-row-sub">Secured · Connected</div></div><button type="button" class="btn" data-action="wifi-props">Properties</button></div>`)}
      ${card('Advanced network settings', '', `
        ${linkRow('Network adapters', 'Wi-Fi, Ethernet', 'adapters')}
        ${linkRow('Network properties', 'IPv4 address, DNS servers, gateway', 'net-props')}
      `)}
    </div>`;
  }

  function pagePersonalization() {
    const s = st();
    return `<div class="set-page">
      ${card('Background', 'Choose a wallpaper for your desktop', `<div class="set-walls">${WALLPAPERS.map(w => `<button type="button" class="set-wall ${s.wallpaper === w.id ? 'active' : ''}" data-wallpaper="${w.id}"><img src="${esc(w.thumb)}" alt="${esc(w.label)}"><span>${esc(w.name)}</span></button>`).join('')}</div>`)}
      ${card('Colors', 'Choose your mode and accent color', `
        <div class="set-theme-row">
          <button type="button" class="set-theme-card ${s.theme === 'light' ? 'active' : ''}" data-theme="light"><span class="set-theme-prev light"><span class="tp-win"></span></span><span>Light</span></button>
          <button type="button" class="set-theme-card ${s.theme === 'dark' ? 'active' : ''}" data-theme="dark"><span class="set-theme-prev dark"><span class="tp-win"></span></span><span>Dark</span></button>
        </div>
        <div class="set-accent-label">Accent color</div>
        <div class="set-accents">${ACCENTS.map(a => `<button type="button" class="set-accent ${s.accent.toLowerCase() === a.value.toLowerCase() ? 'active' : ''}" data-accent="${a.value}" data-accent-name="${esc(a.name)}" style="--sw:${a.value}" title="${esc(a.name)}" aria-label="${esc(a.name)}"></button>`).join('')}</div>
        ${row('Transparency effects', 'Make windows and surfaces translucent', toggle('transparency', s.transparency))}
      `)}
      ${card('Taskbar', 'Alignment and desktop icon size', `
        <div class="set-seg-row"><span class="set-row-title">Taskbar alignment</span><div class="set-seg"><button type="button" class="${s.taskbarAlign === 'left' ? 'active' : ''}" data-align="left">Left</button><button type="button" class="${s.taskbarAlign === 'center' ? 'active' : ''}" data-align="center">Center</button></div></div>
        <div class="set-seg-row"><span class="set-row-title">Desktop icon size</span><div class="set-seg"><button type="button" class="${s.iconSize === 'small' ? 'active' : ''}" data-iconsize="small">Small</button><button type="button" class="${s.iconSize === 'medium' ? 'active' : ''}" data-iconsize="medium">Medium</button><button type="button" class="${s.iconSize === 'large' ? 'active' : ''}" data-iconsize="large">Large</button></div></div>
        ${row('Show animations', 'Play window, menu and flyout animations', toggle('animations', s.animations))}
      `)}
    </div>`;
  }

  function pageApps() {
    const list = Object.entries(APPS).filter(([, a]) => !a.hidden);
    return `<div class="set-page">
      ${card('Installed apps', `${list.length} apps`, `<div class="set-app-list">${list.map(([id, a]) => `<div class="set-app-row"><img src="${esc(a.icon)}" width="32" height="32" alt=""><div class="set-device-info"><div class="set-row-title">${esc(a.name)}</div><div class="set-row-sub">${esc(a.category)} · ${(12 + (id.length * 7) % 180)} MB</div></div><button type="button" class="btn" data-open-app="${id}">Open</button><button type="button" class="btn" data-app-options="${id}"><span class="glyph">${G.more}</span></button></div>`).join('')}</div>`)}
    </div>`;
  }

  function pageAccounts() {
    const u = user();
    return `<div class="set-page">
      ${card('', '', `<div class="set-account-hero">${avatarHtml(u, 'set-account-avatar')}<div class="set-device-info"><div class="set-account-name">${esc(u.displayName || u.username)}</div><div class="set-row-sub">Local account · ${esc(u.username)}</div><div class="set-row-sub">Password protected with a salted hash in IndexedDB</div></div></div>
        <div class="set-account-actions"><button type="button" class="btn" data-action="change-password">Change password</button><button type="button" class="btn" data-action="change-name">Change display name</button><button type="button" class="btn" data-action="avatar-color">Change avatar color</button></div>`)}
      ${card('Sign-in options', 'Ways to sign in to this PC', `
        ${row('Password', 'Sign in with your account password', `<span class="set-value">Required</span>`)}
        ${row('Require sign-in', 'Require sign-in when the PC wakes from sleep', `<span class="set-value">Always</span>`)}
      `)}
      ${card('Other users', 'Other accounts on this PC', `<div id="set-other-users" class="set-other-users"><div class="set-row-sub">Loading…</div></div><div class="set-account-actions"><button type="button" class="btn" data-action="switch-user">Switch user</button><button type="button" class="btn" data-action="signout">Sign out</button></div>`)}
    </div>`;
  }

  function pageTime() {
    const s = st();
    const now = new Date();
    return `<div class="set-page">
      ${card('Date & time', 'Current time on this PC', `
        <div class="set-clock"><div class="set-clock-time">${esc(fmtTime(now))}</div><div class="set-clock-date">${esc(fmtLongDateYear(now))}</div></div>
        ${row('Set time automatically', 'Sync the clock with the network time server', toggle('timeAuto', true))}
        ${row('Time zone', 'Choose your local time zone', `<select class="text-field set-select" data-select="timezone"><option>(UTC-08:00) Pacific Time</option><option selected>(UTC-05:00) Eastern Time</option><option>(UTC+00:00) UTC</option><option>(UTC+01:00) Central European Time</option></select>`)}
      `)}
      ${card('Language & region', '', `
        ${row('Windows display language', 'Language used by Windows', `<span class="set-value">English (United States)</span>`)}
        ${row('Country or region', 'Home region', `<span class="set-value">United States</span>`)}
        ${row('Regional format', 'Date and number formats', `<span class="set-value">English (United States)</span>`)}
        ${row('Weather units', 'Temperature scale on the taskbar', `<div class="set-seg"><button type="button" class="${s.weatherUnit === 'fahrenheit' ? 'active' : ''}" data-weather-unit="fahrenheit">°F</button><button type="button" class="${s.weatherUnit === 'celsius' ? 'active' : ''}" data-weather-unit="celsius">°C</button></div>`)}
      `)}
    </div>`;
  }

  function pageGaming() {
    const s = st();
    return `<div class="set-page">
      ${card('Xbox Game Bar', 'Record and share game clips', `${row('Game Bar', 'Open Game Bar with the Xbox button', toggle('gameBar', s.gameBar))}`)}
      ${card('Captures', 'Record and screenshot gameplay', `${row('Captures', 'Record game clips and take screenshots', toggle('captures', s.captures))}`)}
      ${card('Xbox Game Pass', 'Play hundreds of high-quality games', `<div class="set-gaming-card"><img src="assets/icons/app-xbox.svg" width="56" height="56" alt=""><div class="set-device-info"><div class="set-row-title">Xbox app</div><div class="set-row-sub">Manage your games and social activity</div></div><button type="button" class="btn primary" data-open-app="xbox">Open Xbox</button></div>`)}
    </div>`;
  }

  function pageAccessibility() {
    const s = st();
    return `<div class="set-page">
      ${card('Vision', 'Display and text options', `
        ${row('Text size', 'Make text bigger across Windows', slider('textScale', S.textScale, 100, 150, 5))}
        ${row('Animation effects', 'Show animations in Windows', toggle('animations', s.animations))}
        ${row('Transparency effects', 'Make windows translucent', toggle('transparency', s.transparency))}
        ${row('Night light', 'Use warmer colors', toggle('nightLight', s.nightLight))}
      `)}
      ${card('Hearing', 'Audio options', `${row('Mono audio', 'Combine left and right channels', toggle('monoAudio', false))}`)}
      ${card('Interaction', 'Keyboard, mouse and speech', `
        ${row('Narrator', 'Read text on the screen aloud', toggle('narrator', false))}
        ${row('Magnifier', 'Zoom in on the screen', toggle('magnifier', false))}
        ${row('Sticky keys', 'Use one key at a time for shortcuts', toggle('stickyKeys', false))}
      `)}
    </div>`;
  }

  function pagePrivacy() {
    const s = st();
    return `<div class="set-page">
      ${card('Windows Security', 'Protection for your device', `<div class="set-security"><span class="set-security-icon glyph">${G.shield}</span><div class="set-device-info"><div class="set-row-title">No action needed</div><div class="set-row-sub">Virus & threat protection, firewall and network protection are on.</div></div><button type="button" class="btn" data-action="security">Open Windows Security</button></div>`)}
      ${card('App permissions', 'Control what apps can access', `
        ${row('Location', 'Let apps use your location', toggle('location', s.location))}
        ${row('Diagnostic data', 'Send optional diagnostic data to Microsoft', toggle('diagnostics', s.diagnostics))}
        ${row('Personalized ads', 'Show ads based on your interests', toggle('personalizedAds', s.personalizedAds))}
      `)}
      ${card('General', '', `${row('Notifications', 'Allow apps to send notifications', toggle('notifications', s.notifications))}${row('Focus assist', 'Reduce distractions', toggle('focusAssist', s.focusAssist))}`)}
    </div>`;
  }

  function pageUpdate() {
    const checking = S.updateState === 'checking';
    return `<div class="set-page">
      ${card('', '', `<div class="set-update-hero"><span class="set-update-icon glyph ${checking ? 'spin' : ''}">${checking ? G.refresh : G.check}</span><div><div class="set-update-title">${checking ? 'Checking for updates…' : 'You’re up to date'}</div><div class="set-row-sub">Last checked: ${esc(fmtDateTime(S.lastChecked))}</div></div><button type="button" class="btn primary" data-action="check-updates" ${checking ? 'disabled' : ''}>${checking ? 'Checking…' : 'Check for updates'}</button></div>`)}
      ${card('Update history', 'Recent updates installed on this PC', `<div class="set-update-list">
        <div class="set-update-row"><span class="glyph">${G.check}</span><div><div class="set-row-title">2026-12 Cumulative Update for Windows 11 Version 24H2 (KB5048685)</div><div class="set-row-sub">Successfully installed · December 10, 2026</div></div></div>
        <div class="set-update-row"><span class="glyph">${G.check}</span><div><div class="set-row-title">Security Intelligence Update for Microsoft Defender Antivirus (KB2267602)</div><div class="set-row-sub">Successfully installed · December 8, 2026</div></div></div>
        <div class="set-update-row"><span class="glyph">${G.check}</span><div><div class="set-row-title">Windows Malicious Software Removal Tool x64 (KB890830)</div><div class="set-row-sub">Successfully installed · December 5, 2026</div></div></div>
      </div>`)}
      ${card('More options', '', `
        ${linkRow('Pause updates', 'Pause for 1 week', 'pause-updates')}
        ${linkRow('Update history', 'View installed updates', 'update-history')}
        ${linkRow('Advanced options', 'Delivery optimization, optional updates', 'update-advanced')}
      `)}
    </div>`;
  }

  const RENDERERS = {
    home: pageHome, system: pageSystem, bluetooth: pageBluetooth, network: pageNetwork,
    personalization: pagePersonalization, apps: pageApps, accounts: pageAccounts, time: pageTime,
    gaming: pageGaming, accessibility: pageAccessibility, privacy: pagePrivacy, update: pageUpdate,
  };

  function renderPage() {
    const meta = PAGES.find(p => p.id === S.page) || PAGES[0];
    $('#set-title').textContent = meta.label;
    $('#set-back').style.visibility = S.page === 'home' ? 'hidden' : 'visible';
    content.innerHTML = (RENDERERS[S.page] || pageHome)();
    content.scrollTop = 0;
    renderNav();
    if (S.page === 'accounts') loadOtherUsers();
    ctx.setTitle('Settings');
  }
  function go(page) {
    if (!RENDERERS[page]) page = 'home';
    S.page = page;
    renderPage();
  }

  async function loadOtherUsers() {
    const box = root.querySelector('#set-other-users');
    if (!box) return;
    try {
      const users = await getUsers();
      const cur = user().username;
      const others = users.filter(u => u.username !== cur);
      box.innerHTML = others.length
        ? others.map(u => `<div class="set-device-row">${avatarHtml(u, 'set-small-avatar')}<div class="set-device-info"><div class="set-row-title">${esc(u.displayName || u.username)}</div><div class="set-row-sub">${esc(u.username)} · Local account</div></div><button type="button" class="btn" data-reset-user="${esc(u.username)}">Reset password</button></div>`).join('')
        : `<div class="set-row-sub">No other users yet. Sign out and choose “Add account” on the sign-in screen to create one.</div>`;
    } catch (_) { box.innerHTML = `<div class="set-row-sub">Could not load other users.</div>`; }
  }

  // ---------------------------------------------------------------- actions
  async function changePasswordDialog() {
    const u = user();
    const res = await showDialog({
      title: 'Change password', width: 440,
      body: `<div class="set-form">
        <label class="field-label">Current password</label><input class="text-field" id="cp-current" type="password" autocomplete="current-password">
        <label class="field-label" style="margin-top:12px">New password</label><input class="text-field" id="cp-new" type="password" autocomplete="new-password">
        <label class="field-label" style="margin-top:12px">Confirm new password</label><input class="text-field" id="cp-confirm" type="password" autocomplete="new-password">
        <div class="field-error" id="cp-error"></div>
        <div class="field-hint">Your password is stored as a salted PBKDF2 hash in IndexedDB. It is never saved as plain text.</div>
      </div>`,
      buttons: [
        { label: 'Cancel', value: null },
        { label: 'Save', primary: true, onClick: async ({ dialog }) => {
          const cur = dialog.querySelector('#cp-current').value;
          const nw = dialog.querySelector('#cp-new').value;
          const cf = dialog.querySelector('#cp-confirm').value;
          const err = dialog.querySelector('#cp-error');
          if (!cur) { err.textContent = 'Enter your current password.'; return false; }
          if (nw.length < 4) { err.textContent = 'The new password must be at least 4 characters.'; return false; }
          if (nw !== cf) { err.textContent = 'The new passwords do not match.'; return false; }
          const out = await changeUserPassword(u.username, cur, nw);
          if (!out.ok) { err.textContent = out.reason === 'incorrect' ? 'The current password is not correct.' : 'Could not change the password.'; return false; }
          showToast({ title: 'Password changed', body: 'Use your new password the next time you sign in.', icon: appMeta('settings').icon });
          return true;
        } },
      ],
    });
    return res;
  }

  async function changeNameDialog() {
    const u = user();
    const res = await showDialog({
      title: 'Change display name', width: 420,
      body: `<label class="field-label">Display name</label><input class="text-field" id="cn-name" type="text" value="${esc(u.displayName || u.username)}" maxlength="40"><div class="field-error" id="cn-error"></div>`,
      buttons: [
        { label: 'Cancel', value: null },
        { label: 'Save', primary: true, onClick: async ({ dialog }) => {
          const val = dialog.querySelector('#cn-name').value.trim();
          if (!val) { dialog.querySelector('#cn-error').textContent = 'Enter a display name.'; return false; }
          const updated = await updateUserProfile(u.username, { displayName: val });
          if (updated) { appState.user = { ...appState.user, ...updated }; renderUser(); showToast({ title: 'Account updated', body: 'Your display name was changed.' }); }
          return true;
        } },
      ],
    });
    if (res) renderPage();
  }

  async function resetOtherPassword(username) {
    const target = (await getUsers()).find(u => u.username === username);
    if (!target) return;
    const res = await showDialog({
      title: 'Reset password', width: 440,
      body: `<div class="set-form"><p class="set-row-sub" style="margin:0 0 12px">Choose a new password for ${esc(target.displayName || target.username)} (${esc(target.username)}).</p>
        <label class="field-label">New password</label><input class="text-field" id="rp-pass" type="password" autocomplete="new-password" placeholder="At least 4 characters">
        <label class="field-label" style="margin-top:12px">Confirm password</label><input class="text-field" id="rp-pass2" type="password" autocomplete="new-password" placeholder="Type it again">
        <div class="field-error" id="rp-error"></div></div>`,
      buttons: [
        { label: 'Cancel', value: null },
        { label: 'Reset password', primary: true, onClick: ({ dialog }) => {
          const p1 = dialog.querySelector('#rp-pass').value, p2 = dialog.querySelector('#rp-pass2').value;
          const err = dialog.querySelector('#rp-error');
          if (p1.length < 4) { err.textContent = 'The password must be at least 4 characters.'; return false; }
          if (p1 !== p2) { err.textContent = 'The passwords do not match.'; return false; }
          return { password: p1 };
        } },
      ],
    });
    if (!res || !res.password) return;
    const ok = await resetUserPassword(username, res.password);
    if (ok) showToast({ title: 'Password reset', body: `The password for ${target.username} was changed.` });
    else await showAlert({ title: 'Reset password', message: 'The password could not be reset.' });
  }

  async function handleAction(action, el) {
    switch (action) {
      case 'accounts': go('accounts'); break;
      case 'change-password': await changePasswordDialog(); break;
      case 'change-name': await changeNameDialog(); break;
      case 'avatar-color': {
        const u = user();
        const hue = ((u.avatarHue ?? 210) + 47) % 360;
        const updated = await updateUserProfile(u.username, { avatarHue: hue });
        if (updated) { appState.user = { ...appState.user, ...updated }; renderUser(); renderPage(); showToast({ title: 'Avatar updated', body: 'A new avatar color was applied.' }); }
        break;
      }
      case 'switch-user': window.dispatchEvent(new CustomEvent('win11:switch-user')); break;
      case 'signout': window.dispatchEvent(new CustomEvent('win11:signout')); break;
      case 'add-device': showToast({ title: 'Add a device', body: 'Make sure your device is discoverable, then choose it from the list. No new devices were found.' }); break;
      case 'wifi-props': await showAlert({ title: 'Bloom-5G Properties', message: 'Wi-Fi 6 (802.11ax)', detail: 'SSID: Bloom-5G\nProtocol: Wi-Fi 6 (802.11ax)\nSecurity type: WPA3-Personal\nIPv4 address: 192.168.1.42\nDNS servers: 192.168.1.1, 8.8.8.8\nLink speed: 866/866 (Mbps)' }); break;
      case 'net-props': await showAlert({ title: 'Network properties', message: 'Ethernet', detail: 'IPv4 address: 192.168.1.42\nSubnet mask: 255.255.255.0\nDefault gateway: 192.168.1.1\nDNS servers: 192.168.1.1, 8.8.8.8\nMAC address: 00-15-5D-01-4A-2B' }); break;
      case 'adapters': await showAlert({ title: 'Network adapters', message: 'Wi-Fi and Ethernet', detail: 'Wi-Fi: Intel Wi-Fi 6E AX211 — Connected\nEthernet: Realtek PCIe GbE Family Controller — Connected\nBluetooth Device (PAN) — Disconnected' }); break;
      case 'storage-sense': showToast({ title: 'Storage sense', body: 'Storage sense is on. Temporary files are removed automatically.' }); break;
      case 'temp-files': showToast({ title: 'Temporary files', body: '1.24 GB of temporary files can be removed.' }); break;
      case 'security': await showAlert({ title: 'Windows Security', message: 'Your device is protected.', detail: 'Virus & threat protection: No action needed\nFirewall & network protection: On\nApp & browser control: On\nDevice security: Core isolation is on' }); break;
      case 'check-updates': {
        S.updateState = 'checking'; renderPage();
        setTimeout(() => { S.updateState = 'idle'; S.lastChecked = Date.now(); if (S.page === 'update') renderPage(); showToast({ title: 'Windows Update', body: 'You’re up to date.', icon: appMeta('settings').icon }); }, 2200);
        break;
      }
      case 'pause-updates': showToast({ title: 'Pause updates', body: 'Updates are paused for 1 week.' }); break;
      case 'update-history': showToast({ title: 'Update history', body: '3 updates were installed successfully this month.' }); break;
      case 'update-advanced': showToast({ title: 'Advanced options', body: 'Delivery optimization is on. Optional updates are available.' }); break;
      default: break;
    }
  }

  // ---------------------------------------------------------------- events
  root.addEventListener('click', async e => {
    const t = e.target;
    const pageBtn = t.closest('[data-page]');
    if (pageBtn) { go(pageBtn.dataset.page); return; }
    const resetBtn = t.closest('[data-reset-user]');
    if (resetBtn) { await resetOtherPassword(resetBtn.dataset.resetUser); return; }
    const actionBtn = t.closest('[data-action]');
    if (actionBtn) { await handleAction(actionBtn.dataset.action, actionBtn); return; }
    const wall = t.closest('[data-wallpaper]');
    if (wall) { await setSetting('wallpaper', wall.dataset.wallpaper); renderPage(); return; }
    const theme = t.closest('[data-theme]');
    if (theme) {
      const mode = theme.dataset.theme;
      const patch = { theme: mode };
      const cur = WALLPAPERS.find(w => w.id === st().wallpaper);
      if (mode === 'dark' && cur && cur.mode === 'light') patch.wallpaper = 'bloom-dark';
      if (mode === 'light' && cur && cur.mode === 'dark') patch.wallpaper = 'bloom-light';
      await setManySettings(patch); renderPage(); return;
    }
    const accent = t.closest('[data-accent]');
    if (accent) { await setManySettings({ accent: accent.dataset.accent, accentName: accent.dataset.accentName }); renderPage(); return; }
    const align = t.closest('[data-align]');
    if (align) { await setSetting('taskbarAlign', align.dataset.align); renderPage(); return; }
    const isize = t.closest('[data-iconsize]');
    if (isize) { await setSetting('iconSize', isize.dataset.iconsize); renderPage(); return; }
    const wunit = t.closest('[data-weather-unit]');
    if (wunit) { await setSetting('weatherUnit', wunit.dataset.weatherUnit); renderPage(); return; }
    const dev = t.closest('[data-device]');
    if (dev) {
      const d = S.devices.find(x => x.id === dev.dataset.device);
      if (d) { d.connected = !d.connected; renderPage(); showToast({ title: d.name, body: d.connected ? 'Connected' : 'Disconnected' }); }
      return;
    }
    const openApp = t.closest('[data-open-app]');
    if (openApp) { ctx.openApp(openApp.dataset.openApp); return; }
    const appOpt = t.closest('[data-app-options]');
    if (appOpt) {
      const a = appMeta(appOpt.dataset.appOptions);
      await showAlert({ title: a.name, message: `${a.name} ${a.desc ? '— ' + a.desc : ''}`, detail: 'Version 24H2 (build 26100)\nPublisher: Microsoft Corporation\nThis app is part of Windows and cannot be uninstalled.' });
      return;
    }
    if (t.closest('#set-back')) { go('home'); return; }
  });

  root.addEventListener('change', async e => {
    const t = e.target;
    if (t.matches('[data-toggle]')) {
      const key = t.dataset.toggle;
      if (['timeAuto', 'monoAudio', 'narrator', 'magnifier', 'stickyKeys'].includes(key)) {
        showToast({ title: 'Setting updated', body: `${key} is now ${t.checked ? 'on' : 'off'}.` });
        return;
      }
      await setSetting(key, t.checked);
      if (S.page === 'home' || S.page === 'system' || S.page === 'network' || S.page === 'personalization' || S.page === 'accessibility' || S.page === 'privacy' || S.page === 'gaming') {
        if (S.page !== 'home') renderPage();
      }
      return;
    }
    if (t.matches('[data-select="scale"]')) {
      S.textScale = parseInt(t.value, 10) || 100;
      document.documentElement.style.setProperty('--ui-scale', String(S.textScale / 100));
      showToast({ title: 'Scale', body: `Display scale set to ${S.textScale}%.` });
      return;
    }
  });

  root.addEventListener('input', async e => {
    const t = e.target;
    if (t.matches('[data-range]')) {
      const key = t.dataset.range;
      const val = parseInt(t.value, 10);
      const out = root.querySelector(`[data-val="${key}"]`);
      if (out) out.textContent = val;
      if (key === 'textScale') { S.textScale = val; document.documentElement.style.setProperty('--ui-scale', String(val / 100)); return; }
      await setSetting(key, val);
      return;
    }
    if (t.id === 'set-search') {
      S.query = t.value;
      renderNav();
    }
  });

  root.addEventListener('keydown', e => {
    if (e.target.id === 'set-search' && e.key === 'Enter') {
      const first = root.querySelector('.set-nav-item');
      if (first) { S.query = ''; e.target.value = ''; go(first.dataset.page); }
    }
  });

  const onSettings = () => {
    if (S.page === 'home' || S.page === 'personalization' || S.page === 'system' || S.page === 'network' || S.page === 'accessibility' || S.page === 'privacy' || S.page === 'gaming' || S.page === 'time') {
      const ae = document.activeElement;
      if (ae && root.contains(ae) && ae.matches('input[type="range"]')) return;
      renderPage();
    }
  };
  window.addEventListener('settings-change', onSettings);

  renderUser();
  go(ctx.args?.page || 'home');

  return {
    onArgs(args) { if (args?.page) go(args.page); },
    onClose() { window.removeEventListener('settings-change', onSettings); },
  };
}
