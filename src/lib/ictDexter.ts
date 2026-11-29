export type Bias = 'BULLISH' | 'BEARISH' | 'NO_TRADE_WAIT';

export interface Candle {
  timestamp: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export interface SwingPoint {
  index: number;
  timestamp: string;
  price: number;
  kind: 'BSL_HIGH' | 'SSL_LOW';
}

export interface LiquiditySweep {
  sweepIndex: number;
  timestamp: string;
  sweptPoolKind: 'BSL' | 'SSL';
  sweptLevel: number;
  extremePrice: number;
  expectedDirection: Bias;
}

export interface FairValueGap {
  index: number;
  timestamp: string;
  direction: 'BULLISH' | 'BEARISH';
  high: number;
  low: number;
  consequentEncroachment: number;
  mitigated: boolean;
}

export interface DexterLabProjections {
  bias: 'BULLISH' | 'BEARISH';
  anchorHigh: number;
  anchorLow: number;
  legRange: number;
  equilibrium50: number;
  ote62: number;
  ote705: number;
  ote79: number;
  sdNeg1_0: number;
  sdNeg1_5: number;
  sdNeg2_0: number;
  sdNeg2_5: number;
  sdNeg4_0: number;
}

export interface IctSetupAnalysis {
  ok: boolean;
  symbol: string;
  timeframe: string;
  sessionKillzone: string;
  htfBias: Bias;
  ltfBias: Bias;
  verdict: Bias;
  ictStages: {
    liquiditySweep: boolean;
    displacement: boolean;
    mss: boolean;
    fvgOte: boolean;
  };
  sweep: LiquiditySweep | null;
  mss: {
    confirmed: boolean;
    brokenLevel: number | null;
    breakIndex: number | null;
    timestamp: string | null;
  };
  activeFvg: FairValueGap | null;
  dexterlabSd: DexterLabProjections | null;
  executionPlan: {
    entry: number;
    stopLoss: number;
    tp1Neg1_0Sd: number;
    tp2Neg2_0Sd: number;
    tp2ExtNeg2_5Sd: number;
    runnerNeg4_0Sd: number;
    rrTp1: number;
    rrTp2: number;
    rrRunner: number;
  } | null;
  confluenceScore: number;
  invalidation: string;
  reason?: string;
}

function roundVal(value: number, precision = 4): number {
  const factor = 10 ** precision;
  return Math.round(value * factor) / factor;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

export function detectSwings(candles: Candle[], lookback = 2): SwingPoint[] {
  if (candles.length < 2 * lookback + 1) return [];
  const swings: SwingPoint[] = [];

  for (let i = lookback; i < candles.length - lookback; i++) {
    const left = candles.slice(i - lookback, i);
    const right = candles.slice(i + 1, i + 1 + lookback);
    const cur = candles[i];

    const leftMax = Math.max(...left.map((c) => c.high));
    const rightMax = Math.max(...right.map((c) => c.high));
    if (cur.high > leftMax && cur.high >= rightMax) {
      swings.push({ index: i, timestamp: cur.timestamp, price: cur.high, kind: 'BSL_HIGH' });
    }

    const leftMin = Math.min(...left.map((c) => c.low));
    const rightMin = Math.min(...right.map((c) => c.low));
    if (cur.low < leftMin && cur.low <= rightMin) {
      swings.push({ index: i, timestamp: cur.timestamp, price: cur.low, kind: 'SSL_LOW' });
    }
  }
  return swings;
}

export function detectLatestSweep(candles: Candle[], swings: SwingPoint[]): LiquiditySweep | null {
  if (candles.length === 0 || swings.length === 0) return null;

  for (let idx = candles.length - 1; idx >= 1; idx--) {
    const bar = candles[idx];
    const priorHighs = swings.filter((s) => s.kind === 'BSL_HIGH' && s.index < idx - 1);
    const priorLows = swings.filter((s) => s.kind === 'SSL_LOW' && s.index < idx - 1);

    if (priorHighs.length > 0) {
      const refHigh = priorHighs.reduce((a, b) => (b.index > a.index ? b : a));
      if (bar.high > refHigh.price && bar.close < refHigh.price) {
        return {
          sweepIndex: idx,
          timestamp: bar.timestamp,
          sweptPoolKind: 'BSL',
          sweptLevel: refHigh.price,
          extremePrice: bar.high,
          expectedDirection: 'BEARISH',
        };
      }
    }

    if (priorLows.length > 0) {
      const refLow = priorLows.reduce((a, b) => (b.index > a.index ? b : a));
      if (bar.low < refLow.price && bar.close > refLow.price) {
        return {
          sweepIndex: idx,
          timestamp: bar.timestamp,
          sweptPoolKind: 'SSL',
          sweptLevel: refLow.price,
          extremePrice: bar.low,
          expectedDirection: 'BULLISH',
        };
      }
    }
  }

  return null;
}

export function detectDisplacementIndices(
  candles: Candle[],
  startIdx: number,
  direction: Bias,
  atrMult = 1.35,
  minBodyRatio = 0.58,
): number[] {
  if (candles.length < 5 || direction === 'NO_TRADE_WAIT') return [];

  const baselineSlice = candles
    .slice(Math.max(0, startIdx - 14), startIdx + 1)
    .map((c) => Math.max(c.high - c.low, 1e-9));
  const baseline = median(baselineSlice);

  const hits: number[] = [];
  for (let i = startIdx; i < candles.length; i++) {
    const bar = candles[i];
    const body = Math.abs(bar.close - bar.open);
    const range = Math.max(bar.high - bar.low, 1e-9);
    const bodyRatio = body / range;
    const dirOk = direction === 'BEARISH' ? bar.close < bar.open : bar.close > bar.open;
    if (dirOk && body >= atrMult * baseline && bodyRatio >= minBodyRatio) {
      hits.push(i);
    }
  }
  return hits;
}

export function detectMss(
  candles: Candle[],
  swings: SwingPoint[],
  sweep: LiquiditySweep,
): { confirmed: boolean; brokenLevel: number | null; breakIndex: number | null; timestamp: string | null } {
  if (sweep.expectedDirection === 'BEARISH') {
    const opposing = swings.filter((s) => s.kind === 'SSL_LOW' && s.index < sweep.sweepIndex);
    if (opposing.length === 0) {
      return { confirmed: false, brokenLevel: null, breakIndex: null, timestamp: null };
    }
    const pivot = opposing.reduce((a, b) => (b.index > a.index ? b : a));
    for (let i = sweep.sweepIndex; i < candles.length; i++) {
      if (candles[i].close < pivot.price) {
        return { confirmed: true, brokenLevel: pivot.price, breakIndex: i, timestamp: candles[i].timestamp };
      }
    }
  } else if (sweep.expectedDirection === 'BULLISH') {
    const opposing = swings.filter((s) => s.kind === 'BSL_HIGH' && s.index < sweep.sweepIndex);
    if (opposing.length === 0) {
      return { confirmed: false, brokenLevel: null, breakIndex: null, timestamp: null };
    }
    const pivot = opposing.reduce((a, b) => (b.index > a.index ? b : a));
    for (let i = sweep.sweepIndex; i < candles.length; i++) {
      if (candles[i].close > pivot.price) {
        return { confirmed: true, brokenLevel: pivot.price, breakIndex: i, timestamp: candles[i].timestamp };
      }
    }
  }

  return { confirmed: false, brokenLevel: null, breakIndex: null, timestamp: null };
}

export function detectFvgs(candles: Candle[], startIdx: number, direction: Bias): FairValueGap[] {
  if (direction === 'NO_TRADE_WAIT') return [];
  const fvgs: FairValueGap[] = [];
  const scanStart = Math.max(1, startIdx);

  for (let i = scanStart; i < candles.length - 1; i++) {
    const prev = candles[i - 1];
    const mid = candles[i];
    const next = candles[i + 1];

    if (direction === 'BULLISH' && prev.high < next.low) {
      const low = prev.high;
      const high = next.low;
      const ce = roundVal((high + low) / 2);
      const mitigated = candles.slice(i + 2).some((c) => c.low <= ce);
      fvgs.push({
        index: i,
        timestamp: mid.timestamp,
        direction: 'BULLISH',
        high: roundVal(high),
        low: roundVal(low),
        consequentEncroachment: ce,
        mitigated,
      });
    } else if (direction === 'BEARISH' && prev.low > next.high) {
      const high = prev.low;
      const low = next.high;
      const ce = roundVal((high + low) / 2);
      const mitigated = candles.slice(i + 2).some((c) => c.high >= ce);
      fvgs.push({
        index: i,
        timestamp: mid.timestamp,
        direction: 'BEARISH',
        high: roundVal(high),
        low: roundVal(low),
        consequentEncroachment: ce,
        mitigated,
      });
    }
  }
  return fvgs;
}

export function calculateDexterLabProjections(
  anchorHigh: number,
  anchorLow: number,
  bias: 'BULLISH' | 'BEARISH',
  precision = 2,
): DexterLabProjections {
  if (!Number.isFinite(anchorHigh) || !Number.isFinite(anchorLow)) {
    throw new Error('Anchor High and Anchor Low must be finite numbers.');
  }
  if (anchorHigh <= anchorLow) {
    throw new Error(`Anchor High (${anchorHigh}) must be strictly greater than Anchor Low (${anchorLow}).`);
  }

  const leg = anchorHigh - anchorLow;
  const eq = roundVal((anchorHigh + anchorLow) / 2, precision);

  if (bias === 'BEARISH') {
    return {
      bias,
      anchorHigh: roundVal(anchorHigh, precision),
      anchorLow: roundVal(anchorLow, precision),
      legRange: roundVal(leg, precision),
      equilibrium50: eq,
      ote62: roundVal(anchorLow + 0.62 * leg, precision),
      ote705: roundVal(anchorLow + 0.705 * leg, precision),
      ote79: roundVal(anchorLow + 0.79 * leg, precision),
      sdNeg1_0: roundVal(anchorLow - 1.0 * leg, precision),
      sdNeg1_5: roundVal(anchorLow - 1.5 * leg, precision),
      sdNeg2_0: roundVal(anchorLow - 2.0 * leg, precision),
      sdNeg2_5: roundVal(anchorLow - 2.5 * leg, precision),
      sdNeg4_0: roundVal(anchorLow - 4.0 * leg, precision),
    };
  }

  return {
    bias,
    anchorHigh: roundVal(anchorHigh, precision),
    anchorLow: roundVal(anchorLow, precision),
    legRange: roundVal(leg, precision),
    equilibrium50: eq,
    ote62: roundVal(anchorHigh - 0.62 * leg, precision),
    ote705: roundVal(anchorHigh - 0.705 * leg, precision),
    ote79: roundVal(anchorHigh - 0.79 * leg, precision),
    sdNeg1_0: roundVal(anchorHigh + 1.0 * leg, precision),
    sdNeg1_5: roundVal(anchorHigh + 1.5 * leg, precision),
    sdNeg2_0: roundVal(anchorHigh + 2.0 * leg, precision),
    sdNeg2_5: roundVal(anchorHigh + 2.5 * leg, precision),
    sdNeg4_0: roundVal(anchorHigh + 4.0 * leg, precision),
  };
}

export function analyzeIct2022Setup(params: {
  candles: Candle[];
  symbol: string;
  timeframe: string;
  sessionKillzone: string;
  htfBias: Bias;
  anchorHigh?: number;
  anchorLow?: number;
  slBuffer?: number;
  swingLookback?: number;
  precision?: number;
}): IctSetupAnalysis {
  const {
    candles,
    symbol,
    timeframe,
    sessionKillzone,
    htfBias,
    anchorHigh,
    anchorLow,
    slBuffer = 0,
    swingLookback = 2,
    precision = 2,
  } = params;

  const swings = detectSwings(candles, swingLookback);
  const sweep = detectLatestSweep(candles, swings);

  if (!sweep || sweep.expectedDirection === 'NO_TRADE_WAIT') {
    return {
      ok: true,
      symbol,
      timeframe,
      sessionKillzone,
      htfBias,
      ltfBias: 'NO_TRADE_WAIT',
      verdict: 'NO_TRADE_WAIT',
      ictStages: {
        liquiditySweep: false,
        displacement: false,
        mss: false,
        fvgOte: false,
      },
      sweep: null,
      mss: { confirmed: false, brokenLevel: null, breakIndex: null, timestamp: null },
      activeFvg: null,
      dexterlabSd: null,
      executionPlan: null,
      confluenceScore: 1,
      invalidation: 'No liquidity sweep detected in candle window.',
      reason: 'Awaiting clear BSL or SSL purge followed by displacement.',
    };
  }

  const ltfBias = sweep.expectedDirection;
  const displacements = detectDisplacementIndices(candles, sweep.sweepIndex, ltfBias);
  const mss = detectMss(candles, swings, sweep);
  const fvgs = detectFvgs(candles, sweep.sweepIndex, ltfBias);
  const activeFvg = [...fvgs].reverse().find((f) => !f.mitigated) ?? fvgs[fvgs.length - 1] ?? null;

  const postSweep = candles.slice(sweep.sweepIndex);
  const derivedHigh = Math.max(...postSweep.map((c) => c.high));
  const derivedLow = Math.min(...postSweep.map((c) => c.low));

  const sdHigh = anchorHigh ?? derivedHigh;
  const sdLow = anchorLow ?? derivedLow;
  const dexterlabSd = calculateDexterLabProjections(sdHigh, sdLow, ltfBias, precision);

  const entry = roundVal(activeFvg ? activeFvg.consequentEncroachment : dexterlabSd.ote705, precision);
  const stopLoss = roundVal(
    ltfBias === 'BEARISH' ? sweep.extremePrice + slBuffer : sweep.extremePrice - slBuffer,
    precision,
  );

  const risk = Math.abs(entry - stopLoss);
  const tp1 = dexterlabSd.sdNeg1_0;
  const tp2 = dexterlabSd.sdNeg2_0;
  const runner = dexterlabSd.sdNeg4_0;

  const rrTp1 = risk > 0 ? roundVal(ltfBias === 'BEARISH' ? (entry - tp1) / risk : (tp1 - entry) / risk, 2) : 0;
  const rrTp2 = risk > 0 ? roundVal(ltfBias === 'BEARISH' ? (entry - tp2) / risk : (tp2 - entry) / risk, 2) : 0;
  const rrRunner =
    risk > 0 ? roundVal(ltfBias === 'BEARISH' ? (entry - runner) / risk : (runner - entry) / risk, 2) : 0;

  let score = 2; // Sweep present
  if (htfBias === ltfBias) score += 2;
  if (displacements.length > 0) score += 2;
  if (mss.confirmed) score += 2;
  if (activeFvg !== null) score += 1;
  if (rrTp2 >= 2.0) score += 1;
  const confluenceScore = Math.max(1, Math.min(10, score));

  const setupReady =
    displacements.length > 0 && mss.confirmed && activeFvg !== null && htfBias === ltfBias;

  return {
    ok: true,
    symbol,
    timeframe,
    sessionKillzone,
    htfBias,
    ltfBias,
    verdict: setupReady ? ltfBias : 'NO_TRADE_WAIT',
    ictStages: {
      liquiditySweep: true,
      displacement: displacements.length > 0,
      mss: mss.confirmed,
      fvgOte: activeFvg !== null,
    },
    sweep,
    mss,
    activeFvg,
    dexterlabSd,
    executionPlan: {
      entry,
      stopLoss,
      tp1Neg1_0Sd: tp1,
      tp2Neg2_0Sd: tp2,
      tp2ExtNeg2_5Sd: dexterlabSd.sdNeg2_5,
      runnerNeg4_0Sd: runner,
      rrTp1,
      rrTp2,
      rrRunner,
    },
    confluenceScore,
    invalidation: `Candle body close ${ltfBias === 'BEARISH' ? 'above' : 'below'} ${stopLoss}`,
  };
}

export function getNyKillzoneStatus(now = new Date()): { nyTime: string; killzone: string; isActiveWindow: boolean } {
  const nyTime = now.toLocaleTimeString('en-US', {
    timeZone: 'America/New_York',
    hour12: false,
  });

  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    hour: 'numeric',
    minute: 'numeric',
    hour12: false,
  }).formatToParts(now);

  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  const mins = hour * 60 + minute;

