import { type ScannerAssetSnapshot, type WatchlistAssetSpec } from './backtestEngine.ts';
import { type Bias, type IctSetupAnalysis, normalizeTradingViewSymbol } from './ictDexter.ts';
import {
  type AssetDossier,
  type IpdaAlignmentVerdict,
  type IpdaLookbackMatrix,
  type IpdaOutcomeStatus,
} from './ipdaEngine.ts';

export type SmartMoneyIpdaZone =
  | 'DEEP_DISCOUNT'
  | 'DISCOUNT'
  | 'EQUILIBRIUM'
  | 'PREMIUM'
  | 'DEEP_PREMIUM'
  | 'UNRESOLVED';

export interface SmartMoneyRadarAsset {
  symbol: string;
  label: string;
  assetClass: WatchlistAssetSpec['assetClass'] | 'CUSTOM';
  correlatedSymbol: string;
  isCustomTracked: boolean;
  source: string;
  precision: number;
  currentPrice: number | null;
  changePct: number | null;
  lastUpdatedUtc: string;
  // Where price is right now
  ipdaZone: SmartMoneyIpdaZone;
  ipdaEquilibrium50: number | null;
  range20High: number | null;
  range20Low: number | null;
  // Past: What Smart Money Did
  whatSmDid: {
    latestSweepSummary: string;
    latestOutcomeStatus: IpdaOutcomeStatus | null;
    priorThesisHeadline: string;
    latestLesson: string | null;
  };
  // Present: What Smart Money Is Doing Now
  whatSmIsDoing: {
    po3Phase: string;
    activePoi: string;
    smtStatus: string;
    ipdaAlignment: IpdaAlignmentVerdict;
    bias: Bias;
    setupScore: number;
  };
  // Future: What Smart Money Is About To Do
  whatSmAboutToDo: {
    nextDrawOnLiquidity: string;
    projectedTargetPrice: number | null;
    invalidationLevel: number | null;
    conditionalTrigger: string;
    readinessState: 'SETUP_READY' | 'DEVELOPING' | 'WAIT_FOR_SWEEP';
  };
  analysesCount: number;
  activeCount: number;
  winsCount: number;
  lossesCount: number;
}

export function classifyIpdaDealingZone(params: {
  price: number | null;
  rangeHigh: number | null;
  rangeLow: number | null;
}): SmartMoneyIpdaZone {
  const { price, rangeHigh, rangeLow } = params;
  if (
    price === null ||
    rangeHigh === null ||
    rangeLow === null ||
    !Number.isFinite(price) ||
    !Number.isFinite(rangeHigh) ||
    !Number.isFinite(rangeLow) ||
    rangeHigh <= rangeLow
  ) {
    return 'UNRESOLVED';
  }
  const pct = (price - rangeLow) / (rangeHigh - rangeLow);
  if (pct <= 0.25) return 'DEEP_DISCOUNT';
  if (pct < 0.45) return 'DISCOUNT';
  if (pct <= 0.55) return 'EQUILIBRIUM';
  if (pct < 0.75) return 'PREMIUM';
  return 'DEEP_PREMIUM';
}

export function formatRadarPrice(price: number | null, precision = 2): string {
  if (price === null || !Number.isFinite(price)) return '—';
  return price.toFixed(precision);
}

