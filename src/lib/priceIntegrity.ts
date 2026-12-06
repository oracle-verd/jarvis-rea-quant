import { type Candle, normalizeTradingViewSymbol } from './ictDexter.ts';

export interface SymbolTaggedFrame {
  timeframe: string;
  symbol?: string;
  source?: string;
}

export interface VerifiedPriceEnvelope {
  symbol: string;
  minLow: number;
  maxHigh: number;
  lastClose: number;
  precision: number;
  verifiedTimeframes: string[];
  hasOhlcvBars: boolean;
  quoteSource: 'ohlcv' | 'live_ws_quote';
}

export interface PriceIntegrityAuditResult {
  ok: boolean;
  suspiciousPrices: number[];
  checkedCount: number;
  allowedRange: [number, number];
  reason?: string;
}

export interface ChartLoadReadiness {
  ready: boolean;
  reason?: string;
}

export function isFrameMatchingSymbol(
  frame: Pick<SymbolTaggedFrame, 'symbol' | 'source'>,
  targetSymbol: string,
): boolean {
  const canonicalTarget = normalizeTradingViewSymbol(targetSymbol);
  if (frame.symbol && frame.symbol.trim()) {
    return normalizeTradingViewSymbol(frame.symbol) === canonicalTarget;
  }
  // Manual image uploads / pastes don't always carry embedded metadata; only reject untagged frames if source is programmatic live_feed
  return frame.source !== 'live_feed';
}

export function filterFramesForSymbol<T extends SymbolTaggedFrame>(
  frames: T[],
  targetSymbol: string,
): { matching: T[]; rejectedCount: number } {
  const matching: T[] = [];
  let rejectedCount = 0;
  for (const frame of frames) {
    if (isFrameMatchingSymbol(frame, targetSymbol)) {
      matching.push(frame);
    } else {
      rejectedCount++;
    }
  }
  return { matching, rejectedCount };
}

export function computeVerifiedPriceEnvelope(params: {
  symbol: string;
  precision?: number;
  feeds: Array<{
    timeframe: string;
    ok?: boolean;
    tvSymbol?: string;
    candles?: Candle[];
    precision?: number;
  }>;
  liveQuote?: {
    ok?: boolean;
    tvSymbol?: string;
    mid?: number;
    bid?: number;
    ask?: number;
  } | null;
}): VerifiedPriceEnvelope | null {
  const canonical = normalizeTradingViewSymbol(params.symbol);
  let minLow = Infinity;
  let maxHigh = -Infinity;
  let lastClose = NaN;
  let inferredPrecision = params.precision ?? 2;
  const verifiedTimeframes: string[] = [];

  for (const feed of params.feeds) {
    if (feed.ok === false || !Array.isArray(feed.candles) || feed.candles.length === 0) continue;
    if (feed.tvSymbol && normalizeTradingViewSymbol(feed.tvSymbol) !== canonical) continue;

    verifiedTimeframes.push(feed.timeframe);
    if (typeof feed.precision === 'number' && Number.isFinite(feed.precision)) {
      inferredPrecision = feed.precision;
    }
    for (const c of feed.candles) {
      if (Number.isFinite(c.low) && c.low < minLow) minLow = c.low;
      if (Number.isFinite(c.high) && c.high > maxHigh) maxHigh = c.high;
    }
    const last = feed.candles[feed.candles.length - 1];
    if (last && Number.isFinite(last.close)) {
      lastClose = last.close;
    }
  }

  if (verifiedTimeframes.length > 0 && Number.isFinite(minLow) && Number.isFinite(maxHigh) && Number.isFinite(lastClose)) {
    return {
      symbol: canonical,
      minLow,
      maxHigh,
      lastClose,
      precision: inferredPrecision,
      verifiedTimeframes,
      hasOhlcvBars: true,
      quoteSource: 'ohlcv',
    };
  }

  const q = params.liveQuote;
  if (q && q.ok !== false && (!q.tvSymbol || normalizeTradingViewSymbol(q.tvSymbol) === canonical)) {
    const mid =
      typeof q.mid === 'number' && Number.isFinite(q.mid) && q.mid > 0
        ? q.mid
        : typeof q.bid === 'number' && Number.isFinite(q.bid) && q.bid > 0
          ? q.bid
          : typeof q.ask === 'number' && Number.isFinite(q.ask) && q.ask > 0
            ? q.ask
            : NaN;
    if (Number.isFinite(mid) && mid > 0) {
      return {
        symbol: canonical,
        minLow: Number((mid * 0.92).toFixed(inferredPrecision)),
        maxHigh: Number((mid * 1.08).toFixed(inferredPrecision)),
        lastClose: mid,
        precision: inferredPrecision,
        verifiedTimeframes: ['Live Quote'],
        hasOhlcvBars: false,
        quoteSource: 'live_ws_quote',
      };
    }
  }

  return null;
}

