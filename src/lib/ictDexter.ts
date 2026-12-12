export type Bias = 'BULLISH' | 'BEARISH' | 'NO_TRADE_WAIT';

export interface Candle {
  timestamp: string;
  epochMs?: number;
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

export type IctEntryModelKind =
  | 'ICT_2022_FVG'
  | 'UNICORN_BREAKER'
  | 'IFVG_REVERSION'
  | 'CISD_ORDER_BLOCK'
  | 'OTE_RETRACEMENT'
  | 'CONDITIONAL_LIQUIDITY'
  | 'NO_MODEL';

export type IctActionState =
  | 'EXECUTE_NOW'
  | 'LIMIT_AT_POI'
  | 'CONDITIONAL_TRIGGER'
  | 'WAIT';

export interface IctSetupAnalysis {
  ok: boolean;
  symbol: string;
  timeframe: string;
  sessionKillzone: string;
  htfBias: Bias;
  ltfBias: Bias;
  verdict: Bias;
  actionState?: IctActionState;
  entryModel?: IctEntryModelKind;
  entryModelLabel?: string;
  entryModelNotes?: string;
  poiZone?: {
    low: number;
    high: number;
    midpoint: number;
    label: string;
  } | null;
  ictStages: {
    liquiditySweep: boolean;
    displacement: boolean;
    mss: boolean;
    fvgOte: boolean;
  };
  sweep: LiquiditySweep | null;
  cisd?: CisdEvent | null;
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
    const prev1 = candles[idx - 1];
    const prev2 = idx >= 2 ? candles[idx - 2] : null;
    const priorHighs = swings.filter((s) => s.kind === 'BSL_HIGH' && s.index < idx - 1);
    const priorLows = swings.filter((s) => s.kind === 'SSL_LOW' && s.index < idx - 1);

    if (priorHighs.length > 0) {
      const refHigh = priorHighs.reduce((a, b) => (b.index > a.index ? b : a));
      // 1-candle wick purge OR 2-3 candle raid-and-reclaim sweep
      const multiCandleRaidHigh =
        (prev1.high > refHigh.price || (prev2 !== null && prev2.high > refHigh.price)) &&
        bar.close < refHigh.price;
      if ((bar.high > refHigh.price && bar.close < refHigh.price) || multiCandleRaidHigh) {
        const extremePrice = Math.max(
          bar.high,
          prev1.high,
          prev2 ? prev2.high : -Infinity,
        );
        return {
          sweepIndex: idx,
          timestamp: bar.timestamp,
          sweptPoolKind: 'BSL',
          sweptLevel: refHigh.price,
          extremePrice,
          expectedDirection: 'BEARISH',
        };
      }
    }

