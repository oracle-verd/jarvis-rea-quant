import fs from 'node:fs';
import path from 'node:path';
import { WebSocket } from 'ws';
import {
  SCANNER_WATCHLIST,
  type ScannerAssetSnapshot,
  scoreScannerAsset,
  type WatchlistAssetSpec,
} from '../src/lib/backtestEngine.ts';
import {
  aggregateCandles,
  analyzeFullTimeframeStructure,
  analyzeIct2022Setup,
  type Bias,
  type Candle,
  computeMarketSnapshotMetrics,
  extractWeltradeCode,
  getCorrelatedSmtSymbol,
  getNyKillzoneStatus,
  isDerivSyntheticSymbol,
  isWeltradeSymbol,
  mapTvSymbolToBinanceTicker,
  mapTvSymbolToYahooTicker,
  type MarketSnapshotMetrics,
  normalizeTradingViewSymbol,
  resolveTvInterval,
  type TimeframeIctDossier,
  TOP_DOWN_SEQUENCE,
} from '../src/lib/ictDexter.ts';
import {
  analyzeCoupled15m5m1m,
  analyzeFourHourPo3,
  type Coupled15m5m1mAnalysis,
  type FourHourPo3Analysis,
} from '../src/lib/ictPo3MtfEngine.ts';
import {
  computeIpdaLookbackMatrix,
  getIpdaTimeEngineState,
  type IpdaLookbackMatrix,
  type IpdaTimeEngineState,
} from '../src/lib/ipdaEngine.ts';
import { type RuleWeightRecord } from '../src/lib/learningJournal.ts';
import { getDataRoot, resolveSafeChildPath } from './store.ts';

export interface LiveQuoteSnapshot {
  ok: boolean;
  source: 'weltrade_ws';
  tvSymbol: string;
  code: string;
  bid: number;
  ask: number;
  mid: number;
  change24hPct: number | null;
  timestampMs: number;
}

export interface LiveFeedResult {
  ok: boolean;
  source: 'yahoo' | 'binance' | 'tradingview' | 'weltrade' | 'deriv' | 'unavailable';
  tvSymbol: string;
  feedTicker: string;
  timeframe: string;
  precision: number;
  candles: Candle[];
  metrics: MarketSnapshotMetrics | null;
  latestSweep: {
    kind: 'BSL' | 'SSL';
    sweptLevel: number;
    extremePrice: number;
    expectedDirection: Bias;
  } | null;
  latestFvg: {
    direction: 'BULLISH' | 'BEARISH';
    high: number;
    low: number;
    ce50: number;
    mitigated: boolean;
  } | null;
  ictDossier: TimeframeIctDossier | null;
  liveQuote?: LiveQuoteSnapshot | null;
  error?: string;
}

export interface LiveMtfPairSnapshot {
  ok: boolean;
  nyTime: string;
  killzone: string;
  primary: LiveFeedResult;
  correlated: LiveFeedResult | null;
  smtComparisonSummary: string;
  ipdaTime: IpdaTimeEngineState;
  ipdaLookback: IpdaLookbackMatrix | null;
  coupledFrames?: Partial<Record<'4H' | '15M' | '5M' | '1M', LiveFeedResult>>;
  fourHourPo3?: FourHourPo3Analysis | null;
  coupled15m5m1m?: Coupled15m5m1mAnalysis | null;
}

export interface Full8TfTelemetrySnapshot {
  ok: boolean;
  symbol: string;
  correlatedSymbol: string;
  nyTime: string;
  killzone: string;
  ipdaTime: IpdaTimeEngineState;
  ipdaLookback: IpdaLookbackMatrix | null;
  feedsByTf: Record<string, LiveFeedResult>;
  dossiersByTf: Record<string, TimeframeIctDossier>;
  summaryText: string;
  simulationCandles: Candle[];
  simulationTimeframe: string;
  precision: number;
  liveQuote?: LiveQuoteSnapshot | null;
  fourHourPo3?: FourHourPo3Analysis | null;
  coupled15m5m1m?: Coupled15m5m1mAnalysis | null;
}

const CACHE = new Map<string, { expiresAt: number; value: LiveFeedResult }>();
const WELTRADE_QUOTE_CACHE = new Map<string, { expiresAt: number; value: LiveQuoteSnapshot }>();
let weltradeRateLimitedUntilMs = 0;
let weltradeHttpQueue: Promise<unknown> = Promise.resolve();
let lastWeltradeHttpAtMs = 0;

function inferPrecision(tvSymbol: string, samplePrice?: number): number {
  const upper = tvSymbol.toUpperCase();
  if (upper.includes('JPY')) return 3;
  if (upper.startsWith('FX:') || upper.includes('EURUSD') || upper.includes('GBPUSD')) return 5;
  if (samplePrice !== undefined && samplePrice < 10) return 4;
  return 2;
}

