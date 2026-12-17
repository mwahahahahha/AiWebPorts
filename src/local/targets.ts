// Builders for every process exposed by the Browser Lab, plus the engine that
// drives their live "native" activity.
import {
  LabTarget,
  RODATA_OFFSET,
  type NativeImpl,
} from "./target";
import { LAB_FUNCTIONS } from "./labTarget.generated";
import { CRYPTO_IMPLS, LIBC_IMPLS, SSL_IMPLS, WIN_IMPLS } from "./native-impl";

export const FRIDA_LAB_VERSION = "17.32.1";

const encode = (s: string) => new TextEncoder().encode(s);
const align8 = (n: number) => (n + 7) & ~7;

export interface StringTable {
  [key: string]: bigint;
}

function addStrings(target: LabTarget, base: bigint, startOffset: number, entries: Record<string, string>): StringTable {
  const table: StringTable = {};
  let off = startOffset;
  for (const [key, value] of Object.entries(entries)) {
    const addr = base + BigInt(off);
    target.writeBytesCString(addr, value);
    table[key] = addr;
    off += align8(encode(value).length + 1);
  }
  return table;
}

function addExports(target: LabTarget, mod: ReturnType<LabTarget["addModule"]>, impls: Record<string, NativeImpl>, names?: string[]): void {
  for (const name of names ?? Object.keys(impls)) {
    const impl = impls[name];
    if (!impl) continue;
    target.addExport(mod, name, impl);
  }
}

function checksum36(serial: string, end: number): number {
  let h = 5381;
  for (let i = 0; i < end; i++) {
    const c = serial.charCodeAt(i);
    if (c === 45) continue;
    h = ((h << 5) + h + c) >>> 0;
  }
  return h % 1679616;
}

function encode36(v: number): string {
  const alphabet = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  let out = "";
  for (let i = 0; i < 4; i++) {
    out = alphabet[v % 36] + out;
    v = Math.floor(v / 36);
  }
  return out;
}

export function verifySerialValue(serial: string | null): number {
  if (!serial || serial.length !== 23) return 0;
  if (!serial.startsWith("FRD-")) return 0;
  if (serial[8] !== "-" || serial[13] !== "-" || serial[18] !== "-") return 0;
  for (let i = 4; i < 18; i++) {
    if (i === 8 || i === 13) continue;
    if (!/[A-Z0-9]/.test(serial[i])) return 0;
  }
  return serial.slice(19) === encode36(checksum36(serial, 18)) ? 1 : 0;
}

export function makeValidSerial(seed = "2026FRIDALAB"): string {
  const first = `FRD-${seed.slice(0, 4)}-${seed.slice(4, 8)}-${seed.slice(8, 12)}`;
  return first + "-" + encode36(checksum36(first, 18));
}

export const MAIN_STRINGS = {
  serial_key: "FRD-2026-FRIDA-LAB!",
  serial_default: "FRD-0000-0000-0000-0000",
  password: "s3cr3t-pass",
  wrong_password: "wrong-password",
  flag: "FLAG{fr1da_w3b_l4b}",
  license_path: "/etc/fridalab/license.key",
  api_url: "https://api.fridalab.example/v1/verify",
  pem: "-----BEGIN CERTIFICATE-----",
  admin: "admin",
  vault_id: "com.fridalab.securevault",
  http_post: "POST /v1/verify HTTP/1.1\r\nHost: api.fridalab.example\r\nContent-Type: application/json\r\nContent-Length: 38\r\n\r\n{\"serial\":\"FRD-0000-0000-0000-0000\"}",
};

function addMainImpls(): Record<string, NativeImpl> {
  return {
    license_check: (call, args) => {
      const serial = call.target.memory.readCString(args[0]);
      const ok = serial === MAIN_STRINGS.serial_key ? 1 : 0;
      if (ok) call.target.licenseAccepted = true;
      return ok;
    },
    verify_serial: (call, args) => verifySerialValue(call.target.memory.readCString(args[0])),
    check_password: (call, args) => (call.target.memory.readCString(args[0]) === MAIN_STRINGS.password ? 1 : 0),
    derive_key: (call, args) => {
      const mem = call.target.memory;
      const pw = mem.readCString(args[0]) ?? "";
      const outPtr = args[1];
      const len = Number(args[2]) || 0;
      if (!outPtr || len <= 0) return 0;
      let h = 2166136261;
      for (let i = 0; i < pw.length; i++) {
        h ^= pw.charCodeAt(i);
        h = Math.imul(h, 16777619) >>> 0;
      }
      const out = new Uint8Array(len);
      for (let i = 0; i < len; i++) {
        h ^= h << 13;
        h >>>= 0;
        h ^= h >>> 17;
        h ^= h << 5;
        h >>>= 0;
        out[i] = h & 0xff;
      }
      mem.write(outPtr, out);
      return 0;
    },
    generate_token: (call, args) => {
      const mem = call.target.memory;
      const len = Number(args[1]) || 0;
      if (!args[0] || len <= 0) return 0;
      const counter = (call.target.tickCount + 1) >>> 0;
      let s = (0x46524944 ^ Math.imul(counter, 2654435761)) >>> 0;
      const out = new Uint8Array(len);
      for (let i = 0; i < len; i++) {
        s ^= s << 13;
        s >>>= 0;
        s ^= s >>> 17;
        s ^= s << 5;
        s >>>= 0;
        out[i] = s & 0xff;
      }
      mem.write(args[0], out);
      return 0;
    },
    aes_encrypt: (call, args) => {
      const mem = call.target.memory;
      const len = Number(args[2]) || 0;
      const input = mem.read(args[0], len);
      const key = mem.read(args[3], 16);
      let state = 0x9e3779b9;
      for (let i = 0; i < 16; i++) state = (Math.imul(state, 33) ^ key[i]) >>> 0;
      const out = new Uint8Array(len);
      for (let i = 0; i < len; i++) {
        state = (Math.imul(state, 1103515245) + 12345) >>> 0;
        const k = ((state >>> 16) ^ (state >>> 24)) & 0xff;
        out[i] = ((input[i] ^ k) + i) & 0xff;
      }
      mem.write(args[1], out);
      return 0;
    },
    decrypt_secret: (call, args) => {
      const mem = call.target.memory;
      const pw = mem.readCString(args[0]);
      const outPtr = args[1];
      const outLen = Number(args[2]) || 0;
      if (pw !== MAIN_STRINGS.password || !outPtr || outLen <= 0) return 0;
      const secret = MAIN_STRINGS.flag;
      const n = Math.min(secret.length, outLen - 1);
      mem.write(outPtr, encode(secret.slice(0, n) + "\0"));
      return n;
    },
    ssl_verify_cert: (_call, args) => (Number(args[0] & 0xffffffffn) === 1 ? 1 : 0),
    compute_checksum: (call, args) => {
      const mem = call.target.memory;
      const len = Number(args[1]) || 0;
      const data = mem.read(args[0], len);
      let h = 5381;
      for (let i = 0; i < data.length; i++) h = (((h << 5) + h) ^ data[i]) >>> 0;
      return h;
    },
    run_lab_once: (call, args) => {
      const ok = call.target.callExport("fridalab-target", "license_check", [args[0]], { threadId: call.threadId, caller: 0n });
      return ok ? 1 : 0;
    },
    lab_rodata_anchor: () => 0,
    main: () => 0,
  };
}

const MAIN_EXPORTED = new Set([
  "license_check",
  "verify_serial",
  "check_password",
  "derive_key",
  "generate_token",
  "aes_encrypt",
  "decrypt_secret",
  "ssl_verify_cert",
  "compute_checksum",
  "run_lab_once",
  "lab_rodata_anchor",
  "main",
]);

