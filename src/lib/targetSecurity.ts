export type TargetKind = 'url' | 'github' | 'npm' | 'concept';

export interface ParsedTarget {
  kind: TargetKind;
  raw: string;
  normalized: string;
  owner?: string;
  repo?: string;
  packageName?: string;
}

const PRIVATE_HOST_PATTERNS = [
  /^localhost$/i,
  /\.localhost$/i,
  /\.local$/i,
  /\.internal$/i,
  /\.arpa$/i,
];

export function isPrivateOrReservedIp(ip: string): boolean {
  const clean = ip.trim().toLowerCase();
  if (!clean) return true;

  // Strip IPv6 zone index if present
  const withoutZone = clean.split('%')[0];

  // IPv4-mapped IPv6 (e.g. ::ffff:127.0.0.1)
  if (withoutZone.startsWith('::ffff:')) {
    const v4Part = withoutZone.slice('::ffff:'.length);
    if (v4Part.includes('.')) {
      return isPrivateOrReservedIp(v4Part);
    }
  }

  // IPv6 checks
  if (withoutZone.includes(':')) {
    if (withoutZone === '::' || withoutZone === '::1') return true;
    // Unique local addresses (fc00::/7 -> fc.. or fd..)
    if (/^f[cd][0-9a-f]{0,2}:/i.test(withoutZone)) return true;
    // Link-local (fe80::/10 -> fe80..febf)
    if (/^fe[89ab][0-9a-f]:/i.test(withoutZone)) return true;
    // Multicast (ff00::/8)
    if (withoutZone.startsWith('ff')) return true;
    return false;
  }

  // IPv4 checks
  const parts = withoutZone.split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a >= 224) return true; // Multicast & reserved
  return false;
}

export function validateExternalHttpUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Invalid external URL syntax.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Blocked protocol '${parsed.protocol}'. Only http: and https: are allowed.`);
  }
  if (parsed.username || parsed.password) {
    throw new Error('URLs with embedded credentials are not allowed.');
  }
  const host = parsed.hostname.toLowerCase();
  if (!host || PRIVATE_HOST_PATTERNS.some((re) => re.test(host))) {
    throw new Error(`Blocked internal or reserved hostname '${host}'.`);
  }
  const unbracketed = host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(unbracketed) || unbracketed.includes(':')) {
    if (isPrivateOrReservedIp(unbracketed)) {
      throw new Error(`Blocked private or loopback IP address '${unbracketed}'.`);
    }
  }
  return parsed;
}

export function validateRebuiltAppId(appId: string): string {
  const clean = appId.trim();
  if (!/^[a-z0-9][a-z0-9_-]{2,64}$/.test(clean)) {
    throw new Error('Invalid rebuilt app identifier.');
  }
  return clean;
}

export function parseTargetSpecifier(input: string): ParsedTarget {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new Error('Target specification cannot be empty.');
  }

  const ghPrefix = /^github:([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?$/i.exec(trimmed);
  if (ghPrefix) {
    const owner = ghPrefix[1];
    const repo = ghPrefix[2];
    return {
      kind: 'github',
      raw: trimmed,
      normalized: `https://github.com/${owner}/${repo}`,
      owner,
      repo,
    };
  }

  const npmPrefix = /^npm:(@?[a-z0-9_.-]+(?:\/[a-z0-9_.-]+)?)$/i.exec(trimmed);
  if (npmPrefix) {
    return {
      kind: 'npm',
      raw: trimmed,
      normalized: npmPrefix[1],
      packageName: npmPrefix[1],
    };
  }

  if (/^https?:\/\//i.test(trimmed)) {
    const url = validateExternalHttpUrl(trimmed);
    const ghUrl = /^github\.com$/i.test(url.hostname)
      ? /^\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?(?:\/.*)?$/i.exec(url.pathname)
      : null;
    if (ghUrl) {
      return {
        kind: 'github',
        raw: trimmed,
        normalized: `https://github.com/${ghUrl[1]}/${ghUrl[2]}`,
        owner: ghUrl[1],
        repo: ghUrl[2],
      };
    }
    return {
      kind: 'url',
      raw: trimmed,
      normalized: url.toString(),
    };
  }

  const schemeMatch = /^([a-z][a-z0-9+.-]*):/i.exec(trimmed);
  if (schemeMatch) {
    throw new Error(`Blocked protocol '${schemeMatch[1]}:'. Only http:, https:, github:, and npm: are supported.`);
  }

  if (
    !/\s/.test(trimmed) &&
    /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/.*)?$/i.test(trimmed) &&
    !/\.(js|mjs|cjs|bin|apk|sol|pcapng|pcap|asar|wasm|pyc|beam|nupkg|exe|dll|so|elf|plist)$/i.test(trimmed)
  ) {
    const url = validateExternalHttpUrl(`https://${trimmed}`);
    return {
      kind: 'url',
      raw: trimmed,
      normalized: url.toString(),
    };
  }

  return {
    kind: 'concept',
    raw: trimmed,
    normalized: trimmed,
  };
}