export function buildSmartMoneyRadarAsset(params: {
  symbol: string;
  label: string;
  assetClass: SmartMoneyRadarAsset['assetClass'];
  correlatedSymbol: string;
  isCustomTracked: boolean;
  precision?: number;
  scannerSnapshot?: ScannerAssetSnapshot | null;
  dossier?: AssetDossier | null;
  ipdaLookback?: IpdaLookbackMatrix | null;
  latest5mAnalysis?: IctSetupAnalysis | null;
  liveLastPrice?: number | null;
  liveChangePct?: number | null;
  liveSource?: string;
  liveMetrics?: {
    rangeHigh: number;
    rangeLow: number;
    equilibrium50: number;
    latestPo3Phase?: string;
    activeFvgZone?: string;
  } | null;
  liveSweep?: {
    kind: 'BSL' | 'SSL';
    sweptLevel: number;
    timestamp: string;
  } | null;
}): SmartMoneyRadarAsset {
  const canonicalSymbol = normalizeTradingViewSymbol(params.symbol);
  const snap = params.scannerSnapshot ?? null;
  const dossier = params.dossier ?? null;
  const latestRecord = dossier?.analyses?.[0] ?? null;
  const latest5m = params.latest5mAnalysis ?? null;

  const precision =
    params.precision ??
    snap?.precision ??
    (canonicalSymbol.includes('EURUSD') || canonicalSymbol.includes('GBPUSD') || canonicalSymbol.includes('DXY') ? 4 : 2);

  const currentPrice =
    params.liveLastPrice ??
    snap?.lastPrice ??
    dossier?.lastKnownPrice ??
    null;

  const window20 = params.ipdaLookback?.windows?.find((w) => w.lookbackDays === 20);
  const rangeHigh =
    window20?.high ??
    params.ipdaLookback?.activeDealingRangeHigh ??
    params.liveMetrics?.rangeHigh ??
    latest5m?.dexterlabSd?.anchorHigh ??
    null;
  const rangeLow =
    window20?.low ??
    params.ipdaLookback?.activeDealingRangeLow ??
    params.liveMetrics?.rangeLow ??
    latest5m?.dexterlabSd?.anchorLow ??
    null;
  const equilibrium50 =
    params.ipdaLookback?.activeEquilibrium50 ??
    params.liveMetrics?.equilibrium50 ??
    (rangeHigh !== null && rangeLow !== null ? Number(((rangeHigh + rangeLow) / 2).toFixed(precision)) : null);

  const ipdaZone = classifyIpdaDealingZone({
    price: currentPrice,
    rangeHigh,
    rangeLow,
  });

  // 1. PAST: What Smart Money Did
  let latestSweepSummary = 'Awaiting clear swing sweep';
  if (params.liveSweep) {
    latestSweepSummary = `Swept ${params.liveSweep.kind} @ ${formatRadarPrice(params.liveSweep.sweptLevel, precision)}`;
  } else if (snap && snap.sweepStatus !== 'NONE' && snap.sweptLevel !== null) {
    latestSweepSummary = `Swept ${snap.sweepStatus === 'BSL_SWEPT' ? 'BSL' : 'SSL'} @ ${formatRadarPrice(snap.sweptLevel, precision)}`;
  } else if (latest5m?.sweep) {
    latestSweepSummary = `Swept ${latest5m.sweep.sweptPoolKind} @ ${formatRadarPrice(latest5m.sweep.sweptLevel, precision)}`;
  } else if (dossier?.timeline?.[0]?.summary) {
    latestSweepSummary = dossier.timeline[0].summary.slice(0, 96);
  }

  const priorThesisHeadline = latestRecord
    ? `${latestRecord.bias} (${latestRecord.scenario}) · Entry ${formatRadarPrice(latestRecord.entryPrice, precision)}`
    : dossier?.dominantSmartMoneyThesis
      ? dossier.dominantSmartMoneyThesis.slice(0, 110)
      : `Live telemetry active for ${params.label}; monitoring first swing sweep.`;

  // 2. PRESENT: What Smart Money Is Doing Now
  const bias: Bias =
    snap?.bias ??
    latest5m?.verdict ??
    (latestRecord?.bias === 'BULLISH' || latestRecord?.bias === 'BEARISH'
      ? latestRecord.bias
      : 'NO_TRADE_WAIT');

  const po3Phase =
    snap?.po3Phase ??
    params.liveMetrics?.latestPo3Phase ??
    latestRecord?.ipdaPhase ??
    (bias === 'NO_TRADE_WAIT' ? 'Consolidation / Accumulation' : 'Active Delivery');

  const activePoi =
    snap?.poiZone && snap.poiZone !== 'No active FVG'
      ? snap.poiZone
      : latest5m?.activeFvg
        ? `${latest5m.activeFvg.direction} FVG CE ${formatRadarPrice(latest5m.activeFvg.consequentEncroachment, precision)}`
        : params.liveMetrics?.activeFvgZone ??
          latestRecord?.poiZone ??
          (equilibrium50 !== null ? `EQ 50% (${formatRadarPrice(equilibrium50, precision)})` : 'Scanning FVG / OTE');

  const smtStatus = snap?.smtStatus
    ? `${snap.smtStatus.replace('CONFIRMED_', '')}${snap.smtDetail ? ` · ${snap.smtDetail}` : ''}`
    : `Pair: ${params.correlatedSymbol.split(':')[1] ?? params.correlatedSymbol}`;

  const setupScore = snap?.score ?? latest5m?.confluenceScore ?? latestRecord?.confluenceScore ?? 0;

  // 3. FUTURE: What Smart Money Is About To Do
  const targetCandidate =
    snap?.tp2 ??
    snap?.tp1 ??
    latest5m?.executionPlan?.tp2Neg2_0Sd ??
    latest5m?.executionPlan?.tp1Neg1_0Sd ??
    latestRecord?.tp2 ??
    latestRecord?.tp1 ??
    (bias === 'BULLISH' ? rangeHigh : bias === 'BEARISH' ? rangeLow : null);

  const invalidationCandidate =
    snap?.stopLoss ??
    latest5m?.executionPlan?.stopLoss ??
    latestRecord?.stopLoss ??
    null;

  let nextDrawOnLiquidity = 'Await BSL/SSL sweep to define opposing Draw on Liquidity';
  if (bias === 'BULLISH' && targetCandidate !== null) {
    nextDrawOnLiquidity = `Draw UP toward BSL / -2.0 SD @ ${formatRadarPrice(targetCandidate, precision)}`;
  } else if (bias === 'BEARISH' && targetCandidate !== null) {
    nextDrawOnLiquidity = `Draw DOWN toward SSL / -2.0 SD @ ${formatRadarPrice(targetCandidate, precision)}`;
  } else if (ipdaZone === 'PREMIUM' || ipdaZone === 'DEEP_PREMIUM') {
    nextDrawOnLiquidity = `Price in ${ipdaZone.replace('_', ' ')} — watch BSL sweep -> Bearish MSS toward ${formatRadarPrice(equilibrium50, precision)}`;
  } else if (ipdaZone === 'DISCOUNT' || ipdaZone === 'DEEP_DISCOUNT') {
    nextDrawOnLiquidity = `Price in ${ipdaZone.replace('_', ' ')} — watch SSL sweep -> Bullish MSS toward ${formatRadarPrice(equilibrium50, precision)}`;
  }

  let conditionalTrigger = 'Standby: waiting for Liquidity Sweep + Displacement + MSS on 5M/15M.';
  const readinessState: SmartMoneyRadarAsset['whatSmAboutToDo']['readinessState'] =
    snap?.setupReady || (latest5m?.ok && latest5m.verdict !== 'NO_TRADE_WAIT' && setupScore >= 6)
      ? 'SETUP_READY'
      : bias !== 'NO_TRADE_WAIT' || snap?.sweepStatus !== 'NONE'
        ? 'DEVELOPING'
        : 'WAIT_FOR_SWEEP';

  if (readinessState === 'SETUP_READY') {
    const entryLevel = snap?.entry ?? latest5m?.executionPlan?.entry ?? latestRecord?.entryPrice ?? currentPrice;
    conditionalTrigger = `${bias} model armed near ${formatRadarPrice(entryLevel, precision)} (SL ${formatRadarPrice(invalidationCandidate, precision)}) targeting ${formatRadarPrice(targetCandidate, precision)}.`;
  } else if (readinessState === 'DEVELOPING') {
    conditionalTrigger = `Retracement into ${activePoi} expected before continuing ${bias === 'NO_TRADE_WAIT' ? 'toward opposing pool' : bias}.`;
  }

  const activeCount = dossier?.analyses.filter((a) => a.outcomeStatus === 'ACTIVE_MONITORING').length ?? 0;
  const winsCount =
    dossier?.analyses.filter(
      (a) =>
        a.outcomeStatus === 'TP1_HIT' ||
        a.outcomeStatus === 'TP2_HIT' ||
        a.outcomeStatus === 'TP3_RUNNER_HIT',
    ).length ?? 0;
  const lossesCount = dossier?.analyses.filter((a) => a.outcomeStatus === 'SL_HIT').length ?? 0;

  return {
    symbol: canonicalSymbol,
    label: params.label,
    assetClass: params.assetClass,
    correlatedSymbol: params.correlatedSymbol,
    isCustomTracked: params.isCustomTracked,
    source: (params.liveSource ?? snap?.source ?? 'ledger').toUpperCase(),
    precision,
    currentPrice,
    changePct: params.liveChangePct ?? snap?.changePct ?? null,
    lastUpdatedUtc: dossier?.updatedAtUtc ?? snap?.scannedAtUtc ?? new Date().toISOString(),
    ipdaZone,
    ipdaEquilibrium50: equilibrium50,
    range20High: rangeHigh,
    range20Low: rangeLow,
    whatSmDid: {
      latestSweepSummary,
      latestOutcomeStatus: latestRecord?.outcomeStatus ?? null,
      priorThesisHeadline,
      latestLesson: dossier?.lessonsLearned?.[0] ?? null,
    },
    whatSmIsDoing: {
      po3Phase,
      activePoi,
      smtStatus,
      ipdaAlignment: dossier?.currentIpdaAlignment ?? 'IN_LINE_WITH_ANALYSIS',
      bias,
      setupScore,
    },
    whatSmAboutToDo: {
      nextDrawOnLiquidity,
      projectedTargetPrice: targetCandidate,
      invalidationLevel: invalidationCandidate,
      conditionalTrigger,
      readinessState,
    },
    analysesCount: dossier?.analyses.length ?? 0,
    activeCount,
    winsCount,
    lossesCount,
  };
}