  if (mins >= 120 && mins < 300) {
    return { nyTime, killzone: 'London Open (02:00–05:00 NY)', isActiveWindow: true };
  }
  if (mins >= 510 && mins < 660) {
    return { nyTime, killzone: 'NY AM Killzone (08:30–11:00 NY)', isActiveWindow: true };
  }
  if (mins >= 660 && mins < 810) {
    return { nyTime, killzone: 'NY Lunch (11:00–13:30 NY)', isActiveWindow: false };
  }
  if (mins >= 810 && mins < 960) {
    return { nyTime, killzone: 'NY PM (13:30–16:00 NY)', isActiveWindow: true };
  }
  if (mins >= 1200 || mins < 120) {
    return { nyTime, killzone: 'Asian Range (20:00–02:00 NY)', isActiveWindow: false };
  }
  return { nyTime, killzone: 'Off-Killzone Transition', isActiveWindow: false };
}

export const SAMPLE_NQ_BEARISH_CANDLES: Candle[] = [
  { timestamp: '08:25', open: 21405.0, high: 21418.5, low: 21398.0, close: 21414.0 },
  { timestamp: '08:30', open: 21414.0, high: 21428.0, low: 21410.0, close: 21423.5 },
  { timestamp: '08:35', open: 21423.5, high: 21436.0, low: 21419.0, close: 21431.0 },
  { timestamp: '08:40', open: 21431.0, high: 21444.0, low: 21425.0, close: 21434.5 }, // BSL @ 21444.0
  { timestamp: '08:45', open: 21434.5, high: 21437.0, low: 21408.0, close: 21412.0 },
  { timestamp: '08:50', open: 21412.0, high: 21416.0, low: 21396.5, close: 21401.0 }, // SSL @ 21396.5
  { timestamp: '08:55', open: 21401.0, high: 21419.0, low: 21399.0, close: 21415.5 },
  { timestamp: '09:00', open: 21415.5, high: 21430.0, low: 21412.0, close: 21427.0 },
  { timestamp: '09:05', open: 21427.0, high: 21438.0, low: 21422.5, close: 21435.0 },
  { timestamp: '09:10', open: 21435.0, high: 21441.5, low: 21428.0, close: 21437.0 },
  { timestamp: '09:15', open: 21437.0, high: 21456.5, low: 21434.0, close: 21440.5 }, // BSL Sweep above 21444.0
  { timestamp: '09:20', open: 21440.5, high: 21442.0, low: 21388.0, close: 21391.0 }, // Displacement + MSS < 21396.5
  { timestamp: '09:25', open: 21391.0, high: 21412.0, low: 21380.0, close: 21384.5 }, // Bearish FVG 21434.0 - 21412.0
];