function formatNyTimestamp(epochMs: number, slot: string): string {
  const d = new Date(epochMs);
  if (slot === 'Monthly' || slot === 'Weekly' || slot === 'Daily') {
    return d.toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
  }
  return d.toLocaleTimeString('en-US', {
    timeZone: 'America/New_York',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function mapTimeframeToYahooParams(slot: string): { interval: string; range: string; groupSize: number; maxBars: number } {
  switch (slot.toUpperCase()) {
    case 'MONTHLY':
    case 'M':
      return { interval: '1mo', range: '10y', groupSize: 1, maxBars: 60 };
    case 'WEEKLY':
    case 'W':
      return { interval: '1wk', range: '3y', groupSize: 1, maxBars: 65 };
    case 'DAILY':
    case 'D':
      return { interval: '1d', range: '1y', groupSize: 1, maxBars: 75 };
    case '4H':
    case '240':
      return { interval: '1h', range: '3mo', groupSize: 4, maxBars: 72 };
    case '1H':
    case '60':
      return { interval: '1h', range: '1mo', groupSize: 1, maxBars: 72 };
    case '15M':
    case '15':
      return { interval: '15m', range: '5d', groupSize: 1, maxBars: 75 };
    case '5M':
    case '5':
      return { interval: '5m', range: '5d', groupSize: 1, maxBars: 75 };
    case '1M':
    case '1':
    default:
      return { interval: '1m', range: '2d', groupSize: 1, maxBars: 80 };
  }
}

function mapTimeframeToBinanceInterval(slot: string): string {
  switch (slot.toUpperCase()) {
    case 'MONTHLY':
    case 'M':
      return '1M';
    case 'WEEKLY':
    case 'W':
      return '1w';
    case 'DAILY':
    case 'D':
      return '1d';
    case '4H':
    case '240':
      return '4h';
    case '1H':
    case '60':
      return '1h';
    case '15M':
    case '15':
      return '15m';
    case '5M':
    case '5':
      return '5m';
    case '1M':
    case '1':
    default:
      return '1m';
  }
}

async function fetchFromBinance(binanceSymbol: string, tvSymbol: string, slot: string): Promise<LiveFeedResult | null> {
  const interval = mapTimeframeToBinanceInterval(slot);
  const url = `https://api.binance.com/api/v3/klines?symbol=${encodeURIComponent(binanceSymbol)}&interval=${interval}&limit=75`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 6000);
  try {
    const resp = await fetch(url, {
      signal: ctrl.signal,
      headers: { 'User-Agent': 'JARVIS-Mark57/1.0' },
    });
    if (!resp.ok) return null;
    const rows = (await resp.json()) as Array<[number, string, string, string, string, string]>;
    if (!Array.isArray(rows) || rows.length < 5) return null;

    const candles: Candle[] = rows
      .map((r) => ({
        timestamp: formatNyTimestamp(Number(r[0]), slot),
        epochMs: Number(r[0]),
        open: Number(r[1]),
        high: Number(r[2]),
        low: Number(r[3]),
        close: Number(r[4]),
        volume: Number(r[5]),
      }))
      .filter((c) => Number.isFinite(c.open) && Number.isFinite(c.high) && Number.isFinite(c.low) && Number.isFinite(c.close));

    if (candles.length < 5) return null;
    return finalizeFeedResult('binance', tvSymbol, binanceSymbol, slot, candles);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const YAHOO_ETF_PROXY: Record<string, string> = {
  'NQ=F': 'QQQ',
  'ES=F': 'SPY',
  'GC=F': 'GLD',
  'DX-Y.NYB': 'UUP',
  'EURUSD=X': 'FXE',
  'GBPUSD=X': 'FXB',
};

async function fetchFromBybit(binanceSymbol: string, tvSymbol: string, slot: string): Promise<LiveFeedResult | null> {
  const intervalMap: Record<string, string> = {
    MONTHLY: 'M',
    M: 'M',
    WEEKLY: 'W',
    W: 'W',
    DAILY: 'D',
    D: 'D',
    '4H': '240',
    '240': '240',
    '1H': '60',
    '60': '60',
    '15M': '15',
    '15': '15',
    '5M': '5',
    '5': '5',
    '1M': '1',
    '1': '1',
  };
  const interval = intervalMap[slot.toUpperCase()] ?? '5';
  const url = `https://api.bybit.com/v5/market/kline?category=spot&symbol=${encodeURIComponent(binanceSymbol)}&interval=${interval}&limit=75`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 6000);
  try {
    const resp = await fetch(url, { signal: ctrl.signal });
    if (!resp.ok) return null;
    const json = (await resp.json()) as {
      retCode?: number;
      result?: { list?: Array<[string, string, string, string, string, string]> };
    };
    const rows = json?.result?.list ?? [];
    if (json.retCode !== 0 || rows.length < 5) return null;
    // Bybit returns newest-first
    const candles: Candle[] = [...rows]
      .reverse()
      .map((r) => ({
        timestamp: formatNyTimestamp(Number(r[0]), slot),
        epochMs: Number(r[0]),
        open: Number(r[1]),
        high: Number(r[2]),
        low: Number(r[3]),
        close: Number(r[4]),
        volume: Number(r[5]),
      }))
      .filter((c) => Number.isFinite(c.open) && Number.isFinite(c.high) && Number.isFinite(c.low) && Number.isFinite(c.close));

    if (candles.length < 5) return null;
    return finalizeFeedResult('binance', tvSymbol, binanceSymbol, slot, candles);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchYahooHost(
  host: 'query2.finance.yahoo.com' | 'query1.finance.yahoo.com',
  yahooTicker: string,
  tvSymbol: string,
  slot: string,
): Promise<LiveFeedResult | null> {
  const cfg = mapTimeframeToYahooParams(slot);
  const url = `https://${host}/v8/finance/chart/${encodeURIComponent(yahooTicker)}?interval=${cfg.interval}&range=${cfg.range}&includePrePost=true`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 7000);
  try {
    const resp = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0',
      },
    });
    if (!resp.ok) return null;

    const json = (await resp.json()) as {
      chart?: {
        result?: Array<{
          timestamp?: number[];
          indicators?: {
            quote?: Array<{
              open?: Array<number | null>;
              high?: Array<number | null>;
              low?: Array<number | null>;
              close?: Array<number | null>;
              volume?: Array<number | null>;
            }>;
          };
        }>;
      };
    };

    const result = json.chart?.result?.[0];
    const tsList = result?.timestamp ?? [];
    const quote = result?.indicators?.quote?.[0];
    if (!quote || tsList.length === 0) return null;

    const rawCandles: Candle[] = [];
    for (let i = 0; i < tsList.length; i++) {
      const o = quote.open?.[i];
      const h = quote.high?.[i];
      const l = quote.low?.[i];
      const c = quote.close?.[i];
      const v = quote.volume?.[i];
      if (o == null || h == null || l == null || c == null) continue;
      if (!Number.isFinite(o) || !Number.isFinite(h) || !Number.isFinite(l) || !Number.isFinite(c)) continue;
      rawCandles.push({
        timestamp: formatNyTimestamp(tsList[i] * 1000, slot),
        epochMs: tsList[i] * 1000,
        open: o,
        high: h,
        low: l,
        close: c,
        volume: typeof v === 'number' && Number.isFinite(v) ? v : 0,
      });
    }

    const aggregated = cfg.groupSize > 1 ? aggregateCandles(rawCandles, cfg.groupSize) : rawCandles;
    const sliced = aggregated.slice(-cfg.maxBars);
    if (sliced.length < 5) return null;
    return finalizeFeedResult('yahoo', tvSymbol, yahooTicker, slot, sliced);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchFromYahoo(yahooTicker: string, tvSymbol: string, slot: string): Promise<LiveFeedResult | null> {
  const q2 = await fetchYahooHost('query2.finance.yahoo.com', yahooTicker, tvSymbol, slot);
  if (q2) return q2;

  const q1 = await fetchYahooHost('query1.finance.yahoo.com', yahooTicker, tvSymbol, slot);
  if (q1) return q1;

  const proxyTicker = YAHOO_ETF_PROXY[yahooTicker];
  if (proxyTicker) {
    const proxyRes = await fetchYahooHost('query2.finance.yahoo.com', proxyTicker, tvSymbol, slot);
    if (proxyRes) return proxyRes;
  }

  return null;
}

function mapSlotToTvWsInterval(slot: string): string {
  const raw = resolveTvInterval(slot);
  if (raw === 'M') return '1M';
  if (raw === 'W') return '1W';
  if (raw === 'D') return '1D';
  return raw;
}

async function fetchFromTradingViewWs(tvSymbol: string, slot: string): Promise<LiveFeedResult | null> {
  const tvInterval = mapSlotToTvWsInterval(slot);
  const barCount = slot.toUpperCase() === 'DAILY' || slot.toUpperCase() === 'D' ? 65 : 75;

  return new Promise<LiveFeedResult | null>((resolve) => {
    let settled = false;
    const finish = (val: LiveFeedResult | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        ws.close();
      } catch {
        // Ignore close error
      }
      resolve(val);
    };

    const ws = new WebSocket('wss://data.tradingview.com/socket.io/websocket', {
      headers: {
        Origin: 'https://www.tradingview.com',
        'User-Agent': 'Mozilla/5.0',
      },
    });

    const timer = setTimeout(() => finish(null), 6500);
    const frame = (m: string, p: unknown[]) => {
      const body = JSON.stringify({ m, p });
      return `~m~${body.length}~m~${body}`;
    };
    const session = `cs_jarvis_${Math.random().toString(36).slice(2, 8)}`;

    ws.on('open', () => {
      ws.send(frame('set_auth_token', ['unauthorized_user_token']));
      ws.send(frame('chart_create_session', [session, '']));
      ws.send(
        frame('resolve_symbol', [
          session,
          'sds_sym_1',
          `=${JSON.stringify({ adjustment: 'splits', symbol: tvSymbol })}`,
        ]),
      );
      ws.send(frame('create_series', [session, 'sds_1', 's1', 'sds_sym_1', tvInterval, barCount, '']));
    });

    ws.on('message', (buf) => {
      const parts = buf.toString().split(/~m~\d+~m~/).filter(Boolean);
      for (const part of parts) {
        if (!part.startsWith('{')) continue;
        try {
          const msg = JSON.parse(part) as {
            m?: string;
            p?: Array<Record<string, { s?: Array<{ v?: number[] }> }>>;
          };
          if (msg.m === 'timescale_update') {
            const rows = msg.p?.[1]?.sds_1?.s ?? [];
            const candles: Candle[] = rows
              .map((row) => {
                const v = row.v ?? [];
                const epochMs = Number(v[0]) * 1000;
                return {
                  timestamp: formatNyTimestamp(epochMs, slot),
                  epochMs,
                  open: Number(v[1]),
                  high: Number(v[2]),
                  low: Number(v[3]),
                  close: Number(v[4]),
                  volume: Number(v[5] ?? 0),
                };
              })
              .filter(
                (c) =>
                  Number.isFinite(c.open) &&
                  Number.isFinite(c.high) &&
                  Number.isFinite(c.low) &&
                  Number.isFinite(c.close),
              );
            if (candles.length >= 5) {
              finish(finalizeFeedResult('tradingview', tvSymbol, tvSymbol, slot, candles));
              return;
            }
          } else if (msg.m === 'symbol_error' || msg.m === 'series_error') {
            finish(null);
            return;
          }
        } catch {
          // Ignore malformed sub-packet
        }
      }
    });

    ws.on('error', () => finish(null));
    ws.on('close', () => finish(null));
  });
}

export interface WeltradeSymbolInfo {
  code: string;
  label: string;
  tvSymbol: string;
  description: string;
  symbolGroup: string;
  digits: number;
  accountType: string;
}

let weltradeCatalogCache: { expiresAt: number; symbols: WeltradeSymbolInfo[] } | null = null;

export async function fetchWeltradeSymbolsCatalog(): Promise<WeltradeSymbolInfo[]> {
  if (weltradeCatalogCache && weltradeCatalogCache.expiresAt > Date.now()) {
    return weltradeCatalogCache.symbols;
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const resp = await fetch('https://calc.sharewt.com/api/symbols', {
      signal: ctrl.signal,
      headers: { 'User-Agent': 'JARVIS-Mark57/1.0' },
    });
    if (!resp.ok) return weltradeCatalogCache?.symbols ?? [];
    const json = (await resp.json()) as {
      data?: {
        accountTypeList?: Record<
          string,
          {
            symbols?: Record<
              string,
              {
                code?: string;
                description?: string;
                symbolGroup?: string;
                digits?: number;
              }
            >;
          }
        >;
      };
    };

    const atl = json?.data?.accountTypeList ?? {};
    const orderedBuckets = ['syntx', 'pro', 'RAW_SPREAD', 'premium', 'micro', 'Cent'];
    const byCode = new Map<string, WeltradeSymbolInfo>();

    for (const bucket of orderedBuckets) {
      const symDict = atl[bucket]?.symbols;
      if (!symDict || typeof symDict !== 'object') continue;
      for (const [labelKey, meta] of Object.entries(symDict)) {
        const code = String(meta?.code ?? labelKey).trim();
        if (!code || byCode.has(code)) continue;
        byCode.set(code, {
          code,
          label: labelKey.trim() || code,
          tvSymbol: `WELTRADE:${code}`,
          description: String(meta?.description ?? ''),
          symbolGroup: String(meta?.symbolGroup ?? (bucket === 'syntx' ? 'Synthetics' : 'Markets')),
          digits: Number.isFinite(meta?.digits) ? Number(meta.digits) : 2,
          accountType: bucket,
        });
      }
    }

    const list = Array.from(byCode.values()).sort((a, b) => {
      if (a.accountType === 'syntx' && b.accountType !== 'syntx') return -1;
      if (a.accountType !== 'syntx' && b.accountType === 'syntx') return 1;
      return a.label.localeCompare(b.label);
    });

    if (list.length > 0) {
      weltradeCatalogCache = { expiresAt: Date.now() + 3_600_000, symbols: list };
    }
    return list;
  } catch {
    return weltradeCatalogCache?.symbols ?? [];
  } finally {
    clearTimeout(timer);
  }
}

function mapSlotToWeltradeResolution(slot: string): string {
  switch (slot.toUpperCase()) {
    case 'MONTHLY':
    case 'M':
    case '1M_MO':
      return '1M';
    case 'WEEKLY':
    case 'W':
      return '1W';
    case 'DAILY':
    case 'D':
      return '1D';
    case '4H':
    case '240':
      return '240';
    case '1H':
    case '60':
      return '60';
    case '15M':
    case '15':
      return '15';
    case '5M':
    case '5':
      return '5';
    case '1M':
    case '1':
    default:
      return '1';
  }
}

async function resolveCanonicalWeltradeSymbol(rawCode: string): Promise<{ code: string; digits?: number }> {
  const cleaned = extractWeltradeCode(rawCode);
  const catalog = await fetchWeltradeSymbolsCatalog().catch(() => []);
  const lower = cleaned.toLowerCase();
  const matched =
    catalog.find((s) => s.code.toLowerCase() === lower || s.label.toLowerCase() === lower) ??
    catalog.find((s) => s.code.replace(/[^a-z0-9]/gi, '').toLowerCase() === lower.replace(/[^a-z0-9]/gi, ''));
  return matched ? { code: matched.code, digits: matched.digits } : { code: cleaned };
}

export async function fetchWeltradeLiveWsQuote(rawCode: string): Promise<LiveQuoteSnapshot | null> {
  const { code } = await resolveCanonicalWeltradeSymbol(rawCode);
  const cacheKey = code.toUpperCase();
  const cached = WELTRADE_QUOTE_CACHE.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  return new Promise<LiveQuoteSnapshot | null>((resolve) => {
    let settled = false;
    const finish = (val: LiveQuoteSnapshot | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        ws.close();
      } catch {
        // Ignore WS close error
      }
      if (val) {
        WELTRADE_QUOTE_CACHE.set(cacheKey, { expiresAt: Date.now() + 6000, value: val });
      }
      resolve(val);
    };

    const ws = new WebSocket('wss://ws.weltradecharts.com:9443/ws', {
      headers: {
        Origin: 'https://weltradecharts.com',
        'User-Agent': 'Mozilla/5.0',
      },
    });

    const timer = setTimeout(() => finish(null), 3200);

    ws.on('open', () => {
      try {
        ws.send(JSON.stringify({ event: 'tvi', data: [code] }));
        ws.send(JSON.stringify({ event: 's', data: [code] }));
      } catch {
        finish(null);
      }
    });

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as {
          event?: string;
          data?: {
            s?: string;
            b?: number;
            a?: number;
            t?: number;
            tvi?: Record<string, { pc?: number; b?: number; a?: number }>;
          };
        };

        if (msg.event === 'tvi' && msg.data?.tvi?.[code]) {
          const entry = msg.data.tvi[code];
          const bid = Number(entry.b);
          const ask = Number(entry.a ?? entry.b);
          if (Number.isFinite(bid) && bid > 0) {
            finish({
              ok: true,
              source: 'weltrade_ws',
              tvSymbol: `WELTRADE:${code}`,
              code,
              bid,
              ask: Number.isFinite(ask) && ask > 0 ? ask : bid,
              mid: Number(((bid + (Number.isFinite(ask) && ask > 0 ? ask : bid)) / 2).toFixed(4)),
              change24hPct: Number.isFinite(entry.pc) ? Number(entry.pc) : null,
              timestampMs: Date.now(),
            });
            return;
          }
        }

        if (msg.event === 't' && msg.data?.s === code) {
          const bid = Number(msg.data.b);
          const ask = Number(msg.data.a ?? msg.data.b);
          if (Number.isFinite(bid) && bid > 0) {
            finish({
              ok: true,
              source: 'weltrade_ws',
              tvSymbol: `WELTRADE:${code}`,
              code,
              bid,
              ask: Number.isFinite(ask) && ask > 0 ? ask : bid,
              mid: Number(((bid + (Number.isFinite(ask) && ask > 0 ? ask : bid)) / 2).toFixed(4)),
              change24hPct: null,
              timestampMs: Number(msg.data.t ?? Date.now()),
            });
          }
        }
      } catch {
        // Ignore malformed tick
      }
    });

    ws.on('error', () => finish(null));
    ws.on('close', () => finish(null));
  });
}

