// Real APK test: upload an arbitrary APK, wait for JADX to load it, export a ZIP and verify it.
// Usage: TEST_APK=/path/to/app.apk node real-apk.mjs [url]
// Large APKs can take minutes or time out; that is reported, not hidden.
import path from 'node:path';
import fs from 'node:fs';
import {
  DEFAULT_URL, setupOutput, createLogger, launchBrowser, attachPage,
  waitReady, waitLoaded, shot, selectViaToolbar, saveDownload, isZipFile,
} from './helpers.mjs';

const url = process.argv[2] || DEFAULT_URL;
const apk = process.env.TEST_APK;
if (!apk || !fs.existsSync(apk)) {
  console.error('Set TEST_APK to an APK file path');
  process.exit(2);
}
const outDir = setupOutput('real-apk');
const log = createLogger('real-apk');
const loadTimeout = Number(process.env.LOAD_TIMEOUT_MS || 240000);
const exportTimeout = Number(process.env.EXPORT_TIMEOUT_MS || 240000);

const browser = await launchBrowser();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
let exitCode = 0;

try {
  const page = await attachPage(context, url, log);
  await waitReady(page);
  await page.waitForTimeout(5000);
  await shot(page, outDir, '01-start-page.png');

  const tOpen = Date.now();
  await selectViaToolbar(page, apk);
  log.info(`uploaded ${path.basename(apk)} (${fs.statSync(apk).size} bytes); waiting for load`);
  await waitLoaded(page, loadTimeout);
  log.info(`loaded in ${((Date.now() - tOpen) / 1000).toFixed(1)}s`);
  await page.waitForTimeout(1500);
  await shot(page, outDir, '02-loaded.png');

  const dlPromise = page.waitForEvent('download', { timeout: exportTimeout });
  const tExport = Date.now();
  await page.click('#btn-export');
  log.info('export started; waiting for download');
  const exported = await saveDownload(page, dlPromise, outDir, 'download-');
  log.info(`export downloaded in ${((Date.now() - tExport) / 1000).toFixed(1)}s: ${exported.name} (${exported.size} bytes)`);
  if (!isZipFile(exported.path)) throw new Error('exported file is not a ZIP: ' + exported.path);
  if (exported.size < 1000) throw new Error('exported ZIP is unexpectedly small: ' + exported.size);
  await page.waitForFunction(() => document.querySelector('#btn-export-label')?.textContent === 'Export ZIP', null, { timeout: 60000 });
  await page.waitForTimeout(700);
  await shot(page, outDir, '03-exported.png');

  log.info('PASS real-apk');
} catch (err) {
  exitCode = 1;
  log.info('FAIL real-apk: ' + (err.stack || err));
} finally {
  await browser.close().catch(() => {});
  log.save(path.join(outDir, 'real-apk.log.txt'));
  process.exit(exitCode);
}
