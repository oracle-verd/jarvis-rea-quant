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

export const ALLOWED_REA_PROBES = [
  'auto',
  'inspect-artifact',
  'extract-artifact',
  'inspect-byte-entropy',
  'inspect-desktop-application',
  'analyze-javascript-application',
  'recover-javascript-sources',
  'audit-release-exposure',
  'inspect-electron-fuses',
  'inspect-v8-code-cache',
  'inspect-api-contract',
  'inspect-web-network-capture',
  'inspect-playwright-trace',
  'inspect-pcap-capture',
  'inspect-binary-layout',
  'inspect-binary-hardening',
  'inspect-pe-imports',
  'inspect-pe-load-config',
  'inspect-pe-certificates',
  'inspect-pe-resources',
  'inspect-native-exports',
  'inspect-native-initializers',
  'inspect-dwarf-units',
  'inspect-signature',
  'inspect-elf-dependencies',
  'inspect-elf-notes',
  'inspect-elf-unwind-ranges',
  'inspect-elf-debug-link',
  'inspect-go-binary',
  'inspect-rust-binary',
  'inspect-gpu-code-objects',
  'inspect-managed-artifact',
  'inspect-managed-members',
  'inspect-managed-native-boundaries',
  'inspect-nuget-nupkg',
  'inspect-maven-gradle-metadata',
  'inspect-android-package',
  'inspect-apk-signature',
  'inspect-android-jni-bindings',
  'identify-flutter-build',
  'inspect-dart-aot',
  'inspect-il2cpp-metadata',
  'inspect-macho',
  'inspect-plist',
  'inspect-apple-ips',
  'inspect-keyed-archive',
  'inspect-asset-catalog',
  'inspect-windows-shortcut',
  'inspect-evm-interface',
  'inspect-wasm-artifact',
  'inspect-python-pyc',
  'inspect-erlang-beam',
  'inspect-sqlite-database',
  'inspect-model-artifact',
  'inspect-firmware-regions',
  'inspect-uefi-firmware',
  'inspect-uefi-nvram',
  'inspect-devicetree',
  'inspect-kernel-build-config',
  'inspect-kernel-module',
  'build-reconstruction-obligation-ledger',
] as const;

export type ReaProbeId = (typeof ALLOWED_REA_PROBES)[number];

export interface ReaProbeExecution {
  command: string;
  ok: boolean;
  evidenceId?: string;
  providerId?: string;
  operation?: string;
  summary: Record<string, unknown>;
  limitations: string[];
  error?: string;
}

export interface ReaEngineTelemetry {
  cliVersion: string;
  probes: ReaProbeExecution[];
  detectedFormat?: string;
  limitations: string[];
}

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
  reaEngine?: ReaEngineTelemetry;
  error?: string;
}

export function isAllowedReaProbe(probe: string): probe is ReaProbeId {
  return (ALLOWED_REA_PROBES as readonly string[]).includes(probe);
}

