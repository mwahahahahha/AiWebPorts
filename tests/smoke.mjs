// Smoke test: start page, sample load, ZIP export, toolbar file picker.
// Usage: node smoke.mjs [url]
import path from 'node:path';
import fs from 'node:fs';
import {
  DEFAULT_URL, setupOutput, createLogger, launchBrowser, attachPage,
  waitReady, waitLoaded, shot, selectViaToolbar, saveDownload, isZipFile,
} from './helpers.mjs';

const url = process.argv[2] || DEFAULT_URL;
const outDir = setupOutput('smoke');
const log = createLogger('smoke');
const sample = path.resolve('..', 'web', 'sample', 'small.apk');

const browser = await launchBrowser();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
let exitCode = 0;
try {
  const page = await attachPage(context, url, log);
  await shot(page, outDir, '01-boot.png');
  await waitReady(page);
  log.info('JADX ready');
  await page.waitForTimeout(6000);
  await shot(page, outDir, '02-start-page.png');

  await page.click('#btn-sample');
  await waitLoaded(page, 120000);
  await page.waitForTimeout(1200);
  await shot(page, outDir, '03-sample-loaded.png');
  log.info('sample loaded');

  const dlPromise = page.waitForEvent('download', { timeout: 90000 });
  await page.click('#btn-export');
  const exported = await saveDownload(page, dlPromise, outDir, 'download-');
  if (!isZipFile(exported.path)) throw new Error('exported file is not a ZIP: ' + exported.path);
  if (exported.size < 1000) throw new Error('exported ZIP is unexpectedly small: ' + exported.size);
  log.info(`export downloaded: ${exported.name} (${exported.size} bytes, ZIP magic OK)`);
  await page.waitForFunction(() => document.querySelector('#btn-export-label')?.textContent === 'Export ZIP', null, { timeout: 60000 });
  await page.waitForTimeout(600);
  await shot(page, outDir, '04-exported.png');

  await page.waitForTimeout(500);
  await selectViaToolbar(page, sample);
  await page.waitForTimeout(700);
  await waitLoaded(page, 120000);
  await page.waitForTimeout(800);
  await shot(page, outDir, '05-toolbar-open.png');
  log.info('toolbar file picker opened sample successfully');

  log.info('PASS smoke: ready, sample load, export ZIP, toolbar picker');
} catch (err) {
  exitCode = 1;
  log.info('FAIL smoke: ' + (err.stack || err));
} finally {
  await browser.close().catch(() => {});
  log.save(path.join(outDir, 'smoke.log.txt'));
  process.exit(exitCode);
}
