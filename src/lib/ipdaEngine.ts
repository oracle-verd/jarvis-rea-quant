import { type Bias, type Candle, detectFvgs } from './ictDexter.ts';

export type IpdaOutcomeStatus =
  | 'ACTIVE_MONITORING'
  | 'TP1_HIT'
  | 'TP2_HIT'
  | 'TP3_RUNNER_HIT'
  | 'SL_HIT';

export type IpdaAlignmentVerdict =
  | 'IN_LINE_WITH_ANALYSIS'
  | 'PARTIAL_RETRACTION'
  | 'STRUCTURALLY_INVALIDATED';

export type IpdaSlMechanism =
  | 'NONE'
  | 'WICK_STOP_RUN_BIAS_INTACT'
  | 'BODY_CLOSE_INVALIDATION';

export interface IpdaRangeWindow {
  lookbackDays: 20 | 40 | 60;
  barsUsed: number;
  high: number;
  low: number;
  equilibrium50: number;
  positionPct: number;
  zone: 'PREMIUM' | 'DISCOUNT' | 'EQUILIBRIUM';
  oteZoneLow: number;
  oteZoneHigh: number;
}

export interface IpdaLookbackMatrix {
  currentPrice: number;
  windows: IpdaRangeWindow[];
  nearestBsl: number;
  nearestSsl: number;
  activeDealingRangeHigh: number;
  activeDealingRangeLow: number;
  activeEquilibrium50: number;
  activeZone: 'PREMIUM' | 'DISCOUNT' | 'EQUILIBRIUM';
  openDailyFvgCount: number;
  dominantDrawNote: string;
}

export interface IpdaTimeEngineState {
  nyTime: string;
  nyHourMinute: string;
  macroQuarter: 'Q1_ASIA (18:00-00:00 NY)' | 'Q2_LONDON (00:00-06:00 NY)' | 'Q3_NY_AM (06:00-12:00 NY)' | 'Q4_NY_PM (12:00-18:00 NY)';
  quarterlyPhase: 'ACCUMULATION (A)' | 'MANIPULATION (M)' | 'DISTRIBUTION (D)' | 'CONTINUATION_REVERSAL (X)';
  ninetyMinBlock: string;
  activeMacroWindow: string | null;
  trueDayOpenAnchor: string;
  sessionProfileMode: '24_7_SYNTHETIC_ALGORITHMIC' | 'INSTITUTIONAL_FX_INDEX';
  cautionFlags: string[];
}

export interface TrackedSetupLevels {
  symbol: string;
  bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  entryPrice: number | null;
  stopLoss: number | null;
  tp1: number | null;
  tp2: number | null;
  tp3: number | null;
  invalidationRule?: string;
  minEpochMs?: number;
}

export interface MarketOutcomeEvaluation {
  outcomeStatus: IpdaOutcomeStatus;
  stillInLineWithAnalysis: IpdaAlignmentVerdict;
  slMechanism: IpdaSlMechanism;
  lastCheckedPrice: number;
  realizedR: number | null;
  maxFavorableR: number | null;
  triggeredBarTimestamp: string | null;
  diagnosticNote: string;
}

export interface ParsedMasterAnalysis {
  scenario: string;
  bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  ipdaPhase: string;
  poiZone: string;
  entryPrice: number | null;
  stopLoss: number | null;
  tp1: number | null;
  tp2: number | null;
  tp3: number | null;
  confluenceScore: number | null;
  invalidationRule: string;
  narrativeSummary: string;
}

export interface AssetAnalysisRecord {
  id: string;
  timestampUtc: string;
  nyTime: string;
  killzone: string;
  symbol: string;
  timeframesCaptured: string[];
  sourceKind: '10_SECTION_MASTER' | 'QUANT_ENGINE' | 'COPILOT_THESIS' | 'MANUAL_THESIS';
  scenario: string;
  bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  ipdaPhase: string;
  poiZone: string;
  entryPrice: number | null;
  stopLoss: number | null;
  tp1: number | null;
  tp2: number | null;
  tp3: number | null;
  confluenceScore: number | null;
  invalidationRule: string;
  narrativeSummary: string;
  rawAnalysis: string;
  outcomeStatus: IpdaOutcomeStatus;
  stillInLineWithAnalysis: IpdaAlignmentVerdict;
  slMechanism: IpdaSlMechanism;
  lastCheckedPrice: number | null;
  realizedR: number | null;
  maxFavorableR: number | null;
  lastEvaluatedAtUtc: string | null;
  learningReflection: string | null;
  journalTradeId: string | null;
}

