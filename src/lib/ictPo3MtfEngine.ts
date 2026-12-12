import {
  analyzeFullTimeframeStructure,
  analyzeIct2022Setup,
  type Bias,
  calculateDexterLabProjections,
  type Candle,
  detectCisd,
  detectDisplacementIndices,
  detectFvgs,
  detectLatestSweep,
  detectMss,
  detectSwings,
  type DexterLabProjections,
  type FairValueGap,
  type IctSetupAnalysis,
  SAMPLE_EURUSD_BULLISH_CANDLES,
  SAMPLE_NQ_BEARISH_CANDLES,
  type TimeframeIctDossier,
} from './ictDexter.ts';

export type FourHourPo3Profile = 'OLHC_BULLISH' | 'OHLC_BEARISH' | 'INSIDE_CONSOLIDATION';

export type FourHourPo3Phase =
  | 'ACCUMULATION'
  | 'MANIPULATION_SWEEP'
  | 'EXPANSION_DISTRIBUTION'
  | 'RETRACEMENT';

export type C2WickQuality =
  | 'SMALL_WICK_HIGH_PROB_C3'
  | 'LARGE_WICK_NEEDS_LTF_CISD'
  | 'PENDING_C2_CLOSURE'
  | 'CONTINUATION_EXPANSION';

export interface Po3CandleTag {
  label: 'C1' | 'C2' | 'C3' | 'C4';
  timestamp: string;
  open: number;
  high: number;
  low: number;
  close: number;
  bullish: boolean;
}

export interface FourHourPo3Analysis {
  ok: boolean;
  timeframe: '4H';
  candleCount: number;
  precision: number;
  current4hOpen: number;
  current4hHigh: number;
  current4hLow: number;
  current4hClose: number;
  profile: FourHourPo3Profile;
  amdPhase: FourHourPo3Phase;
  bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  activeCandleRole: 'C2_FORMING' | 'C3_EXPANSION' | 'C4_EXTENSION' | 'ACCUMULATION_RANGE';
  c1: Po3CandleTag | null;
  c2: Po3CandleTag | null;
  c3: Po3CandleTag | null;
  c4: Po3CandleTag | null;
  c2SweptC1Side: 'SWEPT_C1_HIGH' | 'SWEPT_C1_LOW' | 'SWEPT_BOTH' | 'NONE';
  c2ClosedInsideC1: boolean;
  c2WickQuality: C2WickQuality;
  c2WickRatioPct: number;
  manipulationLeg: {
    high: number;
    low: number;
    range: number;
  } | null;
  dexterSd4h: DexterLabProjections | null;
  currentSdZone:
    | 'IN_MANIPULATION_RANGE'
    | 'EXPANSION_0_TO_1_0_SD'
    | 'SILVER_BULLET_1_0_TO_1_5_SD'
    | 'PRIMARY_TERMINUS_2_0_TO_2_5_SD'
    | 'EXHAUSTION_BEYOND_2_5_SD'
    | 'UNKNOWN';
  exhaustedAtTerminus: boolean;
  invalidationLevel: number | null;
  smtNote: string | null;
  summaryLine: string;
  actionDirective: string;
  missingRules: string[];
}

export interface TimeframeGateSnapshot {
  timeframe: '15M' | '5M' | '1M';
  available: boolean;
  candleCount: number;
  bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  zone: 'PREMIUM' | 'DISCOUNT' | 'EQUILIBRIUM';
  positionInRangePct: number;
  equilibrium50: number | null;
  nearestBsl: number | null;
  nearestSsl: number | null;
  sweepConfirmed: boolean;
  sweepDetail: string;
  displacementConfirmed: boolean;
  mssConfirmed: boolean;
  mssLevel: number | null;
  cisdConfirmed: boolean;
  cisdDirection: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  activeFvg: FairValueGap | null;
  poiLabel: string;
}

export type TripleAlignmentState =
  | 'FULL_TRIPLE_ALIGNMENT'
  | 'HTF_LTF_PULLBACK_SYNC'
  | 'CONFIRMING_WAIT_1M_MSS'
  | 'CONFLICT_NO_BLUFF';

export interface Coupled15m5m1mAnalysis {
  ok: boolean;
  symbol: string;
  precision: number;
  sessionKillzone: string;
  alignmentState: TripleAlignmentState;
  bias: Bias;
  actionState: 'EXECUTE_NOW' | 'LIMIT_AT_POI' | 'CONDITIONAL_TRIGGER' | 'WAIT';
  confluenceScore: number;
  tf15m: TimeframeGateSnapshot;
  tf5m: TimeframeGateSnapshot;
  tf1m: TimeframeGateSnapshot;
  fourHourPo3: FourHourPo3Analysis | null;
  ict2022Checklist: {
    killzoneOrMacroActive: boolean;
    htf15mDrawAndPdValid: boolean;
    liquiditySweepOrPoiTap: boolean;
    displacementLeavingFvg: boolean;
    oneMinMssAndBodyCisd: boolean;
    retracementIntoFvgOrOte: boolean;
    fourHourPo3Aligned: boolean;
  };
  dexterSd5m: DexterLabProjections | null;
  executionPlan: {
    entrySourceTf: '1M' | '5M';
    entry: number;
    stopLoss: number;
    tp1Neg1_0Sd: number;
    tp1bNeg1_5Sd: number;
    tp2Neg2_0Sd: number;
    tp2ExtNeg2_5Sd: number;
    runnerNeg4_0Sd: number;
    rrTp1: number;
    rrTp2: number;
    rrRunner: number;
  } | null;
  invalidation: string;
  honestSummary: string;
  unmetGates: string[];
  conflictReasons: string[];
}

function r(val: number, precision = 2): number {
  const f = 10 ** precision;
  return Math.round(val * f) / f;
}

function tagPo3(label: Po3CandleTag['label'], c: Candle, precision: number): Po3CandleTag {
  return {
    label,
    timestamp: c.timestamp,
    open: r(c.open, precision),
    high: r(c.high, precision),
    low: r(c.low, precision),
    close: r(c.close, precision),
    bullish: c.close >= c.open,
  };
}

function emptyGate(timeframe: '15M' | '5M' | '1M'): TimeframeGateSnapshot {
  return {
    timeframe,
    available: false,
    candleCount: 0,
    bias: 'NEUTRAL',
    zone: 'EQUILIBRIUM',
    positionInRangePct: 50,
    equilibrium50: null,
    nearestBsl: null,
    nearestSsl: null,
    sweepConfirmed: false,
    sweepDetail: 'No OHLC bars loaded',
    displacementConfirmed: false,
    mssConfirmed: false,
    mssLevel: null,
    cisdConfirmed: false,
    cisdDirection: 'NEUTRAL',
    activeFvg: null,
    poiLabel: 'Awaiting live bars',
  };
}

/**
 * DexterLab / TraderDexter 4-Hour Candlestick Power of Three (PO3) Analyzer.
 * Tracks C1 -> C2 (sweep + inside-body closure / swing failure) -> C3 -> C4,
 * OLHC (bullish) vs OHLC (bearish) open manipulation, rejection wick quality,
 * and 4H Manipulation Leg Standard Deviations (-1.0, -1.5, -2.0, -2.5, -4.0).
 */
