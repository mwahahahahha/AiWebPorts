// Copilot — compact chat companion with local demo responses and app actions.
import { G } from '../data.js';
import { state as appState } from '../state.js';
import { esc, fmtTime } from '../util.js';
import { showToast } from '../ui.js';

const SUGGESTIONS = ['What can I do in Windows 11?', 'Give me a productivity tip', 'Tell me a joke', 'Open Notepad'];

function answerFor(text) {
  const q = text.toLowerCase().trim();
  if (/^(hi|hello|hey|good (morning|afternoon|evening))\b/.test(q)) {
    const name = appState.user?.displayName || 'there';
    return `Hello, ${name}! I’m Copilot. Ask me about Windows 11, or tell me what you want to get done.`;
  }
  if (q.includes('open notepad') || q === 'notepad') return { text: 'Opening Notepad for you.', action: 'notepad' };
  if (q.includes('open calculator') || q === 'calculator') return { text: 'Opening Calculator for you.', action: 'calculator' };
  if (q.includes('open settings') || q === 'settings') return { text: 'Opening Settings for you.', action: 'settings' };
  if (q.includes('open paint') || q === 'paint') return { text: 'Opening Paint for you.', action: 'paint' };
  if (q.includes('open explorer') || q.includes('file explorer')) return { text: 'Opening File Explorer for you.', action: 'explorer' };
  if (q.includes('open edge') || q.includes('browser')) return { text: 'Opening Microsoft Edge for you.', action: 'edge' };
  if (q.includes('what can you do') || q.includes('help')) {
    return 'I can answer simple questions, share Windows 11 tips and open apps for you. Try “Open Notepad”, “What can I do in Windows 11?” or “Tell me a joke”.\n\nI run fully in your browser with local demo answers, so I do not use the internet.';
  }
  if (q.includes('windows 11') || q.includes('tip') || q.includes('shortcut')) {
    return 'Here are a few Windows 11 tips:\n• Press Win + E to open File Explorer.\n• Press Win + Tab for Task View and virtual desktops.\n• Drag a window to the screen edge to snap it.\n• Hover over the maximize button to pick a Snap layout.\n• Right-click the desktop to change the wallpaper or create a folder.\n• Press Win + L to lock your PC.';
  }
  if (q.includes('productivity')) {
    return 'Try this: pick your three most important tasks for today, write them in the Widgets To Do list, and focus on one at a time. Use Snap layouts to keep your notes next to your work.';
  }
  if (q.includes('joke')) {
    const jokes = [
      'Why did the computer go to the doctor? It had a virus!',
      'Why do Windows users love the beach? Because they like to surf without pop-ups.',
      'What did the taskbar say to the window? “You’re really snapping into place today.”',
      'Why was the file so calm? It had everything under control… Z.',
    ];
    return jokes[Math.floor(Math.random() * jokes.length)];
  }
  if (q.includes('time')) return `It is ${fmtTime()} on this PC.`;
  if (q.includes('date') || q.includes('today')) return `Today is ${new Date().toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}.`;
  if (q.includes('who are you') || q.includes('your name')) return 'I’m Copilot, your AI companion in this Windows 11 demo. I give local demo answers in your browser.';
  if (q.includes('thank')) return 'You’re welcome! Let me know if you need anything else.';
  const m = q.match(/^[-+*/().\d\s]+$/);
  if (m && /[+\-*/]/.test(q)) {
    try {
      // Only allow digits and operators, then evaluate safely.
      const safe = q.replace(/[^0-9+\-*/().\s]/g, '');
      const val = Function('"use strict"; return (' + safe + ')')();
      if (typeof val === 'number' && isFinite(val)) return `${safe.trim()} = ${val}`;
    } catch (_) {}
  }
  return `I hear you: “${text.trim()}”.\n\nThis is a local demo Copilot, so my answers are limited. I can share Windows 11 tips, tell a joke, do simple math, or open apps like Notepad, Paint, Calculator and Settings.`;
}