export function buildLinuxTarget(pid = 1337, spawned = false): LabTarget {
  const target = new LabTarget({
    pid,
    name: "fridalab-target",
    identifier: "fridalab-target",
    path: "/opt/fridalab/fridalab-target",
    ppid: 1,
    platform: "linux",
    arch: "x64",
    osName: "Ubuntu",
    osVersion: "24.04",
    osId: "ubuntu",
    appName: "Frida License Manager",
    liveKind: "linux",
    heapBase: 0x5555555a0000n,
    heapSize: 0x40000,
    stackBase: 0x7ffffffde000n,
    stackSize: 0x21000,
    args: ["fridalab-target"],
  });
  target.hostname = "fridalab-lab";
  target.suspended = spawned;

  const main = target.addModule(0x555555554000n, 0x10000, "fridalab-target", "/opt/fridalab/fridalab-target", { compiled: true });
  target.loadCompiledMain(main);
  const impls = addMainImpls();
  for (const fn of LAB_FUNCTIONS) {
    const address = main.base + BigInt(0x1000 + fn.offset);
    const exported = MAIN_EXPORTED.has(fn.name);
    target.addSymbol(main, fn.name, address, { global: exported, size: fn.size, type: "function" });
    if (exported) {
      target.addExport(main, fn.name, impls[fn.name], { address, size: fn.size });
    }
  }

  // Extra readable strings in .rodata.
  addStrings(target, main.base + BigInt(RODATA_OFFSET), 0x240, MAIN_STRINGS);
  // Embed a few file-format signatures for the File Scanner panel.
  const resBase = main.base + BigInt(RODATA_OFFSET) + 0x1000n;
  target.writeBytesAt(resBase, [
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  ]);
  target.writeBytesAt(resBase + 0x40n, [0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0x0a, 0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]);
  target.writeBytesAt(resBase + 0x80n, [0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00, 0x08, 0x00]);
  target.writeBytesCString(resBase + 0xc0n, "-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEAfridalabdemo000000000000\n-----END RSA PRIVATE KEY-----\n");
  target.writeBytesCString(resBase + 0x180n, "admin");
  target.writeBytesCString(resBase + 0x1c0n, "FLAG{fr1da_w3b_l4b}");

  const libcrypto = target.addModule(0x7ffff7800000n, 0x18000, "libcrypto.so.3", "/usr/lib/x86_64-linux-gnu/libcrypto.so.3");
  addExports(target, libcrypto, CRYPTO_IMPLS, [
    "AES_encrypt", "AES_decrypt", "AES_set_encrypt_key", "EVP_EncryptInit_ex", "EVP_DecryptInit_ex",
    "EVP_CipherUpdate", "EVP_EncryptFinal_ex", "EVP_DecryptFinal_ex", "SHA256", "SHA256_Init",
    "SHA256_Update", "SHA256_Final", "RAND_bytes", "OPENSSL_init_crypto",
  ]);
  const libssl = target.addModule(0x7ffff7900000n, 0x14000, "libssl.so.3", "/usr/lib/x86_64-linux-gnu/libssl.so.3");
  addExports(target, libssl, { ...SSL_IMPLS, SSL_get_verify_result: CRYPTO_IMPLS.SSL_get_verify_result });
  const libc = target.addModule(0x7ffff7a00000n, 0x20000, "libc.so.6", "/usr/lib/x86_64-linux-gnu/libc.so.6");
  const libcNames = Object.keys(LIBC_IMPLS).filter((n) => n !== "environ");
  addExports(target, libc, LIBC_IMPLS, libcNames);
  target.addModule(0x7ffff7c00000n, 0x10000, "ld-linux-x86-64.so.2", "/usr/lib/x86_64-linux-gnu/ld-linux-x86-64.so.2");
  target.addModule(0x7ffff7fc0000n, 0x10000, "[vdso]", "[vdso]");
  target.addRegion(0x7ffff7f00000n, 0x10000, "rwx");

  // A few realistic PLT imports in the main executable.
  const openExp = target.exportByKey("libc.so.6", "open");
  const readExp = target.exportByKey("libc.so.6", "read");
  const writeExp = target.exportByKey("libc.so.6", "write");
  const printfExp = target.exportByKey("libc.so.6", "printf");
  if (openExp) target.addImport(main, "open", "libc.so.6", openExp.address);
  if (readExp) target.addImport(main, "read", "libc.so.6", readExp.address);
  if (writeExp) target.addImport(main, "write", "libc.so.6", writeExp.address);
  if (printfExp) target.addImport(main, "printf", "libc.so.6", printfExp.address);

  const sp = target.stackBase + BigInt(target.stackSize - 0x1000);
  target.threads.push(
    { id: pid + 1, name: "worker-io", state: "running", pc: readExp?.address ?? main.base, sp: sp - 0x4000n, entry: readExp?.address ?? main.base },
    { id: pid + 2, name: "worker-net", state: "waiting", pc: target.exportByKey("libc.so.6", "recv")?.address ?? main.base, sp: sp - 0x8000n, entry: main.base },
    { id: pid + 3, name: "worker-crypto", state: "running", pc: target.exportByKey("libcrypto.so.3", "AES_encrypt")?.address ?? main.base, sp: sp - 0xc000n, entry: main.base },
  );
  target.finalize();
  return target;
}

export function buildAndroidTarget(pid = 4242, spawned = false): LabTarget {
  const target = new LabTarget({
    pid,
    name: "com.fridalab.securevault",
    identifier: "com.fridalab.securevault",
    path: "/data/app/~~FridaLab/com.fridalab.securevault-1/base.apk",
    ppid: 612,
    platform: "linux",
    arch: "arm64",
    osName: "Android",
    osVersion: "15",
    osId: "android",
    appName: "Frida SecureVault",
    liveKind: "android",
    heapBase: 0x7b50000000n,
    heapSize: 0x40000,
    stackBase: 0x7ff0000000n,
    stackSize: 0x21000,
  });
  target.hostname = "fridalab-android";
  target.suspended = spawned;
  target.running = !spawned;

  const app = target.addModule(
    0x7b40000000n, 0x20000, "libfridalab.so",
    "/data/app/~~FridaLab/com.fridalab.securevault-1/lib/arm64/libfridalab.so",
  );
  const appImpls: Record<string, NativeImpl> = {
    Java_com_fridalab_securevault_LicenseManager_nativeCheck: (call, args) => {
      const serial = call.target.memory.readCString(args[1]) ?? "";
      return serial === "FRD-2026-FRIDA-LAB!" ? 1 : 0;
    },
    Java_com_fridalab_securevault_LicenseManager_nativeVerifySignature: (call, args) => {
      const sig = call.target.memory.readCString(args[1]) ?? "";
      return sig.startsWith("MEUCIQ") ? 1 : 0;
    },
    native_ssl_verify: (call, args) => {
      const ok = Number(args[0] & 0xffffffffn) === 1 ? 1 : 0;
      call.target.addEventListener(`native_ssl_verify(${args[0] ? 1 : 0}) -> ${ok}`, "net");
      return ok;
    },
    native_decrypt_secret: (call, args) => {
      const pw = call.target.memory.readCString(args[0]) ?? "";
      const out = args[1];
      if (pw !== "s3cr3t-pass") return 0;
      target.memory.write(out, encode(MAIN_STRINGS.flag + "\0"));
      return MAIN_STRINGS.flag.length;
    },
    JNI_OnLoad: () => 0x00010006,
    Java_com_fridalab_securevault_MainActivity_checkRoot: () => 0,
  };
  addExports(target, app, appImpls);
  addStrings(target, app.base + BigInt(RODATA_OFFSET), 0x200, {
    serial: MAIN_STRINGS.serial_key,
    password: MAIN_STRINGS.password,
    flag: MAIN_STRINGS.flag,
    pkg: "com.fridalab.securevault",
    url: "https://api.securevault.example/device/verify",
    sig: "MEUCIQDfFridaLabDemoSignature00000000000000000000000000000000000000",
  });

  const libc = target.addModule(0x7b60000000n, 0x20000, "libc.so", "/apex/com.android.runtime/lib64/bionic/libc.so");
  addExports(target, libc, LIBC_IMPLS, [
    "strcmp", "strncmp", "memcmp", "strlen", "memcpy", "memset", "malloc", "calloc", "free",
    "open", "read", "write", "close", "connect", "send", "recv", "sendto", "recvfrom", "socket",
    "getenv", "getpid", "getppid", "ptrace", "system", "__system_property_get", "fopen", "fread", "fclose",
  ]);
  const libssl = target.addModule(0x7b62000000n, 0x18000, "libssl.so", "/apex/com.android.conscrypt/lib64/libssl.so");
  addExports(target, libssl, { ...SSL_IMPLS, SSL_get_verify_result: CRYPTO_IMPLS.SSL_get_verify_result });
  const libcrypto = target.addModule(0x7b63000000n, 0x18000, "libcrypto.so", "/apex/com.android.conscrypt/lib64/libcrypto.so");
  addExports(target, libcrypto, CRYPTO_IMPLS, ["AES_encrypt", "AES_decrypt", "EVP_EncryptInit_ex", "EVP_DecryptInit_ex", "SHA256", "RAND_bytes", "SSL_get_verify_result"]);
  const art = target.addModule(0x7b64000000n, 0x20000, "libart.so", "/apex/com.android.art/lib64/libart.so");
  const artImpls: Record<string, NativeImpl> = {
    JNI_GetCreatedJavaVMs: () => 0,
    art_quick_invoke_stub: () => 0,
    art_quick_resolution_trampoline: () => 0,
    art_quick_to_interpreter_bridge: () => 0,
    art_jni_dlsym_lookup_stub: () => 0,
  };
  addExports(target, art, artImpls);
  target.addModule(0x7b65000000n, 0x10000, "boot.oat", "/system/framework/arm64/boot.oat");

  const sp = target.stackBase + BigInt(target.stackSize - 0x1000);
  target.threads.push(
    { id: pid + 8, name: "RenderThread", state: "waiting", pc: art.base + 0x1100n, sp: sp - 0x4000n, entry: art.base + 0x1100n },
    { id: pid + 18, name: "OkHttp Dispatcher", state: "running", pc: libssl.base + 0x1100n, sp: sp - 0x8000n, entry: libssl.base + 0x1100n },
  );
  target.javaState = buildAndroidJavaState(app.base);
  target.finalize();
  return target;
}

