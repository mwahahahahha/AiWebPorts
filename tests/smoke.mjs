#!/usr/bin/env node
// Browser smoke test for Mindustry Web.
// Usage: BASE_URL=http://127.0.0.1:3000/ node tests/smoke.mjs
// Requires: npm install && npx playwright install chromium

import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE_URL = (process.env.BASE_URL || 'http://127.0.0.1:3000/').replace(/\/?$/, '/');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ARTIFACTS = path.join(ROOT, 'tests', 'artifacts');
fs.mkdirSync(ARTIFACTS, { recursive: true });

const results = [];
function pass(name, detail = '') {
  results.push({ name, ok: true, detail });
  console.log(`PASS  ${name}${detail ? ' — ' + detail : ''}`);
}
function fail(name, err) {
  results.push({ name, ok: false, detail: String(err && err.message || err) });
  console.error(`FAIL  ${name} — ${err && err.message || err}`);
  throw err;
}
async function step(name, fn) {
  try { const detail = await fn(); pass(name, detail || ''); }
  catch (err) { fail(name, err); }
}

const browser = await chromium.launch({
  headless: true,
  args: ['--ignore-gpu-blocklist', '--enable-webgl', '--enable-unsafe-swiftshader']
});
const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, acceptDownloads: true });
const page = await context.newPage();
page.on('dialog', (d) => d.accept().catch(() => {}));
const consoleErrors = [];
page.on('pageerror', (err) => consoleErrors.push(String(err)));

const phase = () => page.evaluate(() => document.body.dataset.phase);
const fatalVisible = () => page.evaluate(() => !document.getElementById('fatal').hidden);
const playLabel = () => page.evaluate(() => document.querySelector('#btnPlay span')?.textContent || '');
const hintText = () => page.evaluate(() => document.getElementById('savedHint')?.textContent || '');
const saveLabel = () => page.evaluate(() => document.getElementById('saveLabel')?.textContent || '');
const hostHas = (p) => page.evaluate((p) => !!(window.mindustryHost && window.mindustryHost.files.has(p)), p);

async function waitLanding() {
  await page.waitForSelector('#btnPlay', { state: 'visible', timeout: 30000 });
  await page.waitForFunction(() => document.body.dataset.phase === 'splash', null, { timeout: 30000 });
  await page.waitForFunction(() => !document.getElementById('savedHint').textContent.includes('Checking'), null, { timeout: 15000 });
}
async function startAndWait() {
  await page.click('#btnPlay');
  await page.waitForFunction(() => ['running', 'error'].includes(document.body.dataset.phase), null, { timeout: 240000 });
  if (await fatalVisible()) throw new Error('Fatal overlay shown: ' + await page.evaluate(() => document.getElementById('fatalMessage').textContent));
  await page.waitForFunction(() => document.getElementById('saveLabel').textContent === 'Saved', null, { timeout: 45000 });
}
async function waitMenu() {
  // The game's own menu background takes a few seconds to generate after the engine reports ready.
  await page.waitForTimeout(12000);
}
async function openDrawer() {
  if (!(await page.locator('#drawer').isVisible())) {
    await page.click('#btnMenu');
    await page.waitForSelector('#drawer', { state: 'visible', timeout: 5000 });
  }
}
async function closeDrawer() {
  if (await page.locator('#drawer').isVisible()) {
    await page.click('#btnDrawerClose');
    await page.waitForSelector('#drawer', { state: 'hidden', timeout: 5000 });
  }
}

let backupPath = '';

