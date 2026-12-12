import {
  isDerivSyntheticSymbol,
  isWeltradeSymbol,
  normalizeTradingViewSymbol,
} from './ictDexter.ts';
import type { TradeRecord } from './learningJournal.ts';

export type PropChallengePresetId =
  | 'PROP_100K_2STEP'
  | 'PROP_50K_TRAILING'
  | 'PERSONAL_UNCAPPED'
  | 'CUSTOM';

export interface PropEvaluationRules {
  enabled: boolean;
  presetId: PropChallengePresetId;
  trailingDrawdownPct: number;
  maxTotalDrawdownPct: number;
  profitTargetPct: number;
  bestDayConsistencyMaxPct: number;
  blockNewsBlackout: boolean;
  blockWeekendHold: boolean;
}

export interface PropComplianceReport {
  enabled: boolean;
  presetId: PropChallengePresetId;
  startingCapitalUsd: number;
  currentEquityUsd: number;
  peakEquityUsd: number;
  trailingFloorUsd: number;
  trailingDrawdownUsedPct: number;
  trailingBufferUsd: number;
  trailingBreached: boolean;
  maxTotalFloorUsd: number;
  totalDrawdownUsedPct: number;
  totalBufferUsd: number;
  maxTotalBreached: boolean;
  profitTargetUsd: number;
  netProfitUsd: number;
  profitTargetProgressPct: number;
  profitTargetReached: boolean;
  bestDayDateUtc: string | null;
  bestDayProfitUsd: number;
  bestDaySharePct: number;
  consistencyWarning: boolean;
  weekendWindowActive: boolean;
  activeWarnings: string[];
  status: 'COMPLIANT' | 'WARNING' | 'BREACHED';
}

export interface PropPresetSpec {
  id: PropChallengePresetId;
  label: string;
  description: string;
  rules: PropEvaluationRules;
}

export const PROP_CHALLENGE_PRESETS: readonly PropPresetSpec[] = [
  {
    id: 'PROP_100K_2STEP',
    label: '2-Step Challenge (8% / 10% Max)',
    description: 'Standard 5% HWM trailing guard, 10% max total loss, 8% target, 35% best-day consistency.',
    rules: {
      enabled: true,
      presetId: 'PROP_100K_2STEP',
      trailingDrawdownPct: 5,
      maxTotalDrawdownPct: 10,
      profitTargetPct: 8,
      bestDayConsistencyMaxPct: 35,
      blockNewsBlackout: true,
      blockWeekendHold: true,
    },
  },
  {
    id: 'PROP_50K_TRAILING',
    label: 'Rapid Trailing (4% HWM / 6% Target)',
    description: 'Tight 4% intraday HWM trailing floor, 8% static loss limit, 6% target, 30% consistency cap.',
    rules: {
      enabled: true,
      presetId: 'PROP_50K_TRAILING',
      trailingDrawdownPct: 4,
      maxTotalDrawdownPct: 8,
      profitTargetPct: 6,
      bestDayConsistencyMaxPct: 30,
      blockNewsBlackout: true,
      blockWeekendHold: true,
    },
  },
  {
    id: 'PERSONAL_UNCAPPED',
    label: 'Personal / 24/7 Synthetics Desk',
    description: 'Tracks drawdown telemetry without prop target or weekend-hold restrictions.',
    rules: {
      enabled: false,
      presetId: 'PERSONAL_UNCAPPED',
      trailingDrawdownPct: 8,
      maxTotalDrawdownPct: 15,
      profitTargetPct: 0,
      bestDayConsistencyMaxPct: 100,
      blockNewsBlackout: false,
      blockWeekendHold: false,
    },
  },
] as const;

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function defaultPropRulesForWorkspace(
  workspaceId: string,
  startingCapitalUsd: number,
): PropEvaluationRules {
  const idLower = workspaceId.toLowerCase();
  if (idLower.includes('deriv') || idLower.includes('v75')) {
    return { ...PROP_CHALLENGE_PRESETS[2].rules };
  }
  if (startingCapitalUsd <= 55_000 && idLower.includes('ny')) {
    return { ...PROP_CHALLENGE_PRESETS[1].rules };
  }
  return { ...PROP_CHALLENGE_PRESETS[0].rules };
}