export const SAMPLE_EURUSD_BULLISH_CANDLES: Candle[] = [
  { timestamp: '03:05', open: 1.0542, high: 1.0548, low: 1.0534, close: 1.0536 },
  { timestamp: '03:10', open: 1.0536, high: 1.0540, low: 1.0528, close: 1.0530 },
  { timestamp: '03:15', open: 1.0530, high: 1.0533, low: 1.0520, close: 1.0524 }, // SSL @ 1.0520
  { timestamp: '03:20', open: 1.0524, high: 1.0538, low: 1.0522, close: 1.0535 },
  { timestamp: '03:25', open: 1.0535, high: 1.0545, low: 1.0532, close: 1.0542 }, // BSL @ 1.0545
  { timestamp: '03:30', open: 1.0542, high: 1.0543, low: 1.0529, close: 1.0531 },
  { timestamp: '03:35', open: 1.0531, high: 1.0535, low: 1.0524, close: 1.0526 },
  { timestamp: '03:40', open: 1.0526, high: 1.0531, low: 1.0512, close: 1.0523 }, // SSL Sweep below 1.0520
  { timestamp: '03:45', open: 1.0523, high: 1.0554, low: 1.0522, close: 1.0551 }, // Displacement + MSS > 1.0545
  { timestamp: '03:50', open: 1.0551, high: 1.0562, low: 1.0540, close: 1.0559 }, // Bullish FVG 1.0531 - 1.0540
];

