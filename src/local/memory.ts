// Sparse, page-backed virtual memory for the Browser Lab's simulated targets.
// Only pages that contain data are allocated; reads of mapped-but-untouched
// pages return zeros, like a freshly mapped anonymous region.

export const PAGE_SIZE = 4096;

export type Protection = "---" | "r--" | "rw-" | "r-x" | "rwx" | "r--" | string;

export interface MemoryRegion {
  base: bigint;
  size: number;
  protection: string;
  file?: { path: string; offset: number };
}

export interface AddRegionOptions {
  file?: { path: string; offset: number };
}

function toBig(v: bigint | number): bigint {
  return typeof v === "bigint" ? v : BigInt(Math.trunc(v));
}

export function hex(v: bigint): string {
  return "0x" + v.toString(16);
}

export class SparseMemory {
  readonly pages = new Map<bigint, Uint8Array>();
  readonly regions: MemoryRegion[] = [];
  readonly allocBase: bigint;
  readonly allocSize: number;
  private allocCursor: bigint;

  constructor(allocBase: bigint = 0x5555555a0000n, allocSize: number = 0x40000) {
    this.allocBase = allocBase;
    this.allocSize = allocSize;
    this.allocCursor = allocBase;
  }

  addRegion(base: bigint | number, size: number, protection: string, opts: AddRegionOptions = {}): MemoryRegion {
    const b = toBig(base);
    const region: MemoryRegion = { base: b, size, protection, file: opts.file };
    this.regions.push(region);
    this.regions.sort((a, b2) => (a.base < b2.base ? -1 : a.base > b2.base ? 1 : 0));
    return region;
  }

  regionAt(addr: bigint | number): MemoryRegion | undefined {
    const a = toBig(addr);
    // Linear scan is fine: targets have a few dozen regions.
    for (const r of this.regions) {
      if (a >= r.base && a < r.base + BigInt(r.size)) return r;
    }
    return undefined;
  }

  private pageFor(addr: bigint, readable: boolean): MemoryRegion | undefined {
    const a = addr - (addr % BigInt(PAGE_SIZE));
    const r = this.regionAt(a);
    if (!r) return undefined;
    if (readable) {
      if (r.protection.length < 3 || r.protection[0] !== "r") return undefined;
    } else {
      if (r.protection.length < 3 || r.protection[1] !== "w") return undefined;
    }
    return r;
  }

  private assertRange(addr: bigint, size: number, readable: boolean): void {
    if (size === 0) return;
    let cur = addr;
    let remaining = size;
    while (remaining > 0) {
      const pageOff = Number(cur % BigInt(PAGE_SIZE));
      const chunk = Math.min(remaining, PAGE_SIZE - pageOff);
      if (!this.pageFor(cur, readable)) {
        throw new Error(`access violation accessing ${hex(addr)}`);
      }
      cur += BigInt(chunk);
      remaining -= chunk;
    }
  }

  ensurePage(pageAddr: bigint): Uint8Array {
    let page = this.pages.get(pageAddr);
    if (!page) {
      page = new Uint8Array(PAGE_SIZE);
      this.pages.set(pageAddr, page);
    }
    return page;
  }

  isMapped(addr: bigint | number, size = 1): boolean {
    const a = toBig(addr);
    if (size <= 0) return !!this.regionAt(a);
    const r = this.regionAt(a);
    return !!r && a + BigInt(size) <= r.base + BigInt(r.size);
  }

  read(addr: bigint | number, size: number): Uint8Array {
    const a = toBig(addr);
    if (size < 0) throw new Error("invalid read size");
    this.assertRange(a, size, true);
    const out = new Uint8Array(size);
    let cur = a;
    let off = 0;
    let remaining = size;
    while (remaining > 0) {
      const pageAddr = cur - (cur % BigInt(PAGE_SIZE));
      const inPage = Number(cur - pageAddr);
      const chunk = Math.min(remaining, PAGE_SIZE - inPage);
      const page = this.pages.get(pageAddr);
      if (page) out.set(page.subarray(inPage, inPage + chunk), off);
      cur += BigInt(chunk);
      off += chunk;
      remaining -= chunk;
    }
    return out;
  }