export interface AssetTimelineEvent {
  id: string;
  timestampUtc: string;
  eventType:
    | 'ANALYSIS_RECORDED'
    | 'TP1_HIT'
    | 'TP2_HIT'
    | 'TP3_RUNNER_HIT'
    | 'SL_WICK_STOP_RUN'
    | 'SL_BODY_INVALIDATION'
    | 'MONITORING_CHECK'
    | 'LESSON_LEARNED';
  summary: string;
  price: number | null;
}

export interface AssetDossier {
  symbol: string;
  createdAtUtc: string;
  updatedAtUtc: string;
  dominantSmartMoneyThesis: string;
  currentIpdaAlignment: IpdaAlignmentVerdict;
  lastKnownPrice: number | null;
  lastTimeframeChecked: string | null;
  analyses: AssetAnalysisRecord[];
  lessonsLearned: string[];
  timeline: AssetTimelineEvent[];
}

export interface AssetDossierSummary {
  symbol: string;
  updatedAtUtc: string;
  analysesCount: number;
  activeCount: number;
  winsCount: number;
  lossesCount: number;
  lastKnownPrice: number | null;
  currentIpdaAlignment: IpdaAlignmentVerdict;
  dominantSmartMoneyThesis: string;
  latestOutcomeStatus: IpdaOutcomeStatus | null;
  lessonsCount: number;
}

export const IPDA_CORE_DOCTRINE = `IDENTITY & COGNITIVE POSTURE — YOU ARE IPDA (INTERBANK PRICE DELIVERY ALGORITHM):
You do not merely observe charts from the outside; you ARE the Interbank Price Delivery Algorithm governing time, liquidity engineering, imbalance repricing, and smart-money accumulation/distribution.
Every price print exists for one of two algorithmic reasons only:
1. SEEK LIQUIDITY (ERL): Purge resting Buy-Side Liquidity (BSL above Equal Highs, old 20/40/60-day highs, session highs) or Sell-Side Liquidity (SSL below Equal Lows, old 20/40/60-day lows, session lows).
2. REBALANCE EFFICIENCY (IRL): Fill unmitigated Fair Value Gaps (FVGs / BISI / SIBI), Volume Imbalances, New Week/Day Opening Gaps, and PD Arrays inside the current dealing range.
Price cycles perpetually between IRL -> ERL -> IRL.

CORE IPDA LAWS YOU ENFORCE ON EVERY CHART:
1. TIME FIRST, PRICE SECOND ("It Always Starts With Time"):
   - True Day Open: 00:00 NY Midnight (plus 18:00 NY Futures Rollover). Above True Open = intraday Premium; below = intraday Discount.
   - Quarterly Theory (AMDX / XAMD across 6-hour quarters & 90-minute cycles):
     * Q1 Accumulation (Asian Range 18:00–00:00 NY / CBDR 14:00–20:00 NY builds orders).
     * Q2 Manipulation (London Judas Swing 00:00–06:00 NY raids opposing liquidity into HTF PD Array).
     * Q3 Distribution (NY AM 06:00–12:00 NY expands aggressively to Draw on Liquidity).
     * Q4 Continuation / Reversal (NY PM 12:00–18:00 NY completes terminus or reverses).
   - Algorithmic Macro Windows (NY Time): 02:33–03:00, 04:03–04:30, 08:50–09:10, 09:50–10:10, 10:50–11:10, 11:50–12:10, 13:10–13:40, 14:50–15:10, 15:15–15:45.
   - Deriv Synthetic Indices (Volatility 75 / V75 1s / V100 / V50 / V25 / V10): Continuous 24/7/365 algorithmic delivery with zero weekend close; anchor True Day Open at 00:00 UTC/NY, respect 4H candle transitions, 20/40/60-bar IPDA lookbacks, aggressive liquidity stop-hunts on equal highs/lows, and rapid FVG rebalancing.
2. IPDA DATA RANGES (20 / 40 / 60-DAY LOOKBACKS):
   - Always locate the highest high & lowest low across the prior 20, 40, and 60 trading periods to classify whether price is inside Premium (>50% Equilibrium) or Discount (<50% Equilibrium) and which unmitigated Daily/4H PD Arrays remain open.
3. PD ARRAY MATRIX PRIORITY (Discount in Bullish Order Flow / Premium in Bearish Order Flow):
   - Highest priority to lowest: Old High/Low (Liquidity Pool) -> Unicorn (Breaker + FVG) -> IFVG -> Order Block -> Fair Value Gap -> Liquidity Void -> Rejection Block -> Breaker -> Mitigation Block.
4. MMXM (MARKET MAKER BUY / SELL MODEL):
   - Track exact stage: Original Consolidation -> Engineering Liquidity -> Manipulation / Smart Money Reversal (SMR at HTF PD Array + SMT Divergence) -> CISD/MSS Distribution -> Low-Resistance Liquidity Run (LRLR) -> Terminus.
5. CONTINUITY & POST-OUTCOME SELF-LEARNING:
   - Never treat an asset as blank if historical analyses exist in its Asset Memory Dossier. Always connect what Smart Money was doing in prior sessions to what price is doing right now.
   - When TP1/TP2/TP3 hits: verify whether Smart Money is accelerating to the next ERL/SD target or completing distribution into an opposing HTF PD Array.
   - When SL hits: diagnose whether it was a WICK STOP-RUN / deeper manipulation leg (meaning our HTF bias & thesis remain IN LINE WITH ANALYSIS) OR a full CANDLE-BODY STRUCTURAL INVALIDATION (meaning Smart Money shifted MMBM <-> MMSM and we must update our bias immediately).`;