export function analyzeFourHourPo3(params: {
  candles4h: Candle[];
  livePrice?: number | null;
  precision?: number;
  smtDivergenceNote?: string | null;
}): FourHourPo3Analysis {
  const { candles4h, livePrice = null, precision = 2, smtDivergenceNote = null } = params;
  if (!Array.isArray(candles4h) || candles4h.length < 3) {
    return {
      ok: false,
      timeframe: '4H',
      candleCount: candles4h?.length ?? 0,
      precision,
      current4hOpen: 0,
      current4hHigh: 0,
      current4hLow: 0,
      current4hClose: 0,
      profile: 'INSIDE_CONSOLIDATION',
      amdPhase: 'ACCUMULATION',
      bias: 'NEUTRAL',
      activeCandleRole: 'ACCUMULATION_RANGE',
      c1: null,
      c2: null,
      c3: null,
      c4: null,
      c2SweptC1Side: 'NONE',
      c2ClosedInsideC1: false,
      c2WickQuality: 'PENDING_C2_CLOSURE',
      c2WickRatioPct: 0,
      manipulationLeg: null,
      dexterSd4h: null,
      currentSdZone: 'UNKNOWN',
      exhaustedAtTerminus: false,
      invalidationLevel: null,
      smtNote: smtDivergenceNote,
      summaryLine: '4H PO3 unavailable: need at least 3 completed/active 4H candles to track C1 -> C2 -> C3.',
      actionDirective: 'Sync 4H candles before applying DexterLab 4H PO3 filtering.',
      missingRules: ['Insufficient 4H OHLC history (< 3 bars)'],
    };
  }

  const len = candles4h.length;
  const current = candles4h[len - 1];
  const spot = livePrice !== null && Number.isFinite(livePrice) ? livePrice : current.close;

  const evalC2AgainstC1 = (c1Bar: Candle, c2Bar: Candle) => {
    const sweptHigh = c2Bar.high > c1Bar.high;
    const sweptLow = c2Bar.low < c1Bar.low;
    const closedInsideC1 = c2Bar.close <= c1Bar.high && c2Bar.close >= c1Bar.low;
    const span = Math.max(c2Bar.high - c2Bar.low, 1e-9);
    const upperWick = c2Bar.high - Math.max(c2Bar.open, c2Bar.close);
    const lowerWick = Math.min(c2Bar.open, c2Bar.close) - c2Bar.low;

    let sweptSide: FourHourPo3Analysis['c2SweptC1Side'] = 'NONE';
    let dir: 'BULLISH' | 'BEARISH' | 'NEUTRAL' = 'NEUTRAL';
    let wickRatio = 0;

    if (sweptHigh && sweptLow) {
      sweptSide = 'SWEPT_BOTH';
      // Outside bar: whichever wick rejected stronger / direction of close
      if (upperWick > lowerWick && c2Bar.close < c2Bar.open) {
        dir = 'BEARISH';
        wickRatio = upperWick / span;
      } else if (lowerWick > upperWick && c2Bar.close > c2Bar.open) {
        dir = 'BULLISH';
        wickRatio = lowerWick / span;
      }
    } else if (sweptHigh) {
      sweptSide = 'SWEPT_C1_HIGH';
      wickRatio = upperWick / span;
      if (closedInsideC1) {
        dir = 'BEARISH';
      }
    } else if (sweptLow) {
      sweptSide = 'SWEPT_C1_LOW';
      wickRatio = lowerWick / span;
      if (closedInsideC1) {
        dir = 'BULLISH';
      }
    }

    return {
      sweptHigh,
      sweptLow,
      sweptSide,
      closedInsideC1,
      dir,
      wickRatioPct: r(wickRatio * 100, 1),
    };
  };

  // Detect whether we are currently in C4 (c1=-4, c2=-3, c3=-2, c4=-1),
  // C3 (c1=-3, c2=-2, c3=-1), or C2_FORMING (c1=-2, c2=-1).
  let c1Bar: Candle = candles4h[len - 2];
  let c2Bar: Candle = candles4h[len - 1];
  let c3Bar: Candle | null = null;
  let c4Bar: Candle | null = null;
  let role: FourHourPo3Analysis['activeCandleRole'] = 'ACCUMULATION_RANGE';

  const prevPair = len >= 3 ? evalC2AgainstC1(candles4h[len - 3], candles4h[len - 2]) : null;
  const prev2Pair = len >= 4 ? evalC2AgainstC1(candles4h[len - 4], candles4h[len - 3]) : null;
  const curPair = evalC2AgainstC1(candles4h[len - 2], candles4h[len - 1]);

  const prevC2Confirmed = Boolean(prevPair && prevPair.sweptSide !== 'NONE' && prevPair.closedInsideC1 && prevPair.dir !== 'NEUTRAL');
  const prev2C2Confirmed = Boolean(prev2Pair && prev2Pair.sweptSide !== 'NONE' && prev2Pair.closedInsideC1 && prev2Pair.dir !== 'NEUTRAL');

  const curInvalidatedPrevC2 =
    prevC2Confirmed &&
    ((prevPair!.dir === 'BEARISH' && current.close > Math.max(candles4h[len - 2].high, candles4h[len - 3].high)) ||
      (prevPair!.dir === 'BULLISH' && current.close < Math.min(candles4h[len - 2].low, candles4h[len - 3].low)));

  const curDecisiveFlipAgainstPrevC2 =
    prevC2Confirmed &&
    curPair.closedInsideC1 &&
    curPair.dir !== 'NEUTRAL' &&
    curPair.dir !== prevPair!.dir &&
    ((curPair.dir === 'BULLISH' && current.close > current.open && current.close > candles4h[len - 2].close) ||
      (curPair.dir === 'BEARISH' && current.close < current.open && current.close < candles4h[len - 2].close));

  if (prevC2Confirmed && !curInvalidatedPrevC2 && !curDecisiveFlipAgainstPrevC2) {
    c1Bar = candles4h[len - 3];
    c2Bar = candles4h[len - 2];
    c3Bar = candles4h[len - 1];
    role = 'C3_EXPANSION';
  } else if (
    prev2C2Confirmed &&
    !(prev2Pair!.dir === 'BEARISH' && Math.max(candles4h[len - 2].close, current.close) > Math.max(candles4h[len - 3].high, candles4h[len - 4].high)) &&
    !(prev2Pair!.dir === 'BULLISH' && Math.min(candles4h[len - 2].close, current.close) < Math.min(candles4h[len - 3].low, candles4h[len - 4].low))
  ) {
    c1Bar = candles4h[len - 4];
    c2Bar = candles4h[len - 3];
    c3Bar = candles4h[len - 2];
    c4Bar = candles4h[len - 1];
    role = 'C4_EXTENSION';
  } else if (curPair.sweptSide !== 'NONE') {
    c1Bar = candles4h[len - 2];
    c2Bar = candles4h[len - 1];
    role = 'C2_FORMING';
  } else {
    c1Bar = candles4h[len - 3];
    c2Bar = candles4h[len - 2];
    c3Bar = candles4h[len - 1];
    role = 'ACCUMULATION_RANGE';
  }

  const c2Eval = evalC2AgainstC1(c1Bar, c2Bar);

  // Determine 4H bias & PO3 profile (OLHC vs OHLC)
  let bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL' = c2Eval.dir;
  if (bias === 'NEUTRAL') {
    const ics = analyzeFullTimeframeStructure(candles4h, '4H', precision);
    if (ics?.bias === 'BULLISH' || ics?.bias === 'BEARISH') {
      bias = ics.bias;
    } else if (current.close > current.open && current.low < current.open) {
      bias = 'BULLISH';
    } else if (current.close < current.open && current.high > current.open) {
      bias = 'BEARISH';
    }
  }

  let profile: FourHourPo3Profile = 'INSIDE_CONSOLIDATION';
  if (bias === 'BULLISH') {
    profile = 'OLHC_BULLISH';
  } else if (bias === 'BEARISH') {
    profile = 'OHLC_BEARISH';
  } else if (current.high <= candles4h[len - 2].high && current.low >= candles4h[len - 2].low) {
    profile = 'INSIDE_CONSOLIDATION';
  }

  // Classify C2 wick quality (Dexter rule: small wick allows direct C3 continuation; large wick requires LTF CISD pullback)
  let c2WickQuality: C2WickQuality = 'PENDING_C2_CLOSURE';
  if (c2Eval.sweptSide === 'NONE') {
    if (bias !== 'NEUTRAL' && ((bias === 'BULLISH' && c2Bar.close > c1Bar.high) || (bias === 'BEARISH' && c2Bar.close < c1Bar.low))) {
      c2WickQuality = 'CONTINUATION_EXPANSION';
    } else {
      c2WickQuality = 'PENDING_C2_CLOSURE';
    }
  } else if (!c2Eval.closedInsideC1) {
    c2WickQuality =
      (c2Eval.sweptSide === 'SWEPT_C1_HIGH' && c2Bar.close > c1Bar.high) ||
      (c2Eval.sweptSide === 'SWEPT_C1_LOW' && c2Bar.close < c1Bar.low)
        ? 'CONTINUATION_EXPANSION'
        : 'PENDING_C2_CLOSURE';
  } else {
    c2WickQuality = c2Eval.wickRatioPct >= 45 ? 'LARGE_WICK_NEEDS_LTF_CISD' : 'SMALL_WICK_HIGH_PROB_C3';
  }

  // Manipulation leg anchor for 4H DexterLab SD (-1.0, -1.5, -2.0, -2.5, -4.0)
  // Anchor from the manipulation sweep candle C2 (or C1+C2 manipulation extreme to opposing prior impulse start)
  let anchorHigh = Math.max(c1Bar.high, c2Bar.high);
  let anchorLow = Math.min(c1Bar.low, c2Bar.low);
  if (bias === 'BEARISH') {
    // Bearish manipulation pushed up into C2.high from C2.low (or C1.low if tight)
    anchorHigh = Math.max(c2Bar.high, c1Bar.high);
    anchorLow = c2Bar.low < c2Bar.high ? c2Bar.low : c1Bar.low;
    if (anchorHigh - anchorLow <= 0) anchorLow = Math.min(c1Bar.low, c2Bar.low);
  } else if (bias === 'BULLISH') {
    // Bullish manipulation pushed down into C2.low from C2.high (or C1.high)
    anchorLow = Math.min(c2Bar.low, c1Bar.low);
    anchorHigh = c2Bar.high > c2Bar.low ? c2Bar.high : c1Bar.high;
    if (anchorHigh - anchorLow <= 0) anchorHigh = Math.max(c1Bar.high, c2Bar.high);
  }

  const sdBias = bias === 'BULLISH' ? 'BULLISH' : bias === 'BEARISH' ? 'BEARISH' : null;
  const dexterSd4h =
    sdBias && anchorHigh > anchorLow
      ? calculateDexterLabProjections(anchorHigh, anchorLow, sdBias, precision)
      : null;

  // Map current price position inside 4H SD ladder
  let currentSdZone: FourHourPo3Analysis['currentSdZone'] = 'UNKNOWN';
  let exhaustedAtTerminus = false;
  if (dexterSd4h) {
    if (dexterSd4h.bias === 'BULLISH') {
      if (spot <= dexterSd4h.anchorHigh) currentSdZone = 'IN_MANIPULATION_RANGE';
      else if (spot < dexterSd4h.sdNeg1_0) currentSdZone = 'EXPANSION_0_TO_1_0_SD';
      else if (spot < dexterSd4h.sdNeg2_0) currentSdZone = 'SILVER_BULLET_1_0_TO_1_5_SD';
      else if (spot <= dexterSd4h.sdNeg2_5) currentSdZone = 'PRIMARY_TERMINUS_2_0_TO_2_5_SD';
      else {
        currentSdZone = 'EXHAUSTION_BEYOND_2_5_SD';
        exhaustedAtTerminus = true;
      }
    } else {
      if (spot >= dexterSd4h.anchorLow) currentSdZone = 'IN_MANIPULATION_RANGE';
      else if (spot > dexterSd4h.sdNeg1_0) currentSdZone = 'EXPANSION_0_TO_1_0_SD';
      else if (spot > dexterSd4h.sdNeg2_0) currentSdZone = 'SILVER_BULLET_1_0_TO_1_5_SD';
      else if (spot >= dexterSd4h.sdNeg2_5) currentSdZone = 'PRIMARY_TERMINUS_2_0_TO_2_5_SD';
      else {
        currentSdZone = 'EXHAUSTION_BEYOND_2_5_SD';
        exhaustedAtTerminus = true;
      }
    }
  }

  // Classify 4H AMD Phase
  let amdPhase: FourHourPo3Phase = 'ACCUMULATION';
  if (c2Eval.sweptSide !== 'NONE' && !c2Eval.closedInsideC1 && role === 'C2_FORMING') {
    amdPhase = 'MANIPULATION_SWEEP';
  } else if (role === 'C3_EXPANSION' || role === 'C4_EXTENSION' || c2Eval.closedInsideC1) {
    if (
      dexterSd4h &&
      ((dexterSd4h.bias === 'BULLISH' && current.close < current.open && spot > dexterSd4h.anchorHigh) ||
        (dexterSd4h.bias === 'BEARISH' && current.close > current.open && spot < dexterSd4h.anchorLow))
    ) {
      amdPhase = 'RETRACEMENT';
    } else {
      amdPhase = 'EXPANSION_DISTRIBUTION';
    }
  }

  const invalidationLevel =
    bias === 'BULLISH'
      ? r(Math.min(c2Bar.low, c1Bar.low), precision)
      : bias === 'BEARISH'
        ? r(Math.max(c2Bar.high, c1Bar.high), precision)
        : null;

  const missingRules: string[] = [];
  if (c2Eval.sweptSide === 'NONE') {
    missingRules.push('4H C2 has not swept prior C1 High or Low yet (inside consolidation / accumulation).');
  } else if (!c2Eval.closedInsideC1 && c2WickQuality === 'PENDING_C2_CLOSURE') {
    missingRules.push('4H C2 sweep is still unclosed or has not closed back inside C1 range (await 4H closure or LTF CISD).');
  }
  if (c2WickQuality === 'LARGE_WICK_NEEDS_LTF_CISD') {
    missingRules.push(`4H C2 left a large ${c2Eval.wickRatioPct}% rejection wick — wait for 15M/5M/1M CISD pullback rather than chasing C3 open.`);
  }
  if (exhaustedAtTerminus) {
    missingRules.push('Price has already reached/exceeded -2.5 SD 4H DexterLab Terminus — do NOT chase fresh trend entries; expect reversal/rebalancing.');
  }

  const actionDirective =
    bias === 'NEUTRAL'
      ? `4H PO3 inside accumulation around Open ${r(current.open, precision)}. Wait for a clean sweep of C1 High (${r(c1Bar.high, precision)}) or C1 Low (${r(c1Bar.low, precision)}).`
      : exhaustedAtTerminus
        ? `4H ${profile} reached -2.5/-4.0 SD terminus (${currentSdZone}). Lock profits or watch for counter-PO3 reversal setup.`
        : c2Eval.closedInsideC1
          ? `4H ${profile} confirmed (${role}, C2 closed inside C1 with ${c2Eval.wickRatioPct}% wick). ${bias === 'BULLISH' ? `Look for OLHC manipulation dips below/near 4H Open ${r(current.open, precision)} targeting -1.5 SD (${dexterSd4h?.sdNeg1_5 ?? '—'}) and -2.0/-2.5 SD (${dexterSd4h?.sdNeg2_0 ?? '—'} / ${dexterSd4h?.sdNeg2_5 ?? '—'}).` : `Look for OHLC manipulation rallies above/near 4H Open ${r(current.open, precision)} targeting -1.5 SD (${dexterSd4h?.sdNeg1_5 ?? '—'}) and -2.0/-2.5 SD (${dexterSd4h?.sdNeg2_0 ?? '—'} / ${dexterSd4h?.sdNeg2_5 ?? '—'}).`}`
          : `4H ${profile} in ${amdPhase}. Require 15M/5M/1M CISD confirmation aligned with 4H DOL before pressing.`;

  const summaryLine = `4H PO3 [${profile} · ${role}] Open=${r(current.open, precision)} | C1[${r(c1Bar.low, precision)}..${r(c1Bar.high, precision)}] -> C2(${c2Eval.sweptSide}, insideClose=${c2Eval.closedInsideC1}, wick=${c2Eval.wickRatioPct}%) | SD Zone=${currentSdZone}${dexterSd4h ? ` | -1.5SD=${dexterSd4h.sdNeg1_5} -2.0SD=${dexterSd4h.sdNeg2_0} -2.5SD=${dexterSd4h.sdNeg2_5}` : ''}`;

  return {
    ok: true,
    timeframe: '4H',
    candleCount: candles4h.length,
    precision,
    current4hOpen: r(current.open, precision),
    current4hHigh: r(current.high, precision),
    current4hLow: r(current.low, precision),
    current4hClose: r(current.close, precision),
    profile,
    amdPhase,
    bias,
    activeCandleRole: role,
    c1: tagPo3('C1', c1Bar, precision),
    c2: tagPo3('C2', c2Bar, precision),
    c3: c3Bar ? tagPo3('C3', c3Bar, precision) : null,
    c4: c4Bar ? tagPo3('C4', c4Bar, precision) : null,
    c2SweptC1Side: c2Eval.sweptSide,
    c2ClosedInsideC1: c2Eval.closedInsideC1,
    c2WickQuality,
    c2WickRatioPct: c2Eval.wickRatioPct,
    manipulationLeg: dexterSd4h
      ? {
          high: dexterSd4h.anchorHigh,
          low: dexterSd4h.anchorLow,
          range: dexterSd4h.legRange,
        }
      : null,
    dexterSd4h,
    currentSdZone,
    exhaustedAtTerminus,
    invalidationLevel,
    smtNote: smtDivergenceNote,
    summaryLine,
    actionDirective,
    missingRules,
  };
}

