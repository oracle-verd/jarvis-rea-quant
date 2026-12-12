import { computeBufferEntropy } from './reaProtocol.ts';

export type EntropyHeatLevel = 'LOW' | 'NORMAL' | 'HIGH' | 'PACKED_OR_ENCRYPTED';

export interface BinarySectionEntropy {
  name: string;
  offset: number;
  size: number;
  entropy: number;
  heat: EntropyHeatLevel;
  formatNote: string;
}

export interface EntropyChunkBucket {
  index: number;
  offsetStart: number;
  offsetEnd: number;
  entropy: number;
  heat: EntropyHeatLevel;
}

export interface SectionEntropyHeatmapReport {
  artifactName: string;
  totalBytes: number;
  overallEntropy: number;
  detectedContainer: 'PE_COFF' | 'ELF' | 'ZIP_APK' | 'RAW_STREAM';
  sections: BinarySectionEntropy[];
  chunkHeatmap: EntropyChunkBucket[];
  packedAlert: boolean;
}

export type YaraSeverity = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';

export interface YaraRuleMatch {
  ruleId: string;
  category: 'PACKER' | 'INJECTION' | 'ANTI_DEBUG' | 'MOBILE_RISK' | 'WEB_OBFUSCATION' | 'EVM_RISK' | 'SECRETS_NET';
  severity: YaraSeverity;
  description: string;
  matchCount: number;
  offsets: number[];
  matchedSamples: string[];
}

export interface EvmHypothesisItem {
  id: string;
  title: string;
  severity: YaraSeverity;
  targetFunction: string;
  pattern: string;
  hypothesis: string;
  verificationOutcome: 'CONFIRMED_RISK' | 'NEEDS_DYNAMIC_FORK' | 'CLEAR';
  evidence: string;
}

export interface EvmStaticDeepAnalysis {
  artifactName: string;
  isSoliditySource: boolean;
  isRawBytecode: boolean;
  pragmaVersion: string | null;
  functions: string[];
  stateVariables: string[];
  detectedOpcodesOrPrimitives: string[];
  hypotheses: EvmHypothesisItem[];
}

function classifyEntropyHeat(entropy: number): EntropyHeatLevel {
  if (entropy >= 7.2) return 'PACKED_OR_ENCRYPTED';
  if (entropy >= 6.4) return 'HIGH';
  if (entropy >= 3.2) return 'NORMAL';
  return 'LOW';
}

function readAsciiNullTerm(buf: Uint8Array, offset: number, maxLen: number): string {
  let out = '';
  for (let i = 0; i < maxLen && offset + i < buf.length; i++) {
    const b = buf[offset + i];
    if (b === 0) break;
    if (b >= 32 && b <= 126) out += String.fromCharCode(b);
  }
  return out.trim() || `sec_${offset.toString(16)}`;
}

function readU16LE(view: DataView, off: number): number {
  return off + 2 <= view.byteLength ? view.getUint16(off, true) : 0;
}

function readU32LE(view: DataView, off: number): number {
  return off + 4 <= view.byteLength ? view.getUint32(off, true) : 0;
}

function readU64AsNumLE(view: DataView, off: number): number {
  if (off + 8 > view.byteLength) return 0;
  const low = view.getUint32(off, true);
  const high = view.getUint32(off + 4, true);
  return high * 0x100000000 + low;
}

