import { type IctSetupAnalysis } from './ictDexter.ts';
import { type Coupled15m5m1mAnalysis } from './ictPo3MtfEngine.ts';
import { type ParsedMasterAnalysis } from './ipdaEngine.ts';

export type ModelDirection = 'BUY' | 'SELL' | 'WAIT';

export type ReconciliationStatus =
  | 'ALIGNED_EXECUTION'
  | 'TIMEFRAME_CONFLICT_STANDBY'
  | 'ONE_SIDED_PENDING'
  | 'BOTH_STANDBY';

export interface Section10PlanInput {
  operationalStatus?: string | null;
  parsedLevels?: ParsedMasterAnalysis | null;
}

export interface CrossModelReconciliation {
  symbol: string;
  status: ReconciliationStatus;
  conflictSeverity: 'NONE' | 'MODERATE' | 'HIGH';
  effectiveAction: 'EXECUTE_WITH_GUARDRAIL' | 'NO_TRADE_WAIT' | 'AWAIT_CONFIRMATION';
  headline: string;
  badgeLabel: string;
  section10Direction: ModelDirection;
  dexterDirection: ModelDirection;
  section10Summary: string;
  dexterSummary: string;
  acknowledgmentNote: string;
  conditionalTriggers: string[];
  sharedInvalidationNote: string;
}

function formatPrice(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return String(val);
}

export function inferSection10Direction(input?: Section10PlanInput | null): ModelDirection {
  if (!input) return 'WAIT';
  const statusUpper = String(input.operationalStatus ?? '').toUpperCase();
  if (statusUpper.includes('NO_TRADE_WAIT')) {
    return 'WAIT';
  }
  if (statusUpper.includes('BUY') || statusUpper.includes('LONG')) return 'BUY';
  if (statusUpper.includes('SELL') || statusUpper.includes('SHORT')) return 'SELL';

  const hasValidPlan =
    input.parsedLevels?.entryPrice !== null &&
    input.parsedLevels?.entryPrice !== undefined &&
    input.parsedLevels?.stopLoss !== null &&
    input.parsedLevels?.stopLoss !== undefined;

  if (statusUpper.includes('LIMIT') || statusUpper.includes('PENDING')) {
    if (hasValidPlan && input.parsedLevels?.bias === 'BULLISH') return 'BUY';
    if (hasValidPlan && input.parsedLevels?.bias === 'BEARISH') return 'SELL';
    return 'WAIT';
  }

  if (statusUpper.includes('STANDBY') || statusUpper.includes('WAIT')) {
    return 'WAIT';
  }

  const bias = input.parsedLevels?.bias;
  if (bias === 'BULLISH' && hasValidPlan) return 'BUY';
  if (bias === 'BEARISH' && hasValidPlan) return 'SELL';
  return 'WAIT';
}

export function inferDexterDirection(analysis?: IctSetupAnalysis | null): ModelDirection {
  if (!analysis || !analysis.ok) return 'WAIT';
  if (analysis.verdict === 'BULLISH') return 'BUY';
  if (analysis.verdict === 'BEARISH') return 'SELL';
  if (analysis.actionState === 'LIMIT_AT_POI' || analysis.actionState === 'EXECUTE_NOW') {
    if (analysis.ltfBias === 'BULLISH') return 'BUY';
    if (analysis.ltfBias === 'BEARISH') return 'SELL';
  }
  return 'WAIT';
}

/**
 * Formats the deterministic 5M ICT 2022 + DexterLab SD model state so Gemini's
 * 10-Section Master Standard report directly acknowledges & reconciles against it.
 */