export function buildWindowsTarget(pid = 7320, spawned = false): LabTarget {
  const target = new LabTarget({
    pid,
    name: "crackme64.exe",
    identifier: "crackme64.exe",
    path: "C:\\Users\\lab\\Desktop\\crackme64.exe",
    ppid: 2201,
    platform: "windows",
    arch: "x64",
    osName: "Windows",
    osVersion: "11 24H2",
    osId: "windows",
    appName: "CrackMe 64",
    liveKind: "windows",
    heapBase: 0x1f0000n,
    heapSize: 0x40000,
    stackBase: 0x13f000n,
    stackSize: 0x21000,
  });
  target.hostname = "DESKTOP-FRIDALAB";
  target.suspended = spawned;

  const exe = target.addModule(0x140000000n, 0x20000, "crackme64.exe", "C:\\Users\\lab\\Desktop\\crackme64.exe");
  const exeImpls: Record<string, NativeImpl> = {
    main: () => 0,
    license_check: (call, args) => (call.target.memory.readCString(args[0]) === "FRD-2026-FRIDA-LAB!" ? 1 : 0),
    check_password: (call, args) => (call.target.memory.readCString(args[0]) === "s3cr3t-pass" ? 1 : 0),
    decrypt_secret: (call, args) => {
      if ((call.target.memory.readCString(args[0]) ?? "") !== "s3cr3t-pass") return 0;
      call.target.memory.write(args[1], encode(MAIN_STRINGS.flag + "\0"));
      return MAIN_STRINGS.flag.length;
    },
    verify_license: (call, args) => (call.target.memory.readCString(args[0]) === "FRD-2026-FRIDA-LAB!" ? 1 : 0),
    anti_debug_check: () => {
      target.addEventListener("anti_debug_check()", "main");
      return 0;
    },
  };
  addExports(target, exe, exeImpls);
  addStrings(target, exe.base + BigInt(RODATA_OFFSET), 0x200, {
    serial: MAIN_STRINGS.serial_key,
    password: MAIN_STRINGS.password,
    flag: MAIN_STRINGS.flag,
    path: "C:\\ProgramData\\FridaLab\\license.dat",
  });

  const k32 = target.addModule(0x7ffb00000000n, 0x1f000, "KERNEL32.dll", "C:\\Windows\\System32\\KERNEL32.dll");
  let winEnvPtr = 0n;
  const winExtra: Record<string, NativeImpl> = {
    GetEnvironmentStringsW: (call) => {
      if (!winEnvPtr) {
        const text = Object.entries(call.target.env).map(([k, v]) => `${k}=${v}`).join("\0") + "\0\0";
        const bytes = new Uint8Array(text.length * 2);
        for (let i = 0; i < text.length; i++) {
          bytes[i * 2] = text.charCodeAt(i) & 0xff;
          bytes[i * 2 + 1] = text.charCodeAt(i) >> 8;
        }
        winEnvPtr = call.target.memory.alloc(bytes.length, 2);
        call.target.memory.write(winEnvPtr, bytes);
      }
      return winEnvPtr;
    },
    FreeEnvironmentStringsW: () => 1,
  };
  addExports(target, k32, { ...WIN_IMPLS, ...winExtra });
  const ntdll = target.addModule(0x7ffa00000000n, 0x20000, "ntdll.dll", "C:\\Windows\\System32\\ntdll.dll");
  addExports(target, ntdll, {
    NtQueryInformationProcess: () => 0,
    NtSetInformationThread: () => 0,
    RtlGetVersion: () => 0,
    DbgBreakPoint: () => 0,
    LdrLoadDll: () => 0,
  });
  const crt = target.addModule(0x7ff900000000n, 0x1f000, "ucrtbase.dll", "C:\\Windows\\System32\\ucrtbase.dll");
  addExports(target, crt, LIBC_IMPLS, ["strcmp", "strlen", "memcmp", "memcpy", "memset", "malloc", "calloc", "free", "fopen", "fread", "fclose", "printf", "getenv"]);

  const sp = target.stackBase + BigInt(target.stackSize - 0x1000);
  target.threads.push({ id: pid + 4, name: "crackme-worker", state: "running", pc: exe.base + 0x1100n, sp: sp - 0x4000n, entry: exe.base + 0x1100n });
  target.finalize();
  return target;
}

export function buildIosTarget(pid = 5150, spawned = false): LabTarget {
  const target = new LabTarget({
    pid,
    name: "FridaLab",
    identifier: "com.fridalab.ios",
    path: "/private/var/containers/Bundle/Application/FridaLab.app/FridaLab",
    ppid: 1,
    platform: "darwin",
    arch: "arm64",
    osName: "iOS",
    osVersion: "18.2",
    osId: "ios",
    appName: "FridaLab",
    liveKind: "ios",
    heapBase: 0x104000000n,
    heapSize: 0x40000,
    stackBase: 0x16f000000n,
    stackSize: 0x21000,
  });
  target.hostname = "fridalab-iphone";
  target.suspended = spawned;

  const app = target.addModule(0x100000000n, 0x20000, "FridaLab", "/private/var/containers/Bundle/Application/FridaLab.app/FridaLab");
  const appImpls: Record<string, NativeImpl> = {
    main: () => 0,
    isJailbroken: () => {
      target.addEventListener("isJailbroken() -> 0", "main");
      return 0;
    },
    license_check: (call, args) => (call.target.memory.readCString(args[0]) === "FRD-2026-FRIDA-LAB!" ? 1 : 0),
    check_password: (call, args) => (call.target.memory.readCString(args[0]) === "s3cr3t-pass" ? 1 : 0),
    decrypt_secret: (call, args) => {
      if ((call.target.memory.readCString(args[0]) ?? "") !== "s3cr3t-pass") return 0;
      call.target.memory.write(args[1], encode(MAIN_STRINGS.flag + "\0"));
      return MAIN_STRINGS.flag.length;
    },
    ssl_verify_cert: (_call, args) => (Number(args[0] & 0xffffffffn) === 1 ? 1 : 0),
    NSLog: () => 0,
  };
  addExports(target, app, appImpls);
  addStrings(target, app.base + BigInt(RODATA_OFFSET), 0x200, {
    serial: MAIN_STRINGS.serial_key,
    password: MAIN_STRINGS.password,
    flag: MAIN_STRINGS.flag,
    url: "https://api.fridalab.example/ios/verify",
  });

  const objc = target.addModule(0x180000000n, 0x20000, "/usr/lib/libobjc.A.dylib", "/usr/lib/libobjc.A.dylib");
  addExports(target, objc, { objc_msgSend: () => 0, object_getClassName: () => 0, class_getName: () => 0, sel_registerName: () => 0 });
  const libsystem = target.addModule(0x180040000n, 0x20000, "/usr/lib/libSystem.B.dylib", "/usr/lib/libSystem.B.dylib");
  addExports(target, libsystem, LIBC_IMPLS, ["strcmp", "strlen", "memcmp", "memcpy", "memset", "malloc", "calloc", "free", "open", "read", "write", "close", "connect", "send", "recv", "ptrace", "sysctl", "getppid", "getenv", "fopen", "fread", "fclose"]);
  const libssl = target.addModule(0x180080000n, 0x18000, "/usr/lib/libssl.48.dylib", "/usr/lib/libssl.48.dylib");
  addExports(target, libssl, { ...SSL_IMPLS, SSLSetSessionOption: () => 1, SSL_get_verify_result: CRYPTO_IMPLS.SSL_get_verify_result });

  const sp = target.stackBase + BigInt(target.stackSize - 0x1000);
  target.threads.push({ id: pid + 6, name: "com.apple.network.connection", state: "waiting", pc: libssl.base + 0x1100n, sp: sp - 0x4000n, entry: libssl.base + 0x1100n });
  target.finalize();
  return target;
}

