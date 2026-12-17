// Clock — alarms, world clock, timer and stopwatch.
import { G, appMeta } from '../data.js';
import { state as appState, getKv, setKv } from '../state.js';
import { esc, uid, fmtTime, fmtLongDateYear } from '../util.js';
import { showDialog, showToast, showConfirm } from '../ui.js';

const CITIES = [
  { city: 'New York', tz: 'America/New_York' }, { city: 'Los Angeles', tz: 'America/Los_Angeles' },
  { city: 'London', tz: 'Europe/London' }, { city: 'Paris', tz: 'Europe/Paris' },
  { city: 'Dubai', tz: 'Asia/Dubai' }, { city: 'Tokyo', tz: 'Asia/Tokyo' },
  { city: 'Singapore', tz: 'Asia/Singapore' }, { city: 'Sydney', tz: 'Australia/Sydney' },
];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export async function mountClock(ctx) {
  const root = ctx.root;
  ctx.setChromeClass('clock-window');
  const S = {
    tab: 'alarm', alarms: [], alarmFired: new Set(),
    timer: { total: 300, remaining: 300, running: false, endAt: 0 },
    sw: { running: false, startAt: 0, elapsed: 0, laps: [] },
    tick: null,
  };

  root.innerHTML = `<div class="clock-app">
    <aside class="clock-side">
      <div class="clock-brand"><img src="assets/icons/app-clock.svg" width="22" height="22" alt=""><span>Clock</span></div>
      <nav class="clock-nav" id="clock-nav"></nav>
      <div class="clock-side-foot" id="clock-side-time"></div>
    </aside>
    <main class="clock-main"><header class="clock-head"><h1 id="clock-title">Alarm</h1><div class="clock-head-sub" id="clock-sub"></div></header><div class="clock-content" id="clock-content"></div></main>
  </div>`;

  const navEl = root.querySelector('#clock-nav');
  const contentEl = root.querySelector('#clock-content');
  const titleEl = root.querySelector('#clock-title');
  const subEl = root.querySelector('#clock-sub');
  const sideTimeEl = root.querySelector('#clock-side-time');

  const TABS = [
    { id: 'alarm', label: 'Alarm', glyph: G.alarm },
    { id: 'world', label: 'World clock', glyph: G.globe },
    { id: 'timer', label: 'Timer', glyph: G.timer },
    { id: 'stopwatch', label: 'Stopwatch', glyph: G.stopwatch },
  ];

  async function loadAlarms() {
    const key = 'clock:alarms:' + (appState.user?.username || 'guest');
    const saved = await getKv(key, null);
    if (Array.isArray(saved)) S.alarms = saved;
    else S.alarms = [
      { id: uid('al'), time: '07:00', label: 'Wake up', days: [1, 2, 3, 4, 5], on: true },
      { id: uid('al'), time: '09:00', label: 'Weekend', days: [0, 6], on: false },
    ];
  }
  async function saveAlarms() {
    await setKv('clock:alarms:' + (appState.user?.username || 'guest'), S.alarms);
  }
  function renderNav() {
    navEl.innerHTML = TABS.map(t => `<button type="button" class="clock-nav-item ${S.tab === t.id ? 'active' : ''}" data-tab="${t.id}"><span class="glyph">${t.glyph}</span><span>${t.label}</span></button>`).join('');
  }
  function fmt12(hhmm) {
    const [h, m] = hhmm.split(':').map(Number);
    const ap = h >= 12 ? 'PM' : 'AM';
    const h12 = h % 12 || 12;
    return `${h12}:${String(m).padStart(2, '0')} ${ap}`;
  }
  function daysText(days) {
    if (!days || !days.length) return 'Once';
    if (days.length === 7) return 'Every day';
    if (days.length === 5 && [1, 2, 3, 4, 5].every(d => days.includes(d))) return 'Weekdays';
    if (days.length === 2 && days.includes(0) && days.includes(6)) return 'Weekends';
    return days.slice().sort().map(d => DAYS[d]).join(', ');
  }

  // ---------------------------------------------------------------- Alarm
  function renderAlarm() {
    titleEl.textContent = 'Alarm';
    subEl.textContent = `${S.alarms.filter(a => a.on).length} active`;
    contentEl.innerHTML = `<div class="clock-pane">
      <div class="clock-now-card"><div class="clock-now-time" id="clock-now-time">${esc(fmtTime())}</div><div class="clock-now-date">${esc(fmtLongDateYear(new Date()))}</div></div>
      <div class="alarm-list">${S.alarms.length ? S.alarms.map(a => `<div class="alarm-item ${a.on ? 'on' : ''}" data-alarm="${a.id}">
        <div class="alarm-info"><div class="alarm-time">${esc(fmt12(a.time))}</div><div class="alarm-meta">${esc(a.label || 'Alarm')} · ${esc(daysText(a.days))}</div></div>
        <label class="toggle"><input type="checkbox" data-alarm-toggle="${a.id}" ${a.on ? 'checked' : ''} aria-label="Toggle alarm"><span class="toggle-track"></span></label>
        <button type="button" class="clock-icon-btn" data-alarm-delete="${a.id}" title="Delete alarm" aria-label="Delete alarm"><span class="glyph">${G.delete}</span></button>
      </div>`).join('') : '<div class="clock-empty">No alarms yet. Add one to wake up or get a reminder.</div>'}</div>
      <button type="button" class="btn primary clock-add-btn" data-clock="add-alarm"><span class="glyph">${G.add}</span>Add an alarm</button>
    </div>`;
  }
  async function addAlarmDialog() {
    const res = await showDialog({
      title: 'Add an alarm', width: 420,
      body: `<div class="alarm-form">
        <label class="field-label">Time</label><input class="text-field" id="al-time" type="time" value="08:00">
        <label class="field-label" style="margin-top:12px">Alarm name</label><input class="text-field" id="al-label" type="text" value="Alarm" maxlength="40">
        <label class="field-label" style="margin-top:12px">Repeat</label>
        <div class="alarm-days">${DAYS.map((d, i) => `<label class="alarm-day"><input type="checkbox" value="${i}" ${i >= 1 && i <= 5 ? 'checked' : ''}><span>${d}</span></label>`).join('')}</div>
      </div>`,
      buttons: [
        { label: 'Cancel', value: null },
        { label: 'Save', primary: true, onClick: ({ dialog }) => {
          const time = dialog.querySelector('#al-time').value;
          if (!time) return false;
          const label = dialog.querySelector('#al-label').value.trim() || 'Alarm';
          const days = [...dialog.querySelectorAll('.alarm-day input:checked')].map(x => parseInt(x.value, 10));
          S.alarms.push({ id: uid('al'), time, label, days, on: true });
          S.alarms.sort((a, b) => a.time.localeCompare(b.time));
          saveAlarms(); renderAlarm();
          return true;
        } },
      ],
    });
    return res;
  }

  // ---------------------------------------------------------------- World clock
  function renderWorld() {
    titleEl.textContent = 'World clock';
    subEl.textContent = 'Local time and cities around the world';
    const now = new Date();
    const localTz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Local';
    const cityTime = tz => {
      try {
        return new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit', hour12: true }).format(now);
      } catch (_) { return '--:--'; }
    };
    const cityDate = tz => {
      try { return new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short', month: 'short', day: 'numeric' }).format(now); } catch (_) { return ''; }
    };
    contentEl.innerHTML = `<div class="clock-pane">
      <div class="clock-now-card"><div class="clock-now-time" id="clock-now-time">${esc(fmtTime(now))}</div><div class="clock-now-date">${esc(fmtLongDateYear(now))} · ${esc(localTz.replace(/_/g, ' '))}</div></div>
      <div class="world-list">${CITIES.map(c => `<div class="world-item"><div class="world-city"><b>${esc(c.city)}</b><span>${esc(cityDate(c.tz))}</span></div><div class="world-time" data-tz="${esc(c.tz)}">${esc(cityTime(c.tz))}</div></div>`).join('')}</div>
    </div>`;
  }

  // ---------------------------------------------------------------- Timer
  function fmtTimer(ms) {
    const total = Math.max(0, Math.ceil(ms / 1000));
    const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
    return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  function timerRemaining() {
    const t = S.timer;
    return t.running ? Math.max(0, t.endAt - Date.now()) : t.remaining;
  }
  function renderTimer() {
    titleEl.textContent = 'Timer';
    subEl.textContent = S.timer.running ? 'Running' : 'Set a timer and start it';
    const t = S.timer;
    const rem = timerRemaining();
    const pct = t.total > 0 ? Math.max(0, Math.min(100, (rem / t.total) * 100)) : 0;
    contentEl.innerHTML = `<div class="clock-pane timer-pane">
      <div class="timer-ring" style="--p:${pct.toFixed(1)}"><div class="timer-ring-inner"><div class="timer-display" id="timer-display">${esc(fmtTimer(rem))}</div><div class="timer-sub">${t.running ? 'Timer running' : rem < t.total ? 'Paused' : 'Ready'}</div></div></div>
      <div class="timer-presets">${[[1, '1 min'], [5, '5 min'], [10, '10 min'], [15, '15 min'], [30, '30 min']].map(([m, l]) => `<button type="button" class="timer-preset ${t.total === m * 60 && !t.running ? 'active' : ''}" data-timer-preset="${m}">${l}</button>`).join('')}</div>
      <div class="timer-custom"><label>Minutes <input class="text-field" id="timer-min" type="number" min="0" max="599" value="${Math.floor(t.total / 60)}"></label><label>Seconds <input class="text-field" id="timer-sec" type="number" min="0" max="59" value="${t.total % 60}"></label><button type="button" class="btn" data-clock="timer-set">Set</button></div>
      <div class="timer-actions"><button type="button" class="btn primary timer-main-btn" data-clock="timer-toggle">${t.running ? 'Pause' : rem < t.total && rem > 0 ? 'Resume' : 'Start'}</button><button type="button" class="btn" data-clock="timer-reset" ${t.running || rem < t.total ? '' : 'disabled'}>Reset</button></div>
    </div>`;
  }
  function timerDone() {
    S.timer.running = false; S.timer.remaining = 0;
    beep();
    showToast({ title: 'Timer', body: 'Time is up!', icon: appMeta('clock').icon, duration: 6000 });
    if (S.tab === 'timer') renderTimer();
  }
  function beep() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ac = new AC();
      const o = ac.createOscillator(); const g = ac.createGain();
      o.type = 'sine'; o.frequency.value = 880; g.gain.value = 0.08;
      o.connect(g); g.connect(ac.destination); o.start();
      setTimeout(() => { try { o.stop(); ac.close(); } catch (_) {} }, 700);
    } catch (_) {}
  }

  // ---------------------------------------------------------------- Stopwatch
  function swElapsed() {
    const sw = S.sw;
    return sw.elapsed + (sw.running ? Date.now() - sw.startAt : 0);
  }
  function fmtSw(ms) {
    const total = Math.max(0, ms);
    const m = Math.floor(total / 60000), s = Math.floor((total % 60000) / 1000), cs = Math.floor((total % 1000) / 10);
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
  }
  function renderStopwatch() {
    titleEl.textContent = 'Stopwatch';
    subEl.textContent = S.sw.running ? 'Running' : 'Measure elapsed time';
    const sw = S.sw;
    contentEl.innerHTML = `<div class="clock-pane sw-pane">
      <div class="sw-display" id="sw-display">${esc(fmtSw(swElapsed()))}</div>
      <div class="sw-actions"><button type="button" class="btn primary sw-main-btn" data-clock="sw-toggle">${sw.running ? 'Pause' : sw.elapsed > 0 ? 'Resume' : 'Start'}</button><button type="button" class="btn" data-clock="sw-lap" ${sw.running ? '' : 'disabled'}>Lap</button><button type="button" class="btn" data-clock="sw-reset" ${sw.elapsed > 0 || sw.running ? '' : 'disabled'}>Reset</button></div>
      ${sw.laps.length ? `<div class="sw-laps"><div class="sw-lap-head"><span>Lap</span><span>Time</span><span>Split</span></div>${sw.laps.map((l, i) => `<div class="sw-lap"><span>${sw.laps.length - i}</span><span>${esc(fmtSw(l.total))}</span><span>+${esc(fmtSw(l.split))}</span></div>`).join('')}</div>` : ''}
    </div>`;
  }

  function renderContent() {
    renderNav();
    if (S.tab === 'alarm') renderAlarm();
    else if (S.tab === 'world') renderWorld();
    else if (S.tab === 'timer') renderTimer();
    else renderStopwatch();
    ctx.setTitle('Clock');
  }
  function go(tab) { S.tab = tab; renderContent(); }

  function tick() {
    const now = new Date();
    sideTimeEl.innerHTML = `<div class="clock-side-time">${esc(fmtTime(now))}</div><div class="clock-side-date">${esc(fmtLongDateYear(now))}</div>`;
    const nowEl = root.querySelector('#clock-now-time');
    if (nowEl) nowEl.textContent = fmtTime(now);
    if (S.tab === 'world') {
      root.querySelectorAll('[data-tz]').forEach(el => {
        try { el.textContent = new Intl.DateTimeFormat('en-US', { timeZone: el.dataset.tz, hour: 'numeric', minute: '2-digit', hour12: true }).format(now); } catch (_) {}
      });
    }
    if (S.tab === 'timer') {
      const rem = timerRemaining();
      const disp = root.querySelector('#timer-display');
      if (disp) disp.textContent = fmtTimer(rem);
      const ring = root.querySelector('.timer-ring');
      if (ring) ring.style.setProperty('--p', S.timer.total > 0 ? Math.max(0, Math.min(100, rem / S.timer.total * 100)).toFixed(1) : 0);
      if (S.timer.running && rem <= 0) timerDone();
    }
    if (S.tab === 'stopwatch') {
      const disp = root.querySelector('#sw-display');
      if (disp) disp.textContent = fmtSw(swElapsed());
    }
    // Alarm check
    const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    for (const a of S.alarms) {
      if (!a.on) continue;
      const dayOk = !a.days || !a.days.length || a.days.includes(now.getDay());
      const key = `${a.id}:${now.toDateString()}:${hhmm}`;
      if (a.time === hhmm && dayOk && now.getSeconds() < 2 && !S.alarmFired.has(key)) {
        S.alarmFired.add(key);
        beep();
        showToast({ title: 'Alarm', body: `${a.label || 'Alarm'} · ${fmt12(a.time)}`, icon: appMeta('clock').icon, duration: 8000 });
      }
    }
  }

  root.addEventListener('click', async e => {
    const t = e.target;
    const tab = t.closest('[data-tab]');
    if (tab) { go(tab.dataset.tab); return; }
    const del = t.closest('[data-alarm-delete]');
    if (del) {
      const id = del.dataset.alarmDelete;
      const a = S.alarms.find(x => x.id === id);
      if (a) {
        const ok = await showConfirm({ title: 'Delete alarm', message: `Delete the ${fmt12(a.time)} alarm?`, confirmText: 'Delete', cancelText: 'Cancel', danger: true });
        if (ok) { S.alarms = S.alarms.filter(x => x.id !== id); saveAlarms(); renderAlarm(); }
      }
      return;
    }
    const preset = t.closest('[data-timer-preset]');
    if (preset) {
      const m = parseInt(preset.dataset.timerPreset, 10);
      S.timer = { total: m * 60, remaining: m * 60, running: false, endAt: 0 };
      renderTimer(); return;
    }
    const btn = t.closest('[data-clock]');
    if (!btn) return;
    const a = btn.dataset.clock;
    if (a === 'add-alarm') await addAlarmDialog();
    else if (a === 'timer-set') {
      const m = Math.max(0, parseInt(root.querySelector('#timer-min')?.value || '0', 10) || 0);
      const s = Math.max(0, Math.min(59, parseInt(root.querySelector('#timer-sec')?.value || '0', 10) || 0));
      const total = m * 60 + s;
      if (total <= 0) { showToast({ title: 'Timer', body: 'Set a time longer than zero seconds.' }); return; }
      S.timer = { total, remaining: total, running: false, endAt: 0 };
      renderTimer();
    } else if (a === 'timer-toggle') {
      const tm = S.timer;
      if (tm.running) { tm.remaining = timerRemaining(); tm.running = false; }
      else {
        if (tm.remaining <= 0) tm.remaining = tm.total;
        if (tm.remaining <= 0) return;
        tm.endAt = Date.now() + tm.remaining; tm.running = true;
      }
      renderTimer();
    } else if (a === 'timer-reset') {
      S.timer.running = false; S.timer.remaining = S.timer.total; renderTimer();
    } else if (a === 'sw-toggle') {
      const sw = S.sw;
      if (sw.running) { sw.elapsed = swElapsed(); sw.running = false; }
      else { sw.startAt = Date.now(); sw.running = true; }
      renderStopwatch();
    } else if (a === 'sw-lap') {
      const total = swElapsed();
      const prev = S.sw.laps.length ? S.sw.laps[0].total : 0;
      S.sw.laps.unshift({ total, split: total - prev });
      renderStopwatch();
    } else if (a === 'sw-reset') {
      S.sw = { running: false, startAt: 0, elapsed: 0, laps: [] };
      renderStopwatch();
    }
  });
  root.addEventListener('change', e => {
    const tg = e.target.closest('[data-alarm-toggle]');
    if (tg) {
      const a = S.alarms.find(x => x.id === tg.dataset.alarmToggle);
      if (a) { a.on = tg.checked; saveAlarms(); renderAlarm(); }
    }
  });

  await loadAlarms();
  go(ctx.args?.tab || 'alarm');
  tick();
  S.tick = setInterval(tick, 100);

  return {
    onArgs(args) { if (args?.tab) go(args.tab); },
    onClose() { clearInterval(S.tick); },
  };
}
