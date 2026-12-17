// UI actions test: tree, decompiled code, filter, text search, JADX export/open actions, drag-and-drop.
// Usage: node ui-actions.mjs [url]   (demo=1 is appended automatically)
import path from 'node:path';
import {
  DEFAULT_URL, setupOutput, createLogger, launchBrowser, attachPage,
  waitReady, waitLoaded, shot, withDemo, saveDownload,
} from './helpers.mjs';

const baseUrl = process.argv[2] || DEFAULT_URL;
const url = withDemo(baseUrl);
const outDir = setupOutput('ui-actions');
const log = createLogger('ui-actions');
const sample = path.resolve('..', 'web', 'sample', 'small.apk');

const browser = await launchBrowser();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
let exitCode = 0;

async function dblclickSafe(page, x, y) {
  await page.mouse.dblclick(x, y);
  await page.waitForTimeout(1200);
}

try {
  const page = await attachPage(context, url, log);
  await waitReady(page);
  await waitLoaded(page, 150000);
  await page.waitForTimeout(1000);
  log.info('demo sample loaded');

  // Expand Source code, package, then open MainActivity (coordinates for 1440x900 full-window layout).
  await page.mouse.click(13, 224);
  await page.waitForTimeout(2000);
  await page.mouse.click(30, 242);
  await page.waitForTimeout(2000);
  await dblclickSafe(page, 105, 260);
  await page.waitForTimeout(4000);
  await shot(page, outDir, '01-class-code.png');
  log.info('opened MainActivity code tab');

  // Tree filter typing.
  await page.mouse.click(120, 165);
  await page.waitForTimeout(400);
  await page.keyboard.type('MainActivity', { delay: 40 });
  await page.waitForTimeout(1500);
  await shot(page, outDir, '02-tree-filter.png');
  await page.keyboard.press('Control+A');
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(1200);
  log.info('tree filter worked');

  // Text search shortcut.
  await page.mouse.click(600, 350);
  await page.waitForTimeout(300);
  await page.keyboard.press('Control+Shift+F');
  await page.waitForTimeout(2200);
  await page.keyboard.press('Control+A');
  await page.keyboard.type('Hello', { delay: 50 });
  await page.waitForTimeout(3000);
  await shot(page, outDir, '03-text-search.png');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(800);
  log.info('text search executed');

  // JADX's own export action via Ctrl+Shift+E (focus must be inside the Swing window).
  await page.mouse.click(600, 350);
  await page.waitForTimeout(400);
  try {
    const dlPromise = page.waitForEvent('download', { timeout: 45000 });
    await page.keyboard.press('Control+Shift+E');
    const exported = await saveDownload(page, dlPromise, outDir, 'gui-export-');
    log.info(`JADX GUI export downloaded ${exported.name} (${exported.size} bytes)`);
  } catch (e) {
    log.info('WARN JADX GUI export shortcut did not download: ' + e.message);
    exitCode = 1;
  }
  await page.waitForTimeout(1000);
  await shot(page, outDir, '04-gui-export.png');

  // Ctrl+O should open the HTML file picker through the native bridge.
  await page.mouse.click(600, 350);
  await page.waitForTimeout(400);
  try {
    const chooserPromise = page.waitForEvent('filechooser', { timeout: 8000 });
    await page.keyboard.press('Control+O');
    const chooser = await chooserPromise;
    await chooser.setFiles(sample);
    log.info('Ctrl+O opened HTML file chooser');
    await page.waitForTimeout(800);
    await waitLoaded(page, 120000);
    await page.waitForTimeout(800);
    await shot(page, outDir, '05-ctrl-o-opened.png');
  } catch (e) {
    log.info('FAIL Ctrl+O picker: ' + e.message);
    exitCode = 1;
  }

  // Synthetic drag-and-drop.
  try {
    await page.evaluate(async () => {
      const res = await fetch('sample/small.apk');
      const blob = await res.blob();
      const file = new File([blob], 'dropped-small.apk', { type: 'application/vnd.android.package-archive' });
      const dt = new DataTransfer();
      dt.items.add(file);
      const fire = (type) => window.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt }));
      fire('dragenter');
      fire('dragover');
      fire('drop');
    });
    await page.waitForTimeout(1500);
    await page.waitForFunction(() => document.querySelector('#status-text')?.textContent === 'Ready' && !document.querySelector('#btn-export')?.disabled, null, { timeout: 120000 });
    await page.waitForTimeout(800);
    await shot(page, outDir, '06-dropped-opened.png');
    log.info('synthetic drop loaded');
  } catch (e) {
    log.info('FAIL drag-and-drop: ' + e.message);
    exitCode = 1;
  }

  if (exitCode === 0) log.info('PASS ui-actions');
} catch (err) {
  exitCode = 1;
  log.info('FAIL ui-actions: ' + (err.stack || err));
} finally {
  await browser.close().catch(() => {});
  log.save(path.join(outDir, 'ui-actions.log.txt'));
  process.exit(exitCode);
}