export function buildGenericTarget(pid: number, name: string, path: string, ppid = 1): LabTarget {
  const target = new LabTarget({
    pid,
    name,
    path,
    ppid,
    platform: "linux",
    arch: "x64",
    osName: "Ubuntu",
    osVersion: "24.04",
    osId: "ubuntu",
    liveKind: "generic",
    heapBase: 0x5555555a0000n,
    heapSize: 0x20000,
    stackBase: 0x7ffffffde000n,
    stackSize: 0x12000,
  });
  target.hostname = "fridalab-lab";
  target.live = false;
  const exe = target.addModule(0x555555554000n, 0x10000, name, path);
  target.addExport(exe, "main", () => 0);
  const libc = target.addModule(0x7ffff7a00000n, 0x20000, "libc.so.6", "/usr/lib/x86_64-linux-gnu/libc.so.6");
  addExports(target, libc, LIBC_IMPLS, ["strcmp", "strlen", "memcmp", "memcpy", "memset", "malloc", "calloc", "free", "open", "read", "write", "close", "connect", "send", "recv", "ptrace", "getppid", "getenv", "fopen", "fread", "fclose"]);
  target.finalize();
  return target;
}

// ---------------------------------------------------------------------------
// Java model for the simulated Android app (com.fridalab.securevault)
// ---------------------------------------------------------------------------

export interface JavaMethodDef {
  name: string;
  signature: string;
  returnType: string;
  argTypes: string[];
  isStatic?: boolean;
  implementation?: (...args: unknown[]) => unknown;
}

export interface JavaClassDef {
  name: string;
  superClass?: string;
  methods: JavaMethodDef[];
  fields?: Record<string, unknown>;
}

export interface JavaHookRecord {
  owner: string;
  fn: (...args: unknown[]) => unknown;
}

export type JavaBaseImpl = (
  target: LabTarget,
  self: Record<string, unknown> | undefined,
  className: string,
  methodName: string,
  args: unknown[],
) => { handled: boolean; value?: unknown };

export interface AndroidJavaState {
  classes: Map<string, JavaClassDef>;
  hooks: Map<string, JavaHookRecord[]>;
  objectCounters: Map<string, number>;
  baseImpl?: JavaBaseImpl;
  objectFactory?: (className: string, args: unknown[]) => Record<string, unknown>;
  classWrapperFactory?: (className: string) => unknown;
  staticFields?: Map<string, Record<string, { value: unknown }>>;
}

