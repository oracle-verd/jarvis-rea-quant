import { type Candle, type IctSetupAnalysis } from './ictDexter.ts';

export interface TimeMachineResult {
  ok: boolean;
  symbol: string;
  timeframe: string;
  seed: number;
  replays: number;
  barsPerPath: number;
  poolBarsCount: number;
  direction: 'BULLISH' | 'BEARISH';
  entry: number;
  stop: number;
  target: number;
  targetR: number;
  targetFirstPct: number;
  stopFirstPct: number;
  neitherPct: number;
  greenPct: number;
  averageR: number;
  medianClose: number;
  p05Close: number;
  p95Close: number;
  verdict: string;
  breakEvenNeedPct: number;
  samplePaths: number[][];
  error?: string;
}

export interface DayTraderBudgetAndRiskResult {
  ok: boolean;
  verdict: 'PASS' | 'BLOCK';
  symbol: string;
  direction: 'BULLISH' | 'BEARISH';
  accountBudgetUsd: number;
  maxLossPerTradeUsd: number;
  maxRiskPct: number;
  entry: number;
  stopLoss: number;
  takeProfit: number;
  riskPerUnit: number;
  rewardToRisk: number;
  recommendedUnits: number;
  notionalUsd: number;
  worstCaseLossUsd: number;
  limitingFactor: 'MAX_LOSS' | 'POSITION_CAP' | 'MAX_ORDER' | 'CASH_BUFFER' | 'BLOCKED';
  reasons: string[];
}

// Deterministic Mulberry32 PRNG matching seed repeatability across runs
function createSeededRng(seed: number): () => number {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function roundVal(val: number, precision: number): number {
  const f = 10 ** precision;
  return Math.round(val * f) / f;
}

function percentileSorted(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor(q * sorted.length)));
  return sorted[idx];
}

/**
 * Universal Monte Carlo Time Machine inspired directly by jakeschincariol/day-trader-skill
 * (trader-timemachine/timemachine.py): builds bar-to-prev-close OHLC ratios from the asset's own
 * recent bars, runs N seeded forward path simulations checking Stop-First before Target,
 * and computes break-even-weighted expectancy & verdict without faking odds.
 */
