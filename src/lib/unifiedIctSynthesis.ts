import {
  type DayTraderBudgetAndRiskResult,
  type TimeMachineResult,
} from './dayTraderQuant.ts';
import {
  calculateDexterLabProjections,
  type IctSetupAnalysis,
  type TimeframeIctDossier,
} from './ictDexter.ts';
import {
  type Coupled15m5m1mAnalysis,
  type FourHourPo3Analysis,
} from './ictPo3MtfEngine.ts';
import {
  type AssetDossier,
  type IpdaLookbackMatrix,
  type IpdaTimeEngineState,
  parseMasterAnalysisLevels,
} from './ipdaEngine.ts';
import { type MacroBlackoutAssessment } from './macroCalendar.ts';
import { parseMasterStandardReport } from './masterReportParser.ts';
import {
  type CrossModelReconciliation,
  reconcileSection10AndDexterLab,
} from './modelReconciler.ts';

export type UnifiedActionVerdict =
  | 'EXECUTE BUY'
  | 'EXECUTE SELL'
  | 'BUY LIMIT AT POI'
  | 'SELL LIMIT AT POI'
  | 'CONDITIONAL TRIGGER'
  | 'STAND ASIDE';

export interface UnifiedEngineVote {
  moduleName: string;
  status: 'ALIGNED' | 'PENDING' | 'CAUTION' | 'CONFLICT';
  signal: string;
  detail: string;
}

export interface UnifiedMtfStackRow {
  timeframe: string;
  bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  po3Phase: string;
  zone: string;
  keySignal: string;
}

export interface FinalUnifiedTradeReport {
  symbol: string;
  generatedAtUtc: string;
  livePrice: number | null;
  precision: number;
  actionVerdict: UnifiedActionVerdict;
  bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  side: 'LONG' | 'SHORT' | null;
  confidenceScore: number;
  selectedEntryModel: string;
  htfConsensus: 'BULLISH' | 'BEARISH' | 'MIXED';
  mtfBiasStack: UnifiedMtfStackRow[];
  entryPrice: number | null;
  entryZoneLabel: string;
  stopLoss: number | null;
  tp1: number | null;
  tp2: number | null;
  tp3: number | null;
  rrTp1: number | null;
  rrTp2: number | null;
  rrTp3: number | null;
  suggestedRiskPct: number;
  recommendedUnits: number | null;
  monteCarloWinPct: number | null;
  expectedValueR: number | null;
  killzoneAndIpdaSummary: string;
  reconciliation: CrossModelReconciliation;
  engineVotes: UnifiedEngineVote[];
  executionSteps: string[];
  invalidationRule: string;
  memoryContextNote: string;
  executiveVerdictLine: string;
  canStagePaper: boolean;
  fourHourPo3?: FourHourPo3Analysis | null;
  coupledMtf?: Coupled15m5m1mAnalysis | null;
}

export interface UnifiedDayTraderSuiteInput {
  timeMachine?: TimeMachineResult | null;
  riskGate?: DayTraderBudgetAndRiskResult | null;
  promptDigest?: string | null;
}

export interface BuildUnifiedSynthesisInput {
  symbol: string;
  correlatedSymbol?: string | null;
  timeframe?: string;
  livePrice?: number | null;
  precision?: number;
  dossiersByTf?: Partial<Record<string, TimeframeIctDossier>> | null;
  dexterAnalysis?: IctSetupAnalysis | null;
  fourHourPo3?: FourHourPo3Analysis | null;
  coupledMtf?: Coupled15m5m1mAnalysis | null;
  masterReportMarkdown?: string | null;
  ipdaLookback?: IpdaLookbackMatrix | null;
  ipdaTime?: IpdaTimeEngineState | null;
  macroAssessment?: MacroBlackoutAssessment | null;
  dayTraderSuite?: UnifiedDayTraderSuiteInput | null;
  assetDossier?: AssetDossier | null;
  smtComparisonSummary?: string | null;
  maxWorkspaceRiskPct?: number;
}

function roundVal(val: number, precision: number): number {
  const f = 10 ** precision;
  return Math.round(val * f) / f;
}

function computeRr(entry: number, stopLoss: number, target: number, side: 'LONG' | 'SHORT'): number | null {
  const risk = Math.abs(entry - stopLoss);
  if (!(risk > 0)) return null;
  const reward = side === 'LONG' ? target - entry : entry - target;
  return roundVal(reward / risk, 2);
}

const ORDERED_TFS = ['Monthly', 'Weekly', 'Daily', '4H', '1H', '15M', '5M', '1M'] as const;

