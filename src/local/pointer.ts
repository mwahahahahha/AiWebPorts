// Frida-compatible NativePointer / UInt64 / Int64 for the Browser Lab.
import { SparseMemory, hex } from "./memory";

export type PointerLike = NativePointer | bigint | number | string;

const U64_MASK = 0xffffffffffffffffn;

export function normalizeBigInt(value: PointerLike | null | undefined): bigint {
  if (value === null || value === undefined) return 0n;
  if (typeof value === "bigint") return value & U64_MASK;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return 0n;
    return BigInt(Math.trunc(value)) & U64_MASK;
  }
  if (typeof value === "string") {
    const s = value.trim();
    if (s === "") return 0n;
    try {
      return BigInt(s) & U64_MASK;
    } catch {
      // Frida accepts decimal strings too; BigInt handles both. Fall back to 0.
      return 0n;
    }
  }
  if (value instanceof NativePointer) return value.value & U64_MASK;
  return 0n;
}

export function toSigned64(v: bigint): bigint {
  return BigInt.asIntN(64, v);
}

export class UInt64 {
  readonly value: bigint;
  constructor(v: bigint | number | string) {
    this.value = normalizeBigInt(v);
  }
  toString(radix = 10): string {
    return this.value.toString(radix);
  }
  toJSON(): string {
    return this.toString(10);
  }
  toNumber(): number {
    return Number(this.value);
  }
  valueOf(): bigint {
    return this.value;
  }
  equals(other: UInt64 | bigint | number): boolean {
    return this.value === normalizeBigInt(other as PointerLike);
  }
  compare(other: UInt64 | bigint | number): number {
    const o = normalizeBigInt(other as PointerLike);
    return this.value < o ? -1 : this.value > o ? 1 : 0;
  }
  add(other: UInt64 | bigint | number): UInt64 {
    return new UInt64(this.value + normalizeBigInt(other as PointerLike));
  }
  sub(other: UInt64 | bigint | number): UInt64 {
    return new UInt64(this.value - normalizeBigInt(other as PointerLike));
  }
}

export class Int64 {
  readonly value: bigint;
  constructor(v: bigint | number | string | UInt64) {
    const raw = v instanceof UInt64 ? v.value : normalizeBigInt(v as PointerLike);
    this.value = toSigned64(raw);
  }
  toString(radix = 10): string {
    return this.value.toString(radix);
  }
  toJSON(): string {
    return this.toString(10);
  }
  toNumber(): number {
    return Number(this.value);
  }
  valueOf(): bigint {
    return this.value;
  }
}

export class NativePointer {
  readonly value: bigint;
  readonly memory: SparseMemory;

  constructor(value: PointerLike | null | undefined, memory: SparseMemory) {
    this.value = normalizeBigInt(value);
    this.memory = memory;
  }

  private p(v: PointerLike): NativePointer {
    return new NativePointer(v, this.memory);
  }

  add(v: PointerLike): NativePointer {
    return this.p((this.value + normalizeBigInt(v)) & U64_MASK);
  }
  sub(v: PointerLike): NativePointer {
    return this.p((this.value - normalizeBigInt(v)) & U64_MASK);
  }
  and(v: PointerLike): NativePointer {
    return this.p(this.value & normalizeBigInt(v));
  }
  or(v: PointerLike): NativePointer {
    return this.p(this.value | normalizeBigInt(v));
  }
  xor(v: PointerLike): NativePointer {
    return this.p(this.value ^ normalizeBigInt(v));
  }
  shr(n: PointerLike): NativePointer {
    return this.p(this.value >> BigInt(normalizeBigInt(n)));
  }
  shl(n: PointerLike): NativePointer {
    return this.p((this.value << BigInt(normalizeBigInt(n))) & U64_MASK);
  }
  not(): NativePointer {
    return this.p(~this.value & U64_MASK);
  }
  isNull(): boolean {
    return this.value === 0n;
  }
  equals(other: PointerLike | null | undefined): boolean {
    return this.value === normalizeBigInt(other);
  }
  compare(other: PointerLike): number {
    const o = normalizeBigInt(other);
    return this.value < o ? -1 : this.value > o ? 1 : 0;
  }
  toInt32(): number {
    return Number(BigInt.asIntN(32, this.value));
  }
  toUInt32(): number {
    return Number(BigInt.asUintN(32, this.value));
  }
  toString(radix = 16): string {
    if (radix === 16) return hex(this.value);
    if (radix === 10) return this.value.toString(10);
    return this.value.toString(radix);
  }
  toJSON(): string {
    return this.toString(16);
  }
  valueOf(): string {
    return this.toString(16);
  }
  toMatchPattern(): string {
    return this.value.toString(16).padStart(16, "0");
  }

  private bytes(n: number): Uint8Array {
    return this.memory.read(this.value, n);
  }
  private writeBytes(data: Uint8Array | number[]): this {
    this.memory.write(this.value, data);
    return this;
  }

  readPointer(): NativePointer {
    return this.p(this.readU64Value());
  }
  writePointer(v: PointerLike): this {
    return this.writeU64Value(normalizeBigInt(v));
  }

  private readU64Value(): bigint {
    const b = this.bytes(8);
    let v = 0n;
    for (let i = 7; i >= 0; i--) v = (v << 8n) | BigInt(b[i]);
    return v;
  }
  private writeU64Value(v: bigint): this {
    const b = new Uint8Array(8);
    let x = v & U64_MASK;
    for (let i = 0; i < 8; i++) {
      b[i] = Number(x & 0xffn);
      x >>= 8n;
    }
    this.memory.write(this.value, b);
    return this;
  }