export async function fetchWeltradeBatchLiveQuotes(codes: string[]): Promise<Map<string, LiveQuoteSnapshot>> {
  const out = new Map<string, LiveQuoteSnapshot>();
  const cleanCodes = Array.from(new Set(codes.map((c) => extractWeltradeCode(c)).filter(Boolean)));
  if (cleanCodes.length === 0) return out;

  const missing: string[] = [];
  for (const code of cleanCodes) {
    const cached = WELTRADE_QUOTE_CACHE.get(code.toUpperCase());
    if (cached && cached.expiresAt > Date.now()) {
      out.set(code, cached.value);
    } else {
      missing.push(code);
    }
  }
  if (missing.length === 0) return out;

  return new Promise<Map<string, LiveQuoteSnapshot>>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        ws.close();
      } catch {
        // Ignore close error
      }
      resolve(out);
    };

    const ws = new WebSocket('wss://ws.weltradecharts.com:9443/ws', {
      headers: {
        Origin: 'https://weltradecharts.com',
        'User-Agent': 'Mozilla/5.0',
      },
    });

    const timer = setTimeout(finish, 3600);

    ws.on('open', () => {
      try {
        ws.send(JSON.stringify({ event: 'tvi', data: missing }));
      } catch {
        finish();
      }
    });

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as {
          event?: string;
          data?: {
            tvi?: Record<string, { pc?: number; b?: number; a?: number }>;
          };
        };
        if (msg.event === 'tvi' && msg.data?.tvi) {
          for (const [code, entry] of Object.entries(msg.data.tvi)) {
            const bid = Number(entry?.b);
            const ask = Number(entry?.a ?? entry?.b);
            if (Number.isFinite(bid) && bid > 0) {
              const snap: LiveQuoteSnapshot = {
                ok: true,
                source: 'weltrade_ws',
                tvSymbol: `WELTRADE:${code}`,
                code,
                bid,
                ask: Number.isFinite(ask) && ask > 0 ? ask : bid,
                mid: Number(((bid + (Number.isFinite(ask) && ask > 0 ? ask : bid)) / 2).toFixed(4)),
                change24hPct: Number.isFinite(entry?.pc) ? Number(entry.pc) : null,
                timestampMs: Date.now(),
              };
              out.set(code, snap);
              WELTRADE_QUOTE_CACHE.set(code.toUpperCase(), { expiresAt: Date.now() + 8000, value: snap });
            }
          }
          finish();
        }
      } catch {
        // Ignore malformed batch frame
      }
    });

    ws.on('error', finish);
    ws.on('close', finish);
  });
}

export function getWeltradeRateLimitUntilMs(): number {
  return weltradeRateLimitedUntilMs;
}