export function runUniversalTimeMachineSimulation(params: {
  candles: Candle[];
  symbol: string;
  timeframe: string;
  entry: number;
  stop: number;
  target: number;
  direction?: 'BULLISH' | 'BEARISH';
  replays?: number;
  barsPerPath?: number;
  seed?: number;
  precision?: number;
}): TimeMachineResult {
  const {
    candles,
    symbol,
    timeframe,
    entry,
    stop,
    target,
    replays = 2000,
    barsPerPath = 24,
    seed = 19,
    precision = 2,
  } = params;

  const inferredDir: 'BULLISH' | 'BEARISH' =
    params.direction ?? (target >= entry ? 'BULLISH' : 'BEARISH');
  const risk = Math.abs(entry - stop);
  const reward = Math.abs(target - entry);
  const targetR = risk > 0 ? roundVal(reward / risk, 2) : 0;
  const breakEvenNeedPct = targetR > 0 ? roundVal((1 / (1 + targetR)) * 100, 1) : 50;

  if (!candles || candles.length < 10 || risk <= 0 || reward <= 0) {
    return {
      ok: false,
      symbol,
      timeframe,
      seed,
      replays: 0,
      barsPerPath,
      poolBarsCount: candles?.length ?? 0,
      direction: inferredDir,
      entry,
      stop,
      target,
      targetR,
      targetFirstPct: 0,
      stopFirstPct: 0,
      neitherPct: 0,
      greenPct: 0,
      averageR: 0,
      medianClose: entry,
      p05Close: entry,
      p95Close: entry,
      verdict: 'Insufficient candle pool or invalid Entry/Stop/Target geometry.',
      breakEvenNeedPct,
      samplePaths: [],
      error: 'Need >= 10 OHLC candles and distinct Entry, Stop, Target levels.',
    };
  }

  if ((inferredDir === 'BULLISH' && (stop >= entry || target <= entry)) ||
      (inferredDir === 'BEARISH' && (stop <= entry || target >= entry))) {
    return {
      ok: false,
      symbol,
      timeframe,
      seed,
      replays: 0,
      barsPerPath,
      poolBarsCount: candles.length,
      direction: inferredDir,
      entry,
      stop,
      target,
      targetR,
      targetFirstPct: 0,
      stopFirstPct: 0,
      neitherPct: 0,
      greenPct: 0,
      averageR: 0,
      medianClose: entry,
      p05Close: entry,
      p95Close: entry,
      verdict: `Blocked: Stop (${stop}) or Target (${target}) is on the wrong side of Entry (${entry}) for ${inferredDir}.`,
      breakEvenNeedPct,
      samplePaths: [],
      error: 'Invalid stop/target orientation relative to entry.',
    };
  }

  // Build normalized bar ratios relative to previous close (identical mechanism to timemachine.py)
  const ratioPool: Array<{ o: number; h: number; l: number; c: number }> = [];
  for (let i = 1; i < candles.length; i++) {
    const prevClose = candles[i - 1].close;
    const cur = candles[i];
    if (prevClose > 0 && cur.open > 0 && cur.high > 0 && cur.low > 0 && cur.close > 0) {
      ratioPool.push({
        o: cur.open / prevClose,
        h: cur.high / prevClose,
        l: cur.low / prevClose,
        c: cur.close / prevClose,
      });
    }
  }

  if (ratioPool.length < 5) {
    return {
      ok: false,
      symbol,
      timeframe,
      seed,
      replays: 0,
      barsPerPath,
      poolBarsCount: ratioPool.length,
      direction: inferredDir,
      entry,
      stop,
      target,
      targetR,
      targetFirstPct: 0,
      stopFirstPct: 0,
      neitherPct: 0,
      greenPct: 0,
      averageR: 0,
      medianClose: entry,
      p05Close: entry,
      p95Close: entry,
      verdict: 'Insufficient valid price ratios in bar pool.',
      breakEvenNeedPct,
      samplePaths: [],
      error: 'Bar ratio pool too small.',
    };
  }

  const rng = createSeededRng(seed);
  let targetHits = 0;
  let stopHits = 0;
  let neitherHits = 0;
  let greenCount = 0;
  let totalR = 0;
  const endPrices: number[] = [];
  const samplePaths: number[][] = [];

  for (let sim = 0; sim < replays; sim++) {
    let price = entry;
    let outcome: 'target' | 'stop' | 'neither' = 'neither';
    const recordSample = sim < 20;
    const path: number[] | null = recordSample ? [roundVal(entry, precision)] : null;

    for (let step = 0; step < barsPerPath; step++) {
      const sample = ratioPool[Math.floor(rng() * ratioPool.length)];
      const barH = price * sample.h;
      const barL = price * sample.l;
      const barC = price * sample.c;
      price = barC;

      if (path) path.push(roundVal(price, precision));

      // Conservative stop-first rule (same as timemachine.py)
      if (outcome === 'neither') {
        if (inferredDir === 'BULLISH') {
          if (barL <= stop) {
            outcome = 'stop';
          } else if (barH >= target) {
            outcome = 'target';
          }
        } else {
          if (barH >= stop) {
            outcome = 'stop';
          } else if (barL <= target) {
            outcome = 'target';
          }
        }
      }
    }

    endPrices.push(price);
    if (path) samplePaths.push(path);

    if (outcome === 'target') {
      targetHits++;
      greenCount++;
      totalR += targetR;
    } else if (outcome === 'stop') {
      stopHits++;
      totalR -= 1.0;
    } else {
      neitherHits++;
      const openR = inferredDir === 'BULLISH' ? (price - entry) / risk : (entry - price) / risk;
      totalR += openR;
      if (openR > 0) greenCount++;
    }
  }

  endPrices.sort((a, b) => a - b);
  const targetFirstPct = roundVal((targetHits / replays) * 100, 1);
  const stopFirstPct = roundVal((stopHits / replays) * 100, 1);
  const neitherPct = roundVal((neitherHits / replays) * 100, 1);
  const greenPct = roundVal((greenCount / replays) * 100, 1);
  const averageR = roundVal(totalR / replays, 3);

  const decided = targetHits + stopHits;
  const resolvedWinShare = decided > 0 ? (targetHits / decided) * 100 : 50;
  const edgeGap = resolvedWinShare - breakEvenNeedPct;

  let verdict: string;
  if (decided === 0) {
    verdict = `Neither side reached in ${barsPerPath} bars (open-close bias ${greenPct}%).`;
  } else if (Math.abs(edgeGap) < 5) {
    verdict =
      Math.abs(targetR - 1.0) < 0.15
        ? `Close to a coin flip: target first ${targetFirstPct}% vs stop first ${stopFirstPct}%.`
        : `Close to break-even (${roundVal(resolvedWinShare, 1)}% resolved vs ${breakEvenNeedPct}% needed at ${targetR}R).`;
  } else if (edgeGap >= 15) {
    verdict = `Strongly toward the target: ${targetFirstPct}% target vs ${stopFirstPct}% stop (${roundVal(resolvedWinShare, 1)}% resolved vs ${breakEvenNeedPct}% break-even).`;
  } else if (edgeGap >= 5) {
    verdict = `Leans toward the target: ${targetFirstPct}% target vs ${stopFirstPct}% stop (+${roundVal(edgeGap, 1)} pts over break-even).`;
  } else if (edgeGap <= -15) {
    verdict = `Strongly toward the stop: ${stopFirstPct}% stop vs ${targetFirstPct}% target (${roundVal(resolvedWinShare, 1)}% resolved vs ${breakEvenNeedPct}% break-even).`;
  } else {
    verdict = `Leans toward the stop: ${stopFirstPct}% stop vs ${targetFirstPct}% target (${roundVal(edgeGap, 1)} pts vs break-even).`;
  }

  return {
    ok: true,
    symbol,
    timeframe,
    seed,
    replays,
    barsPerPath,
    poolBarsCount: ratioPool.length,
    direction: inferredDir,
    entry: roundVal(entry, precision),
    stop: roundVal(stop, precision),
    target: roundVal(target, precision),
    targetR,
    targetFirstPct,
    stopFirstPct,
    neitherPct,
    greenPct,
    averageR,
    medianClose: roundVal(percentileSorted(endPrices, 0.5), precision),
    p05Close: roundVal(percentileSorted(endPrices, 0.05), precision),
    p95Close: roundVal(percentileSorted(endPrices, 0.95), precision),
    verdict,
    breakEvenNeedPct,
    samplePaths,
  };
}

