import {
  analyzeFullTimeframeStructure,
  analyzeIct2022Setup,
  type Bias,
  type Candle,
  getNyKillzoneStatus,
  isDerivSyntheticSymbol,
  isWeltradeSymbol,
  normalizeTradingViewSymbol,
  TV_SYMBOL_PRESETS,
} from './ictDexter.ts';
import {
  evaluateWeightUpdateGate,
  type FailureTag,
  type RuleWeightRecord,
  type TradeRecord,
} from './learningJournal.ts';

import { type CorrelationClusterId, getCorrelationCluster } from './quantGuards.ts';
import {
  computeAssetSpecificScannerAdjustment,
  computePerformanceMatrix,
} from './performanceMatrix.ts';

export type EquityPeriodFilter = 'SESSION' | '7D' | '30D' | '90D' | 'ALL';

export interface WatchlistAssetSpec {
  symbol: string;
  label: string;
  correlatedSymbol: string;
  assetClass: 'INDEX_FUTURES' | 'FX' | 'METALS' | 'CRYPTO' | 'DERIV_SYNTHETIC' | 'WELTRADE_SYNTHETIC' | 'CUSTOM';
  isCustomTracked?: boolean;
}

export const SCANNER_WATCHLIST: WatchlistAssetSpec[] = [
  {
    symbol: 'CAPITALCOM:US100',
    label: 'US100 / NQ',
    correlatedSymbol: 'CAPITALCOM:US500',
    assetClass: 'INDEX_FUTURES',
  },
  {
    symbol: 'CAPITALCOM:US500',
    label: 'US500 / ES',
    correlatedSymbol: 'CAPITALCOM:US100',
    assetClass: 'INDEX_FUTURES',
  },
  {
    symbol: 'FX:EURUSD',
    label: 'EURUSD',
    correlatedSymbol: 'FX:GBPUSD',
    assetClass: 'FX',
  },
  {
    symbol: 'FX:GBPUSD',
    label: 'GBPUSD',
    correlatedSymbol: 'FX:EURUSD',
    assetClass: 'FX',
  },
  {
    symbol: 'OANDA:XAUUSD',
    label: 'XAUUSD / Gold',
    correlatedSymbol: 'CAPITALCOM:DXY',
    assetClass: 'METALS',
  },
  {
    symbol: 'BINANCE:BTCUSDT',
    label: 'BTCUSDT',
    correlatedSymbol: 'BINANCE:ETHUSDT',
    assetClass: 'CRYPTO',
  },
  {
    symbol: 'CAPITALCOM:DXY',
    label: 'DXY Dollar',
    correlatedSymbol: 'FX:EURUSD',
    assetClass: 'FX',
  },
  {
    symbol: 'DERIV:VOLATILITY_75_INDEX',
    label: 'Deriv V75',
    correlatedSymbol: 'DERIV:VOLATILITY_100_INDEX',
    assetClass: 'DERIV_SYNTHETIC',
  },
];

export type SmtDivergenceStatus =
  | 'CONFIRMED_BULLISH_SMT'
  | 'CONFIRMED_BEARISH_SMT'
  | 'SYMMETRICAL'
  | 'UNAVAILABLE';

export interface ScannerAssetSnapshot {
  symbol: string;
  label: string;
  assetClass: WatchlistAssetSpec['assetClass'];
  correlatedSymbol: string;
  timeframe: string;
  source: 'yahoo' | 'binance' | 'tradingview' | 'deriv' | 'weltrade' | 'unavailable';
  precision: number;
  lastPrice: number | null;
  changePct: number;
  score: number;
  bias: Bias;
  po3Phase: string;
  sweepStatus: 'BSL_SWEPT' | 'SSL_SWEPT' | 'NONE';
  sweptLevel: number | null;
  fvgOteProximityPct: number | null;
  poiZone: string;
  smtStatus: SmtDivergenceStatus;
  smtDetail: string;
  entry: number | null;
  stopLoss: number | null;
  tp1: number | null;
  tp2: number | null;
  rrTp2: number | null;
  setupReady: boolean;
  killzone: string;
  scannedAtUtc: string;
  correlationCluster?: CorrelationClusterId;
  isCustomTracked?: boolean;
  matrixWeightApplied?: {
    delta: number;
    recommendedSd: string;
    rationale: string;
  };
  error?: string;
}

export interface BacktestConfig {
  symbol: string;
  timeframe: string;
  accountCapital: number;
  riskPct: number;
  minConfluence: number;
  moveSlToBeAtTp1: boolean;
  killzoneFilter: 'ALL' | 'KILLZONES_ONLY';
  sdTargetLevel: '-1.0' | '-2.0' | '-2.5';
  spreadBps?: number;
  slippageBps?: number;
  partialExitAtTp1Pct?: number;
  ruleWeights?: RuleWeightRecord[];
}

export interface BacktestTrade {
  id: string;
  symbol: string;
  timeframe: string;
  direction: 'BULLISH' | 'BEARISH';
  killzone: string;
  signalBarIndex: number;
  entryBarIndex: number;
  exitBarIndex: number;
  entryTimestamp: string;
  exitTimestamp: string;
  entryEpochMs: number;
  exitEpochMs: number;
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  tp1Level: number;
  actualExit: number;
  beTriggered: boolean;
  partialTp1Taken?: boolean;
  frictionR?: number;
  outcome: 'WIN' | 'LOSS' | 'BREAKEVEN';
  rMultiple: number;
  pnlUsd: number;
  confluenceScore: number;
  maxFavorableR: number;
  failureTags: FailureTag[];
  rationale: string;
}

export interface EquityPoint {
  timestamp: string;
  epochMs: number;
  equityUsd: number;
  cumulativeR: number;
  drawdownPct: number;
}

export interface BacktestMetrics {
  totalTrades: number;
  wins: number;
  losses: number;
  breakevens: number;
  winRatePct: number;
  expectancyR: number;
  profitFactor: number;
  netProfitUsd: number;
  netReturnPct: number;
  maxDrawdownPct: number;
  avgWinR: number;
  avgLossR: number;
  endingEquityUsd: number;
  totalFrictionR?: number;
}

