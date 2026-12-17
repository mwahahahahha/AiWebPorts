// Main-site integration test: load the AiWebPorts desktop, sign in, open Start > GitHub Apps > JADX,
// confirm service-worker Range proxying, load the sample APK inside the iframe and export a ZIP.
// Usage: node main-site-jadx.mjs [baseUrl]   (default http://127.0.0.1:8090/)
// The base URL must serve the AiWebPorts main-site HTML/JS/sw.js over localhost (or HTTPS) so the
// service worker can register; the proxy then loads the JADX branch build from GitHub.
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const base = process.argv[2] || 'http://127.0.0.1:8090/';
const outDir = path.resolve('tests-out', 'main-site-jadx');
fs.mkdirSync(outDir, { recursive: true });
const t0 = Date.now();
const lines = [];
const log = (s) => { const m = `[${((Date.now() - t0) / 1000).toFixed(1)}s] ${s}`; lines.push(m); console.log(m); };
const finish = (code) => { fs.writeFileSync(path.join(outDir, 'main-site.log.txt'), lines.join('\n')); process.exit(code); };

const browser = await chromium.launch({
  headless: process.env.HEADED !== '1', channel: 'chromium',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
});
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
const page = await context.newPage();
page.on('pageerror', e => log('[pageerror] ' + e.message));
page.on('console', m => { if (m.type() === 'error' && m.text().length < 300) log('[console:error] ' + m.text()); });

const jarResponses = [];
page.on('response', async (res) => {
  const url = res.url();
  if (url.includes('/webapps/jadx/') && url.includes('jadx-gui-all.jar')) {
    const h = res.headers();
    jarResponses.push({ status: res.status(), range: h['content-range'] || '', len: h['content-length'] || '', xsrc: h['x-win11-branch-source'] || '' });
  }
});

