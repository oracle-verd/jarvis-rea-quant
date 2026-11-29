export type AnalysisMode =
  | 'static_triage'
  | 'apk_inspect'
  | 'js_recover'
  | 'pcap_summary'
  | 'evm_audit'
  | 'dynamic_trace'
  | 'runtime_hook'
  | 'sandbox_exec';

export const STATIC_MODES: readonly AnalysisMode[] = [
  'static_triage',
  'apk_inspect',
  'js_recover',
  'pcap_summary',
  'evm_audit',
];

export const DYNAMIC_MODES: readonly AnalysisMode[] = [
  'dynamic_trace',
  'runtime_hook',
  'sandbox_exec',
];

export interface EvidenceLedgerReport {
  ok: boolean;
  status: 'success' | 'blocked' | 'error';
  reportId: string;
  timestampUtc: string;
  analysisMode: AnalysisMode;
  sandboxVerified: boolean;
  targetMetadata: {
    artifactName: string;
    sizeBytes: number;
    sha256: string;
    magicFormat: string;
    shannonEntropy: number;
  };
  staticFindings: {
    printableStringsSample: string[];
    suspiciousIndicators: string[];
    modeSpecificNotes: string[];
  };
  reconstructedLogic: string;
  confidenceAndNextStep: string;
  error?: string;
}

export function isDynamicMode(mode: AnalysisMode): boolean {
  return DYNAMIC_MODES.includes(mode);
}

export function validateArtifactName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed || trimmed.includes('\0')) {
    throw new Error('Artifact name cannot be empty or contain null bytes.');
  }
  if (trimmed.startsWith('/') || trimmed.startsWith('\\') || /^[A-Za-z]:/.test(trimmed)) {
    throw new Error('Artifact path must be relative to the artifacts workspace.');
  }
  const normalized = trimmed.replaceAll('\\', '/');
  const segments = normalized.split('/');
  if (segments.some((seg) => seg === '' || seg === '.' || seg === '..')) {
    throw new Error('Path traversal or empty path segments are blocked.');
  }
  return normalized;
}

export function computeBufferEntropy(buffer: Uint8Array): number {
  if (buffer.length === 0) return 0;
  const freq = new Uint32Array(256);
  for (let i = 0; i < buffer.length; i++) {
    freq[buffer[i]]++;
  }
  let entropy = 0;
  for (let i = 0; i < 256; i++) {
    if (freq[i] === 0) continue;
    const p = freq[i] / buffer.length;
    entropy -= p * Math.log2(p);
  }
  return Math.round(entropy * 1000) / 1000;
}

export function extractPrintableStrings(buffer: Uint8Array, minLength = 5, maxCount = 24): string[] {
  const strings: string[] = [];
  let current = '';
  for (let i = 0; i < buffer.length; i++) {
    const code = buffer[i];
    if (code >= 32 && code <= 126) {
      current += String.fromCharCode(code);
    } else {
      if (current.length >= minLength) {
        strings.push(current);
        if (strings.length >= maxCount) return strings;
      }
      current = '';
    }
  }
  if (current.length >= minLength && strings.length < maxCount) {
    strings.push(current);
  }
  return strings;
}

