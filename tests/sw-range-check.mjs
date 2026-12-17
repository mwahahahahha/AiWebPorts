// Service-worker proxy check for the AiWebPorts main site: verifies that the JADX branch
// assets load through /webapps/jadx/* and that the JAR returns proper 206 Range responses
// (CheerpJ requires Content-Range).
// Usage: node sw-range-check.mjs [baseUrl]   (default http://127.0.0.1:8090/)
import { chromium } from 'playwright';

const base = process.argv[2] || 'http://127.0.0.1:8090/';
const browser = await chromium.launch({ headless: process.env.HEADED !== '1', channel: 'chromium', args: ['--no-sandbox'] });
const context = await browser.newContext();
const page = await context.newPage();
try {
  await page.goto(base + '?fast=1', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.ready, null, { timeout: 30000 });
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 30000 }).catch(async () => {
    await page.reload({ waitUntil: 'domcontentloaded' });
  });
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 30000 });

  const res = await page.evaluate(async () => {
    const out = {};
    const r1 = await fetch('/webapps/jadx/jadx-gui-all.jar', { headers: { Range: 'bytes=0-99' } });
    out.jar = { status: r1.status, cr: r1.headers.get('content-range'), cl: r1.headers.get('content-length'), ar: r1.headers.get('accept-ranges'), ct: r1.headers.get('content-type'), len: (await r1.arrayBuffer()).byteLength };
    const r2 = await fetch('/webapps/jadx/jadx-gui-all.jar', { headers: { Range: 'bytes=100-199' } });
    out.jar2 = { status: r2.status, cr: r2.headers.get('content-range'), len: (await r2.arrayBuffer()).byteLength };
    for (const p of ['/webapps/jadx/index.html', '/webapps/jadx/assets/jadx-logo.png', '/webapps/jadx/assets/jadx-logo-48.png', '/webapps/jadx/sample/small.apk', '/webapps/jadx/app.js']) {
      const r = await fetch(p);
      out[p] = { status: r.status, len: (await r.arrayBuffer()).byteLength };
    }
    return out;
  });
  console.log(JSON.stringify(res, null, 2));

  const errors = [];
  if (res.jar.status !== 206) errors.push('first Range request status ' + res.jar.status + ' (expected 206)');
  if (!/^bytes 0-99\/\d+$/.test(res.jar.cr || '')) errors.push('bad Content-Range for bytes=0-99: ' + res.jar.cr);
  if (res.jar.len !== 100) errors.push('first Range body length ' + res.jar.len + ' (expected 100)');
  if (res.jar2.status !== 206) errors.push('second Range request status ' + res.jar2.status + ' (expected 206)');
  if (!/^bytes 100-199\/\d+$/.test(res.jar2.cr || '')) errors.push('bad Content-Range for bytes=100-199: ' + res.jar2.cr);
  if (res.jar2.len !== 100) errors.push('second Range body length ' + res.jar2.len + ' (expected 100)');
  for (const p of ['/webapps/jadx/index.html', '/webapps/jadx/assets/jadx-logo.png', '/webapps/jadx/assets/jadx-logo-48.png', '/webapps/jadx/sample/small.apk', '/webapps/jadx/app.js']) {
    if (res[p].status !== 200 || res[p].len < 1) errors.push(p + ' returned status ' + res[p].status + ' len ' + res[p].len);
  }
  if (errors.length) {
    console.error('FAIL sw-range-check: ' + errors.join('; '));
    process.exitCode = 1;
  } else {
    console.log('PASS sw-range-check: JAR 206 with Content-Range and branch assets return 200');
  }
} catch (err) {
  console.error('FAIL sw-range-check: ' + (err.stack || err));
  process.exitCode = 1;
} finally {
  await browser.close().catch(() => {});
}