try {
  await step('landing page loads', async () => {
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await waitLanding();
    const title = await page.title();
    if (!/Mindustry/i.test(title)) throw new Error('Unexpected title: ' + title);
    return title;
  });

  await step('engine starts and main menu is ready', async () => {
    await startAndWait();
    await waitMenu();
    await page.screenshot({ path: path.join(ARTIFACTS, 'menu.png') });
    return 'phase=running, saveLabel=Saved';
  });

  await step('sandbox game starts and creates a save', async () => {
    await page.mouse.click(240, 280); // Play
    await page.waitForTimeout(800);
    await page.mouse.click(460, 348); // Custom Game
    await page.waitForTimeout(1800);
    await page.mouse.click(190, 280); // Ancient Caldera
    await page.waitForTimeout(1500);
    await page.mouse.click(670, 183); // Sandbox
    await page.waitForTimeout(400);
    await page.mouse.click(745, 640); // Play
    await page.waitForFunction(() => window.mindustryHost && window.mindustryHost.files.has('/data/saves/0.msav'), null, { timeout: 45000 });
    await page.waitForFunction(() => document.getElementById('saveLabel').textContent === 'Saved', null, { timeout: 30000 });
    await page.waitForTimeout(2500);
    await page.screenshot({ path: path.join(ARTIFACTS, 'sandbox.png') });
    return 'save /data/saves/0.msav created';
  });

  await step('backup export downloads a valid file', async () => {
    await openDrawer();
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 30000 }),
      page.click('#btnExport')
    ]);
    backupPath = path.join(ARTIFACTS, 'backup.json');
    await download.saveAs(backupPath);
    const payload = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
    if (payload.app !== 'mindustry-web' || payload.format !== 1) throw new Error('Bad backup header');
    if (!payload.files['/data/saves/0.msav']) throw new Error('Backup has no sandbox save');
    await closeDrawer();
    return `${Object.keys(payload.files).length} files, ${fs.statSync(backupPath).size} bytes`;
  });

  await step('reload restores saves and loads the save', async () => {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitLanding();
    const label = await playLabel();
    if (label !== 'Continue') throw new Error('Expected Continue, got ' + label);
    const hint = await hintText();
    if (!/stored file/.test(hint)) throw new Error('Unexpected hint: ' + hint);
    await startAndWait();
    await waitMenu();
    await page.mouse.click(240, 280); // Play
    await page.waitForTimeout(800);
    await page.mouse.click(460, 416); // Load Game
    await page.waitForTimeout(1800);
    await page.mouse.click(640, 300); // first save card
    await page.waitForTimeout(6000);
    if (await fatalVisible()) throw new Error('Fatal overlay after loading save');
    await page.screenshot({ path: path.join(ARTIFACTS, 'loaded-save.png') });
    return hint;
  });

  await step('offline cache completes and offline reload starts the game', async () => {
    await openDrawer();
    await page.click('#btnOffline');
    await page.waitForFunction(() => /Ready —/.test(document.getElementById('offlineSummary').textContent), null, { timeout: 180000 });
    const summary = await page.evaluate(() => document.getElementById('offlineSummary').textContent);
    await closeDrawer();
    await context.setOffline(true);
    try {
      await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
      await waitLanding();
      await startAndWait();
      await page.screenshot({ path: path.join(ARTIFACTS, 'offline.png') });
    } finally {
      await context.setOffline(false);
    }
    return summary;
  });

  await step('erase local data clears saves', async () => {
    await openDrawer();
    await page.click('#btnReset');
    await page.waitForFunction(() => document.body.dataset.phase === 'splash' && document.querySelector('#btnPlay span')?.textContent === 'Play now', null, { timeout: 20000 });
    await waitLanding();
    const hint = await hintText();
    if (/stored file/.test(hint)) throw new Error('Hint still shows stored files: ' + hint);
    return hint;
  });

  await step('backup import restores saves', async () => {
    await page.setInputFiles('#importFile', backupPath);
    await page.waitForFunction(() => document.body.dataset.phase === 'splash' && document.querySelector('#btnPlay span')?.textContent === 'Continue', null, { timeout: 20000 });
    await waitLanding();
    const hint = await hintText();
    if (!/stored file/.test(hint)) throw new Error('Hint after import: ' + hint);
    return hint;
  });

  await step('help dialog and about page', async () => {
    await page.click('#btnControls');
    await page.waitForSelector('#helpDialog[open]', { timeout: 5000 });
    await page.click('#btnHelpClose');
    await page.waitForFunction(() => !document.getElementById('helpDialog').open, null, { timeout: 5000 });
    const about = await context.newPage();
    await about.goto(new URL('about.html', BASE_URL).href, { waitUntil: 'domcontentloaded' });
    const h1 = await about.locator('h1').textContent();
    await about.close();
    if (!/About this port/.test(h1)) throw new Error('Unexpected about heading: ' + h1);
    return h1.trim();
  });

  if (consoleErrors.length) throw new Error('Page errors: ' + consoleErrors.join(' | '));
  console.log(`\nAll ${results.length} smoke checks passed. Artifacts: ${ARTIFACTS}`);
  await browser.close();
  process.exit(0);
} catch (err) {
  console.error('\nSmoke test failed:', err && err.stack || err);
  try { await page.screenshot({ path: path.join(ARTIFACTS, 'failure.png') }); } catch (e) { /* ignore */ }
  await browser.close();
  process.exit(1);
}