export interface TvTimeframeOption {
  label: string;
  tvInterval: string;
  slotName: string;
}

export const TV_TIMEFRAMES: TvTimeframeOption[] = [
  { label: 'M', tvInterval: 'M', slotName: 'Monthly' },
  { label: 'W', tvInterval: 'W', slotName: 'Weekly' },
  { label: 'D', tvInterval: 'D', slotName: 'Daily' },
  { label: '4H', tvInterval: '240', slotName: '4H' },
  { label: '1H', tvInterval: '60', slotName: '1H' },
  { label: '15M', tvInterval: '15', slotName: '15M' },
  { label: '5M', tvInterval: '5', slotName: '5M' },
  { label: '1M', tvInterval: '1', slotName: '1M' },
];

export interface TvSymbolPreset {
  symbol: string;
  label: string;
  correlatedSmt: string;
  assetClass: 'INDEX_FUTURES' | 'FX' | 'METALS' | 'CRYPTO';
}

export const TV_SYMBOL_PRESETS: TvSymbolPreset[] = [
  { symbol: 'CAPITALCOM:US100', label: 'US100 / NQ', correlatedSmt: 'CAPITALCOM:US500', assetClass: 'INDEX_FUTURES' },
  { symbol: 'CAPITALCOM:US500', label: 'US500 / ES', correlatedSmt: 'CAPITALCOM:US100', assetClass: 'INDEX_FUTURES' },
  { symbol: 'FX:EURUSD', label: 'EURUSD', correlatedSmt: 'CAPITALCOM:DXY', assetClass: 'FX' },
  { symbol: 'FX:GBPUSD', label: 'GBPUSD', correlatedSmt: 'FX:EURUSD', assetClass: 'FX' },
  { symbol: 'OANDA:XAUUSD', label: 'XAUUSD', correlatedSmt: 'CAPITALCOM:DXY', assetClass: 'METALS' },
  { symbol: 'BINANCE:BTCUSDT', label: 'BTCUSDT', correlatedSmt: 'BINANCE:ETHUSDT', assetClass: 'CRYPTO' },
  { symbol: 'CAPITALCOM:DXY', label: 'DXY', correlatedSmt: 'FX:EURUSD', assetClass: 'FX' },
];