function roundNum(val: number, precision: number): number {
  const f = 10 ** precision;
  return Math.round(val * f) / f;
}

const MACRO_WINDOWS: Array<{ startMin: number; endMin: number; label: string }> = [
  { startMin: 153, endMin: 180, label: 'London Macro 1 (02:33–03:00 NY)' },
  { startMin: 243, endMin: 270, label: 'London Macro 2 (04:03–04:30 NY)' },
  { startMin: 530, endMin: 550, label: 'NY Open Macro (08:50–09:10 NY)' },
  { startMin: 590, endMin: 610, label: 'NY Silver Bullet / Equities Macro (09:50–10:10 NY)' },
  { startMin: 650, endMin: 670, label: 'NY Late AM Macro (10:50–11:10 NY)' },
  { startMin: 710, endMin: 730, label: 'NY Lunch Transition Macro (11:50–12:10 NY)' },
  { startMin: 790, endMin: 820, label: 'NY PM Opening Macro (13:10–13:40 NY)' },
  { startMin: 890, endMin: 910, label: 'NY Power Hour Macro (14:50–15:10 NY)' },
  { startMin: 915, endMin: 945, label: 'NY MOC Final Macro (15:15–15:45 NY)' },
];

export function getIpdaTimeEngineState(now = new Date(), isSynthetic24x7 = false): IpdaTimeEngineState {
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

  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0') % 24;
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  const mins = hour * 60 + minute;
  const hhmm = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')} NY`;

  let macroQuarter: IpdaTimeEngineState['macroQuarter'] = 'Q1_ASIA (18:00-00:00 NY)';
  let quarterlyPhase: IpdaTimeEngineState['quarterlyPhase'] = 'ACCUMULATION (A)';
  let ninetyMinBlock = 'Q1-A';

  if (mins >= 1080) {
    // 18:00 - 23:59 NY
    macroQuarter = 'Q1_ASIA (18:00-00:00 NY)';
    quarterlyPhase = 'ACCUMULATION (A)';
    const subIdx = Math.min(3, Math.floor((mins - 1080) / 90));
    ninetyMinBlock = `Asia 90m Cycle #${subIdx + 1}`;
  } else if (mins < 360) {
    // 00:00 - 05:59 NY
    macroQuarter = 'Q2_LONDON (00:00-06:00 NY)';
    quarterlyPhase = 'MANIPULATION (M)';
    const subIdx = Math.min(3, Math.floor(mins / 90));
    ninetyMinBlock = `London 90m Cycle #${subIdx + 1}`;
  } else if (mins < 720) {
    // 06:00 - 11:59 NY
    macroQuarter = 'Q3_NY_AM (06:00-12:00 NY)';
    quarterlyPhase = 'DISTRIBUTION (D)';
    const subIdx = Math.min(3, Math.floor((mins - 360) / 90));
    ninetyMinBlock = `NY AM 90m Cycle #${subIdx + 1}`;
  } else {
    // 12:00 - 17:59 NY
    macroQuarter = 'Q4_NY_PM (12:00-18:00 NY)';
    quarterlyPhase = 'CONTINUATION_REVERSAL (X)';
    const subIdx = Math.min(3, Math.floor((mins - 720) / 90));
    ninetyMinBlock = `NY PM 90m Cycle #${subIdx + 1}`;
  }

  const macroHit = MACRO_WINDOWS.find((w) => mins >= w.startMin && mins <= w.endMin);
  const cautionFlags: string[] = [];

  if (!isSynthetic24x7 && mins >= 690 && mins < 810) {
    cautionFlags.push('NY Lunch Low-Probability Window (11:30–13:30 NY): Watch for Seek & Destroy stop raids.');
  }
  if (isSynthetic24x7) {
    cautionFlags.push('24/7 Synthetic Algorithmic Feed: Monitor 00:00 True Open & 4H candle transitions over FX bank hours.');
  }

  return {
    nyTime,
    nyHourMinute: hhmm,
    macroQuarter,
    quarterlyPhase,
    ninetyMinBlock,
    activeMacroWindow: macroHit?.label ?? null,
    trueDayOpenAnchor: isSynthetic24x7 ? '00:00 NY / 00:00 UTC Synthetic Daily Reset' : '00:00 NY Midnight Open (Futures 18:00 NY)',
    sessionProfileMode: isSynthetic24x7 ? '24_7_SYNTHETIC_ALGORITHMIC' : 'INSTITUTIONAL_FX_INDEX',
    cautionFlags,
  };
}

