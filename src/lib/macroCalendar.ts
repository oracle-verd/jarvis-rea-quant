import {
  isDerivSyntheticSymbol,
  isWeltradeSymbol,
  normalizeTradingViewSymbol,
} from './ictDexter.ts';

export type MacroImpactLevel = 'HIGH' | 'MEDIUM' | 'LOW' | 'HOLIDAY';

export interface MacroCalendarEvent {
  id: string;
  title: string;
  currency: string;
  impact: MacroImpactLevel;
  dateIso: string;
  epochMs: number;
  forecast: string;
  previous: string;
}

export interface MacroBlackoutAssessment {
  symbol: string;
  phase: 'ACTIVE_BLACKOUT' | 'APPROACHING' | 'CLEAR';
  inBlackout: boolean;
  preWindowMinutes: number;
  postWindowMinutes: number;
  affectedCurrencies: string[];
  activeEvents: MacroCalendarEvent[];
  nextHighImpactEvent: MacroCalendarEvent | null;
  minutesUntilNext: number | null;
  countdownText: string;
  reason: string;
}

const KNOWN_CURRENCIES = ['USD', 'EUR', 'GBP', 'JPY', 'CAD', 'AUD', 'NZD', 'CHF'] as const;

export function getAffectedCurrenciesForSymbol(rawSymbol: string): string[] {
  const sym = normalizeTradingViewSymbol(rawSymbol);
  if (isDerivSyntheticSymbol(sym) || isWeltradeSymbol(sym)) {
    return [];
  }

  const short = (sym.split(':')[1] ?? sym).toUpperCase();
  if (
    short.includes('US100') ||
    short.includes('US500') ||
    short.includes('US30') ||
    short.includes('NAS100') ||
    short.includes('SPX') ||
    short.includes('NDX') ||
    short.includes('QQQ') ||
    short.includes('SPY') ||
    short.includes('DXY')
  ) {
    return ['USD'];
  }

  if (short.includes('BTC') || short.includes('ETH') || short.includes('SOL')) {
    return ['USD'];
  }

  const matched = KNOWN_CURRENCIES
    .filter((cur) => short.includes(cur))
    .sort((a, b) => short.indexOf(a) - short.indexOf(b));
  if (matched.length > 0) {
    return Array.from(new Set(matched));
  }

  if (short.includes('XAU') || short.includes('XAG') || short.includes('GOLD') || short.includes('OIL')) {
    return ['USD'];
  }

  return ['USD'];
}

export function normalizeFaireconomyCalendar(rawItems: unknown[]): MacroCalendarEvent[] {
  const out: MacroCalendarEvent[] = [];
  for (let i = 0; i < rawItems.length; i++) {
    const item = rawItems[i] as Record<string, unknown> | null;
    if (!item || typeof item !== 'object') continue;
    const title = String(item.title ?? '').trim();
    const currency = String(item.country ?? item.currency ?? '').trim().toUpperCase();
    const dateIso = String(item.date ?? '').trim();
    const epochMs = Date.parse(dateIso);
    if (!title || !currency || !Number.isFinite(epochMs)) continue;

    const rawImpact = String(item.impact ?? 'LOW').trim().toUpperCase();
    const impact: MacroImpactLevel =
      rawImpact === 'HIGH'
        ? 'HIGH'
        : rawImpact === 'MEDIUM'
          ? 'MEDIUM'
          : rawImpact === 'HOLIDAY'
            ? 'HOLIDAY'
            : 'LOW';

    out.push({
      id: `macro-${currency}-${epochMs}-${i}`,
      title,
      currency,
      impact,
      dateIso,
      epochMs,
      forecast: String(item.forecast ?? '').trim(),
      previous: String(item.previous ?? '').trim(),
    });
  }

  return out.sort((a, b) => a.epochMs - b.epochMs);
}

export function formatMacroCountdown(deltaMinutes: number): string {
  const rounded = Math.round(deltaMinutes);
  if (rounded <= 0) {
    const ago = Math.abs(rounded);
    return ago === 0 ? 'RELEASING NOW' : `${ago}m post-release`;
  }
  if (rounded < 60) {
    return `in ${rounded}m`;
  }
  const hrs = Math.floor(rounded / 60);
  const mins = rounded % 60;
  if (hrs < 24) {
    return mins > 0 ? `in ${hrs}h ${mins}m` : `in ${hrs}h`;
  }
  const days = Math.floor(hrs / 24);
  const remH = hrs % 24;
  return remH > 0 ? `in ${days}d ${remH}h` : `in ${days}d`;
}