export interface BacktestResult {
  ok: boolean;
  config: BacktestConfig;
  barsAnalyzed: number;
  precision: number;
  firstBarTimestamp: string;
  lastBarTimestamp: string;
  metrics: BacktestMetrics;
  equityCurve: EquityPoint[];
  trades: BacktestTrade[];
  killzoneBreakdown: Array<{
    killzone: string;
    trades: number;
    winRatePct: number;
    netR: number;
  }>;
  failureBreakdown: Partial<Record<FailureTag, number>>;
}

export interface TrainingEpochCandidateScore {
  minConfluence: number;
  moveSlToBeAtTp1: boolean;
  sdTargetLevel: '-1.0' | '-2.0' | '-2.5';
  killzoneFilter: 'ALL' | 'KILLZONES_ONLY';
  partialExitAtTp1Pct?: number;
  trainTrades: number;
  trainExpectancyR: number;
  oosTrades: number;
  oosWinRatePct: number;
  oosExpectancyR: number;
  oosProfitFactor: number;
  oosNetReturnPct: number;
  oosMaxDrawdownPct: number;
}

export interface SelfTrainingEpochReport {
  epochId: string;
  createdAtUtc: string;
  assetsEvaluated: Array<{ symbol: string; timeframe: string; barsCount: number }>;
  totalBarsProcessed: number;
  bestPolicy: TrainingEpochCandidateScore;
  candidatesTested: number;
  oosEquityCurve: EquityPoint[];
  oosTradesSample: BacktestTrade[];
  proposedRuleUpdates: RuleWeightRecord[];
  failureInsights: string[];
  bossSummary: string;
}

function roundVal(value: number, precision = 2): number {
  const factor = 10 ** precision;
  return Math.round(value * factor) / factor;
}

function inferAssetPrecision(symbol: string, samplePrice?: number): number {
  const upper = symbol.toUpperCase();
  if (upper.includes('JPY')) return 3;
  if (upper.startsWith('FX:') || upper.includes('EURUSD') || upper.includes('GBPUSD')) return 5;
  if (samplePrice !== undefined && samplePrice < 10) return 4;
  return 2;
}

function isInverseCorrelation(primarySymbol: string, correlatedSymbol: string): boolean {
  const p = normalizeTradingViewSymbol(primarySymbol);
  const c = normalizeTradingViewSymbol(correlatedSymbol);
  const pIsUsd = p.includes('DXY');
  const cIsUsd = c.includes('DXY');
  return pIsUsd !== cIsUsd;
}

export function detectRealSmtDivergence(
  primaryCandles: Candle[],
  correlatedCandles: Candle[] | null | undefined,
  primarySymbol: string,
  correlatedSymbol: string,
): { status: SmtDivergenceStatus; detail: string } {
  if (!correlatedCandles || correlatedCandles.length < 16 || primaryCandles.length < 16) {
    return {
      status: 'UNAVAILABLE',
      detail: `Correlated feed (${correlatedSymbol}) unavailable for real SMT comparison.`,
    };
  }

  const pPrev = primaryCandles.slice(-24, -8);
  const pCur = primaryCandles.slice(-8);
  const cPrev = correlatedCandles.slice(-24, -8);
  const cCur = correlatedCandles.slice(-8);

  const pPrevHigh = Math.max(...pPrev.map((x) => x.high));
  const pCurHigh = Math.max(...pCur.map((x) => x.high));
  const pPrevLow = Math.min(...pPrev.map((x) => x.low));
  const pCurLow = Math.min(...pCur.map((x) => x.low));

  const cPrevHigh = Math.max(...cPrev.map((x) => x.high));
  const cCurHigh = Math.max(...cCur.map((x) => x.high));
  const cPrevLow = Math.min(...cPrev.map((x) => x.low));
  const cCurLow = Math.min(...cCur.map((x) => x.low));

  const inverse = isInverseCorrelation(primarySymbol, correlatedSymbol);

  if (!inverse) {
    // Positive correlation (US100 vs US500, EURUSD vs GBPUSD)
    const pSweptHigh = pCurHigh > pPrevHigh;
    const cSweptHigh = cCurHigh > cPrevHigh;
    if (pSweptHigh !== cSweptHigh) {
      return {
        status: 'CONFIRMED_BEARISH_SMT',
        detail: pSweptHigh
          ? `${primarySymbol} took HH (${pCurHigh}) while ${correlatedSymbol} failed to confirm HH.`
          : `${correlatedSymbol} took HH while ${primarySymbol} held LH (distribution SMT).`,
      };
    }

    const pSweptLow = pCurLow < pPrevLow;
    const cSweptLow = cCurLow < cPrevLow;
    if (pSweptLow !== cSweptLow) {
      return {
        status: 'CONFIRMED_BULLISH_SMT',
        detail: pSweptLow
          ? `${primarySymbol} swept LL (${pCurLow}) while ${correlatedSymbol} protected HL.`
          : `${correlatedSymbol} swept LL while ${primarySymbol} protected HL (accumulation SMT).`,
      };
    }
  } else {
    // Inverse correlation (e.g. XAUUSD or EURUSD vs DXY)
    const pSweptLow = pCurLow < pPrevLow;
    const cSweptHigh = cCurHigh > cPrevHigh;
    if (pSweptLow !== cSweptHigh) {
      return {
        status: 'CONFIRMED_BULLISH_SMT',
        detail: `Inverse SMT divergence detected between ${primarySymbol} low (${pCurLow}) and ${correlatedSymbol} high (${cCurHigh}).`,
      };
    }
    const pSweptHigh = pCurHigh > pPrevHigh;
    const cSweptLow = cCurLow < cPrevLow;
    if (pSweptHigh !== cSweptLow) {
      return {
        status: 'CONFIRMED_BEARISH_SMT',
        detail: `Inverse bearish SMT divergence detected between ${primarySymbol} high (${pCurHigh}) and ${correlatedSymbol} low (${cCurLow}).`,
      };
    }
  }

  return {
    status: 'SYMMETRICAL',
    detail: `${primarySymbol} and ${correlatedSymbol} swung highs/lows symmetrically.`,
  };
}