export function normalizeTradingViewSymbol(raw: string): string {
  const cleaned = raw.trim().toUpperCase().replace(/\s+/g, '');
  if (!cleaned) return 'CAPITALCOM:US100';
  if (cleaned === 'NQ1!' || cleaned === 'NQ' || cleaned === 'US100' || cleaned === 'NAS100') {
    return 'CAPITALCOM:US100';
  }
  if (cleaned === 'ES1!' || cleaned === 'ES' || cleaned === 'US500' || cleaned === 'SPX500') {
    return 'CAPITALCOM:US500';
  }
  if (cleaned === 'EURUSD') return 'FX:EURUSD';
  if (cleaned === 'GBPUSD') return 'FX:GBPUSD';
  if (cleaned === 'XAUUSD' || cleaned === 'GOLD') return 'OANDA:XAUUSD';
  if (cleaned === 'BTCUSDT' || cleaned === 'BTCUSD') return 'BINANCE:BTCUSDT';
  if (cleaned === 'DXY' || cleaned === 'TVC:DXY') return 'CAPITALCOM:DXY';
  return cleaned;
}

export function getCorrelatedSmtSymbol(primarySymbol: string): string {
  const normalized = normalizeTradingViewSymbol(primarySymbol);
  const preset = TV_SYMBOL_PRESETS.find((p) => p.symbol === normalized);
  if (preset) return preset.correlatedSmt;
  if (normalized.includes('ETH')) return 'BINANCE:BTCUSDT';
  if (normalized.includes('BTC')) return 'BINANCE:ETHUSDT';
  if (normalized.startsWith('FX:')) return 'CAPITALCOM:DXY';
  if (normalized.includes('SPY') || normalized.includes('ES')) return 'CAPITALCOM:US100';
  return 'CAPITALCOM:US500';
}

