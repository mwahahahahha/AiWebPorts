// Save project and reopen test: File -> Save project as..., then upload the .jadx file again.
// Usage: node save-project.mjs [url]   (demo=1 is appended automatically)
import path from 'node:path';
import fs from 'node:fs';
import {
  DEFAULT_URL, setupOutput, createLogger, launchBrowser, attachPage,
  waitReady, waitLoaded, shot, withDemo, saveDownload, selectViaToolbar,
} from './helpers.mjs';

const baseUrl = process.argv[2] || DEFAULT_URL;
const url = withDemo(baseUrl);
const outDir = setupOutput('save-project');
const log = createLogger('save-project');

const browser = await launchBrowser();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
let exitCode = 0;

try {
  const page = await attachPage(context, url, log);
  await waitReady(page);
  await waitLoaded(page, 150000);
  await page.waitForTimeout(1200);
  log.info('demo sample loaded');

  // Open File menu (14,79) then "Save project as..." near (60,221).
  await page.mouse.click(14, 79);
  await page.waitForTimeout(1200);
  await shot(page, outDir, '01-file-menu.png');
  const dlPromise = page.waitForEvent('download', { timeout: 30000 });
  await page.mouse.click(60, 221);
  const saved = await saveDownload(page, dlPromise, outDir, '');
  if (!saved.name.endsWith('.jadx')) throw new Error('expected .jadx download, got ' + saved.name);
  const json = JSON.parse(fs.readFileSync(saved.path, 'utf8'));
  if (!Array.isArray(json.files) || json.files.length === 0) throw new Error('saved project has no files list');
  log.info(`saved project ${saved.name} (${saved.size} bytes), files=${JSON.stringify(json.files)}`);
  await page.waitForTimeout(1200);
  await shot(page, outDir, '02-project-saved.png');

  // Re-upload the saved project through the toolbar picker.
  await selectViaToolbar(page, saved.path);
  await page.waitForTimeout(800);
  await waitLoaded(page, 120000);
  await page.waitForTimeout(1000);
  await shot(page, outDir, '03-project-reopened.png');
  log.info('reopened saved project after upload');

  log.info('PASS save-project');
} catch (err) {
  exitCode = 1;
  log.info('FAIL save-project: ' + (err.stack || err));
} finally {
  await browser.close().catch(() => {});
  log.save(path.join(outDir, 'save-project.log.txt'));
  process.exit(exitCode);
}