export function scoreScannerAsset(params: {
  spec: WatchlistAssetSpec;
  timeframe: string;
  source: ScannerAssetSnapshot['source'];
  primaryCandles: Candle[];
  correlatedCandles?: Candle[] | null;
  ruleWeights?: RuleWeightRecord[];
  trades?: TradeRecord[];
  error?: string;
}): ScannerAssetSnapshot {
  const nowIso = new Date().toISOString();
  const ny = getNyKillzoneStatus();
  const { spec, timeframe, source, primaryCandles, correlatedCandles, ruleWeights, trades, error } = params;

  if (!primaryCandles || primaryCandles.length < 10) {
    return {
      symbol: spec.symbol,
      label: spec.label,
      assetClass: spec.assetClass,
      correlatedSymbol: spec.correlatedSymbol,
      timeframe,
      source: 'unavailable',
      precision: inferAssetPrecision(spec.symbol),
      lastPrice: null,
      changePct: 0,
      score: 0,
      bias: 'NO_TRADE_WAIT',
      po3Phase: 'UNAVAILABLE',
      sweepStatus: 'NONE',
      sweptLevel: null,
      fvgOteProximityPct: null,
      poiZone: 'Feed unavailable',
      smtStatus: 'UNAVAILABLE',
      smtDetail: error ?? 'Insufficient live OHLCV candles.',
      entry: null,
      stopLoss: null,
      tp1: null,
      tp2: null,
      rrTp2: null,
      setupReady: false,
      killzone: ny.killzone,
      scannedAtUtc: nowIso,
      correlationCluster: getCorrelationCluster(spec.symbol),
      isCustomTracked: spec.isCustomTracked,
      error,
    };
  }

  const lastPrice = primaryCandles[primaryCandles.length - 1].close;
  const precision = inferAssetPrecision(spec.symbol, lastPrice);
  const dossier = analyzeFullTimeframeStructure(primaryCandles, timeframe, precision);
  if (!dossier) {
    return {
      symbol: spec.symbol,
      label: spec.label,
      assetClass: spec.assetClass,
      correlatedSymbol: spec.correlatedSymbol,
      timeframe,
      source: 'unavailable',
      precision,
      lastPrice: roundVal(lastPrice, precision),
      changePct: 0,
      score: 0,
      bias: 'NO_TRADE_WAIT',
      po3Phase: 'UNAVAILABLE',
      sweepStatus: 'NONE',
      sweptLevel: null,
      fvgOteProximityPct: null,
      poiZone: 'Insufficient structural dossier',
      smtStatus: 'UNAVAILABLE',
      smtDetail: error ?? 'Could not parse structural PD arrays.',
      entry: null,
      stopLoss: null,
      tp1: null,
      tp2: null,
      rrTp2: null,
      setupReady: false,
      killzone: ny.killzone,
      scannedAtUtc: nowIso,
      correlationCluster: getCorrelationCluster(spec.symbol),
      isCustomTracked: spec.isCustomTracked,
      error,
    };
  }
  const htfGuess: Bias = dossier.bias === 'NEUTRAL' ? 'NO_TRADE_WAIT' : dossier.bias;
  const setup = analyzeIct2022Setup({
    candles: primaryCandles,
    symbol: spec.symbol,
    timeframe,
    sessionKillzone: ny.killzone,
    htfBias: htfGuess === 'NO_TRADE_WAIT' ? (dossier.sweep?.expectedDirection ?? 'BULLISH') : htfGuess,
    precision,
  });

  const smt = detectRealSmtDivergence(
    primaryCandles,
    correlatedCandles,
    spec.symbol,
    spec.correlatedSymbol,
  );

  let score = 0;
  if (dossier.sweep) score += 2;
  if (setup.ictStages.displacement) score += 2;
  if (dossier.mss.confirmed || dossier.cisd.confirmed) score += 2;

  const activeFvg =
    dossier.bias === 'BEARISH'
      ? dossier.bearishFvgs.find((f) => !f.mitigated) ?? dossier.bearishFvgs[dossier.bearishFvgs.length - 1]
      : dossier.bullishFvgs.find((f) => !f.mitigated) ?? dossier.bullishFvgs[dossier.bullishFvgs.length - 1];

  let fvgOteProximityPct: number | null = null;
  let poiZone = 'No clean unmitigated FVG/OB';

  if (activeFvg) {
    fvgOteProximityPct = roundVal((Math.abs(lastPrice - activeFvg.consequentEncroachment) / Math.max(lastPrice, 1e-9)) * 100, 3);
    poiZone = `${activeFvg.direction} FVG C.E. ${activeFvg.consequentEncroachment.toFixed(precision)}`;
    score += fvgOteProximityPct <= 0.6 ? 2 : 1;
  } else if (setup.dexterlabSd) {
    fvgOteProximityPct = roundVal((Math.abs(lastPrice - setup.dexterlabSd.ote705) / Math.max(lastPrice, 1e-9)) * 100, 3);
    poiZone = `OTE 0.705 @ ${setup.dexterlabSd.ote705.toFixed(precision)}`;
    score += fvgOteProximityPct <= 0.6 ? 1.5 : 0.5;
  }

  const smtAligned =
    (dossier.bias === 'BULLISH' && smt.status === 'CONFIRMED_BULLISH_SMT') ||
    (dossier.bias === 'BEARISH' && smt.status === 'CONFIRMED_BEARISH_SMT');
  if (smtAligned || (setup.executionPlan && setup.executionPlan.rrTp2 >= 2.0)) {
    score += 1;
  }

  if (ny.isActiveWindow || isDerivSyntheticSymbol(spec.symbol) || isWeltradeSymbol(spec.symbol)) {
    score += 1;
  }

  // Modulate slightly by validated applied journal weights
  const appliedWeights = (ruleWeights ?? []).filter((w) => w.status === 'APPLIED');
  if (appliedWeights.length > 0 && ny.killzone.includes('NY AM')) {
    const nyWeight = appliedWeights.find((w) => w.ruleKey.includes('ny_am'));
    if (nyWeight && nyWeight.weight > 1.05 && score >= 6) {
      score += 0.5;
    }
  }

  // Per-Asset x Per-Killzone empirical matrix feedback
  let matrixWeightApplied: ScannerAssetSnapshot['matrixWeightApplied'];
  if (trades && trades.length >= 3) {
    const matrix = computePerformanceMatrix(trades);
    const adj = computeAssetSpecificScannerAdjustment({
      matrix,
      symbol: spec.symbol,
      killzone: ny.killzone,
    });
    if (adj.delta !== 0 && adj.rationale) {
      score += adj.delta;
      matrixWeightApplied = {
        delta: adj.delta,
        recommendedSd: adj.recommendedSd,
        rationale: adj.rationale,
      };
    }
  }

  const finalScore = Math.max(0, Math.min(10, roundVal(score, 1)));
  const setupReady =
    finalScore >= 7 &&
    setup.verdict !== 'NO_TRADE_WAIT' &&
    setup.executionPlan !== null &&
    (setup.executionPlan.rrTp2 >= 1.5);

  return {
    symbol: spec.symbol,
    label: spec.label,
    assetClass: spec.assetClass,
    correlatedSymbol: spec.correlatedSymbol,
    timeframe,
    source,
    precision,
    lastPrice: roundVal(lastPrice, precision),
    changePct: dossier.metrics.changePct,
    score: finalScore,
    bias: setup.verdict !== 'NO_TRADE_WAIT' ? setup.verdict : htfGuess,
    po3Phase: dossier.po3Phase,
    sweepStatus:
      dossier.sweep?.sweptPoolKind === 'BSL'
        ? 'BSL_SWEPT'
        : dossier.sweep?.sweptPoolKind === 'SSL'
          ? 'SSL_SWEPT'
          : 'NONE',
    sweptLevel: dossier.sweep ? roundVal(dossier.sweep.sweptLevel, precision) : null,
    fvgOteProximityPct,
    poiZone,
    smtStatus: smt.status,
    smtDetail: smt.detail,
    entry: setup.executionPlan?.entry ?? null,
    stopLoss: setup.executionPlan?.stopLoss ?? null,
    tp1: setup.executionPlan?.tp1Neg1_0Sd ?? null,
    tp2: setup.executionPlan?.tp2Neg2_0Sd ?? null,
    rrTp2: setup.executionPlan?.rrTp2 ?? null,
    setupReady,
    killzone: ny.killzone,
    scannedAtUtc: nowIso,
    correlationCluster: getCorrelationCluster(spec.symbol),
    isCustomTracked: spec.isCustomTracked,
    ...(matrixWeightApplied ? { matrixWeightApplied } : {}),
  };
}