export function sanitizePropRules(
  input: Partial<PropEvaluationRules> | undefined,
  fallback: PropEvaluationRules,
): PropEvaluationRules {
  if (!input) return { ...fallback };
  const clampPct = (val: unknown, min: number, max: number, def: number): number => {
    const n = Number(val);
    if (!Number.isFinite(n)) return def;
    return Math.round(Math.max(min, Math.min(max, n)) * 10) / 10;
  };
  const presetId: PropChallengePresetId =
    input.presetId === 'PROP_100K_2STEP' ||
    input.presetId === 'PROP_50K_TRAILING' ||
    input.presetId === 'PERSONAL_UNCAPPED' ||
    input.presetId === 'CUSTOM'
      ? input.presetId
      : fallback.presetId;

  return {
    enabled: typeof input.enabled === 'boolean' ? input.enabled : fallback.enabled,
    presetId,
    trailingDrawdownPct: clampPct(input.trailingDrawdownPct, 0, 50, fallback.trailingDrawdownPct),
    maxTotalDrawdownPct: clampPct(input.maxTotalDrawdownPct, 0, 80, fallback.maxTotalDrawdownPct),
    profitTargetPct: clampPct(input.profitTargetPct, 0, 100, fallback.profitTargetPct),
    bestDayConsistencyMaxPct: clampPct(
      input.bestDayConsistencyMaxPct,
      10,
      100,
      fallback.bestDayConsistencyMaxPct,
    ),
    blockNewsBlackout:
      typeof input.blockNewsBlackout === 'boolean'
        ? input.blockNewsBlackout
        : fallback.blockNewsBlackout,
    blockWeekendHold:
      typeof input.blockWeekendHold === 'boolean'
        ? input.blockWeekendHold
        : fallback.blockWeekendHold,
  };
}

export function is247CryptoOrSyntheticSymbol(rawSymbol: string): boolean {
  const sym = normalizeTradingViewSymbol(rawSymbol);
  if (isDerivSyntheticSymbol(sym) || isWeltradeSymbol(sym)) return true;
  const upper = sym.toUpperCase();
  return upper.includes('BTC') || upper.includes('ETH') || upper.includes('SOL') || upper.includes('CRYPTO');
}

export function isWeekendHoldWindow(nowUtc: Date = new Date()): boolean {
  const day = nowUtc.getUTCDay(); // 0=Sun, 5=Fri, 6=Sat
  const minutesUtc = nowUtc.getUTCHours() * 60 + nowUtc.getUTCMinutes();
  // FX / Index weekend liquidity gap buffer: Friday 20:45 UTC -> Sunday 21:00 UTC
  if (day === 5) return minutesUtc >= 20 * 60 + 45;
  if (day === 6) return true;
  if (day === 0) return minutesUtc < 21 * 60;
  return false;
}

export function computePeakEquityUsd(params: {
  startingCapitalUsd: number;
  maxRiskPct: number;
  trades: TradeRecord[];
  currentEquityUsd: number;
  storedPeakEquityUsd?: number;
}): number {
  const { startingCapitalUsd, maxRiskPct, trades, currentEquityUsd, storedPeakEquityUsd } = params;
  let peak = Math.max(
    startingCapitalUsd,
    currentEquityUsd,
    typeof storedPeakEquityUsd === 'number' && Number.isFinite(storedPeakEquityUsd)
      ? storedPeakEquityUsd
      : 0,
  );

  const chronological = [...trades].sort((a, b) =>
    a.createdAtUtc.localeCompare(b.createdAtUtc),
  );
  let running = startingCapitalUsd;
  for (const t of chronological) {
    running += startingCapitalUsd * (maxRiskPct / 100) * (Number.isFinite(t.rMultiple) ? t.rMultiple : 0);
    if (running > peak) peak = running;
  }

  return round2(peak);
}