export function parseSectionEntropyHeatmap(
  buffer: Uint8Array,
  artifactName: string,
): SectionEntropyHeatmapReport {
  const overallEntropy = computeBufferEntropy(buffer);
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  const sections: BinarySectionEntropy[] = [];
  let detectedContainer: SectionEntropyHeatmapReport['detectedContainer'] = 'RAW_STREAM';

  // 1. PE / COFF parser (MZ -> e_lfanew -> PE\0\0)
  if (buffer.length >= 64 && buffer[0] === 0x4d && buffer[1] === 0x5a) {
    const eLfanew = readU32LE(view, 0x3c);
    if (
      eLfanew >= 0x40 &&
      eLfanew + 24 < buffer.length &&
      buffer[eLfanew] === 0x50 &&
      buffer[eLfanew + 1] === 0x45 &&
      buffer[eLfanew + 2] === 0x00 &&
      buffer[eLfanew + 3] === 0x00
    ) {
      detectedContainer = 'PE_COFF';
      const coffOffset = eLfanew + 4;
      const numSections = Math.min(32, readU16LE(view, coffOffset + 2));
      const optHeaderSize = readU16LE(view, coffOffset + 16);
      const sectionTableStart = coffOffset + 20 + optHeaderSize;

      for (let i = 0; i < numSections; i++) {
        const sh = sectionTableStart + i * 40;
        if (sh + 40 > buffer.length) break;
        const name = readAsciiNullTerm(buffer, sh, 8);
        const rawSize = readU32LE(view, sh + 16);
        const rawPtr = readU32LE(view, sh + 20);
        const safeStart = Math.min(buffer.length, rawPtr);
        const safeEnd = Math.min(buffer.length, safeStart + rawSize);
        const slice = safeEnd > safeStart ? buffer.subarray(safeStart, safeEnd) : new Uint8Array(0);
        const entropy = computeBufferEntropy(slice);
        sections.push({
          name,
          offset: rawPtr,
          size: rawSize,
          entropy,
          heat: classifyEntropyHeat(entropy),
          formatNote:
            entropy >= 7.2 || /^UPX/i.test(name)
              ? 'Packed or encrypted PE section'
              : 'Standard COFF section',
        });
      }
    }
  }

  // 2. ELF 32/64 little-endian parser (0x7F ELF)
  if (
    detectedContainer === 'RAW_STREAM' &&
    buffer.length >= 52 &&
    buffer[0] === 0x7f &&
    buffer[1] === 0x45 &&
    buffer[2] === 0x4c &&
    buffer[3] === 0x46 &&
    buffer[5] === 1
  ) {
    detectedContainer = 'ELF';
    const isElf64 = buffer[4] === 2;
    const shOff = isElf64 ? readU64AsNumLE(view, 40) : readU32LE(view, 32);
    const shEntSize = isElf64 ? readU16LE(view, 58) : readU16LE(view, 46);
    const shNum = Math.min(48, isElf64 ? readU16LE(view, 60) : readU16LE(view, 48));
    const shStrNdx = isElf64 ? readU16LE(view, 62) : readU16LE(view, 50);

    let shStrOff = 0;
    let shStrSize = 0;
    if (shOff > 0 && shEntSize >= 40 && shStrNdx < shNum) {
      const strHdrOff = shOff + shStrNdx * shEntSize;
      if (strHdrOff + shEntSize <= buffer.length) {
        shStrOff = isElf64 ? readU64AsNumLE(view, strHdrOff + 24) : readU32LE(view, strHdrOff + 16);
        shStrSize = isElf64 ? readU64AsNumLE(view, strHdrOff + 32) : readU32LE(view, strHdrOff + 20);
      }
    }

    for (let i = 0; i < shNum; i++) {
      const hdr = shOff + i * shEntSize;
      if (hdr <= 0 || hdr + shEntSize > buffer.length) break;
      const shNameIdx = readU32LE(view, hdr);
      const secOff = isElf64 ? readU64AsNumLE(view, hdr + 24) : readU32LE(view, hdr + 16);
      const secSize = isElf64 ? readU64AsNumLE(view, hdr + 32) : readU32LE(view, hdr + 20);
      if (secSize === 0) continue;
      const name =
        shStrOff > 0 && shStrOff + shNameIdx < Math.min(buffer.length, shStrOff + shStrSize)
          ? readAsciiNullTerm(buffer, shStrOff + shNameIdx, 32)
          : `.elf_${i}`;
      const safeStart = Math.min(buffer.length, secOff);
      const safeEnd = Math.min(buffer.length, safeStart + secSize);
      const slice = safeEnd > safeStart ? buffer.subarray(safeStart, safeEnd) : new Uint8Array(0);
      const entropy = computeBufferEntropy(slice);
      sections.push({
        name,
        offset: secOff,
        size: secSize,
        entropy,
        heat: classifyEntropyHeat(entropy),
        formatNote: entropy >= 7.2 ? 'High-entropy ELF payload section' : 'ELF section',
      });
    }
  }

  // 3. ZIP / APK Local File Header walk (PK\x03\x04)
  if (
    detectedContainer === 'RAW_STREAM' &&
    buffer.length >= 30 &&
    buffer[0] === 0x50 &&
    buffer[1] === 0x4b &&
    buffer[2] === 0x03 &&
    buffer[3] === 0x04
  ) {
    detectedContainer = 'ZIP_APK';
    let pos = 0;
    let count = 0;
    while (pos + 30 < buffer.length && count < 40) {
      if (
        buffer[pos] !== 0x50 ||
        buffer[pos + 1] !== 0x4b ||
        buffer[pos + 2] !== 0x03 ||
        buffer[pos + 3] !== 0x04
      ) {
        break;
      }
      const compSize = readU32LE(view, pos + 18);
      const nameLen = readU16LE(view, pos + 26);
      const extraLen = readU16LE(view, pos + 28);
      const entryName =
        nameLen > 0 && pos + 30 + nameLen <= buffer.length
          ? new TextDecoder('utf-8', { fatal: false }).decode(buffer.subarray(pos + 30, pos + 30 + nameLen))
          : `entry_${count}`;
      const dataStart = pos + 30 + nameLen + extraLen;
      const dataEnd = Math.min(buffer.length, dataStart + compSize);
      const slice = dataEnd > dataStart ? buffer.subarray(dataStart, dataEnd) : new Uint8Array(0);
      const entropy = computeBufferEntropy(slice);
      sections.push({
        name: entryName.slice(0, 48),
        offset: dataStart,
        size: compSize || slice.length,
        entropy,
        heat: classifyEntropyHeat(entropy),
        formatNote: entryName.endsWith('.dex') || entryName.endsWith('.so') ? 'Executable APK entry' : 'Archive member',
      });
      count++;
      if (compSize === 0 && dataStart <= pos) break;
      pos = Math.max(pos + 30 + nameLen + extraLen + compSize, pos + 30);
    }
  }

  // Universal sliding chunk heatmap (16 buckets across file length)
  const bucketTarget = buffer.length < 256 ? Math.max(1, Math.min(8, buffer.length)) : 16;
  const chunkSize = Math.max(1, Math.ceil(buffer.length / bucketTarget));
  const chunkHeatmap: EntropyChunkBucket[] = [];
  for (let i = 0; i < bucketTarget && i * chunkSize < buffer.length; i++) {
    const start = i * chunkSize;
    const end = Math.min(buffer.length, start + chunkSize);
    const ent = computeBufferEntropy(buffer.subarray(start, end));
    chunkHeatmap.push({
      index: i,
      offsetStart: start,
      offsetEnd: end,
      entropy: ent,
      heat: classifyEntropyHeat(ent),
    });
  }

  if (sections.length === 0) {
    sections.push({
      name: artifactName.slice(0, 32),
      offset: 0,
      size: buffer.length,
      entropy: overallEntropy,
      heat: classifyEntropyHeat(overallEntropy),
      formatNote: 'Whole-stream entropy profile',
    });
  }

  const packedAlert =
    overallEntropy >= 7.2 || sections.some((s) => s.entropy >= 7.2 && s.size >= 64);

  return {
    artifactName,
    totalBytes: buffer.length,
    overallEntropy,
    detectedContainer,
    sections,
    chunkHeatmap,
    packedAlert,
  };
}