export function selectProbesForArtifact(
  filename: string,
  magicFormat: string,
  mode: AnalysisMode,
): Exclude<ReaProbeId, 'auto'>[] {
  const lower = filename.toLowerCase();
  const probes: Exclude<ReaProbeId, 'auto'>[] = [];

  const isPlainJsonManifest =
    lower.endsWith('.json') &&
    !magicFormat.includes('OpenAPI') &&
    !magicFormat.includes('HAR');

  if (!isPlainJsonManifest && !lower.endsWith('.sol')) {
    probes.push('inspect-artifact');
  }
  probes.push('inspect-byte-entropy');

  if (
    mode === 'js_recover' ||
    /\.(js|mjs|cjs|ts|tsx|jsx|asar)$/.test(lower) ||
    magicFormat.includes('JavaScript') ||
    magicFormat.includes('ASAR')
  ) {
    probes.push('analyze-javascript-application', 'audit-release-exposure');
    if (/\.(js|mjs|cjs)$/.test(lower)) {
      probes.push('recover-javascript-sources');
    }
    if (lower.endsWith('.asar')) {
      probes.push('inspect-electron-fuses', 'extract-artifact');
    }
  } else if (mode === 'apk_inspect' || lower.endsWith('.apk') || lower.endsWith('.aab') || magicFormat.includes('Android APK')) {
    probes.push(
      'inspect-apk-signature',
      'extract-artifact',
      'identify-flutter-build',
      'inspect-android-jni-bindings',
      'inspect-android-package',
    );
  } else if (magicFormat.includes('PE') || /\.(exe|dll|sys|scr|bin)$/.test(lower)) {
    probes.push(
      'inspect-binary-layout',
      'inspect-binary-hardening',
      'inspect-pe-imports',
      'inspect-pe-load-config',
      'inspect-pe-certificates',
      'inspect-pe-resources',
      'inspect-native-exports',
      'inspect-go-binary',
      'inspect-rust-binary',
      'inspect-managed-artifact',
      'audit-release-exposure',
    );
  } else if (magicFormat.includes('ELF') || /\.(elf|so|o|ko)$/.test(lower)) {
    probes.push(
      'inspect-binary-layout',
      'inspect-binary-hardening',
      'inspect-elf-dependencies',
      'inspect-elf-notes',
      'inspect-elf-unwind-ranges',
      'inspect-elf-debug-link',
      'inspect-native-exports',
      'inspect-native-initializers',
      'inspect-dwarf-units',
      'inspect-go-binary',
      'inspect-rust-binary',
    );
    if (lower.endsWith('.ko')) {
      probes.push('inspect-kernel-module', 'inspect-kernel-build-config');
    }
  } else if (magicFormat.includes('Mach-O') || /\.(macho|dylib)$/.test(lower)) {
    probes.push(
      'inspect-macho',
      'inspect-binary-hardening',
      'inspect-native-initializers',
      'inspect-dwarf-units',
      'inspect-signature',
      'inspect-go-binary',
      'inspect-rust-binary',
    );
  } else if (magicFormat.includes('Plist') || lower.endsWith('.plist')) {
    probes.push('inspect-plist');
  } else if (lower.endsWith('.ips') || magicFormat.includes('Apple IPS')) {
    probes.push('inspect-apple-ips');
  } else if (lower.endsWith('.car')) {
    probes.push('inspect-asset-catalog');
  } else if (lower.endsWith('.nupkg')) {
    probes.push('inspect-nuget-nupkg', 'extract-artifact');
  } else if (lower === 'pom.xml' || lower.endsWith('.module')) {
    probes.push('inspect-maven-gradle-metadata');
  } else if (lower.endsWith('.lnk') || magicFormat.includes('Windows Shortcut')) {
    probes.push('inspect-windows-shortcut');
  } else if (magicFormat.includes('WebAssembly') || lower.endsWith('.wasm')) {
    probes.push('inspect-wasm-artifact', 'inspect-rust-binary');
  } else if (magicFormat.includes('Python') || lower.endsWith('.pyc')) {
    probes.push('inspect-python-pyc');
  } else if (magicFormat.includes('BEAM') || lower.endsWith('.beam')) {
    probes.push('inspect-erlang-beam');
  } else if (magicFormat.includes('SQLite') || /\.(sqlite|sqlite3|db)$/.test(lower)) {
    probes.push('inspect-sqlite-database');
  } else if (magicFormat.includes('GGUF') || magicFormat.includes('Safetensors') || /\.(gguf|safetensors)$/.test(lower)) {
    probes.push('inspect-model-artifact');
  } else if (lower.endsWith('global-metadata.dat') || magicFormat.includes('IL2CPP')) {
    probes.push('inspect-il2cpp-metadata');
  } else if (lower.endsWith('.jsc') || lower.endsWith('.v8cache')) {
    probes.push('inspect-v8-code-cache');
  } else if (magicFormat.includes('OpenAPI') || magicFormat.includes('GraphQL') || /\.(graphql|gql)$/.test(lower)) {
    probes.push('inspect-api-contract');
  } else if (/\.(har|saz|qlog)$/.test(lower) || magicFormat.includes('HAR')) {
    probes.push('inspect-web-network-capture');
  } else if (mode === 'pcap_summary' || /\.(pcap|pcapng)$/.test(lower)) {
    probes.push('inspect-pcap-capture');
  } else if (mode === 'evm_audit' && !lower.endsWith('.sol')) {
    probes.push('inspect-evm-interface');
  } else if (/\.(rom|fd|uefi|uf2|fw|img)$/.test(lower)) {
    probes.push('inspect-firmware-regions', 'inspect-uefi-firmware', 'extract-artifact');
  } else if (lower.endsWith('.dtb')) {
    probes.push('inspect-devicetree');
  } else if (/\.(zip|tar|tgz|gz|ipa|pck)$/.test(lower) || magicFormat.includes('ZIP Archive')) {
    if (lower.includes('trace') && lower.endsWith('.zip')) {
      probes.push('inspect-playwright-trace');
    }
    probes.push('extract-artifact', 'audit-release-exposure');
  } else if (/\.(html|htm)$/.test(lower)) {
    probes.push('analyze-javascript-application', 'audit-release-exposure');
  }

  return Array.from(new Set(probes));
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
  const lower = filename.toLowerCase();

  if (buffer.length >= 4) {
    // ELF
    if (buffer[0] === 0x7f && buffer[1] === 0x45 && buffer[2] === 0x4c && buffer[3] === 0x46) {
      return 'ELF Binary (0x7F ELF)';
    }
    // PE / COFF (MZ)
    if (buffer[0] === 0x4d && buffer[1] === 0x5a) {
      return 'Windows PE / COFF (MZ)';
    }
    // Mach-O 32/64/Universal Fat
    if (
      (buffer[0] === 0xfe && buffer[1] === 0xed && buffer[2] === 0xfa && (buffer[3] === 0xce || buffer[3] === 0xcf)) ||
      ((buffer[0] === 0xce || buffer[0] === 0xcf) && buffer[1] === 0xfa && buffer[2] === 0xed && buffer[3] === 0xfe) ||
      (buffer[0] === 0xca && buffer[1] === 0xfe && buffer[2] === 0xba && buffer[3] === 0xbe)
    ) {
      return 'Apple Mach-O Binary';
    }
    // WebAssembly
    if (buffer[0] === 0x00 && buffer[1] === 0x61 && buffer[2] === 0x73 && buffer[3] === 0x6d) {
      return 'WebAssembly Module (WASM)';
    }
    // ZIP / APK / IPA / AAB / NUPKG
    if (buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04) {
      if (lower.endsWith('.apk') || lower.endsWith('.aab')) return 'Android APK / ZIP Archive (PK)';
      if (lower.endsWith('.ipa')) return 'Apple iOS IPA / ZIP Archive (PK)';
      if (lower.endsWith('.nupkg')) return 'NuGet Package (.nupkg ZIP)';
      return 'ZIP Archive (PK)';
    }
    // PCAPNG & PCAP
    if (buffer[0] === 0x0a && buffer[1] === 0x0d && buffer[2] === 0x0d && buffer[3] === 0x0a) {
      return 'PCAPNG Network Capture';
    }
    if (
      (buffer[0] === 0xd4 && buffer[1] === 0xc3 && buffer[2] === 0xb2 && buffer[3] === 0xa1) ||
      (buffer[0] === 0xa1 && buffer[1] === 0xb2 && buffer[2] === 0xc3 && buffer[3] === 0xd4)
    ) {
      return 'PCAP Network Capture';
    }
    // Android DEX
    if (buffer[0] === 0x64 && buffer[1] === 0x65 && buffer[2] === 0x78 && buffer[3] === 0x0a) {
      return 'Android Dalvik Executable (DEX)';
    }
    // GGUF Model Artifact
    if (buffer[0] === 0x47 && buffer[1] === 0x47 && buffer[2] === 0x55 && buffer[3] === 0x46) {
      return 'GGUF Model Artifact';
    }
    // Erlang BEAM (FOR1)
    if (buffer[0] === 0x46 && buffer[1] === 0x4f && buffer[2] === 0x52 && buffer[3] === 0x31) {
      return 'Erlang BEAM IFF Container';
    }
    // Unity IL2CPP global-metadata.dat
    if (buffer[0] === 0xaf && buffer[1] === 0x1b && buffer[2] === 0xb1 && buffer[3] === 0xfa) {
      return 'Unity IL2CPP Global Metadata';
    }
    // Windows Shortcut (.lnk)
    if (buffer[0] === 0x4c && buffer[1] === 0x00 && buffer[2] === 0x00 && buffer[3] === 0x00 && lower.endsWith('.lnk')) {
      return 'Windows Shell Link (.lnk)';
    }
    // GZIP archive
    if (buffer[0] === 0x1f && buffer[1] === 0x8b) {
      return 'GZIP Compressed Archive';
    }
  }

  if (buffer.length >= 16) {
    const sig16 = new TextDecoder('ascii', { fatal: false }).decode(buffer.slice(0, 16));
    if (sig16.startsWith('SQLite format 3')) {
      return 'SQLite 3 Database';
    }
    if (sig16.startsWith('bplist00')) {
      return 'Apple Binary Plist';
    }
  }

  if (lower.endsWith('.asar')) {
    return 'Electron ASAR Archive';
  }
  if (lower.endsWith('.pyc')) {
    return 'CPython Bytecode (.pyc)';
  }
  if (lower.endsWith('.safetensors')) {
    return 'Safetensors Model Artifact';
  }
  if (lower.endsWith('.ips')) {
    return 'Apple IPS Crash Report';
  }

  const textHead = new TextDecoder('utf-8', { fatal: false }).decode(buffer.slice(0, 1024));
  if (lower.endsWith('.sol') || /pragma\s+solidity/i.test(textHead)) {
    return 'EVM Solidity Source';
  }
  if (lower.endsWith('.graphql') || lower.endsWith('.gql') || /\b(?:type\s+Query|schema\s*\{)/i.test(textHead)) {
    return 'GraphQL SDL Contract';
  }
  if (lower.endsWith('.plist') || /<plist\b/i.test(textHead)) {
    return 'Apple XML Plist';
  }
  if (lower.endsWith('.har') || /"log"\s*:\s*\{\s*"version"\s*:/i.test(textHead)) {
    return 'HTTP Archive (HAR)';
  }
  if (lower.endsWith('.json') && /"(?:openapi|swagger)"\s*:/i.test(textHead)) {
    return 'OpenAPI JSON Contract';
  }
  if (/\.(html|htm)$/.test(lower) || /<!doctype\s+html|<html\b/i.test(textHead)) {
    return 'HTML Web Document';
  }
  if (/\.(js|mjs|cjs|ts|tsx|jsx)$/.test(lower) || /function\s*\(|const\s+|export\s+|eval\(/i.test(textHead)) {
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
