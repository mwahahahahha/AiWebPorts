#!/usr/bin/env node
/**
 * Wireshark Web — engine regression tests.
 *
 * Drives the same pinned @goodtools/wiregasm (Wireshark 5.0.0 -> WebAssembly)
 * engine in Node.js that the browser worker uses. The checks cover the engine
 * behaviours the ported UI depends on: loading captures, display filters,
 * protocol trees, data sources, follow streams, conversation/endpoint taps,
 * export objects, I/O graph, preferences and protocol enable toggles.
 *
 * Run with: npm test
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import loadWiregasm from '@goodtools/wiregasm/dist/wiregasm.js';

// The browser build uses the ESM "module" entry of the package. Node's default
// package entry is CommonJS, so import the ESM entry directly for parity.
const { Wiregasm, vectorToArray } = await import('@goodtools/wiregasm/dist/module.js');

const require = createRequire(import.meta.url);
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const samplesDir = join(root, 'public', 'samples');

const results = [];
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`  PASS  ${name}`);
  } catch (error) {
    failed++;
    results.push({ name, ok: false, error });
    console.log(`  FAIL  ${name}`);
    console.log(`        ${String(error?.message || error).split('\n').join('\n        ')}`);
  }
}

/** Copy a plain array or an embind vector to a JS array and free the vector. */
function toArr(value) {
  if (!value) return [];
  if (Array.isArray(value)) return value;
  if (typeof value.size === 'function' && typeof value.get === 'function') return vectorToArray(value);
  return [];
}

function bytesOf(file) {
  return new Uint8Array(readFileSync(join(samplesDir, file)));
}

function decode(base64) {
  return Buffer.from(String(base64 || ''), 'base64');
}

function flattenModules(modules) {
  const out = [];
  for (const m of modules) {
    out.push(m);
    const subs = toArr(m.submodules);
    if (subs.length) out.push(...flattenModules(subs));
  }
  return out;
}

function columns(frame) {
  return toArr(frame.columns).map(String);
}

const wg = new Wiregasm();
const started = Date.now();

console.log('Wireshark Web engine regression tests');
console.log(`Node ${process.version} · @goodtools/wiregasm 2.1.0 · sample captures in public/samples\n`);