interface BuiltinYaraSignature {
  ruleId: string;
  category: YaraRuleMatch['category'];
  severity: YaraSeverity;
  description: string;
  regex: RegExp;
}

const BUILTIN_YARA_SIGNATURES: readonly BuiltinYaraSignature[] = [
  {
    ruleId: 'PE_Process_Injection_APIs',
    category: 'INJECTION',
    severity: 'CRITICAL',
    description: 'Windows PE process-injection APIs (VirtualAlloc / WriteProcessMemory / CreateRemoteThread).',
    regex: /\b(?:VirtualAlloc(?:Ex)?|WriteProcessMemory|CreateRemoteThread|NtUnmapViewOfSection|QueueUserAPC)\b/g,
  },
  {
    ruleId: 'PE_Dynamic_Import_Loader',
    category: 'INJECTION',
    severity: 'HIGH',
    description: 'Runtime PE symbol resolution primitives (LoadLibrary / GetProcAddress).',
    regex: /\b(?:LoadLibrary[AW]?|GetProcAddress|LdrLoadDll)\b/g,
  },
  {
    ruleId: 'UPX_Or_Custom_Packer_Markers',
    category: 'PACKER',
    severity: 'HIGH',
    description: 'UPX / Themida / VMProtect section or stub markers.',
    regex: /\b(?:UPX0|UPX1|UPX!|\.vmp0|\.themida|ASPack)\b/g,
  },
  {
    ruleId: 'ELF_AntiDebug_Ptrace',
    category: 'ANTI_DEBUG',
    severity: 'HIGH',
    description: 'Unix/Linux anti-debug or LD_PRELOAD hooking primitives (ptrace / dlopen).',
    regex: /\b(?:ptrace|PTRACE_TRACEME|LD_PRELOAD|dlopen|mprotect)\b/g,
  },
  {
    ruleId: 'Android_DEX_Dynamic_Loader',
    category: 'MOBILE_RISK',
    severity: 'HIGH',
    description: 'Android dynamic DEX/native reflection loader markers.',
    regex: /\b(?:DexClassLoader|PathClassLoader|System\.loadLibrary|classes\.dex)\b/g,
  },
  {
    ruleId: 'Android_Sensitive_Permissions',
    category: 'MOBILE_RISK',
    severity: 'HIGH',
    description: 'Sensitive Android permissions (READ_SMS, SYSTEM_ALERT_WINDOW, BIND_ACCESSIBILITY_SERVICE).',
    regex: /android\.permission\.(?:READ_SMS|RECEIVE_SMS|SYSTEM_ALERT_WINDOW|BIND_ACCESSIBILITY_SERVICE|READ_CONTACTS)/g,
  },
  {
    ruleId: 'JS_Eval_Dynamic_Decode_Sink',
    category: 'WEB_OBFUSCATION',
    severity: 'CRITICAL',
    description: 'JavaScript runtime evaluation & encoded payload decoding sinks (eval / Function / atob / fromCharCode).',
    regex: /\b(?:eval\s*\(|new\s+Function\s*\(|atob\s*\(|String\.fromCharCode\s*\()/g,
  },
  {
    ruleId: 'JS_Browser_Credential_Exfil_Sinks',
    category: 'WEB_OBFUSCATION',
    severity: 'HIGH',
    description: 'Client storage access paired with beacon/fetch exfiltration endpoints.',
    regex: /\b(?:localStorage\.getItem|document\.cookie|navigator\.sendBeacon)\b/g,
  },
  {
    ruleId: 'EVM_Reentrancy_External_Call_Value',
    category: 'EVM_RISK',
    severity: 'CRITICAL',
    description: 'Low-level EVM value transfer (.call{value: ...}) requiring strict Checks-Effects-Interactions audit.',
    regex: /\.call\s*\{[^}]*value\s*:|\.call\.value\s*\(/g,
  },
  {
    ruleId: 'EVM_Delegatecall_Or_Selfdestruct',
    category: 'EVM_RISK',
    severity: 'CRITICAL',
    description: 'Privileged storage/lifecycle primitives (delegatecall, selfdestruct, tx.origin).',
    regex: /\b(?:delegatecall|selfdestruct|suicide|tx\.origin)\b/g,
  },
  {
    ruleId: 'Hardcoded_Private_Key_PEM',
    category: 'SECRETS_NET',
    severity: 'CRITICAL',
    description: 'Embedded PEM private key or AWS access key material.',
    regex: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|AKIA[0-9A-Z]{16}/g,
  },
  {
    ruleId: 'Embedded_C2_Or_External_Endpoint',
    category: 'SECRETS_NET',
    severity: 'MEDIUM',
    description: 'Hardcoded external HTTP/HTTPS or WebSocket endpoint strings.',
    regex: /(?:https?|wss?):\/\/[^\s"'<>`]{6,96}/g,
  },
];

export function scanBufferWithYaraRules(
  buffer: Uint8Array,
  _artifactName: string,
): YaraRuleMatch[] {
  const latin1 = new TextDecoder('latin1', { fatal: false }).decode(buffer);
  const matches: YaraRuleMatch[] = [];

  for (const sig of BUILTIN_YARA_SIGNATURES) {
    const re = new RegExp(sig.regex.source, sig.regex.flags.includes('g') ? sig.regex.flags : `${sig.regex.flags}g`);
    const offsets: number[] = [];
    const samples: string[] = [];
    let count = 0;

    let m: RegExpExecArray | null;
    while ((m = re.exec(latin1)) !== null) {
      count++;
      if (offsets.length < 8) {
        offsets.push(m.index);
        samples.push(m[0].slice(0, 64));
      }
      if (m[0].length === 0) re.lastIndex++;
      if (count >= 64) break;
    }

    if (count > 0) {
      matches.push({
        ruleId: sig.ruleId,
        category: sig.category,
        severity: sig.severity,
        description: sig.description,
        matchCount: count,
        offsets,
        matchedSamples: Array.from(new Set(samples)),
      });
    }
  }

  const sevRank: Record<YaraSeverity, number> = { CRITICAL: 4, HIGH: 3, MEDIUM: 2, LOW: 1 };
  return matches.sort((a, b) => sevRank[b.severity] - sevRank[a.severity] || b.matchCount - a.matchCount);
}

const EVM_OPCODE_TABLE: Array<[number, string, boolean]> = [
  [0xf1, 'CALL (0xF1)', true],
  [0xf2, 'CALLCODE (0xF2)', true],
  [0xf4, 'DELEGATECALL (0xF4)', true],
  [0xfa, 'STATICCALL (0xFA)', false],
  [0xff, 'SELFDESTRUCT (0xFF)', true],
  [0x32, 'ORIGIN / tx.origin (0x32)', true],
  [0x55, 'SSTORE (0x55)', false],
  [0x54, 'SLOAD (0x54)', false],
];

export function analyzeEvmContractDeep(
  buffer: Uint8Array,
  artifactName: string,
): EvmStaticDeepAnalysis {
  const text = new TextDecoder('utf-8', { fatal: false }).decode(buffer);
  const trimmed = text.trim();
  const hexCandidate = trimmed.startsWith('0x') ? trimmed.slice(2) : trimmed;
  const isRawBytecode =
    /^[0-9a-fA-F]{16,}$/.test(hexCandidate) && hexCandidate.length % 2 === 0;
  const isSoliditySource =
    !isRawBytecode &&
    (/pragma\s+solidity/i.test(text) || /\bcontract\s+[A-Za-z0-9_]+/i.test(text));

  const pragmaMatch = text.match(/pragma\s+solidity\s+([^;]+);/i);
  const pragmaVersion = pragmaMatch ? pragmaMatch[1].trim() : null;

  const functions: string[] = [];
  const fnRe = /\bfunction\s+([A-Za-z0-9_]+)\s*\([^)]*\)/g;
  let fm: RegExpExecArray | null;
  while ((fm = fnRe.exec(text)) !== null) {
    functions.push(fm[1]);
  }

  const stateVariables: string[] = [];
  const stateRe = /\b(?:mapping\s*\([^;]+\)|uint256|address|bool)\s+(?:public|private|internal)?\s*([A-Za-z0-9_]+)\s*;/g;
  let sm: RegExpExecArray | null;
  while ((sm = stateRe.exec(text)) !== null) {
    if (!stateVariables.includes(sm[1])) stateVariables.push(sm[1]);
  }

  const detectedOpcodesOrPrimitives: string[] = [];
  const hypotheses: EvmHypothesisItem[] = [];

  if (isRawBytecode) {
    const bytes = new Uint8Array(hexCandidate.length / 2);
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = parseInt(hexCandidate.slice(i * 2, i * 2 + 2), 16);
    }
    const foundOps = new Set<string>();
    for (let pc = 0; pc < bytes.length; pc++) {
      const op = bytes[pc];
      if (op >= 0x60 && op <= 0x7f) {
        pc += op - 0x5f; // skip PUSH immediate
        continue;
      }
      const meta = EVM_OPCODE_TABLE.find(([code]) => code === op);
      if (meta) foundOps.add(meta[1]);
    }
    detectedOpcodesOrPrimitives.push(...Array.from(foundOps));
    if (foundOps.has('DELEGATECALL (0xF4)')) {
      hypotheses.push({
        id: 'hyp-evm-delegatecall',
        title: 'Arbitrary DELEGATECALL Storage Hijack',
        severity: 'CRITICAL',
        targetFunction: 'bytecode_fallback_or_proxy',
        pattern: 'DELEGATECALL (0xF4)',
        hypothesis: 'If target address of DELEGATECALL is user-controlled, caller overwrites slot0 owner.',
        verificationOutcome: 'NEEDS_DYNAMIC_FORK',
        evidence: 'Detected opcode 0xF4 outside PUSH immediate data.',
      });
    }
    if (foundOps.has('CALL (0xF1)') && foundOps.has('SSTORE (0x55)')) {
      hypotheses.push({
        id: 'hyp-evm-reentrancy-op',
        title: 'Potential Call-Before-SSTORE Reentrancy',
        severity: 'HIGH',
        targetFunction: 'bytecode_withdraw_path',
        pattern: 'CALL (0xF1) + SSTORE (0x55)',
        hypothesis: 'External CALL precedes storage state mutation along execution path.',
        verificationOutcome: 'NEEDS_DYNAMIC_FORK',
        evidence: 'Both CALL (0xF1) and SSTORE (0x55) present in runtime bytecode.',
      });
    }
  }

  if (isSoliditySource) {
    // Check function-by-function for CEI violation: .call{value:} before balance/state assignment
    const blockRe = /function\s+([A-Za-z0-9_]+)\s*\([^)]*\)[^{]*\{([\s\S]*?)\n\s*\}/g;
    let bm: RegExpExecArray | null;
    while ((bm = blockRe.exec(text)) !== null) {
      const fnName = bm[1];
      const body = bm[2];
      const callIdx = body.search(/\.call\s*\{[^}]*value\s*:|\.transfer\(|\.send\(/);
      const stateUpdateAfter =
        callIdx >= 0
          ? body.slice(callIdx).search(/\b[A-Za-z0-9_]+\s*(?:\[[^\]]+\])?\s*(?:=|-=|\+=)/)
          : -1;

      if (callIdx >= 0 && stateUpdateAfter >= 0) {
        detectedOpcodesOrPrimitives.push(`${fnName}:external-call-before-SSTORE`);
        hypotheses.push({
          id: `hyp-reentrancy-${fnName}`,
          title: `Checks-Effects-Interactions Violation in ${fnName}()`,
          severity: 'CRITICAL',
          targetFunction: fnName,
          pattern: 'External ETH transfer precedes state variable mutation',
          hypothesis: `A malicious fallback receiver inside ${fnName}() can re-enter before balance accounting zeroes out.`,
          verificationOutcome: 'CONFIRMED_RISK',
          evidence: `External call at offset +${callIdx} in ${fnName}() precedes state write at +${callIdx + stateUpdateAfter}.`,
        });
      }

      if (/delegatecall/.test(body)) {
        detectedOpcodesOrPrimitives.push(`${fnName}:delegatecall`);
        hypotheses.push({
          id: `hyp-delegate-${fnName}`,
          title: `Unbounded delegatecall in ${fnName}()`,
          severity: 'CRITICAL',
          targetFunction: fnName,
          pattern: 'delegatecall',
          hypothesis: 'Shared storage execution context risks arbitrary slot mutation.',
          verificationOutcome: 'NEEDS_DYNAMIC_FORK',
          evidence: `delegatecall invoked inside ${fnName}().`,
        });
      }

      if (/tx\.origin/.test(body)) {
        detectedOpcodesOrPrimitives.push(`${fnName}:tx.origin`);
        hypotheses.push({
          id: `hyp-txorigin-${fnName}`,
          title: `tx.origin Authentication Bypass in ${fnName}()`,
          severity: 'HIGH',
          targetFunction: fnName,
          pattern: 'tx.origin',
          hypothesis: 'Phishing intermediary contract forwards victim tx.origin.',
          verificationOutcome: 'CONFIRMED_RISK',
          evidence: `tx.origin check inside ${fnName}().`,
        });
      }
    }
  }

  return {
    artifactName,
    isSoliditySource,
    isRawBytecode,
    pragmaVersion,
    functions,
    stateVariables,
    detectedOpcodesOrPrimitives,
    hypotheses,
  };
}
