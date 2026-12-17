// Base behaviour for well-known libc/libcrypto/libssl/Win32 exports in the
// Browser Lab. These run entirely in JavaScript against the target's virtual
// memory; no host syscalls are made.
import type { LabTarget, NativeCallInfo, NativeImpl } from "./target";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function cstr(call: NativeCallInfo, addr: bigint): string {
  return call.target.memory.readCString(addr) ?? "";
}

function encode(text: string): Uint8Array {
  return encoder.encode(text);
}

function decode(bytes: Uint8Array): string {
  return decoder.decode(bytes);
}

function envBlock(target: LabTarget): Uint8Array {
  const entries = Object.entries(target.env).map(([k, v]) => `${k}=${v}`);
  const text = entries.join("\0") + "\0\0";
  return encode(text);
}

export function knownFileContent(target: LabTarget, path: string): Uint8Array | null {
  if (path === "/etc/fridalab/license.key") return encode("FLAG{fr1da_w3b_l4b}\n");
  if (path === "/proc/self/environ") return envBlock(target);
  if (path === "/proc/self/cmdline") return encode(target.args.join("\0") + "\0");
  if (path === "/proc/self/status") {
    return encode(
      `Name:\t${target.name}\nState:\tR (running)\nTgid:\t${target.pid}\nPid:\t${target.pid}\nPPid:\t${target.ppid}\nThreads:\t${target.threads.length}\nVmSize:\t   ${Math.round(target.modules.reduce((s, m) => s + m.size, 0) / 1024)} kB\n`,
    );
  }
  if (path === "/etc/hostname") return encode(`${target.hostname ?? "fridalab"}\n`);
  if (path === "/etc/hosts") return encode("127.0.0.1 localhost\n127.0.1.1 fridalab\n");
  if (path === "/etc/passwd") return encode("root:x:0:0:root:/root:/bin/bash\nlab:x:1000:1000:FridaLab:/home/lab:/bin/bash\n");
  if (path === "/etc/ssl/certs/fridalab-ca.pem") {
    return encode("-----BEGIN CERTIFICATE-----\nMIIBfTCCASOgAwIBAgIUFRIDALABDEMOCERTIFICATE000000\n-----END CERTIFICATE-----\n");
  }
  return null;
}

function openFile(target: LabTarget, path: string): number | null {
  const data = knownFileContent(target, path);
  if (!data) return null;
  const fd = target.nextFd++;
  target.files.set(fd, { path, data, pos: 0 });
  return fd;
}