export function resolveTvInterval(slotOrInterval: string): string {
  const trimmed = slotOrInterval.trim();
  const match = TV_TIMEFRAMES.find(
    (t) =>
      t.slotName.toUpperCase() === trimmed.toUpperCase() ||
      t.label.toUpperCase() === trimmed.toUpperCase() ||
      t.tvInterval.toUpperCase() === trimmed.toUpperCase(),
  );
  return match?.tvInterval ?? '5';
}

export function buildTradingViewEmbedUrl(params: {
  symbol: string;
  interval: string;
  theme?: 'dark' | 'light';
  timezone?: string;
  hideSideToolbar?: boolean;
}): string {
  const symbol = normalizeTradingViewSymbol(params.symbol);
  const interval = resolveTvInterval(params.interval);
  const qs = new URLSearchParams({
    symbol,
    interval,
    hidesidetoolbar: params.hideSideToolbar ? '1' : '0',
    symboledit: '1',
    saveimage: '1',
    toolbarbg: '070b12',
    studies: '[]',
    theme: params.theme ?? 'dark',
    style: '1',
    timezone: params.timezone ?? 'America/New_York',
    withdateranges: '1',
    allow_symbol_change: '1',
    locale: 'en',
  });
  return `https://s.tradingview.com/widgetembed/?${qs.toString()}`;
}

