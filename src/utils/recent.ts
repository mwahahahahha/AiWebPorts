// Small browser-local store for reopening captures that the user opened from
// disk. Captures never leave the browser and can be cleared at any time.
export interface RecentMeta {
  id: string;
  name: string;
  size: number;
  openedAt: number;
  packetCount: number;
}

export interface RecentCapture extends RecentMeta {
  bytes: Uint8Array;
}

const DB_NAME = 'wireshark-web';
const STORE = 'recent';
const MAX_RECENT = 6;
const MAX_STORED_BYTES = 20 * 1024 * 1024;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable'));
      return;
    }
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB open failed'));
  });
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

export async function listRecent(): Promise<RecentMeta[]> {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE, 'readonly');
    const all = (await requestToPromise(tx.objectStore(STORE).getAll())) as RecentCapture[];
    db.close();
    return all
      .map(({ id, name, size, openedAt, packetCount }) => ({ id, name, size, openedAt, packetCount }))
      .sort((a, b) => b.openedAt - a.openedAt)
      .slice(0, MAX_RECENT);
  } catch {
    return [];
  }
}

export async function saveRecent(name: string, bytes: Uint8Array, packetCount: number): Promise<void> {
  if (!bytes || bytes.byteLength === 0 || bytes.byteLength > MAX_STORED_BYTES) return;
  try {
    const db = await openDb();
    const read = db.transaction(STORE, 'readonly');
    const existing = (await requestToPromise(read.objectStore(STORE).getAll())) as RecentCapture[];
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const entry: RecentCapture = { id, name, size: bytes.byteLength, openedAt: Date.now(), packetCount, bytes: copy };
    const write = db.transaction(STORE, 'readwrite');
    const store = write.objectStore(STORE);
    for (const old of existing) {
      if (old.name === name) store.delete(old.id);
    }
    store.put(entry);
    const survivors = existing
      .filter((old) => old.name !== name)
      .sort((a, b) => b.openedAt - a.openedAt)
      .slice(MAX_RECENT - 1);
    for (const old of survivors) store.delete(old.id);
    await new Promise<void>((resolve, reject) => {
      write.oncomplete = () => resolve();
      write.onerror = () => reject(write.error);
    });
    db.close();
  } catch {
    /* storage is best-effort (private browsing, quota) */
  }
}

export async function getRecent(id: string): Promise<RecentCapture | null> {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE, 'readonly');
    const record = (await requestToPromise(tx.objectStore(STORE).get(id))) as RecentCapture | undefined;
    db.close();
    if (!record || !record.bytes) return null;
    return record;
  } catch {
    return null;
  }
}

export async function removeRecent(id: string): Promise<void> {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(id);
    await new Promise<void>((resolve) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
    db.close();
  } catch {
    /* ignore */
  }
}

export async function clearRecent(): Promise<void> {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).clear();
    await new Promise<void>((resolve) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
    db.close();
  } catch {
    /* ignore */
  }
}