export const LIBC_IMPLS: Record<string, NativeImpl> = {
  strlen: (_call, args) => BigInt(cstr(_call, args[0]).length),
  strcmp: (call, args) => {
    const a = cstr(call, args[0]);
    const b = cstr(call, args[1]);
    return a === b ? 0 : a < b ? -1 : 1;
  },
  strncmp: (call, args) => {
    const n = Number(args[2] & 0xffffffffn);
    const a = cstr(call, args[0]).slice(0, n);
    const b = cstr(call, args[1]).slice(0, n);
    return a === b ? 0 : a < b ? -1 : 1;
  },
  memcmp: (call, args) => {
    const n = Number(args[2]);
    const mem = call.target.memory;
    const a = mem.read(args[0], n);
    const b = mem.read(args[1], n);
    for (let i = 0; i < n; i++) {
      if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
    }
    return 0;
  },
  strcpy: (call, args) => {
    const text = cstr(call, args[1]);
    call.target.memory.write(args[0], encode(text + "\0"));
    return args[0];
  },
  strncpy: (call, args) => {
    const n = Number(args[2]);
    let text = cstr(call, args[1]);
    if (text.length > n) text = text.slice(0, n);
    const out = new Uint8Array(n);
    for (let i = 0; i < n; i++) out[i] = i < text.length ? text.charCodeAt(i) & 0xff : 0;
    call.target.memory.write(args[0], out);
    return args[0];
  },
  memcpy: (call, args) => {
    const n = Number(args[2]);
    const data = call.target.memory.read(args[1], n);
    call.target.memory.write(args[0], data);
    return args[0];
  },
  memmove: (call, args) => {
    const n = Number(args[2]);
    const data = call.target.memory.read(args[1], n);
    call.target.memory.write(args[0], data);
    return args[0];
  },
  memset: (call, args) => {
    const n = Number(args[2]);
    call.target.memory.write(args[0], new Uint8Array(n).fill(Number(args[1] & 0xffn)));
    return args[0];
  },
  malloc: (call, args) => call.target.memory.alloc(Number(args[0]) || 1),
  calloc: (call, args) => call.target.memory.alloc((Number(args[0]) || 1) * (Number(args[1]) || 1)),
  realloc: (call, args) => {
    const size = Number(args[1]) || 1;
    const out = call.target.memory.alloc(size);
    if (args[0]) {
      try {
        const src = call.target.memory.read(args[0], Math.min(size, 256));
        call.target.memory.write(out, src);
      } catch {
        // old pointer invalid; return fresh block
      }
    }
    return out;
  },
  free: () => 0,
  open: (call, args) => {
    const path = cstr(call, args[0]);
    const fd = openFile(call.target, path);
    if (fd === null) return -1;
    call.target.addEventListener(`open("${path}") -> ${fd}`, "io");
    return fd;
  },
  open64: (call, args) => LIBC_IMPLS.open(call, args),
  read: (call, args) => {
    const fd = Number(args[0]);
    const count = Number(args[2]);
    const handle = call.target.files.get(fd);
    if (!handle) return -1;
    const remaining = handle.data.length - handle.pos;
    const n = Math.min(count, remaining);
    if (n > 0) {
      call.target.memory.write(args[1], handle.data.subarray(handle.pos, handle.pos + n));
      handle.pos += n;
    }
    return n;
  },
  write: (_call, args) => Number(args[2]),
  close: (call, args) => {
    const fd = Number(args[0]);
    call.target.files.delete(fd);
    call.target.addEventListener(`close(${fd})`, "io");
    return 0;
  },
  fopen: (call, args) => {
    const path = cstr(call, args[0]);
    const data = knownFileContent(call.target, path);
    if (!data) return 0n;
    const ptr = 0x7ff000000000n + BigInt(call.target.nextStreamId++);
    call.target.streams.set(ptr, { path, data, pos: 0 });
    call.target.addEventListener(`fopen("${path}", "${cstr(call, args[1])}")`, "io");
    return ptr;
  },
  fread: (call, args) => {
    const ptr = args[3];
    const size = Number(args[1]);
    const count = Number(args[2]);
    const handle = call.target.streams.get(ptr);
    if (!handle || size <= 0) return 0;
    const want = Math.min(size * count, handle.data.length - handle.pos);
    if (want > 0) {
      call.target.memory.write(args[0], handle.data.subarray(handle.pos, handle.pos + want));
      handle.pos += want;
    }
    return Math.floor(want / size);
  },
  fclose: (call, args) => {
    call.target.streams.delete(args[0]);
    return 0;
  },
  connect: (call, args) => {
    call.target.addEventListener(`connect(fd=${Number(args[0])})`, "net");
    return 0;
  },
  socket: () => 4,
  send: (call, args) => {
    call.target.addEventListener(`send(fd=${Number(args[0])}, len=${Number(args[2])})`, "net");
    return Number(args[2]);
  },
  sendto: (_call, args) => Number(args[2]),
  recv: (call, args) => {
    const len = Number(args[2]);
    const response = encode(
      'HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 27\r\n\r\n{"license":"valid","ok":1}',
    );
    const n = Math.min(len, response.length);
    if (n > 0) call.target.memory.write(args[1], response.subarray(0, n));
    return n;
  },
  recvfrom: (call, args) => {
    const len = Number(args[2]);
    const text = encode("OK\n");
    const n = Math.min(len, text.length);
    if (n > 0) call.target.memory.write(args[1], text.subarray(0, n));
    if (args[4] && args[5]) {
      const sl = call.target.memory.read(args[5], 4);
      const addrLen = sl[0] | (sl[1] << 8) | (sl[2] << 16) | (sl[3] << 24);
      if (addrLen >= 16) {
        call.target.memory.write(args[4], [0, 2, 0x01, 0xbb, 93, 184, 216, 34, 0, 0, 0, 0, 0, 0, 0, 0]);
      }
    }
    return n;
  },
  getenv: (call, args) => {
    const key = cstr(call, args[0]);
    if (call.target.env[key] === undefined) return 0;
    return call.target.envPointer(key);
  },
  getpid: (call) => call.target.pid,
  getppid: () => 1,
  time: () => BigInt(Math.floor(Date.now() / 1000)),
  sleep: () => 0,
  usleep: () => 0,
  getuid: () => 1000,
  geteuid: () => 1000,
  getgid: () => 1000,
  isatty: () => 0,
  ptrace: (call, args) => {
    call.target.addEventListener(`ptrace(${Number(args[0])})`, "main");
    return 0;
  },
  sysctl: () => 0,
  puts: (call, args) => {
    call.target.addEventListener(`puts("${cstr(call, args[0])}")`, "io");
    return 1;
  },
  printf: () => 0,
  snprintf: () => 0,
  abort: () => 0,
  exit: () => 0,
  pthread_create: () => 0,
  pthread_join: () => 0,
  kill: () => 0,
  fork: () => 1,
  execve: () => 0,
  __libc_start_main: () => 0,
  __stack_chk_fail: () => 0,
  dlsym: () => 0,
  dlopen: () => 0,
  environ: () => 0,
};