export function formatDexterLabContextForPrompt(
  analysis?: IctSetupAnalysis | null,
  symbolOverride?: string,
): string {
  if (!analysis || !analysis.ok) return '';
  const sym = symbolOverride ?? analysis.symbol;
  const dirLabel =
    analysis.verdict === 'BULLISH'
      ? 'BULLISH (BUY)'
      : analysis.verdict === 'BEARISH'
        ? 'BEARISH (SELL)'
        : 'NO_TRADE_WAIT';

  const parts = [
    `DETERMINISTIC 5M ICT 2022 & DEXTERLAB ENGINE STATE (${sym} @ ${analysis.timeframe}):`,
    `Verdict=${dirLabel} | HTF Bias=${analysis.htfBias} | LTF Bias=${analysis.ltfBias} | Confluence=${analysis.confluenceScore}/10`,
    `Checklist: Sweep=${analysis.ictStages.liquiditySweep ? 'CONFIRMED' : 'PENDING'}, Displacement=${analysis.ictStages.displacement ? 'CONFIRMED' : 'PENDING'}, MSS=${analysis.ictStages.mss ? 'CONFIRMED' : 'PENDING'}, FVG/OTE=${analysis.ictStages.fvgOte ? 'CONFIRMED' : 'PENDING'}`,
  ];

  if (analysis.executionPlan && analysis.dexterlabSd) {
    parts.push(
      `5M Plan Levels: Entry(FVG CE)=${analysis.executionPlan.entry}, OTE(0.705)=${analysis.dexterlabSd.ote705}, Hard SL=${analysis.executionPlan.stopLoss}, TP1(-1.0 SD)=${analysis.executionPlan.tp1Neg1_0Sd} (${analysis.executionPlan.rrTp1}R), TP2(-2.0 SD)=${analysis.executionPlan.tp2Neg2_0Sd} (${analysis.executionPlan.rrTp2}R), Ext(-2.5 SD)=${analysis.executionPlan.tp2ExtNeg2_5Sd}, Runner(-4.0 SD)=${analysis.executionPlan.runnerNeg4_0Sd}`,
    );
  }
  parts.push(
    `CROSS-MODEL RECONCILIATION MANDATE: Explicitly acknowledge this 5M DexterLab model inside Sections 8, 9.5, and 10. If your LTF/1M Section 10 call opposes this 5M model (e.g., 1M counter-trend bounce BUY into a 5M bearish OTE SELL zone), clearly label it as a counter-trend LTF pull into the 5M POI and state both exact invalidation triggers so the trader knows whether to treat the divergence as TIMEFRAME_CONFLICT_STANDBY.`,
  );
  return parts.join('\n');
}

export function formatCoupledMtfAndPo3ForPrompt(coupled?: Coupled15m5m1mAnalysis | null): string {
  if (!coupled || !coupled.ok) return '';
  const lines = [
    `COUPLED 4H PO3 + ICT 2022 (15M HTF -> 5M STRUCTURE -> 1M SNIPER) VERIFICATION LEDGER:`,
    `Alignment State=${coupled.alignmentState} | Bias=${coupled.bias} | Action=${coupled.actionState} | Score=${coupled.confluenceScore}/10`,
    `15M HTF Gate: Bias=${coupled.tf15m.bias}, Zone=${coupled.tf15m.zone}(${coupled.tf15m.positionInRangePct}%), Sweep=${coupled.tf15m.sweepDetail}, MSS=${coupled.tf15m.mssConfirmed}, POI=${coupled.tf15m.poiLabel}`,
    `5M Intermediate Gate: Bias=${coupled.tf5m.bias}, Sweep=${coupled.tf5m.sweepDetail}, Disp=${coupled.tf5m.displacementConfirmed}, MSS=${coupled.tf5m.mssConfirmed}, FVG/POI=${coupled.tf5m.poiLabel}`,
    `1M Execution Gate: Bias=${coupled.tf1m.bias}, Sweep=${coupled.tf1m.sweepDetail}, Disp=${coupled.tf1m.displacementConfirmed}, MSS=${coupled.tf1m.mssConfirmed}, CISD=${coupled.tf1m.cisdConfirmed}(${coupled.tf1m.cisdDirection}), FVG/POI=${coupled.tf1m.poiLabel}`,
  ];
  if (coupled.fourHourPo3?.ok) {
    lines.push(coupled.fourHourPo3.summaryLine);
    lines.push(`4H PO3 Directive: ${coupled.fourHourPo3.actionDirective}`);
  }
  if (coupled.executionPlan) {
    const ep = coupled.executionPlan;
    lines.push(
      `Coupled Execution Plan (${ep.entrySourceTf}): Entry=${ep.entry} | Hard SL=${ep.stopLoss} | TP1(-1.0 SD)=${ep.tp1Neg1_0Sd} (${ep.rrTp1}R) | -1.5 SD=${ep.tp1bNeg1_5Sd} | TP2(-2.0 SD)=${ep.tp2Neg2_0Sd} (${ep.rrTp2}R) | -2.5 SD=${ep.tp2ExtNeg2_5Sd} | Runner(-4.0 SD)=${ep.runnerNeg4_0Sd}`,
    );
  }
  if (coupled.conflictReasons.length > 0 || coupled.unmetGates.length > 0) {
    lines.push(
      `NON-BLUFF UNMET GATES: ${[...coupled.conflictReasons, ...coupled.unmetGates].join(' | ')}`,
    );
  }
  return lines.join('\n');
}