export function readWeltradeDiskBarsSync(rawCode: string, slot: string, maxAgeMs = 12 * 3_600_000): Candle[] | null {
  const code = extractWeltradeCode(rawCode);
  const resolution = mapSlotToWeltradeResolution(slot);
  const diskPath = getWeltradeDiskCachePath(code, resolution);
  if (!fs.existsSync(diskPath)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(diskPath, 'utf8')) as {
      savedAtMs?: number;
      candles?: Candle[];
    };
    if (
      parsed &&
      Array.isArray(parsed.candles) &&
      parsed.candles.length >= 5 &&
      (!parsed.savedAtMs || Date.now() - parsed.savedAtMs < maxAgeMs)
    ) {
      return parsed.candles;
    }
  } catch {
    return null;
  }
  return null;
}

function getWeltradeDiskCachePath(code: string, resolution: string): string {
  const dir = path.resolve(getDataRoot(), 'weltrade-bars');
  fs.mkdirSync(dir, { recursive: true });
  const safeName = `${code.replace(/[^a-zA-Z0-9_-]/g, '_')}__${resolution.replace(/[^a-zA-Z0-9_-]/g, '')}.json`;
  return resolveSafeChildPath(dir, safeName);
}

async function scheduleWeltradeHttp<T>(task: () => Promise<T>): Promise<T> {
  const run = weltradeHttpQueue.then(async () => {
    const gapMs = Date.now() - lastWeltradeHttpAtMs;
    if (gapMs < 360) {
      await new Promise((r) => setTimeout(r, 360 - gapMs));
    }
    lastWeltradeHttpAtMs = Date.now();
    return task();
  });
  weltradeHttpQueue = run.catch(() => undefined);
  return run;
}

async function fetchFromWeltradeCharts(
  rawCode: string,
  _tvSymbol: string,
  slot: string,
  limit = 80,
): Promise<{ result: LiveFeedResult | null; rateLimited?: boolean }> {
  const { code, digits } = await resolveCanonicalWeltradeSymbol(rawCode);
  const resolution = mapSlotToWeltradeResolution(slot);
  const diskPath = getWeltradeDiskCachePath(code, resolution);

  const tryReadDiskCache = (maxAgeMs: number): LiveFeedResult | null => {
    if (!fs.existsSync(diskPath)) return null;
    try {
      const parsed = JSON.parse(fs.readFileSync(diskPath, 'utf8')) as {
        savedAtMs: number;
        candles: Candle[];
      };
      if (parsed && Date.now() - parsed.savedAtMs < maxAgeMs && Array.isArray(parsed.candles) && parsed.candles.length >= 5) {
        const finalized = finalizeFeedResult('weltrade', `WELTRADE:${code}`, code, slot, parsed.candles.slice(-limit));
        if (typeof digits === 'number' && Number.isFinite(digits)) {
          finalized.precision = digits;
        }
        return finalized;
      }
    } catch {
      // Ignore corrupt disk cache
    }
    return null;
  };

  if (Date.now() < weltradeRateLimitedUntilMs) {
    const fallbackCached = tryReadDiskCache(6 * 3_600_000);
    return { result: fallbackCached, rateLimited: true };
  }

  return scheduleWeltradeHttp(async () => {
    if (Date.now() < weltradeRateLimitedUntilMs) {
      return { result: tryReadDiskCache(6 * 3_600_000), rateLimited: true };
    }

    const toSec = Math.floor(Date.now() / 1000) + 120;
    const url = `https://weltradecharts.com/v1/charts/history?symbol=${encodeURIComponent(code)}&to=${toSec}&resolution=${encodeURIComponent(resolution)}&limit=${Math.max(10, Math.min(1200, limit))}`;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    try {
      const resp = await fetch(url, {
        signal: ctrl.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          Origin: 'https://weltradecharts.com',
          Referer: 'https://weltradecharts.com/',
        },
      });
      if (resp.status === 429) {
        const retryAfterSec = Number(resp.headers.get('retry-after') ?? 90);
        weltradeRateLimitedUntilMs = Date.now() + Math.min(300, Math.max(45, Number.isFinite(retryAfterSec) ? retryAfterSec : 90)) * 1000;
        return { result: tryReadDiskCache(6 * 3_600_000), rateLimited: true };
      }
      if (!resp.ok) {
        return { result: tryReadDiskCache(2 * 3_600_000) };
      }
      const json = (await resp.json()) as {
        status?: string;
        data?: Array<{ t: number; o: number; h: number; l: number; c: number; v?: number }>;
      };
      if (json.status !== 'success' || !Array.isArray(json.data) || json.data.length < 5) {
        return { result: null };
      }

      const candles: Candle[] = json.data
        .map((bar) => {
          const epochMs = Number(bar.t) * 1000;
          return {
            timestamp: formatNyTimestamp(epochMs, slot),
            epochMs,
            open: Number(bar.o),
            high: Number(bar.h),
            low: Number(bar.l),
            close: Number(bar.c),
            volume: Number(bar.v ?? 0),
          };
        })
        .filter(
          (c) =>
            Number.isFinite(c.open) &&
            Number.isFinite(c.high) &&
            Number.isFinite(c.low) &&
            Number.isFinite(c.close),
        )
        .sort((a, b) => (a.epochMs ?? 0) - (b.epochMs ?? 0));

      if (candles.length < 5) return { result: null };
      try {
        fs.writeFileSync(diskPath, JSON.stringify({ savedAtMs: Date.now(), candles }), 'utf8');
      } catch {
        // Non-fatal disk cache failure
      }
      const finalized = finalizeFeedResult('weltrade', `WELTRADE:${code}`, code, slot, candles);
      if (typeof digits === 'number' && Number.isFinite(digits)) {
        finalized.precision = digits;
      }
      return { result: finalized };
    } catch {
      return { result: tryReadDiskCache(2 * 3_600_000) };
    } finally {
      clearTimeout(timer);
    }
  });
}

function finalizeFeedResult(
  source: 'yahoo' | 'binance' | 'tradingview' | 'weltrade' | 'deriv',
  tvSymbol: string,
  feedTicker: string,
  timeframe: string,
  candles: Candle[],
): LiveFeedResult {
  const lastPrice = candles[candles.length - 1]?.close;
  const precision = inferPrecision(tvSymbol, lastPrice);
  const metrics = computeMarketSnapshotMetrics(candles, precision);
  const biasGuess: Bias =
    metrics && metrics.lastClose >= metrics.equilibrium50 ? 'BULLISH' : 'BEARISH';

  const ny = getNyKillzoneStatus();
  const quickIct = analyzeIct2022Setup({
    candles,
    symbol: tvSymbol,
    timeframe,
    sessionKillzone: ny.killzone,
    htfBias: biasGuess,
    precision,
  });
  const ictDossier = analyzeFullTimeframeStructure(candles, timeframe, precision);

  return {
    ok: true,
    source,
    tvSymbol,
    feedTicker,
    timeframe,
    precision,
    candles,
    metrics,
    latestSweep: quickIct.sweep
      ? {
          kind: quickIct.sweep.sweptPoolKind,
          sweptLevel: quickIct.sweep.sweptLevel,
          extremePrice: quickIct.sweep.extremePrice,
          expectedDirection: quickIct.sweep.expectedDirection,
        }
      : null,
    latestFvg: quickIct.activeFvg
      ? {
          direction: quickIct.activeFvg.direction,
          high: quickIct.activeFvg.high,
          low: quickIct.activeFvg.low,
          ce50: quickIct.activeFvg.consequentEncroachment,
          mitigated: quickIct.activeFvg.mitigated,
        }
      : null,
    ictDossier,
  };
}