const NON_PRICE_LINE_RE =
  /\b(?:confluence\s*score|decision\s*tree|scenario\s*#|risk\s*guardrail|max\s*risk|bars|win\s*rate|expectancy)\b/i;

const PRICE_LINE_RE =
  /\b(?:open|high|low|current|delivering\s+at|macro\s+htf\s+draw|micro\s+ltf\s+draw|bsl|ssl|eq|equilibrium|poi|point\s+of\s+interest|entry\s+execution|buy\s+limit|sell\s+limit|hard\s+stop\s+loss|stop\s+loss|\bsl\b|tp1|tp2|tp3|take\s+profit|obsidian|wick\s+c\.e\.|reclaim\s+invalidation|low\s+support|high\s+resistance|-\s*1\.0|-\s*1\.5|-\s*2\.0|-\s*2\.5|-\s*4\.0)\b/i;

const EXTENDED_SD_LINE_RE = /-4\.0\s*sd|extended\s+runner/i;

export function extractCandidatePriceNumbersFromLine(line: string, symbol: string): number[] {
  // Strip symbol names (e.g. PainX-400, BreakX-1200, V75, US100, PlusX-1) before scanning numeric levels
  const symbolTokens = symbol
    .replace(/[^a-zA-Z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((t) => /\d/.test(t));

  let sanitized = line
    // Remove timestamps like 09:30 or 10:45:00
    .replace(/\b\d{1,2}:\d{2}(?::\d{2})?\b/g, ' ')
    // Remove ISO / calendar dates like 2026-12-06 or 12/06/2026
    .replace(/\b\d{4}[-/]\d{1,2}[-/]\d{1,2}\b/g, ' ')
    .replace(/\b\d{1,2}[-/]\d{1,2}[-/]\d{2,4}\b/g, ' ')
    // Remove percentages and R:R / confluence ratios
    .replace(/[+-]?\d+(?:\.\d+)?\s*%/g, ' ')
    .replace(/\b\d+(?:\.\d+)?\s*:\s*1\b/g, ' ')
    .replace(/\b\d+(?:\.\d+)?\s*R\b/gi, ' ')
    .replace(/\b\d+\s*\/\s*10\b/g, ' ')
    // Remove SD multipliers like +/-1.0, -2.0, -2.5, -4.0 SD
    .replace(/(?:\+\/-|[+-])?\s*(?:0\.5|1\.0|1\.5|2\.0|2\.5|3\.0|4\.0)\s*(?:sd|stdv)?\b/gi, ' ')
    // Remove OTE ratios 0.62, 0.705, 0.79 and 50% CE labels
    .replace(/\b0\.(?:618|62|705|786|79)\b/g, ' ')
    // Remove timeframe / lookback tokens like 1M, 5M, 15M, 4H, 20D, 40D, 60D
    .replace(/\b\d+\s*(?:M|H|D|W|S|MO|MIN)\b/gi, ' ')
    // Remove scenario markers (#1, #2, #3, #4, Framework 1-4, Q1-Q4, PO3)
    .replace(/#\s*[1-4]\b/g, ' ')
    .replace(/\bQ[1-4]\b/gi, ' ')
    .replace(/\bPO3\b/gi, ' ')
    .replace(/\b(?:Framework|Scenario)\s*[1-4]\b/gi, ' ');

  for (const tok of symbolTokens) {
    sanitized = sanitized.replace(new RegExp(`\\b${tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi'), ' ');
  }
  sanitized = sanitized.replace(
    /\b(?:PainX|GainX|FlipX|PlusX|BreakX|SwitchX|TrendX|FX-Vol|SFX-Vol|MAX-PainX|MAX-GainX)[-\s]?\d+\b/gi,
    ' ',
  );

  const matches = sanitized.match(/\b\d{1,3}(?:,\d{3})*(?:\.\d+)?\b/g) ?? [];
  const nums: number[] = [];
  for (const raw of matches) {
    const val = Number(raw.replace(/,/g, ''));
    if (!Number.isFinite(val) || val <= 0) continue;
    // Skip small integers (1..9) like bullet ordinals or SD list indexes unless asset itself trades under 20
    if (Number.isInteger(val) && val <= 12) continue;
    nums.push(val);
  }
  return nums;
}

export function auditReportPriceIntegrity(params: {
  reportText: string;
  envelope: VerifiedPriceEnvelope;
}): PriceIntegrityAuditResult {
  const { reportText, envelope } = params;
  const span = Math.max(envelope.maxHigh - envelope.minLow, envelope.lastClose * 0.04);
  const corePad = Math.max(span * 0.4, envelope.lastClose * 0.14);
  const coreMin = Math.max(0.00001, envelope.minLow - corePad);
  const coreMax = envelope.maxHigh + corePad;

  const runnerPad = Math.max(span * 1.25, envelope.lastClose * 0.28);
  const runnerMin = Math.max(0.00001, envelope.minLow - runnerPad);
  const runnerMax = envelope.maxHigh + runnerPad;

  const lines = reportText.split(/\r?\n/);
  const suspicious = new Set<number>();
  let checkedCount = 0;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (NON_PRICE_LINE_RE.test(trimmed)) continue;
    if (!PRICE_LINE_RE.test(trimmed)) continue;

    const isRunnerLine = EXTENDED_SD_LINE_RE.test(trimmed);
    const minBound = isRunnerLine ? runnerMin : coreMin;
    const maxBound = isRunnerLine ? runnerMax : coreMax;

    const nums = extractCandidatePriceNumbersFromLine(trimmed, envelope.symbol);
    for (const num of nums) {
      // Ignore small point-range deltas on high-priced assets (e.g., "range = 340 points")
      if (envelope.lastClose >= 500 && num < envelope.lastClose * 0.25) {
        continue;
      }
      // Ignore exact round milestone thresholds only if inside 25% of price; values far off are genuine errors
      checkedCount++;
      if (num < minBound || num > maxBound) {
        suspicious.add(num);
      }
    }
  }

  const suspiciousPrices = Array.from(suspicious);
  if (suspiciousPrices.length > 0) {
    return {
      ok: false,
      suspiciousPrices,
      checkedCount,
      allowedRange: [
        Number(coreMin.toFixed(envelope.precision)),
        Number(coreMax.toFixed(envelope.precision)),
      ],
      reason: `Price integrity check rejected foreign/hallucinated price(s) [${suspiciousPrices.join(', ')}] for ${envelope.symbol}; verified market envelope is [${envelope.minLow.toFixed(envelope.precision)}..${envelope.maxHigh.toFixed(envelope.precision)}] (last ${envelope.lastClose.toFixed(envelope.precision)}).`,
    };
  }

  return {
    ok: true,
    suspiciousPrices: [],
    checkedCount,
    allowedRange: [
      Number(coreMin.toFixed(envelope.precision)),
      Number(coreMax.toFixed(envelope.precision)),
    ],
  };
}

export function verifyChartLoadReadiness(params: {
  targetSymbol: string;
  iframeLoadedSymbol?: string | null;
  iframeLoaded?: boolean;
  liveFeedSymbol?: string | null;
  liveFeedOk?: boolean;
  liveFeedCandlesCount?: number;
  liveQuoteOk?: boolean;
  liveQuoteSymbol?: string | null;
  uploadedFramesCount?: number;
}): ChartLoadReadiness {
  const target = normalizeTradingViewSymbol(params.targetSymbol);
  const iframeMatches =
    Boolean(params.iframeLoaded) &&
    Boolean(params.iframeLoadedSymbol) &&
    normalizeTradingViewSymbol(params.iframeLoadedSymbol!) === target;

  const feedMatches =
    Boolean(params.liveFeedOk) &&
    (params.liveFeedCandlesCount ?? 0) >= 5 &&
    Boolean(params.liveFeedSymbol) &&
    normalizeTradingViewSymbol(params.liveFeedSymbol!) === target;

  const quoteMatches =
    Boolean(params.liveQuoteOk) &&
    Boolean(params.liveQuoteSymbol) &&
    normalizeTradingViewSymbol(params.liveQuoteSymbol!) === target;

  if (feedMatches) {
    return { ready: true };
  }

  if (iframeMatches && (quoteMatches || (params.uploadedFramesCount ?? 0) > 0)) {
    return { ready: true };
  }

  if (!iframeMatches && !feedMatches) {
    return {
      ready: false,
      reason: `Chart for ${target} is not verified loaded yet (waiting for chart terminal & market data).`,
    };
  }

  return {
    ready: false,
    reason: `Chart terminal loaded for ${target}, but historical market bars or captured chart screenshots are required before running analysis.`,
  };
}