  readS8(): number {
    return (this.bytes(1)[0] << 24) >> 24;
  }
  readU8(): number {
    return this.bytes(1)[0];
  }
  readS16(): number {
    const b = this.bytes(2);
    return ((b[0] | (b[1] << 8)) << 16) >> 16;
  }
  readU16(): number {
    const b = this.bytes(2);
    return b[0] | (b[1] << 8);
  }
  readS32(): number {
    const b = this.bytes(4);
    return b[0] | (b[1] << 8) | (b[2] << 16) | (b[3] << 24);
  }
  readU32(): number {
    const b = this.bytes(4);
    return (b[0] | (b[1] << 8) | (b[2] << 16) | (b[3] << 24)) >>> 0;
  }
  readShort(): number {
    return this.readS16();
  }
  readUShort(): number {
    return this.readU16();
  }
  readInt(): number {
    return this.readS32();
  }
  readUInt(): number {
    return this.readU32();
  }
  readLong(): number {
    return Number(this.readS64().valueOf());
  }
  readULong(): number {
    return Number(this.readU64().valueOf());
  }
  readS64(): Int64 {
    return new Int64(this.readU64Value());
  }
  readU64(): UInt64 {
    return new UInt64(this.readU64Value());
  }
  readFloat(): number {
    const b = this.bytes(4);
    return new DataView(b.buffer, b.byteOffset, 4).getFloat32(0, true);
  }
  readDouble(): number {
    const b = this.bytes(8);
    return new DataView(b.buffer, b.byteOffset, 8).getFloat64(0, true);
  }
  readByteArray(length: number): ArrayBuffer | null {
    const out = this.bytes(length);
    return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer;
  }
  readVolatile(length: number): ArrayBuffer | null {
    return this.readByteArray(length);
  }
  readCString(size?: number): string | null {
    return this.memory.readCString(this.value, size);
  }
  readUtf8String(size?: number): string | null {
    return this.memory.readCString(this.value, size);
  }
  readAnsiString(size?: number): string | null {
    return this.memory.readCString(this.value, size);
  }
  readUtf16String(length?: number): string | null {
    return this.memory.readUtf16String(this.value, length);
  }

  writeS8(v: number): this {
    return this.writeBytes([v & 0xff]);
  }
  writeU8(v: number): this {
    return this.writeBytes([v & 0xff]);
  }
  writeS16(v: number): this {
    return this.writeBytes([v & 0xff, (v >> 8) & 0xff]);
  }
  writeU16(v: number): this {
    return this.writeBytes([v & 0xff, (v >>> 8) & 0xff]);
  }
  writeShort(v: number): this {
    return this.writeS16(v);
  }
  writeUShort(v: number): this {
    return this.writeU16(v);
  }
  writeS32(v: number): this {
    const b = new Uint8Array(4);
    new DataView(b.buffer).setInt32(0, v, true);
    return this.writeBytes(b);
  }
  writeU32(v: number): this {
    const b = new Uint8Array(4);
    new DataView(b.buffer).setUint32(0, v >>> 0, true);
    return this.writeBytes(b);
  }
  writeInt(v: number): this {
    return this.writeS32(v);
  }
  writeUInt(v: number): this {
    return this.writeU32(v);
  }
  writeS64(v: bigint | number | UInt64): this {
    return this.writeU64Value(v instanceof UInt64 ? v.value : normalizeBigInt(v as PointerLike));
  }
  writeU64(v: bigint | number | UInt64): this {
    return this.writeS64(v);
  }
  writeLong(v: number): this {
    return this.writeS64(BigInt(Math.trunc(v)));
  }
  writeULong(v: number): this {
    return this.writeU64(BigInt(Math.trunc(v)));
  }
  writeFloat(v: number): this {
    const b = new Uint8Array(4);
    new DataView(b.buffer).setFloat32(0, v, true);
    return this.writeBytes(b);
  }
  writeDouble(v: number): this {
    const b = new Uint8Array(8);
    new DataView(b.buffer).setFloat64(0, v, true);
    return this.writeBytes(b);
  }
  writeByteArray(bytes: ArrayBuffer | ArrayBufferView | number[]): this {
    const data =
      bytes instanceof ArrayBuffer
        ? new Uint8Array(bytes)
        : ArrayBuffer.isView(bytes)
          ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
          : Uint8Array.from(bytes);
    return this.writeBytes(data);
  }
  writeUtf8String(text: string): number {
    const bytes = new TextEncoder().encode(text);
    this.writeBytes(bytes);
    this.writeBytes([0]);
    return bytes.length + 1;
  }
  writeAnsiString(text: string): number {
    const bytes = new Uint8Array(text.length + 1);
    for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i) & 0xff;
    this.writeBytes(bytes);
    return bytes.length;
  }
  writeUtf16String(text: string): number {
    const bytes = new Uint8Array((text.length + 1) * 2);
    for (let i = 0; i < text.length; i++) {
      const u = text.charCodeAt(i);
      bytes[i * 2] = u & 0xff;
      bytes[i * 2 + 1] = u >> 8;
    }
    this.writeBytes(bytes);
    return bytes.length;
  }
}