const ANDROID_JAVA_CLASSES: JavaClassDef[] = [
  {
    name: "com.fridalab.securevault.LicenseManager",
    methods: [
      {
        name: "checkLicense",
        signature: "checkLicense(java.lang.String): boolean",
        returnType: "boolean",
        argTypes: ["java.lang.String"],
        implementation: (_self: unknown, serial: unknown) => serial === "FRD-2026-FRIDA-LAB!",
      },
      {
        name: "verifySignature",
        signature: "verifySignature(java.lang.String): boolean",
        returnType: "boolean",
        argTypes: ["java.lang.String"],
        implementation: (_self: unknown, sig: unknown) => typeof sig === "string" && sig.startsWith("MEUCIQ"),
      },
      {
        name: "getInstance",
        signature: "getInstance(): com.fridalab.securevault.LicenseManager",
        returnType: "com.fridalab.securevault.LicenseManager",
        argTypes: [],
        isStatic: true,
        implementation: () => ({ __class: "com.fridalab.securevault.LicenseManager", __id: 1 }),
      },
      {
        name: "isPremium",
        signature: "isPremium(): boolean",
        returnType: "boolean",
        argTypes: [],
        implementation: () => false,
      },
    ],
  },
  {
    name: "com.android.org.conscrypt.TrustManagerImpl",
    methods: [
      {
        name: "checkTrustedRecursive",
        signature: "checkTrustedRecursive([Ljava.security.cert.X509Certificate; java.lang.String; boolean java.lang.String; java.util.List; java.util.List): java.util.List",
        returnType: "java.util.List",
        argTypes: ["[Ljava.security.cert.X509Certificate;", "java.lang.String", "boolean", "java.lang.String", "java.util.List"],
        implementation: () => null,
      },
      {
        name: "checkTrusted",
        signature: "checkTrusted([Ljava.security.cert.X509Certificate; java.lang.String; java.lang.String; java.lang.String; boolean): java.util.List",
        returnType: "java.util.List",
        argTypes: ["[Ljava.security.cert.X509Certificate;", "java.lang.String", "java.lang.String", "java.lang.String", "boolean"],
        implementation: () => [],
      },
    ],
  },
  {
    name: "javax.net.ssl.X509TrustManager",
    methods: [],
  },
  {
    name: "java.util.ArrayList",
    methods: [
      { name: "$init", signature: "$init(): void", returnType: "void", argTypes: [], implementation: () => undefined },
      { name: "add", signature: "add(java.lang.Object): boolean", returnType: "boolean", argTypes: ["java.lang.Object"], implementation: () => true },
      { name: "size", signature: "size(): int", returnType: "int", argTypes: [], implementation: () => 0 },
    ],
  },
  {
    name: "java.lang.String",
    methods: [
      { name: "equals", signature: "equals(java.lang.Object): boolean", returnType: "boolean", argTypes: ["java.lang.Object"], implementation: (self, other) => String(self) === String(other) },
      { name: "toString", signature: "toString(): java.lang.String", returnType: "java.lang.String", argTypes: [], implementation: (self) => String(self) },
    ],
  },
  {
    name: "java.lang.StringBuilder",
    methods: [
      { name: "$init", signature: "$init(): void", returnType: "void", argTypes: [], implementation: () => undefined },
      { name: "append", signature: "append(java.lang.String): java.lang.StringBuilder", returnType: "java.lang.StringBuilder", argTypes: ["java.lang.String"], implementation: (self, s) => String(self) + String(s) },
      { name: "toString", signature: "toString(): java.lang.String", returnType: "java.lang.String", argTypes: [], implementation: (self) => String(self) },
    ],
  },
  {
    name: "javax.net.ssl.SSLContext",
    methods: [
      {
        name: "getInstance",
        signature: "getInstance(java.lang.String): javax.net.ssl.SSLContext",
        returnType: "javax.net.ssl.SSLContext",
        argTypes: ["java.lang.String"],
        isStatic: true,
        implementation: () => ({ __class: "javax.net.ssl.SSLContext", __id: 2, protocol: "TLS" }),
      },
      {
        name: "init",
        signature: "init(javax.net.ssl.KeyManager[]; javax.net.ssl.TrustManager[]; java.security.SecureRandom): void",
        returnType: "void",
        argTypes: ["[Ljavax.net.ssl.KeyManager;", "[Ljavax.net.ssl.TrustManager;", "java.security.SecureRandom"],
        implementation: () => undefined,
      },
    ],
  },
  {
    name: "android.app.Activity",
    methods: [
      { name: "onCreate", signature: "onCreate(android.os.Bundle): void", returnType: "void", argTypes: ["android.os.Bundle"], implementation: () => undefined },
    ],
  },
  {
    name: "com.fridalab.securevault.MainActivity",
    superClass: "android.app.Activity",
    methods: [
      { name: "checkRoot", signature: "checkRoot(): boolean", returnType: "boolean", argTypes: [], isStatic: true, implementation: () => false },
    ],
  },
  {
    name: "android.app.ActivityThread",
    methods: [
      { name: "currentActivityThread", signature: "currentActivityThread(): android.app.ActivityThread", returnType: "android.app.ActivityThread", argTypes: [], isStatic: true },
      { name: "getApplication", signature: "getApplication(): android.app.Application", returnType: "android.app.Application", argTypes: [] },
      { name: "getApplicationContext", signature: "getApplicationContext(): android.content.Context", returnType: "android.content.Context", argTypes: [] },
      { name: "getFilesDir", signature: "getFilesDir(): java.io.File", returnType: "java.io.File", argTypes: [] },
      { name: "getSharedPreferences", signature: "getSharedPreferences(java.lang.String, int): android.content.SharedPreferences", returnType: "android.content.SharedPreferences", argTypes: ["java.lang.String", "int"] },
    ],
  },
  {
    name: "android.app.Application",
    superClass: "android.content.Context",
    methods: [],
  },
  {
    name: "android.content.Context",
    methods: [
      { name: "getFilesDir", signature: "getFilesDir(): java.io.File", returnType: "java.io.File", argTypes: [] },
      { name: "getSharedPreferences", signature: "getSharedPreferences(java.lang.String, int): android.content.SharedPreferences", returnType: "android.content.SharedPreferences", argTypes: ["java.lang.String", "int"] },
      { name: "getApplicationContext", signature: "getApplicationContext(): android.content.Context", returnType: "android.content.Context", argTypes: [] },
    ],
  },
  {
    name: "android.os.Build",
    fields: { TAGS: "release-keys", MODEL: "FridaLab Pixel", MANUFACTURER: "FridaLab", FINGERPRINT: "fridalab/securevault/securevault:15/AP4A/1:user/release-keys" },
    methods: [],
  },
  {
    name: "java.lang.Runtime",
    methods: [
      { name: "getRuntime", signature: "getRuntime(): java.lang.Runtime", returnType: "java.lang.Runtime", argTypes: [], isStatic: true },
      { name: "exec", signature: "exec(java.lang.String): java.lang.Process", returnType: "java.lang.Process", argTypes: ["java.lang.String"] },
    ],
  },
  {
    name: "java.lang.Process",
    methods: [],
  },
  {
    name: "java.lang.Object",
    methods: [
      { name: "getClass", signature: "getClass(): java.lang.Class", returnType: "java.lang.Class", argTypes: [] },
      { name: "toString", signature: "toString(): java.lang.String", returnType: "java.lang.String", argTypes: [] },
      { name: "equals", signature: "equals(java.lang.Object): boolean", returnType: "boolean", argTypes: ["java.lang.Object"] },
      { name: "hashCode", signature: "hashCode(): int", returnType: "int", argTypes: [] },
    ],
  },
  {
    name: "java.lang.Class",
    methods: [
      { name: "getName", signature: "getName(): java.lang.String", returnType: "java.lang.String", argTypes: [] },
    ],
  },
  {
    name: "java.util.Map",
    methods: [
      { name: "entrySet", signature: "entrySet(): java.util.Set", returnType: "java.util.Set", argTypes: [] },
      { name: "get", signature: "get(java.lang.Object): java.lang.Object", returnType: "java.lang.Object", argTypes: ["java.lang.Object"] },
      { name: "put", signature: "put(java.lang.Object, java.lang.Object): java.lang.Object", returnType: "java.lang.Object", argTypes: ["java.lang.Object", "java.lang.Object"] },
      { name: "size", signature: "size(): int", returnType: "int", argTypes: [] },
    ],
  },
  {
    name: "java.util.HashMap",
    superClass: "java.util.Map",
    methods: [
      { name: "$init", signature: "$init(): void", returnType: "void", argTypes: [] },
    ],
  },
  {
    name: "java.util.Set",
    methods: [
      { name: "iterator", signature: "iterator(): java.util.Iterator", returnType: "java.util.Iterator", argTypes: [] },
      { name: "size", signature: "size(): int", returnType: "int", argTypes: [] },
    ],
  },
  {
    name: "java.util.Iterator",
    methods: [
      { name: "hasNext", signature: "hasNext(): boolean", returnType: "boolean", argTypes: [] },
      { name: "next", signature: "next(): java.lang.Object", returnType: "java.lang.Object", argTypes: [] },
    ],
  },
  {
    name: "java.util.Map$Entry",
    methods: [
      { name: "getKey", signature: "getKey(): java.lang.Object", returnType: "java.lang.Object", argTypes: [] },
      { name: "getValue", signature: "getValue(): java.lang.Object", returnType: "java.lang.Object", argTypes: [] },
    ],
  },
  {
    name: "java.io.IOException",
    methods: [
      { name: "$init", signature: "$init(java.lang.String): void", returnType: "void", argTypes: ["java.lang.String"], implementation: (_self: unknown, msg: unknown) => { throw new Error(String(msg ?? "java.io.IOException")); } },
    ],
  },
  {
    name: "java.security.cert.X509Certificate",
    methods: [],
  },
  {
    name: "java.util.List",
    methods: [],
  },
  {
    name: "android.util.Log",
    methods: [
      { name: "d", signature: "d(java.lang.String, java.lang.String): int", returnType: "int", argTypes: ["java.lang.String", "java.lang.String"], isStatic: true, implementation: (_tag: unknown, msg: unknown) => String(msg).length },
      { name: "e", signature: "e(java.lang.String, java.lang.String): int", returnType: "int", argTypes: ["java.lang.String", "java.lang.String"], isStatic: true, implementation: () => 0 },
      { name: "i", signature: "i(java.lang.String, java.lang.String): int", returnType: "int", argTypes: ["java.lang.String", "java.lang.String"], isStatic: true, implementation: () => 0 },
    ],
  },
  {
    name: "android.os.Bundle",
    methods: [
      { name: "$init", signature: "$init(): void", returnType: "void", argTypes: [], implementation: () => undefined },
      { name: "getString", signature: "getString(java.lang.String): java.lang.String", returnType: "java.lang.String", argTypes: ["java.lang.String"], implementation: () => "" },
      { name: "putString", signature: "putString(java.lang.String, java.lang.String): void", returnType: "void", argTypes: ["java.lang.String", "java.lang.String"], implementation: () => undefined },
    ],
  },
  {
    name: "java.io.File",
    methods: [
      { name: "$init", signature: "$init(java.lang.String): void", returnType: "void", argTypes: ["java.lang.String"], implementation: () => undefined },
      { name: "exists", signature: "exists(): boolean", returnType: "boolean", argTypes: [] },
      { name: "getAbsolutePath", signature: "getAbsolutePath(): java.lang.String", returnType: "java.lang.String", argTypes: [] },
      { name: "getParent", signature: "getParent(): java.lang.String", returnType: "java.lang.String", argTypes: [] },
      { name: "getName", signature: "getName(): java.lang.String", returnType: "java.lang.String", argTypes: [] },
      { name: "listFiles", signature: "listFiles(): [Ljava.io.File;", returnType: "[Ljava.io.File;", argTypes: [] },
      { name: "toString", signature: "toString(): java.lang.String", returnType: "java.lang.String", argTypes: [] },
    ],
  },
  {
    name: "android.content.SharedPreferences",
    methods: [
      { name: "getString", signature: "getString(java.lang.String, java.lang.String): java.lang.String", returnType: "java.lang.String", argTypes: ["java.lang.String", "java.lang.String"], implementation: (_self: unknown, _k: unknown, def: unknown) => def ?? "" },
      { name: "getBoolean", signature: "getBoolean(java.lang.String, boolean): boolean", returnType: "boolean", argTypes: ["java.lang.String", "boolean"], implementation: (_self: unknown, _k: unknown, def: unknown) => Boolean(def) },
      { name: "edit", signature: "edit(): android.content.SharedPreferences$Editor", returnType: "android.content.SharedPreferences$Editor", argTypes: [], implementation: () => ({ __class: "android.content.SharedPreferences$Editor", __id: 3, putString: () => undefined, commit: () => true }) },
    ],
  },
];

export function buildAndroidJavaState(_appBase: bigint): AndroidJavaState {
  const classes = new Map<string, JavaClassDef>();
  const staticFields = new Map<string, Record<string, { value: unknown }>>();
  for (const cls of ANDROID_JAVA_CLASSES) {
    classes.set(cls.name, cls);
    if (cls.fields) {
      const fields: Record<string, { value: unknown }> = {};
      for (const [k, v] of Object.entries(cls.fields)) fields[k] = { value: v };
      staticFields.set(cls.name, fields);
    }
  }
  return { classes, hooks: new Map(), objectCounters: new Map(), staticFields };
}

// ---------------------------------------------------------------------------
// Process catalog and live engine
// ---------------------------------------------------------------------------

