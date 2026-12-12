import { type ChildProcess, execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import WebSocket from 'ws';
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

const POOL_IDLE_TTL_MS = 90_000;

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
  poolWarm?: boolean;
  captureLatencyMs?: number;
  error?: string;
}

export interface ChartChromiumPoolStatus {
  chromiumAvailable: boolean;
  chromiumBinary: string | null;
  poolWarm: boolean;
  totalCaptures: number;
  warmPoolCaptures: number;
  lastLatencyMs: number | null;
  avgLatencyMs: number | null;
  lastError: string | null;
}

interface CachedCapture {
  expiresAt: number;
  result: ChartPixelCaptureResult;
}

const captureCache = new Map<string, CachedCapture>();
const inFlightCaptures = new Map<string, Promise<ChartPixelCaptureResult>>();

class CdpClient {
  private ws: WebSocket;
  private nextId = 1;
  private pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  private eventListeners = new Map<string, Set<(params: Record<string, unknown>) => void>>();
  public closed = false;

  constructor(ws: WebSocket) {
    this.ws = ws;
    this.ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as {
          id?: number;
          method?: string;
          params?: Record<string, unknown>;
          result?: unknown;
          error?: { message?: string };
        };
        if (typeof msg.id === 'number') {
          const waiter = this.pending.get(msg.id);
          if (waiter) {
            this.pending.delete(msg.id);
            if (msg.error) {
              waiter.reject(new Error(msg.error.message || 'CDP command failed'));
            } else {
              waiter.resolve(msg.result ?? {});
            }
          }
        } else if (msg.method) {
          const listeners = this.eventListeners.get(msg.method);
          if (listeners) {
            for (const fn of listeners) {
              fn(msg.params ?? {});
            }
          }
        }
      } catch {
        // Ignore malformed CDP frames
      }
    });
    this.ws.on('close', () => {
      this.closed = true;
      for (const [, waiter] of this.pending.entries()) {
        waiter.reject(new Error('CDP WebSocket closed.'));
      }
      this.pending.clear();
    });
  }

  send<T = Record<string, unknown>>(
    method: string,
    params: Record<string, unknown> = {},
    sessionId?: string,
    timeoutMs = 10_000,
  ): Promise<T> {
    if (this.closed || this.ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error('CDP socket is not open.'));
    }
    const id = this.nextId++;
    const payload: Record<string, unknown> = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;

    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP timeout waiting for ${method}`));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: (v) => {
          clearTimeout(timer);
          resolve(v as T);
        },
        reject: (e) => {
          clearTimeout(timer);
          reject(e);
        },
      });
      this.ws.send(JSON.stringify(payload));
    });
  }

  waitForEvent(method: string, timeoutMs = 6_000): Promise<Record<string, unknown>> {
    return new Promise((resolve) => {
      const set = this.eventListeners.get(method) ?? new Set();
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        set.delete(handler);
        resolve({});
      }, timeoutMs);
      const handler = (params: Record<string, unknown>) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        set.delete(handler);
        resolve(params);
      };
      set.add(handler);
      this.eventListeners.set(method, set);
    });
  }

  close(): void {
    this.closed = true;
    try {
      this.ws.close();
    } catch {
      // Ignore close error
    }
  }
}

class PersistentChromiumPool {
  private child: ChildProcess | null = null;
  private cdp: CdpClient | null = null;
  private sessionId: string | null = null;
  private targetId: string | null = null;
  private bootPromise: Promise<void> | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private idleTimer: NodeJS.Timeout | null = null;
  private userDataDir: string | null = null;

  public totalCaptures = 0;
  public warmPoolCaptures = 0;
  public lastLatencyMs: number | null = null;
  private totalLatencyMs = 0;
  public lastError: string | null = null;

  isWarm(): boolean {
    return Boolean(this.child && !this.child.killed && this.cdp && !this.cdp.closed && this.sessionId);
  }

  private bumpIdleTimer(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => {
      this.shutdown();
    }, POOL_IDLE_TTL_MS);
    this.idleTimer.unref();
  }

  private async ensureBooted(bin: string): Promise<{ cdp: CdpClient; sessionId: string }> {
    if (this.isWarm() && this.cdp && this.sessionId) {
      this.bumpIdleTimer();
      return { cdp: this.cdp, sessionId: this.sessionId };
    }
    if (this.bootPromise) {
      await this.bootPromise;
      if (this.cdp && this.sessionId) {
        this.bumpIdleTimer();
        return { cdp: this.cdp, sessionId: this.sessionId };
      }
    }

    this.bootPromise = (async () => {
      this.shutdown();
      const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-cdp-profile-'));
      this.userDataDir = userDataDir;

      const args = [
        '--headless',
        '--no-sandbox',
        '--disable-gpu',
        '--disable-dev-shm-usage',
        '--hide-scrollbars',
        '--mute-audio',
        '--window-size=1280,720',
        '--remote-debugging-port=0',
        `--user-data-dir=${userDataDir}`,
        'about:blank',
      ];

      const child = spawn(bin, args, { stdio: ['ignore', 'ignore', 'pipe'] });
      this.child = child;

      const wsUrl = await new Promise<string>((resolve, reject) => {
        let stderrBuf = '';
        const timer = setTimeout(() => {
          reject(new Error('Timed out waiting for Chromium CDP endpoint.'));
        }, 9_000);

        child.stderr?.on('data', (chunk: Buffer) => {
          stderrBuf += chunk.toString('utf8');
          const match = stderrBuf.match(/DevTools listening on (ws:\/\/[^\s]+)/i);
          if (match) {
            clearTimeout(timer);
            resolve(match[1]);
          }
        });

        child.once('exit', (code) => {
          clearTimeout(timer);
          reject(new Error(`Chromium pool exited early (code ${code ?? 'null'}).`));
        });
      });

      const ws = await new Promise<WebSocket>((resolve, reject) => {
        const sock = new WebSocket(wsUrl);
        const t = setTimeout(() => reject(new Error('Timed out connecting to Chromium CDP socket.')), 5_000);
        sock.once('open', () => {
          clearTimeout(t);
          resolve(sock);
        });
        sock.once('error', (err) => {
          clearTimeout(t);
          reject(err);
        });
      });

      const cdp = new CdpClient(ws);
      this.cdp = cdp;

      const created = await cdp.send<{ targetId: string }>('Target.createTarget', {
        url: 'about:blank',
      });
      this.targetId = created.targetId;
      const attached = await cdp.send<{ sessionId: string }>('Target.attachToTarget', {
        targetId: created.targetId,
        flatten: true,
      });
      this.sessionId = attached.sessionId;

      await cdp.send('Page.enable', {}, this.sessionId);
      await cdp.send(
        'Emulation.setDeviceMetricsOverride',
        {
          width: 1280,
          height: 720,
          deviceScaleFactor: 1,
          mobile: false,
        },
        this.sessionId,
      );

      child.once('exit', () => {
        this.cdp?.close();
        this.cdp = null;
        this.sessionId = null;
        this.child = null;
      });

      this.bumpIdleTimer();
    })();

    try {
      await this.bootPromise;
    } finally {
      this.bootPromise = null;
    }

    if (!this.cdp || !this.sessionId) {
      throw new Error('Failed to initialize warm Chromium CDP session.');
    }
    return { cdp: this.cdp, sessionId: this.sessionId };
  }

  capture(bin: string, embedUrl: string): Promise<{ pngBase64: string; wasWarm: boolean; latencyMs: number }> {
    const run = async (): Promise<{ pngBase64: string; wasWarm: boolean; latencyMs: number }> => {
      const startedAt = Date.now();
      const wasWarm = this.isWarm();
      const { cdp, sessionId } = await this.ensureBooted(bin);

      const loadWaiter = cdp.waitForEvent('Page.loadEventFired', 6_500);
      await cdp.send('Page.navigate', { url: embedUrl }, sessionId, 9_000);
      await loadWaiter;
      // Allow canvas/TradingView/Weltrade chart widgets brief settle after loadEventFired
      await new Promise((r) => setTimeout(r, 1_100));

      const shot = await cdp.send<{ data?: string }>(
        'Page.captureScreenshot',
        { format: 'png', fromSurface: true },
        sessionId,
        8_000,
      );
      const data = String(shot.data ?? '');
      if (data.length < 512) {
        throw new Error('Warm CDP screenshot returned empty frame.');
      }

      const latencyMs = Math.max(1, Date.now() - startedAt);
      this.totalCaptures += 1;
      if (wasWarm) this.warmPoolCaptures += 1;
      this.lastLatencyMs = latencyMs;
      this.totalLatencyMs += latencyMs;
      this.lastError = null;
      this.bumpIdleTimer();

      return { pngBase64: data, wasWarm, latencyMs };
    };

    const next = this.queue.then(run, run);
    this.queue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  getAvgLatencyMs(): number | null {
    if (this.totalCaptures === 0) return null;
    return Math.round(this.totalLatencyMs / this.totalCaptures);
  }

  shutdown(): void {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    try {
      this.cdp?.close();
    } catch {
      // Ignore
    }
    this.cdp = null;
    this.sessionId = null;
    this.targetId = null;

    if (this.child && !this.child.killed) {
      try {
        this.child.kill('SIGTERM');
      } catch {
        // Ignore
      }
    }
    this.child = null;

    if (this.userDataDir) {
      try {
        fs.rmSync(this.userDataDir, { recursive: true, force: true });
      } catch {
        // Ignore
      }
      this.userDataDir = null;
    }
  }
}

const chromiumPool = new PersistentChromiumPool();

let cleanupHookRegistered = false;
function registerProcessCleanupHook(): void {
  if (cleanupHookRegistered) return;
  cleanupHookRegistered = true;
  process.once('exit', () => {
    chromiumPool.shutdown();
  });
}

export function shutdownChartChromiumPool(): void {
  chromiumPool.shutdown();
}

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

export function getChartChromiumPoolStatus(): ChartChromiumPoolStatus {
  const bin = findHeadlessChromiumBinary();
  return {
    chromiumAvailable: Boolean(bin),
    chromiumBinary: bin,
    poolWarm: chromiumPool.isWarm(),
    totalCaptures: chromiumPool.totalCaptures,
    warmPoolCaptures: chromiumPool.warmPoolCaptures,
    lastLatencyMs: chromiumPool.lastLatencyMs,
    avgLatencyMs: chromiumPool.getAvgLatencyMs(),
    lastError: chromiumPool.lastError,
  };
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

async function captureColdFallback(
  bin: string,
  embedUrl: string,
): Promise<{ pngBase64: string; latencyMs: number }> {
  const startedAt = Date.now();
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
        embedUrl,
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

    return {
      pngBase64: bytes.toString('base64'),
      latencyMs: Math.max(1, Date.now() - startedAt),
    };
  } finally {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // Ignore temp cleanup
    }
  }
}

export async function captureRealChartPixels(params: {
  symbol: string;
  timeframe?: string;
  theme?: 'dark' | 'light';
  forceRefresh?: boolean;
  ttlMs?: number;
}): Promise<ChartPixelCaptureResult> {
  registerProcessCleanupHook();
  const target = resolveSafeChartTarget(params);
  const cacheKey = `${target.canonicalSymbol}|${target.slotName}|${params.theme ?? 'dark'}`;
  const ttlMs = Math.min(60_000, Math.max(4_000, params.ttlMs ?? 20_000));

  if (!params.forceRefresh) {
    const existing = captureCache.get(cacheKey);
    if (existing && existing.expiresAt > Date.now() && existing.result.ok) {
      return {
        ...existing.result,
        cached: true,
        poolWarm: chromiumPool.isWarm(),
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
        poolWarm: false,
        error: 'Headless Chromium binary not available for real chart capture.',
      };
    }

    try {
      let dataBase64 = '';
      let latencyMs = 0;
      let poolWarm = false;

      try {
        const pooled = await chromiumPool.capture(bin, target.embedUrl);
        dataBase64 = pooled.pngBase64;
        latencyMs = pooled.latencyMs;
        poolWarm = pooled.wasWarm;
      } catch (poolErr) {
        chromiumPool.lastError =
          poolErr instanceof Error ? poolErr.message : 'Warm CDP capture error';
        chromiumPool.shutdown();
        const fallback = await captureColdFallback(bin, target.embedUrl);
        dataBase64 = fallback.pngBase64;
        latencyMs = fallback.latencyMs;
        poolWarm = false;
      }

      const byteLength = Buffer.from(dataBase64, 'base64').byteLength;
      const result: ChartPixelCaptureResult = {
        ok: true,
        symbol: target.canonicalSymbol,
        timeframe: target.slotName,
        source: target.source,
        embedUrl: target.embedUrl,
        mimeType: 'image/png',
        dataBase64,
        previewUrl: `data:image/png;base64,${dataBase64}`,
        byteLength,
        capturedAtUtc: new Date().toISOString(),
        cached: false,
        poolWarm,
        captureLatencyMs: latencyMs,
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
        poolWarm: chromiumPool.isWarm(),
        error: err instanceof Error ? err.message : 'Chart pixel capture failed.',
      };
    } finally {
      inFlightCaptures.delete(cacheKey);
    }
  })();

  inFlightCaptures.set(cacheKey, job);
  return job;
}