export function evaluateMacroBlackout(params: {
  events: MacroCalendarEvent[];
  symbol: string;
  nowMs?: number;
  preWindowMinutes?: number;
  postWindowMinutes?: number;
  approachMinutes?: number;
}): MacroBlackoutAssessment {
  const symbol = normalizeTradingViewSymbol(params.symbol);
  const nowMs = params.nowMs ?? Date.now();
  const preWindowMinutes = params.preWindowMinutes ?? 20;
  const postWindowMinutes = params.postWindowMinutes ?? 15;
  const approachMinutes = params.approachMinutes ?? 90;
  const affectedCurrencies = getAffectedCurrenciesForSymbol(symbol);

  if (affectedCurrencies.length === 0) {
    return {
      symbol,
      phase: 'CLEAR',
      inBlackout: false,
      preWindowMinutes,
      postWindowMinutes,
      affectedCurrencies,
      activeEvents: [],
      nextHighImpactEvent: null,
      minutesUntilNext: null,
      countdownText: '24/7 Synthetic (Macro Decoupled)',
      reason: `${symbol} runs independently of central-bank red-folder macro releases.`,
    };
  }

  const relevantHigh = params.events
    .filter((ev) => ev.impact === 'HIGH' && affectedCurrencies.includes(ev.currency))
    .sort((a, b) => a.epochMs - b.epochMs);

  const preMs = preWindowMinutes * 60_000;
  const postMs = postWindowMinutes * 60_000;

  const activeEvents = relevantHigh.filter(
    (ev) => nowMs >= ev.epochMs - preMs && nowMs <= ev.epochMs + postMs,
  );

  const nextHighImpactEvent =
    activeEvents[0] ??
    relevantHigh.find((ev) => ev.epochMs > nowMs - postMs) ??
    null;

  if (!nextHighImpactEvent) {
    return {
      symbol,
      phase: 'CLEAR',
      inBlackout: false,
      preWindowMinutes,
      postWindowMinutes,
      affectedCurrencies,
      activeEvents: [],
      nextHighImpactEvent: null,
      minutesUntilNext: null,
      countdownText: `No ${affectedCurrencies.join('/')} red-folder ahead`,
      reason: `Clear of high-impact ${affectedCurrencies.join('/')} news releases.`,
    };
  }

  const minutesUntilNext = Math.round(((nextHighImpactEvent.epochMs - nowMs) / 60_000) * 10) / 10;
  const countdownText = formatMacroCountdown(minutesUntilNext);

  if (activeEvents.length > 0) {
    return {
      symbol,
      phase: 'ACTIVE_BLACKOUT',
      inBlackout: true,
      preWindowMinutes,
      postWindowMinutes,
      affectedCurrencies,
      activeEvents,
      nextHighImpactEvent,
      minutesUntilNext,
      countdownText: `BLACKOUT · ${countdownText}`,
      reason: `Red-folder ${nextHighImpactEvent.currency} catalyst "${nextHighImpactEvent.title}" is inside [-${preWindowMinutes}m / +${postWindowMinutes}m] blackout window.`,
    };
  }

  if (minutesUntilNext > 0 && minutesUntilNext <= approachMinutes) {
    return {
      symbol,
      phase: 'APPROACHING',
      inBlackout: false,
      preWindowMinutes,
      postWindowMinutes,
      affectedCurrencies,
      activeEvents: [],
      nextHighImpactEvent,
      minutesUntilNext,
      countdownText,
      reason: `Upcoming ${nextHighImpactEvent.currency} red-folder event "${nextHighImpactEvent.title}" ${countdownText}.`,
    };
  }

  return {
    symbol,
    phase: 'CLEAR',
    inBlackout: false,
    preWindowMinutes,
    postWindowMinutes,
    affectedCurrencies,
    activeEvents: [],
    nextHighImpactEvent,
    minutesUntilNext,
    countdownText,
    reason: `Next ${nextHighImpactEvent.currency} red-folder: "${nextHighImpactEvent.title}" (${countdownText}).`,
  };
}
