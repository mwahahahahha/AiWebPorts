// Export helpers for packet dissections. Plain text and JSON call the real
// Wireshark dissector for each packet (worker `frame`), so exported trees match
// what the protocol panes show.
import { getClient, headerLabels, state } from '../store';
import type { FrameDetail, FrameRow, FramesResult, TreeNode } from '../types';
import { formatTimeColumn } from './format';

export type ExportFormat = 'text' | 'json' | 'csv';
export type ExportRange = 'all' | 'displayed' | 'selected';

export interface ExportOptions {
  format: ExportFormat;
  range: ExportRange;
  includeCsvHeader: boolean;
  onProgress?: (done: number, total: number) => void;
}

export interface ExportResult {
  filename: string;
  text: string;
  mime: string;
  packetCount: number;
  capped: boolean;
}

const MAX_EXPORT_PACKETS = 50000;

function csvEscape(value: string): string {
  const text = String(value ?? '');
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function baseName(filename: string): string {
  const clean = String(filename || 'wireshark-capture').replace(/^.*[\\/]/, '');
  const dot = clean.lastIndexOf('.');
  const base = dot > 0 ? clean.slice(0, dot) : clean;
  return base.replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^_+|_+$/g, '') || 'wireshark-capture';
}

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function walkTree(nodes: TreeNode[], depth: number, lines: string[]) {
  for (const node of nodes) {
    lines.push(`${'\t'.repeat(depth)}${node.label}`);
    if (node.tree.length) walkTree(node.tree, depth + 1, lines);
  }
}

export function detailsToText(details: FrameDetail[]): string {
  const parts: string[] = [];
  for (const detail of details) {
    const lines: string[] = [];
    walkTree(detail.tree, 0, lines);
    if (detail.comments.length) {
      for (const comment of detail.comments) lines.push(`\t[Packet comment: ${comment}]`);
    }
    parts.push(lines.join('\n'));
  }
  return `${parts.join('\n\n')}\n`;
}

function findFilterPrefix(nodes: TreeNode[]): string {
  for (const node of nodes) {
    const token = (node.filter || '').trim().split(/\s+/)[0] ?? '';
    if (token) {
      const prefix = token.split('.')[0].replace(/[^A-Za-z0-9_]/g, '');
      if (prefix) return prefix.toLowerCase();
    }
    const deeper = findFilterPrefix(node.tree);
    if (deeper) return deeper;
  }
  return '';
}

const PROTOCOL_NAME_MAP: Record<string, string> = {
  frame: 'frame',
  ethernet: 'eth',
  'internet_protocol_version_4': 'ip',
  'internet_protocol_version_6': 'ipv6',
  'transmission_control_protocol': 'tcp',
  'user_datagram_protocol': 'udp',
  'hypertext_transfer_protocol': 'http',
  'domain_name_system': 'dns',
  'transport_layer_security': 'tls',
  'dynamic_host_configuration_protocol': 'dhcp',
  'trivial_file_transfer_protocol': 'tftp',
  'address_resolution_protocol': 'arp',
  'internet_control_message_protocol': 'icmp',
};

function layerKey(root: TreeNode, index: number): string {
  const fromFilter = findFilterPrefix(root.tree) || findFilterPrefix([root]);
  if (fromFilter && fromFilter !== 'frame') return fromFilter;
  if (fromFilter === 'frame') return 'frame';
  const lead = (root.label.split(/[ :,]/)[0] ?? '').toLowerCase();
  const words = root.label
    .split(/[:,]/)[0]
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_');
  const mapped = PROTOCOL_NAME_MAP[words] ?? PROTOCOL_NAME_MAP[lead] ?? slugify(words);
  return mapped || `proto_${index + 1}`;
}

function putField(target: Record<string, unknown>, key: string, value: unknown) {
  if (Object.prototype.hasOwnProperty.call(target, key)) {
    const existing = target[key];
    if (Array.isArray(existing)) existing.push(value);
    else target[key] = [existing, value];
  } else {
    target[key] = value;
  }
}

function fieldKeyFor(node: TreeNode, fallbackIndex: number): string {
  const token = (node.filter || '').trim().split(/\s+/)[0] ?? '';
  if (token && /^[A-Za-z_][A-Za-z0-9_.-]*$/.test(token)) return token;
  const label = node.label.split(':')[0].trim();
  return slugify(label) || `field_${fallbackIndex + 1}`;
}

