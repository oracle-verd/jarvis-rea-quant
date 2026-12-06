import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  buildTradingViewEmbedUrl,
  buildWeltradeEmbedUrl,
  isWeltradeSymbol,
  normalizeTradingViewSymbol,
  TV_TIMEFRAMES,
} from '../src/lib/ictDexter.ts';

const execFileAsync = promisify(execFile);

const ALLOWED_CHART_HOSTS = new Set([
  'weltradecharts.com',
  'www.weltradecharts.com',
  's.tradingview.com',
  'www.tradingview.com',
]);

const CHROMIUM_CANDIDATES = [
  process.env.JARVIS_CHROMIUM_BIN ?? '',
  '/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell',
  '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/google-chrome',
].filter(Boolean);

export interface ChartPixelCaptureResult {
  ok: boolean;
  symbol: string;
  timeframe: string;
  source: 'weltrade' | 'tradingview';
  embedUrl: string;
  mimeType: 'image/png';
  dataBase64: string;
  previewUrl: string;
  byteLength: number;
  capturedAtUtc: string;
  cached: boolean;
  error?: string;
}

interface CachedCapture {
  expiresAt: number;
  result: ChartPixelCaptureResult;
}

const captureCache = new Map<string, CachedCapture>();
const inFlightCaptures = new Map<string, Promise<ChartPixelCaptureResult>>();

export function findHeadlessChromiumBinary(): string | null {
  for (const candidate of CHROMIUM_CANDIDATES) {
    try {
      if (fs.existsSync(candidate)) {
        return candidate;
      }
    } catch {
      // Try next candidate
    }
  }
  return null;
}

export function validateAllowedChartUrl(rawUrl: string): string {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:') {
    throw new Error('Only https:// chart endpoints are allowed.');
  }
  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_CHART_HOSTS.has(host)) {
    throw new Error(`Disallowed chart host '${host}'.`);
  }
  return parsed.toString();
}

export function resolveSafeChartTarget(params: {
  symbol: string;
  timeframe?: string;
  theme?: 'dark' | 'light';
}): {
  canonicalSymbol: string;
  slotName: string;
  source: 'weltrade' | 'tradingview';
  embedUrl: string;
} {
  const canonicalSymbol = normalizeTradingViewSymbol(params.symbol || 'CAPITALCOM:US100');
  const rawTf = String(params.timeframe ?? '5M').trim().toUpperCase();
  const matchedTf =
    TV_TIMEFRAMES.find(
      (t) => t.slotName.toUpperCase() === rawTf || t.label.toUpperCase() === rawTf,
    ) ?? TV_TIMEFRAMES.find((t) => t.slotName === '5M')!;
  const theme = params.theme === 'light' ? 'light' : 'dark';
  const source: 'weltrade' | 'tradingview' = isWeltradeSymbol(canonicalSymbol)
    ? 'weltrade'
    : 'tradingview';

  const rawUrl =
    source === 'weltrade'
      ? buildWeltradeEmbedUrl({
          symbol: canonicalSymbol,
          interval: matchedTf.slotName,
          theme,
          lang: 'en',
        })
      : buildTradingViewEmbedUrl({
          symbol: canonicalSymbol,
          interval: matchedTf.tvInterval,
          theme,
          timezone: 'America/New_York',
          hideSideToolbar: true,
        });

  return {
    canonicalSymbol,
    slotName: matchedTf.slotName,
    source,
    embedUrl: validateAllowedChartUrl(rawUrl),
  };
}

export function clearChartCaptureCache(): void {
  captureCache.clear();
}

export async function captureRealChartPixels(params: {
  symbol: string;
  timeframe?: string;
  theme?: 'dark' | 'light';
  forceRefresh?: boolean;
  ttlMs?: number;
}): Promise<ChartPixelCaptureResult> {
  const target = resolveSafeChartTarget(params);
  const cacheKey = `${target.canonicalSymbol}|${target.slotName}|${params.theme ?? 'dark'}`;
  const ttlMs = Math.min(60_000, Math.max(4_000, params.ttlMs ?? 20_000));

  if (!params.forceRefresh) {
    const existing = captureCache.get(cacheKey);
    if (existing && existing.expiresAt > Date.now() && existing.result.ok) {
      return {
        ...existing.result,
        cached: true,
      };
    }
  }

  const pending = inFlightCaptures.get(cacheKey);
  if (pending) {
    return pending;
  }

  const job = (async (): Promise<ChartPixelCaptureResult> => {
    const bin = findHeadlessChromiumBinary();
    if (!bin) {
      return {
        ok: false,
        symbol: target.canonicalSymbol,
        timeframe: target.slotName,
        source: target.source,
        embedUrl: target.embedUrl,
        mimeType: 'image/png',
        dataBase64: '',
        previewUrl: '',
        byteLength: 0,
        capturedAtUtc: new Date().toISOString(),
        cached: false,
        error: 'Headless Chromium binary not available for real chart capture.',
      };
    }

    const tmpPath = path.join(
      os.tmpdir(),
      `jarvis-chart-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.png`,
    );

    try {
      await execFileAsync(
        bin,
        [
          '--headless',
          '--no-sandbox',
          '--disable-gpu',
          '--disable-dev-shm-usage',
          '--hide-scrollbars',
          '--window-size=1280,720',
          '--virtual-time-budget=4500',
          `--screenshot=${tmpPath}`,
          target.embedUrl,
        ],
        {
          timeout: 14_000,
          maxBuffer: 1024 * 1024,
        },
      );

      if (!fs.existsSync(tmpPath)) {
        throw new Error('Headless browser completed without writing chart screenshot.');
      }
      const bytes = fs.readFileSync(tmpPath);
      if (bytes.byteLength < 1024) {
        throw new Error('Captured chart screenshot was unexpectedly empty.');
      }

      const dataBase64 = bytes.toString('base64');
      const result: ChartPixelCaptureResult = {
        ok: true,
        symbol: target.canonicalSymbol,
        timeframe: target.slotName,
        source: target.source,
        embedUrl: target.embedUrl,
        mimeType: 'image/png',
        dataBase64,
        previewUrl: `data:image/png;base64,${dataBase64}`,
        byteLength: bytes.byteLength,
        capturedAtUtc: new Date().toISOString(),
        cached: false,
      };

      captureCache.set(cacheKey, {
        expiresAt: Date.now() + ttlMs,
        result,
      });

      return result;
    } catch (err) {
      return {
        ok: false,
        symbol: target.canonicalSymbol,
        timeframe: target.slotName,
        source: target.source,
        embedUrl: target.embedUrl,
        mimeType: 'image/png',
        dataBase64: '',
        previewUrl: '',
        byteLength: 0,
        capturedAtUtc: new Date().toISOString(),
        cached: false,
        error: err instanceof Error ? err.message : 'Chart pixel capture failed.',
      };
    } finally {
      try {
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      } catch {
        // Ignore temp cleanup failure
      }
      inFlightCaptures.delete(cacheKey);
    }
  })();

  inFlightCaptures.set(cacheKey, job);
  return job;
}