export async function fetchLiveOhlcvCandles(
  rawSymbol: string,
  timeframeSlot: string,
): Promise<LiveFeedResult> {
  const tvSymbol = normalizeTradingViewSymbol(rawSymbol);
  const cacheKey = `${tvSymbol}::${timeframeSlot.toUpperCase()}`;
  const cached = CACHE.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  // Weltrade Charts SyntX & CFD live OHLCV endpoint + WS live quote fallback (never route through Yahoo Finance)
  if (isWeltradeSymbol(tvSymbol)) {
    const wtCode = extractWeltradeCode(tvSymbol);
    const [wtFetch, liveQuote] = await Promise.all([
      fetchFromWeltradeCharts(wtCode, tvSymbol, timeframeSlot, 80),
      fetchWeltradeLiveWsQuote(wtCode),
    ]);
    if (wtFetch.result) {
      wtFetch.result.liveQuote = liveQuote;
      CACHE.set(cacheKey, { expiresAt: Date.now() + 18_000, value: wtFetch.result });
      return wtFetch.result;
    }
    return {
      ok: false,
      source: 'unavailable',
      tvSymbol,
      feedTicker: wtCode,
      timeframe: timeframeSlot,
      precision: inferPrecision(tvSymbol, liveQuote?.mid),
      candles: [],
      metrics: null,
      latestSweep: null,
      latestFvg: null,
      ictDossier: null,
      liveQuote,
      error: wtFetch.rateLimited
        ? `Weltrade historical bar API rate-limited (HTTP 429) for ${wtCode} on ${timeframeSlot}${
            liveQuote
              ? ` — real-time Weltrade WS spot verified at ${liveQuote.mid} (Bid ${liveQuote.bid} / Ask ${liveQuote.ask}).`
              : '. Attach/paste a Weltrade chart screenshot or retry shortly.'
          }`
        : `Weltrade historical candles unavailable for ${wtCode} on ${timeframeSlot}${
            liveQuote ? ` (Live WS spot ${liveQuote.mid}).` : '.'
          }`,
    };
  }

  // Deriv synthetic indices stream from TradingView WS + Deriv WebSocket fallback (never route through Yahoo)
  if (isDerivSyntheticSymbol(tvSymbol)) {
    const tvRes = await fetchFromTradingViewWs(tvSymbol, timeframeSlot);
    if (tvRes) {
      CACHE.set(cacheKey, { expiresAt: Date.now() + 15_000, value: tvRes });
      return tvRes;
    }
    const derivDirect = await fetchExtendedFromDerivWs(
      tvSymbol,
      timeframeSlot.toUpperCase() === 'WEEKLY' || timeframeSlot.toUpperCase() === 'MONTHLY'
        ? 'Daily'
        : timeframeSlot,
      timeframeSlot.toUpperCase() === 'MONTHLY' ? 360 : timeframeSlot.toUpperCase() === 'WEEKLY' ? 210 : 80,
    );
    if (derivDirect?.candles?.length) {
      const candles =
        timeframeSlot.toUpperCase() === 'WEEKLY'
          ? aggregateCandles(derivDirect.candles, 7)
          : timeframeSlot.toUpperCase() === 'MONTHLY'
            ? aggregateCandles(derivDirect.candles, 30)
            : derivDirect.candles;
      if (candles.length >= 5) {
        const finalized = finalizeFeedResult('deriv', tvSymbol, mapTvSymbolToDerivTickSymbol(tvSymbol) ?? tvSymbol, timeframeSlot, candles);
        CACHE.set(cacheKey, { expiresAt: Date.now() + 15_000, value: finalized });
        return finalized;
      }
    }
    return {
      ok: false,
      source: 'unavailable',
      tvSymbol,
      feedTicker: mapTvSymbolToDerivTickSymbol(tvSymbol) ?? tvSymbol,
      timeframe: timeframeSlot,
      precision: inferPrecision(tvSymbol),
      candles: [],
      metrics: null,
      latestSweep: null,
      latestFvg: null,
      ictDossier: null,
      error: `Deriv synthetic live feed unavailable for ${tvSymbol} on ${timeframeSlot}. Paste or attach a chart image directly.`,
    };
  }

  const binanceTicker = mapTvSymbolToBinanceTicker(tvSymbol);
  if (binanceTicker) {
    const binRes =
      (await fetchFromBinance(binanceTicker, tvSymbol, timeframeSlot)) ??
      (await fetchFromBybit(binanceTicker, tvSymbol, timeframeSlot));
    if (binRes) {
      CACHE.set(cacheKey, { expiresAt: Date.now() + 20_000, value: binRes });
      return binRes;
    }
  }

  const yahooTicker = mapTvSymbolToYahooTicker(tvSymbol);
  const yahooRes = await fetchFromYahoo(yahooTicker, tvSymbol, timeframeSlot);
  if (yahooRes) {
    CACHE.set(cacheKey, { expiresAt: Date.now() + 20_000, value: yahooRes });
    return yahooRes;
  }

  // Universal fallback: TradingView chart WebSocket supports arbitrary symbols
  const tvFallback = await fetchFromTradingViewWs(tvSymbol, timeframeSlot);
  if (tvFallback) {
    CACHE.set(cacheKey, { expiresAt: Date.now() + 20_000, value: tvFallback });
    return tvFallback;
  }

  return {
    ok: false,
    source: 'unavailable',
    tvSymbol,
    feedTicker: yahooTicker,
    timeframe: timeframeSlot,
    precision: inferPrecision(tvSymbol),
    candles: [],
    metrics: null,
    latestSweep: null,
    latestFvg: null,
    ictDossier: null,
    error: `Live feed unavailable for ${tvSymbol} (${yahooTicker}) on ${timeframeSlot}. Paste a chart screenshot or attach an image directly.`,
  };
}

export async function fetchLiveMtfPairSnapshot(
  rawSymbol: string,
  timeframeSlot: string,
  rawCorrelated?: string,
  opts?: { includeCoupled?: boolean },
): Promise<LiveMtfPairSnapshot> {
  const tvSymbol = normalizeTradingViewSymbol(rawSymbol);
  const corrSymbol = normalizeTradingViewSymbol(rawCorrelated ?? getCorrelatedSmtSymbol(tvSymbol));
  const ny = getNyKillzoneStatus();
  const isSynthetic = isDerivSyntheticSymbol(tvSymbol) || isWeltradeSymbol(tvSymbol);
  const ipdaTime = getIpdaTimeEngineState(new Date(), isSynthetic);

  const [primary, correlated, dailyRef] = await Promise.all([
    fetchLiveOhlcvCandles(tvSymbol, timeframeSlot),
    corrSymbol && corrSymbol !== tvSymbol ? fetchLiveOhlcvCandles(corrSymbol, timeframeSlot) : Promise.resolve(null),
    timeframeSlot.toUpperCase() === 'DAILY'
      ? Promise.resolve(null)
      : fetchLiveOhlcvCandles(tvSymbol, 'Daily'),
  ]);

  const dailyFeed = timeframeSlot.toUpperCase() === 'DAILY' ? primary : dailyRef;
  const ipdaLookback =
    dailyFeed?.ok && dailyFeed.candles.length >= 5
      ? computeIpdaLookbackMatrix(dailyFeed.candles, dailyFeed.precision)
      : primary.ok && primary.candles.length >= 5
        ? computeIpdaLookbackMatrix(primary.candles, primary.precision)
        : null;

  let smtComparisonSummary = 'Correlated asset feed unavailable.';
  if (primary.ok && correlated?.ok && primary.metrics && correlated.metrics) {
    const sameZone = primary.metrics.zoneLabel === correlated.metrics.zoneLabel;
    const sweepPrimary = primary.latestSweep ? `${primary.latestSweep.kind} sweep @ ${primary.latestSweep.sweptLevel}` : 'no recent sweep';
    const sweepCorr = correlated.latestSweep ? `${correlated.latestSweep.kind} sweep @ ${correlated.latestSweep.sweptLevel}` : 'no recent sweep';
    smtComparisonSummary = `${tvSymbol} (${primary.metrics.zoneLabel}, ${primary.metrics.positionInRangePct}% of range, ${sweepPrimary}) vs ${corrSymbol} (${correlated.metrics.zoneLabel}, ${correlated.metrics.positionInRangePct}% of range, ${sweepCorr}) — ${sameZone ? 'Symmetrical delivery' : 'Potential intermarket divergence window'}.`;
  }

  let coupledFrames: Partial<Record<'4H' | '15M' | '5M' | '1M', LiveFeedResult>> | undefined;
  let fourHourPo3: FourHourPo3Analysis | null | undefined;
  let coupled15m5m1m: Coupled15m5m1mAnalysis | null | undefined;

  if (opts?.includeCoupled) {
    const tfUpper = timeframeSlot.toUpperCase();
    const getFrame = (slot: '4H' | '15M' | '5M' | '1M') =>
      tfUpper === slot ? Promise.resolve(primary) : fetchLiveOhlcvCandles(tvSymbol, slot);

    let f4h: LiveFeedResult;
    let f15m: LiveFeedResult;
    let f5m: LiveFeedResult;
    let f1m: LiveFeedResult;
    if (isWeltradeSymbol(tvSymbol)) {
      f4h = await getFrame('4H');
      f15m = await getFrame('15M');
      f5m = await getFrame('5M');
      f1m = await getFrame('1M');
    } else {
      [f4h, f15m, f5m, f1m] = await Promise.all([
        getFrame('4H'),
        getFrame('15M'),
        getFrame('5M'),
        getFrame('1M'),
      ]);
    }

    coupledFrames = {
      '4H': f4h,
      '15M': f15m,
      '5M': f5m,
      '1M': f1m,
    };

    const prec =
      f5m.precision ?? f15m.precision ?? f4h.precision ?? primary.precision ?? inferPrecision(tvSymbol);
    const liveSpot =
      f1m.candles.slice(-1)[0]?.close ??
      f5m.candles.slice(-1)[0]?.close ??
      primary.liveQuote?.mid ??
      null;

    fourHourPo3 =
      f4h.ok && f4h.candles.length >= 3
        ? analyzeFourHourPo3({
            candles4h: f4h.candles,
            livePrice: liveSpot,
            precision: prec,
            smtDivergenceNote: smtComparisonSummary,
          })
        : null;

    coupled15m5m1m = analyzeCoupled15m5m1m({
      symbol: tvSymbol,
      candles15m: f15m.ok ? f15m.candles.slice(-48) : [],
      candles5m: f5m.ok ? f5m.candles.slice(-48) : [],
      candles1m: f1m.ok ? f1m.candles.slice(-48) : [],
      candles4h: f4h.ok ? f4h.candles.slice(-24) : [],
      fourHourPo3,
      precision: prec,
      sessionKillzone: ipdaTime.activeMacroWindow ?? ny.killzone,
      smtDivergenceNote: smtComparisonSummary,
    });
  }

  return {
    ok: primary.ok,
    nyTime: ny.nyTime,
    killzone: ny.killzone,
    primary,
    correlated,
    smtComparisonSummary,
    ipdaTime,
    ipdaLookback,
    ...(coupledFrames ? { coupledFrames } : {}),
    ...(fourHourPo3 !== undefined ? { fourHourPo3 } : {}),
    ...(coupled15m5m1m !== undefined ? { coupled15m5m1m } : {}),
  };
}

