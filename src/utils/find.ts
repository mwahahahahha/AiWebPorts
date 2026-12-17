// Find Packet helpers shared by the Find dialog and the Find Next/Previous
// shortcuts. Display-filter searches use the engine's frame query; hex, text
// and regex searches run packet by packet inside the Web Worker.
import { applyFilter, getClient, gotoPacket, openDialog, state, toast } from '../store';
import type { FindRequest, FindResponse, FramesResult } from '../types';

export type FindKind = 'display' | 'hex' | 'string' | 'regex';
export type FindScope = 'list' | 'details' | 'bytes';

export interface FindSettings {
  kind: FindKind;
  scope: FindScope;
  caseSensitive: boolean;
  direction: 1 | -1;
}

export interface LastFind extends FindSettings {
  pattern: string;
}

export interface FindOutcome {
  found: number | null;
  wrapped: boolean;
  searched: number;
}

const SETTINGS_KEY = 'wireshark-web-find-prefs-v1';
const LAST_KEY = 'wireshark-web-find-last-v1';

const KINDS: FindKind[] = ['display', 'hex', 'string', 'regex'];
const SCOPES: FindScope[] = ['list', 'details', 'bytes'];

function normalizeSettings(raw: unknown): Partial<LastFind> {
  if (!raw || typeof raw !== 'object') return {};
  const data = raw as Record<string, unknown>;
  const out: Partial<LastFind> = {};
  if (typeof data.kind === 'string' && (KINDS as string[]).includes(data.kind)) out.kind = data.kind as FindKind;
  if (typeof data.scope === 'string' && (SCOPES as string[]).includes(data.scope)) out.scope = data.scope as FindScope;
  if (typeof data.caseSensitive === 'boolean') out.caseSensitive = data.caseSensitive;
  if (data.direction === 1 || data.direction === -1) out.direction = data.direction;
  if (typeof data.pattern === 'string') out.pattern = data.pattern;
  if (out.kind === 'hex') out.scope = 'bytes';
  if (out.kind === 'display') out.scope = 'list';
  return out;
}

export function loadFindSettings(): Partial<LastFind> {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    return raw ? normalizeSettings(JSON.parse(raw)) : {};
  } catch {
    return {};
  }
}

export function saveFindSettings(settings: FindSettings) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    /* storage may be disabled */
  }
}

export function loadLastFind(): LastFind | null {
  try {
    const raw = localStorage.getItem(LAST_KEY);
    if (!raw) return null;
    const data = normalizeSettings(JSON.parse(raw));
    if (!data.kind || data.pattern === undefined) return null;
    return {
      kind: data.kind,
      scope: data.scope ?? (data.kind === 'hex' ? 'bytes' : 'list'),
      caseSensitive: data.caseSensitive ?? false,
      direction: data.direction ?? 1,
      pattern: data.pattern,
    };
  } catch {
    return null;
  }
}

export function saveLastFind(last: LastFind) {
  try {
    localStorage.setItem(LAST_KEY, JSON.stringify(last));
  } catch {
    /* storage may be disabled */
  }
}

export async function performFind(last: LastFind, from: number, directionOverride?: 1 | -1): Promise<FindOutcome> {
  const direction: 1 | -1 = directionOverride ?? last.direction;
  const client = getClient();

  if (last.kind === 'display') {
    const text = last.pattern.trim();
    if (!text) throw new Error('Enter a display filter to search with.');
    const check = await client.call<{ ok: boolean; error: string }>('checkFilter', text);
    if (!check.ok) throw new Error(check.error || 'Invalid display filter.');
    const res = await client.call<FramesResult>('frames', text, 0, 50000);
    if (!res.frames.length) return { found: null, wrapped: false, searched: 0 };
    const numbers = res.frames.map((f) => f.number);
    const current = from || 1;
    let chosen: number;
    let wrapped = false;
    if (direction > 0) {
      const next = numbers.find((n) => n > current);
      chosen = next ?? numbers[0];
      wrapped = next === undefined;
    } else {
      const prev = [...numbers].reverse().find((n) => n < current);
      chosen = prev ?? numbers[numbers.length - 1];
      wrapped = prev === undefined;
    }
    return { found: chosen, wrapped, searched: numbers.length };
  }

  if ((last.kind === 'string' || last.kind === 'regex') && last.pattern === '') {
    throw new Error(last.kind === 'regex' ? 'Enter a regular expression.' : 'Enter the text to search for.');
  }
  if (last.kind === 'hex' && !last.pattern.trim()) {
    throw new Error('Enter a hex value, for example: 47 45 54');
  }
  const req: FindRequest = {
    kind: last.kind,
    pattern: last.kind === 'hex' ? last.pattern.trim() : last.pattern,
    scope: last.kind === 'hex' ? 'bytes' : last.scope,
    caseSensitive: last.caseSensitive,
    from: from || 1,
    direction,
  };
  const result = await client.call<FindResponse>('findPacket', req);
  return { found: result.found, wrapped: result.wrapped, searched: result.packetsSearched };
}

export async function repeatLastFind(direction: 1 | -1): Promise<void> {
  if (!state.capture.loaded) return;
  const last = loadLastFind();
  if (!last) {
    openDialog('find');
    return;
  }
  try {
    const outcome = await performFind(last, state.selectedFrame || 1, direction);
    if (outcome.found === null) {
      toast(
        last.kind === 'display'
          ? `No packets match the display filter: ${last.pattern.trim()}`
          : `No match found. Searched ${outcome.searched.toLocaleString()} packet${outcome.searched === 1 ? '' : 's'}.`,
        'info',
        2800
      );
      return;
    }
    if (last.kind === 'display') {
      const text = last.pattern.trim();
      state.filterInput = text;
      await applyFilter(text);
    }
    await gotoPacket(outcome.found);
    toast(`Match found in packet ${outcome.found}${outcome.wrapped ? ' (search wrapped)' : ''}.`, 'success', 2200);
  } catch (err) {
    toast(err instanceof Error ? err.message : String(err), 'error', 3600);
  }
}