function buildGateFromCandles(
  candles: Candle[],
  tf: '15M' | '5M' | '1M',
  precision: number,
  expectedBias?: Bias,
): { gate: TimeframeGateSnapshot; dossier: TimeframeIctDossier | null } {
  if (!Array.isArray(candles) || candles.length < 5) {
    return { gate: emptyGate(tf), dossier: null };
  }
  const dossier = analyzeFullTimeframeStructure(candles, tf, precision);
  if (!dossier) return { gate: emptyGate(tf), dossier: null };

  const lookback = candles.length >= 20 ? 2 : 1;
  const swings = detectSwings(candles, lookback);
  const rawSweep = dossier.sweep ?? detectLatestSweep(candles, swings);
  const dirToCheck: Bias =
    expectedBias && expectedBias !== 'NO_TRADE_WAIT'
      ? expectedBias
      : rawSweep?.expectedDirection && rawSweep.expectedDirection !== 'NO_TRADE_WAIT'
        ? rawSweep.expectedDirection
        : dossier.bias === 'BULLISH'
          ? 'BULLISH'
          : dossier.bias === 'BEARISH'
            ? 'BEARISH'
            : 'NO_TRADE_WAIT';

  // If rawSweep matched a trailing opposite micro-wick, also check the latest sweep in dirToCheck
  let sweep = rawSweep;
  if (dirToCheck !== 'NO_TRADE_WAIT' && sweep && sweep.expectedDirection !== dirToCheck) {
    const targetPool = dirToCheck === 'BEARISH' ? 'BSL_HIGH' : 'SSL_LOW';
    let directionalSweep: typeof rawSweep = null;
    for (let i = candles.length - 1; i >= 1; i--) {
      const bar = candles[i];
      const priorSwings = swings.filter((s) => s.kind === targetPool && s.index < i);
      if (priorSwings.length === 0) continue;
      const latestPool = priorSwings[priorSwings.length - 1];
      if (dirToCheck === 'BEARISH' && bar.high > latestPool.price && bar.close <= latestPool.price) {
        directionalSweep = {
          sweepIndex: i,
          timestamp: bar.timestamp,
          sweptLevel: latestPool.price,
          extremePrice: bar.high,
          sweptPoolKind: 'BSL',
          expectedDirection: 'BEARISH',
        };
        break;
      }
      if (dirToCheck === 'BULLISH' && bar.low < latestPool.price && bar.close >= latestPool.price) {
        directionalSweep = {
          sweepIndex: i,
          timestamp: bar.timestamp,
          sweptLevel: latestPool.price,
          extremePrice: bar.low,
          sweptPoolKind: 'SSL',
          expectedDirection: 'BULLISH',
        };
        break;
      }
    }
    if (directionalSweep) sweep = directionalSweep;
  }

  const cisd = dossier.cisd ?? detectCisd(candles, precision);
  const sweepStartIdx = sweep ? sweep.sweepIndex : Math.max(0, candles.length - 10);
  const dispHits =
    dirToCheck !== 'NO_TRADE_WAIT'
      ? detectDisplacementIndices(candles, sweepStartIdx, dirToCheck)
      : [];
  const mss = sweep
    ? detectMss(candles, swings, sweep)
    : dossier.mss;

  const bullFvg = dossier.bullishFvgs[dossier.bullishFvgs.length - 1] ?? null;
  const bearFvg = dossier.bearishFvgs[dossier.bearishFvgs.length - 1] ?? null;
  const activeFvg =
    dirToCheck === 'BULLISH'
      ? bullFvg ?? bearFvg
      : dirToCheck === 'BEARISH'
        ? bearFvg ?? bullFvg
        : bullFvg ?? bearFvg;

  const latestBsl = swings.filter((s) => s.kind === 'BSL_HIGH').slice(-1)[0]?.price ?? dossier.metrics.rangeHigh;
  const latestSsl = swings.filter((s) => s.kind === 'SSL_LOW').slice(-1)[0]?.price ?? dossier.metrics.rangeLow;

  const poiParts: string[] = [];
  if (activeFvg) {
    poiParts.push(`${activeFvg.direction} FVG [${r(activeFvg.low, precision)}–${r(activeFvg.high, precision)}] CE ${r(activeFvg.consequentEncroachment, precision)}`);
  }
  const activeOb = dossier.orderBlocks.filter((o) => !o.mitigated).slice(-1)[0];
  if (activeOb) {
    poiParts.push(`${activeOb.direction} OB [${activeOb.low}–${activeOb.high}]`);
  }
  if (dossier.breakersAndUnicorns.length > 0) {
    const u = dossier.breakersAndUnicorns[dossier.breakersAndUnicorns.length - 1];
    poiParts.push(`${u.kind} [${u.low}–${u.high}]`);
  }

  // Strict MSS confirmation check even if sweep happened without traditional lookback
  const mssConfirmed = Boolean(mss.confirmed || (cisd.confirmed && dispHits.length > 0 && dirToCheck === cisd.direction));

  return {
    dossier,
    gate: {
      timeframe: tf,
      available: true,
      candleCount: candles.length,
      bias: dossier.bias,
      zone: dossier.metrics.zoneLabel,
      positionInRangePct: dossier.metrics.positionInRangePct,
      equilibrium50: dossier.metrics.equilibrium50,
      nearestBsl: r(latestBsl, precision),
      nearestSsl: r(latestSsl, precision),
      sweepConfirmed: Boolean(sweep),
      sweepDetail: sweep
        ? `Swept ${sweep.sweptPoolKind}@${r(sweep.sweptLevel, precision)} (ext ${r(sweep.extremePrice, precision)})`
        : 'No fresh sweep in recent window',
      displacementConfirmed: dispHits.length > 0 || (cisd.confirmed && Boolean(activeFvg)),
      mssConfirmed,
      mssLevel: mss.brokenLevel !== null ? r(mss.brokenLevel, precision) : cisd.referenceOpenLevel,
      cisdConfirmed: cisd.confirmed,
      cisdDirection: cisd.direction,
      activeFvg,
      poiLabel: poiParts.slice(0, 2).join(' · ') || `${dossier.metrics.zoneLabel} EQ ${dossier.metrics.equilibrium50}`,
    },
  };
}