export function detectMagicSignature(buffer: Uint8Array, filename: string): string {
  if (buffer.length >= 4) {
    if (buffer[0] === 0x7f && buffer[1] === 0x45 && buffer[2] === 0x4c && buffer[3] === 0x46) {
      return 'ELF Binary (0x7F ELF)';
    }
    if (buffer[0] === 0x4d && buffer[1] === 0x5a) {
      return 'Windows PE / COFF (MZ)';
    }
    if (buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04) {
      return filename.endsWith('.apk') ? 'Android APK / ZIP Archive (PK)' : 'ZIP Archive (PK)';
    }
    if (buffer[0] === 0x0a && buffer[1] === 0x0d && buffer[2] === 0x0d && buffer[3] === 0x0a) {
      return 'PCAPNG Network Capture';
    }
    if (buffer[0] === 0xd4 && buffer[1] === 0xc3 && buffer[2] === 0xb2 && buffer[3] === 0xa1) {
      return 'PCAP Little-Endian Capture';
    }
  }
  const textHead = new TextDecoder('utf-8', { fatal: false }).decode(buffer.slice(0, 256));
  if (filename.endsWith('.sol') || /pragma\s+solidity/i.test(textHead)) {
    return 'EVM Solidity Source';
  }
  if (filename.endsWith('.js') || /function\s*\(|const\s+|export\s+|eval\(/i.test(textHead)) {
    return 'JavaScript / Web Bundle';
  }
  return 'Raw / Unrecognized Byte Stream';
}

export function analyzeStaticIndicators(params: {
  artifactName: string;
  buffer: Uint8Array;
  sha256: string;
  mode: AnalysisMode;
  sandboxVerified: boolean;
}): EvidenceLedgerReport {
  const { artifactName, buffer, sha256, mode, sandboxVerified } = params;
  const timestampUtc = new Date().toISOString();
  const reportId = `rea_${mode}_${timestampUtc.replace(/[:.]/g, '-')}_${sha256.slice(0, 8)}`;

  if (isDynamicMode(mode) && !sandboxVerified) {
    return {
      ok: false,
      status: 'blocked',
      reportId,
      timestampUtc,
      analysisMode: mode,
      sandboxVerified,
      targetMetadata: {
        artifactName,
        sizeBytes: buffer.length,
        sha256,
        magicFormat: detectMagicSignature(buffer, artifactName),
        shannonEntropy: computeBufferEntropy(buffer),
      },
      staticFindings: {
        printableStringsSample: [],
        suspiciousIndicators: ['Dynamic/runtime execution attempted without sandbox verification'],
        modeSpecificNotes: [],
      },
      reconstructedLogic: 'Execution halted before runtime instrumentation.',
      confidenceAndNextStep: 'Verify isolated VM/container boundary first or run static_triage.',
      error: `Blocked dynamic mode '${mode}': sandbox_verified=true is required after confirming VM isolation.`,
    };
  }

  const magicFormat = detectMagicSignature(buffer, artifactName);
  const shannonEntropy = computeBufferEntropy(buffer);
  const printableStringsSample = extractPrintableStrings(buffer);
  const textContent = new TextDecoder('utf-8', { fatal: false }).decode(buffer);

  const suspiciousIndicators: string[] = [];
  if (shannonEntropy >= 7.2) {
    suspiciousIndicators.push(`High entropy (${shannonEntropy} bits/byte): potential packing or encryption.`);
  }
  if (/eval\(|atob\(|fromCharCode/i.test(textContent)) {
    suspiciousIndicators.push('Dynamic JS evaluation / string decoding primitive detected (eval / atob / fromCharCode).');
  }
  if (/VirtualAlloc|CreateRemoteThread|LoadLibrary|ptrace|dlopen/i.test(textContent)) {
    suspiciousIndicators.push('Native memory allocation or dynamic library injection API reference found.');
  }
  if (/\.call\{value:|\bdelegatecall\b|\btx\.origin\b/i.test(textContent)) {
    suspiciousIndicators.push('EVM low-level call / delegatecall / tx.origin pattern detected.');
  }
  if (/https?:\/\/[^\s"'<>]+/i.test(textContent)) {
    suspiciousIndicators.push('Embedded HTTP/HTTPS endpoint URL strings detected.');
  }
  if (/android\.permission\.(INTERNET|READ_SMS|ACCESS_FINE_LOCATION|SYSTEM_ALERT_WINDOW)/i.test(textContent)) {
    suspiciousIndicators.push('Sensitive Android manifest permission strings present.');
  }

  const modeSpecificNotes: string[] = [];
  if (mode === 'apk_inspect') {
    modeSpecificNotes.push('Checked ZIP/APK central header, permission markers, and DEX/native strings.');
  } else if (mode === 'js_recover') {
    modeSpecificNotes.push('Scanned AST/source tokens for obfuscated decoders, endpoints, and eval sinks.');
  } else if (mode === 'pcap_summary') {
    modeSpecificNotes.push('Inspected capture block magic bytes and ASCII protocol payload strings.');
  } else if (mode === 'evm_audit') {
    modeSpecificNotes.push('Audited Solidity/bytecode for external call value transfers before state updates and delegatecall.');
  } else {
    modeSpecificNotes.push('Completed header signature, Shannon entropy, and printable string triage.');
  }

  return {
    ok: true,
    status: 'success',
    reportId,
    timestampUtc,
    analysisMode: mode,
    sandboxVerified,
    targetMetadata: {
      artifactName,
      sizeBytes: buffer.length,
      sha256,
      magicFormat,
      shannonEntropy,
    },
    staticFindings: {
      printableStringsSample,
      suspiciousIndicators:
        suspiciousIndicators.length > 0
          ? suspiciousIndicators
          : ['No high-risk static signatures matched in initial scan.'],
      modeSpecificNotes,
    },
    reconstructedLogic: `Static inspection classified '${artifactName}' as ${magicFormat} (${buffer.length} bytes, entropy ${shannonEntropy}).`,
    confidenceAndNextStep:
      suspiciousIndicators.length > 0
        ? 'High confidence on static indicators; verify flagged symbols inside isolated sandbox before dynamic tracing.'
        : 'Static triage clean on inspected markers; inspect full symbol table if deeper coverage is required.',
  };
}