function deriveCausalBiasFromHistory(slice: Candle[]): 'BULLISH' | 'BEARISH' {
  if (slice.length < 10) return 'BULLISH';
  const high = Math.max(...slice.map((c) => c.high));
  const low = Math.min(...slice.map((c) => c.low));
  const mid = (high + low) / 2;
  const recent = slice.slice(-5);
  const last = recent[recent.length - 1].close;
  const first = slice[0].open;
  if (last < mid && last < first) return 'BEARISH';
  if (last > mid && last > first) return 'BULLISH';
  return last >= mid ? 'BULLISH' : 'BEARISH';
}

export function runWalkForwardBacktest(config: BacktestConfig, candles: Candle[]): BacktestResult {
  const safeRiskPct = Math.max(0.1, Math.min(1.0, config.riskPct || 1.0));
  const safeCapital = Math.max(100, config.accountCapital || 100000);
  const spreadBps = Math.max(0, Math.min(50, Number(config.spreadBps ?? 0)));
  const slippageBps = Math.max(0, Math.min(50, Number(config.slippageBps ?? 0)));
  const partialTp1Fraction =
    config.sdTargetLevel === '-1.0'
      ? 0
      : Math.max(0, Math.min(0.8, (Number(config.partialExitAtTp1Pct ?? 0) || 0) / 100));
  const symbol = normalizeTradingViewSymbol(config.symbol);
  const precision = inferAssetPrecision(symbol, candles[candles.length - 1]?.close);
  const isSynthetic = isDerivSyntheticSymbol(symbol) || isWeltradeSymbol(symbol);

  if (candles.length < 30) {
    return {
      ok: false,
      config: { ...config, symbol, riskPct: safeRiskPct, accountCapital: safeCapital },
      barsAnalyzed: candles.length,
      precision,
      firstBarTimestamp: candles[0]?.timestamp ?? 'n/a',
      lastBarTimestamp: candles[candles.length - 1]?.timestamp ?? 'n/a',
      metrics: {
        totalTrades: 0,
        wins: 0,
        losses: 0,
        breakevens: 0,
        winRatePct: 0,
        expectancyR: 0,
        profitFactor: 0,
        netProfitUsd: 0,
        netReturnPct: 0,
        maxDrawdownPct: 0,
        avgWinR: 0,
        avgLossR: 0,
        endingEquityUsd: safeCapital,
      },
      equityCurve: [],
      trades: [],
      killzoneBreakdown: [],
      failureBreakdown: {},
    };
  }

  let equity = safeCapital;
  let peakEquity = safeCapital;
  let maxDdPct = 0;
  let cumulativeR = 0;

  const startEpoch = candles[0].epochMs ?? Date.now() - candles.length * 300_000;
  const equityCurve: EquityPoint[] = [
    {
      timestamp: candles[0].timestamp,
      epochMs: startEpoch,
      equityUsd: roundVal(equity, 2),
      cumulativeR: 0,
      drawdownPct: 0,
    },
  ];

  const trades: BacktestTrade[] = [];
  const lookbackWindow = 42;
  let i = 26;

  while (i < candles.length - 3) {
    const windowSlice = candles.slice(Math.max(0, i - lookbackWindow), i + 1);
    const bar = candles[i];
    const barEpoch = bar.epochMs ?? startEpoch + i * 300_000;
    const nyState = getNyKillzoneStatus(new Date(barEpoch));

    if (config.killzoneFilter === 'KILLZONES_ONLY' && !isSynthetic && !nyState.isActiveWindow) {
      i += 1;
      continue;
    }

    const htfBias = deriveCausalBiasFromHistory(windowSlice);
    const setup = analyzeIct2022Setup({
      candles: windowSlice,
      symbol,
      timeframe: config.timeframe,
      sessionKillzone: nyState.killzone,
      htfBias,
      precision,
    });

    if (
      setup.verdict === 'NO_TRADE_WAIT' ||
      !setup.executionPlan ||
      setup.confluenceScore < config.minConfluence
    ) {
      i += 1;
      continue;
    }

    const plan = setup.executionPlan;
    const targetPrice =
      config.sdTargetLevel === '-1.0'
        ? plan.tp1Neg1_0Sd
        : config.sdTargetLevel === '-2.5'
          ? plan.tp2ExtNeg2_5Sd
          : plan.tp2Neg2_0Sd;

    const riskPerUnit = Math.abs(plan.entry - plan.stopLoss);
    if (riskPerUnit <= 0) {
      i += 1;
      continue;
    }

    // Require real OHLC entry touch within next 5 bars (strictly causal)
    let entryIdx = -1;
    for (let f = i + 1; f <= Math.min(candles.length - 2, i + 5); f++) {
      const fb = candles[f];
      if (fb.low <= plan.entry && fb.high >= plan.entry) {
        entryIdx = f;
        break;
      }
    }

    if (entryIdx === -1) {
      i += 1;
      continue;
    }

    let effectiveSl = plan.stopLoss;
    let beTriggered = false;
    let partialTp1Taken = false;
    let lockedTp1R = 0;
    let maxFavorableR = 0;
    let exitIdx = candles.length - 1;
    let actualExit = candles[candles.length - 1].close;
    let rMultiple = 0;
    let outcome: BacktestTrade['outcome'] = 'BREAKEVEN';

    const totalFrictionPrice = plan.entry * ((spreadBps + slippageBps) / 10_000);
    const frictionR = roundVal(totalFrictionPrice / riskPerUnit, 3);
    const tp1R = Math.max(0, (setup.verdict === 'BULLISH' ? plan.tp1Neg1_0Sd - plan.entry : plan.entry - plan.tp1Neg1_0Sd) / riskPerUnit);

    for (let j = entryIdx + 1; j < candles.length; j++) {
      const future = candles[j];
      const favR =
        setup.verdict === 'BULLISH'
          ? (future.high - plan.entry) / riskPerUnit
          : (plan.entry - future.low) / riskPerUnit;
      if (favR > maxFavorableR) maxFavorableR = favR;

      // Conservative stop-first fill ordering
      if (setup.verdict === 'BULLISH') {
        if (future.low <= effectiveSl) {
          exitIdx = j;
          actualExit = effectiveSl;
          const remainFrac = partialTp1Taken ? 1 - partialTp1Fraction : 1;
          const remainR = beTriggered ? 0 : -1.0;
          rMultiple = roundVal(lockedTp1R + remainFrac * remainR - frictionR, 2);
          outcome = rMultiple > 0.05 ? 'WIN' : rMultiple < -0.05 ? 'LOSS' : 'BREAKEVEN';
          break;
        }
        if (future.high >= plan.tp1Neg1_0Sd) {
          if (partialTp1Fraction > 0 && !partialTp1Taken) {
            partialTp1Taken = true;
            lockedTp1R = partialTp1Fraction * tp1R;
          }
          if (config.moveSlToBeAtTp1 && !beTriggered) {
            beTriggered = true;
            effectiveSl = plan.entry;
          }
        }
        if (future.high >= targetPrice) {
          exitIdx = j;
          actualExit = targetPrice;
          const remainFrac = partialTp1Taken ? 1 - partialTp1Fraction : 1;
          const runnerR = (targetPrice - plan.entry) / riskPerUnit;
          rMultiple = roundVal(lockedTp1R + remainFrac * runnerR - frictionR, 2);
          outcome = rMultiple > 0.05 ? 'WIN' : rMultiple < -0.05 ? 'LOSS' : 'BREAKEVEN';
          break;
        }
      } else {
        if (future.high >= effectiveSl) {
          exitIdx = j;
          actualExit = effectiveSl;
          const remainFrac = partialTp1Taken ? 1 - partialTp1Fraction : 1;
          const remainR = beTriggered ? 0 : -1.0;
          rMultiple = roundVal(lockedTp1R + remainFrac * remainR - frictionR, 2);
          outcome = rMultiple > 0.05 ? 'WIN' : rMultiple < -0.05 ? 'LOSS' : 'BREAKEVEN';
          break;
        }
        if (future.low <= plan.tp1Neg1_0Sd) {
          if (partialTp1Fraction > 0 && !partialTp1Taken) {
            partialTp1Taken = true;
            lockedTp1R = partialTp1Fraction * tp1R;
          }
          if (config.moveSlToBeAtTp1 && !beTriggered) {
            beTriggered = true;
            effectiveSl = plan.entry;
          }
        }
        if (future.low <= targetPrice) {
          exitIdx = j;
          actualExit = targetPrice;
          const remainFrac = partialTp1Taken ? 1 - partialTp1Fraction : 1;
          const runnerR = (plan.entry - targetPrice) / riskPerUnit;
          rMultiple = roundVal(lockedTp1R + remainFrac * runnerR - frictionR, 2);
          outcome = rMultiple > 0.05 ? 'WIN' : rMultiple < -0.05 ? 'LOSS' : 'BREAKEVEN';
          break;
        }
      }

      // Close at end of data window if still open
      if (j === candles.length - 1) {
        exitIdx = j;
        actualExit = future.close;
        const remainFrac = partialTp1Taken ? 1 - partialTp1Fraction : 1;
        const openR =
          setup.verdict === 'BULLISH'
            ? (future.close - plan.entry) / riskPerUnit
            : (plan.entry - future.close) / riskPerUnit;
        rMultiple = roundVal(lockedTp1R + remainFrac * openR - frictionR, 2);
        outcome = rMultiple > 0.05 ? 'WIN' : rMultiple < -0.05 ? 'LOSS' : 'BREAKEVEN';
      }
    }

    const riskDollars = equity * (safeRiskPct / 100);
    const pnlUsd = roundVal(riskDollars * rMultiple, 2);
    equity = Math.max(0, roundVal(equity + pnlUsd, 2));
    cumulativeR = roundVal(cumulativeR + rMultiple, 2);
    if (equity > peakEquity) peakEquity = equity;
    const ddPct = peakEquity > 0 ? roundVal(((peakEquity - equity) / peakEquity) * 100, 2) : 0;
    if (ddPct > maxDdPct) maxDdPct = ddPct;

    const exitBar = candles[exitIdx];
    const exitEpoch = exitBar.epochMs ?? startEpoch + exitIdx * 300_000;
    const entryBar = candles[entryIdx];
    const entryEpoch = entryBar.epochMs ?? startEpoch + entryIdx * 300_000;

    const failureTags: FailureTag[] = [];
    if (outcome === 'LOSS') {
      if (!setup.ictStages.displacement) failureTags.push('WEAK_DISPLACEMENT');
      if (maxFavorableR >= 0.8) failureTags.push('SD_PROJECTION_MISANCHORED');
      if (setup.htfBias !== setup.ltfBias) failureTags.push('COUNTER_HTF_BIAS');
    }

    trades.push({
      id: `bt-${trades.length + 1}-${entryIdx}`,
      symbol,
      timeframe: config.timeframe,
      direction: setup.verdict,
      killzone: nyState.killzone,
      signalBarIndex: i,
      entryBarIndex: entryIdx,
      exitBarIndex: exitIdx,
      entryTimestamp: entryBar.timestamp,
      exitTimestamp: exitBar.timestamp,
      entryEpochMs: entryEpoch,
      exitEpochMs: exitEpoch,
      entryPrice: roundVal(plan.entry, precision),
      stopLoss: roundVal(plan.stopLoss, precision),
      takeProfit: roundVal(targetPrice, precision),
      tp1Level: roundVal(plan.tp1Neg1_0Sd, precision),
      actualExit: roundVal(actualExit, precision),
      beTriggered,
      partialTp1Taken,
      frictionR,
      outcome,
      rMultiple,
      pnlUsd,
      confluenceScore: setup.confluenceScore,
      maxFavorableR: roundVal(maxFavorableR, 2),
      failureTags,
      rationale: `${setup.verdict} ${setup.sweep?.sweptPoolKind ?? ''} sweep -> MSS @ ${setup.mss.brokenLevel ?? 'n/a'} -> FVG C.E. (${setup.confluenceScore}/10)`,
    });

    equityCurve.push({
      timestamp: exitBar.timestamp,
      epochMs: exitEpoch,
      equityUsd: equity,
      cumulativeR,
      drawdownPct: ddPct,
    });

    i = exitIdx + 1;
  }

  const wins = trades.filter((t) => t.outcome === 'WIN').length;
  const losses = trades.filter((t) => t.outcome === 'LOSS').length;
  const breakevens = trades.filter((t) => t.outcome === 'BREAKEVEN').length;
  const totalTrades = trades.length;
  const grossProfitR = trades.filter((t) => t.rMultiple > 0).reduce((a, b) => a + b.rMultiple, 0);
  const grossLossR = Math.abs(trades.filter((t) => t.rMultiple < 0).reduce((a, b) => a + b.rMultiple, 0));
  const profitFactor =
    grossLossR > 0 ? roundVal(grossProfitR / grossLossR, 2) : grossProfitR > 0 ? 9.99 : 0;

  const kzMap = new Map<string, { trades: number; wins: number; netR: number }>();
  const failureBreakdown: Partial<Record<FailureTag, number>> = {};

  for (const t of trades) {
    const cur = kzMap.get(t.killzone) ?? { trades: 0, wins: 0, netR: 0 };
    cur.trades += 1;
    if (t.outcome === 'WIN') cur.wins += 1;
    cur.netR = roundVal(cur.netR + t.rMultiple, 2);
    kzMap.set(t.killzone, cur);
    for (const tag of t.failureTags) {
      failureBreakdown[tag] = (failureBreakdown[tag] ?? 0) + 1;
    }
  }

  const killzoneBreakdown = Array.from(kzMap.entries()).map(([killzone, v]) => ({
    killzone,
    trades: v.trades,
    winRatePct: v.trades > 0 ? roundVal((v.wins / v.trades) * 100, 1) : 0,
    netR: v.netR,
  }));

  const netProfitUsd = roundVal(equity - safeCapital, 2);

  return {
    ok: true,
    config: { ...config, symbol, riskPct: safeRiskPct, accountCapital: safeCapital },
    barsAnalyzed: candles.length,
    precision,
    firstBarTimestamp: candles[0].timestamp,
    lastBarTimestamp: candles[candles.length - 1].timestamp,
    metrics: {
      totalTrades,
      wins,
      losses,
      breakevens,
      winRatePct: totalTrades > 0 ? roundVal((wins / totalTrades) * 100, 1) : 0,
      expectancyR: totalTrades > 0 ? roundVal(cumulativeR / totalTrades, 2) : 0,
      profitFactor,
      netProfitUsd,
      netReturnPct: roundVal((netProfitUsd / safeCapital) * 100, 2),
      maxDrawdownPct: roundVal(maxDdPct, 2),
      avgWinR: wins > 0 ? roundVal(grossProfitR / wins, 2) : 0,
      avgLossR: losses > 0 ? roundVal(-grossLossR / losses, 2) : 0,
      endingEquityUsd: equity,
      totalFrictionR: roundVal(trades.reduce((sum, t) => sum + (t.frictionR ?? 0), 0), 2),
    },
    equityCurve,
    trades,
    killzoneBreakdown,
    failureBreakdown,
  };
}

