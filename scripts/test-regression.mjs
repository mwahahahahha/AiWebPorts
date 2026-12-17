#!/usr/bin/env node
// Automated browser regression test for the built site/ directory.
// Usage: npm test  (requires `npx playwright install chromium` once)
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = path.join(ROOT, 'site');
const SUBPATH = '/webapps/ilspy/';
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.wasm': 'application/wasm',
  '.pack': 'application/octet-stream', '.dll': 'application/octet-stream', '.dat': 'application/octet-stream'
};
let passed = 0;
let failed = 0;
const failures = [];
function check(name, condition, detail = '') {
  if (condition) {
    passed++;
    console.log(`PASS  ${name}`);
  } else {
    failed++;
    failures.push(name + (detail ? ` — ${detail}` : ''));
    console.error(`FAIL  ${name}${detail ? ' — ' + detail : ''}`);
  }
}

function startServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      let urlPath;
      try { urlPath = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname); }
      catch { res.writeHead(400); res.end('bad request'); return; }
      if (urlPath === SUBPATH.slice(0, -1)) { res.writeHead(302, { Location: SUBPATH + 'index.html' }); res.end(); return; }
      if (urlPath.startsWith(SUBPATH)) urlPath = urlPath.slice(SUBPATH.length - 1);
      else if (!urlPath.startsWith('/')) { res.writeHead(404); res.end('not found'); return; }
      if (urlPath === '/') urlPath = '/index.html';
      const file = path.resolve(SITE, '.' + urlPath);
      if (file !== SITE && !file.startsWith(SITE + path.sep)) { res.writeHead(403); res.end('forbidden'); return; }
      fs.readFile(file, (err, data) => {
        if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('not found'); return; }
        res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
        res.end(data);
      });
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

function zipEntries(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('ZIP EOCD not found');
  const count = buf.readUInt16LE(eocd + 10);
  let pos = buf.readUInt32LE(eocd + 16);
  const entries = new Map();
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(pos) !== 0x02014b50) throw new Error('Bad ZIP central directory entry');
    const method = buf.readUInt16LE(pos + 10);
    const compSize = buf.readUInt32LE(pos + 20);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localOffset = buf.readUInt32LE(pos + 42);
    const name = buf.subarray(pos + 46, pos + 46 + nameLen).toString('utf8');
    entries.set(name, { method, compSize, localOffset });
    pos += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

function extractZipEntry(buf, entry) {
  const nameLen = buf.readUInt16LE(entry.localOffset + 26);
  const extraLen = buf.readUInt16LE(entry.localOffset + 28);
  const start = entry.localOffset + 30 + nameLen + extraLen;
  const data = buf.subarray(start, start + entry.compSize);
  if (entry.method === 0) return data;
  if (entry.method === 8) return zlib.inflateRawSync(data);
  throw new Error(`Unsupported ZIP compression method ${entry.method}`);
}

async function waitAppReady(page, timeout = 60000) {
  await page.waitForFunction(() => {
    const status = document.querySelector('#status-message')?.textContent || '';
    return document.querySelectorAll('.tree-row').length >= 15 && status.startsWith('Ready');
  }, null, { timeout });
  await page.waitForFunction(() => (document.querySelector('.cm-content')?.textContent || '').length > 300, null, { timeout: 30000 });
}