export async function fetchFull8TfTelemetrySnapshot(
  rawSymbol: string,
  rawCorrelated?: string,
): Promise<Full8TfTelemetrySnapshot> {
  const tvSymbol = normalizeTradingViewSymbol(rawSymbol);
  const corrSymbol = normalizeTradingViewSymbol(rawCorrelated ?? getCorrelatedSmtSymbol(tvSymbol));
  const ny = getNyKillzoneStatus();
  const isSynthetic = isDerivSyntheticSymbol(tvSymbol) || isWeltradeSymbol(tvSymbol);
  const ipdaTime = getIpdaTimeEngineState(new Date(), isSynthetic);

  let primaryFeeds: LiveFeedResult[];
  let liveQuote: LiveQuoteSnapshot | null = null;
  if (isWeltradeSymbol(tvSymbol)) {
    liveQuote = await fetchWeltradeLiveWsQuote(extractWeltradeCode(tvSymbol)).catch(() => null);
    primaryFeeds = [];
    for (const slot of TOP_DOWN_SEQUENCE) {
      primaryFeeds.push(await fetchLiveOhlcvCandles(tvSymbol, slot));
    }
  } else {
    primaryFeeds = await Promise.all(
      TOP_DOWN_SEQUENCE.map((slot) => fetchLiveOhlcvCandles(tvSymbol, slot)),
    );
  }
  const corr15m =
    corrSymbol && corrSymbol !== tvSymbol ? await fetchLiveOhlcvCandles(corrSymbol, '15M') : null;

  const feedsByTf: Record<string, LiveFeedResult> = {};
  const dossiersByTf: Record<string, TimeframeIctDossier> = {};
  for (let i = 0; i < TOP_DOWN_SEQUENCE.length; i++) {
    const slot = TOP_DOWN_SEQUENCE[i];
    const feed = primaryFeeds[i];
    feedsByTf[slot] = feed;
    if (!liveQuote && feed.liveQuote) {
      liveQuote = feed.liveQuote;
    }
    if (feed.ictDossier) {
      dossiersByTf[slot] = feed.ictDossier;
    }
  }

  const dailyFeed = feedsByTf['Daily'];
  const simFeed =
    (feedsByTf['5M']?.ok && feedsByTf['5M'].candles.length >= 12 ? feedsByTf['5M'] : null) ??
    (feedsByTf['15M']?.ok && feedsByTf['15M'].candles.length >= 12 ? feedsByTf['15M'] : null) ??
    primaryFeeds.find((f) => f.ok && f.candles.length >= 10) ??
    null;

  const precision = simFeed?.precision ?? dailyFeed?.precision ?? inferPrecision(tvSymbol, liveQuote?.mid);
  const ipdaLookback =
    dailyFeed?.ok && dailyFeed.candles.length >= 5
      ? computeIpdaLookbackMatrix(dailyFeed.candles, dailyFeed.precision)
      : simFeed
        ? computeIpdaLookbackMatrix(simFeed.candles, simFeed.precision)
        : null;

  const monthlyDossier = dossiersByTf['Monthly'];
  const m1Dossier = dossiersByTf['1M'];
  const m5Dossier = dossiersByTf['5M'];

  const lines: string[] = [
    `ALGORITHMIC 8-TIMEFRAME TOP-DOWN SCAN (${tvSymbol} | NY ${ny.nyTime} | ${ny.killzone}):`,
  ];
  if (liveQuote?.ok) {
    lines.push(
      `VERIFIED REAL-TIME WELTRADE WS QUOTE (${liveQuote.tvSymbol}): Spot Mid=${liveQuote.mid} | Bid=${liveQuote.bid} | Ask=${liveQuote.ask}${
        liveQuote.change24hPct !== null ? ` | 24h=${liveQuote.change24hPct}%` : ''
      }. ALL LEVELS MUST STRICTLY MATCH THIS ~${liveQuote.mid} MARKET PRICE SCALE.`,
    );
  }
  if (monthlyDossier) {
    const mc = monthlyDossier.currentCandle;
    lines.push(
      `MONTHLY CANDLE EXACT OHLC: Open=${mc.open}, High=${mc.high}, Low=${mc.low}, Current=${mc.close}`,
    );
  }
  if (m1Dossier) {
    lines.push(
      `1M LIVE PRINT & MICRO-STRUCTURE (Section 9.5): Current=${m1Dossier.currentCandle.close} @ ${m1Dossier.currentCandle.timestamp} | MicroChannel=${m1Dossier.microChannel.direction} (slope=${m1Dossier.microChannel.slopePct}%, localizedMSS=${m1Dossier.microChannel.localizedMssFromExtreme} off ${m1Dossier.microChannel.extremePrice})`,
    );
  } else if (m5Dossier) {
    lines.push(
      `5M LIVE MICRO-STRUCTURE (Section 9.5 fallback): Current=${m5Dossier.currentCandle.close} | MicroChannel=${m5Dossier.microChannel.direction} (slope=${m5Dossier.microChannel.slopePct}%, localizedMSS=${m5Dossier.microChannel.localizedMssFromExtreme})`,
    );
  }

  for (const slot of TOP_DOWN_SEQUENCE) {
    const d = dossiersByTf[slot];
    if (d) {
      lines.push(`- ${d.summaryLine}`);
    } else {
      lines.push(`- ${slot}: Live OHLC feed unavailable (rely strictly on attached chart frame if present).`);
    }
  }

  if (corr15m?.ok && corr15m.metrics && dossiersByTf['15M']) {
    const p15 = dossiersByTf['15M'];
    lines.push(
      `INTERMARKET SMT REFERENCE (15M): ${tvSymbol} [${p15.metrics.zoneLabel}, ${p15.metrics.positionInRangePct}%, Close=${p15.currentCandle.close}] vs ${corrSymbol} [${corr15m.metrics.zoneLabel}, ${corr15m.metrics.positionInRangePct}%, Close=${corr15m.metrics.lastClose}]`,
    );
  } else {
    lines.push(
      `INTERMARKET SMT REFERENCE: Correlated SMT chart (${corrSymbol || 'N/A'}) live feed unavailable — evaluate strictly on internal PD arrays & IPDA mechanics unless operator supplied a second-asset chart.`,
    );
  }

  const f4hCandles = feedsByTf['4H']?.ok ? feedsByTf['4H'].candles.slice(-24) : [];
  const f15mCandles = feedsByTf['15M']?.ok ? feedsByTf['15M'].candles.slice(-48) : [];
  const f5mCandles = feedsByTf['5M']?.ok ? feedsByTf['5M'].candles.slice(-48) : [];
  const f1mCandles = feedsByTf['1M']?.ok ? feedsByTf['1M'].candles.slice(-48) : [];

  const fourHourPo3 =
    f4hCandles.length >= 3
      ? analyzeFourHourPo3({
          candles4h: f4hCandles,
          livePrice: liveQuote?.mid ?? simFeed?.candles.slice(-1)[0]?.close ?? null,
          precision,
        })
      : null;

  const coupled15m5m1m = analyzeCoupled15m5m1m({
    symbol: tvSymbol,
    candles15m: f15mCandles,
    candles5m: f5mCandles,
    candles1m: f1mCandles,
    candles4h: f4hCandles,
    fourHourPo3,
    htfDailyBias:
      dossiersByTf['Daily']?.bias === 'BULLISH'
        ? 'BULLISH'
        : dossiersByTf['Daily']?.bias === 'BEARISH'
          ? 'BEARISH'
          : 'NO_TRADE_WAIT',
    precision,
    sessionKillzone: ipdaTime.activeMacroWindow ?? ny.killzone,
  });

  if (fourHourPo3?.ok) {
    lines.push(`DEXTERLAB 4H PO3 ENGINE: ${fourHourPo3.summaryLine}`);
    lines.push(`4H PO3 DIRECTIVE: ${fourHourPo3.actionDirective}`);
  }
  if (coupled15m5m1m.ok) {
    lines.push(`COUPLED 15M -> 5M -> 1M ICT 2022 GATE: ${coupled15m5m1m.honestSummary}`);
    if (coupled15m5m1m.conflictReasons.length > 0 || coupled15m5m1m.unmetGates.length > 0) {
      lines.push(
        `UNMET / NON-BLUFF GATES: ${[...coupled15m5m1m.conflictReasons, ...coupled15m5m1m.unmetGates].join(' | ')}`,
      );
    }
  }

  return {
    ok: Object.keys(dossiersByTf).length > 0,
    symbol: tvSymbol,
    correlatedSymbol: corrSymbol,
    nyTime: ny.nyTime,
    killzone: ny.killzone,
    ipdaTime,
    ipdaLookback,
    feedsByTf,
    dossiersByTf,
    summaryText: lines.join('\n'),
    simulationCandles: simFeed?.candles ?? [],
    simulationTimeframe: simFeed?.timeframe ?? '5M',
    precision,
    liveQuote,
    fourHourPo3,
    coupled15m5m1m,
  };
}