export interface ProcessSeed {
  pid: number;
  name: string;
  path: string;
  ppid?: number;
  kind?: "linux" | "android" | "windows" | "ios" | "generic";
}

const BACKGROUND_PROCESSES: ProcessSeed[] = [
  { pid: 1, name: "systemd", path: "/sbin/init" },
  { pid: 392, name: "systemd-journald", path: "/usr/lib/systemd/systemd-journald" },
  { pid: 544, name: "dbus-daemon", path: "/usr/bin/dbus-daemon", ppid: 1 },
  { pid: 612, name: "systemd-logind", path: "/usr/lib/systemd/systemd-logind", ppid: 1 },
  { pid: 682, name: "NetworkManager", path: "/usr/sbin/NetworkManager", ppid: 1 },
  { pid: 811, name: "sshd", path: "/usr/sbin/sshd", ppid: 1 },
  { pid: 902, name: "containerd", path: "/usr/bin/containerd", ppid: 1 },
  { pid: 1000, name: "fridalab-shell", path: "/usr/bin/bash", ppid: 811 },
  { pid: 1180, name: "gnome-shell", path: "/usr/bin/gnome-shell", ppid: 612 },
  { pid: 2201, name: "bash", path: "/usr/bin/bash", ppid: 811 },
];

export interface TargetSpec {
  pid: number;
  name: string;
  path: string;
  ppid: number;
  kind: "linux" | "android" | "windows" | "ios" | "generic";
}

export const LAB_APP_CATALOG = [
  { identifier: "fridalab-target", name: "Frida License Manager", pid: 1337 },
  { identifier: "com.fridalab.securevault", name: "Frida SecureVault", pid: 4242 },
  { identifier: "com.fridalab.ios", name: "FridaLab", pid: 5150 },
  { identifier: "crackme64.exe", name: "CrackMe 64", pid: 7320 },
];

export function buildTargetFromSpec(spec: TargetSpec, spawned = false): LabTarget {
  switch (spec.kind) {
    case "linux":
      return buildLinuxTarget(spec.pid, spawned);
    case "android":
      return buildAndroidTarget(spec.pid, spawned);
    case "windows":
      return buildWindowsTarget(spec.pid, spawned);
    case "ios":
      return buildIosTarget(spec.pid, spawned);
    default:
      return buildGenericTarget(spec.pid, spec.name, spec.path, spec.ppid);
  }
}

function allocAndWrite(target: LabTarget, data: number[] | Uint8Array): bigint {
  const addr = target.memory.alloc(data.length, 8);
  target.memory.write(addr, data);
  return addr;
}

export function tickTarget(target: LabTarget): void {
  if (!target.live || target.suspended) return;
  target.tickCount++;
  const n = target.tickCount;
  try {
    switch (target.liveKind) {
      case "linux":
        tickLinux(target, n);
        break;
      case "android":
        tickAndroid(target, n);
        break;
      case "windows":
        tickWindows(target, n);
        break;
      case "ios":
        tickIos(target, n);
        break;
      default:
        break;
    }
  } catch (err) {
    target.addEventListener(`tick error: ${String(err)}`, "engine");
  }
}

function tickLinux(target: LabTarget, n: number): void {
  const mem = target.memory;
  const mainTid = target.pid;
  if (n % 2 === 1) {
    const serial = mem.allocUtf8(MAIN_STRINGS.serial_default);
    const ok = target.callExport("fridalab-target", "license_check", [serial], { threadId: mainTid });
    const accepted = ok !== 0n;
    if (accepted && !target.licenseAccepted) {
      target.licenseAccepted = true;
      target.addEventListener("LICENSE ACCEPTED — license_check returned 1", "main");
    } else if (!accepted && target.licenseAccepted) {
      target.licenseAccepted = false;
      target.addEventListener("license rejected — license_check returned 0", "main");
    } else {
      target.addEventListener(`license_check("${MAIN_STRINGS.serial_default}") -> ${ok} (${accepted ? "accepted" : "rejected"})`, "main");
    }
    if (n % 6 === 1) {
      const serial2 = mem.allocUtf8("FRD-1337-0000-0000-0000");
      target.callExport("fridalab-target", "verify_serial", [serial2], { threadId: mainTid });
    }
  }
  if (n % 5 === 0) {
    const wrong = mem.allocUtf8(MAIN_STRINGS.wrong_password);
    target.callExport("fridalab-target", "check_password", [wrong], { threadId: mainTid });
  }
  if (n % 3 === 0) {
    const path = mem.allocUtf8(MAIN_STRINGS.license_path);
    const fd = target.callExport("libc.so.6", "open", [path, 0n], { threadId: target.pid + 1 });
    if (fd !== 0xffffffffffffffffn && fd >= 0n && fd < 1024n) {
      const buf = mem.alloc(64, 8);
      target.callExport("libc.so.6", "read", [fd, buf, 64n], { threadId: target.pid + 1 });
      target.callExport("libc.so.6", "close", [fd], { threadId: target.pid + 1 });
    }
  }
  if (n % 4 === 0) {
    const tid = target.pid + 2;
    const sockaddr = allocAndWrite(target, [0, 2, 0x01, 0xbb, 93, 184, 216, 34, 0, 0, 0, 0, 0, 0, 0, 0]);
    target.callExport("libc.so.6", "connect", [4n, sockaddr, 16n], { threadId: tid });
    const payload = encode(MAIN_STRINGS.http_post);
    const buf = allocAndWrite(target, payload);
    target.callExport("libc.so.6", "send", [4n, buf, BigInt(payload.length), 0n], { threadId: tid });
    const resp = mem.alloc(512, 8);
    target.callExport("libc.so.6", "recv", [4n, resp, 512n, 0n], { threadId: tid });
  }
  if (n % 6 === 0) {
    const tid = target.pid + 3;
    const input = allocAndWrite(target, encode("fridalab-data-01"));
    const output = mem.alloc(32, 8);
    const key = allocAndWrite(target, encode("FRIDA-LAB-KEY-01"));
    target.callExport("libcrypto.so.3", "AES_encrypt", [input, output, 16n, key], { threadId: tid });
    target.callExport("libcrypto.so.3", "EVP_EncryptInit_ex", [0n, 0n, 0n, key, 0n], { threadId: tid });
    target.callExport("fridalab-target", "generate_token", [output, 12n], { threadId: tid });
  }
  if (n % 8 === 0) {
    target.callExport("libc.so.6", "ptrace", [31n, 0n, 0n, 0n], { threadId: target.pid });
  }
}