try {
  await page.goto(base + '?fast=1&reset=1', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.ready, null, { timeout: 30000 });
  // Ensure the page is controlled by the SW.
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 30000 }).catch(async () => {
    await page.reload({ waitUntil: 'domcontentloaded' });
  });
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 30000 });
  log('service worker controlling page');

  // Boot -> lock screen -> first-run setup.
  await page.waitForSelector('#lockscreen.active', { timeout: 20000 });
  await page.click('#lockscreen');
  await page.waitForSelector('#su-name', { timeout: 15000 });
  await page.fill('#su-name', 'Port Tester');
  await page.fill('#su-username', 'tester');
  await page.fill('#su-pass', 'pass1234');
  await page.fill('#su-pass2', 'pass1234');
  await page.click('#su-submit');
  await page.waitForFunction(() => {
    const w = document.getElementById('welcome-screen');
    return document.getElementById('taskbar') && (!w || !w.classList.contains('active'));
  }, null, { timeout: 60000 });
  await page.waitForTimeout(1500);
  log('desktop ready');

  const catalog = await page.evaluate(() => ({
    ids: window.__win11.getBranchCatalog().map(a => a.id),
    jadx: window.__win11.getBranchApp('jadx'),
    source: window.__win11.state ? 'ok' : 'no-state',
  }));
  log('catalog ids: ' + catalog.ids.join(','));
  if (!catalog.jadx || catalog.jadx.branch !== 'Jadx' || catalog.jadx.repoPath !== 'web') {
    throw new Error('jadx catalog entry missing or wrong: ' + JSON.stringify(catalog.jadx));
  }
  await page.screenshot({ path: path.join(outDir, '01-desktop.png'), timeout: 25000 });

  // Start -> GitHub Apps category -> JADX tile.
  await page.click('.tb-start[data-tb="start"]');
  await page.waitForSelector('#start-menu [data-start-cat="GitHub Apps"]', { timeout: 10000 });
  await page.click('#start-menu [data-start-cat="GitHub Apps"]');
  await page.waitForTimeout(500);
  await page.waitForSelector('#start-menu [data-start-app="jadx"]', { timeout: 10000 });
  const tileInfo = await page.evaluate(() => {
    const tile = document.querySelector('#start-menu [data-start-app="jadx"]');
    const img = tile.querySelector('img');
    return { text: tile.textContent.trim(), icon: img.getAttribute('src'), iconOk: img.complete && img.naturalWidth > 0,
      pill: document.querySelector('#start-menu [data-start-pill="GitHub Apps"]')?.classList.contains('active'),
      tileCount: document.querySelectorAll('#start-menu .start-all-grid [data-start-app]').length };
  });
  log('start menu GitHub Apps: ' + JSON.stringify(tileInfo));
  if (!tileInfo.iconOk) throw new Error('JADX app icon did not load');
  await page.screenshot({ path: path.join(outDir, '02-start-github-apps.png'), timeout: 25000 });
  await page.click('#start-menu [data-start-app="jadx"]');
  await page.waitForSelector('.branch-frame', { timeout: 15000 });
  log('JADX window/iframe opened');

  const frameHandle = await page.waitForSelector('.branch-frame', { timeout: 10000 });
  const frame = await frameHandle.contentFrame();
  await frame.waitForLoadState('domcontentloaded');
  log('iframe URL: ' + frame.url());
  await page.waitForTimeout(4000);
  await page.screenshot({ path: path.join(outDir, '03-jadx-window.png'), timeout: 25000 });

  await frame.waitForFunction(() => document.querySelector('#status-text')?.textContent === 'Ready', null, { timeout: 240000 });
  log('JADX ready in main-site iframe; status=' + await frame.textContent('#status-text'));
  await frame.waitForFunction(() => !document.querySelector('#btn-sample')?.disabled, null, { timeout: 20000 });
  await frame.click('#btn-sample');
  await frame.waitForFunction(() => document.querySelector('#status-text')?.textContent === 'Ready' && document.querySelector('#btn-export') && !document.querySelector('#btn-export').disabled, null, { timeout: 150000 });
  await page.waitForTimeout(5500);
  await page.screenshot({ path: path.join(outDir, '04-jadx-sample-loaded.png'), timeout: 25000 });
  log('sample APK loaded in iframe');

  const dlPromise = page.waitForEvent('download', { timeout: 120000 });
  await frame.click('#btn-export');
  const dl = await dlPromise;
  const zipPath = path.join(outDir, 'download-' + dl.suggestedFilename());
  await dl.saveAs(zipPath);
  const failure = await dl.failure();
  if (failure) throw new Error('download failed: ' + failure);
  const buf = fs.readFileSync(zipPath);
  if (!(buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04)) throw new Error('not a ZIP');
  if (buf.length < 1000) throw new Error('ZIP too small');
  log(`export downloaded: ${dl.suggestedFilename()} (${buf.length} bytes, ZIP magic OK)`);
  await frame.waitForFunction(() => document.querySelector('#btn-export-label')?.textContent === 'Export ZIP', null, { timeout: 60000 });
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(outDir, '05-jadx-exported.png'), timeout: 25000 });

  const statuses = jarResponses.reduce((acc, r) => { acc[r.status] = (acc[r.status] || 0) + 1; return acc; }, {});
  const partial = jarResponses.filter(r => r.status === 206);
  log(`JAR via SW: ${jarResponses.length} responses, statuses=${JSON.stringify(statuses)}, 206 count=${partial.length}`);
  if (!partial.length) throw new Error('no 206 Partial Content responses for JAR');
  if (jarResponses.some(r => r.status >= 400)) throw new Error('JAR proxy returned an error status');
  log('sample 206 headers: ' + JSON.stringify(partial.slice(0, 3)));
  log('PASS main-site-jadx: Start menu tile, iframe launch, SW Range proxy, sample load, export ZIP');
  await browser.close();
  finish(0);
} catch (err) {
  log('FAIL main-site-jadx: ' + (err.stack || err));
  try { await page.screenshot({ path: path.join(outDir, 'error.png'), timeout: 20000 }); } catch (_) {}
  await browser.close().catch(() => {});
  finish(1);
}
