#!/usr/bin/env node
// Copies the pinned Wiregasm (Wireshark -> WebAssembly) engine assets into
// public/engine so Vite serves them in development and copies them to dist/.
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const pkgPath = require.resolve('@goodtools/wiregasm/package.json');
const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
const dist = path.join(path.dirname(pkgPath), 'dist');
const out = path.join(root, 'public', 'engine');
mkdirSync(out, { recursive: true });

const files = ['wiregasm.wasm.gz', 'wiregasm.data.gz'];
const manifest = {
  package: pkg.name,
  packageVersion: pkg.version,
  wiresharkVersion: '5.0.0',
  license: pkg.license,
  source: 'https://www.npmjs.com/package/@goodtools/wiregasm',
  builtAt: new Date().toISOString(),
  assets: {},
};

for (const name of files) {
  const src = path.join(dist, name);
  const dst = path.join(out, name);
  if (!existsSync(src)) throw new Error(`Missing engine asset: ${src}`);
  let copy = true;
  if (existsSync(dst) && statSync(dst).size === statSync(src).size) {
    const a = readFileSync(dst);
    const b = readFileSync(src);
    copy = !a.equals(b);
  }
  if (copy) copyFileSync(src, dst);
  const bytes = readFileSync(dst);
  manifest.assets[name] = {
    bytes: bytes.byteLength,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  };
}

const manifestPath = path.join(out, 'engine.json');
const next = { ...manifest, builtAt: undefined };
if (existsSync(manifestPath)) {
  try {
    const prev = JSON.parse(readFileSync(manifestPath, 'utf8'));
    if (JSON.stringify({ ...prev, builtAt: undefined }) === JSON.stringify(next)) {
      console.log('[engine] Wiregasm assets already in sync.');
      process.exit(0);
    }
  } catch {}
}
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
console.log(`[engine] Synced ${pkg.name}@${pkg.version} assets to public/engine.`);