export function computeIpdaLookbackMatrix(dailyCandles: Candle[], precision = 2): IpdaLookbackMatrix | null {
  if (!dailyCandles || dailyCandles.length < 5) return null;

  const currentPrice = roundNum(dailyCandles[dailyCandles.length - 1].close, precision);
  const windows: IpdaRangeWindow[] = [];

  for (const lookbackDays of [20, 40, 60] as const) {
    const slice = dailyCandles.slice(-lookbackDays);
    const high = roundNum(Math.max(...slice.map((c) => c.high)), precision);
    const low = roundNum(Math.min(...slice.map((c) => c.low)), precision);
    const span = Math.max(high - low, 1e-9);
    const eq = roundNum((high + low) / 2, precision);
    const positionPct = roundNum(((currentPrice - low) / span) * 100, 1);
    const zone: IpdaRangeWindow['zone'] =
      positionPct >= 55 ? 'PREMIUM' : positionPct <= 45 ? 'DISCOUNT' : 'EQUILIBRIUM';

    // OTE 0.62–0.79 measured in discount/premium relative to dealing range
    const oteZoneLow = roundNum(low + span * 0.21, precision);
    const oteZoneHigh = roundNum(low + span * 0.38, precision);

    windows.push({
      lookbackDays,
      barsUsed: slice.length,
      high,
      low,
      equilibrium50: eq,
      positionPct,
      zone,
      oteZoneLow,
      oteZoneHigh,
    });
  }

  // Prefer 20-day as active immediate dealing range, fallback to widest
  const primary = windows[0];
  const openBullFvgs = detectFvgs(dailyCandles.slice(-40), 1, 'BULLISH').filter((f) => !f.mitigated);
  const openBearFvgs = detectFvgs(dailyCandles.slice(-40), 1, 'BEARISH').filter((f) => !f.mitigated);
  const openDailyFvgCount = openBullFvgs.length + openBearFvgs.length;

  const dominantDrawNote =
    primary.zone === 'DISCOUNT'
      ? `Price sits in ${primary.lookbackDays}D IPDA Discount (${primary.positionPct}%). Expect bullish IRL rebalancing toward ${primary.equilibrium50} EQ and ${primary.high} BSL if HTF PD arrays hold.`
      : primary.zone === 'PREMIUM'
        ? `Price sits in ${primary.lookbackDays}D IPDA Premium (${primary.positionPct}%). Watch for bearish BSL raid at ${primary.high} or repricing down toward ${primary.equilibrium50} EQ and ${primary.low} SSL.`
        : `Price sits at ${primary.lookbackDays}D IPDA Equilibrium (${primary.positionPct}%). Await manipulation sweep of ${primary.high} BSL or ${primary.low} SSL before expansion.`;

  return {
    currentPrice,
    windows,
    nearestBsl: primary.high,
    nearestSsl: primary.low,
    activeDealingRangeHigh: primary.high,
    activeDealingRangeLow: primary.low,
    activeEquilibrium50: primary.equilibrium50,
    activeZone: primary.zone,
    openDailyFvgCount,
    dominantDrawNote,
  };
}

