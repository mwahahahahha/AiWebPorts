// Ghidra web launcher. Runs the unmodified Ghidra 12.2 application classes in
// the CheerpJ 5 browser JVM (Java 25 preview) through web.GhidraWebLauncher.

const $ = (id) => document.getElementById(id);
const boot = $('boot'), statusEl = $('boot-status'), bar = $('boot-bar');
const logEl = $('boot-log'), steps = $('boot-steps');
const corner = $('corner'), logPanel = $('logpanel'), logBody = $('log-body');

const state = { finished: false, failed: false };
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

// Poll the captured Java stdout/stderr for progress milestones.
setInterval(() => {
  const logs = window.__cjl;
  if (!state.finished) {
    const last = logs.slice(-8).join('\n');
    if (last.includes('[ghidra-web] launcher start')) {
      setStatus('Loading Ghidra runtime (ghidra-web.jar)\u2026', 'jar', { progress: 28 });
    }
    if (last.includes('[ghidra-web] layout roots=')) {
      setStatus('Discovering Ghidra modules, languages and themes\u2026', 'modules', { progress: 38 });
    }
    if (last.includes('Using log file:')) {
      setStatus('Initializing Ghidra services\u2026', 'modules', { progress: 55 });
    }
  }
  if (logEl) logEl.textContent = logs.slice(-12).join('\n');
  if (!logPanel.hidden) logBody.textContent = logs.slice(-60).join('\n');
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
    setStatus('Ghidra is ready.', 'ui', { progress: 100 });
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
    console.error('[boot] FATAL', e);
    markFailedStep('runtime');
    setStatus('Startup failed: ' + ((e && e.message) || e) + ' — open the startup log for details.', null, { error: true });
    boot.classList.remove('hidden');
    boot.style.display = '';
  }
})();