export const CRYPTO_IMPLS: Record<string, NativeImpl> = {
  AES_encrypt: (call, args) => {
    const mem = call.target.memory;
    const len = 16;
    const keyBytes = args[3] ? mem.read(args[3], 16) : new Uint8Array(16).fill(0x2a);
    let state = 0x9e3779b9;
    for (let i = 0; i < 16; i++) state = ((Math.imul(state, 33) ^ keyBytes[i]) >>> 0) || 1;
    const input = mem.read(args[0], len);
    const out = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      state = (Math.imul(state, 1103515245) + 12345) >>> 0;
      const k = ((state >>> 16) ^ (state >>> 24)) & 0xff;
      out[i] = ((input[i] ^ k) + i) & 0xff;
    }
    mem.write(args[1], out);
    call.target.addEventListener(`AES_encrypt(in=${args[0].toString(16)}, out=${args[1].toString(16)}, len=${len})`, "crypto");
    return 0;
  },
  AES_decrypt: (call, args) => {
    const mem = call.target.memory;
    const len = 16;
    const keyBytes = args[3] ? mem.read(args[3], 16) : new Uint8Array(16).fill(0x2a);
    let state = 0x9e3779b9;
    for (let i = 0; i < 16; i++) state = ((Math.imul(state, 33) ^ keyBytes[i]) >>> 0) || 1;
    const input = mem.read(args[0], len);
    const out = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      state = (Math.imul(state, 1103515245) + 12345) >>> 0;
      const k = ((state >>> 16) ^ (state >>> 24)) & 0xff;
      out[i] = ((input[i] - i) & 0xff) ^ k;
    }
    mem.write(args[1], out);
    return 0;
  },
  AES_set_encrypt_key: (call, args) => {
    const mem = call.target.memory;
    if (args[1] > 0 && args[0]) mem.write(args[1], mem.read(args[0], Math.min(Number(args[1]) || 16, 16)));
    return 0;
  },
  EVP_EncryptInit_ex: (call) => {
    call.target.addEventListener("EVP_EncryptInit_ex(ctx)", "crypto");
    return 1;
  },
  EVP_DecryptInit_ex: () => 1,
  EVP_CipherUpdate: (call, args) => {
    const mem = call.target.memory;
    const len = Math.min(Number(args[4]) || 16, 16);
    if (args[2] && args[3]) mem.write(args[2], mem.read(args[3], len));
    return 1;
  },
  EVP_EncryptFinal_ex: () => 1,
  EVP_DecryptFinal_ex: () => 1,
  SHA256: (call, args) => {
    const mem = call.target.memory;
    const len = Number(args[1]);
    const input = mem.read(args[0], Math.min(len, 256));
    const out = new Uint8Array(32);
    let h = 0x6a09e667;
    for (let i = 0; i < 32; i++) {
      const b = input.length ? input[i % input.length] : 0;
      h = (Math.imul(h ^ b ^ i, 0x9e3779b1) >>> 0);
      out[i] = (h >>> 24) & 0xff;
    }
    mem.write(args[2], out);
    call.target.addEventListener("SHA256(data)", "crypto");
    return args[2];
  },
  SHA256_Init: () => 1,
  SHA256_Update: () => 1,
  SHA256_Final: () => 1,
  RAND_bytes: (call, args) => {
    const n = Number(args[1]);
    const mem = call.target.memory;
    const out = new Uint8Array(n);
    let s = (Date.now() ^ 0x46524944) >>> 0;
    for (let i = 0; i < n; i++) {
      s ^= s << 13;
      s ^= s >>> 17;
      s ^= s << 5;
      out[i] = s & 0xff;
    }
    mem.write(args[0], out);
    return 1;
  },
  OPENSSL_init_crypto: () => 1,
  SSL_get_verify_result: () => 0,
  X509_verify_cert: () => 1,
};

