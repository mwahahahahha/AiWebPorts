// Calculator — Standard and Scientific modes with history and keyboard support.
import { G } from '../data.js';
import { esc } from '../util.js';
import { openContextMenuAt, showAlert } from '../ui.js';

const OPS = { add: '+', sub: '−', mul: '×', div: '÷' };

export async function mountCalculator(ctx) {
  const root = ctx.root;
  ctx.setChromeClass('calc-window');
  const S = { mode: 'standard', current: '0', acc: null, op: null, fresh: true, expr: '', error: false, history: [], showHistory: false, lastOp: null, lastOperand: null };

  root.innerHTML = `<div class="calc-app">
    <header class="calc-head">
      <button type="button" class="calc-icon-btn" data-calc="menu" title="Open navigation" aria-label="Menu"><span class="glyph">${G.menu}</span></button>
      <div class="calc-mode" id="calc-mode">Standard</div>
      <button type="button" class="calc-icon-btn" data-calc="history" title="History" aria-label="History"><span class="glyph">${G.recent}</span></button>
    </header>
    <div class="calc-display"><div class="calc-expr" id="calc-expr"></div><div class="calc-result" id="calc-result">0</div></div>
    <div class="calc-body">
      <div class="calc-pad-wrap">
        <div class="calc-sci" id="calc-sci"></div>
        <div class="calc-pad" id="calc-pad"></div>
      </div>
      <aside class="calc-history" id="calc-history"></aside>
    </div>
  </div>`;

  const resultEl = root.querySelector('#calc-result');
  const exprEl = root.querySelector('#calc-expr');
  const padEl = root.querySelector('#calc-pad');
  const sciEl = root.querySelector('#calc-sci');
  const histEl = root.querySelector('#calc-history');
  const modeEl = root.querySelector('#calc-mode');

  function fmt(n) {
    if (!isFinite(n)) return 'Cannot divide by zero';
    if (Number.isNaN(n)) return 'Invalid input';
    const abs = Math.abs(n);
    if (abs !== 0 && (abs >= 1e16 || abs < 1e-9)) return n.toExponential(9).replace(/\.?0+e/, 'e');
    let s = String(parseFloat(n.toPrecision(15)));
    if (s.includes('e')) return s;
    return s;
  }
  function group(str) {
    if (str === 'Cannot divide by zero' || str === 'Invalid input') return str;
    if (str.includes('e')) return str;
    const neg = str.startsWith('-');
    const body = neg ? str.slice(1) : str;
    const [int, frac] = body.split('.');
    const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (neg ? '-' : '') + grouped + (frac !== undefined ? '.' + frac : '');
  }
  function display() {
    const text = S.error ? S.current : group(S.current);
    resultEl.textContent = text;
    resultEl.classList.toggle('small', text.length > 12);
    resultEl.classList.toggle('tiny', text.length > 18);
    exprEl.textContent = S.expr;
    modeEl.textContent = S.mode === 'scientific' ? 'Scientific' : 'Standard';
  }
  function resetAll() {
    S.current = '0'; S.acc = null; S.op = null; S.fresh = true; S.expr = ''; S.error = false; S.lastOp = null; S.lastOperand = null;
  }
  function inputDigit(d) {
    if (S.error) resetAll();
    if (S.fresh) { S.current = d; S.fresh = false; }
    else {
      if (S.current.replace(/[-.]/g, '').length >= 16) return;
      S.current = S.current === '0' ? d : S.current + d;
    }
    display();
  }
  function inputDot() {
    if (S.error) resetAll();
    if (S.fresh) { S.current = '0.'; S.fresh = false; }
    else if (!S.current.includes('.')) S.current += '.';
    display();
  }
  function compute(a, b, op) {
    switch (op) {
      case 'add': return a + b;
      case 'sub': return a - b;
      case 'mul': return a * b;
      case 'div': return b === 0 ? NaN : a / b;
      default: return b;
    }
  }
  function setOp(op) {
    if (S.error) return;
    const val = parseFloat(S.current);
    if (S.op && !S.fresh) {
      const res = compute(S.acc, val, S.op);
      if (Number.isNaN(res)) { S.current = 'Cannot divide by zero'; S.error = true; S.expr = ''; S.op = null; S.acc = null; display(); return; }
      S.acc = res; S.current = fmt(res);
    } else if (S.acc === null) {
      S.acc = val;
    }
    S.op = op; S.fresh = true;
    S.expr = `${group(fmt(S.acc))} ${OPS[op]}`;
    display();
  }
  function equals() {
    if (S.error) return;
    if (S.op !== null && S.acc !== null) {
      const b = S.fresh && S.lastOperand !== null ? S.lastOperand : parseFloat(S.current);
      const a = S.acc;
      const res = compute(a, b, S.op);
      if (Number.isNaN(res)) { S.current = 'Cannot divide by zero'; S.error = true; S.expr = ''; S.op = null; S.acc = null; display(); return; }
      const line = `${group(fmt(a))} ${OPS[S.op]} ${group(fmt(b))} =`;
      S.history.unshift({ expr: line, result: fmt(res) });
      if (S.history.length > 30) S.history.pop();
      S.lastOp = S.op; S.lastOperand = b;
      S.current = fmt(res); S.acc = null; S.op = null; S.fresh = true; S.expr = '';
      display(); renderHistory();
    } else if (S.lastOp && S.lastOperand !== null) {
      const a = parseFloat(S.current);
      const res = compute(a, S.lastOperand, S.lastOp);
      if (Number.isNaN(res)) { S.current = 'Cannot divide by zero'; S.error = true; display(); return; }
      S.history.unshift({ expr: `${group(fmt(a))} ${OPS[S.lastOp]} ${group(fmt(S.lastOperand))} =`, result: fmt(res) });
      S.current = fmt(res); S.fresh = true; display(); renderHistory();
    }
  }
  function clearEntry() {
    if (S.error) { resetAll(); display(); return; }
    S.current = '0'; S.fresh = true; display();
  }
  function clearAll() { resetAll(); display(); }
  function backspace() {
    if (S.error) { resetAll(); display(); return; }
    if (S.fresh) return;
    S.current = S.current.length > 1 ? S.current.slice(0, -1) : '0';
    if (S.current === '-') S.current = '0';
    if (S.current === '0') S.fresh = true;
    display();
  }
  function negate() {
    if (S.error) return;
    if (S.current === '0') return;
    S.current = S.current.startsWith('-') ? S.current.slice(1) : '-' + S.current;
    display();
  }
  function percent() {
    if (S.error) return;
    const val = parseFloat(S.current);
    let res;
    if (S.op && S.acc !== null) res = S.acc * val / 100;
    else res = val / 100;
    S.current = fmt(res); S.fresh = false; display();
  }
  function unary(kind) {
    if (S.error) { resetAll(); }
    const x = parseFloat(S.current);
    let res;
    switch (kind) {
      case 'sqr': res = x * x; break;
      case 'cube': res = x * x * x; break;
      case 'sqrt': if (x < 0) { S.current = 'Invalid input'; S.error = true; display(); return; } res = Math.sqrt(x); break;
      case 'cbrt': res = Math.cbrt(x); break;
      case 'inv': if (x === 0) { S.current = 'Cannot divide by zero'; S.error = true; display(); return; } res = 1 / x; break;
      case 'pi': res = Math.PI; break;
      case 'e': res = Math.E; break;
      case 'pow10': res = Math.pow(10, x); break;
      case 'pow2': res = Math.pow(2, x); break;
      case 'ln': if (x <= 0) { S.current = 'Invalid input'; S.error = true; display(); return; } res = Math.log(x); break;
      case 'log': if (x <= 0) { S.current = 'Invalid input'; S.error = true; display(); return; } res = Math.log10(x); break;
      case 'fact': {
        if (x < 0 || !Number.isInteger(x) || x > 170) { S.current = 'Invalid input'; S.error = true; display(); return; }
        res = 1; for (let i = 2; i <= x; i++) res *= i; break;
      }
      case 'abs': res = Math.abs(x); break;
      case 'exp': res = Math.exp(x); break;
      case 'rand': res = Math.random(); break;
      default: res = x;
    }
    S.current = fmt(res); S.fresh = true; display();
  }

  function renderPad() {
    const sci = S.mode === 'scientific';
    sciEl.style.display = sci ? '' : 'none';
    sciEl.innerHTML = sci ? [
      ['pi', 'π'], ['e', 'e'], ['sqr', 'x²'], ['cube', 'x³'], ['pow2', '2ˣ'], ['pow10', '10ˣ'],
      ['sqrt', '²√x'], ['cbrt', '³√x'], ['inv', '¹/x'], ['abs', '|x|'], ['ln', 'ln'], ['log', 'log'],
      ['fact', 'n!'], ['exp', 'eˣ'], ['rand', 'Rand'], ['percent', '%'],
    ].map(([k, l]) => `<button type="button" class="calc-key sci" data-sci="${k}">${l}</button>`).join('') : '';
    const keys = [
      ['clear', 'C', 'fn'], ['ce', 'CE', 'fn'], ['back', '⌫', 'fn'], ['div', '÷', 'op'],
      ['7', '7', 'num'], ['8', '8', 'num'], ['9', '9', 'num'], ['mul', '×', 'op'],
      ['4', '4', 'num'], ['5', '5', 'num'], ['6', '6', 'num'], ['sub', '−', 'op'],
      ['1', '1', 'num'], ['2', '2', 'num'], ['3', '3', 'num'], ['add', '+', 'op'],
      ['neg', '±', 'num'], ['0', '0', 'num'], ['dot', '.', 'num'], ['eq', '=', 'eq'],
    ];
    padEl.innerHTML = keys.map(([k, l, cls]) => `<button type="button" class="calc-key ${cls}" data-key="${k}">${l}</button>`).join('');
  }
  function renderHistory() {
    histEl.classList.toggle('open', S.showHistory);
    if (!S.showHistory) { histEl.innerHTML = ''; return; }
    histEl.innerHTML = `<div class="calc-hist-head"><span>History</span><button type="button" class="calc-hist-clear" data-calc="clear-history" ${S.history.length ? '' : 'disabled'}>Clear</button></div>
      <div class="calc-hist-list">${S.history.length ? S.history.map((h, i) => `<button type="button" class="calc-hist-item" data-hist="${i}"><span class="calc-hist-expr">${esc(h.expr)}</span><span class="calc-hist-res">${esc(group(h.result))}</span></button>`).join('') : '<div class="calc-hist-empty">There’s no history yet.</div>'}</div>`;
  }
  function press(k) {
    if (/^[0-9]$/.test(k)) inputDigit(k);
    else if (k === 'dot') inputDot();
    else if (k === 'add' || k === 'sub' || k === 'mul' || k === 'div') setOp(k);
    else if (k === 'eq') equals();
    else if (k === 'clear') clearAll();
    else if (k === 'ce') clearEntry();
    else if (k === 'back') backspace();
    else if (k === 'neg') negate();
    else if (k === 'percent') percent();
  }
  function openMenu(anchor) {
    openContextMenuAt([
      { label: 'Standard', checked: S.mode === 'standard', action: () => { S.mode = 'standard'; renderPad(); display(); } },
      { label: 'Scientific', checked: S.mode === 'scientific', action: () => { S.mode = 'scientific'; renderPad(); display(); } },
      { sep: true },
      { label: 'History', glyph: G.recent, checked: S.showHistory, action: () => { S.showHistory = !S.showHistory; renderHistory(); } },
      { sep: true },
      { label: 'About Calculator', glyph: G.info, action: () => showAlert({ title: 'Calculator', message: 'Windows Calculator', detail: 'Version 11.2410.0.0\nStandard and Scientific modes with history and keyboard support.' }) },
    ], anchor, { minWidth: 220 });
  }

  root.addEventListener('click', e => {
    const key = e.target.closest('[data-key]');
    if (key) { press(key.dataset.key); return; }
    const sci = e.target.closest('[data-sci]');
    if (sci) {
      unary(sci.dataset.sci); return;
    }
    const btn = e.target.closest('[data-calc]');
    if (btn) {
      const a = btn.dataset.calc;
      if (a === 'menu') openMenu(btn);
      else if (a === 'history') { S.showHistory = !S.showHistory; renderHistory(); }
      else if (a === 'clear-history') { S.history = []; renderHistory(); }
      return;
    }
    const hist = e.target.closest('[data-hist]');
    if (hist) {
      const item = S.history[parseInt(hist.dataset.hist, 10)];
      if (item) { S.current = item.result; S.fresh = true; S.error = false; display(); }
    }
  });

  const onKey = e => {
    if (!ctx.isActive()) return;
    if (e.target.closest('input, textarea, [contenteditable]')) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    if (/^[0-9]$/.test(k)) { press(k); e.preventDefault(); }
    else if (k === '.' || k === ',') { press('dot'); e.preventDefault(); }
    else if (k === '+') { press('add'); e.preventDefault(); }
    else if (k === '-') { press('sub'); e.preventDefault(); }
    else if (k === '*') { press('mul'); e.preventDefault(); }
    else if (k === '/') { press('div'); e.preventDefault(); }
    else if (k === 'Enter' || k === '=') { press('eq'); e.preventDefault(); }
    else if (k === 'Escape') { press('clear'); e.preventDefault(); }
    else if (k === 'Backspace') { press('back'); e.preventDefault(); }
    else if (k === '%') { press('percent'); e.preventDefault(); }
    else if (k === 'Delete') { press('ce'); e.preventDefault(); }
  };
  window.addEventListener('keydown', onKey);

  renderPad(); display(); renderHistory();
  ctx.setTitle('Calculator');

  return { onClose() { window.removeEventListener('keydown', onKey); } };
}