export function evaluatePropCompliance(params: {
  startingCapitalUsd: number;
  maxRiskPct: number;
  currentEquityUsd: number;
  peakEquityUsd?: number;
  trades: TradeRecord[];
  rules: PropEvaluationRules;
  nowUtc?: Date;
}): PropComplianceReport {
  const { startingCapitalUsd, maxRiskPct, currentEquityUsd, trades, rules, nowUtc } = params;
  const startCap = Math.max(100, startingCapitalUsd);
  const peakEquityUsd = computePeakEquityUsd({
    startingCapitalUsd: startCap,
    maxRiskPct,
    trades,
    currentEquityUsd,
    storedPeakEquityUsd: params.peakEquityUsd,
  });

  const trailingPct = Math.max(0, rules.trailingDrawdownPct);
  const maxTotalPct = Math.max(0, rules.maxTotalDrawdownPct);
  const profitTargetPct = Math.max(0, rules.profitTargetPct);

  const trailingFloorUsd = trailingPct > 0 ? round2(peakEquityUsd * (1 - trailingPct / 100)) : 0;
  const trailingDrawdownUsedPct =
    peakEquityUsd > 0
      ? round2(Math.max(0, ((peakEquityUsd - currentEquityUsd) / peakEquityUsd) * 100))
      : 0;
  const trailingBufferUsd = trailingPct > 0 ? round2(currentEquityUsd - trailingFloorUsd) : round2(currentEquityUsd);
  const trailingBreached = rules.enabled && trailingPct > 0 && currentEquityUsd <= trailingFloorUsd;

  const maxTotalFloorUsd = maxTotalPct > 0 ? round2(startCap * (1 - maxTotalPct / 100)) : 0;
  const totalDrawdownUsedPct =
    startCap > 0 ? round2(Math.max(0, ((startCap - currentEquityUsd) / startCap) * 100)) : 0;
  const totalBufferUsd = maxTotalPct > 0 ? round2(currentEquityUsd - maxTotalFloorUsd) : round2(currentEquityUsd);
  const maxTotalBreached = rules.enabled && maxTotalPct > 0 && currentEquityUsd <= maxTotalFloorUsd;

  const netProfitUsd = round2(currentEquityUsd - startCap);
  const profitTargetUsd = profitTargetPct > 0 ? round2(startCap * (profitTargetPct / 100)) : 0;
  const profitTargetProgressPct =
    profitTargetUsd > 0 ? round2(Math.max(0, Math.min(200, (netProfitUsd / profitTargetUsd) * 100))) : 0;
  const profitTargetReached = profitTargetUsd > 0 && netProfitUsd >= profitTargetUsd;

  // Daily net profit aggregation for Best-Day Consistency rule
  const dailyProfitMap = new Map<string, number>();
  for (const t of trades) {
    const dayKey = (t.createdAtUtc || '').slice(0, 10) || 'unknown';
    const pnlUsd = startCap * (maxRiskPct / 100) * (Number.isFinite(t.rMultiple) ? t.rMultiple : 0);
    dailyProfitMap.set(dayKey, (dailyProfitMap.get(dayKey) ?? 0) + pnlUsd);
  }

  let bestDayDateUtc: string | null = null;
  let bestDayProfitUsd = 0;
  for (const [dayKey, dayUsd] of dailyProfitMap.entries()) {
    if (dayUsd > bestDayProfitUsd) {
      bestDayProfitUsd = round2(dayUsd);
      bestDayDateUtc = dayKey;
    }
  }

  const realizedNetUsd = trades.reduce(
    (sum, t) => sum + startCap * (maxRiskPct / 100) * (Number.isFinite(t.rMultiple) ? t.rMultiple : 0),
    0,
  );
  const bestDaySharePct =
    realizedNetUsd > 0 && bestDayProfitUsd > 0
      ? round2(Math.min(100, (bestDayProfitUsd / realizedNetUsd) * 100))
      : 0;

  const consistencyWarning =
    rules.enabled &&
    rules.bestDayConsistencyMaxPct < 100 &&
    realizedNetUsd > 0 &&
    trades.length >= 2 &&
    bestDaySharePct > rules.bestDayConsistencyMaxPct;

  const weekendWindowActive = isWeekendHoldWindow(nowUtc);
  const activeWarnings: string[] = [];

  if (trailingBreached) {
    activeWarnings.push(
      `HWM Trailing Drawdown breached (${trailingDrawdownUsedPct.toFixed(2)}% >= ${trailingPct.toFixed(1)}% limit, floor $${trailingFloorUsd.toLocaleString()}).`,
    );
  } else if (rules.enabled && trailingPct > 0 && trailingDrawdownUsedPct >= trailingPct * 0.75) {
    activeWarnings.push(
      `Approaching HWM Trailing DD limit (${trailingDrawdownUsedPct.toFixed(2)}% / ${trailingPct.toFixed(1)}%).`,
    );
  }

  if (maxTotalBreached) {
    activeWarnings.push(
      `Max Total Drawdown breached (${totalDrawdownUsedPct.toFixed(2)}% >= ${maxTotalPct.toFixed(1)}% limit).`,
    );
  } else if (rules.enabled && maxTotalPct > 0 && totalDrawdownUsedPct >= maxTotalPct * 0.75) {
    activeWarnings.push(
      `Approaching Max Total DD limit (${totalDrawdownUsedPct.toFixed(2)}% / ${maxTotalPct.toFixed(1)}%).`,
    );
  }

  if (consistencyWarning && bestDayDateUtc) {
    activeWarnings.push(
      `Best-Day Consistency Alert: ${bestDayDateUtc} accounts for ${bestDaySharePct.toFixed(1)}% of net profit (cap ${rules.bestDayConsistencyMaxPct}%).`,
    );
  }

  if (rules.enabled && rules.blockWeekendHold && weekendWindowActive) {
    activeWarnings.push('Weekend Hold Lock active for FX/Indices (Friday close -> Sunday reopen).');
  }

  const status: PropComplianceReport['status'] =
    trailingBreached || maxTotalBreached
      ? 'BREACHED'
      : activeWarnings.length > 0
        ? 'WARNING'
        : 'COMPLIANT';

  return {
    enabled: rules.enabled,
    presetId: rules.presetId,
    startingCapitalUsd: startCap,
    currentEquityUsd: round2(currentEquityUsd),
    peakEquityUsd,
    trailingFloorUsd,
    trailingDrawdownUsedPct,
    trailingBufferUsd,
    trailingBreached,
    maxTotalFloorUsd,
    totalDrawdownUsedPct,
    totalBufferUsd,
    maxTotalBreached,
    profitTargetUsd,
    netProfitUsd,
    profitTargetProgressPct,
    profitTargetReached,
    bestDayDateUtc,
    bestDayProfitUsd,
    bestDaySharePct,
    consistencyWarning,
    weekendWindowActive,
    activeWarnings,
    status,
  };
}