export function runSelfTrainingEpoch(params: {
  datasets: Array<{ symbol: string; timeframe: string; candles: Candle[] }>;
  currentWeights: RuleWeightRecord[];
  accountCapital?: number;
  riskPct?: number;
  spreadBps?: number;
  slippageBps?: number;
}): SelfTrainingEpochReport {
  const safeCapital = Math.max(1000, params.accountCapital ?? 100_000);
  const safeRiskPct = Math.max(0.1, Math.min(1.0, params.riskPct ?? 1.0));
  const spreadBps = params.spreadBps ?? 1.5;
  const slippageBps = params.slippageBps ?? 1.0;
  const validDatasets = params.datasets.filter((d) => d.candles.length >= 60);

  const policyGrid: Array<{
    minConfluence: number;
    moveSlToBeAtTp1: boolean;
    sdTargetLevel: '-1.0' | '-2.0';
    killzoneFilter: 'ALL' | 'KILLZONES_ONLY';
    partialExitAtTp1Pct: number;
  }> = [];

  for (const minConfluence of [6, 7, 8]) {
    for (const moveSlToBeAtTp1 of [true, false]) {
      for (const sdTargetLevel of ['-1.0', '-2.0'] as const) {
        for (const partialExitAtTp1Pct of sdTargetLevel === '-2.0' ? [0, 50] : [0]) {
          policyGrid.push({
            minConfluence,
            moveSlToBeAtTp1,
            sdTargetLevel,
            killzoneFilter: 'ALL',
            partialExitAtTp1Pct,
          });
        }
      }
    }
  }

  let bestPolicy: TrainingEpochCandidateScore | null = null;
  let bestOosCurve: EquityPoint[] = [];
  let bestOosTrades: BacktestTrade[] = [];

  for (const policy of policyGrid) {
    let trainTrades = 0;
    let trainTotalR = 0;
    let oosTrades = 0;
    let oosWins = 0;
    let oosTotalR = 0;
    let oosGrossPos = 0;
    let oosGrossNeg = 0;
    let oosMaxDd = 0;
    const oosAllTrades: BacktestTrade[] = [];

    for (const ds of validDatasets) {
      const splitIdx = Math.floor(ds.candles.length * 0.65);
      const trainSlice = ds.candles.slice(0, splitIdx);
      const oosSlice = ds.candles.slice(Math.max(0, splitIdx - 25));

      const trainRes = runWalkForwardBacktest(
        {
          symbol: ds.symbol,
          timeframe: ds.timeframe,
          accountCapital: safeCapital,
          riskPct: safeRiskPct,
          spreadBps,
          slippageBps,
          ...policy,
        },
        trainSlice,
      );
      trainTrades += trainRes.metrics.totalTrades;
      trainTotalR += trainRes.trades.reduce((a, b) => a + b.rMultiple, 0);

      const oosRes = runWalkForwardBacktest(
        {
          symbol: ds.symbol,
          timeframe: ds.timeframe,
          accountCapital: safeCapital,
          riskPct: safeRiskPct,
          spreadBps,
          slippageBps,
          ...policy,
        },
        oosSlice,
      );
      oosTrades += oosRes.metrics.totalTrades;
      oosWins += oosRes.metrics.wins;
      oosTotalR += oosRes.trades.reduce((a, b) => a + b.rMultiple, 0);
      oosGrossPos += oosRes.trades.filter((t) => t.rMultiple > 0).reduce((a, b) => a + b.rMultiple, 0);
      oosGrossNeg += Math.abs(oosRes.trades.filter((t) => t.rMultiple < 0).reduce((a, b) => a + b.rMultiple, 0));
      if (oosRes.metrics.maxDrawdownPct > oosMaxDd) oosMaxDd = oosRes.metrics.maxDrawdownPct;
      oosAllTrades.push(...oosRes.trades);
    }

    const trainExp = trainTrades > 0 ? roundVal(trainTotalR / trainTrades, 2) : 0;
    const oosExp = oosTrades > 0 ? roundVal(oosTotalR / oosTrades, 2) : 0;
    const oosPf = oosGrossNeg > 0 ? roundVal(oosGrossPos / oosGrossNeg, 2) : oosGrossPos > 0 ? 9.99 : 0;
    const oosWinRate = oosTrades > 0 ? roundVal((oosWins / oosTrades) * 100, 1) : 0;

    // Sort OOS trades chronologically to build combined curve
    const sortedTrades = [...oosAllTrades].sort((a, b) => a.exitEpochMs - b.exitEpochMs);
    let eq = safeCapital;
    let peak = safeCapital;
    let cumR = 0;
    const curve: EquityPoint[] = [];
    if (sortedTrades.length > 0) {
      curve.push({
        timestamp: sortedTrades[0].entryTimestamp,
        epochMs: sortedTrades[0].entryEpochMs - 60_000,
        equityUsd: safeCapital,
        cumulativeR: 0,
        drawdownPct: 0,
      });
    }
    for (const tr of sortedTrades) {
      const riskUsd = eq * (safeRiskPct / 100);
      eq = roundVal(eq + riskUsd * tr.rMultiple, 2);
      cumR = roundVal(cumR + tr.rMultiple, 2);
      if (eq > peak) peak = eq;
      const dd = peak > 0 ? roundVal(((peak - eq) / peak) * 100, 2) : 0;
      if (dd > oosMaxDd) oosMaxDd = dd;
      curve.push({
        timestamp: tr.exitTimestamp,
        epochMs: tr.exitEpochMs,
        equityUsd: eq,
        cumulativeR: cumR,
        drawdownPct: dd,
      });
    }

    const candidate: TrainingEpochCandidateScore = {
      ...policy,
      trainTrades,
      trainExpectancyR: trainExp,
      oosTrades,
      oosWinRatePct: oosWinRate,
      oosExpectancyR: oosExp,
      oosProfitFactor: oosPf,
      oosNetReturnPct: roundVal(((eq - safeCapital) / safeCapital) * 100, 2),
      oosMaxDrawdownPct: roundVal(oosMaxDd, 2),
    };

    const scoreCandidate = (c: TrainingEpochCandidateScore) =>
      c.oosTrades >= 2 ? c.oosExpectancyR * 2 + c.trainExpectancyR - c.oosMaxDrawdownPct * 0.05 : -99 + c.trainExpectancyR;

    if (!bestPolicy || scoreCandidate(candidate) > scoreCandidate(bestPolicy)) {
      bestPolicy = candidate;
      bestOosCurve = curve;
      bestOosTrades = sortedTrades;
    }
  }

  const fallbackPolicy: TrainingEpochCandidateScore = bestPolicy ?? {
    minConfluence: 7,
    moveSlToBeAtTp1: true,
    sdTargetLevel: '-2.0',
    killzoneFilter: 'ALL',
    trainTrades: 0,
    trainExpectancyR: 0,
    oosTrades: 0,
    oosWinRatePct: 0,
    oosExpectancyR: 0,
    oosProfitFactor: 0,
    oosNetReturnPct: 0,
    oosMaxDrawdownPct: 0,
  };

  const totalSamples = fallbackPolicy.trainTrades + fallbackPolicy.oosTrades;
  const sdDelta = fallbackPolicy.oosExpectancyR >= 0.25 ? 0.08 : fallbackPolicy.oosExpectancyR < 0 ? -0.05 : 0.02;
  const existingSd = params.currentWeights.find((w) => w.ruleKey === 'dexter_sd_2_0_confluence');
  const existingBe = params.currentWeights.find((w) => w.ruleKey === 'tp1_breakeven_shield');

  const proposedRuleUpdates: RuleWeightRecord[] = [
    evaluateWeightUpdateGate({
      ruleKey: 'dexter_sd_2_0_confluence',
      currentWeight: existingSd?.weight ?? 1.25,
      proposedDelta: sdDelta,
      evidenceSampleCount: totalSamples,
      minSamplesRequired: 20,
      rationale: `Epoch OOS Expectancy=${fallbackPolicy.oosExpectancyR}R across ${fallbackPolicy.oosTrades} OOS / ${fallbackPolicy.trainTrades} Train bars (target ${fallbackPolicy.sdTargetLevel} SD).`,
    }),
    evaluateWeightUpdateGate({
      ruleKey: 'tp1_breakeven_shield',
      currentWeight: existingBe?.weight ?? 1.0,
      proposedDelta: fallbackPolicy.moveSlToBeAtTp1 ? 0.1 : -0.05,
      evidenceSampleCount: totalSamples,
      minSamplesRequired: 20,
      rationale: `Walk-forward policy favored moveSlToBeAtTp1=${fallbackPolicy.moveSlToBeAtTp1} (Max DD ${fallbackPolicy.oosMaxDrawdownPct}%).`,
    }),
  ];

  const failureCounts = new Map<FailureTag, number>();
  for (const t of bestOosTrades) {
    for (const tag of t.failureTags) {
      failureCounts.set(tag, (failureCounts.get(tag) ?? 0) + 1);
    }
  }
  const failureInsights: string[] = [];
  for (const [tag, count] of failureCounts.entries()) {
    failureInsights.push(`${tag}: observed ${count}x out-of-sample.`);
  }
  if (failureInsights.length === 0) {
    failureInsights.push(
      totalSamples > 0
        ? `No structural execution violations flagged across ${totalSamples} walk-forward trades.`
        : 'Insufficient historical sample density to trigger trades at confluence floor; expand bar history.',
    );
  }

  const totalBarsProcessed = validDatasets.reduce((a, b) => a + b.candles.length, 0);

  return {
    epochId: `epoch-${Date.now().toString(36)}`,
    createdAtUtc: new Date().toISOString(),
    assetsEvaluated: validDatasets.map((d) => ({
      symbol: d.symbol,
      timeframe: d.timeframe,
      barsCount: d.candles.length,
    })),
    totalBarsProcessed,
    bestPolicy: fallbackPolicy,
    candidatesTested: policyGrid.length,
    oosEquityCurve: bestOosCurve,
    oosTradesSample: bestOosTrades.slice(-25),
    proposedRuleUpdates,
    failureInsights,
    bossSummary: `Processed ${totalBarsProcessed} real historical bars across ${validDatasets.length} asset streams. Optimal OOS policy: Confluence >= ${fallbackPolicy.minConfluence}/10, Target ${fallbackPolicy.sdTargetLevel} SD, BE@TP1=${fallbackPolicy.moveSlToBeAtTp1} -> ${fallbackPolicy.oosWinRatePct}% WR, ${fallbackPolicy.oosExpectancyR}R Expectancy, ${fallbackPolicy.oosProfitFactor} PF (${fallbackPolicy.oosTrades} OOS trades).`,
  };
}