export const TOP_DOWN_SEQUENCE = [
  'Monthly',
  'Weekly',
  'Daily',
  '4H',
  '1H',
  '15M',
  '5M',
  '1M',
] as const;

export type TopDownTimeframe = (typeof TOP_DOWN_SEQUENCE)[number];

export function getNextTopDownTimeframe(currentSlot: string): TopDownTimeframe | null {
  const idx = TOP_DOWN_SEQUENCE.findIndex((tf) => tf.toUpperCase() === currentSlot.trim().toUpperCase());
  if (idx === -1) return 'Monthly';
  if (idx >= TOP_DOWN_SEQUENCE.length - 1) return null;
  return TOP_DOWN_SEQUENCE[idx + 1];
}

export function isTopDownExecutionReady(capturedTimeframes: string[]): boolean {
  const normalized = new Set(capturedTimeframes.map((tf) => tf.trim().toUpperCase()));
  return normalized.has('1M');
}

export function mapTvSymbolToBinanceTicker(tvSymbol: string): string | null {
  const norm = normalizeTradingViewSymbol(tvSymbol);
  if (norm.startsWith('BINANCE:')) {
    return norm.slice('BINANCE:'.length).replace(/[^A-Z0-9]/g, '');
  }
  if (norm === 'BTCUSD' || norm === 'BTCUSDT') return 'BTCUSDT';
  if (norm === 'ETHUSD' || norm === 'ETHUSDT') return 'ETHUSDT';
  if (norm === 'SOLUSD' || norm === 'SOLUSDT') return 'SOLUSDT';
  return null;
}

