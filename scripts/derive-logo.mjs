#!/usr/bin/env node
/**
 * Derive a web-safe outlined Wireshark logo from the original upstream
 * `public/logo/wslogo.svg` file.
 *
 * The upstream SVG is an Inkscape document with two layers:
 *   - layer2 ("Black logo text path"): outlined glyph paths, hidden by default.
 *   - layer1 ("Black logo"): a <text> element that depends on the
 *     'Bitstream Vera Sans' / 'Luxi Sans' fonts not available in browsers.
 *
 * Browsers cannot render the font-dependent layer reliably, so this script
 * enables the original outlined paths layer and hides the <text> layer.
 * Geometry, colours and attribution metadata are left unchanged.
 *
 * Source and output are both GPL-2.0-or-later (part of Wireshark).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = join(root, 'public', 'logo', 'wslogo.svg');
const target = join(root, 'public', 'logo', 'wslogo-outlined.svg');

function setLayerDisplay(svg, layerId, display) {
  const pattern = new RegExp(`(id="${layerId}"[^>]*?style="[^"]*?)display:(?:none|inline)`);
  if (!pattern.test(svg)) throw new Error(`Could not find style display for SVG layer ${layerId}`);
  return svg.replace(pattern, `$1display:${display}`);
}

let svg = readFileSync(source, 'utf8');
svg = setLayerDisplay(svg, 'layer2', 'inline');
svg = setLayerDisplay(svg, 'layer1', 'none');
if (!/id="layer2"[\s\S]*?display:inline/.test(svg) || !/id="layer1"[\s\S]*?display:none/.test(svg)) {
  throw new Error('Logo layer toggle did not apply as expected');
}
writeFileSync(target, svg, 'utf8');
console.log(`Derived ${target} from wslogo.svg (outlined text layer enabled).`);
