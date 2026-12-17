#!/usr/bin/env node
// Bundles the ILSpy web frontend with esbuild and copies static assets.
// Usage: node scripts/bundle-web.mjs [--out <dir>] [--framework <dotnet wwwroot/_framework dir>] [--dev]
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const dev = args.includes('--dev');
const outFlag = args.indexOf('--out');
const frameworkFlag = args.indexOf('--framework');
const outDir = path.resolve(root, outFlag >= 0 && args[outFlag + 1] ? args[outFlag + 1] : 'site');
const webSrc = path.join(root, 'src', 'web');

function copyFile(src, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
}

function copyDir(src, dest) {
  if (!fs.existsSync(src)) return 0;
  fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(dest, { recursive: true });
  let count = 0;
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) count += copyDir(s, d);
    else if (entry.isFile()) { copyFile(s, d); count++; }
  }
  return count;
}

// .NET publish writes .br/.gz precompressed copies next to each file. Static hosts
// such as GitHub Pages and the AiWebPorts proxy do not negotiate those encodings,
// so only the plain files are shipped.
function copyFramework(src, dest) {
  fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(dest, { recursive: true });
  let count = 0;
  let bytes = 0;
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    if (/\.(br|gz)$/i.test(entry.name)) continue;
    const s = path.join(src, entry.name);
    copyFile(s, path.join(dest, entry.name));
    count++;
    bytes += fs.statSync(s).size;
  }
  return { count, bytes };
}

fs.mkdirSync(outDir, { recursive: true });

console.log(`[bundle-web] building frontend -> ${path.relative(root, outDir)}/app.js`);
await build({
  entryPoints: [path.join(webSrc, 'js', 'main.js')],
  bundle: true,
  format: 'esm',
  target: ['es2022'],
  minify: !dev,
  sourcemap: dev ? 'inline' : false,
  // License comments for bundled npm packages are shipped in assets/THIRD-PARTY-JS-LICENSES.txt.
  legalComments: 'none',
  outfile: path.join(outDir, 'app.js'),
  logLevel: 'info'
});

copyFile(path.join(webSrc, 'styles.css'), path.join(outDir, 'app.css'));
copyFile(path.join(webSrc, 'index.html'), path.join(outDir, 'index.html'));
for (const dir of ['icons', 'assets', 'samples', 'refs']) {
  const n = copyDir(path.join(webSrc, dir), path.join(outDir, dir));
  console.log(`[bundle-web] copied ${dir}/ (${n} files)`);
}

if (frameworkFlag >= 0) {
  const frameworkSrc = path.resolve(root, args[frameworkFlag + 1] || '');
  if (!fs.existsSync(frameworkSrc)) {
    console.error(`[bundle-web] framework directory not found: ${frameworkSrc}`);
    process.exit(1);
  }
  const { count, bytes } = copyFramework(frameworkSrc, path.join(outDir, '_framework'));
  console.log(`[bundle-web] copied _framework/ (${count} files, ${(bytes / 1048576).toFixed(2)} MiB)`);
} else if (!fs.existsSync(path.join(outDir, '_framework'))) {
  console.warn('[bundle-web] warning: no _framework directory in output; run scripts/build-engine.sh and pass --framework .build/publish/wwwroot/_framework');
}

const size = fs.statSync(path.join(outDir, 'app.js')).size;
console.log(`[bundle-web] done: app.js ${(size / 1024).toFixed(1)} KB (${dev ? 'dev' : 'minified'}) -> ${outDir}`);