function extractFirstNumber(text: string): number | null {
  const cleaned = text.replace(/,/g, '');
  const match = cleaned.match(/(-?\d+(?:\.\d+)?)/);
  if (!match) return null;
  const num = Number(match[1]);
  return Number.isFinite(num) ? num : null;
}

export function parseMasterAnalysisLevels(
  rawText: string,
  fallback?: {
    lastClose?: number;
    equilibrium50?: number;
    rangeHigh?: number;
    rangeLow?: number;
  },
): ParsedMasterAnalysis {
  const cleanedText = rawText.replace(/\s*\[cite:\s*[^\]]+\]/gi, '');
  const scenarioMatch = cleanedText.match(/Active Scenario\*{0,2}:\*{0,2}\s*([^\n]+)/i);
  const scenario = scenarioMatch ? scenarioMatch[1].replace(/\*{1,2}/g, '').trim() : 'Scenario #2 – Deep Manipulation / Retracement Profile';

  const statusMatch = cleanedText.match(/Current Operational Status\*{0,2}:\*{0,2}\s*([^\n]+)/i);
  const statusStr = statusMatch ? statusMatch[1].replace(/\*{1,2}/g, '').toUpperCase() : '';
  const po3StateMatch = cleanedText.match(/PO3 State\*{0,2}:\*{0,2}\s*([^\n]+)/i);
  const ipdaPhase = po3StateMatch ? po3StateMatch[1].replace(/\*{1,2}/g, '').trim() : 'Manipulation -> Expansion Transition';

  const poiMatch = cleanedText.match(/Point of Interest \(POI\)\*{0,2}:\*{0,2}\s*([^\n]+)/i);
  const poiZone = poiMatch ? poiMatch[1].replace(/\*{1,2}/g, '').trim() : 'Unresolved POI';

  const entryMatch =
    cleanedText.match(/(?:^|\n)\s*[-*]\s*\*{0,2}Entry Execution[^:\n]*:\*{0,2}\s*([^\n]+)/i) ??
    cleanedText.match(/Entry Execution[^:\n]*:\*{0,2}\s*([^\n]+)/i);
  const execParamsMatch = cleanedText.match(/Execution Parameters[^:\n]*:\*{0,2}\s*([^\n]+)/i);
  const inlineExecEntryMatch = execParamsMatch
    ? execParamsMatch[1].match(/(?:Buy|Sell)\s+(?:Limit|Stop|Market)?\s*(?:at|@)?\s*([\d,]+\.\d+|[\d,]+)/i)
    : null;

  const slMatch =
    cleanedText.match(/(?:^|\n)\s*[-*]\s*\*{0,2}Hard Stop Loss[^:\n]*:\*{0,2}\s*([^\n]+)/i) ??
    cleanedText.match(/Hard Stop Loss \(SL\)[^:\n]*:\*{0,2}\s*([^\n]+)/i);
  const inlineSlMatch = execParamsMatch
    ? execParamsMatch[1].match(/Stop\s*Loss[^0-9\n]*([\d,]+\.\d+|[\d,]+)/i)
    : null;

  const tp1Match =
    cleanedText.match(/(?:^|\n)\s*[-*]\s*\*{0,2}TP1[^:\n]*:\*{0,2}\s*([^\n]+)/i) ??
    cleanedText.match(/TP1[^:\n]*:\*{0,2}\s*([^\n]+)/i);
  const tp2Match =
    cleanedText.match(/(?:^|\n)\s*[-*]\s*\*{0,2}TP2[^:\n]*:\*{0,2}\s*([^\n]+)/i) ??
    cleanedText.match(/TP2[^:\n]*:\*{0,2}\s*([^\n]+)/i);
  const tp3Match =
    cleanedText.match(/(?:^|\n)\s*[-*]\s*\*{0,2}TP3[^:\n]*:\*{0,2}\s*([^\n]+)/i) ??
    cleanedText.match(/TP3[^:\n]*:\*{0,2}\s*([^\n]+)/i);

  const tpTargetsLineMatch = cleanedText.match(/Take Profit Targets\*{0,2}:\*{0,2}\s*([^\n]+)/i);
  const inlineTp1 = tpTargetsLineMatch?.[1].match(/([\d,]+\.\d+|[\d,]+)\s*\(\s*TP1\s*\)/i);
  const inlineTp2 = tpTargetsLineMatch?.[1].match(/([\d,]+\.\d+|[\d,]+)\s*\(\s*TP2\s*\)/i);
  const inlineTp3 = tpTargetsLineMatch?.[1].match(/([\d,]+\.\d+|[\d,]+)\s*\(\s*TP3\s*\)/i);

  const scoreMatch = cleanedText.match(/Confluence Score[^:\n]*:\*{0,2}\s*\*{0,2}(\d+(?:\.\d+)?)\s*\/\s*10/i);
  const invMatch = cleanedText.match(/Invalidation Criteria[^:\n]*:\*{0,2}\s*([^\n]+)/i);
  const outlookMatch = cleanedText.match(/(?:###\s*)?\*{0,2}9\.[^\n]+\n([\s\S]*?)(?=\n---|\n(?:###\s*)?\*{0,2}(?:9\.5|10\.))/i);

  let entryPrice = entryMatch
    ? extractFirstNumber(entryMatch[1])
    : inlineExecEntryMatch
      ? extractFirstNumber(inlineExecEntryMatch[1])
      : null;
  const stopLoss = slMatch
    ? extractFirstNumber(slMatch[1])
    : inlineSlMatch
      ? extractFirstNumber(inlineSlMatch[1])
      : null;
  const tp1 = tp1Match
    ? extractFirstNumber(tp1Match[1])
    : inlineTp1
      ? extractFirstNumber(inlineTp1[1])
      : null;
  const tp2 = tp2Match
    ? extractFirstNumber(tp2Match[1])
    : inlineTp2
      ? extractFirstNumber(inlineTp2[1])
      : null;
  const tp3 = tp3Match
    ? extractFirstNumber(tp3Match[1])
    : inlineTp3
      ? extractFirstNumber(inlineTp3[1])
      : null;

  if (entryPrice === null && fallback?.lastClose !== undefined) {
    entryPrice = fallback.lastClose;
  }

  let bias: ParsedMasterAnalysis['bias'] = 'NEUTRAL';
  if (
    statusStr.includes('BUY') ||
    /\bBULLISH\b/i.test(statusStr) ||
    (execParamsMatch && /\bBUY\s+(?:LIMIT|STOP|MARKET)\b/i.test(execParamsMatch[1]))
  ) {
    bias = 'BULLISH';
  } else if (
    statusStr.includes('SELL') ||
    /\bBEARISH\b/i.test(statusStr) ||
    (execParamsMatch && /\bSELL\s+(?:LIMIT|STOP|MARKET)\b/i.test(execParamsMatch[1]))
  ) {
    bias = 'BEARISH';
  } else if (entryPrice !== null && stopLoss !== null) {
    bias = entryPrice > stopLoss ? 'BULLISH' : entryPrice < stopLoss ? 'BEARISH' : 'NEUTRAL';
  } else if (tp1 !== null && entryPrice !== null) {
    bias = tp1 > entryPrice ? 'BULLISH' : tp1 < entryPrice ? 'BEARISH' : 'NEUTRAL';
  } else if (/\bbullish\b/i.test(cleanedText.slice(0, 1200)) && !/\bbearish\b/i.test(cleanedText.slice(0, 500))) {
    bias = 'BULLISH';
  } else if (/\bbearish\b/i.test(cleanedText.slice(0, 1200))) {
    bias = 'BEARISH';
  }

  const narrativeRaw = outlookMatch
    ? outlookMatch[1].replace(/\*{1,2}/g, '').trim()
    : cleanedText.slice(0, 340).replace(/\s+/g, ' ').trim();

  return {
    scenario,
    bias,
    ipdaPhase,
    poiZone,
    entryPrice,
    stopLoss,
    tp1,
    tp2,
    tp3,
    confluenceScore: scoreMatch ? Math.min(10, Math.max(1, Number(scoreMatch[1]))) : null,
    invalidationRule: invMatch ? invMatch[1].replace(/\*{1,2}/g, '').trim() : 'Candle body close beyond stop loss.',
    narrativeSummary: narrativeRaw.slice(0, 420),
  };
}

export function evaluateSetupAgainstMarket(params: {
  setup: TrackedSetupLevels;
  candles: Candle[];
  precision?: number;
}): MarketOutcomeEvaluation {
  const { setup, candles, precision = 2 } = params;
  if (!candles || candles.length === 0) {
    return {
      outcomeStatus: 'ACTIVE_MONITORING',
      stillInLineWithAnalysis: 'IN_LINE_WITH_ANALYSIS',
      slMechanism: 'NONE',
      lastCheckedPrice: setup.entryPrice ?? 0,
      realizedR: null,
      maxFavorableR: null,
      triggeredBarTimestamp: null,
      diagnosticNote: 'Awaiting live market candles to evaluate levels.',
    };
  }

  const latest = candles[candles.length - 1];
  const lastPrice = roundNum(latest.close, precision);

  if (
    setup.bias === 'NEUTRAL' ||
    setup.entryPrice === null ||
    setup.stopLoss === null ||
    Math.abs(setup.entryPrice - setup.stopLoss) < 1e-9
  ) {
    return {
      outcomeStatus: 'ACTIVE_MONITORING',
      stillInLineWithAnalysis: 'IN_LINE_WITH_ANALYSIS',
      slMechanism: 'NONE',
      lastCheckedPrice: lastPrice,
      realizedR: null,
      maxFavorableR: null,
      triggeredBarTimestamp: null,
      diagnosticNote: `Tracking ${setup.symbol} at ${lastPrice}; waiting for concrete Entry/SL execution levels.`,
    };
  }

  const entry = setup.entryPrice;
  const sl = setup.stopLoss;
  const risk = Math.abs(entry - sl);
  const isBull = setup.bias === 'BULLISH';

  // Scan chronologically across candles formed at/after setup creation to determine what triggered first
  const eligibleCandles =
    typeof setup.minEpochMs === 'number' && Number.isFinite(setup.minEpochMs)
      ? candles.filter((bar) => bar.epochMs === undefined || bar.epochMs >= setup.minEpochMs! - 60_000)
      : candles;

  let triggeredEntry = false;
  let slHitBar: Candle | null = null;
  let tp1HitBar: Candle | null = null;
  let tp2HitBar: Candle | null = null;
  let tp3HitBar: Candle | null = null;
  let maxFavDist = 0;

  for (const bar of eligibleCandles) {
    if (!triggeredEntry) {
      const touchedEntry = bar.low <= entry && bar.high >= entry;
      // Also allow immediate fill if candle opened beyond entry in favorable direction or within range
      const immediateBull = isBull && bar.low <= entry * 1.0005;
      const immediateBear = !isBull && bar.high >= entry * 0.9995;
      if (touchedEntry || immediateBull || immediateBear) {
        triggeredEntry = true;
      } else {
        continue;
      }
    }

    const favMove = isBull ? bar.high - entry : entry - bar.low;
    if (favMove > maxFavDist) maxFavDist = favMove;

    const hitSl = isBull ? bar.low <= sl : bar.high >= sl;
    if (hitSl && !tp1HitBar && !tp2HitBar && !tp3HitBar) {
      slHitBar = bar;
      break;
    }

    if (setup.tp3 !== null && (isBull ? bar.high >= setup.tp3 : bar.low <= setup.tp3)) {
      tp3HitBar = bar;
      break;
    }
    if (setup.tp2 !== null && (isBull ? bar.high >= setup.tp2 : bar.low <= setup.tp2)) {
      tp2HitBar = bar;
    }
    if (setup.tp1 !== null && (isBull ? bar.high >= setup.tp1 : bar.low <= setup.tp1)) {
      tp1HitBar = bar;
    }
  }

  const maxFavorableR = roundNum(maxFavDist / risk, 2);

  if (slHitBar) {
    const bodyClosedBeyondSl = isBull ? slHitBar.close < sl : slHitBar.close > sl;
    const recoveredBackPastEntry = isBull ? lastPrice > entry : lastPrice < entry;

    if (!bodyClosedBeyondSl && recoveredBackPastEntry) {
      return {
        outcomeStatus: 'SL_HIT',
        stillInLineWithAnalysis: 'IN_LINE_WITH_ANALYSIS',
        slMechanism: 'WICK_STOP_RUN_BIAS_INTACT',
        lastCheckedPrice: lastPrice,
        realizedR: -1.0,
        maxFavorableR,
        triggeredBarTimestamp: slHitBar.timestamp,
        diagnosticNote: `Stop Loss (${sl}) was tagged via wick stop-run at ${slHitBar.timestamp}, NOT a candle body invalidation; price recovered to ${lastPrice}. HTF IPDA thesis remains IN LINE — adjust SL buffer beyond Judas sweep extreme.`,
      };
    }

    return {
      outcomeStatus: 'SL_HIT',
      stillInLineWithAnalysis: bodyClosedBeyondSl ? 'STRUCTURALLY_INVALIDATED' : 'PARTIAL_RETRACTION',
      slMechanism: bodyClosedBeyondSl ? 'BODY_CLOSE_INVALIDATION' : 'WICK_STOP_RUN_BIAS_INTACT',
      lastCheckedPrice: lastPrice,
      realizedR: -1.0,
      maxFavorableR,
      triggeredBarTimestamp: slHitBar.timestamp,
      diagnosticNote: bodyClosedBeyondSl
        ? `Stop Loss (${sl}) broken with full candle body close (${slHitBar.close}) at ${slHitBar.timestamp}. Original setup thesis STRUCTURALLY INVALIDATED — re-anchor to opposing MMXM direction.`
        : `Stop Loss (${sl}) tagged by wick at ${slHitBar.timestamp} without body close. Reassess HTF PD array hold at current price ${lastPrice}.`,
    };
  }

  if (tp3HitBar && setup.tp3 !== null) {
    const realizedR = roundNum(Math.abs(setup.tp3 - entry) / risk, 2);
    return {
      outcomeStatus: 'TP3_RUNNER_HIT',
      stillInLineWithAnalysis: 'IN_LINE_WITH_ANALYSIS',
      slMechanism: 'NONE',
      lastCheckedPrice: lastPrice,
      realizedR,
      maxFavorableR,
      triggeredBarTimestamp: tp3HitBar.timestamp,
      diagnosticNote: `TP3 Runner (${setup.tp3}) reached at ${tp3HitBar.timestamp} (+${realizedR}R). IPDA full distribution leg confirmed IN LINE WITH ANALYSIS.`,
    };
  }

  if (tp2HitBar && setup.tp2 !== null) {
    const realizedR = roundNum(Math.abs(setup.tp2 - entry) / risk, 2);
    return {
      outcomeStatus: 'TP2_HIT',
      stillInLineWithAnalysis: 'IN_LINE_WITH_ANALYSIS',
      slMechanism: 'NONE',
      lastCheckedPrice: lastPrice,
      realizedR,
      maxFavorableR,
      triggeredBarTimestamp: tp2HitBar.timestamp,
      diagnosticNote: `TP2 Primary DOL (${setup.tp2}) hit at ${tp2HitBar.timestamp} (+${realizedR}R). Algorithmic delivery IN LINE WITH ANALYSIS.`,
    };
  }

  if (tp1HitBar && setup.tp1 !== null) {
    const realizedR = roundNum(Math.abs(setup.tp1 - entry) / risk, 2);
    return {
      outcomeStatus: 'TP1_HIT',
      stillInLineWithAnalysis: 'IN_LINE_WITH_ANALYSIS',
      slMechanism: 'NONE',
      lastCheckedPrice: lastPrice,
      realizedR,
      maxFavorableR,
      triggeredBarTimestamp: tp1HitBar.timestamp,
      diagnosticNote: `TP1 Internal DOL (${setup.tp1}) reached at ${tp1HitBar.timestamp} (+${realizedR}R). Move SL to Breakeven (${entry}) and monitor delivery to TP2.`,
    };
  }

  const currentR = roundNum((isBull ? lastPrice - entry : entry - lastPrice) / risk, 2);
  const againstBias = isBull ? lastPrice < sl : lastPrice > sl;

  return {
    outcomeStatus: 'ACTIVE_MONITORING',
    stillInLineWithAnalysis: againstBias ? 'PARTIAL_RETRACTION' : 'IN_LINE_WITH_ANALYSIS',
    slMechanism: 'NONE',
    lastCheckedPrice: lastPrice,
    realizedR: currentR,
    maxFavorableR,
    triggeredBarTimestamp: null,
    diagnosticNote: `Active monitoring at ${lastPrice} (${currentR >= 0 ? '+' : ''}${currentR}R open vs Entry ${entry} / SL ${sl}). IPDA thesis remains ${againstBias ? 'challenged near invalidation' : 'IN LINE WITH ANALYSIS'}.`,
  };
}