export async function mountCopilot(ctx) {
  const root = ctx.root;
  ctx.setChromeClass('copilot-window');
  const S = { messages: [], busy: false };

  root.innerHTML = `<div class="copilot-app">
    <header class="cp-head">
      <div class="cp-brand"><img src="assets/icons/app-copilot.svg" width="26" height="26" alt=""><span>Copilot</span></div>
      <div class="cp-head-actions"><button type="button" class="cp-icon-btn" data-cp="new" title="New chat" aria-label="New chat"><span class="glyph">${G.add}</span></button><button type="button" class="cp-icon-btn" data-cp="clear" title="Clear chat" aria-label="Clear chat"><span class="glyph">${G.delete}</span></button></div>
    </header>
    <div class="cp-messages" id="cp-messages"></div>
    <div class="cp-compose">
      <div class="cp-suggest" id="cp-suggest"></div>
      <form class="cp-form" id="cp-form"><textarea id="cp-input" rows="1" placeholder="Ask me anything…" spellcheck="false" aria-label="Message Copilot"></textarea><button type="submit" class="cp-send" id="cp-send" aria-label="Send"><span class="glyph">${G.send}</span></button></form>
      <div class="cp-disclaimer">Copilot uses local demo answers in this recreation. It does not use the internet.</div>
    </div>
  </div>`;

  const msgEl = root.querySelector('#cp-messages');
  const formEl = root.querySelector('#cp-form');
  const inputEl = root.querySelector('#cp-input');
  const sendEl = root.querySelector('#cp-send');
  const suggestEl = root.querySelector('#cp-suggest');

  function renderMessages() {
    if (!S.messages.length) {
      msgEl.innerHTML = `<div class="cp-welcome"><img src="assets/icons/app-copilot.svg" width="56" height="56" alt=""><div class="cp-welcome-title">Hi, I’m Copilot</div><div class="cp-welcome-sub">Ask a question, get a Windows 11 tip, or tell me to open an app.</div></div>`;
    } else {
      msgEl.innerHTML = S.messages.map(m => m.role === 'user'
        ? `<div class="cp-msg user"><div class="cp-bubble">${esc(m.text)}</div></div>`
        : `<div class="cp-msg bot"><img class="cp-msg-avatar" src="assets/icons/app-copilot.svg" width="24" height="24" alt=""><div class="cp-bubble">${m.typing ? '<span class="cp-typing"><i></i><i></i><i></i></span>' : esc(m.text)}</div></div>`).join('');
    }
    msgEl.scrollTop = msgEl.scrollHeight;
    suggestEl.innerHTML = S.messages.length ? '' : SUGGESTIONS.map(s => `<button type="button" class="cp-chip" data-suggest="${esc(s)}">${esc(s)}</button>`).join('');
    sendEl.disabled = S.busy || !inputEl.value.trim();
  }
  function autoGrow() {
    inputEl.style.height = 'auto';
    inputEl.style.height = Math.min(110, inputEl.scrollHeight) + 'px';
    sendEl.disabled = S.busy || !inputEl.value.trim();
  }
  async function send(text) {
    const value = String(text || '').trim();
    if (!value || S.busy) return;
    S.busy = true;
    S.messages.push({ role: 'user', text: value });
    inputEl.value = ''; autoGrow();
    renderMessages();
    const typingMsg = { role: 'bot', text: '', typing: true };
    S.messages.push(typingMsg);
    renderMessages();
    await new Promise(r => setTimeout(r, 550 + Math.random() * 500));
    const ans = answerFor(value);
    const reply = typeof ans === 'string' ? ans : ans.text;
    typingMsg.typing = false; typingMsg.text = reply;
    S.busy = false;
    renderMessages();
    if (typeof ans === 'object' && ans.action) {
      setTimeout(() => ctx.openApp(ans.action), 250);
    }
  }

  formEl.addEventListener('submit', e => { e.preventDefault(); send(inputEl.value); });
  inputEl.addEventListener('input', autoGrow);
  inputEl.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(inputEl.value); }
  });
  root.addEventListener('click', e => {
    const chip = e.target.closest('[data-suggest]');
    if (chip) { send(chip.dataset.suggest); return; }
    const btn = e.target.closest('[data-cp]');
    if (!btn) return;
    if (btn.dataset.cp === 'new' || btn.dataset.cp === 'clear') {
      S.messages = []; S.busy = false; renderMessages(); inputEl.focus();
      if (btn.dataset.cp === 'clear') showToast({ title: 'Copilot', body: 'Chat cleared.' });
    }
  });

  renderMessages();
  ctx.setTitle('Copilot');
  inputEl.focus();

  return {
    onArgs(args) { if (args?.prompt) send(args.prompt); },
  };
}