/**
 * Coupled 15M (HTF Context) -> 5M (Intermediate Structure) -> 1M (Sniper Execution)
 * ICT 2022 Mentorship Engine with DexterLab 4H PO3 & 5M SD Projections.
 * Never bluffs alignment: explicitly emits unmetGates & conflictReasons when any TF opposes or misses confirmation.
 */
export function analyzeCoupled15m5m1m(params: {
  symbol: string;
  candles15m: Candle[];
  candles5m: Candle[];
  candles1m: Candle[];
  candles4h?: Candle[];
  fourHourPo3?: FourHourPo3Analysis | null;
  htfDailyBias?: Bias;
  slBuffer?: number;
  precision?: number;
  sessionKillzone?: string;
  smtDivergenceNote?: string | null;
}): Coupled15m5m1mAnalysis {
  const {
    symbol,
    candles15m,
    candles5m,
    candles1m,
    candles4h = [],
    htfDailyBias = 'NO_TRADE_WAIT',
    slBuffer = 0,
    precision = 2,
    sessionKillzone = 'NY Killzone / Algorithmic Window',
    smtDivergenceNote = null,
  } = params;

  const fourHourPo3 =
    params.fourHourPo3 ??
    (candles4h.length >= 3
      ? analyzeFourHourPo3({
          candles4h,
          livePrice: candles1m.slice(-1)[0]?.close ?? candles5m.slice(-1)[0]?.close ?? null,
          precision,
          smtDivergenceNote,
        })
      : null);

  // 1. Evaluate 15M first as the Session HTF Anchor
  const { gate: tf15m } = buildGateFromCandles(candles15m, '15M', precision);

  // Determine the governing HTF direction across 4H PO3, 15M, and optional Daily bias
  let governingBias: Bias = 'NO_TRADE_WAIT';
  if (fourHourPo3?.ok && fourHourPo3.bias !== 'NEUTRAL' && tf15m.available && tf15m.bias === fourHourPo3.bias) {
    governingBias = fourHourPo3.bias;
  } else if (tf15m.available && tf15m.bias !== 'NEUTRAL') {
    governingBias = tf15m.bias;
  } else if (fourHourPo3?.ok && fourHourPo3.bias !== 'NEUTRAL') {
    governingBias = fourHourPo3.bias;
  } else if (htfDailyBias !== 'NO_TRADE_WAIT') {
    governingBias = htfDailyBias;
  }

  // 2. Evaluate 5M and 1M independently (directional sweep/MSS verified against governing HTF bias, while tf.bias remains independent)
  const { gate: tf5m } = buildGateFromCandles(candles5m, '5M', precision, governingBias);
  const { gate: tf1m } = buildGateFromCandles(candles1m, '1M', precision, governingBias);

  const dex5m =
    candles5m.length >= 5
      ? analyzeIct2022Setup({
          candles: candles5m,
          symbol,
          timeframe: '5M',
          sessionKillzone,
          htfBias: governingBias !== 'NO_TRADE_WAIT' ? governingBias : tf5m.bias === 'BULLISH' ? 'BULLISH' : tf5m.bias === 'BEARISH' ? 'BEARISH' : 'NO_TRADE_WAIT',
          slBuffer,
          precision,
        })
      : null;

  const dex1m =
    candles1m.length >= 5
      ? analyzeIct2022Setup({
          candles: candles1m,
          symbol,
          timeframe: '1M',
          sessionKillzone,
          htfBias: governingBias !== 'NO_TRADE_WAIT' ? governingBias : tf1m.bias === 'BULLISH' ? 'BULLISH' : tf1m.bias === 'BEARISH' ? 'BEARISH' : 'NO_TRADE_WAIT',
          slBuffer,
          precision,
        })
      : null;

  // 3. Audit every ICT 2022 + 4H PO3 gate honestly (NO BLUFFING)
  const conflictReasons: string[] = [];
  const unmetGates: string[] = [];

  if (!tf15m.available) unmetGates.push('15M HTF candles not loaded yet.');
  if (!tf5m.available) unmetGates.push('5M intermediate candles not loaded yet.');
  if (!tf1m.available) unmetGates.push('1M sniper execution candles not loaded yet.');

  const activeBiases = [
    tf15m.available && tf15m.bias !== 'NEUTRAL' ? { tf: '15M', bias: tf15m.bias } : null,
    tf5m.available && tf5m.bias !== 'NEUTRAL' ? { tf: '5M', bias: tf5m.bias } : null,
    tf1m.available && tf1m.bias !== 'NEUTRAL' ? { tf: '1M', bias: tf1m.bias } : null,
  ].filter((x): x is { tf: string; bias: 'BULLISH' | 'BEARISH' } => x !== null);

  const hasBull = activeBiases.some((b) => b.bias === 'BULLISH');
  const hasBear = activeBiases.some((b) => b.bias === 'BEARISH');
  const mtfOpposing = hasBull && hasBear;

  if (mtfOpposing) {
    conflictReasons.push(
      `Timeframe conflict: ${activeBiases.map((b) => `${b.tf}=${b.bias}`).join(' vs ')} — do NOT force entry until LTF realigns with 15M/4H draw.`,
    );
  }

  if (fourHourPo3?.ok && fourHourPo3.bias !== 'NEUTRAL' && governingBias !== 'NO_TRADE_WAIT' && fourHourPo3.bias !== governingBias) {
    conflictReasons.push(
      `4H PO3 (${fourHourPo3.profile} · ${fourHourPo3.bias}) opposes 15M (${governingBias}) — treat 15M/5M move strictly as internal retracement unless 4H invalidation (${fourHourPo3.invalidationLevel}) breaks.`,
    );
  }
  if (fourHourPo3?.exhaustedAtTerminus) {
    conflictReasons.push('4H PO3 has already reached -2.5 / -4.0 SD DexterLab exhaustion terminus — do not chase.');
  }

  // Premium/Discount filter on 15M
  const htf15mDrawAndPdValid =
    tf15m.available &&
    governingBias !== 'NO_TRADE_WAIT' &&
    ((governingBias === 'BULLISH' && (tf15m.zone === 'DISCOUNT' || tf15m.positionInRangePct <= 60 || tf15m.sweepConfirmed)) ||
      (governingBias === 'BEARISH' && (tf15m.zone === 'PREMIUM' || tf15m.positionInRangePct >= 40 || tf15m.sweepConfirmed)));

  if (tf15m.available && !htf15mDrawAndPdValid && governingBias !== 'NO_TRADE_WAIT') {
    unmetGates.push(
      `15M Premium/Discount filter: ${governingBias} setup is poorly positioned in ${tf15m.zone} (${tf15m.positionInRangePct}% of 15M range) without a fresh 15M liquidity sweep.`,
    );
  }

  const sweepPresent =
    Boolean(tf15m.sweepConfirmed || tf5m.sweepConfirmed || tf1m.sweepConfirmed || dex5m?.ictStages.liquiditySweep || dex1m?.ictStages.liquiditySweep);
  if (!sweepPresent) {
    unmetGates.push('Stage 1 (Liquidity Sweep): Neither 15M, 5M, nor 1M has swept a resting BSL/SSL swing pool yet.');
  }

  const displacementPresent = Boolean(
    tf5m.displacementConfirmed || tf1m.displacementConfirmed || dex5m?.ictStages.displacement || dex1m?.ictStages.displacement,
  );
  if (!displacementPresent) {
    unmetGates.push('Stage 2 (Displacement): Missing energetic displacement leaving a clean FVG.');
  }

  const oneMinMssAndBodyCisd = Boolean(
    tf1m.available &&
      tf1m.mssConfirmed &&
      tf1m.cisdConfirmed &&
      (governingBias === 'NO_TRADE_WAIT' || tf1m.cisdDirection === governingBias || tf1m.bias === governingBias),
  );
  if (tf1m.available && !oneMinMssAndBodyCisd) {
    unmetGates.push(
      `Stage 3 (1M MSS + Body CISD): Awaiting 1M candle body close shifting market structure in ${governingBias !== 'NO_TRADE_WAIT' ? governingBias : 'HTF'} direction.`,
    );
  }

  const retracementIntoFvgOrOte = Boolean(
    dex1m?.ictStages.fvgOte || dex5m?.ictStages.fvgOte || tf1m.activeFvg || tf5m.activeFvg,
  );
  if (!retracementIntoFvgOrOte) {
    unmetGates.push('Stage 4 (FVG C.E. / OTE Retracement): No unmitigated 1M/5M Fair Value Gap or OTE 0.62–0.79 POI present yet.');
  }

  const fourHourPo3Aligned =
    !fourHourPo3?.ok ||
    fourHourPo3.bias === 'NEUTRAL' ||
    (governingBias !== 'NO_TRADE_WAIT' && fourHourPo3.bias === governingBias && !fourHourPo3.exhaustedAtTerminus);

  const killzoneOrMacroActive = !/OFF_HOURS|DEAD/i.test(sessionKillzone);

  // 4. Determine Honest Triple-Alignment State
  let alignmentState: TripleAlignmentState = 'CONFLICT_NO_BLUFF';
  const allThreeAligned =
    tf15m.available &&
    tf5m.available &&
    tf1m.available &&
    !mtfOpposing &&
    tf15m.bias !== 'NEUTRAL' &&
    tf15m.bias === tf5m.bias &&
    tf5m.bias === tf1m.bias;

  if (conflictReasons.length > 0 || !sweepPresent || !tf5m.available) {
    alignmentState = 'CONFLICT_NO_BLUFF';
  } else if (allThreeAligned && fourHourPo3Aligned && oneMinMssAndBodyCisd && displacementPresent && retracementIntoFvgOrOte) {
    alignmentState = 'FULL_TRIPLE_ALIGNMENT';
  } else if (
    !mtfOpposing &&
    (tf15m.bias === governingBias || !tf15m.available) &&
    tf5m.bias === governingBias &&
    (dex5m?.ictStages.mss || tf5m.mssConfirmed) &&
    retracementIntoFvgOrOte
  ) {
    alignmentState = oneMinMssAndBodyCisd ? 'FULL_TRIPLE_ALIGNMENT' : 'HTF_LTF_PULLBACK_SYNC';
  } else if (!mtfOpposing && sweepPresent && governingBias !== 'NO_TRADE_WAIT') {
    alignmentState = 'CONFIRMING_WAIT_1M_MSS';
  } else {
    alignmentState = 'CONFLICT_NO_BLUFF';
  }

  // 5. Build Refined Sniper Execution Plan (using 1M entry/SL when 1M aligned, else 5M structural plan)
  const use1mPlan =
    alignmentState === 'FULL_TRIPLE_ALIGNMENT' &&
    dex1m?.executionPlan &&
    dex1m.verdict === governingBias;
  const activeDex = use1mPlan ? dex1m : dex5m;
  const dexSd5m = dex5m?.dexterlabSd ?? dex1m?.dexterlabSd ?? null;

  let executionPlan: Coupled15m5m1mAnalysis['executionPlan'] = null;
  if (activeDex?.executionPlan && dexSd5m) {
    const ep = activeDex.executionPlan;
    const activePlanBias: 'BULLISH' | 'BEARISH' =
      activeDex.verdict === 'BULLISH' || activeDex.verdict === 'BEARISH'
        ? activeDex.verdict
        : ep.stopLoss > ep.entry
          ? 'BEARISH'
          : 'BULLISH';

    // Prefer 5M DexterLab SD targets for authentic session DOL even on 1M sniper entry,
    // ensuring TP1/TP2 stay beyond entry cleanly!
    const sdSource =
      dex5m?.dexterlabSd &&
      ((activePlanBias === 'BULLISH' && dex5m.dexterlabSd.sdNeg1_0 > ep.entry) ||
        (activePlanBias === 'BEARISH' && dex5m.dexterlabSd.sdNeg1_0 < ep.entry))
        ? dex5m.dexterlabSd
        : dexSd5m;

    const risk = Math.max(Math.abs(ep.entry - ep.stopLoss), 1e-9);
    const dirSign = activePlanBias === 'BULLISH' ? 1 : -1;
    const tp1 = sdSource.sdNeg1_0;
    const tp1b = sdSource.sdNeg1_5;
    const tp2 = sdSource.sdNeg2_0;
    const tp2Ext = sdSource.sdNeg2_5;
    const runner = sdSource.sdNeg4_0;

    executionPlan = {
      entrySourceTf: use1mPlan ? '1M' : '5M',
      entry: r(ep.entry, precision),
      stopLoss: r(ep.stopLoss, precision),
      tp1Neg1_0Sd: r(tp1, precision),
      tp1bNeg1_5Sd: r(tp1b, precision),
      tp2Neg2_0Sd: r(tp2, precision),
      tp2ExtNeg2_5Sd: r(tp2Ext, precision),
      runnerNeg4_0Sd: r(runner, precision),
      rrTp1: r(((tp1 - ep.entry) * dirSign) / risk, 2),
      rrTp2: r(((tp2 - ep.entry) * dirSign) / risk, 2),
      rrRunner: r(((runner - ep.entry) * dirSign) / risk, 2),
    };
  }

  // Enforce R:R sanity: if RR to TP2 < 1.5, refuse to call FULL_TRIPLE_ALIGNMENT
  if (executionPlan && executionPlan.rrTp2 < 1.5 && alignmentState === 'FULL_TRIPLE_ALIGNMENT') {
    alignmentState = 'HTF_LTF_PULLBACK_SYNC';
    unmetGates.push(`R:R filter: TP2 (-2.0 SD) R:R is ${executionPlan.rrTp2}R (< 1.5R minimum) — demand deeper 1M/5M FVG C.E. or OTE 0.705 retracement.`);
  }

  const finalBias: Bias =
    alignmentState === 'CONFLICT_NO_BLUFF' ? 'NO_TRADE_WAIT' : governingBias;

  const lastSpot = candles1m.slice(-1)[0]?.close ?? candles5m.slice(-1)[0]?.close ?? null;
  const actionState: Coupled15m5m1mAnalysis['actionState'] =
    alignmentState === 'FULL_TRIPLE_ALIGNMENT'
      ? executionPlan && lastSpot !== null && Math.abs(lastSpot - executionPlan.entry) <= Math.abs(executionPlan.entry - executionPlan.stopLoss) * 0.35
        ? 'EXECUTE_NOW'
        : 'LIMIT_AT_POI'
      : alignmentState === 'HTF_LTF_PULLBACK_SYNC'
        ? 'LIMIT_AT_POI'
        : alignmentState === 'CONFIRMING_WAIT_1M_MSS'
          ? 'CONDITIONAL_TRIGGER'
          : 'WAIT';

  let score = 2;
  if (fourHourPo3?.ok && fourHourPo3Aligned && fourHourPo3.c2ClosedInsideC1) score += 2;
  else if (fourHourPo3Aligned) score += 1;
  if (htf15mDrawAndPdValid) score += 1.5;
  if (sweepPresent) score += 1.5;
  if (displacementPresent) score += 1;
  if (oneMinMssAndBodyCisd) score += 1.5;
  if (retracementIntoFvgOrOte) score += 1;
  if (executionPlan && executionPlan.rrTp2 >= 2.0) score += 0.5;
  if (conflictReasons.length > 0) score = Math.min(score, 4);
  const confluenceScore = Math.max(1, Math.min(10, Math.round(score)));

  const invalidation = executionPlan
    ? `Candle body close ${executionPlan.stopLoss > executionPlan.entry ? 'above' : 'below'} ${executionPlan.stopLoss} invalidates 15M/5M/1M setup.`
    : fourHourPo3?.invalidationLevel !== null && fourHourPo3?.invalidationLevel !== undefined
      ? `4H PO3 invalidates past ${fourHourPo3.invalidationLevel}.`
      : 'Stand aside until clean liquidity sweep + 1M CISD forms.';

  const honestSummary =
    alignmentState === 'FULL_TRIPLE_ALIGNMENT'
      ? `TRIPLE ALIGNMENT (${finalBias} · ${confluenceScore}/10): 15M ${tf15m.bias} + 5M ${tf5m.bias} + 1M ${tf1m.bias}${fourHourPo3?.ok ? ` + 4H ${fourHourPo3.profile}` : ''}. ${executionPlan ? `${executionPlan.entrySourceTf} Entry ${executionPlan.entry}, SL ${executionPlan.stopLoss}, TP1 ${executionPlan.tp1Neg1_0Sd} (${executionPlan.rrTp1}R), TP2 ${executionPlan.tp2Neg2_0Sd} (${executionPlan.rrTp2}R).` : ''}`
      : alignmentState === 'HTF_LTF_PULLBACK_SYNC'
        ? `PULLBACK SYNC (${finalBias} · ${confluenceScore}/10): 15M & 5M aligned; stage ${finalBias === 'BULLISH' ? 'BUY LIMIT' : 'SELL LIMIT'} at ${executionPlan?.entry ?? 'POI'} only after 1M MSS/CISD body confirmation.`
        : alignmentState === 'CONFIRMING_WAIT_1M_MSS'
          ? `CONFIRMING (${governingBias}): Liquidity sweep verified; awaiting 1M MSS + body CISD (${unmetGates[0] ?? 'check 1M'}).`
          : `NO BLUFF STAND ASIDE: ${conflictReasons[0] ?? unmetGates[0] ?? 'Insufficient multi-timeframe alignment.'}`;

  return {
    ok: true,
    symbol,
    precision,
    sessionKillzone,
    alignmentState,
    bias: finalBias,
    actionState,
    confluenceScore,
    tf15m,
    tf5m,
    tf1m,
    fourHourPo3,
    ict2022Checklist: {
      killzoneOrMacroActive,
      htf15mDrawAndPdValid,
      liquiditySweepOrPoiTap: sweepPresent,
      displacementLeavingFvg: displacementPresent,
      oneMinMssAndBodyCisd,
      retracementIntoFvgOrOte,
      fourHourPo3Aligned,
    },
    dexterSd5m: dexSd5m,
    executionPlan,
    invalidation,
    honestSummary,
    unmetGates,
    conflictReasons,
  };
}