export function mapTvSymbolToYahooTicker(tvSymbol: string): string {
  const norm = normalizeTradingViewSymbol(tvSymbol);
  switch (norm) {
    case 'CAPITALCOM:US100':
    case 'CME_MINI:NQ1!':
    case 'OANDA:NAS100USD':
    case 'FOREXCOM:NSXUSD':
      return 'NQ=F';
    case 'CAPITALCOM:US500':
    case 'CME_MINI:ES1!':
    case 'OANDA:SPX500USD':
      return 'ES=F';
    case 'FX:EURUSD':
    case 'OANDA:EURUSD':
      return 'EURUSD=X';
    case 'FX:GBPUSD':
    case 'OANDA:GBPUSD':
      return 'GBPUSD=X';
    case 'FX:USDJPY':
      return 'USDJPY=X';
    case 'FX:AUDUSD':
      return 'AUDUSD=X';
    case 'OANDA:XAUUSD':
    case 'COMEX:GC1!':
      return 'GC=F';
    case 'CAPITALCOM:DXY':
    case 'TVC:DXY':
      return 'DX-Y.NYB';
    case 'BINANCE:BTCUSDT':
      return 'BTC-USD';
    case 'BINANCE:ETHUSDT':
      return 'ETH-USD';
    default: {
      const stripped = norm.includes(':') ? norm.split(':')[1] : norm;
      return stripped;
    }
  }
}

export function aggregateCandles(candles: Candle[], groupSize: number): Candle[] {
  if (groupSize <= 1 || candles.length === 0) return candles;
  const out: Candle[] = [];
  for (let i = 0; i < candles.length; i += groupSize) {
    const chunk = candles.slice(i, i + groupSize);
    if (chunk.length === 0) continue;
    out.push({
      timestamp: chunk[0].timestamp,
      open: chunk[0].open,
      high: Math.max(...chunk.map((c) => c.high)),
      low: Math.min(...chunk.map((c) => c.low)),
      close: chunk[chunk.length - 1].close,
      volume: chunk.reduce((acc, c) => acc + (c.volume ?? 0), 0),
    });
  }
  return out;
}

export interface MarketSnapshotMetrics {
  lastClose: number;
  rangeHigh: number;
  rangeLow: number;
  equilibrium50: number;
  positionInRangePct: number;
  zoneLabel: 'PREMIUM' | 'DISCOUNT' | 'EQUILIBRIUM';
  changePct: number;
}

export function computeMarketSnapshotMetrics(candles: Candle[], precision = 2): MarketSnapshotMetrics | null {
  if (candles.length === 0) return null;
  const firstOpen = candles[0].open;
  const lastClose = candles[candles.length - 1].close;
  const rangeHigh = Math.max(...candles.map((c) => c.high));
  const rangeLow = Math.min(...candles.map((c) => c.low));
  const span = Math.max(rangeHigh - rangeLow, 1e-9);
  const equilibrium50 = roundVal((rangeHigh + rangeLow) / 2, precision);
  const positionInRangePct = roundVal(((lastClose - rangeLow) / span) * 100, 1);
  const zoneLabel: MarketSnapshotMetrics['zoneLabel'] =
    positionInRangePct >= 55 ? 'PREMIUM' : positionInRangePct <= 45 ? 'DISCOUNT' : 'EQUILIBRIUM';
  const changePct = firstOpen !== 0 ? roundVal(((lastClose - firstOpen) / firstOpen) * 100, 2) : 0;
  return {
    lastClose: roundVal(lastClose, precision),
    rangeHigh: roundVal(rangeHigh, precision),
    rangeLow: roundVal(rangeLow, precision),
    equilibrium50,
    positionInRangePct,
    zoneLabel,
    changePct,
  };
}