export function sliceEquityByPeriod(
  points: EquityPoint[],
  period: EquityPeriodFilter,
  nowMs = Date.now(),
): EquityPoint[] {
  if (points.length === 0 || period === 'ALL') return points;
  const days =
    period === 'SESSION'
      ? 1
      : period === '7D'
        ? 7
        : period === '30D'
          ? 30
          : 90;
  const cutoff = nowMs - days * 86_400_000;
  const filtered = points.filter((p) => p.epochMs >= cutoff);
  return filtered.length > 0 ? filtered : points;
}

export function buildJournalRCurve(
  trades: TradeRecord[],
  period: EquityPeriodFilter,
  startingCapital = 100_000,
  riskPct = 1.0,
  nowMs = Date.now(),
): EquityPoint[] {
  const sorted = [...trades].sort(
    (a, b) => new Date(a.createdAtUtc).getTime() - new Date(b.createdAtUtc).getTime(),
  );
  const days =
    period === 'SESSION'
      ? 1
      : period === '7D'
        ? 7
        : period === '30D'
          ? 30
          : period === '90D'
            ? 90
            : 36500;
  const cutoff = nowMs - days * 86_400_000;
  const scoped = period === 'ALL' ? sorted : sorted.filter((t) => new Date(t.createdAtUtc).getTime() >= cutoff);
  const useList = scoped.length > 0 ? scoped : sorted;

  if (useList.length === 0) return [];

  let eq = startingCapital;
  let peak = startingCapital;
  let cumR = 0;

  const firstTs = new Date(useList[0].createdAtUtc).getTime();
  const points: EquityPoint[] = [
    {
      timestamp: 'Start',
      epochMs: Number.isFinite(firstTs) ? firstTs - 60_000 : nowMs - 60_000,
      equityUsd: startingCapital,
      cumulativeR: 0,
      drawdownPct: 0,
    },
  ];

  for (const t of useList) {
    const ts = new Date(t.createdAtUtc).getTime();
    const riskUsd = eq * (Math.min(1.0, Math.max(0.1, riskPct)) / 100);
    eq = roundVal(eq + riskUsd * t.rMultiple, 2);
    cumR = roundVal(cumR + t.rMultiple, 2);
    if (eq > peak) peak = eq;
    const dd = peak > 0 ? roundVal(((peak - eq) / peak) * 100, 2) : 0;
    points.push({
      timestamp: t.createdAtUtc.slice(5, 10),
      epochMs: Number.isFinite(ts) ? ts : nowMs,
      equityUsd: eq,
      cumulativeR: cumR,
      drawdownPct: dd,
    });
  }

  return points;
}

export function getDefaultWatchlistSymbols(): string[] {
  return SCANNER_WATCHLIST.map((w) => w.symbol);
}

export function getPresetMetaBySymbol(symbol: string) {
  const norm = normalizeTradingViewSymbol(symbol);
  return TV_SYMBOL_PRESETS.find((p) => p.symbol === norm) ?? null;
}