/**
 * Generates deterministic, realistic 4H / 15M / 5M / 1M sample stacks anchored cleanly
 * to SAMPLE_NQ_BEARISH_CANDLES or SAMPLE_EURUSD_BULLISH_CANDLES for offline testing.
 */
export function buildSampleCoupledStack(preset: 'NQ' | 'EURUSD'): {
  candles4h: Candle[];
  candles15m: Candle[];
  candles5m: Candle[];
  candles1m: Candle[];
} {
  if (preset === 'NQ') {
    const base5m = SAMPLE_NQ_BEARISH_CANDLES;
    const candles4h: Candle[] = [
      { timestamp: '2026-12-11 10:00', open: 21310.0, high: 21395.0, low: 21290.0, close: 21380.0 },
      // C1: Prior 4H reference bar setting C1 High = 21435.0
      { timestamp: '2026-12-11 14:00', open: 21380.0, high: 21435.0, low: 21360.0, close: 21422.0 },
      // C2: Swept C1 High (21456.5 > 21435.0) and CLOSED body back inside C1 (21406.0 < 21435.0)
      { timestamp: '2026-12-12 06:00', open: 21422.0, high: 21456.5, low: 21392.0, close: 21406.0 },
      // C3: Active NY AM OHLC expansion down below 4H Open 21406.0
      { timestamp: '2026-12-12 10:00', open: 21406.0, high: 21421.0, low: 21378.0, close: 21398.0 },
    ];
    // Synthesize 15M bars by grouping 5M bars in triples (3x5M = 15M) + prior HTF setup bars
    const candles15m: Candle[] = [
      { timestamp: '2026-12-12 08:00', open: 21385.0, high: 21404.0, low: 21376.0, close: 21399.0 },
      { timestamp: '2026-12-12 08:15', open: 21399.0, high: 21418.0, low: 21395.0, close: 21415.0 },
      { timestamp: '2026-12-12 08:30', open: 21415.0, high: 21432.0, low: 21410.0, close: 21428.0 },
      { timestamp: '2026-12-12 08:45', open: 21428.0, high: 21444.0, low: 21424.0, close: 21438.0 },
      { timestamp: '2026-12-12 09:00', open: 21438.0, high: 21436.0, low: 21418.0, close: 21422.0 },
      { timestamp: '2026-12-12 09:15', open: 21422.0, high: 21456.5, low: 21420.0, close: 21434.0 },
      { timestamp: '2026-12-12 09:30', open: 21434.0, high: 21436.0, low: 21380.0, close: 21384.0 },
      { timestamp: '2026-12-12 09:45', open: 21384.0, high: 21421.0, low: 21383.0, close: 21398.0 },
    ];
    // 1M sniper micro sequence: bar 2 sets swing high 21421.2, bar 3 forms swing low 21411.0,
    // bar 4 sweeps 21421.2 -> 21423.5 and closes below, bars 5-6 displace breaking 21411.0 leaving Bearish FVG
    const candles1m: Candle[] = [
      { timestamp: '2026-12-12 09:50', open: 21404.0, high: 21412.0, low: 21402.0, close: 21411.0 },
      { timestamp: '2026-12-12 09:51', open: 21411.0, high: 21417.5, low: 21409.0, close: 21416.0 },
      { timestamp: '2026-12-12 09:52', open: 21416.0, high: 21421.2, low: 21414.0, close: 21418.0 },
      { timestamp: '2026-12-12 09:53', open: 21418.0, high: 21419.0, low: 21411.0, close: 21413.5 },
      { timestamp: '2026-12-12 09:54', open: 21413.5, high: 21423.5, low: 21413.0, close: 21416.0 },
      { timestamp: '2026-12-12 09:55', open: 21416.0, high: 21416.5, low: 21404.0, close: 21405.0 },
      { timestamp: '2026-12-12 09:56', open: 21405.0, high: 21406.0, low: 21394.0, close: 21395.5 },
      { timestamp: '2026-12-12 09:57', open: 21395.5, high: 21403.0, low: 21395.0, close: 21401.0 },
      { timestamp: '2026-12-12 09:58', open: 21401.0, high: 21403.6, low: 21395.5, close: 21396.5 },
      { timestamp: '2026-12-12 09:59', open: 21396.5, high: 21398.5, low: 21391.0, close: 21393.0 },
    ];
    return { candles4h, candles15m, candles5m: base5m, candles1m };
  }

  const base5m = SAMPLE_EURUSD_BULLISH_CANDLES;
  const candles4h: Candle[] = [
    { timestamp: '2026-12-11 22:00', open: 1.0578, high: 1.0584, low: 1.0540, close: 1.0546 },
    // C1: Reference 4H candle setting C1 Low = 1.0528
    { timestamp: '2026-12-12 02:00', open: 1.0546, high: 1.0558, low: 1.0528, close: 1.0534 },
    // C2: Swept C1 Low (1.0512 < 1.0528) and closed body back inside C1 (1.0548 > 1.0528)
    { timestamp: '2026-12-12 06:00', open: 1.0534, high: 1.0556, low: 1.0512, close: 1.0548 },
    // C3: OLHC Expansion higher above 4H Open 1.0548
    { timestamp: '2026-12-12 10:00', open: 1.0548, high: 1.0566, low: 1.0540, close: 1.0562 },
  ];
  const candles15m: Candle[] = [
    { timestamp: '2026-12-12 08:00', open: 1.0552, high: 1.0556, low: 1.0538, close: 1.0541 },
    { timestamp: '2026-12-12 08:15', open: 1.0541, high: 1.0544, low: 1.0530, close: 1.0533 },
    { timestamp: '2026-12-12 08:30', open: 1.0533, high: 1.0538, low: 1.0528, close: 1.0535 },
    { timestamp: '2026-12-12 08:45', open: 1.0535, high: 1.0537, low: 1.0522, close: 1.0526 },
    { timestamp: '2026-12-12 09:00', open: 1.0526, high: 1.0534, low: 1.0512, close: 1.0532 },
    { timestamp: '2026-12-12 09:15', open: 1.0532, high: 1.0562, low: 1.0531, close: 1.0558 },
    { timestamp: '2026-12-12 09:30', open: 1.0558, high: 1.0561, low: 1.0544, close: 1.0551 },
    { timestamp: '2026-12-12 09:45', open: 1.0551, high: 1.0565, low: 1.0549, close: 1.0562 },
  ];
  // 1M sniper micro sequence: bar 2 sets swing low 1.0539, bar 3 forms swing high 1.0548,
  // bar 4 sweeps 1.0539 -> 1.0536 and closes above, bars 5-6 displace breaking 1.0548 leaving Bullish FVG
  const candles1m: Candle[] = [
    { timestamp: '2026-12-12 09:50', open: 1.0552, high: 1.0554, low: 1.0544, close: 1.0546 },
    { timestamp: '2026-12-12 09:51', open: 1.0546, high: 1.0549, low: 1.0541, close: 1.0542 },
    { timestamp: '2026-12-12 09:52', open: 1.0542, high: 1.0545, low: 1.0539, close: 1.0543 },
    { timestamp: '2026-12-12 09:53', open: 1.0543, high: 1.0548, low: 1.0541, close: 1.0545 },
    { timestamp: '2026-12-12 09:54', open: 1.0545, high: 1.0546, low: 1.0536, close: 1.0544 },
    { timestamp: '2026-12-12 09:55', open: 1.0544, high: 1.0553, low: 1.0543, close: 1.0552 },
    { timestamp: '2026-12-12 09:56', open: 1.0552, high: 1.0562, low: 1.0550, close: 1.0560 },
    { timestamp: '2026-12-12 09:57', open: 1.0560, high: 1.0562, low: 1.0553, close: 1.0555 },
    { timestamp: '2026-12-12 09:58', open: 1.0555, high: 1.0564, low: 1.0554, close: 1.0562 },
  ];
  return { candles4h, candles15m, candles5m: base5m, candles1m };
}
