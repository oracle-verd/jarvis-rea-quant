export type TradeQuadrant =
  | 'GOOD_PROCESS_WIN'
  | 'GOOD_PROCESS_LOSS'
  | 'BAD_PROCESS_WIN'
  | 'BAD_PROCESS_LOSS';

export type FailureTag =
  | 'COUNTER_HTF_BIAS'
  | 'NO_LIQUIDITY_SWEEP'
  | 'WEAK_DISPLACEMENT'
  | 'NO_MSS_CONFIRMATION'
  | 'CHASING_OUTSIDE_OTE'
  | 'SD_PROJECTION_MISANCHORED'
  | 'NEWS_VOLATILITY_SPIKE'
  | 'EARLY_EXIT';

export const ALL_FAILURE_TAGS: readonly FailureTag[] = [
  'COUNTER_HTF_BIAS',
  'NO_LIQUIDITY_SWEEP',
  'WEAK_DISPLACEMENT',
  'NO_MSS_CONFIRMATION',
  'CHASING_OUTSIDE_OTE',
  'SD_PROJECTION_MISANCHORED',
  'NEWS_VOLATILITY_SPIKE',
  'EARLY_EXIT',
];

export const MIN_SAMPLE_FLOOR = 15;

export interface TradeRecord {
  id: string;
  createdAtUtc: string;
  symbol: string;
  sessionKillzone: string;
  htfBias: 'BULLISH' | 'BEARISH';
  ictStages: {
    sweep: boolean;
    displacement: boolean;
    mss: boolean;
    fvgOte: boolean;
  };
  sdAnchorHigh: number;
  sdAnchorLow: number;
  sdTargetLevel: string;
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  actualExit: number;
  rMultiple: number;
  processFollowed: boolean;
  quadrant: TradeQuadrant;
  failureTags: FailureTag[];
  notes: string;
}

export interface RuleWeightRecord {
  ruleKey: string;
  weight: number;
  pendingDelta: number;
  sampleCount: number;
  minSamplesRequired: number;
  lastUpdatedUtc: string;
  status: 'APPLIED' | 'GATED_PENDING_SAMPLES';
  rationale: string;
}

export function classifyQuadrant(processFollowed: boolean, rMultiple: number): TradeQuadrant {
  const isWin = rMultiple > 0;
  if (processFollowed && isWin) return 'GOOD_PROCESS_WIN';
  if (processFollowed && !isWin) return 'GOOD_PROCESS_LOSS';
  if (!processFollowed && isWin) return 'BAD_PROCESS_WIN';
  return 'BAD_PROCESS_LOSS';
}

export function evaluateWeightUpdateGate(params: {
  ruleKey: string;
  currentWeight: number;
  proposedDelta: number;
  evidenceSampleCount: number;
  minSamplesRequired?: number;
  rationale: string;
}): RuleWeightRecord {
  const minSamples = Math.max(MIN_SAMPLE_FLOOR, params.minSamplesRequired ?? 20);
  const gatePassed = params.evidenceSampleCount >= minSamples;
  const nextWeight = gatePassed
    ? Math.round(Math.max(0.1, Math.min(3.0, params.currentWeight + params.proposedDelta)) * 1000) / 1000
    : params.currentWeight;

  return {
    ruleKey: params.ruleKey,
    weight: nextWeight,
    pendingDelta: gatePassed ? 0 : params.proposedDelta,
    sampleCount: params.evidenceSampleCount,
    minSamplesRequired: minSamples,
    lastUpdatedUtc: new Date().toISOString(),
    status: gatePassed ? 'APPLIED' : 'GATED_PENDING_SAMPLES',
    rationale: params.rationale,
  };
}

export function computeJournalStats(trades: TradeRecord[]): {
  totalTrades: number;
  winRatePct: number;
  processAdherencePct: number;
  expectancyR: number;
  quadrants: Record<TradeQuadrant, number>;
  failureTagCounts: Partial<Record<FailureTag, number>>;
} {
  const quadrants: Record<TradeQuadrant, number> = {
    GOOD_PROCESS_WIN: 0,
    GOOD_PROCESS_LOSS: 0,
    BAD_PROCESS_WIN: 0,
    BAD_PROCESS_LOSS: 0,
  };
  const failureTagCounts: Partial<Record<FailureTag, number>> = {};

  if (trades.length === 0) {
    return {
      totalTrades: 0,
      winRatePct: 0,
      processAdherencePct: 0,
      expectancyR: 0,
      quadrants,
      failureTagCounts,
    };
  }

  let wins = 0;
  let processOk = 0;
  let totalR = 0;

  for (const t of trades) {
    if (t.rMultiple > 0) wins++;
    if (t.processFollowed) processOk++;
    totalR += t.rMultiple;
    quadrants[t.quadrant] = (quadrants[t.quadrant] ?? 0) + 1;
    for (const tag of t.failureTags) {
      failureTagCounts[tag] = (failureTagCounts[tag] ?? 0) + 1;
    }
  }

  return {
    totalTrades: trades.length,
    winRatePct: Math.round((wins / trades.length) * 1000) / 10,
    processAdherencePct: Math.round((processOk / trades.length) * 1000) / 10,
    expectancyR: Math.round((totalR / trades.length) * 100) / 100,
    quadrants,
    failureTagCounts,
  };
}