function leafValue(label: string): string {
  const idx = label.indexOf(': ');
  return idx >= 0 ? label.slice(idx + 2) : label;
}

function addChildNodes(target: Record<string, unknown>, nodes: TreeNode[]) {
  nodes.forEach((node, index) => {
    const key = fieldKeyFor(node, index);
    if (node.tree.length) {
      const child: Record<string, unknown> = {};
      addChildNodes(child, node.tree);
      putField(target, key, child);
    } else {
      putField(target, key, leafValue(node.label));
    }
  });
}

export function detailsToJson(details: FrameDetail[], metaByNumber: Map<number, FrameRow>): string {
  const packets = details.map((detail) => {
    const layers: Record<string, unknown> = {};
    const used = new Map<string, number>();
    detail.tree.forEach((root, index) => {
      const base = layerKey(root, index);
      const seen = used.get(base) ?? 0;
      used.set(base, seen + 1);
      const key = seen === 0 ? base : `${base}_${seen + 1}`;
      const layer: Record<string, unknown> = {};
      addChildNodes(layer, root.tree);
      layers[key] = layer;
    });
    const row = metaByNumber.get(detail.number);
    return {
      _index: 'packets',
      _type: 'packet',
      _score: null,
      _source: {
        layers,
        ...(row ? { columns: row.columns } : {}),
        ...(detail.comments.length ? { comments: detail.comments } : {}),
      },
      sort: [detail.number],
    };
  });
  return `${JSON.stringify(packets, null, 2)}\n`;
}

export function rowsToCsv(rows: FrameRow[], headers: string[], includeHeader: boolean): string {
  const lines: string[] = [];
  if (includeHeader) lines.push(headers.map(csvEscape).join(','));
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const raw = Number.parseFloat(row.columns[1] ?? '0') || 0;
    const previousRaw = i > 0 ? Number.parseFloat(rows[i - 1]?.columns[1] ?? '0') || 0 : 0;
    const cells = row.columns.slice(0, 7).map((cell, index) => {
      if (index !== 1) return cell;
      return formatTimeColumn(
        raw,
        previousRaw,
        state.capture.summary?.start_time ?? 0,
        state.timeFormat,
        state.timeRefSeconds
      );
    });
    lines.push(cells.map(csvEscape).join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}

export async function runExport(options: ExportOptions): Promise<ExportResult> {
  const client = getClient();
  const totalPackets = state.capture.summary?.packet_count ?? 0;
  const base = baseName(state.capture.name);
  let rows: FrameRow[] = [];
  let capped = false;

  if (options.range === 'selected') {
    const row = state.rows.find((r) => r.number === state.selectedFrame);
    if (!row) throw new Error('Select a packet in the packet list first.');
    rows = [row];
  } else if (options.range === 'displayed') {
    rows = [...state.rows];
    if (state.totalMatched > rows.length) capped = true;
  } else {
    const first = await client.call<FramesResult>('frames', '', 0, Math.min(MAX_EXPORT_PACKETS, Math.max(1, totalPackets || 1)));
    rows = first.frames;
    if (first.matched > rows.length) capped = true;
  }
  if (!rows.length) throw new Error('There are no packets to export for this range.');

  if (options.format === 'csv') {
    const headers = headerLabels.value;
    const text = rowsToCsv(rows, headers, options.includeCsvHeader);
    return {
      filename: `${base}-packets.csv`,
      text,
      mime: 'text/csv;charset=utf-8',
      packetCount: rows.length,
      capped,
    };
  }

  const order = rows.map((r) => r.number);
  const details: FrameDetail[] = [];
  options.onProgress?.(0, order.length);
  for (let i = 0; i < order.length; i++) {
    const detail = await client.call<FrameDetail>('frame', order[i]);
    details.push(detail);
    options.onProgress?.(i + 1, order.length);
  }

  if (options.format === 'text') {
    return {
      filename: `${base}-dissection.txt`,
      text: detailsToText(details),
      mime: 'text/plain;charset=utf-8',
      packetCount: details.length,
      capped,
    };
  }

  const metaByNumber = new Map<number, FrameRow>();
  for (const row of rows) metaByNumber.set(row.number, row);
  return {
    filename: `${base}-dissection.json`,
    text: detailsToJson(details, metaByNumber),
    mime: 'application/json;charset=utf-8',
    packetCount: details.length,
    capped,
  };
}