    if (priorLows.length > 0) {
      const refLow = priorLows.reduce((a, b) => (b.index > a.index ? b : a));
      // 1-candle wick purge OR 2-3 candle raid-and-reclaim sweep
      const multiCandleRaidLow =
        (prev1.low < refLow.price || (prev2 !== null && prev2.low < refLow.price)) &&
        bar.close > refLow.price;
      if ((bar.low < refLow.price && bar.close > refLow.price) || multiCandleRaidLow) {
        const extremePrice = Math.min(
          bar.low,
          prev1.low,
          prev2 ? prev2.low : Infinity,
        );
        return {
          sweepIndex: idx,
          timestamp: bar.timestamp,
          sweptPoolKind: 'SSL',
          sweptLevel: refLow.price,
          extremePrice,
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
  atrMult = 1.15,
  minBodyRatio = 0.50,
): number[] {
  if (candles.length < 5 || direction === 'NO_TRADE_WAIT') return [];

  const baselineSlice = candles
    .slice(Math.max(0, startIdx - 14), startIdx + 1)
    .map((c) => Math.max(c.high - c.low, 1e-9));
  const baseline = Math.max(median(baselineSlice), 1e-9);

  const hits: number[] = [];
  for (let i = startIdx; i < candles.length; i++) {
    const bar = candles[i];
    const body = Math.abs(bar.close - bar.open);
    const range = Math.max(bar.high - bar.low, 1e-9);
    const bodyRatio = body / range;
    const dirOk = direction === 'BEARISH' ? bar.close < bar.open : bar.close > bar.open;
    if (dirOk && body >= atrMult * baseline && bodyRatio >= minBodyRatio) {
      hits.push(i);
      continue;
    }

    // 2-bar consecutive institutional displacement leg
    if (i > startIdx && i - 1 >= 0) {
      const prev = candles[i - 1];
      const prevDirOk = direction === 'BEARISH' ? prev.close < prev.open : prev.close > prev.open;
      const combinedMove = direction === 'BEARISH' ? prev.open - bar.close : bar.close - prev.open;
      if (dirOk && prevDirOk && combinedMove >= 1.55 * baseline) {
        hits.push(i);
      }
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
  const cisd = detectCisd(candles, precision);
  const orderBlocksAll = detectOrderBlocks(candles, precision);
  const ifvgsAll = detectIfvgs(candles, precision);
  const lastCandle = candles[candles.length - 1];
  const lastClose = lastCandle?.close ?? 0;

  // Fallback path when no classic sweep occurred yet: evaluate CISD + PD Array + structure SD trigger
  if (!sweep || sweep.expectedDirection === 'NO_TRADE_WAIT') {
    const recentSlice = candles.slice(-Math.min(candles.length, 24));
    const recentHigh = recentSlice.length ? Math.max(...recentSlice.map((c) => c.high)) : 0;
    const recentLow = recentSlice.length ? Math.min(...recentSlice.map((c) => c.low)) : 0;

    const fallbackBias: 'BULLISH' | 'BEARISH' =
      cisd.confirmed && cisd.direction !== 'NEUTRAL'
        ? cisd.direction
        : htfBias !== 'NO_TRADE_WAIT'
          ? htfBias
          : recentHigh > recentLow && lastClose >= (recentHigh + recentLow) / 2
            ? 'BULLISH'
            : 'BEARISH';

    const sdHigh = anchorHigh ?? recentHigh;
    const sdLow = anchorLow ?? recentLow;
    const hasValidRange = Number.isFinite(sdHigh) && Number.isFinite(sdLow) && sdHigh > sdLow;
    const dexterlabSd = hasValidRange
      ? calculateDexterLabProjections(sdHigh, sdLow, fallbackBias, precision)
      : null;

    const alignedOb = [...orderBlocksAll].reverse().find((ob) => !ob.mitigated && ob.direction === fallbackBias) ?? null;
    const alignedIfvg = [...ifvgsAll].reverse().find((g) => g.direction === fallbackBias) ?? null;
    const alignedFvgs = detectFvgs(candles, Math.max(1, candles.length - 20), fallbackBias);
    const activeFvg = [...alignedFvgs].reverse().find((f) => !f.mitigated) ?? alignedFvgs[alignedFvgs.length - 1] ?? null;
    const breakers = detectBreakersAndUnicorns(
      candles,
      orderBlocksAll,
      alignedFvgs.filter((f) => f.direction === 'BULLISH'),
      alignedFvgs.filter((f) => f.direction === 'BEARISH'),
      precision,
    );
    const alignedUnicorn = [...breakers].reverse().find((b) => b.direction === fallbackBias) ?? null;

    const hasCisdModel = cisd.confirmed && cisd.direction === fallbackBias && (activeFvg !== null || alignedOb !== null || alignedUnicorn !== null || alignedIfvg !== null);
    const htfCompatible = htfBias === 'NO_TRADE_WAIT' || htfBias === fallbackBias;

    if (hasCisdModel && dexterlabSd) {
      const entryRaw =
        alignedUnicorn?.midpoint ??
        activeFvg?.consequentEncroachment ??
        alignedIfvg?.ce50 ??
        alignedOb?.meanThreshold50 ??
        dexterlabSd.ote705;
      const entry = roundVal(entryRaw, precision);
      const rawSl =
        fallbackBias === 'BEARISH'
          ? Math.max(alignedOb?.high ?? sdHigh, sdHigh) + slBuffer
          : Math.min(alignedOb?.low ?? sdLow, sdLow) - slBuffer;
      const stopLoss = roundVal(rawSl, precision);
      const risk = Math.abs(entry - stopLoss);
      const tp1 = dexterlabSd.sdNeg1_0;
      const tp2 = dexterlabSd.sdNeg2_0;
      const runner = dexterlabSd.sdNeg4_0;
      const rrTp1 = risk > 0 ? roundVal(fallbackBias === 'BEARISH' ? (entry - tp1) / risk : (tp1 - entry) / risk, 2) : 0;
      const rrTp2 = risk > 0 ? roundVal(fallbackBias === 'BEARISH' ? (entry - tp2) / risk : (tp2 - entry) / risk, 2) : 0;
      const rrRunner = risk > 0 ? roundVal(fallbackBias === 'BEARISH' ? (entry - runner) / risk : (runner - entry) / risk, 2) : 0;
      const poiZone = alignedUnicorn
        ? { low: alignedUnicorn.low, high: alignedUnicorn.high, midpoint: alignedUnicorn.midpoint, label: `${alignedUnicorn.kind} Zone` }
        : activeFvg
          ? { low: activeFvg.low, high: activeFvg.high, midpoint: activeFvg.consequentEncroachment, label: 'FVG C.E.' }
          : alignedOb
            ? { low: alignedOb.low, high: alignedOb.high, midpoint: alignedOb.meanThreshold50, label: 'Order Block MT' }
            : alignedIfvg
              ? { low: alignedIfvg.low, high: alignedIfvg.high, midpoint: alignedIfvg.ce50, label: 'Inversion FVG' }
              : null;

      const insidePoi = poiZone ? lastClose >= poiZone.low && lastClose <= poiZone.high : false;
      const entryModel: IctEntryModelKind = alignedUnicorn
        ? 'UNICORN_BREAKER'
        : alignedIfvg && !activeFvg
          ? 'IFVG_REVERSION'
          : 'CISD_ORDER_BLOCK';
      const entryModelLabel =
        entryModel === 'UNICORN_BREAKER'
          ? 'Unicorn / Breaker + CISD'
          : entryModel === 'IFVG_REVERSION'
            ? 'Inversion FVG + CISD'
            : 'CISD + Order Block Continuation';

      let score = 3; // CISD + POI present
      if (htfBias === fallbackBias) score += 2;
      if (activeFvg !== null) score += 1;
      if (rrTp2 >= 2.0) score += 1;
      const confluenceScore = Math.max(1, Math.min(10, score));

      return {
        ok: true,
        symbol,
        timeframe,
        sessionKillzone,
        htfBias,
        ltfBias: fallbackBias,
        verdict: htfCompatible ? fallbackBias : 'NO_TRADE_WAIT',
        actionState: htfCompatible ? (insidePoi ? 'EXECUTE_NOW' : 'LIMIT_AT_POI') : 'CONDITIONAL_TRIGGER',
        entryModel,
        entryModelLabel,
        entryModelNotes: `Confirmed ${fallbackBias} CISD @ ${cisd.referenceOpenLevel} paired with ${poiZone?.label ?? 'OTE'}.`,
        poiZone,
        ictStages: {
          liquiditySweep: false,
          displacement: detectDisplacementIndices(candles, Math.max(0, (cisd.index ?? candles.length - 5) - 1), fallbackBias).length > 0,
          mss: false,
          fvgOte: activeFvg !== null || poiZone !== null,
        },
        sweep: null,
        cisd,
        mss: { confirmed: false, brokenLevel: null, breakIndex: null, timestamp: null },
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
        invalidation: `Candle body close ${fallbackBias === 'BEARISH' ? 'above' : 'below'} ${stopLoss}`,
        reason: htfCompatible
          ? `${entryModelLabel} active without prior deep sweep; place limit or confirm sweep entry at ${entry}.`
          : `LTF ${fallbackBias} CISD opposes HTF ${htfBias}; wait for HTF sweep or reclaim of ${stopLoss}.`,
      };
    }

    const latestHighSwing = [...swings].reverse().find((s) => s.kind === 'BSL_HIGH');
    const latestLowSwing = [...swings].reverse().find((s) => s.kind === 'SSL_LOW');
    return {
      ok: true,
      symbol,
      timeframe,
      sessionKillzone,
      htfBias,
      ltfBias: 'NO_TRADE_WAIT',
      verdict: 'NO_TRADE_WAIT',
      actionState: 'CONDITIONAL_TRIGGER',
      entryModel: 'CONDITIONAL_LIQUIDITY',
      entryModelLabel: 'Liquidity Trigger Watch',
      entryModelNotes: `Monitoring BSL @ ${latestHighSwing?.price ?? sdHigh} and SSL @ ${latestLowSwing?.price ?? sdLow} for sweep + CISD.`,
      poiZone: dexterlabSd
        ? {
            low: Math.min(dexterlabSd.ote62, dexterlabSd.ote79),
            high: Math.max(dexterlabSd.ote62, dexterlabSd.ote79),
            midpoint: dexterlabSd.ote705,
            label: 'Dealing Range OTE (0.62–0.79)',
          }
        : null,
      ictStages: {
        liquiditySweep: false,
        displacement: false,
        mss: false,
        fvgOte: activeFvg !== null,
      },
      sweep: null,
      cisd,
      mss: { confirmed: false, brokenLevel: null, breakIndex: null, timestamp: null },
      activeFvg,
      dexterlabSd,
      executionPlan: null,
      confluenceScore: activeFvg ? 3 : 2,
      invalidation: 'No liquidity sweep or confirmed CISD in current candle window.',
      reason: `Wait for raid above BSL (${roundVal(latestHighSwing?.price ?? sdHigh, precision)}) or below SSL (${roundVal(latestLowSwing?.price ?? sdLow, precision)}) with displacement.`,
    };
  }

  const ltfBias = sweep.expectedDirection;
  const displacements = detectDisplacementIndices(candles, sweep.sweepIndex, ltfBias);
  const mss = detectMss(candles, swings, sweep);
  const bullFvgsAll = detectFvgs(candles, sweep.sweepIndex, 'BULLISH');
  const bearFvgsAll = detectFvgs(candles, sweep.sweepIndex, 'BEARISH');
  const fvgs = ltfBias === 'BULLISH' ? bullFvgsAll : bearFvgsAll;
  const activeFvg = [...fvgs].reverse().find((f) => !f.mitigated) ?? fvgs[fvgs.length - 1] ?? null;

  const alignedOb =
    [...orderBlocksAll]
      .reverse()
      .find((ob) => !ob.mitigated && ob.direction === ltfBias && ob.index >= Math.max(0, sweep.sweepIndex - 3)) ??
    [...orderBlocksAll].reverse().find((ob) => !ob.mitigated && ob.direction === ltfBias) ??
    null;

  const alignedIfvg =
    [...ifvgsAll].reverse().find((g) => g.direction === ltfBias) ?? null;

  const breakers = detectBreakersAndUnicorns(candles, orderBlocksAll, bullFvgsAll, bearFvgsAll, precision);
  const alignedUnicorn = [...breakers].reverse().find((b) => b.direction === ltfBias) ?? null;

  const postSweep = candles.slice(sweep.sweepIndex);
  const derivedHigh = Math.max(...postSweep.map((c) => c.high));
  const derivedLow = Math.min(...postSweep.map((c) => c.low));

  const sdHigh = anchorHigh ?? derivedHigh;
  const sdLow = anchorLow ?? derivedLow;
  const dexterlabSd =
    sdHigh > sdLow
      ? calculateDexterLabProjections(sdHigh, sdLow, ltfBias, precision)
      : calculateDexterLabProjections(sdHigh + 1e-4, sdLow, ltfBias, precision);

  // Select highest-priority active ICT entry model & POI
  let entryModel: IctEntryModelKind = 'NO_MODEL';
  let entryModelLabel = 'Awaiting Entry Confirmation';
  let poiZone: IctSetupAnalysis['poiZone'] = null;
  let chosenEntry = dexterlabSd.ote705;

  const hasCisdAligned = cisd.confirmed && cisd.direction === ltfBias;
  const hasImpulse = displacements.length > 0 || hasCisdAligned;

  if (alignedUnicorn && (mss.confirmed || hasCisdAligned)) {
    entryModel = 'UNICORN_BREAKER';
    entryModelLabel = `${alignedUnicorn.kind === 'UNICORN' ? 'ICT Unicorn (Breaker + FVG)' : 'Breaker Block'} + ${mss.confirmed ? 'MSS' : 'CISD'}`;
    chosenEntry = activeFvg ? (activeFvg.consequentEncroachment + alignedUnicorn.midpoint) / 2 : alignedUnicorn.midpoint;
    poiZone = {
      low: alignedUnicorn.low,
      high: alignedUnicorn.high,
      midpoint: alignedUnicorn.midpoint,
      label: alignedUnicorn.kind === 'UNICORN' ? 'Unicorn Zone' : 'Breaker Block',
    };
  } else if (activeFvg && mss.confirmed && hasImpulse) {
    entryModel = 'ICT_2022_FVG';
    entryModelLabel = 'ICT 2022 Model (Sweep + MSS + FVG)';
    chosenEntry = activeFvg.consequentEncroachment;
    poiZone = {
      low: activeFvg.low,
      high: activeFvg.high,
      midpoint: activeFvg.consequentEncroachment,
      label: 'FVG C.E. (50%)',
    };
  } else if (alignedIfvg && (hasCisdAligned || mss.confirmed)) {
    entryModel = 'IFVG_REVERSION';
    entryModelLabel = 'Inversion FVG (iFVG) Reclaim';
    chosenEntry = alignedIfvg.ce50;
    poiZone = {
      low: alignedIfvg.low,
      high: alignedIfvg.high,
      midpoint: alignedIfvg.ce50,
      label: 'Inversion FVG C.E.',
    };
  } else if (alignedOb && (hasCisdAligned || mss.confirmed || displacements.length > 0)) {
    entryModel = 'CISD_ORDER_BLOCK';
    entryModelLabel = hasCisdAligned ? 'CISD + Order Block' : 'Sweep + Order Block';
    chosenEntry = alignedOb.meanThreshold50;
    poiZone = {
      low: alignedOb.low,
      high: alignedOb.high,
      midpoint: alignedOb.meanThreshold50,
      label: 'Order Block MT (50%)',
    };
  } else if (mss.confirmed || hasCisdAligned || displacements.length > 0) {
    entryModel = 'OTE_RETRACEMENT';
    entryModelLabel = 'OTE (0.62–0.79) Retracement';
    chosenEntry = dexterlabSd.ote705;
    poiZone = {
      low: Math.min(dexterlabSd.ote62, dexterlabSd.ote79),
      high: Math.max(dexterlabSd.ote62, dexterlabSd.ote79),
      midpoint: dexterlabSd.ote705,
      label: 'OTE 0.705 Sweet Spot',
    };
  } else if (activeFvg) {
    entryModel = 'CONDITIONAL_LIQUIDITY';
    entryModelLabel = 'Sweep + FVG (Awaiting MSS/CISD)';
    chosenEntry = activeFvg.consequentEncroachment;
    poiZone = {
      low: activeFvg.low,
      high: activeFvg.high,
      midpoint: activeFvg.consequentEncroachment,
      label: 'Developing FVG C.E.',
    };
  }

  const entry = roundVal(chosenEntry, precision);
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
  else if (htfBias === 'NO_TRADE_WAIT') score += 1;
  if (displacements.length > 0 || hasCisdAligned) score += 2;
  if (mss.confirmed) score += 2;
  else if (hasCisdAligned) score += 1;
  if (activeFvg !== null || alignedUnicorn !== null || alignedIfvg !== null || alignedOb !== null) score += 1;
  if (rrTp2 >= 2.0) score += 1;
  const confluenceScore = Math.max(1, Math.min(10, score));

  const htfCompatible = htfBias === ltfBias || htfBias === 'NO_TRADE_WAIT';
  const modelReady =
    entryModel !== 'NO_MODEL' &&
    entryModel !== 'CONDITIONAL_LIQUIDITY' &&
    (mss.confirmed || hasCisdAligned || (displacements.length > 0 && (activeFvg !== null || alignedOb !== null)));

  const verdict: Bias = modelReady && htfCompatible ? ltfBias : 'NO_TRADE_WAIT';
  const insidePoi = poiZone
    ? lastClose >= poiZone.low - risk * 0.15 && lastClose <= poiZone.high + risk * 0.15
    : risk > 0 && Math.abs(lastClose - entry) <= risk * 0.25;

  let actionState: IctActionState = 'WAIT';
  if (verdict !== 'NO_TRADE_WAIT') {
    actionState = insidePoi ? 'EXECUTE_NOW' : 'LIMIT_AT_POI';
  } else if (entryModel !== 'NO_MODEL') {
    actionState = 'CONDITIONAL_TRIGGER';
  }

  const entryModelNotes =
    verdict !== 'NO_TRADE_WAIT'
      ? `${entryModelLabel} confirmed (${actionState === 'EXECUTE_NOW' ? 'price inside POI now' : `limit waiting at ${entry}`}).`
      : !htfCompatible
        ? `${entryModelLabel} on ${timeframe} (${ltfBias}) is counter to HTF ${htfBias} — treat as retracement into HTF POI or wait for ${mss.brokenLevel ?? 'structure'} shift.`
        : `Liquidity ${sweep.sweptPoolKind} swept at ${sweep.sweptLevel}; awaiting ${!mss.confirmed ? 'MSS/CISD confirmation' : 'clean displacement'}.`;

  return {
    ok: true,
    symbol,
    timeframe,
    sessionKillzone,
    htfBias,
    ltfBias,
    verdict,
    actionState,
    entryModel,
    entryModelLabel,
    entryModelNotes,
    poiZone,
    ictStages: {
      liquiditySweep: true,
      displacement: displacements.length > 0 || hasCisdAligned,
      mss: mss.confirmed || hasCisdAligned,
      fvgOte: activeFvg !== null || poiZone !== null,
    },
    sweep,
    cisd,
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
    reason: entryModelNotes,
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
  assetClass: 'INDEX_FUTURES' | 'FX' | 'METALS' | 'CRYPTO' | 'DERIV_SYNTHETIC' | 'WELTRADE_SYNTHETIC';
}

export const TV_SYMBOL_PRESETS: TvSymbolPreset[] = [
  { symbol: 'DERIV:VOLATILITY_75_INDEX', label: 'V75 (Deriv)', correlatedSmt: 'DERIV:VOLATILITY_100_INDEX', assetClass: 'DERIV_SYNTHETIC' },
  { symbol: 'DERIV:VOLATILITY_75_1S_INDEX', label: 'V75 (1s)', correlatedSmt: 'DERIV:VOLATILITY_100_1S_INDEX', assetClass: 'DERIV_SYNTHETIC' },
  { symbol: 'CAPITALCOM:US100', label: 'US100 / NQ', correlatedSmt: 'CAPITALCOM:US500', assetClass: 'INDEX_FUTURES' },
  { symbol: 'CAPITALCOM:US500', label: 'US500 / ES', correlatedSmt: 'CAPITALCOM:US100', assetClass: 'INDEX_FUTURES' },
  { symbol: 'FX:EURUSD', label: 'EURUSD', correlatedSmt: 'CAPITALCOM:DXY', assetClass: 'FX' },
  { symbol: 'FX:GBPUSD', label: 'GBPUSD', correlatedSmt: 'FX:EURUSD', assetClass: 'FX' },
  { symbol: 'OANDA:XAUUSD', label: 'XAUUSD', correlatedSmt: 'CAPITALCOM:DXY', assetClass: 'METALS' },
  { symbol: 'BINANCE:BTCUSDT', label: 'BTCUSDT', correlatedSmt: 'BINANCE:ETHUSDT', assetClass: 'CRYPTO' },
  { symbol: 'CAPITALCOM:DXY', label: 'DXY', correlatedSmt: 'FX:EURUSD', assetClass: 'FX' },
];

export const WELTRADE_SYMBOL_PRESETS: TvSymbolPreset[] = [
  { symbol: 'WELTRADE:PainX-400', label: 'PainX 400', correlatedSmt: 'WELTRADE:GainX-400', assetClass: 'WELTRADE_SYNTHETIC' },
  { symbol: 'WELTRADE:GainX-400', label: 'GainX 400', correlatedSmt: 'WELTRADE:PainX-400', assetClass: 'WELTRADE_SYNTHETIC' },
  { symbol: 'WELTRADE:PainX-600', label: 'PainX 600', correlatedSmt: 'WELTRADE:GainX-600', assetClass: 'WELTRADE_SYNTHETIC' },
  { symbol: 'WELTRADE:GainX-600', label: 'GainX 600', correlatedSmt: 'WELTRADE:PainX-600', assetClass: 'WELTRADE_SYNTHETIC' },
  { symbol: 'WELTRADE:FX-Vol-40', label: 'FX Vol 40', correlatedSmt: 'WELTRADE:SFX-Vol-40', assetClass: 'WELTRADE_SYNTHETIC' },
  { symbol: 'WELTRADE:SFX-Vol-40', label: 'SFX Vol 40', correlatedSmt: 'WELTRADE:FX-Vol-40', assetClass: 'WELTRADE_SYNTHETIC' },
  { symbol: 'WELTRADE:FlipX-1', label: 'FlipX 1', correlatedSmt: 'WELTRADE:FlipX-2', assetClass: 'WELTRADE_SYNTHETIC' },
  { symbol: 'WELTRADE:BreakX-1200', label: 'BreakX 1200', correlatedSmt: 'WELTRADE:SwitchX-1200', assetClass: 'WELTRADE_SYNTHETIC' },
  { symbol: 'WELTRADE:PlusX-1', label: 'PlusX 1', correlatedSmt: 'WELTRADE:QuadX', assetClass: 'WELTRADE_SYNTHETIC' },
  { symbol: 'WELTRADE:TrendX-600', label: 'TrendX 600', correlatedSmt: 'WELTRADE:SwitchX-600', assetClass: 'WELTRADE_SYNTHETIC' },
];

const WELTRADE_CANONICAL_CODES: Record<string, string> = {
  PAINX400: 'PainX-400',
  'PAINX-400': 'PainX-400',
  PAINX600: 'PainX-600',
  'PAINX-600': 'PainX-600',
  PAINX800: 'PainX-800',
  'PAINX-800': 'PainX-800',
  PAINX999: 'PainX-999',
  'PAINX-999': 'PainX-999',
  PAINX1200: 'PainX-1200',
  'PAINX-1200': 'PainX-1200',
  GAINX400: 'GainX-400',
  'GAINX-400': 'GainX-400',
  GAINX600: 'GainX-600',
  'GAINX-600': 'GainX-600',
  GAINX800: 'GainX-800',
  'GAINX-800': 'GainX-800',
  GAINX999: 'GainX-999',
  'GAINX-999': 'GainX-999',
  GAINX1200: 'GainX-1200',
  'GAINX-1200': 'GainX-1200',
  'MAXPAINX1000': 'MAX-PainX-1000',
  'MAX-PAINX-1000': 'MAX-PainX-1000',
  'MAXPAINX2000': 'MAX-PainX-2000',
  'MAX-PAINX-2000': 'MAX-PainX-2000',
  'MAXGAINX1000': 'MAX-GainX-1000',
  'MAX-GAINX-1000': 'MAX-GainX-1000',
  'MAXGAINX2000': 'MAX-GainX-2000',
  'MAX-GAINX-2000': 'MAX-GainX-2000',
  FXVOL20: 'FX-Vol-20',
  'FX-VOL-20': 'FX-Vol-20',
  FXVOL40: 'FX-Vol-40',
  'FX-VOL-40': 'FX-Vol-40',
  FXVOL60: 'FX-Vol-60',
  'FX-VOL-60': 'FX-Vol-60',
  FXVOL80: 'FX-Vol-80',
  'FX-VOL-80': 'FX-Vol-80',
  FXVOL99: 'FX-Vol-99',
  'FX-VOL-99': 'FX-Vol-99',
  SFXVOL20: 'SFX-Vol-20',
  'SFX-VOL-20': 'SFX-Vol-20',
  SFXVOL40: 'SFX-Vol-40',
  'SFX-VOL-40': 'SFX-Vol-40',
  SFXVOL60: 'SFX-Vol-60',
  'SFX-VOL-60': 'SFX-Vol-60',
  SFXVOL80: 'SFX-Vol-80',
  'SFX-VOL-80': 'SFX-Vol-80',
  SFXVOL99: 'SFX-Vol-99',
  'SFX-VOL-99': 'SFX-Vol-99',
  FLIPX1: 'FlipX-1',
  'FLIPX-1': 'FlipX-1',
  FLIPX2: 'FlipX-2',
  'FLIPX-2': 'FlipX-2',
  FLIPX3: 'FlipX-3',
  'FLIPX-3': 'FlipX-3',
  FLIPX4: 'FlipX-4',
  'FLIPX-4': 'FlipX-4',
  FLIPX5: 'FlipX-5',
  'FLIPX-5': 'FlipX-5',
  PLUSX1: 'PlusX-1',
  'PLUSX-1': 'PlusX-1',
  QUADX: 'QuadX',
  FIBOX: 'FiboX',
  BREAKX600: 'BreakX-600',
  'BREAKX-600': 'BreakX-600',
  BREAKX1200: 'BreakX-1200',
  'BREAKX-1200': 'BreakX-1200',
  BREAKX1800: 'BreakX-1800',
  'BREAKX-1800': 'BreakX-1800',
  SWITCHX600: 'SwitchX-600',
  'SWITCHX-600': 'SwitchX-600',
  SWITCHX1200: 'SwitchX-1200',
  'SWITCHX-1200': 'SwitchX-1200',
  SWITCHX1800: 'SwitchX-1800',
  'SWITCHX-1800': 'SwitchX-1800',
  TRENDX600: 'TrendX-600',
  'TRENDX-600': 'TrendX-600',
  TRENDX1200: 'TrendX-1200',
  'TRENDX-1200': 'TrendX-1200',
  TRENDX1800: 'TrendX-1800',
  'TRENDX-1800': 'TrendX-1800',
};

export function isDerivSyntheticSymbol(tvSymbol: string): boolean {
  return normalizeTradingViewSymbol(tvSymbol).startsWith('DERIV:');
}

export function isWeltradeSymbol(tvSymbol: string): boolean {
  return normalizeTradingViewSymbol(tvSymbol).startsWith('WELTRADE:');
}

export function extractWeltradeCode(raw: string): string {
  const trimmed = raw.trim();
  const withoutPrefix = trimmed.toUpperCase().startsWith('WELTRADE:')
    ? trimmed.slice('WELTRADE:'.length).trim()
    : trimmed;
  const compact = withoutPrefix.replace(/\s+/g, '-').toUpperCase();
  const compactNoHyphen = compact.replace(/-/g, '');
  return WELTRADE_CANONICAL_CODES[compact] ?? WELTRADE_CANONICAL_CODES[compactNoHyphen] ?? withoutPrefix.replace(/\s+/g, '-');
}

export function normalizeTradingViewSymbol(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return 'CAPITALCOM:US100';

  if (trimmed.toUpperCase().startsWith('WELTRADE:')) {
    return `WELTRADE:${extractWeltradeCode(trimmed)}`;
  }

  const compactUpper = trimmed.toUpperCase().replace(/\s+/g, '-');
  const noHyphenUpper = compactUpper.replace(/-/g, '');
  if (WELTRADE_CANONICAL_CODES[compactUpper] || WELTRADE_CANONICAL_CODES[noHyphenUpper]) {
    const code = WELTRADE_CANONICAL_CODES[compactUpper] ?? WELTRADE_CANONICAL_CODES[noHyphenUpper];
    return `WELTRADE:${code}`;
  }

  const cleaned = trimmed.toUpperCase().replace(/\s+/g, '');
  if (!cleaned) return 'CAPITALCOM:US100';
  if (
    cleaned === 'V75' ||
    cleaned === 'R_75' ||
    cleaned === 'R75' ||
    cleaned === 'VOL75' ||
    cleaned === 'VOLATILITY75' ||
    cleaned === 'VOLATILITY_75' ||
    cleaned === 'VOLATILITY75INDEX' ||
    cleaned === 'DERIV:V75' ||
    cleaned === 'DERIV:R_75' ||
    cleaned === 'DERIV:VOLATILITY_75_INDEX'
  ) {
    return 'DERIV:VOLATILITY_75_INDEX';
  }
  if (
    cleaned === 'V75(1S)' ||
    cleaned === 'V75_1S' ||
    cleaned === 'V751S' ||
    cleaned === '1HZ75V' ||
    cleaned === 'VOLATILITY75(1S)' ||
    cleaned === 'VOLATILITY_75_1S_INDEX' ||
    cleaned === 'DERIV:VOLATILITY_75_1S_INDEX'
  ) {
    return 'DERIV:VOLATILITY_75_1S_INDEX';
  }
  if (cleaned === 'V100' || cleaned === 'R_100' || cleaned === 'VOLATILITY100' || cleaned === 'DERIV:VOLATILITY_100_INDEX') {
    return 'DERIV:VOLATILITY_100_INDEX';
  }
  if (cleaned === 'V100(1S)' || cleaned === '1HZ100V' || cleaned === 'DERIV:VOLATILITY_100_1S_INDEX') {
    return 'DERIV:VOLATILITY_100_1S_INDEX';
  }
  if (cleaned === 'V50' || cleaned === 'R_50' || cleaned === 'VOLATILITY50' || cleaned === 'DERIV:VOLATILITY_50_INDEX') {
    return 'DERIV:VOLATILITY_50_INDEX';
  }
  if (cleaned === 'V25' || cleaned === 'R_25' || cleaned === 'VOLATILITY25' || cleaned === 'DERIV:VOLATILITY_25_INDEX') {
    return 'DERIV:VOLATILITY_25_INDEX';
  }
  if (cleaned === 'V10' || cleaned === 'R_10' || cleaned === 'VOLATILITY10' || cleaned === 'DERIV:VOLATILITY_10_INDEX') {
    return 'DERIV:VOLATILITY_10_INDEX';
  }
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
  const preset =
    TV_SYMBOL_PRESETS.find((p) => p.symbol === normalized) ??
    WELTRADE_SYMBOL_PRESETS.find((p) => p.symbol === normalized);
  if (preset) return preset.correlatedSmt;
  if (normalized.startsWith('WELTRADE:')) {
    const code = extractWeltradeCode(normalized);
    if (code.startsWith('PainX-')) return `WELTRADE:${code.replace('PainX-', 'GainX-')}`;
    if (code.startsWith('GainX-')) return `WELTRADE:${code.replace('GainX-', 'PainX-')}`;
    if (code.startsWith('MAX-PainX-')) return `WELTRADE:${code.replace('MAX-PainX-', 'MAX-GainX-')}`;
    if (code.startsWith('MAX-GainX-')) return `WELTRADE:${code.replace('MAX-GainX-', 'MAX-PainX-')}`;
    if (code.startsWith('FX-Vol-')) return `WELTRADE:${code.replace('FX-Vol-', 'SFX-Vol-')}`;
    if (code.startsWith('SFX-Vol-')) return `WELTRADE:${code.replace('SFX-Vol-', 'FX-Vol-')}`;
    if (code.startsWith('FlipX-')) return code === 'WELTRADE:FlipX-1' || code === 'FlipX-1' ? 'WELTRADE:FlipX-2' : 'WELTRADE:FlipX-1';
    if (code.startsWith('BreakX-')) return `WELTRADE:${code.replace('BreakX-', 'SwitchX-')}`;
    if (code.startsWith('SwitchX-')) return `WELTRADE:${code.replace('SwitchX-', 'TrendX-')}`;
    if (code.startsWith('TrendX-')) return `WELTRADE:${code.replace('TrendX-', 'SwitchX-')}`;
    return 'WELTRADE:GainX-400';
  }
  if (normalized.startsWith('DERIV:')) {
    if (normalized.includes('75_1S')) return 'DERIV:VOLATILITY_100_1S_INDEX';
    if (normalized.includes('100_1S')) return 'DERIV:VOLATILITY_75_1S_INDEX';
    if (normalized.includes('100_INDEX')) return 'DERIV:VOLATILITY_75_INDEX';
    return 'DERIV:VOLATILITY_100_INDEX';
  }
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

const WELTRADE_RESOLUTION_MAP: Record<string, string> = {
  MONTHLY: '1M',
  M: '1M',
  '1MO': '1M',
  WEEKLY: '1W',
  W: '1W',
  DAILY: '1D',
  D: '1D',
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
  '30S': '1',
};

export function mapSlotToWeltradeInterval(slotOrInterval: string): string {
  const key = slotOrInterval.trim().toUpperCase();
  return WELTRADE_RESOLUTION_MAP[key] ?? '5';
}

export function buildWeltradeEmbedUrl(params?: {
  symbol?: string;
  interval?: string;
  theme?: 'dark' | 'light';
  lang?: string;
}): string {
  const qs = new URLSearchParams({
    lang: params?.lang ?? 'en',
  });
  if (params?.theme) {
    qs.set('theme', params.theme);
  }
  if (params?.symbol && params.symbol.trim()) {
    qs.set('symbol', extractWeltradeCode(params.symbol));
  }
  if (params?.interval && params.interval.trim()) {
    qs.set('interval', mapSlotToWeltradeInterval(params.interval));
  }
  qs.set('hideFullScreen', '0');
  return `https://weltradecharts.com/chart?${qs.toString()}`;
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

export interface OrderBlockZone {
  index: number;
  timestamp: string;
  direction: 'BULLISH' | 'BEARISH';
  high: number;
  low: number;
  meanThreshold50: number;
  mitigated: boolean;
}

export interface BreakerOrUnicornZone {
  kind: 'BREAKER' | 'UNICORN';
  direction: 'BULLISH' | 'BEARISH';
  timestamp: string;
  high: number;
  low: number;
  midpoint: number;
  fvgHigh?: number;
  fvgLow?: number;
}

export interface InversionFvgZone {
  index: number;
  timestamp: string;
  direction: 'BULLISH' | 'BEARISH';
  high: number;
  low: number;
  ce50: number;
  invertedAtTimestamp: string;
}

export interface ObsidianWickZone {
  index: number;
  timestamp: string;
  direction: 'BULLISH_REJECTION' | 'BEARISH_REJECTION';
  wickHigh: number;
  wickLow: number;
  bodyBoundary: number;
  ce50: number;
  wickRatioPct: number;
}

export interface CisdEvent {
  confirmed: boolean;
  direction: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  referenceOpenLevel: number | null;
  breakClose: number | null;
  timestamp: string | null;
  index: number | null;
}

export interface LiquidityPoolCluster {
  kind: 'EQH' | 'EQL';
  level: number;
  touches: number;
  swept: boolean;
  timestamps: string[];
}

export interface MicroChannelState {
  direction: 'BULLISH_CHANNEL' | 'BEARISH_CHANNEL' | 'CONSOLIDATION';
  slopePct: number;
  higherHighsCount: number;
  higherLowsCount: number;
  lowerHighsCount: number;
  lowerLowsCount: number;
  localizedMssFromExtreme: 'BULLISH' | 'BEARISH' | 'NONE';
  extremePrice: number;
}

export interface TimeframeIctDossier {
  timeframe: string;
  barCount: number;
  precision: number;
  currentCandle: Candle;
  metrics: MarketSnapshotMetrics;
  bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  po3Phase: 'ACCUMULATION' | 'MANIPULATION' | 'EXPANSION_DISTRIBUTION' | 'RETRACEMENT_REPRICING';
  sweep: LiquiditySweep | null;
  cisd: CisdEvent;
  mss: {
    confirmed: boolean;
    brokenLevel: number | null;
    breakIndex: number | null;
    timestamp: string | null;
  };
  bullishFvgs: FairValueGap[];
  bearishFvgs: FairValueGap[];
  ifvgs: InversionFvgZone[];
  orderBlocks: OrderBlockZone[];
  breakersAndUnicorns: BreakerOrUnicornZone[];
  obsidianWicks: ObsidianWickZone[];
  liquidityPools: LiquidityPoolCluster[];
  microChannel: MicroChannelState;
  summaryLine: string;
}

export function detectCisd(candles: Candle[], precision = 2): CisdEvent {
  if (candles.length < 4) {
    return { confirmed: false, direction: 'NEUTRAL', referenceOpenLevel: null, breakClose: null, timestamp: null, index: null };
  }

  for (let i = candles.length - 1; i >= 2; i--) {
    const bar = candles[i];
    // Bullish CISD: 1-3 up-close candles reclaiming the open of immediately preceding down-close delivery candles
    if (bar.close > bar.open) {
      let k = i;
      let upRunCount = 0;
      while (k >= 1 && candles[k].close > candles[k].open && upRunCount < 3) {
        k--;
        upRunCount++;
      }
      let j = k;
      let refOpen: number | null = null;
      while (j >= 0 && candles[j].close < candles[j].open) {
        refOpen = candles[j].open;
        j--;
      }
      if (refOpen !== null && bar.close > refOpen) {
        // Ensure bar i is the actual bar that first crossed above refOpen in this run
        let prevAlreadyCrossed = false;
        for (let p = k + 1; p < i; p++) {
          if (candles[p].close > refOpen) {
            prevAlreadyCrossed = true;
            break;
          }
        }
        if (!prevAlreadyCrossed) {
          return {
            confirmed: true,
            direction: 'BULLISH',
            referenceOpenLevel: roundVal(refOpen, precision),
            breakClose: roundVal(bar.close, precision),
            timestamp: bar.timestamp,
            index: i,
          };
        }
      }
    }
    // Bearish CISD: 1-3 down-close candles reclaiming the open of immediately preceding up-close delivery candles
    if (bar.close < bar.open) {
      let k = i;
      let downRunCount = 0;
      while (k >= 1 && candles[k].close < candles[k].open && downRunCount < 3) {
        k--;
        downRunCount++;
      }
      let j = k;
      let refOpen: number | null = null;
      while (j >= 0 && candles[j].close > candles[j].open) {
        refOpen = candles[j].open;
        j--;
      }
      if (refOpen !== null && bar.close < refOpen) {
        let prevAlreadyCrossed = false;
        for (let p = k + 1; p < i; p++) {
          if (candles[p].close < refOpen) {
            prevAlreadyCrossed = true;
            break;
          }
        }
        if (!prevAlreadyCrossed) {
          return {
            confirmed: true,
            direction: 'BEARISH',
            referenceOpenLevel: roundVal(refOpen, precision),
            breakClose: roundVal(bar.close, precision),
            timestamp: bar.timestamp,
            index: i,
          };
        }
      }
    }
  }

  return { confirmed: false, direction: 'NEUTRAL', referenceOpenLevel: null, breakClose: null, timestamp: null, index: null };
}

export function detectOrderBlocks(candles: Candle[], precision = 2): OrderBlockZone[] {
  if (candles.length < 5) return [];
  const zones: OrderBlockZone[] = [];
  const ranges = candles.map((c) => Math.max(c.high - c.low, 1e-9));
  const avgRange = median(ranges);

  for (let i = 1; i < candles.length - 2; i++) {
    const obBar = candles[i];
    const next1 = candles[i + 1];
    const next2 = candles[i + 2];

    const obBearishBar = obBar.close < obBar.open;
    const obBullishBar = obBar.close > obBar.open;

    // Bullish OB: down-close candle before impulsive up-move breaking high & leaving imbalance/strong body
    const bullImpulse =
      next1.close > next1.open &&
      (next1.close - next1.open >= avgRange * 0.9 || next2.close > obBar.high) &&
      Math.max(next1.close, next2.close) > obBar.high;

    if (obBearishBar && bullImpulse) {
      const high = roundVal(obBar.open, precision);
      const low = roundVal(obBar.low, precision);
      const meanThreshold = roundVal((obBar.open + obBar.close) / 2, precision);
      const mitigated = candles.slice(i + 3).some((c) => c.close < low);
      zones.push({
        index: i,
        timestamp: obBar.timestamp,
        direction: 'BULLISH',
        high,
        low,
        meanThreshold50: meanThreshold,
        mitigated,
      });
      continue;
    }

    // Bearish OB: up-close candle before impulsive down-move breaking low
    const bearImpulse =
      next1.close < next1.open &&
      (next1.open - next1.close >= avgRange * 0.9 || next2.close < obBar.low) &&
      Math.min(next1.close, next2.close) < obBar.low;

    if (obBullishBar && bearImpulse) {
      const high = roundVal(obBar.high, precision);
      const low = roundVal(obBar.open, precision);
      const meanThreshold = roundVal((obBar.open + obBar.close) / 2, precision);
      const mitigated = candles.slice(i + 3).some((c) => c.close > high);
      zones.push({
        index: i,
        timestamp: obBar.timestamp,
        direction: 'BEARISH',
        high,
        low,
        meanThreshold50: meanThreshold,
        mitigated,
      });
    }
  }

  return zones.slice(-8);
}

export function detectIfvgs(candles: Candle[], precision = 2): InversionFvgZone[] {
  const bullRaw = detectFvgs(candles, 1, 'BULLISH');
  const bearRaw = detectFvgs(candles, 1, 'BEARISH');
  const inverted: InversionFvgZone[] = [];

  for (const fvg of bearRaw) {
    const breakerBar = candles.slice(fvg.index + 2).find((c) => c.close > fvg.high);
    if (breakerBar) {
      inverted.push({
        index: fvg.index,
        timestamp: fvg.timestamp,
        direction: 'BULLISH',
        high: roundVal(fvg.high, precision),
        low: roundVal(fvg.low, precision),
        ce50: roundVal(fvg.consequentEncroachment, precision),
        invertedAtTimestamp: breakerBar.timestamp,
      });
    }
  }

  for (const fvg of bullRaw) {
    const breakerBar = candles.slice(fvg.index + 2).find((c) => c.close < fvg.low);
    if (breakerBar) {
      inverted.push({
        index: fvg.index,
        timestamp: fvg.timestamp,
        direction: 'BEARISH',
        high: roundVal(fvg.high, precision),
        low: roundVal(fvg.low, precision),
        ce50: roundVal(fvg.consequentEncroachment, precision),
        invertedAtTimestamp: breakerBar.timestamp,
      });
    }
  }

  return inverted.slice(-6);
}

export function detectBreakersAndUnicorns(
  candles: Candle[],
  orderBlocks: OrderBlockZone[],
  bullFvgs: FairValueGap[],
  bearFvgs: FairValueGap[],
  precision = 2,
): BreakerOrUnicornZone[] {
  const out: BreakerOrUnicornZone[] = [];

  for (const ob of orderBlocks) {
    if (!ob.mitigated) continue;
    if (ob.direction === 'BULLISH') {
      // Failed Bullish OB broken downward -> Bearish Breaker
      const overlap = bearFvgs.find((f) => f.low <= ob.high && f.high >= ob.low);
      out.push({
        kind: overlap ? 'UNICORN' : 'BREAKER',
        direction: 'BEARISH',
        timestamp: ob.timestamp,
        high: roundVal(ob.high, precision),
        low: roundVal(ob.low, precision),
        midpoint: roundVal((ob.high + ob.low) / 2, precision),
        ...(overlap ? { fvgHigh: roundVal(overlap.high, precision), fvgLow: roundVal(overlap.low, precision) } : {}),
      });
    } else {
      // Failed Bearish OB broken upward -> Bullish Breaker
      const overlap = bullFvgs.find((f) => f.low <= ob.high && f.high >= ob.low);
      out.push({
        kind: overlap ? 'UNICORN' : 'BREAKER',
        direction: 'BULLISH',
        timestamp: ob.timestamp,
        high: roundVal(ob.high, precision),
        low: roundVal(ob.low, precision),
        midpoint: roundVal((ob.high + ob.low) / 2, precision),
        ...(overlap ? { fvgHigh: roundVal(overlap.high, precision), fvgLow: roundVal(overlap.low, precision) } : {}),
      });
    }
  }

  // Filter out stale breakers if recent bars invalidated them completely
  const lastClose = candles[candles.length - 1]?.close;
  if (lastClose === undefined) return out.slice(-4);
  return out.slice(-6);
}

export function detectObsidianWicks(candles: Candle[], swings: SwingPoint[], precision = 2): ObsidianWickZone[] {
  const zones: ObsidianWickZone[] = [];
  const seen = new Set<number>();

  const candidateIndices = new Set<number>(swings.map((s) => s.index));
  for (let i = Math.max(0, candles.length - 10); i < candles.length; i++) {
    candidateIndices.add(i);
  }

  for (const idx of candidateIndices) {
    if (seen.has(idx) || idx < 0 || idx >= candles.length) continue;
    seen.add(idx);
    const bar = candles[idx];
    const span = Math.max(bar.high - bar.low, 1e-9);
    const bodyTop = Math.max(bar.open, bar.close);
    const bodyBot = Math.min(bar.open, bar.close);
    const upperWick = bar.high - bodyTop;
    const lowerWick = bodyBot - bar.low;

    if (upperWick / span >= 0.36) {
      zones.push({
        index: idx,
        timestamp: bar.timestamp,
        direction: 'BEARISH_REJECTION',
        wickHigh: roundVal(bar.high, precision),
        wickLow: roundVal(bodyTop, precision),
        bodyBoundary: roundVal(bodyTop, precision),
        ce50: roundVal((bar.high + bodyTop) / 2, precision),
        wickRatioPct: roundVal((upperWick / span) * 100, 1),
      });
    }
    if (lowerWick / span >= 0.36) {
      zones.push({
        index: idx,
        timestamp: bar.timestamp,
        direction: 'BULLISH_REJECTION',
        wickHigh: roundVal(bodyBot, precision),
        wickLow: roundVal(bar.low, precision),
        bodyBoundary: roundVal(bodyBot, precision),
        ce50: roundVal((bar.low + bodyBot) / 2, precision),
        wickRatioPct: roundVal((lowerWick / span) * 100, 1),
      });
    }
  }

  return zones.sort((a, b) => a.index - b.index).slice(-6);
}

export function detectLiquidityPools(candles: Candle[], swings: SwingPoint[], precision = 2): LiquidityPoolCluster[] {
  if (swings.length < 2 || candles.length === 0) return [];
  const pools: LiquidityPoolCluster[] = [];
  const latestHigh = Math.max(...candles.slice(-3).map((c) => c.high));
  const latestLow = Math.min(...candles.slice(-3).map((c) => c.low));

  const clusterSwings = (items: SwingPoint[], kind: 'EQH' | 'EQL') => {
    const used = new Set<number>();
    for (let i = 0; i < items.length; i++) {
      if (used.has(i)) continue;
      const anchor = items[i];
      const tol = Math.max(anchor.price * 0.0012, 10 ** -precision * 5);
      const group = [anchor];
      for (let j = i + 1; j < items.length; j++) {
        if (!used.has(j) && Math.abs(items[j].price - anchor.price) <= tol) {
          used.add(j);
          group.push(items[j]);
        }
      }
      if (group.length >= 2) {
        const level = roundVal(group.reduce((a, b) => a + b.price, 0) / group.length, precision);
        const lastIdx = Math.max(...group.map((g) => g.index));
        const subsequentBars = candles.slice(lastIdx + 1);
        const swept =
          kind === 'EQH'
            ? subsequentBars.some((b) => b.high > level) || latestHigh > level
            : subsequentBars.some((b) => b.low < level) || latestLow < level;
        pools.push({
          kind,
          level,
          touches: group.length,
          swept,
          timestamps: group.map((g) => g.timestamp),
        });
      }
    }
  };

  clusterSwings(swings.filter((s) => s.kind === 'BSL_HIGH'), 'EQH');
  clusterSwings(swings.filter((s) => s.kind === 'SSL_LOW'), 'EQL');
  return pools.slice(-6);
}

export function detectMicroChannelState(candles: Candle[], precision = 2): MicroChannelState {
  const recent = candles.slice(-12);
  if (recent.length < 4) {
    const cur = candles[candles.length - 1]?.close ?? 0;
    return {
      direction: 'CONSOLIDATION',
      slopePct: 0,
      higherHighsCount: 0,
      higherLowsCount: 0,
      lowerHighsCount: 0,
      lowerLowsCount: 0,
      localizedMssFromExtreme: 'NONE',
      extremePrice: roundVal(cur, precision),
    };
  }

  let hh = 0;
  let hl = 0;
  let lh = 0;
  let ll = 0;
  for (let i = 1; i < recent.length; i++) {
    if (recent[i].high > recent[i - 1].high) hh++;
    else if (recent[i].high < recent[i - 1].high) lh++;
    if (recent[i].low > recent[i - 1].low) hl++;
    else if (recent[i].low < recent[i - 1].low) ll++;
  }

  const firstClose = recent[0].close || 1;
  const lastClose = recent[recent.length - 1].close;
  const slopePct = roundVal(((lastClose - firstClose) / firstClose) * 100, 3);

  const minBarIdx = recent.reduce((best, c, idx) => (c.low < recent[best].low ? idx : best), 0);
  const maxBarIdx = recent.reduce((best, c, idx) => (c.high > recent[best].high ? idx : best), 0);

  let localizedMssFromExtreme: MicroChannelState['localizedMssFromExtreme'] = 'NONE';
  let extremePrice = lastClose;

  if (minBarIdx < recent.length - 2 && slopePct > 0.03) {
    const bounceHigh = Math.max(...recent.slice(Math.max(0, minBarIdx - 2), minBarIdx + 1).map((c) => c.high));
    if (recent.slice(minBarIdx + 1).some((c) => c.close > bounceHigh)) {
      localizedMssFromExtreme = 'BULLISH';
      extremePrice = roundVal(recent[minBarIdx].low, precision);
    }
  } else if (maxBarIdx < recent.length - 2 && slopePct < -0.03) {
    const dropLow = Math.min(...recent.slice(Math.max(0, maxBarIdx - 2), maxBarIdx + 1).map((c) => c.low));
    if (recent.slice(maxBarIdx + 1).some((c) => c.close < dropLow)) {
      localizedMssFromExtreme = 'BEARISH';
      extremePrice = roundVal(recent[maxBarIdx].high, precision);
    }
  }

  const direction: MicroChannelState['direction'] =
    hh + hl >= lh + ll + 3 && slopePct > 0
      ? 'BULLISH_CHANNEL'
      : lh + ll >= hh + hl + 3 && slopePct < 0
        ? 'BEARISH_CHANNEL'
        : 'CONSOLIDATION';

  return {
    direction,
    slopePct,
    higherHighsCount: hh,
    higherLowsCount: hl,
    lowerHighsCount: lh,
    lowerLowsCount: ll,
    localizedMssFromExtreme,
    extremePrice,
  };
}

export function analyzeFullTimeframeStructure(
  candles: Candle[],
  timeframe: string,
  precision = 2,
): TimeframeIctDossier | null {
  if (!candles || candles.length < 5) return null;
  const metrics = computeMarketSnapshotMetrics(candles, precision);
  if (!metrics) return null;

  const currentCandleRaw = candles[candles.length - 1];
  const currentCandle: Candle = {
    ...currentCandleRaw,
    open: roundVal(currentCandleRaw.open, precision),
    high: roundVal(currentCandleRaw.high, precision),
    low: roundVal(currentCandleRaw.low, precision),
    close: roundVal(currentCandleRaw.close, precision),
  };

  const swings = detectSwings(candles, candles.length >= 20 ? 2 : 1);
  const sweep = detectLatestSweep(candles, swings);
  const cisd = detectCisd(candles, precision);
  const mss = sweep
    ? detectMss(candles, swings, sweep)
    : { confirmed: false, brokenLevel: null, breakIndex: null, timestamp: null };

  const bullFvgs = detectFvgs(candles, 1, 'BULLISH').filter((f) => !f.mitigated).slice(-4);
  const bearFvgs = detectFvgs(candles, 1, 'BEARISH').filter((f) => !f.mitigated).slice(-4);
  const ifvgs = detectIfvgs(candles, precision);
  const orderBlocks = detectOrderBlocks(candles, precision);
  const breakersAndUnicorns = detectBreakersAndUnicorns(candles, orderBlocks, bullFvgs, bearFvgs, precision);
  const obsidianWicks = detectObsidianWicks(candles, swings, precision);
  const liquidityPools = detectLiquidityPools(candles, swings, precision);
  const microChannel = detectMicroChannelState(candles, precision);

  let bias: TimeframeIctDossier['bias'] = 'NEUTRAL';
  if (mss.confirmed && sweep) {
    bias = sweep.expectedDirection === 'BULLISH' ? 'BULLISH' : 'BEARISH';
  } else if (cisd.confirmed && cisd.direction !== 'NEUTRAL') {
    bias = cisd.direction;
  } else if (metrics.positionInRangePct >= 55 && currentCandle.close >= currentCandle.open) {
    bias = 'BULLISH';
  } else if (metrics.positionInRangePct <= 45 && currentCandle.close <= currentCandle.open) {
    bias = 'BEARISH';
  } else {
    bias = currentCandle.close >= metrics.equilibrium50 ? 'BULLISH' : 'BEARISH';
  }

  let po3Phase: TimeframeIctDossier['po3Phase'] = 'ACCUMULATION';
  if (sweep && !mss.confirmed) {
    po3Phase = 'MANIPULATION';
  } else if (mss.confirmed && (bullFvgs.length > 0 || bearFvgs.length > 0)) {
    po3Phase =
      microChannel.localizedMssFromExtreme !== 'NONE' && microChannel.localizedMssFromExtreme !== bias
        ? 'RETRACEMENT_REPRICING'
        : 'EXPANSION_DISTRIBUTION';
  } else if (metrics.positionInRangePct <= 25 || metrics.positionInRangePct >= 75) {
    po3Phase = 'EXPANSION_DISTRIBUTION';
  } else if (microChannel.direction !== 'CONSOLIDATION') {
    po3Phase = 'RETRACEMENT_REPRICING';
  }

  const latestBullFvg = bullFvgs[bullFvgs.length - 1];
  const latestBearFvg = bearFvgs[bearFvgs.length - 1];
  const latestOb = orderBlocks.filter((o) => !o.mitigated).slice(-1)[0];
  const latestUnicorn = breakersAndUnicorns[breakersAndUnicorns.length - 1];
  const latestWick = obsidianWicks[obsidianWicks.length - 1];

  const parts = [
    `${timeframe}: OHLC(${currentCandle.open}/${currentCandle.high}/${currentCandle.low}/${currentCandle.close})`,
    `Range[${metrics.rangeLow}..${metrics.rangeHigh}] EQ50=${metrics.equilibrium50} (${metrics.zoneLabel} ${metrics.positionInRangePct}%)`,
    `Bias=${bias} PO3=${po3Phase}`,
    sweep ? `Sweep=${sweep.sweptPoolKind}@${sweep.sweptLevel}(ext=${sweep.extremePrice})` : 'Sweep=none',
    cisd.confirmed ? `CISD=${cisd.direction}@${cisd.referenceOpenLevel}` : 'CISD=pending',
    mss.confirmed ? `MSS=${mss.brokenLevel}` : 'MSS=pending',
    latestBullFvg ? `BullFVG=[${latestBullFvg.low}-${latestBullFvg.high} CE=${latestBullFvg.consequentEncroachment}]` : '',
    latestBearFvg ? `BearFVG=[${latestBearFvg.low}-${latestBearFvg.high} CE=${latestBearFvg.consequentEncroachment}]` : '',
    latestOb ? `ActiveOB(${latestOb.direction})=[${latestOb.low}-${latestOb.high} MT=${latestOb.meanThreshold50}]` : '',
    latestUnicorn ? `${latestUnicorn.kind}(${latestUnicorn.direction})=[${latestUnicorn.low}-${latestUnicorn.high}]` : '',
    ifvgs.length ? `IFVG(${ifvgs[ifvgs.length - 1].direction})=[${ifvgs[ifvgs.length - 1].low}-${ifvgs[ifvgs.length - 1].high}]` : '',
    latestWick ? `ObsidianWick(${latestWick.direction})=${latestWick.wickLow}-${latestWick.wickHigh} CE=${latestWick.ce50}` : '',
    liquidityPools.length
      ? `Pools=${liquidityPools.map((p) => `${p.kind}@${p.level}${p.swept ? '(swept)' : ''}`).join(',')}`
      : '',
    `Micro=${microChannel.direction}(slope=${microChannel.slopePct}%,locMSS=${microChannel.localizedMssFromExtreme})`,
  ].filter(Boolean);

  return {
    timeframe,
    barCount: candles.length,
    precision,
    currentCandle,
    metrics,
    bias,
    po3Phase,
    sweep,
    cisd,
    mss,
    bullishFvgs: bullFvgs,
    bearishFvgs: bearFvgs,
    ifvgs,
    orderBlocks,
    breakersAndUnicorns,
    obsidianWicks,
    liquidityPools,
    microChannel,
    summaryLine: parts.join(' | '),
  };
}