export function extractReaDirective(command: string): {
  target: string;
  instructions?: string;
} | null {
  const trimmed = command.trim();
  if (!trimmed) return null;

  const strippedPrefix = trimmed
    .replace(/^(?:hey\s+)?jarvis[\s,:-]+/i, '')
    .replace(/^(?:can|could|would|will)\s+you\s+(?:please\s+)?/i, '')
    .replace(/^i\s+(?:want|need)\s+you\s+to\s+/i, '')
    .replace(/^please\s+/i, '')
    .trim();

  // Reject normal English "Re: subject" email-style prefixes
  if (/^re:/i.test(strippedPrefix)) {
    return null;
  }

  const verbPattern =
    /^(?:rea|r\.e\.?|re|reverse[\s-]+engineer|reconstruct|rebuild|clone|inspect\s+and\s+rebuild|analyze\s+and\s+rebuild|(?:build|create|make)\s+(?:a\s+|an\s+|me\s+)?(?:a\s+|an\s+)?(?:clean[\s-]+room\s+)?(?:version|replica|clone)\s+of)(?:\s+(?:this\s+|the\s+|external\s+|an?\s+)?(?:app|website|site|web\s+app|repo|repository|package|target)(?:\s+(?:called|named|for|of))?)?\s*[:\-]?\s+(.+)$/i;

  const match = verbPattern.exec(strippedPrefix);
  if (!match?.[1]) {
    return null;
  }

  let body = match[1].trim();
  if (!body) return null;

  // Prevent "re what / re mode / re status" false positives
  if (/^(?:what|why|how|when|where|which|who|is|are|was|were|status|logs|artifacts|doctor|mode|lab)\b/i.test(body)) {
    return null;
  }

  const tokenMatch =
    /^((?:https?:\/\/\S+|github:[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\.git)?|npm:@?[a-z0-9_.-]+(?:\/[a-z0-9_.-]+)?))(?:\s+[,;-]?\s*(.+))?$/i.exec(
      body,
    );
  if (tokenMatch) {
    return {
      target: tokenMatch[1].trim(),
      instructions: tokenMatch[2]?.trim() || undefined,
    };
  }

  // Separate trailing instructions after " with ..." / " featuring ..." if preceded by an app name
  let instructions: string | undefined;
  const instrMatch = /^(.+?)\s+(with\s+.+|featuring\s+.+)$/i.exec(body);
  if (instrMatch?.[1] && instrMatch[2] && instrMatch[1].split(/\s+/).length <= 4) {
    body = instrMatch[1].trim();
    instructions = instrMatch[2].trim();
  }

  body = body
    .replace(/^(?:the|this|an?)\s+/i, '')
    .replace(/\s+and\s+(?:build|rebuild|reconstruct|open)\b.*$/i, '')
    .trim();
  if (!body || /^(status|logs|artifacts|doctor|mode|it|that|this)$/i.test(body)) {
    return null;
  }

  return { target: body, instructions };
}
