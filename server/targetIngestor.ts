import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import {
  isPrivateOrReservedIp,
  parseTargetSpecifier,
  type TargetKind,
  validateExternalHttpUrl,
} from '../src/lib/targetSecurity.ts';
import { getTargetsDir, resolveSafeChildPath, saveArtifact } from './store.ts';

export interface AcquiredTarget {
  targetId: string;
  targetInput: string;
  kind: TargetKind;
  title: string;
  artifactName: string;
  targetDir: string;
  summaryText: string;
  sourceSamples: Array<{ name: string; content: string }>;
}

const FETCH_TIMEOUT_MS = 10_000;
const MAX_REDIRECTS = 3;

async function assertHostnamePublic(hostname: string): Promise<void> {
  const unbracketed =
    hostname.startsWith('[') && hostname.endsWith(']') ? hostname.slice(1, -1) : hostname;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(unbracketed) || unbracketed.includes(':')) {
    if (isPrivateOrReservedIp(unbracketed)) {
      throw new Error(`Blocked private or loopback IP '${unbracketed}'.`);
    }
    return;
  }

  const records = await dns.lookup(hostname, { all: true });
  if (!records || records.length === 0) {
    throw new Error(`DNS resolution returned no addresses for '${hostname}'.`);
  }
  for (const rec of records) {
    if (isPrivateOrReservedIp(rec.address)) {
      throw new Error(`Blocked target resolving to private/reserved IP '${rec.address}'.`);
    }
  }
}

async function safeFetchText(rawUrl: string, maxBytes = 800_000, accept = '*/*'): Promise<{
  finalUrl: string;
  contentType: string;
  body: string;
}> {
  let currentUrl = validateExternalHttpUrl(rawUrl).toString();

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const parsed = validateExternalHttpUrl(currentUrl);
    await assertHostnamePublic(parsed.hostname);

    const resp = await fetch(currentUrl, {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: {
        'User-Agent': 'JARVIS-REA-Inspector/1.0 (+https://github.com/morluto/rea)',
        Accept: accept,
      },
    });

    if (resp.status >= 300 && resp.status < 400) {
      const loc = resp.headers.get('location');
      if (!loc) {
        throw new Error(`Redirect (${resp.status}) missing Location header.`);
      }
      currentUrl = new URL(loc, currentUrl).toString();
      continue;
    }

    if (!resp.ok) {
      throw new Error(`External target returned HTTP ${resp.status} for ${currentUrl}`);
    }

    const contentType = resp.headers.get('content-type') ?? '';
    const reader = resp.body?.getReader();
    if (!reader) {
      return { finalUrl: currentUrl, contentType, body: '' };
    }

    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          chunks.push(value.subarray(0, value.byteLength - (total - maxBytes)));
          await reader.cancel();
          break;
        }
        chunks.push(value);
      }
    }

    const merged = Buffer.concat(chunks.map((c) => Buffer.from(c)));
    return {
      finalUrl: currentUrl,
      contentType,
      body: merged.toString('utf8'),
    };
  }

  throw new Error('Exceeded maximum redirect limit while fetching external target.');
}

function slugify(value: string): string {
  const cleaned = value
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 36);
  return cleaned || 'target_app';
}