/**
 * Deterministic position sizer & risk firewall modeled directly on day-trader-skill
 * (trader-budget/size.py + trader-risk/check.py) adapted cleanly for stocks, FX, futures & synthetics.
 */
export function evaluateDayTraderBudgetAndRisk(params: {
  symbol: string;
  direction: 'BULLISH' | 'BEARISH';
  entry: number;
  stopLoss: number;
  takeProfit: number;
  accountBudgetUsd?: number;
  maxRiskPct?: number;
  cashBufferPct?: number;
  maxPositionPct?: number;
  minRewardRisk?: number;
  tradesToday?: number;
  maxTradesPerDay?: number;
  dailyLossUsedUsd?: number;
  maxDailyLossUsd?: number;
}): DayTraderBudgetAndRiskResult {
  const accountBudgetUsd = params.accountBudgetUsd ?? 5000;
  const maxRiskPct = Math.min(1.0, Math.max(0.1, params.maxRiskPct ?? 1.0));
  const cashBufferPct = params.cashBufferPct ?? 10;
  const maxPositionPct = params.maxPositionPct ?? 75;
  const minRewardRisk = params.minRewardRisk ?? 1.0;
  const tradesToday = params.tradesToday ?? 0;
  const maxTradesPerDay = params.maxTradesPerDay ?? 3;
  const dailyLossUsedUsd = params.dailyLossUsedUsd ?? 0;
  const maxDailyLossUsd = params.maxDailyLossUsd ?? accountBudgetUsd * 0.03;

  const maxLossPerTradeUsd = roundVal(accountBudgetUsd * (maxRiskPct / 100), 2);
  const reasons: string[] = [];

  if (!Number.isFinite(params.entry) || !Number.isFinite(params.stopLoss) || !Number.isFinite(params.takeProfit)) {
    return {
      ok: false,
      verdict: 'BLOCK',
      symbol: params.symbol,
      direction: params.direction,
      accountBudgetUsd,
      maxLossPerTradeUsd,
      maxRiskPct,
      entry: params.entry,
      stopLoss: params.stopLoss,
      takeProfit: params.takeProfit,
      riskPerUnit: 0,
      rewardToRisk: 0,
      recommendedUnits: 0,
      notionalUsd: 0,
      worstCaseLossUsd: 0,
      limitingFactor: 'BLOCKED',
      reasons: ['Entry, Stop Loss, and Take Profit must all be finite prices.'],
    };
  }

  const isBull = params.direction === 'BULLISH';
  if (isBull && params.stopLoss >= params.entry) {
    reasons.push(`Stop (${params.stopLoss}) must be below Entry (${params.entry}) for BULLISH.`);
  }
  if (!isBull && params.stopLoss <= params.entry) {
    reasons.push(`Stop (${params.stopLoss}) must be above Entry (${params.entry}) for BEARISH.`);
  }
  if (isBull && params.takeProfit <= params.entry) {
    reasons.push(`Target (${params.takeProfit}) must be above Entry (${params.entry}) for BULLISH.`);
  }
  if (!isBull && params.takeProfit >= params.entry) {
    reasons.push(`Target (${params.takeProfit}) must be below Entry (${params.entry}) for BEARISH.`);
  }

  const riskPerUnit = Math.abs(params.entry - params.stopLoss);
  const rewardPerUnit = Math.abs(params.takeProfit - params.entry);
  const rewardToRisk = riskPerUnit > 0 ? roundVal(rewardPerUnit / riskPerUnit, 2) : 0;

  if (rewardToRisk < minRewardRisk) {
    reasons.push(`Reward:Risk (${rewardToRisk}) is below min_reward_risk (${minRewardRisk}).`);
  }
  if (tradesToday >= maxTradesPerDay) {
    reasons.push(`Daily trade cap reached (${tradesToday}/${maxTradesPerDay}).`);
  }

  const maxLossUnits = riskPerUnit > 0 ? maxLossPerTradeUsd / riskPerUnit : 0;
  const posCapUnits = params.entry > 0 ? (accountBudgetUsd * (maxPositionPct / 100)) / params.entry : 0;
  const cashCapUnits = params.entry > 0 ? (accountBudgetUsd * (1 - cashBufferPct / 100)) / params.entry : 0;

  // Support fractional units/lots for high-price indices (V75, BTC, US100) and whole shares for lower-priced stocks
  const allowFractional = params.entry >= 1000 || params.symbol.includes('DERIV:') || params.symbol.includes('FX:');
  const rawUnits = Math.min(maxLossUnits, posCapUnits, cashCapUnits);
  const recommendedUnits = allowFractional ? roundVal(rawUnits, 3) : Math.floor(rawUnits);

  let limitingFactor: DayTraderBudgetAndRiskResult['limitingFactor'] = 'MAX_LOSS';
  if (posCapUnits <= maxLossUnits && posCapUnits <= cashCapUnits) limitingFactor = 'POSITION_CAP';
  else if (cashCapUnits <= maxLossUnits && cashCapUnits <= posCapUnits) limitingFactor = 'CASH_BUFFER';

  const notionalUsd = roundVal(recommendedUnits * params.entry, 2);
  const worstCaseLossUsd = roundVal(recommendedUnits * riskPerUnit, 2);

  if (recommendedUnits <= 0) {
    reasons.push(`Stop distance (${roundVal(riskPerUnit, 4)}) exceeds max risk ($${maxLossPerTradeUsd}) -> 0 units allowed.`);
    limitingFactor = 'BLOCKED';
  }
  if (dailyLossUsedUsd + worstCaseLossUsd > maxDailyLossUsd) {
    reasons.push(`Combined daily loss ($${roundVal(dailyLossUsedUsd + worstCaseLossUsd, 2)}) exceeds max_daily_loss ($${roundVal(maxDailyLossUsd, 2)}).`);
  }

  const passed = reasons.length === 0;
  if (passed) {
    reasons.push(
      `PASS: ${recommendedUnits} units ($${notionalUsd}) capped by ${limitingFactor}, max stop loss $${worstCaseLossUsd} (${maxRiskPct}% of $${accountBudgetUsd}), R:R ${rewardToRisk}:1.`,
    );
  }

  return {
    ok: true,
    verdict: passed ? 'PASS' : 'BLOCK',
    symbol: params.symbol,
    direction: params.direction,
    accountBudgetUsd,
    maxLossPerTradeUsd,
    maxRiskPct,
    entry: params.entry,
    stopLoss: params.stopLoss,
    takeProfit: params.takeProfit,
    riskPerUnit: roundVal(riskPerUnit, 4),
    rewardToRisk,
    recommendedUnits,
    notionalUsd,
    worstCaseLossUsd,
    limitingFactor: passed ? limitingFactor : 'BLOCKED',
    reasons,
  };
}

