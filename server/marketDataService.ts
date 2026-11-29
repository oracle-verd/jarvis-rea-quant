import {
  aggregateCandles,
  analyzeIct2022Setup,
  type Bias,
  type Candle,
  computeMarketSnapshotMetrics,
  getCorrelatedSmtSymbol,
  getNyKillzoneStatus,
  mapTvSymbolToBinanceTicker,
  mapTvSymbolToYahooTicker,
  type MarketSnapshotMetrics,
  normalizeTradingViewSymbol,
} from '../src/lib/ictDexter.ts';

export interface LiveFeedResult {
  ok: boolean;
  source: 'yahoo' | 'binance' | 'unavailable';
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
  error?: string;
}

export interface LiveMtfPairSnapshot {
  ok: boolean;
  nyTime: string;
  killzone: string;
  primary: LiveFeedResult;
  correlated: LiveFeedResult | null;
  smtComparisonSummary: string;
}

const CACHE = new Map<string, { expiresAt: number; value: LiveFeedResult }>();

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

function finalizeFeedResult(
  source: 'yahoo' | 'binance',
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
    error: `Live feed unavailable for ${tvSymbol} (${yahooTicker}) on ${timeframeSlot}. Paste a TradingView screenshot or attach an image directly.`,
  };
}

export async function fetchLiveMtfPairSnapshot(
  rawSymbol: string,
  timeframeSlot: string,
  rawCorrelated?: string,
): Promise<LiveMtfPairSnapshot> {
  const tvSymbol = normalizeTradingViewSymbol(rawSymbol);
  const corrSymbol = normalizeTradingViewSymbol(rawCorrelated ?? getCorrelatedSmtSymbol(tvSymbol));
  const ny = getNyKillzoneStatus();

  const [primary, correlated] = await Promise.all([
    fetchLiveOhlcvCandles(tvSymbol, timeframeSlot),
    corrSymbol && corrSymbol !== tvSymbol ? fetchLiveOhlcvCandles(corrSymbol, timeframeSlot) : Promise.resolve(null),
  ]);

  let smtComparisonSummary = 'Correlated asset feed unavailable.';
  if (primary.ok && correlated?.ok && primary.metrics && correlated.metrics) {
    const sameZone = primary.metrics.zoneLabel === correlated.metrics.zoneLabel;
    const sweepPrimary = primary.latestSweep ? `${primary.latestSweep.kind} sweep @ ${primary.latestSweep.sweptLevel}` : 'no recent sweep';
    const sweepCorr = correlated.latestSweep ? `${correlated.latestSweep.kind} sweep @ ${correlated.latestSweep.sweptLevel}` : 'no recent sweep';
    smtComparisonSummary = `${tvSymbol} (${primary.metrics.zoneLabel}, ${primary.metrics.positionInRangePct}% of range, ${sweepPrimary}) vs ${corrSymbol} (${correlated.metrics.zoneLabel}, ${correlated.metrics.positionInRangePct}% of range, ${sweepCorr}) — ${sameZone ? 'Symmetrical delivery' : 'Potential intermarket divergence window'}.`;
  }

  return {
    ok: primary.ok,
    nyTime: ny.nyTime,
    killzone: ny.killzone,
    primary,
    correlated,
    smtComparisonSummary,
  };
}