export const SSL_IMPLS: Record<string, NativeImpl> = {
  SSL_read: (call, args) => {
    const data = encode("HTTP/1.1 200 OK\r\n\r\n{\"ok\":true}");
    const n = Math.min(Number(args[2]) || 0, data.length);
    if (n > 0) call.target.memory.write(args[1], data.subarray(0, n));
    return n;
  },
  SSL_write: (_call, args) => Number(args[2]) || 0,
  SSL_CTX_new: () => 0x7ff000001000n,
  SSL_new: () => 0x7ff000001100n,
  SSL_set_tlsext_host_name: () => 1,
  SSL_connect: () => 1,
  SSL_get_peer_certificate: () => 0x7ff000001200n,
  SSL_CTX_set_verify: () => 0,
  SSL_pending: () => 0,
};

export const WIN_IMPLS: Record<string, NativeImpl> = {
  IsDebuggerPresent: (call) => {
    call.target.addEventListener("IsDebuggerPresent()", "main");
    return 0;
  },
  CheckRemoteDebuggerPresent: () => 0,
  GetCurrentProcess: () => 0xffffffffffffffffn,
  GetCurrentProcessId: (call) => call.target.pid,
  GetCurrentThreadId: (call) => call.target.pid,
  GetTickCount: () => BigInt(Date.now() & 0xffffffff),
  GetTickCount64: () => BigInt(Date.now()),
  QueryPerformanceCounter: (call, args) => {
    if (args[0]) call.target.memory.write(args[0], new Uint8Array(new BigUint64Array([BigInt(Date.now()) * 1000n]).buffer));
    return 1;
  },
  VirtualAlloc: (call, args) => call.target.memory.alloc(Number(args[1]) || 4096, 4096),
  VirtualFree: () => 1,
  GetProcAddress: () => 0,
  LoadLibraryA: () => 0,
  lstrlenA: (call, args) => BigInt(cstr(call, args[0]).length),
  lstrcmpA: (call, args) => {
    const a = cstr(call, args[0]);
    const b = cstr(call, args[1]);
    return a === b ? 0 : a < b ? -1 : 1;
  },
  MessageBoxA: () => 1,
  ExitProcess: () => 0,
  CreateFileA: () => 0xffffffffffffffffn,
  ReadFile: () => 0,
  CloseHandle: () => 1,
};

export function decodeBytes(bytes: Uint8Array): string {
  return decode(bytes);
}