export function reconcileSection10AndDexterLab(params: {
  symbol: string;
  section10?: Section10PlanInput | null;
  dexterAnalysis?: IctSetupAnalysis | null;
}): CrossModelReconciliation {
  const { symbol, section10, dexterAnalysis } = params;
  const s10Dir = inferSection10Direction(section10);
  const dexDir = inferDexterDirection(dexterAnalysis);

  const s10Levels = section10?.parsedLevels ?? null;
  const dexPlan = dexterAnalysis?.executionPlan ?? null;
  const dexSd = dexterAnalysis?.dexterlabSd ?? null;

  const section10Summary = s10Levels
    ? `Section 10 (${s10Dir}): Entry ${formatPrice(s10Levels.entryPrice)} | SL ${formatPrice(s10Levels.stopLoss)} | TP1 ${formatPrice(s10Levels.tp1)}${s10Levels.tp2 !== null ? ` | TP2 ${formatPrice(s10Levels.tp2)}` : ''}`
    : `Section 10 (${s10Dir}): ${section10?.operationalStatus ?? 'Awaiting report'}`;

  const dexterSummary = dexPlan
    ? `5M DexterLab (${dexDir}): Entry ${formatPrice(dexPlan.entry)}${dexSd ? ` (OTE ${formatPrice(dexSd.ote705)})` : ''} | SL ${formatPrice(dexPlan.stopLoss)} | TP1 ${formatPrice(dexPlan.tp1Neg1_0Sd)} (${dexPlan.rrTp1}R) | TP2 ${formatPrice(dexPlan.tp2Neg2_0Sd)}`
    : dexterAnalysis?.ok
      ? `5M DexterLab (${dexDir}): Verdict ${dexterAnalysis.verdict} (${dexterAnalysis.confluenceScore}/10)`
      : '5M DexterLab: Not yet computed for current candles';

  // Case 1: Direct Opposing Conflict (BUY vs SELL or SELL vs BUY)
  if ((s10Dir === 'BUY' && dexDir === 'SELL') || (s10Dir === 'SELL' && dexDir === 'BUY')) {
    const isS10BuyDexSell = s10Dir === 'BUY';
    const oteLow = dexPlan?.entry;
    const oteHigh = dexSd?.ote705 ?? dexSd?.ote79 ?? dexPlan?.entry;
    const zoneText =
      oteLow !== undefined && oteHigh !== undefined && oteLow !== oteHigh
        ? `${Math.min(oteLow, oteHigh)} – ${Math.max(oteLow, oteHigh)}`
        : formatPrice(dexPlan?.entry);

    const triggers = isS10BuyDexSell
      ? [
          `Sell Trigger (5M Continuation): Wait for the 1M/LTF Buy bounce (${formatPrice(s10Levels?.entryPrice)} -> ${formatPrice(s10Levels?.tp1 ?? s10Levels?.tp2)}) to reprice up into the 5M Premium/OTE zone (${zoneText}) and print a confirmed 1M Bearish MSS + displacement before entering Short toward ${formatPrice(dexPlan?.tp1Neg1_0Sd)} (-1.0 SD) and ${formatPrice(dexPlan?.tp2Neg2_0Sd)} (-2.0 SD).`,
          `Buy Flip Trigger (5M Invalidation): Do NOT trust a sustained multi-timeframe Long until price breaks and closes cleanly above the 5M Hard Stop Loss / invalidation level at ${formatPrice(dexPlan?.stopLoss)}.`,
          `Risk Rule: Never hold simultaneous opposing 1M Buy and 5M Sell orders — treat active divergence as NO_TRADE_WAIT / Standby until one of the triggers above fires.`,
        ]
      : [
          `Buy Trigger (5M Continuation): Wait for the 1M/LTF Sell pullback (${formatPrice(s10Levels?.entryPrice)} -> ${formatPrice(s10Levels?.tp1 ?? s10Levels?.tp2)}) to sweep down into the 5M Discount/OTE zone (${zoneText}) and print a confirmed 1M Bullish MSS + displacement before entering Long toward ${formatPrice(dexPlan?.tp1Neg1_0Sd)} (-1.0 SD) and ${formatPrice(dexPlan?.tp2Neg2_0Sd)} (-2.0 SD).`,
          `Sell Flip Trigger (5M Invalidation): Do NOT trust a sustained multi-timeframe Short until price breaks and closes cleanly below the 5M Hard Stop Loss / invalidation level at ${formatPrice(dexPlan?.stopLoss)}.`,
          `Risk Rule: Never hold simultaneous opposing 1M Sell and 5M Buy orders — treat active divergence as NO_TRADE_WAIT / Standby until one of the triggers above fires.`,
        ];

    return {
      symbol,
      status: 'TIMEFRAME_CONFLICT_STANDBY',
      conflictSeverity: 'HIGH',
      effectiveAction: 'NO_TRADE_WAIT',
      headline: 'TIMEFRAME CONFLICT — STANDBY (NO_TRADE_WAIT)',
      badgeLabel: `CONFLICT: Sec.10 ${s10Dir} vs 5M ${dexDir}`,
      section10Direction: s10Dir,
      dexterDirection: dexDir,
      section10Summary,
      dexterSummary,
      acknowledgmentNote: isS10BuyDexSell
        ? `Section 10 reads an immediate 1M/LTF Bullish reaction (${formatPrice(s10Levels?.entryPrice)}), whereas the deterministic 5M ICT + DexterLab engine confirms a Bearish 5M delivery targeting ${formatPrice(dexPlan?.tp1Neg1_0Sd)}. Treat the 1M Buy only as internal retracement into the 5M Premium OTE (${zoneText}), not an aligned HTF reversal.`
        : `Section 10 reads an immediate 1M/LTF Bearish reaction (${formatPrice(s10Levels?.entryPrice)}), whereas the deterministic 5M ICT + DexterLab engine confirms a Bullish 5M delivery targeting ${formatPrice(dexPlan?.tp1Neg1_0Sd)}. Treat the 1M Sell only as internal retracement into the 5M Discount OTE (${zoneText}), not an aligned HTF reversal.`,
      conditionalTriggers: triggers,
      sharedInvalidationNote: `5M Structural Invalidation: ${formatPrice(dexPlan?.stopLoss)} | 1M Micro Invalidation: ${formatPrice(s10Levels?.stopLoss)}`,
    };
  }

  // Case 2: Both Agree (BUY+BUY or SELL+SELL)
  if ((s10Dir === 'BUY' && dexDir === 'BUY') || (s10Dir === 'SELL' && dexDir === 'SELL')) {
    return {
      symbol,
      status: 'ALIGNED_EXECUTION',
      conflictSeverity: 'NONE',
      effectiveAction: 'EXECUTE_WITH_GUARDRAIL',
      headline: `ALIGNED ${s10Dir} — HTF/LTF & 5M DEXTERLAB IN SYNC`,
      badgeLabel: `ALIGNED ${s10Dir}`,
      section10Direction: s10Dir,
      dexterDirection: dexDir,
      section10Summary,
      dexterSummary,
      acknowledgmentNote: `Both the 10-Section AI MTF desk and the deterministic 5M ICT 2022 + DexterLab SD engine agree on a ${s10Dir} draw on liquidity. Use Section 10 for micro entry precision and 5M DexterLab SD bands (-1.0 / -2.0 / -2.5 SD) for partial and terminus scaling.`,
      conditionalTriggers: [
        `Primary Execution: Anchor entry near ${formatPrice(s10Levels?.entryPrice ?? dexPlan?.entry)} inside FVG C.E. / OTE (${formatPrice(dexSd?.ote705)}), strictly capped at 1.00% max workspace risk.`,
        `Target Hierarchy: Scale partials at TP1 ${formatPrice(s10Levels?.tp1 ?? dexPlan?.tp1Neg1_0Sd)} (-1.0 SD) and trail runner toward ${formatPrice(dexPlan?.tp2Neg2_0Sd ?? s10Levels?.tp2)} (-2.0 SD).`,
      ],
      sharedInvalidationNote: `1M Stop Loss: ${formatPrice(s10Levels?.stopLoss)} | 5M Structural SL: ${formatPrice(dexPlan?.stopLoss)}`,
    };
  }

  // Case 3: One-sided active, the other waiting / missing
  if (s10Dir !== 'WAIT' || dexDir !== 'WAIT') {
    const activeName = s10Dir !== 'WAIT' ? `Section 10 (${s10Dir})` : `5M DexterLab (${dexDir})`;
    const waitingName = s10Dir === 'WAIT' ? 'Section 10' : '5M DexterLab';
    return {
      symbol,
      status: 'ONE_SIDED_PENDING',
      conflictSeverity: 'MODERATE',
      effectiveAction: 'AWAIT_CONFIRMATION',
      headline: `PARTIAL SIGNAL — ${activeName} ACTIVE · ${waitingName} PENDING`,
      badgeLabel: `${activeName} / ${waitingName} WAIT`,
      section10Direction: s10Dir,
      dexterDirection: dexDir,
      section10Summary,
      dexterSummary,
      acknowledgmentNote: `${activeName} sees an actionable setup, while ${waitingName} is in Standby / incomplete checklist confirmation. Reduce risk or wait until both desks confirm the same directional displacement.`,
      conditionalTriggers: [
        `Confirmation Gate: Wait for ${waitingName} to confirm MSS + FVG/OTE alignment in the ${s10Dir !== 'WAIT' ? s10Dir : dexDir} direction before committing full 1.00% size.`,
        `Invalidation Guard: Respect ${formatPrice(dexPlan?.stopLoss ?? s10Levels?.stopLoss)} as the hard invalidation boundary.`,
      ],
      sharedInvalidationNote: `Guardrail SL: ${formatPrice(dexPlan?.stopLoss ?? s10Levels?.stopLoss)}`,
    };
  }

  // Case 4: Both Standby / Wait
  return {
    symbol,
    status: 'BOTH_STANDBY',
    conflictSeverity: 'NONE',
    effectiveAction: 'NO_TRADE_WAIT',
    headline: 'STANDBY CONFIRMED — BOTH MODELS IN NO_TRADE_WAIT',
    badgeLabel: 'BOTH STANDBY',
    section10Direction: 'WAIT',
    dexterDirection: 'WAIT',
    section10Summary,
    dexterSummary,
    acknowledgmentNote:
      'Both the 10-Section MTF report and the 5M DexterLab engine are waiting for a clean liquidity sweep and displacement before committing capital.',
    conditionalTriggers: [
      'Patience Protocol: Wait for a clear session high/low (BSL/SSL) sweep followed by an energetic MSS leaving an unmitigated Fair Value Gap.',
    ],
    sharedInvalidationNote: 'No active trade risk deployed.',
  };
}