async function main() {
  if (!fs.existsSync(path.join(SITE, 'index.html'))) throw new Error('site/index.html not found; run ./build.sh or npm run build:site first');
  const { server, port } = await startServer();
  const base = `http://127.0.0.1:${port}`;
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  const context = await browser.newContext({ acceptDownloads: true });
  const tempFiles = [];
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(30000);
    const origin = base;
    const requests = [];
    const pageErrors = [];
    const badResponses = [];
    page.on('request', req => {
      try {
        const u = new URL(req.url());
        if (u.origin === origin) requests.push(u.pathname + u.search);
      } catch (_) {}
    });
    page.on('pageerror', err => pageErrors.push(String(err)));
    page.on('response', res => { if (res.status() >= 400) badResponses.push(`${res.status()} ${new URL(res.url()).pathname}`); });

    console.log('--- Subpath startup and relative URLs ---');
    await page.goto(`${base}${SUBPATH}index.html`, { waitUntil: 'domcontentloaded' });
    await waitAppReady(page);
    check('ILSpy boots under /webapps/ilspy/ and auto-opens HelloDecompiler', true);
    const treeCount = await page.locator('.tree-row').count();
    check('assembly tree has at least 15 rows', treeCount >= 15, `count=${treeCount}`);
    const initialCode = await page.locator('.cm-content').first().textContent();
    check('auto-opened Program is decompiled to C#', /class\s+Program/.test(initialCode) && /Main\s*\(/.test(initialCode), `chars=${initialCode.length}`);
    const badRelative = requests.filter(p => !p.startsWith(SUBPATH));
    check('all browser requests stay under /webapps/ilspy/', badRelative.length === 0, badRelative.slice(0, 5).join(', '));

    console.log('--- Tree, decompilation and language switch ---');
    await page.locator('.tree-label').filter({ hasText: /^Greeter$/ }).first().click();
    await page.waitForFunction(() => /class\s+Greeter/.test(document.querySelector('.cm-content')?.textContent || '') && /Greet\s*\(/.test(document.querySelector('.cm-content')?.textContent || ''), null, { timeout: 20000 });
    const greeterCode = await page.locator('.cm-content').first().textContent();
    check('clicking Greeter decompiles it to C#', greeterCode.length > 300 && greeterCode.includes('Greet('), `chars=${greeterCode.length}`);

    await page.locator('#tb-language').selectOption('IL');
    await page.waitForFunction(() => (document.querySelector('#status-language')?.textContent || '').trim() === 'IL' && /(\.class|\.method|IL_)/.test(document.querySelector('.cm-content')?.textContent || ''), null, { timeout: 20000 });
    const ilCode = await page.locator('.cm-content').first().textContent();
    check('switching language decompiles Greeter to IL', /(\.class|\.method|IL_)/.test(ilCode), `chars=${ilCode.length}`);
    await page.locator('#tb-language').selectOption('CSharp');
    await page.waitForFunction(() => (document.querySelector('#status-language')?.textContent || '').trim() === 'C#' && /class\s+Greeter/.test(document.querySelector('.cm-content')?.textContent || ''), null, { timeout: 20000 });
    check('switching back restores C# output', true);

    console.log('--- Search ---');
    await page.locator('#tb-search').click();
    await page.locator('#search-input').fill('Greet');
    await page.locator('#search-input').press('Enter');
    await page.waitForFunction(() => document.querySelectorAll('#search-results .search-row').length >= 1 && /result/i.test(document.querySelector('#search-summary')?.textContent || ''), null, { timeout: 20000 });
    const searchRows = await page.locator('#search-results .search-row').count();
    const searchSummary = await page.locator('#search-summary').textContent();
    check('search for Greet returns results', searchRows >= 1 && /result/i.test(searchSummary), `rows=${searchRows}, summary=${searchSummary.trim()}`);
    await page.locator('#search-close').click();

    console.log('--- About dialog and bundled notices ---');
    await page.locator('#tb-about').click();
    await page.waitForSelector('.modal');
    await page.waitForFunction(() => (document.querySelector('#about-text')?.textContent || '').length > 50 && !/Loading/.test(document.querySelector('#about-text').textContent), null, { timeout: 10000 });
    await page.locator('[data-about-tab="license"]').click();
    await page.waitForFunction(() => /MIT/i.test(document.querySelector('#about-text')?.textContent || ''), null, { timeout: 10000 });
    await page.locator('[data-about-tab="notices"]').click();
    await page.waitForFunction(() => (document.querySelector('#about-text')?.textContent || '').length > 5000, null, { timeout: 10000 });
    const jsLicensesHref = await page.locator('.about-footnote a').getAttribute('href');
    check('About dialog exposes license, notices and JS license file link', jsLicensesHref === 'assets/THIRD-PARTY-JS-LICENSES.txt', `href=${jsLicensesHref}`);
    const jsLicensesRes = await page.request.get(`${base}${SUBPATH}assets/THIRD-PARTY-JS-LICENSES.txt`);
    const jsLicensesText = await jsLicensesRes.text();
    check('bundled JS license file lists CodeMirror and Lezer notices', jsLicensesRes.ok() && /CodeMirror|@codemirror/i.test(jsLicensesText) && /@lezer\/highlight/i.test(jsLicensesText));
    await page.locator('.modal-close').click();
    await page.waitForSelector('.modal', { state: 'detached' });

    console.log('--- Project export ZIP ---');
    await page.locator('#tb-export').click();
    await page.waitForSelector('#export-go');
    const downloadPromise = page.waitForEvent('download');
    await page.locator('#export-go').click();
    const download = await downloadPromise;
    const dlPath = await download.path();
    const zip = fs.readFileSync(dlPath);
    const entries = zipEntries(zip);
    const names = Array.from(entries.keys());
    check('project export downloads a ZIP with HelloDecompiler files', download.suggestedFilename().endsWith('.zip') && names.includes('HelloDecompiler.csproj') && names.filter(n => n.endsWith('.cs')).length >= 5, `entries=${names.length}`);
    const csproj = extractZipEntry(zip, entries.get('HelloDecompiler.csproj')).toString('utf8');
    check('exported csproj is SDK-style net11.0', /<Project\s+Sdk=/.test(csproj) && /net11\.0/.test(csproj));
    const programCs = names.find(n => /(^|\/)Program\.cs$/.test(n));
    const programText = programCs ? extractZipEntry(zip, entries.get(programCs)).toString('utf8') : '';
    check('exported Program.cs contains decompiled C#', /class\s+Program/.test(programText));

    console.log('--- Invalid file handling ---');
    const badFile = path.join(os.tmpdir(), 'bad-regression.dll');
    fs.writeFileSync(badFile, 'this is not a PE file');
    tempFiles.push(badFile);
    await page.locator('#file-input').setInputFiles(badFile);
    await page.waitForFunction(() => Array.from(document.querySelectorAll('.toast-text')).some(el => /Could not load|UnknownFileFormat|ImageTooSmall|Invalid/i.test(el.textContent || '')), null, { timeout: 10000 });
    const rowsAfterBad = await page.locator('.tree-row').count();
    check('invalid assembly is rejected without breaking loaded state', rowsAfterBad >= 15, `rows=${rowsAfterBad}`);

    console.log('--- Root hosting ---');
    const rootPage = await context.newPage();
    const rootRequests = [];
    rootPage.on('request', req => { try { const u = new URL(req.url()); if (u.origin === origin) rootRequests.push(u.pathname + u.search); } catch (_) {} });
    await rootPage.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
    await waitAppReady(rootPage);
    check('site also boots at the domain root', true);
    const rootBad = rootRequests.filter(p => p.startsWith(SUBPATH));
    check('root hosting does not depend on /webapps/ilspy/', rootBad.length === 0, rootBad.slice(0, 5).join(', '));

    check('no uncaught page errors during the run', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));
    const realBadResponses = badResponses.filter(p => !p.includes('/__missing_expected__'));
    check('no failed HTTP responses during the run', realBadResponses.length === 0, realBadResponses.slice(0, 5).join(', '));
  } finally {
    await browser.close();
    server.close();
    for (const file of tempFiles) { try { fs.unlinkSync(file); } catch (_) {} }
  }
}

try {
  await main();
} catch (error) {
  failed++;
  failures.push(String(error && error.stack || error));
  console.error(`FAIL  regression run aborted — ${error && error.message || error}`);
  if (error && error.stack) console.error(error.stack);
}
console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