function tickAndroid(target: LabTarget, n: number): void {
  const mem = target.memory;
  const mainTid = target.pid;
  if (n % 2 === 1) {
    const serial = mem.allocUtf8("FRD-0000-0000-0000-0000");
    const ok = target.callExport("libfridalab.so", "Java_com_fridalab_securevault_LicenseManager_nativeCheck", [0n, serial], { threadId: mainTid });
    // Also run the Java-level check so Java hooks see real calls.
    let javaOk = false;
    try {
      javaOk = Boolean(runJavaMethod(target, "com.fridalab.securevault.LicenseManager", "checkLicense", [MAIN_STRINGS.serial_default], mainTid));
    } catch (err) {
      target.addEventListener(`LicenseManager.checkLicense threw: ${String(err)}`, "main");
    }
    const accepted = ok !== 0n || javaOk;
    const hooked = Boolean((target.javaState as AndroidJavaState | undefined)?.hooks.get("com.fridalab.securevault.LicenseManager.checkLicense")?.length);
    if (accepted && !target.licenseAccepted) {
      target.licenseAccepted = true;
      target.addEventListener(`LICENSE ACCEPTED — LicenseManager.checkLicense allowed access${hooked ? " (Java hook bypass)" : ""}`, "main");
    } else if (!accepted && target.licenseAccepted) {
      target.licenseAccepted = false;
      target.addEventListener("license rejected — LicenseManager.checkLicense returned false", "main");
    } else if (hooked) {
      target.addEventListener("LicenseManager.checkLicense bypassed by Java hook -> true", "main");
    } else {
      target.addEventListener(`LicenseManager.checkLicense("${MAIN_STRINGS.serial_default}") -> false`, "main");
    }
  }
  if (n % 3 === 0) {
    const tid = target.pid + 18;
    let ok: unknown = null;
    try {
      ok = runJavaMethod(target, "com.android.org.conscrypt.TrustManagerImpl", "checkTrustedRecursive", [[], "api.securevault.example", false, "TLS", []], tid);
    } catch (err) {
      target.addEventListener(`TrustManagerImpl.checkTrustedRecursive threw: ${String(err)}`, "net");
    }
    const trusted = Array.isArray(ok)
      ? ok.length > 0
      : Boolean(ok && typeof ok === "object" && ((ok as { __class?: string }).__class === "java.util.ArrayList" || (ok as { __class?: string }).__class === "java.util.List"));
    const hooked = Boolean((target.javaState as AndroidJavaState | undefined)?.hooks.get("com.android.org.conscrypt.TrustManagerImpl.checkTrustedRecursive")?.length);
    target.addEventListener(
      `TrustManagerImpl.checkTrustedRecursive(api.securevault.example) -> ${trusted ? (hooked ? "trusted (pin bypassed)" : "trusted") : "certificate pin mismatch"}`,
      "net",
    );
    target.callExport("libssl.so", "SSL_get_verify_result", [0n], { threadId: tid });
  }
  if (n % 5 === 0) {
    const sig = mem.allocUtf8("MEUCIQDfFridaLabDemoSignature");
    target.callExport("libfridalab.so", "Java_com_fridalab_securevault_LicenseManager_nativeVerifySignature", [0n, sig], { threadId: mainTid });
  }
  if (n % 4 === 0) {
    try {
      runJavaMethod(target, "com.fridalab.securevault.MainActivity", "onCreate", [{ __class: "android.os.Bundle" }], mainTid);
    } catch (err) {
      target.addEventListener(`MainActivity.onCreate threw: ${String(err)}`, "main");
    }
  }
  if (n % 4 === 2) {
    try {
      runJavaMethod(target, "android.util.Log", "d", ["FridaLab", `license check #${n}`], mainTid);
    } catch (err) {
      target.addEventListener(`Log.d threw: ${String(err)}`, "main");
    }
  }
  if (n % 7 === 0) {
    try {
      const suFile = createJavaInstance(target, "java.io.File", ["/system/bin/su"], mainTid);
      const exists = Boolean(runJavaInstanceMethod(target, suFile, "java.io.File", "exists", [], mainTid));
      target.addEventListener(`File("/system/bin/su").exists() -> ${exists}${exists ? " (root detected)" : " (root check bypassed)"}`, "main");
    } catch (err) {
      target.addEventListener(`root check threw: ${String(err)}`, "main");
    }
  }
}

function tickWindows(target: LabTarget, n: number): void {
  const mem = target.memory;
  if (n % 2 === 1) {
    const serial = mem.allocUtf8(MAIN_STRINGS.serial_default);
    const ok = target.callExport("crackme64.exe", "license_check", [serial], { threadId: target.pid });
    const accepted = ok !== 0n;
    if (accepted && !target.licenseAccepted) {
      target.licenseAccepted = true;
      target.addEventListener("LICENSE ACCEPTED — license_check returned 1", "main");
    } else if (!accepted && target.licenseAccepted) {
      target.licenseAccepted = false;
      target.addEventListener("license rejected — license_check returned 0", "main");
    } else {
      target.addEventListener(`license_check("${MAIN_STRINGS.serial_default}") -> ${ok}`, "main");
    }
  }
  if (n % 4 === 0) {
    target.callExport("KERNEL32.dll", "IsDebuggerPresent", [], { threadId: target.pid });
  }
  if (n % 6 === 0) {
    target.callExport("crackme64.exe", "anti_debug_check", [], { threadId: target.pid });
  }
}

function tickIos(target: LabTarget, n: number): void {
  const mem = target.memory;
  if (n % 2 === 1) {
    target.callExport("FridaLab", "isJailbroken", [], { threadId: target.pid });
    const serial = mem.allocUtf8(MAIN_STRINGS.serial_default);
    const ok = target.callExport("FridaLab", "license_check", [serial], { threadId: target.pid });
    const accepted = ok !== 0n;
    if (accepted && !target.licenseAccepted) {
      target.licenseAccepted = true;
      target.addEventListener("LICENSE ACCEPTED — license_check returned 1", "main");
    } else if (!accepted && target.licenseAccepted) {
      target.licenseAccepted = false;
      target.addEventListener("license rejected — license_check returned 0", "main");
    }
  }
  if (n % 3 === 0) {
    target.callExport("FridaLab", "ssl_verify_cert", [0n, 0n], { threadId: target.pid + 6 });
  }
}

function findJavaHook(state: AndroidJavaState, className: string, methodName: string): { hook?: JavaHookRecord; declaringClass: string; method?: JavaMethodDef } {
  let current: string | undefined = className;
  const seen = new Set<string>();
  while (current && !seen.has(current)) {
    seen.add(current);
    const cls = state.classes.get(current);
    const method = cls?.methods.find((m) => m.name === methodName);
    const hooks = state.hooks.get(`${current}.${methodName}`);
    if (hooks && hooks.length > 0) {
      return { hook: hooks[hooks.length - 1], declaringClass: current, method };
    }
    if (!cls) break;
    current = cls.superClass;
  }
  return { declaringClass: className, method: state.classes.get(className)?.methods.find((m) => m.name === methodName) };
}

function resolveJavaMethod(state: AndroidJavaState, className: string, methodName: string): { declaringClass: string; method?: JavaMethodDef } {
  let current: string | undefined = className;
  const seen = new Set<string>();
  while (current && !seen.has(current)) {
    seen.add(current);
    const cls = state.classes.get(current);
    if (!cls) return { declaringClass: current };
    const method = cls.methods.find((m) => m.name === methodName);
    if (method) return { declaringClass: current, method };
    current = cls.superClass;
  }
  return { declaringClass: className };
}

function runJavaBase(
  target: LabTarget,
  state: AndroidJavaState,
  self: Record<string, unknown> | undefined,
  className: string,
  methodName: string,
  args: unknown[],
): unknown {
  if (state.baseImpl) {
    const res = state.baseImpl(target, self, className, methodName, args);
    if (res.handled) return res.value;
  }
  const resolved = resolveJavaMethod(state, className, methodName);
  const method = resolved.method;
  if (method) {
    if (method.isStatic) {
      return method.implementation ? method.implementation(...args) : defaultValue(method.returnType);
    }
    if (method.implementation) return method.implementation(self, ...args);
    if (method.returnType === "void") return undefined;
    return defaultValue(method.returnType);
  }
  // Constructor name used as a method; object creation is handled by the bridge.
  if (methodName === "$init" || methodName === "$new") return self;
  throw new Error(`java.lang.NoSuchMethodError: ${className}.${methodName}`);
}

/** Create a simulated Java object through the bridge's object factory when present. */
export function createJavaInstance(
  target: LabTarget,
  className: string,
  args: unknown[] = [],
  threadId: number = target.pid,
): Record<string, unknown> {
  const state = target.javaState as AndroidJavaState | undefined;
  if (!state) throw new Error("Java runtime is not available in this process");
  const self = state.objectFactory ? state.objectFactory(className, args) : makeJavaSelf(state, className, threadId);
  Object.defineProperty(self, "__threadId", { value: threadId, writable: true, configurable: true, enumerable: false });
  return self;
}

/** Invoke an instance method on an existing simulated Java object, honouring hooks. */
export function runJavaInstanceMethod(
  target: LabTarget,
  self: Record<string, unknown>,
  className: string,
  methodName: string,
  args: unknown[] = [],
  threadId?: number,
): unknown {
  const state = target.javaState as AndroidJavaState | undefined;
  if (!state) throw new Error("Java runtime is not available in this process");
  const tid = threadId ?? (self.__threadId as number | undefined) ?? target.pid;
  const info = findJavaHook(state, className, methodName);
  if (info.hook) {
    const previous = self.__threadId;
    self.__threadId = tid;
    try {
      return info.hook.fn.apply(self, args);
    } finally {
      self.__threadId = previous;
    }
  }
  Object.defineProperty(self, "__threadId", { value: tid, writable: true, configurable: true, enumerable: false });
  return runJavaBase(target, state, self, info.declaringClass, methodName, args);
}

/** Run a method's base implementation, bypassing any Java hooks (used by `this.method()`). */
export function runJavaBaseMethod(
  target: LabTarget,
  self: Record<string, unknown> | undefined,
  className: string,
  methodName: string,
  args: unknown[] = [],
): unknown {
  const state = target.javaState as AndroidJavaState | undefined;
  if (!state) throw new Error("Java runtime is not available in this process");
  return runJavaBase(target, state, self, className, methodName, args);
}