function mapTvSymbolToDerivTickSymbol(tvSymbol: string): string | null {
  const upper = normalizeTradingViewSymbol(tvSymbol);
  if (upper.includes('VOLATILITY_75_1S')) return '1HZ75V';
  if (upper.includes('VOLATILITY_75')) return 'R_75';
  if (upper.includes('VOLATILITY_100_1S')) return '1HZ100V';
  if (upper.includes('VOLATILITY_100')) return 'R_100';
  if (upper.includes('VOLATILITY_50')) return 'R_50';
  if (upper.includes('VOLATILITY_25')) return 'R_25';
  if (upper.includes('VOLATILITY_10')) return 'R_10';
  return null;
}

function mapSlotToDerivGranularity(slot: string): number {
  switch (slot.toUpperCase()) {
    case '1M':
    case '1':
      return 60;
    case '5M':
    case '5':
      return 300;
    case '15M':
    case '15':
      return 900;
    case '1H':
    case '60':
      return 3600;
    case '4H':
    case '240':
      return 14400;
    case 'DAILY':
    case 'D':
    default:
      return 86400;
  }
}

async function fetchExtendedFromDerivWs(
  tvSymbol: string,
  slot: string,
  targetBars: number,
): Promise<{ source: 'deriv'; candles: Candle[] } | null> {
  const derivSymbol = mapTvSymbolToDerivTickSymbol(tvSymbol);
  if (!derivSymbol) return null;
  const granularity = mapSlotToDerivGranularity(slot);
  const count = Math.max(50, Math.min(2500, targetBars));

  return new Promise((resolve) => {
    let settled = false;
    const finish = (val: { source: 'deriv'; candles: Candle[] } | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        ws.close();
      } catch {
        // Ignore close error
      }
      resolve(val);
    };

    const ws = new WebSocket('wss://ws.derivws.com/websockets/v3?app_id=1089');
    const timer = setTimeout(() => finish(null), 8500);

    ws.on('open', () => {
      ws.send(
        JSON.stringify({
          ticks_history: derivSymbol,
          adjust_start_time: 1,
          count,
          end: 'latest',
          granularity,
          style: 'candles',
        }),
      );
    });

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as {
          candles?: Array<{ epoch: number; open: number; high: number; low: number; close: number }>;
          error?: { message?: string };
        };
        if (msg.error) {
          finish(null);
          return;
        }
        if (Array.isArray(msg.candles) && msg.candles.length >= 20) {
          const candles: Candle[] = msg.candles
            .map((c) => {
              const epochMs = Number(c.epoch) * 1000;
              return {
                timestamp: formatNyTimestamp(epochMs, slot),
                epochMs,
                open: Number(c.open),
                high: Number(c.high),
                low: Number(c.low),
                close: Number(c.close),
                volume: 0,
              };
            })
            .filter(
              (c) =>
                Number.isFinite(c.open) &&
                Number.isFinite(c.high) &&
                Number.isFinite(c.low) &&
                Number.isFinite(c.close),
            );
          finish(candles.length >= 20 ? { source: 'deriv', candles } : null);
        }
      } catch {
        finish(null);
      }
    });

    ws.on('error', () => finish(null));
    ws.on('close', () => finish(null));
  });
}

async function fetchExtendedFromBinance(
  binanceSymbol: string,
  slot: string,
  targetBars: number,
): Promise<{ source: 'binance'; candles: Candle[] } | null> {
  const interval = mapTimeframeToBinanceInterval(slot);
  const limit = Math.min(1000, Math.max(100, targetBars));
  const collected: Candle[] = [];
  let endTime: number | undefined;
  const batches = targetBars > 1000 ? 2 : 1;

  for (let b = 0; b < batches; b++) {
    const qs = new URLSearchParams({
      symbol: binanceSymbol,
      interval,
      limit: String(limit),
    });
    if (endTime) qs.set('endTime', String(endTime));
    const url = `https://api.binance.com/api/v3/klines?${qs.toString()}`;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 7000);
    try {
      const resp = await fetch(url, { signal: ctrl.signal });
      if (!resp.ok) break;
      const rows = (await resp.json()) as Array<[number, string, string, string, string, string]>;
      if (!Array.isArray(rows) || rows.length === 0) break;
      const batchCandles: Candle[] = rows
        .map((r) => ({
          timestamp: formatNyTimestamp(Number(r[0]), slot),
          epochMs: Number(r[0]),
          open: Number(r[1]),
          high: Number(r[2]),
          low: Number(r[3]),
          close: Number(r[4]),
          volume: Number(r[5]),
        }))
        .filter((c) => Number.isFinite(c.open) && Number.isFinite(c.high) && Number.isFinite(c.low) && Number.isFinite(c.close));
      if (batchCandles.length === 0) break;
      collected.unshift(...batchCandles);
      endTime = (batchCandles[0].epochMs ?? Date.now()) - 1;
    } catch {
      break;
    } finally {
      clearTimeout(timer);
    }
  }

  if (collected.length < 30) return null;
  const deduped = Array.from(new Map(collected.map((c) => [c.epochMs ?? c.timestamp, c])).values()).sort(
    (a, b) => (a.epochMs ?? 0) - (b.epochMs ?? 0),
  );
  return { source: 'binance', candles: deduped.slice(-targetBars) };
}