  write(addr: bigint | number, data: Uint8Array | number[], force = false): void {
    const a = toBig(addr);
    const bytes = data instanceof Uint8Array ? data : Uint8Array.from(data);
    if (!force) this.assertRange(a, bytes.length, false);
    let cur = a;
    let off = 0;
    let remaining = bytes.length;
    while (remaining > 0) {
      const pageAddr = cur - (cur % BigInt(PAGE_SIZE));
      const inPage = Number(cur - pageAddr);
      const chunk = Math.min(remaining, PAGE_SIZE - inPage);
      const page = this.ensurePage(pageAddr);
      page.set(bytes.subarray(off, off + chunk), inPage);
      cur += BigInt(chunk);
      off += chunk;
      remaining -= chunk;
    }
  }

  /** Write data without any permission checks; used while setting up a target. */
  poke(addr: bigint | number, data: Uint8Array | number[]): void {
    this.write(addr, data, true);
  }

  pokeString(addr: bigint | number, text: string): number {
    const bytes = new TextEncoder().encode(text);
    this.poke(addr, bytes);
    this.poke(addr, new Uint8Array([0]));
    return bytes.length;
  }

  nullTerminate(addr: bigint | number): void {
    this.poke(addr, new Uint8Array([0]));
  }

  readCString(addr: bigint | number, maxSize?: number): string | null {
    const a = toBig(addr);
    if (a === 0n) return null;
    const limit = maxSize ?? 4096;
    const bytes: number[] = [];
    for (let i = 0; i < limit; i++) {
      let b: number;
      try {
        b = this.read(a + BigInt(i), 1)[0];
      } catch {
        return null;
      }
      if (b === 0) break;
      bytes.push(b);
    }
    return new TextDecoder("utf-8", { fatal: false }).decode(Uint8Array.from(bytes));
  }

  readUtf16String(addr: bigint | number, maxChars = 2048): string | null {
    const a = toBig(addr);
    if (a === 0n) return null;
    const units: number[] = [];
    for (let i = 0; i < maxChars; i++) {
      let lo: number;
      let hi: number;
      try {
        lo = this.read(a + BigInt(i * 2), 1)[0];
        hi = this.read(a + BigInt(i * 2 + 1), 1)[0];
      } catch {
        return null;
      }
      const u = lo | (hi << 8);
      if (u === 0) break;
      units.push(u);
    }
    return String.fromCharCode(...units);
  }

  alloc(size: number, alignment = 16): bigint {
    if (size < 0) throw new Error("invalid allocation size");
    const align = BigInt(alignment);
    let cur = this.allocCursor;
    const rem = cur % align;
    if (rem !== 0n) cur += align - rem;
    const end = cur + BigInt(size);
    if (end > this.allocBase + BigInt(this.allocSize)) {
      throw new Error("out of memory");
    }
    this.allocCursor = end;
    return cur;
  }

  allocUtf8(text: string): bigint {
    const bytes = new TextEncoder().encode(text);
    const addr = this.alloc(bytes.length + 1, 1);
    this.write(addr, bytes);
    this.write(addr + BigInt(bytes.length), [0]);
    return addr;
  }

  allocUtf16(text: string): bigint {
    const bytes = new Uint8Array((text.length + 1) * 2);
    for (let i = 0; i < text.length; i++) {
      const u = text.charCodeAt(i);
      bytes[i * 2] = u & 0xff;
      bytes[i * 2 + 1] = (u >> 8) & 0xff;
    }
    const addr = this.alloc(bytes.length, 2);
    this.write(addr, bytes);
    return addr;
  }

  findBytes(needle: Uint8Array, start = this.allocBase): bigint | null {
    // Used to locate generated rodata strings; scans mapped pages only.
    for (const [pageAddr, page] of this.pages) {
      if (pageAddr < start) continue;
      outer: for (let i = 0; i <= page.length - needle.length; i++) {
        for (let j = 0; j < needle.length; j++) {
          if (page[i + j] !== needle[j]) continue outer;
        }
        return pageAddr + BigInt(i);
      }
    }
    return null;
  }
}
