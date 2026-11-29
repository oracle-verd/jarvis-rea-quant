import vm from 'node:vm';

export interface HtmlSandboxVerification {
  ok: boolean;
  errors: string[];
  scriptCount: number;
}

const UNSAFE_SANDBOX_APIS: Array<{ pattern: RegExp; message: string }> = [
  {
    pattern: /\b(?:window\.)?localStorage\b/,
    message: 'Uses localStorage, which throws SecurityError inside opaque-origin sandboxed tabs.',
  },
  {
    pattern: /\b(?:window\.)?sessionStorage\b/,
    message: 'Uses sessionStorage, which throws SecurityError inside opaque-origin sandboxed tabs.',
  },
  {
    pattern: /\bdocument\.cookie\b/,
    message: 'Accesses document.cookie, which is blocked inside opaque-origin sandboxed tabs.',
  },
  {
    pattern: /\b(?:window\.)?(?:alert|confirm|prompt)\s*\(/,
    message: 'Calls alert/confirm/prompt, which are disallowed in embedded or sandboxed UI.',
  },
  {
    pattern: /\bwindow\.open\s*\(/,
    message: 'Calls window.open(), which is blocked inside sandboxed tabs.',
  },
  {
    pattern: /\b(?:window\.top|top\.location|parent\.location)\b/,
    message: 'Attempts cross-frame top/parent navigation.',
  },
];

const EXTERNAL_ASSET_PATTERNS: Array<{ pattern: RegExp; message: string }> = [
  {
    pattern: /https?:\/\/(?:images\.unsplash\.com|picsum\.photos|via\.placeholder\.com|placeholder\.com)/i,
    message: 'References fragile external placeholder image URL.',
  },
  {
    pattern: /<script[^>]+src=["']https?:\/\//i,
    message: 'Includes external <script src="http..."> dependency instead of self-contained JS.',
  },
];

export function verifyCleanRoomHtml(html: string): HtmlSandboxVerification {
  const errors: string[] = [];
  const trimmed = html.trim();

  if (!/<!doctype\s+html/i.test(trimmed) && !/<html\b/i.test(trimmed)) {
    errors.push('Missing <!DOCTYPE html> or <html> opening tag.');
  }
  if (!/<\/html>\s*$/i.test(trimmed)) {
    errors.push('Missing closing </html> tag (output appears truncated).');
  }
  if (!/<body\b/i.test(trimmed) || !/<\/body>/i.test(trimmed)) {
    errors.push('Missing balanced <body>...</body> structure.');
  }

  for (const check of EXTERNAL_ASSET_PATTERNS) {
    if (check.pattern.test(trimmed)) {
      errors.push(check.message);
    }
  }

  const scriptRe = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null;
  let scriptCount = 0;

  while ((match = scriptRe.exec(trimmed)) !== null) {
    const attrs = match[1] ?? '';
    const code = (match[2] ?? '').trim();

    if (/\bsrc\s*=/i.test(attrs)) continue;
    if (/type=["']application\/(?:json|ld\+json)["']/i.test(attrs)) continue;
    if (!code) continue;

    scriptCount++;

    try {
      new vm.Script(code, { filename: `clean_room_script_${scriptCount}.js` });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      errors.push(`JavaScript syntax error in <script> #${scriptCount}: ${msg}`);
    }

    for (const rule of UNSAFE_SANDBOX_APIS) {
      if (rule.pattern.test(code)) {
        errors.push(`Script #${scriptCount}: ${rule.message}`);
      }
    }
  }

  if (scriptCount === 0) {
    errors.push('Missing inline <script> logic; application has no interactive behavior.');
  }

  return {
    ok: errors.length === 0,
    errors,
    scriptCount,
  };
}