async function fetchExtendedFromYahoo(
  yahooTicker: string,
  slot: string,
  targetBars: number,
): Promise<{ source: 'yahoo'; candles: Candle[] } | null> {
  const upper = slot.toUpperCase();
  const cfg =
    upper === 'DAILY' || upper === 'D'
      ? { interval: '1d', range: '5y', groupSize: 1 }
      : upper === '4H' || upper === '240'
        ? { interval: '1h', range: '730d', groupSize: 4 }
        : upper === '1H' || upper === '60'
          ? { interval: '1h', range: '730d', groupSize: 1 }
          : upper === '15M' || upper === '15'
            ? { interval: '15m', range: '60d', groupSize: 1 }
            : upper === '5M' || upper === '5'
              ? { interval: '5m', range: '60d', groupSize: 1 }
              : { interval: '1m', range: '7d', groupSize: 1 };

  const tickersToTry = [yahooTicker];
  if (YAHOO_ETF_PROXY[yahooTicker]) tickersToTry.push(YAHOO_ETF_PROXY[yahooTicker]);

  for (const ticker of tickersToTry) {
    for (const host of ['query2.finance.yahoo.com', 'query1.finance.yahoo.com'] as const) {
      const url = `https://${host}/v8/finance/chart/${encodeURIComponent(ticker)}?interval=${cfg.interval}&range=${cfg.range}&includePrePost=true`;
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 9000);
      try {
        const resp = await fetch(url, {
          signal: ctrl.signal,
          headers: { 'User-Agent': 'Mozilla/5.0' },
        });
        if (!resp.ok) continue;
        const json = (await resp.json()) as {
          chart?: {
            result?: Array<{
              timestamp?: number[];
              indicators?: {
                quote?: Array<{
                  open?: Array<number | null>;
                  high?: Array<number | null>;
                  low?: Array<number | null>;
                  close?: Array<number | null>;
                  volume?: Array<number | null>;
                }>;
              };
            }>;
          };
        };
        const result = json.chart?.result?.[0];
        const tsList = result?.timestamp ?? [];
        const quote = result?.indicators?.quote?.[0];
        if (!quote || tsList.length < 20) continue;

        const raw: Candle[] = [];
        for (let i = 0; i < tsList.length; i++) {
          const o = quote.open?.[i];
          const h = quote.high?.[i];
          const l = quote.low?.[i];
          const c = quote.close?.[i];
          const v = quote.volume?.[i];
          if (o == null || h == null || l == null || c == null) continue;
          if (!Number.isFinite(o) || !Number.isFinite(h) || !Number.isFinite(l) || !Number.isFinite(c)) continue;
          raw.push({
            timestamp: formatNyTimestamp(tsList[i] * 1000, slot),
            epochMs: tsList[i] * 1000,
            open: o,
            high: h,
            low: l,
            close: c,
            volume: typeof v === 'number' && Number.isFinite(v) ? v : 0,
          });
        }
        const aggregated = cfg.groupSize > 1 ? aggregateCandles(raw, cfg.groupSize) : raw;
        if (aggregated.length >= 25) {
          return { source: 'yahoo', candles: aggregated.slice(-targetBars) };
        }
      } catch {
        // Try next host
      } finally {
        clearTimeout(timer);
      }
    }
  }
  return null;
}

export async function fetchExtendedHistoricalCandles(
  rawSymbol: string,
  timeframeSlot: string,
  targetBars = 600,
): Promise<{
  ok: boolean;
  symbol: string;
  timeframe: string;
  source: 'yahoo' | 'binance' | 'tradingview' | 'deriv' | 'weltrade' | 'unavailable';
  precision: number;
  candles: Candle[];
  cached: boolean;
}> {
  const tvSymbol = normalizeTradingViewSymbol(rawSymbol);
  const clampedBars = Math.max(80, Math.min(2500, Math.floor(targetBars)));
  const datasetsDir = path.resolve(getDataRoot(), 'datasets');
  fs.mkdirSync(datasetsDir, { recursive: true });
  const safeFile = `${tvSymbol.replace(/[^a-zA-Z0-9_-]/g, '_')}__${timeframeSlot.toUpperCase().replace(/[^A-Z0-9]/g, '')}.json`;
  const cachePath = resolveSafeChildPath(datasetsDir, safeFile);

  const ttlMs = timeframeSlot.toUpperCase() === 'DAILY' ? 3_600_000 : 900_000;
  if (fs.existsSync(cachePath)) {
    try {
      const cached = JSON.parse(fs.readFileSync(cachePath, 'utf8')) as {
        savedAtMs: number;
        source: 'yahoo' | 'binance' | 'tradingview' | 'deriv' | 'weltrade';
        candles: Candle[];
      };
      if (
        cached &&
        Date.now() - cached.savedAtMs < ttlMs &&
        Array.isArray(cached.candles) &&
        cached.candles.length >= Math.min(80, clampedBars)
      ) {
        return {
          ok: true,
          symbol: tvSymbol,
          timeframe: timeframeSlot,
          source: cached.source,
          precision: inferPrecision(tvSymbol, cached.candles[cached.candles.length - 1]?.close),
          candles: cached.candles.slice(-clampedBars),
          cached: true,
        };
      }
    } catch {
      // Cache corrupt; re-fetch
    }
  }

  let fetched:
    | { source: 'yahoo' | 'binance' | 'tradingview' | 'deriv' | 'weltrade'; candles: Candle[] }
    | null = null;

  if (isWeltradeSymbol(tvSymbol)) {
    const wtHist = await fetchFromWeltradeCharts(
      extractWeltradeCode(tvSymbol),
      tvSymbol,
      timeframeSlot,
      Math.min(1200, clampedBars),
    );
    if (wtHist.result?.ok) {
      fetched = { source: 'weltrade', candles: wtHist.result.candles };
    }
  } else if (isDerivSyntheticSymbol(tvSymbol)) {
    fetched = await fetchExtendedFromDerivWs(tvSymbol, timeframeSlot, clampedBars);
    if (!fetched) {
      const tvLive = await fetchFromTradingViewWs(tvSymbol, timeframeSlot);
      if (tvLive?.ok) fetched = { source: 'tradingview', candles: tvLive.candles };
    }
  } else {
    const binTicker = mapTvSymbolToBinanceTicker(tvSymbol);
    if (binTicker) {
      fetched = await fetchExtendedFromBinance(binTicker, timeframeSlot, clampedBars);
    }
    if (!fetched) {
      const yahooTicker = mapTvSymbolToYahooTicker(tvSymbol);
      fetched = await fetchExtendedFromYahoo(yahooTicker, timeframeSlot, clampedBars);
    }
    if (!fetched) {
      const tvLive = await fetchFromTradingViewWs(tvSymbol, timeframeSlot);
      if (tvLive?.ok) fetched = { source: 'tradingview', candles: tvLive.candles };
    }
  }

  if (!fetched || fetched.candles.length < 20) {
    return {
      ok: false,
      symbol: tvSymbol,
      timeframe: timeframeSlot,
      source: 'unavailable',
      precision: inferPrecision(tvSymbol),
      candles: [],
      cached: false,
    };
  }

  try {
    fs.writeFileSync(
      cachePath,
      JSON.stringify({
        savedAtMs: Date.now(),
        source: fetched.source,
        candles: fetched.candles,
      }),
      'utf8',
    );
  } catch {
    // Non-fatal disk cache failure
  }

  return {
    ok: true,
    symbol: tvSymbol,
    timeframe: timeframeSlot,
    source: fetched.source,
    precision: inferPrecision(tvSymbol, fetched.candles[fetched.candles.length - 1]?.close),
    candles: fetched.candles.slice(-clampedBars),
    cached: false,
  };
}

export async function scanMultiAssetWatchlist(
  timeframeSlot = '15M',
  ruleWeights: RuleWeightRecord[] = [],
  extraSpecs: WatchlistAssetSpec[] = [],
  trades: import('../src/lib/learningJournal.ts').TradeRecord[] = [],
): Promise<{
  ok: boolean;
  scannedAtUtc: string;
  nyTime: string;
  killzone: string;
  timeframe: string;
  topSetup: ScannerAssetSnapshot | null;
  assets: ScannerAssetSnapshot[];
}> {
  const ny = getNyKillzoneStatus();
  const mergedSpecs: WatchlistAssetSpec[] = [];
  const seenSpecs = new Set<string>();
  for (const spec of [...SCANNER_WATCHLIST, ...extraSpecs]) {
    const canon = normalizeTradingViewSymbol(spec.symbol);
    if (!seenSpecs.has(canon)) {
      seenSpecs.add(canon);
      mergedSpecs.push({
        ...spec,
        symbol: canon,
        correlatedSymbol: normalizeTradingViewSymbol(spec.correlatedSymbol),
      });
    }
  }

  const uniqueSymbols = Array.from(
    new Set([
      ...mergedSpecs.map((w) => w.symbol),
      ...mergedSpecs.map((w) => w.correlatedSymbol),
    ]),
  );

  const feedEntries = await Promise.all(
    uniqueSymbols.map(async (sym) => {
      const feed = await fetchLiveOhlcvCandles(sym, timeframeSlot).catch(() => null);
      return [sym, feed] as const;
    }),
  );
  const feedMap = new Map<string, LiveFeedResult | null>(feedEntries);

  const assets = mergedSpecs.map((spec) => {
    const primary = feedMap.get(spec.symbol);
    const correlated = feedMap.get(spec.correlatedSymbol);
    return scoreScannerAsset({
      spec,
      timeframe: timeframeSlot,
      source: primary?.ok ? primary.source : 'unavailable',
      primaryCandles: primary?.candles ?? [],
      correlatedCandles: correlated?.candles ?? [],
      ruleWeights,
      trades,
      error: primary?.error,
    });
  }).sort((a, b) => b.score - a.score);

  const topSetup = assets.find((a) => a.score > 0 && a.lastPrice !== null) ?? assets[0] ?? null;

  return {
    ok: assets.some((a) => a.lastPrice !== null),
    scannedAtUtc: new Date().toISOString(),
    nyTime: ny.nyTime,
    killzone: ny.killzone,
    timeframe: timeframeSlot,
    topSetup,
    assets,
  };
}

