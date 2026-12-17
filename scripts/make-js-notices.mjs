#!/usr/bin/env node
// Generates assets/THIRD-PARTY-JS-LICENSES.txt from the npm packages that esbuild
// actually bundles into app.js. Run after `npm ci` and before bundling.
// Usage: node scripts/make-js-notices.mjs [--out <file>]
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const outFlag = args.indexOf('--out');
const outFile = path.resolve(root, outFlag >= 0 && args[outFlag + 1]
  ? args[outFlag + 1]
  : path.join('src', 'web', 'assets', 'THIRD-PARTY-JS-LICENSES.txt'));

const webSrc = path.join(root, 'src', 'web');
const result = await build({
  entryPoints: [path.join(webSrc, 'js', 'main.js')],
  bundle: true,
  format: 'esm',
  target: ['es2022'],
  minify: true,
  write: false,
  metafile: true,
  legalComments: 'none',
  logLevel: 'silent'
});

const packages = new Map();
for (const input of Object.keys(result.metafile.inputs)) {
  let dir = path.dirname(path.resolve(root, input));
  while (dir.startsWith(root)) {
    const pj = path.join(dir, 'package.json');
    if (fs.existsSync(pj)) {
      try {
        const pkg = JSON.parse(fs.readFileSync(pj, 'utf8'));
        if (dir !== root && pkg.name && pkg.version) packages.set(`${pkg.name}@${pkg.version}`, { dir, pkg });
      } catch (_) {}
      break;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
}

function licenseText(dir, pkg) {
  const candidates = fs.readdirSync(dir)
    .filter(name => /^(licen[cs]e|copying)(\..*)?$/i.test(name))
    .sort((a, b) => a.length - b.length || a.localeCompare(b));
  for (const name of candidates) {
    const file = path.join(dir, name);
    if (fs.statSync(file).isFile()) {
      const text = fs.readFileSync(file, 'utf8').trim();
      if (text) return text;
    }
  }
  return `License declared in package.json: ${pkg.license || 'unknown'}`;
}

const sorted = Array.from(packages.values()).sort((a, b) => a.pkg.name.localeCompare(b.pkg.name));
if (sorted.length === 0) {
  console.error('[js-notices] no bundled npm packages found');
  process.exit(1);
}

let out = 'THIRD-PARTY JAVASCRIPT LICENSES\n';
out += '=================================\n\n';
out += 'This file lists the copyright and license notices for every npm package that is\n';
out += 'bundled into site/app.js by scripts/bundle-web.mjs. Generated automatically by\n';
out += 'scripts/make-js-notices.mjs from the installed node_modules packages.\n\n';
for (const { dir, pkg } of sorted) {
  out += '='.repeat(80) + '\n';
  out += `${pkg.name} ${pkg.version}\n`;
  out += `License: ${pkg.license || 'see text below'}\n`;
  if (pkg.author) {
    const author = typeof pkg.author === 'string' ? pkg.author : pkg.author.name || '';
    if (author) out += `Author: ${author}\n`;
  }
  out += '='.repeat(80) + '\n\n';
  out += licenseText(dir, pkg) + '\n\n';
}

fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, out, 'utf8');
console.log(`[js-notices] wrote ${path.relative(root, outFile)} (${sorted.length} packages, ${out.length} bytes)`);