function stripTags(raw: string): string {
  return raw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

function extractMetaContent(html: string, attrName: string, attrValue: string): string {
  const escaped = attrValue.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re1 = new RegExp(
    `<meta[^>]+${attrName}=["']${escaped}["'][^>]+content=["']([^"']*)["']`,
    'i',
  );
  const re2 = new RegExp(
    `<meta[^>]+content=["']([^"']*)["'][^>]+${attrName}=["']${escaped}["']`,
    'i',
  );
  const m = re1.exec(html) ?? re2.exec(html);
  return m?.[1]?.trim() ?? '';
}

function extractCssDesignTokens(cssText: string): {
  colors: string[];
  cssVariables: Record<string, string>;
  fontFamilies: string[];
} {
  const colorCounts = new Map<string, number>();
  const colorRe = /(#[0-9a-f]{3,8}\b|rgba?\([^)]+\))/gi;
  let m: RegExpExecArray | null;
  while ((m = colorRe.exec(cssText)) !== null) {
    const val = m[1].toLowerCase();
    colorCounts.set(val, (colorCounts.get(val) ?? 0) + 1);
  }
  const colors = [...colorCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 14)
    .map(([c]) => c);

  const cssVariables: Record<string, string> = {};
  const varRe = /(--[a-z0-9_-]{2,48})\s*:\s*([^;{}]{1,90});/gi;
  while ((m = varRe.exec(cssText)) !== null && Object.keys(cssVariables).length < 18) {
    cssVariables[m[1]] = m[2].trim();
  }

  const fonts = new Set<string>();
  const fontRe = /font-family\s*:\s*([^;{}]{3,120})/gi;
  while ((m = fontRe.exec(cssText)) !== null && fonts.size < 6) {
    const f = m[1].trim().replace(/\s+/g, ' ');
    if (f) fonts.add(f);
  }

  return {
    colors,
    cssVariables,
    fontFamilies: [...fonts],
  };
}

function discoverApiEndpoints(text: string): string[] {
  const found = new Set<string>();
  const re = /(["'`])(\/(?:api|v[1-4]|graphql|auth|rest|rpc|trpc)[a-zA-Z0-9_./:-]{1,90})\1/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null && found.size < 20) {
    const p = m[2];
    if (!/\.(png|jpg|svg|css|woff2?|ico)$/i.test(p)) {
      found.add(p);
    }
  }
  return [...found];
}

function extractHtmlSignals(html: string, baseUrl: string): {
  title: string;
  description: string;
  ogTitle: string;
  ogDescription: string;
  themeColor: string;
  manifestUrl: string | null;
  stylesheetUrls: string[];
  inlineStyles: string[];
  scriptUrls: string[];
  inlineScripts: string[];
  headings: string[];
  navLinks: Array<{ label: string; href: string }>;
  interactiveControls: string[];
  jsonLdTypes: string[];
  hasNextData: boolean;
  hasNuxtData: boolean;
  linksCount: number;
  formsCount: number;
} {
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const title = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : baseUrl;

  const description = extractMetaContent(html, 'name', 'description');
  const ogTitle = extractMetaContent(html, 'property', 'og:title');
  const ogDescription = extractMetaContent(html, 'property', 'og:description');
  const themeColor = extractMetaContent(html, 'name', 'theme-color');

  const stylesheetUrls: string[] = [];
  let manifestUrl: string | null = null;
  const linkRe = /<link\b([^>]*)>/gi;
  let match: RegExpExecArray | null;
  while ((match = linkRe.exec(html)) !== null) {
    const attrs = match[1] ?? '';
    const relMatch = /\brel=["']([^"']+)["']/i.exec(attrs);
    const hrefMatch = /\bhref=["']([^"']+)["']/i.exec(attrs);
    if (!hrefMatch?.[1] || !relMatch?.[1]) continue;
    const rel = relMatch[1].toLowerCase();
    try {
      const resolved = new URL(hrefMatch[1], baseUrl).toString();
      if (rel.includes('stylesheet') && !stylesheetUrls.includes(resolved) && stylesheetUrls.length < 4) {
        stylesheetUrls.push(resolved);
      } else if (rel.includes('manifest') && !manifestUrl) {
        manifestUrl = resolved;
      }
    } catch {
      // Ignore malformed href
    }
  }

  const inlineStyles: string[] = [];
  const styleRe = /<style\b[^>]*>([\s\S]*?)<\/style>/gi;
  while ((match = styleRe.exec(html)) !== null && inlineStyles.length < 4) {
    const css = match[1]?.trim();
    if (css) inlineStyles.push(css.slice(0, 35_000));
  }

  const scriptUrls: string[] = [];
  const inlineScripts: string[] = [];
  const scriptRe = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  while ((match = scriptRe.exec(html)) !== null) {
    const attrs = match[1] ?? '';
    const srcMatch = /\bsrc=["']([^"']+)["']/i.exec(attrs);
    if (srcMatch?.[1]) {
      try {
        const resolved = new URL(srcMatch[1], baseUrl).toString();
        if (!scriptUrls.includes(resolved) && scriptUrls.length < 6) {
          scriptUrls.push(resolved);
        }
      } catch {
        // Ignore invalid script src
      }
    } else if (match[2]?.trim()) {
      if (inlineScripts.length < 5) {
        inlineScripts.push(match[2].trim().slice(0, 40_000));
      }
    }
  }

  const headings: string[] = [];
  const hRe = /<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/gi;
  while ((match = hRe.exec(html)) !== null && headings.length < 14) {
    const text = stripTags(match[1]);
    if (text) headings.push(text.slice(0, 120));
  }

  const navLinks: Array<{ label: string; href: string }> = [];
  const anchorRe = /<a\b[^>]+href=["']([^"'#][^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi;
  while ((match = anchorRe.exec(html)) !== null && navLinks.length < 14) {
    const label = stripTags(match[2]).slice(0, 48);
    if (label && !navLinks.some((n) => n.label === label)) {
      navLinks.push({ label, href: match[1].slice(0, 90) });
    }
  }

  const interactiveControls: string[] = [];
  const btnRe = /<button\b[^>]*>([\s\S]*?)<\/button>/gi;
  while ((match = btnRe.exec(html)) !== null && interactiveControls.length < 18) {
    const text = stripTags(match[1]).slice(0, 48);
    if (text && !interactiveControls.includes(text)) {
      interactiveControls.push(`button:${text}`);
    }
  }
  const inpRe = /<input\b([^>]*)>/gi;
  while ((match = inpRe.exec(html)) !== null && interactiveControls.length < 18) {
    const attrs = match[1] ?? '';
    const ph = /\bplaceholder=["']([^"']+)["']/i.exec(attrs)?.[1];
    const tp = /\btype=["']([^"']+)["']/i.exec(attrs)?.[1] ?? 'text';
    if (ph) interactiveControls.push(`input(${tp}):${ph.slice(0, 40)}`);
  }

  const jsonLdTypes: string[] = [];
  const ldRe = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  while ((match = ldRe.exec(html)) !== null && jsonLdTypes.length < 6) {
    try {
      const parsed = JSON.parse(match[1]) as { '@type'?: string | string[] };
      if (parsed?.['@type']) {
        const types = Array.isArray(parsed['@type']) ? parsed['@type'] : [parsed['@type']];
        for (const t of types) {
          if (typeof t === 'string' && !jsonLdTypes.includes(t)) jsonLdTypes.push(t);
        }
      }
    } catch {
      // Ignore invalid JSON-LD
    }
  }

  const hasNextData = /id=["']__NEXT_DATA__["']/.test(html);
  const hasNuxtData = /window\.__NUXT__|id=["']__NUXT_DATA__["']/.test(html);
  const linksCount = (html.match(/<a\b/gi) ?? []).length;
  const formsCount = (html.match(/<(form|input|button|select)\b/gi) ?? []).length;

  return {
    title,
    description,
    ogTitle,
    ogDescription,
    themeColor,
    manifestUrl,
    stylesheetUrls,
    inlineStyles,
    scriptUrls,
    inlineScripts,
    headings,
    navLinks,
    interactiveControls,
    jsonLdTypes,
    hasNextData,
    hasNuxtData,
    linksCount,
    formsCount,
  };
}

export async function acquireExternalTarget(targetInput: string): Promise<AcquiredTarget> {
  const parsed = parseTargetSpecifier(targetInput);
  const hash = crypto.createHash('sha256').update(parsed.normalized).digest('hex').slice(0, 6);
  const slug = slugify(parsed.normalized);
  const targetId = `${slug}_${hash}`;
  const targetDir = resolveSafeChildPath(getTargetsDir(), targetId);
  fs.mkdirSync(targetDir, { recursive: true });

  const sourceSamples: Array<{ name: string; content: string }> = [];

  if (parsed.kind === 'url') {
    const page = await safeFetchText(parsed.normalized, 700_000, 'text/html,application/xhtml+xml,*/*');
    const signals = extractHtmlSignals(page.body, page.finalUrl);

    fs.writeFileSync(resolveSafeChildPath(targetDir, 'index.html'), page.body, 'utf8');
    sourceSamples.push({ name: 'index.html', content: page.body.slice(0, 14_000) });

    let cssCorpus = signals.inlineStyles.join('\n\n');
    let cssIdx = 0;
    for (const cssUrl of signals.stylesheetUrls.slice(0, 4)) {
      try {
        const cssResp = await safeFetchText(cssUrl, 200_000, 'text/css,*/*');
        cssIdx++;
        cssCorpus += `\n\n/* ${cssUrl} */\n` + cssResp.body;
        if (cssIdx <= 2) {
          sourceSamples.push({ name: `style_${cssIdx}.css`, content: cssResp.body.slice(0, 5_000) });
        }
      } catch {
        // Ignore blocked third-party stylesheet CDN
      }
    }
    if (cssCorpus.trim()) {
      fs.writeFileSync(resolveSafeChildPath(targetDir, 'recovered_styles.css'), cssCorpus.slice(0, 400_000), 'utf8');
    }

    const designTokens = extractCssDesignTokens(cssCorpus);
    const designTokensJson = JSON.stringify(
      {
        themeColor: signals.themeColor || null,
        ...designTokens,
      },
      null,
      2,
    );
    fs.writeFileSync(resolveSafeChildPath(targetDir, 'design_tokens.json'), designTokensJson, 'utf8');
    sourceSamples.push({ name: 'design_tokens.json', content: designTokensJson });

    if (signals.inlineScripts.length > 0) {
      const combinedInline = signals.inlineScripts.join('\n\n// --- next inline script ---\n\n');
      fs.writeFileSync(resolveSafeChildPath(targetDir, 'inline_scripts.js'), combinedInline, 'utf8');
      sourceSamples.push({ name: 'inline_scripts.js', content: combinedInline.slice(0, 9_000) });
    }

    const endpointSet = new Set<string>(discoverApiEndpoints(signals.inlineScripts.join('\n')));
    const recoveredSourceMaps: string[] = [];

    let scriptIndex = 0;
    for (const sUrl of signals.scriptUrls.slice(0, 6)) {
      try {
        const jsResp = await safeFetchText(sUrl, 350_000, 'application/javascript,text/javascript,*/*');
        scriptIndex++;
        const scriptName = `bundle_${scriptIndex}.js`;
        fs.writeFileSync(resolveSafeChildPath(targetDir, scriptName), jsResp.body, 'utf8');
        if (scriptIndex <= 3) {
          sourceSamples.push({ name: scriptName, content: jsResp.body.slice(0, 8_000) });
        }
        for (const ep of discoverApiEndpoints(jsResp.body)) {
          endpointSet.add(ep);
        }
        const mapMatch = /\/\/[@#]\s*sourceMappingURL=([^\s]+)/.exec(jsResp.body.slice(-500));
        if (mapMatch?.[1] && !mapMatch[1].startsWith('data:')) {
          try {
            const mapUrl = new URL(mapMatch[1], jsResp.finalUrl).toString();
            recoveredSourceMaps.push(mapUrl);
          } catch {
            // Ignore invalid map URL
          }
        }
      } catch {
        // Skip unreachable/blocked third-party CDN scripts cleanly
      }
    }

    const summaryManifest = {
      kind: 'url',
      url: page.finalUrl,
      title: signals.title,
      ogTitle: signals.ogTitle || undefined,
      description: signals.description || signals.ogDescription,
      frameworkHints: {
        nextJs: signals.hasNextData,
        nuxt: signals.hasNuxtData,
        jsonLdTypes: signals.jsonLdTypes,
        manifestUrl: signals.manifestUrl,
      },
      designTokens: {
        themeColor: signals.themeColor || undefined,
        colors: designTokens.colors,
        fontFamilies: designTokens.fontFamilies,
        cssVariables: designTokens.cssVariables,
      },
      headings: signals.headings,
      navLinks: signals.navLinks,
      interactiveControls: signals.interactiveControls,
      linksCount: signals.linksCount,
      formsOrControlsCount: signals.formsCount,
      scriptUrls: signals.scriptUrls,
      discoveredEndpoints: [...endpointSet],
      sourceMapReferences: recoveredSourceMaps,
      acquiredFiles: fs.readdirSync(targetDir),
    };
    const manifestJson = JSON.stringify(summaryManifest, null, 2);
    fs.writeFileSync(resolveSafeChildPath(targetDir, 'web_target_manifest.json'), manifestJson, 'utf8');
    sourceSamples.push({ name: 'web_target_manifest.json', content: manifestJson.slice(0, 10_000) });

    const artifactName = `${slug}_${hash}_web.json`;
    saveArtifact(artifactName, Buffer.from(manifestJson, 'utf8').toString('base64'));

    return {
      targetId,
      targetInput: parsed.normalized,
      kind: 'url',
      title: signals.title || parsed.normalized,
      artifactName,
      targetDir,
      summaryText:
        `Acquired ${page.finalUrl} (${scriptIndex} JS bundles, ${cssIdx} stylesheets, ${designTokens.colors.length} color tokens, ` +
        `${endpointSet.size} API routes, ${signals.formsCount} interactive controls).`,
      sourceSamples,
    };
  }

  if (parsed.kind === 'github' && parsed.owner && parsed.repo) {
    const repoMetaResp = await safeFetchText(
      `https://api.github.com/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}`,
      300_000,
      'application/vnd.github+json',
    );
    const repoMeta = JSON.parse(repoMetaResp.body) as {
      full_name?: string;
      description?: string;
      default_branch?: string;
      language?: string;
      topics?: string[];
      homepage?: string;
    };
    const branch = repoMeta.default_branch || 'main';

    let files: string[] = [];
    try {
      const treeResp = await safeFetchText(
        `https://api.github.com/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
        5_000_000,
        'application/vnd.github+json',
      );
      const treeJson = JSON.parse(treeResp.body) as {
        tree?: Array<{ path: string; type: string; size?: number }>;
      };
      files = (treeJson.tree ?? [])
        .filter((entry) => entry.type === 'blob' && (entry.size ?? 0) < 250_000)
        .map((entry) => entry.path);
    } catch {
      const rootResp = await safeFetchText(
        `https://api.github.com/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}/contents`,
        1_000_000,
        'application/vnd.github+json',
      );
      const entries = JSON.parse(rootResp.body) as Array<{ path: string; type: string; size?: number }>;
      files = (Array.isArray(entries) ? entries : [])
        .filter((entry) => entry.type === 'file' && (entry.size ?? 0) < 250_000)
        .map((entry) => entry.path);
    }

    const priorityPatterns = [
      /^package\.json$/i,
      /^readme\.md$/i,
      /^index\.html$/i,
      /^src\/(App|main|index)\.(tsx?|jsx?|html)$/i,
      /^(app|main|index|server)\.(tsx?|jsx?|py)$/i,
      /(?:openapi|swagger).*\.json$/i,
      /\.graphql$/i,
    ];
    const selectedPaths: string[] = [];
    for (const pat of priorityPatterns) {
      for (const p of files) {
        if (pat.test(p) && !selectedPaths.includes(p) && selectedPaths.length < 8) {
          selectedPaths.push(p);
        }
      }
    }
    if (selectedPaths.length < 5) {
      for (const p of files) {
        if (/\.(js|mjs|ts|tsx|jsx|html|json|css)$/i.test(p) && !selectedPaths.includes(p) && selectedPaths.length < 8) {
          selectedPaths.push(p);
        }
      }
    }

    for (const relFile of selectedPaths) {
      try {
        const rawUrl = `https://raw.githubusercontent.com/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}/${encodeURIComponent(branch)}/${relFile}`;
        const fileResp = await safeFetchText(rawUrl, 250_000, 'text/plain,*/*');
        const safeFlat = relFile.replaceAll('/', '__').replace(/[^a-zA-Z0-9._-]/g, '_');
        fs.writeFileSync(resolveSafeChildPath(targetDir, safeFlat), fileResp.body, 'utf8');
        sourceSamples.push({ name: relFile, content: fileResp.body.slice(0, 10_000) });
      } catch {
        // Skip unreadable files cleanly
      }
    }

    const repoSummary = {
      kind: 'github',
      repo: repoMeta.full_name ?? `${parsed.owner}/${parsed.repo}`,
      description: repoMeta.description ?? '',
      language: repoMeta.language ?? 'unknown',
      defaultBranch: branch,
      homepage: repoMeta.homepage ?? '',
      totalFilesInTree: files.length,
      sampleFiles: files.slice(0, 60),
      downloadedSamples: sourceSamples.map((s) => s.name),
    };
    const manifestJson = JSON.stringify(repoSummary, null, 2);
    fs.writeFileSync(resolveSafeChildPath(targetDir, 'github_manifest.json'), manifestJson, 'utf8');

    const artifactName = `${slug}_${hash}_repo.json`;
    saveArtifact(artifactName, Buffer.from(manifestJson, 'utf8').toString('base64'));

    return {
      targetId,
      targetInput: parsed.normalized,
      kind: 'github',
      title: repoMeta.full_name ?? `${parsed.owner}/${parsed.repo}`,
      artifactName,
      targetDir,
      summaryText: `Acquired GitHub repository ${repoSummary.repo} (${files.length} files indexed, ${sourceSamples.length} key source files staged).`,
      sourceSamples,
    };
  }

  if (parsed.kind === 'npm' && parsed.packageName) {
    const pkgResp = await safeFetchText(
      `https://registry.npmjs.org/${encodeURIComponent(parsed.packageName)}/latest`,
      400_000,
      'application/json',
    );
    const pkgMeta = JSON.parse(pkgResp.body) as {
      name?: string;
      version?: string;
      description?: string;
      main?: string;
      module?: string;
      bin?: unknown;
      dependencies?: Record<string, string>;
      repository?: { url?: string };
      homepage?: string;
    };

    const pkgSummary = {
      kind: 'npm',
      name: pkgMeta.name ?? parsed.packageName,
      version: pkgMeta.version ?? 'latest',
      description: pkgMeta.description ?? '',
      main: pkgMeta.main ?? '',
      module: pkgMeta.module ?? '',
      bin: pkgMeta.bin ?? null,
      dependencies: pkgMeta.dependencies ?? {},
      homepage: pkgMeta.homepage ?? '',
      repository: pkgMeta.repository?.url ?? '',
    };
    const manifestJson = JSON.stringify(pkgSummary, null, 2);
    fs.writeFileSync(resolveSafeChildPath(targetDir, 'package_manifest.json'), manifestJson, 'utf8');
    sourceSamples.push({ name: 'package.json', content: manifestJson });

    const artifactName = `${slug}_${hash}_npm.json`;
    saveArtifact(artifactName, Buffer.from(manifestJson, 'utf8').toString('base64'));

    return {
      targetId,
      targetInput: `npm:${pkgSummary.name}`,
      kind: 'npm',
      title: `${pkgSummary.name}@${pkgSummary.version}`,
      artifactName,
      targetDir,
      summaryText: `Acquired npm package ${pkgSummary.name}@${pkgSummary.version} (${Object.keys(pkgSummary.dependencies).length} dependencies).`,
      sourceSamples,
    };
  }

  const conceptSpec = {
    kind: 'concept',
    requestedApp: parsed.normalized,
    mode: 'clean-room-full-product-reconstruction',
    requirements: [
      'Complete interactive architecture faithful to the named product workflows',
      'Synthetic non-infringing catalog/dataset (no proprietary copyrighted media or credentials)',
      'Zero external CDN scripts or placeholder image URLs; inline SVG artwork / procedural Canvas',
      'In-memory state isolated cleanly for opaque-origin sandboxed tabs',
    ],
  };
  const specJson = JSON.stringify(conceptSpec, null, 2);
  fs.writeFileSync(resolveSafeChildPath(targetDir, 'app_spec.json'), specJson, 'utf8');
  sourceSamples.push({ name: 'app_spec.json', content: specJson });

  const artifactName = `${slug}_${hash}_spec.json`;
  saveArtifact(artifactName, Buffer.from(specJson, 'utf8').toString('base64'));

  return {
    targetId,
    targetInput: parsed.normalized,
    kind: 'concept',
    title: parsed.normalized,
    artifactName,
    targetDir,
    summaryText: `Staged clean-room product architecture spec for '${parsed.normalized}'.`,
    sourceSamples,
  };
}