/** Call a simulated Java method by class name. The Java bridge registers hooks here. */
export function runJavaMethod(
  target: LabTarget,
  className: string,
  methodName: string,
  args: unknown[],
  threadId: number = target.pid,
): unknown {
  const state = target.javaState as AndroidJavaState | undefined;
  if (!state) return undefined;
  const cls = state.classes.get(className);
  if (!cls) {
    throw new Error(`java.lang.ClassNotFoundException: ${className}`);
  }
  const info = findJavaHook(state, className, methodName);
  const resolved = info.method ?? resolveJavaMethod(state, className, methodName).method;
  const isStatic = resolved?.isStatic ?? false;
  if (info.hook) {
    if (isStatic) {
      const wrapper = state.classWrapperFactory ? state.classWrapperFactory(info.declaringClass) : makeJavaSelf(state, info.declaringClass, threadId);
      return info.hook.fn.apply(wrapper, args);
    }
    const self = createJavaInstance(target, className, [], threadId);
    return info.hook.fn.apply(self, args);
  }
  if (isStatic) {
    return runJavaBase(target, state, undefined, info.declaringClass, methodName, args);
  }
  const self = createJavaInstance(target, className, [], threadId);
  try {
    return runJavaBase(target, state, self, info.declaringClass, methodName, args);
  } catch (err) {
    if (String(err).includes("NoSuchMethodError")) throw err;
    throw err;
  }
}

/** Default JS object with base methods for classes that do not use the richer bridge. */
function makeJavaSelf(state: AndroidJavaState, className: string, threadId: number): Record<string, unknown> {
  const self: Record<string, unknown> = { __class: className, __id: 1, __threadId: threadId };
  let current = className;
  const seen = new Set<string>();
  while (current && !seen.has(current)) {
    seen.add(current);
    const cls = state.classes.get(current);
    if (!cls) break;
    for (const m of cls.methods) {
      if (m.isStatic || m.name === "$init") continue;
      if (self[m.name] !== undefined) continue;
      self[m.name] = (...args: unknown[]) => {
        if (m.implementation) return m.implementation(self, ...args);
        if (m.returnType === "void") return undefined;
        return defaultValue(m.returnType);
      };
    }
    current = cls.superClass ?? "";
  }
  return self;
}

function defaultValue(type: string): unknown {
  if (type === "boolean") return false;
  if (type === "int" || type === "long" || type === "short" || type === "byte") return 0;
  if (type === "void") return undefined;
  return null;
}

export class LabEngine {
  targets = new Map<number, LabTarget>();
  sessions = new Set<LabSessionLike>();
  private timers = new Map<number, ReturnType<typeof setInterval>>();
  private nextPid = 9000;
  tickMs = 600;
  autoStart: boolean;

  constructor(autoStart = true) {
    this.autoStart = autoStart;
    this.seed();
  }

  /** Start live timers for every running simulated target. */
  start(): void {
    for (const target of this.targets.values()) {
      if (target.live && target.running) this.startTimer(target);
    }
  }

  private seed(): void {
    const specs: TargetSpec[] = [
      ...BACKGROUND_PROCESSES.map((p) => ({ pid: p.pid, name: p.name, path: p.path, ppid: p.ppid ?? 1, kind: "generic" as const })),
      { pid: 1337, name: "fridalab-target", path: "/opt/fridalab/fridalab-target", ppid: 1, kind: "linux" },
      { pid: 4242, name: "com.fridalab.securevault", path: "/data/app/~~FridaLab/com.fridalab.securevault-1/base.apk", ppid: 612, kind: "android" },
      { pid: 5150, name: "FridaLab", path: "/private/var/containers/Bundle/Application/FridaLab.app/FridaLab", ppid: 1, kind: "ios" },
      { pid: 7320, name: "crackme64.exe", path: "C:\\Users\\lab\\Desktop\\crackme64.exe", ppid: 2201, kind: "windows" },
    ];
    for (const spec of specs) {
      const t = buildTargetFromSpec(spec);
      t.running = t.live;
      this.targets.set(t.pid, t);
      if (this.autoStart && t.live) this.startTimer(t);
    }
    if (this.autoStart && this.targets.get(4242)) {
      // Give the shell a realistic PPID relationship: the Android app is launched by logind.
      this.targets.get(4242)!.prev = undefined;
    }
  }

  private startTimer(target: LabTarget): void {
    if (this.timers.has(target.pid)) return;
    const timer = setInterval(() => tickTarget(target), this.tickMs);
    this.timers.set(target.pid, timer);
  }

  private stopTimer(pid: number): void {
    const timer = this.timers.get(pid);
    if (timer !== undefined) {
      clearInterval(timer);
      this.timers.delete(pid);
    }
  }

  get(pid: number): LabTarget | undefined {
    return this.targets.get(pid);
  }

  list(): LabTarget[] {
    return [...this.targets.values()].sort((a, b) => a.pid - b.pid);
  }

  listApplications(): Array<{ identifier: string; name: string; pid: number; parameters: Record<string, unknown> }> {
    return LAB_APP_CATALOG.map((a) => {
      const target = this.targets.get(a.pid);
      return {
        identifier: a.identifier,
        name: a.name,
        pid: target ? target.pid : 0,
        parameters: { icons: [] },
      };
    });
  }

  spawn(program: string): number {
    const normalized = program.trim().replace(/\\/g, "/");
    const lower = normalized.toLowerCase();
    const pid = this.nextPid++;
    let spec: TargetSpec | null = null;
    if (lower === "fridalab-target" || lower.endsWith("/fridalab-target") || lower.endsWith("fridalab-target.exe")) {
      spec = { pid, name: "fridalab-target", path: "/opt/fridalab/fridalab-target", ppid: 1, kind: "linux" };
    } else if (lower === "com.fridalab.securevault") {
      spec = { pid, name: "com.fridalab.securevault", path: "/data/app/~~FridaLab/com.fridalab.securevault-1/base.apk", ppid: 612, kind: "android" };
    } else if (lower === "com.fridalab.ios" || lower === "fridalab" || lower === "fridalab.app/fridalab") {
      spec = { pid, name: "FridaLab", path: "/private/var/containers/Bundle/Application/FridaLab.app/FridaLab", ppid: 1, kind: "ios" };
    } else   if (lower === "crackme64.exe" || lower.endsWith("/crackme64.exe") || lower.endsWith(".exe")) {
      spec = { pid, name: "crackme64.exe", path: "C:\\Users\\lab\\Desktop\\crackme64.exe", ppid: 2201, kind: "windows" };
    }
    if (!spec) {
      throw new Error(`unable to find process '${program}'`);
    }
    const target = buildTargetFromSpec(spec, true);
    target.running = false;
    this.targets.set(pid, target);
    return pid;
  }

  resume(pid: number): void {
    const target = this.targets.get(pid);
    if (!target) throw new Error(`unable to find process with pid ${pid}`);
    target.suspended = false;
    target.running = true;
    if (target.live) this.startTimer(target);
  }

  kill(pid: number): void {
    const target = this.targets.get(pid);
    if (!target) throw new Error(`unable to find process with pid ${pid}`);
    this.stopTimer(pid);
    target.running = false;
    this.targets.delete(pid);
    for (const session of [...this.sessions]) {
      if (session.pid === pid) session.notifyProcessTerminated();
    }
  }

  attachSession(session: LabSessionLike): void {
    this.sessions.add(session);
  }

  detachSession(session: LabSessionLike): void {
    this.sessions.delete(session);
  }

  setTickingEnabled(enabled: boolean): void {
    for (const target of this.targets.values()) {
      if (!target.live) continue;
      if (enabled && target.running) this.startTimer(target);
      else this.stopTimer(target.pid);
    }
  }

  dispose(): void {
    for (const pid of [...this.timers.keys()]) this.stopTimer(pid);
  }
}

export interface LabSessionLike {
  pid: number;
  notifyProcessTerminated(): void;
}

let engineSingleton: LabEngine | null = null;

export function getLabEngine(): LabEngine {
  if (!engineSingleton) engineSingleton = new LabEngine();
  return engineSingleton;
}

export function resetLabEngineForTests(): void {
  if (engineSingleton) engineSingleton.dispose();
  engineSingleton = null;
}
