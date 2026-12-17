import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

export const DEFAULT_URL = 'http://127.0.0.1:8080/web/index.html';

export function setupOutput(name) {
  const dir = path.resolve('tests-out', name);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function createLogger(prefix = 'test') {
  const t0 = Date.now();
  const lines = [];
  const stamp = () => ((Date.now() - t0) / 1000).toFixed(1) + 's';
  return {
    info(line) {
      const s = `[${stamp()}] ${line}`;
      lines.push(s);
      console.log(`[${prefix}] ${s}`);
    },
    save(file) {
      fs.writeFileSync(file, lines.join('\n'));
    },
  };
}

export async function launchBrowser(headless = process.env.HEADED !== '1') {
  return chromium.launch({
    headless,
    channel: 'chromium',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-features=Translate'],
  });
}

export function attachLogging(page, log) {
  page.on('pageerror', (err) => log.info(`[pageerror] ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    if (text.length < 400) log.info(`[console:error] ${text}`);
  });
}

export async function attachPage(context, url, log) {
  const page = await context.newPage();
  if (log) attachLogging(page, log);
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  return page;
}

export async function waitReady(page, timeout = 180000) {
  await page.waitForFunction(() => document.querySelector('#status-text')?.textContent === 'Ready', null, { timeout });
}

export async function waitLoaded(page, timeout = 240000) {
  await page.waitForFunction(() => {
    const t = document.querySelector('#status-text')?.textContent;
    const b = document.querySelector('#btn-export');
    return t === 'Ready' && b && !b.disabled;
  }, null, { timeout });
}

export async function shot(page, dir, name, timeout = 25000) {
  const file = path.join(dir, name);
  await page.screenshot({ path: file, timeout });
  return file;
}

export async function selectViaToolbar(page, filePath) {
  const chooserPromise = page.waitForEvent('filechooser', { timeout: 15000 });
  await page.click('#btn-open');
  const chooser = await chooserPromise;
  await chooser.setFiles(filePath);
}

export async function saveDownload(page, downloadPromise, dir, prefix = 'download-') {
  const dl = await downloadPromise;
  const name = dl.suggestedFilename();
  const target = path.join(dir, prefix + name);
  await dl.saveAs(target);
  const failure = await dl.failure();
  if (failure) throw new Error(`download failed: ${failure}`);
  return { name, path: target, size: fs.statSync(target).size };
}

export function isZipFile(filePath) {
  const fd = fs.openSync(filePath, 'r');
  try {
    const head = Buffer.alloc(4);
    fs.readSync(fd, head, 0, 4, 0);
    return head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04;
  } finally {
    fs.closeSync(fd);
  }
}

export function withDemo(url) {
  return url + (url.includes('?') ? '&' : '?') + 'demo=1';
}
