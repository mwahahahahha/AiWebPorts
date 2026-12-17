// Code bytes and decoded instruction tables for virtual modules.
import {
  LAB_INSTRUCTIONS,
  LAB_INSTRUCTION_BYTES,
} from "./labTarget.generated";

export type LabArch = "x64" | "arm64" | "arm" | "ia32";

export interface RawInsn {
  size: number;
  bytes: number[];
  mnemonic: string;
  opStr: string;
}

function bytesFromHex(parts: string[]): number[] {
  return parts.map((s) => parseInt(s, 16));
}

export const LAB_COMPILED_INSNS = LAB_INSTRUCTIONS.map((ins, i) => ({
  offset: ins.o,
  size: bytesFromHex(LAB_INSTRUCTION_BYTES[i]).length,
  bytes: bytesFromHex(LAB_INSTRUCTION_BYTES[i]),
  mnemonic: ins.m,
  opStr: ins.ops,
}));

export function findCompiledInsn(relOffset: number): (typeof LAB_COMPILED_INSNS)[number] | null {
  let lo = 0;
  let hi = LAB_COMPILED_INSNS.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const v = LAB_COMPILED_INSNS[mid].offset;
    if (v === relOffset) return LAB_COMPILED_INSNS[mid];
    if (v < relOffset) lo = mid + 1;
    else hi = mid - 1;
  }
  return null;
}

export function getStubSequence(arch: LabArch): RawInsn[] {
  if (arch === "arm64") {
    return [
      { size: 4, bytes: [0xfd, 0x7b, 0xbf, 0xa9], mnemonic: "stp", opStr: "x29, x30, [sp, #-16]!" },
      { size: 4, bytes: [0xfd, 0x03, 0x00, 0x91], mnemonic: "mov", opStr: "x29, sp" },
      { size: 4, bytes: [0x1f, 0x20, 0x03, 0xd5], mnemonic: "nop", opStr: "" },
      { size: 4, bytes: [0xfd, 0x7b, 0xc1, 0xa8], mnemonic: "ldp", opStr: "x29, x30, [sp], #16" },
      { size: 4, bytes: [0xc0, 0x03, 0x5f, 0xd6], mnemonic: "ret", opStr: "" },
    ];
  }
  if (arch === "arm") {
    return [
      { size: 4, bytes: [0x04, 0xe0, 0x2d, 0xe5], mnemonic: "push", opStr: "{fp, lr}" },
      { size: 4, bytes: [0x0d, 0xb0, 0xa0, 0xe1], mnemonic: "mov", opStr: "fp, sp" },
      { size: 4, bytes: [0x00, 0xf0, 0x20, 0xe3], mnemonic: "nop", opStr: "" },
      { size: 4, bytes: [0x04, 0xf0, 0x9d, 0xe4], mnemonic: "pop", opStr: "{fp, pc}" },
    ];
  }
  return [
    { size: 4, bytes: [0xf3, 0x0f, 0x1e, 0xfa], mnemonic: "endbr64", opStr: "" },
    { size: 1, bytes: [0x55], mnemonic: "push", opStr: "rbp" },
    { size: 3, bytes: [0x48, 0x89, 0xe5], mnemonic: "mov", opStr: "rbp, rsp" },
    { size: 1, bytes: [0x90], mnemonic: "nop", opStr: "" },
    { size: 1, bytes: [0x5d], mnemonic: "pop", opStr: "rbp" },
    { size: 1, bytes: [0xc3], mnemonic: "ret", opStr: "" },
  ];
}

export function getStubBytes(arch: LabArch): Uint8Array {
  const seq = getStubSequence(arch);
  const total = seq.reduce((s, i) => s + i.size, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const ins of seq) {
    out.set(ins.bytes, off);
    off += ins.size;
  }
  return out;
}

export function findStubInsn(arch: LabArch, within: number): RawInsn | null {
  const seq = getStubSequence(arch);
  let off = 0;
  for (const ins of seq) {
    if (off === within) return ins;
    off += ins.size;
  }
  return null;
}

/** Very small fallback decoder used for padding bytes in synthetic modules. */
export function decodeFallback(byte: number): RawInsn {
  if (byte === 0x00) return { size: 1, bytes: [0x00], mnemonic: "add", opStr: "byte ptr [rax], al" };
  if (byte === 0xc3) return { size: 1, bytes: [0xc3], mnemonic: "ret", opStr: "" };
  if (byte === 0x90) return { size: 1, bytes: [0x90], mnemonic: "nop", opStr: "" };
  if (byte === 0xcc) return { size: 1, bytes: [0xcc], mnemonic: "int3", opStr: "" };
  return { size: 1, bytes: [byte], mnemonic: ".byte", opStr: "0x" + byte.toString(16).padStart(2, "0") };
}
