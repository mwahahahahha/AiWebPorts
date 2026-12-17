#!/usr/bin/env node
/**
 * Scans the port's web assets, validates basic file signatures, records SHA-256
 * hashes and provenance, and writes:
 *   docs/asset-manifest.json       (machine-readable inventory)
 *   docs/asset-inventory-table.md  (full Markdown inventory table)
 *
 * The port reuses original upstream assets wherever possible; the only
 * transformed asset is the outlined Wireshark logo derived by derive-logo.mjs.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const docsDir = join(root, 'docs');
mkdirSync(docsDir, { recursive: true });

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

function listFiles(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => !name.startsWith('.'))
    .sort()
    .map((name) => join(dir, name))
    .filter((p) => statSync(p).isFile());
}

function validate(path, bytes) {
  const ext = extname(path).toLowerCase();
  const name = path.split('/').pop();
  if (ext === '.svg') {
    const text = bytes.toString('utf8');
    if (!text.includes('<svg') || !text.trim().endsWith('</svg>')) return 'invalid: SVG root element not found';
    return 'ok: SVG XML';
  }
  if (ext === '.png') {
    const sig = bytes.subarray(0, 8).toString('hex');
    return sig === '89504e470d0a1a0a' ? 'ok: PNG signature' : 'invalid: PNG signature';
  }
  if (ext === '.gz') {
    return bytes[0] === 0x1f && bytes[1] === 0x8b ? 'ok: gzip signature' : 'invalid: gzip signature';
  }
  if (ext === '.pcap' || ext === '.cap') {
    const magic = bytes.subarray(0, 4).toString('hex');
    return ['d4c3b2a1', 'a1b2c3d4', '4d3cb2a1', 'a1b23c4d'].includes(magic) ? 'ok: libpcap magic' : `unexpected magic ${magic}`;
  }
  if (ext === '.pcapng') {
    const magic = bytes.subarray(0, 4).toString('hex');
    return magic === '0a0d0d0a' ? 'ok: pcapng Section Header Block' : 'invalid: pcapng magic';
  }
  if (ext === '.json') {
    try {
      JSON.parse(bytes.toString('utf8'));
      return 'ok: JSON';
    } catch {
      return 'invalid: JSON parse error';
    }
  }
  return bytes.length > 0 ? 'ok: non-empty' : 'invalid: empty';
}

const entries = [];
const rel = (p) => relative(root, p).split('\\').join('/');

// ---------------------------------------------------------------------------
// Wireshark SVG icons (verbatim from resources/svg_icons)
// ---------------------------------------------------------------------------
for (const path of listFiles(join(root, 'public', 'icons', 'ws'))) {
  if (extname(path).toLowerCase() !== '.svg') continue;
  entries.push({
    path: rel(path),
    filename: path.split('/').pop(),
    format: 'SVG',
    assetType: 'UI icon',
    component: 'Toolbar, packet list, dialogs, welcome page and context menus',
    originalPath: `wireshark/resources/svg_icons/${path.split('/').pop()}`,
    license: 'GPL-2.0-or-later (Wireshark). Individual glyphs come from Microsoft Fluent System Icons (MIT) or are original Wireshark drawings; see docs/upstream-svg-icons-README.adoc.',
    conversion: 'None — byte-identical copy of the upstream Wireshark SVG',
    targetFormat: 'image/svg+xml',
  });
}

// ---------------------------------------------------------------------------
// Logos and application icons
// ---------------------------------------------------------------------------
const logoMeta = {
  'wslogo.svg': {
    assetType: 'Logo (source)',
    originalPath: 'wireshark/resources/wslogo.svg',
    license: 'GPL-2.0-or-later (Wireshark project logo)',
    conversion: 'None — byte-identical source copy retained for reference; not loaded by the app',
    targetFormat: 'image/svg+xml',
  },
  'wslogo-outlined.svg': {
    assetType: 'Logo (web-safe outlined derivative)',
    originalPath: 'wireshark/resources/wslogo.svg (via scripts/derive-logo.mjs)',
    license: 'GPL-2.0-or-later (Wireshark project logo)',
    conversion: 'Inkscape layer toggle only: outlined glyph layer (layer2) enabled, font-dependent <text> layer (layer1) hidden so the wordmark renders without Bitstream Vera Sans / Luxi Sans',
    targetFormat: 'image/svg+xml',
  },
  'wsicon32.png': {
    assetType: 'Application icon (32 px)',
    originalPath: 'wireshark/resources/icons/wsicon32.png',
    license: 'GPL-2.0-or-later (Wireshark); classic Wireshark icon by Elliott Aldrich (see resources/README.adoc)',
    conversion: 'None — byte-identical copy',
    targetFormat: 'image/png',
  },
  'wsicon64.png': {
    assetType: 'Application icon (64 px)',
    originalPath: 'wireshark/resources/icons/wsicon64.png',
    license: 'GPL-2.0-or-later (Wireshark); classic Wireshark icon by Elliott Aldrich (see resources/README.adoc)',
    conversion: 'None — byte-identical copy',
    targetFormat: 'image/png',
  },
  'wsicon256.png': {
    assetType: 'Application icon (256 px)',
    originalPath: 'wireshark/resources/icons/wsicon256.png',
    license: 'GPL-2.0-or-later (Wireshark); classic Wireshark icon by Elliott Aldrich (see resources/README.adoc)',
    conversion: 'None — byte-identical copy',
    targetFormat: 'image/png',
  },
};
for (const path of listFiles(join(root, 'public', 'logo'))) {
  const name = path.split('/').pop();
  const meta = logoMeta[name];
  if (!meta) throw new Error(`No provenance metadata for logo asset ${name}`);
  entries.push({
    path: rel(path),
    filename: name,
    format: extname(name).slice(1).toUpperCase(),
    component: 'Welcome page, window title bar, browser favicon and app tile icon',
    ...meta,
  });
}

// ---------------------------------------------------------------------------
// Sample captures
// ---------------------------------------------------------------------------
for (const path of listFiles(join(root, 'public', 'samples'))) {
  const name = path.split('/').pop();
  entries.push({
    path: rel(path),
    filename: name,
    format: name.endsWith('.pcapng') ? 'PCAPNG' : 'PCAP',
    assetType: 'Sample capture',
    component: 'Welcome page sample cards, demo captures and engine regression tests',
    originalPath: `wiregasm/samples/${name} (sample capture list sourced from Wireshark wiki SampleCaptures)`,
    license: 'Distributed in @goodtools/wiregasm samples/ with README pointing to https://wiki.wireshark.org/SampleCaptures; unmodified test capture. See docs/asset-licenses.md.',
    conversion: 'None — byte-identical copy of the capture file',
    targetFormat: name.endsWith('.pcapng') ? 'application/x-pcapng' : 'application/vnd.tcpdump.pcap',
  });
}

// ---------------------------------------------------------------------------
// License texts
// ---------------------------------------------------------------------------
const licenseMeta = {
  'WIRESHARK-GPL-2.0.txt': {
    originalPath: 'wireshark/COPYING',
    license: 'GNU GPL version 2 text (verbatim)',
    note: 'License of Wireshark and of this port',
  },
  'WIREGASM-GPL-2.0.txt': {
    originalPath: 'wiregasm/LICENSE',
    license: 'GNU GPL version 2 text (verbatim)',
    note: 'License of @goodtools/wiregasm / Wiregasm',
  },
  'gpl-2.0-standalone.html': {
    originalPath: 'wireshark/resources/gpl-2.0-standalone.html',
    license: 'GPL-2.0 reference text',
    note: 'Linked from the About dialog and licenses page',
  },
  'FLUENT-MIT.txt': {
    originalPath: 'microsoft/fluentui-system-icons LICENSE (MIT)',
    license: 'MIT',
    note: 'License for Fluent System Icons glyphs reused in Wireshark SVG icons',
  },
};
for (const path of listFiles(join(root, 'public', 'licenses'))) {
  const name = path.split('/').pop();
  const meta = licenseMeta[name] || {
    originalPath: 'unknown',
    license: 'See file',
    note: '',
  };
  entries.push({
    path: rel(path),
    filename: name,
    format: extname(name).slice(1).toUpperCase(),
    assetType: 'License / attribution text',
    component: 'About dialog, public/licenses and NOTICE',
    originalPath: meta.originalPath,
    license: meta.license,
    conversion: 'None — verbatim copy',
    targetFormat: extname(name).toLowerCase() === '.html' ? 'text/html' : 'text/plain',
    note: meta.note,
  });
}

// ---------------------------------------------------------------------------
// Engine binaries (generated from the npm package; gitignored in source, present in build output)
// ---------------------------------------------------------------------------
const engineDir = join(root, 'public', 'engine');
for (const path of listFiles(engineDir)) {
  const name = path.split('/').pop();
  if (name === 'engine.json') continue;
  entries.push({
    path: rel(path),
    filename: name,
    format: 'gzip',
    assetType: 'WebAssembly engine asset',
    component: 'Web Worker dissection engine (Wireshark 5.0.0 via Wiregasm 2.1.0)',
    originalPath: `@goodtools/wiregasm@2.1.0/dist/${name}`,
    license: 'GPL-2.0-or-later (Wireshark and Wiregasm)',
    conversion: 'None — copied precompressed by scripts/sync-engine.mjs; inflated in the browser with DecompressionStream("gzip")',
    targetFormat: 'application/wasm / application/octet-stream (after gzip inflate)',
  });
}

// ---------------------------------------------------------------------------
// Hash, validate, collect
// ---------------------------------------------------------------------------
const failures = [];
const summary = { totalFiles: 0, totalBytes: 0, byCategory: {}, byAssetType: {} };
for (const entry of entries) {
  const full = join(root, entry.path);
  const bytes = readFileSync(full);
  entry.bytes = bytes.byteLength;
  entry.sha256 = sha256(bytes);
  entry.validation = validate(entry.path, bytes);
  if (entry.validation.startsWith('invalid') || entry.validation.startsWith('unexpected')) failures.push(`${entry.path}: ${entry.validation}`);
  summary.totalFiles++;
  summary.totalBytes += entry.bytes;
  summary.byAssetType[entry.assetType] = (summary.byAssetType[entry.assetType] || 0) + 1;
}
summary.byCategory = Object.fromEntries(
  Object.entries({
    icons: entries.filter((e) => e.path.includes('/icons/')).length,
    logo: entries.filter((e) => e.path.includes('/logo/')).length,
    samples: entries.filter((e) => e.path.includes('/samples/')).length,
    licenses: entries.filter((e) => e.path.includes('/licenses/')).length,
    engine: entries.filter((e) => e.path.includes('/engine/')).length,
  }).map(([k, v]) => [k, v])
);

const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const wiregasmPkg = JSON.parse(readFileSync(join(root, 'node_modules', '@goodtools', 'wiregasm', 'package.json'), 'utf8'));

const manifest = {
  generatedBy: 'scripts/asset-manifest.mjs',
  port: 'Wireshark Web 1.0.0',
  upstream: {
    wireshark: 'https://github.com/wireshark/wireshark (engine 5.0.0)',
    wiregasm: `${wiregasmPkg.name}@${wiregasmPkg.version} (${wiregasmPkg.license})`,
    fluentIcons: 'https://github.com/microsoft/fluentui-system-icons (MIT)',
    sampleCaptures: 'https://wiki.wireshark.org/SampleCaptures',
  },
  portLicense: pkg.license,
  summary,
  entries,
};
writeFileSync(join(docsDir, 'asset-manifest.json'), JSON.stringify(manifest, null, 2) + '\n');

// Markdown inventory table
const md = [];
md.push('# Asset inventory table');
md.push('');
md.push('Generated by `scripts/asset-manifest.mjs` / `npm run assets`. Do not edit by hand; run the script again after changing assets.');
md.push('');
md.push(`- Total files: **${summary.totalFiles}**`);
md.push(`- Total bytes: **${summary.totalBytes.toLocaleString('en-US')}**`);
md.push(`- Icons: ${summary.byCategory.icons} · Logos/icons PNG/SVG: ${summary.byCategory.logo} · Samples: ${summary.byCategory.samples} · License texts: ${summary.byCategory.licenses} · Engine binaries: ${summary.byCategory.engine}`);
md.push('');
md.push('| File | Format | Asset type | Component | Original source | License | Conversion | Target web format | Bytes | SHA-256 (first 16) | Validation |');
md.push('| --- | --- | --- | --- | --- | --- | --- | --- | ---: | --- | --- |');
const esc = (s) => String(s ?? '').replace(/\|/g, '\\|');
for (const e of entries) {
  md.push(`| \`${esc(e.path)}\` | ${esc(e.format)} | ${esc(e.assetType)} | ${esc(e.component)} | ${esc(e.originalPath)} | ${esc(e.license)} | ${esc(e.conversion)} | ${esc(e.targetFormat)} | ${e.bytes.toLocaleString('en-US')} | \`${e.sha256.slice(0, 16)}\` | ${esc(e.validation)} |`);
}
md.push('');
writeFileSync(join(docsDir, 'asset-inventory-table.md'), md.join('\n'));

console.log(`[assets] ${summary.totalFiles} files, ${summary.totalBytes.toLocaleString('en-US')} bytes · failures: ${failures.length}`);
console.log(`[assets] wrote docs/asset-manifest.json and docs/asset-inventory-table.md`);
if (failures.length) {
  for (const f of failures) console.error(`  ${f}`);
  process.exit(1);
}