try {
  await wg.init(loadWiregasm, {
    locateFile: (file) => require.resolve(`@goodtools/wiregasm/dist/${file}`),
    print: () => {},
    printErr: () => {},
    handleStatus: () => {},
  });

  console.log(`Engine initialised in ${Date.now() - started} ms\n`);

  await test('engine reports Wireshark 5.0.0 and seven packet-list columns', () => {
    assert.equal(wg.lib.wiresharkVersion(), '5.0.0');
    assert.deepEqual(wg.columns(), ['No.', 'Time', 'Source', 'Destination', 'Protocol', 'Length', 'Info']);
  });

  await test('protocol registry contains 3,154 protocols including toggleable HTTP', () => {
    const protocols = wg.listProtocols();
    assert.equal(protocols.length, 3154);
    const http = protocols.find((p) => p.name === 'http');
    assert.ok(http, 'http protocol should be registered');
    assert.equal(http.long_name, 'Hypertext Transfer Protocol');
    assert.equal(http.enabled, true);
    assert.equal(http.can_toggle, true);
  });

  await test('preference modules expose the HTTP dissector and its boolean preferences', () => {
    const modules = flattenModules(wg.listModules());
    assert.ok(modules.length >= 800, `expected 800+ modules, got ${modules.length}`);
    const http = modules.find((m) => m.name === 'http');
    assert.ok(http, 'http module should exist in the nested module tree');
    assert.equal(http.title, 'HTTP');
    const prefs = toArr(wg.listPrefs('http'));
    assert.ok(prefs.length >= 8);
    const header = prefs.find((p) => p.name === 'desegment_headers');
    assert.ok(header, 'desegment_headers preference should exist');
    assert.equal(header.type, 2, 'boolean preference type');
    assert.equal(header.bool_value, true);
  });

  await test('http.cap loads with 43 packets and standard summary metadata', () => {
    const loaded = wg.load('http.cap', bytesOf('http.cap'));
    assert.equal(loaded.code, 0, loaded.error);
    assert.equal(loaded.summary.packet_count, 43);
    assert.equal(loaded.summary.file_encap_type, 'Ethernet');
    assert.match(loaded.summary.file_type, /pcap/);
    assert.ok(loaded.summary.file_length > 25000);
    assert.ok(loaded.summary.elapsed_time > 30 && loaded.summary.elapsed_time < 31);
  });

  await test('unfiltered packet list returns frame 1 and frame 4 with real Wireshark columns', () => {
    const all = wg.frames('', 0, 100);
    assert.equal(all.matched, 43);
    const frames = toArr(all.frames);
    assert.equal(frames.length, 43);
    const first = columns(frames[0]);
    assert.equal(first[0], '1');
    assert.equal(first[1], '0.000000');
    assert.equal(first[2], '145.254.160.237');
    assert.equal(first[3], '65.208.228.223');
    assert.equal(first[4], 'TCP');
    assert.equal(first[5], '62');
    assert.match(first[6], /3372 → 80 \[SYN\]/);
    const fourth = columns(frames[3]);
    assert.equal(fourth[0], '4');
    assert.equal(fourth[4], 'HTTP');
    assert.equal(fourth[5], '533');
    assert.match(fourth[6], /^GET \/download\.html HTTP\/1\.1/);
  });

  await test('display filter "http" matches packets 4, 18, 27 and 38', () => {
    const res = wg.frames('http', 0, 100);
    assert.equal(res.matched, 4);
    const numbers = toArr(res.frames).map((f) => f.number);
    assert.deepEqual(numbers, [4, 18, 27, 38]);
  });

  await test('display filter validation and autocomplete report engine results', () => {
    const good = wg.testFilter('http.request');
    assert.deepEqual(good, { ok: true, error: '' });
    const bad = wg.testFilter('tcp.port ==');
    assert.equal(bad.ok, false);
    assert.match(bad.error, /Unexpected end of filter expression/);
    const completed = wg.completeFilter('http.').fields;
    assert.ok(completed.length > 10);
    assert.ok(completed.some((f) => f.field === 'http.request'));
    assert.ok(completed.some((f) => f.field === 'http.response'));
  });

  await test('frame 4 dissection exposes the HTTP protocol tree and follow candidates', () => {
    const frame = wg.frame(4);
    const tree = toArr(frame.tree);
    const labels = tree.map((n) => n.label);
    assert.match(labels[0], /^Frame 4: Packet, 533 bytes on wire/);
    assert.ok(labels.some((l) => l.startsWith('Ethernet II')));
    assert.ok(labels.some((l) => l.startsWith('Internet Protocol Version 4')));
    assert.ok(labels.some((l) => l.startsWith('Transmission Control Protocol')));
    assert.ok(labels.some((l) => l === 'Hypertext Transfer Protocol'));
    const httpNode = tree.find((n) => n.label === 'Hypertext Transfer Protocol');
    const httpChildren = toArr(httpNode.tree).map((n) => n.label);
    assert.ok(httpChildren.some((l) => l.includes('GET /download.html HTTP/1.1')));
    assert.ok(httpChildren.some((l) => l.includes('User-Agent')));
    const follow = toArr(frame.follow).map((pair) => toArr(pair).map(String));
    assert.deepEqual(follow[0], ['HTTP', 'tcp.stream eq 0']);
    assert.deepEqual(follow[1], ['TCP', 'tcp.stream eq 0']);
    const sources = toArr(frame.data_sources);
    assert.equal(sources.length, 1);
    assert.equal(sources[0].name, 'Packet (533 bytes)');
    assert.equal(decode(sources[0].data).length, 533);
  });

  await test('frame 38 exposes packet, reassembled TCP and decoded UTF-8 data sources', () => {
    const frame = wg.frame(38);
    const sources = toArr(frame.data_sources);
    assert.deepEqual(
      sources.map((s) => s.name),
      ['Packet (478 bytes)', 'Reassembled TCP (18364 bytes)', 'Decoded UTF-8 text (18070 bytes)']
    );
    assert.equal(decode(sources[0].data).length, 478);
    assert.equal(decode(sources[1].data).length, 18364);
    assert.equal(decode(sources[2].data).length, 18070);
    assert.match(decode(sources[1].data).toString('latin1'), /^HTTP\/1\.1 200 OK/);
    assert.match(decode(sources[2].data).toString('utf8'), /^<\?xml version="1\.0"/);
  });

  await test('Follow HTTP Stream returns peers, directions and reassembled payloads', () => {
    const follow = wg.follow('HTTP', 'tcp.stream eq 0');
    assert.equal(follow.shost, '65.208.228.223');
    assert.equal(follow.sport, '80');
    assert.equal(follow.chost, '145.254.160.237');
    assert.equal(follow.cport, '3372');
    const payloads = toArr(follow.payloads);
    assert.equal(payloads.length, 3);
    const client = payloads.filter((p) => p.server === 0);
    const server = payloads.filter((p) => p.server === 1);
    assert.equal(client.length, 1);
    assert.equal(server.length, 2);
    assert.equal(client[0].number, 4);
    const request = decode(client[0].data).toString('latin1');
    assert.match(request, /^GET \/download\.html HTTP\/1\.1\r\n/);
    assert.match(request, /Host: www\.ethereal\.com/);
    assert.equal(decode(client[0].data).length, 479);
    const response = decode(server[0].data).toString('latin1');
    assert.match(response, /^HTTP\/1\.1 200 OK\r\n/);
    const serverBytes = server.reduce((sum, p) => sum + decode(p.data).length, 0);
    assert.equal(serverBytes, 18364);
    assert.match(decode(server[1].data).toString('utf8'), /^<\?xml version="1\.0"/);
  });

  await test('Follow TCP Stream returns all 15 TCP payloads for the same conversation', () => {
    const follow = wg.follow('TCP', 'tcp.stream eq 0');
    const payloads = toArr(follow.payloads);
    assert.equal(payloads.length, 15);
    assert.ok(payloads.some((p) => p.server === 0 && decode(p.data).toString('latin1').startsWith('GET /download.html')));
    assert.ok(payloads.some((p) => p.server === 1 && decode(p.data).toString('latin1').startsWith('HTTP/1.1 200 OK')));
  });

  await test('TCP conversations and endpoints from Wireshark taps', () => {
    const convRes = wg.tap({ tap0: 'conv:TCP' });
    assert.equal(convRes.error, '');
    assert.equal(convRes.taps.length, 1);
    const convs = convRes.taps[0].convs;
    assert.equal(convs.length, 2);
    const main = convs.find((c) => c.sport === '3372' && c.dport === '80');
    assert.ok(main, 'main HTTP conversation should exist');
    assert.equal(main.saddr, '145.254.160.237');
    assert.equal(main.daddr, '65.208.228.223');
    assert.equal(main.txf, 16);
    assert.equal(main.rxf, 18);
    assert.equal(main.txb, 1351);
    assert.equal(main.rxb, 19344);

    const endptRes = wg.tap({ tap0: 'endpt:TCP' });
    assert.equal(endptRes.error, '');
    const hosts = endptRes.taps[0].hosts;
    assert.equal(hosts.length, 4);
    assert.ok(hosts.some((h) => h.host === '65.208.228.223' && h.port === '80'));

    const ipv4 = wg.tap({ tap0: 'conv:IPv4' });
    assert.equal(ipv4.error, '');
    assert.equal(ipv4.taps[0].convs.length, 3);
  });

  await test('Export Objects (HTTP) finds both objects and downloads the original bytes', () => {
    const res = wg.tap({ tap0: 'eo:http' });
    assert.equal(res.error, '');
    assert.equal(res.taps.length, 1);
    const objects = res.taps[0].objects;
    assert.equal(objects.length, 2);
    assert.equal(objects[0].pkt, 27);
    assert.equal(objects[0].hostname, 'pagead2.googlesyndication.com');
    assert.equal(objects[0].len, 3608);
    assert.equal(objects[1].pkt, 38);
    assert.equal(objects[1].filename, 'download.html');
    assert.equal(objects[1].hostname, 'www.ethereal.com');
    assert.equal(objects[1].len, 18070);

    const dl = wg.download(objects[1]._download);
    assert.equal(dl.error, '');
    assert.equal(dl.download.file, 'download.html');
    assert.equal(dl.download.mime, 'text/html');
    const html = decode(dl.download.data);
    assert.equal(html.length, 18070);
    assert.match(html.toString('latin1'), /^<\?xml version="1\.0" encoding="UTF-8"\?>/);
  });

  await test('I/O Graph returns 31 one-second packet buckets totalling 43 packets', () => {
    const res = wg.iograph({ graph0: 'packets' });
    assert.equal(res.error, '');
    assert.equal(res.iograph.length, 1);
    const items = res.iograph[0].items;
    assert.equal(items.length, 31);
    assert.equal(items.reduce((a, b) => a + b, 0), 43);
    assert.equal(items[0], 4);
    const filtered = wg.iograph({ graph0: 'bytes', filter0: 'http' });
    assert.equal(filtered.error, '');
    assert.equal(filtered.iograph[0].items.length, 5);
    assert.ok(filtered.iograph[0].items.reduce((a, b) => a + b, 0) > 0);
  });

  await test('changing an HTTP preference persists, reloads and restores cleanly', () => {
    assert.equal(wg.getPref('http', 'desegment_headers').bool_value, true);
    wg.setPref('http', 'desegment_headers', 'false');
    wg.applyPrefs();
    assert.equal(wg.getPref('http', 'desegment_headers').bool_value, false);
    const after = wg.session.load();
    assert.equal(after.code, 0);
    assert.equal(after.summary.packet_count, 43);
    assert.equal(wg.frames('http', 0, 100).matched, 4);
    wg.setPref('http', 'desegment_headers', 'true');
    wg.applyPrefs();
    wg.session.load();
    assert.equal(wg.getPref('http', 'desegment_headers').bool_value, true);
    assert.equal(wg.frames('http', 0, 100).matched, 4);
  });

  await test('disabling and re-enabling the HTTP protocol changes dissection', () => {
    const http = wg.listProtocols().find((p) => p.name === 'http');
    assert.ok(http);
    assert.equal(wg.setProtocolEnabled(http.id, false), true);
    wg.session.load();
    const disabled = wg.frames('', 0, 100);
    assert.equal(disabled.matched, 43);
    assert.equal(columns(toArr(disabled.frames)[3])[4], 'TCP', 'packet 4 should fall back to TCP when HTTP is disabled');
    assert.equal(wg.listProtocols().find((p) => p.name === 'http').enabled, false);

    assert.equal(wg.setProtocolEnabled(http.id, true), true);
    wg.session.load();
    const enabled = wg.frames('', 0, 100);
    assert.equal(enabled.matched, 43);
    assert.equal(columns(toArr(enabled.frames)[3])[4], 'HTTP');
    assert.equal(wg.listProtocols().find((p) => p.name === 'http').enabled, true);
  });

  await test('bundled sample captures load with the expected packet counts', () => {
    const expected = {
      'dhcp.pcap': { packets: 4, protocol: 'DHCP' },
      'dns_port.pcap': { packets: 2, protocol: 'DNS' },
      'tftp_rrq.pcap': { packets: 99, protocol: 'TFTP' },
      'http2-16-ssl.pcapng': { packets: 24, protocol: 'TLSv1.2' },
    };
    for (const [file, spec] of Object.entries(expected)) {
      const loaded = wg.load(file, bytesOf(file));
      assert.equal(loaded.code, 0, `${file}: ${loaded.error}`);
      assert.equal(loaded.summary.packet_count, spec.packets, `${file} packet count`);
      const res = wg.frames('', 0, 5);
      const frames = toArr(res.frames);
      assert.equal(res.matched, spec.packets, `${file} matched count`);
      const protocols = frames.map((f) => columns(f)[4]);
      assert.ok(protocols.length > 0);
      if (file !== 'http2-16-ssl.pcapng') {
        assert.ok(protocols.includes(spec.protocol), `${file} should include protocol ${spec.protocol}, got ${protocols.join(',')}`);
      } else {
        const all = toArr(wg.frames('tls', 0, 100).frames);
        assert.ok(all.length > 0, 'TLS sample should contain TLS packets');
      }
    }
    // Reload http.cap so later assertions (if any are added) start from it.
    const loaded = wg.load('http.cap', bytesOf('http.cap'));
    assert.equal(loaded.summary.packet_count, 43);
  });

  await test('TFTP export objects reconstruct the transferred file', () => {
    const loaded = wg.load('tftp_rrq.pcap', bytesOf('tftp_rrq.pcap'));
    assert.equal(loaded.summary.packet_count, 99);
    const res = wg.tap({ tap0: 'eo:tftp' });
    assert.equal(res.error, '');
    const objects = res.taps[0].objects;
    assert.equal(objects.length, 1);
    assert.equal(objects[0].filename, 'rfc1350.txt');
    assert.ok(objects[0].len > 20000);
    const dl = wg.download(objects[0]._download);
    assert.equal(dl.error, '');
    assert.equal(decode(dl.download.data).length, objects[0].len);
    assert.match(decode(dl.download.data).toString('utf8'), /TFTP|Trivial File Transfer Protocol|RFC 1350/i);
  });
} finally {
  try {
    wg.destroy();
  } catch {
    /* best effort */
  }
}

const passed = results.filter((r) => r.ok).length;
console.log(`\n${passed}/${results.length} tests passed${failed ? `, ${failed} failed` : ''}.`);
if (failed) process.exit(1);