export function buildUnifiedIctSynthesis(input: BuildUnifiedSynthesisInput): FinalUnifiedTradeReport {
  const precision = input.precision ?? 2;
  const maxRiskCap = Math.min(1.0, Math.max(0.25, input.maxWorkspaceRiskPct ?? 1.0));
  const dossiersMap = input.dossiersByTf ?? {};

  // 1. MTF Bias Stack & HTF Consensus
  const mtfBiasStack: UnifiedMtfStackRow[] = [];
  let htfBull = 0;
  let htfBear = 0;
  const tfWeights: Record<string, number> = {
    Monthly: 2.0,
    Weekly: 2.0,
    Daily: 2.5,
    '4H': 2.0,
    '1H': 1.5,
  };

  for (const tf of ORDERED_TFS) {
    const d =
      dossiersMap[tf] ??
      dossiersMap[tf.toUpperCase()] ??
      (tf === 'Monthly' ? dossiersMap['M'] : tf === 'Weekly' ? dossiersMap['W'] : tf === 'Daily' ? dossiersMap['D'] : undefined);
    if (!d) continue;

    if (tfWeights[tf]) {
      if (d.bias === 'BULLISH') htfBull += tfWeights[tf];
      if (d.bias === 'BEARISH') htfBear += tfWeights[tf];
    }

    const signals: string[] = [];
    if (d.sweep) signals.push(`Sweep ${d.sweep.sweptPoolKind}@${d.sweep.sweptLevel}`);
    if (d.cisd.confirmed) signals.push(`CISD ${d.cisd.direction}`);
    if (d.mss.confirmed) signals.push(`MSS@${d.mss.brokenLevel}`);
    if (d.breakersAndUnicorns.length > 0) signals.push(`${d.breakersAndUnicorns[d.breakersAndUnicorns.length - 1].kind}`);
    if (d.ifvgs.length > 0) signals.push(`iFVG`);
    if (d.bullishFvgs.length > 0 || d.bearishFvgs.length > 0) {
      signals.push(`FVG(${d.bullishFvgs.length}B/${d.bearishFvgs.length}S)`);
    }

    mtfBiasStack.push({
      timeframe: tf,
      bias: d.bias,
      po3Phase: d.po3Phase.replace(/_/g, ' '),
      zone: `${d.metrics.zoneLabel} (${d.metrics.positionInRangePct}%)`,
      keySignal: signals.slice(0, 3).join(' · ') || d.microChannel.direction.replace(/_/g, ' '),
    });
  }

  const htfConsensus: 'BULLISH' | 'BEARISH' | 'MIXED' =
    htfBull >= htfBear + 1.5 ? 'BULLISH' : htfBear >= htfBull + 1.5 ? 'BEARISH' : 'MIXED';

  // 2. Parse Section 10 AI Report + Reconcile with 5M DexterLab
  const hasReport = Boolean(input.masterReportMarkdown && input.masterReportMarkdown.trim().length > 40);
  const parsedReport = hasReport ? parseMasterStandardReport(input.masterReportMarkdown!) : null;
  const parsedLevels = hasReport ? parseMasterAnalysisLevels(input.masterReportMarkdown!) : null;

  const reconciliation = reconcileSection10AndDexterLab({
    symbol: input.symbol,
    section10: parsedReport
      ? {
          operationalStatus: parsedReport.operationalStatus,
          parsedLevels,
        }
      : null,
    dexterAnalysis: input.dexterAnalysis ?? null,
  });

  // 3. Determine Primary Execution Geometry (Unified across Section 10, DexterLab, and IPDA Lookback)
  const dex = input.dexterAnalysis ?? null;
  const dexPlan = dex?.executionPlan ?? null;
  const s10Entry = parsedLevels?.entryPrice ?? null;
  const s10Sl = parsedLevels?.stopLoss ?? null;
  const s10Tp1 = parsedLevels?.tp1 ?? null;
  const s10Tp2 = parsedLevels?.tp2 ?? null;
  const s10Tp3 = parsedLevels?.tp3 ?? null;

  const sec10Valid =
    s10Entry !== null &&
    s10Sl !== null &&
    parsedLevels !== null &&
    parsedLevels.bias !== 'NEUTRAL' &&
    s10Entry !== s10Sl;

  const dexValid =
    dexPlan !== null &&
    Number.isFinite(dexPlan.entry) &&
    Number.isFinite(dexPlan.stopLoss) &&
    dexPlan.entry !== dexPlan.stopLoss;

  let chosenBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL' = 'NEUTRAL';
  let chosenEntry: number | null = null;
  let chosenSl: number | null = null;
  let chosenTp1: number | null = null;
  let chosenTp2: number | null = null;
  let chosenTp3: number | null = null;
  let selectedEntryModel = dex?.entryModelLabel ?? 'Top-Down Institutional Blend';
  let entryZoneLabel = dex?.poiZone?.label ?? 'FVG C.E. / OTE';

  const isConflict = reconciliation.status === 'TIMEFRAME_CONFLICT_STANDBY';
  const isAligned = reconciliation.status === 'ALIGNED_EXECUTION';

  if (isAligned && sec10Valid && dexValid) {
    // Best-case institutional alignment: use Section 10 precision entry/SL or blend with DexterLab SD targets
    chosenBias = parsedLevels!.bias;
    chosenEntry = roundVal(s10Entry!, precision);
    chosenSl = roundVal(s10Sl!, precision);
    chosenTp1 = roundVal(s10Tp1 ?? dexPlan!.tp1Neg1_0Sd, precision);
    chosenTp2 = roundVal(s10Tp2 ?? dexPlan!.tp2Neg2_0Sd, precision);
    chosenTp3 = roundVal(s10Tp3 ?? dexPlan!.runnerNeg4_0Sd, precision);
    selectedEntryModel = `Aligned Section 10 + ${dex?.entryModelLabel ?? '5M DexterLab SD'}`;
    entryZoneLabel = parsedLevels?.poiZone || dex?.poiZone?.label || 'Aligned POI';
  } else if (isConflict && dexValid && dex && dex.ltfBias !== 'NO_TRADE_WAIT') {
    // When 1M report conflicts with 5M DexterLab, anchor to HTF-aligned side if clear, else DexterLab 5M OTE conditional trigger
    const preferDex =
      htfConsensus === 'MIXED' || htfConsensus === dex.ltfBias;
    if (preferDex) {
      chosenBias = dex.ltfBias;
      chosenEntry = roundVal(dexPlan!.entry, precision);
      chosenSl = roundVal(dexPlan!.stopLoss, precision);
      chosenTp1 = roundVal(dexPlan!.tp1Neg1_0Sd, precision);
      chosenTp2 = roundVal(dexPlan!.tp2Neg2_0Sd, precision);
      chosenTp3 = roundVal(dexPlan!.runnerNeg4_0Sd, precision);
      selectedEntryModel = `Conditional 5M ${dex.entryModelLabel ?? 'POI'} (After LTF Conflict Resolves)`;
      entryZoneLabel = dex.poiZone?.label ?? '5M OTE Repricing POI';
    } else if (sec10Valid) {
      chosenBias = parsedLevels!.bias;
      chosenEntry = roundVal(s10Entry!, precision);
      chosenSl = roundVal(s10Sl!, precision);
      chosenTp1 = roundVal(s10Tp1 ?? s10Entry!, precision);
      chosenTp2 = s10Tp2 !== null ? roundVal(s10Tp2, precision) : null;
      chosenTp3 = s10Tp3 !== null ? roundVal(s10Tp3, precision) : null;
      selectedEntryModel = 'HTF-Aligned Section 10 Conditional Trigger';
      entryZoneLabel = parsedLevels?.poiZone || 'Section 10 POI';
    }
  } else if (sec10Valid && (!dexValid || reconciliation.section10Direction !== 'WAIT')) {
    const s10Bias: 'BULLISH' | 'BEARISH' = parsedLevels!.bias === 'BULLISH' ? 'BULLISH' : 'BEARISH';
    chosenBias = s10Bias;
    chosenEntry = roundVal(s10Entry!, precision);
    chosenSl = roundVal(s10Sl!, precision);
    const derivedSd =
      chosenEntry !== chosenSl
        ? calculateDexterLabProjections(
            Math.max(chosenEntry, chosenSl),
            Math.min(chosenEntry, chosenSl),
            s10Bias,
            precision,
          )
        : null;
    chosenTp1 = roundVal(s10Tp1 ?? dexPlan?.tp1Neg1_0Sd ?? derivedSd?.sdNeg1_0 ?? chosenEntry, precision);
    chosenTp2 = roundVal(s10Tp2 ?? dexPlan?.tp2Neg2_0Sd ?? derivedSd?.sdNeg2_0 ?? chosenTp1, precision);
    chosenTp3 = roundVal(s10Tp3 ?? dexPlan?.runnerNeg4_0Sd ?? derivedSd?.sdNeg4_0 ?? chosenTp2, precision);
    selectedEntryModel = `Section 10 AI MTF (${parsedLevels?.scenario || 'Institutional POI'})`;
    entryZoneLabel = parsedLevels?.poiZone || 'Section 10 POI';
  } else if (dexValid && dex && dex.ltfBias !== 'NO_TRADE_WAIT') {
    chosenBias = dex.ltfBias;
    chosenEntry = roundVal(dexPlan!.entry, precision);
    chosenSl = roundVal(dexPlan!.stopLoss, precision);
    chosenTp1 = roundVal(dexPlan!.tp1Neg1_0Sd, precision);
    chosenTp2 = roundVal(dexPlan!.tp2Neg2_0Sd, precision);
    chosenTp3 = roundVal(dexPlan!.runnerNeg4_0Sd, precision);
    selectedEntryModel = dex.entryModelLabel ?? 'ICT 2022 + DexterLab SD';
    entryZoneLabel = dex.poiZone?.label ?? 'FVG C.E. / OTE';
  } else if (input.ipdaLookback && input.livePrice !== null && input.livePrice !== undefined) {
    // Structural conditional setup from IPDA 20D range if neither AI nor 5M triggered yet
    const lb = input.ipdaLookback;
    const isDiscount = lb.activeZone === 'DISCOUNT';
    const conditionalSide: 'BULLISH' | 'BEARISH' =
      htfConsensus === 'BULLISH'
        ? 'BULLISH'
        : htfConsensus === 'BEARISH'
          ? 'BEARISH'
          : isDiscount
            ? 'BULLISH'
            : 'BEARISH';
    chosenBias = conditionalSide;
    selectedEntryModel = 'IPDA Dealing Range Conditional Watch';
    const rangeSpan = Math.max(lb.activeDealingRangeHigh - lb.activeDealingRangeLow, input.livePrice * 0.002);
    if (conditionalSide === 'BULLISH') {
      chosenEntry = roundVal(Math.min(input.livePrice, lb.activeEquilibrium50), precision);
      chosenSl = roundVal(lb.nearestSsl - rangeSpan * 0.05, precision);
      chosenTp1 = roundVal(lb.activeEquilibrium50, precision);
      chosenTp2 = roundVal(lb.nearestBsl, precision);
      chosenTp3 = roundVal(lb.activeDealingRangeHigh + rangeSpan * 0.27, precision);
      entryZoneLabel = `IPDA Discount OTE / SSL (${lb.nearestSsl})`;
    } else {
      chosenEntry = roundVal(Math.max(input.livePrice, lb.activeEquilibrium50), precision);
      chosenSl = roundVal(lb.nearestBsl + rangeSpan * 0.05, precision);
      chosenTp1 = roundVal(lb.activeEquilibrium50, precision);
      chosenTp2 = roundVal(lb.nearestSsl, precision);
      chosenTp3 = roundVal(lb.activeDealingRangeLow - rangeSpan * 0.27, precision);
      entryZoneLabel = `IPDA Premium OTE / BSL (${lb.nearestBsl})`;
    }
  }

  const side: 'LONG' | 'SHORT' | null =
    chosenBias === 'BULLISH' ? 'LONG' : chosenBias === 'BEARISH' ? 'SHORT' : null;

  const livePrice = input.livePrice ?? dex?.dexterlabSd?.equilibrium50 ?? null;
  const rrTp1 =
    side && chosenEntry !== null && chosenSl !== null && chosenTp1 !== null
      ? computeRr(chosenEntry, chosenSl, chosenTp1, side)
      : null;
  const rrTp2 =
    side && chosenEntry !== null && chosenSl !== null && chosenTp2 !== null
      ? computeRr(chosenEntry, chosenSl, chosenTp2, side)
      : null;
  const rrTp3 =
    side && chosenEntry !== null && chosenSl !== null && chosenTp3 !== null
      ? computeRr(chosenEntry, chosenSl, chosenTp3, side)
      : null;

  // 4. Determine Unified Action Verdict
  const macroBlackout = Boolean(input.macroAssessment?.inBlackout);
  const mcRiskBlocked = input.dayTraderSuite?.riskGate?.verdict === 'BLOCK';
  const riskDist = chosenEntry !== null && chosenSl !== null ? Math.abs(chosenEntry - chosenSl) : 0;
  const nearEntryNow =
    livePrice !== null &&
    chosenEntry !== null &&
    riskDist > 0 &&
    Math.abs(livePrice - chosenEntry) <= riskDist * 0.28;

  let actionVerdict: UnifiedActionVerdict = 'STAND ASIDE';
  if (macroBlackout) {
    actionVerdict = 'STAND ASIDE';
  } else if (isConflict) {
    actionVerdict = 'CONDITIONAL TRIGGER';
  } else if (side && chosenEntry !== null && chosenSl !== null) {
    const s10StatusUpper = String(parsedReport?.operationalStatus ?? '').toUpperCase();
    const hasConfirmedModel =
      isAligned ||
      reconciliation.section10Direction !== 'WAIT' ||
      dex?.verdict === 'BULLISH' ||
      dex?.verdict === 'BEARISH';

    if (hasConfirmedModel) {
      const explicitMarket =
        s10StatusUpper.includes('EXECUTE MARKET') ||
        dex?.actionState === 'EXECUTE_NOW' ||
        nearEntryNow;
      if (explicitMarket && !s10StatusUpper.includes('LIMIT')) {
        actionVerdict = side === 'LONG' ? 'EXECUTE BUY' : 'EXECUTE SELL';
      } else {
        actionVerdict = side === 'LONG' ? 'BUY LIMIT AT POI' : 'SELL LIMIT AT POI';
      }
    } else {
      actionVerdict = 'CONDITIONAL TRIGGER';
    }
  }

  // 5. Compute Unified Confidence Score (1-10) & Engine Votes
  let score = 3;
  const engineVotes: UnifiedEngineVote[] = [];

  // Vote 1: HTF Dossier Stack
  if (mtfBiasStack.length > 0) {
    const alignedHtf = side && ((side === 'LONG' && htfConsensus === 'BULLISH') || (side === 'SHORT' && htfConsensus === 'BEARISH'));
    if (alignedHtf) score += 2;
    else if (htfConsensus === 'MIXED') score += 0.5;
    else score -= 1;

    engineVotes.push({
      moduleName: 'HTF Structure Stack (M → 1H)',
      status: alignedHtf ? 'ALIGNED' : htfConsensus === 'MIXED' ? 'PENDING' : 'CONFLICT',
      signal: `${htfConsensus} (${mtfBiasStack.length} TFs)`,
      detail: mtfBiasStack
        .slice(0, 4)
        .map((r) => `${r.timeframe}:${r.bias}`)
        .join(' · '),
    });
  } else {
    engineVotes.push({
      moduleName: 'HTF Structure Stack (M → 1H)',
      status: 'PENDING',
      signal: '5M/Single-TF Active',
      detail: 'Load Full 8-TF Snapshot for Monthly/Weekly/Daily bias confirmation.',
    });
  }

  // Vote 2: Deterministic ICT + DexterLab Quant Engine
  if (dex) {
    const dexReady = dex.verdict !== 'NO_TRADE_WAIT';
    if (dexReady) score += 2;
    else if (dex.actionState === 'CONDITIONAL_TRIGGER') score += 0.5;
    engineVotes.push({
      moduleName: 'ICT + DexterLab Quant Engine',
      status: dexReady ? 'ALIGNED' : dex.actionState === 'CONDITIONAL_TRIGGER' ? 'PENDING' : 'CAUTION',
      signal: `${dex.entryModelLabel ?? dex.verdict} (${dex.confluenceScore}/10)`,
      detail: dex.entryModelNotes ?? dex.reason ?? dex.invalidation,
    });
  }

  // Vote 2b: DexterLab 4H Candlestick PO3 (C1->C2->C3->C4 + 4H Open + SD)
  const po3 = input.fourHourPo3 ?? input.coupledMtf?.fourHourPo3 ?? null;
  if (po3?.ok) {
    const po3Aligned =
      !po3.exhaustedAtTerminus &&
      side !== null &&
      ((side === 'LONG' && po3.bias === 'BULLISH') || (side === 'SHORT' && po3.bias === 'BEARISH'));
    const po3Opposing =
      po3.exhaustedAtTerminus ||
      (side !== null &&
        po3.bias !== 'NEUTRAL' &&
        ((side === 'LONG' && po3.bias === 'BEARISH') || (side === 'SHORT' && po3.bias === 'BULLISH')));
    if (po3Aligned) score += po3.c2ClosedInsideC1 ? 1 : 0.5;
    else if (po3Opposing) score -= 1;

    engineVotes.push({
      moduleName: 'DexterLab 4H Candlestick PO3',
      status: po3Aligned ? 'ALIGNED' : po3Opposing ? 'CONFLICT' : po3.c2WickQuality === 'LARGE_WICK_NEEDS_LTF_CISD' ? 'CAUTION' : 'PENDING',
      signal: `${po3.profile.replace(/_/g, ' ')} · ${po3.activeCandleRole.replace(/_/g, ' ')} · ${po3.currentSdZone.replace(/_/g, ' ')}`,
      detail: po3.actionDirective,
    });
  }

  // Vote 2c: Coupled 15M -> 5M -> 1M ICT 2022 Alignment
  const cm = input.coupledMtf ?? null;
  if (cm?.ok) {
    if (cm.alignmentState === 'FULL_TRIPLE_ALIGNMENT') score += 1;
    else if (cm.alignmentState === 'CONFLICT_NO_BLUFF') score -= 1;

    engineVotes.push({
      moduleName: '15M → 5M → 1M ICT 2022 Alignment',
      status:
        cm.alignmentState === 'FULL_TRIPLE_ALIGNMENT'
          ? 'ALIGNED'
          : cm.alignmentState === 'CONFLICT_NO_BLUFF'
            ? 'CONFLICT'
            : 'PENDING',
      signal: `${cm.alignmentState.replace(/_/g, ' ')} (${cm.confluenceScore}/10)`,
      detail: cm.honestSummary,
    });
  }

  // Vote 3: 10-Section + 9.5 AI Master Report
  if (parsedReport) {
    const s10Dir = reconciliation.section10Direction;
    const s10Aligned =
      (side === 'LONG' && s10Dir === 'BUY') || (side === 'SHORT' && s10Dir === 'SELL');
    if (s10Aligned) score += 1.5;
    if (isConflict) score -= 2;
    engineVotes.push({
      moduleName: '10-Section + 9.5 Master Report',
      status: isConflict ? 'CONFLICT' : s10Aligned ? 'ALIGNED' : 'PENDING',
      signal: parsedReport.operationalStatus ?? `${parsedReport.biasDirection} (${parsedReport.confluenceScore ?? '—'}/10)`,
      detail: parsedReport.activeScenario,
    });
  } else {
    engineVotes.push({
      moduleName: '10-Section + 9.5 Master Report',
      status: 'PENDING',
      signal: 'Not Generated Yet',
      detail: 'Run Top-Down 10-Section Analysis to fuse multi-frame AI chart vision into this verdict.',
    });
  }

  // Vote 4: IPDA 20/40/60D Dealing Range
  if (input.ipdaLookback) {
    const lb = input.ipdaLookback;
    const pdAligned =
      (side === 'LONG' && lb.activeZone === 'DISCOUNT') ||
      (side === 'SHORT' && lb.activeZone === 'PREMIUM');
    if (pdAligned) score += 1;
    engineVotes.push({
      moduleName: 'IPDA 20/40/60D Matrix',
      status: pdAligned ? 'ALIGNED' : lb.activeZone === 'EQUILIBRIUM' ? 'PENDING' : 'CAUTION',
      signal: `${lb.activeZone} · BSL ${lb.nearestBsl} / SSL ${lb.nearestSsl}`,
      detail: lb.dominantDrawNote,
    });
  }

  // Vote 5: IPDA Time & Killzone Engine
  if (input.ipdaTime) {
    const tm = input.ipdaTime;
    const isSynth = tm.sessionProfileMode === '24_7_SYNTHETIC_ALGORITHMIC';
    const timeReady = isSynth || Boolean(tm.activeMacroWindow) || tm.quarterlyPhase !== 'ACCUMULATION (A)';
    if (timeReady) score += 0.5;
    engineVotes.push({
      moduleName: 'IPDA Time & Killzone Engine',
      status: timeReady ? 'ALIGNED' : 'CAUTION',
      signal: tm.activeMacroWindow ?? `${tm.macroQuarter.split(' ')[0]} · ${tm.quarterlyPhase}`,
      detail: `${tm.nyTime} · ${tm.ninetyMinBlock}${tm.cautionFlags.length ? ` · Caution: ${tm.cautionFlags[0]}` : ''}`,
    });
  }

  // Vote 6: SMT & Macro Calendar
  if (input.macroAssessment) {
    if (macroBlackout) score -= 3;
    engineVotes.push({
      moduleName: 'Macro News Blackout Guard',
      status: macroBlackout ? 'CONFLICT' : input.macroAssessment.phase === 'APPROACHING' ? 'CAUTION' : 'ALIGNED',
      signal: input.macroAssessment.phase,
      detail: input.macroAssessment.reason,
    });
  }
  if (input.smtComparisonSummary) {
    const hasDivergence = /diverg|smt/i.test(input.smtComparisonSummary);
    if (hasDivergence) score += 0.5;
    engineVotes.push({
      moduleName: `SMT Correlation (${input.correlatedSymbol ?? 'Pair'})`,
      status: hasDivergence ? 'ALIGNED' : 'PENDING',
      signal: hasDivergence ? 'Active Correlation Signal' : 'In-Sync / Neutral',
      detail: input.smtComparisonSummary,
    });
  }

  // Vote 7: Day-Trader Monte Carlo & Risk Gate
  const tm = input.dayTraderSuite?.timeMachine ?? null;
  const rg = input.dayTraderSuite?.riskGate ?? null;
  let monteCarloWinPct: number | null = null;
  let expectedValueR: number | null = null;
  if (tm && tm.ok) {
    monteCarloWinPct = tm.targetFirstPct;
    expectedValueR = tm.averageR;
    if (tm.averageR > 0.15) score += 1;
    else if (tm.averageR < 0) score -= 1;
  } else if (rrTp2 !== null && rrTp2 >= 2.0) {
    expectedValueR = roundVal(0.45 * rrTp2 - 0.55, 2);
  }
  if (rg) {
    engineVotes.push({
      moduleName: 'Monte Carlo & Risk Firewall',
      status: rg.verdict === 'BLOCK' ? 'CONFLICT' : tm && tm.averageR > 0 ? 'ALIGNED' : 'CAUTION',
      signal: `${rg.verdict}${tm ? ` · ${tm.targetFirstPct}% Target-First (${tm.averageR >= 0 ? '+' : ''}${tm.averageR}R EV)` : ''}`,
      detail: rg.reasons[0] ?? `${rg.recommendedUnits} units @ max ${rg.maxRiskPct}% risk ($${rg.worstCaseLossUsd} max SL).`,
    });
  }

  // Vote 8: Persistent Asset Memory Dossier
  let memoryContextNote = `No prior saved setups in memory for ${input.symbol}.`;
  if (input.assetDossier && input.assetDossier.analyses.length > 0) {
    const d = input.assetDossier;
    const latestLesson = d.lessonsLearned[d.lessonsLearned.length - 1];
    memoryContextNote = `${d.analyses.length} logged analyses · Alignment: ${d.currentIpdaAlignment.replace(/_/g, ' ')}.${latestLesson ? ` Lesson: ${latestLesson}` : ''}`;
    engineVotes.push({
      moduleName: 'Persistent Asset Memory',
      status:
        d.currentIpdaAlignment === 'IN_LINE_WITH_ANALYSIS'
          ? 'ALIGNED'
          : d.currentIpdaAlignment === 'STRUCTURALLY_INVALIDATED'
            ? 'CONFLICT'
            : 'CAUTION',
      signal: d.currentIpdaAlignment.replace(/_/g, ' '),
      detail: d.dominantSmartMoneyThesis,
    });
  }

  if (rrTp2 !== null && rrTp2 >= 2.5) score += 0.5;
  const confidenceScore = Math.max(1, Math.min(10, Math.round(score)));

  // 6. Position Sizing & Execution Steps
  const suggestedRiskPct =
    actionVerdict === 'STAND ASIDE'
      ? 0
      : actionVerdict === 'EXECUTE BUY' || actionVerdict === 'EXECUTE SELL'
        ? maxRiskCap
        : actionVerdict === 'BUY LIMIT AT POI' || actionVerdict === 'SELL LIMIT AT POI'
          ? roundVal(isAligned ? maxRiskCap : Math.min(maxRiskCap, 0.75), 2)
          : roundVal(Math.min(maxRiskCap, 0.5), 2);

  const recommendedUnits = rg?.recommendedUnits ?? null;

  const executionSteps: string[] = [];
  if (macroBlackout) {
    executionSteps.push(
      `Stand aside during active red-folder macro blackout (${input.macroAssessment?.reason ?? 'high-impact catalyst'}). Re-evaluate 15 minutes post-release.`,
    );
  } else if (actionVerdict === 'EXECUTE BUY' || actionVerdict === 'EXECUTE SELL') {
    executionSteps.push(
      `Enter ${side} NOW near ${chosenEntry} (${entryZoneLabel}) with ${suggestedRiskPct.toFixed(2)}% max risk${recommendedUnits ? ` (${recommendedUnits} units)` : ''}.`,
    );
    executionSteps.push(
      `Place hard Stop Loss at ${chosenSl} (strict candle-body invalidation beyond swept liquidity extreme).`,
    );
    executionSteps.push(
      `Scale 50% off at TP1 ${chosenTp1} (${rrTp1 ?? '—'}R) and immediately move Stop Loss to Breakeven (${chosenEntry}).`,
    );
    executionSteps.push(
      `Trail remaining position to Primary DOL TP2 ${chosenTp2} (${rrTp2 ?? '—'}R) and leave 15% runner for TP3 ${chosenTp3}.`,
    );
  } else if (actionVerdict === 'BUY LIMIT AT POI' || actionVerdict === 'SELL LIMIT AT POI') {
    executionSteps.push(
      `Set ${side === 'LONG' ? 'BUY LIMIT' : 'SELL LIMIT'} at ${chosenEntry} inside ${entryZoneLabel} (current price ${livePrice ?? '—'} is waiting to retrace into POI).`,
    );
    executionSteps.push(
      `Attach hard Stop Loss at ${chosenSl} (${suggestedRiskPct.toFixed(2)}% account risk${recommendedUnits ? `, ${recommendedUnits} units` : ''}) before order arms.`,
    );
    executionSteps.push(
      `Target TP1 ${chosenTp1} (${rrTp1 ?? '—'}R, move SL to BE) -> TP2 ${chosenTp2} (${rrTp2 ?? '—'}R) -> Runner ${chosenTp3}.`,
    );
    executionSteps.push(
      `Cancel pending limit if price hits TP1/ERL draw BEFORE filling your limit entry (anti-chase rule).`,
    );
  } else if (actionVerdict === 'CONDITIONAL TRIGGER') {
    executionSteps.push(
      `Wait for price to tag ${chosenEntry ?? entryZoneLabel} and print a confirmed 1M/5M ${side === 'LONG' ? 'Bullish' : 'Bearish'} CISD + MSS with displacement before pressing ${side ?? 'entry'}.`,
    );
    if (isConflict) {
      executionSteps.push(
        `Resolve Section 10 vs 5M conflict first: ${reconciliation.conditionalTriggers[0] ?? 'Wait for timeframe alignment.'}`,
      );
    }
    if (chosenSl !== null && chosenTp1 !== null) {
      executionSteps.push(
        `Once triggered, use SL ${chosenSl}, TP1 ${chosenTp1} (${rrTp1 ?? '—'}R), TP2 ${chosenTp2 ?? '—'} (${rrTp2 ?? '—'}R) at reduced ${suggestedRiskPct.toFixed(2)}% risk.`,
      );
    }
  } else {
    executionSteps.push(
      `No clean sweep, CISD, or PD array alignment present on ${input.symbol}. Preserve capital and wait for next Killzone liquidity raid.`,
    );
    if (input.ipdaLookback) {
      executionSteps.push(
        `Watch key IPDA pools: BSL ${input.ipdaLookback.nearestBsl} above and SSL ${input.ipdaLookback.nearestSsl} below Equilibrium ${input.ipdaLookback.activeEquilibrium50}.`,
      );
    }
  }

  const invalidationRule =
    dex?.invalidation ??
    parsedLevels?.invalidationRule ??
    (chosenSl !== null
      ? `Candle body close ${side === 'SHORT' ? 'above' : 'below'} ${chosenSl} invalidates setup immediately.`
      : 'No active trade risk deployed.');

  const killzoneAndIpdaSummary = [
    input.ipdaTime ? `${input.ipdaTime.nyTime} · ${input.ipdaTime.quarterlyPhase}` : null,
    input.ipdaTime?.activeMacroWindow ?? null,
    input.ipdaLookback ? `IPDA 20D ${input.ipdaLookback.activeZone} (EQ ${input.ipdaLookback.activeEquilibrium50})` : null,
  ]
    .filter(Boolean)
    .join(' | ') || dex?.sessionKillzone || 'Active Session';

  const executiveVerdictLine =
    actionVerdict === 'STAND ASIDE'
      ? `${input.symbol}: Stand Aside — ${macroBlackout ? 'Macro blackout active' : 'no validated sweep/CISD structure yet'}.`
      : `${input.symbol} [${actionVerdict}] (${confidenceScore}/10 via ${selectedEntryModel}): Entry ${chosenEntry ?? '—'} | SL ${chosenSl ?? '—'} | TP1 ${chosenTp1 ?? '—'} (${rrTp1 ?? '—'}R) | TP2 ${chosenTp2 ?? '—'} (${rrTp2 ?? '—'}R).`;

  const canStagePaper =
    !macroBlackout &&
    !isConflict &&
    !mcRiskBlocked &&
    (actionVerdict === 'EXECUTE BUY' ||
      actionVerdict === 'EXECUTE SELL' ||
      actionVerdict === 'BUY LIMIT AT POI' ||
      actionVerdict === 'SELL LIMIT AT POI') &&
    side !== null &&
    chosenEntry !== null &&
    chosenSl !== null;

  return {
    symbol: input.symbol,
    generatedAtUtc: new Date().toISOString(),
    livePrice,
    precision,
    actionVerdict,
    bias: chosenBias,
    side,
    confidenceScore,
    selectedEntryModel,
    htfConsensus,
    mtfBiasStack,
    entryPrice: chosenEntry,
    entryZoneLabel,
    stopLoss: chosenSl,
    tp1: chosenTp1,
    tp2: chosenTp2,
    tp3: chosenTp3,
    rrTp1,
    rrTp2,
    rrTp3,
    suggestedRiskPct,
    recommendedUnits,
    monteCarloWinPct,
    expectedValueR,
    killzoneAndIpdaSummary,
    reconciliation,
    engineVotes,
    executionSteps,
    invalidationRule,
    memoryContextNote,
    executiveVerdictLine,
    canStagePaper,
    fourHourPo3: po3,
    coupledMtf: cm,
  };
}