export interface QuantBracketProposal {
  direction: 'BULLISH' | 'BEARISH';
  entry: number;
  stopLoss: number;
  takeProfit: number;
  source: 'CONFIRMED_ICT_PLAN' | 'DEALING_RANGE_REFERENCE';
  label: string;
}

export function deriveQuantBracketFromSetup(params: {
  candles: Candle[];
  analysis: IctSetupAnalysis | null;
  precision?: number;
}): QuantBracketProposal | null {
  const { candles, analysis, precision = 2 } = params;
  if (analysis?.executionPlan) {
    const { entry, stopLoss, tp2Neg2_0Sd } = analysis.executionPlan;
    const direction: 'BULLISH' | 'BEARISH' =
      tp2Neg2_0Sd > entry && stopLoss < entry
        ? 'BULLISH'
        : tp2Neg2_0Sd < entry && stopLoss > entry
          ? 'BEARISH'
          : analysis.ltfBias === 'BULLISH' || analysis.verdict === 'BULLISH'
            ? 'BULLISH'
            : 'BEARISH';
    const isConfirmed = analysis.verdict === 'BULLISH' || analysis.verdict === 'BEARISH';
    return {
      direction,
      entry,
      stopLoss,
      takeProfit: tp2Neg2_0Sd,
      source: isConfirmed ? 'CONFIRMED_ICT_PLAN' : 'DEALING_RANGE_REFERENCE',
      label: isConfirmed
        ? 'Confirmed ICT 2022 + -2.0 SD Execution Plan'
        : `LTF ${direction} Sweep Bracket (Awaiting Full HTF/MSS Alignment)`,
    };
  }
  if (!candles || candles.length < 10) return null;

  const lastClose = candles[candles.length - 1].close;
  const anchorHigh = analysis?.dexterlabSd?.anchorHigh ?? Math.max(...candles.map((c) => c.high));
  const anchorLow = analysis?.dexterlabSd?.anchorLow ?? Math.min(...candles.map((c) => c.low));
  const span = Math.max(anchorHigh - anchorLow, lastClose * 0.002);
  const eq50 = analysis?.dexterlabSd?.equilibrium50 ?? (anchorHigh + anchorLow) / 2;

  const direction: 'BULLISH' | 'BEARISH' =
    analysis?.verdict === 'BULLISH'
      ? 'BULLISH'
      : analysis?.verdict === 'BEARISH'
        ? 'BEARISH'
        : lastClose >= eq50
          ? 'BEARISH'
          : 'BULLISH';

  if (direction === 'BEARISH') {
    const entry = roundVal(lastClose, precision);
    const rawStop = anchorHigh > entry ? anchorHigh : entry + span * 0.35;
    const risk = Math.max(rawStop - entry, span * 0.15);
    const stopLoss = roundVal(entry + risk, precision);
    const sdTarget = analysis?.dexterlabSd?.sdNeg2_0;
    const candidateTp = sdTarget !== undefined && sdTarget < entry ? sdTarget : entry - risk * 2.0;
    const takeProfit = roundVal(Math.min(candidateTp, entry - risk * 1.5), precision);
    return {
      direction,
      entry,
      stopLoss,
      takeProfit,
      source: 'DEALING_RANGE_REFERENCE',
      label: 'Dealing-Range Reference Bracket (Awaiting LTF MSS)',
    };
  }

  const entry = roundVal(lastClose, precision);
  const rawStop = anchorLow < entry ? anchorLow : entry - span * 0.35;
  const risk = Math.max(entry - rawStop, span * 0.15);
  const stopLoss = roundVal(entry - risk, precision);
  const sdTarget = analysis?.dexterlabSd?.sdNeg2_0;
  const candidateTp = sdTarget !== undefined && sdTarget > entry ? sdTarget : entry + risk * 2.0;
  const takeProfit = roundVal(Math.max(candidateTp, entry + risk * 1.5), precision);
  return {
    direction,
    entry,
    stopLoss,
    takeProfit,
    source: 'DEALING_RANGE_REFERENCE',
    label: 'Dealing-Range Reference Bracket (Awaiting LTF MSS)',
  };
}

