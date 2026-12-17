// Ghidra web launcher. Runs the unmodified Ghidra 12.2 application classes in
// the CheerpJ 5 browser JVM (Java 25 preview) through web.GhidraWebLauncher.

const $ = (id) => document.getElementById(id);
const boot = $('boot'), statusEl = $('boot-status'), bar = $('boot-bar');
const logEl = $('boot-log'), steps = $('boot-steps'), detailEl = $('boot-detail');
const corner = $('corner'), logPanel = $('logpanel'), logBody = $('log-body');

const state = { finished: false, failed: false, phase: -1 };
window.__ghidraWeb = state;

function setStatus(text, step, { error = false, progress = null } = {}) {
  statusEl.textContent = text;
  statusEl.classList.toggle('error', error);
  if (progress !== null) bar.style.width = progress + '%';
  if (step) {
    let seen = false;
    for (const li of steps.children) {
      li.classList.remove('active');
      if (li.dataset.step === step) {
        if (!li.classList.contains('done')) li.classList.add('active');
        seen = true;
      } else if (!seen && step !== 'runtime') {
        if (!li.classList.contains('failed')) li.classList.add('done');
      }
    }
  }
}
function markFailedStep(step) {
  const li = steps.querySelector(`[data-step="${step}"]`);
  if (li) { li.classList.remove('active'); li.classList.add('failed'); }
}

// Startup milestones, in the order the launcher logs them. The long gap after
// "Using log file:" is Ghidra loading theme and data files; the moving boot bar
// shows that the page is still working while the log is quiet.
const PHASES = [
  { mark: '[ghidra-web] launcher start', status: 'Loading Ghidra runtime (ghidra-web.jar)\u2026', step: 'jar', progress: 26 },
  { mark: '[ghidra-web] layout roots=', status: 'Discovering Ghidra modules, languages and themes\u2026', step: 'modules', progress: 36 },
  { mark: 'Using log file:', status: 'Loading Ghidra themes and data files\u2026 first start can take a few minutes.', step: 'modules', progress: 46, busy: true },
  { mark: 'Loading user preferences:', status: 'Loading Ghidra preferences\u2026', step: 'modules', progress: 58, busy: true },
  { mark: 'Class search complete', status: 'Initializing Ghidra services\u2026', step: 'modules', progress: 68, busy: true },
  { mark: '[ghidra-web] initializeApplication done', status: 'Installing Ghidra help and extensions\u2026', step: 'ui', progress: 78, busy: true },
  { mark: '[ghidra-web] help install done', status: 'Preparing the Ghidra project manager\u2026', step: 'ui', progress: 84, busy: true },
  { mark: '[ghidra-web] create front end tool', status: 'Opening Ghidra windows\u2026', step: 'ui', progress: 90, busy: true },
  { mark: '[ghidra-web] show front end tool', status: 'Opening Ghidra windows\u2026', step: 'ui', progress: 95, busy: true },
];

function applyPhase(index) {
  const phase = PHASES[index];
  state.phase = index;
  setStatus(phase.status, phase.step, { progress: phase.progress });
  bar.classList.toggle('busy', !!phase.busy);
}

// Last useful line of the startup log, shown under the status text.
const DETAIL_SKIP = [
  '[boot]', 'CheerpJ:', 'JIT failure', 'CHEERPJ COMMUNITY', 'requires a license',
  'java.class.path=', 'layout roots=', 'settings=/', 'modules=[', 'channel file locking',
  'launch returned', 'initializeApplication begin', 'help install begin',
  'extensions init begin', 'create project manager', 'create front end tool', 'show front end tool',
];
function lastDetail(logs) {
  for (let i = logs.length - 1; i >= 0 && i >= logs.length - 40; i--) {
    const lines = logs[i].replace(/^log: /, '').split('\n').map((l) => l.trim()).filter(Boolean);
    for (let j = lines.length - 1; j >= 0; j--) {
      const line = lines[j];
      if (!/[A-Za-z0-9]/.test(line)) continue;
      if (DETAIL_SKIP.some((s) => line.includes(s))) continue;
      return line.length > 170 ? line.slice(0, 167) + '\u2026' : line;
    }
  }
  return '';
}

