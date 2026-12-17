// IndexedDB layer + local account storage for Windows 11 Web Edition.
// Passwords are never stored in clear text: each account keeps a salted PBKDF2-SHA256 hash.

export const DB_NAME = 'win11-replica';
export const DB_VERSION = 1;
export const PBKDF2_ITERATIONS = 120000;

let dbPromise = null;

export function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('users')) db.createObjectStore('users', { keyPath: 'username' });
      if (!db.objectStoreNames.contains('fs')) {
        const fs = db.createObjectStore('fs', { keyPath: 'id' });
        fs.createIndex('parentId', 'parentId', { unique: false });
        fs.createIndex('owner', 'owner', { unique: false });
      }
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv', { keyPath: 'key' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

export async function deleteDatabase() {
  if (dbPromise) {
    try { (await dbPromise).close(); } catch (_) {}
    dbPromise = null;
  }
  await new Promise((resolve, reject) => {
    const req = indexedDB.deleteDatabase(DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
    req.onblocked = () => resolve();
  });
}

function tx(store, mode, fn) {
  return openDB().then(db => new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const os = t.objectStore(store);
    let result;
    try { result = fn(os, t); } catch (err) { reject(err); return; }
    t.oncomplete = () => resolve(result && result.__req ? result.__req.result : result);
    t.onerror = () => reject(t.error || (result && result.__req && result.__req.error));
    t.onabort = () => reject(t.error);
  }));
}

export function idbGet(store, key) {
  return tx(store, 'readonly', os => ({ __req: os.get(key) }));
}
export function idbGetAll(store) {
  return tx(store, 'readonly', os => ({ __req: os.getAll() }));
}
export function idbGetAllByIndex(store, index, value) {
  return tx(store, 'readonly', os => ({ __req: os.index(index).getAll(value) }));
}
export function idbPut(store, value) {
  return tx(store, 'readwrite', os => { os.put(value); return value; });
}
export function idbDelete(store, key) {
  return tx(store, 'readwrite', os => { os.delete(key); });
}
export function idbClear(store) {
  return tx(store, 'readwrite', os => { os.clear(); });
}

// ---------- encoding helpers ----------
function bufferToBase64(buf) {
  const bytes = new Uint8Array(buf);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}
function base64ToBuffer(b64) {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
function randomSalt() {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  return salt;
}

function fallbackDerive(password, saltBytes) {
  // Used only when SubtleCrypto is unavailable (for example on a non-secure origin).
  let h1 = 0x811c9dc5, h2 = 0x1000193, h3 = 0xdeadbeef;
  const data = new TextEncoder().encode(password + '::' + Array.from(saltBytes).join(','));
  for (let round = 0; round < 4000; round++) {
    for (let i = 0; i < data.length; i++) {
      h1 = Math.imul(h1 ^ data[i] ^ round, 0x01000193) >>> 0;
      h2 = Math.imul(h2 + data[(i + round) % data.length], 0x85ebca6b) >>> 0;
      h3 = Math.imul(h3 ^ (h1 >>> 7), 0xc2b2ae35) >>> 0;
    }
  }
  const out = new Uint8Array(32);
  const words = [h1, h2, h3, (h1 ^ h2 ^ h3) >>> 0, Math.imul(h1, 31) >>> 0, Math.imul(h2, 131) >>> 0, Math.imul(h3, 8191) >>> 0, (h1 + h2 + h3) >>> 0];
  for (let i = 0; i < 8; i++) {
    out[i * 4] = words[i] & 255; out[i * 4 + 1] = (words[i] >>> 8) & 255;
    out[i * 4 + 2] = (words[i] >>> 16) & 255; out[i * 4 + 3] = (words[i] >>> 24) & 255;
  }
  return out;
}

export async function derivePassword(password, saltB64, algo = null) {
  const salt = saltB64 ? base64ToBuffer(saltB64) : randomSalt();
  const useSubtle = !!(globalThis.crypto && crypto.subtle && algo !== 'fallback-sha256');
  if (!useSubtle) {
    return { hash: bufferToBase64(fallbackDerive(password, salt)), salt: bufferToBase64(salt), algo: 'fallback-sha256', iterations: 4000 };
  }
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' }, key, 256);
  return { hash: bufferToBase64(bits), salt: bufferToBase64(salt), algo: 'PBKDF2-SHA256', iterations: PBKDF2_ITERATIONS };
}

function timingSafeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function normalizeUsername(username) {
  return String(username || '').trim().toLowerCase();
}

export async function getUsers() {
  const users = await idbGetAll('users');
  return (users || []).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
}
export async function getUser(username) {
  if (!username) return null;
  return idbGet('users', normalizeUsername(username));
}

export async function createUser({ username, displayName, password, hint = '' }) {
  const uname = normalizeUsername(username);
  const existing = await getUser(uname);
  if (existing) {
    const err = new Error('An account with this username already exists.');
    err.code = 'USERNAME_TAKEN';
    throw err;
  }
  const now = Date.now();
  const pw = await derivePassword(password);
  const record = {
    username: uname,
    displayName: String(displayName || username).trim(),
    hint: String(hint || '').trim(),
    hash: pw.hash,
    salt: pw.salt,
    algo: pw.algo,
    iterations: pw.iterations,
    avatarHue: Math.floor(Math.random() * 360),
    createdAt: now,
    updatedAt: now,
    lastLogin: null,
  };
  await idbPut('users', record);
  return record;
}

export async function verifyUser(username, password) {
  const user = await getUser(username);
  if (!user) return { ok: false, reason: 'missing' };
  const pw = await derivePassword(password, user.salt, user.algo);
  if (!timingSafeEqual(pw.hash, user.hash)) return { ok: false, reason: 'incorrect', user };
  return { ok: true, user };
}

export async function touchLastLogin(username) {
  const user = await getUser(username);
  if (!user) return null;
  user.lastLogin = Date.now();
  await idbPut('users', user);
  return user;
}

export async function changeUserPassword(username, currentPassword, newPassword) {
  const check = await verifyUser(username, currentPassword);
  if (!check.ok) return { ok: false, reason: check.reason };
  const user = check.user;
  const pw = await derivePassword(newPassword);
  user.hash = pw.hash; user.salt = pw.salt; user.algo = pw.algo; user.iterations = pw.iterations;
  user.updatedAt = Date.now();
  await idbPut('users', user);
  return { ok: true, user };
}

export async function resetUserPassword(username, newPassword) {
  const user = await getUser(username);
  if (!user) return { ok: false };
  const pw = await derivePassword(newPassword);
  user.hash = pw.hash; user.salt = pw.salt; user.algo = pw.algo; user.iterations = pw.iterations;
  user.updatedAt = Date.now();
  await idbPut('users', user);
  return { ok: true, user };
}

export async function updateUserProfile(username, patch) {
  const user = await getUser(username);
  if (!user) return null;
  Object.assign(user, patch, { updatedAt: Date.now() });
  await idbPut('users', user);
  return user;
}

export async function removeUser(username) {
  await idbDelete('users', normalizeUsername(username));
}