export function evaluatePropEntryGate(params: {
  report: PropComplianceReport;
  rules: PropEvaluationRules;
  symbol: string;
  inNewsBlackout?: boolean;
  newsReason?: string;
  nowUtc?: Date;
}): {
  allowed: boolean;
  reasons: string[];
  warnings: string[];
} {
  const { report, rules, symbol, inNewsBlackout, newsReason, nowUtc } = params;
  const reasons: string[] = [];
  const warnings: string[] = [];

  if (!rules.enabled) {
    return { allowed: true, reasons, warnings };
  }

  if (report.trailingBreached) {
    reasons.push(
      `Prop HWM Trailing Drawdown limit breached (floor $${report.trailingFloorUsd.toLocaleString()}).`,
    );
  }
  if (report.maxTotalBreached) {
    reasons.push(
      `Prop Max Total Drawdown limit breached (floor $${report.maxTotalFloorUsd.toLocaleString()}).`,
    );
  }
  if (rules.blockNewsBlackout && inNewsBlackout) {
    reasons.push(newsReason || 'Prop News Blackout lock active during high-impact release.');
  }
  if (rules.blockWeekendHold && isWeekendHoldWindow(nowUtc) && !is247CryptoOrSyntheticSymbol(symbol)) {
    reasons.push(`Prop Weekend Hold lock blocked non-24/7 entry on ${symbol}.`);
  }
  if (report.consistencyWarning) {
    warnings.push(
      `Best-Day Consistency above ${rules.bestDayConsistencyMaxPct}% (${report.bestDaySharePct}%).`,
    );
  }

  return {
    allowed: reasons.length === 0,
    reasons,
    warnings,
  };
}