// Poll the captured Java stdout/stderr for progress milestones.
let scanIndex = 0;
setInterval(() => {
  const logs = window.__cjl;
  if (!state.finished) {
    if (scanIndex > logs.length) scanIndex = 0;
    for (let i = scanIndex; i < logs.length; i++) {
      const line = logs[i];
      for (let p = PHASES.length - 1; p > state.phase; p--) {
        if (line.includes(PHASES[p].mark)) { applyPhase(p); break; }
      }
    }
    scanIndex = logs.length;
  }
  if (logEl) logEl.textContent = logs.slice(-12).join('\n');
  if (!logPanel.hidden) logBody.textContent = logs.slice(-60).join('\n');
  if (detailEl) detailEl.textContent = state.finished || state.failed ? '' : lastDetail(logs);
  state.logCount = logs.length;
}, 500);

// Keep CheerpJ's virtual screen the same size as the browser viewport.
function fitDisplay() {
  const nc = document.querySelector('#display .cheerpjNC');
  if (!nc) return;
  nc.style.width = window.innerWidth + 'px';
  nc.style.height = window.innerHeight + 'px';
}
window.addEventListener('resize', fitDisplay);

function showCorner() {
  boot.classList.add('hidden');
  corner.hidden = false;
}
function showLogPanel(open) {
  logPanel.hidden = !open;
  if (open) logBody.textContent = window.__cjl.slice(-60).join('\n');
}

// Detect CheerpJ-created windows: once Ghidra creates a dialog or frame, drop the overlay.
const observer = new MutationObserver(() => {
  const wins = document.querySelectorAll('.cjWindow');
  if (wins.length > 0 && !state.finished && !state.failed) {
    state.finished = true;
    state.windowCount = wins.length;
    state.startedAt = state.startedAt || Date.now();
    bar.classList.remove('busy');
    const frontEndShown = state.phase >= PHASES.length - 1;
    setStatus(frontEndShown ? 'Ghidra is ready.' : 'Ghidra is starting\u2026', 'ui', { progress: 100 });
    showCorner();
    // Fade out the boot overlay quickly; keep the DOM for inspection.
    setTimeout(() => { boot.style.display = 'none'; }, 450);
  }
});
observer.observe(document.body, { childList: true, subtree: true });

$('corner-toggle').addEventListener('click', () => showLogPanel(logPanel.hidden));
$('log-close').addEventListener('click', () => showLogPanel(false));

logPanel.hidden = true;

(async () => {
  try {
    state.startedAt = Date.now();
    window.__cjl.push('[boot] Loading CheerpJ 5.0 (Java 25 preview)…');
    setStatus('Loading CheerpJ 5.0 (Java 25 preview)\u2026', 'runtime', { progress: 6 });
    await cheerpjInit({
      version: 25,
      status: 'default',
      javaProperties: [
        'user.home=/files',
        'java.awt.headless=false',
        'file.encoding=UTF8',
        'user.language=en',
        'user.country=US',
        'python.console.encoding=UTF-8',
        'ghidra.install.dir=/app/',
        'application.settingsdir=/files/ghidra_settings',
        'application.cachedir=/files/ghidra_cache',
      ],
    });
    bar.style.width = '16%';
    state.runtimeReady = true;
    setStatus('Starting Ghidra\u2026', 'jar', { progress: 20 });
    cheerpjCreateDisplay(window.innerWidth, window.innerHeight, document.getElementById('display'));
    fitDisplay();
    window.__cjl.push('[boot] classpath /app/ghidra-web.jar');
    const run = cheerpjRunMain('web.GhidraWebLauncher', '/app/ghidra-web.jar');
    state.runPromise = run;
    await run;
    // Ghidra's launcher starts the GUI on a non-daemon thread and returns.
    // If it returns without creating a window, the background thread may still
    // be starting up; the observer above handles the normal case.
    window.__cjl.push('[boot] cheerpjRunMain returned');
  } catch (e) {
    state.failed = true;
    bar.classList.remove('busy');
    console.error('[boot] FATAL', e);
    markFailedStep('runtime');
    setStatus('Startup failed: ' + ((e && e.message) || e) + ' — open the startup log for details.', null, { error: true });
    boot.classList.remove('hidden');
    boot.style.display = '';
  }
})();
